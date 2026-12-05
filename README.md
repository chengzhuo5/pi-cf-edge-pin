# pi-cf-edge-pin

进程内钉住 Cloudflare 优选边缘 IP —— **不改 hosts、不开端口、不动 `models.json`**。

来源:DSH 插件 `@local/dsh-cf-pin` 0.3.1(https://github.com/ft5191306/DSH-CFHKoptimizer)的口径,路由机制改为对 `node:dns` 的 `lookup` 覆盖。

## 原理

1. 探测 `amr-link.open-design.ai` 的 56 个 CF 边缘候选(162.159.128-158 偶段 + 104.26.0-14 偶段 + 104.17.128-159 全段),TLS 用 `servername = amr-link.open-design.ai`、证书按该域名校验(**证书闸门**,失败即进 blocklist)。
2. 每个候选一个采样窗(默认 20s),按「超时 ≥3 或丢包 ≥7.5%」判死;存活者先按档再按 p50 排序,p95 作 tiebreak。
3. 当前 IP 6s 一拍(窗口 1.2s 起,封顶「间隔−500ms」);最优候选 p50 比当前快 ≥150ms 才切。
4. 切换 = 修改扩展内的 `resolvedIp`;`dns.lookup` 被替换后,发往该域名的**新建连接**解析到新 IP,SNI / Host / 证书校验完全不变(实测 `authorized=true, CN=open-design.ai`)。
5. 已建立的 keep-alive 连接不受影响,会在 undici 的空闲超时(数秒)后自然关闭,下一次请求才走新边缘。

## 命令

```
/cfpin                      状态（固定 IP / 命中次数 / 最近排名）
/cfpin scan [--quick]       全池扫描并给判定,默认不落地
/cfpin scan --apply         扫描并直接落地判定
/cfpin apply                扫描 + 落地
/cfpin pin <ipv4>           手动钉某个 IP（先过证书闸门与 6s 试测）
/cfpin unpin                撤销固定,回到系统 DNS
/cfpin auto on|off          后台探测（6s 监控 + 150s 候选轮）,默认 off
/cfpin test                 进程内验证:一次真实请求,报告 DNS 覆盖命中次数与用时
/cfpin blocklist            证书失败被永久排除的 IP
```

状态文件:`~/.pi/agent/cf-edge-pin.json`(pinnedIp / 最近扫描 / blocklist / 切换历史)。


## 本机实测(2026-12-05)

环境:Clash Verge / verge-mihomo 以 TUN 模式接管 0.0.0.0/0,系统 DNS 返回 fake-ip 198.18.0.235。

| 路径 | 每次新建连接 p50 | keep-alive 复用 p50 |
|---|---|---|
| 系统 DNS(fake-ip → Clash 规则) | **473ms** | **309ms** |
| 真实 CF 边缘 162.159.128.1 | **213ms** | **68ms** |

- 全池扫描(56 候选、20s 窗口、并发 4):存活 56/56,前 12 名 p50 全在 217–221ms,差异来自 Clash 路由而非边缘离散度。
- 稳态收益约 **241ms/请求**(309 → 68),不是握手一次性开销 —— keep-alive 下差值仍成立。

## 口径说明

- 采样窗口、淘汰线、排序规则、150ms 阈值、SJC 纳入理由,全部沿用原仓库 README 第 216–246 行的实测校准,未自拟。
- 与原插件的差异:不写 hosts、不做 web UI;档位只区分「可用 / 不可用」(原插件用 GeoIP 区分近端机房与 SJC,本机无 GeoIP 数据)。

## 自测

```
node _tools/smoke.ts 104.17.128.1 162.159.138.1   # 单窗口探测
node _tools/dns-smoke.ts 162.159.138.1            # DNS 覆盖 + fetch 验证
```
