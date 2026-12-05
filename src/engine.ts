import type { EdgePinConfig } from "./config.ts";
import type { ProbeResult } from "./probe.ts";

export interface Decision {
  action: "keep" | "switch" | "unpin" | "no-candidate";
  ip?: string;
  reason: string;
}

/** 排序：先论「可用档」（无超时/低丢包优先），同档内 p50 小者优先，p50 相同看 p95。 */
export function rank(results: ProbeResult[]): ProbeResult[] {
  return results.slice().sort((a, b) => {
    if (a.dead !== b.dead) return a.dead ? 1 : -1;
    if (a.timeouts !== b.timeouts) return a.timeouts - b.timeouts;
    const pa = a.p50 ?? Infinity;
    const pb = b.p50 ?? Infinity;
    if (pa !== pb) return pa - pb;
    const va = a.p95 ?? Infinity;
    const vb = b.p95 ?? Infinity;
    return va - vb;
  });
}

/**
 * 判定：
 * - 有可用候选（非 dead）且当前不是最优 → 差值 >= 阈值才切。
 * - 全部劣化时按「相对择优」：丢包少 → p50 小，只在明显更好时切。
 * - 当前无可测样本（刚启动）→ 直接采用最优候选。
 */
export function decide(
  current: ProbeResult | null,
  candidates: ProbeResult[],
  cfg: EdgePinConfig,
): Decision {
  const ranked = rank(candidates);
  const usable = ranked.find((r) => !r.dead && r.p50 !== null);
  if (!usable) {
    const rel = ranked.find((r) => r.p50 !== null);
    if (!rel) return { action: "no-candidate", reason: "所有候选都拿不到样本" };
    if (!current || current.p50 === null) return { action: "switch", ip: rel.ip, reason: `全劣化，相对择优 ${rel.ip}（p50 ${fmt(rel.p50)}）` };
    const gain = current.p50 - rel.p50;
    if (gain >= cfg.switchThresholdMs) return { action: "switch", ip: rel.ip, reason: `全劣化，相对择优 ${rel.ip}（改善 ${Math.round(gain)}ms）` };
    return { action: "keep", reason: `全劣化但差距不足阈值（${Math.round(gain)}ms）` };
  }
  if (!current || current.p50 === null) {
    return { action: "switch", ip: usable.ip, reason: `当前无可测样本，采用最优 ${usable.ip}（p50 ${fmt(usable.p50)}ms）` };
  }
  const gain = current.p50 - (usable.p50 as number);
  if (gain >= cfg.switchThresholdMs) {
    return { action: "switch", ip: usable.ip, reason: `${usable.ip} p50 ${fmt(usable.p50)}ms，比当前 ${fmt(current.p50)}ms 快 ${Math.round(gain)}ms（阈值 ${cfg.switchThresholdMs}ms）` };
  }
  return { action: "keep", reason: `当前已是优选（最优 ${usable.ip} 仅快 ${Math.round(gain)}ms，未过 ${cfg.switchThresholdMs}ms 阈值）` };
}

export function fmt(v: number | null): string {
  return v === null ? "—" : String(Math.round(v));
}
