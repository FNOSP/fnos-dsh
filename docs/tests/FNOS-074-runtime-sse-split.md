---
id: FNOS-074
title: FNOS-074 运行页接口拆分与日志、实时信息 SSE 化测试用例
description: 验证运行信息、指标、进程与日志接口拆分，指标/进程/日志 SSE 推送与重连，既有 SSE 改用专业库，网关反代 SSE 的首包、帧完整性、断连释放与配置结论。
requirement: /requirements/FNOS-074-runtime-sse-split
plan: /plans/PLAN-FNOS-074-runtime-sse-split
status: in-progress
owner: tnnevol
targetVersion: 10.1.10
lastVerified: 2026-12-21
verifiedAt: 2026-12-21
---

# FNOS-074 运行页接口拆分与日志、实时信息 SSE 化测试用例

> 关联需求：[FNOS-074](/requirements/FNOS-074-runtime-sse-split)；关联计划：[PLAN-FNOS-074](/plans/PLAN-FNOS-074-runtime-sse-split)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-074-01 | 删除 `runtime/status` 聚合接口；`runtime/info` 独立、`runtime/metrics/stream`、`runtime/processes/stream`、`runtime/logs/stream` 分离；前端独立失败 | 仍一次查询全集或一个区域失败拖垮整页 |
| FNOS-074-02 | 指标 SSE 首帧与后续帧、独立 CPU 采样、缺失值 `null`、重连与清理 | 首帧伪造 CPU、泄漏定时器/会话、断线无限报错 |
| FNOS-074-03 | 进程 SSE 首帧与更新、可枚举标志、排序与保护规则、kill 仍为 POST | 进程慢阻塞指标；根/网关入口可被结束 |
| FNOS-074-04 | 日志 SSE 快照 + 实时增量、级别/搜索/条数/历史文件筛选、不丢不重、无轮询、界面移除刷新间隔 | 快照后新增日志丢失或重复、连接不关闭、筛选不重连 |
| FNOS-074-05 | 插件更新、依赖修复、网关白名单三条流全部由 `better-sse` 生成；依赖修复浏览器端用 `eventsource-parser`；无手写 SSE | 某条流仍手写帧/心跳/解析，产物漏打库导致运行时失败 |
| FNOS-074-06 | 网关透传 SSE 首包及时、无注入心跳、帧原样、断连释放上游、必要头；配置结论 | 网关定时注释截断帧、缓冲导致日志延迟、断连泄漏连接 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-074-01 | 01 | 路由拆分与旧聚合接口移除 | 注册插件运行路由的捕获桩 | 检查注册路径集合 | 有 `runtime/info`、`runtime/metrics/stream`、`runtime/processes/stream`、`runtime/logs/stream`、`runtime/kill`、`runtime/task-log`；无 `runtime/status` 与 `runtime/logs` | P0 | 通过（包级） |
| TC-074-02 | 01 | `runtime/info` 只返回运行信息 | 调用解耦后的 `readRuntimeInfo` | 读取 `pid/platform/ports/processScope/uid` | 字段正确且不调用进程枚举与指标采集；可同步返回端口 | P0 | 通过（包级） |
| TC-074-03 | 01 | 前端运行页独立请求与失败隔离 | 源码/组件静态契约 | 检查 `RuntimeStatusCard`、`RuntimeProcessList` | 卡片只请求 info 与指标 SSE；进程列表自行订阅进程流；不再 `fetchRuntimeStatus` 或 `setInterval` 轮询 | P0 | 通过（包级） |
| TC-074-04 | 02 | 指标 SSE 事件流与首帧 | `better-sse` 会话 + 可控间隔（如 30ms）驱动指标路由 | 建连读取多帧 | `content-type: text/event-stream`；首事件 `metrics`，首帧 `cpuPercent` 缺省；后续帧给出 0–100；断开后定时器停止 | P0 | 通过（包级） |
| TC-074-05 | 02 | 独立 CPU 采样与缺失值为 null | 两个独立采样器 / 无 `/proc` | 分别采样两帧 | 两连接互不覆盖上一帧；读不到磁盘/网络时为 `null` 而非 0 | P0 | 通过（包级） |
| TC-074-06 | 02 | 指标客户端 SSE 订阅与重连清理 | stub `EventSource` | 建立、收到事件、调用取消 | URL 为指标流；按事件 `metrics` 回调解析；取消调用 `close()`；`error` 仅在未关闭状态回调 | P1 | 通过（包级） |
| TC-074-07 | 03 | 进程 SSE 事件流 | 可控间隔驱动进程路由 | 建连读取 `processes` 事件 | 包含 `processes`、`processTreeAvailable`、`processScope`；周期推送；断开退订/清理 | P0 | 通过（包级） |
| TC-074-08 | 03 | 结束与强制结束仍为受保护 POST | 源码与现有回归 | 检查路由与保护名单 | kill 仍 POST + 同源 + 限体；根与 `gateway-proxy.mjs` 受保护；排序规则不变 | P0 | 通过（包级） |
| TC-074-09 | 04 | 日志 SSE 快照 + 实时增量不丢不重 | 宿主日志采集器与 logs 路由；可控测试日志 | 先建连拿快照，再产生新日志并匹配/不匹配筛选 | 首事件 `snapshot` 含匹配日志与 `logDirectory`；新匹配日志以 `entry` 到达一次；不匹配不推送；无重复 `seq` | P0 | 通过（包级） |
| TC-074-10 | 04 | 日志筛选/条数/历史文件透传 | 建连 URL 解析 | 传入 `limit/level/q/scope=files` | 服务端按相同语义读快照并只推送匹配的实时条目 | P0 | 通过（包级） |
| TC-074-11 | 04 | 日志客户端筛选变化重连与无轮询 | stub `EventSource` 与源码静态检查 | 改变 level/query/limit；检查面板源码 | 每次变化关闭旧连接并用新查询参数新建；首帧替换、增量按 `seq` 去重限制条数；移除 `REFRESH_OPTIONS`、`refreshSeconds`、`setInterval` 与不刷新文案 | P0 | 通过（包级） |
| TC-074-12 | 04 | 日志错误不刷屏与恢复 | stub EventSource 触发 error 后事件恢复 | 观察回调次数 | 同一次断流只提示一次；收到新快照/条目后清错误态 | P1 | 通过（包级） |
| TC-074-13 | 05 | 所有服务端 SSE 使用 better-sse | 读取插件 host 与网关源码/构建产物 | 检查手写 `event:`/`data:` 帧拼接、`res.write` 心跳、`writeHead(...event-stream)` | 插件流与网关流经 `better-sse` 会话封装；产物包含依赖库 | P0 | 通过（包级） |
| TC-074-14 | 05 | 已安装插件更新流事件契约不变 | 驱动或检查路由 | `snapshot / updates / done / error` | 与旧前端契约一致，流结束后关闭会话 | P0 | 通过（包级） |
| TC-074-15 | 05 | 依赖修复流与客户端解析库 | stub fetch 返回分片 SSE（跨块帧、CRLF、心跳），客户端调用 `runDependencyRepairStreaming`；真实路由由桩替换修复执行函数 | 收日志与结果、错误事件、缺 result、跨站 POST | 依赖 `eventsource-parser` 解析多行/分片；保留 `log/result/error` 语义与 `DependencyRepairRequestError`；路由逐行推 `log`、结束推 `result`、异常推 `error` 并释放 sink | P0 | 通过（包级） |
| TC-074-16 | 05 | 网关白名单事件流使用 better-sse 与心跳 | 真实 Unix socket 网关，`sseKeepaliveInterval: 10` | 建连并读取 `paths` 事件与心跳 | 事件为 `paths` 且数据完整；空闲持续收到库生成注释心跳；断开退订 | P0 | 通过（包级） |
| TC-074-17 | 06 | 网关代理 SSE 不注入心跳且原样透传 | 上游 Node HTTP 服务返回 `text/event-stream` 多帧，经真实网关请求 | 客户端读流，检查响应头和正文 | 网关不插入自定义 `: keep-alive` 注释；事件帧字节/顺序完整；有 `cache-control: no-cache, no-transform` 与 `x-accel-buffering: no`，无 `content-length` | P0 | 通过（包级） |
| TC-074-18 | 06 | 网关首包及时 | 上游先发一个事件后保持连接不发 | 客户端计时收到第一段数据 | 在连接超时前立即收到首个事件，不等待上游结束 | P0 | 通过（包级） |
| TC-074-19 | 06 | 网关下游断开释放上游 | 上游记录请求 `close` | 客户端收到首事件后断开 | 网关销毁上游请求/响应，上游 `close` 在短时间内触发；无持续写入 | P0 | 通过（包级） |
| TC-074-20 | 06 | 网关配置与文档结论 | 核对应用 manifest、启动脚本、网关配置与文档 | 搜索 SSE 超时/缓冲配置并阅读说明 | 结论为无需新增仓库配置项；说明上游心跳/反代要求与真机复核步骤 | P0 | 通过（包级文档） |
| TC-074-21 | 06 | 真实 NAS 运行页与日志页 SSE | 用户统一部署 10.1.10 后，在 NAS iframe/独立页打开飞牛设置 | 观察运行信息/曲线/进程列表更新、日志实时滚动、断开/恢复 | 页面分别加载、指标与进程持续更新、新日志实时出现无轮询、无控制台报错 | P0 | 待执行（等待用户部署） |
| TC-074-22 | 06 | 真实 NAS 经网关 SSE 头、保活与断连 | 部署后经 fnOS 网关访问插件 SSE | 抓响应头；空闲超过心跳间隔；关闭页面后看网关/宿主日志 | 头含禁缓冲/不转换；超心跳仍保持连接；正常收事件；断开后无残留连接 | P0 | 待执行（等待用户部署） |

## 执行结果

- 2026-12-21 包级（本地开发环境）：
  - `pnpm --filter @tnnevol/dsh-fnos typecheck` 通过。
  - `pnpm --filter @tnnevol/dsh-fnos test`：69 个测试文件、1062 条测试全部通过（其中 FNOS-074 新增/更新：`tests/host/runtime-sse-routes.spec.ts` 9 条、`tests/host/dependency-repair-sse.spec.ts` 3 条、`tests/client/runtime-sse-client.spec.ts` 7 条、`tests/client/dependency-repair-parser.spec.ts` 4 条，均为真实路由或真实解析库路径；`tests/client/runtime-status.spec.ts`、`config-dialog.spec.ts`、`log-panel-layer.spec.ts` 的静态契约已同步更新）。
  - `pnpm --filter @tnnevol/fnos-gateway typecheck` 通过；`pnpm --filter @tnnevol/fnos-gateway test`：34 个测试文件、257 条测试全部通过（含 `tests/sse-proxy.spec.ts` 4 条、`tests/path-allowlist-events.spec.ts` 2 条）。
  - 构建与产物核对：插件 `lib/index.js`、`lib/client.js` 与网关 `app/gateway-proxy.mjs` 均内联 `better-sse` / `eventsource-parser`，无运行时 `require` 外部库；网关产物不再包含 `attachSseKeepalive`。
  - 仓级 `pnpm run check --all` 通过（27 个 turbo 任务、SDD、i18n 与文档构建）；`pnpm run version -- patch --yes` 生成 10.1.10 版本提交与本地 tag（未推送）。
- 本次未构建 FPK、未部署到真实 NAS；TC-074-21..22 仍待用户统一部署后在真实 NAS 上验证（包级结论不外推为真机结果）。
