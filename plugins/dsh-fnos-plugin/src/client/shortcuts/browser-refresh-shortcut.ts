/**
 * 在 NAS iframe（网关环境的 `nas-iframe`）内把 `F5` / `Ctrl+R` / `Cmd+R`
 * 拦成本页面刷新。
 *
 * ## 为什么没走官方 `ctx.shortcuts`（2026-11-26 实测）
 *
 * 官方的 Web 键位白名单 `isWebBindingAllowed` **不允许**应用占用浏览器刷新键：
 * 只放行「单修饰键 + Comma/Backslash/Backquote」（仅 macos/windows）、
 * 「双修饰键含 primary 与 alt/shift」、「三个及以上修饰键」，
 * 以及 `primary+Slash`、`primary+shift+Comma/Period`。
 * `KeyR + control` 一个都不满足，注册会直接抛
 * `Unsupported Web shortcut`，整个插件因此加载失败。
 *
 * 所以刷新只能自建。代价：它不出现在「快捷键」面板里——但「抢浏览器刷新键」
 * 本来就无法通过官方表达。
 *
 * ## 只在 NAS iframe 注册
 *
 * NAS Web 独立页与 NAS App 里浏览器/宿主自身的刷新就是可用的，再拦一层反而把
 * 「用户按 F5 想刷新」变成插件代劳。判据是 SDK 就绪后的统一环境快照，不再按
 * DOM 是否为 iframe 猜测。这条不是遗漏，是有意为之。
 */

import { createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { DshHotKeys } from '@tnnevol/dsh-semi-ui'
import { getFnosEnvironment, subscribeFnosEnvironment } from '../services/runtime-env.ts'
import { isBrowserRefreshShortcut } from './browser-refresh-shortcut-matcher.ts'

export { isBrowserRefreshShortcut } from './browser-refresh-shortcut-matcher.ts'

/**
 * 仅在 NAS iframe（`nas-iframe`）接管浏览器刷新快捷键。
 *
 * 环境统一判定后，只有 NAS iframe 需要拦截 F5/Ctrl+R；NAS App、NAS Web 独立页
 * 与非网关环境都不拦截。SDK 异步就绪前环境尚未解析，订阅解析结果后仅在
 * `nas-iframe` 时挂载拦截组件。
 */
export function installFnosBrowserRefreshShortcut(): () => void {
  if (typeof document === 'undefined' || document.body === null) return () => {}

  let cleanup: (() => void) | undefined
  const handleHotKey = (event: KeyboardEvent): void => {
    if (!isBrowserRefreshShortcut(event)) return
    event.preventDefault()
    event.stopPropagation()
    window.location.reload()
  }

  const mount = (): void => {
    if (cleanup !== undefined) return
    const host = document.createElement('span')
    host.setAttribute('data-dsh-fnos-browser-refresh-shortcut', '')
    host.hidden = true
    document.body.append(host)
    const root: Root = createRoot(host)
    root.render(createElement(
      Fragment,
      null,
      createElement(DshHotKeys, {
        hotKeys: [DshHotKeys.Keys.F5],
        preventDefault: true,
        onHotKey: handleHotKey,
        getListenerTarget: () => window as unknown as HTMLElement,
        render: null,
      }),
      createElement(DshHotKeys, {
        hotKeys: [DshHotKeys.Keys.Control, DshHotKeys.Keys.R],
        preventDefault: true,
        onHotKey: handleHotKey,
        getListenerTarget: () => window as unknown as HTMLElement,
        render: null,
      }),
      createElement(DshHotKeys, {
        hotKeys: [DshHotKeys.Keys.Meta, DshHotKeys.Keys.R],
        preventDefault: true,
        onHotKey: handleHotKey,
        getListenerTarget: () => window as unknown as HTMLElement,
        render: null,
      }),
    ))
    cleanup = () => {
      cleanup = undefined
      root.unmount()
      host.remove()
    }
  }

  const refresh = (): void => {
    if (getFnosEnvironment() === 'nas-iframe') mount()
    else cleanup?.()
  }

  refresh()
  const unsubscribe = subscribeFnosEnvironment(refresh)
  return () => {
    unsubscribe()
    cleanup?.()
  }
}
