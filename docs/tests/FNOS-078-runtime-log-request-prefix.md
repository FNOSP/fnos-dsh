---
id: FNOS-078
title: FNOS-078 运行日志代理请求前缀清理测试用例
description: 验证网关代理请求日志去掉 `[proxy]` 与长来源前缀、宿主 task-log 可选来源标记仅识别 proxy、面板不渲染网关来源列并兼容旧磁盘记录，其它来源日志与既有行为保持不变；记录 dsh-pet `/state` 高频请求的排查取证。
requirement: /requirements/FNOS-078-runtime-log-request-prefix
plan: /plans/PLAN-FNOS-078-runtime-log-request-prefix
status: 通过
owner: tnnevol
targetVersion: 10.1.27
lastVerified: 2026-12-23
verifiedAt: 2026-12-23
---

# FNOS-078 运行日志代理请求前缀清理测试用例

> 关联需求：[FNOS-078](/requirements/FNOS-078-runtime-log-request-prefix)；关联计划：[PLAN-FNOS-078](/plans/PLAN-FNOS-078-runtime-log-request-prefix)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-078-01 | 网关格式去前缀、上报带 `source=proxy`、宿主命名 logger 与默认回退 | 前缀残留、无标记的普通任务日志被错误改成短来源、命名 logger 不存在时丢失日志 |
| FNOS-078-02 | 新来源不渲染来源列、旧 `@tnnevol/dsh-fnos` + `[proxy] ` 记录兼容、其它来源与同来源其它正文不受影响 | 误隐藏其它插件日志来源、误剥非代理正文、旧磁盘记录仍显示前缀 |
| FNOS-078-03 | dsh-pet `/state` 频率与来源判断 | 把插件长轮询误判为网关自动识别重复转发 |

## 测试环境

| 环境 | 用途 | 说明 |
| --- | --- | --- |
| 包级（Vitest，Node） | 网关格式化与上报契约、宿主 task-log 路由、日志展示归一化 | 真实函数与真实路由桩驱动；未构建 FPK |
| 真实 fnOS NAS 页面（调查阶段，10.1.26 已安装运行） | dsh-pet 请求频率与网关日志量取证 | 仅只读性能计时、SSE 日志读取与单次探针；未做文件修改或部署 |
| 真实 fnOS NAS（10.1.28 已部署） | 日志页新旧记录展示、搜索与其它来源 | Chrome 操作 `192.168.0.19` 运行日志页；通过真实 SSE 与真实磁盘日志记录复核 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-078-01 | 01 | 网关格式化后的代理请求日志不再含 `[proxy]` 前缀 | 纯函数 `formatRecord` | 传入 `POST /plugins/x/y`、200、42ms | 输出 `POST /plugins/x/y → 200 (42ms)`，且不以 `[` 开头 | P0 | 通过（包级） |
| TC-078-02 | 01 | 网关上报 URL 附带 `source=proxy` 并保留会话 Cookie | 网关源码与既有 TLS 上报测试 | 检查上报路径与 `cookie: session` | 路径含 `&source=proxy`，仍带网关会话 | P0 | 通过（包级） |
| TC-078-03 | 01/02 | 宿主 task-log 识别代理来源并使用独立命名 logger；普通任务日志仍走本插件 logger | 捕获注册路由的真实 HTTP 请求与可调用 logger 桩 | 分别请求带 `source=proxy` 与不带 `source` 的 task-log | 前者调用 `gateway-proxy` 的 info；后者调用默认 logger 的 warn；正文与级别原样 | P0 | 通过（包级） |
| TC-078-04 | 02 | 新来源与旧磁盘记录在面板均不渲染来源列 | 调用 `presentLogEntry` | 输入 `gateway-proxy` + 干净正文；输入 `@tnnevol/dsh-fnos` + `[proxy] GET /x → 200 (1ms)` | 两者均返回空来源；后者正文去掉 `[proxy] `；面板空来源不渲染 `.dsh-fnos-logs-name` span | P0 | 通过（包级） |
| TC-078-05 | 02 | 普通来源与无关 `[proxy]` 文本不受影响 | 调用 `presentLogEntry` | 输入本插件普通任务正文、其它来源带 `[proxy]` 文本 | 原样返回来源与正文 | P1 | 通过（包级） |
| TC-078-06 | 03 | dsh-pet `/state` 频率来自插件自身长轮询而非网关重复转发 | 0.19 独立页与桌面 iframe 已打开 dsh-pet | 提高资源计时缓冲并累计 `/state`；读取网关日志缓冲区；单次探针 | 单页约 1 次/秒、单次约 1 秒；网关日志聚合约 3.75 次/秒（多个页面叠加），探针只产生 1 条记录；结论为插件行为 | P1 | 通过（只读取证） |
| TC-078-07 | 全部 | 包级全量回归、类型检查与文档/i18n 检查 | 工作区改动 | 运行网关与插件全量测试、typecheck、`check --sdd`、`check --i18n`、`git diff --check` | 网关 269 条、插件 1181 条与检查通过；未构建 FPK、未部署 | P0 | 通过（本轮包级） |
| TC-078-08 | 01/02 | 真实 NAS 部署后日志页显示与搜索复核 | 10.1.28 已部署到 `192.168.0.19` | 打开运行日志页，查看真实新代理请求行；搜索 `proxy`/`[proxy]` 命中历史磁盘记录；搜索其它来源与不存在的关键词 | 新代理请求行只显示时间、级别与正文，无来源前缀；旧记录同样无 `[proxy]` 与来源列；其它来源 `@tnnevol/dsh-fnos` 正常显示并可搜索；无匹配显示空态 | P0 | 通过（10.1.28 真机） |

## 执行结果

- 2026-12-23 包级：
  - `pnpm --filter @tnnevol/fnos-gateway run typecheck` 通过；`pnpm --filter @tnnevol/fnos-gateway test`：37 个测试文件、269 条通过。
  - `pnpm --filter @tnnevol/dsh-fnos run typecheck` 通过；`pnpm --filter @tnnevol/dsh-fnos test`：79 个测试文件、1181 条通过（含 `tests/client/log-display.spec.ts` 4 条与 `tests/host/runtime-sse-routes.spec.ts` 的 task-log 来源测试）。
  - `pnpm exec fnos-dsh-cli check --sdd`（77 需求/77 计划/66 测试文档）、`pnpm exec fnos-dsh-cli check --i18n`（9 语言 × 22 键）、`pnpm run build -- --docs`、`git diff --check` 均通过。
- 2026-12-23 只读排查（10.1.26 运行中的真实 NAS）：
  - 在 0.19 的独立页与桌面 iframe 提高 `performance` 资源计时缓冲后，重新统计 10 秒与 5 秒窗口：各自约每秒 1 次 `/dsh-pet-7340/state`，单次约 1006–1031ms，带 `since` 与 `timeout=1000`；页面各只有一个 `.dsh-pet-root`。
  - 网关日志缓冲区 200 条约 38–51 秒内包含 181–192 条 `/dsh-pet-7340/state`（约 3.75 次/秒），均为 `GET /dsh-pet-7340/state → 200 (1001..1020ms)`；单次探针请求 `/plugins/dsh-fnos/runtime/info` 只产生 1 条日志，未发现重复上报或重复转发。
  - `dsh-pet` 0.4.14 源码确认状态轮询为 1 秒间隔长轮询，请求返回立即续发；因此结论为插件自身行为，多个已打开页面叠加总频率。
- 2026-12-23 10.1.28 真实 NAS（`192.168.0.19`）Chrome 复核：
  - 页面加载后日志页的真实新行只显示时间、级别与正文，例如 `GET /dsh-pet-7340/state → 200 (1004ms)`、`POST /dsh-pet-7340/page-visible → 200 (5ms)`、`GET /dsh-pet-7340/thumb/...webm → 200 (9ms)`；无 `.dsh-fnos-logs-name` 来源列，无 `[proxy]` 文本。主动请求 `GET /plugins/dsh-fnos/runtime/info` 后日志页出现 `GET /plugins/dsh-fnos/runtime/info → 200 (9ms)` 一行，同样无来源列。
  - 在搜索框输入 `proxy` 与 `[proxy]` 命中升级前留在磁盘的代理记录：渲染行只有时间/级别与去掉前缀的正文，无来源列，正文不含 `[proxy]`；搜索 `authorized-directories` 或 `@tnnevol/dsh-fnos` 时，本插件其它任务日志仍显示 `@tnnevol/dsh-fnos` 来源列与完整正文（如 `[dsh-fnos] [authorized-directories] refresh-success {"count":6}`），来源与检索均正常。
  - 搜索 `no-such-log-needle-xyz` 无匹配，面板只显示缺省组件「暂无日志。」；清空搜索后恢复真实日志。
  - 另用页面内临时 SSE 模拟覆盖：首次加载 6 行骨架、查询变化重建 `/runtime/logs/stream?limit=200&q=needle&scope=files`、旧 SSE 关闭且旧列表不保留、错误态重试回骨架、`gateway-proxy` 与旧 `@tnnevol/dsh-fnos` + `[proxy] ` 来源隐藏与剥前缀、`dsh-pet` 等来源保留。验证结束后刷新页面清除临时 mock；未改 NAS 配置。

## 结论

包级实现与真机验证通过：网关代理请求日志已去掉 `[proxy]` 前缀，宿主以独立短来源 `gateway-proxy` 存储并由面板隐藏来源列，历史 `@tnnevol/dsh-fnos [proxy] …` 记录同样兼容展示；普通任务日志与其它来源保持不变。dsh-pet `/state` 高频请求已确认为插件自身约每秒长轮询，不是网关自动识别或重复代理。10.1.28 已部署到真实 fnOS NAS，Chrome 复核 TC-078-08 通过（真实新行、真实历史磁盘记录搜索、其它来源与无结果空态）；记录见 `docs/validation/FNOS-079-nas-release-10.1.28-2026-12-23.md`。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-23 | 10.1.28 真实 NAS Chrome 验收：TC-078-08 更新为通过；新增真实新代理请求行、历史 `[proxy]` 搜索、其它来源与无结果空态证据，及临时 SSE mock 的加载/重连/错误互斥结果；测试文档 `status: 通过`。 |
