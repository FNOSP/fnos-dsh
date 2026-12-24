import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

/**
 * 仓库的 DSH 运行时基线，从 pnpm catalog 读取。
 *
 * 不在测试里重述版本号：catalog 是唯一版本源，测试只需证明兼容声明与它一致。
 * 写死字面量会让基线更新时多一处必须同步修改的地方，而漏改只报「版本不匹配」。
 */
async function workspaceRuntimeBaseline(): Promise<string> {
  const workspace = await readFile(new URL('../../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
  const match = workspace.match(/'@deepseek-ai\/dsh':\s*(\d[0-9A-Za-z.+-]*)/u)
  if (match?.[1] === undefined) throw new Error('pnpm-workspace.yaml must declare @deepseek-ai/dsh in the catalog')
  return match[1]
}

describe('dsh-fnos package contract', () => {
  it('declares the remote desktopFiles namespace before using it', async () => {
    // FNOS-084：rc.5 的 DSH 运行时所需共享依赖对齐到 cordis 4.2.1 与
    // schemastery 3.20.1；本插件只沿用 catalog 协议，不直接锚定版本。
    // 三类真实调用（Remote 兼容包装、配置表单和会话作用域）需在同一份运行时上解析。
    const contract = await readFile(new URL('../../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
    expect(contract).toMatch(/^\s+'@deepseek-ai\/cordis': ~4\.2\.1$/mu)
    expect(contract).toMatch(/^\s+'@deepseek-ai\/schemastery': ~3\.20\.1$/mu)
    const source = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')

    expect(source).toMatch(/export const inject = \[[\s\S]*'remote', 'remote\.desktopFiles'/u)
    expect(source).toContain('ctx.remote.desktopFiles')
  })

  /**
   * The built entry must export a runtime `Config` **value**.
   *
   * DSH resolves a settings namespace through `entry.fiber.runtime.Config`, and
   * Cordis populates that field only from an export literally named `Config`
   * (`Context.registry.plugin` builds `{ ..., Config: plugin.Config }`). A
   * type-only `interface Config` erases at build time, so every
   * `settings.update('dsh-fnos', …)` then fails with `No configurable plugin
   * entry "dsh-fnos"` and the DSH webserver answers the rejected route with an
   * empty-body `400` — the exact symptom this test exists to prevent.
   *
   * This reads `lib/` rather than `src/` on purpose: an assertion against
   * `src/` passes before the build and cannot see a stale artifact, which is
   * how the defect reached the shipped FPK.
   */
  it('ships a built entry that exports the runtime Config schema value', async () => {
    const built = await readFile(new URL('../../lib/index.js', import.meta.url), 'utf8')
    // The bundler wraps the export list across lines, so normalize whitespace
    // and strip `type` markers before splitting it into names.
    const exportList = built.match(/export\s*\{[^}]*\}/u)?.[0] ?? ''
    const exportedNames = exportList
      .replace(/^export\s*\{/u, '')
      .replace(/\}$/u, '')
      .split(',')
      .map(name => name.trim().replace(/^type\s+/u, ''))
      .filter(Boolean)

    expect(exportedNames).toContain('Config')

    // The built module must be importable and expose a real schema, not undefined.
    const module = await import(new URL('../../lib/index.js', import.meta.url).href) as { Config?: unknown }
    expect(module.Config).toBeDefined()
    expect(typeof (module.Config as { toJSON?: unknown })?.toJSON).toBe('function')
  })

  it('declares every fnOS API scope the client actually calls', async () => {
    // fnOS 只在 manifest 的 api-scope 里授权能力。调用一个未声明的接口时，
    // 宿主桥不会 reject，而是**永不 settle**——调用方的 `await` 就此挂起。
    // 授权目录列表就是这样卡在「正在加载」的：校验逻辑调用了
    // `authorizeUserFile`（需要 `trim.file.userAccess`），而 resource 里
    // 只声明了 sharedAccess/userAcl/path。
    const resource = JSON.parse(
      await readFile(new URL('../../../../apps/fn-deepseek-harness/config/resource', import.meta.url), 'utf8'),
    ) as { 'api-scope': string[] }
    const declared = new Set(resource['api-scope'])

    // 前端 JS SDK 与后端 API 的 scope 归属来自 fnOS 官方文档的能力表。
    const requiredByCall = {
      'sdk.pickSharedFile': 'trim.file.sharedAccess',
      'trim.file.getSharedAccessibleFolders': 'trim.file.sharedAccess',
      'trim.file.getUserAccessibleFolders': 'trim.file.userAccess',
      'trim.file.checkUserACL': 'trim.file.userAcl',
      'trim.file.convertPath': 'trim.file.path',
    } as const

    const sources = await Promise.all([
      'client/services/authorized-directories-eviction.ts',
      'client/services/sdk.ts',
      'host/authorized-directories.ts',
    ].map(path => readFile(new URL(`../../src/${path}`, import.meta.url), 'utf8')))
    const combined = sources.join('\n')

    const missing = Object.entries(requiredByCall)
      .filter(([call]) => combined.includes(call))
      .filter(([, scope]) => !declared.has(scope))
      .map(([call, scope]) => `${call} needs ${scope}`)

    expect(missing).toEqual([])
  })

  it('never probes permissions with the interactive authorize endpoints', async () => {
    // `authorizeSharedFile` / `authorizeUserFile` 是「申请授权」接口：调用会给
    // 用户弹出「申请访问以下文件」确认框并等待操作，返回值只说明「这次申请」
    // 的结果。用它们做列表校验会让每次刷新都弹框，且判定依据本身不成立。
    // 校验必须走无交互的查询接口（getSharedAccessibleFolders /
    // getUserAccessibleFolders）并由 Host 标注 `valid`。
    const clientSources = await Promise.all([
      'client/services/authorized-directories-eviction.ts',
      'client/services/sdk.ts',
      'components/AuthorizedDirectoriesCard.tsx',
    ].map(path => readFile(new URL(`../../src/${path}`, import.meta.url), 'utf8')))
    const combined = clientSources.join('\n')
    // 注释里会提到这两个接口并说明为什么不使用，只检查可执行代码。
    const code = combined.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

    expect(code).not.toContain('authorizeSharedFile')
    expect(code).not.toContain('authorizeUserFile')

    const host = await readFile(new URL('../../src/host/authorized-directories.ts', import.meta.url), 'utf8')
    // Host 侧只用查询接口，且必须覆盖用户授权目录这一类。
    expect(host).toContain('trim.file.getUserAccessibleFolders')
  })

  it('registers fn through DSH commandUi and keeps directory browsing as input completion', async () => {
    const source = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    const slashSource = await readFile(new URL('../../src/client/input-references/fnos-command-source.ts', import.meta.url), 'utf8')
    expect(source).toContain('createFnosDirectorySource')
    expect(source).toContain('registerSource(directorySource)')
    expect(source).toContain('createFnosCommandContribution')
    expect(source).toContain('commandUi.register')
    expect(source).toContain("'commandUi'")
    expect(slashSource).toContain("trigger: '/'" )
    expect(slashSource).toContain("name: 'fnos-directory'")
    expect(slashSource).toContain("action === 'drill'")
    expect(slashSource).toContain('requestAuthorizedEntries')
    expect(slashSource).not.toContain('commandCandidate')
  })

  it('declares a bundle and an early web client with theme ordering', async () => {
    const manifest = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as {
      name: string
      version: string
      dsh: { bundle: { patch: string }, client: { platform: string, immediately: boolean, inject: string[] } }
      devDependencies: { '@trimjs/web-app': string, '@tnnevol/dsh-semi-ui': string }
    }
    expect(manifest.name).toBe('@tnnevol/dsh-fnos')
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u)
    expect(manifest.dsh.bundle.patch).toBe('./cordis.patch.yml')
    expect(manifest.dsh.client.platform).toBe('web')
    expect(manifest.dsh.client.immediately).toBe(true)
    expect(manifest.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-theme')
    expect(manifest.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-commands')
    expect(manifest.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-settings')
    // 配置入口迁到插件管理页后，`settings.plugins.tab` 不再使用，因此
    // `dsh-client-ui-settings-plugins` 也从依赖里移除了。
    expect(manifest.dsh.client.inject).not.toContain('@deepseek-ai/dsh-client-ui-settings-plugins')
    expect(manifest.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-plugin-manager')
    expect(manifest.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-workspace')
    expect(manifest.dsh.client.inject).not.toContain('@deepseek-ai/dsh-client-ui-directory-picker-browse')
    expect(manifest.devDependencies['@trimjs/web-app']).toBe('catalog:')
    expect(manifest.devDependencies['@tnnevol/dsh-semi-ui']).toBe('workspace:*')
  })

  it('adapts DSH present.open to the fnOS iframe opener', async () => {
    const source = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    const hostIndex = await readFile(new URL('../../src/index.ts', import.meta.url), 'utf8')
    const client = await readFile(new URL('../../src/client/services/present-open.ts', import.meta.url), 'utf8')
    const host = await readFile(new URL('../../src/host/presented-open.ts', import.meta.url), 'utf8')
    const contract = await readFile(new URL('../../src/contracts/presented-open-contract.ts', import.meta.url), 'utf8')
    expect(source).toContain('installFnosPresentedOpen(createTrimApp)')
    expect(client).toContain("url.pathname === DSH_PRESENT_HOST_PATH")
    expect(client).toContain("url.pathname !== DSH_PRESENT_OPEN_PATH")
    expect(client).toContain('sdk.openFile(value.path)')
    expect(client).toContain('sdk.openFileManager(value.path)')
    expect(host).toContain("path: FNOS_PRESENTED_PATH_RESOLVE_PATH")
    expect(host).toContain('resolvePresentedPath(ctx, request, lifetime.signal)')
    expect(host).toContain('workspaceFiles.stat')
    expect(host).toContain('fs.processPathFromHostPath')
    expect(contract).toContain("'/fnos-plugins/present/resolve'")
    expect(hostIndex).toContain('registerPresentedPathRoute(ctx)')
  })

  it('does not block fnOS routes on the optional ApiProxy service', async () => {
    const source = await readFile(new URL('../../src/index.ts', import.meta.url), 'utf8')
    expect(source).toMatch(/export const inject = \['webServer', 'settings'\]/u)
    expect(source).not.toMatch(/export const inject = \['webServer', 'settings', 'apiProxy'\]/u)
  })

  it('only registers itself and does not patch the official directory picker', async () => {
    const patch = await readFile(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
    expect(patch).toContain('id: dsh-fnos')
    expect(patch).toContain("name: '@tnnevol/dsh-fnos'")
    expect(patch).not.toContain('directory-picker')
    expect(patch).not.toContain('@deepseek-ai/dsh-host-directory-picker-browse')
  })

  it('配置入口在侧栏底部（sidebar.footer.action），详情页不再挂配置块', async () => {
    const source = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    /*
      入口位置最终落在 `sidebar.footer.action`：侧栏里唯一「应用级、可叠加、
      与设置同级」的座位，展开态与设置行同高同宽，折叠态同为 36×36 rail 控件。

      走过的两条弯路都留在实现注释里：面板行（`sidebar.panellist`）要求配对
      `main` 视图且点击会切主区域；「更多」菜单（`sidebar.panellist.actions`）
      属于全局面板分组，把应用入口埋进了两级菜单。
    */
    expect(source).toContain("ctx.slots.inject('sidebar.footer.action'")
    expect(source).toContain("id: 'dsh-fnos-footer-entry'")
    // 入口已搬走：「更多」菜单里不再有飞牛 OS / 刷新 / 重启任何一行。
    expect(source).not.toContain("ctx.slots.inject('sidebar.panellist.actions'")
    expect(source).not.toContain("ctx.slots.inject('plugins.detail.section'")
    expect(source).not.toContain("ctx.slots.inject('settings.plugins.tab'")
    expect(source).toContain('installFnosBrowserRefreshShortcut')
    /*
      刷新与重启**已不在会话头部菜单里**：它们是应用级动作，与当前会话无关，
      现在由侧栏底部「飞牛 OS」下拉菜单承载（`FnosFooterEntry` →
      `services/web-actions.ts`）。
    */
    const headerAction = await readFile(new URL('../../src/components/FnosSessionLogHeaderAction.tsx', import.meta.url), 'utf8')
    expect(headerAction).not.toContain("id: 'refresh'")
    expect(headerAction).not.toContain("id: 'restart'")
    expect(headerAction).not.toContain('__fnos-gateway/control/web/restart')
    const webActions = await readFile(new URL('../../src/client/services/web-actions.ts', import.meta.url), 'utf8')
    // FNOS-076：全环境动作不再从浏览器直打网关控制地址，统一走受登录态保护的宿主同源路由。
    expect(webActions).not.toContain('__fnos-gateway/control/web/restart')
    expect(webActions).toContain('FNOS_WEB_RESTART_ROUTE')
    expect(webActions).toContain('restartFnosWeb')
    expect(webActions).toContain('location.reload()')
    const contract = await readFile(new URL('../../src/contracts/web-actions-contract.ts', import.meta.url), 'utf8')
    expect(contract).toContain("FNOS_WEB_RESTART_ROUTE = '/plugins/dsh-fnos/web-actions/restart'")
    expect(contract).toContain('FnosWebRestartResponse')
    const refreshShortcut = await readFile(new URL('../../src/client/shortcuts/browser-refresh-shortcut.ts', import.meta.url), 'utf8')
    expect(refreshShortcut).toContain('DshHotKeys')
    expect(refreshShortcut).toContain('DshHotKeys.Keys.F5')
    /*
      `Ctrl/Cmd + R` **没法**走官方：`isWebBindingAllowed` 不允许 Web 占用浏览器
      刷新键（`KeyR + control` 不在任何允许集合里），注册会抛
      `Unsupported Web shortcut` 并让整个插件加载失败。
      所以三个组合都留在这条自建路径上。
    */
    expect(refreshShortcut).toContain('DshHotKeys.Keys.Control')
    expect(refreshShortcut).toContain('DshHotKeys.Keys.Meta')
    expect(refreshShortcut).toContain('getListenerTarget: () => window')
    expect(refreshShortcut).toContain('event.preventDefault()')
    expect(refreshShortcut).toContain('window.location.reload()')
    const refreshShortcutMatcher = await readFile(new URL('../../src/client/shortcuts/browser-refresh-shortcut-matcher.ts', import.meta.url), 'utf8')
    expect(refreshShortcutMatcher).toContain("event.key === 'F5'")
    expect(refreshShortcutMatcher).toContain("event.key.toLowerCase() === 'r'")
    /*
      `Cmd/Ctrl + ,` 归**飞牛设置**，`Cmd/Ctrl + Alt + ,` 归 **DSH 官方设置**。

      改用官方 `ctx.shortcuts.register` 后：
      - 命令会出现在 DSH 的「快捷键」面板里，可自定义；
      - `defaults` 按 `<runtime>:<platform>` 分别给默认键；
      - `resolve` 返回 `handled` 时官方先 `preventDefault` 再 `run()`，所以
        **浏览器拿 `Ctrl+,` 开自己设置的那一步被拦住**——这条必须保住。
    */
    expect(source).toContain('registerOfficialShortcuts')
    const officialShortcuts = await readFile(new URL('../../src/client/shortcuts/official-shortcuts.ts', import.meta.url), 'utf8')
    expect(officialShortcuts).toContain('ctx.shortcuts.register(')
    expect(officialShortcuts).toContain("const SETTINGS_SHORTCUT_ID = 'fnos.settings.open' as ShortcutCommandId")
    /*
      刷新**没有**走官方：`isWebBindingAllowed` 不允许 Web 占用浏览器刷新键，
      注册会抛 `Unsupported Web shortcut` 并让整个插件加载失败。
    */
    expect(officialShortcuts).not.toContain("id: 'fnos.browser.reload'")
    // web 下占 primary+Comma：官方 settings.open 在 web 用的是 primary+alt+Comma。
    expect(officialShortcuts).toContain("const SETTINGS_SHORTCUT: ShortcutBinding = { code: 'Comma', modifiers: ['primary'] }")
    expect(officialShortcuts).toContain("'web:macos': SETTINGS_SHORTCUT")
    expect(officialShortcuts).toContain("'web:windows': SETTINGS_SHORTCUT")
    // 返回 handled 才会被官方 preventDefault —— 阻拦浏览器默认行为的关键。
    expect(officialShortcuts).toContain("return { status: 'handled', run: openSettings }")
    expect(officialShortcuts).toContain('configDialogStore.set(true)')

    // 设置快捷键在全部 Web 环境都要拦截，不再按网关环境放行。
    expect(officialShortcuts).not.toContain('isFnosGatewayEnvironment')
    expect(officialShortcuts).not.toContain("status: 'pass'")
    // Linux Web 不允许声明可编辑的 primary+Comma 默认键；改用官方固定操作兜底。
    expect(officialShortcuts).toContain("ctx.shortcuts.runtime === 'web' && ctx.shortcuts.platform === 'linux'")
    expect(officialShortcuts).toContain('ctx.shortcuts.registerFixed(')
    expect(officialShortcuts).toContain('ctx.shortcuts.observeFixedInput(')
    expect(officialShortcuts).toContain('input.consume()')
    /*
      **`regions` 必须含 `editable`。** 焦点在聊天输入框时 `region` 是
      `editable`；只写 `page` 会让 dispatch 直接 `pass`——命令被跳过、
      浏览器去开自己的设置，而**控制台没有任何报错**（2026-11-26 真机踩到）。
    */
    expect(officialShortcuts).toContain("regions: ['page', 'editable']")

    // 自建的 window 捕获方案已删除。
    const removed = await readFile(new URL('../../src/client/shortcuts/settings-shortcut.ts', import.meta.url), 'utf8').catch(() => undefined)
    expect(removed).toBeUndefined()
  })

  it('keeps the cancel-authorization label stable while adding a directory', async () => {
    const source = await readFile(new URL('../../src/components/AuthorizedDirectoriesCard.tsx', import.meta.url), 'utf8')
    expect(source).toContain("{t('delete')}")
    expect(source).not.toContain("{busy ? t('deleting') : t('delete')}")
  })

  it('saves gateway proxy paths with Ctrl/Cmd+S from the textarea', async () => {
    // 代理配置已从「授权目录」卡片拆到独立分组，快捷键行为随之迁移。
    const source = await readFile(new URL('../../src/components/GatewayProxyCard.tsx', import.meta.url), 'utf8')
    expect(source).toContain('handleKeyDown')
    expect(source).toContain("event.key === 's'")
    expect(source).toContain('event.preventDefault()')
    expect(source).toContain('void save()')
    expect(source).toContain('onKeyDown={handleKeyDown}')
  })

  it('adapts opening the DSH settings document to fnOS', async () => {
    const host = await readFile(new URL('../../src/host/authorized-directories.ts', import.meta.url), 'utf8')
    const action = await readFile(new URL('../../src/components/FnosSettingsDocumentAction.tsx', import.meta.url), 'utf8')
    const style = await readFile(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const contract = await readFile(new URL('../../src/contracts/settings-document-contract.ts', import.meta.url), 'utf8')
    const index = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    expect(host).toContain('ctx.settings.prepareDocument()')
    expect(host).toContain('FNOS_SETTINGS_DOCUMENT_PATH')
    expect(action).toContain('requestSettingsDocumentPath')
    expect(action).toContain('sdk.openFile(path)')
    expect(action).toContain('DshIconSetting as IconSetting')
    expect(action).toContain('<IconSetting />')
    expect(action).toContain('type="secondary"')
    expect(action).toContain('theme="outline"')
    expect(style).toContain('.dsh-fnos-settings-document-button')
    expect(style).toContain('margin-right: 6px')
    expect(index).toContain("id: 'open-document'")
    expect(index).toContain('priority: -1')
    expect(index).toContain('FnosSettingsDocumentAction')
    expect(contract).toContain("'/plugins/dsh-fnos/settings/document'")
  })

  it('replaces the fnOS Session log utility with a computer/NAS menu', async () => {
    const index = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    const action = await readFile(new URL('../../src/components/FnosSessionLogHeaderAction.tsx', import.meta.url), 'utf8')
    const host = await readFile(new URL('../../src/host/authorized-directories.ts', import.meta.url), 'utf8')
    const contract = await readFile(new URL('../../src/contracts/session-log-export-contract.ts', import.meta.url), 'utf8')
    const style = await readFile(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const theme = await readFile(new URL('../../../../packages/dsh-semi-ui/src/theme.scss', import.meta.url), 'utf8')
    const seats = await readFile(new URL('../../src/client/header-utility-seats.ts', import.meta.url), 'utf8')
    expect(seats).toContain("id: 'session-log-download'")
    expect(index).toMatch(/ctx\.slots\.register\(\{\s*\.\.\.FNOS_SESSION_LOG_SEAT,/u)
    expect(index).toContain('FnosSessionLogHeaderAction')
    expect(action).toContain('Menu')
    expect(action).toContain('IconEllipsisOutlineRegular')
    // 触发按钮是纯图标：不带文案、不带边框。它打开「导出到电脑 / 导出到 NAS」
    // 两项菜单，`Ellipsis` 才表示「还有更多操作」。
    expect(action).not.toContain('DshIconDownload')
    expect(action).not.toContain('DshButton')
    expect(action).not.toContain('DshDropdown')
    expect(action).not.toContain('dsh-fnos-session-log-button-icon')
    // 菜单项自带图标，与官方 session-log-export 一致。
    expect(action).toContain('<IconDownloadOutlineRegular />')
    // 「在应用中打开」用官方 session-open-with 同款箭头（未取到应用图标时的回退）。
    expect(action).toContain('<IconRightUpOutlineRegular />')
    // 「文件管理」用 NAS 彩色的文件管理器图标，而不是单色文件夹。
    expect(action).toContain('<FnosFileManagerIcon size={18} />')
    expect(action).toContain('aria-haspopup="menu"')
    // 文案只出现在 aria-label 上（无障碍需要），不作为可见文字渲染。
    // 文案与官方同款「更多操作」，不再自称 "Session log"——那个名字藏在菜单内容里
    // 看不出来，用户看到的是一个「…」，叫「更多操作」才与它的外观一致。
    expect(action).toContain("aria-label={t('sessionLogMoreActions')}")
    expect(action).toMatch(/<DshTooltip\s+content=\{t\('sessionLogMoreActions'\)\}\s+position="bottom"\s+condition=\{!isMobileDevice\(\)\}\s*>/u)
    expect(action).not.toContain("{t('sessionLog')}</")
    // 28px 圆形纯图标按钮，数值取自官方 session-log-export 的 CSS module。
    expect(style).toMatch(/\.dsh-fnos-session-log-button \{[^}]*width: 28px;/u)
    expect(style).toMatch(/\.dsh-fnos-session-log-button \{[^}]*height: 28px;/u)
    expect(style).toMatch(/\.dsh-fnos-session-log-button \{[^}]*border: none;/u)
    expect(style).toMatch(/\.dsh-fnos-session-log-button \{[^}]*background: transparent;/u)
    expect(style).toMatch(/\.dsh-fnos-session-log-button svg \{[^}]*width: 15px;/u)
    expect(style).toContain('.dsh-fnos-session-log-button:hover')
    expect(action).toContain('nasExportEnabled')
    expect(theme).toContain('.semi-button.semi-button-solid:not(.semi-button-disabled)')
    expect(theme).toContain(':not([data-ds-dark-theme]) .semi-button.semi-button-solid:not(.semi-button-disabled)')
    expect(theme).toContain('body[data-dsh-semi-theme][data-ds-dark-theme] .semi-button.semi-button-solid:not(.semi-button-disabled)')
    expect(action).toContain('DshTree')
    // 导出进度/结果提示由官方 session-log-export 负责，本插件不再弹第二层。
    expect(action).not.toContain('dsh-fnos-session-log-progress-dialog')
    expect(action).not.toContain('useSessionLogDownload')
    expect(action).not.toContain('dismissDownload')

    // 悬停提示与官方「更多操作」一致。
    expect(action).toContain('DshTooltip')

    /*
      官方「更多操作」不在任何插槽里（宿主直接 renderFactorySlot 渲染），
      priority:-1 那套插槽遮蔽对它无效，只能在样式层隐藏。守卫要求：
      多重属性组合选择器，且作用域限定在会话头部容器内，避免误伤工作区行等
      其它右键菜单触发器。
    */
    /*
      选择器必须是**后代**而不是直接子元素（2026-12-14 真机修正）。

      官方那颗按钮被 Semi 的 `Tooltip` 包了一层无类名 `<span>`，真机 DOM 是
      `div.headerUtilities > span > button[data-context-menu-trigger]`。原先用
      `>` 直接子选择器，一条都匹配不到，界面上因此并排出现两个「…」——规则看着
      在，但从没生效过。守卫同时钉住「隐藏 button」与「隐藏那层空 span」，只隐
      button 会留下占位把本插件按钮挤偏。
    */
    expect(style).toMatch(/\[class\*='headerUtilities'\]\s*button\[data-context-menu-trigger\]/u)
    expect(style).toMatch(/\[class\*='headerUtilities'\]\s*button\[class\*='headerMenuButton'\]\[data-context-menu-trigger\]/u)
    expect(style).toMatch(/\[class\*='headerUtilities'\]\s*>\s*span:has\(>\s*button\[data-context-menu-trigger\]\)/u)
    // 反例守卫：直接子选择器连不上被 Tooltip 包裹的官方按钮，写回去必然失效。
    expect(style).not.toMatch(/\[class\*='headerUtilities'\]\s*>\s*button\[data-context-menu-trigger\]/u)
    expect(style).not.toMatch(/^\[data-context-menu-trigger\]/mu)
    expect(action).not.toContain('treeCheckable')
    // 上游取数走 DSH 自己的 /api/session.export。早前走 ctx.get('apiProxy')
    // 是死的：全仓与上游都没有该服务的提供方，取值恒为 undefined，每次
    // 「导出到 NAS」都必然 503。这里钉住不再回到那个写法——只匹配代码调用，
    // 避免被解释该 bug 的注释误伤。
    expect(host).toContain('/api/session.export')
    expect(host).not.toMatch(/=\s*ctx\.get\(['"]apiProxy['"]\)/u)
    expect(host).toContain("url.searchParams.set('includeDescendants', 'true')")
    expect(host).toContain('req.headers.cookie')
    expect(host).toContain('fetchSessionLogZip(ctx, request.sessionId, abortController.signal, req.headers.cookie)')
    expect(contract).toContain("'/plugins/dsh-fnos/session-log/export'")
  })

  it('keeps the original DSH workspace flow and augments it with a shortcut', async () => {
    const source = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    const shortcut = await readFile(new URL('../../src/client/shortcuts/workspace-authorized-shortcut.ts', import.meta.url), 'utf8')
    const clientStyle = await readFile(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    expect(source).toContain('installWorkspaceAuthorizedShortcut')
    expect(source).not.toContain('directoryFlow')
    // FNOS-072：工作区目录选择改用独立授权选择器（仅文件夹、单选）。
    const pickerComponent = await readFile(new URL('../../src/components/FnosAuthorizedPicker.tsx', import.meta.url), 'utf8')
    expect(shortcut).toContain('FnosAuthorizedPicker')
    expect(shortcut).toContain('selectionMode: \'single\'')
    expect(shortcut).toContain('selectionType: \'folder\'')
    expect(shortcut).toContain('allowContextMenu: true')
    expect(pickerComponent).toContain('requestAuthorizedEntries')
    expect(shortcut).not.toContain('DshDropdown')
    expect(shortcut).toContain('DshIconButton as IconButton')
    expect(shortcut).toContain('fillAfterOpening(dialog, selection.path)')
    expect(shortcut).toContain('function submitPathInput')
    expect(shortcut).toContain('submitAfterInputUpdate(dialog)')
    expect(shortcut).toContain('event.preventDefault()')
    expect(shortcut).not.toContain('input.blur()')
    expect(shortcut).not.toContain('new KeyboardEvent')
    expect(shortcut).not.toContain('installSemiDshTheme')

    const client = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    expect(client).toContain("from '@tnnevol/dsh-semi-ui'")
    expect(client).toContain("installSemiDshTheme(), 'dsh-fnos: Semi DSH theme'")


    const themeRuntime = await readFile(new URL('../../../../packages/dsh-semi-ui/src/theme.ts', import.meta.url), 'utf8')
    const semiTheme = await readFile(new URL('../../../../packages/dsh-semi-ui/src/theme.scss', import.meta.url), 'utf8')
    expect(semiTheme).toContain('data-dsh-semi-theme')
    expect(themeRuntime).toContain("const SEMI_THEME_MODE_ATTRIBUTE = 'theme-mode'")
    expect(themeRuntime).toContain('data-ds-dark-theme')
    expect(themeRuntime).toContain("setAttribute(SEMI_THEME_MODE_ATTRIBUTE, document.body.hasAttribute(DSH_DARK_THEME_ATTRIBUTE) ? 'dark' : 'light')")
    expect(themeRuntime).toContain('MutationObserver')
    expect(semiTheme).toContain('--semi-color-bg-3: var(--dsw-alias-bg-layer-3)')
    expect(semiTheme).toContain('--semi-color-text-0: var(--dsw-alias-label-primary)')
    expect(semiTheme).toContain('.semi-dropdown-wrapper')
    expect(semiTheme).toContain('.semi-tooltip-wrapper')
    expect(semiTheme).toContain('background-color: var(--dsw-alias-tooltip-bg)')
    expect(semiTheme).toContain('color: var(--dsw-static-neutral-bluish-00)')
    expect(semiTheme).toContain('pointer-events: none')
    expect(clientStyle).toContain('.dsh-fnos-path-panel-tree {')
    expect(clientStyle).toContain('.semi-tree-option-list {')
    expect(clientStyle).toContain('overflow-x: auto')
    expect(clientStyle).toContain('width: 100% !important')
    expect(semiTheme).toContain('semi-checkbox-unChecked:hover')
    expect(semiTheme).toContain('.semi-checkbox:not(.semi-checkbox-checked):not(.semi-checkbox-indeterminate):hover')
    expect(semiTheme).toContain('.semi-tree-option-disabled .semi-tree-option-label')
    expect(semiTheme).not.toContain('data-dsh-fnos-link')

    expect(semiTheme).not.toContain('data-dsh-fnos-input-references')
    // FNOS-034：面板改用 Tree 直接渲染在自有容器里，不再有 TreeSelect 的
    // `borderless` 触发态；面板几何由 CSS 决定，不靠 Semi 的 popper 内联样式。
    // 右键菜单也已改为自绘（Semi Dropdown 的定位依赖锚点 rect，喂零尺寸锚点
    // 会被算到面板角落），因此整个文件不再需要 `getPopupContainer`。
    expect(pickerComponent).not.toContain('TreeSelect')
    expect(pickerComponent).not.toContain('getPopupContainer')
    expect(pickerComponent).toContain('multiple')
    expect(pickerComponent).toContain("checkRelation: 'unRelated'")
    expect(pickerComponent).not.toContain('treeCheckable')
    expect(pickerComponent).not.toContain('new KeyboardEvent')
    expect(semiTheme).toContain('.dsh-fnos-input-picker-trigger')
    expect(semiTheme).toContain('border: none;')
    expect(semiTheme).toContain('background: var(--dsw-static-neutral-bluish-00);')
    expect(semiTheme).toContain('border-color: var(--dsw-static-neutral-bluish-1000);')
    expect(semiTheme).toContain('color: var(--dsw-static-neutral-bluish-1000);')
    expect(semiTheme).toContain('background: var(--dsw-static-neutral-bluish-1000);')
    expect(semiTheme).toContain('border-color: var(--dsw-static-neutral-bluish-00);')
    expect(semiTheme).toContain('color: var(--dsw-static-neutral-bluish-00);')
    expect(semiTheme).toContain(':not([data-ds-dark-theme]) .semi-button.semi-button-primary.semi-button-solid:not(.semi-button-disabled)')
    expect(semiTheme).toContain('background-color: var(--dsw-static-neutral-bluish-1000);')
    expect(semiTheme).toContain('color: var(--dsw-static-neutral-bluish-00);')
    expect(semiTheme).toContain('body[data-dsh-semi-theme][data-ds-dark-theme] .semi-button.semi-button-primary.semi-button-solid:not(.semi-button-disabled)')
    // 侧栏底部按钮连同其专属样式已移除；菜单项沿用官方 MenuItemButton 样式。
    expect(semiTheme).not.toContain('.semi-button.dsh-fnos-web-refresh')
    expect(semiTheme).not.toContain('height: 42px')
    expect(semiTheme).not.toContain('font-size: 14px')
    expect(semiTheme).toContain('background: transparent;')
    expect(semiTheme).toContain('var(--dsw-alias-interactive-bg-hover);')
    expect(semiTheme).toContain('--semi-border-radius-full: 9999px;')
    expect(semiTheme).toContain('font-weight: 400;')
    expect(semiTheme).not.toContain('!important')
    expect(semiTheme).toContain('var(--dsw-shadow-lv3)')
    // 底部按钮组样式已随组件删除，不再有这些类。
    expect(semiTheme).not.toContain('.dsh-fnos-web-actions--collapsed')
  })

  it('keeps fnOS file and folder references in the native input draft', async () => {
    const actions = await readFile(new URL('../../src/client/input-references/input-reference-actions.ts', import.meta.url), 'utf8')
    expect(actions).toContain("appearance: reference.kind === 'directory' ? 'folder' : 'file'")
    expect(actions).toContain('referenceLabel')
    expect(actions).toContain('restoreFnosInputCaret')
    expect(actions).toContain('fnosReferenceDraftText')
    expect(actions).toContain("return '\\uFFFC'")
    expect(actions).toContain("slash/input-insert-reference")
    expect(actions).toContain("appearance: reference.kind === 'directory' ? 'folder' : 'file'")
    expect(actions).not.toContain('\\u00a0')
    const picker = await readFile(new URL('../../src/components/FnosAuthorizedPathPicker.tsx', import.meta.url), 'utf8')
    expect(picker).toContain('const value = desiredPaths ?? EMPTY_TREE_VALUE')
    const pickerStyle = await readFile(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    // FNOS-034：选择器不再是固定 560px 的下拉，而是贴齐输入卡片的浮层。
    // 这里钉住「没有固定像素宽度」这件事——一旦有人把宽度常量写回来，
    // 面板就不再跟随卡片宽度，窄屏也会重新出现横向滚动。
    expect(pickerStyle).not.toContain('min(560px, calc(100vw - 32px))')
    expect(pickerStyle).toMatch(/\.dsh-fnos-path-panel \{[^}]*left: 0;[^}]*right: 0;/u)
    expect(pickerStyle).toContain('overflow-x: auto')
    expect(picker).toContain('insertedTreePaths.current.clear()')
    // 归一化只保留绝对路径并去重，父子路径互不折叠。
    const tree = await readFile(new URL('../../src/client/input-references/picker-tree.ts', import.meta.url), 'utf8')
    expect(tree).toContain('export function selectedPaths')
    expect(tree).toContain('return [...new Set(')
  })

  it('文件管理入口收进 Session log 菜单，头部只保留一个菜单按钮', async () => {
    const index = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    const action = await readFile(new URL('../../src/components/FnosOpenInHeaderAction.tsx', import.meta.url), 'utf8')
    const locales = await readFile(new URL('../../src/client/locales.ts', import.meta.url), 'utf8')

    // 座位形状集中在 header-utility-seats.ts，其顺序由
    // tests/client/header-utility-order.spec.ts 用真实 SlotCore 验证。
    const seats = await readFile(new URL('../../src/client/header-utility-seats.ts', import.meta.url), 'utf8')
    expect(seats).toContain("id: 'open-in-app'")

    // 只注册 Session log 一个座位：文件管理入口已收进它的「在应用中打开」二级项，
    // 会话头部不再出现两个外观相同的「…」按钮。
    expect(index).toMatch(/ctx\.slots\.register\(\{\s*\.\.\.FNOS_SESSION_LOG_SEAT,/u)
    expect(index).not.toMatch(/ctx\.slots\.register\(\{\s*\.\.\.FNOS_OPEN_IN_APP_SEAT,/u)
    // 注释里可以提到该组件（解释为何保留文件），但不能再把它注册进插槽。
    expect(index).not.toMatch(/ctx\.slots\.register\([^)]*FnosOpenInHeaderAction/u)

    // 二级菜单项与处理：宿主桥可用时给出「在应用中打开 → 文件管理」。
    const menu = await readFile(new URL('../../src/components/FnosSessionLogHeaderAction.tsx', import.meta.url), 'utf8')
    expect(menu).toContain("id: 'openInApp'")
    expect(menu).toContain("id: 'fileManager'")
    expect(menu).toContain('openFnosFileManager')
    expect(menu).toContain('showsFnosFileManagerEntry')
    // 只在网关环境注册 fnOS 座位，非网关环境保持官方行为。
    expect(index).toContain('isFnosGatewayEnvironment()')

    // 用的是 fnOS 原生的文件管理器，而不是对目录无意义的 openFile。
    expect(action).toContain('openFileManager')
    expect(action).toContain("label: t => t('fileManager')")
    expect(action).toContain("tooltip: (t, appName) => t('openInAppTooltip').replace('{app}', appName)")
    expect(locales).toContain("fileManager: '文件管理'")
    expect(locales).toContain("openInAppTooltip: '在{app}打开'")
    expect(action).not.toContain('sdk.openFile(')

    // 分体按钮：左半执行当前操作、右半展开菜单，两半各自可点。这是官方
    // `OpenInAppAction` 的交互，样式数值也按它对齐（见下一条用例）。
    expect(action).toContain('dsh-fnos-open-in-split')
    expect(action).toContain('dsh-fnos-open-in-main')
    expect(action).toContain('dsh-fnos-open-in-chevron')
    expect(action).toContain('selection="fill"')
    expect(action).toContain('aria-haspopup="menu"')
    expect(action).toContain('aria-expanded={open}')
    expect(action).toContain('IconChevronDownOutlineRegular')

    // 左半按钮用 fnOS 文件管理器的真实图标，由插件自己的静态路由提供。
    expect(action).toContain('FnosFileManagerIcon')
    // 官方按钮 15px、菜单行 18px，两者要区分对待。
    expect(action).toContain('current.icon(15)')
    expect(action).toContain('action.icon(18)')
  })

  it('图标以插件自有前缀的资源 URL 引用，不内联进 bundle', async () => {
    const icon = await readFile(new URL('../../src/components/FnosFileManagerIcon.tsx', import.meta.url), 'utf8')
    const host = await readFile(new URL('../../src/host/static-assets.ts', import.meta.url), 'utf8')
    const contract = await readFile(new URL('../../src/contracts/static-assets-contract.ts', import.meta.url), 'utf8')
    const index = await readFile(new URL('../../src/index.ts', import.meta.url), 'utf8')
    const gateway = await readFile(new URL('../../../../packages/fnos-gateway/src/client/bridge.ts', import.meta.url), 'utf8')

    // 客户端只引用 URL；内联 data URL 会随脚本走，且无法随包更新或被缓存。
    expect(icon).toContain('FNOS_STATIC_PREFIX')
    expect(icon).not.toContain('data:image')
    expect(contract).toContain("'/fnos-plugins/static/dsh-fnos'")

    // 插件在 DSH 侧注册同名路由，并显式列举允许读取的资源名——
    // 请求路径只用于查表，不拼进文件系统路径。
    expect(index).toContain('registerStaticAssetRoute')
    expect(host).toContain("kind: 'prefix'")
    expect(host).toContain('FNOS_STATIC_ASSETS')
    expect(host).toContain('isKnownAsset')

    // 网关必须把该前缀列为内置前缀，否则浏览器 bridge 不补应用前缀，
    // fnOS 宿主会用自己的 404 回应。
    expect(gateway).toMatch(/builtinPaths = \[[^\]]*"\/fnos-plugins\/static"/u)

    // 不读取 fnOS 宿主的静态目录。
    expect(host).not.toContain('/usr/trim/www')
  })

  it('分体按钮的样式数值与官方入口一致', async () => {
    const style = await readFile(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    // 头部控件行高与胶囊圆角：官方是 28px / 14px，两半之间用 l4 发丝线分隔。
    expect(style).toContain('.dsh-fnos-open-in-split {')
    expect(style).toMatch(/\.dsh-fnos-open-in-split \{[^}]*height: 28px;/u)
    expect(style).toMatch(/\.dsh-fnos-open-in-split \{[^}]*border-radius: 14px;/u)
    expect(style).toMatch(/\.dsh-fnos-open-in-chevron \{[^}]*border-left: 0\.5px solid var\(--dsw-alias-border-l4\);/u)
    // 两半各自的 hover 反馈与失败态。
    expect(style).toContain('.dsh-fnos-open-in-main:hover:not(:disabled)')
    expect(style).toContain(".dsh-fnos-open-in-main[data-state='error']")
  })

  it('declares the DSH API version used by the client bridge', async () => {
    const compatibility = JSON.parse(await readFile(new URL('../../compatibility.json', import.meta.url), 'utf8')) as {
      dshPluginApi: { version: string, packages: string[] }
    }
    // 基线版本从仓库 catalog 读取：在测试里写死就等于多一处要跟着基线改的地方，
    // 而漏改只会表现为「版本不匹配」，看不出该改哪一边。
    expect(compatibility.dshPluginApi.version).toBe(await workspaceRuntimeBaseline())
    expect(compatibility.dshPluginApi.packages).toEqual([
      '@deepseek-ai/dsh-api-remotes',
      '@deepseek-ai/dsh-api-session-controller',
      '@deepseek-ai/dsh-app-boot',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-shortcuts',
      '@deepseek-ai/dsh-client-ui-commands',
      '@deepseek-ai/dsh-client-ui-conversation',
      '@deepseek-ai/dsh-client-ui-input-trigger',
      '@deepseek-ai/dsh-client-ui-plugin-manager',
      '@deepseek-ai/dsh-client-ui-primitives',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-session',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-shortcuts',
      '@deepseek-ai/dsh-client-ui-sidebar',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-client-ui-theme',
      '@deepseek-ai/dsh-client-ui-workspace',
      '@deepseek-ai/dsh-host-webserver',
      '@deepseek-ai/dsh-session',
      '@deepseek-ai/dsh-session-log-export',
      '@deepseek-ai/dsh-settings',
      '@deepseek-ai/schemastery',
    ])
  })
})
