---
id: FNOS-062
title: FNOS-062 测试用例
description: OpenCode 模型目录移除解析告警与套餐口径提示、刷新按钮图标化并移到搜索栏右侧的包级与 DSH Web 运行测试用例。
requirement: /requirements/FNOS-062-opencode-catalog-actions-cleanup
plan: /plans/PLAN-FNOS-062-opencode-catalog-actions-cleanup
status: 部分通过
lastVerified: 2026-11-27
verifiedAt: 2026-11-27
---

# FNOS-062 测试用例

> 关联计划：[PLAN-FNOS-062 OpenCode 模型目录精简提示与刷新入口](/plans/PLAN-FNOS-062-opencode-catalog-actions-cleanup)

## 测试范围与需求分析

被测对象是插件详情页「模型目录」卡片顶部的呈现：告警列表与套餐口径提示是否还渲染、刷新入口的位置与形态、Tooltip 与可访问名称。目录解析、刷新请求、搜索与模型显隐开关按回归处理；套餐信息改由账号卡片承载后不得丢失。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| [FNOS-062-01](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-01-移除目录解析告警) | 不再渲染 `catalog.warnings` | 组件仍引用 `catalogWarnings` 或告警列表容器 |
| [FNOS-062-02](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-02-刷新按钮改为图标态并移位) | 标题栏无刷新、搜索栏右侧图标刷新 | 按钮仍带可见文案，或不在搜索工具栏 |
| [FNOS-062-03](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-03-刷新文案进-tooltip) | Tooltip、`aria-label`、loading 态 | 图标按钮无可访问名称，或刷新中无反馈 |
| [FNOS-062-04](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-04-移除套餐口径提示) | 不再渲染套餐口径提示，账号卡仍显示套餐 | 目录卡残留提示条；或套餐信息随提示一起丢失 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| FNOS-062-01 ~ 04 | 包级（Node / vitest） | 源码接线断言 + 九语言键集合约束：`tests/client/catalog-presentation.spec.ts` |
| FNOS-062-01 ~ 04 | 类型与构建 | `tsc -p tsconfig.json`、`tsdown` 产物检查 |
| FNOS-062-01 ~ 04 | **DSH Web**（本地 8070，`DSH_HOME=<repo>/.dsh`） | 打开 OpenCode 插件详情页，读 DOM、量按钮几何、悬浮与点击刷新、查账号卡套餐信息 |
| FNOS-062-01 ~ 04 | DSH Desktop（上游检出开发态） | 待执行（插件兼容基线要求双客户端） |

## 测试用例

### [FNOS-062-01 移除目录解析告警](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-01-移除目录解析告警)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-062-01 | FNOS-062-01 | 目录卡不渲染告警列表 | AC-01 | 源码 | 1.断言源码不含 `catalog.warnings` 与 `t('catalogWarnings')` | 两处均不存在 | P0 | 提出人截图 |
| TC-062-02 | FNOS-062-01 | 九语言不再保留告警文案键 | AC-01 | 语言包 | 1.遍历 9 个语言字典 2.查 `catalogWarnings` | 均不存在该键，键集合仍一致 | P1 | 删除功能同步删文案 |
| TC-062-03 | FNOS-062-01 | 运行时无「目录提示」块 | AC-01 | DSH Web，已登录 | 1.打开 OpenCode 详情页 2.查模型目录卡片文本与 `.dsh-opencode-notice-list` | 无「目录提示」，无告警列表容器 | P0 | 截图场景复现 |

### [FNOS-062-02 刷新按钮改为图标态并移位](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-02-刷新按钮改为图标态并移位)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-062-04 | FNOS-062-02 | 刷新按钮位于搜索工具栏且只有图标 | AC-02 | DSH Web | 1.定位搜索输入框所在工具栏 2.读按钮文本与几何 | 按钮 `textContent` 为空，仅含 SVG，约 24×24 | P0 | 提出人要求 |
| TC-062-05 | FNOS-062-02 | 标题栏不再有刷新按钮 | AC-02 | DSH Web | 1.查模型目录卡片 header 内按钮 | 无按钮 | P0 | 刷新入口只保留一处 |
| TC-062-06 | FNOS-062-02 | 图标按钮触发强制刷新 | AC-02 | DSH Web，已登录 | 1.点击图标 2.查网络请求 | `POST /plugins/dsh-opencode/catalog/refresh` 返回 200 | P0 | 刷新行为不变 |
| TC-062-07 | FNOS-062-02 | 模型总数与已隐藏数文本不再显示 | AC-02 | DSH Web | 1.读搜索工具栏文本 | 工具栏无「N 个模型 / 已隐藏 N 个」文本 | P1 | 位置被刷新占用 |

### [FNOS-062-03 刷新文案进 Tooltip](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-03-刷新文案进-tooltip)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-062-08 | FNOS-062-03 | 图标按钮保留可访问名称 | AC-03 | DSH Web | 1.读按钮 `aria-label` | 为「刷新」 | P0 | 图标按钮无可见文案 |
| TC-062-09 | FNOS-062-03 | 悬浮显示刷新 Tooltip | AC-03 | DSH Web | 1.悬浮刷新图标 2.读浮层文本 | 出现「刷新」 | P0 | 提出人要求 |
| TC-062-10 | FNOS-062-03 | 刷新中保持 loading 态 | AC-03 | 源码 + DSH Web | 1.断言 `loading={view.refreshing}` 2.点击后观察按钮 | 按钮进入 Semi loading，重复点击被阻止 | P1 | 既有加载反馈 |

### [FNOS-062-04 移除套餐口径提示](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-04-移除套餐口径提示)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-062-11 | FNOS-062-04 | 目录卡不渲染套餐口径提示 | AC-04 | 源码 | 1.断言源码不含 `PlanScopeNotice`、`dsh-opencode-plan-scope`、`catalogPlanScope*`、`catalogConsoleLink` | 均不存在 | P0 | 提出人截图 |
| TC-062-12 | FNOS-062-04 | 九语言不再保留套餐提示文案键 | AC-04 | 语言包 | 1.遍历 9 个语言字典 2.查四个套餐提示键 | 均不存在，键集合仍一致 | P1 | 删除功能同步删文案 |
| TC-062-13 | FNOS-062-04 | 运行时无套餐口径提示且账号卡信息不丢 | AC-04 | DSH Web，已登录 | 1.打开详情页 2.查目录卡文本与 `.dsh-opencode-plan-scope` 3.查账号卡「套餐 / 判定依据」 | 目录卡无「当前套餐 / 已隐藏」；账号卡显示「套餐 Go / 判定依据 Console 套餐接口」 | P0 | 信息迁移不丢失 |

## 执行结果

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| TC-062-01、TC-062-02、TC-062-10、TC-062-11、TC-062-12（静态部分） | 通过 | `tests/client/catalog-presentation.spec.ts` 源码断言；九语言键集合用例通过；插件全量 20 文件 / 363 条通过 |
| TC-062-03 ~ TC-062-07 | 通过（DSH Web） | 详情页 DOM：`hasCatalogNotice=false`、`hasAnyWarningList=false`；搜索工具栏按钮 `textContent=""`、`aria-label="刷新"`、24×24、含 SVG；header 无按钮；点击后 `POST /plugins/dsh-opencode/catalog/refresh` 200 |
| TC-062-08、TC-062-09 | 通过（DSH Web） | 悬浮后按钮描述与浮层文本均为「刷新」 |
| TC-062-13 | 通过（DSH Web） | DOM：目录卡 `catalogHasPlanScope=false`、`catalogHasHiddenCount=false`、无 `.dsh-opencode-plan-scope`；工具上限提示仍在；账号卡读得「套餐 Go / 判定依据 Console 套餐接口」 |
| DSH Desktop 走查 | 未执行 | 插件兼容基线要求 Web 与 Desktop 双客户端，待补 |

构建与静态检查：

- `tsc -p tsconfig.json`：通过。
- `eslint`（9 个插件改动文件）：0 error / 0 warning。
- `tsdown`：`lib/client.js` 不再含 `catalogWarnings`、`catalogModelCount`、`catalogHiddenCount`、`catalogPlanScope*`、`catalogConsoleLink`，`catalogRefresh` 仍存在。

## 问题记录

| 编号 | 现象 | 定位 | 处置 |
| --- | --- | --- | --- |
| — | 本轮无缺陷 | — | — |

## 最终结论

包级与 **DSH Web 运行时**通过：目录卡不再显示解析告警与套餐口径提示，刷新按钮移到搜索栏右侧且只有图标，Tooltip 与 `aria-label` 均为「刷新」，点击刷新请求成功；套餐与判定依据仍由账号卡片展示。DSH Desktop 走查尚未执行，结论记为**部分通过**。
