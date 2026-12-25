import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8')
const PANEL = read('../../src/components/RuntimeLogPanel.tsx')
const SCSS = read('../../src/styles/index.scss')
const LOCALES = read('../../src/client/locales.ts')
const LOCALE_SUFFIXES = ['', '.de', '.es', '.fr', '.it', '.ja', '.ko', '.ru']
const LOCALE_FILES = LOCALE_SUFFIXES.map(suffix => read(`../../src/client/locales${suffix}.ts`))

describe('FNOS-080 运行日志自动刷新开关：可见位置与默认态', () => {
  it('日志面板底部渲染带可见文案的「自动刷新」共享开关，默认开启', () => {
    expect(PANEL).toContain("DshSwitch")
    expect(PANEL).toContain('const [autoRefresh, setAutoRefresh] = useState(true)')
    expect(PANEL).toContain('<label className="dsh-fnos-logs-auto-refresh">')
    expect(PANEL).toContain("<span>{t('runtimeLogAutoRefresh')}</span>")
    expect(PANEL).toContain('checked={autoRefresh}')
    expect(PANEL).toContain('onChange={changeAutoRefresh}')
    expect(PANEL).toContain("aria-label={t('runtimeLogAutoRefresh')}")
    // 本地开关不是远端写操作，不使用切换中转圈的 SwitchWithLoading。
    expect(PANEL).not.toContain('SwitchWithLoading')
    // 页脚必须在日志主体之后（位于 section 内、列表/骨架/缺省页的下面）。
    const bodyAt = PANEL.indexOf('<div className="dsh-fnos-logs-body">')
    const footerAt = PANEL.indexOf('<div className="dsh-fnos-logs-footer">')
    const sectionEnd = PANEL.lastIndexOf('</section>')
    expect(bodyAt).toBeGreaterThan(-1)
    expect(footerAt).toBeGreaterThan(bodyAt)
    expect(footerAt).toBeLessThan(sectionEnd)
    // 原工具条与日志行不混入开关：只出现在页脚容器内。
    expect(PANEL.indexOf('checked={autoRefresh}')).toBeGreaterThan(footerAt)
  })

  it('页脚只负责布局与标签：右对齐、语义变量、偶数 14px 字号', () => {
    const footerStart = SCSS.indexOf('.dsh-fnos-logs-footer {')
    expect(footerStart).toBeGreaterThan(-1)
    const footerRule = SCSS.slice(footerStart, SCSS.indexOf('}', footerStart))
    expect(footerRule).toContain('display: flex')
    expect(footerRule).toContain('justify-content: flex-end')
    expect(footerRule).toContain('flex: 0 0 auto')
    expect(footerRule).toContain('min-height: 24px')
    const labelStart = SCSS.indexOf('.dsh-fnos-logs-auto-refresh {')
    expect(labelStart).toBeGreaterThan(-1)
    const labelRule = SCSS.slice(labelStart, SCSS.indexOf('}', labelStart))
    expect(labelRule).toContain('display: inline-flex')
    expect(labelRule).toContain('align-items: center')
    expect(labelRule).toContain('gap: 8px')
    expect(labelRule).toContain('font-size: 14px')
    expect(labelRule).toContain('color: var(--dsw-alias-label-secondary)')
    // 不重画 Semi 开关、不写死颜色。
    expect(SCSS).not.toContain('.dsh-fnos-logs-auto-refresh .semi-switch')
    expect(labelRule).not.toMatch(/#[0-9a-fA-F]{3,8}|rgba?\(/u)

    // 开关采用 Semi 小号（26×16），在 24px 页脚行内居中；不覆盖 Semi 内部轨道/圆钮。
    expect(PANEL).toContain('size="small"')
    expect(PANEL).not.toContain('size="default"')
    expect(PANEL).toContain('className="dsh-fnos-logs-auto-refresh-switch"')
    const switchStart = SCSS.indexOf('.dsh-fnos-logs-auto-refresh-switch {')
    expect(switchStart).toBeGreaterThan(-1)
    const switchRule = SCSS.slice(switchStart, SCSS.indexOf('}', switchStart))
    expect(switchRule).toContain('flex: 0 0 auto')
    expect(switchRule).toContain('width: 26px')
    expect(switchRule).toContain('height: 16px')
    expect(SCSS).not.toContain('.dsh-fnos-logs-auto-refresh-switch .semi-switch')
  })
})

describe('FNOS-080 日志 SSE 关闭与重连门控', () => {
  it('关闭时 Effect 提前返回不新建连接，清理函数关闭旧订阅并保留当前日志', () => {
    expect(PANEL).toMatch(/useEffect\(\(\) => \{\n {4}if \(!autoRefresh\) return undefined\n/u)
    expect(PANEL.indexOf('if (!autoRefresh) return undefined')).toBeLessThan(PANEL.indexOf('subscribeRuntimeLogs({'))
    expect(PANEL).toContain('return () => { stream.close() }')
    expect(PANEL).toContain('}, [limit, level, query, hasQuery, t, retryTick, autoRefresh])')
    // 关闭只改开关、清错误与加载态；不清空 entries/筛选/条数。
    expect(PANEL).toContain('const changeAutoRefresh = useCallback((next: boolean): void => {\n    setAutoRefresh(next)\n    setStreamError(undefined)\n    setLoading(next)\n  }, [])')
    const handler = PANEL.slice(PANEL.indexOf('const changeAutoRefresh'), PANEL.indexOf('\n  }', PANEL.indexOf('const changeAutoRefresh')))
    expect(handler).not.toContain('setEntries')
    expect(handler).not.toContain('setLevel')
    expect(handler).not.toContain('setQuery')
    expect(handler).not.toContain('setLimit')
  })

  it('暂停且没有已显示日志时说明已暂停，不误报「暂无日志」；开启仍先骨架', () => {
    expect(PANEL).toContain("description={autoRefresh ? t('runtimeLogEmpty') : t('runtimeLogPaused')}")
    const loadingAt = PANEL.indexOf('{loading ? (')
    const errorAt = PANEL.indexOf(') : streamError !== undefined ? (')
    const emptyAt = PANEL.indexOf(') : entries.length === 0 ? (')
    const listAt = PANEL.indexOf('<div ref={listRef} className="dsh-fnos-logs-list"')
    expect(loadingAt).toBeGreaterThan(-1)
    expect(loadingAt).toBeLessThan(errorAt)
    expect(errorAt).toBeLessThan(emptyAt)
    expect(emptyAt).toBeLessThan(listAt)
    // 重开走同一批状态更新，先 loading=true；随后 Effect 订阅并恢复更新。
    expect(PANEL).toContain('setLoading(next)')
    expect(PANEL).toContain("onSnapshot: (snapshot) => {")
    expect(PANEL).toContain('setEntries(snapshot.entries)')
  })

  it('没有引入轮询或远端保存，仍使用原生日志 SSE 客户端', () => {
    expect(PANEL).not.toContain('setInterval')
    expect(PANEL).not.toContain('fetch(')
    expect(PANEL).not.toContain('localStorage')
    expect(PANEL).not.toContain('sessionStorage')
    expect(PANEL).toContain('subscribeRuntimeLogs(')
  })

  it('列表高度测量绑定加载态：重新开启时骨架卸载旧节点，快照到达后重新观察新节点', () => {
    /*
      回归：关闭→重开自动刷新会先把列表换成骨架（listRef 卸载），旧 ResizeObserver
      测到脱离文档的节点高度 0；如果高度测量的 Effect 只依赖 entries.length === 0，
      重连快照条数不变时不会重跑，新列表高度停在 0，日志存在却不可见。
      现在 loading 一起进入依赖，退出骨架后重新绑定并立即测量。
    */
    expect(PANEL).toContain('}, [loading, entries.length === 0])')
    const effectStart = PANEL.indexOf('const [listHeight, setListHeight] = useState(320)')
    const effectEnd = PANEL.indexOf('/** 新日志到达时', effectStart)
    const heightEffect = PANEL.slice(effectStart, effectEnd)
    expect(heightEffect).toContain('const el = listRef.current')
    expect(heightEffect).toContain('if (el === null) return undefined')
    expect(heightEffect).toContain('el.clientHeight - padY')
    expect(heightEffect).toContain('observer.disconnect()')
  })
})

describe('FNOS-080 九语言与发布文案', () => {
  it('九语言具备自动刷新与暂停说明，非中文不出现禁用品牌词', () => {
    for (const [index, source] of LOCALE_FILES.entries()) {
      const suffix = LOCALE_SUFFIXES[index]
      for (const key of ['runtimeLogAutoRefresh', 'runtimeLogPaused']) {
        expect(source, `locales${suffix} 缺少 ${key}`).toMatch(new RegExp(`\\n  ${key}: ["'].+["'],`, 'u'))
      }
      if (suffix !== '') expect(source).not.toMatch(/fnOS|飞牛/u)
    }
    const enSection = LOCALES.slice(0, LOCALES.indexOf('export const zh'))
    expect(enSection).toContain("runtimeLogAutoRefresh: 'Auto-refresh'")
    expect(enSection).not.toMatch(/fnOS|飞牛/u)
    const zhSection = LOCALES.slice(LOCALES.indexOf('export const zh'))
    expect(zhSection).toContain("runtimeLogAutoRefresh: '自动刷新'")
    expect(zhSection).toContain("runtimeLogPaused: '自动刷新已关闭")
  })

  it('九份应用更新日志反映当前 rc.5 基线，非中文不含禁用品牌词', () => {
    const appLocales = ['zh-CN', 'en-US', 'de-DE', 'es-ES', 'fr-FR', 'it-IT', 'ja-JP', 'ko-KR', 'ru-RU']
    for (const id of appLocales) {
      const source = readFileSync(new URL(`../../../../apps/fn-deepseek-harness/i18n/${id}`, import.meta.url), 'utf8')
      const line = source.split('\n').find(item => item.startsWith('changelog='))
      expect(line, id).toBeDefined()
      expect(source.match(/^changelog="/gmu), id).toHaveLength(1)
      expect(line?.length, id).toBeGreaterThan(60)
      // FNOS-084 发布会覆盖旧批次 changelog；自动刷新功能说明仍由上面的插件文案契约守卫。
      expect(line, id).toContain('0.3.0-rc.5')
      expect(line, id).not.toContain('0.3.0-rc.2')
      const desc = source.split('\n').find(item => item.startsWith('desc='))
      expect(desc, id).toContain('0.3.0-rc.5')
      if (id !== 'zh-CN') {
        expect(line, id).not.toMatch(/fnOS|飞牛/u)
      }
    }
  })
})
