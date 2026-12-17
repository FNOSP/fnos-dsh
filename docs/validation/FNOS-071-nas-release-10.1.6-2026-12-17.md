---
feature: FNOS-071
acceptance: AC-01~AC-03
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.6
pluginVersion: 10.1.6
verifiedAt: 2026-12-17
status: partial
---

# FNOS-071 Release 10.1.6 真实 fnOS NAS 验收记录（2026-12-17）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，经应用中心「手动安装 → 从电脑上传」依次升级：10.1.3 → 10.1.4 → 10.1.5 → **10.1.6**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.6） |
| 安装方式 | fnOS 应用中心 → 手动安装 → 从电脑上传（本机临时文件服务提供 FPK，向文件输入注入该文件）→ 升级向导 → 下一步 → 等待更新完成；每次升级前用只读 `fnos-cli app status` 确认版本 |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.6-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.6-dsh-0.3.0-rc.2.fpk`（1,372,787 字节） |
| 验收人 | agent 通过 Chrome DevTools 操作页面与 iframe 内同源 `fetch` 取证；NAS 只做只读查询（`fnos-cli app status` / `file ls`），无 SSH 改动 |

## 发布范围自查

- `git log v10.1.3..v10.1.6 --no-merges` 的业务提交：`3958e7f7 fix(fnos): 账号登录中继适配非回环监听与 TLS`、`75548236 fix(fnos): 修正账号登录宿主发起路径的客户端元数据`、`25cee2c2 fix(fnos): 账号登录取消按 attemptId 调用官方 cancelSignIn` 与两条文档提交，全部属于 FNOS-071；三个版本均为 patch（10.1.4 → 10.1.5 → 10.1.6），原因是真机逐版发现阻塞缺陷需换号重装，符合发布批次的装机验证 patch 规则。目标版本 `10.1.6` 与需求文档 `targetVersion` 一致。
- 10.1.4 的 FPK 已装上真机；修复 `login-start` 元数据后重新构建的同号 10.1.4 FPK 被应用中心拒绝（「已安装相同或更高版本」），因此以 10.1.5 装机复测；10.1.5 又暴露取消登录缺陷，故以 10.1.6 装机复测并作为最终验收版本。

## 升级后状态（10.1.6）

- `fnos-cli app status fn-deepseek-harness`：`status = "running"`，`version = "10.1.6"`。
- Web 配置文件未被升级覆盖：Web 参数保持用户配置 `webHost = 192.168.0.19`、`webPort = 33771`、`trustedHosts = "xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,deepseek-xiaomi.tnnevol.cn"`、`trustedHostsExplicit = true`、`publicUrl = "https://deepseek-xiaomi.tnnevol.cn/"`、`tls = false`（未写 `tls` 字段）。
- `GET /plugins/dsh-fnos/runtime/status` → 200，`pid = 1853296`，`ports = { "web": 33771 }`；`resolved.host = 192.168.0.19`（**非回环监听**）、`protocol = "http"`。

## 验收结果

### AC-01（FNOS-071-01）非回环监听下回调中继到达官方监听器

| 步骤（均在 NAS 应用 iframe 内同源 `fetch`） | 结果 |
| --- | --- |
| 10.1.3 时（修复前）`POST /plugins/dsh-fnos/account/login-relay` 带无效 `code/state` | 502 `{"error":"callback-unreachable","message":"fetch failed"}`（复现根因：中继连 `127.0.0.1:33771`，但 DSH 只监听内网 IP） |
| 10.1.6 且监听 `192.168.0.19:33771`，先 `POST /account/login-start` 再等待 `login-state` | `login-start` → 200 `{"authorizeUrl":"https://platform.deepseek.com/dsh/authorize?authorize_id=…"}`；`login-state` → `{"phase":"waiting-browser","attemptId":"b8c17feb-…","authorizeUrl":"…"}` |
| 进行中尝试下 `POST /account/login-relay` 带无效 `code/state` | **200 `{"ok":false,"upstreamStatus":400}`**。官方回调监听器按 `Host` 与 `callbackOrigin` 精确匹配后才认领该请求并校验 `state`；无效 state 被其以 400 拒绝，证明中继在非回环监听下确实到达官方 `/oauth/callback` 监听器（不是 404/502）。 |
| `POST /account/login-cancel` → 读 `login-state` | 200 `{"ok":true}`；`login-state` → `{"phase":"cancelled","attemptId":"b8c17feb-…"}` |
| 立即再次 `POST /account/login-start` → 读 `login-state` | 200；`phase = "waiting-browser"`，**新 attemptId `69b488c9-…`**（不再复用已取消的旧尝试）；再次取消后 `phase = "cancelled"` |

### AC-02（FNOS-071-02）修改监听端口后登录实时使用新端口

| 步骤 | 结果 |
| --- | --- |
| `POST /__fnos-gateway/control/web/config` 仅把 `webPort` 从 `33771` 改为 `38907`（其余字段保持原值，`x-trim-isadmin: true`） | 200；`resolved = { host: "192.168.0.19", port: 38907, protocol: "http" }`；`web = { state: "running", pid: 1897244 }` |
| 重新加载 iframe 后读 `runtime/status` | 200，`pid = 1897244`，`ports = { "web": 38907 }`（新端口生效） |
| `POST /account/login-start` → `login-state` | 200，`phase = "waiting-browser"`，新 `attemptId = 91ef537f-…`，`authorizeUrl` 由平台生成（`https://platform.deepseek.com/dsh/authorize`） |
| `POST /account/login-relay` 带无效 `code/state` | 200 `{"ok":false,"upstreamStatus":400}`（中继用新端口到达官方监听器） |
| `POST /account/login-cancel` → `login-state` | `{"ok":true}` → `phase = "cancelled"`，同一 `attemptId` |

### AC-01（TLS 分支）HTTPS 自签监听下回调中继

| 步骤 | 结果 |
| --- | --- |
| `POST /__fnos-gateway/control/web/config` 带测试自签证书/私钥（包内测试夹具 `server-cert.pem` 1151 字节、`server-key.pem` 1708 字节）且 `tls: true` | 200；保存响应 `tls = { enabled: true, ready: true, protocol: "https" }`、`resolved.tls = true`、`tlsMaterialReady = true`、`web = { state: "running", pid: 1908641 }` |
| 稍后重新读取配置并重新加载 iframe | `tls = { enabled: true, ready: true, protocol: "https" }`、`resolved = { host: "192.168.0.19", port: 33771, tls: true, tlsMaterialReady: true }`、`web = { state: "running", pid: 1910469 }`；`runtime/status` 200，`ports = { "web": 33771 }` |
| `POST /account/login-start` → `login-state` | 200，`phase = "waiting-browser"`，`attemptId = 5bee1b5d-…`，`authorizeUrl` 为平台地址 |
| `POST /account/login-relay` 带无效 `code/state` | **200 `{"ok":false,"upstreamStatus":400}`**（HTTPS 自签监听下中继成功到达官方监听器；502/证书错误均未出现） |
| `POST /account/login-cancel` → `login-state` | `{"ok":true}` → `phase = "cancelled"` |

### 缺陷发现与修复验证（迭代记录）

- **10.1.4 首次装机**：中继可达（无进行中尝试时返回 `upstreamStatus:404`，与官方监听器未登记一致）；但 `POST /account/login-start` 返回 500 `{"error":"start-sign-in-failed","message":"Cannot read properties of undefined (reading 'toLowerCase')"}` → 定位 BUG-071-02（宿主直调路由把来源字符串当作 `AccountClientMetadata`）。
- **10.1.5 装机**：`login-start` 返回 200 且 `login-state` 为 `waiting-browser`；`login-relay` 200 `upstreamStatus:400`。但调用 `login-cancel` 返回 `{ok:true}` 后 `login-state` 仍为 `waiting-browser`、同一 `attemptId`、同一 `authorizeUrl` → 定位 BUG-071-03（官方服务只有 `cancelSignIn(attemptId)`，无参 `cancel?.()` 被可选链静默吞掉）。
- **10.1.6 装机**：上述取消与再次登录流程通过（见 AC-01 表）；BUG-071-02 与 BUG-071-03 均确认修复。

### 验收后恢复原配置

调用同一控制路由写回用户原配置：`webHost: "192.168.0.19"`、`webPort: "33771"`、`trustedHosts: "xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,deepseek-xiaomi.tnnevol.cn"`、`publicUrl: "https://deepseek-xiaomi.tnnevol.cn/"`、`tls: false`。重新加载 iframe 后读回：`config` 与上述一致（无 `tls` 字段），`resolved = { host: "192.168.0.19", port: 33771, tls: false, tlsMaterialReady: false, publicUrl: "https://deepseek-xiaomi.tnnevol.cn/" }`，`tls = { enabled: false, ready: false, protocol: "http" }`，`web = { state: "running", pid: 1913727 }`。只读 `fnos-cli file ls /vol2/@appdata/fn-deepseek-harness/gateway` 仅列出 `dsh-web.json`、`web.token`、`path-allowlist.json`（托管证书目录 `dsh-web-tls/` 已随关闭 TLS 移除）。所有测试性登录尝试均已取消，最终状态为 `cancelled`。

## 包级验证（最终代码 10.1.6）

- `pnpm --filter @tnnevol/dsh-fnos typecheck` 通过。
- `eslint`（改动文件 `account-login-relay.ts`、`authorized-directories.ts`、两份测试）通过。
- `pnpm --filter @tnnevol/dsh-fnos test`：**64 文件 / 1007 条通过**。其中 `tests/client/account-login.spec.ts` 40 条（目标解析、实际 HTTP 与 HTTPS 自签投递、Host 回环权威、SSH 权威覆盖与非法回退、attempt 权威记录、取消尝试、login-start 元数据、静态契约）；`tests/host/session-log-export-source.spec.ts` 8 条（含非回环直连、IPv6 方括号、TLS 自签真实服务取数）。
- `pnpm --filter @tnnevol/dsh-fnos build` 通过。
- 全仓 `pnpm run check -- --all`：**27 任务全部成功、退出码 0**（SDD 70 需求 / 70 计划 / 59 测试文档；i18n 9 语言 × 22 键；含 VitePress 文档站构建）。

## 未覆盖与边界

- **完整真实账号授权闭环未由自动化完成**：需要用户在浏览器打开平台授权页、用真实账号登录并粘贴回调地址；本轮验证到登录发起返回真实平台 `authorizeUrl`、`waiting-browser` 状态、中继在实际内网监听与 TLS 下均到达官方回调监听器并用官方 `Host`/`state` 校验（400）确认。最终换取凭据与「已登录」状态待用户实际登录确认。
- **会话日志导出到 NAS** 在真机界面未点击验证；仅包级单测覆盖（本地真实自签 HTTPS 服务返回 zip/404）。
- 10.1.4 的第二个同号构建未被安装（应用中心拒绝同版本重装），真机最终以 10.1.6 为准。
- 第三方 CLI（Codex / Claude Code 等）的 localhost 回调不在本次范围内，仍按其官方设备码或 SSH 端口转发方式使用。
