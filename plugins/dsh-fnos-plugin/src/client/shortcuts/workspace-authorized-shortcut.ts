/** Adds an fnOS authorized-directory shortcut without replacing DSH's picker. */

import { createElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import {
  DshIconButton as IconButton,
} from '@tnnevol/dsh-semi-ui'
import { FnosAuthorizedPicker } from '../../components/FnosAuthorizedPicker.tsx'
import { FnosMonoLogo } from '../../components/FnosLogo.tsx'
import type { FnosLocaleKey } from '../locales.ts'
import { WORKSPACE_PICKER_Z_INDEX } from '../picker-layers.ts'

type Translate = (key: FnosLocaleKey) => string

const SHORTCUT_ATTRIBUTE = 'data-dsh-fnos-workspace-shortcut'

function isPathControl(element: Element): element is HTMLInputElement | HTMLButtonElement {
  const label = element.getAttribute('aria-label') ?? ''
  const title = element.getAttribute('title') ?? ''
  return /编辑路径|edit path/i.test(label) || /编辑路径|edit path/i.test(title)
}

function findWorkspaceDialog(): HTMLElement | undefined {
  for (const dialog of document.querySelectorAll<HTMLElement>('[role="dialog"]')) {
    if ([...dialog.querySelectorAll('input, button')].some(isPathControl)) return dialog
  }
  return undefined
}

function findPathInput(dialog: HTMLElement): HTMLInputElement | undefined {
  return [...dialog.querySelectorAll<HTMLInputElement>('input')].find(isPathControl)
}

function findPathBar(dialog: HTMLElement): HTMLElement | undefined {
  const control = [...dialog.querySelectorAll('input, button')].find(isPathControl)
  return control?.parentElement instanceof HTMLElement ? control.parentElement : undefined
}

function setControlledInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (setter === undefined) return
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  // Keep the editor focused. DSH cancels path editing when focus leaves the
  // dialog, so blurring here discards the value before its submit flow can
  // consume it.
  input.focus({ preventScroll: true })
}

interface PathSubmitEvent {
  key: string
  preventDefault: () => void
}

interface ReactInputProps {
  onKeyDown?: (event: PathSubmitEvent) => void
}

/**
 * Call DSH's own controlled-input submit callback after the value update has
 * rendered. A synthetic KeyboardEvent is deliberately avoided: the host
 * rejects untrusted keyboard events, while this reuses the handler already
 * attached by the official directory browser.
 */
function submitPathInput(input: HTMLInputElement): boolean {
  const propsKey = Object.getOwnPropertyNames(input).find(key => key.startsWith('__reactProps$'))
  if (propsKey === undefined) return false
  const props = (input as unknown as Record<string, unknown>)[propsKey]
  if (props === null || typeof props !== 'object') return false
  const onKeyDown = (props as ReactInputProps).onKeyDown
  if (typeof onKeyDown !== 'function') return false
  onKeyDown({ key: 'Enter', preventDefault: () => undefined })
  return true
}

/** Submit the path through DSH's original Enter navigation after React settles the input value. */
function submitAfterInputUpdate(dialog: HTMLElement): void {
  let attempts = 0
  const submit = (): void => {
    const input = findPathInput(dialog)
    if (input !== undefined && submitPathInput(input)) return
    if (++attempts < 20) requestAnimationFrame(submit)
  }
  requestAnimationFrame(submit)
}

function fillAfterOpening(dialog: HTMLElement, path: string): void {
  const input = findPathInput(dialog)
  if (input !== undefined) {
    setControlledInputValue(input, path)
    submitAfterInputUpdate(dialog)
    return
  }
  const editButton = [...dialog.querySelectorAll('button')].find(isPathControl)
  editButton?.click()
  let attempts = 0
  const fill = (): void => {
    const next = findPathInput(dialog)
    if (next !== undefined) {
      setControlledInputValue(next, path)
      submitAfterInputUpdate(dialog)
      return
    }
    if (++attempts < 20) requestAnimationFrame(fill)
  }
  requestAnimationFrame(fill)
}

interface AuthorizedDirectoryPickerProps {
  dialog: HTMLElement
  t: Translate
}

/**
 * 工作区的 fnOS 授权目录快捷入口（FNOS-072）：点击图标打开新的独立选择器，
 * 只允许选择文件夹、单选。选择结果回填 DSH 官方路径输入并走原 Enter 提交流程。
 *
 * 选择器经 Portal 挂到 body 并用 fixed 定位到按钮下方；面板内的点击阻止
 * mousedown 默认行为以保持官方路径编辑焦点（失焦会取消编辑）。
 */
function AuthorizedDirectoryPicker({ dialog, t }: AuthorizedDirectoryPickerProps) {
  const [open, setOpen] = useState(false)
  const [floatingOpen, setFloatingOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number, top: number }>({ left: 0, top: 0 })
  const buttonRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const updatePosition = useCallback((): void => {
    const anchor = buttonRef.current
    if (anchor === null) return
    const rect = anchor.getBoundingClientRect()
    const width = 320
    const maxHeight = 360
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    const below = rect.bottom + 6
    const top = below + maxHeight > window.innerHeight - 8
      ? Math.max(8, rect.top - maxHeight - 6)
      : below
    setPosition({ left, top })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, updatePosition])

  // 浮层打开期间：点击浮层/按钮之外或按 Esc 关闭。
  // 右键菜单、新建/重命名弹框、删除确认与 Tooltip 都经 Portal 挂在 body 直下，
  // 不在 panelRef 子树里；不豁免的话，点菜单项的 pointerdown 会先把整个选择器
  // 关掉（菜单随之卸载），表现为「右键菜单点不了」。floatingOpen 由通用选择器通过
  // onFloatingChange 报告，选择器类名再做一次兜底。
  useEffect(() => {
    if (!open || floatingOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return
      if (panelRef.current?.contains(event.target) === true) return
      if (buttonRef.current?.contains(event.target) === true) return
      if (event.target instanceof Element && event.target.closest('.dsh-fnos-path-context-menu, .dsh-fnos-create-dialog, .semi-popconfirm, .semi-popconfirm-popover, .semi-modal-wrap, .semi-tooltip-wrapper') !== null) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, floatingOpen])

  const button = createElement(
    IconButton,
    {
      type: 'tertiary',
      theme: 'borderless',
      size: 'small',
      iconSize: 'small',
      icon: createElement(FnosMonoLogo, { size: 16 }),
      title: t('workspaceAuthorized'),
      'aria-label': t('workspaceAuthorized'),
      'aria-expanded': open,
      onClick: () => { setOpen(value => !value) },
      style: {
        width: '24px',
        height: '24px',
        padding: 0,
        color: 'var(--dsw-alias-label-primary)',
      },
    },
  )

  const panel = open && typeof document !== 'undefined' ? createPortal(
    createElement(
      'div',
      {
        ref: panelRef,
        style: {
          position: 'fixed',
          left: position.left,
          top: position.top,
          zIndex: WORKSPACE_PICKER_Z_INDEX,
          width: '320px',
          maxWidth: 'calc(100vw - 16px)',
          maxHeight: 'min(360px, calc(100vh - 16px))',
        },
        // Keep DSH's path editor focused. Its card-level blur handler treats
        // focus moving into the portal as cancellation. Modals rendered via
        // nested portals are excluded so their inputs can still receive focus.
        onMouseDown: (event: MouseEvent) => {
          // 只为左键保持路径编辑焦点；右键（button=2）放行，避免阻止浏览器派发
          // contextmenu，让「文件/文件夹」右键菜单在工作区选择器里照常弹出。
          if (event.button !== 0) return
          if (event.target instanceof Element && event.target.closest('.dsh-fnos-create-dialog, .semi-modal-wrap, .dsh-fnos-path-context-menu') !== null) return
          event.preventDefault()
        },
      },
      createElement(FnosAuthorizedPicker, {
        t,
        title: t('workspaceAuthorized'),
        width: '320px',
        height: 360,
        selectionMode: 'single',
        selectionType: 'folder',
        showAuthorizeButton: true,
        allowContextMenu: true,
        onFloatingChange: setFloatingOpen,
        onSelect: (selection: { path: string }) => {
          setOpen(false)
          fillAfterOpening(dialog, selection.path)
        },
        onClose: () => { setOpen(false) },
      }),
    ),
    document.body,
  ) : null

  return createElement(
    'span',
    { ref: buttonRef, style: { display: 'inline-flex', alignItems: 'center' } },
    button,
    panel,
  )
}

function installButton(dialog: HTMLElement, t: Translate, roots: Set<{ mount: HTMLElement, root: Root }>): void {
  const bar = findPathBar(dialog)
  if (bar === undefined || bar.querySelector(`[${SHORTCUT_ATTRIBUTE}]`) !== null) return

  const mount = document.createElement('span')
  mount.setAttribute(SHORTCUT_ATTRIBUTE, '')
  mount.setAttribute('aria-label', t('workspaceAuthorized'))
  Object.assign(mount.style, {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flex: '0 0 auto',
    width: '24px',
    height: '24px',
  })
  // Keep the entry beside DSH's existing path editor, without taking over
  // the official directory picker slot or changing the picker footer.
  // Keep the fnOS shortcut in the left path-bar slot. Appending it caused
  // the icon to jump sides when DSH switched between the readable and edit
  // path presentations.
  bar.insertBefore(mount, bar.firstChild)
  const root = createRoot(mount)
  root.render(createElement(AuthorizedDirectoryPicker, { dialog, t }))
  roots.add({ mount, root })
}

/** Observe DSH's native/browse picker and augment its path bar only. */
export function installWorkspaceAuthorizedShortcut(t: Translate): () => void {
  if (typeof document === 'undefined' || document.body === null || typeof MutationObserver === 'undefined') return () => undefined
  const roots = new Set<{ mount: HTMLElement, root: Root }>()
  let scheduled = false
  const scan = (): void => {
    scheduled = false
    for (const entry of roots) {
      if (!entry.mount.isConnected) {
        entry.root.unmount()
        roots.delete(entry)
      }
    }
    const dialog = findWorkspaceDialog()
    if (dialog !== undefined) installButton(dialog, t, roots)
  }
  const schedule = (): void => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(scan)
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, { childList: true, subtree: true })
  scan()
  return () => {
    observer.disconnect()
    for (const { mount, root } of roots) {
      root.unmount()
      mount.remove()
    }
    roots.clear()
  }
}
