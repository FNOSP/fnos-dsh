# 贡献连接器

本仓库是 DSH 开源连接器商城的索引仓库：`index.json` 是唯一数据源，`scripts/validate-market.mjs` 是校验器，`.github/workflows/validate.yml` 在每次 push / PR 时校验。

## 提交条目

1. Fork 并新建分支。
2. 在 `index.json` 的 `entries` 中新增或修改条目，遵守 `connector-market.schema.json`：
   - 公共字段：`id`（小写字母/数字/连字符，唯一）、`kind`（`mcp` / `cli-plugin`）、`name`、`summary`、`license`、`provenance`、`security`（`unverified` / `trusted` / `warning`）。
   - `mcp`：声明 `transport`（`streamable-http` / `stdio` / `sse`）；远程给 `url`，stdio 给 `command` 及可选 `args` / `env`；`authKind` 可选；不要把令牌写进 `headers`。
   - `cli-plugin`：声明 `packageName`，可选 `version`、`program`；对应的独立插件包必须已按官方 `cliAccounts` 注册（开发规范见主仓库 `docs/plugins/cli-connector.md`）。
3. 运行 `node scripts/validate-market.mjs` 与（若在本目录内）`node scripts/validate-market.mjs index.json`。
4. 提交 Pull Request，按模板填写来源、许可证与确认项。

## 收录范围

收录第三方 / 社区的远程与 stdio MCP 连接器，以及独立的 CLI 连接器插件包。不收录 DSH 官方连接器包（`dsh-linear`、`dsh-notion`、`dsh-tencent-docs`、`dsh-feishu`、`dsh-wecom`、`dsh-dingtalk`、`dsh-tencent-meeting`），也不收录方向不符的插件（把 DSH 暴露为 MCP server、手机端连接、模型 provider）。

## 安全与许可证

- 许可不明写 `NOASSERTION`；AGPL 等强 copyleft 与无许可证来源需单独评审，默认不收录。
- 条目不得包含凭据、令牌、私有回调地址或内网地址。
- 新条目的 `security` 默认为 `unverified`；人工复核授权方式、凭据处理与回调边界后才可改为 `trusted`。
- 候选仓库的调研记录与排除原因见主仓库 `plugins/dsh-connector-plugin/marketplace/CANDIDATES.md`。

## 发布流程

维护者合并 PR 后，将 `index.json` 同步到 GitHub 主仓与 Gitee 镜像；`@tnnevol/dsh-connector` 可通过 `DSH_CONNECTOR_MARKET_URLS` 按顺序读取这些镜像。每个正式条目需有验证证据（搜索到安装到可用的记录）后，才从候选状态进入正式目录。
