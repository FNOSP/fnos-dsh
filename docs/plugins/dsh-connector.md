---
title: dsh-connector 连接器
description: 技能、MCP、专家与专家团的统一市场与已安装管理插件。
---

# dsh-connector 连接器

`@tnnevol/dsh-connector` 把技能、MCP、专家与专家团四类资源放进同一个管理页面，并统一走「市场 / 已安装」两条路径。

## 入口

插件注册在侧栏顶部的全局面板图标行（工作区上方）：

- 图标：连接器（四个节点与交叉连线）
- 面板 id：`dsh-connector`
- 页面内标签：`技能` / `连接器`
- 连接器标签内可切换来源：`WorkBuddy` / `MCP Registry`
- 专家与团队能力保留在后端、模型工具与绑定服务中；主导航当前不单独展示专家页签。

## 当前能力

| 能力 | 状态 |
| --- | --- |
| SkillHub 技能搜索 | 已支持（公开 API，无需鉴权） |
| 官方 MCP Registry 搜索 | 已支持（只收 npx/uvx stdio 与 streamable-http 条目） |
| 技能安装/卸载/已安装读取 | 已支持（默认 `~/.dsh/skills`、`~/.agents/skills`，可多选目标） |
| MCP 安装/卸载/连接状态 | 已支持（通过 `mcpManager.register`，随插件生命周期移除） |
| 专家/团队包读取 | 已支持单文件 Markdown、Octop 目录、WorkBuddy 包、`team.json` |
| 专家安装/绑定 | 已支持（`subagent/start` 首轮前注入人格与专家技能） |
| 本地专家包导入 | 已支持（页面「导入本地包」填目录或 Markdown 路径） |
| 声明式 `source.json` | 已支持（JSONPath 子集） |
| WorkBuddy 在线市场 | 已支持（在线 ZIP 索引，6 小时缓存，MCP + CLI） |
| CLI 连接器安装与 MCP 桥 | 已支持（安装、版本检查、技能同步、`cli_*` 工具） |
| CLI 授权状态与退登 | 已支持（待授权/已授权、OAuth URL、`unAuth` 退登） |
| 技能停用 | 已支持（移出 DSH 扫描根，进入连接器停用仓库） |
| 批量管理 | 已支持（可写技能批量启停/卸载） |
| 模型工具 | `connector_list`、`connector_install`、`connector_uninstall`、`connector_installed`、`connector_dispatch` |

## 功能树图

下面按「使用与连接」「管理与支撑」两棵树展开，覆盖插件当前对用户开放的能力和后端支撑能力。

### 使用与连接

```mermaid
flowchart TD
  ROOT1["dsh-connector"]

  ROOT1 --> ENTRY["入口与导航<br/>侧栏 · 双页签<br/>市场/已安装 · 详情"]
  ROOT1 --> SRC["来源适配<br/>SkillHub · WorkBuddy<br/>MCP Registry · source.json"]
  ROOT1 --> SKILL["技能管理<br/>安装 · 启停 · 批量<br/>更新 · 卸载 · /技能名"]
  ROOT1 --> MCP["MCP 连接器<br/>stdio/HTTP · 启停<br/>工具 · 凭据 · 卸载"]
  ROOT1 --> CLI["CLI 连接器<br/>安装 · 技能同步<br/>授权/退登 · MCP 桥"]
```

### 管理与支撑

```mermaid
flowchart TD
  ROOT2["dsh-connector"]

  ROOT2 --> INSTALLED["已安装管理<br/>分组 · 搜索 · 更新<br/>修改检测 · 卸载确认"]
  ROOT2 --> EXPERT["专家与团队<br/>包读取 · 安装<br/>绑定 · 首轮注入 · 派工"]
  ROOT2 --> TOOLS["模型工具<br/>list / install / uninstall<br/>installed / dispatch"]
  ROOT2 --> AUTH["授权与安全<br/>CLI 登录态<br/>凭据 · 用户保护"]
  ROOT2 --> DATA["数据与存储<br/>索引 · 停用仓库<br/>缓存 · 凭据 · 保留数据"]
```

### 读图要点

| 分支 | 具体功能 |
| --- | --- |
| 入口与导航 | 侧栏全局面板图标、技能/连接器双页签、市场/已安装视图、搜索、刷新、批量管理、详情抽屉、MCP 工具列表 |
| 来源适配 | SkillHub 搜索、WorkBuddy 在线 ZIP 市场与 6 小时缓存、MCP Registry、本地技能扫描、声明式 `source.json`、来源启停与失败隔离 |
| 技能管理 | 分类搜索与分页、安装到技能根、冲突覆盖确认、启停（移出扫描根到停用仓库）、批量启停/卸载、更新、卸载、`/技能名` 使用、用户修改检测 |
| MCP 连接器 | stdio / streamable HTTP、安装与注册、启动/停止、连接状态与工具数、API Key / Bearer 凭据、更新、卸载 |
| CLI 连接器 | `cli.json` 适配、npm 安装到 DSH 前缀、版本检查与初始化、技能同步、MCP 桥 `cli_run` / `cli_info` / `cli_auth` / `cli_status`、待授权/已授权、OAuth 授权、退登、启停与卸载 |
| 已安装管理 | 来源分组、统一搜索、更新提示、资源详情、用户修改检测、卸载确认、名称加粗与资源类型 |
| 专家与团队 | Markdown / Octop / WorkBuddy / `team.json` 包读取、专家安装、绑定成员、首轮人格注入、`connector_dispatch` 派工 |
| 模型工具 | `connector_list`、`connector_install`、`connector_uninstall`、`connector_installed`、`connector_dispatch` |
| 授权与安全 | CLI 登录态检测、CLI 授权/退登、MCP API Key / Bearer、凭据写入 DSH、用户修改保护、来源失败隔离 |
| 数据与存储 | `DSH_HOME/connector`、已安装索引、停用技能仓库、CLI 前缀与缓存、WorkBuddy 市场缓存、DSH 凭据服务、卸载保留用户数据 |

## 使用

1. 打开侧栏顶部「连接器」图标。
2. 在「技能」标签搜索技能，点「详情」确认内容与目标目录后安装。
3. 在「连接器」标签选择 `WorkBuddy` 或 `MCP Registry` 搜索连接器；MCP 安装后到新会话确认工具出现，CLI 按详情中的 `待授权 / 已授权` 状态完成授权或退登。
4. 专家与团队包可通过专家安装/绑定服务和模型工具使用；主导航暂不单独展示专家页签。
5. 需要多智能体协作时，让主智能体调用 `connector_dispatch` 按团队或专家派工。

## 数据与边界

- 数据目录：`$DSH_HOME/connector/`（默认 `~/.dsh/connector/`）。
- 技能只写入内置 agent 全局技能根；不写项目目录或插件目录。
- 专家人格与技能只影响绑定成员，不改变工具、权限、审批与文件边界。
- 专家不是安全边界；卸载插件不会删除已安装技能与专家数据。
- 第三方内容按来源下载，插件不内置第三方专家内容；许可不明的来源只作为用户自添/本地导入。

## 当前限制

- CLI 连接器已支持授权状态检测、OAuth URL、退登；远程 MCP 的 OAuth 授权码流程仍需补齐。
- WorkBuddy 官方市场已接入在线 ZIP 索引与缓存，不再依赖用户本地导入。
- 团队编排使用 DSH 子智能体树/任务板，不复刻第三方团队房间与运行时。
- 已安装技能的用户修改检测基于目录哈希；更新/卸载前需要显式确认。

## 相关

- [需求 FNOS-064](/requirements/FNOS-064-connector-hub)
- [实施计划 PLAN-FNOS-064](/plans/PLAN-FNOS-064-connector-hub)
- [插件开发规范](/development/plugin-development)
- [插件 UI 规范](/charter/plugin-ui-standards)
