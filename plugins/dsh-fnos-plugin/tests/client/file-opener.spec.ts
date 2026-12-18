import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openFnosEntry, type EntryOpenerSdk } from '../../src/client/services/file-opener.ts'

/**
 * FNOS-040-01：打开条目时按类型分流到 fnOS 的不同能力。
 *
 * 这条链路的关键不在「调用成功」，而在**不要把目录交给 `openFile`**——目录没有
 * 默认应用，交给文件打开只会失败；也不要在 carrier 未就绪时假装成功，那样用户
 * 会以为面板坏了。
 */

const GATEWAY_BASE = 'http://nas.local:5666/app/fn-deepseek-harness/'

/** 统一环境判定第一层看网关注入的 `<base>`；SDK 标志在 ready 后读取。 */
function stubGateway(base = GATEWAY_BASE): void {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === 'base' ? { href: base } : null,
  })
}

afterEach(() => { vi.unstubAllGlobals() })

function fakeSdk(overrides: Partial<EntryOpenerSdk> = {}): EntryOpenerSdk & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    isWeb: true,
    isStandaloneWeb: false,
    ready: async () => { calls.push('ready') },
    openFile: async (path: string) => { calls.push(`openFile:${path}`) },
    openFileManager: async (path: string) => { calls.push(`openFileManager:${path}`) },
    ...overrides,
  }
}

describe('FNOS-040-01 按条目类型选择打开方式', () => {
  beforeEach(() => { stubGateway() })

  it('目录交给文件管理器定位', async () => {
    const sdk = fakeSdk()
    await openFnosEntry('/vol2/1000/Photos', 'directory', () => sdk)
    expect(sdk.calls).toEqual(['ready', 'openFileManager:/vol2/1000/Photos'])
  })

  it('文件交给 fnOS 的打开/预览能力', async () => {
    const sdk = fakeSdk()
    await openFnosEntry('/vol2/1000/a.pdf', 'file', () => sdk)
    expect(sdk.calls).toEqual(['ready', 'openFile:/vol2/1000/a.pdf'])
  })

  it('先等 carrier 就绪再发起打开', async () => {
    const sdk = fakeSdk()
    await openFnosEntry('/vol2/1000/a.pdf', 'file', () => sdk)
    expect(sdk.calls[0]).toBe('ready')
  })

  it('NAS App（isWeb=false）宿主 API 可用，按类型正常打开', async () => {
    // App 是合法环境：SDK 走 mobile 分支，isWeb=false 且 isStandaloneWeb=false。
    const sdk = fakeSdk({ isWeb: false })
    await openFnosEntry('/vol2/1000/a.pdf', 'file', () => sdk)
    expect(sdk.calls).toEqual(['ready', 'openFile:/vol2/1000/a.pdf'])
  })

  it('NAS Web 网关独立页没有宿主桥，明确失败', async () => {
    // 独立页面没有宿主桥：提示要说清是「该环境不提供」，而不是含糊的
    // 「SDK 没初始化」——后者会让用户去查一个根本没坏的东西。
    const sdk = fakeSdk({ isStandaloneWeb: true })
    await expect(openFnosEntry('/vol2/1000', 'directory', () => sdk)).rejects.toThrow(/host bridge/u)
    expect(sdk.calls).toEqual(['ready'])
  })

  it('非网关环境不提供 fnOS 宿主打开能力', async () => {
    stubGateway('http://localhost:8070/')
    const sdk = fakeSdk()
    await expect(openFnosEntry('/vol2/1000', 'directory', () => sdk)).rejects.toThrow(/host bridge/u)
  })

  it('SDK 自身的失败向上抛出，由调用方提示', async () => {
    const sdk = fakeSdk({
      openFile: vi.fn(async () => { throw new Error('fnos rejected') }),
    })
    await expect(openFnosEntry('/vol2/1000/a.pdf', 'file', () => sdk)).rejects.toThrow('fnos rejected')
  })
})
