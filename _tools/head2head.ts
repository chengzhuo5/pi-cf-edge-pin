import https from "node:https";
import { performance } from "node:perf_hooks";
const HOST = "amr-link.open-design.ai";
const PATH = "/v1/models";
const ips = process.argv.slice(2);

function one(ip: string, agent: any): Promise<number | null> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const fin = (v: number | null) => { if (!done) { done = true; resolve(v); } };
    const req = https.request({ host: ip, servername: HOST, port: 443, path: PATH, method: "GET", agent,
      headers: { host: HOST, accept: "application/json" }, timeout: 6000 },
      (res) => { res.on("data", () => {}); res.on("end", () => fin(performance.now() - t0)); res.resume(); });
    req.on("error", () => fin(null));
    req.on("timeout", () => { req.destroy(); fin(null); });
    req.end();
  });
}

async function run(ip: string, keepAlive: boolean, n = 10) {
  const agent = keepAlive ? new https.Agent({ keepAlive: true, maxSockets: 1 }) : false;
  const arr: number[] = [];
  for (let i = 0; i < n; i++) { const v = await one(ip, agent); if (v !== null) arr.push(v); }
  if (keepAlive) agent.destroy();
  const sorted = arr.sort((a, b) => a - b);
  const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.5)] : null;
  console.log(ip.padEnd(15), keepAlive ? "keep-alive" : "new-conn  ", "n=" + arr.length, "p50=" + (p50 ? Math.round(p50) : "-"), "min=" + Math.round(sorted[0] ?? -1), "max=" + Math.round(sorted[sorted.length - 1] ?? -1));
}

for (const ip of ips) await run(ip, false);
for (const ip of ips) await run(ip, true);
