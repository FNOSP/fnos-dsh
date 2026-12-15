---
id: PLAN-FNOS-067
title: PLAN-FNOS-067 DSH 0.3.0-rc.2 基线升级
description: 把仓库运行基线从 0.3.0-rc.1 推进到 0.3.0-rc.2：catalog 三段、安装回调常量、七插件锚定、移除 cua-bundle 引用、依赖重装与全量验证；在本地 DSH Web、DSH Desktop 验证六个非 fnOS 插件，最后在真实 NAS 上单独测试 fnOS 插件。
status: completed
owner: tnnevol
planDate: 2026-12-15
targetVersion: 10.0.0
lastVerified: 2026-12-15
---

# PLAN-FNOS-067 DSH 0.3.0-rc.2 基线升级

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-067 |
| 计划日期 | 2026-12-15 |
| 对应需求 | [FNOS-067 DSH 0.3.0-rc.2 基线升级](/requirements/FNOS-067-dsh-030-rc2-adaptation) |
| 计划状态 | 已完成（2026-12-15 提出人验收通过；T01–T12 全部完成：真实 NAS 9.0.7 升级与 fnOS 插件测试通过，T11 文档与版本收尾，T12 推送 main 与 v10.0.1） |

## 计划目标

在 `main` 分支把仓库运行基线、应用与七个入库插件从 DSH `0.3.0-rc.1` 迁移到 `0.3.0-rc.2`，完成本地可自动化的
包级测试、typecheck、lint、构建与文档检查；随后按用户要求完成 DSH Web、DSH Desktop 的六个非 fnOS 插件真实测试，
并在真实 NAS 上单独测试 fnOS 插件。

## 背景与判断

上游 rc.1→rc.2 共 68 个提交、约 1600 文件变更：`@deepseek-ai/dsh-cua-bundle` 被移除、Computer Use 包从
`packages/experimental/` 迁到 `packages/computer-use/`、客户端与配置服务有修复；Node 引擎要求不变。本仓库没有
直接依赖被删的 cua-bundle，因此代码层适配主要是基线版本同步、依赖重装与全量回归。

可直接复用的既有资产：

| 资产 | 位置 | 复用方式 |
| --- | --- | --- |
| 三处 catalog 基线改写 | `tooling/fnos-dsh-cli/src/commands/version.ts` 的 `writeDshBaselineEverywhere()` | 以其同一实现改写，改写后断言旧基线零残留 |
| 基线一致性守卫 | `tooling/fnos-dsh-cli/tests/fnos-007-baseline.spec.ts` | 断言 catalog 三段、安装回调常量与七个插件锚定一致；182 条全部通过 |
| `attachment-local` 补丁 | `packages/fnos-gateway/src/install-callback-helper/attachment-patch.ts` | 在 0.3.0-rc.2 产物上逐锚点计数 |
| DSH Web 本地启动 | `pnpm run start -- --web` | 本地运行验收 |
| DSH Desktop 开发态 | `fork-pj/deepseek-harness` 的 `start:desktop` | 本地 Desktop 验收 |

## 阶段划分

### 阶段一：基线承载处

**T01 改写 catalog 三段并移除 cua-bundle 豁免**

- 用 `writeDshBaselineEverywhere()` 把 `pnpm-workspace.yaml` 的默认 catalog、`catalogs.dsh`、
  `minimumReleaseAgeExclude` 从 `0.3.0-rc.1` 改到 `0.3.0-rc.2`（catalog 1、命名 44、豁免 337）。
- 上游已移除 `@deepseek-ai/dsh-cua-bundle`（npm 404），从豁免清单删除该条目。
- 验证：`grep -c '0.3.0-rc.1' pnpm-workspace.yaml` 为 0。

**T02 同步安装回调常量与七插件锚定**

- `apps/fn-deepseek-harness/cmd/install_callback` 的 `DSH_VERSION` 改为 `0.3.0-rc.2`；`DSH_MIN_NODE_VERSION` 保持 24.22.3。
- 七个插件的 `engines.dsh` 与 `compatibility.json` 的 `dshPluginApi.version` 改为 `0.3.0-rc.2`。
- 验证：基线守卫 18 文件 182 条通过。

**T03 文案与文档基线**

- 九语言 `i18n` 的 `desc` 与 `changelog`、七个插件 README、`docs/apps/fn-deepseek-harness.md`、`docs/build/versioning.md` 中的基线字样同步到 rc.2；changelog 去掉仅属 rc.1 的「复制 Session ID」增量描述。

### 阶段二：依赖与全量验证

**T04 重装依赖**

- `pnpm install` 重锁并安装 rc.2 依赖；`pnpm exec tsx` 等依赖升级完成。
- 验证：`./node_modules/.bin/dsh --version` 输出 `0.3.0-rc.2`。

**T05 全量 typecheck 与测试**

- `pnpm run typecheck` 12/12 任务通过。
- `turbo run test` 25/25 任务通过，12 个包共 2625 条单测通过。
- `pnpm run check -- --all` 退出码 0（SDD 65/65/54 之后增加到新文档；i18n 9 语言 × 46 键）。

**T06 安装期字面量复核**

- 解包 `@deepseek-ai/dsh-attachment-local@0.3.0-rc.2`，三处补丁锚点各命中一次。
- 上游 `boot-theme.ts` 的 `const preference = ...` 主题启动脚本仍存在，fnOS 主题替换正则仍匹配。

### 阶段三：本地 DSH Web 真实测试（六个非 fnOS 插件）

**T07 DSH Web 测试**

- `pnpm run start -- --web` 启动 rc.2 本地 Web（profile 内 `dsh-feishu`、`dsh-subagent-codex` 同步到 rc.2）。
- 已安装插件列出七个插件；Codex、Failover Search、OpenCode、ZCode、Semi UI、Midscene 详情页正常渲染。
- OpenCode 真实会话：新建会话发送「请只回复一行：RC2_WEB_OK」，8 秒返回纯文本。
- Failover Search 联网搜索：发送搜索 0.3.0-rc.2 来源的问题，19 秒返回带 GitHub Release 来源的回答。
- 智能搜索开关两次点击翻转，无 `/toggle` 风暴；Codex 全局模型级联列出 GPT-6-Luna / GPT-5.6-Luna。
- Semi UI 总览：Button 页渲染、暗色/亮色切换往返生效。
- Midscene 桥接：`8804 /v1/health` 与 `/v1/models` 可用。
- fnOS 插件在本轮仅作为 Web 加载项检查，真实 NAS 单独验收在 T09。

### 阶段四：本地 DSH Desktop 真实测试（六个非 fnOS 插件）

**T08 DSH Desktop 测试**

- 使用上游 `fork-pj/deepseek-harness` 的开发态 Desktop，`DSH_HOME=<repo>/.dsh`，启动前清除从当前会话继承的
  `DSH_PROFILE_DIR`（否则会误用个人 profile）；desktop profile 的插件 PS 副本从仓库构建同步、`dependencies` 恢复为
  `link:` 声明，manifest 使用源码 9.0.7 rc.2。
- 插件页「已安装插件」列出六个插件（v9.0.7）；详情页、真实会话（`RC2_DESKTOP_OK`，4 秒）、模型菜单（Codex/ZCode/OpenCode 模型）、智能搜索开关、Semi UI 主题往返、Midscene 桥接（8789）与 Failover 联网搜索（15 秒）均通过。
- 首次 Desktop 启动出现插件缺失，原因是 profile 缺 `dependencies` 与继承的 `DSH_PROFILE_DIR`，已记录并修正测试环境，属测试环境问题而非插件缺陷。

### 阶段五：真实 NAS 与收尾

**T09 构建 FPK 与真实 NAS 升级**

- `pnpm run build -- --fpk --app fn-deepseek-harness --platform x86`（带或不带 bundled plugins），产物名带
  `dsh-0.3.0-rc.2`。
- 通过 fnOS 应用中心（fnos-cli fnos profile：`192.168.124.181:5666`，`--scheme http --allow-insecure-http`）升级安装，验证：
  应用版本、DSH 基线报告 `0.3.0-rc.2`、服务启动、fnOS 插件详情与主要功能。

**T10 fnOS 插件 NAS 单独测试**

- 在 NAS 的 fnOS 桌面 iframe 内验证：主题跟随、授权目录管理、`/fn` 文件引用、会话日志导出、复制 Session ID、npm 镜像切换、网关反代卡片等既有功能。

**T11 文档回填与版本发布**

- 回填 FNOS-067 需求/计划/测试文档与三类索引、VitePress 侧栏；生成版本提交（`pnpm run version -- major --baseline 0.3.0-rc.2`）。

**T12 推送**

- 按发布者确认推送 main 与 tag（默认不推 tag，等用户确认）。

## 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| upstream 移除 cua-bundle 或迁移包影响本仓库依赖 | `pnpm install` 失败或 profile 启动告警 | 已确认本仓库不直接依赖；本地 Web/Desktop 启动日志检查 |
| Desktop 测试读取个人 profile | 测试结果无效 | 启动前 `env -u DSH_PROFILE_DIR`，确认宿主 `DSH_HOME=<repo>/.dsh` |
| NAS 升级覆盖既有数据 | 用户数据丢失 | 升级保留 profile 与数据；升级前确认应用中心流程与备份 |
| fnOS 插件在非 fnOS 环境只验证加载 | 真机行为未覆盖 | T09–T10 在真实 NAS 单独执行 |

## 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-15 | 验收通过 | 提出人验收通过，计划状态改为已完成；T01–T12 全部完成（含文档与版本收尾、main 与 v10.0.1 推送）。测试证据见[测试用例 FNOS-067](/tests/FNOS-067-dsh-030-rc2-adaptation)与[真实 fnOS NAS 验收记录](/validation/FNOS-067-nas-2026-12-15)。 |
