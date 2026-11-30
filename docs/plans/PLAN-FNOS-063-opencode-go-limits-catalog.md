---
id: PLAN-FNOS-063
title: PLAN-FNOS-063 OpenCode Go 模型目录改用官方 limits 口径
description: 以 /inference/go/v1/models 为唯一 Go 清单来源，过滤非 chat 模型，用官方 limits 公式实时计算预计 5 小时请求数并按倒序排列；删除内置额度快照。
status: in-progress
owner: tnnevol
planDate: 2026-11-30
targetVersion: 8.3.30
lastVerified: 2026-11-30
---

# PLAN-FNOS-063 OpenCode Go 模型目录改用官方 limits 口径

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-063 |
| 计划日期 | 2026-11-30 |
| 对应需求 | [FNOS-063 OpenCode Go 模型目录改用官方 limits 口径](/requirements/FNOS-063-opencode-go-limits-catalog) |
| 计划状态 | 实施完成（包级 20 文件 / 375 条、typecheck、lint、构建与 DSH Web 运行通过；版本 8.3.30 已提交并打本地 tag；DSH Desktop 待走查） |

## 计划目标

1. 新增官方 limits 口径模块：`estimateFiveHourRequests`（月额度 × 20% ÷ 典型请求成本，量化到 3 位有效数字）、逐模型 token 用量假设、套餐档位到 `go.monthly_usage` 键的映射。
2. `buildCatalog` 只接收清单里的 chat 模型；从清单读取当前档位的月额度，实时算出 `estimatedRequestsPerMonth`。
3. `sortCatalogModels` 的 Go 分支按预计请求数倒序：∞ 置顶、数值降序、缺数据沉底、同值按官方名称顺序倒序。
4. 删除 `contracts/estimates.ts` 静态快照与所有注入点；界面来源改为官方 `console/go#limits`。
5. 补包级用例与 DSH Web 实测，确保上下文、思考状态不回归。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 模型全集 | `/inference/go/v1/models` 的 id 列表（含 decision / embedding） | 同样接口，但只收 `type=chat`（缺 type 按 chat） | 目录从 37 条变为 31 条 |
| 额度来源 | 三份随包静态快照（按文档 Estimated requests 表） | 清单 `go.monthly_usage[当前档位]`，实时计算 | 上游改额度无需发版 |
| 排序 | 静态额度降序 | 官方 limits 倒序（∞ → 数值降序 → 缺数据） | 新模型按真实额度就位 |
| 上下文 | 清单 `limit` 优先 | 不变 | 无回归 |
| 思考状态 | 清单 `capabilities.reasoning` 优先 | 不变 | 无回归 |
| 文案 | 「预计请求数/月」+ 快照日期 | 「预计请求数 / 5 小时」+ 官方 limits 链接 | 九语言同步 |

## 影响范围分析

| 范围 | 内容 |
| --- | --- |
| 插件源码 | `src/contracts/limits.ts`（新增）、`src/contracts/estimates.ts`（删除）、`src/host/catalog.ts`、`src/host/routes.ts`、`src/index.ts`、`src/contracts/catalog.ts`、`src/components/OpenCodeCatalogCard.tsx`、九语言 |
| 插件用例 | `tests/host/catalog.spec.ts`、`tests/host/routes.spec.ts`、`tests/client/catalog-presentation.spec.ts`；新增真实清单 fixture `go-models-roster.json` |
| 产物 | `lib/client.js`、`lib/catalog-*.js` |
| 用户文档 | `docs/plugins/dsh-opencode.md` 的模型列表、额度排序与刷新说明 |
| 宿主契约 | `/catalog` 的 `entitlement.estimates` 仅保留 `sourceUrl`；`estimatedRequestsPerMonth` 含义改为 5 小时口径 |

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 |
| --- | --- | --- | --- | --- |
| T01 | FNOS-063-03 / AC-03 | 新增 `contracts/limits.ts`：官方公式、token 用量假设、档位映射、量化 | 官方脚本/页面数据已核实 | 纯函数单测 |
| T02 | FNOS-063-01、03 / AC-01、03 | `buildCatalog` 过滤非 chat；从清单读月额度并计算预计请求数 | T01 | 夹具断言 |
| T03 | FNOS-063-02 / AC-02 | `sortCatalogModels` 改为 limits 倒序；同值按官方名称倒序 | T02 | 顺序断言 |
| T04 | FNOS-063-03 / AC-03 | 删除 `contracts/estimates.ts` 与 routes/index/service 注入；`entitlement.estimates` 只留来源地址 | T02 | typecheck + 路由用例 |
| T05 | FNOS-063-03 / AC-03 | 卡片文案改为「预计请求数 / 5 小时」，九语言同步，来源链接指向官方 limits | T04 | 文案完整性用例 |
| T06 | AC-01~04 | 包级全量、构建与产物检查 | T01–T05 | `vitest run`、`tsdown` |
| T07 | AC-01~04 | DSH Web 实测：31 条、顺序、数值、上下文/思考抽查 | T06 | Chrome MCP DOM 检查 |
| T08 | — | 用户文档、需求/计划/测试用例索引与版本收口 | T07 | 文档构建 + `git diff --check` |

## 交互和行为设计

- 目录顺序：免费模型（官方 ∞）置顶；其后按预计 5 小时请求数从大到小；缺额度数据的条目排最后。
- 行内展示：上下文、最大输出、`预计请求数 / 5 小时`（官方口径）。
- 底部来源：`预计 5 小时请求数按 OpenCode Go 官方 limits 口径计算。` + 官方链接。
- 按量侧、模型显隐开关、搜索、刷新行为不变。

## 数据、权限和错误处理

- 不新增持久化字段、不新增请求；沿用清单与 Console 配置。
- 清单缺 `go.monthly_usage` 时不给额度、排序沉底；清单缺 cost 时同样不给数值。
- 清单不可用时仍回退公开目录/内置目录，目录不为空。
- 不触碰凭据；`go.monthly_usage` 是公开计费元数据。

## 依赖、风险和决策

| 项 | 说明 | 处置 |
| --- | --- | --- |
| 依赖 | `@tnnevol/dsh-semi-ui` 现有组件 | 无新增依赖 |
| 风险：官方页面促销价与 API 计费价不一致 | 实测 `gemini-4-argon` 页面登录态为 2/10，API 令牌返回 4/20，估算值 566 vs 283 | 以 API 返回价为准（插件拿到的计费口径）；排序位置可能与该模型促销期页面相差 1–2 位，促销结束后一致 |
| 风险：官方 token 用量假设随页面改版 | 假设表写进插件，页面改版后会偏差 | 该表只影响额度估算展示，不影响目录可用；发版同步 |
| 决策：只收 chat | 官方 `#limits` 同样只列 31 条 chat | decision / embedding 不在 DSH 对话目录，避免误选 |
| 回退 | 恢复 `contracts/estimates.ts` 与旧排序即可；无数据迁移 |

## 测试、打包、发布和回滚

- **包级**：`pnpm --filter @tnnevol/dsh-opencode typecheck`、`test`、`build`。
- **界面**：DSH Web 打开 OpenCode 详情页，核对 31 条、顺序、额度、上下文与思考图标。
- **文档**：更新 `docs/plugins/dsh-opencode.md` 与三个索引；`vitepress build docs`。
- **发布**：功能提交后 `pnpm run version -- patch --yes`。
- **回滚**：回退插件版本即可；无数据迁移。

## 参考资料

| 资料 | 用途 |
| --- | --- |
| `GET https://opencode.ai/inference/go/v1/models` | Go 模型清单与额度 |
| `https://opencode.ai/console/go#limits` | 官方预计请求数表 |
| 页面脚本 `landing-go-allowance-*.js` | 官方估算公式与 token 用量假设 |
| [FNOS-051](/requirements/FNOS-051-opencode-capability-alignment) | 清单优先的上下文/思考业务口径 |

## 完成状态

| 阶段 | 状态 |
| --- | --- |
| T01–T06 | 已完成 |
| T07（DSH Web） | 已完成（31 条 chat；免费 ∞ 置顶；Kimi K3 末尾；额度与上下文抽查正常） |
| T08（文档与版本） | 已完成（文档与索引回填；`chore: release v8.3.30` 已提交，tag `v8.3.30` 仅留本地） |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-30 | 建立计划：官方 limits 口径、chat 过滤、删除静态额度快照 |
| 2026-11-30 | 实施并回填：包级 375 条全绿；DSH Web 实测通过；Gemini 促销价差异记入风险 |
