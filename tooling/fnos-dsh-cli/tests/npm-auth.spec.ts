import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ execFile: vi.fn() }))

vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execFile: mocks.execFile,
}))

const { checkPublishAuth } = await import('../src/core/npm-auth.js')

/**
 * 以**回调式**桩替换 `execFile`，与被测实现保持一致。
 *
 * 不能用「返回 Promise」的桩：`promisify` 在调用时就取定 `execFile` 的实现，
 * 只替换函数不会生效，用例会静默挂到超时（本仓库已记录过该陷阱）。
 */
function stubCommands(map: Record<string, { stdout?: string, fail?: boolean }>): void {
  mocks.execFile.mockImplementation(
    (command: string, _args: unknown, _options: unknown, callback: (error: unknown, stdout?: string) => void) => {
      const entry = map[command]
      if (entry === undefined || entry.fail === true) {
        callback(new Error(`${command} whoami failed`))
        return
      }
      callback(null, entry.stdout ?? '')
    },
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('发布前鉴权自检（仅 pnpm）', () => {
  it('pnpm 已登录时放行', async () => {
    stubCommands({ pnpm: { stdout: 'better-vae\n' } })
    const result = await checkPublishAuth()
    expect(result.ok).toBe(true)
    expect(result.message).toContain('pnpm 已登录：better-vae')
  })

  it('只调用 pnpm whoami，不调用 npm', async () => {
    stubCommands({ pnpm: { stdout: 'better-vae\n' } })
    await checkPublishAuth()
    const commands = mocks.execFile.mock.calls.map(call => call[0])
    expect(commands).toEqual(['pnpm'])
    expect(mocks.execFile.mock.calls[0]?.[1]).toEqual(['whoami', '--registry', 'https://registry.npmjs.org/'])
  })

  it('pnpm 未登录时给出 pnpm 登录指引', async () => {
    stubCommands({ pnpm: { fail: true } })
    const result = await checkPublishAuth()
    expect(result.ok).toBe(false)
    expect(result.message).toContain('pnpm login --registry https://registry.npmjs.org/')
    expect(result.message).toContain('pnpm whoami --registry https://registry.npmjs.org/')
  })

  it('npm 已登录但 pnpm 未登录时仍判为未登录（发布只认 pnpm）', async () => {
    stubCommands({ npm: { stdout: 'better-vae\n' }, pnpm: { fail: true } })
    const result = await checkPublishAuth()
    expect(result.ok).toBe(false)
    expect(result.message).toContain('pnpm')
  })

  it('whoami 返回空白不算登录（避免把空输出当用户名）', async () => {
    stubCommands({ pnpm: { stdout: '   \n' } })
    const result = await checkPublishAuth()
    expect(result.ok).toBe(false)
  })
})
