import { DEFAULT_CONFIG } from "../src/config.ts";
import { probeIp } from "../src/probe.ts";

const ips = process.argv.slice(2);
const cfg = { ...DEFAULT_CONFIG, candidateWindowMs: 5000, sampleTimeoutMs: 3000 };
const out = [];
for (const ip of ips) {
  const r = await probeIp(ip, cfg, 5000);
  out.push(r);
  console.log(
    ip.padEnd(18),
    "n=" + r.samples,
    "ok=" + r.ok,
    "to=" + r.timeouts,
    "lost=" + r.lost,
    "cert=" + r.certFails,
    "p50=" + (r.p50 === null ? "-" : Math.round(r.p50)),
    "p95=" + (r.p95 === null ? "-" : Math.round(r.p95)),
    r.dead ? "DEAD" : "ok-tier",
  );
}
const best = out.filter((r) => !r.dead && r.p50 !== null).sort((a, b) => (a.p50! - b.p50!))[0];
console.log("BEST", best ? best.ip + " " + Math.round(best.p50!) + "ms" : "none");
