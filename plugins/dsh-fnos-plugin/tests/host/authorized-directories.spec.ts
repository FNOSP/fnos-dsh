import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
const { callFnOsApi } = vi.hoisted(() => ({ callFnOsApi: vi.fn() }))
vi.mock('../../src/api/fnos-api.ts', () => ({ callFnOsApi }))
import {
  accessiblePathsFromEnvironment,
  buildAuthorizedDirectories,
  checkCurrentUserAcl,
  dataSharePathsFromEnvironment,
  defaultApplicationPathsFromEnvironment,
  gatewayUserId,
  mergeAuthorizedPaths,
  normalizeAuthorizedPath,
  normalizeAuthorizedPaths,
  normalizePathForAuthorization,
  isPathWithinAuthorizedDirectory,
  validatePathForOpen,
} from '../../src/host/authorized-directories.ts'

const CONTROL_TOKEN = 'test-control-token'
const TRUST_ENV = { FNOS_GATEWAY_INTERNAL_TOKEN: CONTROL_TOKEN }
function gatewayIdentity(extra: Record<string, string> = {}): { headers: Record<string, string> } {
  return {
    headers: {
      'x-fnos-gateway-trust': CONTROL_TOKEN,
      'x-trim-userid': '1000',
      'x-trim-username': 'alice',
      'x-trim-isadmin': 'false',
      ...extra,
    },
  }
}

describe('fnOS authorized-directory contract', () => {
  it('normalizes volume paths and keeps the API order without duplicates', () => {
    expect(normalizeAuthorizedPaths([
      '/vol4/share/',
      '/vol4/share',
      ' /vol2/media ',
      null,
      'relative/path',
      '/',
    ])).toEqual(['/vol4/share', '/vol2/media', '/'])
  })

  it('rejects malformed paths before an ACL delete can be sent', () => {
    expect(normalizeAuthorizedPath('')).toBeUndefined()
    expect(normalizeAuthorizedPath('relative')).toBeUndefined()
    expect(normalizeAuthorizedPath('/vol1/a\0b')).toBeUndefined()
    expect(normalizeAuthorizedPath('/vol1/a///')).toBe('/vol1/a')
  })

  it('shows semantic fnOS paths while retaining normalized paths for deletion', () => {
    expect(buildAuthorizedDirectories(
      ['/vol4/share/', '/vol2/media'],
      {
        status: 0,
        result: [
          { path: '/vol4/share', semanticPath: '存储空间4/share' },
          { path: '/vol2/media/', semanticPath: '存储空间2/media' },
        ],
      },
    )).toEqual([
      { path: '/vol4/share', semanticPath: '存储空间4/share', removable: true },
      { path: '/vol2/media', semanticPath: '存储空间2/media', removable: true },
    ])
  })

  it('keeps a readable storage label if fnOS cannot convert one entry', () => {
    expect(buildAuthorizedDirectories(
      ['/vol4/share'],
      { result: [{ path: '/vol2/other', semanticPath: '存储空间2/other' }] },
    )).toEqual([{ path: '/vol4/share', semanticPath: 'Storage 4/share', removable: true }])
  })

  it('marks TRIM_DATA_SHARE_PATHS entries as display-only', () => {
    expect(buildAuthorizedDirectories(
      ['/vol4/share', '/vol4/app-share'],
      { result: [] },
      'zh-CN',
      ['/vol4/app-share'],
    )).toEqual([
      { path: '/vol4/share', semanticPath: '存储空间4/share', removable: true },
      { path: '/vol4/app-share', semanticPath: '存储空间4/app-share', removable: false },
    ])
  })

  it('reads and de-duplicates fnOS path environment variables', () => {
    const env = {
      TRIM_DATA_ACCESSIBLE_PATHS: '/vol4/share/:/vol4/share:/vol2/media',
      TRIM_DATA_SHARE_PATHS: '/vol4/app-share:/vol4/app-share',
    }
    expect(accessiblePathsFromEnvironment(env)).toEqual(['/vol4/share', '/vol2/media'])
    expect(dataSharePathsFromEnvironment(env)).toEqual(['/vol4/app-share'])
    expect(mergeAuthorizedPaths(['/vol4/share'], env.TRIM_DATA_ACCESSIBLE_PATHS, ['/vol2/media'])).toEqual([
      '/vol4/share',
      '/vol2/media',
    ])
  })

  it('adds app-owned data paths as default read-only roots without the @app install path', () => {
    expect(defaultApplicationPathsFromEnvironment({
      TRIM_APPDEST_VOL: '/vol4',
      TRIM_APPDEST: '/vol4/@appcenter/fn-deepseek-harness',
      TRIM_PKGHOME: '/vol4/@apphome/fn-deepseek-harness',
    })).toEqual([
      '/vol4/@apphome/fn-deepseek-harness',
      '/vol4/@appshare/fn-deepseek-harness',
      '/vol4/@appdata/fn-deepseek-harness',
      '/vol4/@appconf/fn-deepseek-harness',
    ])
  })

  it('normalizes path traversal before checking an authorized root boundary', () => {
    expect(normalizePathForAuthorization('/vol4/share/./nested/../file')).toBe('/vol4/share/file')
    expect(isPathWithinAuthorizedDirectory('/vol4/share/file.txt', ['/vol4/share'])).toBe(true)
    expect(isPathWithinAuthorizedDirectory('/vol4/share-archive/file.txt', ['/vol4/share'])).toBe(false)
    expect(isPathWithinAuthorizedDirectory('/vol4/share/../private/file.txt', ['/vol4/share'])).toBe(false)
    expect(isPathWithinAuthorizedDirectory('/vol4/share/file.txt', ['/'])).toBe(true)
  })

  it('只从带有效网关信任标记的完整平台身份读取 uid，非网关或伪造头返回 undefined', () => {
    expect(gatewayUserId(gatewayIdentity() as never, TRUST_ENV)).toBe(1000)
    expect(gatewayUserId(gatewayIdentity({ 'x-trim-userid': 'not-a-uid' }) as never, TRUST_ENV)).toBeUndefined()
    expect(gatewayUserId(gatewayIdentity({ 'x-trim-userid': '999999999999999999999' }) as never, TRUST_ENV)).toBeUndefined()
    // 客户端直连伪造完整平台身份头但没有有效网关信任标记：忽略。
    expect(gatewayUserId({ headers: { 'x-trim-userid': '1000', 'x-trim-username': 'alice', 'x-trim-isadmin': 'true' } } as never, TRUST_ENV)).toBeUndefined()
    expect(gatewayUserId(gatewayIdentity({ 'x-fnos-gateway-trust': 'wrong-token' }) as never, TRUST_ENV)).toBeUndefined()
    // 非网关环境没有内部令牌：即使请求带上看起来完整的头也不采信。
    expect(gatewayUserId(gatewayIdentity() as never, {})).toBeUndefined()
  })

  it('网关通道缺少完整平台身份时 ACL 失败关闭；非网关通道由实例所有者决定', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', CONTROL_TOKEN)
    await expect(checkCurrentUserAcl(
      { headers: { 'x-fnos-gateway-trust': CONTROL_TOKEN } } as never,
      ['/vol4/share/report.md'],
    )).resolves.toEqual({ available: false, readable: new Set() })
    // 无网关信任标记的请求不采信伪造 uid，也不调用平台 ACL。
    await expect(checkCurrentUserAcl(
      { headers: { 'x-trim-userid': '1000' } } as never,
      ['/vol4/share/report.md'],
    )).resolves.toEqual({ available: true, readable: new Set(['/vol4/share/report.md']) })
  })

  it('keeps the message picker available from fnOS declared paths when user ACL is temporarily unavailable', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', CONTROL_TOKEN)
    vi.stubEnv('TRIM_DATA_ACCESSIBLE_PATHS', '/vol4/share')
    vi.stubEnv('TRIM_DATA_SHARE_PATHS', '/vol4/app-share')
    callFnOsApi.mockRejectedValueOnce(new Error('ACL API unavailable'))

    const result = await checkCurrentUserAcl(
      gatewayIdentity() as never,
      ['/vol4/share/report.md', '/vol4/app-share/session.log', '/vol5/private.txt'],
    )

    expect(result.available).toBe(true)
    expect([...result.readable]).toEqual(['/vol4/share/report.md', '/vol4/app-share/session.log'])
  })

  it('uses the resolved workspace roots when the ACL fallback environment is empty', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', CONTROL_TOKEN)
    vi.stubEnv('TRIM_DATA_ACCESSIBLE_PATHS', '')
    vi.stubEnv('TRIM_DATA_SHARE_PATHS', '')
    vi.stubEnv('TRIM_APPDEST_VOL', '')
    vi.stubEnv('TRIM_APPDEST', '')
    vi.stubEnv('TRIM_PKGHOME', '')
    callFnOsApi.mockRejectedValueOnce(new Error('ACL API unavailable'))

    const result = await checkCurrentUserAcl(
      gatewayIdentity() as never,
      ['/vol4/from-api/report.md', '/vol5/private.txt'],
      ['/vol4/from-api'],
    )

    expect(result).toEqual({
      available: true,
      readable: new Set(['/vol4/from-api/report.md']),
    })
  })

  it('keeps ACL unavailable when no fnOS path fallback is supplied', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', CONTROL_TOKEN)
    vi.stubEnv('TRIM_DATA_ACCESSIBLE_PATHS', '')
    vi.stubEnv('TRIM_DATA_SHARE_PATHS', '')
    vi.stubEnv('TRIM_APPDEST_VOL', '')
    vi.stubEnv('TRIM_APPDEST', '')
    vi.stubEnv('TRIM_PKGHOME', '')
    callFnOsApi.mockRejectedValueOnce(new Error('ACL API unavailable'))

    await expect(checkCurrentUserAcl(
      gatewayIdentity() as never,
      ['/vol4/private.txt'],
    )).resolves.toEqual({ available: false, readable: new Set() })
  })

  it('requires a real readable path and the current user ACL', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-fnos-authorized-'))
    const file = join(root, 'report.md')
    try {
      await writeFile(file, 'report')
      const checkUserAcl = async (_req: unknown, paths: readonly string[]) => ({
        available: true,
        readable: new Set(paths),
      })
      await expect(validatePathForOpen(file, undefined, { roots: [root], checkUserAcl })).resolves.toEqual({ ok: true })

      const deniedByUserAcl = async (_req: unknown, _paths: readonly string[]) => ({ available: true, readable: new Set<string>() })
      await expect(validatePathForOpen(file, undefined, { roots: [root], checkUserAcl: deniedByUserAcl })).resolves.toEqual({
        ok: false,
        failure: 'fnos-user-permission-denied',
      })

      await expect(validatePathForOpen(join(root, 'missing.md'), undefined, { roots: [root], checkUserAcl })).resolves.toEqual({
        ok: false,
        failure: 'fnos-path-not-found',
      })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('keeps the app authorization boundary even when the user ACL allows another path', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-fnos-authorized-'))
    const outside = await mkdtemp(join(tmpdir(), 'dsh-fnos-outside-'))
    const file = join(outside, 'report.md')
    try {
      await writeFile(file, 'report')
      const checkUserAcl = async (_req: unknown, paths: readonly string[]) => ({
        available: true,
        readable: new Set(paths),
      })
      await expect(validatePathForOpen(file, undefined, { roots: [root], checkUserAcl })).resolves.toEqual({
        ok: false,
        failure: 'fnos-path-not-authorized',
      })
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })
})
