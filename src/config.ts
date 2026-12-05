// 候选池与测量口径全部沿用 DSH-CFHKoptimizer 0.3.1 的实测校准（README 第 216–246 行）。
export interface EdgePinConfig {
  /** 要钉的域名（pi 的 provider baseUrl 主机）。 */
  host: string;
  /** 探测用的路径：/v1/models 未带 key 返回 401，最快拿到响应头。 */
  path: string;
  port: number;
  /** 候选采样窗口硬上限（原插件 20s）。 */
  candidateWindowMs: number;
  /** 当前 IP 采样间隔（原插件 6s 一拍）。 */
  currentIntervalMs: number;
  /** 当前 IP 单拍采样窗口：1.2s 起，封顶 currentIntervalMs - 500。 */
  currentWindowMinMs: number;
  /** 候选并发数（原插件 2，本机放宽到 4）。 */
  candidateConcurrency: number;
  /** 样本间隔下限（原插件 50ms 候选 / 100ms 当前）。 */
  candidateSpacingMs: number;
  currentSpacingMs: number;
  /** 单样本超时。 */
  sampleTimeoutMs: number;
  /** 淘汰线：超时次数 >= 3 或丢包率 >= 7.5%。 */
  maxTimeouts: number;
  lossRateLimit: number;
  /** 切换阈值：候选最优 p50 比当前低 >= 150ms。 */
  switchThresholdMs: number;
  /** 后台自动探测（默认关闭，与原插件 autoWrite:false 同义的安全默认）。 */
  auto: boolean;
  /** 允许的机房（无 GeoIP，仅用于展示；SJC 因回源拓扑纳入）。 */
  nearRegions: string[];
}

// 162.159.128-158（偶）+ 104.26.0-14（偶）+ 104.17.128-159（整段）= 56
export function candidatePool(): string[] {
  const out: string[] = [];
  for (let i = 128; i <= 158; i += 2) out.push(`162.159.${i}.1`);
  for (let i = 0; i <= 14; i += 2) out.push(`104.26.${i}.1`);
  for (let i = 128; i <= 159; i++) out.push(`104.17.${i}.1`);
  return out;
}

export const DEFAULT_CONFIG: EdgePinConfig = {
  host: "amr-link.open-design.ai",
  path: "/v1/models",
  port: 443,
  candidateWindowMs: 20_000,
  currentIntervalMs: 6_000,
  currentWindowMinMs: 1_200,
  candidateConcurrency: 4,
  candidateSpacingMs: 50,
  currentSpacingMs: 100,
  sampleTimeoutMs: 3_000,
  maxTimeouts: 3,
  lossRateLimit: 0.075,
  switchThresholdMs: 150,
  auto: false,
  nearRegions: ["HKG", "NRT", "KIX", "ICN", "SIN", "TPE", "BKK", "MNL", "SGN", "SJC"],
};
