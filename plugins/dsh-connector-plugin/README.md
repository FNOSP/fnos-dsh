# @tnnevol/dsh-connector

DSH 的技能与连接器统一管理插件：连接器默认使用内置的开源连接器商城（可配置 GitHub/Gitee 镜像），保留 SkillHub、官方 MCP Registry 与可选 WorkBuddy 来源，提供市场搜索、安装、启停与已安装管理。

## 安装

插件发布在 npm，要求 DSH `0.4.0-rc.2`。安装命令：

```sh
dsh plugin --profile web add @tnnevol/dsh-connector@11.2.3
```

装完重启 Web profile 即可。

## 功能

- 侧栏顶部连接器入口：「技能」与「连接器」两个标签，统一市场 / 已安装视图
- 技能搜索（SkillHub）、安装、停用与卸载
- MCP 连接器：通过 DSH 官方 MCP 管理器注册与连接，支持状态查看、启停、卸载与官方 OAuth 授权
- CLI 连接器：仅发现、安装、启停与卸载独立的 CLI 连接器插件包（官方 `pluginManager`），账号授权与状态由插件包自己的官方 `cliAccounts` 在插件页管理
- 声明式 `source.json` 自定义来源
- 开源连接器商城：内置目录 + 可配置镜像，支持 MCP 连接器与独立 CLI 连接器插件包
- 模型工具 `connector_*` 提供与页面一致的检索、安装、卸载能力

更完整的说明见线上文档：<https://fndsh-doc.tnnevol.cn/plugins/dsh-connector>
