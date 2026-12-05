import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { DEFAULT_CONFIG, candidatePool, type EdgePinConfig } from "./src/config.ts";
import { installDnsPin, isInstalled, pinStats } from "./src/dnsPin.ts";
import { decide, fmt, rank } from "./src/engine.ts";
import { probeIp, scanPool, type ProbeResult } from "./src/probe.ts";
import { loadState, saveState, statePath, type CfPinState } from "./src/state.ts";

const cfg: EdgePinConfig = DEFAULT_CONFIG;
let state: CfPinState = { pinnedIp: null, pinnedAt: null, auto: false, lastScanAt: null, lastScan: [], blocklist: [], history: [] };
let currentTimer: ReturnType<typeof setInterval> | null = null;
let candidateTimer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let lastCurrent: ProbeResult | null = null;

function resolvePinned(host: string): string | undefined {
  if (!state.pinnedIp) return undefined;
  return host.toLowerCase() === cfg.host.toLowerCase() ? state.pinnedIp : undefined;
}

function applyPin(ip: string, reason: string, ctx: any) {
  const from = state.pinnedIp;
  state.pinnedIp = ip;
  state.pinnedAt = Date.now();
  state.history = [...state.history.slice(-19), { at: Date.now(), from, to: ip, reason }];
  saveState(state);
  ctx?.ui?.notify(`cf-edge-pin: 钉到 ${ip}（${reason}）`, "info");
}

function clearPin(ctx: any, reason = "手动撤销") {
  const from = state.pinnedIp;
  state.pinnedIp = null;
  state.pinnedAt = null;
  state.history = [...state.history.slice(-19), { at: Date.now(), from, to: "-", reason }];
  saveState(state);
  ctx?.ui?.notify(`cf-edge-pin: 已撤销固定（原 ${from ?? "无"}，${reason}）`, "info");
}

async function measureCurrent(): Promise<ProbeResult | null> {
  if (!state.pinnedIp) return null;
  const win = Math.min(
    Math.max(cfg.currentWindowMinMs, cfg.currentIntervalMs - 500),
    cfg.currentIntervalMs - 500,
  );
  return probeIp(state.pinnedIp, cfg, win);
}

async function runScan(ctx: any, quick = false): Promise<ProbeResult[]> {
  if (busy) {
    ctx?.ui?.notify("cf-edge-pin: 已有一轮扫描在进行中", "warn");
    return [];
  }
  busy = true;
  try {
    const pool = candidatePool().filter((ip) => !state.blocklist.includes(ip));
    ctx?.ui?.notify(`cf-edge-pin: 开始扫描 ${pool.length} 个候选（${quick ? "快速" : "标准"}窗口）`, "info");
    const results = await scanPool(
      quick ? { ...cfg, candidateWindowMs: 6_000 } : cfg,
      pool,
    );
    state.lastScanAt = Date.now();
    state.lastScan = rank(results).slice(0, 12).map((r) => ({
      ip: r.ip, p50: r.p50, p95: r.p95, lossRate: r.lossRate, dead: r.dead,
    }));
    for (const r of results) {
      if (r.certFails > 0 && !state.blocklist.includes(r.ip)) state.blocklist.push(r.ip);
    }
    saveState(state);
    return results;
  } finally {
    busy = false;
  }
}

function statusText(): string {
  const lines: string[] = [];
  lines.push(`cf-edge-pin · ${cfg.host}${cfg.path}`);
  lines.push(`  DNS 覆盖: ${isInstalled() ? "已安装" : "未安装"} · 命中 ${pinStats().hits} 次`);
  lines.push(`  固定 IP: ${state.pinnedIp ?? "无（走系统 DNS）"}`);
  if (state.pinnedIp) {
    lines.push(`  当前 p50/p95: ${fmt(lastCurrent?.p50 ?? null)} / ${fmt(lastCurrent?.p95 ?? null)} ms（丢包 ${lastCurrent ? Math.round(lastCurrent.lossRate * 100) : 0}%）`);
  }
  lines.push(`  后台自动探测: ${state.auto ? "on" : "off"} · 最近扫描: ${state.lastScanAt ? new Date(state.lastScanAt).toLocaleTimeString() : "从未"}`);
  if (state.lastScan.length) {
    lines.push("  最近排名（p50 / p95 / 丢包）:");
    for (const r of state.lastScan) {
      lines.push(`    ${r.dead ? "✗" : "✓"} ${r.ip}  ${fmt(r.p50)} / ${fmt(r.p95)} ms  ${Math.round(r.lossRate * 100)}%`);
    }
  }
  return lines.join("\n");
}

function startTimers(ctx: any) {
  if (!state.auto) return;
  if (!candidateTimer) {
    candidateTimer = setInterval(() => {
      void runScan(ctx).catch(() => {});
    }, 150_000);
    candidateTimer.unref?.();
  }
  if (!currentTimer) {
    currentTimer = setInterval(() => {
      void (async () => {
        const cur = await measureCurrent();
        if (!cur) return;
        lastCurrent = cur;
        if (!busy) {
          const results = await runScan(ctx).catch(() => []);
          const d = decide(cur, results, cfg);
          if (d.action === "switch" && d.ip) applyPin(d.ip, d.reason, ctx);
          else if (d.action === "keep") saveState(state);
        }
      })().catch(() => {});
    }, cfg.currentIntervalMs);
    currentTimer.unref?.();
  }
}

function stopTimers() {
  if (currentTimer) clearInterval(currentTimer);
  if (candidateTimer) clearInterval(candidateTimer);
  currentTimer = null;
  candidateTimer = null;
}

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    state = loadState();
    if (state.pinnedIp) state.blocklist = state.blocklist ?? [];
    installDnsPin(resolvePinned);
    if (state.pinnedIp) ctx.ui.notify(`cf-edge-pin: 沿用已固定边缘 ${state.pinnedIp}（不影响其它域名）`, "info");
    startTimers(ctx);
  });

  pi.on("session_shutdown", async () => {
    stopTimers();
  });

  pi.registerCommand("cfpin", {
    description: "Cloudflare 边缘优选（进程内 DNS 覆盖，不改 hosts）",
    handler: async (args, ctx) => {
      const parts = (args ?? "").trim().split(/\s+/).filter(Boolean);
      const sub = parts[0] ?? "status";

      if (sub === "status" || sub === "") {
        ctx.ui.notify(statusText(), "info");
        return;
      }

      if (sub === "scan" || sub === "quick") {
        const quick = sub === "quick" || parts.includes("--quick");
        const results = await runScan(ctx, quick);
        if (!results.length) return;
        const cur = await measureCurrent();
        lastCurrent = cur;
        const d = decide(cur, results, cfg);
        const top = rank(results).filter((r) => !r.dead).slice(0, 5);
        ctx.ui.notify(
          `扫描完成 · 判定: ${d.action}${d.ip ? " → " + d.ip : ""}\n  ${d.reason}\n最优前五:\n` +
            top.map((r) => `    ${r.ip}  p50 ${fmt(r.p50)} / p95 ${fmt(r.p95)} ms  丢包 ${Math.round(r.lossRate * 100)}%`).join("\n"),
          "info",
        );
        if (d.action === "switch" && d.ip && parts.includes("--apply")) applyPin(d.ip, d.reason, ctx);
        else if (d.action === "switch" && d.ip) ctx.ui.notify("（未写入：加 --apply 才落地）", "warn");
        return;
      }

      if (sub === "apply") {
        if (busy) return ctx.ui.notify("cf-edge-pin: 扫描进行中，稍后再试", "warn");
        const cur = await measureCurrent();
        const results = await runScan(ctx, false);
        const d = decide(cur, results, cfg);
        if (d.action === "switch" && d.ip) applyPin(d.ip, d.reason, ctx);
        else ctx.ui.notify(`无需切换：${d.reason}`, "info");
        return;
      }

      if (sub === "pin") {
        const ip = parts[1];
        if (!ip || !/^[0-9.]+$/.test(ip)) return ctx.ui.notify("用法: /cfpin pin <ipv4>", "warn");
        const r = await probeIp(ip, { ...cfg, candidateWindowMs: 6_000 });
        if (r.certFails > 0) return ctx.ui.notify(`拒绝: ${ip} 证书校验失败（闸门）`, "warn");
        if (r.p50 === null) return ctx.ui.notify(`拒绝: ${ip} 无成功样本`, "warn");
        applyPin(ip, `手动指定（p50 ${fmt(r.p50)}ms）`, ctx);
        return;
      }

      if (sub === "unpin") {
        clearPin(ctx, "手动撤销");
        return;
      }

      if (sub === "auto") {
        const v = (parts[1] ?? "").toLowerCase();
        if (v !== "on" && v !== "off") return ctx.ui.notify("用法: /cfpin auto on|off", "warn");
        state.auto = v === "on";
        saveState(state);
        if (state.auto) startTimers(ctx);
        else stopTimers();
        ctx.ui.notify(`cf-edge-pin: 后台自动探测 ${state.auto ? "已开启（6s 监控 + 150s 候选轮）" : "已关闭"}`, "info");
        return;
      }

      if (sub === "test") {
        const t0 = Date.now();
        const before = pinStats().hits;
        try {
          const res = await fetch(`https://${cfg.host}${cfg.path}`, { method: "GET" });
          const after = pinStats().hits;
          ctx.ui.notify(
            `进程内验证 · status ${res.status} · 用时 ${Date.now() - t0}ms · DNS 覆盖命中 ${after - before} 次 · 当前固定 ${state.pinnedIp ?? "无"}`,
            "info",
          );
        } catch (e: any) {
          ctx.ui.notify(`进程内验证失败: ${e?.message ?? e}`, "error");
        }
        return;
      }

      if (sub === "blocklist") {
        ctx.ui.notify(`blocklist（证书失败，永久不选）:\n` + (state.blocklist.length ? state.blocklist.map((i) => "  " + i).join("\n") : "  （空）"), "info");
        return;
      }

      ctx.ui.notify(
        "用法: /cfpin [status | scan [--quick] [--apply] | apply | pin <ip> | unpin | auto on|off | test | blocklist]\n状态文件: " +
          statePath(),
        "info",
      );
    },
  });
}
