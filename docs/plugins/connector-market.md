---
title: 开源连接器商城
description: dsh-connector 的默认连接器来源、索引格式、镜像配置与贡献方式。
---

# 开源连接器商城

`@tnnevol/dsh-connector` 的连接器来源现在默认使用**开源连接器商城**（来源 id `open-market`）。商城索引随插件内置，也可以用环境变量指向 GitHub / Gitee 上的镜像，因此连接器列表不再默认依赖 WorkBuddy 在线源。WorkBuddy 来源仍然保留，但默认停用，可在来源列表里按需开启。

## 收录范围

- 收录：第三方 / 社区的远程 MCP 连接器、stdio MCP 连接器，以及独立的 CLI 连接器插件包（官方 `cliAccounts` 模型，见 [CLI 连接器插件开发](/plugins/cli-connector)）。
- 不收录：已由 DSH 官方连接器包覆盖的 `dsh-linear`、`dsh-notion`、`dsh-tencent-docs`、`dsh-feishu`、`dsh-wecom`、`dsh-dingtalk`、`dsh-tencent-meeting`；方向相反的「把 DSH 暴露为 MCP server」、手机端连接插件、模型 provider 插件。
- 每个条目必须声明来源（`provenance`）与许可（`license`，无法确认时写 `NOASSERTION`）；许可不明、凭据处理不透明或包含 AGPL 等强 copyleft 的条目需单独评审后再收录。`security` 默认为 `unverified`，只有完成人工复核的条目才可标为 `trusted`。

## 首批目录

当前内置目录收录 3 个第三方 MCP 连接器（均为 `unverified`）：

| 条目 | 类型 | 地址 | 许可 |
| --- | --- | --- | --- |
| Context7 | 远程 MCP | `https://mcp.context7.com/mcp` | MIT |
| GitHub MCP Server | 远程 MCP | `https://api.githubcopilot.com/mcp/` | MIT |
| DeepWiki | 远程 MCP | `https://mcp.deepwiki.com/mcp` | NOASSERTION |

CLI 连接器以独立插件包条目（`kind: "cli-plugin"`）收录，安装/启停/卸载走官方 `pluginManager`，账号在对应插件页由官方 `cliAccounts` 管理。

## 数据格式

商城索引是一个 JSON 文件（内置路径：`plugins/dsh-connector-plugin/marketplace/index.json`，JSON Schema：`marketplace/connector-market.schema.json`）：

```json
{
  "schemaVersion": 1,
  "name": "dsh-connector-market",
  "license": "Apache-2.0",
  "entries": [
    {
      "id": "context7",
      "kind": "mcp",
      "name": "Context7",
      "summary": "面向 AI 编程的文档检索 MCP 服务。",
      "transport": "streamable-http",
      "url": "https://mcp.context7.com/mcp",
      "authKind": "none",
      "license": "MIT",
      "provenance": "来源说明",
      "security": "unverified",
      "tags": ["docs", "mcp"]
    }
  ]
}
```

条目公共字段：`id`（小写字母/数字/连字符，唯一）、`kind`（`mcp` / `cli-plugin`）、`name`、`summary`、`description`、`tags`、`category`、`author`、`homepage`、`repository`、`license`、`provenance`、`security`。

- `kind: "mcp"`：`transport`（`streamable-http` / `stdio` / `sse`）；远程条目给 `url`，stdio 条目给 `command`、可选 `args`/`env`；可用 `authKind`、`credentialFields` 声明凭据字段。含 `Authorization` 的 `headers` 不会写入 MCP 配置，令牌统一走 DSH 凭据或官方 MCP OAuth。
- `kind: "cli-plugin"`：`packageName`（必填）、可选 `version`、`program`；清单与注册对象一致性由插件包自身测试保证。

## 校验与贡献

```sh
node plugins/dsh-connector-plugin/scripts/validate-market.mjs
# 或
pnpm --filter @tnnevol/dsh-connector run validate:market
```

检验脚本会检查 `schemaVersion`、必填字段、`id` 唯一性、MCP 传输字段（远程必须有 http(s) `url`，stdio 必须有 `command`）、CLI 插件包名以及 URL 格式。新增条目时：

1. 在 `marketplace/index.json` 的 `entries` 中追加条目，填写来源、许可与类型。
2. 本地运行校验脚本与 `pnpm --filter @tnnevol/dsh-connector run test`。
3. 确认不重复收录官方连接器包，且未包含任何凭据、令牌或私有回调地址。
4. 若条目类型为 CLI 插件包，先在插件包仓库按 [CLI 连接器插件开发](/plugins/cli-connector) 完成契约与单测。

## 镜像与缓存

连接器按顺序尝试 `DSH_CONNECTOR_MARKET_URLS` 中的 http(s) 地址（逗号或空白分隔）：

```sh
export DSH_CONNECTOR_MARKET_URLS="https://raw.githubusercontent.com/ORG/dsh-connector-market/main/index.json,https://gitee.com/ORG/dsh-connector-market/raw/main/index.json"
```

- 远端成功：内存缓存 6 小时，并把索引写入 `$DSH_HOME/connector/cache/marketplace-index.json`。
- 全部镜像失败：回退到上次成功缓存；没有缓存时回退到内置目录，并在来源描述里带上错误信息。
- 未配置镜像：直接使用内置目录，不发起远端请求。

来源本身可在连接器面板按来源启停；单个来源加载失败不会影响其它来源的列表。

## 相关

- [dsh-connector 连接器](/plugins/dsh-connector)
- [CLI 连接器插件开发](/plugins/cli-connector)
