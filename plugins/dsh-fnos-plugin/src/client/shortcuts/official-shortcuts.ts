/**
 * 用 DSH 官方的快捷键服务注册飞牛的全局命令。
 *
 * ## 为什么改用官方服务
 *
 * 早前是自建方案：挂一个隐藏 DOM 节点 → `createRoot` 渲染 `DshHotKeys` →
 * 在 window 捕获阶段自己判键 → 为 `preventDefault` 的时序绕行做注释和开关。
 *
 * 那套东西**不会出现在 DSH 的「快捷键」面板里**，用户看不到、也改不了；而且
 * 每条命令都要自己处理重入与冒泡顺序。
 *
 * 官方 `ctx.shortcuts.register` 直接解决这些：
 *
 * - 出现在面板，支持自定义绑定；
 * - 自动做冲突检测与键位预留；
 * - `defaults` 按 `<runtime>:<platform>` 分别给默认键，不必自己探测平台；
 * - **`resolve` 返回 `handled` 时官方会先 `preventDefault` 再执行**（见
 *   `registry.dispatch`：`consume()` 在 `run()` 之前），所以「拦住浏览器默认
 *   行为」是免费的——浏览器不会再拿 `Ctrl+,` 去开设置、也不会拿 `Ctrl+R` 刷新。
 *
 * ## 保留的两处自建部分
 *
 * - **只在 fnOS 环境生效**：`resolve` 里判环境，不满足返回 `pass`（既不拦也不做），
 *   浏览器恢复它自己的行为。飞牛插件也可能被装在普通 DSH Web 上。
 * - **`F5`**：一个可编辑命令在每个 profile 只能绑一个组合，而 `F5` 没有独立归属位
 *   （`Ctrl/Cmd+R` 已占用 web 三个 profile）；`registerFixed` 又要求自己比对
 *   gesture 并调 `consume`，与现状等价。故 `F5` 仍由 `browser-refresh-shortcut.ts`
 *   负责。
 *
 * @module dsh-fnos/client/shortcuts/official-shortcuts
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import { configDialogStore } from '../config-dialog-store.ts'
import { isFnosGatewayEnvironment } from '../services/environment.ts'
import type { FnosLocaleKey } from '../locales.ts'

type Translate = (key: FnosLocaleKey) => string

/** 设置弹框的 modal 标识：注册后官方会把它视为可交互的模态层。 */
const SETTINGS_MODAL = 'fnos-settings'

/**
 * 注册「打开飞牛设置」。
 * @param ctx - 客户端上下文（需要 `shortcuts` 服务）。
 * @param t - 文案函数。
 * @returns 卸载函数。
 */
export function registerOfficialShortcuts(ctx: ClientContext, t: Translate): () => void {
  const disposers: (() => void)[] = []

  /*
    `Ctrl/Cmd + ,` 打开飞牛设置。

    官方 `settings.open` 在 **web** 运行时绑的是 `primary + alt + Comma`，所以
    `primary + Comma` 在 web 下是空位——正好给飞牛。桌面运行时官方占了它，但飞牛
    只在 fnOS（web）生效，不冲突。

    浏览器本来会拿这个组合开自己的设置面板；返回 `handled` 时官方会
    `preventDefault`，那一步因此被拦住。
  */
  disposers.push(ctx.shortcuts.register({
    id: 'fnos.settings.open' as ShortcutCommandId,
    label: () => t('shortcutOpenFnosSettings'),
    aliases: ['fnos', 'feiniu', '飞牛设置'],
    /*
      **不给 `web:linux`。** 官方的 Web 键位白名单（`binding.ts` 的
      `isWebBindingAllowed`）只在 macos / windows 两支里允许「单修饰键 +
      Comma / Backslash / Backquote」，linux 只能落进那三条通用组合
      （`primary+Slash`、`primary+shift+Comma/Period`）——都不是 `Ctrl+,`。

      省略而非硬塞别的键：面板里这条命令仍然在，Linux 用户可自行绑一个合法组合。
    */
    defaults: {
      'web:macos': { code: 'Comma', modifiers: ['primary'] },
      'web:windows': { code: 'Comma', modifiers: ['primary'] },
    },
    /*
      **`page` 与 `editable` 都要。** 焦点在聊天输入框时 `region` 是 `editable`；
      只写 `page` 的话，用户在输入框里按 `Ctrl+,` 得到的是 `pass`——命令被跳过，
      浏览器去开自己的设置。

      `Ctrl/Cmd + ,` 在任何位置都该打开设置，浏览器自身也是全局响应，这里跟着来。
    */
    regions: ['page', 'editable'],
    modals: [],
    resolve: ({ modal }) => {
      if (!isFnosGatewayEnvironment()) return { status: 'pass' }
      if (modal !== null) return { status: 'blocked', reason: 'modal' }
      return { status: 'handled', run: () => { configDialogStore.set(true) } }
    },
  }))

  /*
    **`Ctrl/Cmd + R` 不能走官方服务。**

    官方 `isWebBindingAllowed` 只放行三类 Web 键位：macos/windows 的
    「单修饰键 + Comma/Backslash/Backquote」「双修饰键含 primary 与 alt/shift」
    「三个及以上修饰键」，以及 `primary+Slash`、`primary+shift+Comma/Period`。
    `KeyR + control` 一个都不满足——**Web 上浏览器刷新键不允许应用占用**。

    所以刷新仍由 `browser-refresh-shortcut.ts` 自建拦截（F5 + Ctrl/Cmd + R）。
    代价是它不出现在面板里；但「抢浏览器刷新键」本来就无法通过官方表达。
  */

  return () => { for (const dispose of disposers) dispose() }
}

export { SETTINGS_MODAL }