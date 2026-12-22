---
feature: FNOS-076
acceptance: FNOS-076-07/08 真机复核复验
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.13
pluginVersion: 10.1.13
verifiedAt: 2026-12-22
status: passed
---

# FNOS-076 Release 10.1.13 真机复核修复与复验（2026-12-22）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（同机 `http://192.168.124.181:5666/`，已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，经应用中心「手动安装 → 从电脑上传」从 **10.1.12** 升级到 **10.1.13**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.13） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.13-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.13-dsh-0.3.0-rc.2.fpk`（1,459,650 字节，SHA-256 `3084b17589295b57c0482f04d169d5e7a15fc2dee54ee346732da00c2f173a8d`，含内置 `@tnnevol/dsh-fnos` 10.1.13 归档） |

## 10.1.12 复核发现的问题

用户反馈两处：工作区目录选择器的右键菜单无法弹出/操作；TLS 证书/私钥路径悬停提示被折成两行。

### BUG-04 工作区选择器右键菜单被遮挡且点不了

- **层级遮挡**：工作区选择器浮层经 Portal 挂到 `body`，内联 `zIndex: 10000`；右键菜单 `.dsh-fnos-path-context-menu` 用 `$dsh-fnos-z-panel`（`semi.$z-modal` = 1000）。真机右键后菜单已出现在 DOM（`display: flex`、`visibility: visible`、opacity 1），但 `document.elementFromPoint` 命中的是树节点而不是菜单项，菜单完全被选择器浮层盖住。
- **外点关闭抢先**：工作区入口的 `pointerdown` 捕获监听只判断是否在 `panelRef` / `buttonRef` 内，Portal 出去的菜单、新建/重命名弹框、删除确认气泡不在其中；点菜单项会先触发 `setOpen(false)` 卸载整个选择器与菜单。会话输入区的 `FnosAuthorizedPathPicker` 已有同类豁免，工作区入口漏了。
- **上次改动为何没解决**：10.1.12 只在 `onMouseDown` 首行加了 `if (event.button !== 0) return`，只放行了右键事件；没有处理 Portal 子层的层级与外部点击豁免，也没有针对性回归测试。

### BUG-05 TLS 路径 Tooltip 折行

- `WebRuntimeCard` 的证书/私钥路径用 `DshTooltip` 展示完整路径，Semi 默认 `.semi-tooltip-wrapper` 为 `max-width: 240px` + `overflow-wrap: break-word`，长路径在 240px 处折成两行（截图可见「存储空间 2/…/privkey.pem」被折断）。
- Semi Typography 的 `ellipsis.showTooltip` 同样使用默认 Tooltip 层级（1060），在工作区选择器 10000 浮层内会被挡住。

## 10.1.13 修复

- 新增 `plugins/dsh-fnos-plugin/src/client/picker-layers.ts` 统一层级：`WORKSPACE_PICKER_Z_INDEX = 10000`、右键菜单 `+10`、Modal `+20`、Popconfirm `+30`、Tooltip `+40`。
- `FnosAuthorizedPicker`：右键菜单内联 `zIndex: PICKER_CONTEXT_MENU_Z_INDEX`；新建/重命名 Modal `zIndex={PICKER_MODAL_Z_INDEX}`；删除 Popconfirm `zIndex={PICKER_POPCONFIRM_Z_INDEX}`；「新增授权」Tooltip 与目录名省略 Tooltip `zIndex={PICKER_TOOLTIP_Z_INDEX}`。
- `workspace-authorized-shortcut.ts`：浮层 `zIndex: WORKSPACE_PICKER_Z_INDEX`；`AuthorizedDirectoryPicker` 维护 `floatingOpen`，给 `FnosAuthorizedPicker` 传 `onFloatingChange: setFloatingOpen`；外点关闭监听在 `floatingOpen` 为真时让路，并豁免 `.dsh-fnos-path-context-menu`、`.dsh-fnos-create-dialog`、`.semi-popconfirm`、`.semi-popconfirm-popover`、`.semi-modal-wrap`、`.semi-tooltip-wrapper`。
- `WebRuntimeCard`：路径 Tooltip 加专用类 `dsh-fnos-webconfig-path-tip`；SCSS 为 `.semi-tooltip-wrapper.dsh-fnos-webconfig-path-tip` 设 `width: max-content; max-width: calc(100vw - 24px); white-space: nowrap; overflow-wrap: normal; word-break: normal;`（极端超长路径才省略）。
- 新增/更新测试：`picker-layers` 层级递增断言、工作区 `onFloatingChange` 与外点豁免断言、右键菜单/Modal/Popconfirm/Tooltip zIndex 断言、Tooltip 单行类与 CSS 断言。插件单测 **74 文件 / 1115 条**全部通过，`tsc` 通过，插件构建通过。
- 九语言 i18n `changelog` 同步为本次修复说明。

## 真实 NAS 升级与复验

1. 在 `http://192.168.0.19:5666/` 应用中心按 `nas-fpk-install.md` 流程上传 10.1.13 FPK，向导保持默认 npm 源，点「下一步」；界面显示「更新中 DeepSeek Harness 35%」并自动结束。
2. `fnos-cli app status fn-deepseek-harness`：升级过程 `upgrading` → `starting` → **`version: 10.1.13`、`status: running`**；`fnos-cli logger list` 显示「应用 DeepSeek Harness 更新成功」「应用 DeepSeek Harness 启用成功」。
3. 独立标签页打开 `http://192.168.0.19:5666/app/fn-deepseek-harness/`（升级后刷新）：「飞牛设置 → 插件管理」内置 fnOS 卡片显示 **10.1.13**。
4. 工作区选择器真实右键复验（模拟鼠标右键 `pointerdown → mousedown → pointerup → mouseup → contextmenu`）：
   - 菜单 `.dsh-fnos-path-context-menu` 出现，计算样式 `z-index: 10010`，位于 10000 的选择器浮层之上；
   - 菜单区域 `elementFromPoint` 命中 `dsh-fnos-path-context-item`（「重命名」），不再是被树节点遮挡；
   - 点击菜单项「重命名」后工作区选择器仍保持打开（未被外点关闭），并弹出重命名弹框（`.semi-modal-wrap` 父级 `.semi-portal` 的 z-index 为 10020，浮层为 10000），弹框中心 `elementFromPoint` 命中 `.semi-input` 输入框；点「取消」后选择器仍打开；
   - 点「删除」后 Popconfirm 的 `.semi-portal` z-index 为 10030（高于浮层 10000；其内层 wrapper 自身仍是 Semi 默认 1030，但在 10030 的 portal 内属正常层叠），气泡中心命中 `.semi-popconfirm-inner` 可交互；点「取消」后选择器仍打开；
   - 全程未提交重命名/删除，未改动任何授权目录或文件。
5. 「飞牛设置 → Web 参数」选择证书：来源切到「NAS 授权目录」，展开 `Files → _.tnnevol.cn`，点 `fullchain.pem`，行右侧显示语义化路径 `存储空间2/1000/Files/_.tnnevol.cn/fullchain.pem`（与截图里私钥路径同目录）。对路径元素使用 Chrome DevTools MCP `hover` 悬停后出现 Tooltip：
   - class 含 `dsh-fnos-webconfig-path-tip`、`semi-tooltip-wrapper-show`；
   - Tooltip 文本为完整路径，计算样式 `white-space: nowrap`、`overflow-wrap: normal`、`word-break: normal`、`max-width: calc(100vw - 24px)`（实测 1896px）、`width: 333.656px`；
   - 外框尺寸 `334 × 36px`（含上下 8px padding），内容高度 20px、行高 20px，确认**单行**展示完整路径，未折行。
   - 本次未保存 Web 参数，未改变运行时 TLS 配置。

## 结论

BUG-04、BUG-05 在 10.1.13 修复并在真实 NAS（x86_64，fnOS 1.1.3100+）升级后复验通过：工作区选择器右键菜单及后续弹框/确认/气泡层级正确且可点击，TLS 证书/私钥路径 Tooltip 单行显示完整路径。10.1.12 的基础验证见 `docs/validation/FNOS-076-nas-release-10.1.12-2026-12-22.md`。
