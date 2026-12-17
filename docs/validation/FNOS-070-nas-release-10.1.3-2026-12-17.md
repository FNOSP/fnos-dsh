---
feature: FNOS-070
acceptance: AC-01~AC-09
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.3
pluginVersion: 10.1.3
verifiedAt: 2026-12-17
status: passed
---

# FNOS-070 Release 10.1.3 真实 fnOS NAS 验收记录（2026-12-17）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，从 **10.1.2** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.3**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.3） |
| 安装方式 | fnOS 应用中心 → 手动安装 → 从电脑上传（本机临时文件服务提供 `fn-deepseek-harness-x86-v10.1.3-dsh-0.3.0-rc.2.fpk`，向文件输入注入该文件）→ 升级向导只显示 npm 镜像源 → 下一步 → 等待更新完成 |
| 产物 | 本地构建 `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins`：`apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.3-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.3-dsh-0.3.0-rc.2.fpk`（1,371,185 字节；内置插件包 `dsh-fnos.tgz` 版本 10.1.3，样式含新的禁用态规则） |
| 验收人 | agent 通过 Chrome DevTools 操作页面与 iframe 取证；NAS 只做只读查询，无 SSH 改动 |

## 发布范围自查

- `git log v10.1.2..v10.1.3 --no-merges`：`8eb81a36 feat(fnos): 完善 Web 参数、信任判定与 TLS 支持`（FNOS-070 业务改动）+ `cf144639 chore: release v10.1.3`；另有升级前工作区已有的 `eb756f8a docs(fnos): 回填 FNOS-069 真实 NAS 验收记录与测试结果`（仅文档，不属于本次业务改动）。目标版本 `10.1.3` 属于 [FNOS-070](/requirements/FNOS-070-dsh-web-settings-feedback) 的 `targetVersion`。

## 升级后状态

- `fnos-cli app status fn-deepseek-harness`：`status = "running"`，`version = "10.1.3"`。
- 打开 NAS 桌面 DeepSeek Harness：`http://192.168.0.19:5666/app/fn-deepseek-harness` iframe 加载正常，原有会话与界面可用。
- 读取网关配置接口（在 iframe 内同源 `fetch`）：`resolved.host = 192.168.124.181`、`resolved.port = 33771`、`resolved.tls = false`、`resolved.publicUrl = ""`、`web.state = "running"`；`env = { DSH_WEB_HOST: 192.168.124.181, DSH_UPSTREAM_PORT: 33771, DSH_INTRANT_IPS... }` 中 `DSH_INTRANET_IPS` 保留全部五个探测地址。菜单配置保留用户原有 `trustedHosts: "xiaomi-cn.fnos.net"`（旧格式未带 `trustedHostsExplicit`），解析结果自动补齐为 `xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1`，来源 `sources.trustedHosts = "config"`。**升级未覆盖已有配置**（FNOS-070-04、05）。

## 功能验收

### 1. 插件接口信任统一（反馈 4）

升级后在应用 iframe 内请求（非回环监听地址 `192.168.124.181:33771`、对端为内网网段）：

| 接口 | 升级前 10.1.2 | 升级后 10.1.3 |
| --- | --- | --- |
| `GET /plugins/dsh-fnos/runtime/status` | 200 | 200，`ports = { "web": 33771 }`（不再含 `gateway` 字段） |
| `GET /plugins/dsh-fnos/authorized-directories` | 403 `remote-web-origin-not-trusted` | 200，返回「存储空间2/1000/Files」等授权目录，`valid: true` |
| `GET /__fnos-gateway/control/web/config` | 200 | 200 |

TLS 模式（见第 4 节，DSH Web 以 HTTPS 运行）下再次请求 `runtime/status` 与 `authorized-directories` 均为 200。若请求带 `sec-fetch-site: cross-site`，仍被浏览器/路由拒绝（单测覆盖 `isTrustedPluginRequest` 的跨站拒绝与外部 Origin 拒绝）。符合 FNOS-070-01。

### 2. Web 参数界面（反馈 1、2、6、7、8）

- 飞牛设置左侧菜单：`授权目录 / 插件管理 / Web 参数 / 运行 / 日志`；「Web 参数」位于「插件管理」后。
- 面板标题下方仅剩一句说明「保存后重启 DSH Web，失败自动回滚。」；每项只保留一行短提示（「本机网卡的 IPv4/IPv6 地址。」「1–65535。」「逗号分隔；不带协议或路径。」「可选，仅用于公布链接。」）。
- **真实值回填**：输入框实际 `value` 为 `192.168.124.181`、`33771`、`xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1`，`placeholder` 全为空字符串；新增「对外访问地址」输入框与「TLS（HTTPS）」开关。符合 FNOS-070-06、02。
- **TLS 来源选择**：打开 TLS 开关后出现「证书来源」下拉，选项为「从电脑上传」「NAS 授权目录」。
  - 从电脑上传：选择「证书」「私钥」两个文件输入（`accept=".pem,.crt,.cer,.key"`）；上传本地测试证书 `server-cert.pem`（1151 字节）与私钥 `server-key.pem`（1708 字节）后界面只显示文件名，不回显内容。
  - NAS 授权目录：点「选择证书」弹出授权目录选择器，首层列出全部已授权目录（与「授权目录」页一致：存储空间2/1000/Files、…/fnos-fpk、@appshare/fn-deepseek-harness 等）；进入「存储空间2/1000/Files」后列出 `fygonas / win11 / 左岸` 子目录；点「上级」返回授权根列表；点关闭按钮关闭弹层。由 host 的新路由 `/plugins/dsh-fnos/authorized-directories/read-file` 读取授权目录内普通文本文件（当前用户 ACL + 大小上限 128 KB；`/etc/hosts` 等越权路径拒绝、二进制与目录拒绝 400、超限 413，单测覆盖）。符合 FNOS-070-02、03。
- **TLS + 对外访问地址保存**：输入对外访问地址 `https://nas.example.test/ui`，选择证书/私钥后点「保存」。
  - 点击后按钮即时变为 `semi-button-loading` 类且 `disabled=false`、`aria-disabled=false`（连续采样 1.32 秒确认），**执行中只显示 loading，未叠加 disabled**。
  - 约 4.8 秒后页面出现 Toast「已保存，DSH Web 已重启。」（`.semi-toast-content`），页面不再有内联成功/失败文案。
  - 读回配置：`config = { version: 1, webHost: "192.168.124.181", webPort: 33771, trustedHosts: "…", trustedHostsExplicit: true, publicUrl: "https://nas.example.test/ui/", tls: true }`；`resolved.publicUrl = "https://nas.example.test/ui/"`（尾斜杠自动补全）、`resolved.tls = true`、`resolved.tlsMaterialReady = true`、`sources` 全部为 `config`；`tls = { enabled: true, ready: true, protocol: "https" }`；`web = { state: "running", pid: 1350280 }`。**保存后按全部参数重启并生效**（FNOS-070-02）。
  - 只读 `fnos-cli file ls`：`/vol2/@appdata/fn-deepseek-harness/gateway/` 新增 `dsh-web-tls/` 与 `dsh-web.json`；`dsh-web-tls/` 中有 `server-cert.pem`（1151 字节）与 `server-key.pem`（1708 字节）。配置快照 JSON 中不含 `BEGIN CERTIFICATE` / `PRIVATE KEY`，界面不回显内容（FNOS-070-03）。
  - TLS 生效后：本机 `curl -sk https://192.168.124.181:33771/` 返回 401，明文 `http://192.168.124.181:33771/` 无监听；NAS 桌面 iframe 仍经 fnOS 网关正常打开，应用内 `runtime/status` 与 `authorized-directories` 仍为 200（400/01）。符合 FNOS-070-02、01。
  - 界面保存后 `TLS` 来源标签变为「菜单配置」，输入框回填真实值；证书文件区显示「已安装证书」，已选文件名清除（不回显旧材料，仍沿用托管证书）。符合 FNOS-070-06、03。
- **字段校验 Toast**：把监听端口改为 `70000` 点「保存」→ 250 ms 内出现 Toast「监听端口: 请填写 1–65535 的整数。」；输入保持 `70000`、未重启；未出现内联错误段落。符合 FNOS-070-07、08。

### 3. 保存失败自动回滚（TLS 场景）

在 TLS 已启用、配置为 `192.168.124.181:33771` + `https://nas.example.test/ui/` + 显式可信列表的情况下，直接向网关控制接口提交新参数 `webPort = "1"`（保留 TLS 与 publicUrl，由于与管理端口冲突 DSH Web 启动失败：`DSH Web exited with code 1`）：

- HTTP **422**（耗时约 10.0 秒），`error = "dsh-web-restart-failed"`，`message` 含「新参数无法启动 DSH Web（新参数启动失败，已恢复旧参数：DSH Web exited with code 1）；已恢复原配置与旧进程」；
- 响应快照与原配置一致：`webPort = 33771`、`publicUrl = "https://nas.example.test/ui/"`、`tls = true`、`tlsMaterialReady = true`、`protocol = "https"`、`web.state = "running"`（新 PID 1353927）。
- 回滚后应用 iframe 内 `runtime/status`、`authorized-directories` 均 200，`/web/config` 返回旧值；网关会话在重启后重新建立。符合 FNOS-070-02 回滚约束。

### 4. 关闭 TLS、切换为明文并恢复

- 通过控制接口提交 `{ webHost: "192.168.0.19", webPort: "38903", trustedHosts: "", publicUrl: "", tls: false }` → 200；`resolved.host = 192.168.0.19`、`port = 38903`、`trustedHosts = "192.168.124.181,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1"`（可信列表为空时回退到环境变量默认的全部内网网段）、`tls = false`、`config = { version: 1, webHost: "192.168.0.19", webPort: 38903 }`、`web.state = "running"`；应用内接口仍 200。
- 只读 `file ls`：`gateway/dsh-web-tls/` 已不存在（关闭 TLS 删除托管材料）；本机 `http://192.168.0.19:38903/` 返回 401，旧 `https://192.168.124.181:33771/` 无监听。符合 FNOS-070-02。
- 恢复默认提交 `{ webHost: "", webPort: "", trustedHosts: "", publicUrl: "", tls: false }` → 200；`resolved` 回到环境变量默认的真实值 `host = 192.168.124.181`、`port = 33771`、`trustedHosts = "192.168.124.181,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1"`、`publicUrl = ""`、`tls = false`、`sources.host/port/trustedHosts = "env"`、`config = { version: 1 }`、`web.state = "running"`。符合 FNOS-070-06。
- 随后通过控制接口把用户原有的自定义可信域名保存回去（`trustedHosts: "xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1"`，`tls: false`，其余空）→ 200；`resolved.trustedHosts` 为完整列表（用户显式保存的列表不被自动改写），`host = 192.168.124.181`、`port = 33771`、`publicUrl = ""`、`tls = false`、`web.state = "running"`（PID 1359764）。**验收结束时已恢复用户原有配置并关闭测试 TLS/publicUrl**；本机 `https://192.168.124.181:33771/` 无监听。
- 沿路刷新页面后再次打开「飞牛设置 → Web 参数」面板，显示恢复后的真实值，说明刷新后读取路径正常。

### 5. 运行页网关通道（反馈 9）

切到「运行」页，面板文本为：

```
DSH Web 端口 33771
网关通道 NAS 应用网关
进程号 246071
```

页面不再出现「网关端口」或 `3080`；进程列表显示网关 `node /vol2/@appcenter/fn-deepseek-harness/gateway-proxy.mjs` 与主进程 `node /vol2/.../dsh web --no-open --host 192.168.124.181 --port 33771 --trusted-host xiaomi-cn.fnos.net --trusted-host 192.168.124.181 --trusted-host 192.168.0.19 --trusted-host 172.18.0.1 --trusted-host 172.19.0.1 --trusted-host 172.20.0.1`。`runtime/status` 的 `ports` 只有 `web: 33771`，不含 `gateway`。网关只监听 Unix Socket、不占 TCP 端口已在网关源码与「无 `wizard_port` 读取」测试中确认。符合 FNOS-070-08。

### 6. 禁用态样式观察（反馈 7）

真机页面为亮色主题，`data-dsh-semi-theme` 为空（DSH 根 `body` 未设该属性，故共享包主题规则在真机上不命中，按钮外观由 Semi 默认样式决定）：保存完成并回到未修改状态（`dirty=false`）后保存按钮为 `semi-button-disabled semi-button-primary-disabled`，`opacity = 1`、颜色 `rgb(129,133,140)`、底色为浅灰。共享主题与插件样式中已补齐语义 token 的禁用态规则并通过 `packages/dsh-semi-ui` 单测（15 条）；在挂载了 `body[data-dsh-semi-theme]` 的 DSH/Semi 主题环境下（如其他插件界面/展示页）规则命中时使用 `color-mix` 品牌色 12% + `label-tertiary`、`opacity: 1`。**风险/边界**：fnOS 应用内 iframe 的 `body` 没有 `data-dsh-semi-theme`，因此本插件页面在那里的禁用态仍来自 Semi 默认样式而非共享语义规则；这是既有主题挂载方式（FNOS-069 之前即如此），本轮未改动主题注入根因，亮暗主题下该禁用态对比度需后续单独核查。

### 7. 登录回调与 CLI 连接器（反馈 10）

- 上游 `@deepseek-ai/dsh-deepseek-account/src/protocol.ts` 的 `loginOrigin` 仅接受 `http://localhost|127.0.0.1|[::1]:<非 0 端口>`；Web 账号客户端传 `window.location.origin`；平台 `auth_init` 同样只接受回环回调。真机上看到的 `http://127.0.0.1:<端口>` 来自本应用插件的 `patchCallbackOrigin`（`account-login-relay.ts`）与粘贴中继。插件/网关不能安全地把回调改成 NAS 地址（用户电脑上的 127.0.0.1 不指向 NAS；浏览器 302 跳转也不受插件拦截），未绕过上游协议。
- 官方 CLI 连接器（飞书、企业微信等）不使用本地回环回调，走设备码/扫码/HTTPS 授权链接，不受影响。
- Codex、Claude Code 等第三方 CLI 的 `localhost:1455` 等回调由第三方 CLI 自己生成，DSH/网关无法通用改写；可用其官方设备码登录或用户侧 `ssh -L` 端口转发。本轮未自动改动第三方 CLI；最终方案选择已在交付回复中询问用户。

## 发现与备注

- **BUG-070-01（已修复并回归）**：TLS 启用后网关到上游的会话换取请求把 `Host` 写成了 `https://<host>:<port>`；上游 `requestAudience` 要求 `Host` 为裸权威（`host:port`），会导致 HTTPS 上游下 `exchange` 永远拿不到正确的会话 Cookie。已改为始终发送裸权威并让测试桩断言 `req.headers.host` 等于 `host:port`、`set-cookie` 名按 `https://` 协议派生；随后真机 TLS 保存与页面访问通过（200）。
- 真机 iframe 里 `body[data-dsh-semi-theme]` 未设置，禁用态显示 Semi 默认浅灰而非共享语义规则（见第 6 节），作为已知边界保留。

## 结论

升级 10.1.2 → 10.1.3 后，原有菜单配置与用户自定义可信域名保留并补齐全部内网网段；Web 参数全量字段（`--public-url`、TLS 证书/私钥）可从界面与网关控制接口保存生效，失败自动回滚；DOM 真实值回填、精简文案、Toast、loading 行为符合反馈；运行页不再显示虚假的网关端口；非回环监听下插件接口 403 已修复。`docs/requirements/FNOS-070-dsh-web-settings-feedback.md` 标记为已验收；`docs/plans/PLAN-FNOS-070-dsh-web-settings-feedback.md` 标记为已完成；测试用例文档回填包级与真机结果。登录回调按上游协议保持中继方案，第三方 CLI 方案待用户选择。
