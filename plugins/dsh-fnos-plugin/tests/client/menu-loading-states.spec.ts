import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

/** 本插件测试统一用相对本文件的 URL 定位源码（该包没有共享的 paths 助手）。 */
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8')

const comp = (name: string): string => read(`../../src/components/${name}.tsx`)
const SCSS = read('../../src/styles/index.scss')
const LOCALES = read('../../src/client/locales.ts')
const LOCALE_SUFFIXES = ['', '.de', '.es', '.fr', '.it', '.ja', '.ko', '.ru']
const LOCALE_FILES = LOCALE_SUFFIXES.map(suffix => read(`../../src/client/locales${suffix}.ts`))

/**
 * FNOS-079：设置菜单数据块的「加载中 / 有数据 / 空结果 / 失败」互斥。
 *
 * 这些是设置弹框内会拉取宿主数据的菜单；动作按钮的 loading 与开关切换中的
 * 小转圈不属于「菜单数据加载」，继续保留，不在这里清零。
 */
const MENU_COMPONENTS = [
  'AuthorizedDirectoriesCard',
  'WebRuntimeCard',
  'OutboundProxyCard',
  'GatewayProxyCard',
  'NpmMirrorCard',
  'DependencyRepairCard',
  'PluginIndexPanel',
  'InstalledPluginsPanel',
  'RuntimeStatusCard',
  'RuntimeProcessList',
  'RuntimeLogPanel',
  'FnosAuthorizedPicker',
  'FnosSessionLogHeaderAction',
] as const

describe('FNOS-079 加载骨架统一', () => {
  it('骨架统一经 Semi Skeleton 的 active + placeholder，不用转圈或文字占位', () => {
    const skeleton = comp('MenuSkeleton')
    expect(skeleton).toContain('<DshSkeleton')
    expect(skeleton).toMatch(/<DshSkeleton\s+active\s+placeholder=\{/u)
    expect(skeleton).not.toMatch(/<DshSkeleton active>\s*\{?[^\n]*<DshSkeleton\.Title/u)
    expect(skeleton).toContain('aria-busy="true"')
    expect(skeleton).toContain('aria-live="polite"')
    expect(skeleton).toContain('dsh-fnos-visually-hidden')
    // 只复用 Semi 自带 shimmer，不另造一套 keyframes。
    expect(SCSS).not.toMatch(/@keyframes\s+dsh-fnos-skeleton/u)
    // 形成骨架行的占位容器有确定高度，加载完成后不跳高。
    for (const selector of [
      '.dsh-fnos-menu-skeleton-row {',
      '.dsh-fnos-webconfig-skeleton-field {',
      '.dsh-fnos-runtime-ports-skeleton>div,',
      '.dsh-fnos-runtime-chart-skeleton {',
    ]) {
      expect(SCSS).toContain(selector)
    }
    expect(SCSS).toMatch(/\.dsh-fnos-menu-skeleton-row \{[^}]*min-height: 42px/u)
    expect(SCSS).toMatch(/\.dsh-fnos-runtime-chart-skeleton \{[^}]*height: 340px/u)
  })

  it('13 个菜单组件都接入骨架，旧的纯文字加载占位不再存在', () => {
    for (const name of MENU_COMPONENTS) {
      const src = comp(name)
      expect(src, `${name} 应接入骨架`).toMatch(/<MenuSkeleton|<DshSkeleton|<ToolboxSectionSkeleton/u)
      // 旧实现中「用一行文字表示正在读」的占位都删干净。
      expect(src, `${name} 不应留下正在加载文字占位`).not.toMatch(/<p[^>]*>\{t\('(?:loading|webConfigLoading|outboundProxyLoading|sessionLogNasLoading|installedPluginsLoading|runtimeLogLoading|mirrorLoading)'\)\}<\/p>/u)
      expect(src, `${name} 不应再用转圈作数据加载`).not.toContain('<DshSpin')
    }
  })

  it('使用骨架的组件以明确的 loading 状态门控数据/空态，加载期间没有先闪缺省页', () => {
    const directory = comp('AuthorizedDirectoriesCard')
    expect(directory).toContain("useState<LoadState>({ status: 'loading', directories: [] })")
    // 初始不再有 idle 分支。
    expect(directory).not.toContain("status: 'idle'")
    // 刷新也先进入骨架，不只让右上角图标转圈。
    expect(directory).toContain("setState(current => ({ status: 'loading', directories: current.directories }))")
    // 数据列表与两种空态由 status === 'ready' 严格门控。
    expect(directory).toContain("state.status === 'ready' && state.directories.length === 0")
    expect(directory).toContain("state.status === 'ready' && state.directories.length === 0\n")
    expect(directory).toContain("state.status === 'ready' && userDirectories.length > 0")
    expect(directory).toContain("state.status === 'ready' && sharedDirectories.length > 0")
    expect(directory).toContain("state.status === 'ready' && validateNotice !== undefined")
    expect(directory).toContain("state.status === 'error' ? (\n            <DshEmpty")
    // 空态统一走 DshEmpty + FnosEmptyIllustration。
    expect(directory).toContain('image={<FnosEmptyIllustration size={120} />}')
    // 刷新结束后 refreshing 定会复位；否则按钮永久转圈。
    expect(directory).toMatch(/finally \{[\s\S]{0,200}setRefreshing\(false\)/u)
  })

  it('Web 参数、代理配置与选择器只显示表单形态骨架且保留错误缺省页', () => {
    const web = comp('WebRuntimeCard')
    expect(web).toContain('if (loading) {')
    expect(web).toContain('variant="form"')
    expect(web).toContain("label={t('webConfigLoading')}")
    expect(web).toContain('if (loadFailed || snapshot === undefined || resolved === undefined) {')
    expect(web).toContain("onClick={() => { void load() }")
    // 读取开始时清掉上次失败，否则从错误页重试会旧错误与骨架并存。
    expect(web).toContain('setLoadFailed(false)')

    const outbound = comp('OutboundProxyCard')
    expect(outbound).toContain("if (loading) {\n    return (\n      <ToolboxSection")
    expect(outbound).toContain('<MenuSkeleton variant="form" rows={2} withAction label={t(\'outboundProxyLoading\')} />')
    expect(outbound).toContain('if (loadFailed || snapshot === undefined) {')
    expect(outbound).toMatch(/setLoading\(true\)\n {4}setLoadFailed\(false\)/u)

    const gateway = comp('GatewayProxyCard')
    expect(gateway).toContain('const [loading, setLoading] = useState(true)')
    expect(gateway).toContain("const proxyPanel = loading ? (\n    <MenuSkeleton rows={3} label={t('gatewayProxyLoading')} />")
    expect(gateway).toContain(') : loadFailed ? (')
    expect(gateway).toContain('title={t(\'gatewayProxyAutoUnavailableTitle\')}')
    expect(gateway).toContain("auto?.available === true && !hasAuto ? (\n        <DshEmpty")
  })

  it('npm 镜像在加载中、错误与空结果间互斥；失败可重试且不会残留旧结果', () => {
    const mirror = comp('NpmMirrorCard')
    expect(mirror).toContain('const [loading, setLoading] = useState(true)')
    expect(mirror).toContain('<ToolboxSectionSkeleton rows={3} label={t(\'mirrorLoading\')} />')
    expect(mirror).toContain('{!loading && error === undefined && status !== undefined && !status.available ? (')
    expect(mirror).toContain('{!loading && error === undefined && status?.available === true && status.mirrors.length > 0 ? (')
    expect(mirror).toContain('{!loading && error === undefined && status?.available === true && status.mirrors.length === 0 ? (')
    expect(mirror).toContain("description={t('mirrorEmpty')}")
    expect(mirror).toContain('role="alert">{error}</p>')
    expect(mirror).toMatch(/onClick=\{\(\) => \{ void load\(\) \}\}>\{t\('retry'\)\}/u)
    // 重试前先清掉 error，否则错误与骨架同屏。
    expect(mirror).toMatch(/const load = useCallback\(async \(\) => \{\n {4}setLoading\(true\)\n {4}setError\(undefined\)\n/u)
    expect(mirror).toContain('setInstallError(undefined)')
    // 卸载按钮也须有已就绪且无错误门控，加载时不能先出现可卸载。
    expect(mirror).toContain('{!loading && error === undefined && status?.available === true ? (')
  })

  it('插件索引、agent skill 与已安装插件：首次和重试均是骨架，错误与空态独立', () => {
    const index = comp('PluginIndexPanel')
    expect(index).toContain('const loading = status === undefined && error === undefined')
    expect(index).toContain('dsh-fnos-idx-skeleton')
    // 索引骨架读屏文案不再复用授权目录的 loading。
    expect(index).toContain("{t('indexLoading')}")
    expect(index).not.toContain("{t('loading')}")
    expect(index).toContain('{!loading && error !== undefined ? (')
    expect(index).toContain('{status === undefined || error !== undefined ? null : (')
    expect(index).toContain("description={t('indexSourcesEmpty')}")
    expect(index).toContain("onClick={() => { void load() }}>{t('retry')}")
    expect(index).toMatch(/const load = useCallback\(async \(\) => \{[\s\S]{0,100}setStatus\(undefined\)\n {4}setError\(undefined\)/u)
    // 重试从错误态回到骨架；空源只给缺省组件，不渲染空 <ul>。
    expect(index).toMatch(/\(status\?\.sources\.length \?\? 0\) === 0 \? \(\n\s*<DshEmpty/u)

    const repair = comp('DependencyRepairCard')
    expect(repair).toContain('const [skillsLoading, setSkillsLoading] = useState(true)')
    expect(repair).toContain('<ToolboxSectionSkeleton rows={1} label={t(\'menuLoading\')} />')
    // 加载时不渲染动作按钮；错误时只保留错误与重试；空结果时按钮仍置灰可解释。
    expect(repair).toContain('action={skillsLoading || skillsError !== undefined ? undefined : (')
    expect(repair).toContain('loading={skillsTask.running}')
    expect(repair).toContain('disabled={skillsPresent.length === 0}')
    expect(repair).toContain('skillsError !== undefined ? (\n          <>\n            <p className="dsh-fnos-repair-error" role="alert">{skillsError}</p>')
    // FNOS-079 变更（10.1.28 真机反馈）：无待清理项时直接不渲染内容，不再显示空态缺省页；加载与错误分支保持独立。
    expect(repair).toContain(') : skillsPresent.length === 0 ? null : (')
    expect(repair).not.toContain('agentSkillsNone')
    expect(repair).not.toContain('<DshEmpty')
    expect(repair).not.toContain('FnosEmptyIllustration')
    expect(repair).toContain('loadSkills')
  })

  it('已安装插件：首次与刷新都只骨架；错误/不可用/空态均用缺省组件并可重试', () => {
    const installed = comp('InstalledPluginsPanel')
    expect(installed).toContain('const [loading, setLoading] = useState(true)')
    expect(installed).toContain("if (loading) {\n    return <MenuSkeleton rows={4} withAction label={t('installedPluginsLoading')} />\n  }")
    expect(installed).toContain('if (error !== undefined) {')
    expect(installed).toContain("t('installedPluginsFailed')")
    expect(installed).toContain("onClick={() => { void load() }}>{t('retry')}")
    expect(installed).toContain('if (!snapshot.available) {')
    expect(installed).toContain('if (snapshot.plugins.length === 0) {')
    expect(installed).toContain("description={t('installedPluginsEmpty')}")
    // 加载/错误/空态在渲染卡片前提前返回，卡片与空态不并存。
    const cardsAt = installed.indexOf('<ul className="dsh-fnos-cards">')
    expect(cardsAt).toBeGreaterThan(-1)
    expect(installed.slice(0, cardsAt)).toContain('if (snapshot.plugins.length === 0) {')
    // 流式查更新也有 loading 与 error 复位，否则 onDone 不回位会卡骨架。
    expect(installed).toContain('setLoading(true)\n      setError(undefined)')
    expect(installed).toContain('data-spinning={refreshing ? \'true\' : \'false\'}')
  })

  it('运行信息、实时指标、进程列表与日志各自骨架/错误/空态独立', () => {
    const status = comp('RuntimeStatusCard')
    expect(status).toContain('const [infoRetryTick, setInfoRetryTick] = useState(0)')
    expect(status).toContain('const [metricsRetryTick, setMetricsRetryTick] = useState(0)')
    expect(status).toContain('const infoLoading = info === undefined && infoError === undefined')
    expect(status).toContain('const showMetrics = !metricsLoading && error === undefined && frames.length > 0')
    // 读屏文案必须是运行信息/实时指标专用键，不能再复用授权目录的 loading。
    expect(status).toContain('<MenuSkeleton rows={1} variant="runtime-ports" label={t(\'runtimeInfoLoading\')} />')
    expect(status).toContain('<MenuSkeleton rows={1} variant="runtime-metrics" label={t(\'runtimeMetricsLoading\')} />')
    expect(status).not.toContain("label={t('loading')}")
    expect(status).toContain('infoError !== undefined ? (\n        <DshEmpty')
    expect(status).toContain("description={t('runtimeMetricsEmpty')}")
    // 错误态是独立分支，不再在加载/骨架分支后另外叠一条红字。
    expect(status).not.toContain('error === undefined || frames.length === 0 ? null : <p className="dsh-fnos-repair-error"')
    // 图表只在实际有指标数据时初始化/销毁；重建 SSE 时指标回到 loading。
    expect(status).toContain('if (!showMetrics || host === null) return')
    expect(status).toContain('}, [showMetrics])')
    expect(status).toMatch(/onOpen: \(\) => \{ setError\(undefined\); setMetricsLoading\(true\) \}/u)
    expect(status).toMatch(/onError: \(message\) => \{ setMetricsLoading\(false\); setError\(message\) \}/u)

    const process = comp('RuntimeProcessList')
    expect(process).toContain('<MenuSkeleton rows={3} withAction label={t(\'runtimeProcessLoading\')} />')
    expect(process).not.toContain("label={t('loading')}")
    expect(process).toContain('if (streamError !== undefined) {')
    expect(process).toContain('if (processes.length === 0) {')
    expect(process).toContain("description={t('runtimeProcessEmpty')}")
    expect(process).toContain('setSnapshot(undefined); setStreamError(undefined); setRetryTick(value => value + 1)')

    const logs = comp('RuntimeLogPanel')
    expect(logs).toContain('const [loading, setLoading] = useState(true)')
    expect(logs).toContain('const [streamError, setStreamError] = useState<string>()')
    expect(logs).toContain('<MenuSkeleton rows={6} className="dsh-fnos-logs-skeleton" label={t(\'runtimeLogLoading\')} />')
    expect(logs).toContain(') : streamError !== undefined ? (')
    expect(logs).toContain(') : entries.length === 0 ? (')
    // FNOS-080：自动刷新关闭且尚无日志时显示暂停说明，开启才显示「暂无日志」。
    expect(logs).toContain("description={autoRefresh ? t('runtimeLogEmpty') : t('runtimeLogPaused')}")
    expect(logs).toContain('onSnapshot: (snapshot) => {')
    expect(logs).toContain('setLoading(false)')
    expect(logs).toContain('onOpen: () => { errorNotifiedRef.current = false; setStreamError(undefined); setLoading(true) }')
    expect(logs).toContain('}, [limit, level, query, hasQuery, t, retryTick, autoRefresh])')
    expect(logs).toContain('onClick={() => { setStreamError(undefined); setLoading(true); setRetryTick(value => value + 1) }}')
  })

  it('选择器与 NAS 导出选目录：首屏骨架、加载失败缺省页、空态与结果互斥', () => {
    const picker = comp('FnosAuthorizedPicker')
    expect(picker).toContain('const [loadingRoots, setLoadingRoots] = useState(true)')
    expect(picker).toContain('const [rootsError, setRootsError] = useState<string>()')
    expect(picker).toMatch(/loadingRoots \? \(\n\s*<div className="dsh-fnos-path-panel-loading">\n\s*<MenuSkeleton rows=\{8\} withAction/u)
    expect(picker).toContain(') : rootsError !== undefined ? (')
    expect(picker).toContain(') : treeData.length === 0 ? (')
    expect(picker).toContain('setRootsError(undefined)')
    expect(picker).toContain('setTreeData([])')
    expect(picker).toContain('entries.current.clear()')
    expect(picker).toContain('void reloadRoots()')
    expect(picker).not.toContain('DshSpin')
    // 拒绝把未加载完的空树闪出缺省页：骨架分支先于 Tree。
    expect(picker.indexOf('loadingRoots ?')).toBeLessThan(picker.indexOf('<Tree'))

    const session = comp('FnosSessionLogHeaderAction')
    expect(session).toContain('const [loading, setLoading] = useState(true)')
    expect(session).toContain('const [loadError, setLoadError] = useState<string>()')
    expect(session).toContain('<MenuSkeleton rows={5} withAction label={t(\'sessionLogNasLoading\')} />')
    expect(session).toContain('{!loading && loadError !== undefined ? (')
    expect(session).toContain('{!loading && loadError === undefined ? (')
    expect(session).toContain("const nasExportEnabled = selectedDirectory !== undefined && !loading && loadError === undefined")
    expect(session).toContain('setLoadError(undefined)')
    expect(session).toContain('onClick={() => { setTreeData([]); setLoadError(undefined); setLoading(true); setRetryTick(value => value + 1) }}')
    // 读取失败保留真实原因，标题与描述不重复同一句文案。
    expect(session).toContain('function describeLoadError(error: unknown, fallback: string): string')
    expect(session).toContain("setLoadError(describeLoadError(error, t('sessionLogNasLoadFailed')))")
    expect(session).toContain('const loadErrorDetail = loadError === undefined || loadError === t(\'sessionLogNasLoadFailed\') ? undefined : loadError')
    expect(session).toContain('{loadErrorDetail}')
    expect(session).not.toContain('{loadError}')
    // 导出失败是动作错误，不替换已加载的目录树。
    expect(session).toContain('{error === undefined ? null : <p className="dsh-fnos-session-log-error" role="alert">{error}</p>}')
  })

  it('九种语言补齐本轮新增文案键；非中文不出现 fnOS/飞牛', () => {
    const keys = ['menuLoading', 'gatewayProxyLoading', 'mirrorEmpty', 'indexSourcesEmpty', 'runtimeProcessEmpty', 'runtimeLogLoading', 'gatewayProxyAutoUnavailableTitle', 'runtimeMetricsEmpty', 'indexLoading', 'runtimeInfoLoading', 'runtimeMetricsLoading', 'runtimeProcessLoading', 'outboundProxyLoadFailedTitle', 'outboundProxyLoadFailedHint']
    for (const [index, source] of LOCALE_FILES.entries()) {
      const suffix = LOCALE_SUFFIXES[index]
      for (const key of keys) {
        expect(source, `locales${suffix} 缺少 ${key}`).toMatch(new RegExp(`\\n  ${key}:`, 'u'))
      }
      if (suffix !== '') expect(source).not.toMatch(/fnOS|飞牛/u)
    }
    const enSection = LOCALES.slice(0, LOCALES.indexOf('export const zh'))
    expect(enSection).not.toMatch(/fnOS|飞牛/u)
    const zhSection = LOCALES.slice(LOCALES.indexOf('export const zh'))
    expect(zhSection).toMatch(/menuLoading: ["']/u)
    expect(zhSection).toMatch(/runtimeMetricsEmpty: ["']/u)
  })

  it('动作按钮的 loading 不在本次规则里误删：开关与提交按钮仍按原契约', () => {
    // 这里只是防止一刀切：菜单加载骨架不等于禁止按钮转圈。
    const sw = comp('SwitchWithLoading')
    expect(sw).toContain('DshSpin')
    expect(sw).toContain('aria-busy="true"')
    const web = comp('WebRuntimeCard')
    expect(web).toContain("loading={action === 'save'}")
    expect(web).toContain("loading={action === 'restore'}")
  })
})
