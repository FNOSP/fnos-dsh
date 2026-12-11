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

下图是一棵完整的功能树：根节点是插件，两个一级子节点分别对应「技能」与「连接器」，叶子节点向右展开。

<div class="connector-feature-tree">
  <ul>
    <li class="ft-root">
      <span class="ft-node ft-root-node">dsh-connector<br/>连接器插件</span>
      <ul>
        <li class="ft-branch">
          <span class="ft-node ft-branch-node">技能</span>
          <ul>
            <li class="ft-category">
              <span class="ft-node ft-category-node">市场</span>
              <ul>
                <li class="ft-leaf">SkillHub 搜索</li>
                <li class="ft-leaf">分类筛选</li>
                <li class="ft-leaf">分页加载</li>
                <li class="ft-leaf">详情</li>
                <li class="ft-leaf">README</li>
                <li class="ft-leaf">图标</li>
              </ul>
            </li>
            <li class="ft-category">
              <span class="ft-node ft-category-node">安装</span>
              <ul>
                <li class="ft-leaf">选择技能根</li>
                <li class="ft-leaf">冲突覆盖</li>
                <li class="ft-leaf">图标入库</li>
                <li class="ft-leaf">README 入库</li>
              </ul>
            </li>
            <li class="ft-category">
              <span class="ft-node ft-category-node">已安装</span>
              <ul>
                <li class="ft-leaf">来源分组</li>
                <li class="ft-leaf">搜索</li>
                <li class="ft-leaf">启用</li>
                <li class="ft-leaf">停用</li>
                <li class="ft-leaf">停用仓库</li>
                <li class="ft-leaf">批量启停</li>
                <li class="ft-leaf">更新</li>
                <li class="ft-leaf">卸载</li>
                <li class="ft-leaf">用户修改检测</li>
                <li class="ft-leaf">/技能名 使用</li>
              </ul>
            </li>
            <li class="ft-category">
              <span class="ft-node ft-category-node">本地技能</span>
              <ul>
                <li class="ft-leaf">本地扫描</li>
                <li class="ft-leaf">只读保护</li>
                <li class="ft-leaf">删除确认</li>
              </ul>
            </li>
          </ul>
        </li>
        <li class="ft-branch">
          <span class="ft-node ft-branch-node">连接器</span>
          <ul>
            <li class="ft-category">
              <span class="ft-node ft-category-node">来源</span>
              <ul>
                <li class="ft-leaf">WorkBuddy 在线市场</li>
                <li class="ft-leaf">在线 ZIP</li>
                <li class="ft-leaf">6 小时缓存</li>
                <li class="ft-leaf">MCP 识别</li>
                <li class="ft-leaf">CLI 识别</li>
                <li class="ft-leaf">CLI 技能索引</li>
                <li class="ft-leaf">MCP Registry</li>
                <li class="ft-leaf">stdio</li>
                <li class="ft-leaf">streamable HTTP</li>
                <li class="ft-leaf">来源启停</li>
                <li class="ft-leaf">失败隔离</li>
              </ul>
            </li>
            <li class="ft-category">
              <span class="ft-node ft-category-node">MCP 连接器</span>
              <ul>
                <li class="ft-leaf">安装</li>
                <li class="ft-leaf">注册</li>
                <li class="ft-leaf">启动</li>
                <li class="ft-leaf">停止</li>
                <li class="ft-leaf">连接状态</li>
                <li class="ft-leaf">工具数</li>
                <li class="ft-leaf">工具列表</li>
                <li class="ft-leaf">API Key</li>
                <li class="ft-leaf">Bearer</li>
                <li class="ft-leaf">更新</li>
                <li class="ft-leaf">卸载</li>
              </ul>
            </li>
            <li class="ft-category">
              <span class="ft-node ft-category-node">CLI 连接器</span>
              <ul>
                <li class="ft-leaf">cli.json 适配</li>
                <li class="ft-leaf">npm DSH 前缀</li>
                <li class="ft-leaf">版本检查</li>
                <li class="ft-leaf">初始化</li>
                <li class="ft-leaf">技能同步</li>
                <li class="ft-leaf">MCP 桥</li>
                <li class="ft-leaf">cli_run</li>
                <li class="ft-leaf">cli_info</li>
                <li class="ft-leaf">cli_auth</li>
                <li class="ft-leaf">cli_status</li>
                <li class="ft-leaf">待授权</li>
                <li class="ft-leaf">已授权</li>
                <li class="ft-leaf">OAuth 授权</li>
                <li class="ft-leaf">退登</li>
                <li class="ft-leaf">启停</li>
                <li class="ft-leaf">卸载</li>
              </ul>
            </li>
            <li class="ft-category">
              <span class="ft-node ft-category-node">连接器通用</span>
              <ul>
                <li class="ft-leaf">已安装分组</li>
                <li class="ft-leaf">搜索</li>
                <li class="ft-leaf">详情</li>
                <li class="ft-leaf">状态</li>
                <li class="ft-leaf">位置</li>
                <li class="ft-leaf">使用示例</li>
                <li class="ft-leaf">更新提示</li>
                <li class="ft-leaf">卸载确认</li>
              </ul>
            </li>
          </ul>
        </li>
      </ul>
    </li>
  </ul>
</div>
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
