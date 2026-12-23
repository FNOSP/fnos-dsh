---
id: PLAN-FNOS-078
title: PLAN-FNOS-078 运行日志代理请求前缀清理
description: 去掉网关请求日志的 `[proxy]` 固定前缀，通过 task-log 可选来源标记与独立命名 logger 存储为 `gateway-proxy`，并在运行日志面板归一化隐藏来源前缀、兼容旧日志；补网关与插件回归测试及 SDD/应用文档。
requirement: /requirements/FNOS-078-runtime-log-request-prefix
status: completed
owner: tnnevol
planDate: 2026-12-23
targetVersion: 10.1.27
lastVerified: 2026-12-23
---

# PLAN-FNOS-078 运行日志代理请求前缀清理

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-078 |
| 计划日期 | 2026-12-23 |
| 对应需求 | [FNOS-078](/requirements/FNOS-078-runtime-log-request-prefix) |
| 计划状态 | 已完成（10.1.28 已部署真实 NAS，Chrome 验证 TC-078-08 通过） |

## 计划目标

实现 FNOS-078-01 至 FNOS-078-03：去掉网关代理请求日志的 `[proxy]` 与 `@tnnevol/dsh-fnos` 固定前缀显示，保留检索与历史兼容，不改变其它日志来源；记录 dsh-pet `/state` 请求频率的排查结论。

## 影响范围

| 需求功能 | 代码模块 | 配置/数据 | 测试 | 文档 | 目标环境 |
| --- | --- | --- | --- | --- | --- |
| FNOS-078-01 | `packages/fnos-gateway/src/server/proxy-request-log.ts`、`plugins/dsh-fnos-plugin/src/host/runtime-status-routes.ts`、`plugins/dsh-fnos-plugin/src/components/RuntimeLogPanel.tsx` | 无持久化格式变更；task-log 新增可选 `source=proxy` 查询参数 | `packages/fnos-gateway/tests/proxy-request-log.spec.ts`、`plugins/dsh-fnos-plugin/tests/host/runtime-sse-routes.spec.ts` | 本计划、需求、测试用例、插件说明 | DSH Web、真实 NAS |
| FNOS-078-02 | `plugins/dsh-fnos-plugin/src/client/log-display.ts`（新增）、`RuntimeLogPanel.tsx`、网关上报 URL | 旧磁盘日志只读兼容，不改写历史文件 | `plugins/dsh-fnos-plugin/tests/client/log-display.spec.ts`、`log-display` 面板断言 | 同上 | 同上 |
| FNOS-078-03 | 无代码变更（调查结论） | 无 | 实测页面资源计时、网关日志快照与探针 | 需求调研结论、测试用例记录 | 真实 NAS 页面调查 |

## 当前与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 网关日志正文 | `formatRecord()` 固定写 `[proxy] ` 前缀 | 正文只写方法、路径、状态与耗时 | 无格式迁移；测试同步更新 |
| 来源识别 | 网关上报不带来源标记，宿主按插件 logger 自动记为 `@tnnevol/dsh-fnos` | 网关上报带 `source=proxy`；宿主仅在识别该标记时调用命名 logger `gateway-proxy`，其余调用沿用默认 logger | 旧版本宿主忽略未知参数，仍可记录日志（无破坏） |
| 日志面板展示 | 直接渲染 `entry.name` 与 `entry.text` | `presentLogEntry()` 将 `gateway-proxy` 与旧 `@tnnevol/dsh-fnos` + `[proxy] ` 归一为空来源、去前缀正文；空来源不渲染来源 span | 历史内存/磁盘条目只读展示兼容，写入与存储结构不变 |
| `/state` 轮询 | dsh-pet 以 1 秒长轮询访问状态接口，经网关形成 1 条/请求日志 | 不改变插件与网关识别；确认为插件自身行为并记录 | 无代码变更 |

## 设计决策

- **不改网关日志过滤/采样**：每个请求日志仍保留，避免静默隐藏真实代理错误；只是去掉固定文本前缀，降低噪声与视觉负担。
- **不改日志落盘格式**：来源名仍写入 `name` 字段，正文仍为单行；避免破坏搜索、去重、历史解析与旧版本兼容。
- **来源标记只接受 `proxy`**：其它值回退默认 logger，避免任意调用方伪造来源名称；不引入新的安全面。
- **展示层兼容旧记录**：旧磁盘日志中 `@tnnevol/dsh-fnos` + `[proxy] ` 前缀在渲染时归一，不修改历史文件；新记录由网关与宿主直接写干净正文。

```mermaid
sequenceDiagram
  participant GW as 网关代理
  participant H as dsh-fnos 宿主
  participant L as 宿主日志服务
  participant UI as 运行日志面板
  GW->>H: GET task-log?level=info&text=GET /x → 200 (1ms)&source=proxy
  Note over H: 变更点：识别 source=proxy<br/>使用命名 logger gateway-proxy
  H->>L: info(GET /x → 200 (1ms))，name=gateway-proxy
  L-->>UI: 快照/增量条目 name=gateway-proxy, text=GET /x → 200 (1ms)
  Note over UI: 变更点：presentLogEntry 归一<br/>不渲染来源列，只显示正文
  UI-->>UI: 显示 GET /x → 200 (1ms)
```

## 任务分解

| 任务 | 对应功能 | 内容 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-078-T01 | FNOS-078-01 | 去掉网关 `formatRecord` 的 `[proxy] ` 前缀；上报追加 `source=proxy`；宿主 task-log 按标记选择命名 logger | 网关单测与宿主路由单测 | 已完成 |
| PLAN-FNOS-078-T02 | FNOS-078-01/02 | 新增日志展示归一化并在运行日志面板接入，空来源不渲染来源列；兼容旧磁盘记录 | `log-display` 客户端单测、既有面板静态契约与插件全量测试 | 已完成 |
| PLAN-FNOS-078-T03 | FNOS-078-03 | 排查 dsh-pet `/state` 频率来源，记录源码与 0.19 页面实测、网关日志条数与探针结论 | 页面资源计时、网关日志快照、单次探针 | 已完成 |
| PLAN-FNOS-078-T04 | 全部 | 更新需求/计划/测试文档、索引与侧边栏、插件文档与九语言应用变更日志；包级回归与检查 | 全量测试、类型检查、`check --sdd`、`check --i18n`、`build -- --docs`、`git diff --check` | 已完成（未构建 FPK/未部署） |
| PLAN-FNOS-078-T05 | FNOS-078-01/02 | 真实 NAS 部署后复核日志页新旧记录显示、来源与搜索 | 10.1.28 在 `192.168.0.19` 运行日志页复核（Chrome） | 已完成（10.1.28 真机通过） |

## 验证方式

- 网关包级：`pnpm --filter @tnnevol/fnos-gateway run typecheck`、`pnpm --filter @tnnevol/fnos-gateway test`（37 文件 269 条通过）。
- 插件包级：`pnpm --filter @tnnevol/dsh-fnos run typecheck`、`pnpm --filter @tnnevol/dsh-fnos test`（79 文件 1181 条通过，含新增 `tests/client/log-display.spec.ts` 4 条与宿主 task-log 来源测试）。
- 仓库校验：`pnpm exec fnos-dsh-cli check --sdd`（77 需求/77 计划/66 测试文档）、`pnpm exec fnos-dsh-cli check --i18n`（9 语言 × 22 键）、`pnpm run build -- --docs`、`git diff --check`，均通过。
- 真实设备：本轮按用户要求不做部署、不构建 FPK；统一部署后在 0.19 的日志页复核新旧请求日志行、其它来源日志与搜索。

## 风险与回滚

- **旧版本宿主兼容**：未升级的插件宿主会忽略 `source=proxy`，仍以本插件来源记录正文（正文已无 `[proxy]` 前缀），功能不中断；部署后宿主与插件需一同更新才获得短来源与隐藏来源列效果。
- **来源检索变化**：旧代理日志来源名仍为 `@tnnevol/dsh-fnos`，新日志为 `gateway-proxy`；搜索 `proxy` 两者都可命中，搜索旧包名只命中旧记录。展示与搜索含义在测试中固定。
- **无数据迁移**：历史磁盘日志原文不改写，回滚只需还原代码；新增代码文件与测试可随回滚移除。
- **非目标问题**：dsh-pet 自身高频长轮询仍存在，日志缓冲可能较快滚动；如要治理需另立需求。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-23 | 初始登记并完成 T01–T03：去掉网关 `[proxy]` 前缀并增加 `source=proxy`，宿主命名 logger 写 `gateway-proxy`，面板归一化隐藏来源并兼容旧记录；完成 dsh-pet `/state` 排查。 |
| 2026-12-23 | 10.1.28 部署真实 NAS 后完成 T05：日志页新代理请求、搜索历史 `[proxy]` 记录、其它来源与无结果空态均通过 Chrome 复核；TC-078-08 更新为通过，详见 `docs/validation/FNOS-079-nas-release-10.1.28-2026-12-23.md`。 |
