import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  fetchRuntimeInfo,
  subscribeRuntimeLogs,
  subscribeRuntimeMetrics,
  subscribeRuntimeProcesses,
} from '../../src/client/services/runtime-status-client.ts'
import {
  FNOS_RUNTIME_INFO_ROUTE,
  FNOS_RUNTIME_LOGS_STREAM_ROUTE,
  FNOS_RUNTIME_METRICS_STREAM_ROUTE,
  FNOS_RUNTIME_PROCESSES_STREAM_ROUTE,
} from '../../src/contracts/runtime-status-contract.ts'

/** 可手动触发的 EventSource 替身：记录 URL、监听器与关闭次数。 */
class FakeEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static instances: FakeEventSource[] = []
  readonly url: string
  readyState = 0
  closed = 0
  readonly listeners = new Map<string, Array<(event: unknown) => void>>()

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  emit(type: string, data?: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(type === 'open' || type === 'error' ? {} : { data: JSON.stringify(data) })
    }
  }

  close(): void {
    this.closed += 1
    this.readyState = FakeEventSource.CLOSED
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  FakeEventSource.instances = []
})

describe('FNOS-074 运行 SSE 客户端', () => {
  it('fetchRuntimeInfo 只请求 info，同源 no-store，失败抛 HTTP 状态', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ pid: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchRuntimeInfo()).resolves.toEqual({ pid: 1 })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(FNOS_RUNTIME_INFO_ROUTE)
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('same-origin')
    expect(init.cache).toBe('no-store')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })))
    await expect(fetchRuntimeInfo()).rejects.toThrow('HTTP 403')
  })

  it('指标订阅使用原生 EventSource，解析 metrics，取消时 close，关闭态不再报错', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const onMetrics = vi.fn()
    const onError = vi.fn()
    const handle = subscribeRuntimeMetrics({ onMetrics, onError })
    const source = FakeEventSource.instances[0]!
    expect(source.url).toBe(FNOS_RUNTIME_METRICS_STREAM_ROUTE)
    source.emit('open')
    source.emit('metrics', { cpuPercent: 12.5, rssBytes: 10 })
    expect(onMetrics).toHaveBeenCalledWith({ cpuPercent: 12.5, rssBytes: 10 })

    // 重连中（CONNECTING）的 error 会通知；已关闭（CLOSED）不再通知。
    source.readyState = FakeEventSource.CONNECTING
    source.emit('error')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('runtime-metrics-stream-interrupted')

    handle.close()
    expect(source.closed).toBe(1)
    source.emit('error')
    expect(onError).toHaveBeenCalledTimes(1)
    source.emit('metrics', { rssBytes: 99 })
    // close 之后监听器虽然还在数组里，但真实 EventSource 不会再派发；这里仅验证句柄关了底层连接。
    expect(source.readyState).toBe(FakeEventSource.CLOSED)
  })

  it('进程订阅解析 processes 帧', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const onProcesses = vi.fn()
    const handle = subscribeRuntimeProcesses({ onProcesses })
    const source = FakeEventSource.instances[0]!
    expect(source.url).toBe(FNOS_RUNTIME_PROCESSES_STREAM_ROUTE)
    source.emit('processes', { processes: [], processTreeAvailable: false, processScope: 'user' })
    expect(onProcesses).toHaveBeenCalledWith({ processes: [], processTreeAvailable: false, processScope: 'user' })
    handle.close()
    expect(source.closed).toBe(1)
  })

  it('日志订阅按筛选拼查询串，首帧 snapshot 与增量 entry 分派；取消关闭连接', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const onSnapshot = vi.fn()
    const onEntry = vi.fn()
    const handle = subscribeRuntimeLogs({ limit: 50, level: 'error', query: 'needle', scope: 'files' }, { onSnapshot, onEntry })
    const source = FakeEventSource.instances[0]!
    const url = new URL(source.url, 'http://localhost')
    expect(url.pathname).toBe(FNOS_RUNTIME_LOGS_STREAM_ROUTE)
    expect(url.searchParams.get('limit')).toBe('50')
    expect(url.searchParams.get('level')).toBe('error')
    expect(url.searchParams.get('q')).toBe('needle')
    expect(url.searchParams.get('scope')).toBe('files')
    const snapshot = { total: 1, entries: [], limit: 50 }
    source.emit('snapshot', snapshot)
    expect(onSnapshot).toHaveBeenCalledWith(snapshot)
    const entry = { seq: 1, at: 1, name: 'n', level: 'error', text: 't' }
    source.emit('entry', entry)
    expect(onEntry).toHaveBeenCalledWith(entry)
    handle.close()
    expect(source.closed).toBe(1)
  })

  it('日志订阅省略 all 级别与空搜索词', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const handle = subscribeRuntimeLogs({ limit: 200, level: 'all', query: '' }, { onSnapshot: vi.fn(), onEntry: vi.fn() })
    const url = new URL(FakeEventSource.instances[0]!.url, 'http://localhost')
    expect(url.searchParams.has('level')).toBe(false)
    expect(url.searchParams.has('q')).toBe(false)
    handle.close()
  })
})

describe('FNOS-074 运行页组件接线（源码契约）', () => {
  const read = (relative: string): string => readFileSync(new URL(`../../src/${relative}`, import.meta.url), 'utf8')

  it('卡片只取 info 与订阅指标，进程列表自行订阅 SSE，两块错误互不覆盖', () => {
    const card = read('components/RuntimeStatusCard.tsx')
    const list = read('components/RuntimeProcessList.tsx')
    expect(card).toContain('fetchRuntimeInfo')
    expect(card).not.toContain('fetchRuntimeStatus')
    expect(card).toContain('subscribeRuntimeMetrics')
    expect(card).toContain('POINTS = 300')
    expect(card).not.toContain('setInterval')
    expect(card).toContain('<RuntimeProcessList t={t} />')
    expect(card).not.toContain('processes={')
    expect(list).toContain('subscribeRuntimeProcesses')
    expect(list).not.toContain('processes: readonly RuntimeProcess[]')
    expect(list).not.toContain('setInterval')
    expect(list).toContain('streamError')
    // 错误提示并存：info 错误与指标错误各自一个 alert。
    expect(card).toContain('infoError')
    expect(card).toContain('subscribeRuntimeMetrics({')
    expect(list).toContain('onProcesses')
  })

  it('日志面板跟随筛选重建 SSE，快照替换、增量按 seq 去重截断，断流只提示一次并可恢复', () => {
    const panel = read('components/RuntimeLogPanel.tsx')
    expect(panel).toContain('subscribeRuntimeLogs(')
    expect(panel).not.toContain('fetchRuntimeLogs')
    expect(panel).not.toContain('REFRESH_OPTIONS')
    expect(panel).not.toContain('refreshSeconds')
    expect(panel).not.toContain('setInterval')
    // 筛选/条数变化重建 SSE；加载态与断流分开。
    expect(panel).toContain('}, [limit, level, query, hasQuery, t, retryTick, autoRefresh])')
    expect(panel).toContain('stream.close()')
    expect(panel).toContain('setEntries(snapshot.entries)')
    expect(panel).toContain('setLogDirectory(snapshot.logDirectory)')
    expect(panel).toContain('previous.some(item => item.seq === entry.seq)')
    expect(panel).toContain('[entry, ...previous].slice(0, limit)')
    expect(panel).toContain('errorNotifiedRef')
    expect(panel).toContain('onOpen: () => { errorNotifiedRef.current = false; setStreamError(undefined); setLoading(true) }')
    expect(panel).toContain('onSnapshot: (snapshot) => {')
    expect(panel).toContain('onError: notifyError')
  })
})
