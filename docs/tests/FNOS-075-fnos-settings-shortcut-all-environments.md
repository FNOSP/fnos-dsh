---
id: FNOS-075
title: FNOS-075 全 Web 环境拦截飞牛设置快捷键测试用例
description: 验证飞牛设置快捷键在网关与非网关 Web 环境一律拦截并打开弹框，Linux Web 通过官方固定操作兜底，macOS/Windows 保留可编辑命令，且弹框、其它快捷键与官方设置不受影响。
requirement: /requirements/FNOS-075-fnos-settings-shortcut-all-environments
plan: /plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments
status: in-progress
owner: tnnevol
targetVersion: 10.1.11
lastVerified: 2026-12-21
verifiedAt: 2026-12-21
---

# FNOS-075 全 Web 环境拦截飞牛设置快捷键测试用例

> 关联需求：[FNOS-075](/requirements/FNOS-075-fnos-settings-shortcut-all-environments)；关联计划：[PLAN-FNOS-075](/plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-075-01 | 非网关与网关页面注册同一命令、`resolve` 不再放行、注册参数与打开动作不变 | 仍按 `<base>` 或其它环境判据跳过命令；只拦截不打开设置 |
| FNOS-075-02 | Linux Web 不走非法可编辑默认；固定命令登记与消费 `Ctrl + ,`；输入法、其它修饰键、终端、重复与模态边界；卸载释放 | Linux 插件加载抛 `Unsupported Web shortcut`；消费不生效或误触其它快捷键 |
| FNOS-075-03 | 官方设置 `Ctrl/Cmd + Alt + ,`、普通按键、弹框已打开重复按键、刷新与 Desktop 行为不变 | 误拦官方快捷键；弹框叠开或意外关闭；改变非目标平台 |

## 测试环境

| 环境 | 用途 | 说明 |
| --- | --- | --- |
| 包级（Vitest，Node） | 注册参数、白名单、`resolve` 与 Linux 输入观察逻辑 | 真实调用 `registerOfficialShortcuts`；官方 registry 依赖 `dsh-client-store` 的运行时 zustand 未生产安装，单测以假 `ctx.shortcuts` 记录注册、直接调用真实纯函数与输入监听回调；不改生产代码 |
| 本地 DSH Web（macOS Chrome，`127.0.0.1:8070`） | macOS 非网关真机浏览器行为 | 构建后的插件由 `.dsh/profiles/web` 本地链接加载；页面 `<base>` 为 `http://127.0.0.1:8070/`，不属于 `/app/` 网关路径；用真实 CDP 按键与合成键盘事件验证 |
| 本地 DSH Web Linux 平台模拟 | Linux Web 分支行为 | 通过页面初始化脚本覆盖 `navigator.platform` 为 `Linux x86_64` 重新加载；验证 DSH 官方运行时把平台判为 Linux 并走固定操作分支；不等同于真实 Linux 发行版 |
| 真实 fnOS NAS（旧运行版本 10.1.9） | 网关独立页调查与后续验收 | 调查阶段在 10.1.9 网关独立页按真实 `⌘ + ,` 可打开旧版飞牛设置；本轮没有部署 10.1.11，全部 10.1.11 真机用例待统一部署 |
| 真实 Windows / Linux 设备 | OS 层快捷键送达与真实焦点行为 | 本轮未执行；平台分支只有包级与模拟证据 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-075-01 | 01 | macOS/Windows Web 注册可编辑默认键 | 假 `ctx.shortcuts`，runtime 为 `web` | 分别以 `platform=macos/windows` 调用 `registerOfficialShortcuts`；检查 register 参数、别名、区域、默认键、名称与打开动作 | 只调用 `register`，不调用 `registerFixed`/`observeFixedInput`；id 为 `fnos.settings.open`；默认键 `web:macos`/`web:windows` 为 `primary + Comma`；别名、区域 `page/editable`、`modals` 为空符合预期；`handled.run()` 后弹框 store 打开 | P0 | 通过（包级） |
| TC-075-02 | 01 | 网关与非网关 base 的 `resolve` 一致 | stub `document.querySelector('base')` 分别为无 base、`/`、`/app/fn-deepseek-harness/` | 调用注册后的 `resolve({ region:'page', modal:null })` 并执行结果 | 三种情况都返回 `handled`；执行后 `configDialogStore.isOpen()` 为真；没有网关放行 | P0 | 通过（包级） |
| TC-075-03 | 02 | Linux Web 白名单拒绝可编辑默认，固定组合可归一化 | 官方 `isWebBindingAllowed`、`normalizeBinding` | 检查 `primary + Comma` 在 Web Linux 的白名单结果，以及 mac/windows 结果；检查固定命令的 binding 归一化 | Linux 可编辑白名单返回 `false`，macOS/Windows 返回 `true`；固定命令 `primary + Comma` 归一化为 `control + Comma`，`registerFixed` 路径不经过可编辑白名单 | P0 | 通过（包级） |
| TC-075-04 | 02 | Linux Web 注册固定命令与输入观察器 | 假 `ctx.shortcuts`，runtime `web`、platform `linux` | 调用 `registerOfficialShortcuts` | 不调用 `register`；调用一次 `registerFixed` 与 `observeFixedInput`；固定命令 id 为 `fnos.settings.open`、label 取中文文案、keys 为 `['Ctrl', ',']`、bindings 为 `primary + Comma`、group 为 `application` | P0 | 通过（包级） |
| TC-075-05 | 02 | Linux Web `Ctrl + ,` 打开飞牛设置 | 取得注册的输入监听回调 | 分别在 `region=page` 与 `region=editable` 发送非输入法组合的 `control + Comma` | 两次都调用输入的 `consume()` 一次且 `configDialogStore` 打开 | P0 | 通过（包级） |
| TC-075-06 | 03 | Linux Web 不误触其它按键 | 取得注册的输入监听回调 | 依次输入无修饰键逗号、缺少 control、附加 alt/shift/meta、其它键 `Period`、输入法组合、已 `defaultPrevented` 的输入、终端区域 `Ctrl + ,` | 每个输入都未调用 `consume()`，弹框未打开或保持关闭 | P0 | 通过（包级） |
| TC-075-07 | 03 | Linux Web 弹框已打开与重复按键只消费 | 取得注册的输入监听回调 | 分别输入 `modal='other'` 的 `Ctrl + ,`、`repeat=true` 的 `Ctrl + ,` 与 `{type:'reset'}` | 前两者调用 `consume()` 但不打开弹框；`reset` 无动作、不打开；不出现第二次打开 | P1 | 通过（包级） |
| TC-075-08 | 02 | Linux Web 卸载释放命令与输入观察器 | 假 `ctx.shortcuts` 返回独立 disposer | 调用 `registerOfficialShortcuts` 后执行返回的卸载函数 | 先调用观察器 disposer，再调用固定命令 disposer（各一次）；无残留监听 | P1 | 通过（包级） |
| TC-075-09 | 01、02、03 | 静态契约保持正确分支 | 读取插件源码与契约测试 | 检查 `official-shortcuts.ts`、`package-contract.spec.ts` | 源码不含 `isFnosGatewayEnvironment` 与 `status: 'pass'`；含 `register`、`registerFixed`、`observeFixedInput`、`input.consume()`、`regions: ['page','editable']` 与 `handled, run: openSettings`；旧自建刷新快捷键模块仍不存在；契约测试通过 | P1 | 通过（包级） |
| TC-075-10 | 01 | 本地非网关真实按 `⌘ + ,` 打开飞牛设置 | 构建插件，本地 DSH Web 8070 已加载；`http://127.0.0.1:8070/` 非 `/app/` 网关路径；Chrome 焦点在当前标签 | 通过 CDP `press_key Meta+,`；等待后检查 `.dsh-fnos-config-dialog` 与 `aria-modal` 对话框 | 飞牛设置弹框出现，活跃 `role=dialog aria-modal=true` 为 `semi-modal-content dsh-fnos-config-dialog`；关闭按钮可关闭 | P0 | 通过（本地浏览器） |
| TC-075-11 | 01、03 | 本地非网关合成按键：页面、输入框与弹框重复按键 | 本地 8070 页面、构造可取消冒泡 `KeyboardEvent` 派发到目标；先关闭其它弹框 | 分别在 `document.body`、当前 `INPUT` 上派发 `Meta + Comma`；关闭后再次打开；弹框打开期间再次派发 | body 与 INPUT 均 `defaultPrevented=true` 且出现飞牛设置；关闭后再次按键能重新打开；弹框打开时再按 `defaultPrevented=true` 但只有同一弹框，不叠开、不关闭，store 保持打开 | P0 | 通过（本地浏览器） |
| TC-075-12 | 03 | 本地非网关其它快捷键不被飞牛设置命令误拦 | 关闭飞牛设置与官方设置弹框，焦点不阻挡键盘；本地 8070 页面 | 派发 `Meta + Alt + Comma`；检查活跃对话框；关闭官方设置后派发普通 `Comma` 与 `Meta + K` | `Meta + Alt + Comma` 由官方打开 `data-shortcut-modal="settings"` 的 DSH 设置而不打开飞牛设置（`defaultPrevented=true` 来自官方命令）；普通逗号和 `⌘ + K` 不出现飞牛设置且未由本插件消费；官方设置可关闭 | P0 | 通过（本地浏览器） |
| TC-075-13 | 02、03 | Linux 分支模拟：`Ctrl + ,` 与边界 | 本地 8070 页面用初始化脚本覆盖 `navigator.platform='Linux x86_64'` 重新加载，DSH 检测平台为 Linux；未注册其它弹框 | 分别派发合成 `Ctrl + ,`、通过 CDP 按 `Control+,`；弹框打开时再次派发 `Ctrl + ,`；关闭后派发 `Ctrl + Alt + ,`、`Ctrl + Shift + Comma` | `navigator.platform` 为 `Linux x86_64`；合成与真实 `Ctrl + ,` 均被拦截并出现飞牛设置；弹框内重复只消费不叠开，关闭按钮可关闭；`Ctrl + Alt + ,` 与 `Ctrl + Shift + Comma` 未被本插件拦截、不打开飞牛设置 | P0 | 通过（本地浏览器 Linux 平台模拟；真实 Linux 设备待验收） |
| TC-075-14 | 01 | 真实 NAS 10.1.11：网关内三种载体 | 用户统一部署 10.1.11 后，在 fnOS 应用中心 iframe、NAS App 与网关独立页分别打开 DSH | 各入口聚焦页面或输入框，按平台组合 `⌘ + ,` / `Ctrl + ,`；关闭后再次打开；检查非网关仍不出现其它 fnOS 网关入口 | 三种载体都拦截浏览器默认并打开飞牛设置；关闭按钮可用；其它网关能力按 FNOS-073 边界保持；不出现 fnOS SDK 错误 | P0 | 待执行（等待用户部署） |
| TC-075-15 | 01、03 | 真实 NAS 10.1.11：非网关直连端口 | 部署 10.1.11 后，直接打开 NAS 上 DSH Web 监听端口（无 `/app/` 网关 base） | 按 `⌘ + ,` 或 `Ctrl + ,`；检查弹框出现与页面 `<base>` 路径；检查 DSH 官方设置组合 | 弹框正常打开并拦截浏览器默认；不因为非网关放行；`Ctrl/Cmd + Alt + ,` 仍只打开 DSH 官方设置；其它原生 DSH 行为不变 | P0 | 待执行（等待用户部署） |
| TC-075-16 | 02 | 真实 Linux 浏览器与真实 Windows 浏览器 | 在真实 Linux 发行版与 Windows 系统打开部署后的 DSH Web 页面；记录浏览器版本 | Linux 按 `Ctrl + ,`、Windows 按 `Ctrl + ,`；检查快捷键面板固定/可编辑条目；按其它修饰键组合 | Linux 命中固定只读条目并打开飞牛设置，不抛 `Unsupported Web shortcut`；Windows 命中可编辑默认并打开；其它组合不误触；补充真实浏览器是否截获到页面 | P0 | 待执行（等待部署与真实设备） |
| TC-075-17 | 03 | DSH Desktop 官方快捷键回归 | 在 DSH Desktop（macOS 或 Windows）打开部署后的 DSH | 按 `primary + Comma` | 仍由 DSH 官方设置命令打开官方设置；插件不注册 Desktop 默认键、不抢绑 | P1 | 待执行（等待用户统一部署与真实 Desktop 环境；本轮无 Desktop 验收） |

> 边界说明：Linux Web 模拟用例只验证 DSH 运行时根据 `navigator.platform` 选择固定分支，以及固定观察者与真实按键链路在 Chromium 中的效果；真实 Linux 窗口系统的按键送达、输入法和系统保留快捷键需 TC-075-16 在真实设备上确认。

## 测试执行结果

### 2026-12-21 包级与本地浏览器

| 范围 | 命令/对象 | 结果 |
| --- | --- | --- |
| 包级类型检查 | `pnpm --filter @tnnevol/dsh-fnos typecheck` | 通过，`tsc -p tsconfig.json` 无错误 |
| 包级单元测试 | `pnpm --filter @tnnevol/dsh-fnos test` | 通过 70 个测试文件、1070 条测试；新增 `tests/client/fnos-settings-shortcut-registration.spec.ts` 8 条全部通过；`tests/contracts/package-contract.spec.ts` 更新后的静态契约通过 |
| 构建 | `pnpm --filter @tnnevol/dsh-fnos build` | 通过，生成 `lib/index.js`、`lib/index.d.ts` 与客户端 `lib/client.js`、`lib/style.css`（客户端产物 5.04 MB；构建输出明确打包外部依赖） |
| 本地非网关浏览器 | DSH Web `http://127.0.0.1:8070/`（macOS Chrome；`<base href="http://127.0.0.1:8070/">`、`navigator.platform=MacIntel`） | 真实 `Meta+,` 打开飞牛设置；合成按键在 `body` 与 `INPUT` 焦点均 `defaultPrevented=true` 并打开；关闭后可再次打开；弹框内再按只消费不叠开；`Meta+Alt+Comma` 打开 DSH 官方设置 `data-shortcut-modal="settings"`；普通逗号、`Meta+K` 不被拦截且不打开飞牛设置 |
| 本地 Linux 平台模拟 | 同一本地服务，初始化脚本覆盖 `navigator.platform='Linux x86_64'` 并重载页面 | 合成 `Ctrl+,` 的 `defaultPrevented=true` 且打开飞牛设置；CDP `Control+,` 真实按键同样打开；弹框内再按消费不叠开；`Ctrl+Alt+,` 与 `Ctrl+Shift+Comma` 未由插件消费、不打开飞牛设置；弹框关闭按钮可关闭 |
| 真实 NAS 10.1.9 调查（非本次产物验收） | 实际网关独立页 `<NAS 网关地址>/app/fn-deepseek-harness/`，旧运行版本 | 真实 `⌘ + ,` 与合成按键命中旧网关实现并打开 `.dsh-fnos-config-dialog`；仅用作调查与对比，不替代 10.1.11 真机验收 |

- 全仓 `pnpm run check --all` 通过：27 个 turbo 任务全部成功（含全仓 typecheck、测试与文档构建）；SDD 校验通过 74 份需求、74 份计划、63 份测试文档；i18n 校验通过 9 种语言；Vitepress 客户端/服务端与文档页渲染构建完成；`git diff --check` 无输出。包级测试在全仓检查中再次通过 70 个文件、1070 条。
- 发布准备：功能提交 `da4bcd25`（`fix(fnos): 全 Web 环境拦截飞牛设置快捷键`）后执行 `pnpm run version -- patch --yes`，生成 `8cba33ae`（`chore: release v10.1.11`）及指向同一提交的本地标签 `v10.1.11`；根包、插件与文档引用同步为 10.1.11，工作区干净。本轮未推送、未构建 FPK、未部署。

### 待部署验收

- 真实 NAS / 真实 Linux 与 Windows / DSH Desktop 用例待用户统一部署后执行；执行前状态保持 `in-progress`。

## Bug 记录

| 编号 | 现象 | 根因 | 处理 | 状态 |
| --- | --- | --- | --- | --- |
| BUG-075-01 | 直连 DSH Web 或本地 `dsh web` 按 `Ctrl/Cmd + ,` 没有拦截，也没有打开飞牛设置 | `official-shortcuts.ts` 的 `resolve` 在 `!isFnosGatewayEnvironment()` 时返回 `pass` | 移除网关依赖与 `pass`；所有 Web 环境返回 `handled` 并打开弹框；单测覆盖三种 base 及本地真实非网关页面 | 已修复（包级与本地浏览器通过；待部署验收） |
| BUG-075-02 | Linux Web 没有默认快捷键，按 `Ctrl + ,` 不打开飞牛设置；直接给 `web:linux` 写可编辑 `primary + Comma` 会让插件加载失败 | 官方 Web 白名单拒绝 Linux 单修饰键可编辑默认；旧代码只用 mac/windows 的 `defaults` | Linux Web 改走官方 `registerFixed`/`observeFixedInput` 消费固定组合；保留 mac/win 可编辑分支；单测与 Linux 平台模拟通过 | 已修复（包级与平台模拟通过；真实 Linux 待验收） |

## 测试结论

包级与本地 macOS 非网关浏览器测试通过，Linux Web 分支在本地浏览器平台模拟下通过；问题 BUG-075-01 与 BUG-075-02 已修复并覆盖回归。全仓检查、版本与真实 NAS、真实 Linux/Windows 设备的验收结果见回填记录；在用户统一部署前保持 `in-progress`，不将包级、本地浏览器或平台模拟结果外推为真实 NAS 与真实 Linux 设备结论。
