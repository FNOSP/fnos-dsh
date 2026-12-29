import { readFileSync } from 'node:fs'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { DshWebConfigSaveError, fetchDshWebConfig, saveDshWebConfig } from '../../src/client/services/web-config-client.ts'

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
    for (const token of ['DshInput', 'DshTextArea', 'DshButton', 'DshEmpty', 'DshUpload', 'DshSelect', 'DshModal', 'FnosEmptyIllustration', 'FnosAuthorizedPicker']) expect(CARD, token).toContain(token)
    // FNOS-072：去掉独立 TLS 开关，TLS 来源直接内联在来源下拉中。
    expect(CARD).not.toContain('DshSwitch')
    for (const token of ['webConfigFieldHost', 'webConfigFieldPort', 'webConfigFieldTrusted', 'webConfigPublicUrl', 'webConfigTls', 'webConfigTlsSource', 'webConfigTlsSourceUpload', 'webConfigTlsSourceNas']) {
      expect(CARD, token).toContain(`t('${token}')`)
    }
    // FNOS-076-11：不再显示「菜单配置」来源标签；默认/环境变量/运行值来源标签保留。
    expect(CARD).toContain('SOURCE_LABEL_KEY')
    expect(CARD).toContain("if (source === 'config') return null")
    expect(CARD).not.toContain("config: 'webConfigSourceConfig'")
    expect(CARD).not.toContain('webConfigSourceConfig')
    for (const key of ['webConfigSourceEnv', 'webConfigSourceDefault', 'webConfigSourceRuntime']) {
      expect(CARD).toContain(key)
    }
    expect(CARD).toContain('{sourceTag(resolved.sources.host)}')
    expect(CARD).toContain('{sourceTag(resolved.sources.port)}')
    expect(CARD).toContain('{sourceTag(resolved.sources.trustedHosts)}')
    expect(CARD).toContain("sourceTag(resolved.sources.publicUrl ?? 'default')")
    expect(CARD).toContain("sourceTag(resolved.sources.tls ?? 'default')")
    expect(CARD).toContain("t('webConfigRestoreDefaults')")
    expect(CARD).toContain("t('discard')")
    expect(CARD).toContain("t('save')")
    expect(CARD).toContain('DshWebConfigSaveError')
    expect(CARD).toContain('notifySuccess')
    expect(CARD).toContain('notifyFailure')
    expect(CARD).toContain("requestAuthorizedFileRead")
    // FNOS-072：上传改用共享 DshUpload，不再有原生 file input。
    // FNOS-076：证书/私钥两行共用 FILE_ROW_META，分别带各自的后缀 accept。
    expect(CARD).toContain('FILE_ROW_META')
    expect(CARD).toContain("accept: TLS_CERT_ACCEPT")
    expect(CARD).toContain("accept: TLS_KEY_ACCEPT")
    expect(CARD).toContain('accept={meta.accept}')
    expect(CARD).not.toContain('<input')
    expect(CARD).not.toContain('type="file"')
    // 证书/私钥选择 NAS 文件使用新选择器：仅文件、单选、无右键菜单。
    expect(CARD).toContain('selectionMode="single"')
    expect(CARD).toContain('selectionType="file"')
    expect(CARD).toContain('allowContextMenu={false}')
    expect(CARD).toContain('showAuthorizeButton={false}')
    // 不再用 placeholder 展示默认值，也不再用内联 notice / 成功提示；唯一允许的是可信地址 textarea 的格式说明。
    expect(CARD).toContain("placeholder={t('webConfigFieldTrustedPlaceholder')}")
    expect(CARD.match(/placeholder=/g)).toHaveLength(1)
    expect(CARD).not.toContain('placeholder="')
    expect(CARD).not.toContain('webConfig-success')
    expect(CARD).not.toContain('webConfigSavedHint')
    expect(CARD).not.toContain("setError(cause.fields)")
    // FNOS-076：卡片顶部不再展示「保存后重启 DSH Web，失败自动回滚。」静态说明，
    // 失败反馈统一由 Toast 呈现（见下方保存失败分支）。
    expect(CARD).not.toContain('webConfigIntro')
    expect(CARD).not.toContain('dsh-fnos-webconfig-intro')
    expect(CARD).not.toContain('保存后重启 DSH Web')
    expect(CARD).not.toContain('失败自动回滚')
    expect(SCSS).not.toContain('.dsh-fnos-webconfig-intro')
    // 输入框直接回填 resolved 的真实值；可信访问地址按行展示（一行一个）。
    expect(CARD).toContain('const values = {')
    expect(CARD).toContain('host: next.resolved.host')
    expect(CARD).toContain('port: String(next.resolved.port)')
    expect(CARD).toContain('trusted: trustedTextFromComma(next.resolved.trustedHosts)')
    expect(CARD).toContain("publicUrl: next.resolved.publicUrl ?? ''")
    expect(CARD).toContain("const tls = next.resolved.tls === true")
    // 恢复默认提交空值 + tls:false（删除菜单值与托管证书）。
    expect(CARD).toContain("submit({ webHost: '', webPort: '', trustedHosts: '', publicUrl: '', tls: false }, 'restore')")
    // FNOS-076-09：去掉「沿用已安装的证书」，来源只剩关闭/上传/NAS；不完整判定走纯函数。
    expect(CARD).not.toContain("'keep'")
    expect(CARD).toContain('restoredTlsSource(tls, next.config.tlsSource)')
    expect(CARD).toContain('tlsSelectionIncomplete({')
    expect(CARD).toContain("webConfigTlsSourceOff")
    expect(CARD).not.toContain('webConfigTlsSourceKeep')
    // 保存主按钮执行中只 loading，不叠加 disabled。
    expect(CARD).toContain("loading={action === 'save'}")
    expect(CARD).toContain("disabled={!editable || (busy && action !== 'save') || (!busy && (!dirty || tlsIncomplete))}")
    // 本地开发态（网关标记 editable=false）不可保存，但可读。
    expect(CARD).toContain("snapshot?.editable !== false")
  })

  it('FNOS-076-12 可信访问地址改为多行输入，按行提交英文逗号，并在保存前辅助补充对外地址', () => {
    // 可信访问地址使用共享 Semi TextArea（一行一个），带说明 host[:port] 的 placeholder 与多行行数。
    expect(CARD).toContain("DshTextArea,")
    expect(CARD).toMatch(/<DshTextArea[\s\S]*?id="dsh-fnos-webconfig-trusted"[\s\S]*?value=\{trusted\}[\s\S]*?rows=\{4\}[\s\S]*?placeholder=\{t\('webConfigFieldTrustedPlaceholder'\)\}[\s\S]*?onChange=\{\(value: string\) => \{ setTrusted\(value\) \}\}/u)
    expect(CARD).not.toContain('id="dsh-fnos-webconfig-trusted"\n          value={trusted}')
    // 多行 <-> 逗号：回填用 trustedTextFromComma，提交用 trustedCommaFromText，不直接把 textarea 文本发给接口。
    expect(CARD).toContain('trusted: trustedTextFromComma(next.resolved.trustedHosts)')
    expect(CARD).toContain('trustedHosts: trustedCommaFromText(trustedText)')
    expect(CARD).not.toContain('trustedHosts: trusted.trim()')
    // 保存前检查对外访问地址的域名与端口是否覆盖；缺失时弹框确认，确认后追加并以同一次保存提交。
    expect(CARD).toContain('checkPublicUrlTrusted(publicUrl, trusted, listenerSchemeForTls(tlsEnabled))')
    expect(CARD).toContain('if (check !== undefined && !check.covered) {')
    expect(CARD).toContain('appendTrustedEntry(trusted, trustedPrompt.authority)')
    expect(CARD).toContain("t('webConfigTrustedMissingTitle')")
    expect(CARD).toContain("t('webConfigTrustedMissingBody').replace('{address}', trustedPrompt?.authority ?? '')")
    expect(CARD).toContain("okText={t('webConfigTrustedMissingConfirm')}")
    expect(CARD).toContain('onOk={confirmTrustedAddition}')
    expect(CARD).toContain("void submit(buildInput(nextTrusted), 'save')")
    // 取消补充只关闭弹框，不保存也不改动用户输入。
    expect(CARD).toContain('const closeTrustedPrompt = useCallback((): void => {\n    setTrustedPrompt(undefined)\n  }, [])')
    // 文案：九语言都有一行一个的提示、placeholder 与补充确认文案。
    for (const key of ['webConfigFieldTrustedPlaceholder', 'webConfigTrustedMissingTitle', 'webConfigTrustedMissingBody', 'webConfigTrustedMissingConfirm']) {
      expect(CARD, key).toContain(key)
    }
  })

  it('客户端服务统一走插件宿主同源代理路由，保存带 fetch 标记与同源凭据', () => {
    expect(CLIENT).not.toContain('FNOS_DSH_WEB_CONFIG_ROUTE')
    expect(CLIENT).toContain('gatewayControlUrl(FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)')
    expect(CLIENT).toContain("requestConfig('GET'")
    expect(CLIENT).toContain("requestConfig('POST'")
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

  it('FNOS-076 去掉 Web 参数顶部保存说明，失败继续用 Toast 反馈', () => {
    // 顶部说明已移除：不渲染 intro 段落、不留旧文案键与样式。
    expect(CARD).not.toContain("t('webConfigIntro')")
    expect(CARD).not.toContain('dsh-fnos-webconfig-intro')
    expect(SCSS).not.toContain('.dsh-fnos-webconfig-intro')
    // 保存/恢复失败的所有分支仍在 catch 内调用 notifyFailure（Toast），不在页面堆叠静态提示。
    // 模板字符串由字面片段拼出，避免 ESLint 把模板占位符误判为测试代码里的模板插值。
    const templateStart = 'notifyFailure(' + '`' + '$' + "{t('"
    const submitStart = CARD.indexOf('const submit = useCallback(')
    const submitEnd = CARD.indexOf('}, [action, applySnapshot, t])', submitStart)
    const submitBody = CARD.slice(submitStart, submitEnd)
    expect(submitBody).toContain('notifySuccess(')
    for (const key of ['webConfigAdminOnly', 'webConfigRestartFailed', 'webConfigSaveFailed']) {
      expect(submitBody).toContain(`${templateStart}${key}')}`)
    }
    expect(submitBody).toContain('notifyFailure(cause.message)')
    expect(submitBody).toContain("notifyFailure(t('webConfigSaveFailed'))")
    // TLS 文件读取失败的其它错误分支同样通过 Toast 提示。
    expect(CARD).toContain("notifyFailure(code === 'fnos-file-too-large' ? t('webConfigTlsFileTooLarge') : t('webConfigTlsReadFailed'))")
    expect(CARD).toContain("notifyFailure(t('webConfigTlsReadFailed'))")
    expect(CARD).not.toContain("role=\"alert\"")
  })

  it('英文/中文/其余七种语言都有全部新增键', async () => {
    const keys = [
      'configSectionWeb', 'webConfigFieldHost', 'webConfigFieldHostHint', 'webConfigFieldPort', 'webConfigFieldPortHint',
      'webConfigFieldTrusted', 'webConfigFieldTrustedHint', 'webConfigFieldTrustedPlaceholder',
      'webConfigTrustedMissingTitle', 'webConfigTrustedMissingBody', 'webConfigTrustedMissingConfirm',
      'webConfigLoading', 'webConfigUnavailableTitle', 'webConfigUnavailableHint', 'webConfigSaved', 'webConfigRestored', 'webConfigSavedHint',
      'webConfigRestoreDefaults', 'webConfigInvalidHost', 'webConfigInvalidLocalHost', 'webConfigInvalidPort', 'webConfigInvalidTrusted',
      'webConfigSaveFailed', 'webConfigAdminOnly', 'webConfigLastError', 'webConfigWarnings',
      'webConfigPublicUrl', 'webConfigFieldPublicUrlHint', 'webConfigInvalidPublicUrl', 'webConfigTls', 'webConfigTlsHint',
      'webConfigTlsSource', 'webConfigTlsSourceUpload', 'webConfigTlsSourceNas', 'webConfigTlsSourceOff', 'webConfigTlsSelectCert', 'webConfigTlsSelectKey',
      'webConfigTlsCertLabel', 'webConfigTlsKeyLabel', 'webConfigTlsNotSelected', 'webConfigTlsNeedPair',
      'webConfigTlsFileTooLarge', 'webConfigTlsReadFailed', 'webConfigTlsPickerRoots', 'webConfigTlsPickerBack',
      'webConfigTlsPickerEmpty', 'webConfigTlsPickerLoading', 'webConfigTlsClose', 'webConfigInvalidTls', 'webConfigRestartFailed', 'webConfigSavedToast',
    ]
    expect(EN).toContain('configSectionWeb')
    expect(EN).toContain('configSectionWeb: "Web parameters"')
    expect(EN).toContain('Web 参数')
    for (const key of keys) expect(EN, key).toContain(`${key}:`)
    // 旧顶部说明的键与中文文案在九语言中全部移除。
    const zh = EN.slice(EN.indexOf('export const zh'))
    for (const content of [EN, zh]) {
      expect(content).not.toContain('webConfigIntro')
      expect(content).not.toContain('保存后重启 DSH Web，失败自动回滚。')
    }
    expect(EN).not.toContain('Saving restarts DSH Web. Failed changes roll back automatically.')
    // 九种语言的 placeholder 都说明「一行一个 host[:port]」，且 hint 不再说逗号分隔。
    expect(EN).not.toContain('Comma-separated host or host:port')
    expect(EN).not.toContain('逗号分隔；不带协议或路径')
    expect(EN).not.toContain('entries separated by commas')
    expect(EN).not.toContain('host 或 host:port，逗号分隔')
    const suffix = { de: 'de', es: 'es', fr: 'fr', it: 'it', ja: 'ja', ko: 'ko', ru: 'ru' } as Record<string, string>
    for (const [locale, fileSuffix] of Object.entries(suffix)) {
      const content = readFileSync(new URL(`../../src/client/locales.${fileSuffix}.ts`, import.meta.url), 'utf8')
      for (const key of keys) expect(content, `${locale}:${key}`).toContain(`${key}:`)
      expect(content).not.toContain('webConfigIntro')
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
    // FNOS-076：非网关页面走宿主同源代理；网关环境仍直连网关控制接口（见 dshWebConfigRequestUrl 用例）。
    expect(url).toBe('/plugins/dsh-fnos/web-config')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('same-origin')
  })

  it('POST 保存提交 JSON 并带管理员写标记', async () => {
    const fetcher = vi.fn(async () => Response.json({ ...snapshot(), restarted: true, resolved: { ...snapshot().resolved, host: '10.0.0.5', sources: { ...snapshot().resolved.sources, host: 'config', port: 'config', trustedHosts: 'config' } } }))
    vi.stubGlobal('fetch', fetcher)
    const saved = await saveDshWebConfig({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5' })
    expect(saved.resolved.host).toBe('10.0.0.5')
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/plugins/dsh-fnos/web-config')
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


describe('FNOS-076-10 非网关保存：宿主 202 受理后轮询最终结果', () => {
  const OP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  function fastClock() {
    let clock = 0
    return {
      sleep: vi.fn(async (ms: number) => { clock += ms }),
      now: vi.fn(() => clock),
    }
  }
  function operation(state: 'pending' | 'succeeded' | 'failed', extra: Record<string, unknown> = {}): Response {
    return Response.json({ operationId: OP, state, status: state === 'pending' ? 202 : state === 'succeeded' ? 200 : 422, ...extra })
  }
  const accepted = (): Response => Response.json({ ok: true, accepted: true, operationId: OP, action: 'gateway-async' }, { status: 202 })

  it('POST 收到 202 + operationId 后轮询同源代理，pending 后 succeeded 返回新快照', async () => {
    const saved = { ...snapshot(), restarted: true, resolved: { ...snapshot().resolved, host: '10.0.0.5', port: 50001, sources: { ...snapshot().resolved.sources, host: 'config', port: 'config' } } }
    const responses: Response[] = [accepted(), operation('pending'), operation('succeeded', { snapshot: saved })]
    const fetcher = vi.fn(async (_input: string, _init: RequestInit) => responses.shift()!)
    vi.stubGlobal('fetch', fetcher)
    const clock = fastClock()
    const result = await saveDshWebConfig({ webHost: '10.0.0.5' }, { pollIntervalMs: 10, timeoutMs: 1000, requestTimeoutMs: 100, sleep: clock.sleep, now: clock.now })
    expect(result.resolved.host).toBe('10.0.0.5')
    expect(result.restarted).toBe(true)
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/plugins/dsh-fnos/web-config',
      `/plugins/dsh-fnos/web-config?operation=${OP}`,
      `/plugins/dsh-fnos/web-config?operation=${OP}`,
    ])
    const [, init] = fetcher.mock.calls[1] as unknown as [string, RequestInit]
    expect(init).toMatchObject({ method: 'GET', credentials: 'same-origin', cache: 'no-store' })
    expect((init.headers as Record<string, string>)['x-requested-with']).toBe('fetch')
    expect(clock.sleep).toHaveBeenCalledTimes(2)
  })

  it('重启过渡期 404、502、503、HTML、非 JSON 与网络错误都继续轮询，最终成功', async () => {
    const saved = { ...snapshot(), restarted: true }
    const responses: Array<Response | Error> = [
      accepted(),
      new Response('<html>404</html>', { status: 404 }),
      new Response('bad gateway', { status: 502 }),
      new Response('unavailable', { status: 503 }),
      new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
      operation('pending'),
      new TypeError('fetch failed'),
      operation('pending'),
    ]
    let finalDelivered = false
    const fetcher = vi.fn(async () => {
      if (finalDelivered) return operation('succeeded', { snapshot: saved })
      const next = responses.shift()
      if (next instanceof Error) throw next
      if (next === undefined) { finalDelivered = true; return operation('succeeded', { snapshot: saved }) }
      return next
    })
    vi.stubGlobal('fetch', fetcher)
    const clock = fastClock()
    const result = await saveDshWebConfig({ webHost: '10.0.0.5' }, { pollIntervalMs: 10, timeoutMs: 5000, requestTimeoutMs: 100, sleep: clock.sleep, now: clock.now })
    expect(result.restarted).toBe(true)
    expect(clock.sleep).toHaveBeenCalledTimes(8)
  })

  it('最终 failed 422 抛带回退快照的 DshWebConfigSaveError；400 带字段错误', async () => {
    let clock = fastClock()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(accepted())
      .mockResolvedValueOnce(operation('failed', {
        error: 'dsh-web-restart-failed',
        message: '保存未生效：新参数无法启动 DSH Web（boom）；已恢复原配置与旧进程',
        fields: [],
        snapshot: snapshot(),
      })))
    const failed = await saveDshWebConfig({ webHost: '10.0.0.5' }, { pollIntervalMs: 10, timeoutMs: 1000, requestTimeoutMs: 100, sleep: clock.sleep, now: clock.now }).catch((cause: unknown) => cause)
    expect(failed).toBeInstanceOf(DshWebConfigSaveError)
    expect(failed).toMatchObject({ status: 422, code: 'dsh-web-restart-failed' })
    expect((failed as DshWebConfigSaveError).snapshot?.resolved.host).toBe('192.168.1.10')

    clock = fastClock()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(accepted())
      .mockResolvedValueOnce(operation('failed', {
        error: 'invalid-dsh-web-config', message: 'invalid', status: 400, fields: [{ field: 'webPort', code: 'invalid-port', message: 'bad port' }], snapshot: snapshot(),
      })))
    const invalid = await saveDshWebConfig({ webPort: 'bad' }, { pollIntervalMs: 10, timeoutMs: 1000, requestTimeoutMs: 100, sleep: clock.sleep, now: clock.now }).catch((cause: unknown) => cause)
    expect(invalid).toBeInstanceOf(DshWebConfigSaveError)
    expect(invalid).toMatchObject({ status: 400, code: 'invalid-dsh-web-config' })
    expect((invalid as DshWebConfigSaveError).fields[0]?.field).toBe('webPort')
  })

  it('始终 pending 或查不到结果时超时抛可读错误，绝不返回假成功', async () => {
    const clock = fastClock()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(accepted())
      .mockImplementation(async () => operation('pending')))
    await expect(saveDshWebConfig({ webHost: '10.0.0.5' }, { pollIntervalMs: 10, timeoutMs: 35, requestTimeoutMs: 10, sleep: clock.sleep, now: clock.now }))
      .rejects.toMatchObject({ code: 'web-config-save-timeout', status: 504 })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(accepted())
      .mockResolvedValueOnce(new Response('gone', { status: 404 }))
      .mockResolvedValueOnce(new Response('retry', { status: 503 }))
      .mockResolvedValue(operation('pending')))
    let second = 0
    const sleep2 = vi.fn(async (ms: number) => { second += ms })
    const error = await saveDshWebConfig({ webHost: '10.0.0.5' }, { pollIntervalMs: 10, timeoutMs: 30, requestTimeoutMs: 10, sleep: sleep2, now: () => second }).catch((cause: unknown) => cause) as DshWebConfigSaveError
    expect(error.code).toBe('web-config-save-timeout')
    expect(error.message).toContain('确认保存结果超时')
  })

  it('同步 200 快照与同步 4xx 不进入轮询；202 缺 operationId 也不假成功', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...snapshot(), restarted: true })))
    const direct = await saveDshWebConfig({ webHost: '10.0.0.5' })
    expect(direct.restarted).toBe(true)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'invalid-dsh-web-config', message: 'bad', fields: [{ field: 'webHost', code: 'invalid-host', message: 'bad' }] }, { status: 400 })))
    await expect(saveDshWebConfig({ webHost: 'bad' })).rejects.toMatchObject({ status: 400, code: 'invalid-dsh-web-config' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ accepted: true }, { status: 202 })))
    await expect(saveDshWebConfig({ webHost: '10.0.0.5' })).rejects.toThrow('invalid-web-config-response')
  })
})

describe('FNOS-072 共享上传组件与 TLS 来源化', () => {
  it('共享包导出 DshUpload 且插件卡片通过它上传，不再直引上游 Semi', async () => {
    const facade = readFileSync(new URL('../../../../packages/dsh-semi-ui/src/components.ts', import.meta.url), 'utf8')
    expect(facade).toContain("export { default as DshUpload } from '@douyinfe/semi-ui/lib/es/upload/index'")
    expect(CARD).not.toContain('@douyinfe/semi-ui')
    expect(CARD).not.toContain('@douyinfe/semi-icons')
    expect(CARD).toContain('<DshUpload')
    expect(CARD).toContain('customRequest=')
    expect(CARD).toContain('showUploadList={false}')
    // 旧的手写 NAS 选择弹框列表已删除，复用通用选择器。
    expect(CARD).not.toContain('webConfigTlsPickerRoots')
    expect(CARD).not.toContain('webConfigTlsPickerBack')
    expect(CARD).not.toContain('dsh-fnos-webconfig-picker-list')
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

describe('FNOS-072 选择器组件、工作区入口与 Docker 可信地址过滤的行为契约（新增部分）', () => {
  const PICKER = readFileSync(new URL('../../src/components/FnosAuthorizedPicker.tsx', import.meta.url), 'utf8')
  const ADAPTER = readFileSync(new URL('../../src/components/FnosAuthorizedPathPicker.tsx', import.meta.url), 'utf8')
  const WORKSPACE = readFileSync(new URL('../../src/client/shortcuts/workspace-authorized-shortcut.ts', import.meta.url), 'utf8')
  const BUTTON = readFileSync(new URL('../../src/components/FnosInputPickerButton.tsx', import.meta.url), 'utf8')

  it('独立选择器组件不依赖会话输入业务', () => {
    const imports = PICKER.slice(0, PICKER.indexOf('type Translate'))
    for (const forbidden of ['useInput', 'inputActions', 'insertReferences', 'PickerOpenStore', 'FnosInputReference', 'usePickerOpen', 'reconcileFnosOperationOccurrences', 'picker-store.ts', 'conversation/client']) {
      expect(imports, forbidden).not.toContain(forbidden)
      expect(PICKER, forbidden).not.toContain(forbidden)
    }
    // 会话适配层才持有会话交互。
    expect(ADAPTER).toContain('useInput')
    expect(ADAPTER).toContain('usePickerOpen')
    expect(ADAPTER).toContain('reconcileFnosOperationOccurrences')
    expect(ADAPTER).toContain('insertReferences')
  })

  it('选择器 props 覆盖宽高、模式、类型、后缀、授权按钮、右键开关与事件；名称不再由调用方覆盖', () => {
    for (const prop of ['width?: number | string', 'height?: number | string', "selectionMode?: FnosAuthorizedPickerSelectionMode", "selectionType?: FnosAuthorizedPickerSelectionType", 'allowedExtensions?: readonly string[]', 'showAuthorizeButton?: boolean', 'allowContextMenu?: boolean', 'onChange?: (paths: string[]) => void', 'onSelect?: (selection: FnosAuthorizedPickerSelection) => void']) {
      expect(PICKER, prop).toContain(prop)
    }
    // 组件名固定为 FnosAuthorizedPicker（中文名：飞牛授权picker组件），名称只取 inputPickerTitle。
    expect(PICKER).not.toContain('title?: ReactNode')
    expect(PICKER).not.toContain('ariaLabel?: string')
    expect(PICKER).not.toMatch(/<FnosAuthorizedPicker[\s\S]*?\stitle=/u)
    expect(PICKER).not.toContain('ariaLabel')
    // 弹框自带的标题（删除确认、新建、重命名）仍保留，与选择器显示名无关。
    expect(PICKER).toContain("title={t('deleteDialogTitle')}")
    expect(PICKER).toContain("title={t('renameDialogTitle')}")
    for (const source of [PICKER, ADAPTER, WORKSPACE, CARD]) {
      expect(source).not.toContain('webConfigTlsPickerTitle')
      expect(source).not.toContain("t('inputPicker')")
    }
    expect(PICKER).toContain("aria-label={t('inputPickerTitle')}")
    expect(PICKER).toContain("<span className=\"dsh-fnos-path-panel-title\">{t('inputPickerTitle')}</span>")
    // 工作区入口图标自身保留入口说明气泡；只要求传给选择器的 props 不再覆盖名称。
    expect(WORKSPACE).toMatch(/title: t\('workspaceAuthorized'\)/u)
    expect(WORKSPACE).not.toMatch(/createElement\(FnosAuthorizedPicker,\s*\{\s*t,\s*title:/u)
    expect(CARD).toContain('title={t(\'inputPickerTitle\')}')
    // 触发器也统一为同一个可见名称。
    expect(BUTTON).toContain("title={t('inputPickerTitle')}")
    expect(BUTTON).toContain("aria-label={t('inputPickerTitle')}")
    expect(PICKER).toContain('showAuthorizeButton = true')
    expect(PICKER).toContain('allowContextMenu = true')
    expect(PICKER).toContain("selectionMode = 'single'")
    expect(PICKER).toContain("selectionType = 'both'")
    expect(PICKER).toContain("selectionMode = 'single'")
    expect(PICKER).toContain('onChange?.(nextPaths)')
    expect(PICKER).toContain('onSelect?.({ path: entry.path')
    expect(PICKER).toContain('applyPickerSelection')
    expect(PICKER).toContain('isPickerEntrySelectable')
    // FNOS-076：授权按钮只在网关环境（含无宿主桥的 NAS Web 独立页）显示，非网关隐藏。
    expect(PICKER).toContain('const canManageDirectories = isFnosGatewayEnvironment()')
    expect(PICKER).toContain('{showAuthorizeButton && canManageDirectories ? (')
    // 右键菜单只由 allowContextMenu 控制；关闭时不传 onContextMenu 且不挂长按监听。
    expect(PICKER).toContain('const allowsContextMenu = allowContextMenu')
    expect(PICKER).toContain('{...(allowsContextMenu ? { onContextMenu: handleContextMenu } : {})}')
    expect(PICKER).toContain('if (!allowsContextMenu) return')
    expect(PICKER).toContain("if (environment !== 'nas-app') return")
    // FNOS-076：嵌套使用 props 隐藏外层投影与标题栏。
    expect(PICKER).toContain('hideShadow?: boolean')
    expect(PICKER).toContain('hideHeader?: boolean')
    expect(PICKER).toContain('hideShadow = false')
    expect(PICKER).toContain('hideHeader = false')
    expect(PICKER).toContain("hideShadow ? 'dsh-fnos-picker--flat' : undefined")
    expect(PICKER).toContain('{hideHeader ? null : (')
  })

  it('选择类型与后缀的 disabled 规则：纯函数行为与规则完整', async () => {
    const { isPickerEntrySelectable, normalizeAllowedExtensions } = await import('../../src/client/input-references/picker-selection.ts')
    const dir = { kind: 'directory' as const, path: '/vol1/certs' }
    const pem = { kind: 'file' as const, path: '/vol1/certs/server.PEM' }
    const key = { kind: 'file' as const, path: '/vol1/certs/server.key' }
    expect(isPickerEntrySelectable(dir, 'folder', [])).toBe(true)
    expect(isPickerEntrySelectable(dir, 'file', ['.pem'])).toBe(false)
    expect(isPickerEntrySelectable(pem, 'folder', [])).toBe(false)
    expect(isPickerEntrySelectable(pem, 'file', ['.pem'])).toBe(true)
    expect(isPickerEntrySelectable(pem, 'both', ['pem'])).toBe(true)
    expect(isPickerEntrySelectable(key, 'file', ['.pem', '.crt', '.cer'])).toBe(false)
    expect(isPickerEntrySelectable(key, 'file', ['.pem', '.key'])).toBe(true)
    expect(isPickerEntrySelectable(dir, 'both', ['.pem'])).toBe(true)
    expect(normalizeAllowedExtensions([' PEM ', '.Key', ''])).toEqual(['.pem', '.key'])
    expect(normalizeAllowedExtensions(undefined)).toEqual([])
    // 组件内使用该纯规则与规范化函数；树整理规则在 picker-tree.ts 的纯函数里单独单测。
    expect(PICKER).toContain("from '../client/input-references/picker-selection.ts'")
    expect(PICKER).toContain('normalizeAllowedExtensions(allowedExtensions)')
    expect(PICKER).toContain('applyPickerSelection(')
    const tree = readFileSync(new URL('../../src/client/input-references/picker-tree.ts', import.meta.url), 'utf8')
    expect(tree).toContain("if (selectionType === 'folder' && entry?.kind === 'file') return []")
    expect(tree).toContain("const disabled = !selectable && !(entry?.kind === 'directory' && selectionType === 'file')")
    expect(tree).toContain('children: applyPickerSelection(node.children')
  })

  it('非网关右键可用：菜单按 allowContextMenu 显示，只隐藏依赖 SDK/宿主桥的「打开」，复制使用可降级的剪贴板写入', () => {
    // 右键菜单不再受网关判据限制：allowContextMenu 单独控制（工作区、会话均传 true）。
    expect(PICKER).toContain('const allowsContextMenu = allowContextMenu')
    expect(PICKER).not.toMatch(/const allowsContextMenu\s*=\s*[^\n]*isFnosGatewayEnvironment/u)
    expect(PICKER).toContain('{allowsContextMenu && contextMenu !== undefined ? createPortal(')
    // 「打开」依赖 fnOS 宿主桥 / SDK，仅在 nas-iframe、nas-app 渲染；非网关与 nas-web 隐藏。
    const openBlock = PICKER.slice(PICKER.indexOf('{showsFileManagerEntry && ('), PICKER.indexOf('{contextMenu.removable ? ('))
    expect(openBlock.length).toBeGreaterThan(0)
    expect(openBlock).toContain('openFromContextMenu()')
    expect(PICKER).toContain("const showsFileManagerEntry = showsFnosFileManagerEntry(environment)")
    expect(WORKSPACE).toContain('allowContextMenu: true')
    expect(ADAPTER).toContain('allowContextMenu')
    // 非网关不再提供网关专属的「新增授权」，但重命名/新建/删除/复制仍留在菜单里。
    expect(PICKER).toContain('{showAuthorizeButton && canManageDirectories ? (')
    for (const action of ['renameFromContextMenu', "createFromContextMenu('directory')", "createFromContextMenu('file')", 'copyFullPath()', 'confirmDeleteFromContextMenu()']) {
      expect(PICKER, action).toContain(action)
    }
    // 复制路径走共享 writeClipboard（剪贴板 API 不可用时回退），不再直接解引用 navigator.clipboard。
    expect(PICKER).toContain("import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'")
    expect(PICKER).toContain('const copied = await writeClipboard(target.path)')
    expect(PICKER).not.toContain('navigator.clipboard.writeText(target.path)')
  })

  it('会话面板复用通用组件：多选、授权按钮、右键菜单开启，滚动与展开状态由适配层保留', () => {
    expect(ADAPTER).toContain('<FnosAuthorizedPicker')
    expect(ADAPTER).toContain('selectionMode="multiple"')
    expect(ADAPTER).toContain('showAuthorizeButton')
    expect(ADAPTER).toContain('allowContextMenu')
    expect(ADAPTER).toContain('reloadSignal')
    expect(ADAPTER).toContain('expandedKeys={expandedKeys}')
    expect(ADAPTER).toContain('onFloatingChange={setFloatingOpen}')
    expect(ADAPTER).toContain('scrollTopRef.current')
    expect(ADAPTER).not.toContain('pickAuthorizedDirectory')
    expect(ADAPTER).not.toContain('deleteAuthorizedEntry')
  })

  it('工作区入口改用新选择器并保持官方路径回填与提交', () => {
    expect(WORKSPACE).toContain('FnosAuthorizedPicker')
    expect(WORKSPACE).toContain("selectionMode: 'single'")
    expect(WORKSPACE).toContain("selectionType: 'folder'")
    expect(WORKSPACE).toContain('fillAfterOpening(dialog, selection.path)')
    expect(WORKSPACE).toContain('createPortal')
    expect(WORKSPACE).toContain('onMouseDown')
    expect(WORKSPACE).toContain('event.preventDefault()')
    expect(WORKSPACE).toContain('zIndex: WORKSPACE_PICKER_Z_INDEX')
    expect(WORKSPACE).toContain('onFloatingChange: setFloatingOpen')
    expect(WORKSPACE).not.toContain('DshDropdown')
    expect(WORKSPACE).not.toContain('DshTypography')
    expect(WORKSPACE).not.toContain('installSemiDshTheme')
    // 官方目录流程不被替换。
    // 官方目录流程不被替换（注释里提到也不允许代码调用）。
    expect(WORKSPACE.replace(/\/\*[\s\S]*?\*\//gu, '')).not.toContain('directoryFlow')
  })

  it('TLS 来源化：不再有独立开关，证书与私钥选择分别按后缀过滤且禁用右键', () => {
    expect(CARD).not.toContain('DshSwitch')
    expect(CARD).not.toContain('const [tlsEnabled')
    expect(CARD).toContain("import { restoredTlsSource, tlsSelectionIncomplete, tlsSourceForSave, type TlsSource }")
    expect(CARD).not.toContain("'keep'")
    expect(CARD).toContain('const tlsEnabled = tlsSource !== \'off\'')
    expect(CARD).toContain('TLS_CERT_EXTENSIONS = [\'.pem\', \'.crt\', \'.cer\'] as const')
    expect(CARD).toContain('TLS_KEY_EXTENSIONS = [\'.pem\', \'.key\'] as const')
    expect(CARD).toContain('allowedExtensions={pickerTarget === \'cert\' ? TLS_CERT_EXTENSIONS : TLS_KEY_EXTENSIONS}')
    expect(CARD).toContain('allowContextMenu={false}')
    expect(CARD).toContain('selectionMode="single"')
    expect(CARD).toContain('selectionType="file"')
    // 去掉沿用项后，旧配置默认按上传恢复且仍可复用已有托管材料。
    expect(CARD).toContain('restoredTlsSource(tls, next.config.tlsSource)')
    expect(CARD).toContain('hasExistingTls')
    const sourceOptions = CARD.slice(CARD.indexOf('optionList={['), CARD.indexOf('onChange={(value) => {', CARD.indexOf('optionList={[')))
    expect(sourceOptions).not.toContain("value: 'keep'")
    expect(sourceOptions).not.toContain('webConfigTlsSourceKeep')
    expect(sourceOptions).toContain("value: 'upload'")
    expect(sourceOptions).toContain("value: 'nas'")
    expect(sourceOptions).toContain("value: 'off'")
    expect(sourceOptions.trim().startsWith("optionList={[")).toBe(true)
    expect(sourceOptions.indexOf("value: 'upload'")).toBeLessThan(sourceOptions.indexOf("value: 'nas'"))
    expect(sourceOptions.indexOf("value: 'nas'")).toBeLessThan(sourceOptions.indexOf("value: 'off'"))
    // 切换来源或关闭时清空已选文件，不残留到其它来源。
    expect(CARD).toContain('setTlsSource(next)\n              resetSelection()')
    // DshUpload 使用 customRequest 本地读取，不向服务器 POST。
    expect(CARD).toContain('customRequest={({ fileInstance, onSuccess, onError }) => {')
    expect(CARD).toContain('showUploadList={false}')
    expect(CARD).toContain('limit={1}')
  })

  it('九种语言保留 TLS 来源关闭/上传/NAS 文案并删除沿用与已安装提示键', () => {
    expect(EN).toContain('webConfigTlsSourceOff: "Disabled"')
    expect(EN).toContain('webConfigTlsSourceUpload: "Upload from computer"')
    expect(EN).toContain('webConfigTlsSourceNas: "NAS authorized folder"')
    expect(EN).toContain('webConfigTlsSourceOff: "关闭"')
    expect(EN).toContain('webConfigTlsSourceUpload: "从电脑上传"')
    expect(EN).not.toContain('webConfigTlsSourceKeep')
    expect(EN).not.toContain('webConfigTlsReady')
    expect(EN).toContain('webConfigTlsSourceOff: "关闭"')
    for (const suffix of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'ru']) {
      const content = readFileSync(new URL(`../../src/client/locales.${suffix}.ts`, import.meta.url), 'utf8')
      expect(content, suffix).toContain('webConfigTlsSourceOff:')
      expect(content, suffix).toContain('webConfigTlsSourceUpload:')
      expect(content, suffix).toContain('webConfigTlsSourceNas:')
      expect(content, suffix).not.toContain('webConfigTlsSourceKeep')
      expect(content, suffix).not.toContain('webConfigTlsReady:')
    }
  })
})

describe('FNOS-076 Web 参数全环境读取与只读提示', () => {
  it('请求地址按环境切换：网关环境按 base 解析宿主代理，非网关走宿主代理；不再直连网关控制接口', async () => {
    const { dshWebConfigRequestUrl } = await import('../../src/client/services/web-config-client.ts')
    expect(dshWebConfigRequestUrl(true)).toBe('/plugins/dsh-fnos/web-config')
    expect(dshWebConfigRequestUrl(false)).toBe('/plugins/dsh-fnos/web-config')
    vi.stubGlobal('document', { querySelector: () => ({ href: 'http://nas.local:5666/app/fn-deepseek-harness/' }) })
    expect(dshWebConfigRequestUrl(true)).toBe('http://nas.local:5666/app/fn-deepseek-harness/plugins/dsh-fnos/web-config')
  })

  it('卡片在只读环境显示只读提示，来源含 runtime，保存/恢复/放弃仍按 editable 禁用；九语言移除「菜单配置」键', () => {
    expect(CARD).toContain('SOURCE_LABEL_KEY')
    expect(CARD).toContain("runtime: 'webConfigSourceRuntime'")
    expect(CARD).toContain("t('webConfigReadonlyHint')")
    expect(CARD).toContain('editable ? null : (')
    for (const key of ['webConfigReadonlyHint', 'webConfigSourceEnv', 'webConfigSourceDefault', 'webConfigSourceRuntime']) {
      expect(EN, key).toContain(`${key}:`)
    }
    for (const suffix of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'ru']) {
      const content = readFileSync(new URL(`../../src/client/locales.${suffix}.ts`, import.meta.url), 'utf8')
      for (const key of ['webConfigReadonlyHint', 'webConfigSourceEnv', 'webConfigSourceDefault', 'webConfigSourceRuntime']) {
        expect(content, `${suffix}:${key}`).toContain(`${key}:`)
      }
    }
    expect(EN).toContain('webConfigReadonlyHint: "只读预览')
    expect(EN).toContain('webConfigSourceRuntime: "实时运行值"')
    for (const content of [EN, ...['de', 'es', 'fr', 'it', 'ja', 'ko', 'ru'].map(suffix => readFileSync(new URL(`../../src/client/locales.${suffix}.ts`, import.meta.url), 'utf8'))]) {
      expect(content).not.toContain('webConfigSourceConfig')
      expect(content).not.toContain('菜单配置')
      expect(content).not.toContain('"Menu setting"')
    }
    // 中文块也在 locales.ts 中，检查整份文件不含旧键与旧文案。
    expect(EN).not.toContain('webConfigSourceConfig')
    expect(EN).not.toContain('菜单配置')
    expect(EN).not.toContain('"Menu setting"')
  })

  it('上传/选择后显示文件路径：NAS 用语义化路径，上传显示完整托管语义路径，不再显示「未选择」或多余提示', () => {
    expect(CARD).toContain('entry.semanticPath || result.name')
    expect(CARD).toContain('setCert({ path: shownPath, content: result.content })')
    expect(CARD).toContain('setKey({ path: shownPath, content: result.content })')
    // 上传成功后不再把本地 file.name 当展示路径，使用托管目标语义路径。
    expect(CARD).not.toContain('setCert({ path: file.name, content })')
    expect(CARD).not.toContain('setKey({ path: file.name, content })')
    expect(CARD).toContain('tlsManagedDisplayPaths(snapshot?.tlsManaged')
    expect(CARD).toContain('const shownPath = managedDisplay?.[target] ?? file.name')
    expect(CARD).toContain('const shownPath = selectedFile?.path ?? (hasExistingTls ? managedDisplay?.[target] : undefined)')
    // 哪怕已有已选/已保存文件，上传与 NAS 选择按钮都不受 cert/key 是否已存在的影响，可继续替换。
    expect(CARD).toContain('disabled={busy || !editable}')
    expect(CARD).not.toContain('disabled={busy || !editable || cert !== undefined')
    expect(CARD).not.toContain('disabled={busy || !editable || key !== undefined')
    expect(CARD).toContain('showUploadList={false}')
    expect(CARD).toContain('setPickerTarget(target)')
    expect(CARD).toContain('dsh-fnos-webconfig-file-path')
    expect(CARD).toContain('shownPath === undefined ? null : (')
    expect(CARD).not.toContain("t('webConfigTlsNotSelected')")
    // 红框区域的提示文案（PEM 说明与成对提示）不再渲染。
    expect(CARD).not.toContain("t('webConfigTlsNeedPair')")
    expect(CARD).not.toContain('webConfigTlsNeedPair')
    // 去掉沿用项后，上传/NAS 行下方也不再渲染任何说明文案。
    const nasRows = CARD.slice(CARD.indexOf('className="dsh-fnos-webconfig-files"'), CARD.indexOf('dsh-fnos-webconfig-actions'))
    expect(nasRows).not.toContain('webConfigTlsHint')
    expect(nasRows).not.toContain('webConfigTlsReady')
    expect(nasRows).not.toContain('webConfigTlsNeedPair')
    expect(nasRows).not.toContain('webConfigTlsNotSelected')
    expect(CARD).not.toContain('dsh-fnos-webconfig-tls-warn')
    for (const cls of ['dsh-fnos-webconfig-file-path', 'dsh-fnos-webconfig-readonly']) {
      expect(SCSS, cls).toContain(`.${cls}`)
    }
    // 路径 Tooltip 单行展示：专用类 + nowrap，不沿用 Semi 默认 240px 折行。
    expect(CARD).toContain('className="dsh-fnos-webconfig-path-tip"')
    expect(SCSS).toContain('.semi-tooltip-wrapper.dsh-fnos-webconfig-path-tip')
    const tip = /\.semi-tooltip-wrapper\.dsh-fnos-webconfig-path-tip \{([^}]*)\}/u.exec(SCSS)?.[1] ?? ''
    expect(tip).toMatch(/white-space:\s*nowrap;/u)
    expect(tip).toMatch(/max-width:\s*calc\(100vw - 24px\);/u)
    expect(tip).toMatch(/overflow-wrap:\s*normal;/u)
    // 嵌套在弹框内的证据选择器去掉外层阴影与标题栏。
    expect(CARD).toContain('hideShadow')
    expect(CARD).toContain('hideHeader')
    expect(SCSS).toContain('.dsh-fnos-picker--flat')
  })

  it('禁用样式只落在不可选条目文字，不落在展开/收起图标；工作区入口右键（button=2）不被拦住', () => {
    const treeBlock = SCSS.slice(SCSS.lastIndexOf('.dsh-fnos-path-panel-tree {'))
    const disabledRule = /\.semi-tree-option\.semi-tree-option-disabled\s*>\s*\.semi-tree-option-label\s*\{\s*cursor:\s*not-allowed;/u
    expect(treeBlock).toMatch(disabledRule)
    // 不能再整行设 not-allowed，否则目录的展开图标也会被一起套上禁用光标/样式。
    expect(treeBlock).not.toMatch(/\.semi-tree-option\.semi-tree-option-disabled\s*\{\s*cursor:\s*not-allowed;/u)
    // 禁用规则不得指向展开/收起图标（目录在只选文件模式下保持正常颜色与指针）。
    expect(treeBlock).not.toMatch(/\.semi-tree-option\.semi-tree-option-disabled\s*>\s*\.semi-tree-option-expand-icon/u)
    // 纯规则保证只选文件时目录节点永远不带 disabled。
    const tree = readFileSync(new URL('../../src/client/input-references/picker-tree.ts', import.meta.url), 'utf8')
    expect(tree).toContain("const disabled = !selectable && !(entry?.kind === 'directory' && selectionType === 'file')")
    const workspace = readFileSync(new URL('../../src/client/shortcuts/workspace-authorized-shortcut.ts', import.meta.url), 'utf8')
    expect(workspace).toContain('if (event.button !== 0) return')
    const style = workspace.slice(workspace.indexOf('onMouseDown'), workspace.indexOf('onMouseDown') + 500)
    expect(style.indexOf('event.button !== 0')).toBeLessThan(style.indexOf('event.preventDefault()'))
    expect(workspace).toContain("allowContextMenu: true")
  })
})

describe('FNOS-076-09 TLS 来源记忆、替换与托管路径展示', () => {
  it('来源状态纯函数：旧配置默认上传、无 TLS 为关闭、NAS 原样恢复', async () => {
    const { restoredTlsSource, tlsSelectionIncomplete, tlsSourceForSave } = await import('../../src/client/services/tls-source-state.ts')
    expect(restoredTlsSource(false, undefined)).toBe('off')
    expect(restoredTlsSource(false, 'nas')).toBe('off')
    expect(restoredTlsSource(true, 'nas')).toBe('nas')
    expect(restoredTlsSource(true, 'upload')).toBe('upload')
    // 旧配置没有 tlsSource：默认上传（不再出现 keep），已有托管材料继续复用。
    expect(restoredTlsSource(true, undefined)).toBe('upload')
    expect(tlsSelectionIncomplete({ enabled: false, hasExisting: false, hasCert: false, hasKey: false })).toBe(false)
    expect(tlsSelectionIncomplete({ enabled: true, hasExisting: true, hasCert: false, hasKey: false })).toBe(false)
    expect(tlsSelectionIncomplete({ enabled: true, hasExisting: false, hasCert: false, hasKey: false })).toBe(true)
    // 任一文件新选后必须成对（即便已有托管材料），成对后才允许替换。
    expect(tlsSelectionIncomplete({ enabled: true, hasExisting: true, hasCert: true, hasKey: false })).toBe(true)
    expect(tlsSelectionIncomplete({ enabled: true, hasExisting: false, hasCert: true, hasKey: false })).toBe(true)
    expect(tlsSelectionIncomplete({ enabled: true, hasExisting: false, hasCert: true, hasKey: true })).toBe(false)
    expect(tlsSelectionIncomplete({ enabled: true, hasExisting: true, hasCert: true, hasKey: true })).toBe(false)
    expect(tlsSourceForSave(true, 'upload')).toBe('upload')
    expect(tlsSourceForSave(true, 'nas')).toBe('nas')
    expect(tlsSourceForSave(false, 'off')).toBeUndefined()
    expect(tlsSourceForSave(false, 'nas')).toBeUndefined()
  })

  it('托管路径纯函数：/volN 转中文「存储空间N/…」或其他语言「Storage N/…」，与宿主回退一致', async () => {
    const { readableFallbackPath, tlsManagedDisplayPaths } = await import('../../src/contracts/path-display.ts')
    const managed = {
      directory: '/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls',
      certPath: '/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem',
      keyPath: '/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-key.pem',
    }
    expect(tlsManagedDisplayPaths(managed, 'zh-CN')).toEqual({
      cert: '存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem',
      key: '存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-key.pem',
    })
    expect(tlsManagedDisplayPaths(managed, 'en-US')).toEqual({
      cert: 'Storage 2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem',
      key: 'Storage 2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-key.pem',
    })
    expect(tlsManagedDisplayPaths(managed, 'ja-JP')?.cert).toBe('Storage 2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem')
    expect(tlsManagedDisplayPaths(undefined, 'zh-CN')).toBeUndefined()
    expect(readableFallbackPath('/vol1', 'zh-CN')).toBe('存储空间1')
    expect(readableFallbackPath('/', 'en-US')).toBe('Root')
    expect(readableFallbackPath('/home/user/cert.pem', 'zh-CN')).toBe('/home/user/cert.pem')
    // 上传选中后展示的是托管目标路径，不是本地文件名。
    const shown = tlsManagedDisplayPaths(managed, 'zh-CN')
    expect(shown?.cert).not.toBe('first-cert.pem')
    expect(shown?.key).not.toBe('first-key.pem')
  })

  it('客户端保存请求持久化 tlsSource，并可只提交来源或成对提交替换 PEM', async () => {
    const { saveDshWebConfig } = await import('../../src/client/services/web-config-client.ts')
    const managed = {
      directory: '/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls',
      certPath: '/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem',
      keyPath: '/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-key.pem',
    }
    const tlsSnapshot = {
      ...snapshot(),
      config: { tls: true, tlsSource: 'nas' },
      tls: { enabled: true, ready: true, protocol: 'https' },
      tlsManaged: managed,
      resolved: { ...snapshot().resolved, tls: true, tlsMaterialReady: true },
    }
    const fetcher = vi.fn(async () => Response.json(tlsSnapshot))
    vi.stubGlobal('fetch', fetcher)
    const fetched = await fetchDshWebConfig()
    expect(fetched.config.tlsSource).toBe('nas')
    expect(fetched.tlsManaged).toEqual(managed)
    // 只改来源：不携带 PEM，由网关沿用已有托管材料。
    await saveDshWebConfig({ tls: true, tlsSource: 'upload' })
    const [url, init] = fetcher.mock.calls.at(-1) as unknown as [string, RequestInit]
    expect(url).toBe('/plugins/dsh-fnos/web-config')
    expect(JSON.parse(String(init.body))).toEqual({ tls: true, tlsSource: 'upload' })
    // 再次上传替换：成对 PEM + 来源一起提交。
    await saveDshWebConfig({ tls: true, tlsSource: 'upload', tlsCertPem: 'CERT', tlsKeyPem: 'KEY' })
    const replaced = fetcher.mock.calls.at(-1) as unknown as [string, RequestInit]
    expect(JSON.parse(String(replaced[1].body))).toEqual({ tls: true, tlsSource: 'upload', tlsCertPem: 'CERT', tlsKeyPem: 'KEY' })
    // 关闭 TLS 不提交来源。
    await saveDshWebConfig({ tls: false })
    const off = fetcher.mock.calls.at(-1) as unknown as [string, RequestInit]
    expect(JSON.parse(String(off[1].body))).toEqual({ tls: false })
  })

  it('卡片从快照恢复来源、提交来源并显示已保存材料的托管语义路径；切换来源清空未保存选择', () => {
    expect(CARD).toContain('restoredTlsSource(tls, next.config.tlsSource)')
    expect(CARD).toContain("tlsSource: source")
    expect(CARD).toContain('setTlsSource(baseline.tlsSource)')
    expect(CARD).toContain('const source = tlsSourceForSave(tlsEnabled, tlsSource)')
    expect(CARD).toContain('if (source !== undefined) input.tlsSource = source')
    expect(CARD).toContain('const tlsIncomplete = tlsSelectionIncomplete({')
    expect(CARD).toContain('hasCert: cert !== undefined')
    expect(CARD).toContain('hasKey: key !== undefined')
    expect(CARD).toContain('setTlsSource(next)\n              resetSelection()')
    expect(CARD).toContain('const resetSelection = (): void => { setCert(undefined); setKey(undefined) }')
    expect(CARD).toContain('shownPath === undefined ? null : (')
    expect(CARD).toContain('<DshTooltip content={shownPath} className="dsh-fnos-webconfig-path-tip">')
    expect(CARD).toContain('<span className="dsh-fnos-webconfig-file-path">{shownPath}</span>')
    // 关闭 TLS / 恢复默认不提交来源字段。
    expect(CARD).toContain("submit({ webHost: '', webPort: '', trustedHosts: '', publicUrl: '', tls: false }, 'restore')")
    // 上传/NAS 选择按钮不因已选文件而隐藏或禁用（除 busy/!editable）。
    expect(CARD).toContain('onClick={() => { setPickerTarget(target) }}')
    expect(CARD).toContain('void readUpload(fileInstance, target)')
    expect(CARD).toContain('limit={1}')
  })
})
