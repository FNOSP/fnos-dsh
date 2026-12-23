---
id: PLAN-FNOS-077
title: PLAN-FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理
description: 九语言同步飞牛设置菜单与 tab 更名及统一网关文案；新增出向代理契约、宿主 `.env` 托管读写与同源路由、客户端与高级设置卡片；保存后提示重启 DSH Web 并复用既有重启路由；补包级/静态契约测试，更新文档、应用说明与 i18n 变更日志，版本推进到 10.1.26。
requirement: /requirements/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy
status: in-progress
owner: tnnevol
planDate: 2026-12-22
targetVersion: 10.1.26
lastVerified: 2026-12-22
---

# PLAN-FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-077 |
| 计划日期 | 2026-12-22 |
| 对应需求 | [FNOS-077](/requirements/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy) |
| 计划状态 | 已完成（10.1.26 真机验证通过：卡片更名「代理」、保存即自动重启；0.19 多环境与测试代理 `192.168.0.15:7897` 验证；真实模型请求端到端经代理未实测；tag 仅本地未推送） |

## 计划目标

实现 FNOS-077-01 至 FNOS-077-04：调整飞牛设置的显示名称与统一网关文案（九语言），在「高级设置」内新增出向反向代理配置，写入 `$DSH_HOME/.env` 并让 DSH 重启后模型请求、插件与插件安装子进程经代理出网。

## 当前实现与目标设计

### 1. 文案更名（九语言）

- `plugins/dsh-fnos-plugin/src/client/locales.ts`（en/zh）与 `locales.{de,es,fr,it,ja,ko,ru}.ts`：
  - `configSectionPlugins`：`插件管理` → `工具箱`；
  - `gatewayProxyTabToolbox`：`工具箱` → `高级设置`；
  - `gatewayProxyTabInstalled`：`已安装插件` → `插件管理`；
  - `gatewayProxyTabProxy`：`反代` → `统一网关`；
  - `gatewayProxyTitle`：`三方插件 proxy` → `统一网关`；
  - `gatewayProxyDescription` 中文第一行改为表达「将三方接口自动或配置接入飞牛统一网关」，保留三行（是什么 / 怎么写 / 举例子）与示例 `/plugin-api/get/me`；其它八语言同步。
- `FnosConfigDialog.tsx`、`GatewayProxyCard.tsx` 注释同步新名称；结构、tab `itemKey`、顺序不变。

### 2. 出向反向代理契约与宿主实现

- `contracts/outbound-proxy-contract.ts`：路由常量 `FNOS_OUTBOUND_PROXY_ROUTE = '/plugins/dsh-fnos/outbound-proxy'`、`OutboundProxyConfig` / `OutboundProxySnapshot` 类型（`available` / `config` / `overridden` / `pendingRestart`）、托管块标记、纯函数 `validateOutboundProxyInput`、`noProxyListFromText`、`noProxyTextFromList`、`isValidOutboundProxyUrl`、`isValidNoProxyEntry`。
- `host/outbound-proxy-env.ts`：解析 DSH Home（`DSH_HOME` 优先，缺省 `~/.dsh`）与 `.env` 路径；读取托管块（不解析其它行，未闭合残块不视为生效配置）；写入时移除旧块（含残块）、追加新块并保留其它行；同一文件并发写串行化，原子写入（临时文件 + rename、`0600`）；`overriddenOutboundProxyEnv` 只返回冲突的变量名、不回传值，`outboundProxyPendingRestart` 判断是否需要重启才生效；不记录代理 URL。
- `host/outbound-proxy-routes.ts`：注册同源路由，默认沿用 WebServer 鉴权（DSH 登录态）；GET 返回当前托管配置与继承环境提示；PUT 校验后写 `.env`，返回保存后的配置；非法输入 `400 invalid-outbound-proxy`，方法 `405`，不可信来源 `403`，文件读写失败返回可读错误；请求体大小上限。在 `src/index.ts` 的 `apply()` 注册并导出契约常量。
- 生效链路（不改上游）：`$DSH_HOME/.env` 由上游 `loadLayeredEnv('dsh')` 在启动时解析并允许代理变量；`@deepseek-ai/dsh-http-proxy` 在加载插件前安装全局 dispatcher；子进程环境保留代理变量并附带 `NODE_USE_ENV_PROXY=1`，插件安装（`dsh plugin --profile web add` → pnpm）与 `nrm` 等继承。故保存后必须重启 DSH Web 才生效。

### 3. 客户端与「高级设置」卡片

- `client/services/outbound-proxy-client.ts`：`fetchOutboundProxy()` / `saveOutboundProxy(input)`，同源 GET/PUT；解析错误码与字段错误。
- `components/OutboundProxyCard.tsx`：置于 `GatewayProxyCard.tsx` 的「高级设置」（`itemKey="toolbox"`）tab 内 `PluginIndexPanel` 之后，标题为「代理」（九语言同步），复用 `ToolboxSection` 外壳、共享 `DshInput` / `DshTextArea` / `DshButton` 与 Toast：
  - 「代理地址」输入（仅 `http://` / `https://`，例如 `http://127.0.0.1:7890`）；
  - 「不走代理列表」多行输入（逗号或换行分隔，主机名/域名后缀/前导 `.`/`*.`/`:port`/`*`，说明 CIDR 不支持、loopback 始终直连）；
  - 说明保存后需重启 DSH Web 生效，且模型请求、插件接口与插件安装子进程都会经该代理；清空代理地址保存会移除已写入的托管块并保留 `.env` 其它内容；
  - 保存与重启合并为一个动作：保存成功后立即调用 `restartFnosWeb()`（宿主 `/plugins/dsh-fnos/web-actions/restart` 与 PID 轮询并重载页面），不再有独立重启按钮或待重启提示；保存中按钮显示「正在保存并重启 DSH Web…」；保存/重启失败 Toast；继承环境覆盖时显示提示；加载中/失败态与重试；支持 `Ctrl+S` / `⌘S` 保存；
  - 九语言新增文案键。

### 4. 测试与文档

- 新增 `tests/host/outbound-proxy.spec.ts`（托管块读写、保留其它行、清除、校验、继承环境检测）、`tests/host/outbound-proxy-routes.spec.ts`（鉴权默认、同源、GET/PUT、400/405、文件权限与原子写入、不写入非法输入）、`tests/client/outbound-proxy.spec.ts`（卡片位置、客户端调用、九语言键、无硬编码颜色/奇数字号）。
- 更新 `tests/client/config-dialog.spec.ts`、`detail-section-ui.spec.ts` 等既有断言。
- 更新 `docs/requirements|plans|tests/index.md`、`docs/.vitepress/config.mts` 侧边栏、`docs/plugins/dsh-fnos.md`、`docs/apps/fn-deepseek-harness.md`、应用 `i18n/*` 的 `changelog`（同时恢复 zh-CN/en-US 缺失的 `[entry] title` 块，使九语言键集合与 `check --i18n` 一致）。
- 流程：先功能提交，再 `pnpm run version -- patch --yes` 生成 10.1.26 版本提交（tag 仅本地，不 push、不部署）。

## 影响范围分析

| 区域 | 文件 | 影响 |
| --- | --- | --- |
| 契约 | `src/contracts/outbound-proxy-contract.ts`（新增）、`src/contracts/gateway-proxy-contract.ts`（复用） | 新路由常量与输入校验，纯 Node/浏览器通用 |
| 宿主 | `src/host/outbound-proxy-env.ts`、`src/host/outbound-proxy-routes.ts`（新增）、`src/index.ts` | 读写 `$DSH_HOME/.env`，新增同源 GET/PUT 路由 |
| 客户端 | `src/client/services/outbound-proxy-client.ts`（新增）、`src/client/locales*.ts` | 新服务与九语言文案 |
| 界面 | `src/components/OutboundProxyCard.tsx`（新增，10.1.26 保存/重启合并与「代理」标题）、`GatewayProxyCard.tsx`、`FnosConfigDialog.tsx`、`NpmMirrorCard.tsx`（样式调整）、`src/styles/index.scss` | 「高级设置」新增「代理」卡片，菜单/tab 名称更新；npm 镜像源列表最多三行内部滚动 |
| 文档 | `docs/requirements|plans|tests/FNOS-077-*`、三个索引、侧边栏、插件与应用文档、应用 i18n | SDD 登记与发布说明 |

## 架构与数据流

```mermaid
flowchart LR
  UI[高级设置 · 出向反向代理卡片] -->|PUT /plugins/dsh-fnos/outbound-proxy| R[宿主 outbound-proxy-routes]
  R --> E[outbound-proxy-env]
  E -->|托管块写入 0600| F[DSH_HOME/.env]
  F -->|DSH Web 重启启动读取 loadLayeredEnv| P[dsh-http-proxy 全局 dispatcher]
  P --> M[模型请求 / web 搜索 / HTTP MCP]
  P --> S[插件接口调用]
  P --> C[插件安装子进程 dsh plugin add → pnpm]
  UI -->|重启按钮 POST /plugins/dsh-fnos/web-actions/restart| W[既有 Web 重启路由]
```

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 | 状态 |
| --- | --- | --- | --- | --- | --- |
| PLAN-FNOS-077-T01 | FNOS-077-01/02 | 九语言菜单、tab 与统一网关文案；注释与既有测试断言更新 | 需求登记 | `config-dialog`、`detail-section-ui`、`plugin-updates` 静态/单测 | 已完成 |
| PLAN-FNOS-077-T02 | FNOS-077-03/04 | 出向代理契约、`.env` 托管读写模块、宿主路由与入口注册 | T01 | `outbound-proxy` 与 `outbound-proxy-routes` 单测、类型检查 | 已完成 |
| PLAN-FNOS-077-T03 | FNOS-077-03/04 | 客户端服务、`OutboundProxyCard`、样式与高级设置内挂载 | T02 | 客户端静态/单测、类型检查、构建 | 已完成 |
| PLAN-FNOS-077-T04 | 全部 | 文档、索引、侧边栏、插件/应用说明、i18n 变更日志；功能提交与版本提交 | T01–T03 | 全量测试、共享包/插件/网关构建、SDD/i18n 检查、`git diff --check`、版本 10.1.25 | 已完成（真机待验收） |
| PLAN-FNOS-077-T06 | FNOS-077-03/04 | 真机部署 10.1.24 后修正 `no_proxy` 上游回环条目误报（`overridden`/`pendingRestart`）；空配置清除不创建空 `.env`；补回归断言与真机记录 | T04 | `outbound-proxy.spec.ts`、`outbound-proxy-routes.spec.ts`、真机复验 | 已完成（10.1.25 真机复验通过） |
| PLAN-FNOS-077-T07 | FNOS-077-03 | 按反馈：卡片标题九语言改为「代理」；去掉独立重启按钮与待重启提示，保存与重启合并在一次动作中（保存后立即重启并重载，失败 Toast 手动重启）；删除两个旧重启键并更新保存/清空文案与测试/文档 | T06 | `outbound-proxy.spec.ts`、全量插件测试、tsc、构建、真机 0.19 多环境验证 | 进行中 |
| PLAN-FNOS-077-T05 | FNOS-077-03 | 工具箱「npm 镜像管理」源列表最多显示三行、超出内部滚动；补静态回归断言 | T03 | `config-dialog.spec.ts`、全量插件测试、类型检查、构建、文档校验 | 已完成（10.1.24 真机核对通过） |

## 验证层次与环境

- **包级（Vitest/Node）**：插件宿主路由、`.env` 托管块读写、纯校验函数、客户端静态契约与九语言键；共享包与网关回归。
- **类型与构建**：`pnpm --filter @tnnevol/dsh-fnos exec tsc -p tsconfig.json --noEmit`、`pnpm --filter @tnnevol/dsh-fnos build`；如改动共享包则重建并回归 `@tnnevol/dsh-semi-ui`，网关回归并构建 `@tnnevol/fnos-gateway`。
- **多环境真机验证（10.1.25）**：在 `192.168.0.19` 上验证应用中心 iframe（`isTop=false`, 有宿主桥）与 NAS Web 独立页（`isTop=true`, 无宿主桥，`base=/app/...`）两种网关环境；本机 `http://127.0.0.1:8070` 的 `non-gateway` 环境可打开五页签与工具箱但出向代理接口为 404（该本地 DSH 进程运行的是未加载新插件的旧构建）；`http://192.168.0.19:33771` 的直连 DSH Web 为配对登录页（401）。10.1.24 与 10.1.25 均已部署验证：10.1.24 经应用中心升级并核对菜单/tab 名称与 npm 镜像列表三行上限（180px，7 源内部滚动），保存代理/重启/清空接口通过；真机发现 `dsh-http-proxy` 追加的回环 `no_proxy` 条目被误判为继承覆盖/待重启，10.1.25 修复后复验：重启后 `pendingRestart=false`、`overridden=[]`，卡片回填保存值且不再显示待重启提示/重启按钮；清空保存并重启后配置为空、无残留（记录见 `docs/validation/FNOS-077-nas-release-10.1.24-2026-12-23.md` 与 `docs/validation/FNOS-077-nas-release-10.1.25-2026-12-23.md`）。未在真机实测真实外网代理连通性（模型请求/插件安装实际经代理出网）。
- **上游事实依据**：`@deepseek-ai/dsh` 0.3.0-rc.2 的 `docs/user/guide/network-proxy.zh.md` 与 `dsh-app-boot` / `dsh-http-proxy` / `dsh-subprocess` 实现（`$DSH_HOME/.env` 层级、home 层允许代理变量、代理变量传播到子进程）。

## 风险与回滚

- **保存即重启**：写入 `.env` 后当前 DSH 进程不重读，因此保存动作成功后立即重启 DSH Web 并等待新 PID 上线再重载页面；重启中断期间页面按既有 PID 轮询逻辑处理，重启失败 Toast 提示手动重启。
- **继承环境优先**：网关或 shell 继承的 `HTTP_PROXY` 等变量优先于 `.env`，界面提示来源；不擅自修改进程环境或网关配置。
- **不支持的能力**：SOCKS 代理、`NO_PROXY` CIDR、PAC、TLS 拦截代理证书均由上游边界决定；界面校验拒绝并给出说明，不静默失败。
- **上游回环 `no_proxy`**：`@deepseek-ai/dsh-http-proxy` 启动后会把 `localhost,127.0.0.1,::1,[::1]` 追加到 `no_proxy`/`NO_PROXY` 并写回进程环境；插件只读比较时先剔除这 4 项再做集合比较，不修改上游也不改写用户 `.env`。
- **npm 镜像源列表三行上限**：行高固定 56px、间距 6px，容器 `max-height` 为 3 行 + 2 个间隙（180px）；行 `flex: 0 0 auto` 防止纵向压缩。用户自定义源数量超过 3 个时依靠内部滚动查看其余源，列表仍可切换任意源；只影响「高级设置」工具箱内该列表，不改 nrm 数据或切换接口。
- **入口与路径**：卡片只在飞牛设置弹框的「高级设置」tab 展示（所有 DSH Web 环境都注册）；DSH Desktop 无此设置弹框，只能通过环境变量或手改 `.env` 配置。读写请求使用与其他插件宿主路由一致的绝对路径 `/plugins/dsh-fnos/outbound-proxy`（不受网关 `<base>` 影响，沿用登录态与同源校验）。
- **凭据**：代理 URL 可能携带用户名密码；仅写入权限 `0600` 的 `.env`，不写日志、不在错误消息中回显；接口仅在已登录的同源管理界面返回保存值。撤销可清空代理地址保存（只移除托管块）或回退功能提交与版本提交。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-22 | 初始登记并完成 T01–T04：九语言更名、统一网关文案、出向代理契约/托管/路由/卡片/测试与文档；版本 10.1.23。 |
| 2026-12-22 | T05：npm 镜像源列表最多三行、内部滚动（10.1.24）。 |
| 2026-12-23 | 真机部署 10.1.24 并验证菜单/tab 与 npm 列表三行滚动；真机发现上游 `no_proxy` 追加回环条目导致误报待重启/继承覆盖，T06 修复比较逻辑并补测试；10.1.25 版本提交并在真实 NAS 复验通过（保存/重启/回读/清空，`overridden: []`、`pendingRestart: false`），NAS 恢复无代理残留状态。 |
| 2026-12-23 | T07 按用户反馈迭代：10.1.26 卡片更名为「代理」，保存与重启合并（无独立重启按钮/待重启提示），九语言删除 `outboundProxyRestartNow`/`outboundProxyRestartNeeded` 并更新文案；真机 0.19 覆盖 iframe、独立页、直连 33771、本机 8070 与 390×844 移动视口。 |
| 2026-12-23 | T07 完成：10.1.26 真机升级后复核「代理」卡片、保存即自动重启与重载、`http://192.168.0.15:7897` 出网对照验证及多环境覆盖（独立页/iframe/移动视口/直连 33771）；结束后清空配置。 |
