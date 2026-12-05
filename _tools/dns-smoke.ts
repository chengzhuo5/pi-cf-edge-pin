import { installDnsPin, pinStats } from "../src/dnsPin.ts";

const HOST = "amr-link.open-design.ai";
let pinned = process.argv[2] ?? null;
installDnsPin((h) => (pinned && h.toLowerCase() === HOST ? pinned : undefined));

async function hit(n: number) {
  const arr: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = Date.now();
    const res = await fetch("https://" + HOST + "/v1/models", { headers: { accept: "application/json" } });
    await res.text();
    arr.push(Date.now() - t0);
  }
  return arr;
}

const a = await hit(4);
console.log("pinned=", pinned, "status times", a.join(","), "hits", pinStats().hits, "lastHit", JSON.stringify(pinStats().lastHit));

pinned = null;
const b = await hit(4);
console.log("unpinned times", b.join(","), "hitsTotal", pinStats().hits);
