---
id: FNOS-067
title: FNOS-067 DSH 0.3.0-rc.2 基线升级测试用例
description: 验证运行基线、七插件锚定、cua-bundle 清理、依赖与全量测试、本地 DSH Web 与 DSH Desktop 非 fnOS 插件真实交互，以及真实 fnOS NAS 升级与 fnOS 插件测试。
status: 通过
owner: tnnevol
targetVersion: 10.0.0
lastVerified: 2026-12-15
---

# FNOS-067 DSH 0.3.0-rc.2 基线升级测试用例

关联需求：[FNOS-067 DSH 0.3.0-rc.2 基线升级](/requirements/FNOS-067-dsh-030-rc2-adaptation)；关联计划：[PLAN-FNOS-067](/plans/PLAN-FNOS-067-dsh-030-rc2-adaptation)。

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-067 |
| 测试状态 | 通过（DSH Web、DSH Desktop 六个非 fnOS 插件与真实 fnOS NAS 升级及 fnOS 插件全部通过） |
| 执行日期 | 2026-12-15 |
| 执行环境 | 本仓库 `main` 工作区；Node.js `v24.23.0`；pnpm `11.16.0`；DSH `0.3.0-rc.2`；Chrome + chrome-devtools MCP（DSH Web）、CDP `9333`（上游开发态 DSH Desktop）、fnos-cli `fnos` profile（`192.168.124.181:5666`，`--scheme http --allow-insecure-http`）；上游检出 `fork-pj/deepseek-harness` 的 `dsh-v0.3.0-rc.2` |
| 真实设备 | 192.168.124.181（由 9.0.6 / DSH 0.3.0-rc.1 升级至 9.0.7 / DSH 0.3.0-rc.2） |

## 测试结果

| 编号 | 场景 | 预期 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| TC-001 | catalog 三段基线 | `pnpm-workspace.yaml` 的 `@deepseek-ai/dsh`、`catalogs.dsh`、`minimumReleaseAgeExclude` 全部为 `0.3.0-rc.2` | 通过 | 改写后 `grep -c '0.3.0-rc.1' pnpm-workspace.yaml` 为 0；`0.3.0-rc.2` 出现 381 次 |
| TC-002 | cua-bundle 豁免清理 | 仓库无 `@deepseek-ai/dsh-cua-bundle@0.3.0-rc.1` 条目 | 通过 | 上游 rc.2 已删除该包（npm 404），已从豁免清单移除 |
| TC-003 | 安装回调常量 | `DSH_VERSION=0.3.0-rc.2`、`DSH_MIN_NODE_VERSION=24.22.3` | 通过 | `apps/fn-deepseek-harness/cmd/install_callback` diff |
| TC-004 | 七插件锚定 | 七个 `engines.dsh` 与 `compatibility.json` 均为 `0.3.0-rc.2` | 通过 | 基线守卫 `fnos-007-baseline.spec.ts` 22 条通过 |
| TC-005 | 依赖安装与 CLI 版本 | `pnpm install` 成功，本地 CLI 报告 `0.3.0-rc.2` | 通过 | `./node_modules/.bin/dsh --version` 输出 `0.3.0-rc.2` |
| TC-006 | 全仓 typecheck | 12/12 任务通过 | 通过 | `pnpm run typecheck` 退出码 0 |
| TC-007 | 全仓单测 | 所有包测试通过 | 通过 | `turbo run test` 25/25 任务；12 包 2625 条 |
| TC-008 | 仓库检查与文档构建 | `check --all` 退出码 0 | 通过 | SDD/i18n/文档/插件/工具链全绿；文档站构建通过 |
| TC-009 | attachment-local 锚点 | rc.2 产物三处补丁锚点各命中一次 | 通过 | 下载 `@deepseek-ai/dsh-attachment-local@0.3.0-rc.2`，三处 count=1 |
| TC-010 | 主题启动脚本锚点 | 上游 `boot-theme.ts` 仍输出 `const preference = ...` | 通过 | 上游 `packages/client/ui-theme/src/boot-theme.ts` rc.2 版本 |
| TC-011 | DSH Web 本地启动 | 七个插件全部加载，六个非 fnOS 插件详情页渲染 | 通过 | profile 两个三方包升级 rc.2；插件页列出 Codex/Failover/fnOS/Midscene/OpenCode/Semi UI/ZCode；详情页无加载失败 |
| TC-012 | OpenCode 真实会话 | 新建会话发送消息并收到回复 | 通过 | 发送「请只回复一行：RC2_WEB_OK」，8 秒返回 `RC2_WEB_OK`，用量 32.1K tok |
| TC-013 | Failover Search 联网搜索 | web_search 经本插件返回带来源回答 | 通过 | 搜索 0.3.0-rc.2 来源，19 秒返回 GitHub 官方 Release 来源 |
| TC-014 | Web 智能搜索开关 | 点击翻转、无 `/toggle` 风暴 | 通过 | 标签在已开启/已关闭间翻转两次 |
| TC-015 | Codex 全局模型选择器 | 级联列出 Codex 模型 | 通过 | 展开列出 GPT-6-Luna、GPT-5.6-Luna |
| TC-016 | Semi UI 总览与主题 | Button 页与暗/亮切换生效 | 通过 | 点击切换后 `body[theme-mode=dark]`，再点恢复 light |
| TC-017 | Web Midscene 桥接 | `/v1/health`、`/v1/models` 可用 | 通过 | 8804 健康返回 resolvedModel `dsh-opencode/go:deepseek-v4.1-flash` |
| TC-018 | DSH Desktop 启动 | 上游开发态 Desktop rc.2 启动，`DSH_HOME=<repo>/.dsh` | 通过 | `dsh web` 本地端口和 CDP 9333；启动前清除继承的 `DSH_PROFILE_DIR` |
| TC-019 | Desktop 已安装插件 | 六个非 fnOS 插件全部列出 | 通过 | 修复测试环境（profile dependencies 与继承环境）后，卡片列出 Codex/Failover/Midscene/OpenCode/Semi UI/ZCode，版本 v9.0.7 |
| TC-020 | Desktop 详情页 | 六个插件详情页渲染账号/设置/额度 | 通过 | CDP 遍历：六页 `hasDetail`、`version=9.0.7`、无加载错误 |
| TC-021 | Desktop 真实会话 | 新建会话发送消息得到回复 | 通过 | 发送「请只回复一行：RC2_DESKTOP_OK」，4 秒返回 `RC2_DESKTOP_OK` |
| TC-022 | Desktop 模型菜单 | 模型列表包含 Codex/ZCode/OpenCode 模型 | 通过 | 菜单列出 GPT-6-Luna、GPT-5.6-Luna、GLM-5.3-Flash、GLM-5.2、GLM-5-Turbo 与 OpenCode go 模型 |
| TC-023 | Desktop 智能搜索开关 | 点击翻转 | 通过 | 已开启→已关闭→已开启 |
| TC-024 | Desktop Semi UI 主题 | 暗色/亮色往返 | 通过 | 真实鼠标点击后 `theme-mode` light→dark→light |
| TC-025 | Desktop Midscene 桥接 | 8789 `/v1/health` 可用 | 通过 | 健康返回 resolvedModel `dsh-opencode/go:deepseek-v4.1-flash` |
| TC-026 | Desktop 联网搜索 | Failover Search 经本插件返回来源 | 通过（配置搜索账号后） | 首次缺账号返回 WEB_PROVIDER_CREDENTIAL_MISSING；把测试搜索账号写入 desktop profile patch 后，15 秒返回官方 GitHub Release 来源 |
| TC-027 | 真实 NAS 升级安装 | 应用中心升级到 rc.2 对应 FPK，服务启动 | 通过 | 应用中心上传 `fn-deepseek-harness-x86-v9.0.7-dsh-0.3.0-rc.2.fpk`（1.26 MB），向导沿用 3080/可信地址/npm 官方源；`app/detail` version 9.0.7、status running；证据见 validation/FNOS-067-nas-2026-12-15.md |
| TC-028 | NAS 上 DSH 版本 | 应用运行报告 `0.3.0-rc.2` | 通过 | iframe `__DSH_BOOT__.release.version=0.3.0-rc.2`（commit 7196f87）；通用设置「当前版本：0.3.0-rc.2」 |
| TC-029 | NAS fnOS 插件单独测试 | 主题跟随、授权目录、日志导出、复制 Session ID 等 | 通过 | 插件详情 v9.0.7 运行中（来源 bundled tgz）；飞牛设置四页签（授权目录含 /vol2/1000/Files 与四个应用目录、插件管理/npm 镜像 7 源与修复入口、运行显示端口 3080/进程/内存、日志实时 [proxy] 200）；会话菜单「复制 Session ID」toast「Session ID 已复制」；`data-ds-theme-source=system` 且 localStorage 有 `fnos-theme-mode`/`os-theme-mode` |

## 说明

- TC-027～TC-029 已在真实 NAS 执行并回填证据（[真实 fnOS NAS 验收记录](/validation/FNOS-067-nas-2026-12-15)），提出人已于 2026-12-15 验收通过。
- DSH Desktop 测试环境曾因继承指向个人 `~/.dsh/profiles/desktop` 的 `DSH_PROFILE_DIR` 而读取个人 profile、以及 desktop profile 缺 `dependencies` 导致插件未列出；均属测试环境配置问题，修正后通过（记录于计划 T08）。
- Desktop 联网搜索需要测试账号配置，已写入项目 desktop profile 的 `cordis.patch.yml`（测试用，非仓库代码）。

## 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-15 | 验收通过 | 提出人验收通过，测试结论状态由待验收改为通过；状态值对齐测试用例规范（通过）。 |
