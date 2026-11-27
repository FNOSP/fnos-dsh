import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsePatchEntries } from '../../src/host/plugin-toggle.ts'

/**
 * 插件启用/禁用：解析 profile patch。
 *
 * 「禁用」与「卸载」是两件事——禁用只加 `disabled: true`，模块与配置都还在。
 * 卡片式界面要正确显示状态，前提是这里的解析准确。
 */
const TOGGLE = readFileSync(new URL('../../src/host/plugin-toggle.ts', import.meta.url), 'utf8')
const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
const HOST = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
const ROUTES = readFileSync(new URL('../../src/host/gateway-proxy-routes.ts', import.meta.url), 'utf8')

describe('patch 解析', () => {
  it('读出条目与 disabled 状态', () => {
    const text = `- id: plugin-market
  name: "@deepseek-ai/dsh-plugin-market"
  config:
    indexes: []
- id: ui-settings-general
  name: "@deepseek-ai/dsh-client-ui-settings-general"
  disabled: true
`
    const entries = parsePatchEntries(text)
    expect(entries).toEqual([
      { id: 'plugin-market', name: '@deepseek-ai/dsh-plugin-market', enabled: true },
      { id: 'ui-settings-general', name: '@deepseek-ai/dsh-client-ui-settings-general', enabled: false },
    ])
  })

  it('没有 disabled 视为启用', () => {
    const entries = parsePatchEntries('- id: a\n  name: x\n')
    expect(entries[0]?.enabled).toBe(true)
  })

  it('保留没有 name 的条目（它们可能是禁用指令）', () => {
    /*
      早前这里断言「忽略没有 name 的条目」，但那把 `- id: X / disabled: true`
      这类**禁用指令**也一起丢了，导致无法启用已禁用的插件。
      现在 name 为空串、条目保留。
    */
    expect(parsePatchEntries('- id: alone\n  config: {}\n')).toEqual([{ id: 'alone', name: '', enabled: true }])
  })

  it('解析失败不猜，返回空', () => {
    expect(parsePatchEntries('')).toEqual([])
    expect(parsePatchEntries('not yaml at all')).toEqual([])
  })
})

describe('解析必须保留只有 id 的条目', () => {
  it('id-only 的禁用条目不能被过滤掉', () => {
    /*
      真机踩到：`- id: X / disabled: true` 这种**只有 id** 的条目在解析时被整个
      丢掉，于是 `setPackageEnabled` 的 byId 匹配永远找不到它——已禁用过的插件
      无法再启用，也识别不出「这个包已有 id 条目」。

      这同时是「无法禁用」的最后一环：patch 里明明有 4 条 wallpaper 的禁用条目，
      界面却一直是启用状态、点禁用还报错。
    */
    const entries = parsePatchEntries(`- id: plugin-market
  name: "@deepseek-ai/dsh-plugin-market"
- id: dsh-plugin-wallpaper-engine
  disabled: true
`)
    expect(entries).toHaveLength(2)
    // 只有 id 的条目 name 为空串。
    expect(entries[1]).toEqual({ id: 'dsh-plugin-wallpaper-engine', name: '', enabled: false })
  })

  it('注释行不影响解析', () => {
    // 真实文件开头有三行 `#` 说明。
    const entries = parsePatchEntries(`# Your patch layer for this dsh profile
# a top-level YAML array
- id: a
  name: x
`)
    expect(entries).toEqual([{ id: 'a', name: 'x', enabled: true }])
  })

  it('读不到文件时用与官方同构的骨架（含注释）', () => {
    // 写 `[]` 会丢注释，且 flow/block sequence 语法不一致。
    expect(TOGGLE).toContain('DEFAULT_PATCH_SKELETON')
    expect(TOGGLE).toContain('Your patch layer for this dsh profile')
  })
})

describe('禁用写入', () => {
  it('原子写：先临时文件再 rename', () => {
    // 半个 YAML 会让整个 profile 起不来。
    expect(TOGGLE).toContain('writeAtomic')
    expect(TOGGLE).toContain('rename')
  })

  it('按 entry id 改，而不是按包名', () => {
    // 一个包可能对应多条组合条目（服务端/客户端分开挂载），要全部覆盖。
    expect(TOGGLE).toContain('matchedIds.has(currentId)')
    expect(TOGGLE).toContain('matchedIds = new Set(')
  })

  it('非 bundle 但有 bundle patch 声明时仍可解析 entry id（兜底）', () => {
    /*
      真机根因：`dsh-plugin-wallpaper-engine` 是 bundle，贡献 9 条 entry，id 是
      `wallpaper-engine` / `wallpaper-engine-fx` / ...，**没有一条等于包名**。
      写 `- id: <包名>` 只是追加一条不指向任何条目的补丁，禁用完全不生效。

      真实 id 的唯一来源是该包 package.json 里 `dsh.bundle.patch` 指到的文件。
    */
    expect(TOGGLE).toContain('resolveEntryIds')
    expect(TOGGLE).toContain("manifest.dsh?.bundle?.patch")
  })

  it('id 尚不在 patch 中时要追加禁用指令', () => {
    // 这些 entry 由 bundle 层声明，profile patch 里本来没有它们的行。
    expect(TOGGLE).toContain('missingIds')
    // 用正则避开「字符串里出现模板占位」的 lint 规则。
    expect(TOGGLE).toMatch(/- id: \$\{id\}/u)
    expect(TOGGLE).toContain("disabled: true")
  })
})

describe('禁用：entry id 解析与去重', () => {
  it('找不到对应条目时如实报错，不盲写 id = 包名', () => {
    /*
      真机踩到：`dsh-plugin-wallpaper-engine` 在 profile 依赖里、也确实被加载，但
      patch 里没有它的 name 条目（由 bundle 内部挂载）。早前盲写
      `- id: dsh-plugin-wallpaper-engine` 只是追加一条对不上任何条目的补丁：
      界面看「点了没反应」，而且每点一次多一条（实测堆了 4 条）。
    */
    expect(TOGGLE).toContain("error: 'entry-not-found'")
    expect(TOGGLE).toContain('byId = entries.filter(entry => entry.id === name)')
  })

  it('按 id 行作为插入锚点（name 可能不存在）', () => {
    // 只在 `name:` 后插入的实现在「无 name 条目」上完全不生效。
    expect(TOGGLE).toContain('const isAnchor = idMatch !== null')
  })

  it('去重：同 id 的「仅 id + disabled」条目只保留一条', () => {
    expect(TOGGLE).toContain('dedupeAppendedEntries')
    expect(TOGGLE).toContain('onlyDisabled')
  })
})

describe('启用状态的两条判据', () => {
  it('bundle 型插件看它是否在 dsh.profile.bundles 里', () => {
    /*
      真机踩到：`dsh-plugin-wallpaper-engine` 在 dependencies 里、但**不在 bundles**
      数组里（即未启用），而早前只查 patch 就把它显示成了「启用」，于是点开关
      看起来毫无反应（其实是「已禁用 → 想启用」这一步写错了分支）。
    */
    const SRC = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
    expect(SRC).toContain('isBundlePackage')
    expect(SRC).toContain('readBundleSelection')
    expect(SRC).toContain('selected.includes(plugin.name)')
  })
})

describe('bundle 与普通插件走不同路径（复用官方实现）', () => {
  it('bundle 改 package.json 的 dsh.profile.bundles', () => {
    /*
      官方 `dsh-plugin-manager` 的分工：
        - `setBundleEnabled` → 增删 package.json 的 `dsh.profile.bundles`
        - `setPluginEnabled` → 写 patch 的 `disabled`

      bundle 是一整层组合补丁，写 `disabled` 对它无效——真机对
      `dsh-plugin-wallpaper-engine` 验证过，写了完全没反应。
    */
    expect(TOGGLE).toContain('setBundleEnabled')
    expect(TOGGLE).toContain('dsh?.profile?.bundles')
    expect(TOGGLE).toContain('previous.filter(item => item !== name)')
  })

  it('按官方判据识别 bundle（dsh.bundle.patch 存在）', () => {
    // 与官方 operations.ts 的 bundleManifest 同判据。
    expect(TOGGLE).toContain('isBundle')
    expect(TOGGLE).toContain("manifest.dsh?.bundle?.patch === 'string'")
  })

  it('分派顺序：bundle 优先，非 bundle 才写 patch', () => {
    // 只看 setPackageEnabled 函数体内：文件里另有多处 parsePatchEntries 定义。
    const start = TOGGLE.indexOf('export async function setPackageEnabled')
    const body = TOGGLE.slice(start)
    const idx = body.indexOf('await isBundle(profileDirectory, name)')
    const patchIdx = body.indexOf('const entries = parsePatchEntries(text)')
    expect(idx).toBeGreaterThan(-1)
    expect(patchIdx).toBeGreaterThan(idx)
  })
})

describe('安装进度内联在卡片里，不再弹二级弹框', () => {
  it('卡片内渲染进度组件，弹框已移除', () => {
    /*
      原先点「更新」弹一个二级弹框塞满 pnpm 输出：弹中弹、挡住列表、关掉即失。
      现在过程可见、结果留在原地、默认折叠不占版面。
    */
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('PluginInstallInline')
    expect(PANEL).not.toContain('PluginInstallDialog')
  })

  it('卡片只保留进度条，日志交给任务浮层', () => {
    /*
      FNOS-059：内联日志区已移除。它曾有三行定高 + 展开/折叠，但与浮层和日志中心
      内容重复，且随卡片卸载而丢失。现在卡片只表达「进行中 / 成功 / 失败」。
    */
    const CMP = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(CMP).toContain('logPanelStore.beginTask')
    expect(CMP).toContain('logPanelStore.append')
    expect(CMP).toContain('logPanelStore.finish')
    // 不再有展开/折叠与日志 <pre>。
    expect(CMP).not.toContain('dsh-fnos-install-inline-toggle')
    expect(CMP).not.toContain('dsh-fnos-install-inline-log')
    expect(CMP).not.toContain('<pre')
    // 成功自动收起、失败常驻。
    expect(CMP).toContain("if (status !== 'succeeded') return")
  })

  it('状态用图标 + 文字 + 颜色三重表达', () => {
    // 只靠颜色的话色盲用户分不出成功与失败。
    const CMP = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(CMP).toContain('lucide:circle-check')
    expect(CMP).toContain('lucide:circle-x')
    expect(CMP).toContain('installStatusSucceeded')
    expect(CMP).toContain('installStatusFailed')
  })
})

describe('插件图标与本地化名称', () => {
  it('名称取自 locale/zh.json 的 meta.title，图标取自 package.json 的 icon', () => {
    /*
      与官方 `readPluginMeta` 同源：`title` ← `meta.title`、`icon` ← `manifest.icon`。
      包作者写的中文名（如「插件市场」）比包名末段可读得多。
    */
    const SRC = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
    expect(SRC).toContain("'locale', 'zh.json'")
    expect(SRC).toContain('locale.meta?.title')
    expect(SRC).toContain('manifest.icon')
  })

  it('图标经插件路由读取，且校验路径不许穿越', () => {
    // `path` 来自查询串，不校验就能 `../../etc/passwd` 读任意文件。
    const ROUTES = readFileSync(new URL('../../src/host/gateway-proxy-routes.ts', import.meta.url), 'utf8')
    const idx = ROUTES.indexOf("path: FNOS_PLUGIN_ASSET_ROUTE")
    const block = ROUTES.slice(idx, idx + 2000)
    expect(block).toContain("asset.split('/').includes('..')")
    expect(block).toContain('unknown-plugin')
  })

  it('描述用 Typography 自带 tooltip，不用浏览器原生气泡', () => {
    // 原生 `title` 是浏览器自绘气泡，延迟约 1 秒、位置不受控。
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('ellipsis={{ rows: 3, expandable: true, collapsible: true, expandText: t(\'expand\'), collapseText: t(\'collapse\'), showTooltip: true }}')
  })
})

describe('插件说明：三行省略可展开', () => {
  it('用 Typography 的多行 ellipsis，而不是单行截断', () => {
    // 单行把大部分描述都切掉，而列表页的作用正是让人判断「这插件做什么」。
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('ellipsis={{ rows: 3, expandable: true, collapsible: true')
    expect(PANEL).toContain('DshTypography.Paragraph')
  })

  it('描述优先取中文片段', () => {
    /*
      现实中常见写法是英文在前、`·` 分隔、中文在后。界面语言是中文时，把英文那段
      显示出来对用户没有帮助。
    */
    const SRC = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
    expect(SRC).toContain('preferChinese')
    expect(SRC).toContain('description = preferChinese(')
  })
})

describe('插件说明文案', () => {
  it('从 package.json 的 description 读取，与官方同源', () => {
    /*
      官方 `plugin-manager` 的 `INSPECT_FIELDS` 就是
      ['name','version','description','dsh']——描述来自同一个字段。
      没有它卡片只剩包名和版本号，用户没法判断「这个插件做什么」。
    */
    const SRC = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
    expect(SRC).toContain('manifest.description')
    expect(SRC).toContain('description.trim()')
  })

  it('空描述按「没有」处理，不渲染空行', () => {
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('plugin.description === undefined ? null :')
    expect(PANEL).toContain('dsh-fnos-card-description')
  })
})

describe('插件名可跳转到仓库', () => {
  it('从 package.json 的 repository 归一化出可点击 URL', () => {
    /*
      npm 生态里 repository 有三种常见形态，都要认；认不出就不做链接，
      而不是给一个死链。
    */
    const SRC = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
    expect(SRC).toContain('normalizeRepository')
    expect(SRC).toContain('git+')
    expect(SRC).toContain('github.com')
  })

  it('名称用 Typography 单行省略，链接交给它的 link 属性', () => {
    /*
      名称可能很长；`Typography.Text` 的 `ellipsis.showTooltip` 自带提示且只在真的
      被截断时弹。链接通过 `link` 属性传，不再手写 `<a>`。
    */
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('DshTypographyText')
    expect(PANEL).toContain("ellipsis={{ showTooltip: true }}")
    expect(PANEL).toContain("target: '_blank'")
    expect(PANEL).toContain("rel: 'noopener noreferrer'")
  })
})

describe('桥接插件禁止禁用', () => {
  it('界面：内置插件的开关置灰', () => {
    /*
      `@tnnevol/dsh-fnos` 一被禁用，授权目录、文件打开、网关反代、进程管理全失效，
      而「启用回来」这个动作正是它自己提供的——用户没有别的入口。
    */
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    const idx = PANEL.indexOf('<SwitchWithLoading')
    const block = PANEL.slice(idx, PANEL.indexOf('/>', idx))
    expect(block).toContain('plugin.bundled === true')
  })

  it('服务端：真正写入处拒绝禁用自己（界面置灰只挡鼠标）', () => {
    // 直接 POST 那个接口仍能绕开界面，必须由后端兜底。
    expect(TOGGLE).toContain('SELF_PACKAGE_NAME')
    expect(TOGGLE).toContain("error: 'management-required'")
    const idx = TOGGLE.indexOf('name === SELF_PACKAGE_NAME && !enabled')
    expect(idx).toBeGreaterThan(-1)
  })
})

describe('卸载要完整（参考官方 removeBundle）', () => {
  it('先停用（从 bundles 移出）再 pnpm remove', () => {
    /*
      只跑 `pnpm remove` 会留下半套状态：包装备删了，但 `dsh.profile.bundles` 里
      还留着它的名字——下次启动时 loader 找不到这个 bundle 层，插件视图里则是
      一个「有名字、没内容」的残影。用户看到的就是「卸了但还在列表里」。

      官方 `removeBundle` 的顺序：selectBundle(false) → pnpm remove → publishAndReload。
    */
    const SRC = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    const start = SRC.indexOf('export async function removePlugin')
    const body = SRC.slice(start)
    const deselect = body.indexOf('previous.filter(item => item !== name)')
    const pnpmRemove = body.indexOf("'remove', name")
    expect(deselect).toBeGreaterThan(-1)
    expect(pnpmRemove).toBeGreaterThan(deselect)
  })

  it('pnpm 失败时回滚停用，不留「已停用但仍占磁盘」', () => {
    const SRC = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    const start = SRC.indexOf('export async function removePlugin')
    const body = SRC.slice(start)
    expect(body).toContain('wasSelected')
    // 回滚：把名字加回去。
    expect(body).toContain('[...previous, name]')
  })

  it('删完后校验它真的不在依赖里', () => {
    const SRC = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    expect(SRC).toContain("'still-in-dependencies'")
  })

  it('需要重启才完全生效时提示用户', () => {
    // 没有热更新通道，已加载的模块仍在进程内存里。
    const SRC = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    expect(SRC).toContain('needRestart')
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain("t('pluginRemoveNeedRestart')")
  })
})

describe('卡片式界面', () => {
  it('用卡片而不是表格行', () => {
    expect(PANEL).toContain('dsh-fnos-cards')
    expect(PANEL).toContain('dsh-fnos-card')
  })

  it('有启用开关、卸载与更新', () => {
    // 开关现在经 SwitchWithLoading（切换中换成 Spin）。
    expect(PANEL).toContain('SwitchWithLoading')
    expect(PANEL).toContain('toggleEnabled')
    expect(PANEL).toContain("t('uninstall')")
    // 现在是「更新」，且文案在 tooltip 里。
    expect(PANEL).toContain("t('pluginUpdateAction')")
  })

  it('常驻插件即使被卸载也留在列表最前，并给安装按钮', () => {
    /*
      `@tnnevol/dsh-fnos`、`dshmarket`、`@fnnas-labs/fnos-cli` 是应用与插件
      生态的常用入口。被强制卸载后如果卡片跟着消失，用户就再也找不到「装回来」
      的地方——只能重装整个应用。

      所以这两项**永远出现且排在最前**：装了显示开关/卸载/更新，没装显示「安装」。
    */
    /*
      两份名单，语义不同：
      - `BUILTIN_UNINSTALLABLE`：不可卸载的内置插件（本插件自身）；
      - `RECOMMENDED_PLUGINS`：可卸载的推荐插件（dshmarket、fnos-cli）。

      共同点：卸载后卡片常驻、排在最前。差别只有「给不给卸载入口」。
      名单**只影响排序与 uninstallable**，界面上不分模块。
    */
    expect(HOST).toContain("BUILTIN_UNINSTALLABLE: readonly string[] = ['@tnnevol/dsh-fnos']")
    expect(HOST).toContain("RECOMMENDED_PLUGINS: readonly string[] = ['dshmarket', '@fnnas-labs/fnos-cli']")
    expect(HOST).toContain('PINNED_PLUGIN_NAMES: readonly string[] = [...BUILTIN_UNINSTALLABLE, ...RECOMMENDED_PLUGINS]')

    // 未安装时造占位条目
    expect(HOST).toContain('absent: true')
    expect(HOST).toContain('pinned: true')
    // 可卸载判定由名单给出，界面只看布尔值
    expect(HOST).toContain('uninstallable: !BUILTIN_UNINSTALLABLE.includes(name)')

    // 界面：未安装渲染「安装」按钮，且不显示开关与卸载
    expect(PANEL).toContain('plugin.absent === true ? null : (')
    expect(PANEL).toContain('pluginInstallAction')
  })

  it('内置插件不允许卸载（删了要重装整个应用才能恢复）', () => {
    expect(PANEL).toContain('plugin.bundled || plugin.uninstallable === false || plugin.absent === true ? null :')
  })

  it('禁用态有视觉区分', () => {
    expect(PANEL).toContain('dsh-fnos-card--off')
    expect(PANEL).toContain("t('pluginDisabled')")
  })

  it('开关不带 size，保持药丸形；切换中换成 loading', () => {
    /*
      `size="small"` 把高度压到 16px、圆角随之近似方形，同一列表里两个开关看起来
      不是一套控件。

      切换时渲染 `DshSpin` 而不是「置灰的开关」：后者仍像个可操作控件，只是「坏了」，
      用户会以为没点中再点一次。
    */
    const CMP = readFileSync(new URL('../../src/components/SwitchWithLoading.tsx', import.meta.url), 'utf8')
    expect(CMP).toContain('DshSpin')
    expect(CMP).toContain('aria-busy')
    // 内部仍用不带 size 的 DshSwitch。
    const idx = CMP.indexOf('<DshSwitch')
    const block = CMP.slice(idx, CMP.indexOf('/>', idx))
    expect(block).not.toContain('size=')
  })

  it('更新与卸载都是图标按钮，且都有可访问名', () => {
    /*
      同档的次要动作用文字按钮会让一行里堆两个大色块。

      **卸载用 Tooltip，且必须包在 Popconfirm 的里层**：Popconfirm 会把 `children`
      透传给内部的 Popover 作为触发元素，所以「Tooltip 在外、Popconfirm 在内」等于
      让 Tooltip 去包一个完整的 Popover——两层浮层抢同一个触发区域，实测点击唤不出
      确认层（`.semi-popconfirm` 始终不出现）。

      正确顺序是 Popconfirm 在外、Tooltip 直接包按钮：点击仍由 Popconfirm 监听，
      Tooltip 只管悬停，两者各管一种手势。**不要退回原生 `title`**：它的提示层在
      浏览器侧、样式与 Semi 不一致，而且与 Tooltip 并存时会同时出现两个气泡。

      `aria-label` 保留：图标按钮没有可见文字，缺了读屏只会念「按钮」。
    */
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')

    // 更新：图标 + tooltip + aria-label。
    const updateIdx = PANEL.indexOf("content={t('pluginUpdateAction')}")
    expect(updateIdx).toBeGreaterThan(-1)
    // 窗口留足：按钮前后都要有注释与属性，取太短会因新增注释而截断。
    const updateBlock = PANEL.slice(updateIdx, updateIdx + 1400)
    /*
      **图标按状态切换。** 空闲时是 `arrow-up`（「升上去」比「下载」更贴切——更新是
      覆盖已有版本，不是取一个新东西下来），更新中换成 `loader` 转圈表示进行中。
    */
    expect(updateBlock).toContain("'lucide:arrow-up'")
    expect(updateBlock).toContain("'lucide:loader'")
    expect(updateBlock).toContain("aria-label={t('pluginUpdateAction')}")
    /*
      **更新中 `disabled` 必须为 true。**
      原先写成 `toggling === plugin.name || busyElsewhere`——自己这张不在
      `busyElsewhere` 里，于是更新进行中按钮仍是可点的普通态，用户会以为「没反应」
      并反复点。
    */
    expect(updateBlock).toContain('disabled={installing === plugin.name')

    // 卸载：Popconfirm 在外，Tooltip 在内包按钮。
    const removeIdx = PANEL.indexOf('<Popconfirm')
    expect(removeIdx).toBeGreaterThan(-1)
    const removeBlock = PANEL.slice(removeIdx, removeIdx + 2400)
    expect(removeBlock).toContain('lucide:trash')
    expect(removeBlock).toContain("aria-label={t('uninstall')}")
    expect(removeBlock).toContain("content={t('uninstall')}")
    // Tooltip 必须在 Popconfirm 的 children 里，而不是包在 Popconfirm 外面。
    expect(removeBlock.indexOf('<DshTooltip')).toBeGreaterThan(removeBlock.indexOf('<Popconfirm'))
    // 不得再用原生 title：它与 Tooltip 并存会叠出两个气泡。
    expect(removeBlock).not.toContain("title={t('uninstall')}")
  })

  it('开关固定宽度，两种状态同宽', () => {
    /*
      Semi 用「宽度变化」表达状态（关 33px / 开 40px）。并排展示时右边缘参差不齐，
      看起来像两套控件。固定 40px 后，关闭只是钮左移而不是轨道缩短。
    */
    const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const idx = SCSS.indexOf('.dsh-fnos-card .semi-switch {')
    expect(idx).toBeGreaterThan(-1)
    const rule = SCSS.slice(idx, SCSS.indexOf('}', idx))
    expect(rule).toContain('width: 40px')
  })

  it('置灰态保留形状、只弱化轨道颜色', () => {
    /*
      早前用 `opacity: 0.45` 表达禁用。浅色主题下还看得过去，**暗色主题下就糊了**：
      轨道底色与卡片底色本来就接近，再整体乘 0.45，变成一块看不出是「开着」还是
      「关着」、也看不出禁用的圆角色块。

      改成分部件表达：轨道用 `--semi-color-success-disabled`（品牌色向 bg-layer-3
      混合），旋钮保持不透明——「能读出这是开着的，但明显弱于可用态」。

      也不用 Semi 默认的 `-disabled`（背景 transparent + 灰边框）：那看起来像
      「空心方框」，与旁边实心的开关不像一套控件。
    */
    const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const idx = SCSS.indexOf('.dsh-fnos-card .semi-switch.semi-switch-disabled {')
    expect(idx).toBeGreaterThan(-1)
    // 去掉注释再看：说明文字里提到旧实现，不算声明。
    const rule = SCSS.slice(idx, SCSS.indexOf('\n}', idx)).replace(/\/\*[\s\S]*?\*\//gu, '')
    // 不许再对整块施加透明度。
    expect(rule).not.toContain('opacity:')
    // 但也不能退回「空心方框」形态。
    expect(rule).toContain('border-color: transparent')

    // 选中且禁用时，轨道用禁用色而不是可用态的品牌色。
    const checkedIdx = SCSS.indexOf('.dsh-fnos-card .semi-switch.semi-switch-disabled.semi-switch-checked {')
    expect(checkedIdx).toBeGreaterThan(-1)
    const checkedRule = SCSS.slice(checkedIdx, SCSS.indexOf('\n}', checkedIdx)).replace(/\/\*[\s\S]*?\*\//gu, '')
    expect(checkedRule).toContain('--semi-color-success-disabled')
  })

  it('卡片三段式：名称行 / 版本徽标行 / 操作行', () => {
    /*
      对齐官方插件页的观感：名称独占一行、版本与状态第二行、操作行两端对齐。
      早前把五个元素全挤进一行，名称被压成 `dsh-plugin-wallp…`，开关与按钮
      也失去层级——看着齐，读起来分不清哪是身份、哪是状态、哪是动作。
    */
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('dsh-fnos-card-title')
    expect(PANEL).toContain('dsh-fnos-card-meta')
    expect(PANEL).toContain('dsh-fnos-card-actions')

    const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const idx = SCSS.indexOf('.dsh-fnos-card-actions {')
    const rule = SCSS.slice(idx, SCSS.indexOf('}', idx))
    // 操作行两端对齐：开关在左、动作按钮在右。
    expect(rule).toContain('justify-content: space-between')
  })

  it('禁用态不给整体 opacity（否则卸载按钮像被禁用）', () => {
    /*
      `opacity: 0.72` 会把整张卡（含「卸载」按钮）一起压淡——按钮看起来像不可点，
      实际上点得动，反而让人不敢点。状态由徽标与开关表达。
    */
    const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const idx = SCSS.indexOf('.dsh-fnos-card--off {')
    expect(idx).toBeGreaterThan(-1)
    const rule = SCSS.slice(idx, SCSS.indexOf('}', idx))
    expect(rule).not.toContain('opacity')
    expect(rule).toContain('border-left')
  })

  it('卸载按钮缩小内边距', () => {
    const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const idx = SCSS.indexOf('.dsh-fnos-card-uninstall.semi-button {')
    expect(idx).toBeGreaterThan(-1)
    const rule = SCSS.slice(idx, SCSS.indexOf('}', idx))
    expect(rule).toContain('padding: 0 8px')
    expect(rule).toContain('min-width: 0')
  })

  it('卡片用瀑布流：列宽固定、各自按内容撑高', () => {
    /*
      用 `columns` 而不是 `grid`：grid 的行高由该行最高的卡片决定，矮卡片会被拉出
      一块空白（描述展开后尤其明显）。`columns` 让卡片按内容自然高度紧密排列。
    */
    const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')
    const rule = SCSS.slice(SCSS.lastIndexOf('.dsh-fnos-cards {'))
    const body = rule.slice(0, rule.indexOf('}'))
    expect(body).toContain('columns: 280px')
    expect(body).not.toContain('grid-template-columns')
    // 卡片必须避免被拆到两列之间。
    expect(SCSS).toContain('break-inside: avoid')
  })

  it('「已是最新」也用徽标，与其它状态同构', () => {
    // 裸文字会让同行看起来没对齐——其它状态都是带底色的块。
    const idx = PANEL.indexOf("t('installedUpToDate')")
    const around = PANEL.slice(Math.max(0, idx - 160), idx)
    expect(around).toContain('dsh-fnos-installed-badge')
  })
})

describe('接口', () => {
  it('启用/卸载都是 POST + 同源 + 包名校验', () => {
    expect(ROUTES).toContain('FNOS_PLUGIN_TOGGLE_ROUTE')
    expect(ROUTES).toContain('FNOS_PLUGIN_REMOVE_ROUTE')
    expect(ROUTES).toContain('invalid-enabled')
    expect(ROUTES).toContain('validName')
  })
})

describe('卸载：Popconfirm 二次确认 + 异步 loading + 后端并发锁', () => {
  const PANEL_SRC = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
  const HOST_SRC = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
  const ROUTE_SRC = readFileSync(new URL('../../src/host/gateway-proxy-routes.ts', import.meta.url), 'utf8')

  it('二次确认用 Popconfirm，不再是模态弹框', () => {
    // 卸载是「点图标 → 确认」的短流程，模态弹框盖住整页、还要处理焦点归还。
    expect(PANEL_SRC).toContain('<Popconfirm')
    expect(PANEL_SRC).not.toContain('<DshModal')
    /*
      确认按钮**不用 danger 红**：红色在深色主题下是刺眼的实心块，与面板里其它
      主按钮不属于同一套观感。危险语义由标题与正文表达。
    */
    expect(PANEL_SRC).toContain("okButtonProps={{ theme: 'solid', type: 'primary' }}")
    expect(PANEL_SRC).not.toContain("type: 'danger'")
    // 不显示 Semi 默认的警告三角。
    expect(PANEL_SRC).toContain('icon={null}')
    // 文案对齐截图：标题「卸载「X」？」（插件名代入占位符）、正文「卸载后它提供的功能会消失。」
    expect(PANEL_SRC).toContain("t('pluginRemoveTitle').replace('{name}', plugin.name)")
    expect(PANEL_SRC).toContain("content={t('pluginRemoveConfirm')}")
    // 正文不再拼接插件名（标题已经有名字了）。
    expect(PANEL_SRC).not.toMatch(/content=\{`\$\{t\('pluginRemoveConfirm'\)/u)
  })

  it('onConfirm 返回 Promise，由组件自己接管 loading', () => {
    /*
      卸载要改 profile、跑 `pnpm remove`，耗时数秒到数十秒。点了就关会让用户
      以为瞬间完成。Popconfirm 拿到 Promise 后会自己给确认按钮加 loading 并
      保持弹层打开——不要手写 loading / disabled（disabled 是灰色不可点态）。
    */
    expect(PANEL_SRC).toContain('onConfirm={() => removePluginFromCard(plugin.name)}')
    expect(PANEL_SRC).toMatch(/const removePluginFromCard = useCallback\(async \(name: string\): Promise<void>/u)
    // 不许给确认按钮手写 loading/disabled。
    expect(PANEL_SRC).not.toMatch(/okButtonProps=\{\{[^}]*disabled/u)
  })

  it('正在卸载时该插件的按钮不可再点', () => {
    // 自己卸载/安装中不可点；**别的插件在忙时也不可点**（并发 pnpm 会互相踩）。
    expect(PANEL_SRC).toContain('disabled={removingName === plugin.name || installing === plugin.name || busyElsewhere}')
    expect(PANEL_SRC).toContain('if (removingName === name) return')
  })

  it('后端有进程内锁，重复请求返回 409', () => {
    // 前端被绕过（多标签页、连点）时，靠后端兜住。
    expect(HOST_SRC).toContain('removingPlugins')
    expect(HOST_SRC).toContain("if (removingPlugins.has(name)) return { ok: false, error: 'plugin-remove-in-progress' }")
    // 锁必须在 finally 里释放，否则一次失败会把插件永久锁死。
    expect(HOST_SRC).toMatch(/finally \{\s*removingPlugins\.delete\(name\)/u)
    expect(ROUTE_SRC).toContain('409')
    expect(ROUTE_SRC).toContain("error: 'plugin-remove-in-progress'")
  })

  it('重复操作给出明确提示，而不是「卸载失败」', () => {
    expect(PANEL_SRC).toContain('plugin-remove-in-progress')
    expect(PANEL_SRC).toContain("t('pluginRemoveInProgress')")
  })
})

describe('描述文案：只拆并列写法，不切中英混排', () => {
  it('中英混排的原样返回，不截最长中文片段', async () => {
    /*
      这个函数的目的是处理 `英文 — 中文` 这类同一句描述写两遍的清单，不是处理
      「中文里夹着英文单词」。后者若也按中文片段切，会把话切碎：

      `使用 ChatGPT 账户登录 Codex，并把模型、用量和图片输入能力接入 DeepSeek Harness。`
      → 只剩「并把模型、用量和图片输入能力接入」，主语宾语都没了。
    */
    const { preferChinese } = await import('../../src/host/installed-plugins.ts')
    const mixed = '使用 ChatGPT 账户登录 Codex，并把模型、用量和图片输入能力接入 DeepSeek Harness。'
    expect(preferChinese(mixed)).toBe(mixed)
  })

  it('并列写法取中文那半', async () => {
    const { preferChinese } = await import('../../src/host/installed-plugins.ts')
    const paired = 'Visual plugin market inside DeepSeek Harness — browse… · DSH 可视化插件市场：逛一逛，点一下，装好。'
    expect(preferChinese(paired)).toBe('可视化插件市场：逛一逛，点一下，装好。')
  })
})

describe('常驻卡片的信息优先取官方', () => {
  it('未安装时也走官方 meta，不再只靠兜底硬编码', () => {
    /*
      官方 `listBundles()` 对「未安装但可发现」的 bundle 也返回 `meta`（本地化标题、
      描述、图标）与 `installTarget`。所以没装的常驻卡片不必靠 `PINNED_PLUGIN_FALLBACK`
      撑场面——那份硬编码只该是「官方服务缺失」时的止损。

      真机现象：`dshmarket` 未安装时卡片标题是包名 `dshmarket`，描述是一句手写文案，
      而它本来有正式的「插件市场」标题与介绍。
    */
    const HOST = readFileSync(new URL('../../src/host/installed-plugins.ts', import.meta.url), 'utf8')
    expect(HOST).toContain('localizedText(remote?.meta?.title, locale)')
    expect(HOST).toContain('localizedText(remote?.meta?.description, locale)')
    /*
      **官方的标题可能只是包名。** `listBundles()` 在没有声明 `dsh.title` 时用包名
      兜底，于是 `@fnnas-labs/fnos-cli` 拿到的是 `@fnnas-labs/fnos-cli`——比我们
      知道它的品牌名还差。判据：等于包名时视为「没提供」，继续往下降到 fallback。
    */
    expect(HOST).toContain('officialTitle !== name ? officialTitle : undefined')
    expect(HOST).toMatch(/localizedText\(remote\?\.meta\?\.title, locale\)\n\s*const displayTitle/u)
    // 未安装分支也要带上官方展示信息与可安装版本。
    expect(HOST).toContain('remote?.installTarget')
  })

  it('多语言取值先精确匹配，再退主语言，最后退 en', () => {
    /*
      官方把展示信息给成 `string | { en, 'zh-CN', ... }`。媒体语言标签是 `zh-CN`，
      而映射里既有完整标签也有主语言，两级都要试。
    */
    const SHARED = readFileSync(new URL('../../src/host/plugin-manager.ts', import.meta.url), 'utf8')
    expect(SHARED).toContain('export function localizedText')
    expect(SHARED).toContain('text[locale]')
    expect(SHARED).toContain('locale.split')
    expect(SHARED).toContain('return text.en')
  })
})
