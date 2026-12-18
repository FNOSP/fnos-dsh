import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  classifyFnosEnvironment,
  classifyGatewayEnvironment,
  hasFnosHostBridge,
  isFnosGatewayEnvironment,
  showsFnosFileManagerEntry,
  usesAppAuthFlow,
} from '../../src/client/services/environment.ts'

/**
 * 统一环境判定。
 *
 * 第一层：是否存在应用网关注入的 `<base href="/app/...">`；不是网关环境就是
 * `non-gateway`，不读 SDK、不按 UA/iframe 细分。
 * 第二层：网关环境内按 `await sdk.ready()` 后的 SDK 标志分类：
 *   - isWeb=true,  isStandaloneWeb=false → nas-iframe
 *   - isWeb=false, isStandaloneWeb=false → nas-app
 *   - isWeb=true,  isStandaloneWeb=true  → nas-web
 */

const BASE = 'http://nas.local:5666/app/fn-deepseek-harness/'

function stubBase(baseHref: string | undefined): void {
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === 'base' && baseHref !== undefined ? { href: baseHref } : null,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('isFnosGatewayEnvironment：唯一宏观判据', () => {
  it('存在 /app/ 前缀的 base 即网关环境，不依赖 window.parent', () => {
    stubBase(BASE)
    vi.stubGlobal('window', {})
    expect(isFnosGatewayEnvironment()).toBe(true)
  })

  it('没有 base 不是网关环境', () => {
    stubBase(undefined)
    expect(isFnosGatewayEnvironment()).toBe(false)
  })

  it('base 不指向 /app/ 不是网关环境', () => {
    stubBase('http://example.com/some/other/app/')
    expect(isFnosGatewayEnvironment()).toBe(false)
  })

  it('base 不是合法 URL 时降级为 false，不抛错', () => {
    stubBase('not a url')
    expect(isFnosGatewayEnvironment()).toBe(false)
  })

  it('没有 document 不抛错（SSR / Node 测试环境）', () => {
    vi.stubGlobal('document', undefined)
    expect(isFnosGatewayEnvironment()).toBe(false)
  })
})

describe('网关内子环境按 SDK 就绪后的标志分类', () => {
  it('NAS iframe：isWeb=true, isStandaloneWeb=false', () => {
    expect(classifyGatewayEnvironment({ isWeb: true, isStandaloneWeb: false })).toBe('nas-iframe')
  })

  it('NAS App：isWeb=false（isStandaloneWeb 保持初始值 false）', () => {
    expect(classifyGatewayEnvironment({ isWeb: false, isStandaloneWeb: false })).toBe('nas-app')
  })

  it('NAS Web 网关独立页：isWeb=true, isStandaloneWeb=true', () => {
    expect(classifyGatewayEnvironment({ isWeb: true, isStandaloneWeb: true })).toBe('nas-web')
  })

  it('isWeb=false 时无论 isStandaloneWeb 是什么都归为 nas-app，不再细分', () => {
    expect(classifyGatewayEnvironment({ isWeb: false, isStandaloneWeb: true })).toBe('nas-app')
  })

  it('非网关环境直接返回 non-gateway，不读取 SDK 标志', () => {
    stubBase(undefined)
    expect(classifyFnosEnvironment({ isWeb: true, isStandaloneWeb: true })).toBe('non-gateway')
    expect(classifyFnosEnvironment({ isWeb: false, isStandaloneWeb: false })).toBe('non-gateway')
  })

  it('网关环境下的三态', () => {
    stubBase(BASE)
    expect(classifyFnosEnvironment({ isWeb: true, isStandaloneWeb: false })).toBe('nas-iframe')
    expect(classifyFnosEnvironment({ isWeb: false, isStandaloneWeb: false })).toBe('nas-app')
    expect(classifyFnosEnvironment({ isWeb: true, isStandaloneWeb: true })).toBe('nas-web')
  })
})

describe('环境能力映射', () => {
  it('宿主桥仅在 NAS iframe 与 NAS App 可用', () => {
    expect(hasFnosHostBridge('nas-iframe')).toBe(true)
    expect(hasFnosHostBridge('nas-app')).toBe(true)
    expect(hasFnosHostBridge('nas-web')).toBe(false)
    expect(hasFnosHostBridge('non-gateway')).toBe(false)
    expect(hasFnosHostBridge(undefined)).toBe(false)
  })

  it('授权页仅 NAS Web 网关独立页使用', () => {
    expect(usesAppAuthFlow('nas-web')).toBe(true)
    expect(usesAppAuthFlow('nas-iframe')).toBe(false)
    expect(usesAppAuthFlow('nas-app')).toBe(false)
    expect(usesAppAuthFlow('non-gateway')).toBe(false)
    expect(usesAppAuthFlow(undefined)).toBe(false)
  })

  it('文件管理器入口只在有宿主桥时显示', () => {
    expect(showsFnosFileManagerEntry('nas-iframe')).toBe(true)
    expect(showsFnosFileManagerEntry('nas-app')).toBe(true)
    expect(showsFnosFileManagerEntry('nas-web')).toBe(false)
    expect(showsFnosFileManagerEntry('non-gateway')).toBe(false)
    expect(showsFnosFileManagerEntry(undefined)).toBe(false)
  })
})
