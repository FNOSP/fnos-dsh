---
id: PLAN-FNOS-075
title: PLAN-FNOS-075 全 Web 环境拦截飞牛设置快捷键
description: 移除飞牛设置快捷键的网关放行条件，让 macos/windows Web 的可编辑命令与 Linux Web 的官方固定组合均拦截 Ctrl/Cmd + , 并打开飞牛设置；补充注册、白名单与边界回归测试，更新文档、测试记录与 10.1.11 patch。
requirement: /requirements/FNOS-075-fnos-settings-shortcut-all-environments
status: in-progress
owner: tnnevol
planDate: 2026-12-21
targetVersion: 10.1.11
lastVerified: 2026-12-21
---

# PLAN-FNOS-075 全 Web 环境拦截飞牛设置快捷键

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-075 |
| 计划日期 | 2026-12-21 |
| 对应需求 | [FNOS-075](/requirements/FNOS-075-fnos-settings-shortcut-all-environments) |
| 计划状态 | 实施完成待部署（包级与本地浏览器检查通过；版本 10.1.11；真实 NAS 等待用户统一部署） |

## 计划目标

实现 FNOS-075-01 至 FNOS-075-03：飞牛设置快捷键在所有 DSH Web 环境拦截浏览器默认操作并打开设置弹框；Linux Web 用官方固定操作兜底；不改变其它快捷键和网关能力边界。技术边界是只修改本仓库插件的快捷键模块、测试、文档与应用更新说明，不修改上游 DSH。

## 当前实现与目标设计

### 现状

- `plugins/dsh-fnos-plugin/src/client/shortcuts/official-shortcuts.ts` 用 `ctx.shortcuts.register` 注册 `fnos.settings.open`，默认键为 `web:macos`、`web:windows` 的 `primary + Comma`，`regions` 为 `page` 与 `editable`，`modals` 为空。
- `resolve` 先执行 `if (!isFnosGatewayEnvironment()) return { status: 'pass' }`，因此直接访问 DSH Web 端口或本地 `dsh web` 的非网关页面虽注册了命令，却既不消费按键也不打开设置。
- 官方 Web 键位白名单不接受 Linux 的 `primary + Comma` 作为可编辑默认键；旧实现没有为 Linux Web 提供替代捕获，Linux 上缺少默认绑定。
- 侧栏「更多 → 飞牛 OS」菜单入口仍只在网关页面显示，飞牛设置弹框由 `shell.overlay` 中的 `FnosConfigDialog` 根据 `configDialogStore` 展示。

### 目标设计

- 移除 `official-shortcuts.ts` 对 `isFnosGatewayEnvironment()` 的依赖与 `pass` 分支；任意环境下 `resolve({ modal: null })` 都返回 `handled` 并调用 `configDialogStore.set(true)`。`modal !== null` 返回 `blocked`，保留弹框门控。
- macOS/Windows Web 继续用可编辑的 `ctx.shortcuts.register`，`defaults` 只保留合法且有默认键的 `web:macos` / `web:windows`；`regions: ['page', 'editable']` 与 `modals: []` 不变。
- 在 `ctx.shortcuts.runtime === 'web' && ctx.shortcuts.platform === 'linux'` 时改走 `ctx.shortcuts.registerFixed` 与 `ctx.shortcuts.observeFixedInput`：固定命令 `fnos.settings.open` 用 `describeBinding(SETTINGS_SHORTCUT)` 生成键帽 `Ctrl ,`，`bindings: [primary + Comma]` 进入固定条目；输入观察仅在 `code === 'Comma'`、`control` 为真、`alt/meta/shift` 为假、非输入法组合、未被消费且区域不是 `terminal` 时调用 `input.consume()`；`repeat` 或 `context.modal !== null` 时只消费不打开。
- 卸载时先释放输入观察器，再注销固定命令；macOS/Windows 路径返回官方 `register` 的卸载函数。以上不修改 `src/client/index.ts` 的无条件注册、其它座位与网关门控。

## 影响范围分析

| 文件 | 变更 |
| --- | --- |
| `plugins/dsh-fnos-plugin/src/client/shortcuts/official-shortcuts.ts` | 移除网关放行；拆出 Linux Web 固定操作注册与输入观察；更新中文模块注释与分支注释 |
| `plugins/dsh-fnos-plugin/tests/contracts/package-contract.spec.ts` | 静态契约改为断言不再含网关判据与 `pass`、包含官方固定接口与消费逻辑、保留 `regions` 与弹层说明 |
| `plugins/dsh-fnos-plugin/tests/client/fnos-settings-shortcut-registration.spec.ts`（新增） | 用假 `ctx.shortcuts` 调用真实 `registerOfficialShortcuts`；检查 mac/windows 注册、网关/非网关 `resolve`、Linux 白名单与固定命令、输入消费、不误触与卸载 |
| `docs/requirements/FNOS-075-fnos-settings-shortcut-all-environments.md`、`docs/plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments.md`、`docs/tests/FNOS-075-fnos-settings-shortcut-all-environments.md`（新增）及三处索引与 `.vitepress/config.mts` | 需求与计划变更、测试证据、文档导航 |
| `docs/requirements/FNOS-073-unified-fnos-environment.md`、`docs/plans/PLAN-FNOS-073-unified-fnos-environment.md`、`docs/tests/FNOS-073-unified-fnos-environment.md` | 同步开发中 FNOS-073 的快捷键说明与变更记录，不修改已完成 FNOS-035 |
| `docs/plugins/dsh-fnos.md`、`plugins/dsh-fnos-plugin/README.md` | 用户安装与使用说明：快捷键覆盖范围、Linux 固定条目与边界 |
| `apps/fn-deepseek-harness/i18n/*` | 应用描述中快捷键说明修正，以及 zh-CN / en-US 更新说明；不改 manifest 结构 |

未改动：DSH 上游依赖、网关、其它快捷键实现、弹框组件、偏好存储、用户数据与凭据、应用版本以外的构建配置。

## 架构与数据流

```mermaid
flowchart TD
  A["client/index.ts 无条件注册"] --> B["official-shortcuts.ts"]
  B -->|"Web + Linux"| C["官方 registerFixed + observeFixedInput"]
  B -->|"macOS / Windows Web"| D["官方 register"]
  C --> E["纯 Ctrl+, 命中后 consume 并打开"]
  D --> F["resolve 返回 handled 后 preventDefault 并 run"]
  E --> G["configDialogStore.set(true)"]
  F --> G
  G --> H["FnosConfigDialog 通过 shell.overlay 显示"]
```

- `installKeyboard` 在 window 冒泡阶段先调用固定输入观察者，再调用 `ShortcutRegistry.dispatch`；Linux 分支的观察者消费事件后，后续观察者看到 `defaultPrevented=true`，事件不再落入浏览器默认动作。
- macOS/Windows 分支不注册固定观察者；官方 `dispatch` 匹配 `web:<platform>` 的 `primary + Comma`，调用 `resolve` 得到 `handled` 后先 `preventDefault()` 再执行 `configDialogStore.set(true)`。
- 弹框打开后，官方 `dispatch` 因 `modals: []` 在进入 `resolve` 前消费按键并返回 blocked；Linux 固定观察者检查 `context.modal !== null` 只消费不打开，两条路径都不重复打开弹框。
- 页面在非网关环境仍不启动 fnOS SDK、不创建工作区网关入口；弹框由 `shell.overlay` 挂载，不依赖网关座位。

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 | 状态 |
| --- | --- | --- | --- | --- | --- |
| PLAN-FNOS-075-T01-01 | FNOS-075-01 / AC-01、AC-03 | 移除网关放行；保留 mac/win 可编辑默认键、区域与弹层门控 | 已核实官方快捷键消费语义 | 包级类型检查、注册单测与静态契约 | 已完成（见测试文档执行结果） |
| PLAN-FNOS-075-T01-02 | FNOS-075-02 / AC-02 | Linux Web 用官方 `registerFixed` / `observeFixedInput` 消费 `Ctrl + ,`；处理重复、模态、输入法与卸载 | T01-01 | 包级白名单/固定命令/输入观察单测；本地浏览器 Linux 分支 | 已完成 |
| PLAN-FNOS-075-T02-01 | FNOS-075-01 至 03 / AC-01 至 03 | 重写快捷键静态契约并新增注册与兜底单测 | T01 | `pnpm --filter @tnnevol/dsh-fnos typecheck`、`test` | 已完成（70 个测试文件、1070 条通过） |
| PLAN-FNOS-075-T02-02 | FNOS-075-01 至 03 / AC-04 | 用本地 DSH Web 8070 非网关页面验证真实按键、焦点、关闭重开与其它组合；覆盖 Linux 分支模拟 | 插件构建完成 | Chrome DevTools 浏览器实测 | 已完成（macOS 真实非网关；Linux 平台模拟；真实其它 OS 待部署验收） |
| PLAN-FNOS-075-T03-01 | FNOS-075-01 至 03 / AC-05 | 更新 FNOS-075 文档、FNOS-073 同步说明、用户文档、README、i18n 与版本 | T02 | `pnpm run check --all`、`git diff --check`、版本命令与标签检查 | 已完成（全仓 27 个任务成功；功能提交 `da4bcd25`，版本提交 `8cba33ae` 与本地 tag `v10.1.11` 一致） |
| PLAN-FNOS-075-T03-02 | FNOS-075 全部 / AC-06 | 统一部署后真机验收四类网关/非网关页面及真实 Linux/Windows 浏览器 | 用户通知部署 10.1.11 | 真机操作与记录 | 待执行（等待用户统一部署） |

## 交互和行为设计

| 环境 | 注册方式 | 默认键 | 用户可观察结果 |
| --- | --- | --- | --- |
| macOS Web（macOS 浏览器，任意环境） | `register` 可编辑命令 | `⌘ + ,` | 拦截并打开飞牛设置；可在快捷键面板改绑 |
| Windows Web（Windows 浏览器，任意环境） | `register` 可编辑命令 | `Ctrl + ,` | 拦截并打开飞牛设置；可在快捷键面板改绑 |
| Linux Web（Linux 浏览器，任意环境） | `registerFixed` + `observeFixedInput` | `Ctrl + ,` | 拦截并打开飞牛设置；快捷键面板显示只读条目 |
| DSH Desktop（任意平台） | 不注册本插件默认键 | 官方 `Cmd/Ctrl + ,` | 打开 DSH 官方设置，归官方命令 |

- 焦点在页面主体或 `input/textarea/select/contenteditable` 时都要触发；终端 `.xterm` 不处理。
- macOS/Windows 的命令 `aliases`、名称与 `configDialogStore.set(true)` 不变；Linux 固定条目标签沿用同一文案键，分组为 `application`。
- 弹框已打开时再次按键：macOS/Windows 由官方 dispatch 消费并 blocked；Linux 固定观察者消费但不打开。两条路径都不叠开第二个弹框，也不关闭已有弹框；关闭仍用弹框关闭按钮。
- 快捷键面板与偏好文档没有新增字段；macOS/Windows 的编辑仍通过官方配置存储，Linux 的固定组合仅展示与参与冲突校验。

## 数据、权限和错误处理

- 无持久化数据、凭据或授权范围变化；仅改变快捷键命令注册与环境守卫，不改 `configDialogStore` 状态结构。
- 无新的 Host 路由、权限或网络请求；不调用 fnOS SDK；非网关页面不会因为打开设置弹框而获得网关能力。
- Linux 分支若被其它固定动作占用并冲突，由官方快捷键服务显示冲突并阻止执行；注册只接受每个固定命令至少一个合法物理组合。
- 快捷键注销与输入观察器在插件卸载时释放；`registerFixed`/`register` 的重复 ID 由官方服务拒绝，测试覆盖卸载恰好释放对应 disposer。
- 官方 `/`、`@`、`Escape` 停止序列与字体缩放固定观察者的输入不受本分支影响：只匹配纯 `Ctrl + ,`，并尊重 `defaultPrevented` 与输入法状态。

## 依赖、风险和决策

| 项 | 结论 |
| --- | --- |
| 上游依赖 | 使用仓库已锚定的 DSH 0.3.0-rc.2 官方 `dsh-client-shortcuts` 公开客户端接口；不新增或升级依赖 |
| Linux Web 白名单 | `primary + Comma` 在 Linux 不能写为可编辑默认；固定操作是官方允许的替代路径，已由单测与本地 Linux 分支模拟验证 |
| 弹框重复按键 | 保留既有「只消费、不叠开、不改为关闭」语义，避免超出用户反馈范围；在用户文档与需求中明确 |
| Desktop | 不属于 fnOS 运行载体，保留 DSH 官方 `primary + Comma` 绑定，避免抢占官方设置 |
| 真机风险 | 本机只在 macOS 上以浏览器平台值模拟 Linux 分支；未在真实 Linux 发行版、Windows 物理设备与 10.1.11 真实 NAS 上执行；列待部署验收项，不外推包级结论 |

## 测试、打包、发布和回滚

- 包级：`pnpm --filter @tnnevol/dsh-fnos typecheck`、`test` 与 `build`；新增注册与 Linux 固定操作测试调用真实 `registerOfficialShortcuts`，macOS/Windows 和 Linux 分支均覆盖，静态契约同步更新。
- 本地浏览器：构建插件后启动本地 DSH Web 8070（非网关），实测 macOS 真实 `⌘ + ,`、页面与输入框焦点、关闭重开、弹框内重复按键及其它组合；以页面初始化脚本覆盖 `navigator.platform` 为 Linux 后实测 `Ctrl + ,` 与边界。
- 仓级：`pnpm run check --all`（含 SDD、i18n、文档构建等）与 `git diff --check`；本轮不构建 FPK、不安装、不部署。
- 发布：先提交功能改动，再执行 `pnpm run version -- patch --yes` 生成 `chore: release v10.1.11` 提交与本地标签（命令不 push）。
- 回滚：回滚代码到 10.1.10 即可恢复网关放行与无 Linux 默认拦截；无数据或偏好格式迁移，无需清理用户数据。
- 真机：等待用户统一部署 10.1.11 后执行测试文档 TC-075-14 至 TC-075-17。
- 已执行结果：全仓 `pnpm run check --all` 27 个任务成功（SDD 74/74/63、i18n 9 语言、文档构建完成）；`git diff --check` 无输出；包级 70 个文件 1070 条通过；功能提交 `da4bcd25`，随后 `pnpm run version -- patch --yes` 生成 `8cba33ae`（`chore: release v10.1.11`）与本地标签 `v10.1.11`（不推送、不部署、未构建 FPK）。

## 参考资料

- `@deepseek-ai/dsh-client-shortcuts@0.3.0-rc.2`：`src/binding.ts`、`src/client/registry.ts`、`src/client/dom.ts`、`src/client/index.ts`、`src/client/types.ts`。
- `@deepseek-ai/dsh-client-ui-settings-general@0.3.0-rc.2`：`src/client/index.ts` 的 `settings.open` 默认键。
- 本仓库 `plugins/dsh-fnos-plugin/src/client/shortcuts/official-shortcuts.ts`、`src/client/config-dialog-store.ts`、`src/client/index.ts`、`src/components/FnosConfigDialog.tsx`。
- FNOS-073、FNOS-035 与 FNOS-075 的需求/测试文档；DSH 快捷键服务包 README。

## 完成状态

| 阶段 | 状态 |
| --- | --- |
| 实现与包级检查 | 已完成（具体输出见测试文档执行结果） |
| 本地浏览器检查 | 已完成（macOS 非网关、Linux 平台模拟；真实设备待验收） |
| 全仓检查与版本 | 已完成（27 个 turbo 任务、SDD 74/74/63、i18n 9 语言、文档构建；`chore: release v10.1.11` 与本地 `v10.1.11` 标签生成，不推送） |
| 真实 NAS 与真实 Linux/Windows 验收 | 待执行（等待用户统一部署） |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-21 | 新建计划：移除飞牛设置快捷键的网关放行，Linux Web 增加官方固定操作兜底，保留弹框与其它快捷键语义；目标版本 10.1.11（patch）。 |
