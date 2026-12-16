---
id: PLAN-FNOS-069
title: PLAN-FNOS-069 DSH Web 运行参数统一管理
description: 在 fnos-gateway 新增共享的 DSH Web 配置模型与探测工具；FNOS 插件新增 Web 参数菜单与保存生效路由；FPK 向导移除监听端口和可信访问地址，安装/升级探测内网 IP 与随机端口并写入环境变量文件；网关按配置优先级启动和热切换 DSH Web。
status: completed
owner: tnnevol
planDate: 2026-12-16
targetVersion: 10.1.0
lastVerified: 2026-12-16
---

# PLAN-FNOS-069 DSH Web 运行参数统一管理

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-069 |
| 计划日期 | 2026-12-16 |
| 对应需求 | [FNOS-069 DSH Web 运行参数统一管理](/requirements/FNOS-069-dsh-web-runtime-settings) |
| 计划状态 | 已完成 |

## 计划目标

实现 FNOS-069-01～07：新增飞牛设置「Web 参数」菜单并即时生效；默认值优先级为菜单配置 > 全局环境变量 > 内置默认；三份向导移除监听端口与可信访问地址字段；安装/升级探测内网 IP 与随机可用端口写入环境变量文件，供网关作为默认监听地址、可信访问地址与端口。

技术边界：不改 DSH 上游；不改 fnOS 入口（仍为 `app.sock` + `gatewayPrefix`）；不新增第三方运行时依赖。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 运行参数来源 | `wizard/install`、`wizard/config`、`wizard/upgrade` 的 `wizard_port`、`wizard_trusted_hosts`；`cmd/main` 从 `wizard_*` 读端口与可信地址，固定 `127.0.0.1`；`cmd/config_callback` 靠 fnOS 保存设置后重启整个应用 | 新增 `dsh-web.json`（菜单位置，位于 `${TRIM_PKGVAR}/gateway/dsh-web.json`）与 `dsh-web.env`（安装/升级探测写入的全局环境变量文件，位于 `${TRIM_PKGVAR}/dsh-web.env`）。解析优先级：菜单字段 > 环境变量（`DSH_WEB_HOST` / `DSH_UPSTREAM_PORT` / `DSH_TRUSTED_HOSTS`，可来自 `dsh-web.env` 或进程环境）> 内置默认。`cmd/main` 只读取 env 文件并导出，再把 `GATEWAY_DSH_WEB_CONFIG` 与 `GATEWAY_DSH_WEB_ENV` 路径交给网关 | 老版本升级上来时保留旧向导值：`install_callback` 在检测到无菜单配置且旧 `wizard_port` / `wizard_trusted_hosts` 存在时，把它们迁移为菜单配置或环境变量（只读一次，不覆盖已有菜单与 env）。三份向导字段删除，旧基线断言改写 |
| 监听地址与可信地址默认值 | host 固定 `127.0.0.1`，可信地址默认空，要求安装时手填 | 安装/升级 helper 探测内网 IP（非回环、非链路本地、启用中的 IPv4/IPv6 全局/私有单播地址，IPv6 不带 zone），按网卡顺序去重后英文逗号分隔写入 `dsh-web.env` 的 `DSH_INTRANET_IPS` 与 `DSH_WEB_HOST`（取第一个）；同时取同一个 IP 放入 `DSH_TRUSTED_HOSTS`（IPv6 需加方括号）。网关默认 host = `DSH_WEB_HOST` 或第一个 `DSH_INTRANET_IPS` 或 `127.0.0.1`；默认 trusted = `DSH_TRUSTED_HOSTS` 或 `[第一个内网 IP]` 或空 | 全新安装后 DSH Web 绑定内网 IP，网关仍以 `127.0.0.1` 代理（网关把上游连接地址改为探测 IP，健康检查与 token 换取的 Host 使用 `ip:port`）。旧版本升级保留原有 wizard 值 |
| 监听端口 | 向导默认 `3080`；`DSH_UPSTREAM_PORT` 由 `cmd/main` 从 `wizard_port` 生成 | 安装 helper 通过 `net.createServer().listen(0, '127.0.0.1')` 探测随机可用端口，立即关闭后写入 `dsh-web.env` 的 `DSH_UPSTREAM_PORT`；升级只在 env 文件缺失或端口非法时重新探测，不覆盖已有值 | 安装后端口随机；应用访问仍走网关 `app.sock`，用户不用改收藏的 NAS 入口 |
| DSH Web 启动与切换 | `cli.ts` 启动时一次读取 env 并构造 `WebProcessController`（args/healthUrl 固定）；运行中只能经 `/__fnos-gateway/control/web/restart` 用旧参数重启 | 网关加载 `DshWebConfigStore`（与插件共用 `packages/fnos-gateway/src/config/dsh-web-config.ts` 的纯函数与校验），按解析结果构造 `WebProcessController`；新增网关控制路由 `POST /__fnos-gateway/control/web/config`（同源 + 管理员头），由管理员从菜单调用 `reconfigure(next)`：校验 → 原子写入 `dsh-web.json` → 停止旧 Web → 以新 args/healthUrl 启动 → 健康即成功、失败则恢复旧配置与旧参数并重启旧参数，返回错误。网关的 `UpstreamSession`、代理转发与请求日志改为读取可变的上游快照（host/port 随切换更新，旧 cookie 失效重新换取） | 仅菜单保存与恢复默认触发；升级/重启应用后自动读新配置。`/__fnos-gateway/control/web/restart`、`start`、`status` 保持兼容 |
| 菜单入口 | 无 | `FnosConfigDialog` 新增一级分组 `web`（标签「Web 参数」，图标 `lucide:settings`），右侧 `WebRuntimeCard`：监听地址、监听端口、可信访问地址三个受控输入；每项显示来源标记（菜单配置 / 环境变量默认 / 内置默认）；保存、恢复默认按钮；保存中禁用；错误就地提示；成功后提示「已保存，DSH Web 已按新参数重启」 | 现有分组顺序：授权目录、插件管理、Web 参数、运行、日志；`resolveRuntimePorts` 从网关配置文件读取 port，不再依赖 `wizard_port` |
| 插件宿主路由 | 仅 `gateway/proxy-paths` 等 | 新增 `GET /plugins/dsh-fnos/gateway/web-config`（读当前运行值、来源、默认值、校验状态）与 `POST /plugins/dsh-fnos/gateway/web-config`（同源校验，转发/调用网关控制逻辑）。因宿主 `webServer.register` 的 handler 支持任意方法，POST 可正常到达 handler（仅 resource 路由统一 405）；但为兼容经 fnOS 统一网关的链路，仍使用 JSON body | 客户端服务 `web-config-client.ts` |

## 影响范围分析

| 需求功能 | 代码模块 | 配置/数据 | 测试 | 文档 | 目标环境 |
| --- | --- | --- | --- | --- | --- |
| FNOS-069-01/02/06 | `packages/fnos-gateway/src/config/dsh-web-config.ts`（新增）、`server/web-config-store.ts`（新增）、`server/web-process.ts`、`server/upstream-session.ts`、`server/proxy.ts`、`server/proxy-request-log-middleware.ts`、`server/gateway-server.ts`、`cli.ts`、`types/gateway.ts`、`index.ts`；`plugins/dsh-fnos-plugin/src/contracts/dsh-web-contract.ts`、`host/dsh-web-routes.ts`、`host/runtime-status.ts`、`host/runtime-status-routes.ts`、`components/WebRuntimeCard.tsx`、`components/FnosConfigDialog.tsx`、`client/services/web-config-client.ts`、`client/locales*.ts`、`styles/index.scss` | `dsh-web.json`、`dsh-web.env`（运行数据目录 `TRIM_PKGVAR` 下，升级/保留数据保留） | 新增 `dsh-web-config.spec.ts`、`dsh-web-store.spec.ts`、`web-process-reconfigure.spec.ts`、`plugin-dsh-web-routes.spec.ts`、`dsh-web-card.spec.ts`；更新 `server.spec.ts`、`upstream-session.spec.ts`、`trusted-hosts.spec.ts`、`runtime-status.spec.ts`、`config-dialog.spec.ts`、`fnos-007-baseline.spec.ts`、`fnos-043` 相关断言 | `docs/apps/fn-deepseek-harness.md`、`docs/plugins/dsh-fnos.md`、`docs/development/wizard.md`、`docs/development/lifecycle.md`、`docs/tests/FNOS-069-*.md` | 真实 fnOS NAS |
| FNOS-069-03 | `apps/fn-deepseek-harness/wizard/{install,config,upgrade}`、`i18n/*`、`cmd/main`、`cmd/install_callback`、`cmd/config_callback` | 向导字段、i18n 键 | `tooling/fnos-dsh-cli/tests/fnos-007-baseline.spec.ts`、`packages/fnos-gateway/tests/trusted-hosts.spec.ts` | 同上 | 真实 fnOS NAS 安装/升级向导 |
| FNOS-069-04/05 | `packages/fnos-gateway/src/install-callback-helper/web-runtime-detect.ts`（新增）、`index.ts`、`cmd/install_callback`、`cmd/upgrade_callback` | `dsh-web.env` | 新增 `web-runtime-detect.spec.ts`、`web-env.spec.ts`；安装脚本文本断言 | 同上 | 真实 fnOS NAS 安装/升级 |
| FNOS-069-07 | `package.json`、`apps/fn-deepseek-harness/manifest`、插件 `package.json`、`packages/fnos-gateway/package.json`、`apps/fn-deepseek-harness/i18n/*` 的 desc/changelog | 版本 `10.1.0` | `pnpm run version` | `docs/tests/FNOS-069-*.md`、`docs/validation/FNOS-069-*.md`、`docs/.vitepress/config.mts` | 本地 + NAS |

## 架构与数据流

```mermaid
flowchart LR
  subgraph install[安装或升级]
    W[wizard 仅 npm 镜像源] --> IC[cmd/install_callback]
    IC --> DET[helper detect-web-runtime]
    DET --> ENV[(dsh-web.env 全局环境变量)]
  end
  subgraph runtime[应用运行]
    MAIN[cmd/main] --> ENV
    MAIN --> GW[gateway-proxy.mjs]
    GW --> STORE[DshWebConfigStore]
    JSON[(dsh-web.json 菜单配置)] --> STORE
    ENV --> STORE
    STORE -->|host/port/trusted| WP[WebProcessController DSH Web]
    GW -->|upstream host:port| WP
  end
  subgraph ui[飞牛设置 Web 参数菜单]
    CARD[WebRuntimeCard] --> ROUTE[插件路由 /plugins/dsh-fnos/gateway/web-config]
    ROUTE -->|POST 管理员同源| GW
  end
  GW -->|保存 dsh-web.json 并重启 Web| JSON
```

数据模型：

- `dsh-web.env`：由安装/升级写入的 KEY=VALUE 文本（每行一个，`DSH_INTRANET_IPS`、`DSH_WEB_HOST`、`DSH_UPSTREAM_PORT`、`DSH_TRUSTED_HOSTS`），权限 `0600`。解析时只认这四个键，忽略空行与 `#` 注释；值不做 shell 求值。
- `dsh-web.json`：`{ "version": 1, "webHost"?: string, "webPort"?: string（保存数字）, "trustedHosts"?: string（原文，逗号分隔） }`；缺失字段表示跟随环境变量；文件损坏时按无效处理并回退 env，日志说明。
- 解析结果 `ResolvedDshWebConfig = { host, port, trustedHosts, sources: { host, port, trustedHosts }, defaults, invalid }`；`sources` 取 `'config' | 'env' | 'default'`。

状态变化：

```mermaid
stateDiagram-v2
  [*] --> Default：新安装，菜单无配置
  note right of Default：变更点：原实现由 wizard_port / wizard_trusted_hosts 决定初值（FNOS-003-02、FNOS-043）
  Default --> Active：用户保存菜单配置
  Active --> Restarting：POST web-config 并写 dsh-web.json
  Restarting --> Active：新参数健康检查通过
  Restarting --> Default：新参数启动失败，回退旧配置与旧参数
  Restarting --> Active：恢复旧参数后仅提示失败
  Active --> Default：恢复默认（删除菜单值，回退 env）
  Default --> Active：升级保留已有 dsh-web.json
```

交互变化：

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as WebRuntimeCard
  participant P as 插件路由
  participant G as 网关
  participant S as DshWebConfigStore
  participant W as WebProcessController
  U->>C: 打开 飞牛设置 → Web 参数
  C->>P: GET gateway/web-config
  P->>S: 读取 dsh-web.json + dsh-web.env + 内置默认
  S-->>C: 当前值、每项来源、默认值
  note over C,S: 变更点：原实现由安装向导手填端口与可信地址并保存后整体应用重启（FNOS-003-03）
  U->>C: 修改字段并点击保存
  C->>P: POST gateway/web-config (JSON)
  P->>G: 管理员同源转发到网关控制配置逻辑
  G->>S: 校验 + 原子写入 dsh-web.json
  G->>W: 停止旧 Web，按新 host/port/trusted 启动
  W-->>G: running 或 error
  alt 启动成功
    G-->>C: {config, restarted:true}
    C-->>U: 已保存并生效
  else 启动失败
    G->>S: 恢复旧配置
    G->>W: 按旧参数重新启动
    G-->>C: 422 error + 回退说明
  end
```

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-069-T01-01 | FNOS-069-01/02/06 / AC-01～02、06～07 | 在 `packages/fnos-gateway` 新增 `dsh-web-config.ts`：校验、解析 env 文本、合并 config/env/default 与来源、序列化 env；新增 `DshWebConfigStore` 读写 `dsh-web.json` 与 `dsh-web.env` 原子写入 | 无 | `dsh-web-config.spec.ts` 覆盖优先级、非法值、IPv6 方括号、清空字段 |
| PLAN-FNOS-069-T01-02 | FNOS-069-04 / AC-04 | 新增 `web-runtime-detect.ts`：`detectIntranetAddresses(networkInterfaces())`、`detectFreePort()`、`buildDetectedWebEnv()`；helper 新增子命令 `detect-web-runtime <env-file>`（探测并合并写入 env，不覆盖已有合法键；`--force` 覆盖） | T01-01 | `web-runtime-detect.spec.ts` 注入假网卡与真实 `listen(0)` 探测 |
| PLAN-FNOS-069-T02-01 | FNOS-069-06 / AC-06 | `WebProcessController` 增加 `reconfigure(options)`：原子替换 args/healthUrl/env，先停后起，失败恢复旧 options；`GatewayOptions` 增加 `getUpstream: () => {host,port}` 与 `reconfigureWeb`；`UpstreamSession`、`createProxyHandler`、`proxyRequestLogMiddleware` 改为按请求读取当前上游；HPM 使用 `router` 动态返回 `http://host:port`；旧 cookie 在切换后失效 | T01-01 | `web-process-reconfigure.spec.ts`、`server.spec.ts`、`upstream-session.spec.ts`：切换后新请求打到新上游、启动失败回退旧上游 |
| PLAN-FNOS-069-T02-02 | FNOS-069-01/02/06 / AC-01、06 | `cli.ts` 读取 `GATEWAY_DSH_WEB_CONFIG`、`GATEWAY_DSH_WEB_ENV`，构造 store，按解析值启动；`gateway-server.ts` 新增 `POST /__fnos-gateway/control/web/config`（管理员同源头校验），成功写盘并切换，失败回退并返回错误；`GET /__fnos-gateway/control/web/config` 返回当前解析结果与来源（供插件转发） | T02-01 | `server.spec.ts` 新增控制路由用例：非管理员 403、非法值 400、失败 422 回退、成功 200 后代理到新 port |
| PLAN-FNOS-069-T03-01 | FNOS-069-03 / AC-03 | 三份 `wizard/*` 删除 `wizard_port`、`wizard_trusted_hosts` 字段与对应 tips；`i18n/*` 9 语言删除 port/trusted 键并改写 `gatewayHelpText` 为说明「端口与可信地址由安装自动探测，可在飞牛设置 → Web 参数 中修改」 | T01-02 | `fnos-007-baseline.spec.ts`、`trusted-hosts.spec.ts` 更新为新断言；i18n 检查 |
| PLAN-FNOS-069-T03-02 | FNOS-069-04/05/03 / AC-03～05 | `cmd/install_callback`：移除 `validate_trusted_hosts`、`validate_install_configuration` 中对 `wizard_host`/`wizard_port`/`wizard_trusted_hosts` 的依赖，保留 `PROXY_SCRIPT` 检查；调用 helper `detect-web-runtime "${TRIM_PKGVAR}/dsh-web.env"` 完成探测；旧版本升级时若存在旧 `wizard_port`/`wizard_trusted_hosts` 且无 `dsh-web.env` 则迁移写入 env。`cmd/upgrade_callback` 透传环境变量；`cmd/config_callback` 保持重启整个应用的兜底行为；`cmd/main` 读取 `dsh-web.env` 并导出，传 `GATEWAY_DSH_WEB_CONFIG`/`GATEWAY_DSH_WEB_ENV`，不再从 `wizard_*` 读端口与可信地址；`DSH_INTRANET_IPS` 暴露给网关 | T02-02、T03-01 | shell 文本断言 + helper 命令在本机临时目录运行；`request-trust` 既有用例保持通过 |
| PLAN-FNOS-069-T04-01 | FNOS-069-01/02/06 / AC-01、02、06、07 | 新增 `contracts/dsh-web-contract.ts`、`host/dsh-web-routes.ts` 并注册到 `src/index.ts`：GET 读取 store 并返回 `{current, sources, defaults, editable}`；POST 做同源校验（复用 `trusted`），代理到网关控制配置逻辑（`ctx` 无法直连网关时直接调用共享 store 完成写盘并调用网关控制 socket 的 HTTP 请求）。`runtime-status.ts` 的 `resolveRuntimePorts` 从 `dsh-web.env` 或 `dsh-web.json` 解析当前 port（同步读文件？改为异步 `readRuntimePorts` 或在 `readRuntimeStatus` 中解析）；移除 `wizard_port` 依赖 | T02-02 | `gateway-proxy-route` 风格 e2e 测试：GET/POST 同源、非法值 400、成功写盘 |
| PLAN-FNOS-069-T04-02 | FNOS-069-01/02/06 / AC-01、06 | 新增 `client/services/web-config-client.ts`、`components/WebRuntimeCard.tsx`，注册到 `FnosConfigDialog` 的 `web` 分组；`client/locales.ts` 与 7 个语言文件新增文案（9 语言齐全）；`styles/index.scss` 用 `--dsw-*`/Semi 变量新增卡片布局，沿用 `dsh-fnos-authorized-*` 视觉 | T04-01 | `config-dialog.spec.ts`、新增 `dsh-web-card.spec.ts`（静态断言：菜单项、来源标记、Semi 控件、禁用/保存/错误状态、语言键齐全） |
| PLAN-FNOS-069-T05-01 | FNOS-069-07 / AC-08 | 更新 `docs/apps/fn-deepseek-harness.md`、`docs/plugins/dsh-fnos.md`、`docs/development/wizard.md`、`docs/development/lifecycle.md`；新增 `docs/tests/FNOS-069-dsh-web-runtime-settings.md`；更新需求/计划/测试索引与 `docs/.vitepress/config.mts` | T01～T04 | `pnpm run check -- --all` |
| PLAN-FNOS-069-T05-02 | FNOS-069-07 / AC-08 | 改 `apps/fn-deepseek-harness/manifest` 的 desc/changelog（i18n `common.desc`/`common.changelog`）；`pnpm run version -- --yes --minor` 到 10.1.0；功能提交与版本提交分离 | T05-01 | `git log` 两条独立中文 Conventional Commit；本地 tag 不推送 |
| PLAN-FNOS-069-T06-01 | FNOS-069-04/05/03 / AC-03～05 | 构建 x86 FPK 与随包插件，走 Chrome 应用中心真实安装 10.1.0 到真实 NAS；核对向导字段消失、环境变量文件生成、DSH Web 以探测 IP/端口启动、飞牛设置 Web 参数菜单默认值/来源 | T03-02、T05-02 | 真实 NAS 日志与页面截图；`docs/validation/FNOS-069-*.md` |
| PLAN-FNOS-069-T06-02 | FNOS-069-06 / AC-01、02、06、07 | 真机菜单修改监听地址/端口/可信地址保存并确认生效与回退；恢复默认；升级场景保留菜单配置；重启应用后持久化 | T06-01 | 真实 NAS 页面操作与日志；回填 `docs/tests/FNOS-069-*.md` |

## 交互和行为设计

- 入口：飞牛设置弹框左侧新增「Web 参数」分组（`id: 'web'`），位于「插件管理」之后、「运行」之前。
- 字段：监听地址（文本输入，占位显示当前默认值；空值=跟随环境变量默认）、监听端口（文本/数字输入，1–65535）、可信访问地址（文本输入，英文逗号分隔多个裸 host[:port]；空值=跟随环境变量默认）。
- 每项字段下方显示来源：「菜单配置」「全局环境变量（安装时探测）」或「内置默认」，方便用户理解清空后的回落结果。
- 按钮：保存（有变更时可点，提交中显示 loading 并禁用全部输入）；恢复默认（清空菜单值，走同一保存流程）；错误信息就地展示在最下方，不清空用户输入。
- 提交时机：点击保存或按 Cmd/Ctrl+S。校验失败不发送请求；服务端校验失败返回 400 并显示具体原因（字段 + 原因）。
- 成功返回：提示「已保存，DSH Web 已按新参数重启」，同时刷新来源标记（变为「菜单配置」）。
- 无法到达网关控制接口时（本地 DSH Web 开发态）：读取仍可用，保存提示「仅 fnOS 应用内可保存」并禁用保存。
- 数据安全：写入 `dsh-web.json` 使用「临时文件 + rename」原子替换，权限 `0600`；`dsh-web.env` 同理。

## 数据、权限和错误处理

- 权限：控制路由要求 `x-requested-with: fetch` 与 `x-trim-isadmin: true`（与既有 `web/restart` 一致），并校验 `Origin` 同源（`trusted(req)` 口径）。插件路由同样做 `trusted(req)` 校验。
- 错误：配置非法 → 400，字段级原因；写入失败 → 500 且不改变运行中进程；新参数启动失败或健康检查超时 → 恢复旧配置与旧进程并返回 422，`error` 带 `DSH Web health check timed out` 或退出码；回退也失败 → 500，日志保留原因，网关不整体退出。
- 恢复：网关进程重启（应用重启或崩溃重启）时从 `dsh-web.json` 与 `dsh-web.env` 重新解析；`dsh-web.json` 损坏时记录日志并按 env 解析，不删除文件。
- 兼容：`/__fnos-gateway/control/web/{start,restart,status}` 与既有 `GatewayOptions` 字段保持可用；`createGateway` 在未提供 `getUpstream` 时使用构造时的 `upstreamHost/upstreamPort`（既有测试不变）。

## 依赖、风险和决策

| 决策/风险 | 说明 | 应对 |
| --- | --- | --- |
| 动态上游切换依赖 HPM 的 `router` | 已核实 HPM 3.0.7 支持 async `router(req)` 与 `proxy.upgrade` 复用 `prepareProxyRequest` | 若不生效，降级为网关整体重建或仅重启 DSH Web（同 port）并提示用户重启应用；单测覆盖 |
| DSH Web 监听内网 IP 的可用性 | 需要 `--host` 是网卡上真实地址；探测值必须在 `cmd/main` 启动时仍存在（DHCP 变化可能失效） | 启动失败时网关按 env 探测回退到 `127.0.0.1`？仅在菜单未配置且探测 IP 无法绑定时回退；日志说明。菜单保存失败时保留旧参数 |
| 随机端口竞态 | listen(0) 关闭后到 DSH Web 启动前可能被占用 | 启动失败时网关报 `DSH Web exited with code 1`；菜单可改端口。安装期无法彻底消除竞态，记录风险 |
| 升级迁移 | 旧 wizard 字段值不同机器不同 | 每次安装/升级均以本次探测（内网 IP + 随机端口）重写 `dsh-web.env` 并写入 `DSH_WEB_DEFAULTS_REVISION=1` 代际标记；旧 `wizard_port`/`wizard_trusted_hosts` 不进入默认值（仅告警），用户偏好由菜单配置 `dsh-web.json` 承载且升级保留 |
| 读取 `dsh-web.json` 与 env 的模块边界 | 插件与网关共用纯函数；插件不直接 import 网关运行时（可能未发布 `lib`），把纯函数复制？ | 将纯函数发布为 `@tnnevol/fnos-gateway` 导出的 `dsh-web-config` 子模块，插件通过依赖路径导入；若打包边界不允许，则在插件内保留等价解析并用单测锁定两侧口径一致（参考 FNOS-052 做法） |

## 测试、打包、发布和回滚

- 包级：`packages/fnos-gateway`、`plugins/dsh-fnos-plugin`、`tooling/fnos-dsh-cli` 的 `typecheck` 与 `vitest`；`pnpm --filter @tnnevol/fnos-gateway build:app` 与 `pnpm --filter @tnnevol/dsh-fnos build`。
- 应用级：`pnpm run check -- --all`；构建 x86 FPK；检查 `apps/fn-deepseek-harness/app/gateway-proxy.mjs`、`install-callback-helper.mjs` 含新逻辑。
- 真实 NAS：Chrome 打开应用中心安装/升级 FPK；核对向导、`dsh-web.env` 内容、DSH Web 进程参数与监听、飞牛设置 Web 参数菜单读取/保存/恢复默认/失败回退；保留数据升级；写 `docs/validation/FNOS-069-nas-release-10.1.0-*.md`。
- 回滚：代码回滚网关/插件/FPK 改动；配置回滚只需删除 `dsh-web.json`（回退 env）或恢复旧版本；不删除 DSH 数据目录与用户凭据。回退到 10.0.x 时旧版本向导仍存在，环境变量文件不被旧版本读取，需在回滚说明中提示重新填向导。
- 版本：`10.1.0`（root、FPK manifest、gateway、plugin 同号）；本地 tag 不推送。

## 参考资料

- `docs/requirements/FNOS-003-fpk-runtime-settings.md`、`docs/requirements/FNOS-043-trusted-hosts-validation.md`、`docs/plans/PLAN-FNOS-052-gateway-auto-proxy.md`
- `docs/development/wizard.md`、`docs/development/lifecycle.md`
- 上游 `@deepseek-ai/dsh-web-app` 的 `startup.ts`（`--host` 仅具体本机 IP，`--trusted-host` 裸 authority）
- `http-proxy-middleware` 3.0.7 `router` 与 `prepareProxyRequest`
- `fnnas-docs` skill：应用数据目录与向导字段说明

## 完成状态

| 阶段 | 状态 |
| --- | --- |
| T01 配置模型与探测 | 已完成（单测 24 条） |
| T02 网关动态切换与控制路由 | 已完成（控制逻辑 11 条 + 真实子进程 reconfigure 2 条） |
| T03 FPK 向导与生命周期 | 已完成（CLI 基线 168 条；helper 实跑通过） |
| T04 插件菜单与路由 | 已完成（插件 984 条；typecheck 与 build 通过） |
| T05 文档、测试与版本 | 已完成（版本 10.1.2，需求提交与版本提交已分离） |
| T06 真实 NAS 安装验收 | 已完成（10.0.1 → 10.1.0 → 10.1.1 → 10.1.2 真机逐级升级验证，记录见 `docs/validation/FNOS-069-nas-release-10.1.2-2026-12-16.md`） |

## 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-16 | 建立计划 | 拆分 T01–T06 任务与验收映射，明确配置优先级、env/JSON 位置、网关动态切换与回退、向导迁移策略 |
| 2026-12-16 | 真机反馈修正 | 首轮 NAS 升级验证发现旧向导的 3080 与旧可信地址被迁入 `dsh-web.env`，默认值不符合「探测内网 IP + 随机端口」要求；改为 `install_callback` 以 `prepare-dsh-web-env --force` 按本次探测重写默认值并写 `DSH_WEB_DEFAULTS_REVISION=1`，旧向导字段只告警不迁入；菜单配置仍优先并升级保留 |
| 2026-12-16 | 真机验收记录 | T06 完成：真实 fnOS NAS（x86）从 10.0.1 逐级升级到 10.1.2；新参数保存生效、非法输入 400、端口 1 启动失败 422 回退、恢复默认、升级保留菜单配置并刷新默认值均通过；验收后版本 10.1.2 |
| 2026-12-16 | 实施记录 | T01–T04 完成：`selectIntranetAddresses` 只收内网 RFC1918/CGNAT IPv4 与 IPv6 ULA；网关共享配置模块生成 `app/dsh-web-files-*.mjs` chunk（已 gitignore，随 FPK 打包）；控制路由 `GET/POST /__fnos-gateway/control/web/config`；插件卡片直接调用该控制路由（未新增插件宿主路由，避免重复转发）；T05 文档与测试回填，真实 NAS 验收待执行 |
