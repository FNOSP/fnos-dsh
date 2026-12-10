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
- 页面内标签：`技能` / `MCP` / `专家团`
- 专家团标签内可切换 `专家` / `专家团`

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
| 模型工具 | `connector_search`、`connector_install`、`connector_uninstall`、`connector_installed`、`connector_dispatch` |

## 使用

1. 打开侧栏顶部「连接器」图标。
2. 在「技能」标签搜索技能，点「详情」确认内容与目标目录后安装。
3. 在「MCP」标签搜索服务器，安装后到新会话确认工具出现。
4. 在「专家团」标签安装内置专家或导入本地包；在已安装视图点「绑定到成员」，输入子智能体名称（例如 `lead`）。
5. 需要多智能体协作时，让主智能体调用 `connector_dispatch` 按团队或专家派工。

## 数据与边界

- 数据目录：`$DSH_HOME/connector/`（默认 `~/.dsh/connector/`）。
- 技能只写入内置 agent 全局技能根；不写项目目录或插件目录。
- 专家人格与技能只影响绑定成员，不改变工具、权限、审批与文件边界。
- 专家不是安全边界；卸载插件不会删除已安装技能与专家数据。
- 第三方内容按来源下载，插件不内置第三方专家内容；许可不明的来源只作为用户自添/本地导入。

## 当前限制

- OAuth 授权码流程、令牌刷新与断开撤销仍在后续阶段实现。
- WorkBuddy 官方市场仅支持用户本地导入，不作为内置下载源。
- 团队编排使用 DSH 子智能体树/任务板，不复刻第三方团队房间与运行时。
- 已安装技能的用户修改检测基于目录哈希；更新/卸载前需要显式确认。

## 相关

- [需求 FNOS-064](/requirements/FNOS-064-connector-hub)
- [实施计划 PLAN-FNOS-064](/plans/PLAN-FNOS-064-connector-hub)
- [插件开发规范](/development/plugin-development)
- [插件 UI 规范](/charter/plugin-ui-standards)
