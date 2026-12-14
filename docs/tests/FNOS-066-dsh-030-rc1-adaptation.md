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
| 测试状态 | DSH Web 真实交互通过；真实 fnOS NAS 与 DSH Desktop 走查等待用户通知 |
| 执行日期 | 2026-12-14 |
| 执行环境 | 本仓库 `main` 工作区；Node.js `v24.23.0`；pnpm `11.16.0`；DSH `0.3.0-rc.1`（本地 npm 依赖）；Chrome 157 + chrome-devtools MCP（DSH Web `http://127.0.0.1:8070`）；上游对照检出 `fork-pj/deepseek-harness` 的 `dsh-v0.3.0-rc.1` |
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
| TC-020 | DSH Web 本地启动 | 插件加载、插件管理页与代表插件配置页可用 | 通过（修正 profile 后） | 清理 `.dsh/profiles/web` 中不存在的 `@tnnevol/dsh-connector` 后 `pnpm run start -- --web` 启动成功（`http://127.0.0.1:8070`，DSH `0.3.0-rc.1`）；三个三方插件的兼容警告只导致其被跳过，不影响本仓库七插件 |
| TC-021 | 真实 fnOS NAS 安装/升级 | 应用中心安装后服务启动、版本报告 `0.3.0-rc.1` | 待执行 | 等待用户通知 |
| TC-022 | DSH Web 与 DSH Desktop 人工走查 | 插件加载、配置入口、主题与核心功能正常 | DSH Web 通过；DSH Desktop 待执行 | Chrome DevTools 真实交互见 TC-023～TC-028；DSH Desktop 等待用户通知 |

| TC-023 | failover-search「智能搜索」开关（真实点击） | 点击后写入 200，按钮状态与 `aria-pressed` 翻转 | 通过（修复后） | 首轮发现 `toggle`/`toggle-set` 返回 400：插件仍调用 0.3 已移除的 `connection.requestRejection()`；改为依赖 WebServer 内置鉴权后，两次点击均 `200`，标签在「已开启/已关闭」间正确切换 |
| TC-024 | failover-search 路由鉴权与同源拒绝 | 无 cookie 401、外部 Origin 403、同源 Origin 200 | 通过 | curl 实测：无 cookie `401`；`Origin: http://evil.example` `403`；同源 `200 {"ok":true,"value":{"enabled":false}}` |
| TC-025 | 插件管理页与七个插件详情 | 已安装列表列全七插件，详情页版本 `9.0.0` 且不崩溃 | 通过 | Chrome 实点：Codex、Failover Search、fnOS、Midscene、OpenCode、Semi UI、ZCode 均在列表；OpenCode 与 Failover 详情页完整渲染账号/用量/设置区 |
| TC-026 | OpenCode 详情页接口 | auth/status、usage、catalog 均 200 | 通过 | Network：`/plugins/dsh-opencode/auth/status`、`/usage`、`/catalog` 均 200；页面显示账号、套餐额度与模型目录 |
| TC-027 | Semi UI 组件总览与暗色主题 | Button/Table 页面渲染，暗色切换生效 | 通过 | `#/plugins/semi-ui/button` 与 `/table` 正常渲染；暗色切换后 `body[theme-mode=dark]`，按钮文案变为「切换到亮色模式」 |
| TC-028 | fnOS 插件客户端入口（启用后） | 侧栏入口、文件管理面板、设置对话框与运行/日志页签可用，非 fnOS 环境降级不崩溃 | 通过 | 启用后出现「飞牛 OS」侧栏菜单与「文件管理」按钮；文件面板显示空态并可关；飞牛设置对话框显示运行页（端口/进程号/内存）与日志页；授权目录接口在非 fnOS 环境返回 502，界面以空态提示而非崩溃；测试后已恢复为停用 |

## 说明

- 本地通过不等于真机验收完成；TC-021、TC-022 必须在用户通知后执行并回填证据。
- TC-020 的本地 profile 清理仅删除 `.dsh/profiles/web` 中主分支不存在的 `@tnnevol/dsh-connector`（已备份到 `tmp/profile-web-package.json.bak`）；测试后 fnOS 插件已切回停用、智能搜索已恢复开启。
- 三个三方插件（`dsh-subagent-codex`、`dsh-mcp-connector`、`dshmarket`）的兼容性警告属 profile 内既有安装，需按[发布流程](/build/release)在真实基线上升级或授予精确版本豁免；不影响本仓库七插件与应用的适配结论。