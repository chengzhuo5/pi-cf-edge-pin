import https from "node:https";
import { performance } from "node:perf_hooks";
import type { EdgePinConfig } from "./config.ts";

export interface ProbeResult {
  ip: string;
  samples: number;
  ok: number;
  lost: number;
  timeouts: number;
  certFails: number;
  p50: number | null;
  p95: number | null;
  lossRate: number;
  dead: boolean;
}

type SampleKind = "ok" | "timeout" | "lost" | "cert";

/** 线性插值（numpy 口径）。 */
function percentile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 单样本：TLS → SNI 仍是 cfg.host，证书按 cfg.host 校验（证书闸门），只把解析结果换成 ip。
 * 任何 HTTP 响应头都算成功（401 也算），TLS/证书错误记为 cert，连接错误记为 lost。
 */
function sample(
  ip: string,
  cfg: EdgePinConfig,
  entry: ProbeResult,
  onRtt: (rtt: number) => void,
): Promise<SampleKind> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const finish = (kind: SampleKind) => {
      if (done) return;
      done = true;
      resolve(kind);
    };
    try {
      const req = https.request({
        host: ip,
        servername: cfg.host,
        port: cfg.port,
        path: cfg.path,
        method: "GET",
        agent: false,
        headers: { host: cfg.host, accept: "application/json", "user-agent": "pi-cf-edge-pin/0.1" },
        timeout: cfg.sampleTimeoutMs,
      });
      req.on("response", (res) => {
        onRtt(performance.now() - t0);
        res.on("data", () => {});
        res.on("end", () => finish("ok"));
        res.resume();
      });
      req.on("timeout", () => {
        req.destroy(new Error("PROBE_TIMEOUT"));
        finish("timeout");
      });
      req.on("error", (e: any) => {
        const code = String(e?.code || e?.message || "");
        if (code.includes("PROBE_TIMEOUT") || code.includes("ETIMEDOUT")) finish("timeout");
        else if (/CERT|SELF_SIGNED|ALTNAME|UNABLE_TO_VERIFY|ERR_TLS/.test(code)) finish("cert");
        else finish("lost");
      });
      req.end();
    } catch {
      finish("lost");
    }
  });
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
}

/** 对一个 IP 采样一个窗口，返回该窗口的统计。 */
export async function probeIp(ip: string, cfg: EdgePinConfig, windowMs?: number): Promise<ProbeResult> {
  const win = windowMs ?? cfg.candidateWindowMs;
  const rtts: number[] = [];
  const res: ProbeResult = {
    ip, samples: 0, ok: 0, lost: 0, timeouts: 0, certFails: 0,
    p50: null, p95: null, lossRate: 0, dead: false,
  };
  const start = performance.now();
  while (performance.now() - start < win) {
    const kind = await sample(ip, cfg, res, (rtt) => rtts.push(rtt));
    res.samples++;
    if (kind === "ok") res.ok++;
    else if (kind === "timeout") res.timeouts++;
    else if (kind === "cert") res.certFails++;
    else res.lost++;
    const elapsed = performance.now() - start;
    const remaining = win - elapsed;
    if (remaining <= 0) break;
    await sleep(Math.min(cfg.candidateSpacingMs, remaining));
  }
  const sorted = rtts.slice().sort((a, b) => a - b);
  res.p50 = percentile(sorted, 0.5);
  res.p95 = percentile(sorted, 0.95);
  const bad = res.samples - res.ok;
  res.lossRate = res.samples === 0 ? 1 : bad / res.samples;
  // 证书闸门：出现过证书失败即永久不可用，宁可不用也不钉到可疑边缘。
  res.dead = res.certFails > 0 || res.timeouts >= cfg.maxTimeouts || res.lossRate >= cfg.lossRateLimit;
  return res;
}

/** 全候选池扫描（并发 cfg.candidateConcurrency）。 */
export async function scanPool(
  cfg: EdgePinConfig,
  pool: string[],
  onProgress?: (done: number, total: number, last: ProbeResult) => void,
): Promise<ProbeResult[]> {
  const out: ProbeResult[] = [];
  let idx = 0;
  const worker = async () => {
    while (idx < pool.length) {
      const ip = pool[idx++];
      const r = await probeIp(ip, cfg);
      out.push(r);
      onProgress?.(out.length, pool.length, r);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(cfg.candidateConcurrency, pool.length)) }, worker),
  );
  return out;
}
