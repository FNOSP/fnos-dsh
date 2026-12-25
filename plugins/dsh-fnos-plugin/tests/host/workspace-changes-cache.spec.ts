import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  installWorkspaceChangesSummaryCache,
  type CachedWorkspaceChangesSummary,
} from '../../src/host/workspace-changes-cache.ts'

/**
 * `workspaceChanges` 摘要跨重启缓存（FNOS-087）。
 *
 * DSH 上游只把 `workspace/changes` 摘要留在 Host 进程内存里；Host 重启后旧轮次
 * 的 `/api/changes.summary` 会返回 404，客户端把卡片永久缓存为 missing。这里
 * 验证插件侧落盘后，重启（新 service 实例）仍能读到同一份摘要。
 */

const summary: CachedWorkspaceChangesSummary = {
  turn: 7,
  cwd: '/workspace/demo',
  files: [
    { path: 'src/a.ts', display: 'src/a.ts', added: 3, deleted: 1 },
  ],
  total: 1,
  added: 3,
  deleted: 1,
}

function createFakeContext(service: { summary: (sessionId: string, seq: number) => CachedWorkspaceChangesSummary | undefined, diff?: (...args: unknown[]) => unknown }) {
  const listeners: Array<(session: { id: string }, event: { type: string, seq: number }) => void> = []
  const disposers: Array<() => void> = []
  const ctx = {
    get: (name: string) => name === 'workspaceChanges' ? service : undefined,
    effect: (callback: () => () => void) => { disposers.push(callback()) },
    on: (event: string, listener: (session: { id: string }, event: { type: string, seq: number }) => void) => {
      if (event === 'session/event') listeners.push(listener)
    },
    inject: (_names: string[], callback: (scope: unknown) => void) => { callback(ctx) },
  }
  return {
    ctx,
    emit: (session: { id: string }, event: { type: string, seq: number }) => {
      for (const listener of listeners) listener(session, event)
    },
    dispose: () => { for (const disposer of disposers.splice(0)) disposer() },
  }
}

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('installWorkspaceChangesSummaryCache', () => {
  it('persists a live summary and serves it after a Host restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'dsh-fnos-changes-'))
    directories.push(directory)

    const service = { summary: (_sessionId: string, seq: number) => seq === 7 ? summary : undefined }
    const first = createFakeContext(service)
    installWorkspaceChangesSummaryCache(first.ctx as never, directory)
    first.emit({ id: 'session-a' }, { type: 'workspace/changes', seq: 7 })
    await new Promise(resolve => setTimeout(resolve, 300))
    first.dispose()

    // New process/service instance: the upstream recorder is empty.
    const restarted = { summary: (_sessionId: string, _seq: number) => undefined }
    const second = createFakeContext(restarted)
    installWorkspaceChangesSummaryCache(second.ctx as never, directory)

    expect(restarted.summary('session-a', 7)).toEqual(summary)
    // Unknown coordinates answer a valid empty summary instead of the upstream 404.
    expect(restarted.summary('session-a', 8)).toEqual({ turn: 1, cwd: '', files: [], total: 0, added: 0, deleted: 0 })
    expect(restarted.summary('session-other', 7)).toEqual({ turn: 1, cwd: '', files: [], total: 0, added: 0, deleted: 0 })
    second.dispose()
  })

  it('captures the summary that the recorder stores after the event append', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'dsh-fnos-changes-'))
    directories.push(directory)
    let live: CachedWorkspaceChangesSummary | undefined
    const service = { summary: () => live }
    const fake = createFakeContext(service)
    installWorkspaceChangesSummaryCache(fake.ctx as never, directory)

    // The upstream recorder appends the event first and fills its records map immediately after.
    fake.emit({ id: 'session-b' }, { type: 'workspace/changes', seq: 11 })
    live = { ...summary, turn: 11 }
    await new Promise(resolve => setTimeout(resolve, 300))

    const restarted: { summary: (sessionId: string, seq: number) => CachedWorkspaceChangesSummary | undefined } = { summary: () => undefined }
    const second = createFakeContext(restarted)
    installWorkspaceChangesSummaryCache(second.ctx as never, directory)
    expect(restarted.summary('session-b', 11)).toEqual({ ...summary, turn: 11 })
    second.dispose()
    fake.dispose()
  })

  it('keeps the live service authoritative and unpatches on dispose', () => {
    const directory = mkdtempSync(join(tmpdir(), 'dsh-fnos-changes-'))
    directories.push(directory)
    const live: CachedWorkspaceChangesSummary = { ...summary, turn: 9, added: 9 }
    const service = { summary: (_sessionId: string, _seq: number) => live }
    const fake = createFakeContext(service)
    const original = service.summary
    installWorkspaceChangesSummaryCache(fake.ctx as never, directory)

    expect(service.summary('session-a', 1)).toEqual(live)
    expect(service.summary).not.toBe(original)
    fake.dispose()
    expect(service.summary).toBe(original)
  })

  it('ignores unsafe Session ids and does not write cache files for them', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'dsh-fnos-changes-'))
    directories.push(directory)
    const service = { summary: () => summary }
    const fake = createFakeContext(service)
    installWorkspaceChangesSummaryCache(fake.ctx as never, directory)
    fake.emit({ id: '../escape' }, { type: 'workspace/changes', seq: 1 })
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(readdirSync(directory)).toEqual([])
    fake.dispose()
  })

  it('stays disabled when the profile directory is unavailable', () => {
    const service = { summary: () => summary }
    const fake = createFakeContext(service)
    const original = service.summary
    installWorkspaceChangesSummaryCache(fake.ctx as never, undefined)
    expect(service.summary).toBe(original)
    fake.dispose()
  })
})
