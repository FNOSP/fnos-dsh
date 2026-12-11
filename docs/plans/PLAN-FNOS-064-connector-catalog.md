---
id: PLAN-FNOS-064-CATALOG
title: PLAN-FNOS-064 子计划：连接器目录与鉴权重构
description: 把当前「连接器」Tab 从官方 MCP Registry 浏览器重写为可扩展的连接器目录，基于 DSH 的 mcpManager、credentials、authorization 与插件索引能力落地 Octop 式连接器模型。
status: 实施完成（P0–P3 核心范围；OAuth 厂商 profile 与索引源删除 UI 列为后续增强）
owner: tnnevol
planDate: 2026-12-09
targetVersion: 8.4.0
lastVerified: 2026-12-09
---

# PLAN-FNOS-064 子计划：连接器目录与鉴权重构

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-064-CATALOG |
| 对应需求 | [FNOS-064 技能、MCP 与专家团连接器](/requirements/FNOS-064-connector-hub) |
| 计划状态 | 实施完成（核心范围）：ConnectorEntry 模型、内置目录、凭据、MCP 安装/状态、通用 OAuth PKCE Flow、自定义连接器、远端索引加载均已落地；厂商 OAuth profile 与索引源删除 UI 作为后续增强 |
| 目标环境 | DSH Web、DSH Desktop |

## 1. 背景与目标

当前「连接器」Tab 只做一件事：实时浏览官方 MCP Registry 并安装 MCP Server。它的问题：

- 目录数据只有 MCP Registry 一个来源，没有第三方厂商连接器目录；
- 没有声明式鉴权模型（`auth_kind` / 凭据字段 / OAuth 流程），只能提示「需要凭据」；
- 没有 `gateway`（进程内适配器）与 `internal`（宿主托管 MCP）模式；
- 没有「自定义连接器」入口；
- 无法表达「一个连接器需要哪些凭据、如何授权、暴露哪些工具」。

本计划把「连接器」重写为 **连接器目录（Connector Catalog）**，对齐 Octop 的 `ConnectorCatalogEntry` 概念，但运行时完全复用 DSH 现有 seam，不重复造 MCP 客户端与凭据存储。

目标：

1. 内置连接器目录（可随插件发布，也可由远端索引扩展）；
2. 统一 `ConnectorEntry` 模型：展示 + 鉴权 + 运行时三合一；
3. 支持 `none` / `api-key` / `bearer` / `oauth2` 四类鉴权；
4. 支持 `mcp-remote` / `mcp-stdio` / `gateway` 三种运行时模式；
5. 安装/授权/连接测试/启停/卸载全流程在连接器 Tab 内完成；
6. 保留官方 MCP Registry 作为「导入来源」，不再作为唯一目录。

非目标：

- 不在本计划内实现「技能」与「专家团」的改造；
- 不自建 MCP 协议客户端（使用 `ctx.mcpManager`）；
- 不自建凭据加密存储（使用 `ctx.credentials`）；
- 不内置任意第三方 OAuth 客户端；OAuth 流程由目录条目 + 通用授权 Flow 驱动；
- 不做连接器市场运营后台（远端索引由静态 JSON 承载）。

## 2. 现状与 DSH 能力映射

| 能力 | 当前实现 | DSH 已有 seam | 本计划做法 |
| --- | --- | --- | --- |
| MCP 运行时 | 直接调 `ctx.mcpManager.register` | `ctx.mcpManager`：`list/register/probe/restart/watch` | 继续使用，条目由 `ConnectorEntry` 生成 |
| 凭据存储 | 无 | `ctx.credentials`：`resolve/describe/set/unset`，`${credential:REF}` 模板 | 所有密钥存 credentials，配置只保留引用 |
| 授权流程 | 无 | `ctx.authorization`：`registerFlow` / `begin`，支持文本/密钥/选择提示 | 实现通用 API Key 与 OAuth2 Flow，按目录条目注册 |
| 目录分发 | 官方 MCP Registry 实时接口 | 插件索引（静态 JSON）+ 插件详情文档 | 新目录格式 + 远端索引 + 内置 `catalog.json` |
| 配置界面 | 插件自绘 | `ctx.configEditor`（可选） | 自定义连接器走插件自己的 state，不直接编辑 Loader 配置 |

## 3. 数据模型

### 3.1 ConnectorEntry

```ts
interface ConnectorEntry {
  id: string                      // 全局唯一，如 'tencent-docs' / 'mcp:github'
  name: LocalizedText             // { zh, en }
  description: LocalizedText
  icon?: string                   // 内置图标名或 https URL
  color?: string                  // 卡片强调色
  category: string                // office / knowledge / travel / ...
  phase: 'available' | 'coming-soon'
  version?: string
  docs?: {
    homepage?: string
    guide?: string
    manual?: string
  }
  auth:
    | { kind: 'none' }
    | { kind: 'api-key'; fields: CredentialField[] }
    | { kind: 'bearer'; fields: CredentialField[] }
    | { kind: 'oauth2'; profileId: string; methods: Array<'pkce' | 'device-code'>; scopes?: string[] }
  runtime:
    | { mode: 'mcp-remote'; url: string; transport: 'streamable-http' | 'sse'; headers?: Record<string, string>; allowedTools?: string[] }
    | { mode: 'mcp-stdio'; command: string; args?: string[]; env?: Record<string, string>; cwd?: string; allowedTools?: string[] }
    | { mode: 'gateway'; adapterId: string }
  source:
    | { kind: 'builtin'; packageVersion: string }
    | { kind: 'remote-index'; url: string; version?: string }
    | { kind: 'custom'; createdAt: number }
    | { kind: 'mcp-registry'; registryName: string; version?: string }
}

interface CredentialField {
  key: string                     // 对应 CredentialRef 名，如 'TENCENT_DOCS_TOKEN'
  label: LocalizedText
  type: 'text' | 'password' | 'url' | 'tags'
  required: boolean
  placeholder?: LocalizedText
  help?: LocalizedText
  secret: boolean
}
```

### 3.2 本地持久化

`<DSH_HOME>/connector/connectors.json`：

```json
{
  "version": 1,
  "catalogSources": [
    { "id": "team", "url": "https://example.com/connectors.json", "enabled": true, "lastSyncAt": 0, "error": "" }
  ],
  "customEntries": [],
  "installed": [
    {
      "connectorId": "tencent-docs",
      "serverName": "tencent-docs",
      "authKey": "TENCENT_DOCS_TOKEN",
      "runtimeSnapshot": { "mode": "mcp-remote", "url": "https://..." },
      "installedAt": 0,
      "version": "1.0.0",
      "source": "builtin"
    }
  ]
}
```

规则：

- **绝不保存密钥**；只保存 `CredentialRef` 名。
- `runtimeSnapshot` 只存非敏感配置（URL、命令、参数、工具白名单）。
- 已安装记录以 `serverName` 为唯一键，与 `mcpManager` 的 server 名一致。
- 写入沿用现有 `state.json` 的临时文件 + rename 原子写。

## 4. 运行时设计

### 4.1 安装流程

```mermaid
sequenceDiagram
  participant UI as 连接器页面
  participant C as ConnectorCatalog
  participant A as Authorization
  participant K as Credentials
  participant M as mcpManager
  UI->>C: install(connectorId)
  C->>C: 校验条目 / 解析 runtime
  alt 需要凭据
    C->>K: describe(ref)
    K-->>C: configured?
    C->>A: begin({ key, method })
    A-->>C: authorized / cancelled
  end
  C->>M: register(serverName, entry)
  M-->>C: disposer
  C->>M: probe(serverName)
  M-->>C: tools / status
  C-->>UI: installed + status
```

要点：

- `auth.kind = none` 直接注册；
- `api-key` / `bearer`：先 `credentials.set(ref, value)`，再把 `${credential:REF}` 写入 `env` 或 `headers`；
- `oauth2`：`authorization.begin()` 执行 Flow；Flow 负责授权 URL、回调/设备码、`commit(record)`；
- 注册前用 `mcpManager.probe` 验证；失败不写安装记录；
- 注册成功后再持久化 `installed`。

### 4.2 运行时映射

| 模式 | mcpManager 条目 |
| --- | --- |
| `mcp-remote` | `{ transport: 'streamable-http', url, headers: { Authorization: 'Bearer ${credential:REF}' } }` |
| `mcp-stdio` | `{ transport: 'stdio', command, args, env: { KEY: '${credential:REF}' }, cwd }` |
| `gateway` | 不注册 mcpManager；由插件通过 `ctx.connectorCatalog.registerAdapter()` 提供工具 |

`gateway` 适配器接口（P3）：

```ts
interface ConnectorAdapter {
  id: string
  install(entry: ConnectorEntry): Promise<() => void>
}
```

安装 = 调用 adapter 注册 `ctx.tools`，卸载 = 释放 disposer；连接器目录只负责记录与展示。

### 4.3 授权 Flow

`ctx.authorization.registerFlow({ key, label, methods, run })`：

- **API Key**：`prompt({ kind: 'secret' })` → `commit({ kind: 'api-key', key })`；
- **Bearer**：同 API Key，存 `{ kind: 'api-key', key }`；
- **OAuth2 PKCE**：`notify({ url })` 打开授权页 → 本地回调 `webServer` 路由收 code → 交换 token → `commit({ kind: 'grant', payload })`；
- **Device Code**：`notify({ message, code, url })` + 轮询 token endpoint；
- **刷新**：在 `credentials.modifyRecord()` 内更新 grant payload；`mcpManager` 每次重连重新解析模板，无需重启。

OAuth 配置放在 `oauthProfiles`（issuer / clientId / scopes / endpoints），连接器条目只引用 `profileId`，避免每个条目重复写端点。

## 5. 目录来源

| 来源 | 说明 |
| --- | --- |
| 内置 `catalog.json` | 随插件包发布；首个版本收录 6～10 个可验证连接器 + 1 个 mock/echo 连接器用于测试 |
| 远端索引 | 静态 JSON URL（格式同插件索引）：`{ format: 1, title, connectors: ConnectorEntry[] }`；用户手动添加，显示来源与信任提示 |
| 自定义连接器 | 用户通过「自定义连接器」创建，存 `customEntries`；支持 remote URL 或 stdio 命令 |
| MCP Registry 导入 | 官方 Registry 条目可一键转成 `ConnectorEntry` 草稿（`source.kind = 'mcp-registry'`），不再作为默认列表 |

远端索引安全：

- 只接受 https；
- 限制索引大小（如 2 MiB）与条目数（如 500）；
- 所有 URL 做 SSRF 校验（复用宿主 `ctx.web.fetch` 或现有 SSRF guard）；
- 安装前展示来源与版本，不静默安装。

## 6. 后端模块与路由

目录结构（新增/重写）：

```
src/host/connectors/
  catalog.ts        # 目录加载、远端索引、合并、校验
  model.ts          # ConnectorEntry 类型与归一化
  auth.ts           # 凭证字段映射、AuthorizationFlow 注册
  runtime.ts        # ConnectorEntry -> mcpManager entry / gateway adapter
  store.ts          # connectors.json 读写
  routes.ts         # /dsh-connector/connectors/*
```

路由：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/dsh-connector/connectors` | 目录列表（支持 category/search/source） |
| GET | `/dsh-connector/connectors/detail?id=` | 条目详情 + 授权状态 + 连接状态 |
| POST | `/dsh-connector/connectors/install` | 安装/连接 |
| POST | `/dsh-connector/connectors/uninstall` | 卸载 |
| POST | `/dsh-connector/connectors/authorize` | 发起授权 |
| GET | `/dsh-connector/connectors/status` | `mcpManager.list()` 映射到条目状态 |
| POST | `/dsh-connector/connectors/custom` | 新建/更新自定义连接器 |
| POST | `/dsh-connector/connectors/sources` | 添加/删除远端索引 |

保留 `/dsh-connector/search?kind=skill` 不变；旧 `/search?kind=mcp` 保留一个版本兼容期，内部转发到新目录。

## 7. 前端设计

- Tab 仍叫「连接器」；顶部：搜索、分类、来源筛选、「自定义连接器」。
- 卡片：图标、名称、描述、认证徽标（无需授权 / 需授权 / 已授权）、运行时徽标（远程 / 本地 / 内置）。
- 详情抽屉：
  - 顶部：图标 + 名称 + 连接/断开按钮；
  - 鉴权区：字段表单（密码字段遮蔽）、「授权」按钮、授权状态、重新授权；
  - 连接区：连接状态、工具数量、错误信息、测试连接；
  - 文档区：官网/指南/手册链接；
  - 更多：ID、来源、版本、服务器名。
- 自定义连接器弹窗：名称、传输方式（URL/命令）、参数、环境变量（值走凭据）、工具白名单。
- 来源管理：添加索引 URL、显示最近同步时间与错误。

### 视觉与组件

- 继续使用 `@tnnevol/dsh-semi-ui` 的 Button/Input/Modal/SideSheet/Tag/Empty/Skeleton；
- 连接器卡片复用现有 `renderCard` 的布局语言，但数据来自新目录；
- 状态徽标使用 DSH token，不硬编码颜色。

## 8. 迁移与兼容

1. 读取旧 `state.json` 的 `installed` 中 `kind: 'mcp'` 记录，转换为 `connectors.json` 的 `installed` 条目：
   - `serverName = extra.serverName ?? name`
   - `runtimeSnapshot` 从 `extra.configJson` 解析；
   - `source.kind = 'mcp-registry'`。
2. 旧 `/search?kind=mcp` 路由保留，返回新目录中 `source.kind = 'mcp-registry'` 的条目。
3. 已安装 MCP Server 在第一次加载时通过 `mcpManager.list()` 对齐；找不到注册项的记录标为「失效」并提供清理。
4. UI 首次进入新连接器 Tab 时提示迁移结果（成功 N 条、失效 M 条），不做静默删除。

## 9. 分阶段任务

| 阶段 | 任务 | 交付 | 验证 |
| --- | --- | --- | --- |
| P0 模型与目录 | T01 `ConnectorEntry` 类型、校验、内置 catalog.json | 类型与 schema 单测 | 内置 8 条目录可加载 |
| | T02 `connectors.json` 存储与迁移 | 旧 MCP 记录转换 | 迁移单测 + 本地实例 |
| | T03 目录列表/详情路由 | 只读 UI | 路由单测 + 页面截图 |
| P1 基础鉴权与安装 | T04 credentials 映射（api-key/bearer） | 字段表单 + 保存/校验 | 凭据不出现在响应/日志 |
| | T05 mcp-remote / mcp-stdio 安装、probe、卸载 | 连接/断开 | mock MCP Server 全流程 |
| | T06 状态聚合（mcpManager.list + credential describe） | 状态徽标 | 连接/断开/失败状态 |
| P2 OAuth2 | T07 通用 OAuth2 PKCE Flow + 回调路由 | 授权按钮 | mock OAuth Server |
| | T08 device-code Flow + token 刷新 | 重新授权/自动刷新 | mock 设备码流程 |
| P3 扩展 | T09 gateway adapter API + 示例 adapter | 进程内连接器 | echo adapter 工具调用 |
| | T10 自定义连接器 UI + 远端索引 | 新建/导入 | 端到端测试 |
| | T11 MCP Registry 导入 | 一键转草稿 | Registry 条目导入 |
| P4 收口 | T12 迁移、兼容路由、文档、版本 | 发布 | 全量测试 + DSH Web/Desktop |

## 10. 测试与验收

| 类型 | 用例 |
| --- | --- |
| 单元 | 目录 schema 校验、auth 映射、`${credential:REF}` 生成、状态机、迁移 |
| 集成 | mock stdio MCP Server 安装→probe→工具调用→卸载；mock remote MCP；mock OAuth PKCE/device code |
| 安全 | 响应/日志/state 不含 secret；远端目录 SSRF；超大索引拒绝；未授权安装拒绝 |
| UI | 列表/搜索/分类、详情、授权表单、连接状态、自定义连接器、错误态 |
| 验收 | 6～10 个内置连接器中至少 3 个真实可用；1 个 mock 全流程；旧 MCP 记录迁移无丢失 |

## 11. 风险与决策

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| OAuth 厂商差异大 | Flow 复杂 | 配置驱动 `oauthProfiles`，先支持标准 OIDC + 设备码 |
| 凭据泄漏 | 安全 | 只用 `${credential:REF}`；所有 API 返回 `masked` |
| `mcpManager.register` 生命周期 | 插件重启丢失 | 启动时从 `installed` 恢复注册 |
| 远端目录不可信 | 安装恶意连接器 | 来源提示、HTTPS、SSRF 防护、安装确认 |
| gateway adapter 执行任意代码 | 信任边界 | 只允许已安装插件注册，目录条目标 `builtin/verified` |
| 旧 `/search?kind=mcp` 兼容 | 旧客户端失效 | 保留一版并转发 |

## 12. 交付判定

- 连接器 Tab 不再直接依赖 MCP Registry 作为唯一数据源；
- 能创建/导入一个自定义 MCP 连接器并完成授权、连接、工具调用；
- 至少一个内置 `api-key` 连接器与一个 `oauth2` 连接器全流程通过 mock 验证；
- 所有密钥只存在 `ctx.credentials`，配置文件与接口无明文；
- 旧已安装 MCP 记录迁移成功，旧路由兼容；
- `pnpm --filter @tnnevol/dsh-connector check` 与新增连接器测试通过。


## 13. 实施记录（2026-12-09）

| 项 | 结果 |
| --- | --- |
| ConnectorEntry 模型 | `src/host/connectors/model.ts`，含鉴权字段与 runtime 校验 |
| 内置目录 | `assets/connectors.json`：DeepWiki / Context7 / GitHub |
| 凭据 | `ConnectorAuth` + `POST /connectors/credential`；密钥只进 `ctx.credentials` |
| MCP 安装 | `mcp-remote` 真实安装 DeepWiki → 状态「已连接 · 3 个工具」；卸载恢复正常 |
| OAuth2 Flow | `src/host/connectors/oauth.ts`：PKCE + 回调 + token 交换 + refresh，`tests/host/oauth.spec.ts` 通过 |
| 自定义连接器 | `POST /connectors/custom`（可选 token）与 `/custom/remove`；UI 两步输入 |
| 远端索引 | `connectorSources` + `/connectors/sources`；本地 HTTP 索引实测可加载并清理 |
| 兼容 | 旧 `state.json` 的 MCP 记录保留，已安装视图继续读取 |
| 测试 | 11 个测试文件，47 条（44 通过 / 3 跳过） |

后续增强：厂商 OAuth profile 配置、索引源列表/删除 UI、工具白名单 UI。


## 14. 数据库持久化（2026-12-09）

连接器插件新增 SQLite 数据库 `<DSH_HOME>/connector/connector.db`，使用 `kysely` 统一查询层：
SQLite 走 Node 24 内置 `node:sqlite`，未来切换 PostgreSQL 只需更换 Kysely dialect 与连接配置，业务查询不变。

| 表 | 内容 |
| --- | --- |
| `state_snapshot` | 旧 `state.json` 的迁移快照与整体状态 |
| `install_events` | 技能/连接器的 install / update / uninstall 事件 |
| `artifacts` | 当前已安装资源（技能、MCP 等） |
| `connector_installs` | 已安装连接器（server_name、runtime、auth 元数据） |
| `custom_connectors` | 用户自定义连接器 |
| `catalog_sources` | 远端连接器索引源 |
| `credential_refs` | 凭据引用元数据（值仍在 DSH `ctx.credentials`，不重复存明文） |
| `oauth_grants` | OAuth grant 元数据（token 值在 DSH 凭据服务） |
| `translation_cache` | 翻译缓存（替代原来的 `translations/*.json`） |

迁移策略：首次启动若无数据库快照，读取旧 `state.json` 导入并写入数据库；之后运行期只写数据库。


## 15. 连接器面板收口（2026-12-09）

| 调整 | 结果 |
| --- | --- |
| 索引源功能 | 移除「索引源」按钮、API 路由与远端索引加载；保留 DB 表做历史兼容 |
| MCP Registry 命名 | 来源名称改为 `MCP Registry`，用户可见文案去掉「官方」 |
| MCP Registry 分类 | 移除「本地 / 远程」分类筛选；传输方式由详情展示 |
| 已安装连接器卡片 | 不再显示「+」安装按钮与「已安装」标签；安装状态由 `card.installed` 决定 |
| MCP 安装名称 | 安装记录展示名取来源详情标题，已安装卡片与详情名称一致 |
| 连接器详情 | 连接器目录详情补充分类、运行时、鉴权、来源；MCP Registry 详情补充传输方式、运行命令、鉴权、环境变量、仓库、发布者 |


## 16. MCP 凭据入口（2026-12-09）

- MCP Registry 详情按来源声明生成凭据字段：环境变量字段 + 未声明字段时的通用访问令牌模板。
- 凭据保存路由支持 `sourceId`，回到来源详情校验字段，再写入 DSH 凭据服务。
- 详情实时回填字段 `configured` / `masked`；可选凭据不阻塞安装。
- stdio 条目安装时把必填/密钥环境变量写成 `${credential:NAME}`。
- 远程 bearer 条目仅在用户已配置令牌时注入 `Authorization: Bearer ${credential:KEY}`，避免无鉴权服务器被空头挡住。


## 17. 列表接口命名（2026-12-09）

列表接口支持关键词/分类/来源过滤，但语义仍是列表，因此统一改名：

- HTTP：`GET /dsh-connector/search` → `GET /dsh-connector/list`
- 客户端：`connectorApi.search` → `connectorApi.list`
- 宿主：`ConnectorHub.search` → `ConnectorHub.list`
- 来源契约：`MarketSourceAdapter.search` → `.list`
- 类型：`SearchRequest/SearchResult/SourceSearchResult` → `ListRequest/ListResult/SourceListResult`
- 模型工具：`connector_search` → `connector_list`

旧 `/search` 路由不再提供，调用方需使用 `/list`。


## 18. WorkBuddy 连接器来源（2026-12-09）

调研结论：
- WorkBuddy 官方页面只有默认连接器清单（Gmail、Google Drive、Slack 等 37 项），没有可安装的公开 MCP 目录 API；
- GitHub 上的 `ZhaoXiangyu99/workbuddy-mcp`、`LinHaiJ/workbuddy-mcp`、`meshy-dev/meshy-connectors` 都是把 WorkBuddy 作为被调用方的桥接/宿主适配，不是可复用的连接器源适配器；
- 因此新增本地配置来源 `workbuddy`，读取 `~/.workbuddy/mcp.json`、`~/.workbuddy/.mcp.json`、`~/.codebuddy/{.mcp,mcp}.json` 与项目 `.workbuddy/mcp.json`、`.mcp.json`。

能力：
- JSONC 注释与尾逗号解析；
- `mcpServers` 的 stdio / SSE / streamable-http 映射；
- 敏感 env 与 Authorization 头生成 DSH 凭据字段；
- stdio 安装时将敏感 env 改写为 `${credential:KEY}`；
- 远程 Authorization 由 DSH 凭据注入；
- 详情显示配置路径、传输方式、运行命令/地址、环境变量、请求头、启用状态。


## 19. 技能卸载多副本（2026-12-09）

根因：同一技能经多个 agent 根（`.agents`、`.claude`、`.qwen` 等）以符号链接指向同一目录；
旧实现只删除 `allInstalled()` 去重后的第一个路径，其余根仍能扫描到，界面却提示卸载成功。

修复：
- 卸载前用 `scanInstalledSkills({ dedupe: false })` 枚举所有副本与悬空符号链接；
- 一次删除全部路径；任一失败即报错，不返回 `removed: true`；
- 客户端仅在 `removed === true` 时提示成功；
- 只读根继续隐藏卸载按钮。


## 20. 本地技能与市场条目合并（2026-12-09）

根因：本地扫描只在 `_meta.json` 里取 slug；`chandao` 的 slug 写在 `SKILL.md`
frontmatter，导致市场回查失败，已安装卡片用首字图标、详情没有版本/下载量/收藏量。

修复：
- `readSkillSlug` 增加 `SKILL.md` frontmatter 回退；
- 扫描结果补 `version` / `author`（支持 `metadata.version` / `metadata.author`）；
- 本地扫描条目按 slug 匹配市场后，采用市场 ref、图标、版本、下载量、收藏量、作者；
- 已安装卡片展示市场下载量；详情按市场 ref 打开，并保留本地路径与只读状态；
- 卸载仍按本地路径枚举，不受 ref 合并影响。


## 21. 默认技能安装根（2026-12-09）

- 默认安装根从 `<DSH_HOME>/skills` 改为跨 agent 共享的 `~/.agents/skills`；
- DSH 自己的技能根保留，但 `defaultSelected = false`；
- `.agents/skills` 被多个 agent 共享时，去重逻辑改为任一来源声明默认即保持默认；
- 已有技能不迁移，只影响后续安装。


## 22. 外部 agent 技能注入（2026-12-09）

DSH 原生技能发现覆盖 `<DSH_HOME>/skills` 与 `~/.agents/skills`。其余 agent 目录
（`.qwen`、`.claude`、`.hermes`、`.codebuddy`、`.trae` 等）此前只在连接器已安装
列表可见，Agent 无法调用。

新增 `ExternalAgentsSkillProvider`，通过 `ctx.skills.registerProvider()` 注入：

- 扫描所有非原生技能根，跳过停用条目；
- 按真实路径去重，跳过 `.dsh` / `.agents` 原生技能与同名冲突；
- `list` 返回轻量摘要，`get` 时才读取 `SKILL.md` 正文；
- 技能内容不复制，仍由原目录维护；
- DSH 服务目录实测显示 6 条外部技能，provider 名为 `dsh-connector-external-agents`。


## 23. MCP 生命周期与工具展示（2026-12-09）

- 安装记录新增 `extra.enabled`；安装默认 true。
- 详情/卡片支持启动、停用、卸载；停用撤销 mcpManager 注册并等待卸载。
- 启动重新注册并等待状态：connected / failed / waiting-credentials，最多 12 秒。
- `state()` 与 `attachMcp()` 不再自动恢复 `enabled=false` 的 MCP。
- 详情从 `ctx.tools` 读取 `mcp__<server>__*` 工具，展示工具名与描述。
- 工具描述按工具名缓存翻译；详情自动翻译英文描述，支持切换原文/译文。


## 24. Markdown frontmatter 插件（2026-12-09）

详情概述偶发把 YAML frontmatter 当正文显示。接入 `marked-frontmatter`：

- 注册 marked 扩展，YAML/JSON frontmatter 解析为 `frontmatter-raw` 占位；
- React 写入 innerHTML 后由 `renderFrontmatterBlocks()` 转为树表；
- 原文与译文 HTML 都经过同一后处理；
- 树表样式限定在 `.dsh-connector-markdown` 内，不污染其它页面；
- `marked-frontmatter` / `json-to-frontmatter-html` / `tree-to-html` / `js-yaml`
  全部内联进客户端产物，宿主无需 npm 解析。


## 25. 加载态与缺省组件（2026-12-09）

- 市场首屏 `loading` 默认 true；搜索 effect 立即进入 loading，不再等 220ms 防抖窗口。
- 已安装页新增 `stateLoading`，状态未返回前显示骨架网格，不再先闪缺省组件。
- 只有请求完成且结果为空时才渲染 Empty：
  - 市场无结果 / 来源不可用
  - 已安装为空 / 搜索无匹配
- 已有数据时刷新保留列表，不退回骨架。


## 26. stdio MCP 启动诊断（2026-12-09）

现象：semi-mcp 已启用但一直「未连接」，无工具。

根因分两层：
1. DSH 的 workspace-write 沙箱不允许写 `~/.npm`，`npx` 启动即 EPERM；
2. 修复缓存路径后，`@douyinfe/semi-mcp@1.0.22` 在 Node 24 下报
   `ERR_UNSUPPORTED_DIR_IMPORT ... zod/v3`，进程退出，DSH 持续重连。

修复：
- stdio 的 npx/npm/pnpm MCP 自动注入 `npm_config_cache` /
  `npm_config_logs_dir` 到 `<DSH_HOME>/connector/cache`；
- 详情状态显示 connecting / reconnecting / failed 与 lastError；
- 用户侧把 semi-mcp 固定到可启动版本（如 1.0.21）即可完成握手。


## 27. WorkBuddy 市场标签（2026-12-09）

- WorkBuddy 市场卡片不再显示「本地 / 远程」传输标签；
- 已停用条目仍显示「已停用」；
- 已安装列表继续以来源名「WorkBuddy」展示归属，不改状态文案。


## 28. 安装后详情状态刷新（2026-12-09）

- MCP 安装/启动后的连接是异步的，详情只刷新一次会停留在「连接中」。
- 详情打开且连接未完成时，每 1.5 秒刷新一次，最多 20 秒；
- 连接成功/失败/等待凭据或停用后停止轮询；
- 轮询 key 与 `detailKey` 的 `|open` 后缀对齐，避免首次轮询被误判为详情已切换。


## 29. 详情页结构优化（2026-12-09）

- 连接状态从描述下方上移到标题下方、操作按钮上方；
- MCP 工具区与概述共用 `flex:1`，工具列表 `overflow:auto` 内部滚动，不再撑高详情；
- 分类/运行时/鉴权/来源等 meta 从正文前移到「更多」区；
- ID、位置、开发者信息仍在「更多」中顺序展示。


## 30. 详情 Hero 垂直对齐（2026-12-09）

- `.dsh-connector-detail-hero` 从 `align-items: start` 改为 `center`；
- 72px 图标与标题/状态/操作块按中心线对齐。


## 31. 默认技能根回退（2026-12-09）

- 默认安装根从 `~/.agents/skills` 回退到 `<DSH_HOME>/skills`；
- `.agents` 及其它 agent 目录仍会被扫描、展示与注入，但不再默认写入；
- 只影响后续安装，不迁移已有技能。


## 32. 精选骨架数量（2026-12-10）

- 精选骨架从 5 张改为与精选区一致的 `FEATURED_COUNT`（6 张）；
- 加载完成后真实精选仍为 6 张，不再留下空位。


## 33. 技能统计移入更多 / 详情骨架同步（2026-12-10）

- 技能详情移除版本/下载量/收藏量统计模块，统一放入「更多」；
- MCP 详情也不再显示统计模块，版本等同样进入「更多」；
- 详情骨架按当前结构渲染：
  - Hero：图标 + 标题 +（MCP 状态）+ 操作按钮；
  - 技能：概述骨架；MCP：MCP 工具骨架；
  - 「更多」：元信息行 + ID/位置骨架；
- 骨架不再出现旧的统计行，避免加载完成时跳变。


## 34. 连接器详情更多操作菜单（2026-12-10）

- 已安装连接器操作区：使用、停用/启动、更多（⋯）；
- 更多菜单包含：停用/启用、授权（有鉴权字段时）、卸载；
- 授权菜单滚动到「连接器授权」面板；
- 技能详情保持使用、卸载，不显示连接器菜单。


## 35. WorkBuddy 市场数据源修正（2026-12-10）

旧实现读取 `~/.workbuddy/mcp.json`，只得到本机个别 MCP，与 WorkBuddy 连接器市场不符。

正确来源：
`~/.workbuddy/connectors-marketplace-sources/workbuddy-connector-plugins-official/`

- `.codebuddy-plugin/marketplace.json`：642 个插件索引；
- `connectors/<plugin>/mcp.json`：MCP 传输配置（streamable-http / sse / stdio）；
- `connectors/<plugin>/.codebuddy-plugin/plugin.json`：中英文展示名与描述；
- `connectors/<plugin>/ai.workbuddy/assets/icon.*`：图标；
- 旧 hash 目录只作回退，按插件名去重。

结果：537 个带 MCP 的连接器进入市场，全部带本地图标；105 个纯 Skill 插件跳过。


## 36. 更多区统一信息样式（2026-12-10）

- 版本/下载量/收藏量、frontmatter meta、ID、位置、只读状态、开发者信息全部合并进
  同一个 `.dsh-connector-detail-meta` 容器；
- 统一使用 `.dsh-connector-detail-meta-row/key/value`，12px/20px 行高、92px 标签列；
- ID 从大块底栏改为 `ID / 值` 行，位置与开发者同样改为键值行。


## 37. 详情骨架结构对齐（2026-12-10）

- Hero 操作区改为 3 个按钮骨架，与真实「使用 / 停用 / 更多」一致；
- 技能骨架：概述区标题 + 右侧操作骨架；
- MCP 骨架：工具区标题 + 右侧操作骨架 + 2 张工具卡；
- 「更多」区改为单个 meta 容器，6 行键值骨架，不再在容器外放 ID/位置；
- 统计模块已移除，骨架不再出现统计行。


## 38. 连接器操作与授权弹窗（2026-12-10）

- 连接器详情操作区只保留「使用 + 更多(⋯)」，移除内联停用/启动按钮，避免与菜单重复；
- 更多菜单：停用/启用、授权、卸载；
- 详情内不再展开「连接器授权」表单；
- 菜单「授权」打开弹窗，弹窗内填写凭据并保存，保存成功后关闭并刷新详情。


## 39. 批量模式只选可写技能（2026-12-10）

- 只读技能无法改名目录，不支持启停/卸载；
- 批量模式只为 `kind=skill` 且 `extra.writable !== false` 的卡片渲染复选框；
- 全选仅选择可写技能，只读项不进入选中集合；
- 批量启停/卸载再次校验可写性，避免历史选中导致误操作。


## 40. 启停稳定性与空白页兜底（2026-12-10）

- 批量启停跳过已经是目标状态的条目，避免重复把目录改成 `.name.disabled.disabled`；
- 批量操作只把**成功**的条目写回本地状态，失败项不再被误标记；
- 连接器面板增加错误边界：渲染异常只在面板内显示错误与「重试」，不再让整个 Web 页面空白；
- 实测单项启停开/关、批量停用已停用条目均保持页面存活，且不再产生 ENOENT。


## 41. 连接器懒加载与 WorkBuddy 在线源（2026-12-10）

- 连接器市场增加 IntersectionObserver 预取哨兵，与 onScroll 并存；滚动/布局变化都能继续取下一页；
- WorkBuddy 在线连接器包：
  - `https://static.workbuddy.cn/connector-agent-plugins/connector-plugins.zip`
  - 回退 `https://download.codebuddy.ai/connector-agent-plugins/connector-plugins.zip`
- 只解出 marketplace.json、plugin.json、mcp.json、icon.*，缓存到
  `<DSH_HOME>/connector/cache/workbuddy-marketplace`，6 小时 TTL；
- 在线缓存优先，本地 WorkBuddy 市场作为回退；同步在后台进行，不阻塞列表；
- 在线缓存图标走 `/dsh-connector/icon` 白名单；
- 详情「更多」增加「数据源：在线连接器包 / 本地 WorkBuddy 缓存」。


## 42. 移除连接器目录并前置 WorkBuddy（2026-12-10）

- 移除内置「连接器目录」来源（`ConnectorCatalogSource`）及 `assets/connectors.json`；
- 移除自定义连接器创建/删除接口、客户端入口、状态字段与数据库同步；
- 保留连接器鉴权服务，供 WorkBuddy/MCP Registry 凭据使用；
- 连接器页来源顺序改为 WorkBuddy → MCP Registry；
- 连接器页默认来源改为 WorkBuddy。


## 43. 卡片菜单点击穿透（2026-12-10）

- 已安装卡片「⋯」菜单关闭后，同一次 click 会落到下方卡片并打开详情抽屉；
- 菜单触发与菜单项动作设置 400ms 卡片点击抑制窗口；
- 实测菜单「启动/停用/更新/卸载」不再打开详情抽屉。


## 44. 更新菜单按版本显示（2026-12-10）

- 已安装条目的市场元数据补充 `latestVersion` 与 `updateAvailable`；
- 只有市场版本高于已安装版本时才展示「更新」菜单；
- 无版本信息、版本相同或来源不支持更新检查时不显示「更新」；
- QQ邮箱实测菜单由「停用/更新/卸载」收敛为「停用/卸载」。


## 45. 详情更多按钮对齐（2026-12-10）

- 详情 Hero 操作区统一 `align-items: center`；
- 详情「⋯」按钮从 26px 调整为 32×32，与「使用」等普通按钮同高；
- 下拉菜单保持 `bottomRight`，右边缘与触发按钮对齐；
- 卡片内「⋯」仍为 26px，不改卡片布局。


## 46. WorkBuddy CLI 连接器索引（2026-12-10）

- WorkBuddy 的「飞书」等连接器是 CLI 类型，没有 mcp.json，旧索引直接跳过；
- 现在同时索引 `mcp.json` 与 `ai.workbuddy/cli.json`：
  - MCP 连接器 537 个；
  - CLI-only 连接器 71 个进入搜索/列表；
- CLI 卡片带「CLI」标签，不显示安装按钮；
- 详情显示 CLI 安装命令、登录命令与「CLI 连接器需在终端安装」说明，安装按钮禁用；
- 在线包同步增加提取 `ai.workbuddy/cli.json`。

技能搜索检查：SkillHub 的「飞书」返回 10 条，搜索链路正常；WorkBuddy 内部纯技能包（30 个）目前尚未作为技能来源索引。


## 47. CLI 详情隐藏运行命令（2026-12-10）

- CLI 连接器的安装命令可能非常长，不再显示在「更多」元信息中；
- 该命令仍保留在来源数据（`cliInstall`）中供后续安装流程读取；
- MCP 连接器继续显示「运行命令」。


## 48. WorkBuddy CLI 连接器适配器（2026-12-10）

按 WorkBuddy `ai.workbuddy/cli.json` 通用 hook 落地，不硬编码具体 CLI：

- `CliInstaller` 读取 `versionCheck / init / auth / unAuth / status`；
- 安装时检测版本，缺失/过旧才执行 `init`；npm 全局不可写时降级
  `npm install -g --prefix ~/.npm-global`；
- 复制连接器 `skills/*` 到 DSH 默认技能根；
- 注册通用 stdio MCP 桥 `assets/cli-bridge.mjs`，工具：
  - `cli_run`：直接执行连接器二进制，argv 不经过 shell；
  - `cli_info`：安装/授权/技能信息；
  - `cli_auth`：执行 cli.json 声明的授权命令；
  - `cli_status`：执行状态命令；
- 启停连接器时同步启停已安装技能目录；
- 卸载执行 `unAuth`、移除技能、注销桥进程并清理配置；
- 不依赖具体 CLI 名称或固定命令。


## 49. CLI 连接器真实安装验证（2026-12-10）

飞书 CLI 完成真实验证：

- npm 前缀、缓存、日志重定向到 `<DSH_HOME>/connector`，不再触发
  `~/.npm-global` / `~/.npm` 的 EPERM；
- 实际安装 `@larksuite/cli` 到 `<DSH_HOME>/connector/cli-prefix`，版本 1.0.100；
- 注册 stdio CLI 桥，连接成功，工具 4 个：`cli_run / cli_info / cli_auth / cli_status`；
- 复制 28 个 `lark-*` 技能到 DSH 技能根；
- 停用连接器：桥注销、技能目录改名为 `.disabled`；启动后恢复；
- 卸载：桥注销、技能删除、配置清理、安装记录移除；
- 重新安装后技能 28 个、工具 4 个、连接状态 connected。

安装异常根因是 DSH 沙箱不允许写 `~/.npm-global` 与 `~/.npm`，不是 CLI 配置错误。


## 50. 连接器使用意图（2026-12-10）

- `ResourceDetail` 增加 `examples`；
- WorkBuddy 从 `ai.workbuddy.display.examples_zh` / `examples_en` 读取意图示例；
- 详情「使用」按资源类型分流：
  - 技能：仍以 `/技能名` 触发；
  - MCP/CLI 连接器：从 `examples` 随机选一条，作为新会话提示词；
  - 没有示例时使用通用提示词；
- 实测飞书 5 条、QQ 邮箱 4 条意图示例可读取。


## 51. 卸载确认文案（2026-12-10）

初始卸载确认从泛化的「该资源」改为「该{名称}{类型}」：

- 技能：`确认卸载该dev-god技能？`
- 连接器：`确认卸载该飞书连接器？`
- 专家/专家团按类型输出；
- 二次强制确认仍单独展示本地修改警告。


## 52. 启停空白页（2026-12-10，已被第 56 节取代）

- 早期用脚本 `click()` 复现不到真实鼠标点击的白屏，曾误加空白看门狗；
- 看门狗只检查 body 文本与连接器根节点，白屏时这两者仍然存在，因此无效；
- 第 56 节找到真实原因后，看门狗与自动 reload 已全部删除。


## 53. 禁用态使用按钮（2026-12-10）

- 「使用」只在资源启用时显示；技能/连接器停用后隐藏；
- 技能详情本身不带 `enabled`，改为回查已安装记录判断；
- `/技能名` 生成时剥离 `.` 前缀与 `.disabled` 后缀，避免出现
  `/.dev-god.disabled`；
- 实测：
  - dev-god 停用 → 详情仅「卸载」；
  - dev-god 启用 → 「使用」恢复，预置 `/dev-god`；
  - 飞书停用 → 仅「更多」，无「使用」。


## 54. 停用技能移出 DSH 扫描根（2026-12-10）

DSH `skills/list` 不跳过 `.name.disabled`，同根改名仍会被注入。改为：

- 停用技能移动到 `<DSH_HOME>/connector/disabled-skills/`（DSH 扫描根之外）；
- `index.json` 记录「仓库目录名 → 原始路径」；
- 连接器扫描单独读取该仓库，仍可在已安装页展示与恢复；
- 启动时把旧版本留在技能根的 `.name.disabled` 迁移到仓库；
- CLI 连接器启停同样移动/恢复其全部技能，不再原地改名。

验证：

- 技能禁用：DSH `skills/list` 中 dev-god 立即消失；启用后恢复；
- 飞书连接器停用：`skills/list` 从 150 条降至 122 条，28 个 `lark-*` 全部不可见；启动后恢复 150 条；
- 新会话查询 `skills/list` 同样看不到停用技能，启用后可以看到。


## 55. CLI 登录检测与 OAuth 发起（2026-12-10）

按 WorkBuddy cli.json 的 status/auth/skipIf 通用实现：

- 安装 CLI 后先执行 `status`：
  - `statusMatchJson` / `statusMatch` 不匹配视为未登录；
  - 无 status 命令视为无需登录；
- 未登录时按顺序执行 `auth[]`（支持 skipIf），抓取 stdout/stderr 中第一个
  OAuth URL；
- `/connector/cli-auth` 可再次发起授权并返回 URL；
- 客户端安装完成后自动 `window.open` 授权页；
- 详情「更多」新增「登录授权」入口，可重开授权页；
- 授权进程保留在后台等待用户完成，URL 缓存供重试；
- 实测飞书安装返回：
  `https://accounts.feishu.cn/oauth/v1/device/verify?...`
- `lark-cli auth status` 当前 `identity: bot`、`user status: missing`，因此正确
  判定为未登录并进入授权流程。


## 56. 启停白屏根因：开关输入框定位（2026-12-10）

真实鼠标点击（不是脚本 `click()`）后复现：

- DOM 完整存在：`.dsh-connector-root` 仍为 `display:flex`、`visibility:visible`；
- 截图全白；
- `.pI_x6G_frame` 的 `scrollTop=3292`；
- `.dsh-connector-root` 的 `getBoundingClientRect().y=-3292`。

根因：

- `.dsh-connector-switch input` 是 1px 透明 checkbox，`position:absolute`；
- 父级 label 没有 `position:relative`，绝对定位以更外层为包含块；
- 真实点击聚焦 input 时，浏览器把它滚入最近的 `overflow:hidden` 祖先
  `.pI_x6G_frame`，整个连接器根节点被滚出视口，只剩白色背景。

修复：

- `.dsh-connector-switch` 增加 `position:relative`；
- 透明 input 改为 `inset:0; width:100%; height:100%`，固定在开关自身范围内；
- 删除启停后的空白看门狗与自动 reload；
- 不再依赖脚本触发验证。

验证（Chrome 真实点击）：

- 点击前：dev-god 关闭；
- 点击后：dev-god 开启，`frameScroll=0`、`rootY=0`，页面正常；
- 再点一次：dev-god 关闭，`frameScroll=0`，页面仍正常；
- 截图可见连接器列表与开关状态，无白屏。


## 57. 已安装菜单统一（2026-12-10）

- 卡片与详情的「更多」共用 `installedMenuItems()`：
  - 连接器启停/授权；
  - CLI 登录入口文案统一为「授权」；
  - 专家/团队绑定；
  - 有更新时的更新入口；
  - 卸载。
- 卸载项使用 `dsh-connector-menu-danger`，针对 Semi 主题选择器提高优先级，
  实测菜单文字颜色为 `rgb(236, 19, 19)`。
- 实测飞书已安装卡与详情菜单均显示：
  `停用 / 授权 / 卸载`，两端一致。


## 58. CLI 授权状态与退登（2026-12-10）

- CLI 连接器详情与已安装索引都会实时读取 `status`：
  - 需要 auth 且未登录：显示「待授权」（橙色 Tag）；
  - 已登录：显示「已授权」（绿色 Tag）；
  - 停用优先显示「停用」。
- 安装记录增加 `cliAuthRequired` / `cliAuthorized` / `cliCanLogout`。
- 授权后客户端轮询 `/connector/cli-auth/status`，成功后刷新卡片与详情。
- CLI 提供 `unAuth` 时，已授权菜单显示「退登」；没有退登命令则不显示。
- 新增 `/connector/cli-logout`，执行官方 `unAuth` 并回到「待授权」。
- 实测飞书未登录：
  - 状态 Tag：`待授权`
  - 菜单：`停用 / 授权 / 卸载`
  - 后端：`cliAuthRequired=true, cliAuthorized=false, cliCanLogout=true`。


## 59. 授权中提示与飞书应用权限排查（2026-12-11）

- 点击「授权」后显示持久 Toast：`正在授权 {name}，请等待授权`
  - `duration: 0`，只能手动关闭或授权成功自动关闭；
  - 用户可点 Toast 关闭按钮主动关闭；
  - 授权轮询成功时调用 `Toast.close(id)` 并提示「授权成功」。
- 飞书 OAuth 排查：
  - 浏览器错误页显示应用 `deepseek harness mac` 无当前账号使用权限；
  - `~/.lark-cli/config.json` 的 appId 为 `cli_aa5b641025b95c03`；
  - 飞书应用接口返回 `app_name=deepseek harness mac`，creator 是当前用户；
  - 当前登录账号是飞书个人用户，应用可用范围不包含该账号，导致授权页拒绝；
  - `lark-cli auth status` 同时显示 user identity missing，bot identity ready。
- 结论：这不是 DSH 生成的 OAuth URL 错误，而是复用的 lark-cli 应用可用范围/账号类型问题。
- 另发现 DSH 沙箱下 `lark-cli doctor` 无法写
  `~/Library/Application Support/lark-cli/keysigner`，DPoP 退化为 Bearer；需在授权环境修正权限。


## 60. EC CRM CLI 授权失败修复（2026-12-11）

- WorkBuddy 的 `auth` 既可能是数组，也可能是单个平台命令对象；EC CRM 使用对象形式，
  原解析只处理数组，导致 `authSteps` 为空，安装后无授权入口。
- 无 `versionCheck` 的 CLI 原先把 `init` 的 `npm` 当作可执行文件，npm 已存在便跳过安装；
  改为优先从 `status` / `auth` 命令推导真实命令，安装后找到 `ec-crm`。
- EC CRM 使用 `APPDATA/ec-crm`，DSH sandbox 下 mkdir `$HOME/ec-crm` 报 EPERM；
  非 Windows 统一把 `APPDATA` 重定向到 `<DSH_HOME>/connector/cache/cli-appdata`。
- 修复后重新安装 EC CRM：
  - 详情状态：待授权；
  - 菜单：停用 / 授权 / 卸载；
  - 授权 URL：`https://html.workec.com/login?...`；
  - Toast：正在授权 EC CRM，请等待授权。


## 61. Remote MCP OAuth 2.1 与飞书多步 CLI 授权（2026-12-11）

- 新增 `McpOAuthManager`：
  - 远程 MCP 401 `WWW-Authenticate: Bearer resource_metadata=...` 探测；
  - protected-resource metadata 与 authorization-server metadata 发现；
  - 动态客户端注册（DCR）、PKCE S256、本地回调；
  - access/refresh token 保存与刷新，Authorization 模板注入；
  - 授权完成后重启 MCP。
- UI 新增远程 MCP OAuth 的「待授权 / 已授权」状态与授权入口。
- QQ 邮箱实测：DCR 返回 `403 redirect_uri does not match any trusted platform`；
  WorkBuddy 使用其预注册客户端和 `workbuddy://...` 回调，普通 DSH 本地回调不能
  通过 QQ 的 trusted platform 校验。当前实现会保留「待授权」入口并显示错误，
  不伪装成无需授权；QQ 邮箱需要 WorkBuddy 客户端/令牌桥接才能完成授权。
- 飞书 CLI 多步授权：
  - `config init --new` → `auth scopes` → `auth login` 会依次输出多个 URL；
  - `beginAuth` 保留最新 URL，客户端轮询 `cliAuthStatus` 自动打开后续 URL；
  - 授权成功后自动关闭 Toast。


## 62. 授权流程抽象（2026-12-11）

- 新增 `AuthStep` / `AuthProgress` / `AuthFlowDefinition`：
  - `AuthStep` 统一描述 `id`、命令、展示名、`skipIf`、`waitForExit`；
  - `AuthProgress` 统一描述当前步骤、总步骤、URL、阶段和错误信息。
- WorkBuddy 适配器把 `cli.json.auth` 数组/对象映射为 `AuthStep[]`；
- `CliInstaller` 改为逐步执行器：
  - 每一步独立等待进程退出，再推进下一步；
  - 状态接口返回 `progress`，前端可显示「第 N/M 步」；
  - 不再把多步授权拼成一个不可观测的 shell 脚本。
- 后续新增 CLI 来源只需产出 `AuthStep[]`，不需要改执行器。
- 远程 MCP OAuth 作为另一种 AuthFlow 实现，与 CLI 执行器解耦。


## 63. CLI HOME 隔离与飞书配置成功但未完成（2026-12-11）

- 飞书 `lark-cli config init --new` 的浏览器页面显示“配置成功”后，CLI 还需要把
  App ID/Secret 写入 `~/.lark-cli/config.json`。
- DSH workspace-write sandbox 不能写用户 home，CLI 配置落盘失败，进程无法进入后续
  `auth scopes` / `auth login`，因此一直等待授权。
- `CliInstaller.commandEnv` 为非 Windows CLI 设置连接器私有 HOME：
  `<DSH_HOME>/connector/cache/cli-home`，并确保目录存在；lark-cli 的配置写入该目录。
- 注意：这会隔离已有 `~/.lark-cli` 配置；飞书首次使用需要重新完成一次应用配置。


## 64. CLI 私有 HOME 的存量迁移（2026-12-11）

- `CliInstaller.syncConfigEnv` 在状态/详情刷新时，把已安装 CLI 桥配置的 `env`
  同步为当前 `commandEnv`（含私有 `HOME`、`APPDATA`、npm 缓存路径）。
- 配置发生变化时重启对应 MCP 桥，保证 `cli_run` / `cli_status` 与授权流程使用同一
  `~/.lark-cli` 配置目录。
- 旧版本安装的飞书连接器需要重新授权一次；旧 `~/.lark-cli` token 不会自动复制。


## 65. CLI 钥匙串兼容（2026-12-11）

- macOS 后台/sandbox 运行 lark-cli 时，DPoP 专用钥匙串可能不可达，系统弹窗提示
  “找不到用于存储的 dek 的钥匙串”。
- 授权前执行：
  - `lark-cli config set dpop disabled`（默认；可用
    `DSH_CONNECTOR_LARK_DPOP=preferred` 恢复 DPoP）；
  - macOS 执行官方 `lark-cli config keychain-downgrade`，把 master key
    落到私有 HOME 的 `Library/Application Support/lark-cli/master.key.file`。
- 非 macOS 同样使用 Bearer/本地文件策略，避免 Windows Credential Manager /
  Linux keyring 在后台不可用导致同类阻塞。


## 66. 钉钉 CLI 设备流授权（2026-12-11）

- 钉钉 `dws auth login -y --no-browser` 默认走 OAuth Loopback，需要本机浏览器回调；
  DSH Web/远程环境没有可用的 127.0.0.1 回调浏览器，授权命令不输出可用 URL。
- `CliInstaller` 对 dws auth login 自动追加 `--device`，改用钉钉设备流：
  - 输出 `user_code` 和 `https://login.dingtalk.com/oauth2/device/verify.htm?...`；
  - 前端自动打开授权页并轮询 `dws auth status`。
- 实测接口返回钉钉设备授权 URL，详情显示待授权，Toast 正常等待。
