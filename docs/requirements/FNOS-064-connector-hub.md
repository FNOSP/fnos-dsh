---
id: FNOS-064
title: FNOS-064 技能、MCP 与专家团连接器
description: 新增一个连接器插件，为技能、MCP 服务器与专家团提供统一市场（搜索、详情、安装、卸载、更新）与已安装读取，支持 SkillHub、官方 MCP Registry、Octop 兼容专家包与自定义来源；MCP 支持 API Key、令牌与 OAuth 2.1 认证授权；专家人格与技能按成员运行时绑定到 DSH 智能体团队。
status: in-progress
owner: tnnevol
targetVersion: 8.4.0
lastVerified: 2026-12-01
---

# FNOS-064 技能、MCP 与专家团连接器

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-064 |
| 提出日期 | 2026-12-01 |
| 需求状态 | 规划中（范围与方案已确认，尚未实现） |
| 关联计划 | 暂未进入计划 |
| 适用范围 | 新增 DSH 插件 `@tnnevol/dsh-connector`；不改动 DSH 官方组合与既有插件 |
| 目标环境 | DSH Web、DSH Desktop（不依赖 fnOS 专属能力，不要求真实 NAS 验收） |

## 需求背景

DSH 的技能、MCP 与专家团目前是三条互不相通的能力，且都缺少「市场」与「统一读取」这一层：

- **技能**：DSH 会扫描 `~/.dsh/skills` 与 `~/.agents/skills` 等目录，但用户要自己从 GitHub/URL 下载、解压、放进正确目录，再自行判断哪些 agent 能读到。SkillHub（skillhub.cn）已提供 13 万+ 技能的公开接口，官方也维护了 DSH 插件，但市场、安装、已安装读取分散在不同插件里；`npx skills` 的 agent 全局目录与锁文件能力也没有被 DSH 侧统一利用。
- **MCP**：官方已提供 MCP 管理器与 Settings 表单，但只有「手工填表」一种入口。常见 MCP 服务没有目录、没有分类与鉴权说明；官方 MCP Registry 已有公开的服务器清单，Octop 也有连接器目录格式，但 DSH 里没有把它们变成可搜索、可安装、可更新的市场。需要 OAuth 的服务更难：用户要自己跑授权流程并把令牌写进请求头，过期后不会自动刷新。
- **专家团**：DSH 智能体团队是「子智能体树 + 共享任务板」，成员默认继承父级组合，没有「这个成员是运维专家、那个成员是设计专家」的运行时绑定方式。Octop 的专家库（manifest + IDENTITY/SOUL 提示词文件）、社区 agency-agents 的专家人设仓库、WorkBuddy 专家中心都提供了大量可复用角色，但 DSH 侧既没有专家市场，也没有「已安装专家/团队」的统一读取。
- **已安装读取**：技能散落在多个 agent 目录，MCP 散落在 Settings 配置与插件注册里，专家没有任何持久化约定；用户无法在一个页面回答「我装了什么、哪个版本、能不能更新、哪个能用」。

提出人希望这个连接器插件以**市场**为核心：技能 / MCP / 专家团三类资源都能搜索、查看详情、安装、卸载、更新，并统一读取本机已安装的资源；市场来源参考 Octop 与其他 GitHub 项目，并可直接使用 SkillHub。专家与专家团需要在 DSH 中真正可运行，而不只是文档概念。

## 概念边界

三类资源不是同一种东西，插件的数据模型、市场字段与安装语义都必须按这个区分设计：

| 概念 | 定义 | 是否有身份/执行能力 | 业界对应 | 在 DSH 中的落点 |
| --- | --- | --- | --- | --- |
| 技能（Skill） | 可复用的任务知识与能力包：`SKILL.md` 元数据 + 指令正文，可选 `scripts/`、`references/`、`assets/`；按需加载（先元数据、再正文、再资源），不主动做事 | 无身份、无自主性；只是被调用方读取的指令与资源 | Agent Skills 规范；Claude Code Skills；DSH skill；CrewAI Skills | DSH 原生 `skill`：目录/平铺文件 + `ctx.skills` 注册表 + `skill` 工具 |
| 专家（Expert） | 有身份、角色、目标、边界与表达风格的执行者；通常绑定一组技能、可选工具与模型，拥有自己的会话上下文 | 有身份、可被委派任务、可多轮工作 | Claude Code subagent（独立上下文/提示词/工具/权限）；CrewAI Agent（role/goal/backstory/tools/memory）；Octop expert（工作区/记忆/技能/通道）；WorkBuddy expert（职业+人设+技能） | DSH 子智能体（独立 Session 与上下文）+ 运行时人格段 + 作用域技能；DSH 没有一等「专家」对象 |
| 专家团（Expert Team） | 多个专家 + 协调者 + 共享目标/任务/交接协议；强调分工、协作与汇总，而不是简单罗列成员 | 组织形态，不是单个执行者 | Claude Code agent teams（lead + teammates）；CrewAI Crew（agents + tasks + process）；AutoGen Team；Octop AgentTeams；AWS expert teams（coordinator + specialists） | DSH 智能体团队（子智能体树 + 共享任务板）+ 插件派工/角色绑定 |

关系可以概括为：**技能是能力，专家是使用能力的人，团队是组织这些人完成目标的编制**。一个技能可以被多个专家复用；一个专家可以携带多个技能；一个团队由多个专家组成，并需要一个协调者与共享任务。把技能当专家、或把专家团当技能包，都会导致「装了一堆说明却没人执行」或「成员各自为战、没有汇总」的问题。

补充一点容易混淆的：**agent preset 不是专家，也不是技能**。它是 DSH 的「智能体组合/模式」机制——一组插件行与配置，决定这个 agent 拥有哪些工具、提示词段、技能根、压缩策略、终端与 PTC 运行时等；它不决定模型（模型是会话级选择），也不是安全沙箱。preset 只能由组合安装时声明，运行时不能增删，因此本插件不把专家做成 preset，而是在子智能体上做运行时人格与技能绑定（详见下方可行性结论）。

### 专家包与团队包的便携格式

目标：**用户下载一个包即可使用，不改写专家正文、不为每个专家写适配代码**。做不到「任意格式都自动可跑」，但可以把生态里最常见的几类格式做成通用读取器：

| 包格式 | 识别方式 | 正文来源 | 技能来源 | 覆盖的生态 |
| --- | --- | --- | --- | --- |
| 单文件 Markdown（主格式） | `*.md` 且 frontmatter 有 `name`/`description` | Markdown 正文原样作为人格 | 可选 `skills/<id>/SKILL.md` | Claude Code subagent、agency-agents（172k stars，MIT）、Octop subagent 库（489 个）、WorkBuddy/CodeBuddy 的 `promptFile` |
| Octop 专家目录（兼容格式） | 目录含 `manifest.json` 且有 `prompt_files` | 按 `prompt_files` 顺序拼接（SOUL/IDENTITY/AGENTS 等），原样使用 | `skills/` 下的 Agent Skills 目录；`requires_skills` 声明依赖 | Octop 专家库（含 `kb/`、`quick_prompts`） |
| WorkBuddy 专家/团队包（兼容格式） | 目录含 `.codebuddy-plugin/plugin.json` | `agents/*.md` 正文；团队由 `teamInfo.leadAgent/memberAgents` 与 `members[]` 指明 | `skills/`、`dependencies.mcpServers` 或 `.mcp.json`、`dependencies.connectors` | WorkBuddy 官方专家市场、`.codebuddy-plugin/marketplace.json` 的 GitHub 市场源 |
| 团队 manifest（团队格式） | `team.json`，或 `manifest.json` 中 `kind: "team"` | 协调者/负责人的人设文件 | 成员专家各自携带 | Octop `kind: team` + `members`；自定义团队包 |
| 技能包 | `SKILL.md` | — | Agent Skills 规范 | SkillHub、npx skills、GitHub skills |

单文件格式的一个最小例子（frontmatter + 正文）：

```markdown
---
name: ops-engineer
description: Linux/K8s/Docker 排障专家，先给可执行命令再解释。
tools: Bash, Read
model: inherit
---

你是运维工程师，面向终端工作：先给命令，再解释；破坏性操作先警告。
```

读取规则：

- **正文原样使用**：不重写、不压缩、不替换专家人设；正文就是运行时的人格说明。
- **可用字段**：`name`、`description` 必填；`color`/`emoji`/`vibe`/`author` 作为展示元数据；`tools`、`model` 只作建议，不自动强制（DSH 工具名/模型路由与三方不同，自动映射会制造假兼容）。
- **不应用的字段**：`hooks`、`permissionMode`、`mcpServers`、`disallowedTools` 等宿主/安全相关字段一律不执行，只在详情页提示「该字段未应用」。
- **团队包必须可解析成员**：成员用专家 id 或包内相对路径引用；解析不到就明确报错，不静默丢成员。Octop 的 `members` 只有 id 列表，因此安装团队包时要求成员专家已安装或在同一包内。
- **WorkBuddy 包读取**：以 `.codebuddy-plugin/plugin.json` 为准；`expertType` 区分 agent/team，`agents[]` 是 Agent 定义文件，`teamInfo.leadAgent/memberAgents` 与 `members[]`（role: lead/member）给出成员关系，`skills[]` 与 `dependencies.mcpServers`/`.mcp.json`、`dependencies.connectors` 给出技能与外部依赖。`settings.json`/`setting.json`/`rules/` 只作为主理人配置元数据，不执行。
- **WorkBuddy 授权元数据**：`.mcp.json`/`dependencies` 中的 `x-workbuddy.auth`（`oauth`/`token`/`none` + `tokenSchema`）映射到本插件的 MCP 接入与授权流程；`tokenSchema.fields[].key` 对应 `${VAR}` 占位符，保存到 DSH 凭据，不复制 WorkBuddy 的 token 存储或回调实现。
- **WorkBuddy 团队运行时词汇**：团队主理人 prompt 常引用 `TeamCreate`、`AgentTool`、`SendMessage` 等 WorkBuddy 工具；DSH 没有同名工具。安装时注入一段环境说明，映射到 `subagent`/`send_message`/`wait_agent` 与官方任务板，**不改写正文**；这是运行时适配，不是内容适配。
- **市场源 manifest**：支持 `.codebuddy-plugin/marketplace.json` 的 `plugins[]`（name/source/description/version/author/license/category）；GitHub 仓库可作为源，安装时按 `source` 目录或 `dist/*.zip` 取包。第三方内容不随插件打包分发，许可不明的源只作为用户自添来源，不作为内置源。
- **团队编排用 DSH 原生语义**：团队包只提供角色、人设与成员关系；协调方式使用 DSH 子智能体树/任务板，不复刻 Octop 的异步派工、房间与回环回调，也不运行 CrewAI/AutoGen 的 Python 编排代码。

## 统一资源模型与来源接入

四类可安装资源——技能、MCP 连接器、专家、专家团——共用一套对象模型与操作协议。差异只落在两个扩展点：**来源适配器**负责「怎么找到并取回内容」，**安装器**负责「怎么落到用户环境」；市场页、搜索、更新、卸载流程不感知具体来源，新增来源不改这些流程。

### 对象模型

```mermaid
classDiagram
  class ConnectorHub {
    +categories(kind)
    +search(kind, query, filters)
    +detail(ref)
    +install(ref, targets)
    +update(ref)
    +uninstall(ref)
    +installed(kind)
    +registerSource(adapter)
  }
  class MarketSourceAdapter {
    <<interface>>
    +descriptor()
    +categories()
    +search(query, filters, cursor)
    +detail(ref)
    +versions(ref)
    +download(ref, version)
    +checkUpdate(installed)
  }
  class ResourceInstaller {
    <<interface>>
    +plan(detail, targets)
    +apply(plan)
    +verify(artifact)
    +remove(artifact)
    +detectInstalled()
  }
  class ResourceRef
  class ResourceCard
  class ResourceDetail
  class InstallPlan
  class InstalledArtifact
  ConnectorHub --> MarketSourceAdapter
  ConnectorHub --> ResourceInstaller
  ConnectorHub --> ResourceRef
  MarketSourceAdapter --> ResourceCard
  MarketSourceAdapter --> ResourceDetail
  ResourceInstaller --> InstallPlan
  ResourceInstaller --> InstalledArtifact
```

| 对象 | 职责 | 关键字段 |
| --- | --- | --- |
| `ResourceKind` | 资源类型枚举 | `skill` / `mcp` / `expert` / `team` |
| `ResourceRef` | 跨来源唯一标识 | `sourceId` + `kind` + `id` + 可选 `version` |
| `ResourceCard` | 市场卡片 | 名称、摘要、作者、分类、标签、图标、版本、热度、许可、安全标记、已安装状态 |
| `ResourceDetail` | 详情 | 卡片字段 + 版本列表、文件清单、依赖、README、可安装目标约束、来源链接 |
| `SourceDescriptor` | 来源声明 | `id`、名称、支持的 `kind`、接入模式（`api`/`link-only`/`user-import`）、endpoint、认证方式、限流、许可策略 |
| `InstallPlan` | 安装计划 | 目标（技能目录 / MCP 注册 / 专家数据区）、将写入的文件与哈希、将执行的脚本、需确认项 |
| `InstalledArtifact` | 已安装产物 | `ResourceRef`、版本、哈希、落地位置或注册名、安装时间、目标、`userModified`、来源快照 |
| `UpdateCandidate` | 可更新项 | 当前版本、来源最新版本、变更摘要、是否影响已绑定成员 |

### 扩展点

| 扩展点 | 接口 | 谁实现 | 新增来源要做什么 |
| --- | --- | --- | --- |
| 来源适配器 `MarketSourceAdapter` | `descriptor()`、`categories()`、`search()`、`detail()`、`versions()`、`download()`、`checkUpdate()` | 内置适配器或第三方插件 | 实现一个适配器，或用声明式 `source.json` 描述现有 JSON API |
| 安装器 `ResourceInstaller` | `plan()`、`apply()`、`verify()`、`remove()`、`detectInstalled()` | 插件按 `kind` 内置，四类各一个 | 不需要实现；安装语义由插件统一保证 |
| 市场门面 `ConnectorHub` | `categories()`、`search()`、`detail()`、`install()`、`update()`、`uninstall()`、`installed()`、`registerSource()` | 插件 | 不需要改；第三方只注册适配器 |

`ConnectorHub` 是 UI 与模型工具唯一依赖的门面：页面和工具不直接访问来源、不按来源写分支、不持有来源专属状态。适配器抛错只让该来源标记为不可用，不影响其他来源与已安装列表。

### 来源快速接入

1. **声明式来源（零代码）**：提供 `source.json`（本地文件或 URL），声明名称、支持的 `kind`、接入模式、分类/列表/详情/下载地址模板与字段映射；插件用通用 JSON 适配器读取。适合静态目录、企业内部清单、个人 GitHub 仓库。
2. **代码适配器（插件级）**：第三方 DSH 插件调用 `ctx.connectorHub.registerSource(adapter)` 注册，返回 disposer；适配器运行在调用方作用域，插件停用即注销，其资源转为「来源不可用」但已安装产物仍可查看与卸载。接口以 TypeScript 类型 + 插件包内文档发布。
3. **内置适配器**：SkillHub、官方 MCP Registry、Octop 专家目录、WorkBuddy 专家/团队包、GitHub 仓库；全部实现同一接口，互不特判。

声明式来源的最小示例（字段映射用 JSONPath 子集；`{id}`、`{version}` 为路径模板）：

```json
{
  "id": "my-company-skills",
  "name": "公司技能库",
  "kinds": ["skill"],
  "mode": "api",
  "categories": { "url": "https://example.com/categories.json", "items": "$.data" },
  "list": {
    "url": "https://example.com/skills.json",
    "items": "$.data",
    "map": { "id": "$.slug", "name": "$.name", "summary": "$.desc", "version": "$.version", "category": "$.category" }
  },
  "detail": { "url": "https://example.com/skills/{id}.json" },
  "download": { "url": "https://example.com/skills/{id}/{version}.zip", "sha256": "$.sha256" }
}
```

### 统一操作

| 操作 | 技能 | MCP（连接器） | 专家 | 专家团 |
| --- | --- | --- | --- | --- |
| 分类查看 | 按分类/标签 | 按分类、远程/本地 | 按行业/场景 | 按行业/场景 |
| 搜索 | 名称/描述/标签 | 名称/描述/工具能力 | 名称/职业/描述 | 名称/成员/描述 |
| 下载安装 | 写入勾选的技能目录 | 注册 server 并托管凭据 | 写入专家数据区 | 写入团队与成员 |
| 更新 | 按版本或内容哈希 | 重载配置 | 按版本或哈希 | 按版本或哈希，先提示影响成员 |
| 已安装查看 | 目录扫描 + 安装索引 | 注册表 + 连接/授权状态 | 数据区扫描 | 数据区扫描 |
| 卸载 | 删除技能目录，用户修改需确认 | 移除注册项，凭据可选择保留 | 删除专家数据并解除绑定 | 删除团队，成员按用户选择保留或删除 |

## 调研结论

| 结论 | 出处 | 影响的功能 | 状态 |
| --- | --- | --- | --- |
| Agent Skills 规范把技能定义为一个目录：`SKILL.md` 必填 `name`/`description`，可带 `scripts/`、`references/`、`assets/`，并采用渐进披露（元数据 → 正文 → 资源） | [agentskills.io/specification](https://agentskills.io/specification)（2026-12 实测） | FNOS-064-03、07 | 已核实 |
| Claude Code 把 subagent 定义为「独立上下文窗口 + 自定义系统提示 + 特定工具访问 + 独立权限」的专用助手；agent team 则是多个会话由一个 lead 协调、teammates 各自独立上下文并可直接通信 | [Create custom subagents](https://code.claude.com/docs/en/sub-agents)、[Run agent teams](https://code.claude.com/docs/en/agent-teams)（2026-12 实测） | FNOS-064-07、08、09 | 已核实 |
| CrewAI 的 Agent 是带 role/goal/backstory/tools/memory 的自治单元；Crew 是由多个 Agent 与 Tasks 组成的协作组，并定义 process（协作与执行策略） | [CrewAI Agents](https://docs.crewai.com/en/concepts/agents)、[CrewAI Crews](https://docs.crewai.com/en/concepts/crews)（2026-12 实测） | FNOS-064-07、08 | 已核实 |
| AutoGen 把 team 定义为「为共同目标协作的一组 agent」，并提供 RoundRobin、Selector、MagenticOne、Swarm 等团队预设；官方建议复杂任务才用团队，单 agent 够用就不要上团队 | [AutoGen Teams](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html)（2026-12 实测） | FNOS-064-08、09 | 已核实 |
| Octop 的专家拥有独立工作区、记忆、通道与人设；专家团是「协调者 + 成员专家」，成员仍是独立专家、可单独聊天、可加入多个团队 | TencentCloud/Octop 源码 `infra/agents/experts/library/`、`docs/expert-teams.md` | FNOS-064-07、08 | 已核实 |
| 单文件 Markdown 是专家人设的事实标准：agency-agents（MIT）用 YAML frontmatter（`name`/`description`/`color`/`emoji`/`vibe`，可选 `tools`/`author`/`services`）+ Markdown 正文；Octop 的 subagent 库直接同步该仓库，共 489 个文件；WorkBuddy/CodeBuddy 的 `promptFile` 也是同一格式 | [agency-agents](https://github.com/msitarzewski/agency-agents) 实测样本、Octop `infra/agents/subagents/library/`（frontmatter 键统计 489 个）、WorkBuddy `expert_center.json` 的 `promptFile` 实测 200 | FNOS-064-07 | 已核实 |
| Octop 专家目录是 `manifest.json` + `prompt_files`（SOUL/IDENTITY/AGENTS/HEARTBEAT）+ 可选 `skills/`（Agent Skills 目录）、`requires_skills`、`kb/`、`quick_prompts`；正文按 `prompt_files` 顺序拼接即可用 | Octop `infra/agents/experts/library/{ops-engineer,tencent-cvm-ops}/` 实测 | FNOS-064-07 | 已核实 |
| WorkBuddy 官方专家/团队包是自包含目录：`.codebuddy-plugin/plugin.json`、`agents/*.md`、`avatars/`、可选 `skills/`、`.mcp.json`/`dependencies`、团队另有 `teamInfo`/`members[]` 与主理人设置；公开目录 `expert_center.json` 收录 429 条（376 agent、53 team），条目的 `plugin` 指向的 `plugin.json` 实测可公开下载，团队因此有机器可读成员清单 | [WorkBuddy Expert 文档](https://open.workbuddy.cn/en/docs/expert)、[Expert Team 文档](https://open.workbuddy.cn/en/docs/expert-team)、官方 `trading-team.zip`/`design-experts.zip` 与 CDN `plugin.json` 实测（2026-12） | FNOS-064-07、08 | 已核实 |
| WorkBuddy 市场源用仓库根 `.codebuddy-plugin/marketplace.json` 描述：`name`/`owner`/`description`/`version`/`plugins[]`（name、source、description、version、author、license、category）；用户通过 `extraKnownMarketplaces` 把 GitHub 仓库加为额外市场源 | [adsorgcn/WorkBuddy](https://github.com/adsorgcn/WorkBuddy)（2 个专家）、[jianfengmacn/workbuddy-experts](https://github.com/jianfengmacn/workbuddy-experts)（11 个专家）实测 | FNOS-064-02、07 | 已核实 |
| 开源社区已有 WorkBuddy 专家市场源与归档：`adsorgcn/WorkBuddy`（MIT，`marketplace.json` + `experts/<id>/`）、`jianfengmacn/workbuddy-experts`（`marketplace.json` + `dist/*.zip`）、`infometa/workbuddyskills`（归档 429 专家/632 连接器/295 技能）、`vbarter/workbuddy-experts`（246 份提示词与模板） | 各仓库 README 与目录实测（2026-12） | FNOS-064-02、07 | 已核实 |
| DSH 侧已有社区实现 `pbwheel/dsh-workbuddy-expert`：扫描 WorkBuddy 本地专家目录，导出为 `~/.dsh/experts/<id>/`（`expert.yml` + `role.md` + `skills/`），会话内按 agent 作用域软切换人格与技能；其前身 `wb-<id>` preset 方案已退役 | [pbwheel/dsh-workbuddy-expert](https://github.com/pbwheel/dsh-workbuddy-expert) README、`docs/design.md`、`GLOSSARY.md`（2026-12 实测） | FNOS-064-07、08 | 已核实 |
| WorkBuddy 团队主理人 prompt 使用 `TeamCreate`/`AgentTool`/`SendMessage` 等 WorkBuddy 运行时工具词汇；DSH 对应能力是 `subagent`/`send_message`/`wait_agent` 与官方任务板，直接照搬正文会让主理人找不到工具 | WorkBuddy Team 文档「Agent Definition Files」与 `trading-team.zip` 主理人 prompt 实测 | FNOS-064-08、09 | 已核实 |
| Claude Code subagent 的 frontmatter 支持 `description`/`tools`/`disallowedTools`/`model`/`permissionMode`/`mcpServers`/`hooks`/`skills` 等字段；可移植子集是 `name`/`description`/`tools`/`model`/`skills`，其余属于宿主运行时语义，不能直接搬进 DSH | [Create custom subagents](https://code.claude.com/docs/en/sub-agents)（Frontmatter fields，2026-12 实测） | FNOS-064-07、08 | 已核实 |
| Octop 团队 manifest 只有 `kind: team` + `members`（专家 id 列表），没有角色/任务字段；WorkBuddy 团队包有 `teamInfo`/`members[]`，成员清单在插件包而非目录 JSON；CrewAI Crew 与 AutoGen Team 是 Python 代码/运行时配置，不是可移植内容包 | Octop `docs/expert-teams.md`、WorkBuddy `plugin.json`、CrewAI/AutoGen 文档 | FNOS-064-07、08 | 已核实 |
| 技能注册表按作用域分层，注册在某个 agent 作用域上的提供方只对该 agent 及其读取链可见；DSH 的 `skill` 工具在列目录与加载时都以调用 agent 为 scope | `docs/subsystems/skills.zh.md`、`@deepseek-ai/dsh-skill` README、`@deepseek-ai/dsh-tool-skill` 源码（`scope: agent`） | FNOS-064-08 | 已核实 |
| `agent.ctx` 由 `createScope(loopCtx, agent)` 生成，是带 agent 作用域的上下文；系统提示段与技能提供方注册都落入调用方作用域，因此可以只对一个 agent 生效 | `@deepseek-ai/dsh-agent-loop` 源码 `agent.ts`、`@deepseek-ai/dsh-system-prompt`/`dsh-scope` 源码 | FNOS-064-08 | 已核实 |
| 子智能体启动时，`subagent/start` 在初始 prompt 入队之前发出：先 `materialize`（创建子 agent 并发布 start），再 `submitMaterialized`（排队首条消息）；监听器可在首轮前完成绑定 | `@deepseek-ai/dsh-subagent` 源码 `manager.ts`（`startLocalNamed`） | FNOS-064-08 | 已核实 |
| 插件工具可以用调用者 `exec.agent` 作为 parent，通过 `ctx.subagents.startActivation` 启动子智能体，并传 `name`、模型选项与工作目录 | `@deepseek-ai/dsh-tool-subagent` 源码（`startActivation` 调用） | FNOS-064-09 | 已核实 |
| agent preset 只能在组合安装时声明，不能运行时新增；因此「每个专家一个 preset」无法满足即改即用 | `@deepseek-ai/dsh-agent-preset-registry` README | 否决方案依据（见计划） | 已核实 |
| 官方 `dsh-mcp-manager` 允许插件在自身生命周期内注册服务器，注册条目支持 `${credential:REF}` 模板，凭据值变化会重建连接 | `@deepseek-ai/dsh-mcp-manager` README、0.2.2-rc.5 已安装源码 | FNOS-064-05、06 | 已核实 |
| 凭据服务支持按名存储、更新、移除密钥，配置与界面只看到「是否已设置」而不暴露值 | `@deepseek-ai/dsh-credentials` README | FNOS-064-05、06 | 已核实 |
| DSH 智能体团队即共享任务板的子智能体树；成员名称由创建时的 `name` 决定，可用 `list_agents` 发现，且成员可继续执行与冷恢复 | `@deepseek-ai/dsh-agent-team`、`@deepseek-ai/dsh-tool-subagent` README | FNOS-064-08、09 | 已核实 |

### 专家与专家团的 DSH 可行性结论

| 能力 | 结论 | 依据 | 限制 |
| --- | --- | --- | --- |
| 专家人格注入 | **可**：`agent.ctx.systemPrompt.section()` 按 agent 作用域注册，只影响该 agent 的提示词组装 | `dsh-system-prompt` 的 `section()` 使用调用方作用域；`agent.ctx` 带 agent 作用域 | 人格是提示词层，不是权限或安全边界 |
| 专家技能绑定 | **可**：`agent.ctx.skills.registerProvider()` 注册到 agent 层，该 agent 的 `skill` 目录与加载都能看到；专家包内技能可只对该成员可见 | `dsh-skill` 注册按作用域分层；`dsh-tool-skill` 以 `scope: agent` 读取 | 同名冲突仍按 DSH 分层规则裁决 |
| 按名称自动绑定 | **可**：在 `subagent/start` 监听器里用 `ctx.subagents.namesOf(child)` 取成员名称并在首轮前绑定；根 agent 在 `agent/created` 时名称为 `lead` | `subagent/start` 早于初始 prompt 入队（`manager.ts` 的 `startLocalNamed`） | 成员必须命名；未命名成员按默认 `agent-N` 处理 |
| 插件派工 | **可**：插件工具以 `exec.agent` 为 parent 调用 `ctx.subagents.startActivation`，可指定名称、模型与工作目录 | `dsh-tool-subagent` 同款调用；`spawn` 在 Web/Desktop 组合中提供 | 需要可用的本地 subagent provider；外部后端不支持后续消息 |
| 子智能体选择已有 preset | **可（需配置）**：`startActivation` 接受 `agentPreset`，子智能体会挂载该独立 preset；但内置 standard/ptc 的 `subagent` 工具未配置 `agentPreset`/`allowedAgentPresets`，模型默认选不了，省略时继承父级；`fork` 不支持独立 preset | `dsh-tool-subagent` README、`dsh-subagent` 源码 `applyChildComposition`、`dsh-web-app` preset patch | 需要部署方或插件显式开放白名单；不能由模型随意指定 |
| 创建子智能体时新建 preset | **不可（无受支持 API）**：preset 只能由 bundle patch 声明；`startActivation` 只解析已注册 id，未知或加载失败会报错；注册表的 `register()` 是声明插件内部用法，不是运行时契约 | `dsh-agent-preset-registry` README、`dsh-subagent` 源码 | 想要不同组合必须预声明 preset；不能按子智能体临时生成 |
| 团队协作 | **可**：官方 Team 模式开启时，插件创建的成员进入同一子智能体树与任务板；未开启时退化为普通子智能体 + 提示词协调 | `dsh-agent-team` README；团队成员即子智能体 | 团队任务板是唯一权威，插件不复制任务状态 |
| 每专家独立工作区/记忆/通道 | **不可**：子智能体共享父级 cwd，没有 per-agent memory、channel 或房间 UI | DSH 子代理与团队能力边界 | 专家只有会话上下文与插件数据；工作区可显式指定但不能自动隔离 |
| 强制工具/权限边界 | **部分**：插件自己的派工可对子 agent 调 `ctx.tools.restrict()` 并传 `agentOptions`；标准 `subagent` 工具的工具/模型由调用方决定 | `dsh-tools` 的按 agent 限制；`startActivation` 的 `agentOptions` | 专家绑定不能替代 DSH 的权限与审批；不能承诺「专家只能用它自己的工具」 |
| 团队房间/群聊 UI | **不可**：DSH Team 只有任务板，没有群聊房间；插件不修改官方 Team UI | `dsh-agent-team` README（任务视图） | 协作通过任务板、消息与提示词完成 |

## 需求目标

1. 四类可安装资源（技能、MCP 连接器、专家、专家团）通过同一套对象模型与市场门面提供统一体验：分类查看、搜索/筛选、查看详情、下载安装、卸载、更新，并在同一页面读取本机已安装的资源与可更新状态。
2. 其他来源可快速接入：声明式 `source.json` 零代码接入，或第三方插件注册 `MarketSourceAdapter`；新增来源不修改市场页、搜索、安装与卸载流程。
3. 技能市场可直接使用 SkillHub，也支持 GitHub 仓库/自定义来源；安装可勾选多个 agent 的全局目录，更新与卸载前校验哈希，避免覆盖用户修改。
4. MCP 市场聚合官方 MCP Registry、Octop 风格连接器目录与自定义来源；安装即注册到 DSH，卸载即移除，更新按来源版本重载配置。
5. MCP 授权覆盖无需鉴权、API Key/固定令牌与 OAuth 2.1 授权码（PKCE + 动态客户端注册）；令牌自动刷新，刷新失败提示重新授权，断开可撤销。
6. 专家团市场提供可安装的专家包与团队包（Octop 兼容格式、GitHub 专家仓库等），安装后可查看、绑定、更新与卸载。
7. 专家人格与专家技能按成员运行时绑定到 DSH 智能体；团队按协调者 + 成员组织，并在官方 Team 模式开启时使用其任务板协作。
8. 管理面与模型工具共用同一份市场与已安装数据，模型可以在对话中完成同样的检索、安装与状态查询。

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-064-01 | P0 | 连接器管理页 | 侧栏出现「连接器」入口，页面含「技能 / MCP / 专家团」三个标签，专家团标签内可切换「专家 / 专家团」；每个标签都有「市场」与「已安装」视图 | 规划中 |
| FNOS-064-02 | P0 | 统一市场与来源管理 | 四类资源共用同一对象模型与市场门面；三个市场共用分类、搜索、排序、详情、来源切换；可启用/停用来源、添加声明式 `source.json` 或插件适配器来源；来源不可用时回退缓存并提示 | 规划中 |
| FNOS-064-03 | P0 | 技能市场与安装维护 | 可搜索、看详情（版本/文件/安全报告）、安装、卸载、更新技能；已安装列表显示来源、版本、哈希与目标 agent | 规划中 |
| FNOS-064-04 | P0 | 跨 agent 目录矩阵与已安装读取 | 安装时可勾选多个 agent 的全局目录；能识别 `npx skills` 与现有市场插件装过的技能，显示冲突与归属 | 规划中 |
| FNOS-064-05 | P1 | MCP 市场与安装维护 | 可聚合官方 MCP Registry、Octop 风格目录与自定义源搜索服务器；安装、卸载、更新；列表显示连接状态与工具数量 | 规划中 |
| FNOS-064-06 | P1 | MCP 认证与授权管理 | 支持 API Key/固定令牌与 OAuth 2.1（PKCE + 动态注册）；授权页可自动打开或手工粘贴回调；令牌自动刷新，失败提示重新授权；可断开并撤销 | 规划中 |
| FNOS-064-07 | P1 | 专家团市场与安装维护 | 可浏览、搜索、安装、卸载、更新专家包与团队包；接受单文件 Markdown、Octop 专家目录、WorkBuddy 专家/团队包与团队 manifest，正文原样使用；已安装列表显示专家、团队、来源与版本 | 规划中 |
| FNOS-064-08 | P1 | 专家团定义与成员技能绑定 | 用户可创建/编辑专家与团队；专家人格与技能按成员名称自动绑定，只对该成员生效；根智能体可绑定协调者专家 | 规划中 |
| FNOS-064-09 | P1 | 专家派工工具 | 主智能体可列出专家团成员，并按「团队/专家」直接启动带专家技能的子智能体；可指定名称、模型与工作目录 | 规划中 |
| FNOS-064-10 | P1 | 模型管理工具 | 模型可在对话中搜索三个市场、安装/更新/卸载、读取已安装与授权状态；破坏性动作有明确确认边界 | 规划中 |
| FNOS-064-11 | P2 | 来源与分发扩展 | 私有来源、来源 API Key、企业目录、团队共享来源与发布能力 | 后续计划 |
| FNOS-064-12 | P2 | 专家团队协作增强 | 团队级记忆、工具白名单、跨会话专家共享与团队编排增强 | 后续计划 |
| FNOS-064-13 | P0 | 第三方来源快速接入 | 新增来源只需提供 `source.json` 或由插件注册 `MarketSourceAdapter`，无需修改插件代码；该来源的分类、搜索、详情、下载、更新、卸载与其他来源走同一流程；可停用或注销 | 规划中 |

### 关键状态与交互

市场条目从「未安装」到「已安装」再进入「可更新」是一条统一状态链，四类资源共用；失败不得留下半份文件或半注册状态。

```mermaid
stateDiagram-v2
  [*] --> 未安装
  未安装 --> 安装中: 用户确认安装
  安装中 --> 已安装: 下载/校验/写入成功
  安装中 --> 未安装: 失败并清理临时产物
  已安装 --> 可更新: 来源出现更高版本
  可更新 --> 更新中: 用户确认更新
  更新中 --> 已安装: 覆盖成功并记录新版本
  更新中 --> 已安装: 失败保留旧版本
  已安装 --> 卸载中: 用户确认卸载
  卸载中 --> 未安装: 清理完成
  已安装 --> 用户已修改: 本地内容与记录不一致
  用户已修改 --> 已安装: 确认覆盖后更新
```

市场来源是适配器：同一份搜索/安装协议对接 SkillHub、官方 MCP Registry、Octop 兼容专家包与自定义 JSON 源；来源失败只影响自身。

```mermaid
flowchart LR
  U[用户] --> P[连接器页面]
  P --> H[ConnectorHub 门面]
  T[模型工具] --> H
  H --> A1[SkillHub 适配器]
  H --> A2[官方 MCP Registry 适配器]
  H --> A3[Octop 专家包适配器]
  H --> A4[WorkBuddy 包适配器]
  H --> A5[GitHub / source.json 通用适配器]
  H --> A6[第三方插件适配器]
  A1 --> C[本地缓存与已安装索引]
  A2 --> C
  A3 --> C
  A4 --> C
  A5 --> C
  A6 --> C
  C --> I[技能目录 / MCP 管理器 / 专家数据区]
  H --> R[ResourceInstaller 按 kind 安装与移除]
  R --> I
```

搜索与安装是跨来源、跨本地的多方流程；安装必须先下载到临时目录、校验后再原子落地，失败不污染已有安装。

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as 连接器页面
  participant H as 连接器插件
  participant S as 市场来源
  participant L as 本地存储
  U->>C: 搜索或浏览
  C->>H: market.search(kind, query, filters)
  H->>S: 来源搜索接口
  S-->>H: 条目、版本、评分、安全信息
  H-->>C: 统一卡片与已安装状态
  U->>C: 安装
  C->>H: market.install(kind, id, targets)
  H->>S: 下载包/详情
  S-->>H: 文件与哈希
  H->>L: 临时目录校验后原子写入
  H-->>C: 已安装与来源记录
```

MCP 的接入按服务声明的鉴权方式分流；授权失败、令牌刷新失败都要回到可恢复状态，而不是只显示「已添加」。

```mermaid
stateDiagram-v2
  [*] --> 未接入
  未接入 --> 待授权: 需要 OAuth 授权
  未接入 --> 待补凭据: 需要 API Key 或固定令牌
  未接入 --> 连接中: 无需鉴权
  待补凭据 --> 连接中: 保存凭据
  待授权 --> 授权中: 用户发起授权
  授权中 --> 连接中: 授权成功
  授权中 --> 待授权: 授权失败、取消或超时
  连接中 --> 已连接: 工具同步成功
  连接中 --> 连接失败: 启动或鉴权失败
  连接失败 --> 连接中: 修正配置或重试
  已连接 --> 需重新授权: 令牌过期且刷新失败
  需重新授权 --> 授权中: 重新授权
  已连接 --> 已停用: 用户停用
  已停用 --> 连接中: 用户启用
  已连接 --> 未接入: 确认移除
```

专家团的绑定发生在子智能体创建之后、初始 prompt 入队之前；用户的可见结果是该成员的技能目录里出现专家技能，人格说明随会话生效。

```mermaid
sequenceDiagram
  participant C as 连接器插件
  participant A as 主智能体
  participant S as 子智能体运行时
  participant M as 团队成员
  C->>S: 监听 subagent/start（成员已命名、初始 prompt 尚未入队）
  S-->>C: 成员 id 与名称
  C->>M: agent.ctx.systemPrompt.section（人格）
  C->>M: agent.ctx.skills.registerProvider（专家技能）
  S->>M: 初始 prompt 入队并开始首轮
  M-->>A: 完成通知
  Note over C,M: 根智能体以 lead 名称在 agent/created 时绑定协调者人格
```

## 行为约束

- **统一门面**：UI 与模型工具只依赖 `ConnectorHub`，不得直接调用某个来源、按来源写页面分支或持有来源专属状态；新增来源只注册 `MarketSourceAdapter` 或提供 `source.json`。
- **安装器唯一**：每类资源只有一个 `ResourceInstaller`，由它负责计划、落盘、校验与移除；适配器不得自行写用户目录、注册 MCP 或修改专家数据。
- **来源隔离**：单个适配器失败只让该来源标记「不可用」，不影响其他来源与已安装列表；来源停用或插件注销后，其资源不可再搜索/安装，已安装产物仍可查看与卸载。
- **对象字段统一**：四类资源在卡片、详情、安装计划与已安装记录上使用同一字段名与状态枚举；来源特有字段放入 `extra`，不得扩散到市场页与工具协议。
- **市场来源边界**：内置来源只包含公开、可追溯、许可允许的来源；技能默认使用 SkillHub，MCP 默认使用官方 MCP Registry 与内置目录，专家默认使用内置精选、agency-agents 与 Octop 兼容格式。WorkBuddy 官方市场与社区 WorkBuddy 市场源作为**可选来源**：默认关闭，由用户显式添加，安装时展示来源、作者与许可，不随插件打包分发。第三方内容安装时按来源下载，不使用未声明的抓取或私有接口。
- **缓存与降级**：市场列表与详情可缓存（ETag/时间戳），来源失败时回退最后一次成功缓存并标注「离线/缓存」；缓存失败不得清空已安装列表。
- **安装原子性**：下载先落临时目录，校验来源哈希/文件清单后再原子替换；路径穿越、超大文件、压缩炸弹必须拒绝。安装失败清理临时产物，已安装的旧版本保持不变。
- **已安装所有权**：已存在且哈希不一致的技能、专家包视为「用户修改过」，更新与卸载前必须显式确认；由其他插件或 `npx skills` 安装的资源只读展示，不静默接管或删除。
- **更新语义**：更新只在来源版本更高或内容哈希变化时提供；MCP 更新只重载配置，不重复创建条目；专家团更新若影响已绑定成员，先提示影响范围。
- **写入边界**：技能只允许写内置 agent 目录矩阵中声明的全局技能根；`~/.dsh/skills` 与 `~/.agents/skills` 默认勾选，其他 agent 目录必须显式选择。禁止写到项目目录、插件目录或任意路径。
- **凭据与令牌**：MCP 的密钥、令牌、OAuth 客户端信息与刷新令牌只存于 DSH 凭据服务；管理页、模型工具结果与日志只显示「已配置/未配置/已授权/需重新授权」，不得输出令牌原文。OAuth 回调必须校验一次性 `state`，PKCE 使用 S256，除回环开发地址外只接受 HTTPS。
- **授权生命周期**：令牌在到期前自动刷新；刷新失败不得静默重试或伪装为已连接，必须标记「需重新授权」并保留已有配置。断开时先撤销刷新令牌（服务端支持时），再删除本地授权并停用服务器。
- **授权共享**：同一 issuer 与 scope 下的多个 MCP 服务器共用一份授权，避免重复登录；断开一份授权时按共享范围停用对应服务器。
- **远程兜底**：浏览器与 Host 不在同一台机器时，回环回调可能不可达；必须提供手工粘贴回调地址或授权码的兜底路径。
- **专家数据**：专家、团队与绑定关系存放在 DSH 用户目录下的连接器数据区；删除专家或团队不影响已安装技能、MCP 或其他插件数据。
- **包格式契约**：专家包必须能被四类通用读取器之一识别（单文件 Markdown、Octop 专家目录、WorkBuddy 专家/团队包、团队 manifest）；识别成功后正文按原文使用，不重写、不压缩、不逐专家适配。`tools`/`model` 只作建议，不自动强制；`hooks`/`permissionMode`/`mcpServers`/`disallowedTools` 等宿主或安全字段不执行，并在详情页标注未应用。
- **WorkBuddy 包契约**：以 `.codebuddy-plugin/plugin.json` 的 `expertType`/`agents`/`teamInfo`/`members`/`skills`/`dependencies` 为准；`dependencies.mcpServers`/`.mcp.json` 的 `x-workbuddy.auth` 映射为 MCP 接入与授权元数据；`settings.json`/`setting.json`/`rules/` 只作主理人配置元数据，不执行。
- **市场源契约**：支持 `.codebuddy-plugin/marketplace.json` 的 `plugins[]`；GitHub 仓库可作为源，按 `source` 目录或 `dist/*.zip` 取包；安装前展示仓库、版本、作者与许可。
- **WorkBuddy 运行时说明**：WorkBuddy 团队主理人 prompt 中的 `TeamCreate`/`AgentTool`/`SendMessage` 映射为 DSH 的 `subagent`/`send_message`/`wait_agent` 与官方任务板；安装时注入环境说明，不改写正文。
- **不支持格式明确拒绝**：CrewAI/AutoGen 的 Python 编排代码、只有目录条目而缺插件包/成员清单的 WorkBuddy 条目等无法解析为「人设 + 成员」的包，明确报「格式不支持」并说明原因，不静默丢弃、不猜测成员。
- **团队成员可解析**：团队 manifest 的成员必须用专家 id 或包内相对路径引用，且安装时全部可解析；成员缺失时整体拒绝，不允许装出一个残队。
- **专家不是安全边界**：人格与专家技能只影响该 agent 的提示词与技能目录，不改变 DSH 的工具、权限、审批与文件边界；未绑定专家不影响智能体原有能力。专家绑定失败不得阻止子智能体启动，只记录诊断。
- **专家技能作用域**：专家包内的技能默认只对绑定成员可见（agent 作用域），不写入全局技能目录；需要跨智能体复用时，用户显式安装为全局技能。
- **团队权威**：团队定义只提供角色与派工建议；官方 Team 模式开启时，任务归属、依赖与完成状态以官方任务板为准，插件不复制或替代任务状态。
- **兼容**：技能目录格式与 `skills-lock.json` v2 哈希算法兼容 `npx skills`；识别 SkillHub 官方插件与社区市场插件装过的技能，并显示其来源。

## 不在本次范围内

- 市场发布/上传、审核、评分与评论、付费购买与结算。
- 需要鉴权的私有来源、企业目录、来源级 API Key/OAuth、团队共享来源（列为 P2）；本期自定义来源只支持无需鉴权的 HTTP(S) 与本地文件。
- 后台自动更新、灰度发布、版本回退与跨设备同步。
- OAuth 的设备码流程、自定义 scheme 深链、mTLS 与企业 SSO/SAML。
- 服务器端权限模型、工具级 scope 编辑与精细授权策略。
- 动态创建/修改 agent preset，或把专家持久化为 preset。
- 每专家独立工作区、记忆、通道、团队房间/群聊 UI。
- 团队级强制工具白名单、权限隔离与跨实例/云端协作（列为 P2）。
- 项目级技能安装与项目锁文件写入（本次只做用户全局目录）。

## 验收条件与完成状态

| 编号 | 验收条件 | 判定方式 | 状态 |
| --- | --- | --- | --- |
| AC-01 | 打开 DSH Web 侧栏「连接器」，三个标签页均能加载真实数据，专家团标签内可在「专家 / 专家团」间切换；每个标签都能在「市场」与「已安装」之间切换，空数据显示空状态 | DSH Web 目视 + 接口响应 | 待验证 |
| AC-02 | 在技能市场按关键词/分类搜索 SkillHub，能看到名称、版本、下载量、安全标记与详情；来源不可用时显示缓存与离线提示 | DSH Web 操作 + 断网模拟 | 待验证 |
| AC-03 | 从技能市场安装一个技能到默认目标后，`~/.agents/skills/<name>/SKILL.md` 可读，DSH 新会话技能目录出现该技能，已安装视图记录来源与版本 | DSH Web 操作 + 新会话验证 | 待验证 |
| AC-04 | 勾选多个 agent 目标安装后，各目标全局目录出现同一技能；`npx skills` 或社区插件装过的技能在已安装视图中被识别并标注来源 | 文件检查 + 页面显示 | 待验证 |
| AC-05 | 修改技能文件后执行「更新/卸载」，插件识别哈希不一致并要求确认；未确认时不改动文件 | 包级用例 + DSH Web 操作 | 待验证 |
| AC-06 | MCP 市场可搜索官方 MCP Registry 与内置目录，选择一项后完成安装；已安装视图显示连接状态与工具数量，可卸载与更新 | DSH Web 操作 + 新会话工具检查 | 待验证 |
| AC-07 | 需要 API Key/令牌的 MCP 在未配置时显示「待补凭据」；保存后工具可用，密钥不出现在界面与工具结果中 | DSH Web 操作 + 包级用例 | 待验证 |
| AC-08 | 需要 OAuth 的 MCP 在未授权时显示「待授权」；完成授权后工具可用；令牌到期前自动刷新且工具不中断；刷新失败显示「需重新授权」，重新授权后恢复 | 包级用例 + DSH Web 操作 + 新会话工具检查 | 待验证 |
| AC-09 | 浏览器无法访问 Host 回环地址时，可手工粘贴回调地址或授权码完成授权 | DSH Web 远程访问场景验证 | 待验证 |
| AC-10 | 专家团市场可搜索、安装、卸载、更新专家包与团队包；单文件 Markdown、Octop 专家目录、WorkBuddy 专家/团队包与团队 manifest 均可直接安装，正文与原文一致；已安装视图显示专家、团队、来源与版本 | DSH Web 操作 + 文件/数据检查 | 待验证 |
| AC-11 | 创建含两名专家的团队并绑定到智能体名称后，以该名称启动的子智能体会话目录出现对应专家技能，加载后正文与专家定义一致 | DSH Web 操作 + 子会话验证 | 待验证 |
| AC-12 | 专家包内技能只出现在绑定成员的技能目录，其他会话不可见；卸载专家包后绑定成员的目录中不再出现该技能 | 新会话对比 + 包级用例 | 待验证 |
| AC-13 | 主智能体通过派工工具按团队/专家启动子智能体，返回成员名称且子智能体获得专家技能；派工不改变该成员的 DSH 权限边界 | 新会话对话 + `list_agents` | 待验证 |
| AC-14 | 模型工具可完成三个市场的搜索、安装/更新/卸载与已安装读取；越界目标被拒绝且返回可读原因 | 对话验证 + 包级用例 | 待验证 |
| AC-15 | 卸载插件后，已安装技能文件与专家数据保留，MCP 注册项随插件卸载移除 | 停用/启用插件验证 | 待验证 |
| AC-16 | DSH Desktop 完成与 Web 相同的关键路径验证（市场搜索、技能安装、MCP 接入与授权、专家安装与绑定） | DSH Desktop 目视 | 待验证 |
| AC-17 | 非支持格式（CrewAI/AutoGen Python 包、只有目录条目而缺插件包/成员清单的 WorkBuddy 条目）被明确拒绝并说明原因，不静默转换、不丢成员 | 包级用例 + DSH Web 操作 | 待验证 |
| AC-18 | 只提供一个 `source.json`（不修改插件代码）即可接入新来源，其分类查看、搜索、详情、下载安装、更新与卸载走与内置源相同的流程 | 包级用例 + DSH Web 操作 | 待验证 |
| AC-19 | 第三方插件通过 `registerSource` 注册的适配器在插件停用后自动注销；该来源标记「不可用」，已安装产物仍可在已安装视图查看与卸载 | 插件停用/启用验证 + DSH Web 操作 | 待验证 |
| AC-20 | 四类资源在同一门面完成分类查看、搜索、下载、更新；已安装视图统一显示来源、版本、哈希与目标；卸载后技能目录、专家数据与 MCP 注册项均无残留 | DSH Web 操作 + 文件/注册表检查 | 待验证 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-01 | 建立需求：确定「运行时绑定专家 + 完整 agent 目录矩阵 + MCP 目录一键接入」三项方向；登记调研结论与十项功能 |
| 2026-12-01 | 补充 MCP 认证授权范围：依据 6 个 GitHub 开源 DSH MCP 插件与官方 0.2.2-rc.5 接缝，新增「MCP 认证与授权管理」，覆盖 API Key、令牌与 OAuth 2.1（PKCE + 动态注册 + 刷新 + 重新授权 + 手工回调兜底） |
| 2026-12-01 | 按提出人要求把「市场」定为核心：新增统一市场与来源管理、MCP 市场、专家团市场与三类资源的已安装读取；来源确认为 SkillHub、官方 MCP Registry、Octop 兼容专家包、GitHub/自定义来源；功能调整为十二项、验收调整为十五条 |
| 2026-12-01 | 补充概念边界与 DSH 可行性：明确技能=能力包、专家=有身份的执行者、专家团=有协调者的组织；核实可在插件内用 agent 作用域的提示词段与技能提供方实现专家，用子智能体树/官方任务板实现团队；登记不可行项（动态 preset、独立工作区/记忆/通道、强制工具边界、团队房间）并新增专家作用域验收 |
| 2026-12-02 | 补充专家包/团队包便携格式：核实 agency-agents 单文件 Markdown（Octop 489 个 subagent 同源、WorkBuddy promptFile 同格式）、Octop 专家目录（manifest + prompt_files + skills）、Octop 团队 manifest（kind:team + members）与 Claude Code subagent frontmatter；确定「正文原样使用、不做逐专家适配」的三种通用读取器，`tools`/`model` 仅建议、宿主/安全字段不应用；明确 CrewAI/AutoGen 代码与无法解析成员的团队包不支持直接使用；验收增至十七条 |
| 2026-12-02 | 修正并补充 WorkBuddy：官方专家/团队包是自包含目录（`.codebuddy-plugin/plugin.json` + `agents/*.md` + `skills/` + `teamInfo`/`members` + `dependencies`），团队有机器可读成员清单（此前只依据目录 JSON 判断「无成员清单」不准确）；市场源用 `.codebuddy-plugin/marketplace.json`，开源源有 adsorgcn、jianfengmacn、infometa 归档、vbarter，DSH 侧有 pbwheel 先例；新增 WorkBuddy 读取器、MCP 依赖/授权映射、运行时词汇说明与可选来源边界，读取器增至四类 |
| 2026-12-03 | 补充统一资源模型与来源接入：四类资源（技能/MCP/专家/专家团）共用 `ConnectorHub` 门面、`MarketSourceAdapter` 来源适配器与按 kind 唯一的 `ResourceInstaller`；新增对象模型（`ResourceRef`/`ResourceCard`/`ResourceDetail`/`InstallPlan`/`InstalledArtifact`）与统一操作矩阵；来源支持声明式 `source.json` 零代码接入或第三方插件 `registerSource`；新增 FNOS-064-13 与 AC-18～20，功能十三项、验收二十条 |
