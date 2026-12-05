import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface CfPinState {
  pinnedIp: string | null;
  pinnedAt: number | null;
  auto: boolean;
  lastScanAt: number | null;
  lastScan: Array<{ ip: string; p50: number | null; p95: number | null; lossRate: number; dead: boolean }>;
  blocklist: string[];
  history: Array<{ at: number; from: string | null; to: string; reason: string }>;
}

export function statePath(): string {
  return path.join(os.homedir(), ".pi", "agent", "cf-edge-pin.json");
}

const EMPTY: CfPinState = {
  pinnedIp: null, pinnedAt: null, auto: false, lastScanAt: null, lastScan: [], blocklist: [], history: [],
};

export function loadState(): CfPinState {
  try {
    const raw = fs.readFileSync(statePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<CfPinState>;
    return { ...EMPTY, ...parsed };
  } catch {
    return { ...EMPTY };
  }
}

export function saveState(s: CfPinState): void {
  const p = statePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(s, null, 2), "utf8");
}
