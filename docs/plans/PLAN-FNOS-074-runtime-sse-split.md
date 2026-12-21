---
id: PLAN-FNOS-074
title: PLAN-FNOS-074 运行页接口拆分与日志、实时信息 SSE 化
description: 以独立运行信息接口 + 指标/进程/日志 SSE 流替代聚合快照与日志轮询；用 better-sse 统一服务端 SSE、eventsource-parser 替换浏览器手写解析；移除网关对代理 SSE 的注入式心跳并补齐首包透传、断连清理与配置核对。
status: in-progress
owner: tnnevol
planDate: 2026-12-21
targetVersion: 10.1.10
lastVerified: 2026-12-21
---

# PLAN-FNOS-074 运行页接口拆分与日志、实时信息 SSE 化

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-074 |
| 计划日期 | 2026-12-21 |
| 对应需求 | [FNOS-074](/requirements/FNOS-074-runtime-sse-split) |
| 计划状态 | 实施完成待部署（包级与全仓检查通过；版本 10.1.10；真实 NAS 等待用户统一部署通知） |

## 技术分析

### 现状

- 运行页：`GET /plugins/dsh-fnos/runtime/status` 在单个处理器里同时解析端口、采集指标、按 uid 扫描 `/proc` 进程树并返回完整 `RuntimeStatus`。`RuntimeStatusCard` 固定 5 秒轮询一次，进程列表由同一响应提供；进程结束走 `POST /runtime/kill`。
- 日志页：`GET /plugins/dsh-fnos/runtime/logs` 每次按 `limit/level/q/scope` 返回 `RuntimeLogSnapshot`；前端默认 5 秒轮询且可切换 0/5/10/30/60 秒。有搜索词时 `scope=files` 合并磁盘历史文件。宿主日志接收器 `registerLogCollector` 的 exporter 把每条日志写入环形缓冲与轮转文件。
- 已有 SSE：
  - `GET /plugins/dsh-fnos/plugins/installed-updates-stream`：手写响应头与 `emit(event, data)`，事件 `snapshot / updates / done / error`；浏览器用原生 `EventSource`。
  - `POST /plugins/dsh-fnos/dependency-repair/run`：手写 SSE；浏览器 `runDependencyRepairStreaming` 手写 `ReadableStream` 分片缓冲与 `event:/data:` 帧解析。
  - 网关 `GET /__fnos-gateway/path-allowlist/events`：手写 SSE 与心跳；`packages/fnos-gateway/src/middleware/sse-keepalive.ts` 另对**所有代理中的上游 SSE** 注入 `: comment\n\n` 心跳。
- 网关代理：`packages/fnos-gateway/src/server/proxy.ts` 使用 `http-proxy-middleware` + `selfHandleResponse`；对 `text/event-stream` 去掉 `content-length`、补 `cache-control: no-cache, no-transform` 与 `x-accel-buffering: no`、`res.flushHeaders()` 后 `proxyRes.pipe(res)`。没有处理下游断连时销毁上游响应；`attachSseKeepalive` 向代理响应写入注释心跳。

### 目标接口与数据

| 路径 | 方法 | 类型 | 数据 |
| --- | --- | --- | --- |
| `/plugins/dsh-fnos/runtime/info` | GET | 一次性 JSON | `RuntimeInfo`：`pid / platform / ports / processScope / uid?` |
| `/plugins/dsh-fnos/runtime/metrics/stream` | GET | SSE（事件 `metrics`） | 每帧 `RuntimeMetrics`：`uptimeMs / cpuPercent? / rssBytes / heap* / disk* / net* / at` |
| `/plugins/dsh-fnos/runtime/processes/stream` | GET | SSE（事件 `processes`） | `RuntimeProcessesSnapshot`：`processes[] / processTreeAvailable / processScope / uid?` |
| `/plugins/dsh-fnos/runtime/logs/stream` | GET | SSE（事件 `snapshot`、`entry`、错误用连接关闭/HTTP 状态） | 首帧 `RuntimeLogSnapshot`；后续每条 `RuntimeLogEntry`。查询参数 `limit / level / q / scope` 与旧日志接口一致 |
| `/plugins/dsh-fnos/runtime/kill` | POST | JSON 写操作 | 不变 |
| `/plugins/dsh-fnos/runtime/task-log` | GET | JSON 写日志 | 不变（非运行页读取接口） |

- 移除 `runtime/status` 与 `runtime/logs`。`runtime-status-contract.ts` 增加新路由常量与上述类型；`RuntimeStatus` 聚合类型删除。
- 指标流默认 1000ms 推一帧：连接建立立即采样并推送首帧，此后 `setInterval` 继续。每个连接创建独立的 CPU 采样器（上一帧 CPU 微秒与时刻），避免多连接共用模块级状态导致百分比跳变；`createMetricsSampler()` 是唯一采样入口（模块级 `lastCpu`、`collectMetrics` 与测试重置钩子均已删除）。
- 进程流默认 2000ms 采样一次并推送当前快照（含是否可读 `/proc` 与 `processScope`）；进程列表复用 `listProcessTree(process.pid, 'user')` 与既有保护/排序规则。
- 日志流：
  - `registerLogCollector` 在 exporter 收到一条日志并写入缓冲后通知内存订阅者（`subscribeRuntimeLogs(listener)`），监听器抛错不得影响日志采集；插件卸载时清理订阅。
  - 路由先注册监听并暂存期间到达的新条目，再按查询条件读取快照（`readLogsWithScope`），发送 `event: snapshot`；随后把暂存条目中不在快照 `seq` 集合内且匹配筛选条件的条目以 `event: entry` 发出；之后实时转发匹配的新条目。连接断开时退订。
  - 客户端 `useEffect` 依赖 `limit / level / query / hasQuery / t`：关闭旧 `EventSource`，按查询参数新建；收到 `snapshot` 替换当前列表与 `logDirectory`；收到 `entry` 按 `seq` 去重后前插并截断到 `limit`。删除刷新间隔状态、下拉与定时器；用 `errorNotifiedRef` 让同一次断流只弹一次 `runtimeLogFailed`，在 `open` 与收到 `snapshot`/`entry` 时复位，恢复后清掉错误状态。
- 前端解耦：`RuntimeStatusCard` 只负责 `fetchRuntimeInfo()` 与指标 SSE；进程列表组件 `RuntimeProcessList` 自己订阅进程 SSE，接收 `t` 而不接收 `processes/available` 属性；三处错误分别展示，不互相阻塞。指标图保留四宫格与累计值转速率逻辑，采样点上限改为 300（1 秒 × 300 = 5 分钟，与原 5 秒 × 60 相同窗口）。
- 客户端服务 `runtime-status-client.ts` 更新：`fetchRuntimeInfo`、`subscribeRuntimeMetrics`、`subscribeRuntimeProcesses`（或放共享 SSE 客户端助手）、`subscribeRuntimeLogs`（参数 → URL，回调 `snapshot`/`entry`/错误）；保留 `killRuntimeProcess`、`postTaskLog`。所有 `EventSource` 在组件卸载/参数变化时 `close()`。

### SSE 专业库选型与封装

| 侧 | 库 | 版本 | 理由 |
| --- | --- | --- | --- |
| 服务端（插件宿主 + 网关） | `better-sse` | `^0.16.1` | MIT、零依赖、完整 TypeScript 类型、原生支持 Node HTTP/1 `IncomingMessage`/`ServerResponse`；自动管理响应头、重连间隔、注释心跳、断连事件与 `Session.push()`；无运行时依赖适合打进单文件产物 |
| 浏览器（POST 流解析） | `eventsource-parser` | `^4.1.3`（当前 catalog `^3.1.0` 升级） | 活跃维护、无依赖、WHATWG 兼容解析 `feed(chunk)`/`reset()`，替换依赖修复客户端手写帧解析；GET 流继续用浏览器原生 `EventSource` |

- 依赖与构建：
  - 根 `pnpm-workspace.yaml` catalog：新增 `better-sse: ^0.16.1`，`eventsource-parser` 升至 `^4.1.3`。
  - `plugins/dsh-fnos-plugin/package.json` 的 `dependencies` 增加 `better-sse: catalog:` 与 `eventsource-parser: catalog:`；`tsdown.config.ts` 宿主构建 `alwaysBundle` 增加 `better-sse`（并保持 `neverBundle` 不误列），客户端构建 `alwaysBundle` 增加 `/^eventsource-parser(?:\/|$)/u`，确保运行时不依赖宿主模块表或 NAS 再解析包。
  - `packages/fnos-gateway/package.json` 的 `dependencies` 增加 `better-sse: catalog:`；`tsdown.app.config.ts` 的 `noExternal` 与 `tsdown.config.ts` 的 `noExternal` 加入 `better-sse`，使 FPK 的 `app/gateway-proxy.mjs` 自包含。
- 服务端统一封装：插件新增 `src/host/sse.ts` 基于 `better-sse`：`openFnosSse(req,res,options)` 返回 `{ session, isOpen, push(event,data), close() }`；自动抑制已断开时的 `SseError`；默认选项 `keepAlive: 10_000`、`retry: 2000`，可被调用方/测试覆盖（`keepAlive: null` 关闭保活）。所有插件 SSE 路由只通过该封装创建会话与 `push`，不手写响应头/帧/心跳。路由通过 `sseKeepAliveMs` 覆盖保活；间隔作为路由测试可注入选项。
- 既有流替换：
  - `gateway-proxy-routes.ts` 的 installed-updates-stream：改为 `openFnosSse`，`connection.push('snapshot' | 'updates' | 'done' | 'error', data)`；`streamPluginUpdates` 保持分批回调；正常与异常出口均 `connection.close()`。
  - `dependency-repair-routes.ts` 的 run：`openFnosSse` 后调用 `setRepairLogSink(line => connection.push('log', { line }))`；正常完成 `push('result', result)`；内层捕获执行异常后 `push('error', { message })` 再在 finally 里 `release()` + `close()`；会话建立前失败才回 JSON。响应头统一由库产生。
  - `client/services/dependency-repair-client.ts`：`createParser({ onEvent, onError })`；读取 `ReadableStream`，`TextDecoder` 流式解码后 `parser.feed(chunk)`；`log` 事件取 `data.line`，`result` 保存结构，`error` 记录 message；解析错误或缺少 result 抛 `DependencyRepairRequestError`；不再自行按空行拆帧。
  - 网关 `gateway-server.ts` 的 path allowlist events：使用 `better-sse` `createSession(req, res, { keepAlive, retry: 2000 })`；订阅 `pathAllowlist.subscribe(snapshot => session.push(snapshot, 'paths'))`；会话 `disconnected`/响应 `close` 时退订；`sseKeepaliveInterval` 仍为可配置测试参数，`null` 关闭保活，默认使用 `DEFAULT_SSE_KEEPALIVE_INTERVAL`（15 秒）。删除手写 `writeHead`/`res.write` 与 `src/middleware/sse-keepalive.ts`，网关 `README.md` 目录树同步移除该文件。

### 网关 SSE 反向代理加固与配置结论

- **透传不改帧**：删除 `proxy.ts` 中对 `eventStream` 调用 `attachSseKeepalive` 的逻辑，不再由网关向代理流写入 `: keep-alive\n\n`。原因：该注释以空行结束，若上游事件因为 TCP 分片或大响应被拆成多次 `res.write`，网关定时器插入的空行会在事件帧中途提前触发事件分发，拆坏 `result`/`log` 等负载；上游 `better-sse` 会话自带周期注释心跳，生产者保活即可保住整条链路。网关自己产生的 allowlist 事件流同样由 `better-sse` 保活。
- **首包及时**：保留 `res.flushHeaders()`、去掉 `content-length`、`accept-encoding: identity`、`copyResponseHeaders` 对事件流补充 `cache-control: no-cache, no-transform` 与 `x-accel-buffering: no`。`better-sse` 自身默认响应头也含 `Content-Type: text/event-stream`、`Cache-Control: private, no-cache, no-store, no-transform, must-revalidate, max-age=0`、`X-Accel-Buffering: no`。
- **断连清理**：在 `writeUpstreamResponse` 对 `eventStream`/管道响应增加：
  - 下游 `res` 在未正常结束时触发 `close` → `proxyRes.destroy()`（断开上游连接，使插件 `better-sse` 会话收到 `disconnected` 并清理定时器/日志订阅；网关自身也清掉上游请求）；
  - 上游 `proxyRes` `error` → 若下游未结束则 `res.destroy()`；`proxyRes` 关闭后再移除上述监听，避免正常结束时误销毁。
  - `http-proxy-middleware` 自身已在请求 `aborted` 时中止上游请求，新增测试验证 SSE 长响应同样及时关闭。
- **配置结论**：仓库内网关与应用启动脚本没有 SSE 专用超时/缓冲配置项；Node HTTP 服务器 `requestTimeout` 只计时接收完整请求，不限制长响应；`DSH` 内置 webserver 压缩中间件已排除 `text/event-stream`。本需求不需要新增环境变量、`manifest`、`app/ui/config` 或「Web 参数」字段；网关注释与文档说明上游 `better-sse` 默认 10s 心跳、网关 allowlist 15s 心跳足以维持空闲连接，前提是 fnOS 平台反向代理保留 `Cache-Control: no-transform` 与 `X-Accel-Buffering: no` 且不启用主动缓冲。真机部署后通过抓取网关响应头、等待超过心跳间隔与断开连接观察上游日志复核；若平台代理强制缓冲或超时，再在平台层调整，不通过源码改已安装文件。
- **不再手写 SSE**：`packages/fnos-gateway/src/middleware/sse-keepalive.ts` 删除；相关测试改为断言 `better-sse` 心跳与透传原样，不再期待手写注释文本。

### 影响文件

| 文件 | 变更 |
| --- | --- |
| `pnpm-workspace.yaml`、`pnpm-lock.yaml` | catalog 新增 `better-sse`、升级 `eventsource-parser`；安装依赖 |
| `plugins/dsh-fnos-plugin/package.json`、`tsdown.config.ts` | 依赖声明与打包内联 |
| `packages/fnos-gateway/package.json`、`tsdown.config.ts`、`tsdown.app.config.ts` | 依赖声明与网关产物内联；删除 `src/middleware/sse-keepalive.ts` |
| `plugins/dsh-fnos-plugin/src/contracts/runtime-status-contract.ts` | 新路由常量与 `RuntimeInfo`、`RuntimeProcessesSnapshot`；删除聚合 `RuntimeStatus` 与旧日志路由常量 |
| `plugins/dsh-fnos-plugin/src/host/runtime-status.ts` | 新增 `readRuntimeInfo`、`createMetricsSampler`；保留指标与进程采集；删除或不再使用 `readRuntimeStatus` |
| `plugins/dsh-fnos-plugin/src/host/runtime-logs.ts` | 新增日志订阅（`subscribeRuntimeLogs`），exporter 写缓冲后通知；保持落盘与搜索合并 |
| `plugins/dsh-fnos-plugin/src/host/runtime-status-routes.ts` | 注册 info、metrics SSE、processes SSE、logs SSE 与 kill；移除 status/logs 旧路由；支持测试注入间隔 |
| `plugins/dsh-fnos-plugin/src/host/sse.ts`（新增） | `better-sse` 统一会话封装 |
| `plugins/dsh-fnos-plugin/src/host/gateway-proxy-routes.ts`、`dependency-repair-routes.ts` | 既有 SSE 改走统一封装 |
| `plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts` | 拆分为 info/metrics SSE/processes SSE/logs SSE 客户端；保留 kill 与 task-log |
| `plugins/dsh-fnos-plugin/src/client/services/dependency-repair-client.ts` | 用 `eventsource-parser` 替换手写解析 |
| `plugins/dsh-fnos-plugin/src/components/{RuntimeStatusCard,RuntimeProcessList,RuntimeLogPanel}.tsx` | 分别接入独立接口/SSE；日志页移除轮询与刷新间隔；错误分区展示 |
| `plugins/dsh-fnos-plugin/src/client/locales*.ts` | 移除不再使用的刷新间隔文案（9 种语言键集合保持完整） |
| `packages/fnos-gateway/src/server/{proxy,gateway-server}.ts`、`middleware/response-headers.ts` | SSE 透传、断连清理；allowlist 流改 `better-sse`；删除手写 keepalive |
| `plugins/dsh-fnos-plugin/tests/**`、`packages/fnos-gateway/tests/**` | 路由/客户端/流协议/网关透传与断连测试；更新静态断言 |
| `docs/plugins/dsh-fnos.md`、`docs/plugins/index.md` | 用户可见文档：运行接口拆分、日志实时 SSE、反代行为 |
| 本需求/计划/测试文档与索引、sidebar、应用 `changelog` | SDD 记录、版本 10.1.10 |

未改动：DSH 官方源码、`apps/fn-deepseek-harness/cmd/*` 启动脚本（无需新增配置）、用户数据与凭据。

## 任务分解

| 编号 | 任务 | 验收关联 | 状态 |
| --- | --- | --- | --- |
| T01 | 新增 FNOS-074 需求、计划、测试文档与索引/sidebar | 文档规范 | 已完成（索引与 sidebar 已登记） |
| T02 | 引入 `better-sse` / `eventsource-parser`，更新 catalog、lockfile 与打包外部配置 | FNOS-074-05 | 已完成（产物已内联两库） |
| T03 | 拆分运行接口并实现指标/进程/日志 SSE 与前端分区接入 | FNOS-074-01..04 | 已完成（包级测试通过） |
| T04 | 替换插件更新流、依赖修复流（含客户端解析）与网关白名单流为专业库 | FNOS-074-05 | 已完成（插件与网关测试通过） |
| T05 | 网关 SSE 反代：移除注入心跳、断连清理、配置核对与测试 | FNOS-074-06 | 已完成（包级测试通过；真机待部署复核） |
| T06 | 包级/全仓检查、文档回填、版本 10.1.10；等待用户部署 | 全部 | 进行中（检查与版本提交完成；统一部署待通知） |

## 验证

- 包级（已通过）：`pnpm --filter @tnnevol/dsh-fnos typecheck` 通过；`pnpm --filter @tnnevol/dsh-fnos test` 69 个测试文件、1062 条测试全部通过；`pnpm --filter @tnnevol/fnos-gateway typecheck` 通过；`pnpm --filter @tnnevol/fnos-gateway test` 34 个测试文件、257 条测试全部通过。
- 新增流测试：`runtime-sse-routes.spec.ts`（真实 Node HTTP 服务 + `eventsource-parser` 解析）覆盖路由拆分、`runtime/info`、跨站 403、指标首帧/后续帧/断连停止、进程流、日志流快照/增量/筛选/`scope=files`/`logDirectory`/订阅异常隔离与断开退订；`runtime-sse-client.spec.ts` 覆盖 `fetchRuntimeInfo`、三项 SSE 订阅、取消与 `error` 状态；`dependency-repair-parser.spec.ts` 与 `dependency-repair-sse.spec.ts` 覆盖 `log/result/error` 事件、分片/CRLF/注释解析、权限拒绝；`sse-proxy.spec.ts` 与 `path-allowlist-events.spec.ts` 覆盖网关心跳由 `better-sse` 产生、透传不改帧、不注入注释、首包及时、下游断开释放上游、上游断开结束下游与 allowlist 退订。
- 构建（已通过）：`pnpm --filter @tnnevol/fnos-gateway build` 与 `run build:app`、`pnpm --filter @tnnevol/dsh-fnos build`；`lib/index.js`、`lib/client.js` 与 `apps/fn-deepseek-harness/app/gateway-proxy.mjs`（gitignored 生成物）内联 `better-sse` / `eventsource-parser`，网关产物中不再含 `attachSseKeepalive`。未构建 FPK，不部署。
- 仓级（已通过）：`pnpm run check --all` 通过（27 个 turbo 任务，含 SDD、i18n 与文档构建）；`pnpm run version -- patch --yes` 生成 10.1.10 版本提交与本地 tag（不推送、不部署）。
- 真实 NAS（待执行）：等待用户部署通知后按测试文档 TC-074-21..22 真机项复核（SSE 经 fnOS 网关首包、心跳、长连接、断连释放、运行页与日志页界面）；包级结果不外推为真机结论。

## 回滚

- 代码回滚到 10.1.9：恢复 `runtime/status`、`runtime/logs` 与客户端轮询，恢复既有手写 SSE 与网关心跳；无用户数据或配置文件迁移，日志缓冲与授权目录格式未变。
- 旧接口在 10.1.10 中直接移除，回滚版本即可恢复；已部署后回滚无需清理任何新持久化数据。
