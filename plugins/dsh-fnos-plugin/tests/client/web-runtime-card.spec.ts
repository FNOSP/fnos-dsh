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
      trustedHosts: '192.168.1.10,10.0.0.5',
      publicUrl: '',
      tls: false,
      tlsMaterialReady: false,
      sources: { host: 'env', port: 'env', trustedHosts: 'env', publicUrl: 'default', tls: 'default' },
      defaults: { host: '192.168.1.10', port: 45678, trustedHosts: '192.168.1.10,10.0.0.5', publicUrl: '', tls: false },
      warnings: [],
    },
    config: {},
    editable: true,
    hasConfig: false,
    tls: { enabled: false, ready: false, protocol: 'http' },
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

  it('卡片提供真实值字段（含 publicUrl 与 TLS）、来源标记、保存/放弃/恢复默认与 Toast 反馈', () => {
    for (const token of ['DshInput', 'DshButton', 'DshTag', 'DshEmpty', 'DshSwitch', 'DshSelect', 'DshModal', 'FnosEmptyIllustration']) expect(CARD, token).toContain(token)
    for (const token of ['webConfigFieldHost', 'webConfigFieldPort', 'webConfigFieldTrusted', 'webConfigPublicUrl', 'webConfigTls', 'webConfigTlsSource', 'webConfigTlsSourceUpload', 'webConfigTlsSourceNas']) {
      expect(CARD, token).toContain(`t('${token}')`)
    }
    expect(CARD).toContain('SOURCE_LABEL_KEY')
    expect(CARD).toContain("t('webConfigRestoreDefaults')")
    expect(CARD).toContain("t('discard')")
    expect(CARD).toContain("t('save')")
    expect(CARD).toContain('DshWebConfigSaveError')
    expect(CARD).toContain('notifySuccess')
    expect(CARD).toContain('notifyFailure')
    expect(CARD).toContain("requestAuthorizedFileRead")
    expect(CARD).toContain("accept={TLS_FILE_ACCEPT}")
    expect(CARD).toContain("type=\"file\"")
    // 不再用 placeholder 展示默认值，也不再用内联 notice / 成功提示。
    expect(CARD).not.toContain('placeholder=')
    expect(CARD).not.toContain('webConfig-success')
    expect(CARD).not.toContain('webConfigSavedHint')
    expect(CARD).not.toContain("setError(cause.fields)")
    // 输入框直接回填 resolved 的真实值。
    expect(CARD).toContain('const values = {')
    expect(CARD).toContain('host: next.resolved.host')
    expect(CARD).toContain('port: String(next.resolved.port)')
    expect(CARD).toContain('trusted: next.resolved.trustedHosts')
    expect(CARD).toContain("publicUrl: next.resolved.publicUrl ?? ''")
    expect(CARD).toContain("tls: next.resolved.tls === true")
    // 恢复默认提交空值 + tls:false（删除菜单值与托管证书）。
    expect(CARD).toContain("submit({ webHost: '', webPort: '', trustedHosts: '', publicUrl: '', tls: false }, 'restore')")
    // 保存主按钮执行中只 loading，不叠加 disabled。
    expect(CARD).toContain("loading={action === 'save'}")
    expect(CARD).toContain("disabled={!editable || (busy && action !== 'save') || (!busy && (!dirty || tlsIncomplete))}")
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
      'webConfigPublicUrl', 'webConfigFieldPublicUrlHint', 'webConfigInvalidPublicUrl', 'webConfigTls', 'webConfigTlsHint',
      'webConfigTlsSource', 'webConfigTlsSourceUpload', 'webConfigTlsSourceNas', 'webConfigTlsSelectCert', 'webConfigTlsSelectKey',
      'webConfigTlsCertLabel', 'webConfigTlsKeyLabel', 'webConfigTlsNotSelected', 'webConfigTlsReady', 'webConfigTlsNeedPair',
      'webConfigTlsFileTooLarge', 'webConfigTlsReadFailed', 'webConfigTlsPickerTitle', 'webConfigTlsPickerRoots', 'webConfigTlsPickerBack',
      'webConfigTlsPickerEmpty', 'webConfigTlsPickerLoading', 'webConfigTlsClose', 'webConfigInvalidTls', 'webConfigRestartFailed', 'webConfigSavedToast',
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
    const fetcher = vi.fn(async () => Response.json({ ...snapshot(), restarted: true, resolved: { ...snapshot().resolved, host: '10.0.0.5', sources: { ...snapshot().resolved.sources, host: 'config', port: 'config', trustedHosts: 'config' } } }))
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


describe('FNOS-070 Web 参数新契约：publicUrl、TLS 与 NAS 授权文件读取', () => {
  it('保存请求透传 publicUrl 与 TLS PEM 字段（JSON 原文）', async () => {
    const cert = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'
    const key = '-----BEGIN PRIVATE KEY-----\nBBBB\n-----END PRIVATE KEY-----'
    const fetcher = vi.fn(async () => Response.json({ ...snapshot(), restarted: true, resolved: { ...snapshot().resolved, publicUrl: 'https://nas.example.test/', tls: true, tlsMaterialReady: true }, tls: { enabled: true, ready: true, protocol: 'https' } }))
    vi.stubGlobal('fetch', fetcher)
    const saved = await saveDshWebConfig({
      webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10',
      publicUrl: 'https://nas.example.test', tls: true, tlsCertPem: cert, tlsKeyPem: key,
    })
    expect(saved.restarted).toBe(true)
    expect(saved.resolved.tls).toBe(true)
    expect(saved.resolved.tlsMaterialReady).toBe(true)
    expect(saved.tls).toEqual({ enabled: true, ready: true, protocol: 'https' })
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toMatchObject({
      publicUrl: 'https://nas.example.test', tls: true, tlsCertPem: cert, tlsKeyPem: key,
    })
  })

  it('仅开关 TLS（沿用已托管证书）时不带 PEM；关闭时提交 tls:false', async () => {
    const fetcher = vi.fn(async () => Response.json(snapshot()))
    vi.stubGlobal('fetch', fetcher)
    await saveDshWebConfig({ tls: true })
    expect(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ tls: true })
    await saveDshWebConfig({ tls: false })
    expect(JSON.parse(String((fetcher.mock.calls[1] as unknown as [string, RequestInit])[1].body))).toEqual({ tls: false })
  })

  it('400 字段错误包含 publicUrl / tls 字段', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      error: 'invalid-dsh-web-config', message: 'invalid',
      fields: [{ field: 'publicUrl', code: 'invalid-public-url', message: 'bad' }, { field: 'tls', code: 'tls-material-required', message: 'need cert' }],
    }, { status: 400 })))
    const error = await saveDshWebConfig({ publicUrl: 'bad', tls: true }).catch((cause: unknown) => cause) as DshWebConfigSaveError
    expect(error.fields.map(field => field.field)).toEqual(['publicUrl', 'tls'])
  })

  it('requestAuthorizedFileRead：POST 同源路径、返回内容并校验大小上限', async () => {
    const { requestAuthorizedFileRead, DirectoryRequestError } = await import('../../src/client/services/authorized-directories-client.ts')
    const fetcher = vi.fn(async () => Response.json({ path: '/vol1/cert.pem', name: 'cert.pem', size: 12, content: 'CERT-CONTENT' }))
    vi.stubGlobal('fetch', fetcher)
    const result = await requestAuthorizedFileRead('/vol1/cert.pem')
    expect(result).toEqual({ path: '/vol1/cert.pem', name: 'cert.pem', size: 12, content: 'CERT-CONTENT' })
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/plugins/dsh-fnos/authorized-directories/read-file')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('same-origin')
    expect(JSON.parse(String(init.body))).toEqual({ path: '/vol1/cert.pem' })
    // 错误码原样透传（如 fnos-file-too-large），响应缺字段或超限视为无效。
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'fnos-file-too-large' }, { status: 413 })))
    await expect(requestAuthorizedFileRead('/vol1/big.pem')).rejects.toMatchObject({ code: 'fnos-file-too-large' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ path: '/vol1/x', name: 'x', size: 200 * 1024, content: 'x' })))
    const error = await requestAuthorizedFileRead('/vol1/x').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(DirectoryRequestError)
    expect((error as { code: string }).code).toBe('invalid-file-read-response')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ path: '/vol1/x', name: 'x', size: 1, content: 'x' }, { status: 403 })))
    await expect(requestAuthorizedFileRead('/vol1/x')).rejects.toMatchObject({ code: 'HTTP 403' })
  })
})
