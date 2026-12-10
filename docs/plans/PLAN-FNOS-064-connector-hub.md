---
id: PLAN-FNOS-064
title: PLAN-FNOS-064 技能、MCP 与专家团连接器实施计划
description: 新建 @tnnevol/dsh-connector 插件，以统一资源模型接入技能、MCP、专家与专家团市场及已安装管理，并把专家绑定到 DSH 子智能体运行时。
status: 实施中
owner: tnnevol
planDate: 2026-12-03
targetVersion: 8.4.0
lastVerified: 2026-12-03
---

# PLAN-FNOS-064 技能、MCP 与专家团连接器实施计划

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-064 |
| 计划日期 | 2026-12-03 |
| 对应需求 | [FNOS-064 技能、MCP 与专家团连接器](/requirements/FNOS-064-connector-hub) |
| 计划状态 | 实施中 |

## 计划目标

按 [FNOS-064](/requirements/FNOS-064-connector-hub) 实现一个新的独立插件 `@tnnevol/dsh-connector`，技术边界如下：

- 只新增 `plugins/dsh-connector-plugin`，不改 DSH 官方组合与既有插件。
- 插件入口注册在 `sidebar.panellist`（工作区上方的全局面板图标行），同时注册同名 `main` 面板。
- 四类资源统一走 `ConnectorHub` 门面；来源适配器与按 kind 唯一的安装器分离。
- 本轮交付 P0 与核心 P1：技能、MCP、专家、专家团的搜索/安装/卸载/已安装读取，专家按成员运行时绑定；OAuth 授权、团队协作增强等按需求后续阶段推进。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 入口 | 无连接器页面 | `sidebar.panellist` 图标 + `main` 面板（id `dsh-connector`） | 仅新增槽位条目，不遮蔽既有插件 |
| 资源模型 | 技能/MCP/专家各自散落 | `ResourceRef`/`ResourceCard`/`ResourceDetail`/`InstallPlan`/`InstalledArtifact` 统一字段 | 新数据，无旧值迁移 |
| 来源 | 无统一市场 | `MarketSourceAdapter` + 声明式 `source.json`；内置 SkillHub、MCP Registry、专家包读取器 | 来源失败只影响自身 |
| 安装 | 手工下载/配置 | 按 kind 唯一的 `ResourceInstaller`，临时目录校验后原子落地 | 安装索引新增，不接管既有资源 |
| 专家 | 只有临时子智能体 | 专家包落到连接器数据区，按 `subagent/start` 在首轮前绑定人格与技能 | 不影响未绑定子智能体 |
| 已安装 | 分散在目录、设置与注册表 | 统一已安装视图：来源、版本、哈希、目标、可更新状态 | 旧安装只读展示，不静默接管 |

```mermaid
flowchart LR
  U[用户] --> P[连接器页面 / main 面板]
  T[模型工具] --> H[ConnectorHub 门面]
  P --> H
  H --> S1[SkillHub 适配器]
  H --> S2[官方 MCP Registry 适配器]
  H --> S3[专家包读取器]
  H --> S4[source.json 通用适配器]
  H --> S5[第三方插件适配器]
  S1 --> C[本地缓存与已安装索引]
  S2 --> C
  S3 --> C
  S4 --> C
  S5 --> C
  C --> I[技能目录 / MCP 管理器 / 专家数据区]
  H --> R[ResourceInstaller 按 kind 安装/移除]
  R --> I
  Note over H,R: 变更点：市场页面与工具不再直连来源，统一经门面与安装器
```

## 影响范围分析

| 需求功能 | 代码模块 | 配置/数据 | 测试 | 文档 | 目标环境 |
| --- | --- | --- | --- | --- | --- |
| FNOS-064-01/02 | `src/client/*`、`src/host/routes.ts` | 无 | 客户端注册与路由测试 | `docs/plugins/dsh-connector.md` | Web、Desktop |
| FNOS-064-03/04 | `src/host/installers/skill.ts`、`src/host/sources/skillhub.ts` | `~/.dsh/connector/state.json`、技能根目录 | 安装/卸载/哈希校验单测 | 插件页 | Web、Desktop |
| FNOS-064-05/06 | `src/host/sources/mcp-registry.ts`、`src/host/installers/mcp.ts` | `mcpManager` 注册项、DSH 凭据服务 | 注册/移除/状态单测 | 插件页 | Web、Desktop |
| FNOS-064-07/08 | `src/host/readers/*`、`src/host/installers/expert.ts`、`src/host/binding.ts` | `~/.dsh/connector/experts/`、`teams/` | 包格式夹具、绑定测试 | 插件页 | Web、Desktop |
| FNOS-064-09/10 | `src/host/tools.ts`、`src/host/routes.ts` | 无 | 工具 schema 与路由测试 | 插件页 | Web、Desktop |
| FNOS-064-13 | `src/host/sources/declarative.ts` | `source.json` | 声明式源测试 | 插件页 | Web、Desktop |

## 架构与数据流

```mermaid
sequenceDiagram
  participant C as 连接器页面
  participant H as ConnectorHub
  participant A as 来源适配器
  participant I as ResourceInstaller
  participant L as 本地存储
  C->>H: search(kind, query, filters)
  H->>A: 并行搜索已启用来源
  A-->>H: 统一 ResourceCard
  H-->>C: 合并结果 + 已安装状态
  C->>H: install(ref, targets)
  H->>A: download(ref, version)
  A-->>H: 文件与哈希
  H->>I: plan + apply
  I->>L: 临时目录校验后原子写入
  I-->>H: InstalledArtifact
  H-->>C: 安装结果
  Note over H,I: 变更点：安装动作由 kind 安装器统一执行，适配器不得直接写用户目录
```

专家绑定时序：

```mermaid
sequenceDiagram
  participant P as 连接器插件
  participant S as 子智能体运行时
  participant M as 团队成员
  P->>S: 监听 subagent/start（初始 prompt 尚未入队）
  S-->>P: child id 与成员名称
  P->>M: agent.ctx.systemPrompt.section（专家人格）
  P->>M: agent.ctx.skills.registerProvider（专家技能）
  S->>M: 初始 prompt 入队并开始首轮
  Note over P,M: 绑定失败只记录诊断，不阻止子智能体启动
```

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-064-T01-01 | FNOS-064-01 / AC-01 | 新建插件骨架：`package.json`、`cordis.patch.yml`、`tsdown.config.ts`、locale、图标、Host/Client 入口 | 无 | `pnpm run build -- --plugin connector`、本地 profile 加载 |
| PLAN-FNOS-064-T01-02 | FNOS-064-01 / AC-01 | 注册 `sidebar.panellist` + `main` 面板，建立连接器页面壳 | T01-01 | 本地 DSH Web 目视入口与页面 |
| PLAN-FNOS-064-T02-01 | FNOS-064-02/13 / AC-02、AC-18 | 统一对象模型、`ConnectorHub`、来源注册表、内存缓存与降级 | T01-01 | 类型检查 + 门面单测 |
| PLAN-FNOS-064-T02-02 | FNOS-064-13 / AC-18 | 声明式 `source.json` 通用 JSON 适配器（JSONPath 子集） | T02-01 | 夹具源全流程测试 |
| PLAN-FNOS-064-T03-01 | FNOS-064-03 / AC-02、AC-03 | SkillHub 搜索/详情/下载适配器 | T02-01 | 真实接口冒烟 + 映射单测 |
| PLAN-FNOS-064-T03-02 | FNOS-064-05 / AC-06 | 官方 MCP Registry 搜索/详情适配器 | T02-01 | 映射单测 + 真实接口冒烟 |
| PLAN-FNOS-064-T03-03 | FNOS-064-07 / AC-10、AC-17 | 单文件 Markdown、Octop 目录、WorkBuddy 包、团队 manifest 四类读取器 | T02-01 | 四种格式夹具 + 拒绝用例 |
| PLAN-FNOS-064-T04-01 | FNOS-064-03/04 / AC-03～05 | 技能安装器：多目标写入、哈希校验、用户修改检测、卸载 | T03-01 | 临时目录单测 + 本地 Web 安装 |
| PLAN-FNOS-064-T04-02 | FNOS-064-05 / AC-06、AC-15 | MCP 安装器：`mcpManager.register`、持久化、卸载与重载 | T03-02 | 路由单测 + 新会话工具检查 |
| PLAN-FNOS-064-T04-03 | FNOS-064-07/08 / AC-10～12 | 专家/团队安装器与数据区扫描 | T03-03 | 包安装与已安装视图测试 |
| PLAN-FNOS-064-T05-01 | FNOS-064-08 / AC-11、AC-12 | `subagent/start` 绑定专家人格与技能；`agent/created` 绑定协调者 | T04-03 | 绑定单测 + 子会话技能目录 |
| PLAN-FNOS-064-T05-02 | FNOS-064-09 / AC-13 | 专家派工工具：按团队/专家启动子智能体 | T05-01 | 工具调用与 `list_agents` |
| PLAN-FNOS-064-T06-01 | FNOS-064-01/02 / AC-01、AC-20 | 管理页三标签、市场/已安装切换、搜索、卡片、详情、来源管理 | T02-02、T04-01 | 本地 Web 目视 + 交互 |
| PLAN-FNOS-064-T06-02 | FNOS-064-10 / AC-14 | 模型工具：搜索、安装、卸载、已安装、派工 | T06-01 | 对话验证 + 越界目标用例 |
| PLAN-FNOS-064-T07-01 | 全部 / AC-01～20 | 包级测试、文档、插件市场登记、版本与本地 Web 验证 | T06-02 | `pnpm run check -- --plugins`、文档构建、DSH Web |

## 交互和行为设计

- 入口：侧栏全局面板图标行（`sidebar.panellist`）新增「连接器」图标，点击切换 `main` 面板；关闭后回到会话。
- 页面结构：顶部为「技能 / MCP / 专家团」三个标签；专家团标签内二级切换「专家 / 专家团」；每个标签都有「市场 / 已安装」两个视图。
- 市场视图：搜索框、来源筛选、分类筛选、卡片列表；卡片显示名称、摘要、作者、版本、许可、安全标记与安装状态。
- 已安装视图：显示来源、版本、哈希、目标、安装时间和可更新状态；用户修改过的资源标「本地已修改」，更新/卸载前弹确认。
- 失败处理：单个来源失败只显示该来源不可用与缓存提示，不清空其他来源与已安装列表；安装失败清理临时目录并保留旧版本。

## 数据、权限和错误处理

- 数据目录：`$DSH_HOME/connector/`，`state.json` 保存来源、安装索引、专家/团队与绑定；写入采用临时文件 + rename。
- 技能只写用户全局技能根（默认 `~/.dsh/skills`、`~/.agents/skills`），拒绝项目目录、插件目录与任意路径。
- MCP 注册名唯一；凭据只存 DSH 凭据服务，接口只返回「已配置/未配置」。
- 专家绑定只影响提示词与技能目录，不改变工具、权限、审批与文件边界；绑定失败记录诊断，不阻止子智能体启动。
- 所有下载校验大小上限与路径穿越，压缩包拒绝绝对路径与 `..`。

## 依赖、风险和决策

| 风险/决策 | 说明 | 备用方案 |
| --- | --- | --- |
| SkillHub API 无稳定契约 | 公开接口字段可能变化 | 适配器隔离字段映射，失败回退缓存 |
| MCP Registry v0 | 字段可能升级，部分条目不可运行 | 只收 stdio(npx/uvx) 与 streamable-http；不可运行条目明确丢弃 |
| 专家包格式差异 | 四类读取器不能覆盖所有生态 | 不支持格式明确报错，不猜测成员 |
| 子智能体绑定时序 | 必须在首轮 prompt 入队前完成 | 监听 `subagent/start`；晚注入仍可降级使用全局技能 |
| 动态 preset | 无受支持运行时 API | 专家不做 preset，只做运行时人格/技能绑定 |

## 测试、打包、发布和回滚

- 包级：`pnpm --filter @tnnevol/dsh-connector typecheck`、`pnpm --filter @tnnevol/dsh-connector test`、`pnpm run build -- --plugin connector`。
- 本地 DSH Web：按项目规范 `pnpm run start -- --web --plugin connector`，`DSH_HOME` 为仓库根 `.dsh`，使用启动日志中带 token 的完整地址。
- 文档：`pnpm --dir docs run build`；插件页与计划索引同步。
- 发布：按版本规范由 `pnpm run version` 统一推进；新增插件登记 `docs/public/plugins/market/plugins.txt`。
- 回滚：停用插件即卸载 Host/Client 注册；已安装技能、专家数据保留，MCP 注册项随插件生命周期移除；不删除用户目录中的数据。

## 参考资料

- [FNOS-064 需求](/requirements/FNOS-064-connector-hub)
- [DSH 插件开发规范](/development/plugin-development)
- [插件 UI 规范](/charter/plugin-ui-standards)
- SkillHub API：`https://api.skillhub.cn/api/skills`、`https://api.skillhub.cn/api/v1/download`
- 官方 MCP Registry：`https://registry.modelcontextprotocol.io/v0/servers`

## 完成状态

| 任务 | 状态 |
| --- | --- |
| T01～T06 实施任务 | 进行中 |
| T07 验证与发布 | 待开始 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-03 | 建立实施计划：确定插件骨架、统一对象模型、来源适配器、安装器、专家绑定、管理页与模型工具的九组任务；入口采用 `sidebar.panellist` + `main`。 |
