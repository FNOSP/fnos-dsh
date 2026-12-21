---
id: FNOS-073
title: FNOS-073 统一 fnOS 运行环境判定测试用例
description: 验证统一环境分类、异步 SDK 快照与订阅、服务与组件能力边界以及旧判据清理；含包级与真实 NAS 待验证用例。
requirement: /requirements/FNOS-073-unified-fnos-environment
plan: /plans/PLAN-FNOS-073-unified-fnos-environment
status: in-progress
owner: tnnevol
targetVersion: 10.1.9
lastVerified: 2026-12-18
verifiedAt: 2026-12-18
---

# FNOS-073 统一 fnOS 运行环境判定测试用例

> 关联需求：[FNOS-073](/requirements/FNOS-073-unified-fnos-environment)；关联计划：[PLAN-FNOS-073](/plans/PLAN-FNOS-073-unified-fnos-environment)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-073-01 | `<base href="/app/...">` 宏观判据；缺失/非法/非 `/app/` 均非网关 | 把普通 DSH Web 或其它子路径当成 fnOS 网关 |
| FNOS-073-02 | 网关内 SDK 最终标志三种子环境；`isWeb=false` 归 App | 同步读初始值把 App/独立页误判为 iframe |
| FNOS-073-03 | `resolveFnosEnvironment` 等 `ready()` 后分类、通知订阅、缓存/重试、非网关不建 SDK | 提前发布错误环境、未处理 rejection |
| FNOS-073-04 | 文件/路径/呈现打开、授权直调与授权页、标题/语言/主题/刷新快捷键按环境分流 | App 被误拒、NAS Web 走宿主直调或回退原生 |
| FNOS-073-05 | 组件入口显隐与旧常量/旧模块删除 | 入口矛盾或残留无效判断 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-073-01 | 01 | 宏观判据：合法网关 base | stub `document.querySelector('base')` 返回 `http://nas.local:5666/app/fn-deepseek-harness/`，window 为空 | `isFnosGatewayEnvironment()` | 返回 `true`，不读 `window.parent` | P0 | 通过（包级） |
| TC-073-02 | 01 | 宏观判据：缺失/非 `/app/`/非法 URL/无 document | 分别 stub 无 base、`/other/app/`、`not a url`、`document=undefined` | 调用 `isFnosGatewayEnvironment()` | 均返回 `false` 且不抛错 | P0 | 通过（包级） |
| TC-073-03 | 02 | 网关三态分类 | `classifyGatewayEnvironment` | 输入 `(true,false)`、`(false,false)`、`(true,true)`、`(false,true)` | 依次得到 `nas-iframe`、`nas-app`、`nas-web`、`nas-app` | P0 | 通过（包级） |
| TC-073-04 | 02 | 非网关不读 SDK 标志 | stub 无 base | `classifyFnosEnvironment` 传任意 `isWeb/isStandaloneWeb` | 始终 `non-gateway` | P0 | 通过（包级） |
| TC-073-05 | 02 | 能力映射 | 无 | `hasFnosHostBridge`、`usesAppAuthFlow`、`showsFnosFileManagerEntry` 遍历五种环境 | 宿主桥仅 iframe/App 为 true；授权页仅 `nas-web`；文件管理器入口仅宿主桥环境 | P0 | 通过（包级） |
| TC-073-06 | 03 | 非网关解析不创建 SDK | stub 无 base | `resolveFnosEnvironment(createSdk)` | 返回 `non-gateway`，`createSdk` 未调用，快照为 `non-gateway` | P0 | 通过（包级） |
| TC-073-07 | 03 | 网关 iframe 解析 | stub 网关 base；SDK ready 后 `isWeb=true,isStandaloneWeb=false` | `resolveFnosEnvironment` | 返回 `nas-iframe`，`ready` 调用一次 | P0 | 通过（包级） |
| TC-073-08 | 03 | 网关 App：初始值误判防护 | stub 网关 base；SDK 初始 `isWeb=true`，`ready()` 后置 `false` | 解析前读快照；await 解析 | 解析前 `undefined`，最终 `nas-app` | P0 | 通过（包级） |
| TC-073-09 | 03 | 网关 NAS Web 独立页 | stub 网关 base；SDK `ready()` 后 `isStandaloneWeb=true` | `resolveFnosEnvironment` | 返回 `nas-web` | P0 | 通过（包级） |
| TC-073-10 | 03 | 订阅与结果缓存 | stub 网关 base；两次解析 | 订阅回调记录快照；两次调用 | 回调只收到一次 `nas-iframe`，SDK 仅创建一次 | P1 | 通过（包级） |
| TC-073-11 | 03 | ready 失败后重试 | stub 网关 base；首个 SDK ready reject | 先期待 rejects；再用第二个 SDK 解析 | 首个错误抛出；第二次返回 `nas-app` 并写入快照 | P1 | 通过（包级） |
| TC-073-12 | 04 | 文件管理器：iframe/App 成功、NAS Web/非网关失败、先 ready | stub base；注入 SDK 桩 | `openFnosFileManager` | iframe/App 调用 `openFileManager` 且先 ready；NAS Web 抛 `fnos-open-unavailable`；非网关抛同错不建 SDK | P0 | 通过（包级） |
| TC-073-13 | 04 | 文件打开：目录/文件分流与 App 可用 | stub base；SDK 桩 | `openFnosEntry` | 目录调 `openFileManager`、文件调 `openFile`；App（`isWeb=false`）可用；NAS Web/非网关抛宿主桥错误 | P0 | 通过（包级） |
| TC-073-14 | 04 | 路径打开：非网关回退、网关无桥报错、App 可用 | stub 本地/网关 + SDK 桩 | `installFnosPathOpener` 后调用 `openPath` | 非网关不建 SDK 走原 opener；NAS Web 抛错不回落；网关 iframe/App 走 `sdk.openFile`；SDK 失败转换文案 | P0 | 通过（包级） |
| TC-073-15 | 04 | 呈现打开：宿主可用与 503 | stub 网关 base；SDK 桩 | fetch `present.host`/`present.open` | iframe 可用并解析路径打开/揭示；NAS Web 与无桥返回 503/不可用；非网关不安装拦截 | P0 | 通过（包级） |
| TC-073-16 | 04 | 授权选择与授权页 | stub 网关/非网关；SDK 桩 | `pickAuthorizedDirectory` | 非网关直接 failed 不建 SDK；NAS iframe 直调 `pickSharedFile`；NAS Web 走 `openAppAuth` 并返回 `authorization-pending`；取消/失败/成功折叠语义保持 | P0 | 通过（包级） |
| TC-073-17 | 04 | 语言同步：仅 NAS iframe | stub 网关 base；SDK 桩（`isWeb=false`、`isStandaloneWeb=true`、非网关） | `installFnosLanguageSync` | 仅 iframe 调用 `getPlatformConfig` 并订阅 `os/language`；App/NAS Web/非网关不切换；清理后解绑 | P1 | 通过（包级） |
| TC-073-18 | 04 | 标题桥与主题桥门控 | stub 网关 base；SDK 桩；无网关 | `installFnosPageTitle` | iframe 设置标题；NAS Web 不设置；非网关不创建 SDK | P1 | 通过（包级） |
| TC-073-19 | 04 | 组件入口静态契约 | 源码扫描 | 检查 `FnosOpenInHeaderAction`、`FnosSessionLogHeaderAction`、`RuntimeLogPanel`、`FnosSettingsDocumentAction`、`AuthorizedDirectoriesCard`、`FnosAuthorizedPicker`、`FnosConfigDialog` | 均用 `useFnosEnvironment`/统一 helper；无 `HAS_FNOS_HOST_BRIDGE`、`SHOWS_FILE_MANAGER_ENTRY`、`IS_FNOS_*` 旧常量；网关环境渲染授权卡片；NAS App 长按条件为 `environment === 'nas-app'` | P0 | 通过（包级） |
| TC-073-20 | 05 | 旧模块与旧判据删除 | 文件存在性检查 | 查找 `host-bridge.ts` 与源码旧 API | 文件不存在；无双依赖；入口仍使用网关判据；`official-shortcuts` 不再使用 `isFnosGatewayEnvironment()` 或返回 `pass`，飞牛设置快捷键全 Web 环境行为由 FNOS-075 用例覆盖；`sdk.spec` 载体归一化用例仍通过 | P1 | 通过（包级；快捷键断言已按 FNOS-075 修订） |
| TC-073-21 | 04 | 真实 NAS：NAS iframe | 真实 NAS 10.1.9 应用中心 iframe 打开 DSH | 检查会话头部菜单、设置 Web 参数/授权目录/日志页，触发打开目录与设置文件动作 | 文件管理器入口可见，授权目录可添加/打开/取消，F5 刷新保持页面，主题/标题/语言跟随 | P0 | 待执行 |
| TC-073-22 | 04 | 真实 NAS：NAS Web 独立页 | 真实 NAS 10.1.9 新建标签页打开 `/app/fn-deepseek-harness/` | 检查授权目录、会话日志菜单、连接器；尝试添加授权 | 授权列表/刷新/取消可用，添加授权与打开目录隐藏，授权页回调可刷新列表；无文件管理器入口；App 特定长按不出现 | P0 | 待执行 |
| TC-073-23 | 04 | 真实 NAS：NAS App | fnOS App 内打开 DSH | 检查打开目录、日志入口、长按菜单、主题语言 | 宿主桥入口与分享目录按定义可用；长按唤出菜单；语言不因缺 `$on` 报错 | P0 | 待执行 |
| TC-073-24 | 01 | 非网关真实环境回归：直连 DSH Web / 本地开发 | 直连 NAS 上 DSH 监听端口或本地 `dsh web` | 检查 fnOS 专属入口与打开文件 | 不出现 fnOS 专属入口；不拦截 `present.host`；不调用 fnOS SDK；原 DSH 打开路径行为不变 | P0 | 待执行 |

## 执行结果

- 2026-12-18 包级：`pnpm --filter @tnnevol/dsh-fnos typecheck` 通过；`pnpm --filter @tnnevol/dsh-fnos test` 通过 65 个测试文件、1038 条测试（环境分类、异步快照、SDK 载体、服务与组件静态契约等）。
- 2026-12-18 仓级：`pnpm run check --all` 通过（27 个 turbo 任务、SDD 72/72/61、i18n 9 语言与文档构建均通过）；`pnpm run version -- patch --yes` 生成 10.1.9 版本提交与本地 tag；含 `@tnnevol/dsh-fnos@10.1.9` 的 x86 FPK 已构建并核对包内插件含统一环境代码：`apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.9-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.9-dsh-0.3.0-rc.2.fpk`。
- 真实 NAS 用例 TC-073-21..24 待 10.1.9 FPK 安装后执行。
- 2026-12-21 范围修订：飞牛设置快捷键的网关门控由 FNOS-075 取代，TC-073-20 的该项断言同步更新；本文件其余环境分类、服务、组件与真机待验收项不变。FNOS-075 的包级与本地浏览器验证记录见 [FNOS-075 测试用例](/tests/FNOS-075-fnos-settings-shortcut-all-environments)。
