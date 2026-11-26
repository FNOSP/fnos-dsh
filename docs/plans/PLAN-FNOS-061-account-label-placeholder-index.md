---
id: PLAN-FNOS-061
title: PLAN-FNOS-061 平台账号备注名示例跟随序号
description: 语言包里的备注名示例改成带 `{index}` 的模板，配置区按「已有数量 + 1」或行号渲染，九种语言同步。
status: in-progress
owner: tnnevol
planDate: 2026-11-26
targetVersion: 8.3.25
lastVerified: 2026-11-26
---

# PLAN-FNOS-061 平台账号备注名示例跟随序号

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-061 |
| 计划日期 | 2026-11-26 |
| 对应需求 | [FNOS-061 平台账号备注名示例跟随序号](/requirements/FNOS-061-account-label-placeholder-index) |
| 计划状态 | 实施完成（包级 241 条、typecheck、构建与 DSH Web 实测通过；DSH Desktop 走查待执行） |

## 计划目标

按 [FNOS-061](/requirements/FNOS-061-account-label-placeholder-index) 让「平台账号」的备注名示例跟着账号序号走：新增行用「已有数量 + 1」，编辑行用行号，九种语言共用同一套模板替换逻辑。

技术边界：只动备注名 placeholder 的文案模板与渲染；不动 key 输入框、账号行编号、保存与校验路径。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 示例文案 | 九种语言各写死 `例如 tinyfish-1` / `tavily-1` / `platform-1` | 同一位置改成 `…-{index}` 模板 | 仅文案模板，键集合不变 |
| 新增行渲染 | 直接取语言包字符串 | `formatLabelPlaceholder(模板, accounts.length + 1)` | 已有账号越多，示例序号越大 |
| 编辑行渲染 | 与新增行取同一字符串 | `formatLabelPlaceholder(模板, index + 1)` | 与行内「账号 N」一致 |
| 未知平台回落 | `platform-1` | `platform-{index}` | 行为一致，仅示例带序号 |

## 影响范围分析

| 范围 | 内容 |
| --- | --- |
| 插件源码 | `src/client/locales.ts`（模板与渲染函数）、`config-section.tsx`（两处接线）、7 个语言包文件 |
| 插件用例 | 新增 `tests/client/account-label-placeholder.spec.ts`（4 条） |
| 产物 | `lib/client.js` 含 `{index}` 模板与渲染函数 |
| 用户文档 | 插件文档页「搜索来源与账号」补一句示例规则 |
| 数据与配置 | 无变化：备注名仍是可选字段，不迁移、不重写已保存配置 |
| 目标环境 | DSH Web 与 DSH Desktop 插件详情页 |

## 架构与数据流

1. 语言包只提供模板（`例如 tinyfish-{index}`），不含任何数字。
2. `formatLabelPlaceholder(template, ordinal)` 把模板里的 `{index}` 换成实际序号，纯函数、无副作用。
3. 配置区按上下文算序号：新增行是已配置账号数量 + 1，编辑行是 map 下标 + 1，与行内「账号 N」同源。
4. 保存路径不变：备注名仍随账号对象提交，空串仍表示无备注。

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-061-T01 | FNOS-061-03 / AC-03 | 九种语言包把写死的 `-1` 换成 `{index}` 模板 | 无 | 包级断言：模板含占位符且不再以 `-1` 结尾 |
| PLAN-FNOS-061-T02 | FNOS-061-01/02 / AC-01、AC-02 | `locales.ts` 新增 `formatLabelPlaceholder` 纯函数 | T01 | 单测覆盖序号 1/2/12 与未知平台回落 |
| PLAN-FNOS-061-T03 | FNOS-061-01 / AC-01 | 新增行按「已有数量 + 1」渲染 | T02 | 单测 + 源码接线断言 |
| PLAN-FNOS-061-T04 | FNOS-061-02 / AC-02 | 编辑行按行号渲染 | T02 | 单测 + DSH Web 编辑第 2 行实测 |
| PLAN-FNOS-061-T05 | AC-01~03 | 用例、文档与产物验证 | T03、T04 | `vitest run`、`tsc`、`tsdown` 与 DSH Web 走查 |

## 交互和行为设计

- **新增行**：已有 2 个账号时提示 `例如 tinyfish-3`；添加成功后数量变化，下一次渲染变为 `-4`。
- **编辑行**：点第 2 行「编辑」，备注名输入框提示 `例如 tinyfish-2`，与行内「账号 2」一致；取消编辑不写配置。
- **语言**：九种语言按各自模板渲染，序号是阿拉伯数字，不随语言变化。
- **无障碍**：输入框的可访问名称仍是「备注名」，placeholder 只作示例，不承担标签职责。
- **升级前后**：已保存的备注名原样保留；未保存时示例文案变化不影响数据。

## 数据、权限和错误处理

- 不新增数据、不新增请求、不涉及凭据。
- 备注名仍为可选字符串；示例变化不改变校验（留空即无备注）。
- 语言包缺失某个键会被类型约束在编译期拦住，无需运行时兜底。

## 依赖、风险和决策

| 项 | 说明 | 处置 |
| --- | --- | --- |
| 决策：模板放语言包还是代码拼接 | 放语言包，保证各语言语序自然（如德语 `zum Beispiel`） | 只换 `-1` 为 `{index}`，不改措辞 |
| 风险：序号与列表实际写入顺序不一致 | 列表顺序即配置顺序（宿主按下标读写） | 与行内「账号 N」同源，不会错位 |
| 风险：账号数量变化后示例不刷新 | 数量来自组件 props，随保存刷新 | 单测与运行时各验一次 |

## 测试、打包、发布和回滚

- **包级**：`pnpm --filter @tnnevol/dsh-failover-search test`（23 文件 241 条）、`typecheck`、`eslint`。
- **构建**：`tsdown` 产物 `lib/client.js` 含 `{index}` 模板。
- **应用级**：插件从插件市场 / npm 安装，不随 FPK 内置。
- **目标环境**：DSH Web 插件详情页实测（新增行与编辑行）；DSH Desktop 走查待执行。
- **文档**：VitePress 构建与链接检查。
- **回滚**：把语言包模板改回固定示例、移除渲染函数即可；无数据回滚。

## 参考资料

| 资料 | 用途 |
| --- | --- |
| [FNOS-010](/requirements/FNOS-010-thirdparty-web-search-failover) | 平台账号列表的既有交互 |
| [FNOS-061 需求文档](/requirements/FNOS-061-account-label-placeholder-index) | 验收条件 |

## 完成状态

| 阶段 | 状态 |
| --- | --- |
| T01–T05 | 已完成（DSH Web 实测通过） |
| DSH Desktop 走查 | 待执行 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-26 | 建立计划并实施：语言包模板化 → 纯函数渲染 → 新增行/编辑行接线 → 用例与 DSH Web 实测 |