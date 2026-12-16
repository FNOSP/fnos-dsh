import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createHash } from 'node:crypto'
import type { WebProcessController } from './web-process.js'
import { formatHostPort } from '../config/dsh-web-config.ts'

/** DSH 浏览器会话 Cookie 的名字前缀；名字其余部分由上游权威派生。 */
export const DSH_SESSION_COOKIE_PREFIX = 'dsh-auth-'

/** 换取会话的默认超时；上游挂起时不让首个请求无限等待。 */
const DEFAULT_EXCHANGE_TIMEOUT_MS = 10_000

/** 当前生效的上游地址（DSH Web 的监听地址与端口）。 */
export interface UpstreamTarget {
  host: string
  port: number
  /** 为真时经 HTTPS 连接上游（FNOS-070 TLS 监听，自签证书不做 CA 校验）。 */
  tls?: boolean
}

/**
 * DSH 浏览器会话 Cookie 名：`dsh-auth-` + base64url(sha256(audience))。
 *
 * `audience` 是网关转发请求时携带的 Host 头（`host:port`，IPv6 带方括号），
 * 与上游 DSH 的 `requestAudience` 口径一致；TLS 监听时上游把 audience 记为
 * `https://host:port`（协议参与会话指纹，FNOS-070），因此这里同样带 scheme。
 * 导出供测试按同一规则构造请求。
 */
export function browserSessionCookieName(upstreamHost: string, upstreamPort: number, tls = false): string {
  const authority = formatHostPort(upstreamHost, upstreamPort)
  return `dsh-auth-${createHash('sha256').update(tls ? `https://${authority}` : authority).digest('base64url')}`
}

export interface UpstreamSessionOptions {
  /** 构造时的上游地址；提供 `getUpstream` 时以其为准。 */
  upstreamHost?: string
  upstreamPort?: number
  /** 动态上游（FNOS-069）：每次读取当前生效的 DSH Web 地址。 */
  getUpstream?: () => UpstreamTarget
  /** 静态 Cookie 名；仅在没有 `getUpstream` 时使用，默认按当前上游派生。 */
  cookieName?: string
  webProcess?: Pick<WebProcessController, 'getLaunchToken'> & Partial<Pick<WebProcessController, 'waitForLaunchToken'>>
  /** 换取会话的请求超时，默认 10 秒。 */
  exchangeTimeoutMs?: number
}

/**
 * 网关持有的 DSH 浏览器会话（FNOS-030）。
 *
 * DSH 的会话 Cookie 带 `SameSite=Strict`，与 NAS 不同站的 App 套壳里浏览器不保存它；
 * 因此由网关用启动 Token 换取一次，存在内存里，替每个上游请求附带。
 * 只存内存、不落盘；DSH 的签名密钥持久保存，网关重启后重新换取即可。
 *
 * FNOS-069：Cookie 与 `Host: authority` 绑定。上游地址切换或 DSH Web 重启后调用
 * `reset()` 丢弃旧会话，下一次请求按新权威重新换取。
 */
export class UpstreamSession {
  private cookie: string | undefined
  private cookieAuthority: string | undefined
  private minting: { authority: string, generation: number, promise: Promise<string | undefined> } | undefined
  private generation = 0

  constructor(private readonly options: UpstreamSessionOptions) {
    if (options.getUpstream === undefined && (options.upstreamHost === undefined || options.upstreamPort === undefined)) {
      throw new Error('UpstreamSession requires an upstream target')
    }
  }

  private target(): UpstreamTarget {
    if (this.options.getUpstream !== undefined) return this.options.getUpstream()
    return { host: this.options.upstreamHost ?? '127.0.0.1', port: this.options.upstreamPort ?? 3080 }
  }

  private authorityOf(target: UpstreamTarget): string {
    const authority = formatHostPort(target.host, target.port)
    return target.tls === true ? `https://${authority}` : authority
  }

  private cookieNameOf(target: UpstreamTarget): string {
    return this.options.getUpstream === undefined && this.options.cookieName !== undefined
      ? this.options.cookieName
      : browserSessionCookieName(target.host, target.port, target.tls === true)
  }

  /** 当前持有的会话（`名=值`），尚未换取或与当前上游不匹配时为 undefined。 */
  current(): string | undefined {
    const authority = this.authorityOf(this.target())
    return this.cookieAuthority === authority ? this.cookie : undefined
  }

  /** 返回可用会话；没有时换取一次，并发调用共享同一次换取。Token 未就绪或换取失败时为 undefined。 */
  async ensure(): Promise<string | undefined> {
    const target = this.target()
    const authority = this.authorityOf(target)
    if (this.cookie !== undefined && this.cookieAuthority === authority) return this.cookie
    if (this.minting !== undefined && this.minting.authority === authority) return await this.minting.promise
    const generation = this.generation
    const promise = this.mint(target, authority, generation).finally(() => {
      if (this.minting?.promise === promise) this.minting = undefined
    })
    this.minting = { authority, generation, promise }
    return await promise
  }

  /** DSH 拒绝了 `stale` 时丢弃它；已被并发换取替换的新会话不受影响。 */
  invalidate(stale: string | undefined): void {
    if (stale !== undefined && this.cookie === stale) {
      this.cookie = undefined
      this.cookieAuthority = undefined
    }
  }

  /** 上游地址切换或 DSH Web 重启后调用：丢弃旧会话与进行中的换取，下次重新换取。 */
  reset(): void {
    this.generation += 1
    this.cookie = undefined
    this.cookieAuthority = undefined
    this.minting = undefined
  }

  private async mint(target: UpstreamTarget, authority: string, generation: number): Promise<string | undefined> {
    const webProcess = this.options.webProcess
    if (webProcess === undefined) return undefined
    const token = webProcess.getLaunchToken() ?? await webProcess.waitForLaunchToken?.()
    if (token === undefined || token === '') return undefined
    const cookie = await this.exchange(token, target).catch(() => undefined)
    if (cookie === undefined || generation !== this.generation) return undefined
    this.cookie = cookie
    this.cookieAuthority = authority
    return cookie
  }

  /** 以 `GET /?token=` 向 DSH 换取会话；Host 必须是当前上游权威，Cookie 绑定它。 */
  private exchange(token: string, target: UpstreamTarget): Promise<string | undefined> {
    const cookieName = this.cookieNameOf(target)
    const timeoutMs = this.options.exchangeTimeoutMs ?? DEFAULT_EXCHANGE_TIMEOUT_MS
    return new Promise((resolve, reject) => {
      const request = (target.tls === true ? httpsRequest : httpRequest)({
        host: target.host,
        port: target.port,
        method: 'GET',
        path: `/?token=${encodeURIComponent(token)}`,
        // Host 头始终是裸权威 `host:port`；上游用监听协议（http/https）自行计算会话 audience。
        headers: { host: formatHostPort(target.host, target.port) },
        ...(target.tls === true ? { rejectUnauthorized: false } : {}),
      }, response => {
        response.resume()
        const setCookie = response.headers['set-cookie'] ?? []
        const pair = setCookie.map(value => value.split(';', 1)[0]?.trim() ?? '').find(value => value.startsWith(`${cookieName}=`))
        resolve(pair)
      })
      // 上游挂起时按时放弃：换取失败不缓存，后续请求可重试。
      request.setTimeout(timeoutMs, () => request.destroy(new Error('upstream session exchange timed out')))
      request.on('error', reject)
      request.end()
    })
  }
}

/** 浏览器 Cookie 去掉所有 `dsh-auth-*` 项；其它 Cookie 原样保留。 */
export function withoutSessionCookies(browserCookie: string | string[] | undefined): string {
  return (Array.isArray(browserCookie) ? browserCookie.join('; ') : browserCookie ?? '')
    .split(';')
    .map(pair => pair.trim())
    .filter(pair => pair !== '' && !pair.startsWith(DSH_SESSION_COOKIE_PREFIX))
    .join('; ')
}

/** 浏览器 Cookie 去掉所有 `dsh-auth-*` 项后附上网关会话。 */
export function withSessionCookie(browserCookie: string | string[] | undefined, session: string): string {
  return [withoutSessionCookies(browserCookie), session].filter(part => part !== '').join('; ')
}

/** 浏览器 Cookie 中出现的 `dsh-auth-*` 名字（旧版本网关留下的）。 */
export function browserSessionCookieNames(browserCookie: string | string[] | undefined): string[] {
  const names = (Array.isArray(browserCookie) ? browserCookie.join('; ') : browserCookie ?? '')
    .split(';')
    .map(pair => pair.trim().split('=', 1)[0] ?? '')
    .filter(name => name.startsWith(DSH_SESSION_COOKIE_PREFIX))
  return [...new Set(names)]
}
