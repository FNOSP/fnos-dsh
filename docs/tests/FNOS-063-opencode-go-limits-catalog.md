---
id: FNOS-063
title: FNOS-063 测试用例
description: OpenCode Go 模型目录改用官方 /inference/go/v1/models 与 console/go#limits 口径的包级与 DSH Web 运行测试用例。
requirement: /requirements/FNOS-063-opencode-go-limits-catalog
plan: /plans/PLAN-FNOS-063-opencode-go-limits-catalog
status: 部分通过
lastVerified: 2026-11-30
verifiedAt: 2026-11-30
---

# FNOS-063 测试用例

> 关联计划：[PLAN-FNOS-063 OpenCode Go 模型目录改用官方 limits 口径](/plans/PLAN-FNOS-063-opencode-go-limits-catalog)

## 测试范围与需求分析

被测对象是 OpenCode Go 侧目录：模型全集是否只含 chat、排序是否按官方 `#limits` 倒序、预计请求数是否按官方公式实时计算、上下文与思考状态是否保持原业务。Console 按量侧、显隐开关、搜索与刷新按回归处理。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| [FNOS-063-01](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-01-只同步-chat-模型) | 只收 `type=chat`（缺 type 按 chat） | decision / embedding 混入对话目录 |
| [FNOS-063-02](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-02-按官方-limits-倒序) | 官方完整列表的倒序 | 模型集合与官方不一致、顺序未完全反转 |
| [FNOS-063-03](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-03-额度实时计算) | 月额度 × 20% ÷ 典型请求成本 | 用静态快照、用错套餐档位、用展示价而非清单价 |
| [FNOS-063-04](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-04-上下文与思考状态保持当前业务) | 上下文、输出上限、思考档位 | 排序改动导致能力字段回退 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| FNOS-063-01 ~ 04 | 包级（Node / vitest） | `tests/host/catalog.spec.ts` + 真实清单 fixture `go-models-roster.json` |
| FNOS-063-01 ~ 04 | 类型与构建 | `tsc -p tsconfig.json`、`tsdown` 产物检查 |
| FNOS-063-01 ~ 04 | **DSH Web**（本地 8070，`DSH_HOME=<repo>/.dsh`） | 打开 OpenCode 详情页，读模型行、顺序、额度、上下文与能力图标 |
| FNOS-063-01 ~ 04 | DSH Desktop（上游检出开发态） | 待执行（插件兼容基线要求双客户端） |

## 测试用例

### [FNOS-063-01 只同步 chat 模型](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-01-只同步-chat-模型)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-063-01 | FNOS-063-01 | 只把 `type=chat` 与缺 type 的条目当对话模型 | AC-01 | 源码 | 1.断言 `isChatModelRow` 对 chat / 缺 type 为 true，对 decision / embedding 为 false | 四种判定正确 | P0 | 官方清单 |
| TC-063-02 | FNOS-063-01 | 目录不出现 decision / embedding | AC-01 | 真实清单 fixture | 1.`buildCatalog` 2.检查 6 个非 chat id | 全部不存在 | P0 | 官方 #limits 只列 chat |
| TC-063-03 | FNOS-063-01 | 目录只含 31 条 Go chat 模型 | AC-01 | 真实清单 fixture | 1.`buildCatalog` 2.统计 go 侧条数 | 31 条 | P0 | 官方页面 |

### [FNOS-063-02 按官方 limits 倒序](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-02-按官方-limits-倒序)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-063-04 | FNOS-063-02 | 完整顺序与官方倒序一致 | AC-02 | 真实清单 fixture | 1.`applyCatalogView(models,{accountPlan:'go'})` 2.逐条比对 31 个 id | 从 `iceman-contributor-free` 到 `kimi-k3` 完全一致 | P0 | 官方 #limits |
| TC-063-05 | FNOS-063-02 | 官方表末尾模型位于目录最前 | AC-02 | 真实清单 fixture | 1.看前 4 条 2.与官方表末尾对照 | 官方表末尾的 4 条免费模型位于目录最前 | P0 | 官方表倒序 |
| TC-063-06 | FNOS-063-02 | 官方表同序模型的相对顺序也反转 | AC-02 | 构造模型 | 1.同额度模型排序 2.比对官方同名顺序 | 与官方表相反 | P1 | 官方排序规则 |
| TC-063-07 | FNOS-063-02 | 运行时顺序与官方倒序一致 | AC-02 | DSH Web，Go 账号 | 1.打开详情页 2.读目录行顺序 | 免费 4 条在前，其后 Muse 1.3 → … → Kimi K3 | P0 | 界面实测 |

### [FNOS-063-03 额度实时计算](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-03-额度实时计算)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-063-08 | FNOS-063-03 | 官方公式：月额度 ×20% ÷ 每请求成本 | AC-03 | 纯函数 | 1.用 GLM-5.3 官方价格与用量假设计算 | 2640 | P0 | 官方页面 |
| TC-063-09 | FNOS-063-03 | 官方 31 条取值逐条一致 | AC-03 | 真实清单 fixture | 1.抽查 11 个模型的额度 | 98 / 162 / 169 / 426 / 463 / 566 / 588 / 2640 / 3850 / 43300 / 45300 | P0 | 官方 #limits |
| TC-063-10 | FNOS-063-03 | 三档套餐取各自 `monthly_usage` | AC-03 | 构造清单 | 1.分别按 go / go-plus / go-teams 构建 | 结果按档位线性放大（Go Plus 约 4×） | P1 | 官方档位 |
| TC-063-11 | FNOS-063-03 | 额度用清单价、展示价不变 | AC-03 | 构造清单 + 公开目录 | 1.清单价 2/10、公开目录价 4/20 2.构建 | 额度按 2/10 算 566；模型 cost 仍为 4/20 | P0 | 折扣模型实测 |
| TC-063-12 | FNOS-063-03 | 运行时额度与来源链接 | AC-03 | DSH Web | 1.读每行额度 2.读底部来源 | 「预计请求数 / 5 小时」+ 官方 limits 链接 | P0 | 界面实测 |

### [FNOS-063-04 上下文与思考状态保持当前业务](/requirements/FNOS-063-opencode-go-limits-catalog#fnos-063-04-上下文与思考状态保持当前业务)

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 基线来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-063-13 | FNOS-063-04 | 上下文与输出上限仍取清单 | AC-04 | 构造清单 + 公开目录 | 1.清单 context 大于公开目录 2.构建 | 采信清单 | P0 | FNOS-051 |
| TC-063-14 | FNOS-063-04 | 思考档位仍取清单 | AC-04 | 构造清单 | 1.`capabilities.reasoning.effort` 2.构建 | `thinkingLevelMap` 与清单一致 | P0 | FNOS-051 |
| TC-063-15 | FNOS-063-04 | 运行时上下文与能力图标抽查 | AC-04 | DSH Web | 1.抽查 Kimi K3、DeepSeek V4.1、Claude Haiku | 上下文 1M、最大输出与能力图标与清单一致 | P1 | 界面实测 |

## 执行结果

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| TC-063-01 ~ TC-063-11、TC-063-13、TC-063-14 | 通过 | `tests/host/catalog.spec.ts` 与 `tests/host/routes.spec.ts`；插件全量 20 文件 / 375 条通过 |
| TC-063-07、TC-063-12、TC-063-15 | 通过（DSH Web） | 详情页 31 条；顺序与官方表相反（官方表末尾的免费模型在目录最前：Iceman → Hy4 flash → HungerG → Beam）；末条 Kimi K3（98）；上下文/输出与能力图标抽查正常 |
| 官方数值对照 | 30/31 完全一致 | 仅 `gemini-4-argon` 显示 283 而非页面 566：插件用 API 令牌的计费价 4/20，页面用登录态促销价 2/10 |
| DSH Desktop 走查 | 未执行 | 插件兼容基线要求 Web 与 Desktop 双客户端 |

构建与静态检查：

- `tsc -p tsconfig.json`：通过。
- `eslint`（改动源码/测试文件）：0 error。
- `tsdown`：`lib/client.js`、`lib/catalog-*.js` 构建通过。
- `vitepress build docs`：通过。

## 问题记录

| 编号 | 现象 | 定位 | 处置 |
| --- | --- | --- | --- |
| BUG-01 | `gemini-4-argon` 官方页面 566、插件 283 | 官方页面用浏览器登录态促销价 2/10，API 令牌返回计费价 4/20 | 以 API 计费价为准；促销结束后应一致，记录为已知差异 |

## 最终结论

包级与 **DSH Web 运行时**通过：Go 目录模型集合与官方 `#limits` 一致（31 个 chat），顺序为该表倒序；额度按官方公式实时计算，30/31 与页面一致，唯一差异为 Gemini 4 Argon 的促销价。上下文与思考状态保持 FNOS-051 口径。DSH Desktop 走查待执行，结论记为**部分通过**。
