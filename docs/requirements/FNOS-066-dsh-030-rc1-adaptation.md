---
id: FNOS-066
title: FNOS-066 DSH 0.3.0-rc.1 基线升级
description: 把仓库运行基线、七个入库插件的依赖锚定与兼容声明从 DSH 0.2.2-rc.5 迁移到 0.3.0-rc.1，覆盖 Node 24.22.3 门槛、React 19 客户端运行时、客户端包动态插件化、Session/Tool 注册表改名与插件配置页迁移，并在本地完成包级、构建与文档检查；真实 fnOS NAS 与双客户端验收待用户通知后执行。
status: in-progress
owner: tnnevol
targetVersion: 9.0.0
lastVerified: 2026-12-14
---

# FNOS-066 DSH 0.3.0-rc.1 基线升级

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-066 |
| 提出日期 | 2026-12-14 |
| 需求状态 | 待验收（本地通过：基线承载处、七插件锚定、依赖与接缝适配、2614 条单测、`check --all` 与 FPK 构建；真实 NAS 与双客户端走查等待用户通知） |
| 关联计划 | [PLAN-FNOS-066 DSH 0.3.0-rc.1 基线升级](/plans/PLAN-FNOS-066-dsh-030-rc1-adaptation) |
| 上一个基线 | DSH 0.2.2-rc.5（FNOS-057） |
| 本次基线 | DSH 0.3.0-rc.1 |
| 影响插件 | `@tnnevol/dsh-codex-auth`、`@tnnevol/dsh-failover-search`、`@tnnevol/dsh-fnos`、`@tnnevol/dsh-midscene`、`@tnnevol/dsh-opencode`、`@tnnevol/dsh-semi-ui-showcase`、`@tnnevol/dsh-zcode` |
| 适用范围 | 仓库运行与构建基线、七个入库 DSH 插件、`apps/fn-deepseek-harness` 安装回调与运行基线声明 |

## 需求背景

FNOS-057 把运行基线推进到 DSH 0.2.2-rc.5，其后上游发布了 0.3.0 系列。`dsh-v0.3.0-rc.1`
是当前 `next` 线的最新候选版本，本仓库的本地联调检出已经切到该 tag。上游在本轮跨了
`v0.2.2-rc.5 → v0.3.0-rc.1` 共 5000 个非合并提交，包结构与客户端运行时均有破坏性变化，
不能沿用「只改版本号」的基线升级流程。

本需求把仓库基线、应用与七个入库插件迁移到 DSH 0.3.0-rc.1，并在本地完成可自动化的
包级、构建与文档验证；真实 fnOS NAS 安装、DSH Web 与 DSH Desktop 走查按用户要求等待
通知后执行。

## 调研结论

### 一、上游改动面

- `dsh-v0.2.2-rc.5..dsh-v0.3.0-rc.1`：5000 个非合并提交，`packages/` 下 8688 个文件变更。
- 包集合：旧 383 个包、新 453 个包；新增 79 个、移除 9 个。
- 移除的包：`@deepseek-ai/dsh-client-ui-settings-plugins`、`@deepseek-ai/dsh-client-ui-settings-plugin-inventory`、
  `@deepseek-ai/dsh-experimental-cua-macos`、`@deepseek-ai/dsh-experimental-ptc-runtime-python`、
  `@deepseek-ai/dsh-personalized-recommendations`、`@deepseek-ai/dsh-tool-executor-native`、
  `@deepseek-ai/dsh-tool-executor-ptc`、`@deepseek-ai/dsh-tool-office`、`@deepseek-ai/dsh-tool-working-directory`。
- 本仓库实际引用到上述移除包的只有 `@deepseek-ai/dsh-client-ui-settings-plugins`（仅类型导入，
  用于拉入插件设置页的 SlotMap 合并）；其余移除包未被引用。

### 二、Node 运行时门槛

上游根 `engines.node` 从 `>=24.9.0` 变为 `^24.22.3 || >=26.13.1`，并新增升级指南
`v0.2.3-alpha.1/node-24-22-3`。本仓库安装回调的 `DSH_MIN_NODE_VERSION` 必须同步到
`24.22.3`，否则 fnOS 上低于该版本的 `nodejs_v24` 会在安装后启动失败。

### 三、客户端运行时

- Web 与 Desktop 客户端由 React 18 升级到 React 19（指南 `v0.2.3-alpha.2/react-19-client-runtime`），
  客户端插件从浏览器模块表拿到 React 19，并按 React 19 类型编译。
- `ui-slots`、`ui-primitives`、`ui-dockkit` 改为带 `immediately: true` 的动态插件包
  （指南 `v0.2.3-alpha.2/client-packages-dynamic-plugins`），推荐使用 `<包名>/client` 子路径。
- 每个 Slot 组件新增必填 `useTheme` 标准 prop，并新增 `useMediaQuery`、`useMobile`、
  `useDocumentPortal`、`useDocumentViewport` 等响应式/文档标准 prop
  （指南 `theme-standard-prop`、`responsive-standard-props`）。
- 插件设置页机制改变：`@deepseek-ai/dsh-client-ui-settings-plugins` 被移除，插件配置页改由
  `@deepseek-ai/dsh-client-ui-plugin-manager` 的 `plugins.item`、`plugins.bundle.config`、
  `plugins.row.config` 三个 slot 承载；`settings.section` 条目由 `ui-settings` 统一列出。
- 通用设置部分内置行迁入分组 slot（`general-settings-group-slots`）；list slot 输出进入行根
  （`list-item-roots`）、hoc 层 children 进入 DOM 元素（`hoc-slot-children-outlet`）、
  Component Factory 输出包 DOM 元素（`factory-content-roots`），依赖直接子元素选择器的样式需要复核。
- `contextMenu.button` Factory 与 `conversation.hero.brand.mark` slot 不再接受 `className`，
  菜单按钮改为接受 `size`（`slot-class-name-props`）。

### 四、Host 侧契约

- `@deepseek-ai/dsh-session` 不再是插件：组合改为挂载 `@deepseek-ai/dsh-session-store`，
  会话数据迁移到 `@deepseek-ai/dsh-session-data`，由 `@deepseek-ai/dsh-session-data-persisted`
  提供 `ctx.sessionData` 服务（指南 `session-store-package`、`session-data-package`、
  `session-construction-data`、`session-data-service-binding`、`session-state-map`）。
- 工具执行器包改名为工具注册表：`@deepseek-ai/dsh-tool-executor-native/ptc` 改为
  `@deepseek-ai/dsh-tool-registry-native/ptc`，`ctx.tools` 以根注册表为送达目标
  （指南 `tool-registry-roots`）。
- `@earendil-works/pi-ai` 从 1.3/1.4 线升到 1.9.0；模型目录、请求默认值与错误码均有变化
  （指南 `pi-ai-model-catalog`、`pi-ai-request-defaults`、`pi-ai-1-9-model-catalog`、`invalid-tool-arguments-code`）。
- 客户端与访问策略读取模型目录改走 `models` Remote 命名空间（指南 `models-remote`）。
- `Chat 节点 renderer` 改由节点槽位提供 `usePresentation`，`PresentationInjected` 被删除
  （指南 `chat-node-presentation-hook`）。
- `ctx.emit()` 改为运行全部监听器并合并同步错误为 `AggregateError`
  （指南 `cordis-emit-error-isolation`）；`ctx.sessionPanelActivities` 等会话面板 API 重命名。
- 目录选择器改为只挂载 Host 后端、浏览器 surface 由常驻 Component Factory 注册
  （指南 `directory-picker-composition`），fnOS 插件的授权目录选择器需要按新契约复核。
- 工作区 `workspace-changes.timeoutMs` 默认值 30000 → 3000（指南 `workspace-changes-timeout`）；
  `@deepseek-ai/dsh-working-directory` 的当前工作目录提示改由 `dsh-working-directory-context` 插件提供。

### 五、对本仓库的影响判断

七个插件均直接依赖 DSH Host 或 Client 包，本轮需要：

1. 基线承载处（catalog 三段、`DSH_VERSION`、`DSH_MIN_NODE_VERSION`、七个插件的
   `engines.dsh` 与 `compatibility.json`）同步到 `0.3.0-rc.1`。
2. 依赖升级到 0.3.0-rc.1 后，以全量 typecheck、单测、构建暴露真实的接缝差异；
   代码只做适配性最小修改，不做功能扩展。
3. 移除对已删除包 `@deepseek-ai/dsh-client-ui-settings-plugins` 的类型引用与依赖声明。
4. 复核 fnOS 插件的授权目录选择器、会话日志导出、网关代理与主题跟随在新客户端契约下的行为。
5. 复核安装期 `attachment-local` 三锚点补丁与 fnOS 宿主首页内联脚本替换目标在新产物中仍各命中一次。

## 功能列表

| 编号 | 功能 | 优先级 |
| --- | --- | --- |
| FNOS-066-01 | 运行基线承载处同步到 DSH 0.3.0-rc.1（catalog 三段、安装回调常量、Node 下限、插件引擎与兼容声明） | P0 |
| FNOS-066-02 | 七个插件依赖升级并在新基线上完成 Host 侧接缝适配 | P0 |
| FNOS-066-03 | 七个插件完成客户端侧适配（React 19、动态客户端包、标准 props、插件配置页与 slot 变化） | P0 |
| FNOS-066-04 | 安装期字面量补丁与 fnOS 宿主替换目标在新产物上的复核 | P0 |
| FNOS-066-05 | 全量包级测试、typecheck、lint、构建与文档检查 | P0 |
| FNOS-066-06 | 应用与插件文案、版本与 changelog 同步；按仓库规范完成版本提交 | P1 |
| FNOS-066-07 | DSH Web / DSH Desktop / 真实 fnOS NAS 验收（等待用户通知后执行） | P1 |

## 验收条件

- FNOS-066-01-AC-01：`pnpm-workspace.yaml` 的默认 catalog、`catalogs.dsh`、`minimumReleaseAgeExclude`
  三段均无 `0.2.2-rc.5` 残留；`readDshBaselineFromCatalog()` 读到 `0.3.0-rc.1`。
- FNOS-066-01-AC-02：`apps/fn-deepseek-harness/cmd/install_callback` 的 `DSH_VERSION` 为
  `0.3.0-rc.1`、`DSH_MIN_NODE_VERSION` 为 `24.22.3`；构建校验与基线守卫用例通过。
- FNOS-066-01-AC-03：七个插件的 `engines.dsh` 与 `compatibility.json` 的 `dshPluginApi.version`
  均为 `0.3.0-rc.1`，`engines.node` / `compatibility.json` 的 Node 声明与上游 `engines.node` 一致。
- FNOS-066-02-AC-01：七个插件的 Host 侧代码在 0.3.0-rc.1 类型下 typecheck 通过；涉及
  Session、工具注册表、LLM/pi-ai、WebServer 的调用点均有对应迁移。
- FNOS-066-03-AC-01：七个插件的客户端代码在 React 19 与 0.3.0-rc.1 客户端类型下 typecheck 通过；
  slot 注册、标准 props、插件配置入口与样式选择器均按新契约工作。
- FNOS-066-04-AC-01：`attachment-local@0.3.0-rc.1` 产物中三处补丁锚点各命中恰好一次；
  fnOS 宿主首页替换目标在 0.3.0-rc.1 产物中各命中恰好一次。
- FNOS-066-05-AC-01：七个插件逐个 `pnpm --filter <包名> run check` 通过；仓库
  `pnpm run check -- --all` 退出码 0；文档站构建通过。
- FNOS-066-06-AC-01：九语言 `desc` 与六个插件 README 的基线字样无 `0.2.2-rc.5` 残留；
  `pnpm run version -- major` 生成版本提交与本地 tag，项目与全部插件同号。
- FNOS-066-07-AC-01：真实 fnOS NAS 通过应用中心安装/升级后服务启动、版本报告
  `0.3.0-rc.1`；DSH Web 与 DSH Desktop 双客户端完成插件加载与核心功能走查（等待用户通知）。

## 影响范围

| 区域 | 主要文件 |
| --- | --- |
| 基线承载 | `pnpm-workspace.yaml`、`apps/fn-deepseek-harness/cmd/install_callback`、七个 `plugins/*/package.json` 与 `plugins/*/compatibility.json` |
| 依赖与锁 | `pnpm-lock.yaml`、根 `package.json`、`packages/*/package.json` |
| 插件源码 | `plugins/*/src/**`、`plugins/*/tests/**`（仅接缝适配） |
| 共享包 | `packages/dsh-plugin-kit`、`packages/dsh-semi-ui`（如类型或运行时接缝受影响） |
| 应用与文档 | `apps/fn-deepseek-harness/i18n/*`、`apps/fn-deepseek-harness/manifest`、`docs/apps/fn-deepseek-harness.md`、插件 README 与文档页 |
| SDD | 本需求、`PLAN-FNOS-066`、`docs/tests/FNOS-066-dsh-030-rc1-adaptation.md`、三类索引与文档站侧栏 |

## 不做的事

- 不修改上游 `fork-pj/deepseek-harness` 检出代码，只作为契约与产物参考。
- 不在本需求中新增插件功能或改变用户可见行为；只做基线迁移所必需的接缝适配。
- 不在用户通知前执行真实 fnOS NAS 安装、DSH Web / DSH Desktop 人工走查与发布推送。

## 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 上游跨 5000 提交，隐藏契约变化多 | 插件编译或运行期缺符号 | 以全量 typecheck/单测/构建暴露，按指南逐条复核，必要时先补需求再改代码 |
| Node 门槛升到 24.22.3 | fnOS 旧 `nodejs_v24` 安装后无法启动 | 安装回调常量同步 + 基线守卫断言；真机验收时先读取 Node 版本 |
| React 19 与客户端 slot 标准 props 变化 | 客户端组件编译失败或运行时缺 hook | 按 `react-19-client-runtime`、`theme-standard-prop`、`responsive-standard-props` 指南迁移测试 props 与组件 |
| 插件配置页机制被移除 | 插件配置入口消失 | 改用 `ui-plugin-manager` 的 `plugins.row.config` / `plugins.detail.section`；删除 `ui-settings-plugins` 依赖 |
| 安装期 attachment-local 补丁锚点漂移 | 安装失败或附件耐久性回退 | 在 0.3.0-rc.1 产物上逐锚点计数，必要时更新补丁与校验 |
| 真实设备测试延后 | 本地通过不等于真机通过 | 本地测试与构建完成后如实登记「待用户通知」，不提前宣称验收完成 |
