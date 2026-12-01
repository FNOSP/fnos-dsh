---
id: FNOS-061
title: FNOS-061 测试用例
description: 备注名示例跟随账号序号的模板、渲染与配置区接线测试用例，含 DSH Web 运行实测结果。
requirement: /requirements/FNOS-061-account-label-placeholder-index
plan: /plans/PLAN-FNOS-061-account-label-placeholder-index
status: 部分通过
lastVerified: 2026-11-26
verifiedAt: 2026-11-26
---

# FNOS-061 测试用例

> 关联计划：[PLAN-FNOS-061 平台账号备注名示例跟随序号](/plans/PLAN-FNOS-061-account-label-placeholder-index)

## 测试范围与需求分析

被测对象是插件详情页「平台账号」里备注名输入框的示例文案：新增行是否按「已有数量 + 1」、编辑行是否按行号、九种语言是否同规则。key 输入框、账号行编号与保存路径不在改动范围，按回归处理。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| [FNOS-061-01](/requirements/FNOS-061-account-label-placeholder-index#fnos-061-01-新增行示例跟随序号) | 新增行示例 = 已有数量 + 1 | 写死 `1` 或用最后一行下标 |
| [FNOS-061-02](/requirements/FNOS-061-account-label-placeholder-index#fnos-061-02-编辑行示例跟随行号) | 编辑行示例 = 行号 | 编辑态仍显示新增行示例 |
| [FNOS-061-03](/requirements/FNOS-061-account-label-placeholder-index#fnos-061-03-九种语言同规则) | 九种语言模板与替换 | 某语言残留写死的 `-1`，或替换后语序错乱 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| FNOS-061-01 ~ 03 | 包级（Node / vitest） | 模板断言 + 纯函数断言 + 源码接线断言：`tests/client/account-label-placeholder.spec.ts` |
| FNOS-061-01 ~ 03 | 类型与构建 | `tsc -p tsconfig.json`、`tsdown` 产物检查 |
| FNOS-061-01、02 | **DSH Web**（本地 8070，`DSH_HOME=<repo>/.dsh`） | 打开插件详情页读 placeholder；点「编辑」再读一次 |
| FNOS-061-01 ~ 03 | DSH Desktop（上游检出开发态） | 待执行（插件兼容基线要求双客户端） |

## 测试用例

### [FNOS-061-01 新增行示例跟随序号](/requirements/FNOS-061-account-label-placeholder-index#fnos-061-01-新增行示例跟随序号)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-061-01 | FNOS-061-01 | 新增行取「已有数量 + 1」 | AC-01 | 源码 | 1.断言新增行接线 `accounts.length + 1` | 不是写死的 `1`，也不是行下标 | P0 | 提出人要求 |
| TC-061-02 | FNOS-061-01 | 已有 2 个账号时新增行提示第 3 个 | AC-01 | DSH Web，两个平台各 2 个账号 | 1.打开插件详情页 2.读两个新增行的备注名 placeholder | `例如 tinyfish-3`、`例如 tavily-3` | P0 | 截图场景复现 |

### [FNOS-061-02 编辑行示例跟随行号](/requirements/FNOS-061-account-label-placeholder-index#fnos-061-02-编辑行示例跟随行号)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-061-03 | FNOS-061-02 | 编辑行取该行序号 | AC-02 | 源码 | 1.断言编辑行接线 `index + 1` | 与行内「账号 N」同源 | P0 | 行编号已有约定 |
| TC-061-04 | FNOS-061-02 | 编辑第 2 行提示 `-2` | AC-02 | DSH Web，TinyFish 2 个账号 | 1.点第 2 行「编辑」2.读备注名 placeholder 3.点「取消」 | `例如 tinyfish-2`；取消后不写配置 | P0 | 编辑态与行号一致 |
| TC-061-05 | FNOS-061-02 | key 输入框 placeholder 不受影响 | — | DSH Web | 1.编辑态读 key 输入框 placeholder | 仍为「留空表示不修改该 key」 | P1 | 回归：只改备注名示例 |

### [FNOS-061-03 九种语言同规则](/requirements/FNOS-061-account-label-placeholder-index#fnos-061-03-九种语言同规则)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-061-06 | FNOS-061-03 | 九种语言模板都带 `{index}` 且不再以 `-1` 结尾 | AC-03 | 语言包 | 1.遍历 9 个语言包 × 3 个键 | 全部含 `{index}`，无写死 `-1` | P0 | 模板化 |
| TC-061-07 | FNOS-061-03 | 渲染出的序号与平台前缀正确 | AC-03 | 纯函数 | 1.序号 3/2/4 分别渲染三个键 | 含 `tinyfish-3`、`tavily-2`、`platform-4` | P0 | 替换逻辑 |
| TC-061-08 | FNOS-061-03 | 多位数序号不串号 | AC-03 | 纯函数 | 1.序号 1、2、12 各渲染一次 | 分别得到 `-1`、`-2`、`-12` | P1 | 两位数边界 |

## 执行结果

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| TC-061-01、TC-061-03、TC-061-06 ~ TC-061-08 | 通过 | `tests/client/account-label-placeholder.spec.ts` 4 条；插件全量 23 文件 / 241 条通过 |
| TC-061-02 | 通过（DSH Web） | 详情页实测：TinyFish 2 个账号 → 新增行 placeholder `例如 tinyfish-3`；Tavily 2 个账号 → `例如 tavily-3` |
| TC-061-04、TC-061-05 | 通过（DSH Web） | 点第 2 行「编辑」：备注名 placeholder `例如 tinyfish-2`，key 输入框仍为「留空表示不修改该 key」；点「取消」未写配置 |
| DSH Desktop 走查 | 未执行 | 插件兼容基线要求 Web 与 Desktop 双客户端，待补两处 placeholder 实测 |

构建与静态检查：

- `tsc -p tsconfig.json`：通过。
- `eslint`（3 个改动文件）：0 error（1 条既有 `react/no-array-index-key` warning，属有意为之并已注释）。
- `tsdown`：`lib/client.js` 含 `tinyfish-{index}` 等模板字符串与渲染函数。

## 问题记录

| 编号 | 现象 | 定位 | 处置 |
| --- | --- | --- | --- |
| — | 本轮无缺陷 | — | — |

## 最终结论

包级与 **DSH Web 运行时**通过：新增行示例按「已有数量 + 1」，编辑行示例按行号，九种语言模板统一替换且不残留 `-1`，key 输入框与保存路径未受影响。DSH Desktop 走查尚未执行，结论记为**部分通过**。