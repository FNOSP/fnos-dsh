---
id: PLAN-FNOS-073
title: PLAN-FNOS-073 统一 fnOS 运行环境判定
description: 以纯分类模块、网关判据和异步环境快照替代分散的 DOM/UA/同步 SDK 标志判据，统一服务与组件能力，删除旧 host-bridge 模块并更新测试与文档。
requirement: /requirements/FNOS-073-unified-fnos-environment
status: in-progress
owner: tnnevol
planDate: 2026-12-18
targetVersion: 10.1.9
lastVerified: 2026-12-18
---

# PLAN-FNOS-073 统一 fnOS 运行环境判定

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-073 |
| 计划日期 | 2026-12-18 |
| 对应需求 | [FNOS-073](/requirements/FNOS-073-unified-fnos-environment) |
| 计划状态 | 实施中（包级实现与测试通过；全仓 check --all、文档构建、版本 10.1.9 与含插件的 x86 FPK 已完成；真实 NAS 验收待执行） |

## 技术分析

- **唯一宏观判据**：`environment.ts` 的 `isFnosGatewayEnvironment()` 读取 `document.querySelector('base')?.href`，用 `new URL(base).pathname.startsWith('/app/')` 判定应用网关环境。现场核验：网关页注入 `<base href="/app/fn-deepseek-harness/">`；直连 DSH 端口没有 `<base>` 也没有持久网关标记（`__FNOS_GATEWAY_CONFIG__` 被 bridge script 在执行后删除，不能当判据）。
- **子环境分类**：网关环境内 `classifyGatewayEnvironment({ isWeb, isStandaloneWeb })`：`!isWeb → nas-app`；`isWeb && isStandaloneWeb → nas-web`；否则 `nas-iframe`。`classifyFnosEnvironment` 先判断网关，非网关直接 `non-gateway`，不读取 SDK 标志。
- **异步快照**：`runtime-env.ts` 惰性初始化快照；非网关返回 `non-gateway` 且不创建 SDK；网关调用注入的 SDK 工厂后 `await sdk.ready()`，再读取最终 `isWeb/isStandaloneWeb` 分类并通知订阅者。`useFnosEnvironment()` 用 `useSyncExternalStore` 订阅；未解析网关页返回 `undefined`；ready 失败清理进行中状态以便重试。
- **SDK 构造前载体归一化**：`sdk-carrier.ts` 只保留 `isInIframe()` 与 `shouldForceWebCarrier(ua, inIframe)`，用于 SDK 构造前临时剥离普通 iframe UA 中的 `FNAppVer/` 段；改名后 `sdk.ts` 仍只在 iframe 且 UA 含 `FNAppVer/` 时归一化，不参与环境分类。
- **移除旧模块**：删除 `host-bridge.ts`（同步 `require('./sdk.ts')` 读初始标志的伪判据）与 `runtime-env.ts` 的静态布尔常量；能力通过 `hasFnosHostBridge`、`usesAppAuthFlow`、`showsFnosFileManagerEntry` 从环境派生。
- **服务层**：
  - `file-manager.ts`、`file-opener.ts`：非网关直接失败不建 SDK；网关内 `await sdk.ready()` 后分类，仅 `nas-iframe/nas-app` 调 SDK 宿主方法；`nas-web`/非网关明确失败。
  - `path-opener.ts`：非网关保留原始 `openPath/remote.open` 行为且不建 SDK；网关内按分类判断宿主桥，无桥明确报错不回退原生。
  - `present-open.ts`：仅网关环境安装 fetch 拦截；`present.host` 与 `present.open` 在 `sdk.ready()` 后按是否有宿主桥返回可用/503。
  - `authorized-directory-picker.ts`、`AuthorizedDirectoriesCard.tsx`：非网关直接失败/提示；网关内就绪后分类，`nas-web` 走 `openAppAuth`，其余宿主直调。
  - `sdk-title.ts`、`theme-bridge.ts`、`language-sync.ts`：只在网关环境创建 SDK 并等 `ready()`；标题桥与语言同步仅 `nas-iframe`；主题桥在 `nas-iframe` 订阅 `os/theme`，`nas-app` 只读初始配置（移动端 API 不支持 `$on`），`nas-web`/非网关跳过；均在订阅前加非网关早退。
  - `web-actions.ts`：网关控制地址可用性由 `isFnosGatewayEnvironment()` 决定。
- **入口与组件**：`client/index.ts` 用 `isFnosGatewayEnvironment()` 注册 fnOS 座位并调用 `resolveFnosEnvironment(createTrimApp)`（失败记日志）；`official-shortcuts.ts` 当时用同一网关判据（2026-12-21 由 [FNOS-075](/requirements/FNOS-075-fnos-settings-shortcut-all-environments) 修订为全 Web 环境拦截，不再使用网关判据）；`browser-refresh-shortcut.ts` 改为订阅环境，仅在 `nas-iframe` 挂载热键组件。`FnosConfigDialog` 按网关判据决定授权目录缺省页，整个网关环境渲染卡片（卡片内部按环境隐藏按钮）；`FnosOpenInHeaderAction`、`FnosSessionLogHeaderAction`、`RuntimeLogPanel`、`FnosSettingsDocumentAction`、`FnosAuthorizedPicker`、`AuthorizedDirectoriesCard` 用 `useFnosEnvironment()` 及 `showsFnosFileManagerEntry`/`hasFnosHostBridge` 判断入口；NAS App 长按监听以 `environment === 'nas-app'` 挂在树上，授权回调订阅仍在发起授权处建立；`FnosSettingsDocumentAction` 在 `ready()` 后按分类拒绝无宿主桥环境，不再用 `!sdk.isWeb` 误拒 App。
- **注释**：同步清理旧 `embedded/standalone`、`isWeb === false` 无文件管理器、独立浏览器无宿主桥等模糊或矛盾注释，统一使用 `nas-iframe/nas-app/nas-web/non-gateway` 术语；测试静态断言同步改为新 API/钩子（必要时剥注释检查）。

## 影响范围

| 文件 | 变更 |
| --- | --- |
| `plugins/dsh-fnos-plugin/src/client/services/environment.ts` | 重写为网关判据 + 子环境分类 + 能力映射纯函数 |
| `plugins/dsh-fnos-plugin/src/client/services/runtime-env.ts` | 改为惰性异步环境快照、订阅、`resolveFnosEnvironment`、测试重置 |
| `plugins/dsh-fnos-plugin/src/client/services/use-fnos-environment.ts`（新增） | React 环境订阅 hook |
| `plugins/dsh-fnos-plugin/src/client/services/sdk-carrier.ts`、`sdk.ts` | 载体归一化纯函数改名；不参与环境分类 |
| `plugins/dsh-fnos-plugin/src/client/services/host-bridge.ts`（删除） | 移除同步读取 SDK 初始标志的旧模块 |
| `plugins/dsh-fnos-plugin/src/client/services/{app-auth,authorized-directory-picker,file-manager,file-opener,path-opener,present-open,web-actions,language-sync,theme-bridge,sdk-title}.ts` | 改用统一分类/网关判据/异步就绪后判断 |
| `plugins/dsh-fnos-plugin/src/components/{AuthorizedDirectoriesCard,FnosAuthorizedPicker,FnosConfigDialog,FnosOpenInHeaderAction,FnosSessionLogHeaderAction,FnosSettingsDocumentAction,RuntimeLogPanel}.tsx` | 接入环境 hook 与派生能力，更新入口条件与注释 |
| `plugins/dsh-fnos-plugin/src/client/index.ts`、`shortcuts/{official-shortcuts,browser-refresh-shortcut}.ts` | 入口按网关环境注册并启动异步解析；刷新快捷键改为按 `nas-iframe` 订阅挂载；飞牛设置快捷键曾纳入同一网关判据，已由 FNOS-075 移除该判据并保留无条件注册 |
| `plugins/dsh-fnos-plugin/tests/client/{environment,runtime-env,sdk,language-sync,file-opener,open-in-header-action,entry-actions-contract,path-opener,present-open,authorized-directory-picker,config-dialog,web-runtime-card,input-picker-geometry,app-auth-callback}.spec.ts`、`tests/contracts/package-contract.spec.ts` | 重写/更新环境矩阵、异步快照与服务回归断言 |
| `docs/requirements/FNOS-073-unified-fnos-environment.md`、`docs/plans/PLAN-FNOS-073-unified-fnos-environment.md`、`docs/tests/FNOS-073-unified-fnos-environment.md`（新增）及索引/sidebar | 环境模型、实现记录与测试用例 |

## 任务分解

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| T01 | 统一环境分类、异步快照、hook 与载体归一化 | 已完成（包级） |
| T02 | 服务层改用统一环境并删除 host-bridge 旧判据 | 已完成（包级） |
| T03 | 组件、入口与快捷键接入环境快照并更新注释 | 已完成（包级；设置快捷键的网关门控已由 FNOS-075 取消） |
| T04 | 重写/更新测试并通过类型检查与包级测试 | 已完成（typecheck 通过；65 文件 1038 条通过） |
| T05 | 全仓检查、版本更新、FPK 构建与真实 NAS 验收 | 进行中（全仓检查、文档构建、版本 10.1.9 与 x86 FPK 已完成；真实 NAS 验收待执行） |

## 验证

- 包级：`pnpm --filter @tnnevol/dsh-fnos typecheck` 通过；`pnpm --filter @tnnevol/dsh-fnos test`：65 个测试文件、1038 条测试全部通过。
- 仓级：`pnpm run check --all` 通过，27 个 turbo 任务成功（含全仓 typecheck/test、SDD、i18n 与文档构建）。
- 发版：`pnpm run version -- patch --yes` 生成 `chore: release v10.1.9` 提交与本地 tag；`fnos-dsh-cli build --fpk --app fn-deepseek-harness --bundle-dsh-plugins` 产出带 `@tnnevol/dsh-fnos@10.1.9` 插件包的 FPK（见测试文档产物路径）。
- 真机：NAS iframe、NAS App、NAS Web 独立页与直连 DSH Web 的行为待 10.1.9 安装后验收（见测试用例文档 TC-073-*）。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-21 | 飞牛设置快捷键范围由 FNOS-075 接续：不再按网关环境放行，改为所有 Web 环境拦截并通过 Linux 固定操作兜底；本计划的统一环境分类、SDK 就绪判定、其它网关入口与刷新快捷键门控保持不变。 |
