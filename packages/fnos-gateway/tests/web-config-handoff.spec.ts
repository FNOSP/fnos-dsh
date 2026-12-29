import { once } from 'node:events'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createGateway } from '../src/server/gateway-server.ts'
import { createGatewayWebConfigControl, type DshWebConfigRuntime } from '../src/server/web-config-control.ts'
import { dshWebFilePaths, writeDshWebEnvFile } from '../src/config/dsh-web-files.ts'
import { WebProcessController, type WebProcessOptions } from '../src/server/web-process.ts'

/**
 * FNOS-076-10 真实进程回归：非网关直连页面的保存由旧 DSH Web 宿主经 Unix socket
 * 发往网关，而网关 `reconfigure` 会先 SIGTERM 这个旧宿主。
 *
 * - 旧的同步保存：宿主自己等待网关结果 → 网关停掉它 → 页面请求断流（反代表现为 404）；
 * - 新的异步保存：宿主先回 202 + operationId，网关后台执行并记录结果；旧宿主被杀后
 *   新实例接管，按同一 id 仍能查到成功结果。
 */
const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const GATEWAY_PREFIX = '/app/fn-deepseek-harness'
const CONFIG_PATH = `${GATEWAY_PREFIX}/__fnos-gateway/control/web/config`
const CONTROL_TOKEN = 'test-control-token'
const ADMIN_HEADERS = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
  'x-fnos-control-token': CONTROL_TOKEN,
}

/** 一次预留多个互不相同的空闲端口（全部先监听再关闭，避免临时端口被复用）。 */
async function freePorts(count: number): Promise<number[]> {
  const probes: Array<ReturnType<typeof createNetServer>> = []
  const ports: number[] = []
  for (let index = 0; index < count; index += 1) {
    const probe = createNetServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const address = probe.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    probes.push(probe)
    ports.push(address.port)
  }
  for (const probe of probes) await new Promise<void>(resolve => probe.close(() => resolve()))
  return ports
}

async function healthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/`, { signal: AbortSignal.timeout(300) })
    return response.ok
  } catch {
    return false
  }
}

/** 假 DSH Web：既是监听健康检查的上游，也扮演「旧宿主」把保存请求发给网关。 */
const FAKE_DSH = `
const http = require('node:http')
const port = Number(process.argv[process.argv.indexOf('--port') + 1])
const host = process.argv[process.argv.indexOf('--host') + 1] || '127.0.0.1'
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://fake.invalid')
  if (url.pathname !== '/trigger') { res.writeHead(200); res.end('ok'); return }
  const target = url.searchParams.get('port')
  const mode = url.searchParams.get('mode')
  const operationId = url.searchParams.get('id')
  const body = JSON.stringify({ webHost: '127.0.0.1', webPort: target, trustedHosts: '127.0.0.1' })
  if (mode === 'async') {
    // 与宿主路由一致：先回 202，再由响应发出后的计时器异步触发网关保存。
    res.writeHead(202, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ accepted: true, operationId }))
    setTimeout(() => {
      const asyncReq = http.request({ socketPath: process.env.GATEWAY_SOCKET, path: process.env.GATEWAY_PREFIX + '/__fnos-gateway/control/web/config/async?operation=' + operationId, method: 'POST', headers: { 'x-requested-with': 'fetch', 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true', 'x-fnos-control-token': process.env.FNOS_GATEWAY_INTERNAL_TOKEN, 'content-type': 'application/json' } }, response => { response.resume() })
      asyncReq.on('error', () => {})
      asyncReq.end(body)
    }, 120)
    return
  }
  // 旧的同步保存：宿主等待网关响应，网关重启会先停掉这个进程。
  const syncReq = http.request({ socketPath: process.env.GATEWAY_SOCKET, path: process.env.GATEWAY_PREFIX + '/__fnos-gateway/control/web/config', method: 'POST', headers: { 'x-requested-with': 'fetch', 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true', 'x-fnos-control-token': process.env.FNOS_GATEWAY_INTERNAL_TOKEN, 'content-type': 'application/json' } }, response => {
    const chunks = []
    response.on('data', chunk => chunks.push(chunk))
    response.on('end', () => { try { res.writeHead(response.statusCode || 500, { 'content-type': 'application/json' }); res.end(Buffer.concat(chunks)) } catch {} })
  })
  syncReq.on('error', error => { try { res.writeHead(502); res.end(String(error)) } catch {} })
  syncReq.end(body)
})
server.listen(port, host)
setInterval(() => {}, 1000)
`

async function setupProcesses() {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-web-config-handoff-'))
  const socketPath = join(directory, 'gateway.sock')
  const pidFile = join(directory, 'web.pid')
  const paths = dshWebFilePaths(directory)
  const [portA, portB, portC] = await freePorts(3)
  if (portA === undefined || portB === undefined || portC === undefined) throw new Error('no ports')
  await writeDshWebEnvFile(paths.envPath, {
    DSH_WEB_HOST: '127.0.0.1',
    DSH_UPSTREAM_PORT: String(portA),
    DSH_TRUSTED_HOSTS: '127.0.0.1',
    DSH_INTRANET_IPS: '127.0.0.1',
  })
  const script = join(directory, 'fake-dsh.cjs')
  const launcher = join(directory, 'fake-dsh')
  await writeFile(script, FAKE_DSH)
  await writeFile(launcher, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`)
  await chmod(launcher, 0o755)

  const base: Omit<WebProcessOptions, 'args' | 'healthUrl'> = {
    command: launcher,
    cwd: directory,
    env: { ...process.env, GATEWAY_SOCKET: socketPath, GATEWAY_PREFIX, FNOS_GATEWAY_INTERNAL_TOKEN: CONTROL_TOKEN },
    pidFile,
    startingPidFile: `${pidFile}.starting`,
    lockFile: `${pidFile}.lock`,
    launchTokenFile: `${pidFile}.token`,
    healthTimeoutMs: 6_000,
    terminationTimeoutMs: 400,
  }
  const webProcess = new WebProcessController({
    ...base,
    args: ['web', '--no-open', '--host', '127.0.0.1', '--port', String(portA)],
    healthUrl: `http://127.0.0.1:${String(portA)}/`,
  })
  let upstream = { host: '127.0.0.1', port: portA }
  let resetCount = 0
  const runtime: DshWebConfigRuntime = {
    paths,
    webProcess,
    getUpstream: () => upstream,
    setUpstream: target => { upstream = target },
    onWebChanged: () => { resetCount += 1 },
    buildProcessOptions: () => base,
    availableHosts: () => new Set(['127.0.0.1']),
  }
  const webConfig = createGatewayWebConfigControl(runtime)
  const started = await webProcess.start()
  expect(started.state).toBe('running')
  const gateway = createGateway({
    socketPath,
    gatewayPrefix: GATEWAY_PREFIX,
    upstreamHost: '127.0.0.1',
    upstreamPort: portA,
    internalToken: CONTROL_TOKEN,
    webProcess,
    webConfig,
  })
  await once(gateway.server, 'listening')
  cleanups.push(async () => {
    await gateway.close()
    await webProcess.stop()
    await rm(directory, { recursive: true, force: true })
  })
  return { gateway, webProcess, socketPath, portA, portB, portC, getUpstream: () => upstream, getResetCount: () => resetCount }
}

function gatewayRequest(socketPath: string, method: string, path: string): Promise<{ status: number, json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      socketPath,
      path,
      method,
      headers: ADMIN_HEADERS,
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => {
        let json: Record<string, unknown> = {}
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> } catch {}
        resolve({ status: res.statusCode ?? 0, json })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

async function waitHealthy(port: number): Promise<void> {
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline) {
    if (await healthy(port)) return
    await new Promise(resolve => setTimeout(resolve, 60))
  }
  throw new Error(`fake DSH on port ${String(port)} did not become healthy`)
}

describe('FNOS-076-10 真实进程：旧宿主同步等待会断流，异步保存由新实例确认成功', () => {
  it('旧同步保存的宿主请求随网关重启断开；先 202 再后台保存的请求由新实例查到成功结果', async () => {
    const { portA, portB, portC, socketPath, getUpstream, getResetCount } = await setupProcesses()

    // 1. 复现旧行为：旧宿主（portA 上的假 DSH）同步等待网关保存，网关重启先杀掉它。
    const syncOutcome = await fetch(`http://127.0.0.1:${String(portA)}/trigger?mode=sync&port=${String(portB)}`).then(
      async response => ({ kind: 'response' as const, status: response.status }),
      () => ({ kind: 'error' as const }),
    )
    // 页面请求断流（浏览器/反代即表现为 404 或连接错误），但网关实际已经完成重启。
    expect(syncOutcome).toEqual({ kind: 'error' })
    await waitHealthy(portB)
    expect(await healthy(portA)).toBe(false)
    await expect.poll(() => getUpstream(), { timeout: 3_000 }).toEqual({ host: '127.0.0.1', port: portB })
    // 等第一次同步 apply 完整结束（重配置完成）再开始第二个保存，排除旧接口的交叉竞争。
    await expect.poll(async () => {
      const config = await gatewayRequest(socketPath, 'GET', CONFIG_PATH)
      return (config.json.web as { state?: string } | undefined)?.state
    }, { timeout: 5_000 }).toBe('running')
    const resetsBeforeAsync = getResetCount()

    // 2. 新行为：portB 上的旧宿主先回 202 + operationId，再触发网关异步保存切到 portC。
    const operationId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const accepted = await fetch(`http://127.0.0.1:${String(portB)}/trigger?mode=async&port=${String(portC)}&id=${operationId}`)
    expect(accepted.status).toBe(202)
    expect(await accepted.json()).toEqual({ accepted: true, operationId })

    // 旧宿主被重启替换（portB 不再健康），新实例在 portC 健康。
    await waitHealthy(portC)
    await expect.poll(() => healthy(portB), { timeout: 3_000 }).toBe(false)
    await expect.poll(() => getUpstream(), { timeout: 3_000 }).toEqual({ host: '127.0.0.1', port: portC })
    expect(getResetCount()).toBeGreaterThan(resetsBeforeAsync)

    // 新实例启动后，页面经新宿主按同一 operationId 仍能查到成功结果与最终快照。
    await expect.poll(async () => {
      const reply = await gatewayRequest(socketPath, 'GET', `${CONFIG_PATH}/operation?id=${operationId}`)
      return reply.json.state
    }, { timeout: 5_000 }).toBe('succeeded')
    const done = await gatewayRequest(socketPath, 'GET', `${CONFIG_PATH}/operation?id=${operationId}`)
    expect(done.status).toBe(200)
    expect(done.json).toMatchObject({
      operationId,
      state: 'succeeded',
      status: 200,
      snapshot: { restarted: true, web: expect.objectContaining({ state: 'running' }) },
    })
    expect((done.json.snapshot as { resolved: { port: number } }).resolved.port).toBe(portC)
  }, 30_000)
})
