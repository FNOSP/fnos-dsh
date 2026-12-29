import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeDshBaselineEverywhere } from '../src/commands/version.js'

/**
 * 运行时基线只从 catalog 读取，不在测试里另写一份字面量。
 *
 * 把版本写死在这里，每次更新 DSH 基线都要同时改测试与 catalog 两处：漏改一处，
 * 守卫会在版本已经升级之后继续断言旧值——它与它保护的发布一起过期，报错信息却
 * 只说「不匹配」。仓库其它守卫已按同一理由改为「读来源、不重述值」。
 */
async function runtimeBaseline(): Promise<string> {
  const workspace = await readFile(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
  const match = workspace.match(/'@deepseek-ai\/dsh':\s*(\d[0-9A-Za-z.+-]*)/u)
  if (match?.[1] === undefined) throw new Error('pnpm-workspace.yaml must declare @deepseek-ai/dsh in the catalog')
  return match[1]
}

const targetVersion = await runtimeBaseline()
// 覆盖面刻意含 dsh-failover-search-plugin：本列表被多个仓库级守卫共用
// （基线、清单一致性、catalog 声明）。漏掉它曾使该插件的
// compatibility.json 清单无人守门——FNOS-012-05 立项的正是这个缺口，
// 而当时的守卫在变异检验下对该插件「恒真」。
// 新增插件必须一并加入本列表：漏项 = 该插件的清单与 catalog 声明无人守门。
const pluginDirectories = [
  'dsh-codex-auth-plugin',
  'dsh-connector-plugin',
  'dsh-failover-search-plugin',
  'dsh-fnos-plugin',
  'dsh-midscene-plugin',
  'dsh-opencode-plugin',
  'dsh-semi-ui-showcase-plugin',
  'dsh-zcode-plugin',
]

/**
 * The plugins with a source directory in this repo, mapped to that directory.
 *
 * `dsh-semi-ui-showcase-plugin` is intentionally absent: it is published but
 * not bundled into the package, so it has no entry in the manifest.
 *
 * CodeBuddy was removed from this list on 2026-10-22: it was delisted and no
 * longer bundled with the FPK (see FNOS-025).
 */
const bundledPluginDirectories = {
  '@tnnevol/dsh-codex-auth': 'dsh-codex-auth-plugin',
  '@tnnevol/dsh-failover-search': 'dsh-failover-search-plugin',
  '@tnnevol/dsh-fnos': 'dsh-fnos-plugin',
  '@tnnevol/dsh-midscene': 'dsh-midscene-plugin',
} as const

describe('FNOS-007 DSH baseline', () => {
  it('synchronizes the development host DSH CLI with the FPK catalog', async () => {
    const rootPackage = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8')) as {
      devDependencies: Record<string, string>
    }
    const workspace = await readFile(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
    expect(rootPackage.devDependencies['@deepseek-ai/dsh']).toBe('catalog:')
    expect(rootPackage.devDependencies['@deepseek-ai/dsh-llm-pi-ai']).toBe('catalog:dsh')
    expect(workspace).toMatch(new RegExp(`'@deepseek-ai/dsh':\\s*${targetVersion.replaceAll('.', '\\.')}`, 'u'))
    expect(workspace).toMatch(new RegExp(`'@deepseek-ai/dsh-llm-pi-ai':\\s*${targetVersion.replaceAll('.', '\\.')}`, 'u'))
  })

  it('keeps every plugin DSH dependency on the catalog and its engines.dsh on the runtime baseline', async () => {
    // DSH 运行时版本只有 catalog 一处事实来源（FNOS-029）：插件 manifest 里的
    // peer 与开发依赖一律写 `catalog:dsh`，不写字面版本；兼容判定由
    // `engines.dsh` 承担，它必须等于 catalog 基线，否则本地联调会把插件整体跳过。
    for (const directory of pluginDirectories) {
      const manifest = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8')) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
        peerDependencies?: Record<string, string>
        optionalDependencies?: Record<string, string>
        engines?: { dsh?: string }
      }
      expect(manifest.engines?.dsh, `${directory}:engines.dsh`).toBe(targetVersion)
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const) {
        for (const [name, range] of Object.entries(manifest[field] ?? {})) {
          if (!name.startsWith('@deepseek-ai/dsh')) continue
          expect(range, `${directory}:${field}.${name}`).toBe('catalog:dsh')
        }
      }
    }
  })

  it('declares the runtime baseline in every plugin compatibility manifest', async () => {
    for (const directory of pluginDirectories) {
      const compatibility = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/compatibility.json`, import.meta.url), 'utf8')) as {
        dshPluginApi: { version: string }
      }
      expect(compatibility.dshPluginApi.version, directory).toBe(targetVersion)
    }
  })

  it('keeps every plugin Node floor at the runtime floor', async () => {
    // 0.2.2 起运行时要求 Node >= 24.9.0。插件的 engines.node 比运行时更宽时，
    // 安装期不会报错，问题会推到启动阶段（命令行自检或 Web 健康检查超时）才暴露。
    // 这里与运行时自身声明比对：下限随基线自动更新，不在测试里重述具体版本。
    const runtime = JSON.parse(await readFile(new URL('../../../node_modules/@deepseek-ai/dsh/package.json', import.meta.url), 'utf8')) as {
      engines?: { node?: string }
    }
    const floor = runtime.engines?.node
    expect(floor, 'installed @deepseek-ai/dsh must declare engines.node').toBeTruthy()
    for (const directory of pluginDirectories) {
      const manifest = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8')) as {
        engines?: { node?: string }
      }
      const compatibility = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/compatibility.json`, import.meta.url), 'utf8')) as {
        engines?: { node?: string }
      }
      expect(manifest.engines?.node, `${directory}:engines.node`).toBe(floor)
      expect(compatibility.engines?.node, `${directory}:compatibility engines.node`).toBe(floor)
    }

    // 安装期的门禁常量同样不能与运行时下限漂移：它是「装完起不来」的唯一前置拦截。
    const callback = await readFile(new URL('../../../apps/fn-deepseek-harness/cmd/install_callback', import.meta.url), 'utf8')
    const pinned = /DSH_MIN_NODE_VERSION="(\d+\.\d+\.\d+)"/u.exec(callback)?.[1]
    expect(pinned, 'install_callback must pin DSH_MIN_NODE_VERSION').toBeTruthy()
    const floorNumber = /(\d+\.\d+\.\d+)/u.exec(floor ?? '')?.[1]
    expect(pinned, 'DSH_MIN_NODE_VERSION 应等于运行时 engines.node 的下限').toBe(floorNumber)
  })

  it('keeps every documented install command on the released plugin version', async () => {
    // The install command is executable: a user pastes it. If it lags the
    // released version, `dsh plugin add` installs the old package while the
    // version table beside it claims the new one. `version -- plugin` now
    // rewrites these lines, and this test is the independent check that no
    // page was missed.
    const published = JSON.parse(await readFile(new URL('../../../apps/fn-deepseek-harness/app/published-dsh-plugins.json', import.meta.url), 'utf8')) as {
      plugins: Array<{ name: string, version: string }>
    }
    const documented: Array<[string, string]> = [
      ['plugins/dsh-codex-auth-plugin/README.md', '@tnnevol/dsh-codex-auth'],
      ['plugins/dsh-connector-plugin/README.md', '@tnnevol/dsh-connector'],
      ['plugins/dsh-failover-search-plugin/README.md', '@tnnevol/dsh-failover-search'],
      ['plugins/dsh-fnos-plugin/README.md', '@tnnevol/dsh-fnos'],
      ['plugins/dsh-semi-ui-showcase-plugin/README.md', '@tnnevol/dsh-semi-ui-showcase'],
      ['docs/plugins/dsh-codex-auth.md', '@tnnevol/dsh-codex-auth'],
      ['docs/plugins/dsh-failover-search.md', '@tnnevol/dsh-failover-search'],
      ['docs/plugins/dsh-fnos.md', '@tnnevol/dsh-fnos'],
      ['docs/plugins/index.md', '@tnnevol/dsh-fnos'],
      ['docs/plugins/index.md', '@tnnevol/dsh-failover-search'],
      // midscene 不随 FPK 内置，但它同样发布到 npm、同样有可粘贴的安装命令。
      // 漏掉它曾让该页的安装版本停在旧值而无人报错（实测：文档 0.2.0-rc.2.0、
      // 实际已 0.2.0-rc.2.3，全靠人工核对才发现）。
      ['docs/plugins/dsh-midscene.md', '@tnnevol/dsh-midscene'],
      ['plugins/dsh-midscene-plugin/README.md', '@tnnevol/dsh-midscene'],
      ['docs/plugins/dsh-connector.md', '@tnnevol/dsh-connector'],
    ]
    const showcaseDirectory = 'dsh-semi-ui-showcase-plugin'
    const sourceVersions = new Map<string, string>()
    for (const [name, directory] of Object.entries({
      ...bundledPluginDirectories,
      '@tnnevol/dsh-semi-ui-showcase': showcaseDirectory,
      '@tnnevol/dsh-connector': 'dsh-connector-plugin',
    })) {
      const source = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8')) as { version: string }
      sourceVersions.set(name, source.version)
      // The manifest is a copy; when it carries the plugin it must agree.
      const publishedEntry = published.plugins.find(plugin => plugin.name === name)
      if (publishedEntry !== undefined) expect(publishedEntry.version, `${name} manifest version`).toBe(source.version)
    }
    for (const [file, name] of documented) {
      const content = await readFile(new URL(`../../../${file}`, import.meta.url), 'utf8')
      const match = new RegExp(`add ${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}@([0-9A-Za-z][0-9A-Za-z.+-]*)`).exec(content)
      expect(match, `${file} must document an install command for ${name}`).not.toBeNull()
      expect(match?.[1], `${file} install version for ${name}`).toBe(sourceVersions.get(name))
    }
  })

  it('keeps the FPK plugin manifest pinned to each plugin source version', async () => {
    const published = JSON.parse(await readFile(new URL('../../../apps/fn-deepseek-harness/app/published-dsh-plugins.json', import.meta.url), 'utf8')) as {
      plugins: Array<{ name: string, version: string, source?: string }>
      registry?: string
      bundled?: Array<{ name: string, version: string }>
    }
    // The manifest is a copy of each plugin's own version, so assert the copy
    // against its source instead of restating the expected value here. A
    // literal in the test rots exactly like one in the build guard: both said
    // 0.2.0-rc.2 after the plugins moved to 0.2.0-rc.2.0, so the test went red
    // while the release it was meant to protect still shipped a stale pin.
    for (const name of ['@tnnevol/dsh-fnos'] as const) {
      const directory = bundledPluginDirectories[name]
      const source = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8')) as { version: string }
      expect(published.plugins.find(plugin => plugin.name === name), name).toEqual({ name, version: source.version })
    }
    // 只剩 fnOS 一个自有插件随 FPK 内置。
    // Codex Auth 与 Failover Search 自 8.1.4 起不再内置（用户在插件市场自行安装），
    // 与 `@tnnevol/dsh-midscene` 相同口径；CodeBuddy 已于 2026-10-22 下架（FNOS-025）。
    expect(published.plugins).toHaveLength(1)
    /*
      dshmarket 于 2026-11 移出内置清单：它的核心用途（浏览/安装插件）已经由
      「插件管理 → 自定义插件索引」覆盖，继续内置只会让每个用户被强制装一个用不上
      的市场。需要时在「插件安装与异常」里自行安装。
    */
    expect(published.plugins.find(plugin => plugin.name === 'dshmarket')).toBeUndefined()
    expect(published.registry).toBeUndefined()
    expect(published.bundled ?? []).toEqual([])

    // node-pty 使用随 npm 包发布的平台预编译产物，安装不再需要 g++，FPK 也不再
    // 内置原生产物；这里锁住该约束，避免旧的内置管线被重新引入。
    const callback = await readFile(new URL('../../../apps/fn-deepseek-harness/cmd/install_callback', import.meta.url), 'utf8')
    expect(callback).not.toContain('DSH_NATIVE_BUNDLE')
    expect(callback).not.toContain('has_bundled_node_pty')
    expect(callback).not.toContain('node-pty-versions')
  })

  it('aligns shared upstream support packages with the target checkout', async () => {
    const workspace = await readFile(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
    // TASK-085：与上游 rc.1 的 vendor 版本对齐；范围仍须是同一次版本兼容线，
    // 避免 pnpm 同时解析旧的 Context / Schema 副本。
    expect(workspace).toMatch(/'@deepseek-ai\/cordis':\s*~4\.3\.0/u)
    expect(workspace).toMatch(/'@deepseek-ai\/schemastery':\s*~3\.21\.0/u)
    const lock = await readFile(new URL('../../../pnpm-lock.yaml', import.meta.url), 'utf8')
    // 锁定图不再引用旧版本；未参与解析的磁盘遗留缓存不属于安装图。
    expect(lock).not.toMatch(/^ {2}'@deepseek-ai\/cordis@4\.2\.1/mu)
    expect(lock).not.toMatch(/^ {2}'@deepseek-ai\/schemastery@3\.20\.1/mu)
  })

  it('keeps terminal environment adaptation in the gateway runtime', async () => {
    const main = await readFile(new URL('../../../apps/fn-deepseek-harness/cmd/main', import.meta.url), 'utf8')
    const gatewayEnv = await readFile(new URL('../../../packages/fnos-gateway/src/config/dsh-runtime-env.ts', import.meta.url), 'utf8')
    expect(main).not.toContain('resolve_terminal_shell')
    expect(main).not.toContain('resolve_utf8_locale')
    expect(gatewayEnv).toContain('resolveTerminalShell')
    expect(gatewayEnv).toContain('resolveUtf8Locale')
    expect(gatewayEnv).toContain('environment.SHELL')
    expect(gatewayEnv).toContain('environment.LC_CTYPE')
  })

  it('keeps install/config/upgrade wizards free of listen address, port and trusted-host fields (FNOS-069)', async () => {
    type WizardItem = { field?: string, helpText?: string, type: string }
    const readWizard = async (name: string): Promise<WizardItem[]> => {
      const wizard = JSON.parse(await readFile(new URL(`../../../apps/fn-deepseek-harness/wizard/${name}`, import.meta.url), 'utf8')) as Array<{
        items: WizardItem[]
      }>
      return wizard[0]?.items ?? []
    }
    for (const name of ['install', 'config', 'upgrade'] as const) {
      const items = await readWizard(name)
      const fields = items.filter(item => item.field !== undefined).map(item => item.field)
      expect(fields, name).toEqual(['wizard_npm_registry'])
      const tips = items.find(item => item.type === 'tips')
      expect(tips?.helpText, name).toContain('gatewayHelpText')
    }

    const main = await readFile(new URL('../../../apps/fn-deepseek-harness/cmd/main', import.meta.url), 'utf8')
    // 监听地址与端口不再来自向导，而是由网关按「菜单配置 > dsh-web.env > 默认」解析。
    expect(main).not.toContain('wizard_host')
    expect(main).not.toContain('wizard_port')
    expect(main).not.toContain('wizard_trusted_hosts')
    expect(main).toContain('load_dsh_web_environment')
    expect(main).toContain('GATEWAY_DSH_WEB_CONFIG')

    const install = await readFile(new URL('../../../apps/fn-deepseek-harness/cmd/install_callback', import.meta.url), 'utf8')
    expect(install).toContain('prepare-dsh-web-env')
    expect(install).toContain('dsh-web.env')
  })

  it('向导的 npm 源列表保留官方、按场景默认，且不再提供失效源', async () => {
    /*
      原先 `initValue` 为空，而选项里没有空值，界面上就多出一个空白行（用户看到
      的选择器顶着一行空条目）。这里把 npm 官方源补成第一项并设为默认。

      **默认值等于「没改」**：升级用户上次选过镜像时，后端要沿用上次的值，不能
      因为向导默认是官方源就把他选的镜像冲掉——见下面那条规则测试。

      FNOS-055：`npmMirror` 指向的 `skimdb.npmjs.com` 是只读复制存档端点，
      必然会 404，已从三份向导移除；这里同时钉住「不能加回来」和「其余源不能少」。
      升级向导默认空值（留空即 npm 官方源），全新安装与应用设置仍默认官方源。
    */
    const OFFICIAL = 'https://registry.npmjs.org/'
    type WizardEntry = { field?: string, initValue?: string, options?: Array<{ label: string, value: string }> }
    for (const name of ['install', 'config', 'upgrade']) {
      const wizard = JSON.parse(await readFile(new URL(`../../../apps/fn-deepseek-harness/wizard/${name}`, import.meta.url), 'utf8')) as Array<{ items: WizardEntry[] }>
      const item = wizard[0]?.items.find(entry => entry.field === 'wizard_npm_registry')
      expect(item, name).toBeDefined()
      // 升级向导不预选源，空值由回调按 npm 官方源处理；其余两份默认官方源。
      expect(item?.initValue, name).toBe(name === 'upgrade' ? '' : OFFICIAL)
      const options = item?.options ?? []
      // 官方源必须在列表里，而且排第一（默认选项）。
      expect(options[0], name).toEqual({ label: 'npm', value: OFFICIAL })
      expect(options.some(option => option.value === OFFICIAL), name).toBe(true)
      // 保留的镜像不能少，顺序与字段契约保持原样。
      for (const mirror of ['yarn', 'tencent', 'cnpm', 'taobao', 'huawei']) {
        expect(options.some(option => option.label === mirror), `${name}:${mirror}`).toBe(true)
      }
      expect(options, name).toHaveLength(6)
      // 失效源不得再出现，也不能通过换名字/换地址回到清单里。
      expect(options.some(option => option.label === 'npmMirror'), name).toBe(false)
      expect(options.some(option => /skimdb\.npmjs\.com|replicate\.npmjs\.com/u.test(option.value)), name).toBe(false)
    }
  })

  it('向导的 npm 源在九种语言里都有标签与说明', async () => {
    /*
      向导文案走 i18n 的 `[install]` / `[upgrade]` / `[config]` 三组。新增一个
      选项就必须补齐九种语言，否则非中文/英文环境会看到空标签。

      默认值由框架按上次提交的值回填，应用侧不需要「记住上次选择」的逻辑。
    */
    const locales = ['zh-CN', 'en-US', 'de-DE', 'es-ES', 'fr-FR', 'it-IT', 'ja-JP', 'ko-KR', 'ru-RU']
    for (const locale of locales) {
      const text = await readFile(new URL(`../../../apps/fn-deepseek-harness/i18n/${locale}`, import.meta.url), 'utf8')
      for (const group of ['install', 'upgrade', 'config']) {
        // 按行切段，避免在模板串里堆正则转义（很容易写错一层）。
        const lines = text.split('\n')
        const head = `[${group}]`
        const begin = lines.indexOf(head)
        expect(begin, `${locale}${head}`).toBeGreaterThanOrEqual(0)
        const section: string[] = []
        for (let i = begin + 1; i < lines.length; i += 1) {
          if (/^\[/u.test(lines[i] ?? '')) break
          section.push(lines[i] ?? '')
        }
        for (const key of ['npmRegistryLabel', 'npmRegistryHelpText']) {
          const line = section.find(entry => entry.startsWith(`${key}="`))
          expect(line, `${locale}:${group}.${key}`).toBeDefined()
          const value = line?.slice(key.length + 2, -1).trim() ?? ''
          expect(value.length, `${locale}:${group}.${key}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('declares every DSH dependency through the pnpm catalog', async () => {
    // Versions live in pnpm-workspace.yaml only; a literal in a plugin manifest
    // is a second place to forget on the next baseline bump.
    for (const directory of pluginDirectories) {
      const manifest = JSON.parse(
        await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8'),
      ) as Record<string, Record<string, string> | undefined>
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const [name, range] of Object.entries(manifest[field] ?? {})) {
          if (!name.startsWith('@deepseek-ai/')) continue
          if (field === 'peerDependencies' && name.startsWith('@deepseek-ai/dsh-')) continue
          expect(range, `${directory}:${field}:${name}`).toMatch(/^catalog:/u)
        }
      }
    }
  })

  it('never declares the inlined UI kit as a peer dependency', async () => {
    // `@tnnevol/dsh-semi-ui` 由 `packages/dsh-semi-ui/tsdown-client-deps.ts` 的
    // `alwaysBundle` **内联进客户端产物**，运行时不需要它；而它本身没有发布到 npm。
    // 一旦出现在 `peerDependencies` 里，`pnpm publish` 会把 `workspace:*` 解析成具体
    // 版本（实测 `5.7.3`），用户 `npm i` 时 npm 会去自动安装该 peer 并报
    // `E404 @tnnevol/dsh-semi-ui` —— **整包安装失败**。这台机器上完全静默（本仓
    // workspace 里它总是可解析），只在用户侧暴露，因此必须由静态守卫挡住。
    for (const directory of pluginDirectories) {
      const manifest = JSON.parse(
        await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8'),
      ) as { peerDependencies?: Record<string, string> }
      expect(
        manifest.peerDependencies?.['@tnnevol/dsh-semi-ui'],
        `${directory} 不得把内联的 UI kit 声明为 peer（会导致用户安装 E404）`,
      ).toBeUndefined()
    }
  })

  it('declares every catalog-managed workspace dependency through a catalog protocol', async () => {
    const workspace = await readFile(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
    const catalogPackages = new Set<string>()
    let section: 'catalog' | 'catalogs' | undefined
    for (const line of workspace.split(/\r?\n/u)) {
      if (line === 'catalog:') {
        section = 'catalog'
        continue
      }
      if (line === 'catalogs:') {
        section = 'catalogs'
        continue
      }
      if (/^[^\s#]/u.test(line)) {
        section = undefined
        continue
      }
      const indent = (line.match(/^ */u)?.[0].length ?? 0)
      const match = /^\s+(?:'([^']+)'|"([^"]+)"|([^:#][^:]*)):\s*/u.exec(line)
      if (match === null) continue
      const name = (match[1] ?? match[2] ?? match[3] ?? '').trim()
      if ((section === 'catalog' && indent === 2) || (section === 'catalogs' && indent === 4)) {
        catalogPackages.add(name)
      }
    }

    const manifests = [
      new URL('../../../package.json', import.meta.url),
      ...['apps', 'docs', 'packages', 'plugins', 'tooling'].flatMap(root =>
        readdir(new URL(`../../../${root}`, import.meta.url), { withFileTypes: true }).then(entries =>
          entries
            .filter(entry => entry.isDirectory())
            .map(entry => new URL(`../../../${root}/${entry.name}/package.json`, import.meta.url)),
        ),
      ),
    ]
    for (const manifestUrl of (await Promise.all(manifests)).flat()) {
      let manifest: Record<string, Record<string, string> | undefined>
      try {
        manifest = JSON.parse(await readFile(manifestUrl, 'utf8')) as Record<string, Record<string, string> | undefined>
      } catch {
        continue
      }
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const [name, range] of Object.entries(manifest[field] ?? {})) {
          if (!catalogPackages.has(name)) continue
          if (field === 'peerDependencies' && name.startsWith('@deepseek-ai/dsh-')) continue
          expect(range, `${manifestUrl.pathname}:${field}:${name}`).toMatch(/^catalog:/u)
        }
      }
    }
  })

  it('keeps each compatibility package list aligned with source imports', async () => {
    for (const directory of pluginDirectories) {
      const sourcePackages = new Set<string>()
      const visit = async (root: string): Promise<void> => {
        for (const entry of await readdir(root, { withFileTypes: true })) {
          const path = join(root, entry.name)
          if (entry.isDirectory()) await visit(path)
          else if (/\.(?:ts|tsx)$/u.test(entry.name)) {
            const source = await readFile(path, 'utf8')
            // 采集面必须与下面 peerPackages 的过滤条件一致：除 `@deepseek-ai/dsh-*`
            // 外还含 `@deepseek-ai/schemastery`。只匹配 dsh-* 会让 schemastery 永远
            // 进不了 sourcePackages，导致「peer 必须被源码引用」这条断言对任何把
            // schemastery 声明为 peer 的插件恒假（FNOS-012-05 的同类缺口）。
            for (const match of source.matchAll(/(?:from|import\()\s*['"](@deepseek-ai\/(?:dsh-[^/'"]+|schemastery))[^'"]*['"]/gu)) sourcePackages.add(match[1]!)
          }
        }
      }
      await visit(new URL(`../../../plugins/${directory}/src`, import.meta.url).pathname)
      const packageManifest = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/package.json`, import.meta.url), 'utf8')) as {
        peerDependencies: Record<string, string>
      }
      const peerPackages = Object.keys(packageManifest.peerDependencies).filter(name => name.startsWith('@deepseek-ai/dsh-') || name === '@deepseek-ai/schemastery')
      if (directory !== 'dsh-fnos-plugin') {
        expect(peerPackages.filter(name => !sourcePackages.has(name)), directory).toEqual([])
      } else {
        // FNOS keeps its existing host-contract package inventory; this audit
        // is scoped to the three non-fnOS plugins.
        for (const name of peerPackages) sourcePackages.add(name)
      }
      const compatibility = JSON.parse(await readFile(new URL(`../../../plugins/${directory}/compatibility.json`, import.meta.url), 'utf8')) as {
        dshPluginApi: { packages: string[] }
      }
      const declared = new Set(compatibility.dshPluginApi.packages)
      expect([...sourcePackages].filter(name => !declared.has(name)), directory).toEqual([])
      expect([...declared].filter(name => name.startsWith('@deepseek-ai/dsh') && !sourcePackages.has(name)), directory).toEqual([])
    }
  })

  it('keeps the fnOS session-controller contract declared instead of relying on a transitive client type', async () => {
    // FNOS-084：ui-session 的会话作用域适配不再能独自传递 ctx.sessions 的声明。
    // fnOS 的 /fn 插入直接按 sessionId 调用会话作用域，声明缺失会使客户端无法构建；
    // 兼容清单同受该契约约束，不能仅在本地把类型错误压掉。
    const clientFiles = [
      'plugins/dsh-fnos-plugin/src/client/index.ts',
      'plugins/dsh-fnos-plugin/src/client/input-references/input-reference-actions.ts',
    ]
    for (const file of clientFiles) {
      const source = await readFile(new URL(`../../../${file}`, import.meta.url), 'utf8')
      expect(source, `${file}: explicit session-controller client type`).toContain("import type {} from '@deepseek-ai/dsh-api-session-controller/client'")
    }
    const manifest = JSON.parse(await readFile(new URL('../../../plugins/dsh-fnos-plugin/package.json', import.meta.url), 'utf8')) as {
      peerDependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const compatibility = JSON.parse(await readFile(new URL('../../../plugins/dsh-fnos-plugin/compatibility.json', import.meta.url), 'utf8')) as {
      dshPluginApi: { packages: string[] }
    }
    const contract = '@deepseek-ai/dsh-api-session-controller'
    expect(manifest.peerDependencies?.[contract]).toBe('catalog:dsh')
    expect(manifest.devDependencies?.[contract]).toBe('catalog:dsh')
    expect(compatibility.dshPluginApi.packages).toContain(contract)
    expect(JSON.parse(await readFile(new URL('../../../packages/dsh-fnos-fpk-preset/package.json', import.meta.url), 'utf8')) as { engines: { dsh: string } })
      .toMatchObject({ engines: { dsh: targetVersion } })
  })
})

/**
 * 基线在**所有承载处**一致（FNOS-056）。
 *
 * 旧版 `pnpm run version -- major --baseline` 只改写默认 catalog 的一行；命名 catalog
 * 与 `minimumReleaseAgeExclude` 命令完全不碰，过去靠人工记忆同步。漏改的后果不是
 * 报错而是**静默错位**：顶层基线已是新版，而插件依赖仍按旧版解析、新发版还会被
 * pnpm 的发布龄期冷却挡住。这里把三处取值钉成同一个，漏改即红。
 */
describe('基线承载处一致性', () => {
  it('默认 catalog、命名 catalog、发布龄期豁免清单指向同一个基线', async () => {
    const workspace = await readFile(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')

    const named = [...workspace.matchAll(/^\s{4}'(@deepseek-ai\/dsh[a-z-]*)':\s*(\S+)\s*$/gmu)]
      .map(match => match[2]!)
    expect(named.length, '命名 catalog 里没有 dsh 条目：解析可能已失效').toBeGreaterThan(0)
    expect([...new Set(named)], '命名 catalog 与默认 catalog 基线不一致').toEqual([targetVersion])

    const ageExcluded = [...workspace.matchAll(/^\s{2}- '(@deepseek-ai\/[a-z-]+)@(\S+)'\s*$/gmu)]
      .filter(match => match[1]!.startsWith('@deepseek-ai/dsh'))
      .map(match => match[2]!)
    expect(ageExcluded.length, '发布龄期豁免清单里没有 dsh 条目：解析可能已失效').toBeGreaterThan(0)
    expect([...new Set(ageExcluded)], '发布龄期豁免清单与默认 catalog 基线不一致').toEqual([targetVersion])
  })

  it('安装回调的 DSH_VERSION 与 catalog 基线一致', async () => {
    const callback = await readFile(new URL('../../../apps/fn-deepseek-harness/cmd/install_callback', import.meta.url), 'utf8')
    expect(callback).toContain(`DSH_VERSION="${targetVersion}"`)
  })
})

describe('基线改写函数：三处承载必须同时改写', () => {
  const sample = [
    'catalog:',
    "  '@deepseek-ai/dsh': 0.2.2-rc.4",
    "  '@deepseek-ai/cordis': ^4.1.0",
    'catalogs:',
    '  dsh:',
    "    '@deepseek-ai/dsh-agent': 0.2.2-rc.4",
    "    '@deepseek-ai/dsh-app-boot': 0.2.2-rc.4",
    '    \'@deepseek-ai/schemastery\': 3.19.0',
    'minimumReleaseAgeExclude:',
    "  - '@deepseek-ai/dsh-agent@0.2.2-rc.4'",
    "  - '@deepseek-ai/dsh-app-boot@0.2.2-rc.4'",
    "  - '@deepseek-ai/semi-ui@2.90.2'",
    '',
  ].join('\n')

  it('三处一起改，且只碰 DSH 系列条目', () => {
    const { text, counts } = writeDshBaselineEverywhere(sample, '0.2.2-rc.5')
    expect(counts).toEqual({ catalog: 1, named: 2, exclude: 2 })

    // 三处都到了新基线
    expect(text).toContain("'@deepseek-ai/dsh': 0.2.2-rc.5")
    expect(text).toContain("'@deepseek-ai/dsh-agent': 0.2.2-rc.5")
    expect(text).toContain("'@deepseek-ai/dsh-app-boot@0.2.2-rc.5'")

    // 与 DSH 无关的条目原样保留
    expect(text).toContain("'@deepseek-ai/cordis': ^4.1.0")
    expect(text).toContain("'@deepseek-ai/schemastery': 3.19.0")
    expect(text).toContain("'@deepseek-ai/semi-ui@2.90.2'")

    // 不留旧值
    expect(text).not.toContain('0.2.2-rc.4')
  })

  it('默认 catalog 缺失时抛错，而不是静默只改其余两段', () => {
    const withoutDefault = sample.replace("  '@deepseek-ai/dsh': 0.2.2-rc.4\n", '')
    expect(() => writeDshBaselineEverywhere(withoutDefault, '0.2.2-rc.5')).toThrow(/恰好有一处/u)
  })

  it('allowBuilds 段的 true/false 不被当成版本号覆盖', () => {
    /*
      `allowBuilds` 里也有 `'@deepseek-ai/dsh-*'` 条目，值是 true/false。
      按 DSH 前缀无差别扫会把它改写成版本号——「禁止构建」静默变成「允许构建」。
      实测踩到过：dsh-subprocess-local 的 false 被改成 0.2.2-rc.5。
    */
    const withAllowBuilds = [
      'catalog:',
      "  '@deepseek-ai/dsh': 0.2.2-rc.4",
      'catalogs:',
      '  dsh:',
      "    '@deepseek-ai/dsh-agent': 0.2.2-rc.4",
      'allowBuilds:',
      "  '@deepseek-ai/dsh-subprocess-local': false",
      "  '@deepseek-ai/dsh-other': true",
      'minimumReleaseAgeExclude:',
      "  - '@deepseek-ai/dsh-agent@0.2.2-rc.4'",
      '',
    ].join('\n')

    const { text, counts } = writeDshBaselineEverywhere(withAllowBuilds, '0.2.2-rc.5')
    expect(counts).toEqual({ catalog: 1, named: 1, exclude: 1 })

    // allowBuilds 原样保留
    expect(text).toContain("'@deepseek-ai/dsh-subprocess-local': false")
    expect(text).toContain("'@deepseek-ai/dsh-other': true")

    // 三处承载都改了
    expect(text).toContain("'@deepseek-ai/dsh': 0.2.2-rc.5")
    expect(text).toContain("'@deepseek-ai/dsh-agent': 0.2.2-rc.5")
    expect(text).toContain("'@deepseek-ai/dsh-agent@0.2.2-rc.5'")

    // allowBuilds 段位置不变（仍在 catalogs 与 exclude 之间）
    const at = (needle: string): number => text.indexOf(needle)
    expect(at('allowBuilds:')).toBeGreaterThan(at('catalogs:'))
    expect(at('minimumReleaseAgeExclude:')).toBeGreaterThan(at('allowBuilds:'))
  })

  it('命名 catalog 段缺失时 counts 为 0，由上层拒绝落盘', () => {
    const withoutNamed = sample.replace(/^catalogs:[\s\S]*?(?=minimumReleaseAgeExclude:)/mu, '')
    const { counts } = writeDshBaselineEverywhere(withoutNamed, '0.2.2-rc.5')
    expect(counts.named).toBe(0)
  })
})
