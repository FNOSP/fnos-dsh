---
title: dsh-connector 连接器
description: 技能、MCP 与专家资源的统一市场与已安装管理插件。
---

# dsh-connector 连接器

`@tnnevol/dsh-connector` 把技能与连接器放进同一个管理页面，并统一走「市场 / 已安装」两条路径。

## 安装

插件发布在 npm，要求 DSH `0.4.0-rc.2`。安装命令：

```sh
dsh plugin --profile web add @tnnevol/dsh-connector@11.2.3
```

装完重启 Web profile 即可。

## 入口

插件注册在侧栏顶部的全局面板图标行（工作区上方）：

- 图标：连接器（四个节点与交叉连线）
- 面板 id：`dsh-connector`
- 页面内标签：`技能` / `连接器`
- 连接器标签内可切换来源：`开源连接器商城` / `MCP Registry` / `WorkBuddy`（默认停用）

## 当前能力

| 能力 | 说明 |
| --- | --- |
| SkillHub 技能搜索 | 公开 API，无需鉴权 |
| 官方 MCP Registry 搜索 | 只收 npx/uvx stdio 与 streamable-http 条目 |
| 技能安装/卸载/已安装读取 | 默认安装到 DSH 与 agent 的全局技能目录，可多选目标 |
| MCP 安装/卸载/连接状态 | 登记到 DSH 官方 MCP 管理器，随插件生命周期移除 |
| 远程 MCP 授权 | 由 DSH 官方 MCP 管理器完成 OAuth，授权状态与连接状态同步显示 |
| 开源连接器商城 | 默认连接器来源：内置经校验的开源连接器目录，可用 `DSH_CONNECTOR_MARKET_URLS` 配置 GitHub/Gitee 镜像并回退缓存或内置目录；详见 [开源连接器商城](/plugins/connector-market) |
| WorkBuddy 在线市场（可选） | 默认停用的旧来源：在线 ZIP 索引，6 小时缓存，包含 MCP 连接器；纯 CLI 条目不再由连接器包装 |
| CLI 连接器插件包 | 通过 DSH 官方插件管理器安装、启停与卸载独立的 CLI 连接器插件包；CLI 账号的授权、状态与退登在对应包的插件页由官方 `cliAccounts` 管理 |
| 声明式 `source.json` | 用户可添加自定义来源 |
| 技能停用 | 移出 DSH 扫描根，进入连接器停用仓库 |
| 模型工具 | `connector_list`、`connector_install`、`connector_uninstall`、`connector_installed` |

专家与专家团能力保留在后端、模型工具中，主导航当前不单独展示专家页签。

## 使用

1. 打开侧栏顶部「连接器」图标。
2. 在「技能」标签搜索技能，点「详情」确认内容与目标目录后安装。
3. 在「连接器」标签选择 `开源连接器商城`（或启用后的 `WorkBuddy`、`MCP Registry`）搜索连接器；MCP 安装后到新会话确认工具出现，需要在详情中完成授权后使用。独立 CLI 连接器插件包安装后，在「插件」页对应插件下连接或退出账号。
4. 需要多智能体协作时，让主智能体调用 `connector_dispatch` 按团队或专家派工。

## 数据与边界

- 数据目录：`$DSH_HOME/connector/`（默认 `~/.dsh/connector/`）。
- 技能只写入全局技能根；不写项目目录或插件目录。
- 专家人格与技能只影响绑定成员，不改变工具、权限、审批与文件边界。
- 专家不是安全边界；卸载插件不会删除已安装技能与专家数据。
- 第三方内容按来源下载，插件不内置第三方专家内容；许可不明的来源只作为用户自添/本地导入。

## 相关

- [插件总览](/plugins/)
- [CLI 连接器插件开发](/plugins/cli-connector)
- [开源连接器商城](/plugins/connector-market)
- [插件使用指南](/guide/plugins)
- [常见问题](/guide/faq)
