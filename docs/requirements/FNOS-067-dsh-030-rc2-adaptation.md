---
id: FNOS-067
title: FNOS-067 DSH 0.3.0-rc.2 基线升级
description: 把仓库运行基线、七个入库插件的依赖锚定与兼容声明从 DSH 0.3.0-rc.1 迁移到 0.3.0-rc.2，处理上游移除 cua-bundle 与实验包迁移，并在本地 DSH Web、DSH Desktop 与真实 fnOS NAS 完成应用与插件适配验收。
status: completed
owner: tnnevol
targetVersion: 10.0.0
lastVerified: 2026-12-15
---

# FNOS-067 DSH 0.3.0-rc.2 基线升级

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-067 |
| 提出日期 | 2026-12-15 |
| 需求状态 | 已完成（2026-12-15 提出人验收通过；基线、七插件锚定、2625 条单测与 check --all 通过；DSH Web 与 DSH Desktop 六个非 fnOS 插件真实测试通过；真实 NAS 升级安装 9.0.7 与 fnOS 插件测试通过） |
| 关联计划 | [PLAN-FNOS-067 DSH 0.3.0-rc.2 基线升级](/plans/PLAN-FNOS-067-dsh-030-rc2-adaptation) |
| 上一个基线 | DSH 0.3.0-rc.1（FNOS-066） |
| 本次基线 | DSH 0.3.0-rc.2 |
| 影响插件 | `@tnnevol/dsh-codex-auth`、`@tnnevol/dsh-failover-search`、`@tnnevol/dsh-fnos`、`@tnnevol/dsh-midscene`、`@tnnevol/dsh-opencode`、`@tnnevol/dsh-semi-ui-showcase`、`@tnnevol/dsh-zcode` |
| 适用范围 | 仓库运行与构建基线、七个入库 DSH 插件、`apps/fn-deepseek-harness` 安装回调与运行基线声明 |

## 需求背景

FNOS-066 已把运行基线推进到 DSH 0.3.0-rc.1。上游随后发布 0.3.0-rc.2，带有破坏性变化：
`@deepseek-ai/dsh-cua-bundle` 被移除、Computer Use 实验包迁移到 `computer-use/`，以及客户端与
配置服务的一些修复。本仓库需要把运行基线、应用和全部入库插件迁移到 0.3.0-rc.2，并在本地
DSH Web、DSH Desktop 验证其余插件，最后在真实 NAS 上单独验证 fnOS 插件。

## 调研结论

| 结论 | 出处 | 影响的功能 | 状态 |
| --- | --- | --- | --- |
| rc.2 移除 `@deepseek-ai/dsh-cua-bundle`，Computer Use 包从 `packages/experimental/` 迁到 `packages/computer-use/` | 上游 `dsh-v0.3.0-rc.1..dsh-v0.3.0-rc.2` 标签对比与 [cua-native-cleanup 升级指南](https://github.com/deepseek-ai/deepseek-harness/tree/master/docs/upgrade-guide/v0.3.0-rc.2/cua-native-cleanup) | FNOS-067-01 | 已核实 |
| 上游 Node 引擎要求不变（`^24.22.3 \|\| >=26.13.1`），安装回调 `DSH_MIN_NODE_VERSION` 保持 24.22.3 | 上游 `package.json` 与标签对比 | FNOS-067-01 | 已核实 |
| rc.1→rc.2 共 68 个提交、约 1600 文件变更，但本仓库引用的 DSH 包导出符号未变，全仓 typecheck 与 2625 条单测通过 | 本地 `pnpm run typecheck` 与 `turbo run test` | FNOS-067-02 | 已核实 |
| `@deepseek-ai/dsh-attachment-local@0.3.0-rc.2` 三处补丁锚点各命中一次，ui-theme 主题启动脚本的 `const preference = "system"` 仍存在 | 本地解包产物与上游 `boot-theme.ts` | FNOS-067-01 | 已核实 |
| 本地 DSH Web 与上游开发态 DSH Desktop 上六个非 fnOS 插件均可加载、进入详情、切换模型、真实会话与联网搜索 | 本地 Chrome / CDP 真实交互 | FNOS-067-03、FNOS-067-04 | 已核实 |

## 需求目标

让仓库、应用与七个入库插件在 DSH 0.3.0-rc.2 基线上完成基线切换与必要适配：用户升级后应用
可正常安装启动，插件在 Web / Desktop / NAS 均能加载并保持既有功能，不丢失凭据、模型配置、
会话与工作区数据。

## 功能列表

| 编号 | 功能 | 优先级 |
| --- | --- | --- |
| FNOS-067-01 | 运行基线从 0.3.0-rc.1 迁移到 0.3.0-rc.2（catalog 三段、安装回调常量、七个插件的 `engines` 与兼容声明） | P0 |
| FNOS-067-02 | 移除上游已删除的 `@deepseek-ai/dsh-cua-bundle` 引用，补齐或清理依赖 | P0 |
| FNOS-067-03 | 非 fnOS 插件（Codex Auth、Failover Search、Midscene、OpenCode、Semi UI Showcase、ZCode）在本地 DSH Web 的真实测试 | P0 |
| FNOS-067-04 | 非 fnOS 插件在本地 DSH Desktop 的真实测试 | P0 |
| FNOS-067-05 | fnOS 插件在真实 fnOS NAS 上的安装升级与单独测试 | P0 |
| FNOS-067-06 | 应用与插件文案、changelog、文档与版本同步 | P1 |

## 行为约束

- 升级必须保留既有凭据、模型配置、会话与工作区数据。
- DSH Web 与 DSH Desktop 均能加载并运行六个非 fnOS 插件；DSH Desktop 使用项目 `.dsh/profiles/desktop`，不使用用户主目录的 profile。
- fnOS 插件在非 fnOS 环境下降级不崩溃，在真实 NAS 上完整可用。
- Node 运行时门槛与 rc.1 一致，不提高。

## 不在本次范围内

- 不修改上游 `fork-pj/deepseek-harness` 检出代码，只作为契约与产物参考。
- 不新增插件功能或改变用户可见交互；只做基线迁移所必需的适配。
- 不发布到 npm 或推送发布标签（除非用户要求）。

## 验收条件与完成状态

- FNOS-067-01-AC-01：`pnpm-workspace.yaml` 三段、安装回调 `DSH_VERSION`、七个插件 `engines.dsh` 与 `compatibility.json` 均为 `0.3.0-rc.2`，无 `0.3.0-rc.1` 残留。
- FNOS-067-02-AC-01：仓库无 `@deepseek-ai/dsh-cua-bundle` 残留；`pnpm install` 与全仓 typecheck、2625 条单测、`check --all` 通过。
- FNOS-067-03-AC-01：本地 DSH Web（0.3.0-rc.2）加载七个插件；六个非 fnOS 插件详情页渲染、OpenCode 真实会话、Failover Search 联网搜索、Codex 全局模型选择器、Semi UI 主题切换均可验证。
- FNOS-067-04-AC-01：本地开发态 DSH Desktop（0.3.0-rc.2）加载六个非 fnOS 插件；详情页、真实会话、模型菜单、智能搜索开关与 Semi UI 主题切换通过。
- FNOS-067-05-AC-01：真实 fnOS NAS 通过应用中心升级到 rc.2 对应的 FPK，服务启动、DSH 报告 `0.3.0-rc.2`，fnOS 插件在 NAS iframe 内完成独立测试。
- FNOS-067-06-AC-01：应用 i18n、manifest、文档页与插件 README 基线字样同步到 `0.3.0-rc.2`；版本按仓库规范推进。

## 影响范围

| 区域 | 主要文件 |
| --- | --- |
| 基线承载 | `pnpm-workspace.yaml`、`apps/fn-deepseek-harness/cmd/install_callback`、七个 `plugins/*/package.json` 与 `plugins/*/compatibility.json` |
| 依赖与锁 | `pnpm-lock.yaml` |
| 应用与文档 | `apps/fn-deepseek-harness/i18n/*`、`apps/fn-deepseek-harness/manifest`、`docs/apps/fn-deepseek-harness.md`、插件 README 与文档页 |
| SDD | 本需求、`PLAN-FNOS-067`、`docs/tests/FNOS-067-dsh-030-rc2-adaptation.md`、三类索引与文档站侧栏 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-15 | 建立 FNOS-067，承载 DSH 0.3.0-rc.2 基线升级 |
| 2026-12-15 | 验收通过 | 提出人验收通过，需求状态改为已完成；验收证据见[测试用例 FNOS-067](/tests/FNOS-067-dsh-030-rc2-adaptation)与[真实 fnOS NAS 验收记录](/validation/FNOS-067-nas-2026-12-15)。 |
