import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, request as httpRequest, type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { createParser } from 'eventsource-parser'

const repair = vi.hoisted(() => ({
  sink: undefined as ((line: string) => void) | undefined,
  resolve: vi.fn((): unknown => ({})),
  run: vi.fn(async (_environment: unknown) => ({ ok: true, steps: [] as unknown[] })),
}))

vi.mock('../../src/host/dependency-repair.ts', () => ({
  diagnoseDependencyRepair: vi.fn(async () => ({ available: false, reason: 'not-used', entries: [] })),
  resolveRepairEnvironment: vi.fn(() => ({ profileDirectory: '/tmp/profile', manifestPath: '/tmp/profile/package.json', bundledDirectory: '/tmp/bundled' })),
  runDependencyRepair: repair.run,
  setRepairHostLogger: vi.fn(),
  setRepairLogSink: (sink: ((line: string) => void) | undefined) => {
    repair.sink = sink
    return () => { if (repair.sink === sink) repair.sink = undefined }
  },
}))

import { registerDependencyRepairRoutes } from '../../src/host/dependency-repair-routes.ts'
import { FNOS_DEPENDENCY_REPAIR_RUN_ROUTE } from '../../src/contracts/dependency-repair-contract.ts'

interface TestRoute {
  kind: string
  path: string
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

const servers: Server[] = []
const requests: ClientRequest[] = []

function routesOf(): Map<string, TestRoute> {
  const routes = new Map<string, TestRoute>()
  const ctx = {
    effect: (factory: () => unknown) => { factory() },
    get: () => undefined,
    webServer: {
      register: (route: TestRoute) => { routes.set(route.path, route); return () => undefined },
    },
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  }
  registerDependencyRepairRoutes(ctx as never)
  return routes
}

async function listen(routes: Map<string, TestRoute>): Promise<number> {
  const server = createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?', 1)[0] ?? '/'
    const route = routes.get(pathname)
    if (route === undefined) { res.statusCode = 404; res.end(); return }
    void Promise.resolve(route.handler(req, res)).catch((error: unknown) => {
      console.error('repair route test handler error', error)
      if (!res.headersSent) { res.statusCode = 500; res.end() } else if (!res.writableEnded) res.end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  servers.push(server)
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')
  return address.port
}

beforeEach(() => {
  repair.sink = undefined
  repair.run.mockReset()
  repair.run.mockResolvedValue({ ok: true, steps: [{ id: 's1', status: 'ok' }] })
})

afterEach(async () => {
  for (const req of requests.splice(0)) req.destroy()
  for (const server of servers.splice(0)) {
    server.closeAllConnections?.()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

async function runRoute(port: number): Promise<{ status: number | undefined, headers: Record<string, string | string[] | undefined>, events: Array<{ event?: string, data: string }>, body: string }> {
  return await new Promise((resolve, reject) => {
    const events: Array<{ event?: string, data: string }> = []
    let raw = ''
    const req = httpRequest({
      host: '127.0.0.1', port, path: FNOS_DEPENDENCY_REPAIR_RUN_ROUTE, method: 'POST',
      headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', accept: 'text/event-stream' },
    }, (res) => {
      const parser = createParser({ onEvent: event => events.push({ ...(event.event === undefined ? {} : { event: event.event }), data: event.data }) })
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => { raw += chunk; parser.feed(chunk) })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, events, body: raw }))
    })
    req.on('error', reject)
    requests.push(req)
    req.end()
  })
}

describe('FNOS-074 依赖修复 SSE 路由', () => {
  it('log 逐行推送、result 收尾且响应头由 better-sse 生成', async () => {
    const routes = routesOf()
    const port = await listen(routes)
    repair.run.mockImplementation(async () => {
      repair.sink?.('第一行')
      repair.sink?.('第二行')
      return { ok: true, steps: [{ id: 's1', status: 'ok' }] }
    })
    const response = await runRoute(port)
    expect(response.status).toBe(200)
    expect(String(response.headers['content-type'])).toContain('text/event-stream')
    expect(String(response.headers['cache-control'])).toContain('no-transform')
    expect(response.headers['x-accel-buffering']).toBe('no')
    const logs = response.events.filter(e => e.event === 'log').map(e => JSON.parse(e.data) as { line: string })
    expect(logs.map(l => l.line)).toEqual(['第一行', '第二行'])
    const results = response.events.filter(e => e.event === 'result').map(e => JSON.parse(e.data) as { ok: boolean })
    expect(results).toEqual([{ ok: true, steps: [{ id: 's1', status: 'ok' }] }])
    expect(response.body).toContain('event:log')
    expect(response.body).toContain('event:result')
    expect(repair.sink).toBeUndefined()
  })

  it('执行异常时推 error 事件并收尾，不留下未处理 rejection', async () => {
    const routes = routesOf()
    const port = await listen(routes)
    repair.run.mockImplementation(async () => {
      repair.sink?.('开始')
      throw new Error('install failed')
    })
    const response = await runRoute(port)
    expect(response.status).toBe(200)
    expect(response.events.some(e => e.event === 'log')).toBe(true)
    const errors = response.events.filter(e => e.event === 'error').map(e => JSON.parse(e.data) as { message: string })
    expect(errors).toEqual([{ message: 'install failed' }])
    expect(response.events.some(e => e.event === 'result')).toBe(false)
    expect(repair.sink).toBeUndefined()
  })

  it('跨站 POST 被拒绝且不启动修复', async () => {
    const routes = routesOf()
    const port = await listen(routes)
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = httpRequest({
        host: '127.0.0.1', port, path: FNOS_DEPENDENCY_REPAIR_RUN_ROUTE, method: 'POST',
        headers: { host: `127.0.0.1:${port}`, origin: 'http://evil.example', 'content-type': 'application/json' },
      }, res => { res.resume(); resolve(res.statusCode) })
      req.on('error', reject)
      req.end()
    })
    expect(status).toBe(403)
    expect(repair.run).not.toHaveBeenCalled()
  })
})
