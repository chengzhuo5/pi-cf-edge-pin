import dns from "node:dns";
import fs from "node:fs";
import { DEFAULT_CONFIG, candidatePool } from "../src/config.ts";
import { probeIp, scanPool } from "../src/probe.ts";

const cfg = DEFAULT_CONFIG;
const pool = candidatePool();

const sysIp = await new Promise<string>((res, rej) =>
  dns.lookup(cfg.host, (e, a) => (e ? rej(e) : res(a as unknown as string))),
);
console.log("system DNS edge:", sysIp, "| pool size:", pool.length);

const results = await scanPool(cfg, pool, (done, total, r) => {
  if (done % 8 === 0 || done === total) console.log(`  ${done}/${total} ${r.ip} p50=${r.p50 === null ? "-" : Math.round(r.p50)}`);
});
const sysRes = await probeIp(sysIp, cfg);

const alive = results.filter((r) => !r.dead && r.p50 !== null).sort((a, b) => (a.p50! - b.p50!));
const out = { at: new Date().toISOString(), host: cfg.host, sysIp, sysResult: sysRes, top: alive.slice(0, 15), dead: results.filter((r) => r.dead).length };
fs.writeFileSync("_tools/fullscan.json", JSON.stringify(out, null, 2));

console.log("\n=== system edge ===");
console.log(sysIp, "p50", Math.round(sysRes.p50 ?? -1), "p95", Math.round(sysRes.p95 ?? -1), "loss", Math.round(sysRes.lossRate * 100) + "%");
console.log("\n=== top 10 candidates ===");
for (const r of alive.slice(0, 10)) {
  const gain = (sysRes.p50 ?? Infinity) - (r.p50 as number);
  console.log(r.ip.padEnd(16), "p50", Math.round(r.p50!), "p95", Math.round(r.p95 ?? -1), "loss", Math.round(r.lossRate * 100) + "%", "gain", Math.round(gain) + "ms");
}
console.log("\ndead candidates:", out.dead, "/", results.length);
