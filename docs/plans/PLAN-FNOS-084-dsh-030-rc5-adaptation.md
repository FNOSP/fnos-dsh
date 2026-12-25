---
title: PLAN-FNOS-084 DSH 0.3.0-rc.5 基线升级
description: 将仓库运行基线、应用安装回调、七个入库插件锚定与受影响契约迁移到 DSH 0.3.0-rc.5，并完成包级、DSH Web、DSH Desktop、真实 NAS 与本地版本收尾。
id: PLAN-FNOS-084
status: completed
owner: tnnevol
targetVersion: 11.0.0
lastVerified: 2026-12-25
---

# PLAN-FNOS-084 DSH 0.3.0-rc.5 基线升级

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-084 |
| 计划日期 | 2026-12-24 |
| 对应需求 | [FNOS-084 DSH 0.3.0-rc.5 基线升级](/requirements/FNOS-084-dsh-030-rc5-adaptation) |
| 计划状态 | 已完成（本地/双客户端、独立版本与最终 FPK；T12/T13 经用户要求的 Chrome MCP 从电脑上传真实 NAS 并通过插件验收） |
| 目标版本 | `11.0.0`（基线变更走 `major`；只在需求收口发版一次） |

## 计划目标

把 `fn-deepseek-harness` 应用、仓库运行/构建环境和七个入库插件从 DSH `0.3.0-rc.2` 迁移到
`0.3.0-rc.5`，落实 FNOS-084-01～06。先固定上游契约与仓库基线，再做有证据的源码适配和全量验证；
随后验收 DSH Web / Desktop 的六个非 fnOS 插件；在真实 NAS 验收正常升级及 fnOS 插件；最后回填文档、
独立版本提交，并保持全部改动仅在本地。

`T01` 是适配范围的证据闸门：逐项登记上游变化是否实际影响本仓库；没有证据的接口不改，
真实不兼容必须修复并回归。范围或事实变化时更新本计划及需求，不回改已完成的历史资料。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 运行基线（变更点） | 根工作区三处 catalog 承载为 `0.3.0-rc.2`，锁文件与已装 CLI 为 rc.2 | 三处承载均为 `0.3.0-rc.5`，锁文件一致，仓库 CLI 输出 rc.5 | 只改 DSH 系列版本；`allowBuilds` 等布尔安装策略不得被改写；重装并全量回归 |
| 应用安装回调（变更点） | `DSH_VERSION=0.3.0-rc.2`、`DSH_MIN_NODE_VERSION=24.22.3` | `DSH_VERSION=0.3.0-rc.5`，Node 门槛维持 `24.22.3` | 安装回调校验实际运行时；不提高或降低 Node 门槛 |
| 插件与开发预设声明（变更点） | 七插件的 `engines.dsh` 与 `compatibility.json` 的 `dshPluginApi.version` 均为 rc.2；仓内纯配置预设有独立 `engines.dsh=rc.2`（FNOS-084-01-AC-03） | 七插件十四处声明均为 rc.5，私有预设单独同步为 rc.5；Node 范围及兼容包列表经核对后更新 | 影响 Web/Desktop/真实 NAS 及本地预设加载；不通过版本豁免绕过 |
| fnOS 客户端会话声明（变更点） | `dsh-fnos` 间接依靠 `ui-session` 传递的 `ctx.sessions` 类型，未声明会话控制器客户端依赖 | `dsh-fnos` 显式声明 `@deepseek-ai/dsh-api-session-controller` 并引入其 `/client` 类型入口；按 sessionId 取得会话作用域的既有行为保留 | 仅补齐类型与兼容包清单；运行时 `sessions` 提供者不变，不增加远程调用或改变 `/fn` 插入逻辑 |
| 共享运行时依赖（变更点） | cordis catalog `^4.2.0`、schemastery `3.20.0`、codex-peer cordis `^4.2.0`，安装图混有旧副本 | 对齐上游 rc.5 已发布的 vendor 版本：cordis `~4.2.1`、schemastery `~3.20.1`；靠 catalog 获取依赖的源码不改字面版；`pi-ai ^1.9.0` 及兼容范围保持已核实一致 | lock/真实安装需单副本核对；影响 Context 声明合并、Schema 校验、三个直接使用 schemastery 的插件及 Codex auth peer 装配 |
| 接口与客户端契约（变更点） | 以 rc.2 导出、工具/宿主/客户端类型与事件、安装期字面量为依据 | 对 rc.3～rc.5 变动逐项判定；必要处做最小适配并保留旧行为 | 潜在影响 Remote、设置、工具注册、流式回复、安装期补丁；以 T01 和真实运行证实 |
| 外部模型与搜索能力（保持） | 六个插件各自的账号、凭据、目录、开关、桥接与主题行为 | 用户可见核心交互保持；宿主升级默认能力只随上游生效，不新增产品配置 | 外部额度或代理不可用单列环境限制，不改由应用新增兜底 |
| 用户资料与数据（保持） | 凭据、配置、会话、工作区、授权目录保存在既有位置 | 正常升级不要求清空、手工迁移或改写个人 profile | 测试专用配置留在非受版本管理区域；验收前检查保留事实 |
| 交付版本与资料（变更点） | 当前 `10.2.1`，应用/插件同号；文档与九语言文案仍标 rc.2 | `11.0.0`，应用/清单/插件/随包资产与文案对齐；测试证据回填 | 先提交功能改动，再单独执行版本命令；仅本地 tag，不推送、不发布 |

```mermaid
flowchart LR
  U["上游 dsh-v0.3.0-rc.5 契约"] --> B["变更点：运行基线三段与锁文件"]
  U --> A["变更点：安装回调与七插件锚定"]
  B --> C["变更点：有证据的最小接口适配"]
  A --> C
  C --> T["类型检查、单测、静态与文档检查"]
  C --> W["DSH Web：六个非 fnOS 插件"]
  C --> D["DSH Desktop：六个非 fnOS 插件"]
  C --> F["x86 FPK：11.0.0 内嵌 rc.5"]
  F --> N["变更点：真实 NAS 正常升级与 fnOS 插件"]
  W --> E["FNOS-084 验收与回填"]
  D --> E
  N --> E
  T --> E
  E --> V["变更点：独立版本提交与本地 v11.0.0"]
```

## 影响范围分析

| 需求功能 | 代码模块 | 配置/数据 | 测试 | 文档 | 目标环境 |
| --- | --- | --- | --- | --- | --- |
| FNOS-084-01 | `pnpm-workspace.yaml`、`apps/fn-deepseek-harness/cmd/install_callback`、七个插件 `package.json` / `compatibility.json`、`packages/dsh-fnos-fpk-preset/package.json`、`pnpm-lock.yaml` | 依赖缓存与安装基线；不迁移用户数据；私有预设不随 FPK 打包 | `fnos-007-baseline.spec.ts`、`preset.test.mjs`、安装回调常量守卫、CLI 版本 | 应用清单与九语言、应用文档、版本规范、插件说明 | 开发工作区、DSH Web/Desktop、真实 NAS |
| FNOS-084-02 | T01 定位的插件源码、`packages/dsh-plugin-kit` / `packages/dsh-semi-ui` / `packages/fnos-gateway` 等实际受影响包 | 一般无持久化格式变化；如发现配置迁移先更新需求和计划并保留旧值 | 定向用例、全仓 typecheck、`turbo run test`、`check --all`、改动 lint、产物锚点 | 实现说明、测试证据 | 开发工作区、DSH Web/Desktop、真实 NAS 安装回调 |
| FNOS-084-03 | 六个非 fnOS 插件宿主/客户端产物与仓库 `.dsh/profiles/web` 测试装配 | `.dsh` 为忽略的本地 profile；不改个人 profile；测试开关只留在该目录 | OpenCode/Codex/ZCode 模型与会话、Failover 搜索开关与联网搜索、Midscene 桥接、Semi 主题 | 测试用例执行结果 | DSH Web（项目 `.dsh`） |
| FNOS-084-04 | 六个非 fnOS 插件在开发态 Desktop 的实体装配与产物 | 上游 `$DSH_DESKTOP_APP_DIR` 只作为开发态壳；项目 `.dsh/profiles/desktop`；测试用户数据隔离；恢复开关 | 同 Web 并检查模型菜单、真实会话、桥接端口、主题往返 | 测试用例执行结果 | DSH Desktop（上游开发态 rc.5） |
| FNOS-084-05 | `tooling/fnos-dsh-cli` 的 FPK 构建、应用清单/生命周期、网关及 fnOS 插件现有实现 | 原有 profile、凭据、授权目录、npm 源、Web 参数与应用数据；升级只走正常应用中心 | FPK 产物/内嵌 tgz 校验、fnos-cli 预演、真实 NAS 可用性检查 | 九语言更新日志、真实验收记录与测试结论 | 真实 fnOS NAS（应用中心） |
| FNOS-084-06 | 版本命令、manifest、i18n、插件 README、`docs/` 及 VitePress 导航 | 仅生成版本提交与本地标签；无远程副作用 | `check --sdd`、`check --i18n`、文档构建、`git diff --check`、版本封存检查 | 本需求、本计划、测试文档、验收记录、索引与侧栏 | 文档站构建环境与本地 Git 仓库 |

## 架构与数据流

```mermaid
sequenceDiagram
  participant H as 上游发布与对照检出
  participant R as fnos-dsh 仓库与插件
  participant B as 构建与安装回调
  participant C as DSH Web 和 Desktop
  participant N as 真实 fnOS NAS
  H->>R: 变更点：rc.2 到 rc.5 的契约差异
  Note over R: 核实影响，同步三段 catalog、安装常量与十四处插件声明
  R->>B: 重装依赖并提供 rc.5 插件产物
  B->>C: 变更点：本地项目 profile 装载六个非 fnOS 插件
  C-->>R: 详情、会话、搜索、桥接、主题与问题证据
  R->>B: 构建含 rc.5 依赖及随包 fnOS 插件的 FPK
  B->>N: 变更点：经应用中心正常升级，不清除用户数据
  N-->>R: 实际运行版本、随包插件、网关与 fnOS 插件证据
  Note over N: 不以开发机通过替代真实设备验收
```

```mermaid
stateDiagram-v2
  [*] --> 规划中
  规划中 --> 实施中: 变更点：计划落盘并开展契约核实
  实施中 --> 本地验证: 基线与必要源码适配完成
  本地验证 --> 实施中: 失败，修复代码后重建
  本地验证 --> 双客户端通过: 全量检查与 Web、Desktop 通过
  双客户端通过 --> 真实设备通过: 应用中心升级与 fnOS 插件通过
  真实设备通过 --> 已完成: 资料回填、独立版本提交与本地标签
  真实设备通过 --> 实施中: 真机失败，修改源码、构建 FPK 后重新正常升级
```

冒泡说明：失败时先修项目源码或测试装配，不能改写设备上的已装产物；外部账号额度、网络中断或授权缺失
作为独立阻塞证据记录，不把未执行写成通过。正常路径上开发机验收和真实设备验收不是互相替代关系。

## 分阶段任务

### 阶段一：契约核实与规格落盘

**PLAN-FNOS-084-T01-01 上游标签与契约核实**
- 对应需求：FNOS-084-01、FNOS-084-02；对应验收：FNOS-084-01-AC-01、FNOS-084-02-AC-01。
- 已完成：上游取得 `dsh-v0.3.0-rc.5` 并切到该标签，保留已有未跟踪目录；核对累计差异、Node 引擎和官方指南。
- 待完成：将 rc.3～rc.5 变动按本仓库导入、Remote、客户端、工具注册、构建产物核对，登记影响、必须改动、无需改动依据与需运行验证。
- 验证：每条结论附上游标签/提交/包路径或本仓库代码/测试证据；未核实前不改业务源码。

**PLAN-FNOS-084-T02-01 建立 SDD 文档与导航**
- 对应需求：FNOS-084-01～06；对应验收：全部条件的追踪入口。
- 交付：本计划、需求、`docs/tests/FNOS-084-dsh-030-rc5-adaptation.md` 骨架，及需求/计划/测试三索引和 `docs/.vitepress/config.mts` 侧栏条目。
- 验证：文档编号成对、同一编号；后续执行结果写测试文档，本计划不复制用例表。

### 阶段二：基线承载与依赖

**PLAN-FNOS-084-T03-01 同步 catalog 三段**
- 对应需求：FNOS-084-01；对应验收：FNOS-084-01-AC-01。
- 复用现有 `writeDshBaselineEverywhere()` 语义或等价聚焦改写，将默认 `@deepseek-ai/dsh`、`catalogs.dsh` 与 `minimumReleaseAgeExclude` 的 DSH 项改到 `0.3.0-rc.5`；不改 `allowBuilds`。
- 验证：三段改写计数非零且值为新基线，`allowBuilds` 前后一致；非 DSH 依赖不动。

**PLAN-FNOS-084-T04-01 同步安装回调与七插件声明**
- 对应需求：FNOS-084-01；对应验收：FNOS-084-01-AC-01、FNOS-084-01-AC-02。
- 更新安装回调 `DSH_VERSION` 为 `0.3.0-rc.5`，保持 `DSH_MIN_NODE_VERSION=24.22.3`；同步七插件 `engines.dsh` 与 `compatibility.json` 的 `dshPluginApi.version`；Node 范围、兼容包列表与 pi-ai 声明以 T01 核实为准。
- 同时同步私有开发预设包 `@tnnevol/dsh-fnos-fpk-preset` 的 `engines.dsh`（对应 FNOS-084-01-AC-03），不改其 Node 范围、独立插入的预设配置或随包内容，不改写上游内置预设。
- 验证：安装回调语法检查、基线守卫和兼容清单一致性检查通过。

**PLAN-FNOS-084-T05-01 重锁与安装依赖**
- 对应需求：FNOS-084-01；对应验收：FNOS-084-01-AC-01。
- 在根项目运行 `pnpm install`，只更新依赖与锁文件，不改上游代码；上游开发态 Desktop 所需依赖在 T11 单独准备。
- 验证：仓库 `./node_modules/.bin/dsh --version` 输出 `0.3.0-rc.5`；直接依赖与锁文件一致，失败保留真实错误并修正。

### 阶段三：必要适配与防护

**PLAN-FNOS-084-T06-01 实施经证实的接口与安装期适配**
- 对应需求：FNOS-084-02；对应验收：FNOS-084-02-AC-01、FNOS-084-02-AC-02。
- 范围为 T01 核实结果。候选包括实际使用面变化的客户端/Remote/工具与预设接口，以及 `attachment-local` 安装期补丁和主题启动脚本；若未触及本仓库，明确“无需适配”，不增加假设性分支或无关用户行为。
- 验证：变更附带最小回归测试；先定向包测试和类型检查，再进入全量。
- 已证实：rc.5 的 `dsh-api-session-controller/lib/types/client/index.d.ts` 仍声明 `sessions: ISessions`，实际客户端控制器 `ClientSessions` 在根 Context 提供 `sessions`；缺失的是 fnOS 通过 `dsh-client-ui-conversation` → `dsh-api-session-controller/client` 的传递依赖所得的类型增强。修正在 `dsh-fnos` 自身显式声明会话控制器 peer/dev 依赖，引入该规范 `/client` 类型入口并在兼容清单登记；不手写第二份 sessions 接口、不改上游、不切换到别的会话服务，既有 `scope(sessionId)` 与事件调用不变。
- 已证实：rc.3 的 vendor 发布 `f0e484b2ac` 将上游（npm 的 rc.2/rc.5 同对照）实际所需 cordis 从 4.2.0 升至 4.2.1、schemastery 从 3.20.0 升至 3.20.1，相关包 peer 为 4.2.1 / 3.20.1，本仓库 catalog 仍允许旧版而实际得到两套 `dsh-typert-protocol` 声明与 `schemastery`。在项目依赖 catalog 的共享运行时段对齐并随 lock 重装，不直接改上游生成文件。

**PLAN-FNOS-084-T07-01 基线守卫与随包锚点核验**
- 对应需求：FNOS-084-01、FNOS-084-02；对应验收：FNOS-084-01-AC-01、FNOS-084-02-AC-02。
- 更新仓储测试的硬编码版本期望，保留防旧值回退及 `allowBuilds` 被覆盖的变异守卫；新增一致性断言只覆盖实际风险。
- 验证：检查 `attachment-local@0.3.0-rc.5` 安装产物逐锚点命中一次，主题启动脚本 `const preference = ...` 形态仍可被现有替换器匹配；变化时源码修复并复验。

### 阶段四：全量仓库验证与 FPK 产物

**PLAN-FNOS-084-T08-01 全仓静态、单测与差异检查**
- 对应需求：FNOS-084-02；对应验收：FNOS-084-02-AC-02。
- 执行 `pnpm run typecheck`、`pnpm run test`、`pnpm run check -- --all`、涉及改动文件 ESLint、`git diff --check`；先定位失败原因再修复，日志写入忽略目录 `tmp/`，文档记录真实计数。
- 验证：全绿方进入双客户端；记录指令、结果与必要 Bug。

**PLAN-FNOS-084-T09-01 构建并核对 x86 FPK**
- 对应需求：FNOS-084-01、FNOS-084-05；对应验收：FNOS-084-01-AC-01、FNOS-084-05-AC-01。
- 用仓库构建入口生成目标 x86 FPK；核对命名带当前版本与 `dsh-0.3.0-rc.5`、manifest 及内嵌 `/bundled-dsh-plugins/@tnnevol/*.tgz` 版本与引擎一致；临时资料仅写忽略区。
- 验证：只安装最终产物；源码变更须重建和复验。

### 阶段五：DSH Web 与 Desktop 真实验收

**PLAN-FNOS-084-T10-01 本地 DSH Web 走查**
- 对应需求：FNOS-084-03；对应验收：FNOS-084-03-AC-01。
- 用仓库启动入口和项目 `.dsh`，运行新基线 Web（固定端口 8070）；只验收六个非 fnOS 插件。检查插件加载/详情、模型目录与选择、真实会话、搜索开关与来源搜索、Midscene 桥接及 Semi UI 暗/亮往返。
- 验证：记录 API、DOM、交互与截图位置；测试专用装配只在被忽略 profile 内并登记；账号或网络受限的真实错误单列，不能以外推代替。

**PLAN-FNOS-084-T11-01 上游开发态 DSH Desktop 走查**
- 对应需求：FNOS-084-04；对应验收：FNOS-084-04-AC-01。
- 先释放 Web，再运行上游开发态 Desktop，指定项目 `.dsh`、CDP `9333` 与隔离用户数据；清除 `ELECTRON_RUN_AS_NODE`、`DSH_PROFILE_DIR` 等继承变量。使用 CDP，不注入硬件级键鼠，不用发行版壳；若插件 `link:` 解析 catalog 协议失败，只替换项目测试 profile 为实体副本并规范化声明，源码 peer 不改。
- 验证：先核对实际版本和 profile 来源，再复验六个插件；按检出路径仅关闭本次启动的开发态实例，恢复测试开关并记录清理。

### 阶段六：真实 fnOS NAS 部署验收

**PLAN-FNOS-084-T12-01 正常升级（实施方式变更：经用户指定的 Chrome MCP 应用中心）**
- 对应需求：FNOS-084-05；对应验收：FNOS-084-05-AC-01、FNOS-084-05-AC-02。
- 初始 CLI 路径受私有 OAuth 登录阻塞，未执行命令行安装、未经 CLI dry-run。用户明确改为“使用 Chrome 安装、直接从电脑上传”后，以 Chrome MCP 中已登录的指定目标核对应用中心版本/模块/存储空间并展示最终产物，按该授权经原生文件选择器提交；不使用脱离任务授权的测试架代替，不把登录凭据写入文件或日志，不通过 SSH 写设备。
- 验证：保留安装回执与任务状态，等待服务真正就绪；读取应用详情、实际 boot 版本、进程/日志及随包插件版本。

**PLAN-FNOS-084-T13-01 真实 NAS 的 fnOS 插件与数据保留验收**
- 对应需求：FNOS-084-05；对应验收：FNOS-084-05-AC-02。
- 在 NAS iframe/网关页面走查主题跟随、授权目录、代表设置入口（运行、日志、插件等）、复制 Session ID 与会话日志导出；升级前后只做不泄密的保留/状态事实记录，必要日志先脱敏。
- 验证：成功和失败均留可复跑证据；新记录仅追加，禁止改写历史证据；失败回到实施中改源码、重建、正常升级，不手工改设备。

### 阶段七：文案、回填与本地版本收口

**PLAN-FNOS-084-T14-01 文档、九语言与清单同步**
- 对应需求：FNOS-084-06；对应验收：FNOS-084-06-AC-01。
- 按事实更新应用清单 `desc`、九语言 `desc`/`changelog`、`docs/apps/fn-deepseek-harness.md`、`docs/build/versioning.md`、七插件 README 的现行基线说明（不改历史记录）；回填测试文档结果、Bug、结论、需求/计划及索引状态，新增 `docs/validation/` 真机证据与入口。
- 验证：`check --sdd`、i18n、`build --docs`、`git diff --check`；状态、数字、版本与实际一致，无 Vue 插值或断链错误。

**PLAN-FNOS-084-T15-01 独立版本提交与本地封存**
- 对应需求：FNOS-084-06；对应验收：FNOS-084-06-AC-02。
- 先用中文 Conventional Commit 提交功能/资料改动，工作区干净后执行版本命令 `major --baseline 0.3.0-rc.5`（非交互参数以当前 `--help` 为准），产生独立 release 提交和本地 tag。禁止执行 git push、npm publish、远程 Release 或其他发布动作。
- 验证：应用、七插件、随包发布清单、文案同号且基线正确；`git status` 干净（仅允许原有忽略物）、功能与版本为两条独立提交、本地 tag 指向版本提交；远端引用未改变。本任务止于本地提交与 tag，不请求推送授权。

## 契约核实登记

| 变更面 | 上游范围 | 对本仓库的影响与处置 | 证据/状态 |
| --- | --- | --- | --- |
| 基线与安装声明 | rc.3～rc.5 上游版本推进、Node 引擎不变 | 同步三处 catalog、锁文件、安装回调与七插件兼容声明；保持 Node 24.22.3 | 前置调研完成；T03～T05 待执行 |
| 仓内私有预设 | 不随 FPK 分发，但由 DSH 校验 `engines.dsh` | 同步 `@tnnevol/dsh-fnos-fpk-preset` 的引擎版本；不新增其产品功能或打包范围 | 已定位承载点；随 T04 与配置守卫验证 |
| fnOS 会话类型入口 | `dsh-fnos` 源码实际调用 `ctx.sessions.scope(sessionId)`；消费包声明依赖其规范入口 | 增加 `dsh-api-session-controller` 的 peer/dev 与 compatibility 登记，两处客户端源码引入 `/client` 类型；添加基线守卫并做目标插件类型检查/单测/真实 `/fn` 选择回归 | 已证实类型变化与修复；运行时在 Web/Desktop 不验收 fnOS，在真实 NAS 由 T13 验证 |
| 上游调用面与指南 | rc.2→rc.5 包源码、指南及仓库导入 | 未发现删除七插件公开导出或新增必填字段；内部问题超时、Shell 执行期描述放宽、可选审批/题目属性不在调用面，模型 schema 仍要求 `description`；四份指南针对 Chat/CUA，不涉及私有预设或 fnOS Linux 应用 | 定向审计已核实；真实会话/插件详情由 T10/T11 复验 |
| 启动与安装期锚点 | `ui-theme/src/boot-theme.ts`、`attachment-local/src/index.ts`、`host-webserver/src/index.ts` | 源码未变；已发布 rc.5 的 `attachment-local/lib/index.js` imports、durability boundary、root/cache 三处各命中一次，主题 `preference` 锚点存在 | 标签对照与忽略区解包 npm 产物；真实安装期执行仍由 T12/T13 验证 |
| Remote 类型与共享依赖 | rc.5 生成声明含 `desktopFiles`；rc.3 vendor 发布把所需 cordis 升到 4.2.1、schemastery 3.20.1 | 项目 catalog 对齐 `~4.2.1` / `~3.20.1`（含 codex-peer）并重装；锁文件无旧版本条目、直接使用方实际解析 4.2.1/3.20.1；未改上游生成代码或手写 Remote 类型 | 重锁、typecheck 与 fnOS 包测试通过；真实 Remote 行为待 T10/T11 |
| 双客户端测试装配 | 六个非 fnOS 插件须在 Web/Desktop 验证；历史 profile 为 rc.2 装配，旧 Web 辅助脚本不属本次证据 | T10/T11 按真实装载/产物版本重走，仅改忽略的 `.dsh` ；旧端口或旧日志不冒充本次实测 | 待执行 |
| 外部模型/搜索连通 | 历史验收 Codex/ZCode 有账号额度限制，真实搜索需要出网与配置 | 以真实状态为准，受限项单独记录环境阻塞，不用开关翻转或静态单测代替成功会话/来源搜索 | 待执行 |

## 交互和行为设计

- **升级入口**：沿用应用中心安装/升级，应用安装回调读取目标基线与 Node 约束；不新增绕行入口。
- **Web 与 Desktop**：沿用插件页加载、详情、账号、模型、开关和错误展示；不改变账号字段或数据位置。
- **第三方能力**：智能搜索开关只改变本插件后端选择，真实 web_search 经插件返回带来源结果；模型选择、额度与发送能力由真实账号和上游接口决定；Midscene 只验证实际监听端口的健康、目录与（有测试配置时）受控回复。
- **主题**：Semi UI 应真实点击后等待过渡结束再读状态、计算样式；亮/暗均核对；fnOS 主题跟随只在真实 NAS 验收。
- **失败反馈**：加载/不兼容错误保留宿主真实文案，不隐藏为成功；上游改变错误结构时，仅在证实后用回归测试固定适配。
- **测试隔离**：Web 与 Desktop 不争用同一 profile 会话；只关闭本次启动实例，不改动发行版或个人 profile。

## 数据、权限和错误处理

| 事项 | 处理方式 |
| --- | --- |
| 凭据、会话、工作区、授权目录 | 只读使用既有测试配置，不复制进文件；正常升级依赖框架保留；不执行数据清理或凭据迁移。 |
| 测试专用配置 | 只在非受管理目录、系统临时目录和忽略区；插件实体副本/规范化声明属于测试 profile 装配，不是交付源码。 |
| 安装期补丁 | 匹配已发布产物字面量；缺失/多次命中必须显式报错，不能跳过；安装后真实运行验证。 |
| NAS 管理 | 正常应用中心升级；SSH 或其他通道只读。每次源码修改重新构建，不手改设备。 |
| 签名风险 | 先 `--dry-run`；有风险标记时按包内 CLI 要求核对当前指纹并满足；不伪造签名，不以版本豁免掩盖风险。 |
| 外部错误 | 保留状态码和脱敏真实错误；区分未加载、插件缺陷、服务方限制，记录重试条件。 |
| 日志与回复 | 敏感值先脱敏，不回显凭据、Cookie、登录码；细节日志仅存忽略区，文档只记录可复跑证据。 |

## 依赖、风险和决策

| 事项 | 决策与理由 | 备用方案/失败处置 |
| --- | --- | --- |
| catalog 改写 | 复用 `writeDshBaselineEverywhere()` 语义并更新守卫；整段替换易误伤 `allowBuilds` 布尔值 | 锚点变化时加失败测试并修项目工具，不用无校验 `sed` |
| 上游变化范围 | 源码/行为取证后最小适配；不因累计提交多而重构 | 静态/单测/真实交互区分未证实项，失败再根因修复 |
| 本地 Desktop | 上游开发态 rc.5 + 项目 `.dsh`；不用发行版壳或个人 profile | 链接协议误报仅调整测试 profile 实体副本，保留源码 peer |
| 版本与发布 | 基线变化强制 `major --baseline`，目标 `11.0.0`；功能与版本提交分离 | 整个需求只升一次；不推送/发布，本地历史可定位回退 |
| 历史资料 | 不回改已完成文档及历史证据，以链接和追加说明差异 | 新事实写当前需求/计划/测试文档与新增验证记录 |
| 上游源码 | 只读作契约与开发态壳；保留已有未跟踪目录 | 上游故障只登记阻塞，不夹带修改上游提交 |

### 实施 BUG 与验证（测试文档同号）

- **BUG-01（已修复，待 NAS 复验）**：rc.5 首次全仓 typecheck，`dsh-fnos` 三处 `ctx.sessions` 不存在；显式声明 `dsh-api-session-controller` peer/dev、引入规范 `/client` 类型入口并同步 compatibility 清单/守卫。类型检查与 fnOS 81 文件 1201 条通过；既有调用语义不变。
- **BUG-02（已修复，待双客户端复验）**：补会话类型后 `ctx.remote.desktopFiles` 报缺失；已发布 rc.5 的 `/remote` 生成声明存在，但项目 cordis `^4.2.0`、schemastery `3.20.0` 落后于上游 rc.5 vendor，形成双副本、声明合并不作用于运行时实例。对齐 `~4.2.1` / `~3.20.1`、重装并核对锁和实际解析版本，12/12 typecheck 通过；不改上游生成代码或声明替代接口。
- **BUG-03（已修复，待回归）**：全仓 test 与 check 首轮 CLI 旧范围守卫拒绝 `~4.2.1` / `~3.20.1`；更新守卫与锁文件旧次版本断言后重新执行。

1. **累计接口变化未被静态测试发现**：类型检查 + 全仓单测 + 真实 Web/Desktop 会话双层核实；失败保留日志并回到源码。
2. **外部账号额度或网络限制**：历史 Codex/ZCode 曾受额度限制；主要真实会话用可用通道，受限部分保留详情/模型菜单和原始错误；真实搜索无法联网/无测试配置时单列，不以开关翻转冒充搜索成功。
3. **测试 profile 污染**：固定项目 `.dsh`、上游开发态、CDP 9333、隔离用户数据，核对运行版本及插件来源，不切换到个人环境。
4. **兼容声明被拒或仍有旧值**：全量扫描载体、加载日志/插件页与产物 tgz；失败时修声明或真实契约，不使用版本豁免。
5. **NAS 安装与数据风险**：只做 dry-run 核对后的正常升级，留原版本/应用数据及最终服务证据；设备不可达、签名要求或真实回归不绕过。
6. **版本过细或误推送**：只本地提交，收尾一次 major，核对 tag 与远端缺省；不执行 publish/push。

## 测试、打包、发布和回滚

- **验证层次**：基线静态守卫与依赖版本 → 受影响包定向测试/全仓 typecheck/单测/SDD/i18n/文档 → 安装期补丁与主题锚点 → DSH Web → DSH Desktop → x86 FPK 内容 → 真实 NAS 升级与 fnOS 插件。
- **用例归属**：用例、结果、证据和 Bug 统一在 [FNOS-084 测试用例](/tests/FNOS-084-dsh-030-rc5-adaptation)；真机细节追加到[验收证据](/validation/README)。本计划不展开用例表。
- **打包**：使用仓库 `pnpm run build -- --fpk --app fn-deepseek-harness --platform x86` 的既定入口；产物保留在构建目录，安装前检查实际版本、基线与内嵌插件；若命令参数有差异，以帮助与实际输出为准并记录。
- **发布边界**：只生成本地提交和 tag，不推送、不发布、不更新远程插件索引或 Release；`docs/public/plugins/market/index.json` 等发布后动作不属于本任务。
- **回滚**：构建/源码阶段失败可还原本次未推送改动并回到 rc.2 锁文件重新安装，收尾前起点 `v10.2.1`。若真机升级回归，保留日志与现有数据，按应用中心正常流程回装上一版 `10.2.1`（rc.2）可用 FPK；不手工替换安装目录或删除用户数据。版本提交仅在本地，可单独逆转，远端和 npm 不受影响。

## 参考资料

- 上游对照检出 `fork-pj/deepseek-harness`（位置由环境解析，不写进受管理文件），标签 `dsh-v0.3.0-rc.2`、`dsh-v0.3.0-rc.5` 及 Git 差异、上游 `package.json`、`docs/upgrade-guide/` 和变动包源码。
- [需求规范](/charter/requirements-spec)、[计划规范](/charter/plans-spec)、[测试用例规范](/charter/tests-spec)、[SDD 流程](/charter/sdd-workflow)、[版本管理](/build/versioning)、[本地 DSH Web](/development/local-dsh-web)、[开发环境](/development/environment)。
- 历史对照 [FNOS-067](/requirements/FNOS-067-dsh-030-rc2-adaptation)、[PLAN-FNOS-067](/plans/PLAN-FNOS-067-dsh-030-rc2-adaptation) 与[真机验收记录](/validation/FNOS-067-nas-2026-12-15)；仅作测试顺序和历史风险参考，不是 rc.5 通过证据。
- [fnOS 应用开发文档](https://developer.fnnas.com/)，本机 fnnas-docs 与 fnos-cli 技能；具体命令帮助与风险指纹以包内 CLI 实际输出为准。

## 完成状态

| 阶段 | 任务 | 状态 | 说明 |
| --- | --- | --- | --- |
| 契约与 SDD | T01、T02 | 已完成 | 上游目标标签、定向审计、需求/计划/用例与导航、契约登记可复跑 |
| 基线与依赖 | T03～T05 | 已完成 | 三段 catalog、安装回调、七插件与私有预设声明、共享依赖重锁与 CLI rc.5 已核对 |
| 适配与防护 | T06、T07 | 本地通过 | 会话类型显式依赖与 vendor 对齐；锚点命中；全量回归与双客户端已复验，真实 NAS 行为另计 |
| 仓库与产物 | T08、T09 | 本地通过 | typecheck 12/12、全仓 test 26/26（242 文件 2951 条）、预设 6/6、check --all 28/28、ESLint/diff 通过；最终 FPK x86 1,529,330 字节、SHA-256 `61a889…f3b88`，manifest 11.0.0/x86，唯一随包 fnos 11.0.0/rc.5 的 tgz 与工作区预打包哈希一致 |
| 双客户端 | T10、T11 | 本地通过 | Web 与上游开发态 Desktop 六个非 fnOS 插件；真实会话、搜索源、桥接、主题与请求计数见测试文档（ZCode 外部额度限制、fnOS 功能未在本地执行） |
| 真实 NAS | T12、T13 | 已完成 | 用户指定的 Chrome MCP 应用中心，存储空间2 从电脑上传最终 FPK；10.1.33→11.0.0 running/DSH rc.5/随包 fnOS 11.0.0 bundled+enabled；原数据/授权保留，真实 iframe 主题跟随与选回亮回退、设置/运行/实刷日志、复制会话 ID 与可读 ZIP 日志下载核验通过，见[真机追加记录](/validation/FNOS-084-nas-release-11.0.0-2026-12-25) |
| 资料与版本 | T14、T15 | 已完成（本地） | 资料/九语言、检查、功能 `61fdeca1` 与独立版本 `f97fb66a` 完成；`v11.0.0` 仅本地标签，远端跟踪仍 `02868956`，无 push/publish；真机验收资料仅另本地文档提交，不改代码、版本和 tag |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 建立 PLAN-FNOS-084；登记上游标签与累计差异初查、当前到目标设计、影响矩阵、分阶段任务、风险/回滚与验收口径；Session 内直接实施并在关键阶段验证，不推送、不发布。 |
| 2026-12-24 | 记录实际实施：最小类型/vendor 适配完成；全仓最终类型 12/12 与单测 26/26（2951 条）通过；双客户端六插件实测核心交互通过并保留 ZCode 套餐额度限制。T14/T15 改为“本地资料与检查 → 功能提交 → 本地版本与 tag → 版本后最终 FPK 核验”；NAS T12/T13 等待私有授权。因基线已在适配阶段统一到 rc.5，版本命令 `--baseline` 的等值守卫会拒绝重复改写，收口改用受支持的 `major --yes`（目录版本进到 11.0.0），仍保持功能/版本提交分离、无 push/publish。 |
| 2026-12-25 | 用户要求直接用 Chrome MCP 从电脑上传，实际安装与验收取代原 CLI OAuth 路径（未执行命令行预检，不能写成已做）。上载、升级、运行版本、插件来源、保留和 fnOS iframe 往返/设置/日志/会话菜单均获真实证据；补记回退、范围与非阻断边界；T12/T13 完成，资料追加提交不改版本/tag、不推送。 |
