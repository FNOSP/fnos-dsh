---
id: PLAN-FNOS-080
title: PLAN-FNOS-080 运行日志自动刷新开关
description: 在 RuntimeLogPanel 底部增加基于 DshSwitch 的自动刷新开关，以 autoRefresh 状态门控日志 SSE Effect 并在清理函数关闭连接；补齐九语言文案、样式、契约测试、应用变更日志与真实 NAS 验证。
requirement: /requirements/FNOS-080-runtime-log-auto-refresh
status: completed
owner: tnnevol
planDate: 2026-12-23
targetVersion: 10.1.30
lastVerified: 2026-12-23
---

# PLAN-FNOS-080 运行日志自动刷新开关

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-080 |
| 计划日期 | 2026-12-23 |
| 对应需求 | [FNOS-080 运行日志自动刷新开关](/requirements/FNOS-080-runtime-log-auto-refresh) |
| 计划状态 | 已完成（包级验证、10.1.30 发布、真实 NAS 应用中心升级与 Chrome 验收均完成） |
| 目标版本 | 10.1.30（patch，版本提交单独生成） |

## 计划目标

实现 FNOS-080-01 至 FNOS-080-03：在运行日志组件底部增加「自动刷新」开关，默认开启；关闭时通过日志 SSE 订阅句柄断开当前连接并保留已显示日志，暂停期间筛选变化不建连接；开启时按当前级别、搜索词与条数建立新连接，等待首帧期间显示骨架，收到快照后恢复数据与实时追加。同步九语言文案、样式、契约测试、应用变更日志和 SDD 文档，并完成真实 NAS Chrome 验收。

## 影响范围

| 模块 | 文件 | 影响 |
| --- | --- | --- |
| 日志面板 | `plugins/dsh-fnos-plugin/src/components/RuntimeLogPanel.tsx` | 新增 `autoRefresh`（默认 true）与开关处理；日志 SSE Effect 在关闭时提前返回，清理函数继续关闭连接；底部渲染开关；暂停无数据时显示暂停说明 |
| 样式 | `plugins/dsh-fnos-plugin/src/styles/index.scss` | 新增 `.dsh-fnos-logs-auto-refresh` 页脚布局；只使用 DSH 语义变量，字号 14px，无硬编码颜色 |
| 语言包 | `src/client/locales.ts` 与 `locales.{de,es,fr,it,ja,ko,ru}.ts` | 新增九语言 `runtimeLogAutoRefresh`（中文「自动刷新」）与 `runtimeLogPaused` |
| 自动化测试 | `plugins/dsh-fnos-plugin/tests/client/log-auto-refresh.spec.ts`、`menu-loading-states.spec.ts`、`runtime-sse-client.spec.ts` | 新增开关/暂停重连/九语言契约；既有日志 Effect 依赖和加载契约随实现更新 |
| 发布文案与文档 | `apps/fn-deepseek-harness/i18n/*`、`docs/requirements/FNOS-080-runtime-log-auto-refresh.md`、`docs/plans/PLAN-FNOS-080-runtime-log-auto-refresh.md`、`docs/tests/FNOS-080-runtime-log-auto-refresh.md`、索引、导航、插件说明 | 九语言应用 changelog 写入本次功能；登记 SDD 三文档与导航；真实环境证据写入 `docs/validation/` |

## 当前与目标设计

```mermaid
stateDiagram-v2
    [*] --> Loading: 打开日志页（自动刷新默认开启）
    state "开启：正在加载（骨架）" as Loading
    state "开启：已加载（数据或空态）" as Live
    state "开启：读取失败" as Error
    state "关闭：自动刷新暂停（保留当前日志）" as Paused
    Loading --> Live: 收到 snapshot（有数据或空结果）
    Loading --> Error: SSE 失败
    Live --> Loading: 开启时筛选/条数变化或重新订阅
    Live --> Error: SSE 中断
    Error --> Loading: 开启时点击重试
    Live --> Paused: 关闭开关（Effect 清理调用 stream.close）
    Loading --> Paused: 关闭开关（取消等待、关闭连接）
    Error --> Paused: 关闭开关（清除流错误显示）
    Paused --> Paused: 编辑级别/搜索/条数（不新建连接、保留当前日志）
    Paused --> Loading: 开启开关（按当前筛选新建 SSE）
```

当前实现只有一个日志 SSE Effect：筛选、条数或重试变化时先关闭旧句柄再新建连接；加载、空结果、失败重试分支已分离。目标实现增加一个界面状态 `autoRefresh`（初始 `true`）：

- 开关处理函数在同一次界面更新中写入 `autoRefresh`、清空 `streamError` 并把 `loading` 设为开启值：关闭时立即隐藏骨架/错误并保留 `entries`；开启时立即回到骨架，随后 Effect 使用当前级别、搜索词、条数与重试计数创建新连接。
- Effect 在 `!autoRefresh` 时直接返回，不创建 `EventSource`；开启时保持现有订阅与回调。Effect 依赖加入 `autoRefresh`，因此关闭时 React 先执行上一次订阅的清理函数 `stream.close()`，再进入暂停分支。组件卸载或切换菜单的既有清理逻辑不变。
- 暂停分支在 `entries` 非空时继续渲染原列表；`entries` 为空且 `autoRefresh === false` 时用现有缺省组件显示 `runtimeLogPaused`，避免把「暂停且尚未收到快照」误报成「暂无日志」。开启后 `loading` 为 true，骨架分支优先于旧数据/空态。
- 页脚放在 `.dsh-fnos-logs-body` 之后、`.dsh-fnos-logs` 内部，使用 `<label>` 包裹可见 `<span>{t('runtimeLogAutoRefresh')}</span>` 与共享 `DshSwitch`，并给开关同名 `aria-label`。开关为纯本地界面状态，不调用远端写入，不用 `SwitchWithLoading`，也不持久化。
- 日志数据仍由现有 SSE 服务提供，后端接口、网关、日志采集与其它运行通道均不改动。

```mermaid
sequenceDiagram
    participant U as 用户
    participant C as RuntimeLogPanel
    participant S as 日志 SSE
    U->>C: 关闭「自动刷新」
    C->>C: 同一批更新：autoRefresh=false、loading=false、清 streamError
    C-->>U: 保留已有日志，开关显示关闭
    C->>S: Effect 清理调用 stream.close()
    S-->>C: 连接关闭，不再有 entry 事件
    Note over C,S: 暂停期间筛选变化不调用 new EventSource
    U->>C: 开启「自动刷新」
    C->>C: 同一批更新：autoRefresh=true、loading=true、清错误
    C-->>U: 显示加载骨架
    C->>S: 使用当前 level/query/limit 新建一条 SSE
    S-->>C: snapshot 后替换为最新日志，随后 entry 实时追加
```

## 验证策略

- 插件类型检查与全量测试：覆盖默认开启、关闭提前返回且清理函数关闭连接、开关处理同批清错与 loading 映射、页脚位于主体之后且使用共享 Switch/九语言键、既有日志加载与 SSE 客户端契约更新。
- 仓库检查：`check --sdd`、`check --i18n`、`pnpm run build -- --docs`、`git diff --check`。
- 本地发布：先功能提交并保持工作区干净，再用 `pnpm run version -- patch --yes` 生成独立版本提交到 10.1.30（tag 仅本地，不推送），构建 x86 FPK 并记录大小与 SHA-256。
- 真实 NAS：经应用中心「手动安装/更新 → 从电脑上传」升级 10.1.30，用 Chrome 在 `192.168.0.19` 页面检查开关默认态、读屏名称、关闭后底层 `EventSource` 的 `readyState` 与无新连接、暂停时日志行冻结、暂停时筛选不联网、开启后新连接 URL 带当前筛选、骨架与更新恢复；在不改动 NAS 持久配置的前提下完成。10.1.30 同时包含 10.1.29 中尚未真机复验的 FNOS-079 修复，一并复核并登记证据。

## 风险与回滚

- **暂停只停当前视图**：关闭开关不会停止 NAS 上的运行日志采集或其它插件的 SSE/轮询，重新开启会收到最新快照；这是预期边界，避免误认为全局暂停。
- **暂停期间修改筛选**：不立即发起请求，保留旧日志，开启后才按最新条件重连；界面可能短暂显示与当前筛选不一致的冻结记录，这是关闭即不联网的直接结果，文档与测试明确。
- **尚未收到首帧就关闭**：不保留骨架，也不误报没有日志；显示 `runtimeLogPaused` 暂停说明，开启后回到骨架并重连。
- **状态不持久化**：关闭弹框或切换设置菜单会卸载日志面板，结束连接；重新打开默认开启。用户若希望记住暂停状态属于后续需求，本次不写入配置。
- **回滚**：仅前端展示与订阅门控，无数据迁移或后端改动；回滚本次代码、语言键、样式与测试即可恢复始终开启的实时日志页。

## 任务分解

| 任务 | 对应功能 | 内容 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-080-T01 | FNOS-080-01/02 | 在 `RuntimeLogPanel` 增加 `autoRefresh`、开关处理、Effect 门控与暂停态渲染 | 类型检查与源码契约测试 | 已完成 |
| PLAN-FNOS-080-T02 | FNOS-080-03 | 补齐九语言开关/暂停说明、底部页脚样式与共享 Switch 的可访问名称 | 九语言与样式契约、类型检查 | 已完成 |
| PLAN-FNOS-080-T03 | FNOS-080-01/02/03 | 新增 `log-auto-refresh.spec.ts` 并同步既有日志契约；写九语言应用 changelog 与插件说明 | 插件测试、`check --sdd`、`check --i18n`、文档构建、差异检查 | 已完成 |
| PLAN-FNOS-080-T04 | FNOS-080-03 | 功能提交、独立 `patch` 版本提交 10.1.30、构建 x86 FPK 并记录产物 | `git log`、`git status`、构建产物大小与 SHA-256 | 已完成 |
| PLAN-FNOS-080-T05 | FNOS-080-03 | 真实 NAS 应用中心升级 10.1.30，Chrome 验证自动刷新开关及 10.1.29 遗留修复复验，回填文档 | Chrome 观察与新增验收记录，`check --sdd` | 已完成 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-23 | 初始登记并设计：日志页底部「自动刷新」开关默认开启；关闭时清理函数断开日志 SSE、保留当前日志并在暂停期间阻止重连；开启按当前级别/搜索/条数重连；同步九语言与测试计划，目标版本 10.1.30。 |
| 2026-12-23 | T01–T05 完成：实现底部 `DshSwitch`（默认 `autoRefresh=true`）和九语言/暂停说明/页脚样式/契约测试；插件 typecheck 通过、81 文件 1200 条测试、SDD/i18n、文档构建、差异检查通过；功能提交 `a5a7f960`、版本提交 `ae0d988d`（10.1.30，tag 仅本地），x86 FPK 1,539,575 字节 SHA-256 `0ee2174a…`。经应用中心升级真实 NAS，Chrome 实测开关默认态/关闭断开 SSE 保留记录/暂停改筛选不联网/开启先骨架并按当前筛选重连恢复实时更新均通过，同时复核 10.1.29 四项遗留修复在 10.1.30 真机通过，证据见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`。 |
