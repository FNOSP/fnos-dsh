import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { describe, expect, it, vi } from 'vitest'
import { createThemePersistence } from '../../src/client/services/theme-persistence.ts'
import type { FnosSettings } from '../../src/contracts/theme-contract.ts'

function makeScope(initial: Partial<ConfigFormSnapshot<FnosSettings>> = {}) {
  let snapshot: ConfigFormSnapshot<FnosSettings> = {
    status: 'ready',
    value: undefined,
    base: undefined,
    user: undefined,
    revision: 0,
    writable: true,
    ...initial,
  }
  const set = vi.fn(() => Promise.resolve(true))
  const unset = vi.fn(() => Promise.resolve(true))
  const scope: ConfigForm<FnosSettings> = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    set,
    unset,
    mutate: vi.fn(() => Promise.resolve(true)),
  }
  return {
    scope,
    set,
    unset,
    publish(value: FnosSettings | undefined, revision?: number) {
      snapshot = { ...snapshot, value, ...(revision === undefined ? {} : { revision }) }
    },
    get revision() { return snapshot.revision },
  }
}

/** 让在途写入结算（微任务队列排空）。 */
const settle = () => new Promise<void>(resolve => { setTimeout(resolve, 0) })

describe('fnOS theme persistence', () => {
  it('stores the resolved fnOS theme while DSH follows the system', async () => {
    const host = makeScope()
    createThemePersistence(host.scope).sync('system', 'dark')
    expect(host.set).toHaveBeenCalledWith('systemTheme', 'dark')
    expect(host.unset).not.toHaveBeenCalled()
    await settle()
  })

  it('does not write an unchanged cache or write from a read-only scope', async () => {
    const cached = makeScope({ value: { systemTheme: 'light' } })
    createThemePersistence(cached.scope).sync('system', 'light')
    expect(cached.set).not.toHaveBeenCalled()
    expect(cached.unset).not.toHaveBeenCalled()

    // 上游 0.2.1 移除了 memory 模式：只读场景由 `writable: false` 表达。
    const readOnly = makeScope({ writable: false })
    createThemePersistence(readOnly.scope).sync('system', 'dark')
    expect(readOnly.set).not.toHaveBeenCalled()
    await settle()
  })

  it('clears the cached theme when DSH chooses an explicit theme', async () => {
    const host = makeScope({ value: { systemTheme: 'dark' } })
    createThemePersistence(host.scope).sync('light', null)
    expect(host.unset).toHaveBeenCalledWith('systemTheme')
    expect(host.set).not.toHaveBeenCalled()
    await settle()
  })

  it('coalesces repeated writes while the settings request is pending', async () => {
    let resolve!: () => void
    const host = makeScope()
    host.set.mockImplementation(() => new Promise<boolean>(done => { resolve = () => done(true) }))
    const persistence = createThemePersistence(host.scope)
    persistence.sync('system', 'dark')
    persistence.sync('system', 'dark')
    expect(host.set).toHaveBeenCalledTimes(1)
    resolve()
    await settle()
  })

  it('re-evaluates the latest target after an in-flight write settles', async () => {
    let resolve!: () => void
    const host = makeScope({ value: { systemTheme: 'light' }, revision: 10 })
    host.unset.mockImplementation(() => new Promise<boolean>(done => { resolve = () => done(true) }))
    const persistence = createThemePersistence(host.scope)

    persistence.sync('light', null)
    expect(host.unset).toHaveBeenCalledTimes(1)
    // 写入在途时 fnOS 主题变化：不能因为 pending 直接丢弃新目标。
    persistence.sync('system', 'dark')
    expect(host.set).not.toHaveBeenCalled()
    resolve()
    await settle()
    expect(host.set).toHaveBeenCalledWith('systemTheme', 'dark')
  })

  it('does not resend after a request resolves before the snapshot updates', async () => {
    let resolve!: () => void
    const host = makeScope()
    host.set.mockImplementation(() => new Promise<boolean>(done => { resolve = () => done(true) }))
    const persistence = createThemePersistence(host.scope)

    persistence.sync('system', 'dark')
    resolve()
    await settle()
    persistence.sync('system', 'dark')

    expect(host.set).toHaveBeenCalledTimes(1)
  })

  /**
   * issue #13 的核心回归：写入被拒绝后，旧实现清除抑制标记，下一轮通知再写，
   * 形成随通知数线性增长的写入风暴（实测 20 次通知 → 21 次写）。
   */
  it('stops retrying after the host rejects the write (issue #13)', async () => {
    const host = makeScope({ value: { systemTheme: 'light' } })
    host.unset.mockImplementation(() => Promise.reject(new Error('host refused unset')))
    const persistence = createThemePersistence(host.scope)

    persistence.sync('light', null)
    await settle()
    for (let round = 0; round < 19; round++) {
      persistence.sync('light', null)
      await settle()
    }

    expect(host.unset).toHaveBeenCalledTimes(1)
    expect(persistence.unwritableFields.has('systemTheme')).toBe(true)
  })

  /**
   * 宿主接受写入并推进 revision，但视图在两层配置之间回摆：unset 后 describe
   * 时而出 systemTheme、时而不出（10.1.16 真机每 3–4 秒重发一次 unset 的根因）。
   * 同一目标值在本会话内只能写一次，revision 增长不能放行重发。
   */
  it('does not resend when the host advances revision but the snapshot flaps (10.1.16 regression)', async () => {
    const host = makeScope({ value: { systemTheme: 'light' }, revision: 10 })
    const persistence = createThemePersistence(host.scope)

    persistence.sync('light', null)
    await settle()
    // 模拟真机：每次 describe revision 都涨，systemTheme 在「无」与「light」之间回摆。
    for (let round = 0; round < 10; round++) {
      host.publish(round % 2 === 0 ? {} : { systemTheme: 'light' }, 11 + round)
      persistence.sync('light', null)
      await settle()
    }
    expect(host.unset).toHaveBeenCalledTimes(1)
  })

  it('allows a new write once the target actually changes', async () => {
    vi.useFakeTimers()
    try {
      const host = makeScope({ value: { systemTheme: 'light' }, revision: 10 })
      const persistence = createThemePersistence(host.scope)

      // 用户切到显式主题：清缓存写一次。
      persistence.sync('light', null)
      await vi.advanceTimersByTimeAsync(0)
      expect(host.unset).toHaveBeenCalledTimes(1)

      // fnOS 主题真实变化：unset 之后缓存又回摆成 light，仍需把新目标 dark 写进去。
      host.publish({ systemTheme: 'light' }, 12)
      persistence.sync('system', 'dark')
      expect(host.set).toHaveBeenCalledWith('systemTheme', 'dark')
      await vi.advanceTimersByTimeAsync(0)

      // 快照回摆（缓存又变空）但目标仍是 dark：同一目标不重发。
      host.publish({}, 14)
      vi.setSystemTime(Date.now() + 2_000)
      persistence.sync('system', 'dark')
      expect(host.set).toHaveBeenCalledTimes(1)

      // fnOS 主题继续变化：dark → light 是新的目标值。
      host.publish({ systemTheme: 'dark' }, 16)
      vi.setSystemTime(Date.now() + 4_000)
      persistence.sync('system', 'light')
      expect(host.set).toHaveBeenLastCalledWith('systemTheme', 'light')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not block a different field when one is unwritable', async () => {
    // 降级只作用于 systemTheme，不阻碍后续新的目标写入
    const host = makeScope({ value: { systemTheme: 'light' }, revision: 10 })
    host.unset.mockImplementation(() => Promise.reject(new Error('refused')))
    const persistence = createThemePersistence(host.scope)

    persistence.sync('light', null)
    await settle()
    expect(persistence.unwritableFields.has('systemTheme')).toBe(true)

    // 单字段降级后，同一字段的任何写入都停止（含 set）
    persistence.sync('system', 'dark')
    expect(host.set).not.toHaveBeenCalled()
    await settle()
  })
})
