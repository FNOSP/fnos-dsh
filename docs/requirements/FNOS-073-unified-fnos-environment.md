---
id: FNOS-073
title: FNOS-073 统一 fnOS 运行环境判定
description: 统一插件客户端的环境判定：先按应用网关注入的 base 是否为 /app/ 区分网关环境与非网关环境；仅网关环境再在 SDK 异步就绪后按 isWeb/isStandaloneWeb 分为 NAS iframe、NAS App 与 NAS Web 网关独立页，消除 UA、DOM iframe、同步读取初始 SDK 标志与旧注释造成的漂移和入口矛盾。
status: in-review
owner: tnnevol
targetVersion: 10.1.9
lastVerified: 2026-12-18
---

# FNOS-073 统一 fnOS 运行环境判定

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-073 |
| 提出日期 | 2026-12-18 |
| 需求状态 | 待验收（包级实现与用例已通过；真实 NAS 验收待执行） |
| 关联计划 | [PLAN-FNOS-073 统一 fnOS 运行环境判定](/plans/PLAN-FNOS-073-unified-fnos-environment) |
| 后续变更 | [FNOS-075 全 Web 环境拦截飞牛设置快捷键](/requirements/FNOS-075-fnos-settings-shortcut-all-environments) |
| 前序需求 | [FNOS-072](/requirements/FNOS-072-web-params-and-authorized-picker) |
| 影响应用 | `@tnnevol/dsh-fnos`（插件客户端）、`fn-deepseek-harness`（FPK，随插件版本更新） |
| 目标版本 | 10.1.9（patch） |

## 需求背景

插件客户端历史上同时存在多套环境判据：按 `window.parent !== window` 判是否内嵌、按 User-Agent 的 `FNAppVer/` 判 App、在模块加载时同步读取 SDK 的初始 `isWeb/isStandaloneWeb`、以及散落在组件里的多个布尔常量（`HAS_FNOS_HOST_BRIDGE`、`SHOWS_FILE_MANAGER_ENTRY`、`SHOWS_AUTHORIZED_DIRECTORIES`、`IS_FNOS_WEB_RUNTIME` 等）。SDK 构造后初始值为 `isWeb=true, isStandaloneWeb=false`，要等异步 `ready()` 才变成实际标志，同步读取会把 App 和 NAS Web 独立页都误判成 iframe；DOM iframe 又无法区分普通浏览器 iframe 与 App；UA 判定与实际载体不一致。结果同一环境在不同入口被归到不同类别，文件管理器入口、授权页、语言与主题同步、快捷键等各自出现矛盾。

## 环境模型

| 层级 | 判定 | 结果 | 说明 |
| --- | --- | --- | --- |
| 宏观 | 页面存在应用网关注入的 `<base href="/app/<应用名>/">` | 网关环境 | 唯一判据是 `<base>` 的 URL pathname 以 `/app/` 开头；没有 `<base>`、非法 URL、pathname 非 `/app/` 一律非网关 |
| 宏观 | 不满足上一条 | 非网关环境 `non-gateway` | 不再细分，不读取 SDK 标志、不看 UA 或 iframe；直连 DSH Web 端口与本地 `dsh web` 均属此类 |
| 网关子环境 | `isWeb=true, isStandaloneWeb=false` | `nas-iframe`（NAS iframe） | 宿主桥可用，文件管理器入口可用 |
| 网关子环境 | `isWeb=false` | `nas-app`（NAS App） | SDK 走 mobile/原生宿主分支，宿主桥可用；不看 `isStandaloneWeb` 的初始值 |
| 网关子环境 | `isWeb=true, isStandaloneWeb=true` | `nas-web`（NAS Web 网关独立页） | 无宿主桥；授权走向 `openAppAuth` 授权页；授权目录列表/刷新/取消仍可用 |

所有子环境分类必须发生在 `await sdk.ready()` 之后；SDK 初始值不参与分类。

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-073-01 | P0 | 唯一宏观网关判据 | 仅存在 `/app/` 前缀的 `<base>` 才启用 fnOS 网关能力；直连 DSH Web 与本地开发不出现 fnOS 专属入口 | 包级已实现并测试 |
| FNOS-073-02 | P0 | 网关内三种子环境统一分类 | 文件打开、文件管理器、授权入口、呈现打开、路径打开、主题、标题、刷新快捷键等对同一环境得出一致结论（飞牛设置快捷键的范围另见 FNOS-075） | 包级已实现并测试 |
| FNOS-073-03 | P0 | 网关快照异步解析与订阅 | 客户端入口在网关环境创建一次 SDK 并等待 `ready()` 后发布环境；组件通过订阅感知，不再同步读初始标志 | 包级已实现并测试 |
| FNOS-073-04 | P0 | 能力按统一环境派生 | NAS iframe 与 NAS App 有宿主桥并显示文件管理器/打开目录/打开配置文件/导出 NAS 入口；NAS Web 独立页无宿主桥，隐藏依赖宿主桥入口，仍显示授权目录列表并走授权页 | 包级已实现并测试 |
| FNOS-073-05 | P1 | 清理旧判据与旧注释 | 删除同步读取 SDK 的 `host-bridge.ts` 与 DOM/UA 判据；源码/测试中不再保留 `embedded/standalone` 旧分类、旧常量和自相矛盾的 `isWeb === false` 注释 | 包级已实现并测试 |

## 行为约束

- **不按 UA 或 DOM iframe 判定运行环境**：`window.parent !== window` 只用于 SDK 构造前的载体归一化（`shouldForceWebCarrier`），不作为网关或子环境判据；UA 的 `FNAppVer/` 不参与判定。
- **SDK 初始值不可用**：任何子环境分类都必须在 `await sdk.ready()` 之后读取 `isWeb/isStandaloneWeb`；非网关环境直接返回 `non-gateway` 且不创建 SDK。
- **非网关不启用 fnOS 网关能力**：非网关环境下不安装呈现文件拦截器、不创建标题/主题/语言/路径 SDK，也不启用依赖应用网关的入口；原生 DSH 行为保留。飞牛设置快捷键不属于网关能力，自 [FNOS-075](/requirements/FNOS-075-fnos-settings-shortcut-all-environments) 起在所有 Web 环境拦截并可打开飞牛设置，不再作为环境判据的使用方。
- **宿主桥边界**：宿主桥只在 `nas-iframe` 与 `nas-app` 可用；`nas-web` 与 `non-gateway` 下文件管理器、打开文件/目录等调用明确失败，不回落 `xdg-open` 或桌面首页。
- **授权路径**：`nas-web` 走 `openAppAuth('pickSharedFile')` 授权页并监听回调；`nas-iframe/nas-app` 直调 `pickSharedFile`。
- **环境相关界面能力**：文件管理器/打开目录/打开配置文件/导出到 NAS 入口跟随宿主桥，在 NAS iframe 与 NAS App 显示，NAS Web 独立页隐藏；授权目录设置卡片的「添加授权」在宿主桥可用时显示，「打开」「导出 NAS」与选择器头部/右键入口按同一宿主桥能力；卡片的授权列表、刷新、取消授权不按宿主桥隐藏（仅非网关环境显示缺省页）；NAS App 保留长按唤出菜单，NAS Web 与 NAS iframe 不挂长按；浏览器刷新快捷键仅在 NAS iframe 接管；标题桥与语言同步仅在 NAS iframe；主题读取在 NAS iframe 与 NAS App 可用（App 只读初始配置，不订阅事件）。
- **不改变 FNOS-072 授权目录列表与刷新能力**：NAS Web 独立页的列表/刷新/取消仍走 Host 路由；不恢复会误屏蔽列表的旧门控。

## 不在范围内

- 不修改 `@trimjs/web-app` 或应用网关的注入脚本；网关 `<base>` 注入行为保持不变。
- 不实现 FNOS-072-09（独立 DSH Web 直连端口 Web 参数宿主转发）；该需求另案实施。
- 不调整未受环境判据影响的业务功能、视觉样式或文案。

## 验收标准

1. 纯函数分类覆盖非网关（任意 SDK 标志）、NAS iframe、NAS App（包括 `isWeb=false` 且 `isStandaloneWeb=true` 的输入）、NAS Web 独立页；`<base>` 缺失/非法/非 `/app/` 均为非网关。
2. `resolveFnosEnvironment` 仅在网关环境创建 SDK，并在 `await sdk.ready()` 之后读取最终标志；能区分初始值 `isWeb=true` 但最终为 App/独立页的情形；订阅者收到更新且结果缓存；ready 失败可重试；非网关不创建 SDK。
3. 服务与组件不再引用已删除的旧常量/函数；`pnpm --filter @tnnevol/dsh-fnos typecheck` 与 `test` 全部通过。
4. 文件管理器、文件打开、路径打开、呈现打开、授权选择、授权卡片、设置动作、日志入口、会话日志菜单、刷新快捷键均有按新区分的回归用例；飞牛设置快捷键改由 FNOS-075 覆盖全 Web 环境。
5. 真实 NAS 升级 10.1.9 后验证 NAS iframe、NAS App 与 NAS Web 独立页下入口与授权行为符合上表；未执行前状态保持待验收。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-18 | 新增 FNOS-073：按用户反馈统一环境判定与旧注释，替换 DOM/UA/同步 SDK 标志判据与旧常量；实现与包级测试完成，目标版本 10.1.9（patch）；真实 NAS 验收待执行。 |
| 2026-12-21 | 快捷键范围变更（FNOS-075）：飞牛设置快捷键改为所有 Web 环境拦截并打开飞牛设置，不再使用 `isFnosGatewayEnvironment()` 放行；刷新快捷键、环境分类与 SDK/网关门控保持不变。 |
