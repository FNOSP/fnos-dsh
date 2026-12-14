---
id: FNOS-066
title: FNOS-066 DSH 0.3.0-rc.1 基线升级测试用例
description: 验证运行基线、七插件锚定、Node 24.22.3 门槛、Host/Client 接缝适配、安装期字面量补丁与本地构建；真实 NAS 与双客户端验收等待用户通知。
status: in-progress
owner: tnnevol
targetVersion: 9.0.0
lastVerified: 2026-12-14
---

# FNOS-066 DSH 0.3.0-rc.1 基线升级测试用例

关联需求：[FNOS-066 DSH 0.3.0-rc.1 基线升级](/requirements/FNOS-066-dsh-030-rc1-adaptation)；关联计划：[PLAN-FNOS-066](/plans/PLAN-FNOS-066-dsh-030-rc1-adaptation)。

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-066 |
| 测试状态 | 部分通过：本地包级、构建与文档检查通过；真实 fnOS NAS 与双客户端走查等待用户通知 |
| 执行日期 | 2026-12-14 |
| 执行环境 | 本仓库 `main` 工作区；Node.js `v24.23.0`；pnpm `11.16.0`；DSH `0.3.0-rc.1`（本地 npm 依赖）；上游对照检出 `fork-pj/deepseek-harness` 的 `dsh-v0.3.0-rc.1` |
| 真实设备 | 未执行（按用户要求等待通知） |

## 测试结果

| 编号 | 场景 | 预期 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| TC-001 | catalog 默认段与命名段基线 | `@deepseek-ai/dsh` 与 `catalogs.dsh` 全部为 `0.3.0-rc.1` | 通过 | `grep -c '0.2.2-rc.5' pnpm-workspace.yaml` 为 0；`0.3.0-rc.1` 出现 381 次 |
| TC-002 | 发布龄期豁免清单基线 | `minimumReleaseAgeExclude` 无旧基线残留 | 通过 | 全文件旧基线 0 处；删除上游已移除的 9 个包条目 |
| TC-003 | 安装回调基线常量 | `DSH_VERSION=0.3.0-rc.1`、`DSH_MIN_NODE_VERSION=24.22.3` | 通过 | `cmd/install_callback` diff；`bash -n` 通过 |
| TC-004 | 七插件引擎与兼容声明 | `engines.dsh` 与 `compatibility.json` 均为 `0.3.0-rc.1`，Node 声明与上游一致 | 通过 | `tooling/fnos-dsh-cli/tests/fnos-007-baseline.spec.ts` 18 文件 181 条全绿 |
| TC-005 | 已删除客户端包清理 | 仓库无 `@deepseek-ai/dsh-client-ui-settings-plugins` 引用 | 通过 | 源码、`package.json`、`compatibility.json` 零残留 |
| TC-006 | 依赖安装与锁文件 | `pnpm install` 成功，锁文件与 catalog 一致 | 通过 | 安装耗时约 2 分钟；`pnpm --filter ...` 解析到 `0.3.0-rc.1` |
| TC-007 | 模型目录 Remote 迁移 | `remote.session.modelCatalog` 改为 `remote.models.catalog` | 通过 | codex-auth `model-catalog.spec.ts` 3 条通过 |
| TC-008 | pi-ai 图片预算字段迁移 | `requestImageMaxBytes` 改为 `maxImageBytes` + `requestImageBudgetCount` | 通过 | codex-auth 139 条、opencode 397 条、zcode 171 条单测通过 |
| TC-009 | Session/桌面文件 Remote 迁移 | `ctx.remote.session.openWorkspacePath` 改为 `ctx.remote.desktopFiles.open` | 通过 | fnos 62 文件 971 条单测通过 |
| TC-010 | SlotCore 测试入口 | 客户端包根入口不再提供值，测试改用 `/client` 或 `src/client` 源入口 | 通过 | `header-utility-order` 与 `input-picker-panel` 21 条通过 |
| TC-011 | 网关路由鉴权 | 真实 WebServer 在测试夹具中放行最小 Peer，路由返回 200 | 通过 | `gateway-proxy-e2e.spec.ts` 8 条通过 |
| TC-012 | 全仓 typecheck | 无类型错误 | 通过 | `pnpm run typecheck` 退出码 0 |
| TC-013 | 全仓测试 | 所有 workspace 测试通过 | 通过 | `pnpm run test` 25/25 任务；12 个包共 2614 条通过 |
| TC-014 | 仓库检查 | SDD、i18n、文档、共享包、插件、工具链全部通过 | 通过 | `pnpm run check -- --all` 退出码 0；SDD 65/65/53；i18n 9 语言 × 46 键 |
| TC-015 | 文档站构建 | VitePress 构建通过 | 通过 | `build complete in 27.64s` |
| TC-016 | FPK 构建 | 产物构建成功，命名带 `dsh-0.3.0-rc.1` | 通过 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v8.3.36-dsh-0.3.0-rc.1/fn-deepseek-harness-x86-v8.3.36-dsh-0.3.0-rc.1.fpk` |
| TC-017 | attachment-local 补丁锚点 | `0.3.0-rc.1` 产物三处锚点各命中 1 次 | 通过 | 下载 `@deepseek-ai/dsh-attachment-local@0.3.0-rc.1`，`path imports` / `durability boundary` / `attachment root and cache` 计数均为 1 |
| TC-018 | fnOS 首页主题替换锚点 | `const preference = "system"` 仍存在于 ui-theme 启动脚本 | 通过 | 上游 `packages/client/ui-theme/src/boot-theme.ts` 与 `tests/config.host.spec.ts` 仍断言该文本 |
| TC-019 | DSH CLI 版本 | 本地 CLI 报告 `0.3.0-rc.1` | 通过 | `./node_modules/.bin/dsh --version` 输出 `0.3.0-rc.1` |
| TC-020 | DSH Web 本地冒烟 | 插件加载、插件管理页与代表插件配置页可用 | 未执行（环境阻塞） | `pnpm run start -- --web` 在写入本地 profile 时失败：`.dsh/profiles/web` 仍引用主分支不存在的 `@tnnevol/dsh-connector` bundle；另有 `dsh-subagent-codex`、`dsh-mcp-connector`、`dshmarket` 三个 profile 内三方插件的兼容性警告。属本地 profile 状态，不是本次代码失败 |
| TC-021 | 真实 fnOS NAS 安装/升级 | 应用中心安装后服务启动、版本报告 `0.3.0-rc.1` | 待执行 | 等待用户通知 |
| TC-022 | DSH Web 与 DSH Desktop 人工走查 | 插件加载、配置入口、主题与核心功能正常 | 待执行 | 等待用户通知 |

## 说明

- 本地通过不等于真机验收完成；TC-021、TC-022 必须在用户通知后执行并回填证据。
- TC-020 的失败原因来自本地 `.dsh/profiles/web` 的残留依赖（`@tnnevol/dsh-connector` 只在 `feature-connector-plugin` 分支存在），清理该 profile 后可重新执行；本次不改写用户本地 profile。
- 三个三方插件（`dsh-subagent-codex`、`dsh-mcp-connector`、`dshmarket`）的兼容性警告属 profile 内既有安装，需按[发布流程](/build/release)在真实基线上升级或授予精确版本豁免；不影响本仓库七插件与应用的适配结论。