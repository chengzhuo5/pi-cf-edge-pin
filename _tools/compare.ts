import dns from "node:dns";
import https from "node:https";
import http from "node:http";
import { performance } from "node:perf_hooks";

const HOST = "amr-link.open-design.ai";
const PATH = "/v1/models";
const REAL = "162.159.128.1";

const sysIp = await new Promise<string>((res, rej) =>
  dns.lookup(HOST, (e, a) => (e ? rej(e) : res(a as unknown as string))),
);

function one(target: { host: string; ip?: string }, agent: any): Promise<number | null> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const fin = (v: number | null) => { if (!done) { done = true; resolve(v); } };
    const req = https.request({
      host: target.host,
      servername: HOST,
      port: 443,
      path: PATH,
      method: "GET",
      agent,
      headers: { host: HOST, accept: "application/json" },
      timeout: 6000,
    }, (res) => { res.on("data", () => {}); res.on("end", () => fin(performance.now() - t0)); res.resume(); });
    req.on("error", () => fin(null));
    req.on("timeout", () => { req.destroy(); fin(null); });
    req.end();
  });
}

async function run(label: string, target: any, agent: any, n = 8) {
  const arr: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = await one(target, agent);
    if (v !== null) arr.push(v);
  }
  const sorted = arr.sort((a, b) => a - b);
  const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.5)] : null;
  console.log(label.padEnd(34), "n=" + arr.length, "p50=" + (p50 ? Math.round(p50) : "-"), "min=" + (sorted.length ? Math.round(sorted[0]) : "-"), "max=" + (sorted.length ? Math.round(sorted[sorted.length - 1]) : "-"));
}

// A: 系统 fake-ip 路径，每次新建连接（含握手）
await run("A sys(fake-ip) new-conn", { host: sysIp }, false);
// B: 真实边缘 IP，每次新建连接
await run("B real-edge new-conn", { host: REAL }, false);
// C: fake-ip，复用连接（keep-alive）
const ka1 = new https.Agent({ keepAlive: true, maxSockets: 1 });
await run("C sys(fake-ip) keep-alive", { host: sysIp }, ka1);
// D: 真实边缘，复用连接
const ka2 = new https.Agent({ keepAlive: true, maxSockets: 1 });
await run("D real-edge keep-alive", { host: REAL }, ka2);
console.log("sysIp=" + sysIp);
