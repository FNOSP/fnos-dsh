/*
  eslint-disable no-template-curly-in-string --
  本文件断言的是**源码里的字面量**：`await beginLog(logPath, \`卸载 ${name}\`)`
  这类模板字符串要原样出现在被测文件里。普通字符串里出现 `${...}` 是刻意的，
  不是误把模板字符串写成了单引号。
*/
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { isNewerVersion } from '../../src/host/plugin-updates.ts'

/**
 * 插件安装：pnpm 调用、按基线选版本、日志流、失败回滚。
 *
 * 这里守的是几个「看起来能跑、实际会出事」的点：
 * 用 npm 会写出第二份 lockfile、装 latest 会要求更新的基线、
 * 失败不回滚会留下「声明里有、实际没装」的中间态。
 */
const INSTALL = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
const ROUTES = readFileSync(new URL('../../src/host/gateway-proxy-routes.ts', import.meta.url), 'utf8')
const DIALOG = readFileSync(new URL('../../src/components/PluginInstallDialog.tsx', import.meta.url), 'utf8')

describe('插件安装：pnpm 与版本选择', () => {
  it('优先走官方 pluginManager.updateBundle', () => {
    /*
      DSH 把插件管理注册为 Cordis 服务（`ctx.pluginManager`），`updateBundle`
      覆盖了本模块曾经手写却补不全的步骤：版本校验、`--save-exact`、
      `expected` 校验、失败还原、保 `enabled` 状态、registry 回退链。

      服务取不到（旧宿主、测试环境）时退回自己拼 `dsh plugin add`，功能不消失。
    */
    expect(INSTALL).toContain('pluginManagerOf(ctx)')
    expect(INSTALL).toContain('manager.updateBundle(name, resolved.version,')
    /*
      **`updateBundle` 只处理已安装的包。**

      它先 `listBundles().find(item => item.name === name)`，找不到直接返回
      `invalid-spec`。首次安装若也走它，「安装」按钮永远失败——这正是把它接进来
      时踩到的回归。
    */
    expect(INSTALL).toContain('previouslyInstalled ? pluginManagerOf(ctx) : undefined')

    /* 回退路径仍在，且带上了此前漏掉的 `--save-exact`。 */
    expect(INSTALL).toContain("['plugin', '--profile', 'web', 'add', spec, '--save-exact']")
    // 注释里解释「为什么不再传」不算，检查的是命令参数。
    expect(INSTALL).not.toMatch(/'(add|install)'[^\]]*minimum-release-age/u)
    expect(INSTALL).not.toContain("'npm'")
    // `dsh` 靠 DSH_HOME 定位 profiles，必须显式给。
    expect(INSTALL).toContain('DSH_HOME: environment.dshHome')
  })

  it('按 DSH 基线挑版本，不装 latest', () => {
    // latest 往往要求更新的基线，装上起不来；这里复用官方判据。
    expect(INSTALL).toContain('evaluatePluginCompatibility')
    expect(INSTALL).toContain('getDshRuntimeVersion')
    expect(INSTALL).toContain('resolveInstallableVersion')
    expect(INSTALL).toContain('no-compatible-version')
  })

  it('排除预发布版本', () => {
    expect(INSTALL).toContain("!version.includes('-')")
  })

  it('失败时还原 package.json 与 lockfile', () => {
    // 否则 profile 会停在「依赖声明里有、实际没装上」的中间态。
    expect(INSTALL).toContain('backupProfile')
    expect(INSTALL).toContain('restoreProfile')
    expect(INSTALL).toContain("'package.json'")
    expect(INSTALL).toContain("'pnpm-lock.yaml'")
  })
})

describe('插件安装：日志', () => {
  it('日志按字节 offset 增量读，不每次重传整份', () => {
    expect(INSTALL).toContain('readInstallLog')
    expect(INSTALL).toContain('offset')
    expect(ROUTES).toContain('searchParams.get(\'offset\')')
  })

  it('日志有大小上限，不会无限增长', () => {
    expect(INSTALL).toContain('LOG_MAX_BYTES')
  })

  it('安装有总超时', () => {
    expect(INSTALL).toContain('INSTALL_TIMEOUT_MS')
  })
})

describe('插件安装：接口安全', () => {
  it('安装是 POST + 同源校验', () => {
    expect(ROUTES).toContain("req.method !== 'POST'")
    expect(ROUTES).toContain('remote-web-origin-not-trusted')
  })

  it('包名做白名单校验（否则能被拼成 pnpm 选项）', () => {
    // `--foo` 这类内容会被 pnpm 当成选项而不是包名。
    expect(ROUTES).toContain('invalid-plugin-name')
    expect(ROUTES).toContain('[a-z0-9-~]')
  })
})

describe('插件安装：弹框', () => {
  it('弹框展示实时日志并自动滚到底', () => {
    expect(DIALOG).toContain('LOG_POLL_MS')
    expect(DIALOG).toContain('scrollTop = element.scrollHeight')
    expect(DIALOG).toContain('dsh-fnos-install-log')
  })

  it('安装中不允许关闭（避免半途丢失结果）', () => {
    expect(DIALOG).toContain("onCancel={status === 'running' ? undefined : onClose}")
  })

  it('成功后刷新列表', () => {
    expect(DIALOG).toContain('onSettled')
  })
})

describe('版本比较（安装选版复用）', () => {
  it('仍按语义化比较', () => {
    expect(isNewerVersion('1.4.0', '1.5.0')).toBe(true)
    expect(isNewerVersion('1.5.0', '1.4.0')).toBe(false)
  })
})

describe('卸载与启用：接入官方服务但保留自保护', () => {
  it('卸载优先走官方 removeBundle', () => {
    /*
      官方 `removeBundle` 比本模块多三重校验，都是我们漏掉的：
      `not-removable`（包不归本 profile 所有）、`stop-profile`（仍是启动时加载的
      bundle）、`bundle-in-use`（贡献行正在运行）。卸载前还会先取消选中并 reload。
    */
    const INSTALL = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    expect(INSTALL).toContain('manager.removeBundle(name)')
    // 官方的 restart-required 映射到界面的 needRestart。
    expect(INSTALL).toContain("removed.application === 'restart-required'")
    // 并发锁仍在最前，官方路径也受它约束。
    expect(INSTALL).toContain("if (removingPlugins.has(name)) return { ok: false, error: 'plugin-remove-in-progress' }")
  })

  it('禁用自身仍被拒绝——官方不覆盖这条', () => {
    /*
      官方 `PROTECTED_PLUGINS` 只列它自己的插件（`dsh-plugin-manager` 等），
      **不含 `@tnnevol/dsh-fnos`**。而这个插件是应用与 DSH 之间的唯一桥梁：
      禁用后授权目录、文件打开、网关反代、进程管理全部失效，连「重新启用」这个
      动作本身也由它提供——用户没有任何入口能救回来。

      所以这个检查必须留在本模块，不能外包给官方。
    */
    const TOGGLE = readFileSync(new URL('../../src/host/plugin-toggle.ts', import.meta.url), 'utf8')
    expect(TOGGLE).toContain("if (name === SELF_PACKAGE_NAME && !enabled)")
    expect(TOGGLE).toContain("return { ok: false, error: 'management-required' }")
    // 自保护在官方调用之前——顺序反了就等于把门开在检查前面。
    const guardIndex = TOGGLE.indexOf('SELF_PACKAGE_NAME && !enabled')
    const officialIndex = TOGGLE.indexOf('setBundleEnabled(name, enabled)')
    expect(guardIndex).toBeGreaterThan(-1)
    expect(officialIndex).toBeGreaterThan(guardIndex)
  })
})

describe('替换官方服务后日志仍完整', () => {
  it('安装/更新/卸载/启用都写宿主日志', () => {
    /*
      浮层日志来自 `fetchInstallLog` 的 offset 轮询，不是前端手写的。所以任何一个
      操作在宿主侧不写文件，浮层就只剩一句手抄文案——失败时看不到 pnpm 的实际报错。
    */
    const INSTALL = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    // 安装/更新：beginLog / resetLog / appendLog 都在。
    expect(INSTALL).toContain('await beginLog(logPath, `准备安装 ${name}`)')
    expect(INSTALL).toContain('await resetLog(logPath, name, resolved.version)')
    // 卸载：官方路径也要落盘，且带回 pnpm 输出。
    expect(INSTALL).toContain('await beginLog(logPath, `卸载 ${name}`)')
    expect(INSTALL).toContain('removed.packageResult?.output')
    expect(INSTALL).toContain('卸载失败：')

    // 启用/禁用：bundle 分支同样落盘。
    const TOGGLE = readFileSync(new URL('../../src/host/plugin-toggle.ts', import.meta.url), 'utf8')
    expect(TOGGLE).toContain('await beginLog(logPath, `${verb} ${name}`)')
    expect(TOGGLE).toContain('已${verb} ${name}')
  })

  it('卸载浮层读的是宿主日志，不是手写文案', () => {
    /*
      早前卸载只有前端手写的 `pnpm remove ${name}` 与「已卸载」两句：用户看到的
      **永远是成功叙事**，而真实失败原因（依赖被引用、权限、并发锁）在命令输出里。
    */
    const PANEL = readFileSync(new URL('../../src/components/InstalledPluginsPanel.tsx', import.meta.url), 'utf8')
    expect(PANEL).toContain('fetchInstallLog(offset)')
    expect(PANEL).toContain('levelOfInstallLine(line)')
    // 手写那两句已移除。
    expect(PANEL).not.toContain("logPanelStore.append('info', `pnpm remove ${name}`)")
  })

  it('日志级别判断只有一份实现', () => {
    // 三个消费者共用 `client/log-line-level.ts`；各抄一份会漂。
    const SHARED = readFileSync(new URL('../../src/client/log-line-level.ts', import.meta.url), 'utf8')
    expect(SHARED).toContain('export function levelOfInstallLine')
    for (const file of ['PluginInstallInline.tsx', 'NpmMirrorCard.tsx', 'InstalledPluginsPanel.tsx']) {
      const source = readFileSync(new URL(`../../src/components/${file}`, import.meta.url), 'utf8')
      expect(source).not.toMatch(/function levelOfInstallLine/u)
      expect(source).toContain("from '../client/log-line-level.ts'")
    }
  })
})

describe('取消进行中的安装/更新', () => {
  it('requestId 由客户端生成并随安装提交，取消按它定位', () => {
    /*
      官方 `cancelInstall(requestId)` 按**运行标识**取消，而不是按包名：同一个包
      可能先后装好几次，按名字会误伤后一次。
    */
    const INLINE = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(INLINE).toContain('crypto.randomUUID()')
    expect(INLINE).toContain('startPluginInstall(name, requestId)')
    expect(INLINE).toContain('cancelPluginInstall(id)')

    const CLIENT = readFileSync(new URL('../../src/client/services/gateway-proxy-client.ts', import.meta.url), 'utf8')
    // 提交时带 requestId；取消走独立路由。
    expect(CLIENT).toContain('requestId === undefined ? { name } : { name, requestId }')
    expect(CLIENT).toContain('FNOS_PLUGIN_INSTALL_CANCEL_ROUTE')

    const HOST = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    expect(HOST).toContain('export async function cancelPluginInstall')
    expect(HOST).toContain('manager.cancelInstall(requestId)')
    // 三种结论都要如实转出，不能把 too-late 当成功。
    expect(HOST).toContain("'too-late'")
    expect(HOST).toContain("'not-running'")
  })

  it('运行中给「取消」文字按钮，结束后才是关闭叉', () => {
    /*
      原先运行中什么都不渲染：用户看着进度条却没有中途退出的手段，只能等它跑完
      或关掉整个弹框——而关掉弹框并不中止安装。
    */
    const INLINE = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(INLINE).toContain('dsh-fnos-install-inline-cancel')
    expect(INLINE).toContain("t('pluginUpdateCancel')")
    // 文案区分安装与更新。
    expect(INLINE).toContain("t(isUpdate ? 'installStatusUpdating' : 'installStatusRunning')")
  })
})

describe('取消更新：三处修复', () => {
  it('cancelled 不当成功——四处 application 判断都含它', () => {
    /*
      官方在 `cancelInstall` 中止后，`updateBundle` 的 promise 仍然 **resolve**，
      按「被取消」而不是「出错」收尾。只判 `!== 'failed'` 会把取消报成「更新完成」
      ——用户明明点了取消却看到成功，且日志里还多一条「更新完成：x → y」。

      官方自己的判断是 `application !== 'failed' && application !== 'cancelled'`。
    */
    for (const file of ['plugin-install.ts', 'plugin-toggle.ts', 'plugin-index-sources.ts']) {
      const src = readFileSync(new URL(`../../src/host/${file}`, import.meta.url), 'utf8')
      expect(src).not.toMatch(/application === 'failed'\)\s*\{/u)
      expect(src).toContain("=== 'cancelled'")
    }
    const INSTALL = readFileSync(new URL('../../src/host/plugin-install.ts', import.meta.url), 'utf8')
    // 取消时写「已取消」而不是「更新完成」。
    expect(INSTALL).toContain("application === 'cancelled' ? `已取消 ${name}` : `更新失败")
  })

  it('取消后按钮保持禁用，直到任务真正结束', () => {
    /*
      原先 `finally { setCancelling(false) }` 在取消请求返回时就放开——而请求返回
      时宿主还在 abort pnpm、还原 profile，`updateBundle` 的 promise 还没 resolve。
      用户会以为没取消成、再点一次。
    */
    const INLINE = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(INLINE).toContain('cancelRequestedRef')
    // 取消成功分支**不**立即复位。
    /* 取「cancelled 分支主体」——从标记行到该分支的 `return`。 */
    const start = INLINE.indexOf('cancelRequestedRef.current = true')
    const cancelledBranch = INLINE.slice(start, INLINE.indexOf('return', start))
    expect(cancelledBranch).toContain("logPanelStore.append('info', t('installCancelled'))")
    // 该分支里不得复位 cancelling。
    expect(cancelledBranch.replace(/\/\*[\s\S]*?\*\//gu, '')).not.toContain('setCancelling(false)')
    // 任务结束时才复位。
    expect(INLINE).toContain('cancelRequestedRef.current = false\n      setCancelling(false)')
  })

  it('浮层日志不重复：并发 pull 要互斥', () => {
    /*
      定时器每 800ms 拉一次，安装结束时又显式再拉一次取最后几行。两者并发时
      `offsetRef` 尚未推进，第二次会读到同一段并重复追加——真机上表现为
      「更新完成：0.4.8 → 0.4.9」出现两次。
    */
    const INLINE = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(INLINE).toContain('pullingRef')
    expect(INLINE).toContain('if (pullingRef.current) return')
  })

  it('时间戳只出现一次：写入侧剥掉，渲染侧兜底', () => {
    /*
      宿主 `appendLog` 给每行加了 `[HH:MM:SS]`，而它是 `toISOString()` 的 **UTC**
      时刻；两个渲染面都在左侧渲染完整本地时间。留着就是两个时间、差 8 小时，
      行内那个是**错的**。

      **剥在写入侧**（`logPanelStore.append` → 进日志中心之前）：日志中心存的就是
      干净文本，日志页 / 浮层 / 将来的导出都不必各自处理。

      渲染侧仍保留兜底——磁盘上已有的历史记录带着前缀，改代码不会回头去改它们。
    */
    const STORE = readFileSync(new URL('../../src/client/log-panel-store.ts', import.meta.url), 'utf8')
    expect(STORE).toContain('stripTimePrefix(text)')

    const SHARED = readFileSync(new URL('../../src/client/log-time-prefix.ts', import.meta.url), 'utf8')
    /*
      两种形态都要认：宿主原样（`[01:50:03] …`）与已加标签的
      （`[install] [01:50:03] …`）。只认行首那个方括号时间，标签保留。
    */
    expect(SHARED).toContain('^(\\[[^\\]]*\\]\\s*)?\\[\\d{2}:\\d{2}:\\d{2}\\]\\s*')
    expect(SHARED).toContain("replace(TIME_PREFIX, '$1')")

    for (const file of ['LogFeedbackPanel.tsx', 'RuntimeLogPanel.tsx']) {
      const src = readFileSync(new URL(`../../src/components/${file}`, import.meta.url), 'utf8')
      expect(src).toContain('stripTimePrefix(')
    }
  })


})

describe('日志来源标签区分安装与升级', () => {
  it('更新标 [upgrade]，安装标 [install]', () => {
    /*
      两者走同一条代码路径，但日志里标成 `[install]` 会让人以为「又装了一遍」；
      升级覆盖已有版本，标成 `[upgrade]` 才与「0.4.8 → 0.4.9」这件事对得上。
    */
    const STORE = readFileSync(new URL('../../src/client/log-panel-store.ts', import.meta.url), 'utf8')
    expect(STORE).toContain("'install' | 'upgrade'")

    const INLINE = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(INLINE).toContain("feature: isUpdate ? 'upgrade' : 'install'")
  })
})

describe('取消只需点一次', () => {
  it('宿主还没接管时自动重试，不把这一步留给用户', () => {
    /*
      真机现象：取消按钮要**点两次**才生效。

      根因在宿主的更新编排——`updateBundle` 在启用 HMR 时先 `removeBundle`
      （移除旧版本）**再** `installBundle`，而 `requestId` 只在后者登记。于是在
      「移除」那几秒里 `cancelInstall` 查不到它，返回 `not-running`，按钮复位、
      日志没反应，用户只能再点一次。

      官方 UI 的做法是标记 `waitingForStart`，等宿主的 `installing` 事件到达时自动
      重发（见 `manager-store` 的 `sendCancellation` / `installProgress`）。我们没
      订阅那条事件流，改成主动轮询。
    */
    const INLINE = readFileSync(new URL('../../src/components/PluginInstallInline.tsx', import.meta.url), 'utf8')
    expect(INLINE).toContain('CANCEL_RETRY_INTERVAL_MS')
    expect(INLINE).toContain('CANCEL_RETRY_WINDOW_MS')
    // 循环里重复调用，直到宿主接管。
    expect(INLINE).toContain('for (;;)')
    const loop = INLINE.slice(INLINE.indexOf('for (;;)'), INLINE.indexOf('await new Promise(resolve => setTimeout'))
    expect(loop).toContain('cancelPluginInstall(id)')
    // 任务已停或窗口用尽就收手，避免按钮永远转圈。
    expect(INLINE).toContain("slots['plugin-install'].running")
    expect(INLINE).toContain('Date.now() >= deadline')
  })
})
