# 连接器候选盘点与首批筛选

盘点时间：2026-12-29。GitHub 仓库星标、许可证、最近推送时间通过 GitHub REST API 现场读取（以数据为准，可能随仓库变化）；能力与授权方式来自仓库描述与 TASK-089.03 的调研记录，标「待核对」的项尚未逐仓库验证 DSH `0.4.0-rc.1` 兼容声明与安装流程。

## 发现渠道

- `dsh-market/dsh-market`（MIT，15.7k★）：DSH 插件市场，作为插件目录与发现入口，不收录为连接器条目。
- `awesome-dsh-plugin/awesome-dsh-plugin`（CC0-1.0，27.2k★）及其 `dsh-plugin-catalog` 索引：按 connector / 连接器筛选出约 41 个相关条目（2026-12-29 记录），作为候选来源；本文件的 GitHub 仓库清单即由此整理。
- GitHub 搜索：`dsh connector`、`deepseek harness connector`、`dsh connector plugin` 与 topic `dsh-plugin`。
- WorkBuddy 在线连接器索引：纯 CLI 条目（如 DOP 数字运营平台、EdgeOne Makers 等，以在线索引为准）在 `0.4.0-rc.1` 下不再由连接器包装成 MCP，需各自封装为独立 CLI 插件包并完成官方 `cliAccounts` 注册后才可收录；本轮没有已发布的 WorkBuddy CLI 插件包，因此首批不收。

## GitHub 候选逐项记录

| 仓库 | 星标 | 许可证 | 最近推送 | 类型与能力（据描述） | 结论 / 排除原因 |
| --- | --- | --- | --- | --- | --- |
| Looori/dsh-connector-hub | 2 | MIT | 2026-12-27 | 连接器面板，精选远程 MCP、OAuth/Key、钥匙串 | 不收录：面板/市场不是连接器条目；作为数据模型参考 |
| double-coding-lab/dsh-connectors | 3 | MIT | 2026-12-28 | 连接器面板，27 个 MCP server + 6 个 CLI 连接器 | 不收录：面板；其内置 MCP/CLI 列表可作为后续条目的候选池，需逐项核对 |
| duhu2000/dsh-mcp-connector | 176 | MIT | 2026-12-29 | MCP 数据市场/管理面板，OAuth、API key、工具搜索 | 不收录：市场/管理面板；参考实现 |
| JoblessJoe/dsh-connectors | 0 | MIT | 2026-12-28 | Claude 风格连接器页，OAuth 2.1+PKCE、自动刷新 | 排除首批：兼容声明为 `<0.4.0`，不满足当前基线；后续升级后再评估 |
| gabrielbav/dsh-workspace | 1 | MIT | 2026-11-26 | 综合插件仓库，含 Connectors（Linear/Jira/Confluence/GitHub/GitLab/Trello） | 不收录：综合包；其中 Linear 与官方 `dsh-linear` 重复，其余能力需拆成独立 MCP 条目后另行提交 |
| elegant01/dsh-mcp-connectors | 1 | Apache-2.0 | 2026-12-27 | 跨 Agent MCP 管理器（读写 DSH/Claude Code/Codex/Cursor/WorkBuddy 配置） | 不收录：管理器与配置迁移工具，不是连接器 |
| myhylijp/my-dsh-connector-hub | 1 | MIT | 2026-12-12 | 连接器面板，增删改 MCP/REST 并初始化探测 | 不收录：面板 |
| li-shaozhe/dsh-chatops-mcp | 0 | MIT | 2026-11-16 | 钉钉/飞书/飞书项目 MCP 工具服务器 + 一键连接面板 | 暂缓：与官方 `dsh-feishu` / `dsh-dingtalk` 能力重叠；若拆出独立 MCP 端点需核对兼容与授权边界 |
| omnimux-ai/omnimux-client | 187 | AGPL-3.0 | 2026-12-29 | 本地 AI 视频工作室，含技能/插件/专家/连接器市场 tab | 排除：AGPL-3.0 且主产品不是连接器 |
| neil-ji/dsh-connector-kit（原 dsh-github-connector） | 0 | 无许可证 | 2026-08-17 | GitHub 连接器 + Web 设置 UI | 排除：无许可证；兼容声明待核对 |
| kaziii/dsh-github-connector | 13 | MIT | 2026-08-17 | GitHub 连接器：一键授权、对话内创建/AI 审查/合并 PR | 候选：许可证清晰、维护较早；但它是 DSH 插件 bundle 而非远程 MCP/CLI 插件包，需先验证 `0.4.0-rc.1` 兼容并明确分发类型，暂不入首批 |
| BuvkB/dsh-ugreen-nas | 14 | MIT | 2026-12-24 | 绿联 NAS OpenCLI 连接器：范围化访问令牌、只读文件/存储/任务/docker 工具 | 候选：设备依赖强，首批不纳入；需要真实 NAS 安全审查与兼容核对 |
| zhengjy01/dsh-notion-connector | 4 | 无许可证 | 2026-09-29 | Notion 连接器（工具 + 设置页） | 排除：无许可证，且与官方 `dsh-notion` 重复 |
| beings-labs/dsh-cloudflare-connector | 4 | MIT | 2026-11-15 | Cloudflare 接入 | 候选下一批：需核对 `0.4.0-rc.1` 兼容、授权方式与凭据处理 |
| yiyunet/dsh-dingtalk-connector | 2 | MIT | 2026-11-09 | 钉钉 AI 表格 10 个工具 + 设置面板 + 定时导出 | 候选下一批：与官方 `dsh-dingtalk` 能力不同；需核对兼容与 OAuth/令牌边界 |
| RogerYu/dsh-viaim-connector | 0 | MIT | 2026-12-29 | viaim 个人上下文，只读 OAuth + MCP | 候选下一批：维护较新；需核对兼容与可用性 |
| lyy-hast/dsh-yapi | 0 | MIT | 2026-12-15 | 无描述 | 待审计：信息不足，不入选 |
| handelxh/dsh-synology-nas | 0 | MIT | 2026-12-27 | 群晖 DSM 只读集成 + 面板 | 暂缓：硬件/平台依赖，需真实设备验证 |
| Arrosam/dsh-fishball | 7 | MIT | 2026-12-29 | 常驻私人助手会话（信息收集与分派） | 排除：不是连接器 |
| jayantTang/DSH_Mobile | 19 | MIT | 2026-12-19 | iPhone 远程使用 DSH（WSS 中转） | 排除：手机客户端，类型不符 |
| Imzl-zl/deepseek-harness-mobile | 9 | MIT | 2026-12-28 | 手机端 App + 电脑侧中转 | 排除：手机连接，类型不符 |
| dsh-market/dsh-market | 15695 | MIT | 2026-12-29 | 插件市场（浏览、搜索、一键安装） | 不收录：发现渠道 |
| awesome-dsh-plugin/awesome-dsh-plugin | 27245 | CC0-1.0 | 2026-12-28 | 插件精选列表/目录（`dsh-plugin-catalog`） | 不收录：发现渠道 |

> 去重：`neil-ji/dsh-github-connector` 已指向 `neil-ji/dsh-connector-kit`，只保留一条。

## 筛选标准

1. **类型相符**：只收连接器本身（第三方 MCP 端点或独立 CLI 连接器插件包）；面板/市场/管理器、DSH-as-MCP-server、手机连接、模型 provider 不收录。
2. **不重复官方**：官方连接器包（`dsh-linear`、`dsh-notion`、`dsh-tencent-docs`、`dsh-feishu`、`dsh-wecom`、`dsh-dingtalk`、`dsh-tencent-meeting`）不再收录；同产品同能力的社区实现视为重复。
3. **许可证**：无许可证排除；AGPL 等强 copyleft 单独评审，首批不收；`license` 无法确认时写 `NOASSERTION` 且只进入候选。
4. **安全与凭据**：条目不得包含凭据、令牌、私有回调或内网地址；授权方式、令牌存储与回调边界未核对的条目标 `unverified`，不标 `trusted`。
5. **维护活跃度与兼容**：最近一年无更新或兼容声明不满足 `0.4.0-rc.1` 的排除/暂缓；入库前必须核对 `engines.dsh` / 兼容声明与实际安装。
6. **平台依赖**：依赖真实硬件（NAS、特定设备）或闭源服务的条目暂缓，需真实环境证据。

## 首批纳入（见 `index.json`）

首批选择 3 个第三方远程 MCP 端点，均不依赖本地运行时或硬件，可直接通过官方 `mcpManager` 注册，且不与官方连接器包重复：

| id | 连接器 | 端点 | 许可 | 风险 / 备注 |
| --- | --- | --- | --- | --- |
| `context7` | Context7 | `https://mcp.context7.com/mcp` | MIT | 第三方托管端点；`security: unverified`；联网与条款需使用前确认 |
| `github` | GitHub MCP Server | `https://api.githubcopilot.com/mcp/` | MIT | 需要 GitHub 授权；安装后由 DSH 官方 mcpManager 处理 OAuth，尚未端到端实测 |
| `deepwiki` | DeepWiki | `https://mcp.deepwiki.com/mcp` | NOASSERTION | 许可证未声明；`security: unverified`；仅用于公开仓库文档查询 |

## 已知限制与后续

- 上述 GitHub 候选大多是 **DSH 插件 bundle**，不是远程 MCP 端点，也不是独立 CLI 连接器插件包；当前商城 `mcp` / `cli-plugin` 两种条目无法直接安装这类插件。后续若纳入，需要评估新增 `dsh-plugin` 条目类型（走官方 `pluginManager.installBundle`）或要求作者提供标准 MCP/CLI 包。
- WorkBuddy CLI 连接器需逐个重制为独立 CLI 插件包（官方 `cliAccounts`）后才能进入商城；`dsh-connector` v11.1.4 起已移除旧 CLI 桥，不再自动分发 WorkBuddy CLI。
- 独立 GitHub / Gitee 商城仓库、Issue/PR 模板与 CI 已在本目录准备好（`LICENSE`、`CONTRIBUTING.md`、`.github/`、`scripts/validate-market.mjs`），待确认对外仓库归属与 Gitee 建库权限后迁移托管并配置镜像地址。
- 首批条目尚未完成「商城搜索 → 安装 → 授权 → 使用」的真实端到端验证。
