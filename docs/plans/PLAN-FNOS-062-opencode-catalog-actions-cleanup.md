---
id: PLAN-FNOS-062
title: PLAN-FNOS-062 OpenCode 模型目录精简提示与刷新入口
description: 删除目录卡的解析告警与套餐口径提示渲染及九语言对应文案，把刷新按钮改成搜索栏右侧的图标按钮并加 Tooltip；同步用例与用户文档。
status: accepted-pending-user
owner: tnnevol
planDate: 2026-11-27
targetVersion: 8.3.29
lastVerified: 2026-11-27
---

# PLAN-FNOS-062 OpenCode 模型目录精简提示与刷新入口

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-062 |
| 计划日期 | 2026-11-27 |
| 对应需求 | [FNOS-062 OpenCode 模型目录精简标题提示与刷新入口](/requirements/FNOS-062-opencode-catalog-actions-cleanup) |
| 计划状态 | 实施完成（包级 20 文件 / 363 条、typecheck、lint、构建与 DSH Web 运行通过；版本 8.3.29 已提交并打本地 tag；DSH Desktop 走查待执行） |

## 计划目标

按 [FNOS-062](/requirements/FNOS-062-opencode-catalog-actions-cleanup) 精简 OpenCode 插件详情页的模型目录卡片：

1. 删除 `catalog.warnings` 的告警列表渲染块与不再使用的九语言文案。
2. 删除目录卡顶部的套餐口径提示（`PlanScopeNotice`）与对应九语言文案；套餐信息仍由账号卡片承载。
3. 把标题栏的刷新按钮移到搜索栏右侧（原模型总数位置），改为只显示图标的 `DshIconButton`，文案放进 `DshTooltip`。
4. 用包级用例、类型检查、构建产物与本地 DSH Web 界面目视验证。

技术边界：只改目录卡的呈现层与对应文案；不动宿主目录解析、`catalog.warnings` 与 `entitlement.filteredModelCount` 契约、刷新请求链路和模型列表。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 解析告警 | 目录卡渲染 `catalog.warnings` 列表（标题「目录提示」） | 不再渲染该块；保留宿主返回值 | 用户不再看到逐模型解析告警 |
| 套餐口径提示 | 目录卡渲染「当前套餐 / 已隐藏 N 个 / Console 模型页」提示条 | 删除该块；套餐信息由账号卡片承担 | 目录首屏更短，套餐信息不丢失 |
| 刷新入口 | 标题栏右侧文字按钮（图标 + 「刷新」） | 搜索栏右侧图标按钮，文案进 Tooltip | 标题栏更紧凑；刷新行为不变 |
| 模型计数 | 搜索栏右侧显示「N 个模型 · 已隐藏 M 个」 | 该位置由刷新按钮占用，计数不再显示 | 失去计数文本，搜索仍按输入即时过滤 |
| 文案 | `catalogWarnings`、`catalogModelCount`、`catalogHiddenCount`、`catalogConsoleLink`、`catalogPlanScope*` | 删除这些键（九语言同步） | 类型约束保证九语言键集合一致 |
| 可访问性 | 文字按钮自带可见文案 | 图标按钮补 `aria-label={t('catalogRefresh')}` + Tooltip | 读屏名称不降级 |

## 影响范围分析

| 范围 | 内容 |
| --- | --- |
| 插件源码 | `src/components/OpenCodeCatalogCard.tsx`、`src/client/locales*.ts`、`src/styles/index.scss`（如工具栏布局需要） |
| 插件用例 | `tests/client/catalog-presentation.spec.ts` 增补目录卡接线断言；全量 `vitest run` |
| 产物 | `lib/client.js`、`lib/style.css` |
| 用户文档 | `docs/plugins/dsh-opencode.md` 的模型列表与刷新说明 |
| 宿主契约 | 不变；`catalog.warnings` 仍在响应中，仅 UI 不使用 |
| 目标环境 | DSH Web / DSH Desktop 插件详情页 |

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-062-T01 | FNOS-062-01 / AC-01 | 删除 `OpenCodeCatalogCard` 的 `catalog.warnings` 渲染块与注释 | 无 | 源码检查 |
| PLAN-FNOS-062-T02 | FNOS-062-02、03 / AC-02、03 | 标题栏移除文字刷新按钮；搜索栏右侧改为 `DshTooltip` + `DshIconButton`，保留 `loading` 与 `load(true, false)` | T01 | typecheck + 源码检查 |
| PLAN-FNOS-062-T03 | FNOS-062-01~03 / AC-01~03 | 删除 `catalogWarnings`、`catalogModelCount`、`catalogHiddenCount` 九语言文案；清理 `hiddenCount` 推导 | T02 | typecheck（键集合约束）+ 全量用例 |
| PLAN-FNOS-062-T04 | AC-01~03 | 更新目录卡接线用例：告警块不再出现、刷新按钮在搜索工具栏、Tooltip 与 aria-label 存在 | T03 | `pnpm --filter @tnnevol/dsh-opencode test` |
| PLAN-FNOS-062-T05 | AC-01~03 | 构建产物并启动本地 DSH Web，打开 OpenCode 插件详情页核对：无目录提示、搜索栏右侧图标刷新、悬浮 Tooltip、点击刷新 | T04 | Chrome MCP 目视 + DOM/样式检查 |
| PLAN-FNOS-062-T06 | — | 更新用户文档与需求/计划索引；按规范提交并推进版本 | T05 | 文档构建 + `git diff --check` |
| PLAN-FNOS-062-T07 | FNOS-062-04 / AC-04 | 删除 `PlanScopeNotice` 组件、目录卡调用点与 `dsh-opencode-plan-scope` 样式；删除四个九语言文案键 | T06 | typecheck + 源码断言 |
| PLAN-FNOS-062-T08 | FNOS-062-04 / AC-04 | 补验 DSH Web：目录卡无套餐口径提示、账号卡仍显示套餐与判定依据；构建、回归与版本 8.3.29 | T07 | 全量用例 + DSH Web 目视 + 版本命令 |

## 交互和行为设计

- **刷新入口**：搜索框右侧，尺寸与 `size="small"` 的图标按钮一致；空白时也保持占位，不随搜索结果变化。
- **Tooltip**：悬浮/聚焦显示「刷新」，与插件内既有图标按钮一致。
- **加载态**：刷新中图标按钮显示 Semi loading 转圈，`onClick` 不再触发重复刷新。
- **错误态**：无目录时的错误块仍保留「重试」文字按钮，位置和行为不变。
- **计数移除**：搜索仍即时过滤，结果为空时仍显示原有空结果文案。
- **套餐提示移除**：目录卡不再出现「当前套餐 / 已隐藏 N 个」；套餐档位、判定依据与失败原因在账号卡片查看。

## 数据、权限和错误处理

- 不新增持久化字段、不新增请求、不涉及凭据。
- `catalog.warnings` 继续由宿主返回，界面忽略；目录解析与降级逻辑不变。
- 刷新失败仍按既有逻辑保留上一份可用目录并在卡片内提示。

## 依赖、风险和决策

| 项 | 说明 | 处置 |
| --- | --- | --- |
| 依赖 | `DshIconButton`、`DshTooltip` 已在 `@tnnevol/dsh-semi-ui` 导出 | 不新增依赖 |
| 决策：删除计数 | 提出人明确要求「模型总数的位置换成刷新按钮」 | 计数与已隐藏数量不再显示；如需恢复另立需求 |
| 决策：删除套餐口径提示 | 提出人反馈「同样移除」 | 套餐信息由账号卡片承载，目录卡不再重复 |
| 风险：图标按钮可发现性下降 | 仅有图标，新用户可能不识刷新含义 | Tooltip + `aria-label` 提供说明与读屏名称 |
| 回退 | 恢复告警渲染块、计数文本与文字刷新按钮即可；无数据迁移 |

## 测试、打包、发布和回滚

- **包级**：`pnpm --filter @tnnevol/dsh-opencode typecheck`、`test`、`build`。
- **界面**：DSH Web 插件详情页目视与点击刷新；DSH Desktop 走查（同一 profile 基线）。
- **文档**：更新 `docs/plugins/dsh-opencode.md` 与两个索引；`git diff --check`。
- **发布**：功能提交后执行 `pnpm run version` 生成版本提交；tag 只留本地。
- **回滚**：回退到上一版插件即可，无数据迁移。

## 参考资料

| 资料 | 用途 |
| --- | --- |
| `plugins/dsh-opencode-plugin/src/components/OpenCodeCatalogCard.tsx` | 目录卡现有实现 |
| `plugins/dsh-opencode-plugin/src/client/locales.ts` | 九语言键集合约束 |
| [FNOS-060](/requirements/FNOS-060-mobile-icon-only-search-toggle) | 图标按钮 + Tooltip 的既有交互先例 |

## 完成状态

| 阶段 | 状态 |
| --- | --- |
| T01–T04 | 已完成 |
| T05（DSH Web 目视与点击） | 已完成（无「目录提示」；搜索栏右侧 24×24 图标按钮；Tooltip 与 `aria-label` 为「刷新」；点击 `POST /catalog/refresh` 200） |
| T06（文档与版本） | 已完成（文档与索引回填；`chore: release v8.3.28` 已提交，tag `v8.3.28` 仅留本地） |
| T07–T08（套餐口径提示移除） | 已完成（源码/用例/DSH Web 通过；`chore: release v8.3.29` 已提交） |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-27 | 建立计划：移除目录解析告警、刷新按钮图标化并移到搜索栏右侧 |
| 2026-11-27 | 实施并回填：包级 368 条全绿、typecheck/lint/构建通过；DSH Web 实测通过；DSH Desktop 待走查 |
| 2026-11-27 | 按提出人反馈扩展 T07–T08：移除套餐口径提示，计划随 8.3.29 收口 |
