/**
 * Persist `workspace/changes` summaries across DSH Host restarts.
 *
 * DSH's `@deepseek-ai/dsh-workspace-changes` keeps summaries only in the live
 * Host process. After a restart (or after a Session is disposed) reopening an
 * old Session replays the durable `workspace/changes` event, but
 * `/api/changes.summary` answers `404 Change summary unavailable.` because the
 * recorder no longer has that turn's summary. The browser caches that 404 as
 * `missing`, so the "edited files" card for every old turn disappears for good.
 *
 * This module wraps the `workspaceChanges` service provided by the upstream
 * plugin: every new summary is written to a small per-Session JSON file under
 * the DSH profile, and `summary()` falls back to that file when the live
 * recorder has nothing. The original service stays authoritative while the
 * Session is alive; the cache only fills gaps after disposal/restart.
 *
 * Only the summary is persisted (paths, counts and the turn-start directory).
 * The per-file comparison snapshots stay in the upstream temporary directory
 * and are intentionally not copied here: they can be large, and the reported
 * defect is the summary request 404. `diff` therefore keeps its upstream
 * `undefined` result for dead Sessions.
 *
 * @module dsh-fnos/host/workspace-changes-cache
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'

/** One summary as served by the upstream `workspaceChanges` service. */
export interface CachedWorkspaceChangesSummary {
  /** Top-level turn number that produced the change list. */
  readonly turn: number
  /** Directory the turn started in; relative paths in `files` resolve against it. */
  readonly cwd: string
  /** Changed-file records (path, display path, line counts and optional flags). */
  readonly files: readonly unknown[]
  /** Complete changed-file count, even when `files` was capped. */
  readonly total: number
  /** Added-line total across all changed files. */
  readonly added: number
  /** Deleted-line total across all changed files. */
  readonly deleted: number
}

/** The subset of the upstream `workspaceChanges` service this module wraps. */
interface WorkspaceChangesLike {
  summary(sessionId: string, seq: number): CachedWorkspaceChangesSummary | undefined
  diff(...args: unknown[]): Promise<unknown> | unknown
}

/** Minimal Session shape used by the `session/event` listener. */
interface SessionLike {
  readonly id: string
}

/** Minimal `session/event` shape used by the listener. */
interface SessionEventLike {
  readonly type: string
  readonly seq: number
}

interface CacheFile {
  version: 1
  records: Record<string, CachedWorkspaceChangesSummary>
}

/** Maximum summaries kept per Session; older turns are dropped first. */
const MAX_RECORDS_PER_SESSION = 500

/** Delay between the last summary and its disk write. */
const WRITE_DEBOUNCE_MS = 200

/** Session ids become file names; keep them to characters that cannot traverse paths. */
const SAFE_SESSION_ID = /^[A-Za-z0-9._-]{1,200}$/u

/**
 * Answer for a `workspace/changes` sequence neither the live recorder nor the
 * cache knows.
 *
 * Upstream's own client treats a 404 as a permanently `missing` card. Returning
 * an empty, valid summary lets the same route answer `200` instead of a
 * misleading 404 while rendering no card (`files.length === 0`), which is the
 * visual result users already get from the upstream missing state.
 */
const EMPTY_SUMMARY: CachedWorkspaceChangesSummary = {
  turn: 1,
  cwd: '',
  files: [],
  total: 0,
  added: 0,
  deleted: 0,
}

/** Validate one summary read from disk; malformed files are ignored. */
function isSummary(value: unknown): value is CachedWorkspaceChangesSummary {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return Number.isSafeInteger(record.turn) && (record.turn as number) >= 1
    && typeof record.cwd === 'string'
    && Array.isArray(record.files)
    && Number.isSafeInteger(record.total)
    && Number.isSafeInteger(record.added)
    && Number.isSafeInteger(record.deleted)
}

/** Strip extra fields (for example snapshot ids) before persisting. */
function toCacheRecord(summary: CachedWorkspaceChangesSummary): CachedWorkspaceChangesSummary {
  return {
    turn: summary.turn,
    cwd: summary.cwd,
    files: summary.files,
    total: summary.total,
    added: summary.added,
    deleted: summary.deleted,
  }
}

interface SessionBucket {
  loaded: boolean
  readonly records: Map<number, CachedWorkspaceChangesSummary>
  timer: NodeJS.Timeout | undefined
}

/** File-backed summary store; one JSON document per Session. */
export class WorkspaceChangesSummaryStore {
  private readonly buckets = new Map<string, SessionBucket>()

  /**
   * @param directory - cache directory under the DSH profile.
   */
  constructor(private readonly directory: string) {}

  /**
   * Read one persisted summary.
   *
   * @param sessionId - owning Session.
   * @param seq - `workspace/changes` event sequence.
   * @returns the persisted summary, or undefined when the file has none.
   */
  get(sessionId: string, seq: number): CachedWorkspaceChangesSummary | undefined {
    if (!SAFE_SESSION_ID.test(sessionId)) return undefined
    return this.bucket(sessionId).records.get(seq)
  }

  /**
   * Store one summary and schedule its disk write.
   *
   * @param sessionId - owning Session.
   * @param seq - `workspace/changes` event sequence.
   * @param summary - summary returned by the live upstream service.
   */
  set(sessionId: string, seq: number, summary: CachedWorkspaceChangesSummary): void {
    if (!SAFE_SESSION_ID.test(sessionId)) return
    const bucket = this.bucket(sessionId)
    bucket.records.set(seq, toCacheRecord(summary))
    while (bucket.records.size > MAX_RECORDS_PER_SESSION) {
      const oldest = Math.min(...bucket.records.keys())
      bucket.records.delete(oldest)
    }
    if (bucket.timer !== undefined) clearTimeout(bucket.timer)
    bucket.timer = setTimeout(() => {
      bucket.timer = undefined
      this.flush(sessionId, bucket)
    }, WRITE_DEBOUNCE_MS)
    bucket.timer.unref?.()
  }

  /** Cancel pending writes; used when the plugin unloads. */
  dispose(): void {
    for (const bucket of this.buckets.values()) {
      if (bucket.timer !== undefined) clearTimeout(bucket.timer)
      bucket.timer = undefined
    }
    this.buckets.clear()
  }

  private bucket(sessionId: string): SessionBucket {
    let bucket = this.buckets.get(sessionId)
    if (bucket !== undefined) return bucket
    bucket = { loaded: false, records: new Map(), timer: undefined }
    this.buckets.set(sessionId, bucket)
    this.load(sessionId, bucket)
    return bucket
  }

  private load(sessionId: string, bucket: SessionBucket): void {
    if (bucket.loaded) return
    bucket.loaded = true
    try {
      const value: unknown = JSON.parse(readFileSync(join(this.directory, `${sessionId}.json`), 'utf8'))
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return
      const file = value as Partial<CacheFile>
      if (file.version !== 1 || typeof file.records !== 'object' || file.records === null) return
      for (const [rawSeq, rawSummary] of Object.entries(file.records)) {
        const seq = Number(rawSeq)
        if (!Number.isSafeInteger(seq) || seq < 0 || !isSummary(rawSummary)) continue
        bucket.records.set(seq, toCacheRecord(rawSummary))
      }
    } catch {
      // A missing or corrupt cache is not an error: the live service stays authoritative.
    }
  }

  private flush(sessionId: string, bucket: SessionBucket): void {
    if (bucket.records.size === 0) return
    const records: Record<string, CachedWorkspaceChangesSummary> = {}
    for (const [seq, summary] of [...bucket.records.entries()].sort((a, b) => a[0] - b[0])) {
      records[String(seq)] = summary
    }
    const file: CacheFile = { version: 1, records }
    const target = join(this.directory, `${sessionId}.json`)
    const temporary = `${target}.${process.pid}.tmp`
    try {
      mkdirSync(this.directory, { recursive: true })
      writeFileSync(temporary, JSON.stringify(file), 'utf8')
      renameSync(temporary, target)
    } catch (error) {
      console.warn('[dsh-fnos] unable to persist workspace changes summary', error)
    }
  }
}

/**
 * Install the cross-restart summary cache over the upstream `workspaceChanges`
 * service.
 *
 * @param ctx - Host context.
 * @param directory - cache directory under the DSH profile, or undefined when
 *   the profile cannot be resolved (the cache is then disabled).
 */
export function installWorkspaceChangesSummaryCache(ctx: Context, directory: string | undefined): void {
  if (directory === undefined || directory.length === 0) return
  const context = ctx as unknown as {
    inject(names: string[], callback: (scope: unknown) => void): void
  }
  /*
    The upstream `workspaceChanges` service is provided by a sibling bundle
    (`@deepseek-ai/dsh-workspace-changes`); wait for it instead of reading it
    at apply time, where load order may not have supplied it yet.
  */
  context.inject(['workspaceChanges'], (scope) => {
    const child = scope as {
      get(name: string): unknown
      effect(callback: () => () => void, label?: string): void
      on(event: string, listener: (session: SessionLike, event: SessionEventLike) => void): void
    }
    const service = child.get('workspaceChanges') as WorkspaceChangesLike | undefined
    if (service === undefined || typeof service.summary !== 'function') return

    const store = new WorkspaceChangesSummaryStore(directory)
    const originalSummary = service.summary
    const patchedSummary = (sessionId: string, seq: number): CachedWorkspaceChangesSummary | undefined =>
      originalSummary.call(service, sessionId, seq) ?? store.get(sessionId, seq) ?? EMPTY_SUMMARY
    service.summary = patchedSummary

    child.effect(() => () => {
      if (service.summary === patchedSummary) service.summary = originalSummary
      store.dispose()
    }, 'dsh-fnos: workspace changes summary cache')

    child.on('session/event', (session, event) => {
      if (event.type !== 'workspace/changes') return
      const sessionId = session.id
      const seq = event.seq
      /*
        The event is appended before the upstream recorder stores its summary in
        the records map; defer one turn of the event loop so the live service
        can answer, then persist.
      */
      setImmediate(() => {
        try {
          const summary = originalSummary.call(service, sessionId, seq)
          if (summary !== undefined) store.set(sessionId, seq, summary)
        } catch (error) {
          console.warn('[dsh-fnos] unable to read workspace changes summary for cache', error)
        }
      })
    })
  })
}
