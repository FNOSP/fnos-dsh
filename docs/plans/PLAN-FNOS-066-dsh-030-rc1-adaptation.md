---
id: PLAN-FNOS-066
title: PLAN-FNOS-066 DSH 0.3.0-rc.1 基线升级
description: 把仓库运行基线从 0.2.2-rc.5 推进到 0.3.0-rc.1：catalog 三段、安装回调常量与 Node 门槛、七插件锚定、依赖重装、Host/Client 接缝适配、字面量补丁复核，最后完成本地全量测试、构建与版本提交；真实 NAS 与双客户端验收等待用户通知。
status: in-progress
owner: tnnevol
planDate: 2026-12-14
targetVersion: 9.0.0
lastVerified: 2026-12-14
---

# PLAN-FNOS-066 DSH 0.3.0-rc.1 基线升级

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-066 |
| 计划日期 | 2026-12-14 |
| 对应需求 | [FNOS-066 DSH 0.3.0-rc.1 基线升级](/requirements/FNOS-066-dsh-030-rc1-adaptation) |
| 计划状态 | 已完成（T01–T21；DSH Web、DSH Desktop 与真实 fnOS NAS 均通过） |

## 计划目标

在 `main` 分支把仓库运行基线、应用与七个入库插件迁移到 DSH `0.3.0-rc.1`，完成本地可自动化的
包级测试、typecheck、lint、构建与文档检查，并按仓库规范生成版本提交；真实 fnOS NAS 安装、
DSH Web 与 DSH Desktop 走查作为待执行验收项，等用户通知后执行。

## 背景与判断

上游本次跨 5000 个非合并提交，包集合与客户端运行时都有破坏性变化，不能按 FNOS-057 的
「只改版本号」流程处理。本计划把工作分为「基线承载处 → 依赖与契约 → Host/Client 接缝 →
本地验证 → 版本与文档」五段，每段有独立出口条件。

可直接复用的既有资产：

| 资产 | 位置 | 复用方式 |
| --- | --- | --- |
| 三处 catalog 基线改写 | `tooling/fnos-dsh-cli/src/commands/version.ts` 的 `writeDshBaselineEverywhere()` | 以其同一实现改写，避免手工漏段；改写后 `grep -c` 断言旧基线零残留 |
| 基线一致性守卫 | `tooling/fnos-dsh-cli/tests/fnos-007-baseline.spec.ts` | 断言默认 catalog / 命名 catalog / 豁免清单 / install_callback 常量一致；补七个插件锚定断言 |
| 插件锚定清单 | `plugins/*/package.json` 的 `engines.dsh`、`plugins/*/compatibility.json` 的 `dshPluginApi` | 同流程，目标值改为 0.3.0-rc.1 |
| `attachment-local` 补丁 | `packages/fnos-gateway/src/install-callback-helper/attachment-patch.ts` | 在 0.3.0-rc.1 产物上逐锚点计数后复核 |
| DSH Web 本地启动 | `pnpm run start -- --web` | 本地运行验收（真实设备测试等待通知） |

## 阶段划分

### 阶段一：基线承载处

**T01 改写 catalog 三段**

- 用 `writeDshBaselineEverywhere()` 的同一实现把 `pnpm-workspace.yaml` 的默认 catalog、
  `catalogs.dsh`、`minimumReleaseAgeExclude` 从 `0.2.2-rc.5` 改到 `0.3.0-rc.1`。
- 同步 vendor 版本：`@deepseek-ai/cordis` → `^4.2.0`、`@deepseek-ai/schemastery` → `3.20.0`、
  `@earendil-works/pi-ai` → `^1.9.0`；从 catalog 与豁免清单移除上游已删除且本仓库不再引用的包。
- 验证：`grep -c '0.2.2-rc.5' pnpm-workspace.yaml` 为 0；`readDshBaselineFromCatalog()` 读到
  `0.3.0-rc.1`；删除包名不再出现。

**T02 同步安装回调常量**

- `apps/fn-deepseek-harness/cmd/install_callback` 的 `DSH_VERSION` 改为 `0.3.0-rc.1`。
- `DSH_MIN_NODE_VERSION` 改为 `24.22.3`（对齐上游 `engines.node`）。
- 验证：基线守卫用例通过；`bash -n` 通过。

**T03 七插件锚定**

- 七个 `plugins/*/package.json` 的 `engines.dsh` 改为 `0.3.0-rc.1`，`engines.node` 改为
  `^24.22.3 || >=26.13.1`。
- 七个 `plugins/*/compatibility.json` 的 `dshPluginApi.version` 改为 `0.3.0-rc.1`，
  `engines.node` 同步。
- 验证：逐文件 `git diff` 仅版本相关行；守卫断言全绿。

**T04 插件清单清理**

- 删除七个插件（及共享包）对 `@deepseek-ai/dsh-client-ui-settings-plugins` 的类型导入、
  `dsh.client.inject` 条目与 `peerDependencies`/`devDependencies` 声明。
- 如新基线要求，补充 `@deepseek-ai/dsh-client-ui-responsive`、`@deepseek-ai/dsh-client-ui-plugin-manager`
  等新客户端包的行与依赖。
- 验证：`grep -rn dsh-client-ui-settings-plugins` 零命中；`pnpm install` 成功。

### 阶段二：依赖与契约比对

**T05 重装依赖**

- `pnpm install` 重锁并安装 0.3.0-rc.1 依赖。
- 验证：退出码 0；`pnpm ls @deepseek-ai/dsh` 报 `0.3.0-rc.1`；`@earendil-works/pi-ai` 为 1.9.x。

**T06 包级契约比对**

- 对七个插件实际 import 的 DSH 包，比对 0.2.2-rc.5 与 0.3.0-rc.1 的导出符号与类型声明；
  重点：`dsh-session`/`dsh-session-store`/`dsh-session-data`、`dsh-tools`/`dsh-tool-registry-*`、
  `dsh-llm`/`dsh-llm-pi-ai`、`dsh-client-ui-slots`、`dsh-client-ui-plugin-manager`、
  `dsh-client-ui-settings`、`dsh-client-ui-theme`、`dsh-client-ui-responsive`。
- 验证：输出「保留 / 改名 / 删除 / 新增」清单；被删符号先更新需求再改代码。

**T07 安装期字面量复核**

- 下载 `@deepseek-ai/dsh-attachment-local@0.3.0-rc.1` tarball，对
  `packages/fnos-gateway/src/install-callback-helper/attachment-patch.ts` 的三处锚点逐字节计数。
- 复核 fnOS 插件 `src/host/home-theme.ts`（或等价实现）对宿主首页内联脚本的主题替换目标。
- 验证：目标文本各命中恰好一次；不命中时先更新补丁与测试再进入阶段三。

### 阶段三：Host 侧接缝适配

**T08 Session 与 SessionData**

- 按 `session-store-package`、`session-data-package`、`session-construction-data`、
  `session-data-service-binding`、`session-state-map` 指南，迁移插件对 `@deepseek-ai/dsh-session`
  的插件行、类型导入与 `ctx.sessionData` 使用。
- 涉及：fnos（会话日志导出）、midscene（SessionId）、opencode/zcode/codex-auth（会话状态读取）。
- 验证：相关包 typecheck 与单测通过。

**T09 工具注册表**

- 按 `tool-registry-roots` 指南迁移 `ctx.tools` / 工具执行器包名；补充 `dsh-tool-registry-*` 依赖。
- 验证：工具注册与调用单测通过。

**T10 LLM 与 pi-ai**

- 按 `pi-ai-model-catalog`、`pi-ai-request-defaults`、`pi-ai-1-9-model-catalog`、
  `invalid-tool-arguments-code` 指南复核 Provider 适配：模型目录、请求默认值、错误码与图片上限。
- 验证：opencode/zcode/codex-auth 的 provider 单测全绿。

**T11 其他 Host 契约**

- `ctx.emit()` 错误隔离、`ctx.sessionPanelActivities` 改名、`models` Remote、目录选择器组合、
  `workspace-changes.timeoutMs`、`dsh-working-directory-context` 等按指南逐条复核；
  只改受影响处，不做无关重构。
- 验证：全仓 typecheck 通过。

### 阶段四：Client 侧接缝适配

**T12 React 19 与客户端包形态**

- 按 `react-19-client-runtime`、`client-packages-dynamic-plugins` 指南，把三种客户端包的引用
  改为 `/client` 子路径，测试运行时补 `themeHooks()` / `responsiveHooks()`；React 类型升级到 19。
- 验证：客户端测试与 typecheck 通过。

**T13 标准 props 与 slot 契约**

- 按 `theme-standard-prop`、`responsive-standard-props`、`slot-class-name-props`、
  `list-item-roots`、`hoc-slot-children-outlet`、`factory-content-roots` 指南迁移：
  补 `useTheme` / `useMediaQuery` / `useMobile` / `useDocumentPortal` / `useDocumentViewport`，
  调整 className 与依赖直接子元素的选择器。
- 验证：亮/暗主题与响应式快照测试通过；视觉回归不出现布局错位。

**T14 插件配置页迁移**

- 把 codex-auth、opencode、zcode 等插件的配置入口从已删除的 `settings.plugins.tab` 迁移到
  `@deepseek-ai/dsh-client-ui-plugin-manager` 的 `plugins.row.config` / `plugins.detail.section`
  契约；删除 `dsh-client-ui-settings-plugins` 依赖。
- 验证：插件管理页出现配置入口并能打开配置表单；关闭/开启插件后入口同步。

### 阶段五：本地验证

**T15 全量测试**

- 七个插件逐个 `pnpm --filter <包名> run check`。
- `pnpm run typecheck`、`pnpm run test`、`pnpm run lint`。
- `pnpm run check -- --all`（SDD、i18n、docs、packages、plugins、tooling）。

**T16 构建验证**

- `pnpm run build -- --fpk --app fn-deepseek-harness --platform x86 --skip-bundle-dsh-plugins`
  验证应用构建链路；插件包 `tsdown` 构建通过。
- 记录产物命名中的 DSH 基线段为 `0.3.0-rc.1`。

**T17 DSH Web 本地冒烟**

- `pnpm run start -- --web`，确认插件加载、插件管理页、代表插件配置页与会话可用。
- 记录到测试文档；不将本地通过当作真实 NAS 验收。

### 阶段六：版本、文档与交接

**T18 文案与 changelog**

- 九语言 `apps/fn-deepseek-harness/i18n/*` 的 `desc` 基线字样改为 `0.3.0-rc.1`；
  六个插件 README 与应用文档页同步。
- `manifest` 的 `desc` / `changelog` 按仓库规范更新。

**T19 SDD 文档与索引**

- 新建 `docs/tests/FNOS-066-dsh-030-rc1-adaptation.md`，回填测试结果。
- 更新 `docs/requirements/index.md`、`docs/plans/index.md`、`docs/tests/index.md` 与
  `docs/.vitepress/config.mts` 三处侧栏。

**T20 版本提交**

- 功能改动提交后执行 `pnpm run version -- major --yes`（基线变更走 major；catalog 已在阶段一
  改到目标基线时不再带 `--baseline`，否则命令会因「与当前基线相同」拒绝）。
- 检查 `git log <上一个 tag>..HEAD --no-merges` 业务提交同属 FNOS-066；Tag 只留本地不推送。

**T21 用户通知后的真机与双客户端验收**

- 真实 fnOS NAS 应用中心安装/升级、DSH Web 与 DSH Desktop 走查、三处版本对齐与安装日志核对。
- 在用户明确通知前不执行、不宣称通过。

## 任务清单

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| T01 | 改写 catalog 三段与 vendor 版本 | ✅ 已完成 |
| T02 | 同步安装回调常量与 Node 下限 | ✅ 已完成 |
| T03 | 七插件 `engines.dsh` / `compatibility.json` 锚定 | ✅ 已完成 |
| T04 | 清理已删除客户端包引用 | ✅ 已完成 |
| T05 | `pnpm install` 重装依赖 | ✅ 已完成 |
| T06 | 包级契约比对 | ✅ 已完成 |
| T07 | 安装期字面量补丁复核 | ✅ 已完成 |
| T08 | Session 与 SessionData 迁移 | ✅ 已完成 |
| T09 | 工具注册表迁移 | ✅ 已完成 |
| T10 | LLM 与 pi-ai 适配 | ✅ 已完成 |
| T11 | 其他 Host 契约复核 | ✅ 已完成 |
| T12 | React 19 与客户端包形态 | ✅ 已完成 |
| T13 | 标准 props 与 slot 契约 | ✅ 已完成 |
| T14 | 插件配置页迁移 | ✅ 已完成 |
| T15 | 全量测试 | ✅ 已完成 |
| T16 | 构建验证 | ✅ 已完成 |
| T17 | DSH Web 本地冒烟与 Chrome 真实交互 | ✅ 已完成（清理残留 profile 后启动；修复 failover 路由 400） |
| T18 | 文案与 changelog | ✅ 已完成 |
| T19 | SDD 文档与索引 | ✅ 已完成 |
| T20 | 版本提交 | ✅ 已完成 |
| T21 | 真机 fnOS NAS 验收 | ✅ 已完成（9.0.3 升级安装 + 插件热替换） |

## 风险与回滚

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 上游跨 5000 提交，隐藏契约变化多 | 插件运行期缺符号 | 全量 typecheck/单测/构建 + 契约比对 + 指南逐条复核 |
| Node 门槛 24.22.3 | 旧 `nodejs_v24` 安装后启动失败 | 安装回调常量与守卫；真机验收先读 Node 版本 |
| React 19 客户端类型与标准 props | 客户端组件编译失败/运行缺 hook | 按指南迁移测试运行时与组件注入 |
| 插件配置页 slot 被移除 | 配置入口消失 | 迁到 `plugins.row.config` / `plugins.detail.section` |
| attachment-local 补丁锚点漂移 | 安装失败或附件耐久性回退 | 产物级逐锚点计数，更新补丁与测试 |
| 真实设备测试延后 | 本地通过不代表真机通过 | 文档登记待执行，不提前宣称验收完成 |

回滚方式：基线升级集中在版本号、依赖与少量接缝代码；按提交粒度 `git revert` 即可回到
`0.2.2-rc.5` 状态，不涉及用户数据迁移。

## 测试、打包、发布和回滚

测试用例在任务完成后回填至 `docs/tests/FNOS-066-dsh-030-rc1-adaptation.md`，按
[测试用例文档规范](/charter/tests-spec)与需求同编号。真实 fnOS NAS、DSH Web 与 DSH Desktop
走查按用户要求等待通知后执行；本地验证只登记包级、构建与文档检查结果。


## 完成状态

| 项 | 状态 |
| --- | --- |
| T01–T16、T18–T20 | ✅ 已完成（基线承载处、依赖与接缝、本地全量测试、构建、文案与版本） |
| T17 DSH Web 本地冒烟与 Chrome 真实交互 | ✅ 已完成（`http://127.0.0.1:8070`；插件管理、OpenCode/Failover/fnOS 详情、Semi UI 暗色、智能搜索开关均实测；发现并修复 failover 路由 400） |
| T21 真实 NAS 与双客户端验收 | 待执行（等待用户通知） |

## DSH Web 真实交互补充（2026-12-14）

- 清理 `.dsh/profiles/web` 中主分支不存在的 `@tnnevol/dsh-connector` 后启动 DSH Web，Chrome 157 通过 chrome-devtools MCP 实点。
- 测试覆盖：插件管理列表与详情、OpenCode 账号/额度/模型目录/设置、Failover Search 账号与用量、Semi UI Button/Table 与暗色切换、fnOS 侧栏入口/文件面板/设置对话框与运行、日志页签、智能搜索开关。
- 发现并修复：
  1. failover-search 的 `toggle` / `toggle-set` 路由仍调用 0.3 已移除的 `connection.requestRejection()`，导致空 body 400；改为依赖 WebServer 内置鉴权后实测 200。鉴权边界：无 cookie 401、外部 Origin 403、同源 200。
  2. failover-search 的开关组件在迁移到标准 `sessionId` props 后，每次渲染新建 `load`/`set` 闭包，触发 `useEffect` 死循环（6 秒内 150+ 次 `/toggle`）；用 `useCallback` 固定后恢复为每次加载 1 次。
  3. codex-auth 的客户端 `inject` 缺少 `remote.models`，新版全局模型目录读取失败；补齐后 Codex 全局模型下拉正常列出 GPT-6-Luna / GPT-5.6-Luna。
- 受限项：Codex 真实会话返回 `Provider is not configured`（账号月度额度 0%）；ZCode 真实会话返回「额度不可用」（账号未返回 Start Plan 额度）。两者均已在详情页如实展示，属上游账号额度/配置限制。
- 测试使用临时 `@deepseek-ai/dsh-llm-mock` 验证 provider 注册路径，测试后已从本地 profile 移除；本地 profile 的插件开关已恢复测试前状态。

## DSH Desktop 交互补充（2026-12-14）

- 客户端：上游检出 `fork-pj/deepseek-harness` 的开发态 Desktop（`0.3.0-rc.1-bb6cdc3`），CDP `9333`，`DSH_HOME` 指向项目根 `.dsh`。
- 覆盖：插件页六个卡片与详情页、模型选择器三 provider、真实会话（ZCode 默认模型 + OpenCode 模型各一轮）、Codex 全局模型级联、OpenCode 模型搜索、智能搜索开关、语义主题往返、Midscene 桥接健康检查与限额报错。
- 环境处置：
  1. Electron 运行时首次启动失败（官方下载被中断），改用镜像产物安装到该检出的 `node_modules`；属检出环境状态，不是插件缺陷。
  2. Desktop profile 的 `agent-default-model` 曾配置 `reasoningEffort: max`，而 ZCode 模型不支持该等级，首轮会话以 `UNSUPPORTED_REASONING_EFFORT` 失败；移除该字段后恢复正常。属本地 profile 配置，非仓库代码问题。
  3. Desktop profile 的仓库插件改为实体副本（`catalog:dsh` 规范化为 `0.3.0-rc.1`）后才在「已安装插件」分组列出；测试后已恢复原依赖声明并删除副本。
- fnOS「更多操作」新增「复制 Session ID」，与官方 `ui-workspace` 同一实现（共享 `writeClipboard` + Toast 反馈），Web 与 Desktop 均实测可复制完整 ID。

## 真实 fnOS NAS 补充（2026-12-14）

- 目标设备为内网测试 NAS，安装位置沿用默认「存储空间2」，向导三项（端口 3080、可信访问地址、npm 源）按现值未改动。版本从 8.3.35（DSH 0.2.2-rc.5）升到 9.0.3（DSH 0.3.0-rc.1）。
- 真机发现并修复一个只在 NAS 上暴露的缺陷：Semi 2.105 在 React 19 下要求显式注入 `createRoot`，否则命令式浮层（Toast / Notification / Modal.confirm）取不到渲染入口，控制台报 `[Semi UI] createRoot is not available` 且浮层不出现。本地 DSH Web 与 Desktop 走查时该路径未被触发，因此未暴露。修复方式是在共享半包层 `@tnnevol/dsh-semi-ui` 入口注入官方 `@douyinfe/semi-ui/react19-adapter`，六个依赖它的插件一并受益；并补一条守卫单测锁定「必须先注入再导出组件」。
- 热替换通道验证：本轮插件修复用 `fnos-cli` 上传 `lib/*` 到 profile 内已解压目录后 `app restart`，约半分钟看到真机效果，未重装 FPK。
- 后续约定：fnOS 插件自身的 bug 修完直接热更插件；只有涉及应用壳、`manifest`、生命周期脚本或依赖变更时才需要重新构建并安装 FPK。
- 头部菜单两处真机修正：
  1. 「更多操作」出现两个。官方那颗不在插槽里，只能样式层隐藏；但官方按钮被 Semi `Tooltip` 包了一层无类名 `<span>`，原 `headerUtilities > button[...]` 直接子选择器一条都匹配不到，规则从未生效。改为后代选择器并连带隐藏空 `span` 后去重成功。
  2. 一级菜单顺序与官方不一致。官方按注册 order 排列（100 复制/下载 → 200 复制 Session ID → 500 在应用中打开 → 600 反馈），插件原把「复制 Session ID」放在「下载」后面；已调整为同序。
  两处均补了守卫单测（含「不得写回直接子选择器」的反例断言）。

## 网关相对资源前缀修正（2026-12-14）

- 现象：官方连接器页 7 个图标全部 404。用户初判为「反代没识别 `/app/plugins` 路由」。
- 实测纠正：该路径**不在 DSH 路由表**里，自动识别不可能发现它。真实链路是——官方 bundle 的 `require.asset()` 返回**相对**路径，页面 URL `/app/fn-deepseek-harness` 无结尾斜杠，浏览器按 RFC 3986 丢掉最后一段，得到 `/app/plugins/...`，少了应用段。同一资源在正确前缀下返回 200（`image/svg+xml`，5535 字节），页面内 `naturalWidth` 为 0。
- 修法：网关 bridge 的 `mapUrl` 在判定前先按 `prefix + '/'` 为基址重算**相对**引用；绝对地址、协议相对地址、外部来源一律不动。未把 `/app` 加入转发白名单——那是 fnOS 宿主自己的命名空间，转发会打乱宿主页面路由。
- 边界确认（回答「能否统一到自动识别」）：
  | 通道 | 现状 |
  | --- | --- |
  | HTTP 接口前缀 | 自动识别已覆盖（每 3 秒扫 `webServer` 的 `exact`/`prefixes`） |
  | WebSocket 升级 | 自动识别**已覆盖**（同一函数也读 `upgrades`） |
  | 浏览器 ws/wss 改写 | bridge 已按页面协议自动选 `ws:`/`wss:` |
  | 相对路径资源 | 本次修复，按前缀重算基址 |
  网关内置前缀列表（`/api`、`/plugins`、`/open-in-app`、`/fnos-plugins/*`、`/codebuddy`）属应用自有浏览器面，本次未改动；是否收敛到自动识别需先验证路由表可见性，留待单独评估。
- 该修复在应用壳（网关 bridge）里，必须重装 FPK；已验证 9.0.6 升级安装后生效。

## 真机真实交互补测（2026-12-14 晚）

按「真实交互而非单测」的要求，在 fnOS 桌面 iframe 内逐项操作飞牛设置：

- **必须走 iframe**：顶层标签页直接打开 `/app/fn-deepseek-harness` 时 `isTop === true`，插件的环境探测判为非 fnOS 宿主，显示「当前环境不支持」。这是测试方式问题，不是缺陷；正确姿势是在 fnOS 桌面点应用图标，让页面落在应用窗口的 iframe 内。
- 已实测通过：授权目录（5 个目录）、插件管理（工具箱 / npm 镜像 / 依赖修复 / agent skill 清理）、运行（端口、进程、内存）、日志（实时 `[proxy]` 行）、网关反代卡片（自动识别 6 个前缀）。
- **发现并修复一个真实缺陷**：`PUT /plugins/dsh-fnos/gateway/proxy-paths` 响应里的 `auto` 与 GET 不同形（前者是字符串数组，后者是识别结果对象）。卡片的 `save()` 用响应 `setAuto()`，导致**保存一次手动前缀后必然出现「自动识别已关闭 / 读不到宿主路由表」的假告警**，而同时 GET 仍报 `available: true`。修法是让 PUT 也返回完整识别结果；落盘文档仍是纯数组（网关只关心前缀）。并补「GET 与 PUT 的 auto 字段集必须一致」的守卫用例。
- 仍待补的真机交互：授权目录增删、`/fn` 文件引用、会话日志导出到 NAS、主题跟随、账号登录中继、依赖修复执行、应用内插件安装/卸载、npm 镜像实际切换、插件索引源、运行时进程终止、真实 WebSocket/SSE 转发。

## 真实交互测试第二轮（2026-12-15）

按风险优先级补测，全部在 fnOS 桌面 iframe 内用真实点击/真实通道完成：

- **WebSocket**：`/api/remote.mux`（会话流核心通道）经 bridge 改写为 `/app/fn-deepseek-harness/api/remote.mux` 后握手成功（OPEN）。
- **SSE**：插件事件流与网关 allowlist 事件流均 OPEN，后者收到 `{version:1, paths:[…]}`。
- **自动识别动态生效**：`dshmarket` 的 66 条路由被识别为 `/dsh-market`，直连返回 200 + `marketVersion 1.88.2`。
- **生命周期回收**：停用 `dshmarket` 后 6 秒内 `/dsh-market` 从前缀集合消失（6→5），重新启用后自动恢复（5→6）。
- **三层路径判定**：已识别→改写后 200 JSON；手动前缀但插件未装→改写后 404 无 content-type；未登记→不改写、404 + text/html。三者可区分，证明改写只对登记前缀生效。
- **授权目录增删**：添加（fnOS 宿主选择器）→ 出现在接口与列表；打开（真实点击）→ 文件管理器弹出；取消授权（二次确认）→ 移除并恢复原状。
- **`/fn` 引用**：面板打开、树按需加载、勾选插入 chip、取消勾选移除 chip（双向对账）。
- **导出到 NAS**：生成 15252 字节 zip 到 `/vol2/1000/Files`。
- **npm 镜像切换**：切 yarn 生效、接口确认；切回 npm 恢复。
- **依赖修复诊断**：返回 4 条 pipe-union 条目。

测试方式上的两个坑（已记录，避免后续误判为缺陷）：
1. 「添加授权目录」的选择器由 fnOS 宿主在**顶层文档**渲染，不在 DSH iframe 内，只在 iframe 里查 DOM 会误以为没弹出。
2. 「取消授权」的确认框渲染在 body 末尾；只看设置弹框文本会误判为「点了没反应」。
