import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * FNOS-086：「导出到 NAS」菜单在所有 DSH Web 环境可见，客户端按页面 base 解析
 * 同源路由，并把非 fnOS/权限失败转成可读原因。
 */
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8')
const ROUTE_URL = read('../../src/client/services/fnos-route-url.ts')
const AUTHORIZED_CLIENT = read('../../src/client/services/authorized-directories-client.ts')
const EXPORT_CLIENT = read('../../src/client/services/session-log-export-client.ts')
const ERRORS = read('../../src/client/services/session-log-nas-errors.ts')

const GATEWAY_BASE = 'http://nas.example:5666/app/fn-deepseek-harness/'

beforeEach(() => {
  vi.resetModules()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FNOS-086 菜单可见性', () => {
  it('「导出到 NAS」是固定子菜单，不再按宿主桥/环境隐藏', () => {
    const menu = read('../../src/components/FnosSessionLogHeaderAction.tsx')
    expect(menu).toContain("{ id: 'nas', label: t('sessionLogExportNas'), icon: <IconFolderOpenOutlineRegular /> },")
    expect(menu).not.toMatch(/showsFileManagerEntry\s*\?[\s\S]{0,80}id: 'nas'/u)
    // 「在应用中打开」仍单独依赖 fnOS 宿主桥。
    expect(menu).toContain('const showsFileManagerEntry = showsFnosFileManagerEntry(environment)')
    expect(menu.match(/\.\.\.\(showsFileManagerEntry/gu)?.length ?? 0).toBe(1)
  })

  it('客户端导出接口统一走页面 base 解析，不直接请求站点根', () => {
    expect(EXPORT_CLIENT).toContain('resolveFnosRouteUrl(FNOS_SESSION_LOG_EXPORT_PATH)')
    expect(EXPORT_CLIENT).not.toContain('fetch(FNOS_SESSION_LOG_EXPORT_PATH')
    expect(AUTHORIZED_CLIENT).toMatch(/resolveFnosRouteUrl\(FNOS_AUTHORIZED_ENTRIES_PATH\)/u)
    expect(ROUTE_URL).toContain("startsWith('/app/')")
    expect(ROUTE_URL).not.toContain('http://')
  })
})

describe('FNOS-086 页面路由解析', () => {
  it('网关页面把 /plugins/... 补成应用前缀，查询串保留，非网关保持原路径', async () => {
    vi.stubGlobal('document', {
      querySelector: (selector: string) => selector === 'base' ? { href: GATEWAY_BASE } : null,
    })
    const { resolveFnosRouteUrl } = await import('../../src/client/services/fnos-route-url.ts')
    expect(resolveFnosRouteUrl('/plugins/dsh-fnos/session-log/export')).toBe(
      'http://nas.example:5666/app/fn-deepseek-harness/plugins/dsh-fnos/session-log/export',
    )
    expect(resolveFnosRouteUrl('/plugins/dsh-fnos/authorized-directories/entries?x=1')).toBe(
      'http://nas.example:5666/app/fn-deepseek-harness/plugins/dsh-fnos/authorized-directories/entries?x=1',
    )
    expect(resolveFnosRouteUrl('//evil.example/x')).toBe('//evil.example/x')

    vi.stubGlobal('document', { querySelector: () => null })
    expect(resolveFnosRouteUrl('/plugins/dsh-fnos/session-log/export')).toBe('/plugins/dsh-fnos/session-log/export')

    vi.stubGlobal('document', {
      querySelector: (selector: string) => selector === 'base' ? { href: 'http://nas.example/other/' } : null,
    })
    expect(resolveFnosRouteUrl('/plugins/dsh-fnos/session-log/export')).toBe('/plugins/dsh-fnos/session-log/export')
  })
})

describe('FNOS-086 导出与目录请求实际 URL', () => {
  it('网关环境用应用前缀发导出 POST 和目录 POST；非网关仍走同源根路径', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ path: '/vol2/1000/Files/a.zip' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('document', {
      querySelector: (selector: string) => selector === 'base' ? { href: GATEWAY_BASE } : null,
    })
    const { exportSessionLogToNas } = await import('../../src/client/services/session-log-export-client.ts')
    await exportSessionLogToNas('session-1', '/vol2/1000/Files')
    expect(fetchMock).toHaveBeenCalledWith(
      'http://nas.example:5666/app/fn-deepseek-harness/plugins/dsh-fnos/session-log/export',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    )

    vi.stubGlobal('document', { querySelector: () => null })
    vi.resetModules()
    const fresh = await import('../../src/client/services/session-log-export-client.ts')
    await fresh.exportSessionLogToNas('session-1', '/vol2/1000/Files')
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/plugins/dsh-fnos/session-log/export',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('目录客户端同样带 base 前缀，302/403 等错误码原样抛出', async () => {
    vi.stubGlobal('document', {
      querySelector: (selector: string) => selector === 'base' ? { href: GATEWAY_BASE } : null,
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'fnos-path-not-authorized' }), { status: 403 })))
    const client = await import('../../src/client/services/authorized-directories-client.ts')
    await expect(client.requestAuthorizedEntries('/vol2/1000/Files')).rejects.toMatchObject({ code: 'fnos-path-not-authorized' })
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://nas.example:5666/app/fn-deepseek-harness/plugins/dsh-fnos/authorized-directories/entries',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

describe('FNOS-086 真实失败原因', () => {
  const t = (key: string): string => key

  it('目录加载/读取把权限、环境不可用、来源不可信和未知错误分开', async () => {
    const { DirectoryRequestError } = await import('../../src/client/services/authorized-directories-client.ts')
    const { describeSessionLogDirectoryLoadError } = await import('../../src/client/services/session-log-nas-errors.ts')
    expect(describeSessionLogDirectoryLoadError(new DirectoryRequestError('fnos-authorized-directory-request-failed'), t))
      .toBe('unavailable')
    expect(describeSessionLogDirectoryLoadError(new DirectoryRequestError('fnos-user-permission-denied'), t))
      .toBe('permissionDenied')
    expect(describeSessionLogDirectoryLoadError(new DirectoryRequestError('remote-web-origin-not-trusted'), t))
      .toBe('originNotTrusted')
    expect(describeSessionLogDirectoryLoadError(new Error('boom'), t)).toBe('boom')
    expect(describeSessionLogDirectoryLoadError(undefined, t)).toBe('sessionLogNasLoadFailed')
  })

  it('确认导出把权限拒绝与环境不可用映射到明确文案，未知失败仍用导出失败文案', async () => {
    const { SessionLogExportRequestError } = await import('../../src/client/services/session-log-export-client.ts')
    const { describeSessionLogNasExportError } = await import('../../src/client/services/session-log-nas-errors.ts')
    expect(describeSessionLogNasExportError(new SessionLogExportRequestError('fnos-path-not-authorized'), t))
      .toBe('permissionDenied')
    expect(describeSessionLogNasExportError(new SessionLogExportRequestError('fnos-user-permission-unavailable'), t))
      .toBe('unavailable')
    expect(describeSessionLogNasExportError(new SessionLogExportRequestError('fnos-session-log-export-failed'), t))
      .toBe('sessionLogNasExportFailed')
    expect(describeSessionLogNasExportError(new Error('offline'), t)).toBe('sessionLogNasExportFailed')
    expect(ERRORS).toContain('fnos-path-not-authorized')
    expect(ERRORS).not.toContain('fnos-yard-not-available')
  })
})
