import https from "node:https";
const ip = process.argv[2];
const t0 = Date.now();
const req = https.request({
  host: "amr-link.open-design.ai", servername: "amr-link.open-design.ai", port: 443,
  path: "/v1/models", method: "GET", agent: false,
  headers: { accept: "application/json" },
  lookup: (_h, _o, cb) => cb(null, ip, 4),
  timeout: 4000,
});
req.on("response", (res) => { console.log("RESP", res.statusCode, Date.now() - t0, "ms"); res.resume(); });
req.on("error", (e) => console.log("ERR", (e as any).code, String(e.message).slice(0, 120)));
req.on("timeout", () => { console.log("TIMEOUT"); req.destroy(); });
req.end();
setTimeout(() => process.exit(0), 6000);
