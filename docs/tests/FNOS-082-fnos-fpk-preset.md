---
id: FNOS-082
title: FNOS-082 通用飞牛 FPK 开发调试预设测试用例
description: 验证预设配置与安全指引的包级契约、当前 DSH profile 的安装和声明加载，并明确未执行的新会话与真实 NAS 范围。
requirement: /requirements/FNOS-082-fnos-fpk-preset
plan: /plans/PLAN-FNOS-082-fnos-fpk-preset
status: 部分通过
owner: tnnevol
targetVersion: 10.2.0
lastVerified: 2026-12-24
verifiedAt: 2026-12-24
---

# FNOS-082 通用飞牛 FPK 开发调试预设测试用例

> 关联需求：[FNOS-082](/requirements/FNOS-082-fnos-fpk-preset)；关联计划：[PLAN-FNOS-082](/plans/PLAN-FNOS-082-fnos-fpk-preset)。

## 范围

| 覆盖 | 未覆盖 |
| --- | --- |
| manifest/patch 结构、独立预设、标准工具清单与表达式、通用 persona 与技能安全约束；插件管理器本地安装与运行中声明加载 | 新会话的界面选择与模型是否主动加载技能、完整对话中的工具行为、真实 fnOS NAS 授权/安装/日志操作 |

## 测试用例

| 用例ID | 测试内容 | 步骤 | 预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-082-01 | manifest 与 patch 结构 | 运行包级 Node 测试 | 私有配置 bundle 可解析；只插入一个独立预设，不覆盖内置行 | 通过 |
| TC-082-02 | 工具与安全契约 | 同上 | 完整工具清单和表达式保留；技能核心安全约束存在；无固定设备/开发者绝对路径 | 通过 |
| TC-082-03 | profile 安装与声明加载 | 插件管理器安装本地目录，查看 profile 清单及运行中插件/配置目录 | 本地 bundle 已安装，预设声明加载；不执行真实设备写入 | 通过（本地加载） |
| TC-082-04 | 项目文档与检查 | 运行 SDD、文档构建及相关差异检查 | 检查通过、导航一致 | 通过 |

## 执行结果

- **包级**：`pnpm --filter @tnnevol/dsh-fnos-fpk-preset test`（6 条）与定向 `turbo run check` 通过；`pnpm exec eslint packages/dsh-fnos-fpk-preset/tests/preset.test.mjs docs/.vitepress/config.mts` 通过。
- **profile**：在 DSH Desktop 的 `desktop` profile 通过插件管理器安装本地包，结果为 `enabled: true`、`application: applied`、初始版本 `10.1.33`；profile 依赖为本地链接。运行中的 Config 目录出现 `include:preset-fnos-fpk`（`@deepseek-ai/dsh-agent-preset`），plugin_manager 显示 `include:preset-fnos-fpk` 的 `fiberPhase: active`。版本提交到 10.2.0 后，插件管理列表显示同名 bundle 为 `version: 10.2.0`、`installed: true`、`enabled: true`，指向工作区包。已有会话不切换预设；**新建会话界面选择和模型是否选用技能未实机验证**。
- **项目检查**：`fnos-dsh-cli check --sdd`（80 需求 / 80 计划 / 69 测试文档）、`check --i18n` 和 `pnpm run build -- --docs` 通过；`fnos-dsh-cli check --packages`（10 个任务成功）通过；`git diff --check` 通过。未修改应用 manifest、changelog 或九语言资源，因为本预设不随应用 FPK 分发。
- **发布记录**：功能提交 `261d86c6`，独立版本提交 `6981ff3f`；两者之后仅本地 tag `v10.2.0` 指向版本提交，未推送。版本提交前的包级 lint 通过，发布后重新运行包级 6 条测试通过，工作树中不属于本任务的工具链改动未纳入。
- **未执行**：真实 NAS 的连接、授权、安装与日志查询，以及对任意实际应用项目的开发或构建验收。本预设建设未指定目标设备，也未执行任何 NAS 写入。

## 结论

本地实现与 profile 声明加载通过；新会话实际选择、模型行为与真实 NAS 验收未执行。当前状态为部分通过。
