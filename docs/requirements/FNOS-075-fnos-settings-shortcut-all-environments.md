---
id: FNOS-075
title: FNOS-075 全 Web 环境拦截飞牛设置快捷键
description: 修复飞牛设置快捷键在非网关 Web 页面主动放行的问题，让 NAS 网关内页面与直连 DSH Web、本地 dsh web 等所有 Web 环境都用 Ctrl/Cmd + , 拦截浏览器默认行为并打开飞牛设置；Linux Web 通过官方固定快捷键接口兜底，不改变其它快捷键。
status: in-review
owner: tnnevol
targetVersion: 10.1.11
lastVerified: 2026-12-21
---

# FNOS-075 全 Web 环境拦截飞牛设置快捷键

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-075 |
| 提出日期 | 2026-12-21 |
| 需求状态 | 实施完成待部署验收（包级与本地浏览器检查通过；真实 NAS 等待用户统一部署） |
| 关联计划 | [PLAN-FNOS-075 全 Web 环境拦截飞牛设置快捷键](/plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments) |
| 前序需求 | [FNOS-073 统一 fnOS 运行环境判定](/requirements/FNOS-073-unified-fnos-environment)、[FNOS-035 fnOS iframe 内拦截浏览器快捷键](/requirements/FNOS-035-browser-shortcut-interception) |
| 影响应用 | `@tnnevol/dsh-fnos`（随 `fn-deepseek-harness` FPK 分发） |
| 目标版本 | 10.1.11（patch） |

## 需求背景

用户在独立浏览器页面与直连 DSH Web 的非网关页面按 `Ctrl/Cmd + ,` 时，浏览器默认行为没有被拦截，飞牛设置也没有打开。用户要求飞牛设置的快捷键在全部环境中都能正常拦截。

现行实现中，快捷键命令的 `resolve` 在不属于 fnOS 应用网关环境时主动返回 `pass`，把按键交还浏览器；即使页面由网关托管，Linux Web 也没有可用的默认键位。飞牛设置的侧栏菜单入口仍按网关环境显示，但快捷键已经成为用户进入「插件管理、运行、日志」等非网关可用设置面的独立入口。

## 调研结论

| 结论 | 出处 | 影响的功能 | 状态 |
| --- | --- | --- | --- |
| 原 `official-shortcuts.ts` 在 `resolve` 中先判断 `!isFnosGatewayEnvironment()` 并返回 `{ status: 'pass' }`；非网关页面因此不会拦截。网关页在真实 NAS 10.1.9 上用实际 `⌘ + ,` 能打开飞牛设置弹框，旧本地非网关页则没有拦截。 | `plugins/dsh-fnos-plugin/src/client/shortcuts/official-shortcuts.ts` 修改前实现；真实 NAS 网关独立页与本地 `dsh web` 页面观测 | FNOS-075-01 | 已核实 |
| 官方 `@deepseek-ai/dsh-client-shortcuts@0.3.0-rc.2` 的 `ShortcutRegistry.dispatch` 在命令 `resolve` 返回 `handled` 时先调用消费回调（`event.preventDefault()`），非重复按键再执行 `run`；返回 `pass` 不消费。`registerFixed` 登记只读组合，`observeFixedInput` 在所有固定输入观察者之间传递 `consume` 并置为已消费。 | DSH 0.3.0-rc.2 依赖包 `dsh-client-shortcuts`：`src/binding.ts`、`src/client/registry.ts`、`src/client/dom.ts`、`src/client/index.ts`、`src/client/types.ts` | FNOS-075-01、FNOS-075-02 | 已核实 |
| 官方 Web 键位白名单只允许 macOS/Windows 的 `primary + Comma` 作为单修饰键可编辑默认键；Linux 若把 `primary + Comma` 写入 `defaults`，注册会抛出 `Unsupported Web shortcut` 并导致整个客户端插件加载失败。固定操作只做物理键归一化，不经过该可编辑白名单。 | DSH 0.3.0-rc.2 `dsh-client-shortcuts/src/binding.ts` 的 `isWebBindingAllowed`、`src/client/registry.ts` 的 `register` 与 `registerFixed` | FNOS-075-02 | 已核实 |
| 官方 `settings.open` 在 Desktop 使用 `primary + Comma`，在 macOS/Windows Web 使用 `primary + Alt + Comma`，Linux Web 未声明默认键；本插件在 Web 使用 `primary + Comma`，与其不重叠，`Cmd/Ctrl + Alt + ,` 仍归 DSH 官方设置。 | DSH 0.3.0-rc.2 `dsh-client-ui-settings-general/src/client/index.ts`；本插件 `official-shortcuts.ts` | FNOS-075-03 | 已核实 |
| 飞牛设置弹框使用 `role="dialog"` 与 `aria-modal="true"`，未声明 `data-shortcut-modal`；本命令 `modals: []`，弹框已打开时官方 dispatch 会先消费按键并返回 modal blocked，不进入 `resolve`。既有交互是关闭按钮关闭弹框，不通过该快捷键 toggle。 | `FnosConfigDialog.tsx` / `DshModal`、`dsh-client-shortcuts/src/client/registry.ts` 的 `dispatch`；本地 8070 浏览器实测 | FNOS-075-03 | 已核实 |

### 既有约定与范围变更

FNOS-073 在统一运行环境判定时，把飞牛设置快捷键也归入网关环境门控；FNOS-035 的已完成验收记录保留当时 `Ctrl/Cmd + ,` 转发给 DSH 官方设置面板的行为。本次按用户反馈调整为用户可观察的新约定：

- 原约定 → 新约定：飞牛设置快捷键仅在网关环境拦截 → 所有 DSH Web 环境都拦截并打开飞牛设置；不再以 fnOS 网关 `<base>` 作为该命令的前置条件。
- DSH 官方设置、刷新及其它网关能力不变：`Ctrl/Cmd + Alt + ,` 仍打开 DSH 官方设置；DSH Desktop 的官方 `primary + Comma` 保持不变；浏览器刷新快捷键仍只在 NAS iframe 接管。
- FNOS-035 的已完成文档不回改；FNOS-073 当前处于开发中，已同步其快捷键说明与变更记录。

```mermaid
stateDiagram-v2
  [*] --> GatewayOnly
  GatewayOnly: 原约定：仅在 fnOS 网关环境拦截
  GatewayOnly --> AllWeb: 变更点：独立页面与非网关页面同样拦截
  AllWeb: 所有 Web 环境拦截并打开飞牛设置
  AllWeb --> DialogOpen: 按下 Ctrl/Cmd + ,
  DialogOpen: 飞牛设置弹框已打开
  DialogOpen --> AllWeb: 点击关闭
  DialogOpen --> DialogOpen: 再次按键仅消费、不叠开
```

```mermaid
sequenceDiagram
  actor User as 用户
  participant Page as DSH Web 页面
  participant Shortcuts as DSH 快捷键服务
  participant Dialog as 飞牛设置弹框
  User->>Page: 按下 Ctrl/Cmd + ,
  Note over Page,Shortcuts: 变更点：不再因页面不属于 fnOS 网关而放行
  Page->>Shortcuts: keydown（page 或 editable）
  alt Linux Web
    Shortcuts->>Shortcuts: 固定组合命中，consume() 调用 preventDefault()
  else macOS 或 Windows Web
    Shortcuts->>Shortcuts: 可编辑命令命中，resolve 返回 handled 后 preventDefault()
  end
  Shortcuts->>Dialog: run() 打开
  Dialog-->>User: 显示飞牛设置
  User->>Dialog: 再次按下 Ctrl/Cmd + ,
  Dialog->>Dialog: 模态打开时仅消费按键，不叠开、不关闭
```

变更原因是旧的门控把非网关页面直接放行，用户在这些页面按快捷键既没有拦截也没有打开设置；调整后，用户在任意 DSH Web 环境按同一组合都能看到一致结果，浏览器自身的设置入口不会先被触发。

## 需求目标

飞牛设置快捷键在全部 DSH Web 环境使用同一按键拦截浏览器默认行为并打开飞牛设置，包括 nas-iframe、nas-app、nas-web 与非网关的直连 DSH Web、本地 `dsh web`；Linux Web 也能通过 `Ctrl + ,` 打开设置并正常显示快捷键条目。DSH 官方设置、刷新快捷键、其它功能与数据不受影响。

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-075-01 | P0 | 全 Web 环境拦截飞牛设置快捷键 | 在任意 DSH Web 页面按 `Ctrl + ,`（macOS 为 `⌘ + ,`），页面默认行为被拦截且打开飞牛设置弹框；不按网关环境放行，页面与输入框焦点均生效 | 包级与本地浏览器已实现（真实 NAS 待部署验收） |
| FNOS-075-02 | P0 | Linux Web 固定组合兜底 | Linux Web 同样按 `Ctrl + ,` 拦截并打开飞牛设置；快捷键面板可见该只读条目，插件正常加载 | 包级与浏览器平台模拟已实现（真实 Linux 环境待验收） |
| FNOS-075-03 | P1 | 快捷键边界与兼容保持不变 | `Ctrl/Cmd + Alt + ,` 仍打开 DSH 官方设置；普通按键与其它组合不被本插件误拦；弹框已打开时再按只消费按键、不叠开；终端区域、刷新快捷键与 Desktop 行为不变 | 包级与本地浏览器已实现 |

### FNOS-075-01 全 Web 环境拦截飞牛设置快捷键

- 不再检查 fnOS 网关 `<base>`；NAS iframe、NAS App、NAS Web 网关独立页、直连 DSH Web 端口与本地 `dsh web` 使用同一命令行为。
- macOS 为 `⌘ + ,`，Windows 与 Linux 为 `Ctrl + ,`。
- 焦点在页面或输入框时都要拦截；终端区域不抢占。
- 本需求不按网关环境启用其它 fnOS 网关能力，也没有新增网关入口。

### FNOS-075-02 Linux Web 固定组合兜底

- Linux Web 不把 `primary + Comma` 声明为可编辑默认键，避免官方 Web 白名单拒绝导致插件加载失败。
- 通过官方的固定快捷键注册与输入观察接口登记 `Ctrl + ,`；条目出现在快捷键面板，按键被消费后打开飞牛设置。
- 只响应不带其它修饰键的纯 `Ctrl + ,`；不消费输入法组合、已被消费的输入或其它按键。
- 弹框已打开、重复按键与终端区域只消费或不处理，不打开新弹框。

### FNOS-075-03 快捷键边界与兼容保持不变

- macOS/Windows 的飞牛设置命令仍是可编辑命令，用户可在快捷键面板改绑；`Ctrl/Cmd + Alt + ,` 归 DSH 官方设置。
- 弹框已打开时再次按飞牛设置快捷键只消费按键，不叠开第二个弹框，也不改为关闭；用户使用弹框关闭按钮。
- 浏览器刷新快捷键仍只在 NAS iframe 接管；网关入口、主题、授权、文件打开等其它环境相关能力仍按 FNOS-073 的统一环境判定执行。
- DSH Desktop 仍由官方设置命令使用 `primary + Comma`，本插件不注册 Desktop 默认键。

## 行为约束

- 只改变飞牛设置快捷键的环境范围与 Linux Web 兜底；不改变其它快捷键的注册、默认绑定或触发语义。
- 不通过修改 DSH 上游源码或依赖包解决问题；使用 DSH 0.3.0-rc.2 已提供的官方快捷键接口。
- 不修改弹框的打开状态模型、样式、文案与快捷键面板的偏好格式；不新增用户配置项。
- 不以非网关环境打开弹框为由启用任何依赖 fnOS 网关或 SDK 的能力；不调用 fnOS SDK。
- 本地浏览器与包级检查不能替代真实 NAS、真实 Linux/Windows 设备的验收；未部署前真实环境状态保持待验收。

## 不在本次范围内

- 让 DSH Desktop 的 `Cmd/Ctrl + ,` 改开飞牛设置或与 DSH 官方设置争抢默认键；
- 把弹框内再次按快捷键改为关闭弹框，或增加新的快捷键偏好存储；
- 改变终端区域、浏览器刷新、DSH 官方设置或其它插件的快捷键；
- 在本次修复中部署到真实 NAS 或构建 FPK。

## 验收条件与完成状态

| 编号 | 验收条件 | 判定方式 | 状态 |
| --- | --- | --- | --- |
| AC-01 | 非网关页面与网关页面都注册同一飞牛设置命令，`resolve({ modal: null })` 返回 `handled` 并打开弹框；源码不再用网关判据返回 `pass` | 包级注册测试与静态契约测试 | 通过（包级） |
| AC-02 | Linux Web 不因可编辑白名单拒绝而加载失败；固定命令 `Ctrl + ,` 在 page/editable 消费并打开，其它修饰键、组合、输入法、已消费输入与终端不误触 | 包级白名单检查、固定命令与输入观察单测；浏览器平台模拟 | 通过（包级与本地浏览器平台模拟；真实 Linux 设备待验收） |
| AC-03 | DSH 官方设置 `Ctrl/Cmd + Alt + ,` 与普通过按键不受影响；弹框已打开时只消费、不叠开、不关闭；重复按键不重复打开 | 包级单测与本地浏览器实测 | 通过（包级与本地浏览器） |
| AC-04 | 本地非网关页面真实按 `⌘ + ,` 时浏览器默认行为被拦截且弹框出现，关闭后可再次打开；输入框焦点同样生效 | 本地 DSH Web 8070 页面浏览器实测 | 通过（macOS 本地非网关） |
| AC-05 | 类型检查、包级测试、构建、全仓检查与文档检查通过；版本为 10.1.11 patch，本地标签生成且不推送、不部署 | 命令输出与版本提交记录 | 见计划/测试文档回填 |
| AC-06 | 统一部署后在真实 NAS 的 NAS iframe、NAS App、NAS Web 网关独立页、非网关直连端口，以及真实 Linux/Windows 浏览器按 `Ctrl/Cmd + ,` 均拦截并打开飞牛设置，且其它快捷键不变 | 真实设备验收记录 | 待执行（等待用户统一部署） |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-21 | 新增 FNOS-075：飞牛设置快捷键不再按网关环境放行，全 Web 环境拦截；Linux Web 使用官方固定操作兜底；覆盖 FNOS-073 中该快捷键的网关门控并登记对 FNOS-035 历史行为的接替；目标版本 10.1.11（patch）。 |
