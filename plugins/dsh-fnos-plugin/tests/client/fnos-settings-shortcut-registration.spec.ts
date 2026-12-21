import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {
  ShortcutBinding,
  ShortcutCommand,
  ShortcutFixedCommand,
  ShortcutFixedInput,
  ShortcutGesture,
  ShortcutPlatform,
  ShortcutRuntime,
} from '@deepseek-ai/dsh-client-shortcuts/client'
import { isWebBindingAllowed, normalizeBinding } from '@deepseek-ai/dsh-client-shortcuts/src/binding.ts'
import { configDialogStore } from '../../src/client/config-dialog-store.ts'
import { registerOfficialShortcuts } from '../../src/client/shortcuts/official-shortcuts.ts'

type FixedListener = (input: ShortcutFixedInput) => void

interface FakeShortcuts {
  readonly runtime: ShortcutRuntime
  readonly platform: ShortcutPlatform
  register: ReturnType<typeof vi.fn>
  registerFixed: ReturnType<typeof vi.fn>
  observeFixedInput: ReturnType<typeof vi.fn>
  describeBinding: ReturnType<typeof vi.fn>
}

function createFakeShortcuts(runtime: ShortcutRuntime, platform: ShortcutPlatform) {
  const registered: ShortcutCommand[] = []
  const fixedCommands: ShortcutFixedCommand[] = []
  const listeners: FixedListener[] = []
  const disposers = { register: vi.fn(), registerFixed: vi.fn(), observe: vi.fn() }
  const shortcuts: FakeShortcuts = {
    runtime,
    platform,
    register: vi.fn((command: ShortcutCommand) => {
      registered.push(command)
      return disposers.register
    }),
    registerFixed: vi.fn((command: ShortcutFixedCommand) => {
      fixedCommands.push(command)
      return disposers.registerFixed
    }),
    observeFixedInput: vi.fn((listener: FixedListener) => {
      listeners.push(listener)
      return disposers.observe
    }),
    describeBinding: vi.fn((binding: ShortcutBinding) => ({
      binding,
      keys: platform === 'macos' ? ['⌘', ','] : ['Ctrl', ','],
      issue: null,
      conflicts: [],
    })),
  }
  return { ctx: { shortcuts } as unknown as ClientContext, shortcuts, registered, fixedCommands, listeners, disposers }
}

function gesture(patch: Partial<ShortcutGesture> = {}): ShortcutGesture {
  return {
    code: 'Comma',
    control: false,
    alt: false,
    shift: false,
    meta: false,
    repeat: false,
    composing: false,
    defaultPrevented: false,
    ...patch,
  }
}

function keydown(
  raw: Partial<ShortcutGesture>,
  context: { region?: 'page' | 'editable' | 'terminal', modal?: string | null } = {},
): Extract<ShortcutFixedInput, { type: 'keydown' }> {
  const consume = vi.fn()
  return {
    type: 'keydown',
    gesture: gesture(raw),
    context: {
      region: context.region ?? 'page',
      modal: context.modal ?? null,
      target: null,
    },
    consume,
  }
}

const t = (key: string): string => key

afterEach(() => {
  configDialogStore.set(false)
})

describe('飞牛设置快捷键注册：macOS / Windows Web', () => {
  it.each(['macos', 'windows'] as const)('%s 注册可编辑的 Web 默认键并拦截打开设置', (platform) => {
    const fake = createFakeShortcuts('web', platform)
    const dispose = registerOfficialShortcuts(fake.ctx, t)

    expect(fake.shortcuts.register).toHaveBeenCalledOnce()
    expect(fake.shortcuts.registerFixed).not.toHaveBeenCalled()
    expect(fake.shortcuts.observeFixedInput).not.toHaveBeenCalled()
    const command = fake.registered[0]
    expect(command).toBeDefined()
    expect(command?.id).toBe('fnos.settings.open')
    expect(command?.label?.()).toBe('shortcutOpenFnosSettings')
    expect(command?.aliases).toEqual(['fnos', 'feiniu', '飞牛设置'])
    expect(command?.defaults).toEqual({
      'web:macos': { code: 'Comma', modifiers: ['primary'] },
      'web:windows': { code: 'Comma', modifiers: ['primary'] },
    })
    expect(command?.regions).toEqual(['page', 'editable'])
    expect(command?.modals).toEqual([])

    const handled = command?.resolve({ region: 'page', modal: null, target: null })
    expect(handled?.status).toBe('handled')
    expect(configDialogStore.isOpen()).toBe(false)
    handled?.status === 'handled' && handled.run()
    expect(configDialogStore.isOpen()).toBe(true)

    const blocked = command?.resolve({ region: 'editable', modal: 'other', target: null })
    expect(blocked).toEqual({ status: 'blocked', reason: 'modal' })

    dispose()
    expect(fake.disposers.register).toHaveBeenCalledOnce()
  })

  it('非网关页面（无 base）与网关页面同样返回 handled，不再主动放行浏览器', () => {
    for (const base of [undefined, '/', '/app/fn-deepseek-harness/']) {
      vi.stubGlobal('document', {
        querySelector: (selector: string) => selector === 'base' && base !== undefined ? { href: `http://nas.local:5666${base}` } : null,
      })
      const fake = createFakeShortcuts('web', 'macos')
      registerOfficialShortcuts(fake.ctx, t)
      const resolution = fake.registered[0]?.resolve({ region: 'page', modal: null, target: null })
      expect(resolution?.status).toBe('handled')
      resolution?.status === 'handled' && resolution.run()
      expect(configDialogStore.isOpen()).toBe(true)
      configDialogStore.set(false)
    }
  })
})

describe('飞牛设置快捷键注册：Linux Web 固定操作兜底', () => {
  it('官方白名单拒绝 Linux 可编辑默认，但接受固定组合', () => {
    const binding = normalizeBinding({ code: 'Comma', modifiers: ['primary'] }, 'linux')
    expect(isWebBindingAllowed(binding, 'linux')).toBe(false)
    expect(isWebBindingAllowed(normalizeBinding({ code: 'Comma', modifiers: ['primary'] }, 'macos'), 'macos')).toBe(true)
    expect(isWebBindingAllowed(normalizeBinding({ code: 'Comma', modifiers: ['primary'] }, 'windows'), 'windows')).toBe(true)

    const fake = createFakeShortcuts('web', 'linux')
    registerOfficialShortcuts(fake.ctx, t)
    const command = fake.fixedCommands[0]
    expect(command).toMatchObject({
      id: 'fnos.settings.open',
      keys: ['Ctrl', ','],
      bindings: [{ code: 'Comma', modifiers: ['primary'] }],
      group: 'application',
    })
    // 官方 registerFixed 只做 normalizeBinding，不经过可编辑 Web 键位的白名单。
    expect(normalizeBinding(command!.bindings[0], 'linux')).toEqual({ code: 'Comma', modifiers: ['control'] })
  })

  it('注册固定操作并消费 Ctrl+,：page 与 editable 都打开飞牛设置', () => {
    const fake = createFakeShortcuts('web', 'linux')
    registerOfficialShortcuts(fake.ctx, t)
    expect(fake.shortcuts.register).not.toHaveBeenCalled()
    expect(fake.shortcuts.registerFixed).toHaveBeenCalledOnce()
    expect(fake.shortcuts.observeFixedInput).toHaveBeenCalledOnce()
    const listener = fake.listeners[0]
    expect(listener).toBeDefined()

    for (const region of ['page', 'editable'] as const) {
      configDialogStore.set(false)
      const input = keydown({ control: true }, { region })
      listener?.(input)
      expect(input.consume).toHaveBeenCalledOnce()
      expect(configDialogStore.isOpen()).toBe(true)
    }
  })

  it('只响应纯 Ctrl+,：其它修饰键、按键、输入法、已消费或终端都不消费也不打开', () => {
    const fake = createFakeShortcuts('web', 'linux')
    registerOfficialShortcuts(fake.ctx, t)
    const listener = fake.listeners[0]!
    const ignored: Array<Partial<ShortcutGesture>> = [
      {},
      { control: false },
      { control: true, alt: true },
      { control: true, shift: true },
      { control: true, meta: true },
      { code: 'Period', control: true },
      { control: true, composing: true },
      { control: true, defaultPrevented: true },
    ]
    for (const raw of ignored) {
      const input = keydown(raw)
      listener(input)
      expect(input.consume).not.toHaveBeenCalled()
    }
    const terminal = keydown({ control: true }, { region: 'terminal' })
    listener(terminal)
    expect(terminal.consume).not.toHaveBeenCalled()
    expect(configDialogStore.isOpen()).toBe(false)
  })

  it('弹层打开或重复按键时消费事件但不重复打开；reset 不处理', () => {
    const fake = createFakeShortcuts('web', 'linux')
    registerOfficialShortcuts(fake.ctx, t)
    const listener = fake.listeners[0]!

    const modal = keydown({ control: true }, { modal: 'other' })
    listener(modal)
    expect(modal.consume).toHaveBeenCalledOnce()
    expect(configDialogStore.isOpen()).toBe(false)

    const repeat = keydown({ control: true, repeat: true })
    listener(repeat)
    expect(repeat.consume).toHaveBeenCalledOnce()
    expect(configDialogStore.isOpen()).toBe(false)

    listener({ type: 'reset' })
    expect(configDialogStore.isOpen()).toBe(false)
  })

  it('卸载时注销固定命令与输入观察器', () => {
    const fake = createFakeShortcuts('web', 'linux')
    const dispose = registerOfficialShortcuts(fake.ctx, t)
    dispose()
    expect(fake.disposers.observe).toHaveBeenCalledOnce()
    expect(fake.disposers.registerFixed).toHaveBeenCalledOnce()
  })
})
