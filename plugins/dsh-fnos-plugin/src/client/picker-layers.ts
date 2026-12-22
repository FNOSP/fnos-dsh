/**
 * 授权目录选择器浮层的层级（FNOS-076 真机复核修正）。
 *
 * 工作区目录选择器经 Portal 挂在 `body` 直下，层级取 10000 才能压过 DSH
 * 官方工作区弹框（Semi Modal 默认 1000）。选择器内部再弹出的内容——右键菜单、
 * 新建/重命名弹框、删除确认气泡与 Tooltip——同样 Portal 到 `body`，必须显式高于
 * 宿主浮层；否则会重演「右键菜单 DOM 已出现，但被 z-index 10000 的面板盖住」
 * 或「新建弹框藏在工作区选择器后面」。
 */
export const WORKSPACE_PICKER_Z_INDEX = 10000
export const PICKER_CONTEXT_MENU_Z_INDEX = WORKSPACE_PICKER_Z_INDEX + 10
export const PICKER_MODAL_Z_INDEX = WORKSPACE_PICKER_Z_INDEX + 20
export const PICKER_POPCONFIRM_Z_INDEX = WORKSPACE_PICKER_Z_INDEX + 30
export const PICKER_TOOLTIP_Z_INDEX = WORKSPACE_PICKER_Z_INDEX + 40
