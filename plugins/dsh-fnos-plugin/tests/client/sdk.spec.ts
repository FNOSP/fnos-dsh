import { afterEach, describe, expect, it, vi } from 'vitest'
import { shouldForceWebCarrier } from '../../src/client/services/sdk-carrier.ts'
import { installFnosPageTitle } from '../../src/client/services/sdk-title.ts'

const BASE = 'http://nas.local:5666/app/fn-deepseek-harness/'

function stubGateway(): void {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === 'base' ? { href: BASE } : null,
    querySelectorAll: () => [],
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })
  vi.stubGlobal('window', {})
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fnOS SDK carrier detection', () => {
  it('forces the web carrier only for FNOS application iframes', () => {
    expect(shouldForceWebCarrier('Mozilla/5.0 FNOS/1.2 FNAppVer/1.34.0', true)).toBe(true)
    expect(shouldForceWebCarrier('Mozilla/5.0 FNOS/1.2 FNAppVer/1.34.0', false)).toBe(false)
    expect(shouldForceWebCarrier('Mozilla/5.0 FNOS/1.2', true)).toBe(false)
  })

  it('updates the host title only inside an embedded fnOS web page', async () => {
    stubGateway()
    const titles: string[] = []
    let ready = false
    const dispose = installFnosPageTitle(() => ({
      isWeb: true,
      isStandaloneWeb: false,
      ready: async () => { ready = true },
      setTitle: async title => { titles.push(title) },
    }), { title: '当前会话 — DeepSeek Harness' })
    await Promise.resolve()
    expect(ready).toBe(true)
    expect(titles).toEqual(['当前会话 — DeepSeek Harness'])
    dispose()
  })

  it('does not set the host title in NAS Web standalone page', async () => {
    stubGateway()
    let titled = false
    const dispose = installFnosPageTitle(() => ({
      isWeb: true,
      isStandaloneWeb: true,
      ready: async () => undefined,
      setTitle: async () => { titled = true },
    }), { title: '当前会话 — DeepSeek Harness' })
    await Promise.resolve()
    await Promise.resolve()
    expect(titled).toBe(false)
    dispose()
  })

  it('does not create the SDK outside a gateway environment', async () => {
    vi.stubGlobal('document', undefined)
    const createSdk = vi.fn()
    const dispose = installFnosPageTitle(createSdk, { title: '当前会话 — DeepSeek Harness' })
    expect(createSdk).not.toHaveBeenCalled()
    dispose()
  })
})
