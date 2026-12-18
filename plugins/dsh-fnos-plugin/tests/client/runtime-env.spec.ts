import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * 运行时环境快照：网关内子环境必须等 `await sdk.ready()` 之后按 SDK 最终标志
 * 分类，不能用初始值或 UA/iframe 猜测。非网关环境不创建 SDK。
 */

const BASE = 'http://nas.local:5666/app/fn-deepseek-harness/'

function stubBase(baseHref: string | undefined): void {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === 'base' && baseHref !== undefined ? { href: baseHref } : null,
  })
}

async function load() {
  vi.resetModules()
  return import('../../src/client/services/runtime-env.ts')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('resolveFnosEnvironment', () => {
  it('非网关环境直接返回 non-gateway 且不创建 SDK', async () => {
    stubBase(undefined)
    const env = await load()
    const createSdk = vi.fn()
    await expect(env.resolveFnosEnvironment(createSdk)).resolves.toBe('non-gateway')
    expect(createSdk).not.toHaveBeenCalled()
    expect(env.getFnosEnvironment()).toBe('non-gateway')
  })

  it('网关 iframe：等 ready 后读到 isWeb=true, isStandaloneWeb=false → nas-iframe', async () => {
    stubBase(BASE)
    const env = await load()
    const sdk = {
      isWeb: true,
      isStandaloneWeb: false,
      ready: vi.fn(async () => {
        // 模拟真实 SDK：ready 前是初始值，ready 后才更新最终标志。
        sdk.isWeb = true
        sdk.isStandaloneWeb = false
      }),
    }
    await expect(env.resolveFnosEnvironment(() => sdk)).resolves.toBe('nas-iframe')
    expect(sdk.ready).toHaveBeenCalledOnce()
    expect(env.getFnosEnvironment()).toBe('nas-iframe')
  })

  it('网关 App：ready 后 isWeb=false → nas-app（不被初始 isWeb=true 误判成 iframe）', async () => {
    stubBase(BASE)
    const env = await load()
    const sdk = {
      // 初始值模拟 SDK 构造：isWeb=true
      isWeb: true as boolean,
      isStandaloneWeb: false,
      ready: async () => { sdk.isWeb = false },
    }
    const resolving = env.resolveFnosEnvironment(() => sdk)
    // ready 完成前未解析，不能提前给出错误环境。
    expect(env.getFnosEnvironment()).toBeUndefined()
    await expect(resolving).resolves.toBe('nas-app')
    expect(env.getFnosEnvironment()).toBe('nas-app')
  })

  it('网关 NAS Web 独立页：ready 后 isWeb=true, isStandaloneWeb=true → nas-web', async () => {
    stubBase(BASE)
    const env = await load()
    const sdk = {
      isWeb: true,
      isStandaloneWeb: false as boolean,
      ready: async () => { sdk.isStandaloneWeb = true },
    }
    await expect(env.resolveFnosEnvironment(() => sdk)).resolves.toBe('nas-web')
  })

  it('通知订阅者并在 resolve 后复用结果，不重复初始化 SDK', async () => {
    stubBase(BASE)
    const env = await load()
    const createSdk = vi.fn(() => ({ isWeb: true, isStandaloneWeb: false, ready: async () => undefined }))
    const seen: Array<string | undefined> = []
    const off = env.subscribeFnosEnvironment(() => { seen.push(env.getFnosEnvironment()) })

    await env.resolveFnosEnvironment(createSdk)
    await env.resolveFnosEnvironment(createSdk)
    expect(createSdk).toHaveBeenCalledOnce()
    expect(seen).toEqual(['nas-iframe'])
    off()
  })

  it('ready 失败时清除进行中状态，允许重试', async () => {
    stubBase(BASE)
    const env = await load()
    const failing = { isWeb: true, isStandaloneWeb: false, ready: async () => { throw new Error('init failed') } }
    await expect(env.resolveFnosEnvironment(() => failing)).rejects.toThrow('init failed')
    await expect(env.resolveFnosEnvironment(() => ({ isWeb: false, isStandaloneWeb: false, ready: async () => undefined }))).resolves.toBe('nas-app')
    expect(env.getFnosEnvironment()).toBe('nas-app')
  })
})
