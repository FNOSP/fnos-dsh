import { readFileSync } from 'node:fs'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { DshWebConfigSaveError, fetchDshWebConfig, saveDshWebConfig } from '../../src/client/services/web-config-client.ts'
import { FNOS_DSH_WEB_CONFIG_ROUTE } from '../../src/contracts/dsh-web-contract.ts'

/**
 * FNOS-069：飞牛设置「Web 参数」菜单的静态契约与客户端调用。
 *
 * 真实界面由 config-dialog 静态用例与真实 NAS 验收覆盖；这里钉住三件最容易回归的事：
 * 分组已登记、保存/恢复默认走统一网关路径且带管理员写请求所需的头、九种语言文案齐全。
 */
const CARD = readFileSync(new URL('../../src/components/WebRuntimeCard.tsx', import.meta.url), 'utf8')
const DIALOG = readFileSync(new URL('../../src/components/FnosConfigDialog.tsx', import.meta.url), 'utf8')
const CLIENT = readFileSync(new URL('../../src/client/services/web-config-client.ts', import.meta.url), 'utf8')
const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
const EN = readFileSync(new URL('../../src/client/locales.ts', import.meta.url), 'utf8')

afterEach(() => { vi.unstubAllGlobals() })

function snapshot() {
  return {
    resolved: {
      host: '192.168.1.10',
      port: 45678,
      trustedHosts: '192.168.1.10',
      sources: { host: 'env', port: 'env', trustedHosts: 'env' },
      defaults: { host: '192.168.1.10', port: 45678, trustedHosts: '192.168.1.10' },
      warnings: [],
    },
    config: {},
    editable: true,
    hasConfig: false,
    web: { state: 'running', pid: 123 },
  }
}

describe('FNOS-069 Web 参数菜单静态契约', () => {
  it('飞牛设置左侧菜单新增「Web 参数」分组并渲染 WebRuntimeCard', () => {
    expect(DIALOG).toContain("type SectionId = 'directories' | 'plugins' | 'web' | 'runtime' | 'logs'")
    expect(DIALOG).toContain("id: 'web'")
    expect(DIALOG).toContain("label: t('configSectionWeb')")
    expect(DIALOG).toContain("section === 'web' ? <WebRuntimeCard t={t} />")
    // 菜单顺序：授权目录 → 插件管理 → Web 参数 → 运行 → 日志。
    const order = ["id: 'directories'", "id: 'plugins'", "id: 'web'", "id: 'runtime'", "id: 'logs'"].map(token => DIALOG.indexOf(token))
    expect(order.every((value, index) => value >= 0 && (index === 0 || value > (order[index - 1] ?? -1)))).toBe(true)
  })

  it('卡片提供三个字段、来源标记、保存/放弃/恢复默认与错误提示', () => {
    for (const token of ['DshInput', 'DshButton', 'DshTag', 'DshEmpty', 'FnosEmptyIllustration']) expect(CARD, token).toContain(token)
    expect(CARD).toContain("t('webConfigFieldHost')")
    expect(CARD).toContain("t('webConfigFieldPort')")
    expect(CARD).toContain("t('webConfigFieldTrusted')")
    expect(CARD).toContain('SOURCE_LABEL_KEY')
    expect(CARD).toContain("t('webConfigRestoreDefaults')")
    expect(CARD).toContain("t('discard')")
    expect(CARD).toContain("t('save')")
    expect(CARD).toContain('DshWebConfigSaveError')
    expect(CARD).toContain("role=\"alert\"")
    expect(CARD).toContain('setError(cause.fields)')
    // 恢复默认提交三个空字符串（删除菜单值）。
    expect(CARD).toContain("{ webHost: '', webPort: '', trustedHosts: '' }")
    // 本地开发态（网关标记 editable=false）不可保存，但可读。
    expect(CARD).toContain("snapshot?.editable !== false")
  })

  it('客户端服务走网关统一控制路径，保存带 fetch 标记与同源凭据', () => {
    expect(FNOS_DSH_WEB_CONFIG_ROUTE).toBe('/__fnos-gateway/control/web/config')
    expect(CLIENT).toContain('gatewayControlUrl(FNOS_DSH_WEB_CONFIG_ROUTE)')
    expect(CLIENT).toContain("method: 'GET'")
    expect(CLIENT).toContain("method: 'POST'")
    expect(CLIENT).toContain("'x-requested-with': 'fetch'")
    expect(CLIENT).toContain("credentials: 'same-origin'")
    expect(CLIENT).toContain('DshWebConfigSaveError')
  })

  it('样式使用语义 token，不写硬编码颜色', () => {
    const section = SCSS.slice(SCSS.indexOf('.dsh-fnos-webconfig {'))
    expect(section.length).toBeGreaterThan(100)
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u)
    expect(section).toContain('var(--dsw-alias-label-secondary)')
    expect(section).toContain('var(--dsw-alias-label-primary)')
  })

  it('英文/中文/其余七种语言都有全部新增键', async () => {
    const keys = [
      'configSectionWeb', 'webConfigIntro', 'webConfigFieldHost', 'webConfigFieldHostHint', 'webConfigFieldPort', 'webConfigFieldPortHint',
      'webConfigFieldTrusted', 'webConfigFieldTrustedHint', 'webConfigSourceConfig', 'webConfigSourceEnv', 'webConfigSourceDefault',
      'webConfigLoading', 'webConfigUnavailableTitle', 'webConfigUnavailableHint', 'webConfigSaved', 'webConfigRestored', 'webConfigSavedHint',
      'webConfigRestoreDefaults', 'webConfigInvalidHost', 'webConfigInvalidLocalHost', 'webConfigInvalidPort', 'webConfigInvalidTrusted',
      'webConfigSaveFailed', 'webConfigAdminOnly', 'webConfigLastError', 'webConfigWarnings',
    ]
    expect(EN).toContain('configSectionWeb')
    expect(EN).toContain('configSectionWeb: "Web parameters"')
    expect(EN).toContain('Web 参数')
    for (const key of keys) expect(EN, key).toContain(`${key}:`)
    const suffix = { de: 'de', es: 'es', fr: 'fr', it: 'it', ja: 'ja', ko: 'ko', ru: 'ru' } as Record<string, string>
    for (const [locale, fileSuffix] of Object.entries(suffix)) {
      const content = readFileSync(new URL(`../../src/client/locales.${fileSuffix}.ts`, import.meta.url), 'utf8')
      for (const key of keys) expect(content, `${locale}:${key}`).toContain(`${key}:`)
      expect(content.length, locale).toBeGreaterThan(1000)
    }
  })
})

describe('FNOS-069 Web 参数客户端调用', () => {
  it('GET 读取并解析快照', async () => {
    const fetcher = vi.fn(async () => Response.json(snapshot()))
    vi.stubGlobal('fetch', fetcher)
    const value = await fetchDshWebConfig()
    expect(value.resolved.host).toBe('192.168.1.10')
    expect(value.resolved.sources.host).toBe('env')
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/__fnos-gateway/control/web/config')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('same-origin')
  })

  it('POST 保存提交 JSON 并带管理员写标记', async () => {
    const fetcher = vi.fn(async () => Response.json({ ...snapshot(), restarted: true, resolved: { ...snapshot().resolved, host: '10.0.0.5', sources: { host: 'config', port: 'config', trustedHosts: 'config' } } }))
    vi.stubGlobal('fetch', fetcher)
    const saved = await saveDshWebConfig({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5' })
    expect(saved.resolved.host).toBe('10.0.0.5')
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/__fnos-gateway/control/web/config')
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers['x-requested-with']).toBe('fetch')
    expect(headers['content-type']).toBe('application/json')
    expect(JSON.parse(String(init.body))).toEqual({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5' })
  })

  it('422 失败抛出带字段与回退快照的 DshWebConfigSaveError', async () => {
    const failure = {
      error: 'dsh-web-restart-failed',
      message: '保存未生效：新参数无法启动 DSH Web（boom）；已恢复原配置与旧进程',
      fields: [],
      snapshot: snapshot(),
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(failure, { status: 422 })))
    const error = await saveDshWebConfig({ webHost: '10.0.0.5' }).catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(DshWebConfigSaveError)
    const saveError = error as DshWebConfigSaveError
    expect(saveError.status).toBe(422)
    expect(saveError.code).toBe('dsh-web-restart-failed')
    expect(saveError.message).toContain('已恢复原配置')
    expect(saveError.snapshot?.resolved.host).toBe('192.168.1.10')
  })

  it('400 失败带字段级错误', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'invalid-dsh-web-config', message: '监听端口必须是 1-65535 的整数', fields: [{ field: 'webPort', code: 'invalid-port', message: '监听端口必须是 1-65535 的整数' }] }, { status: 400 })))
    const error = await saveDshWebConfig({ webPort: 'abc' }).catch((cause: unknown) => cause) as DshWebConfigSaveError
    expect(error.status).toBe(400)
    expect(error.fields[0]?.field).toBe('webPort')
  })

  it('GET 非 2xx 抛出错误', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'web-config-unavailable' }, { status: 404 })))
    await expect(fetchDshWebConfig()).rejects.toThrow('HTTP 404')
  })
})
