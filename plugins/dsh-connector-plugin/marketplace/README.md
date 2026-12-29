# dsh-connector-market（连接器商城数据）

DSH 开源连接器商城的索引与校验约定。当前索引随 `@tnnevol/dsh-connector` 插件分发（默认来源 `open-market`），并通过 `DSH_CONNECTOR_MARKET_URLS` 支持 GitHub / Gitee 镜像；独立仓库托管时可直接复用本目录的 `index.json`、`connector-market.schema.json` 与 `scripts/validate-market.mjs`。

## 目录

- `index.json`：连接器索引（MCP 连接器 / 独立 CLI 连接器插件包）
- `connector-market.schema.json`：JSON Schema
- `../scripts/validate-market.mjs`：无依赖校验脚本

## 新增条目

1. 在 `index.json` 的 `entries` 中追加条目，填写 `id`、`kind`、`name`、`summary`、`license`、`provenance`、`security` 等字段。
2. 运行 `node scripts/validate-market.mjs`（在插件包目录下）与 `pnpm --filter @tnnevol/dsh-connector run test`。
3. MCP 条目：`transport` 为 `streamable-http` / `stdio` / `sse`，远程必须给 `url`，stdio 必须给 `command`；不要把令牌写进 `headers`。
4. CLI 连接器：`kind: "cli-plugin"`，给 `packageName`、可选 `version` 与 `program`，并保证插件包已按 `docs/plugins/cli-connector.md` 实现官方 `cliAccounts` 注册。
5. 不收录官方连接器包（dsh-linear / dsh-notion / dsh-tencent-docs / dsh-feishu / dsh-wecom / dsh-dingtalk / dsh-tencent-meeting）与方向不符的插件。

## 镜像

配置 `DSH_CONNECTOR_MARKET_URLS=<GitHub raw>,<Gitee raw>` 后，连接器优先使用远端索引并缓存 6 小时；全部失败时回退上次缓存，再回退内置目录。
