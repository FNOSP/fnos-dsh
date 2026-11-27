---
id: FNOS-062
title: FNOS-062 OpenCode 模型目录精简标题提示与刷新入口
description: 移除 OpenCode 模型目录顶部的解析告警列表，把模型总数位置换成只显示图标的刷新按钮，按钮文案放进 Tooltip。
status: accepted-pending-user
owner: tnnevol
targetVersion: 8.3.28
lastVerified: 2026-11-27
---

# FNOS-062 OpenCode 模型目录精简标题提示与刷新入口

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-062 |
| 提出日期 | 2026-11-27 |
| 需求状态 | 待验收（包级 368 条、typecheck、lint 与构建通过；DSH Web 运行通过，DSH Desktop 待走查） |
| 关联计划 | [PLAN-FNOS-062 OpenCode 模型目录精简标题提示与刷新入口](/plans/PLAN-FNOS-062-opencode-catalog-actions-cleanup) |
| 适用范围 | `@tnnevol/dsh-opencode` 插件详情页的模型目录卡片 |

## 需求背景

模型目录卡片顶部会渲染宿主目录的解析告警（`catalog.warnings`）。当前账号下这些告警绝大部分是「上游没有输入模态元数据，按纯文本处理」，一次铺开三十多行，把搜索框和模型列表挤到首屏之外；这些信息属于解析降级细节，不是用户需要逐条阅读的操作提示。

同时，刷新按钮位于卡片标题栏右侧，与「账号配置 / 更新时间」同排；模型总数「37 个模型」位于搜索框右侧。提出人希望把这两处合并：刷新按钮移到搜索栏右侧，按钮只保留图标，文案放进 Tooltip。

## 需求目标

- 模型目录卡片不再渲染 `catalog.warnings` 告警列表。
- 刷新按钮从标题栏移到搜索栏右侧原「模型总数」的位置，只显示刷新图标。
- 刷新按钮的可见文案收进 Tooltip，读屏名称仍为「刷新」。
- 刷新行为、加载态、目录列表与模型显隐开关不受影响。

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-062-01 | P1 | 移除目录解析告警 | 模型目录卡片顶部不再出现「目录提示」及逐模型告警列表 | DSH Web 通过 |
| FNOS-062-02 | P1 | 刷新按钮改为图标态并移位 | 搜索框右侧只出现一个刷新图标按钮；标题栏不再有文字刷新按钮 | DSH Web 通过 |
| FNOS-062-03 | P1 | 刷新文案进 Tooltip | 悬浮刷新图标显示「刷新」；`aria-label` 仍提供可访问名称 | DSH Web 通过 |

## 行为约束

- `catalog.warnings` 仍保留在宿主响应契约中，仅界面不再展示；本次不改变目录解析逻辑。
- 刷新仍调用 `load(true, false)`，刷新中按钮保持 `loading` 转圈并阻止重复点击。
- 搜索框、目录列表、模型显隐开关、套餐口径提示与工具数量上限提示保持不变。
- 按钮只收可见文案，不收可访问名称；图标按钮必须有 `aria-label`。

## 不在本次范围内

- 其余提示块（套餐口径、Console 目录降级、仅官方客户端可用、工具数量上限）的增减。
- 宿主侧 `catalog.warnings` 的生成规则与数据结构。
- 模型总数与已隐藏数量的其它展示位置。

## 验收条件与完成状态

| 编号 | 验收条件 | 判定方式 | 状态 |
| --- | --- | --- | --- |
| [AC-01](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-01-移除目录解析告警) | 目录卡源码不再渲染 `catalog.warnings`，界面无「目录提示」块 | 源码断言 + 界面目视 | DSH Web 通过 |
| [AC-02](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-02-刷新按钮改为图标态并移位) | 搜索栏右侧为图标刷新按钮，标题栏无刷新按钮；点击触发强制刷新 | 源码断言 + 界面目视与点击 | DSH Web 通过 |
| [AC-03](/requirements/FNOS-062-opencode-catalog-actions-cleanup#fnos-062-03-刷新文案进-tooltip) | 悬浮显示「刷新」，`aria-label` 为「刷新」，刷新中呈 loading 态 | 组件目视 + 源码断言 | DSH Web 通过 |

### FNOS-062-01 移除目录解析告警

模型目录卡片不再渲染 `catalog.warnings`。该字段仍由宿主返回，用于诊断；界面不再占位，也不再显示 `catalogWarnings` 文案。

### FNOS-062-02 刷新按钮改为图标态并移位

刷新按钮从卡片标题栏移到搜索栏右侧，占用原「N 个模型」文本的位置。按钮只渲染刷新图标，使用 `DshIconButton` 的图标按钮形态；点击仍调用强制刷新。

### FNOS-062-03 刷新文案进 Tooltip

刷新按钮外包 `DshTooltip`，内容为「刷新」；按钮的 `aria-label` 同样为「刷新」。刷新过程中保留 `loading` 状态。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-27 | 建立需求：移除目录解析告警列表；刷新按钮移到原模型总数位置并改为图标 + Tooltip |
