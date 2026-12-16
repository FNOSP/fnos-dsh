import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { callFnOsApi } = vi.hoisted(() => ({ callFnOsApi: vi.fn(async () => { throw new Error('fnos api unavailable') }) }))
vi.mock('../../src/api/fnos-api.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/api/fnos-api.ts')>(),
  callFnOsApi,
}))

import { registerAuthorizedDirectoryRoutes } from '../../src/host/authorized-directories.ts'
import { FNOS_AUTHORIZED_FILE_READ_MAX_BYTES, FNOS_AUTHORIZED_FILE_READ_PATH } from '../../src/contracts/authorized-directories-contract.ts'

interface CapturedRoute {
  kind: string
  path: string
  handler: (req: unknown, res: FakeResponse) => void | Promise<void>
}

interface FakeResponse {
  statusCode?: number
  body?: unknown
  headersSent: boolean
  writableEnded: boolean
  destroyed: boolean
  writeHead: (status: number, headers?: Record<string, string>) => void
  end: (value?: unknown) => void
}

function fakeResponse(): FakeResponse {
  const res: FakeResponse = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writeHead(status) { res.statusCode = status; res.headersSent = true },
    end(value) { res.body = value; res.writableEnded = true },
  }
  return res
}

function fakeRequest(method: string, payload: unknown, headers: Record<string, string> = { host: '192.168.124.181:33771' }, remoteAddress = '192.168.0.19') {
  const chunks = payload === undefined ? [] : [JSON.stringify(payload)]
  return {
    method,
    headers,
    socket: { remoteAddress },
    setEncoding() {},
    once() {},
    off() {},
    on(event: string, listener: (value?: unknown) => void) {
      if (event === 'data') for (const chunk of chunks) listener(chunk)
      if (event === 'end') listener()
      return this
    },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield Buffer.from(chunk)
    },
  }
}

function harness() {
  const routes = new Map<string, CapturedRoute>()
  const ctx = {
    effect: (factory: () => unknown) => { factory() },
    on: () => () => undefined,
    get: () => undefined,
    settings: {
      describe: () => [{ ns: 'dsh-fnos', value: {} }],
      update: async () => undefined,
      prepareDocument: async () => '/tmp/profile/package.json',
    },
    webServer: {
      register: (route: CapturedRoute) => { routes.set(route.path, route); return () => undefined },
    },
  }
  registerAuthorizedDirectoryRoutes(ctx as never, { settingsNamespace: 'dsh-fnos' })
  return routes
}

async function withRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'fnos-author-file-'))
  vi.stubEnv('TRIM_DATA_ACCESSIBLE_PATHS', root)
  try {
    return await run(root)
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
}

describe('FNOS-070 authorized file read route (TLS PEM source from NAS)', () => {
  it('reads a small text file inside an authorized directory for a non-loopback gateway hop without Origin', async () => {
    await withRoot(async root => {
      const file = join(root, 'server-cert.pem')
      await writeFile(file, '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n')
      const routes = harness()
      const res = fakeResponse()
      await routes.get(FNOS_AUTHORIZED_FILE_READ_PATH)?.handler(fakeRequest('POST', { path: file }), res)
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(String(res.body))).toMatchObject({ name: 'server-cert.pem', path: file, content: '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n' })
    })
  })

  it('rejects paths outside the authorized roots', async () => {
    await withRoot(async root => {
      const routes = harness()
      const res = fakeResponse()
      await routes.get(FNOS_AUTHORIZED_FILE_READ_PATH)?.handler(fakeRequest('POST', { path: '/etc/hosts' }), res)
      expect(res.statusCode).toBe(403)
      expect(JSON.parse(String(res.body))).toMatchObject({ error: 'fnos-path-not-authorized' })
      void root
    })
  })

  it('rejects cross-site requests even with a trusted host', async () => {
    await withRoot(async root => {
      const file = join(root, 'k.pem')
      await writeFile(file, 'x')
      const routes = harness()
      const res = fakeResponse()
      await routes.get(FNOS_AUTHORIZED_FILE_READ_PATH)?.handler(fakeRequest('POST', { path: file }, { host: '192.168.124.181:33771', 'sec-fetch-site': 'cross-site' }), res)
      expect(res.statusCode).toBe(403)
      expect(JSON.parse(String(res.body))).toMatchObject({ error: 'remote-web-origin-not-trusted' })
    })
  })

  it('rejects directories, oversized files, binary files and invalid paths', async () => {
    await withRoot(async root => {
      const routes = harness()
      const call = async (payload: unknown) => {
        const res = fakeResponse()
        await routes.get(FNOS_AUTHORIZED_FILE_READ_PATH)?.handler(fakeRequest('POST', payload), res)
        return res
      }
      expect((await call({ path: root })).statusCode).toBe(400)
      const big = join(root, 'big.pem')
      await writeFile(big, 'a'.repeat(FNOS_AUTHORIZED_FILE_READ_MAX_BYTES + 1))
      expect((await call({ path: big })).statusCode).toBe(413)
      const binary = join(root, 'bin.pem')
      await writeFile(binary, Buffer.from([0x2D, 0x00, 0x41]))
      expect((await call({ path: binary })).statusCode).toBe(400)
      expect((await call({})).statusCode).toBe(400)
      expect((await routes.get(FNOS_AUTHORIZED_FILE_READ_PATH)!.handler(fakeRequest('GET', undefined), fakeResponse()) as unknown as Promise<void>)).toBeUndefined()
    })
  })
})
