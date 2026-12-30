# 插件总览

本页列出可在 DeepSeek Harness 中安装使用的插件及其用途。按需安装，未安装的插件不会影响基本使用；安装与卸载步骤见[插件使用指南](/guide/plugins)。

## 可用插件

| 插件 | 当前版本 | 用途 | 文档 |
| --- | --- | --- | --- |
| `@tnnevol/dsh-fnos` | `11.2.5` | 在 fnOS 中补充主题、授权目录、NAS 文件访问和会话日志导出 | [fnOS 系统集成](/plugins/dsh-fnos) |
| `@tnnevol/dsh-codex-auth` | `11.2.5` | 使用 ChatGPT 账号登录 Codex，并接入模型、用量和图片输入能力 | [Codex Auth](/plugins/dsh-codex-auth) |
| `@tnnevol/dsh-opencode` | `11.2.5` | 使用 OpenCode Console 账号登录，接入 OpenCode Console（按量）与 Go（套餐）模型 | [OpenCode](/plugins/dsh-opencode) |
| `@tnnevol/dsh-zcode` | `11.2.5` | 使用 ZCode 账号登录，接入 ZCode Start Plan 模型 | [ZCode](/plugins/dsh-zcode) |
| `@tnnevol/dsh-failover-search` | `11.2.5` | 接入 TinyFish 与 Tavily 搜索并按顺序故障转移，支持多账号分摊与用量展示 | [Failover Search](/plugins/dsh-failover-search) |
| `@tnnevol/dsh-midscene` | `11.2.5` | 把 Midscene 浏览器自动化接到 DSH 已有模型，随包提供官方平台技能 | [Midscene Bridge](/plugins/dsh-midscene) |
| `@tnnevol/dsh-semi-ui-showcase` | `11.2.5` | 展示 DSH 主题下的 Semi 组件与交互状态 | [Semi UI 组件总览](/plugins/dsh-semi-ui-showcase) |
| `@tnnevol/dsh-connector` | `11.2.5` | 统一管理技能与 MCP 连接器的市场与已安装资源，按 DSH 官方 MCP 管理器接入 | [连接器](/plugins/dsh-connector) |
| CLI 连接器插件包 | — | 独立插件包 + 官方 cliAccounts 的 CLI 连接器契约与最小示例 | [CLI 连接器插件开发](/plugins/cli-connector) |
| 开源连接器商城 | — | 连接器默认来源：索引格式、校验脚本、镜像配置与贡献方式 | [开源连接器商城](/plugins/connector-market) |

## 在 fnOS 应用中安装

`fn-deepseek-harness` 安装或升级时会自动准备内置插件（[fnOS 系统集成](/plugins/dsh-fnos)）。其他插件可在 DSH 的「插件」页安装，或按各插件页面的命令手动安装：

```sh
dsh plugin --profile web add @tnnevol/dsh-fnos@11.2.5
dsh plugin --profile web add @tnnevol/dsh-failover-search@11.2.5
```

安装后重启 DSH Web profile。手动安装请使用上表列出的精确版本。

## 插件市场

在「插件 → 发现」页添加[插件市场索引](/plugins/market)，即可浏览可用插件并按版本安装。

## 兼容要求

- DSH：`0.4.0-rc.2`
- Node.js：`^24.22.3` 或 `>=26.13.1`

## 相关页面

- [插件使用指南](/guide/plugins)
- [升级与卸载](/guide/upgrade-uninstall)
- [常见问题](/guide/faq)
- 问题反馈：[GitHub Issues](https://github.com/FNOSP/fnos-dsh/issues)
