import https from "node:https";
import tls from "node:tls";
const ip = process.argv[2];

// 1) raw TLS
const t0 = Date.now();
const socket = tls.connect({ host: ip, port: 443, servername: "amr-link.open-design.ai", timeout: 5000 }, () => {
  console.log("TLS ok", ip, Date.now() - t0, "ms", "authorized=", socket.authorized, "cn=", socket.getPeerCertificate()?.subject?.CN);
  socket.end();
});
socket.on("error", (e) => console.log("TLS err", ip, e.code, e.message));
socket.on("timeout", () => { console.log("TLS timeout", ip); socket.destroy(); });
setTimeout(() => process.exit(0), 7000);
