---
id: FNOS-070
title: FNOS-070 DSH Web 参数菜单反馈迭代
description: 按 10.1.2 用户反馈完善 Web 参数菜单：文案精简、补齐 DSH Web 全部启动参数（public-url 与 TLS 证书上传）、安装/升级保留用户配置、多网段可信地址默认全覆盖、默认真实值回填、按钮 loading/禁用样式、接口反馈改 Toast、修正运行页「网关端口」语义、修复非回环上游下插件接口 403 并统一信任判定；核实登录回调与 CLI 连接器的回环地址问题。
status: accepted
owner: tnnevol
targetVersion: 10.1.3
lastVerified: 2026-12-17
---

# FNOS-070 DSH Web 参数菜单反馈迭代

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-070 |
| 提出日期 | 2026-12-16 |
| 需求状态 | 已验收（2026-12-17 真实 NAS 10.1.2 → 10.1.3 升级验收；证据见[验收记录](/validation/FNOS-070-nas-release-10.1.3-2026-12-17)） |
| 关联计划 | [PLAN-FNOS-070 DSH Web 参数菜单反馈迭代](/plans/PLAN-FNOS-070-dsh-web-settings-feedback) |
| 影响应用 | `fn-deepseek-harness`（FPK）、`@tnnevol/dsh-fnos`、`@tnnevol/fnos-gateway`、`@tnnevol/dsh-plugin-kit`、`@tnnevol/dsh-semi-ui` 及三个账号插件 |
| 目标版本 | 10.1.3（10.1.x 修复批次，patch） |

## 需求背景

10.1.2 发布的 Web 参数菜单收到十条反馈：说明文案过多；DSH Web 支持的 `--public-url` 与 TLS 证书/私钥没有入口；重新安装或升级会覆盖已有默认配置；把监听地址改为内网地址后，插件接口（如授权目录）返回 403 `remote-web-origin-not-trusted`，而自动反代接口正常；多网段 NAS 与老用户配置只识别一个网段；输入框默认值只以 placeholder 呈现；保存按钮执行中变成 disabled 而不是 loading，禁用态配色也不符合规范；成功/失败在页面里增加文案而不是用 Toast；运行页「网关端口」一直显示 3080；改为内网监听后官方账号登录与 CLI 连接器的授权回调仍是 127.0.0.1。

## 调研结论

| 结论 | 出处 | 影响功能 | 状态 |
| --- | --- | --- | --- |
| DSH Web 全部用户可配启动参数为 `--host`、`--port`、`--trusted-host`（可重复）、`--public-url`、`--tls-cert`、`--tls-key`；`--no-open` 是固定传参，不需要用户配置 | 上游 `dsh-web-app/src/startup.ts` | FNOS-070-02 | 已核实 |
| `--public-url` 只影响公布的访问地址（打印、打开、runtime-context、`DSH_WEB_URL`），不增加 Host 信任；必须是绝对 http(s) URL，不能带 query/fragment/凭据/空白 | 上游 `dsh-web-app/src/public-url.ts`、`src/index.ts` | FNOS-070-02 | 已核实 |
| TLS 证书与私钥必须成对，均为 PEM；上游在监听前读取并校验配对，失败直接拒绝启动 | 上游 `dsh-host-webserver/src/index.ts` | FNOS-070-02 | 已核实 |
| 上游 `/api` 的信任栅栏由 `client-connection` 的 `webserver/authorize` 钩子统一执行：Host 须为回环、绑定地址或 `trustedHosts`；`sec-fetch-site: cross-site` 拒绝；有 Origin 必须与 Host 同权威；**无 Origin 时只要求 Host 可信，不要求对端回环** | 上游 `dsh-client-connection/src/api-request-trust.ts`、`rpc-host.ts` | FNOS-070-01 | 已核实 |
| 网关把 Host/Origin 改写为当前上游权威；当监听地址为非回环内网 IP 时，网关到 DSH 的连接源地址是该内网 IP，不是 127.0.0.1。插件自己的同源判定在无 Origin 时要求回环对端，故自返回 403；自动反代接口走 DSH 自身栅栏，因此正常 | `packages/fnos-gateway/src/middleware/request-headers.ts`、`plugins/dsh-fnos-plugin/src/host/authorized-directories.ts`、真机 10.1.2 现场（授权目录 403、运行状态/网关配置 200） | FNOS-070-01 | 已核实 |
| 三个账号插件（Codex Auth / OpenCode / ZCode）沿用同一类 `localPeer` 判定，非回环上游同样误拒 | `plugins/dsh-*/src/host/*routes.ts` | FNOS-070-01 | 已核实 |
| 运行页「网关端口」3080 取自环境变量 `wizard_port`，不是网关监听；网关只监听 Unix Socket，不占 TCP 端口 | `plugins/dsh-fnos-plugin/src/host/runtime-status.ts`、`packages/fnos-gateway/src/server/gateway-server.ts` | FNOS-070-09 | 已核实 |
| 官方账号登录 `loginOrigin` 只接受 `http://localhost|127.0.0.1|[::1]:<端口>`，平台 `auth_init` 同样只接受回环回调；没有公开配置可改为 NAS 地址。当前 127.0.0.1 回调来自 fnOS 插件主动改写（`patchCallbackOrigin`）与粘贴中继 | 上游 `dsh-deepseek-account/src/protocol.ts`、`src/index.ts`；`plugins/dsh-fnos-plugin/src/host/account-login-relay.ts` | FNOS-070-10 | 已核实 |
| 官方 CLI 连接器（飞书、企业微信等）使用设备码/扫码/HTTPS 授权链接，`CliAccountRuntime` 只接受 HTTPS 的 `authorizationHosts`；Codex/Claude Code 等第三方 CLI 的 localhost 回调由第三方 CLI 自身生成，DSH/网关无法通用改写 | 上游 `dsh-cli-account/src/runtime.ts`、npm 包 `dsh-feishu`/`dsh-wecom`；OpenAI/Anthropic 官方文档 | FNOS-070-10 | 已核实 |
| 共享主题只覆盖了部分按钮变体的禁用态；UI 规范要求执行中只给 `loading`、不与 `disabled` 同时给，禁用态使用语义变量且 `opacity: 1` | `docs/charter/plugin-ui-standards.md`、`packages/dsh-semi-ui/src/theme.scss` | FNOS-070-07 | 已核实 |

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-070-01 | P0 | 插件接口信任判定统一 | 监听地址为内网 IP 时，授权目录、文件打开校验、运行状态、网关反代、依赖修复、登录中继及三个账号插件的同源接口不再 403；跨站与外部 Origin 仍拒绝 | 已验收 |
| FNOS-070-02 | P0 | Web 参数全量支持 | 菜单可配置监听地址、端口、可信访问地址、对外访问地址（`publicUrl`）与 TLS（开启/关闭、证书与私钥）；保存后按全部参数重启，失败回退并恢复原配置与证书 | 已验收 |
| FNOS-070-03 | P0 | TLS 证书来源选择 | TLS 提供使用选择器与来源选择：从电脑上传 PEM 文件，或从 NAS 已授权目录选择证书文件；私钥不出现在界面明文中；证书与私钥必须成对且匹配 | 已验收 |
| FNOS-070-04 | P0 | 安装/升级保留用户配置 | 重新安装或升级不再覆盖已存在的合法环境默认值；菜单配置始终保留；缺失或非法的键才用本次探测补齐 | 已验收 |
| FNOS-070-05 | P0 | 多网段默认可信 | 默认可信访问地址包含探测到的全部内网 IP；老环境默认值或旧菜单配置缺少新探测网段时自动补齐（用户显式保存的完整列表不被改写） | 已验收 |
| FNOS-070-06 | P0 | 默认真实值回填 | 输入框直接显示当前生效的真实值（可复制），不依赖 placeholder；恢复默认回到探测/环境默认的真实值 | 已验收 |
| FNOS-070-07 | P1 | 文案与状态反馈 | 说明文案精简；成功/失败等接口反馈用 Toast，不在页面堆叠状态文案；保存类按钮执行中只显示 loading，禁用态配色符合规范且亮暗主题可读 | 已验收 |
| FNOS-070-08 | P1 | 运行页通道显示 | 「网关端口 3080」改为真实语义（NAS 应用网关 / Unix Socket），不再读取 `wizard_port`，不展示不存在的 TCP 端口 | 已验收 |
| FNOS-070-09 | P0 | 登录回调与 CLI 连接器结论 | 文档与回复说明 127.0.0.1 来源、上游限制与可选项；无法在插件/网关层安全自动修复的部分向用户询问选择 | 已交付结论，待用户选择第三方 CLI 方案 |

## 行为约束

- 安装/升级只补缺失或非法键：`dsh-web.env` 已存在且带代际标记时保留合法 `DSH_WEB_HOST`、`DSH_UPSTREAM_PORT`、`DSH_TRUSTED_HOSTS`；`DSH_INTRANET_IPS` 与可信地址合并本次新探测到的内网网段（保留既有条目顺序，新增条目追加在后）。
- 菜单配置 `dsh-web.json` 由网关独占写入；安装/升级脚本不触碰。没有 `trustedHostsExplicit: true` 的旧菜单配置在解析时合并探测到的内网 IP；新界面保存时写入 `trustedHostsExplicit: true`，此后以用户保存的列表为准。
- 环境变量默认值始终合并 `DSH_INTRANET_IPS` 中的全部内网地址作为默认可信地址。
- TLS 托管文件位于 `dsh-web.json` 同目录的 `dsh-web-tls/`（证书 `server-cert.pem`、私钥 `server-key.pem`，权限 0600，目录 0700）；快照只返回是否启用与是否就绪，不返回私钥或证书内容。
- 保存顺序：先写托管证书与配置，再切换上游并重启 DSH Web；任何一步失败恢复旧配置、旧证书文件与旧上游。TLS 启用时网关到上游使用 HTTPS（自签证书不做 CA 校验），Host/Origin 改写为 `https://` 权威。健康检查接受自签证书。
- `publicUrl` 校验与上游一致（绝对 http/https、无空白/控制字符、无 query/fragment/凭据、自动补尾 `/`），只用于公布地址，不增加信任。
- 信任判定对齐上游 `isTrustedApiRequest`：`sec-fetch-site: cross-site` 拒绝；有 Origin 必须与 Host 同权威（http/https、只比权威）；无 Origin 时宿主栅栏已保证 Host 为回环/绑定地址/可信地址，插件只拒绝缺失或非法 Host；回环直连保持兼容。`x-forwarded-*` 始终不参与判定。
- 运行状态契约移除 `gateway` 端口字段；界面显示「网关通道：NAS 应用网关」。
- 登录回调不绕过上游协议校验：官方账号登录继续使用现有插件回环中继与粘贴授权码；第三方 CLI 使用其设备码/粘贴/端口转发方案，最终选择交由用户确认。

## 不在本次范围内

- 修改上游 DSH 的 `loginOrigin` 或平台 OAuth 白名单。
- 把 `--no-open` 暴露为菜单项。
- 在网关引入新的 TCP 监听端口。
