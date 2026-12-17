import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseCallbackInput } from '../../src/client/account-login-callback.ts'

const HOST = readFileSync(new URL('../../src/host/account-login-relay.ts', import.meta.url), 'utf8')
const CLIENT = readFileSync(new URL('../../src/components/FnosAccountLoginDialog.tsx', import.meta.url), 'utf8')
const CONTRACT = readFileSync(new URL('../../src/contracts/account-login-contract.ts', import.meta.url), 'utf8')

describe('账号登录：回调改道', () => {
  it('只改写非 loopback，本机访问原样透传', () => {
    /*
      DSH 官方只接受 http + loopback 回调。经 fnOS 网关访问时 origin 是网关地址，
      官方校验在发出请求前就抛错——用户看到「点了没反应」。
    */
    expect(HOST).toContain('LOOPBACK_ORIGIN')
    // FNOS-071：非回环原样改写为回环权威，但端口每次实时读取 webServer.port（监听端口变化后仍正确）。
    expect(HOST).toContain('LOOPBACK_ORIGIN.test(origin) ? origin : loopbackOrigin() ?? origin')
    expect(HOST).toContain('const loopbackOrigin = (): string | undefined => {')
  })

  it('端口取运行时真实值，不写死', () => {
    // 写死 3080 会在 --port 改过之后让回调落到没人监听的地址上。
    expect(HOST).toContain('ctx.webServer.port')
    expect(HOST).not.toMatch(/127\.0\.0\.1:3080/u)
  })

  it('中继只收 code/state，目标 URL 固定在服务端并连实际监听地址', () => {
    /*
      **不接受调用方给 URL**：那会变成 SSRF 入口（让 NAS 去请求任意内网地址）。
      FNOS-071：连接地址取 webServer.host（非回环监听时为内网 IP），Host 头仍为
      回环权威 127.0.0.1:<port>；不能硬编码连接 127.0.0.1，否则非回环监听下 ECONNREFUSED。
    */
    expect(HOST).toContain("new URLSearchParams({ code, state })")
    expect(HOST).toContain('deliverAccountCallback(listener, code, state, attemptCallbackAuthority)')
    expect(HOST).toContain('headers: { host: authority }')
    expect(HOST).toContain('hostHeader:') // hostHeader 模板字面量由 accountCallbackRelayTarget 生成，单测覆盖
    expect(HOST).not.toContain("fetch(target")
  })

  it('startSignIn 返回时 authorizeUrl 还没生成，要等状态推进', () => {
    // 官方返回到 waiting-browser 才有地址；直接读会是 undefined。
    expect(HOST).toContain('waitForAuthorizeUrl')
    expect(HOST).toContain("attempt?.phase === 'waiting-browser'")
  })

  it('账号服务实例由注入回调登记，不从根 ctx 读', () => {
    /*
      根上下文的 `ctx` 上没有 `deepseekAccount`——那个属性只存在于
      `ctx.inject(['deepseekAccount'], …)` 的子上下文。从根 ctx 读会永远拿到
      undefined，路由一律回 400（空 body，没有任何错误信息）。
    */
    expect(HOST).toContain('let accountService')
    expect(HOST).toContain('accountService = service')
    expect(HOST).not.toContain('(ctx as unknown as { deepseekAccount')
  })

  it('所有路由都过同源校验', () => {
    const handlers = HOST.match(/handler: async \(req, res\)/gu) ?? []
    const guards = HOST.match(/if \(!trusted\(req\)\)/gu) ?? []
    expect(handlers.length).toBeGreaterThanOrEqual(4)
    expect(guards.length).toBe(handlers.length)
  })
})

describe('账号登录：只补官方缺的那一屏', () => {
  it('组件只在「等待粘贴」时渲染，不画官方的初始态', () => {
    /*
      官方 `SignInDialog` 自带初始态（「登录 DeepSeek 账号」+ 两个按钮）与
      「等待登录」态，界面本来就是对的。多画一个会跟官方抢屏幕，用户看到两个
      一样的框。这里补的是官方**没有**的那一步：授权后浏览器跳到 127.0.0.1
      打不开，需要把地址粘回来。
    */
    // 显隐只看 open：早前这里还有一道按内部阶段的门控，阶段推进被删后永远不渲染。
    expect(CLIENT).toContain('visible={open}')
    expect(CLIENT).not.toContain('if (!waiting) return null')
    // 不许再渲染初始态的标题/按钮。
    expect(CLIENT).not.toContain("t('accountLoginTitle')")
    expect(CLIENT).not.toContain("t('accountLoginSignIn')")
    expect(CLIENT).not.toContain("t('accountLoginApiKey')")
  })

  it('官方框要压下去，关闭时再放出来', () => {
    /*
      官方的初始态与「等待登录」态都跟我们的对话框讲同一件事，两个框叠在一起
      只会让用户不知道该点哪个。压制只改宿主的可见性（结构不动），关掉我们的
      框时放出来；否则官方框会一直停在 `display: none`。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('hideOfficial(found.host)')
    /*
      关闭我方弹框时要**真正关掉**官方框（点它自己的关闭按钮），不是恢复显示：
      用户已经放弃这次登录，官方框不该继续留在 DOM 里。

      但关的时机是**我方关闭动画结束后**（`afterClose`），不是触发关闭的同一帧：
      提前摘掉官方节点会让遮罩先消失再随卸载重新布局，视觉上闪一下。
    */
    expect(overlay).toContain('pendingDismissRef.current = found')
    expect(overlay).toContain('dismissOfficial(pending)')
    expect(overlay).toContain('handleAfterClose')
    expect(overlay).toContain("querySelector('button[aria-label]')")
    // 关闭前必须先解除隐藏，否则 click 不触发 React 处理函数。
    expect(overlay.indexOf("found.host")).toBeGreaterThan(-1)
    expect(overlay).toContain('showOfficial(found.host)')
    // 压的是宿主，不是 dialog 本身——只藏内容会留下一层拦截点击的透明遮罩。
    expect(overlay).toContain("host.style.display = 'none'")
    expect(overlay).toContain('HIDDEN_ATTR')
    // 早年代点「添加 API Key」那套不需要了。
    expect(CLIENT).not.toContain('OFFICIAL_API_KEY_LABELS')
  })

  it('用 DOM 监听触发，不轮询', () => {
    /*
      触发信号是**官方弹框自己**：它进入「等待登录」态就说明授权页已开、正等
      用户粘贴。轮询只能靠固定间隔猜状态，既多打请求，又会在「用户刚关掉、
      下一轮又弹回来」这种时序上出错。DOM 变化是事件，什么时候发生就什么时候响应。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('MutationObserver')
    expect(overlay).toContain('findSignInDialog')
    // 不许再出现定时轮询。
    expect(overlay).not.toContain('POLL_MS')
    expect(overlay).not.toContain('setTimeout(() => { void poll')
    /*
      宿主状态只读一次，用来填「复制链接」的地址，不参与显隐判断。

      读取函数放在 `client/services/account-login-state.ts`：早前它和浮层组件
      互相 import 形成循环依赖，现在依赖方向是单向的
      `overlay → dialog → account-login-state`。
    */
    const state = readFileSync(new URL('../../src/client/services/account-login-state.ts', import.meta.url), 'utf8')
    expect(state).toContain('readAuthorizeUrlOnce')
    expect(CLIENT).toContain("from '../client/services/account-login-state.ts'")
    // 浮层不许再反向依赖对话组件之外的实现细节（循环依赖的入口）。
    expect(overlay).not.toContain('export async function readAuthorizeUrlOnce')
  })

  it('监听只做 body 一层，不开 subtree', () => {
    /*
      官方弹层挂在 `body` 直下，「出现 / 消失」就是一次子节点增删。开 `subtree`
      会把弹框内部每次重渲染都算成变化，回调高频触发而判断结果不变。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('observer.observe(document.body, { childList: true })')
    expect(overlay).not.toContain('subtree: true')
  })

  it('用单个选择器定位，父元素由 parentElement 取', () => {
    /*
      官方弹层由 portal 挂到 `body` 直下，用一条选择器就能表达完整结构：
      `body > [role="presentation"] > [role="dialog"]`。命中后父元素直接取
      `parentElement`，不必再遍历或二次查询。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('body > [role="presentation"] > [role="dialog"]')
    expect(overlay).toContain('dialog.parentElement')
    // 不再手写遍历。
    expect(overlay).not.toContain('nextElementSibling')
    expect(overlay).not.toContain('while (node !== null)')
  })

  it('精确匹配使「退出登录」无需排除', () => {
    /*
      旧实现匹配正文，退出确认框正文里也出现「登录」，所以才需要排除名单。

      现在按 `aria-label` 全等比对：名单只含官方 `loginTitle` / `browserTitle`
      的取值，`signOut` 的取值一个都不在其中，因此排除条件是冗余的，已删除。

      这条用例守护的是「不要再把它加回来」——它会在判据演进时诱使人以为
      仍需要排除。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).not.toContain('EXCLUDE_ARIA_LABELS')
    // 判据仍是全等比较，不是子串包含（后者会让 Выйти / Войти 互相误伤）。
    expect(overlay).toContain('SIGN_IN_ARIA_LABELS.includes(label)')
    expect(overlay).not.toContain('SIGN_IN_ARIA_LABELS.some')
    // 「退出登录」不该出现在名单里。
    expect(overlay).not.toContain("'退出登录'")
  })

  it('判据是 dialog 的 aria-label，不是正文文案', () => {
    /*
      官方 `ui-primitives` 的 Modal 把 title 写到 `role="dialog"` 的
      `aria-label`；登录弹框的 title 随阶段变（loginTitle / browserTitle /
      failureTitle / timeoutTitle）。所以**同一个弹框换阶段只换标题**，用
      aria-label 当判据比匹配正文稳：正文改一句不影响身份。

      正文匹配的旧坑：`'登录 DeepSeek 账号'` 也出现在引导框描述里，导致引导框
      被误接管。改用标题后，引导框标题「开始使用」是**明确要接管**的（用户正是
      从这里点登录），而只出现在正文里的词组不再参与判定。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    // 从 aria-label 取值，而不是 textContent。
    expect(overlay).toContain("dialog.getAttribute('aria-label')")
    expect(overlay).not.toContain('dialog.textContent')
    // 只有 DSH 实际提供的 8 个语言的 loginTitle / browserTitle。
    expect(overlay).toContain("'开始使用'")
    expect(overlay).toContain("'等待登录'")
    expect(overlay).toContain("'Get started'")
    // 这两条只在正文里出现过，从来不是标题——不该出现在名单里。
    expect(overlay).not.toContain("'登录 DeepSeek 账号'")
    expect(overlay).not.toContain("'Sign in to DeepSeek account'")
    // 结构用单个选择器，父元素由 parentElement 取得。
    expect(overlay).toContain('body > [role="presentation"] > [role="dialog"]')
    expect(overlay).toContain('dialog.parentElement')
  })

  it('判据靠结构隔离自己的弹框，不靠类名比对', () => {
    /*
      判据里有裸「登录」，所以「不会认错自己」必须成立。

      它由**结构**保证而不是类名：我们用的是 Semi `Modal`，它不渲染
      `role="presentation"` 与 `role="dialog"`（只有内部按钮带 aria-label）。
      因此那两条结构判据已把我们的框排除在外，类名比对属重复防御。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).not.toContain('dsh-fnos-account-login-modal')
    expect(overlay).toContain('body > [role="presentation"] > [role="dialog"]')
  })

  it('关闭后不再被同一屏弹回来', () => {
    // 记住「关闭时那一屏」的节点；同一节点还在就不再显示，节点消失则标记失效。
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('dismissedNodeRef')
    // 命中的对话框与「关过的那一屏」相同就保持收起。
    expect(overlay).toContain('found.dialog === dismissedNodeRef.current')
  })
})

describe('账号登录：弹框用 Semi 并挂 body', () => {
  const SCSS = readFileSync(new URL('../../src/styles/index.scss', import.meta.url), 'utf8')

  it('用 Semi Modal，显式挂到 body', () => {
    /*
      需要 Semi 的受控可见性与动画。`getPopupContainer` 是必须的：宿主若把弹框
      渲染进带 `transform` / `backdrop-filter` 的容器，`position: fixed` 的包含块
      会变成那个容器，弹框位置与遮罩范围都会错。
    */
    expect(CLIENT).toContain('DshModal')
    expect(CLIENT).toContain('getPopupContainer={() => document.body}')
    expect(CLIENT).toContain('modalContentClass="dsh-fnos-account-login-modal"')
  })

  it('窄屏时弹框收进视口，尺寸由最外层控制', () => {
    /*
      Semi 把组件的 `width={480}` 写进 `.semi-modal` 的**内联样式**，内容层的
      `width: 100%` 取的就是它。所以窄屏要收必须收在最外层。

      关键是 `max-width` 天然约束 `width`——**包括内联写死的那个**，不需要
      `!important`。真机实测：视口 500 时外层 max-width 476，实际宽度 476、
      左边界 12，不溢出；视口 1200 时仍是产品要求的 480。
    */
    expect(SCSS).toContain('.semi-modal:has(> .semi-modal-content.dsh-fnos-account-login-modal)')
    expect(SCSS).toContain('max-width: calc(100vw - 24px)')
    /*
      内容层跟随外层：`width: 100%` 取外层（已被 max-width 收住）的宽度，
      自己不再写死 480。`max-width` 保留一条 480 的保底，只在视口足够宽时起作用。
    */
    const block = SCSS.slice(SCSS.indexOf('body[data-dsh-semi-theme] .semi-modal-content.dsh-fnos-account-login-modal {'))
    expect(block.slice(0, 400)).toContain('width: 100%')
  })

  it('样式把 Semi Modal 对齐到官方数值', () => {
    // 数值出处见 `styles/index.scss` 里这段的注释表（取自官方 Modal.module.css）。
    expect(SCSS).toContain('body[data-dsh-semi-theme] .semi-modal-content.dsh-fnos-account-login-modal')
    // 宽度是产品要求（480，比官方 380 宽）；组件上的 width 属性会被这条覆盖。
    expect(SCSS).toContain('width: min(480px, 100%)')
    expect(SCSS).toContain('border-radius: var(--dsw-radius-panel)')
    expect(SCSS).toContain('background: var(--dsw-alias-bg-layer-2)')
    expect(SCSS).toContain('padding: 22px 14px 12px 24px')
    expect(SCSS).toContain('font-size: 16px')
  })

  it('粘贴框标题是「填写授权地址」', () => {
    // 只描述用户要做的事，不再复述「完成授权后」——授权是否完成由官方那屏交代。
    const locales = readFileSync(new URL('../../src/client/locales.ts', import.meta.url), 'utf8')
    expect(locales).toContain("accountLoginPasteTitle: '填写重定向地址'")
    expect(locales).not.toContain('完成授权后，把地址粘回来')
  })

  it('轮询兼顾「取地址」与「登录是否完成」', () => {
    /*
      地址由宿主在创建登录尝试的过程中才产生，第一读经常还是空的，所以要重试；
      但轮询还承担第二件事：**发现登录已完成**。

      授权页在新标签页完成时，回调先到宿主的中转端口，宿主推进阶段到 `succeeded`。
      主窗口读不到那个跨域标签页的地址（实测 SecurityError），官方还主动
      `popup.opener = null` 切断引用——问宿主是唯一可行路径。
    */
    expect(CLIENT).toContain('readLoginStateOnce')
    expect(CLIENT).toContain("state?.phase === 'succeeded'")
    /* 地址到手后不再因超时停表，否则自动收尾永远不会触发。 */
    expect(CLIENT).toContain('authorizeUrlRef.current === undefined && Date.now() - startedAt > 90_000')
  })

  it('「重新打开授权页」常显，点击时才取地址', () => {
    /*
      两个要求同时成立：

      1. 这句是连读整句的一部分（「…粘到下面。重新打开授权页。」），不能因为
         地址没到就消失；
      2. `authorizeUrl` 要等官方 `auth_init` 回来才有，首次打开弹框时通常还没到。

      所以不在渲染时判断有无，改为点击时兜底现取：缓存优先，没有就再问一次宿主。
    */
    expect(CLIENT).toContain('openAuthorizePage')
    // 渲染不再按地址分支。
    expect(CLIENT).not.toContain('authorizeUrl === undefined ? null : (')
    expect(CLIENT).not.toContain('link={authorizeUrl')
    // 点击时先看缓存，没有则现取。
    expect(CLIENT).toContain('let url = authorizeUrlRef.current')
    expect(CLIENT).toContain('readLoginStateOnce()')
    // 实在取不到要告诉用户，别让点击看起来没反应。
    expect(CLIENT).toContain("t('accountLoginNoAuthorizeUrl')")
  })

  it('「重新打开授权页」用 Typography.Text link + fnOS 的 openURL', () => {
    /*
      **渲染用 Semi**：`Typography.Text link` 的对象形式把属性透传给 `<a>`，
      样式与语义由 Semi 保证（UI 规范要求插件走共享组件，不自绘）。

      **打开用平台 API**：应用跑在网关 iframe 里，裸 `<a target="_blank">` 的行为
      取决于宿主实现——Web 宿主拦成新标签页、移动 WebView 可能根本打不开。
      官方 `openURL`（`api/page/routing`）由平台保证一致。
    */
    expect(CLIENT).toContain('DshTypography.Text')
    // `link` 只给外观（裸布尔），不传 href——跳转全交给 onClick。
    expect(CLIENT).toMatch(/^\s*link$/mu)
    expect(CLIENT).not.toContain('link={{')
    expect(CLIENT).toContain('openExternalUrl')
    // 不自绘链接：不渲染裸 <a>（注释里解释「为什么不用」不算），也没有自造样式类。
    expect(CLIENT).not.toMatch(/<a\s+href/u)
    expect(CLIENT).not.toContain('dsh-fnos-account-login-link')
  })

  it('表头与正文的间距按「总间距减去表头已占的部分」算', () => {
    /*
      视觉间距 = header 的 padding-bottom（12）+ body 的 margin-top。
      原先 margin 给 20，合计 32px，标题与正文之间空出一大块。
      改成 8 之后合计 20px，与官方 dialog 的 `gap: 20px` 一致——**减去 header
      已经贡献的那部分**，而不是把 20 直接写在这里。
    */
    // 取该规则块本身（选择器到第一个 }），避免 indexOf 命中文件别处的同名片段。
    const block = SCSS.match(/[^{}]*dsh-fnos-account-login-modal \.semi-modal-body \{[^}]*\}/u)?.[0] ?? ''
    expect(block).toContain('margin-top: 8px')
    expect(block).not.toContain('margin-top: 20px')
  })

  it('点击链接不关闭弹框', () => {
    // 用户点开授权页后还要回来粘地址，这一次点击不该把弹框收掉。
    expect(CLIENT).toContain('event.stopPropagation()')
  })

  it('正文精简到两行内', () => {
    // 真机实测：两行 = 44px（2 × 22px line-height）。文案再长会撑到三行。
    const locales = readFileSync(new URL('../../src/client/locales.ts', import.meta.url), 'utf8')
    // 取中文那条（文件里中英两份，按是否含中文字符挑）。
    const all = [...locales.matchAll(/accountLoginPasteHint: '([^']+)'/gu)].map(m => m[1] ?? '')
    const hint = all.find(v => /[\u4E00-\u9FFF]/u.test(v)) ?? ''
    expect(hint.length).toBeGreaterThan(20)
    // 中文按字数粗估：两行约 40 字（弹框内容列约 432px / 每字 14px）。
    expect(hint.length).toBeLessThanOrEqual(42)
    expect(locales).toContain("accountLoginReopenAction: '重新打开授权页'")
  })

  it('描述文案与官方一致', () => {
    const locales = readFileSync(new URL('../../src/client/locales.ts', import.meta.url), 'utf8')
    // 官方 `ui-settings-account/src/client/locales.ts` 的 loginDescription。
    expect(locales).toContain('你的项目和文件保存在本地。')
  })
})

describe('账号登录：粘贴解析', () => {
  it('接受整条地址与裸查询串', () => {
    expect(parseCallbackInput('http://127.0.0.1:3080/oauth/callback?code=abc&state=xyz'))
      .toEqual({ code: 'abc', state: 'xyz' })
    expect(parseCallbackInput('code=abc&state=xyz')).toEqual({ code: 'abc', state: 'xyz' })
  })

  it('缺 code 或 state 时判为无效', () => {
    expect(parseCallbackInput('http://x/oauth/callback?code=abc')).toBeUndefined()
    expect(parseCallbackInput('')).toBeUndefined()
  })
})

describe('账号登录：契约', () => {
  it('路由前缀与其他插件路由一致', () => {
    expect(CONTRACT).toContain("'/plugins/dsh-fnos/account/login-relay'")
    expect(CONTRACT).toContain("'/plugins/dsh-fnos/account/login-start'")
  })
})

  it('拿不到授权地址时触发官方登录，而不是自己造地址', () => {
    /*
      平台在 `auth_init` 时把 `authorize_id`、`state` 与 PKCE 的 `code_verifier`
      绑在同一个 attempt 上。另造一份地址会属于另一个 attempt，用户在那个页面
      完成授权后回调对不上——登录会失败。

      所以地址没就绪时退回官方入口：点它自己的「登录」重新触发一次。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    expect(overlay).toContain('function triggerOfficialSignIn')
    // 不自己构造 URL。
    expect(CLIENT).toContain('onRetriggerSignIn?.()')
    expect(CLIENT).not.toContain('auth-api/v0/dsh/auth_init')

    /* 轮询 3 秒：这里只查「登录完成没」「地址到没」，都是低频变化。 */
    expect(CLIENT).toContain('void load() }, 3000)')
    expect(CLIENT).not.toContain('void load() }, 400)')
  })

  it('点「重新打开授权页」不关闭自己的弹框，也不让官方框露出来', () => {
    /*
      用户点的是「重新打开授权页」——他要的是重新触发一次登录、拿到新的授权地址，
      而不是退出这个弹框。关掉自己会让粘贴入口消失，用户还得再点一次「登录」。

      官方那一屏在触发时先临时恢复可见（`display: none` 的元素派发 click 不一定
      触发 React 回调），点完必须重新压下去；否则两个框同时出现。
    */
    const overlay = readFileSync(new URL('../../src/components/FnosAccountLoginOverlay.tsx', import.meta.url), 'utf8')
    // retrigger 里不再收自己的框。
    const retrigger = overlay.slice(overlay.indexOf('const retriggerSignIn'), overlay.indexOf('}, [])', overlay.indexOf('const retriggerSignIn')))
    expect(retrigger).not.toContain('setOpen(false)')
    // 点完重新压下去，并在下一帧再确认一次（React 重渲会重写 style）。
    expect(overlay).toContain('requestAnimationFrame(() => { hideOfficial(found.host) })')
  })

describe('FNOS-071 非回环监听与 TLS 下的官方账号回调中继', () => {
  it('连接地址取监听地址，Host 头保持回环权威，TLS 时走 HTTPS', async () => {
    const { accountCallbackRelayTarget } = await import('../../src/host/account-login-relay.ts')
    expect(accountCallbackRelayTarget({ host: '192.168.124.181', port: 33771, protocol: 'http:' })).toEqual({
      host: '192.168.124.181', port: 33771, secure: false, hostHeader: '127.0.0.1:33771',
    })
    expect(accountCallbackRelayTarget({ host: 'fd00::1', port: 45678, protocol: 'https:' })).toEqual({
      host: 'fd00::1', port: 45678, secure: true, hostHeader: '127.0.0.1:45678',
    })
    expect(accountCallbackRelayTarget({ host: '0.0.0.0', port: 45678 })).toMatchObject({ host: '127.0.0.1', secure: false })
    expect(accountCallbackRelayTarget({ host: '::', port: 45678 })).toMatchObject({ host: '::1' })
    expect(accountCallbackRelayTarget({ host: '127.0.0.1', port: undefined })).toBeUndefined()
    expect(accountCallbackRelayTarget({ host: '127.0.0.1', port: 0 })).toBeUndefined()
  })

  it('TLS 监听时用 HTTPS 自签投递，Host 仍为回环权威', async () => {
    const { createServer } = await import('node:https')
    const { readFile } = await import('node:fs/promises')
    const { deliverAccountCallback } = await import('../../src/host/account-login-relay.ts')
    const cert = await readFile(new URL('../../../../packages/fnos-gateway/tests/fixtures/tls/server-cert.pem', import.meta.url))
    const key = await readFile(new URL('../../../../packages/fnos-gateway/tests/fixtures/tls/server-key.pem', import.meta.url))
    const seen: Array<{ url: string | undefined, host: string | undefined }> = []
    const server = createServer({ cert, key }, (req, res) => {
      seen.push({ url: req.url, host: req.headers.host })
      res.writeHead(302, { location: 'https://example.invalid/authorized' }).end()
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    try {
      const status = await deliverAccountCallback({ host: '127.0.0.1', port: address.port, protocol: 'https:' }, 'tls-code', 'tls-state')
      expect(status).toBe(302)
      expect(seen[0]).toEqual({ url: '/oauth/callback?code=tls-code&state=tls-state', host: `127.0.0.1:${String(address.port)}` })
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })

  it('实际投递 /oauth/callback?code&state 时带 Host 回环权威并接受 302 完成', async () => {
    const { createServer } = await import('node:http')
    const { deliverAccountCallback } = await import('../../src/host/account-login-relay.ts')
    const seen: Array<{ url: string | undefined, host: string | undefined }> = []
    const server = createServer((req, res) => {
      seen.push({ url: req.url, host: req.headers.host })
      res.writeHead(302, { location: 'https://example.invalid/authorized' })
      res.end()
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    try {
      const status = await deliverAccountCallback({ host: '127.0.0.1', port: address.port, protocol: 'http:' }, 'the-code', 'the-state')
      expect(status).toBe(302)
      expect(seen[0]).toEqual({ url: '/oauth/callback?code=the-code&state=the-state', host: `127.0.0.1:${String(address.port)}` })
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })
})

describe('FNOS-071 回调中继：保留登录尝试登记的 callbackOrigin 权威', () => {
  it('patchCallbackOrigin 记录实际使用的 origin 并透传 startSignIn 结果', async () => {
    const { patchCallbackOrigin } = await import('../../src/host/account-login-relay.ts')
    const calls: unknown[][] = []
    const account = {
      startSignIn: async (...args: unknown[]) => { calls.push(args); return { ok: true } },
      getState: async () => undefined,
    }
    const seen: Array<{ origin: string, result: unknown }> = []
    patchCallbackOrigin(account, origin => origin === 'http://192.168.0.19:5666' ? 'http://127.0.0.1:33771' : origin, (origin, result) => { seen.push({ origin, result }) })
    await account.startSignIn('web', 'http://192.168.0.19:5666', 'web')
    await account.startSignIn('web', 'http://127.0.0.1:49000', 'web')
    expect(calls[0]).toEqual(['web', 'http://127.0.0.1:33771', 'web'])
    expect(calls[1]).toEqual(['web', 'http://127.0.0.1:49000', 'web'])
    expect(seen.map(item => item.origin)).toEqual(['http://127.0.0.1:33771', 'http://127.0.0.1:49000'])
    expect(seen[0]!.result).toEqual({ ok: true })
  })

  it('deliverAccountCallback 可用调用方登记的 authority 覆盖 Host（SSH 本地端口场景）', async () => {
    const { createServer } = await import('node:http')
    const { deliverAccountCallback } = await import('../../src/host/account-login-relay.ts')
    const seen: Array<string | undefined> = []
    const server = createServer((req, res) => {
      seen.push(req.headers.host)
      res.writeHead(400).end()
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    try {
      const status = await deliverAccountCallback({ host: '127.0.0.1', port: address.port, protocol: 'http:' }, 'c', 's', '127.0.0.1:49000')
      expect(status).toBe(400)
      expect(seen[0]).toBe('127.0.0.1:49000')
      await deliverAccountCallback({ host: '127.0.0.1', port: address.port, protocol: 'http:' }, 'c', 's', 'bad host/with slash')
      expect(seen[1]).toBe(`127.0.0.1:${String(address.port)}`)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })
})

describe('FNOS-071 login-start 路由传入官方 AccountClientMetadata', () => {
  it('宿主路径传入版本/语言/时区偏移对象，不再把字符串当客户端元数据', () => {
    // 官方 startSignIn(client, callbackOrigin, source) 的第一参是 AccountClientMetadata；
    // 传字符串会让其内部 toLowerCase 抛错（真机 10.1.4 验证时发现旧宿主直调路由 500）。
    expect(HOST).toContain('version: getDshRuntimeVersion()')
    expect(HOST).toContain('locale: /^zh/iu.test(acceptLanguage)')
    expect(HOST).toContain('timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60')
    expect(HOST).not.toContain("service.startSignIn('web'")
  })
})

describe('FNOS-071 取消登录：按官方 cancelSignIn(attemptId) 清理残留尝试', () => {
  it('先读当前 attempt id，再按 id 取消；没有进行中尝试时不调用', async () => {
    const { cancelCurrentAccountAttempt } = await import('../../src/host/account-login-relay.ts')
    const canceled: unknown[] = []
    let active: string | undefined = 'attempt-1'
    const account = {
      startSignIn: async () => undefined,
      getState: async () => (active === undefined ? { status: 'signed-out', attempt: null } : { status: 'signed-out', attempt: { id: active, phase: 'waiting-browser' } }),
      cancelSignIn: async (attemptId: string) => { canceled.push(attemptId); active = undefined },
    }
    await cancelCurrentAccountAttempt(account)
    expect(canceled).toEqual(['attempt-1'])
    await cancelCurrentAccountAttempt(account)
    expect(canceled).toEqual(['attempt-1'])
  })

  it('兼容只有无参 cancel 的旧替身', async () => {
    const { cancelCurrentAccountAttempt } = await import('../../src/host/account-login-relay.ts')
    let called = 0
    await cancelCurrentAccountAttempt({ startSignIn: async () => undefined, getState: async () => ({}), cancel: async () => { called += 1 } })
    expect(called).toBe(1)
  })

  it('路由源码使用 cancelCurrentAccountAttempt，不再调用不存在的 service.cancel?.()', () => {
    expect(HOST).toContain('await cancelCurrentAccountAttempt(service)')
    expect(HOST).not.toContain('await service.cancel?.()')
    expect(HOST).toContain('cancelSignIn?: (attemptId: string) => Promise<unknown>')
  })
})
