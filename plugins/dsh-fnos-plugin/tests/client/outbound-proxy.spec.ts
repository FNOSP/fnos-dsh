import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FNOS_OUTBOUND_PROXY_ROUTE,
  type OutboundProxySnapshot,
} from '../../src/contracts/outbound-proxy-contract.ts'
import {
  OutboundProxySaveError,
  fetchOutboundProxy,
  saveOutboundProxy,
} from '../../src/client/services/outbound-proxy-client.ts'

/**
 * FNOS-077 「高级设置 → 代理」客户端与界面静态契约：
 * - 同源 GET/PUT 路由、请求体形状与错误字段透传；
 * - 卡片位于 GatewayProxyCard 的 toolbox tab 末尾（PluginIndexPanel 之后）；
 * - 保存即重启（保存与重启合并，卡片不再有独立重启按钮/待重启提示）、失败 Toast、继承环境提示、Ctrl/⌘+S；
 * - 九语言键集合齐全且英文/其它语言不出现 fnOS/飞牛，样式无硬编码颜色与奇数字号。
 */
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8')
const CARD = read('../../src/components/OutboundProxyCard.tsx')
const GATEWAY = read('../../src/components/GatewayProxyCard.tsx')
const DIALOG = read('../../src/components/FnosConfigDialog.tsx')
const CLIENT = read('../../src/client/services/outbound-proxy-client.ts')
const SCSS = read('../../src/styles/index.scss')
const LOCALES = read('../../src/client/locales.ts')

function enCopy(key: string): string {
  const text = LOCALES.slice(0, LOCALES.indexOf('export const zh'))
  const match = new RegExp(`${key}: ['"]((?:[^'"\\\\]|\\\\.)*)['"]`).exec(text)
  if (match === null) throw new Error(`英文块里找不到 ${key}`)
  return match[1] ?? ''
}

function zhCopy(key: string): string {
  const start = LOCALES.indexOf('export const zh')
  if (start < 0) throw new Error('locales.ts 里找不到中文块')
  const match = new RegExp(`${key}: ['"]((?:[^'"\\\\]|\\\\.)*)['"]`).exec(LOCALES.slice(start))
  if (match === null) throw new Error(`中文块里找不到 ${key}`)
  return match[1] ?? ''
}

const OUTBOUND_KEYS = [
  'outboundProxyTitle',
  'outboundProxyDescription',
  'outboundProxyUrlLabel',
  'outboundProxyUrlPlaceholder',
  'outboundProxyUrlHint',
  'outboundProxyNoProxyLabel',
  'outboundProxyNoProxyPlaceholder',
  'outboundProxyNoProxyHint',
  'outboundProxySaved',
  'outboundProxyCleared',
  'outboundProxyRestarting',
  'outboundProxyRestartFailed',
  'outboundProxyInheritedHint',
  'outboundProxyInvalidUrl',
  'outboundProxyInvalidNoProxy',
  'outboundProxyFailed',
  'outboundProxyLoading',
  'outboundProxyUnavailableTitle',
  'outboundProxyUnavailableHint',
  'outboundProxyLoadFailedTitle',
  'outboundProxyLoadFailedHint',
] as const

const SNAPSHOT: OutboundProxySnapshot = {
  available: true,
  config: { proxyUrl: 'http://127.0.0.1:7890', noProxy: ['*.corp.example.com'] },
  overridden: [],
  pendingRestart: false,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FNOS-077 出向代理客户端', () => {
  it('GET 同源路由带凭据与 no-store，并归一化快照（忽略额外字段）', async () => {
    const fetcher = vi.fn(async () => Response.json({ ...SNAPSHOT, secret: 'not-returned' }))
    vi.stubGlobal('fetch', fetcher)
    const snapshot = await fetchOutboundProxy()
    expect(snapshot).toEqual(SNAPSHOT)
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(FNOS_OUTBOUND_PROXY_ROUTE)
    expect(url).toBe('/plugins/dsh-fnos/outbound-proxy')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('same-origin')
    expect(init.cache).toBe('no-store')
  })

  it('GET 非 2xx 抛错', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unauthorized', { status: 401 })))
    await expect(fetchOutboundProxy()).rejects.toThrow('HTTP 401')
  })

  it('PUT 提交 { proxyUrl, noProxy }：绕过列表按行/逗号/空白拆分，空列表提交空数组', async () => {
    const fetcher = vi.fn(async () => Response.json(SNAPSHOT))
    vi.stubGlobal('fetch', fetcher)
    const saved = await saveOutboundProxy(' http://127.0.0.1:7890 ', ' *.corp.example.com, 10.0.0.5:8080\n*.CORP.example.com ')
    expect(saved).toEqual(SNAPSHOT)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(FNOS_OUTBOUND_PROXY_ROUTE)
    expect(init.method).toBe('PUT')
    expect(init.credentials).toBe('same-origin')
    expect(init.cache).toBe('no-store')
    expect(JSON.parse(String(init.body))).toEqual({
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: ['*.corp.example.com', '10.0.0.5:8080'],
    })

    await saveOutboundProxy('', '  ')
    const second = fetcher.mock.calls[1] as unknown as [string, RequestInit]
    expect(JSON.parse(String(second[1].body))).toEqual({ proxyUrl: '', noProxy: [] })
  })

  it('PUT 400 抛出带状态、错误码与字段名的 OutboundProxySaveError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      error: 'invalid-outbound-proxy',
      fields: [{ field: 'proxyUrl', code: 'invalid-proxy-url' }, { field: 'noProxy', code: 'invalid-no-proxy' }],
    }, { status: 400 })))
    const error = await saveOutboundProxy('socks5://127.0.0.1:1080', '10.0.0.0/8').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(OutboundProxySaveError)
    const failure = error as OutboundProxySaveError
    expect(failure.status).toBe(400)
    expect(failure.code).toBe('invalid-outbound-proxy')
    expect(failure.fields).toEqual(['proxyUrl', 'noProxy'])
  })

  it('PUT 500 无法解析 JSON 时仍以 HTTP 状态为错误码抛出', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 500 })))
    const error = await saveOutboundProxy('http://127.0.0.1:7890', '').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(OutboundProxySaveError)
    expect((error as OutboundProxySaveError).code).toBe('HTTP 500')
  })
})

describe('FNOS-077 卡片位置与交互契约', () => {
  it('卡片位于「高级设置」tab 的 PluginIndexPanel 之后，tab 与菜单名称已更名', () => {
    const toolboxStart = GATEWAY.indexOf('itemKey="toolbox"')
    const installedStart = GATEWAY.indexOf('itemKey="installed"')
    const proxyStart = GATEWAY.indexOf('itemKey="proxy"')
    expect(toolboxStart).toBeGreaterThan(-1)
    expect(toolboxStart).toBeLessThan(installedStart)
    expect(installedStart).toBeLessThan(proxyStart)
    const pane = GATEWAY.slice(toolboxStart, installedStart)
    expect(pane.indexOf('<PluginIndexPanel')).toBeGreaterThan(-1)
    expect(pane.indexOf('<PluginIndexPanel')).toBeLessThan(pane.indexOf('<OutboundProxyCard'))
    expect(GATEWAY).toContain("tab={t('gatewayProxyTabToolbox')}")
    expect(GATEWAY).toContain("tab={t('gatewayProxyTabInstalled')}")
    expect(GATEWAY).toContain("tab={t('gatewayProxyTabProxy')}")

    // 弹框左菜单分组与文案仍按原 key 渲染（由九语言表提供新名称）。
    expect(DIALOG).toContain("label: t('configSectionPlugins')")
    expect(DIALOG).toContain('id: \'plugins\'')
  })

  it('卡片使用共享 Semi 组件与统一外壳，无硬编码颜色/奇数字号', () => {
    expect(CARD).toContain("import { DshButton, DshEmpty, DshInput, DshTextArea } from '@tnnevol/dsh-semi-ui'")
    expect(CARD).toContain('<ToolboxSection')
    expect(CARD).toContain('FnosEmptyIllustration')
    for (const token of ['outboundProxyUrlLabel', 'outboundProxyNoProxyLabel', 'outboundProxyInheritedHint', 'outboundProxyInvalidUrl', 'outboundProxyInvalidNoProxy', 'outboundProxyRestartFailed', 'outboundProxyRestarting']) {
      expect(CARD, token).toContain(`t('${token}')`)
    }
    for (const token of ['notifySuccess', 'notifyFailure', 'restartFnosWeb', 'fetchOutboundProxy', 'saveOutboundProxy']) {
      expect(CARD, token).toContain(token)
    }
    // 代理卡片不再有独立重启按钮或常驻待重启提示：保存成功即重启。
    expect(CARD).not.toContain('outboundProxyRestartNow')
    expect(CARD).not.toContain('outboundProxyRestartNeeded')
    expect(CARD).not.toContain('DshButton\n              theme="light"')
    expect(CARD).not.toContain('const restart = ')
    expect(CARD).toContain("event.key === 's' && (event.metaKey || event.ctrlKey)")
    expect(CARD).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u)
    expect(CARD).not.toMatch(/\brgba?\(/u)
    expect(CARD).not.toContain('style={{')
    expect(CARD).not.toContain('DshSwitch')
    expect(CLIENT).toContain('FNOS_OUTBOUND_PROXY_ROUTE')
    expect(CLIENT).toContain('credentials: \'same-origin\'')
    expect(CLIENT).not.toContain('Authorization')
    expect(CLIENT).not.toContain('x-trim-isadmin')

    const outboundScss = SCSS.slice(SCSS.indexOf('.dsh-fnos-outbound {'))
    expect(outboundScss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u)
    expect(outboundScss).not.toMatch(/\brgba?\(/u)
    for (const match of outboundScss.matchAll(/font-size:\s*(\d+)px/gu)) {
      expect(Number(match[1]) % 2, match[0]).toBe(0)
    }
  })

  it('读取失败与能力不可用分开：500 显示读取失败标题与重试，不再误报 .env 不存在', () => {
    const body = CARD.slice(CARD.indexOf('const titleId = '))
    const loadFailedAt = body.indexOf('if (loadFailed || snapshot === undefined) {')
    const unavailableAt = body.indexOf('if (!snapshot.available) {')
    expect(loadFailedAt).toBeGreaterThan(-1)
    expect(unavailableAt).toBeGreaterThan(loadFailedAt)
    const loadFailedBlock = body.slice(loadFailedAt, unavailableAt)
    expect(loadFailedBlock).toContain("title={t('outboundProxyLoadFailedTitle')}")
    expect(loadFailedBlock).toContain("{t('outboundProxyLoadFailedHint')}")
    expect(loadFailedBlock).toContain("onClick={() => { void load() }}")
    expect(loadFailedBlock).not.toContain('outboundProxyUnavailableTitle')
    expect(loadFailedBlock).not.toContain('outboundProxyUnavailableHint')
    const unavailableBlock = body.slice(unavailableAt, body.indexOf('const overridden = snapshot.overridden'))
    expect(unavailableBlock).toContain("title={t('outboundProxyUnavailableTitle')}")
    expect(unavailableBlock).toContain("{t('outboundProxyUnavailableHint')}")
    expect(unavailableBlock).toContain("onClick={() => { void load() }}")
    expect(unavailableBlock).toContain("t('retry')")
    // 读取开始清掉失败标记，重试从错误页回到表单骨架。
    expect(CARD).toMatch(/setLoading\(true\)\n {4}setLoadFailed\(false\)/u)
    expect(zhCopy('outboundProxyLoadFailedTitle')).toBe('无法读取代理配置')
    expect(zhCopy('outboundProxyLoadFailedTitle')).not.toBe(zhCopy('outboundProxyUnavailableTitle'))
    expect(zhCopy('outboundProxyLoadFailedHint')).not.toContain('.env')
  })

  it('卡片保存即重启：保存成功同一次动作调用 restartFnosWeb，重启失败有 Toast，无独立重启按钮', () => {
    const saveBody = CARD.slice(CARD.indexOf('const save = '), CARD.indexOf('const discard = '))
    expect(saveBody).toContain('apply(next)')
    expect(saveBody).toContain('await saveOutboundProxy(proxyUrl, noProxy)')
    expect(saveBody).toContain('await restartFnosWeb()')
    expect(saveBody).toContain('notifySuccess')
    expect(saveBody).toContain("notifyFailure(t('outboundProxyRestartFailed'))")
    expect(saveBody).toContain("t(cleared ? 'outboundProxyCleared' : 'outboundProxySaved')")
    expect(saveBody.indexOf('saveOutboundProxy')).toBeLessThan(saveBody.indexOf('restartFnosWeb'))
    // 保存中按钮显示 loading，不再有独立的重启回调或按钮。
    expect(CARD).not.toContain('const restart = ')
    expect(CARD).not.toContain('const restartNeeded')
    expect(CARD).toContain('loading={saving}')
    expect(CARD).toContain("t('outboundProxyRestarting') : t('save')")
    expect(CARD).not.toContain("action === 'restart'")
  })

  it('代理卡片中文标题为「代理」，保存/重启文案体现合并与立即生效', () => {
    expect(zhCopy('outboundProxyTitle')).toBe('代理')
    expect(enCopy('outboundProxyTitle')).toBe('Proxy')
    for (const locale of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'ru']) {
      const text = read(`../../src/client/locales.${locale}.ts`)
      expect(text, locale).toContain("outboundProxyTitle: '")
      expect(text, locale).not.toContain('outboundProxyRestartNow')
      expect(text, locale).not.toContain('outboundProxyRestartNeeded')
    }
    expect(zhCopy('outboundProxySaved')).toContain('已重启')
    expect(zhCopy('outboundProxyCleared')).toContain('已重启')
    expect(zhCopy('outboundProxyRestartFailed')).toContain('重启')
    expect(enCopy('outboundProxySaved')).toContain('restarted')
  })
})

describe('FNOS-077 九语言键与命名', () => {
  it('菜单与 tab 一级名称：中文与英文按需求更名', () => {
    expect(zhCopy('configSectionPlugins')).toBe('工具箱')
    expect(enCopy('configSectionPlugins')).toBe('Toolbox')
    expect(zhCopy('gatewayProxyTabToolbox')).toBe('高级设置')
    expect(enCopy('gatewayProxyTabToolbox')).toBe('Advanced settings')
    expect(zhCopy('gatewayProxyTabInstalled')).toBe('插件管理')
    expect(enCopy('gatewayProxyTabInstalled')).toBe('Plugin management')
    expect(zhCopy('gatewayProxyTabProxy')).toBe('统一网关')
    expect(enCopy('gatewayProxyTabProxy')).toBe('Unified gateway')
  })

  it('统一网关说明：中文含需求原句与三行结构，英文含 Unified gateway', () => {
    const zh = zhCopy('gatewayProxyDescription').replace(/\\n/gu, '\n')
    expect(zh.split('\n')).toHaveLength(3)
    expect(zh.split('\n')[0]).toContain('将三方接口自动或配置接入飞牛统一网关')
    expect(enCopy('gatewayProxyDescription')).toContain('Fygo unified gateway')
  })

  it('九语言新增键齐全且语言文件仍是完整键集合（类型文件约束）', () => {
    for (const key of OUTBOUND_KEYS) {
      expect(LOCALES, `en ${key}`).toContain(`${key}:`)
      expect(LOCALES.slice(LOCALES.indexOf('export const zh')), `zh ${key}`).toContain(`${key}:`)
    }
    for (const locale of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'ru']) {
      const text = read(`../../src/client/locales.${locale}.ts`)
      for (const key of OUTBOUND_KEYS) expect(text, `${locale} ${key}`).toContain(`${key}:`)
      expect(text).toMatch(/\{ \[Key in FnosLocaleKey\]: string \}/u)
    }
    // 中文继承提示含占位符，九语言同占位符。
    expect(zhCopy('outboundProxyInheritedHint')).toContain('{names}')
    expect(enCopy('outboundProxyInheritedHint')).toContain('{names}')
    for (const locale of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'ru']) {
      expect(read(`../../src/client/locales.${locale}.ts`)).toContain('{names}')
    }
  })
})
