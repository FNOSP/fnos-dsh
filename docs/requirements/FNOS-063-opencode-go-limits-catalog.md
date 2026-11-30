---
id: FNOS-063
title: FNOS-063 OpenCode Go 模型目录改用官方 limits 口径
description: Go 模型目录统一从 /inference/go/v1/models 同步，只保留 chat 模型，按官方 console/go#limits 的预计 5 小时请求数倒序排列；上下文与思考状态沿用当前业务口径。
status: in-progress
owner: tnnevol
targetVersion: 8.3.30
lastVerified: 2026-11-30
---

# FNOS-063 OpenCode Go 模型目录改用官方 limits 口径

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-063 |
| 提出日期 | 2026-11-30 |
| 需求状态 | 待验收（包级 375 条、typecheck、lint、构建与 DSH Web 运行通过；DSH Desktop 待走查） |
| 关联计划 | [PLAN-FNOS-063 OpenCode Go 模型目录改用官方 limits 口径](/plans/PLAN-FNOS-063-opencode-go-limits-catalog) |
| 适用范围 | `@tnnevol/dsh-opencode` 插件 Go 套餐侧的模型目录与排序 |

## 需求背景

OpenCode Go 的模型清单已经由官方 `GET https://opencode.ai/inference/go/v1/models` 实时下发（`https://opencode.ai/console/go` 页面同样使用该接口）。但插件此前仍用随包内置的「预计请求数」静态快照排序：新模型（如 `qwen4-max`、`longcat-2.5`）没有额度数据会沉底，快照里的模型 id 也会随上游改名而过期（如 `mimo-v2.5` → `mimo-v2.6`）。

提出人要求：后续统一使用这个模型清单接口同步线上；排序直接采用官方 `console/go#limits` 表的倒序；各模型的上下文与思考状态保持当前业务口径。

## 调研结论

| 结论 | 出处 | 影响 |
| --- | --- | --- |
| `console/go` 页面调用 `GET https://opencode.ai/inference/go/v1/models`，返回 37 条模型：31 条 `chat`、3 条 `decision`、3 条 `embedding` | 页面 Network + 接口实测（2026-11-27） | 目录只需 chat；decision / embedding 走独立端点 |
| 每条模型带 `limit.context`、`limit.output`、`capabilities.reasoning`、`cost`、`api.*`、`go.monthly_usage` | 同上 | 上下文、思考等级、协议、额度均可从清单直接读取 |
| `console/go#limits` 表只列 31 条 chat 模型，按「预计 5 小时请求数」升序；免费模型为 ∞ 排最后 | 页面 DOM 实测 | 倒序后 ∞ 置顶、额度大的在前 |
| 官方估算公式：`月额度 × 20% ÷ 每请求成本`，每请求成本用逐模型典型 token 用量假设（缺省 800 输入 / 65,000 缓存 / 250 输出）计算 | 页面脚本 `landing-go-allowance-*.js` 复算，31 条与页面逐行一致 | 排序与展示都按同一口径实时计算，不再维护静态表 |

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-063-01 | P1 | 只同步 chat 模型 | 目录不再出现 `jev-1.14`、`*-decision`、`*-embedding` | DSH Web 通过 |
| FNOS-063-02 | P1 | 按官方 limits 倒序 | 免费（∞）置顶，其后按预计 5 小时请求数从大到小排列 | DSH Web 通过 |
| FNOS-063-03 | P1 | 额度实时计算 | 目录行的「预计请求数 / 5 小时」随模型清单与套餐档位实时变化，无需发版 | DSH Web 通过（30/31 与官方一致，Gemini 促销价差异） |
| FNOS-063-04 | P1 | 上下文与思考状态保持当前业务 | 每个模型的上下文、最大输出、思考档位与改动前一致 | DSH Web 通过 |

## 行为约束

- 模型全集来自 `GET /inference/go/v1/models`；没有清单时回退公开目录 / 内置目录，保证目录不为空。
- `type` 为 `decision` 或 `embedding` 的条目一律不进对话目录；老清单缺 `type` 时按 chat 处理。
- 排序只对 Go 侧使用官方 limits 口径；按量侧保持原有「免费优先 → 单价升序 → id」。
- 官方标记为 ∞ 的免费模型（`go.monthly_usage: null`）排最前；缺额度或缺价格的模型沉底，不编造数值。
- 上下文与输出上限仍优先取清单的 `limit`，思考等级仍优先取清单的 `capabilities.reasoning`；不因本次排序调整而回退。
- 删除随包内置的三份「预计请求数」快照；界面来源链接改为官方 `console/go#limits`。

## 不在本次范围内

- Console 按量侧模型的排序与额度展示。
- 官方页面促销价与 API 计费价不一致时的价格换算（见风险）。
- decision / embedding 模型在 DSH 中的独立接入。

## 验收条件与完成状态

| 编号 | 验收条件 | 判定方式 | 状态 |
| --- | --- | --- | --- |
| AC-01 | 目录只含 chat 模型，31 条；decision / embedding 不出现 | 包级断言 + DSH Web 目视 | DSH Web 通过 |
| AC-02 | 排序与官方 `#limits` 倒序一致：∞ 模型在最前，Kimi K3（98）在最后 | 包级期望顺序 + DSH Web 目视 | DSH Web 通过 |
| AC-03 | `estimatedRequestsPerMonth` 按官方公式实时计算，取值与官方页面一致 | 包级夹具（官方 31 条数值） | 通过（30/31；Gemini 促销价差异见测试用例） |
| AC-04 | 上下文 / 最大输出 / 思考档位与改动前一致 | 回归断言 + 界面抽查 | DSH Web 通过 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-30 | 建立需求：Go 目录改用官方模型清单与 limits 口径，只保留 chat，按官方表倒序 |
