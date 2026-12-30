import { request as httpRequest } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGateway } from '../src/server/gateway-server.ts'
import { DshWebConfigError } from '../src/server/web-config-control.ts'
import { createGatewayWebConfigOperations, type GatewayWebConfigOperation } from '../src/server/web-config-operations.ts'

/**
 * FNOS-076-10 网关 Web 参数异步保存：
 * - 仅管理员可用的异步接口先 202，后台 apply 完成后再由状态查询返回结果；
 * - 校验/写盘/重启失败原样记录状态、错误码、字段与回滚快照；
 * - 同步保存接口与管理员校验不变。
 */
const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const ASYNC_PATH = '/__fnos-gateway/control/web/config/async'
const OPERATION_PATH = '/__fnos-gateway/control/web/config/operation'
const CONTROL_TOKEN = 'test-control-token'
const ADMIN = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
  'x-fnos-control-token': CONTROL_TOKEN,
}
const ADMIN_SESSION = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
}
const normalUser = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1001',
  'x-trim-username': 'alice',
  'x-trim-isadmin': 'false',
  'x-fnos-control-token': CONTROL_TOKEN,
}

interface Reply {
  readonly status: number
  readonly json: Record<string, unknown>
}

function call(socketPath: string, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ socketPath, method, path, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json: Record<string, unknown> = {}
        try { json = text === '' ? {} : JSON.parse(text) as Record<string, unknown> } catch {}
        resolve({ status: res.statusCode ?? 0, json })
      })
      res.on('error', reject)
    })
    req.on('error', reject)
    if (body !== undefined) req.write(body)
    req.end()
  })
}

async function startGateway(apply: (input: unknown) => Promise<Record<string, unknown>>) {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-web-config-async-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  const socketPath = join(directory, 'gateway.sock')
  const read = vi.fn(async () => ({ resolved: { host: '192.168.1.10', port: 45678 }, editable: true }))
  const gateway = createGateway({
    socketPath,
    gatewayPrefix: '/app/fn-deepseek-harness',
    upstreamHost: '127.0.0.1',
    upstreamPort: 1,
    internalToken: CONTROL_TOKEN,
    webConfig: { read, apply } as never,
  })
  await once(gateway.server, 'listening')
  cleanups.push(async () => gateway.close())
  return { socketPath, read, apply }
}

function snapshot(host = '10.0.0.5') {
  return { resolved: { host, port: 50001 }, editable: true }
}

describe('FNOS-076-10 网关异步保存与状态查询', () => {
  it('异步 POST 与状态查询都要求可信平台管理员会话 + 本机内部令牌；伪造头、普通用户与浏览器直连均 403，方法不符 405', async () => {
    const apply = vi.fn(async () => snapshot())
    const { socketPath } = await startGateway(apply)
    const body = JSON.stringify({ webHost: '10.0.0.5' })
    const rejected = [
      // 缺少同源标记
      [{}, 'same-origin-required'],
      // 只有 x-requested-with：没有任何平台身份
      [{ 'x-requested-with': 'fetch' }, 'platform-session-required'],
      // 只有 isadmin=false 的头：不是完整平台身份
      [{ 'x-requested-with': 'fetch', 'x-trim-isadmin': 'false' }, 'platform-session-required'],
      // 伪造的 x-trim-isadmin 单独出现：不是身份
      [{ 'x-requested-with': 'fetch', 'x-trim-isadmin': 'true' }, 'platform-session-required'],
      // 普通用户（管理员令牌也无效）
      [normalUser, 'administrator-required'],
      // 完整的伪造平台管理员头，但没有本机内部令牌：浏览器直连控制端点无效
      [ADMIN_SESSION, 'administrator-required'],
      // 平台管理员头 + 错误令牌
      [{ ...ADMIN_SESSION, 'x-fnos-control-token': 'wrong-token' }, 'administrator-required'],
    ] as const
    for (const [headers, error] of rejected) {
      const refused = await call(socketPath, 'POST', ASYNC_PATH, { ...headers, 'content-type': 'application/json' }, body)
      expect(refused.status).toBe(403)
      expect(refused.json).toEqual({ error })
    }
    expect(apply).not.toHaveBeenCalled()
    const refusedQuery = await call(socketPath, 'GET', `${OPERATION_PATH}?id=11111111-1111-4111-8111-111111111111`)
    expect(refusedQuery.status).toBe(403)
    expect(refusedQuery.json).toEqual({ error: 'same-origin-required' })
    const browserAdminQuery = await call(socketPath, 'GET', `${OPERATION_PATH}?id=11111111-1111-4111-8111-111111111111`, ADMIN_SESSION)
    expect(browserAdminQuery.status).toBe(403)
    expect(browserAdminQuery.json).toEqual({ error: 'administrator-required' })
    const wrongMethod = await call(socketPath, 'GET', ASYNC_PATH, ADMIN)
    expect(wrongMethod.status).toBe(405)
    const wrongOperationMethod = await call(socketPath, 'POST', OPERATION_PATH, ADMIN)
    expect(wrongOperationMethod.status).toBe(405)
  })

  it('本机插件仅凭内部令牌与同源标记走 DSH 实例所有者通道；带普通用户平台身份仍被拒绝', async () => {
    const apply = vi.fn(async () => snapshot())
    const { socketPath } = await startGateway(apply)
    const owner = { 'x-requested-with': 'fetch', 'x-fnos-control-token': CONTROL_TOKEN }
    const accepted = await call(socketPath, 'POST', ASYNC_PATH, { ...owner, 'content-type': 'application/json' }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(accepted.status).toBe(202)
    const operationId = accepted.json.operationId
    expect(typeof operationId).toBe('string')
    const operation = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${String(operationId)}`, owner)
    expect(operation.status).toBe(200)
    expect(operation.json.operationId).toBe(operationId)
    const normalWithToken = await call(socketPath, 'POST', ASYNC_PATH, {
      ...owner,
      'x-trim-userid': '1001',
      'x-trim-username': 'alice',
      'x-trim-isadmin': 'false',
      'content-type': 'application/json',
    }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(normalWithToken.status).toBe(403)
    expect(normalWithToken.json).toEqual({ error: 'administrator-required' })
  })

  it('合法请求先返回 202，apply 完成前查询为 pending，成功后返回最终快照与 restarted', async () => {
    let finish: ((value: Record<string, unknown>) => void) | undefined
    let started: (() => void) | undefined
    const applyStarted = new Promise<void>(resolve => { started = resolve })
    const apply = vi.fn(async () => {
      started?.()
      return await new Promise<Record<string, unknown>>(resolve => { finish = resolve })
    })
    const { socketPath } = await startGateway(apply)
    const accepted = await call(socketPath, 'POST', ASYNC_PATH, { ...ADMIN, 'content-type': 'application/json' }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(accepted.status).toBe(202)
    expect(accepted.json.accepted).toBe(true)
    const operationId = accepted.json.operationId
    expect(typeof operationId).toBe('string')
    await applyStarted
    const pending = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${String(operationId)}`, ADMIN)
    expect(pending.status).toBe(200)
    expect(pending.json).toMatchObject({ operationId, state: 'pending', status: 202 })
    expect(pending.json.snapshot).toBeUndefined()

    finish?.(snapshot('10.0.0.9'))
    await vi.waitFor(async () => {
      const done = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${String(operationId)}`, ADMIN)
      expect(done.json.state).toBe('succeeded')
    })
    const done = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${String(operationId)}`, ADMIN)
    expect(done.status).toBe(200)
    expect(done.json).toMatchObject({
      operationId,
      state: 'succeeded',
      status: 200,
      snapshot: { ...snapshot('10.0.0.9'), restarted: true },
    })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledWith({ webHost: '10.0.0.5' })
  })

  it('后台校验 400 与重启 422 都记录为 failed，保留错误码、字段、消息与回滚快照', async () => {
    const apply = vi.fn(async (input: unknown) => {
      const body = input as { mode?: string }
      if (body.mode === 'invalid') {
        throw new DshWebConfigError(400, 'invalid-dsh-web-config', 'Web 参数校验失败', [
          { field: 'webPort', code: 'invalid-port', message: '监听端口必须是 1-65535 的整数' },
        ], snapshot('192.168.1.10'))
      }
      if (body.mode === 'restart') {
        throw new DshWebConfigError(422, 'dsh-web-restart-failed', '保存未生效：新参数无法启动 DSH Web（boom）；已恢复原配置与旧进程', [], snapshot('192.168.1.10'))
      }
      throw new Error('disk full')
    })
    const { socketPath } = await startGateway(apply)
    const run = async (payload: unknown) => {
      const accepted = await call(socketPath, 'POST', ASYNC_PATH, { ...ADMIN, 'content-type': 'application/json' }, JSON.stringify(payload))
      expect(accepted.status).toBe(202)
      const id = String(accepted.json.operationId)
      let record: Record<string, unknown> = {}
      await vi.waitFor(async () => {
        const reply = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${id}`, ADMIN)
        record = reply.json
        expect(record.state).toBe('failed')
      })
      return record
    }

    const invalid = await run({ mode: 'invalid' })
    expect(invalid).toMatchObject({
      state: 'failed',
      status: 400,
      error: 'invalid-dsh-web-config',
      message: 'Web 参数校验失败',
      fields: [{ field: 'webPort', code: 'invalid-port' }],
      snapshot: snapshot('192.168.1.10'),
    })
    const restart = await run({ mode: 'restart' })
    expect(restart).toMatchObject({
      state: 'failed',
      status: 422,
      error: 'dsh-web-restart-failed',
      message: expect.stringContaining('boom'),
      fields: [],
      snapshot: snapshot('192.168.1.10'),
    })
    const unexpected = await run({ mode: 'write' })
    expect(unexpected).toMatchObject({ state: 'failed', status: 500, error: 'web-config-save-failed', message: 'disk full', fields: [] })
  })

  it('非法 JSON 400、超大请求体 413 同步返回且不登记操作；未知/非法/冲突 operation id 明确拒绝', async () => {
    const apply = vi.fn(async () => snapshot())
    const { socketPath } = await startGateway(apply)
    const badJson = await call(socketPath, 'POST', ASYNC_PATH, { ...ADMIN, 'content-type': 'application/json' }, '{bad')
    expect(badJson.status).toBe(400)
    expect(badJson.json.error).toBe('invalid-json')
    const tooLarge = await call(socketPath, 'POST', ASYNC_PATH, { ...ADMIN, 'content-type': 'application/json' }, JSON.stringify({ padding: 'x'.repeat(513 * 1024) }))
    expect(tooLarge.status).toBe(413)
    expect(tooLarge.json.error).toBe('payload-too-large')
    expect(apply).not.toHaveBeenCalled()

    const unknown = await call(socketPath, 'GET', `${OPERATION_PATH}?id=11111111-1111-4111-8111-111111111111`, ADMIN)
    expect(unknown.status).toBe(404)
    expect(unknown.json.error).toBe('web-config-operation-not-found')
    const malformed = await call(socketPath, 'GET', `${OPERATION_PATH}?id=../../etc`, ADMIN)
    expect(malformed.status).toBe(400)
    const badSuppliedId = await call(socketPath, 'POST', `${ASYNC_PATH}?operation=not-a-uuid`, { ...ADMIN, 'content-type': 'application/json' }, '{}')
    expect(badSuppliedId.status).toBe(400)
    expect(badSuppliedId.json.error).toBe('invalid-operation-id')

    const suppliedId = '22222222-2222-4222-8222-222222222222'
    const accepted = await call(socketPath, 'POST', `${ASYNC_PATH}?operation=${suppliedId}`, { ...ADMIN, 'content-type': 'application/json' }, '{}')
    expect(accepted.status).toBe(202)
    expect(accepted.json.operationId).toBe(suppliedId)
    const conflict = await call(socketPath, 'POST', `${ASYNC_PATH}?operation=${suppliedId}`, { ...ADMIN, 'content-type': 'application/json' }, '{}')
    expect(conflict.status).toBe(409)
    expect(conflict.json.error).toBe('operation-id-conflict')
    await vi.waitFor(async () => {
      const reply = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${suppliedId}`, ADMIN)
      expect(reply.json.state).toBe('succeeded')
    })
  })

  it('同步保存接口仍由 apply 直接返回 200/400/422，不受异步记录影响', async () => {
    const apply = vi.fn(async (input: unknown) => {
      if ((input as { webHost?: string }).webHost === 'bad') throw new DshWebConfigError(400, 'invalid-dsh-web-config', 'invalid', [], snapshot('192.168.1.10'))
      return snapshot()
    })
    const { socketPath } = await startGateway(apply)
    const syncPath = '/__fnos-gateway/control/web/config'
    const ok = await call(socketPath, 'POST', syncPath, { ...ADMIN, 'content-type': 'application/json' }, JSON.stringify({ webHost: '10.0.0.5' }))
    expect(ok.status).toBe(200)
    expect(ok.json.restarted).toBe(true)
    const invalid = await call(socketPath, 'POST', syncPath, { ...ADMIN, 'content-type': 'application/json' }, JSON.stringify({ webHost: 'bad' }))
    expect(invalid.status).toBe(400)
    expect(invalid.json.error).toBe('invalid-dsh-web-config')
  })

  it('并发异步保存串行执行：后一个在前一个完成后才调用 apply', async () => {
    const order: string[] = []
    let releaseFirst: (() => void) | undefined
    const apply = vi.fn(async (input: unknown) => {
      const host = (input as { webHost?: string }).webHost ?? ''
      order.push(`start:${host}`)
      if (host === '10.0.0.5') await new Promise<void>(resolve => { releaseFirst = resolve })
      order.push(`end:${host}`)
      return snapshot(host)
    })
    const { socketPath } = await startGateway(apply)
    const post = async (host: string) => {
      const reply = await call(socketPath, 'POST', ASYNC_PATH, { ...ADMIN, 'content-type': 'application/json' }, JSON.stringify({ webHost: host }))
      expect(reply.status).toBe(202)
      return String(reply.json.operationId)
    }
    const first = await post('10.0.0.5')
    const second = await post('10.0.0.9')
    await vi.waitFor(() => { expect(order).toContain('start:10.0.0.5') })
    const secondPending = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${second}`, ADMIN)
    expect(secondPending.json.state).toBe('pending')
    expect(order).toEqual(['start:10.0.0.5'])
    releaseFirst?.()
    await vi.waitFor(async () => {
      const done = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${second}`, ADMIN)
      expect(done.json.state).toBe('succeeded')
    })
    expect(order).toEqual(['start:10.0.0.5', 'end:10.0.0.5', 'start:10.0.0.9', 'end:10.0.0.9'])
    const firstDone = await call(socketPath, 'GET', `${OPERATION_PATH}?id=${first}`, ADMIN)
    expect(firstDone.json.state).toBe('succeeded')
  })

  it('操作表有界：超出上限时淘汰最早完成的记录，未知 id 不再可查', async () => {
    const apply = vi.fn(async () => snapshot())
    const operations = createGatewayWebConfigOperations({ read: async () => snapshot(), apply }, { maxOperations: 2 })
    const first = operations.begin()
    await operations.run(first.operationId, {})
    const second = operations.begin()
    await operations.run(second.operationId, {})
    const third = operations.begin()
    await operations.run(third.operationId, {})
    expect(operations.get(first.operationId)).toBeUndefined()
    expect(operations.get(second.operationId)?.state).toBe('succeeded')
    expect(operations.get(third.operationId)?.state).toBe('succeeded')
    // 返回的是副本，调用方修改不会污染存储。
    const copy = operations.get(second.operationId) as GatewayWebConfigOperation
    expect(copy.status).toBe(200)
  })

  it('并发 pending 超过上限时，刚完成的记录仍可查到结果，只淘汰更早完成的', async () => {
    const resolvers = new Map<string, (value: Record<string, unknown>) => void>()
    const operations = createGatewayWebConfigOperations({
      read: async () => snapshot(),
      apply: (input: unknown) => new Promise(resolve => {
        resolvers.set(String(input), value => { resolve(value as never) })
      }),
    } as never, { maxOperations: 1 })
    const first = operations.begin('11111111-1111-4111-8111-111111111111')
    const second = operations.begin('22222222-2222-4222-8222-222222222222')
    const firstRun = operations.run(first.operationId, 'a')
    const secondRun = operations.run(second.operationId, 'b')
    // 两个都未完成，不淘汰 pending；队列先启动第一个。
    expect(operations.get(first.operationId)?.state).toBe('pending')
    expect(operations.get(second.operationId)?.state).toBe('pending')
    await vi.waitFor(() => { expect(resolvers.has('a')).toBe(true) })
    expect(resolvers.has('b')).toBe(false)
    resolvers.get('a')?.(snapshot('10.0.0.1'))
    await firstRun
    expect(operations.get(first.operationId)?.state).toBe('succeeded')
    expect(operations.get(second.operationId)?.state).toBe('pending')
    await vi.waitFor(() => { expect(resolvers.has('b')).toBe(true) })
    resolvers.get('b')?.(snapshot('10.0.0.2'))
    await secondRun
    // 第二条刚完成：被保护，第一条作为更早完成的被淘汰。
    expect(operations.get(second.operationId)?.state).toBe('succeeded')
    expect(operations.get(first.operationId)).toBeUndefined()
    // 再登记新操作时腾名额淘汰第二条。
    operations.begin('33333333-3333-4333-8333-333333333333')
    expect(operations.get(second.operationId)).toBeUndefined()
  })
})
