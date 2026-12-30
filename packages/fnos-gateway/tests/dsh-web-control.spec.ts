import { createServer, request as httpRequest, type Server } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createGateway } from '../src/server/gateway-server.ts'
import { createGatewayWebConfigControl, type DshWebConfigRuntime } from '../src/server/web-config-control.ts'
import { dshWebFilePaths, readDshWebConfigFile, writeDshWebEnvFile } from '../src/config/dsh-web-files.ts'
import { buildDshWebArgs } from '../src/config/dsh-web-args.ts'
import type { WebProcessOptions, WebProcessSnapshot } from '../src/server/web-process.ts'

const CONTROL_TOKEN = 'test-control-token'
const PLATFORM_ADMIN = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
}
const PLATFORM_ADMIN_INTERNAL = { ...PLATFORM_ADMIN, 'x-fnos-control-token': CONTROL_TOKEN }
const PLATFORM_USER = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1001',
  'x-trim-username': 'alice',
  'x-trim-isadmin': 'false',
}

/**
 * FNOS-069：菜单保存 Web 参数的网关控制逻辑——
 * 校验 → 原子写 dsh-web.json → 切换上游并重启 DSH Web；失败恢复旧配置与旧上游。
 *
 * 用假的 WebProcessController 模拟启动成功/失败，用假的 availableHosts 固定网卡集合。
 */

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')
  return address.port
}

interface FakeWebProcess {
  options: WebProcessOptions
  readonly calls: WebProcessOptions[]
  readonly reconfigure: (next: WebProcessOptions) => Promise<WebProcessSnapshot>
  readonly snapshot: () => Promise<WebProcessSnapshot>
  readonly restart: () => Promise<WebProcessSnapshot>
  readonly start: () => Promise<WebProcessSnapshot>
  readonly stop: () => Promise<void>
  readonly getLaunchToken: () => string | undefined
}

function fakeWebProcess(initial: WebProcessOptions, decide: (next: WebProcessOptions) => WebProcessSnapshot): FakeWebProcess {
  let current = initial
  let last: WebProcessSnapshot = { state: 'running', pid: 123 }
  const fake: FakeWebProcess = {
    get options() { return current },
    calls: [],
    reconfigure: async (next) => {
      fake.calls.push(next)
      const result = decide(next)
      if (result.state === 'error') {
        current = initial
        last = { state: 'error', error: result.error }
        return { state: 'error', error: result.error }
      }
      current = next
      last = result
      return result
    },
    snapshot: async () => last,
    restart: async () => ({ state: 'running', pid: 123 }),
    start: async () => ({ state: 'running', pid: 123 }),
    stop: async () => undefined,
    getLaunchToken: () => 'token',
  }
  return fake
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function setup(decide: (next: WebProcessOptions) => WebProcessSnapshot = () => ({ state: 'running', pid: 456 })) {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-web-control-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  const paths = dshWebFilePaths(directory)
  await writeDshWebEnvFile(paths.envPath, {
    DSH_INTRANET_IPS: '192.168.1.10,10.0.0.5',
    DSH_WEB_HOST: '192.168.1.10',
    DSH_UPSTREAM_PORT: '45678',
    DSH_TRUSTED_HOSTS: '192.168.1.10',
  })
  const base: Omit<WebProcessOptions, 'args' | 'healthUrl'> = {
    command: '/usr/bin/dsh',
    args: [],
    cwd: directory,
    pidFile: join(directory, 'app.pid'),
    startingPidFile: join(directory, 'app.pid.starting'),
    lockFile: join(directory, 'app.pid.lock'),
    healthUrl: '',
  }
  const baseOptions = (resolved: { host: string, port: number }): Omit<WebProcessOptions, 'args' | 'healthUrl'> => ({
    ...base,
    env: { DSH_WEB_HOST: resolved.host, DSH_UPSTREAM_PORT: String(resolved.port) },
  })
  const initial: WebProcessOptions = {
    ...baseOptions({ host: '192.168.1.10', port: 45678 }),
    args: buildDshWebArgs({ host: '192.168.1.10', port: 45678, trustedHosts: ['192.168.1.10'] }),
    healthUrl: 'http://192.168.1.10:45678/',
  }
  const webProcess = fakeWebProcess(initial, decide)
  let upstream = { host: '192.168.1.10', port: 45678 }
  let webChanged = 0
  const runtime: DshWebConfigRuntime = {
    paths,
    processEnv: {},
    webProcess: webProcess as never,
    getUpstream: () => upstream,
    setUpstream: target => { upstream = target },
    onWebChanged: () => { webChanged += 1 },
    buildProcessOptions: (resolved) => baseOptions(resolved),
    availableHosts: () => new Set(['192.168.1.10', '10.0.0.5', '127.0.0.1']),
  }
  const control = createGatewayWebConfigControl(runtime)
  return { directory, paths, control, webProcess, getUpstream: () => upstream, getWebChanged: () => webChanged }
}

describe('FNOS-069 网关控制逻辑：读取与保存', () => {
  it('无菜单配置时读取到环境变量默认与来源', async () => {
    const { control } = await setup()
    const snapshot = await control.read()
    expect(snapshot.resolved.host).toBe('192.168.1.10')
    expect(snapshot.resolved.port).toBe(45678)
    expect(snapshot.resolved.trustedHosts).toBe('192.168.1.10,10.0.0.5')
    expect(snapshot.resolved.sources).toEqual({ host: 'env', port: 'env', trustedHosts: 'env', publicUrl: 'default', tls: 'default' })
    expect(snapshot.editable).toBe(true)
    expect(snapshot.hasConfig).toBe(false)
  })

  it('保存合法输入：写 dsh-web.json、按新参数重构 Web 进程、上游切到 new host/port', async () => {
    const { control, paths, webProcess, getUpstream, getWebChanged } = await setup()
    const saved = await control.apply({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5:5666,nas.local' })
    expect(webProcess.calls).toHaveLength(1)
    expect(webProcess.calls[0]?.args).toEqual(['web', '--no-open', '--host', '10.0.0.5', '--port', '50001', '--trusted-host', '10.0.0.5:5666', '--trusted-host', 'nas.local'])
    expect(webProcess.calls[0]?.healthUrl).toBe('http://10.0.0.5:50001/')
    expect(getUpstream()).toEqual({ host: '10.0.0.5', port: 50001 })
    expect(getWebChanged()).toBeGreaterThan(0)
    const file = await readDshWebConfigFile(paths.configPath)
    expect(file.document).toEqual({ version: 1, webHost: '10.0.0.5', webPort: 50001, trustedHosts: '10.0.0.5:5666,nas.local', trustedHostsExplicit: true })
    const raw = JSON.parse(await readFile(paths.configPath, 'utf8')) as Record<string, unknown>
    expect(raw).toEqual({ version: 1, webHost: '10.0.0.5', webPort: 50001, trustedHosts: '10.0.0.5:5666,nas.local', trustedHostsExplicit: true })
    expect(saved.resolved.sources).toEqual({ host: 'config', port: 'config', trustedHosts: 'config', publicUrl: 'default', tls: 'default' })
    expect(saved.hasConfig).toBe(true)
  })

  it('清空字段（恢复默认）：删除菜单值并回退环境变量', async () => {
    const { control, paths, webProcess } = await setup()
    await control.apply({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: 'nas.local' })
    const restored = await control.apply({ webHost: '', webPort: '', trustedHosts: '' })
    expect(restored.resolved.host).toBe('192.168.1.10')
    expect(restored.resolved.port).toBe(45678)
    expect(restored.resolved.trustedHosts).toBe('192.168.1.10,10.0.0.5')
    expect(restored.resolved.sources).toEqual({ host: 'env', port: 'env', trustedHosts: 'env', publicUrl: 'default', tls: 'default' })
    expect(JSON.parse(await readFile(paths.configPath, 'utf8'))).toEqual({ version: 1 })
    expect(webProcess.calls.at(-1)?.args).toEqual(['web', '--no-open', '--host', '192.168.1.10', '--port', '45678', '--trusted-host', '192.168.1.10', '--trusted-host', '10.0.0.5'])
  })

  it('非法输入：400 + 字段错误，不写文件、不重启、不改上游', async () => {
    const { control, paths, webProcess, getUpstream } = await setup()
    await expect(control.apply({ webHost: '0.0.0.0', webPort: '70000', trustedHosts: 'http://bad' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid-dsh-web-config',
    })
    const error = await control.apply({ webHost: 'localhost', webPort: 'abc', trustedHosts: 'nas:05666' }).catch((cause: unknown) => cause) as { fields: Array<{ field: string }> }
    expect(error.fields.map(field => field.field)).toEqual(['webHost', 'webPort', 'trustedHosts'])
    await expect(readDshWebConfigFile(paths.configPath)).resolves.toMatchObject({ exists: false })
    expect(webProcess.calls).toHaveLength(0)
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45678 })
  })

  it('非本机网卡地址被拒绝', async () => {
    const { control, webProcess } = await setup()
    await expect(control.apply({ webHost: '203.0.113.7' })).rejects.toMatchObject({ status: 400 })
    expect(webProcess.calls).toHaveLength(0)
  })

  it('新参数启动失败：恢复旧配置、旧上游，并抛出 422 带原因', async () => {
    let fail = true
    const { control, paths, webProcess, getUpstream } = await setup((next) => {
      if (fail && next.args.includes('10.0.0.5')) return { state: 'error', error: 'DSH Web exited with code 1' }
      return { state: 'running', pid: 456 }
    })
    // 先保存一份旧菜单配置，确认失败后逐字恢复。
    fail = false
    await control.apply({ webHost: '192.168.1.10', webPort: '45679', trustedHosts: '192.168.1.10:45679' })
    fail = true
    const before = await readFile(paths.configPath, 'utf8')
    const error = await control.apply({ webHost: '10.0.0.5', webPort: '50002' }).catch((cause: unknown) => cause) as { status: number, code: string, message: string, snapshot?: { resolved: { host: string, port: number, trustedHosts: string } } }
    expect(error.status).toBe(422)
    expect(error.code).toBe('dsh-web-restart-failed')
    expect(error.message).toContain('DSH Web exited with code 1')
    expect(await readFile(paths.configPath, 'utf8')).toBe(before)
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45679 })
    expect(webProcess.options.args).toContain('45679')
    expect(webProcess.options.args).not.toContain('50002')
    expect(error.snapshot?.resolved.host).toBe('192.168.1.10')
    expect(error.snapshot?.resolved.port).toBe(45679)
  })

  it('首次保存失败且原来没有菜单文件：删除新文件回退 env', async () => {
    const { control, paths, getUpstream } = await setup(() => ({ state: 'error', error: 'boom' }))
    await expect(control.apply({ webHost: '10.0.0.5', webPort: '50003' })).rejects.toMatchObject({ status: 422 })
    await expect(readDshWebConfigFile(paths.configPath)).resolves.toMatchObject({ exists: false })
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45678 })
  })

  it('无托管 DSH Web（本地调试）时只持久化配置，不调用 reconfigure', async () => {
    const { control, paths } = await setup()
    const runtimeControl = createGatewayWebConfigControl({
      paths,
      processEnv: {},
      getUpstream: () => ({ host: '192.168.1.10', port: 45678 }),
      setUpstream: () => undefined,
      buildProcessOptions: () => { throw new Error('should not be called') },
      availableHosts: () => new Set(['192.168.1.10', '10.0.0.5']),
    })
    const saved = await runtimeControl.apply({ webHost: '10.0.0.5', webPort: '49999' })
    expect(saved.editable).toBe(false)
    expect(saved.resolved.host).toBe('10.0.0.5')
    void control
  })
})

describe('FNOS-069 网关控制路由与动态上游', () => {
  async function startGateway(options: { webConfig?: unknown, getUpstream?: () => { host: string, port: number } } = {}) {
    const directory = await mkdtemp(join(tmpdir(), 'fnos-web-control-http-'))
    cleanups.push(async () => rm(directory, { recursive: true, force: true }))
    const socketPath = join(directory, 'gateway.sock')
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: '/app/fn-deepseek-harness',
      upstreamHost: '127.0.0.1',
      upstreamPort: 1,
      internalToken: CONTROL_TOKEN,
      ...(options.getUpstream === undefined ? {} : { getUpstream: options.getUpstream }),
      ...(options.webConfig === undefined ? {} : { webConfig: options.webConfig as never }),
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())
    return { gateway, socketPath }
  }

  function request(socketPath: string, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<{ status: number, json: Record<string, unknown> }> {
    return new Promise((resolve, reject) => {
      const req = httpRequest({ socketPath, method, path, headers }, res => {
        const chunks: Buffer[] = []
        res.on('data', chunk => chunks.push(chunk as Buffer))
        res.on('end', () => {
          let json: Record<string, unknown> = {}
          try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> } catch {}
          resolve({ status: res.statusCode ?? 0, json })
        })
      })
      req.on('error', reject)
      if (body !== undefined) req.write(body)
      req.end()
    })
  }

  it('GET 读取配置要求平台登录身份；POST 要求平台管理员 + 本机内部令牌，伪造头 403，成功返回 restarted', async () => {
    const { control } = await setup()
    const { socketPath } = await startGateway({ webConfig: control })
    const anonymousRead = await request(socketPath, 'GET', '/__fnos-gateway/control/web/config')
    expect(anonymousRead.status).toBe(403)
    expect(anonymousRead.json).toEqual({ error: 'same-origin-required' })
    const forgedRead = await request(socketPath, 'GET', '/__fnos-gateway/control/web/config', { 'x-requested-with': 'fetch', 'x-trim-isadmin': 'true' })
    expect(forgedRead.status).toBe(403)
    expect(forgedRead.json).toEqual({ error: 'platform-session-required' })
    const read = await request(socketPath, 'GET', '/__fnos-gateway/control/web/config', PLATFORM_USER)
    expect(read.status).toBe(200)
    expect((read.json.resolved as { host: string }).host).toBe('192.168.1.10')

    const forbidden = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', { 'content-type': 'application/json' }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(forbidden.status).toBe(403)
    const fakeAdmin = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', { 'content-type': 'application/json', 'x-trim-isadmin': 'false', 'x-requested-with': 'fetch' }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(fakeAdmin.status).toBe(403)
    const forgedAdmin = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', { 'content-type': 'application/json', 'x-trim-isadmin': 'true', 'x-requested-with': 'fetch' }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(forgedAdmin.status).toBe(403)
    const normalUser = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', { 'content-type': 'application/json', ...PLATFORM_USER, 'x-fnos-control-token': CONTROL_TOKEN }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(normalUser.status).toBe(403)
    expect(normalUser.json).toEqual({ error: 'administrator-required' })
    const browserAdmin = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', { 'content-type': 'application/json', ...PLATFORM_ADMIN }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(browserAdmin.status).toBe(403)
    expect(browserAdmin.json).toEqual({ error: 'administrator-required' })

    const admin = { ...PLATFORM_ADMIN_INTERNAL, 'content-type': 'application/json' }
    const invalid = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', admin, JSON.stringify({ webHost: '0.0.0.0' }))
    expect(invalid.status).toBe(400)
    expect(invalid.json.error).toBe('invalid-dsh-web-config')
    expect(Array.isArray(invalid.json.fields)).toBe(true)

    const badJson = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', admin, '{bad')
    expect(badJson.status).toBe(400)

    const saved = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', admin, JSON.stringify({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5' }))
    expect(saved.status).toBe(200)
    expect(saved.json.restarted).toBe(true)
    expect((saved.json.resolved as { host: string, port: number }).host).toBe('10.0.0.5')
    expect((saved.json.resolved as { port: number }).port).toBe(50001)
  })

  it('本机插件内部令牌作为 DSH 实例所有者可读写配置；带普通用户身份或浏览器管理员无令牌仍拒绝', async () => {
    const { control } = await setup()
    const { socketPath } = await startGateway({ webConfig: control })
    const owner = { 'x-requested-with': 'fetch', 'x-fnos-control-token': CONTROL_TOKEN }
    const read = await request(socketPath, 'GET', '/__fnos-gateway/control/web/config', owner)
    expect(read.status).toBe(200)
    expect((read.json.resolved as { host: string }).host).toBe('192.168.1.10')
    const saved = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', {
      ...owner,
      'content-type': 'application/json',
    }, JSON.stringify({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5' }))
    expect(saved.status).toBe(200)
    expect(saved.json.restarted).toBe(true)
    expect((saved.json.resolved as { host: string }).host).toBe('10.0.0.5')

    const normalWithToken = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', {
      ...PLATFORM_USER,
      'x-fnos-control-token': CONTROL_TOKEN,
      'content-type': 'application/json',
    }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(normalWithToken.status).toBe(403)
    expect(normalWithToken.json).toEqual({ error: 'administrator-required' })
    const browserAdmin = await request(socketPath, 'POST', '/__fnos-gateway/control/web/config', {
      'content-type': 'application/json',
      ...PLATFORM_ADMIN,
    }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(browserAdmin.status).toBe(403)
    expect(browserAdmin.json).toEqual({ error: 'administrator-required' })
  })

  it('动态上游：getUpstream 变化后新请求打到新上游，旧上游不再收到请求', async () => {
    const seenA: string[] = []
    const seenB: string[] = []
    const upstreamA = createServer((req, res) => { seenA.push(req.url ?? ''); res.writeHead(200, { 'content-type': 'text/plain' }); res.end('A') })
    const upstreamB = createServer((req, res) => { seenB.push(req.url ?? ''); res.writeHead(200, { 'content-type': 'text/plain' }); res.end('B') })
    const portA = await listen(upstreamA)
    const portB = await listen(upstreamB)
    cleanups.push(async () => new Promise<void>(resolve => upstreamA.close(() => resolve())))
    cleanups.push(async () => new Promise<void>(resolve => upstreamB.close(() => resolve())))
    let upstream = { host: '127.0.0.1', port: portA }
    const { socketPath } = await startGateway({ getUpstream: () => upstream })

    const sendHome = (): Promise<{ status: number, body: string }> => new Promise((resolve, reject) => {
      const req = httpRequest({ socketPath, path: '/app/fn-deepseek-harness/', method: 'GET' }, res => {
        const chunks: Buffer[] = []
        res.on('data', chunk => chunks.push(chunk as Buffer))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
      })
      req.on('error', reject)
      req.end()
    })
    expect(await sendHome()).toEqual({ status: 200, body: 'A' })
    upstream = { host: '127.0.0.1', port: portB }
    expect(await sendHome()).toEqual({ status: 200, body: 'B' })
    // 代理请求日志会异步向后台上报一条 task-log，过滤掉它再断言转发次数。
    const forwarded = (paths: string[]): string[] => paths.filter(path => !path.startsWith('/plugins/dsh-fnos/runtime/task-log'))
    expect(forwarded(seenA)).toHaveLength(1)
    expect(forwarded(seenB)).toHaveLength(1)
  })

  it('没有 webConfig 时控制配置路径返回 404；非 GET/POST 返回 405', async () => {
    const { control } = await setup()
    const without = await startGateway()
    const missing = await request(without.socketPath, 'GET', '/__fnos-gateway/control/web/config')
    expect(missing.status).toBe(404)
    const withControl = await startGateway({ webConfig: control })
    const wrongMethod = await request(withControl.socketPath, 'DELETE', '/__fnos-gateway/control/web/config')
    expect(wrongMethod.status).toBe(405)
  })
})
