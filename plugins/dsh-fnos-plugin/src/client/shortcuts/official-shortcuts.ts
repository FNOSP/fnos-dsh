/**
 * 用 DSH 官方快捷键服务注册「打开飞牛设置」。
 *
 * ## 为什么改用官方服务
 *
 * 官方 `ctx.shortcuts.register` 让命令出现在快捷键面板、支持自定义绑定，并在
 * `resolve` 返回 `handled` 时先 `preventDefault` 再执行 `run`，浏览器默认行为
 * 因此被拦住。
 *
 * ## 全 Web 环境拦截
 *
 * 设置快捷键不按 fnOS 网关环境分流：NAS iframe、NAS App、NAS Web 网关独立页，
 * 以及直连 DSH Web 端口、本地 `dsh web` 都要拦截 `Ctrl/Cmd + ,` 并打开飞牛设置。
 * DSH Desktop 的 `primary + Comma` 仍归官方设置命令，本插件不注册 Desktop 默认键。
 *
 * ## Linux Web 用固定组合兜底
 *
 * 官方 Web 键位白名单只允许 macos / windows 的 `primary + Comma` 作为可编辑默认
 * 键；Linux 若在 `defaults` 里声明它，注册会抛 `Unsupported Web shortcut`，整个
 * 插件客户端加载失败。因此 Linux Web 改用官方的 `registerFixed` 登记只读组合，
 * 并通过 `observeFixedInput` 消费 `Ctrl + ,`；这条命令仍出现在快捷键面板并参与
 * 冲突校验。
 *
 * @module dsh-fnos/client/shortcuts/official-shortcuts
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {
  ShortcutBinding,
  ShortcutCommandId,
  ShortcutFixedCommand,
  ShortcutGesture,
} from '@deepseek-ai/dsh-client-shortcuts/client'
import { configDialogStore } from '../config-dialog-store.ts'
import type { FnosLocaleKey } from '../locales.ts'

type Translate = (key: FnosLocaleKey) => string

const SETTINGS_SHORTCUT_ID = 'fnos.settings.open' as ShortcutCommandId
/** 设置快捷键：macOS 为 `Cmd + ,`，其余平台为 `Ctrl + ,`。 */
const SETTINGS_SHORTCUT: ShortcutBinding = { code: 'Comma', modifiers: ['primary'] }

function openSettings(): void {
  configDialogStore.set(true)
}

/** Linux Web 只有固定组合可以绕过官方可编辑键位白名单。 */
function matchesLinuxSettingsGesture(gesture: ShortcutGesture): boolean {
  return gesture.code === 'Comma'
    && gesture.control
    && !gesture.alt
    && !gesture.meta
    && !gesture.shift
}

function registerLinuxSettingsShortcut(ctx: ClientContext, t: Translate): () => void {
  const command: ShortcutFixedCommand = {
    id: SETTINGS_SHORTCUT_ID,
    label: () => t('shortcutOpenFnosSettings'),
    keys: ctx.shortcuts.describeBinding(SETTINGS_SHORTCUT).keys,
    bindings: [SETTINGS_SHORTCUT],
    group: 'application',
  }
  const disposeCommand = ctx.shortcuts.registerFixed(command)
  const disposeInput = ctx.shortcuts.observeFixedInput(input => {
    if (input.type === 'reset') return
    const { gesture, context } = input
    if (gesture.composing || gesture.defaultPrevented) return
    if (!matchesLinuxSettingsGesture(gesture)) return
    if (context.region === 'terminal') return
    input.consume()
    if (gesture.repeat || context.modal !== null) return
    openSettings()
  })
  return () => {
    disposeInput()
    disposeCommand()
  }
}

/**
 * 注册「打开飞牛设置」。
 * @param ctx - 客户端上下文（需要 `shortcuts` 服务）。
 * @param t - 文案函数。
 * @returns 卸载函数。
 */
export function registerOfficialShortcuts(ctx: ClientContext, t: Translate): () => void {
  if (ctx.shortcuts.runtime === 'web' && ctx.shortcuts.platform === 'linux') {
    return registerLinuxSettingsShortcut(ctx, t)
  }

  /*
    macOS / Windows Web 的 `primary + Comma` 在官方白名单内；这是可编辑命令，
    用户可在快捷键面板改绑。官方 `settings.open` 在 Web 使用 `primary + Alt + Comma`，
    两者互不冲突。

    `regions` 必须同时含 `page` 与 `editable`：焦点在输入框时区域是 `editable`，
    只写 `page` 会被官方 dispatch 直接跳过。`modal !== null` 时只消费按键、不叠开
    第二个弹框；这与官方对模态层的处理一致。
  */
  return ctx.shortcuts.register({
    id: SETTINGS_SHORTCUT_ID,
    label: () => t('shortcutOpenFnosSettings'),
    aliases: ['fnos', 'feiniu', '飞牛设置'],
    defaults: {
      'web:macos': SETTINGS_SHORTCUT,
      'web:windows': SETTINGS_SHORTCUT,
    },
    regions: ['page', 'editable'],
    modals: [],
    resolve: ({ modal }) => {
      if (modal !== null) return { status: 'blocked', reason: 'modal' }
      return { status: 'handled', run: openSettings }
    },
  })
}
