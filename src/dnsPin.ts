import dns from "node:dns";

let origLookup: any = null;
let origPromises: any = null;
let resolver: ((host: string) => string | undefined) | null = null;
let installed = false;
let hits = 0;
let lastHit: { host: string; ip: string; at: number } | null = null;

/** 安装（幂等）进程内的 dns.lookup 覆盖；fn 返回 undefined 时完全不干预。 */
export function installDnsPin(fn: (host: string) => string | undefined): void {
  resolver = fn;
  if (installed) return;
  installed = true;
  origLookup = dns.lookup;
  origPromises = dns.promises.lookup;

  (dns as any).lookup = function (hostname: string, options: any, callback: any) {
    const ip = resolver ? resolver(String(hostname)) : undefined;
    if (ip) {
      hits++;
      lastHit = { host: String(hostname), ip, at: Date.now() };
      if (typeof options === "function") return options(null, ip, 4);
      if (options && typeof options === "object" && options.all === true) {
        return callback(null, [{ address: ip, family: 4 }]);
      }
      return callback(null, ip, 4);
    }
    return origLookup(hostname, options, callback);
  };

  (dns.promises as any).lookup = async function (hostname: string, options: any) {
    const ip = resolver ? resolver(String(hostname)) : undefined;
    if (ip) {
      hits++;
      lastHit = { host: String(hostname), ip, at: Date.now() };
      if (options && typeof options === "object" && options.all === true) {
        return [{ address: ip, family: 4 }];
      }
      return { address: ip, family: 4 };
    }
    return origPromises(hostname, options);
  };
}

export function isInstalled(): boolean {
  return installed;
}

export function pinStats(): { hits: number; lastHit: { host: string; ip: string; at: number } | null } {
  return { hits, lastHit };
}

/** 仅供自测：临时撤销覆盖。 */
export function uninstallDnsPin(): void {
  if (!installed) return;
  (dns as any).lookup = origLookup;
  (dns.promises as any).lookup = origPromises;
  installed = false;
  resolver = null;
}
