---
id: PLAN-FNOS-079
title: PLAN-FNOS-079 设置菜单统一加载骨架与空态互斥
description: 以共享骨架组件统一飞牛设置数据菜单的加载呈现，收紧首次/刷新/重连与重试的状态分支，补齐九语言、回归测试与 SDD 文档；不修改后端契约。
requirement: /requirements/FNOS-079-settings-menu-loading-states
status: completed
owner: tnnevol
planDate: 2026-12-23
targetVersion: 10.1.29
lastVerified: 2026-12-23
---

# PLAN-FNOS-079 设置菜单统一加载骨架与空态互斥

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-079 |
| 计划日期 | 2026-12-23 |
| 对应需求 | [FNOS-079 设置菜单统一加载骨架与空态互斥](/requirements/FNOS-079-settings-menu-loading-states) |
| 计划状态 | 已完成（10.1.28 真实 NAS 首验、10.1.29 修复提交 `fed29eb5`/版本 `e3934d0e`、10.1.30 版本 `ae0d988d` 真机 Chrome 复验 BUG-05～08 均通过，相关真实日志/运行信息/导出目录树正常；10.1.30 未重复全部菜单 mock 注入） |
| 目标版本 | 10.1.29（patch；10.1.28 已装机首验，缺陷修复随 10.1.29 交付待复验） |

## 计划目标

实现 FNOS-079-01 至 FNOS-079-05：在 `@tnnevol/dsh-fnos` 插件内提供统一骨架组件与样式，覆盖飞牛设置中所有数据菜单和数据选择界面；保证加载、有数据、空结果、读取失败四类分支互斥；同步补齐九种语言文案、应用变更日志、测试用例与文档。

## 影响范围

| 模块 | 文件 | 影响 |
| --- | --- | --- |
| 共享骨架 | `plugins/dsh-fnos-plugin/src/components/MenuSkeleton.tsx`、`src/styles/index.scss` | 新增列表、表单、运行读数/指标/图表骨架形态与公共样式 |
| 设置菜单组件 | `AuthorizedDirectoriesCard`、`WebRuntimeCard`、`OutboundProxyCard`、`GatewayProxyCard`、`NpmMirrorCard`、`DependencyRepairCard`、`PluginIndexPanel`、`InstalledPluginsPanel`、`RuntimeStatusCard`、`RuntimeLogPanel` | 加载分支只骨架；数据/空态/错误分支互斥；失败保留重试 |
| 数据选择与运行组件 | `FnosAuthorizedPicker`、`FnosSessionLogHeaderAction`、`RuntimeProcessList` | 选择器/NAS 目录加载骨架与错误缺省页；进程/日志 SSE 重连回到骨架 |
| 语言包 | `src/client/locales.ts` 与 `locales.{de,es,fr,it,ja,ko,ru}.ts` | 新增 `menuLoading`、`gatewayProxyLoading`、`mirrorEmpty`、`indexSourcesEmpty`、`runtimeProcessEmpty`、`runtimeLogLoading`、`gatewayProxyAutoUnavailableTitle`、`runtimeMetricsEmpty`；10.1.29 新增 `indexLoading`、`runtimeInfoLoading`、`runtimeMetricsLoading`、`runtimeProcessLoading`、`outboundProxyLoadFailedTitle`、`outboundProxyLoadFailedHint`，移除 `agentSkillsNone` |
| 测试 | `plugins/dsh-fnos-plugin/tests/client/*.spec.ts` 与新增 `menu-loading-states.spec.ts` | 旧的刷新保留文案/转圈契约更新为骨架；新增四态互斥与九语言覆盖 |
| 文档与发布文案 | `docs/requirements/FNOS-079-settings-menu-loading-states.md`、`docs/plans/PLAN-FNOS-079-settings-menu-loading-states.md`、`docs/tests/FNOS-079-settings-menu-loading-states.md`、索引、导航、插件说明、`apps/fn-deepseek-harness/i18n/*` | 登记需求/计划/测试、同步九语言 changelog |

## 当前与目标设计

```mermaid
stateDiagram-v2
    [*] --> Loading
    state "加载中：仅渲染骨架" as Loading
    state "有数据：数据组件" as Data
    state "空结果：统一缺省组件" as Empty
    state "失败：独立错误与重试" as Error
    Loading --> Data: 请求/快照成功且有数据
    Loading --> Empty: 请求/快照成功但无数据
    Loading --> Error: 请求或 SSE 失败
    Data --> Loading: 变更点：刷新、筛选变化或重连回到骨架
    Empty --> Loading: 重试、刷新或筛选变化
    Error --> Loading: 变更点：重试前清错并回到骨架
    note right of Loading
      变更点：加载期间不再出现文字占位、居中转圈、
      旧列表或缺省页；空结果与失败也不与骨架并存。
    end note
```

旧实现中，组件分别用 `<p>{t('…Loading')}</p>`、`DshSpin`、刷新保留旧列表或先渲染空 `<Tree>` 缺省页表达等待；现在统一先进入骨架，由明确的数据/空态/错误分支在加载结束后二选一呈现。

```mermaid
sequenceDiagram
    participant U as 用户/设置菜单
    participant C as 菜单组件
    participant API as 宿主接口或 SSE
    participant S as 共享骨架
    U->>C: 打开菜单/刷新/切换筛选/重连/重试
    Note over C,S: 变更点：立即进入 loading 且只渲染 MenuSkeleton / ToolboxSectionSkeleton
    C-->>S: 渲染同形骨架（aria-busy + 读屏标签）
    C->>API: 拉取状态/订阅 SSE
    alt 成功且有数据
      API-->>C: 返回数据或首帧快照
      C-->>U: 渲染数据组件
    else 成功但结果为空
      API-->>C: 空列表/空日志/空目录
      C-->>U: 渲染 DshEmpty + FnosEmptyIllustration
    else 请求或流式失败
      API-->>C: 错误
      C-->>U: 渲染独立错误提示与重试按钮
      U->>C: 点击重试
      C-->>S: 清错并重新进入骨架
    end
```

运行信息、指标、进程与日志各自独立加载；某一区域失败只显示该区域错误，不与其它区域的数据或空态混排。

**变更点（10.1.29）**：按 10.1.28 真机验收与用户反馈，「清理 agent skill」在无待清理项时不再显示缺省插画与空态句，直接不渲染内容区，仅保留置灰按钮；出向代理读取失败与能力不可用拆为两个分支，NAS 导出目录读取失败保留实际原因且标题不重复。

## 验证策略

- 插件类型检查：`pnpm --filter @tnnevol/dsh-fnos run typecheck`。
- 插件全量测试：`pnpm --filter @tnnevol/dsh-fnos test`，同时覆盖更新的旧契约与新增 `tests/client/menu-loading-states.spec.ts`。
- 仓库检查：`pnpm exec fnos-dsh-cli check --sdd`、`pnpm exec fnos-dsh-cli check --i18n`、`pnpm run build -- --docs`、`git diff --check`。
- 真实 NAS 不参与本轮：按用户约束不部署、不构建 FPK；统一部署后在真实 NAS 逐菜单复核。

## 风险与回滚

- **刷新体验变化**：授权目录与已安装插件的刷新由「保留列表只转圈」改为先骨架，是按新统一口径的有意行为；刷新按钮自身的 `refreshing`/`data-spinning` 仍独立复位。
- **SSE 重连**：日志、指标、进程在连接重新打开或筛选变化时回到骨架，旧订阅先关闭再重建；若重连失败则显示单独错误与重试，不影响其它区域。
- **无后端契约变更**：仅改前端展示与文案，回滚代码即可恢复；不涉及数据迁移，新增语言键和骨架组件可随回滚移除。

## 任务分解

| 任务 | 对应功能 | 内容 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-079-T01 | FNOS-079-01 | 新增 `MenuSkeleton` 与列表/表单/运行骨架样式，扩展 `ToolboxSectionSkeleton` 复用 | 类型检查与样式契约 | 已完成 |
| PLAN-FNOS-079-T02 | FNOS-079-01/02/03 | 逐个接入授权目录、Web 参数、出向代理、统一网关、npm 镜像、修复/agent skill、自定义索引、已安装插件、运行指标/进程/日志、选择器、NAS 导出目录 | 源码契约、现有测试与新增测试 | 已完成 |
| PLAN-FNOS-079-T03 | FNOS-079-01/02/03 | 修正刷新/重连/重试的状态门控：加载只骨架、空态与错误互斥、陈旧错误清理 | 新增 `menu-loading-states.spec.ts` 与全量回归 | 已完成 |
| PLAN-FNOS-079-T04 | FNOS-079-04/05 | 补齐九语言文案、应用九语言 changelog、插件说明与 SDD 三文档/索引/导航 | `check --sdd`、`check --i18n`、文档构建 | 已完成 |
| PLAN-FNOS-079-T05 | FNOS-079-05 | 包级最终验证、`git diff --check`、功能提交与 `patch` 版本提交（仅本地 tag，不推送） | 命令输出与 `git log` | 已完成（10.1.28、10.1.29 修复提交与 x86 构建，10.1.30 交付真机复验） |
| PLAN-FNOS-079-T06 | FNOS-079-01/02/03 | 修复真机发现缺陷：加载读屏文案专用化、出向代理读取失败提示、NAS 导出目录失败原因去重；按用户截图去除 agent skill 无待清理项时的缺省页 | 插件类型检查与 80 文件 1193 条测试、`check --sdd`、`check --i18n`、文档构建、真机复验 | 已完成（包级 10.1.29；真机 10.1.30 Chrome 复验通过） |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-23 | 初始登记并完成 T01–T04：共享骨架与全部设置数据菜单接入、四态互斥与重试、新增测试、九语言与文档；目标版本 10.1.28。 |
| 2026-12-23 | 10.1.28 部署真机并经 Chrome 逐项复核；发现加载读屏文案复用授权目录文案、NAS 导出目录错误标题与描述重复、出向代理读取失败误报环境不可用；用户截图反馈去除清理 agent skill 无待清理项时的缺省页。完成修复与九语言文案，插件 80 文件 1193 条测试通过，推进 10.1.29（`fed29eb5` 修复、`e3934d0e` 版本）并构建 x86 FPK（1,537,499 字节，SHA-256 `ece385b2…`）；待用户通知后真机复验。 |
| 2026-12-23 | T06 完成：10.1.30 经应用中心升级真实 NAS 并在 Chrome 复验 BUG-05～08 全部通过（运行/索引骨架专用读屏文案、代理读取失败与不可用分开且重试先骨架、NAS 导出失败保留真实原因且标题不重复、清理 agent skill 无缺省页且置灰按钮），真实运行信息、运行日志与 NAS 导出目录树正常；本次未重复 10.1.28 全部菜单 mock 项；证据见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`。 |
