/**
 * Semi Design 的 React 19 适配注入。
 *
 * Semi 2.105 起把 `createRoot` 从「从 react-dom 默认导出自动发现」改成显式注入
 * （官方 `@douyinfe/semi-ui/react19-adapter`）。不注入时凡是**独立于宿主 React 树**
 * 渲染的组件——`Toast`、`Notification`、`Modal.confirm` 等命令式浮层——都会在
 * React 19 下取不到 `createRoot`，控制台报
 * `[Semi UI] createRoot is not available` 且浮层不出现；普通受控组件不受影响，
 * 因此这个问题只在「点了才弹 Toast」的路径上暴露。
 *
 * 导入本模块即完成注入：副作用放在模块顶层，保证任何 `@tnnevol/dsh-semi-ui`
 * 的消费方在第一次调用 Semi 之前就已经注入完毕，无需各自记得再加一行。
 */
import '@douyinfe/semi-ui/react19-adapter'
