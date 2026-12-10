/**
 * 来源的出站 HTTP 通道。
 *
 * 首选直连 `fetch`；直连失败（本机网络策略、DNS、代理等）时退回 DSH 的
 * `ctx.web.fetch`——`web_fetch` 走的是宿主自己的抓取服务，和插件进程里的
 * 直连不是同一条通道，因此它能访问外网时，市场来源也应当能用。
 *
 * 两条通道都失败时，把两条通道的失败原因一起抛出，界面据此显示
 * 「来源不可用」而不是伪装成「没有匹配的资源」。
 */

/** DSH `ctx.web.fetch` 的最小结构面。 */
export interface WebFetchFace {
  fetch(request: { url: string }, signal?: AbortSignal): Promise<{
    url: string
    statusCode: number
    body: { kind: 'html' | 'text'; content: string }
    truncated: boolean
  }>
}

/** 通道执行结果。 */
export interface ChannelResponse {
  status: number
  text: string
  /** 实际使用的通道，便于诊断与界面提示。 */
  channel: 'direct' | 'dsh-web'
}

let webFace: WebFetchFace | undefined

/** 由宿主入口在 `ctx.inject(['web'])` 时注入。 */
export function attachWebFetch(face: WebFetchFace | undefined): void {
  webFace = face
}

function timeoutSignal(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout])
}

async function directFetch(url: string, init: { headers?: Record<string, string>; signal?: AbortSignal }, timeoutMs: number): Promise<ChannelResponse> {
  const response = await fetch(url, { ...init, signal: timeoutSignal(init.signal, timeoutMs) })
  return { status: response.status, text: await response.text(), channel: 'direct' }
}

async function dshWebFetch(url: string, signal: AbortSignal | undefined, timeoutMs: number): Promise<ChannelResponse> {
  const face = webFace
  if (face === undefined) throw new Error('DSH 抓取服务不可用')
  const result = await face.fetch({ url }, timeoutSignal(signal, timeoutMs))
  return { status: result.statusCode, text: result.body.content, channel: 'dsh-web' }
}

/**
 * 取回一个 JSON/文本响应。
 *
 * @param url - 目标地址。
 * @param init - 请求头与取消信号。
 * @param timeoutMs - 单次通道超时。
 */
export async function httpGet(
  url: string,
  init: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  timeoutMs = 15_000,
): Promise<ChannelResponse> {
  const failures: string[] = []
  try {
    return await directFetch(url, init, timeoutMs)
  } catch (error) {
    failures.push(`直连：${describe(error)}`)
  }
  try {
    return await dshWebFetch(url, init.signal, timeoutMs)
  } catch (error) {
    failures.push(`DSH 抓取：${describe(error)}`)
  }
  throw new Error(`来源请求失败（${failures.join('；')}）`)
}

/** 二进制下载（仅直连）：连接器在线包不支持 DSH 抓取服务的文本通道。 */
export async function httpGetBuffer(
  url: string,
  init: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  timeoutMs = 90_000,
): Promise<Buffer> {
  const response = await fetch(url, { ...init, signal: timeoutSignal(init.signal, timeoutMs) })
  if (!response.ok) throw new Error(`下载失败 HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const cause = (error as { cause?: { code?: string; message?: string } }).cause
  const detail = cause?.code ?? cause?.message
  return detail === undefined ? error.message : `${error.message} / ${detail}`
}
