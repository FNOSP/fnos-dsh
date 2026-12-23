/**
 * 出向反向代理配置的落盘：在 `$DSH_HOME/.env` 写入/读取/移除托管块（FNOS-077）。
 *
 * 为什么写 `$DSH_HOME/.env` 而不是自己重启子进程或另建配置：
 *
 * - 上游 `loadLayeredEnv('dsh')` 在启动时读取 `$DSH_HOME/.env`，且只有 home 层
 *   允许设置 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY`（项目 `.env`
 *   禁止）；写入这里不需要改上游。
 * - `@deepseek-ai/dsh-http-proxy` 据此安装全局 dispatcher，模型请求、web 搜索、
 *   HTTP MCP 等 `fetch` 与插件安装子进程（经环境传播）都会走该代理。
 * - 保存后要重启 DSH Web 才会被新进程重新读取。
 *
 * 托管块由固定起止注释行包裹，只管理其中的三个小写变量：
 * `http_proxy`、`https_proxy`、`no_proxy`（非空时）。用户 `.env` 里的其它行
 * （API key、`DEEPSEEK_BASE_URL`、注释等）逐行原样保留。代理解析与上游
 * `util.parseEnv` 同口径（`import { parseEnv } from 'node:util'`），串行写入并
 * 原子替换，权限 `0600`。
 *
 * @module dsh-fnos/host/outbound-proxy-env
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import {
  FNOS_OUTBOUND_PROXY_BLOCK_END,
  FNOS_OUTBOUND_PROXY_BLOCK_START,
  noProxyListFromText,
  type OutboundProxyConfig,
} from '../contracts/outbound-proxy-contract.ts'

/** 托管块里的变量名（小写，上游优先读小写）。 */
const MANAGED_KEYS = ['http_proxy', 'https_proxy', 'no_proxy'] as const

export interface OutboundProxyEnvReadResult {
  readonly ok: boolean
  readonly config: OutboundProxyConfig
  /** 读取失败原因代码（仅用于诊断，不含文件内容或代理 URL）。 */
  readonly reason?: 'read-failed'
}

/**
 * 解析 DSH Home：与上游 `resolveDshHome` 同口径——`DSH_HOME` 优先（去空白，
 * 支持 `~` 前缀），缺省 `~/.dsh`。
 * @param env - 进程环境。
 * @returns 绝对路径。
 */
export function resolveOutboundDshHome(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.DSH_HOME?.trim() ?? ''
  const home = raw === ''
    ? join(homedir(), '.dsh')
    : raw === '~' ? homedir() : raw.startsWith('~/') || raw.startsWith('~\\') ? join(homedir(), raw.slice(2)) : raw
  return resolve(home)
}

/** DSH Home 的 `.env` 文件路径。 */
export function outboundProxyEnvFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveOutboundDshHome(env), '.env')
}

/**
 * 把托管块的键值序列化为 `.env` 行。
 *
 * 校验已拒绝空白、`#`、引号、反斜杠与控制字符，因此值可以直接放进双引号里：
 * Node `parseEnv` 对双引号内的普通字符逐字保留，正好保证原样往返。
 */
function quoteEnvValue(value: string): string {
  return `"${value}"`
}

/** 序列化托管块（含起止标记与结尾换行）。代理地址为空返回空串。 */
export function serializeOutboundProxyBlock(config: OutboundProxyConfig): string {
  const proxyUrl = config.proxyUrl.trim()
  if (proxyUrl === '') return ''
  const lines = [
    FNOS_OUTBOUND_PROXY_BLOCK_START,
    `http_proxy=${quoteEnvValue(proxyUrl)}`,
    `https_proxy=${quoteEnvValue(proxyUrl)}`,
  ]
  if (config.noProxy.length > 0) {
    // 绕过条目经校验只含安全字符（无引号/反斜杠/空白），可直接逗号连接。
    lines.push(`no_proxy="${config.noProxy.join(',')}"`)
  }
  lines.push(FNOS_OUTBOUND_PROXY_BLOCK_END)
  return `${lines.join('\n')}\n`
}

/**
 * 从现有 `.env` 文本中剥离托管块（支持多个残留块与无结束标记的残块），
 * 其它行原样保留（含原有换行风格）。
 * @param content - 原文件内容。
 * @returns 去除托管块后的文本与是否发现托管块。
 */
export function stripOutboundProxyBlocks(content: string): { readonly content: string, readonly found: boolean } {
  if (content === '') return { content: '', found: false }
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const lines = content.split(/\r?\n/u)
  // split 后末尾若有换行会产生一个空串元素；重建时单独处理。
  let trailingNewline = false
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    trailingNewline = true
    lines.pop()
  }
  const kept: string[] = []
  let found = false
  let inBlock = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (!inBlock && trimmed === FNOS_OUTBOUND_PROXY_BLOCK_START) {
      inBlock = true
      found = true
      continue
    }
    if (inBlock) {
      if (trimmed === FNOS_OUTBOUND_PROXY_BLOCK_END) inBlock = false
      continue
    }
    kept.push(line)
  }
  let result = kept.join(newline)
  // 原文件以换行结尾时才补回结尾换行；没有托管块时结果与原文本逐字节一致。
  if (result !== '' && trailingNewline) result += newline
  return { content: result, found }
}

/**
 * 合并：移除旧托管块后追加新托管块；不改动其它内容。
 * @param content - 原 `.env` 文本（可为空串）。
 * @param config - 新配置；代理地址为空表示只移除托管块。
 * @returns 新文本。
 */
export function mergeOutboundProxyEnv(content: string, config: OutboundProxyConfig): string {
  const stripped = stripOutboundProxyBlocks(content)
  const block = serializeOutboundProxyBlock(config)
  if (block === '') return stripped.content
  const base = stripped.content
  if (base === '') return block
  const newline = base.includes('\r\n') ? '\r\n' : '\n'
  const separator = base.endsWith('\n') || base.endsWith('\r\n') ? '' : newline
  return `${base}${separator}${block.replace(/\n/gu, newline)}`
}

/**
 * 读取当前托管配置。文件不存在视为未配置；读失败返回 `ok: false`。
 * @param file - `.env` 路径。
 */
export async function readOutboundProxyConfig(file: string): Promise<OutboundProxyEnvReadResult> {
  let content: string
  try {
    content = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      return { ok: true, config: { proxyUrl: '', noProxy: [] } }
    }
    return { ok: false, config: { proxyUrl: '', noProxy: [] }, reason: 'read-failed' }
  }
  return { ok: true, config: parseOutboundProxyBlock(content) }
}

/**
 * 从 `.env` 文本里解析托管块。只读起止标记之间的行，不解析用户其它行。
 * @param content - `.env` 文本。
 */
export function parseOutboundProxyBlock(content: string): OutboundProxyConfig {
  const lines = content.split(/\r?\n/u)
  const start = lines.findIndex(line => line.trim() === FNOS_OUTBOUND_PROXY_BLOCK_START)
  if (start === -1) return { proxyUrl: '', noProxy: [] }
  const end = lines.findIndex((line, index) => index > start && line.trim() === FNOS_OUTBOUND_PROXY_BLOCK_END)
  // 未闭合的残块不视为已生效配置（下次保存会把它清掉）。
  if (end === -1) return { proxyUrl: '', noProxy: [] }
  const blockLines = lines.slice(start + 1, end)
    .filter(line => MANAGED_KEYS.includes(line.split('=', 1)[0]?.trim() as typeof MANAGED_KEYS[number]))
  if (blockLines.length === 0) return { proxyUrl: '', noProxy: [] }
  let parsed: Record<string, string>
  try {
    parsed = parseEnv(blockLines.join('\n')) as Record<string, string>
  } catch {
    return { proxyUrl: '', noProxy: [] }
  }
  const proxyUrl = (parsed.https_proxy ?? parsed.http_proxy ?? '').trim()
  const noProxy = noProxyListFromText(parsed.no_proxy ?? '')
  return { proxyUrl, noProxy }
}

function effectiveEnvValue(env: NodeJS.ProcessEnv, lower: string, upper: string): { readonly value: string, readonly name: string } | undefined {
  for (const name of [lower, upper]) {
    const value = env[name]?.trim()
    if (value !== undefined && value !== '') return { value, name }
  }
  return undefined
}

/**
 * 上游会把 `no_proxy` 与 `NO_PROXY` 同时写成同一个值（`applyPolicyEnv`），且
 * `.env` 里只保存小写 `no_proxy`。比较「是否已采用」时看小写优先的生效值即可；
 * 但判断「是否有继承环境覆盖」时，两套大小写只要任一值与保存值不同都应列出，
 * 让用户能看到是哪一个变量名。因此这里单独收集 `no_proxy`/`NO_PROXY`。
 */
function effectiveNoProxyNames(env: NodeJS.ProcessEnv): string[] {
  const names: string[] = []
  for (const name of ['no_proxy', 'NO_PROXY']) {
    const value = env[name]?.trim()
    if (value !== undefined && value !== '') names.push(name)
  }
  return names
}

/**
 * 上游 `dsh-http-proxy` 启动时会把这组回环条目并入 `no_proxy` 再写回进程环境
 * （`LOOPBACK_NO_PROXY`），并保留用户原有条目与顺序。它们只表示本机回环直连，
 * 比较保存值与环境值时必须先剔除，否则重启后会被误判为「配置未生效」或
 * 「继承环境覆盖」。
 */
const UPSTREAM_LOOPBACK_NO_PROXY = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** 归一化绕过列表：去空、转小写、丢弃上游自动并入的回环条目、按集合比较。 */
function normalizedBypassList(value: string | undefined): string[] {
  if (value === undefined) return []
  const entries = noProxyListFromText(value)
    .map(entry => entry.toLowerCase())
    .filter(entry => !UPSTREAM_LOOPBACK_NO_PROXY.has(entry))
  return [...new Set(entries)].sort()
}

/** 比较两份绕过列表：忽略上游自动并入的回环条目、大小写与顺序差异。 */
function sameBypassList(left: string | undefined, right: string | undefined): boolean {
  const a = normalizedBypassList(left)
  const b = normalizedBypassList(right)
  return a.length === b.length && a.every((entry, index) => entry === b[index])
}

/**
 * 找出当前进程环境与托管配置不同的代理变量名（不回传值）。
 *
 * 重启后 DSH 会把 `.env` 的值 materialize 进 `process.env`，此时同名变量与托管
 * 配置相等，不算覆盖；若存在不同的继承值（或托管配置为空但环境里有代理、或
 * `ALL_PROXY` 这类不由我们管理的变量），列出来供界面提示「继承环境优先」。
 * @param env - 当前 DSH Web 进程环境。
 * @param config - 托管配置。
 * @returns 冲突变量名列表（保持大小写原样）。
 */
export function overriddenOutboundProxyEnv(env: NodeJS.ProcessEnv, config: OutboundProxyConfig): string[] {
  const overridden: string[] = []
  const desired = config.proxyUrl.trim()
  const http = effectiveEnvValue(env, 'http_proxy', 'HTTP_PROXY')
  if (http !== undefined && http.value !== desired) overridden.push(http.name)
  const https = effectiveEnvValue(env, 'https_proxy', 'HTTPS_PROXY')
  if (https !== undefined && https.value !== desired) overridden.push(https.name)
  const all = effectiveEnvValue(env, 'all_proxy', 'ALL_PROXY')
  // `ALL_PROXY` 不是我们管理的键：托管配置为空时它会作为两种协议的兜底把流量
  // 带走；托管配置非空时 `http_proxy`/`https_proxy` 优先于它，无需警告。
  if (all !== undefined && desired === '') overridden.push(all.name)
  for (const name of effectiveNoProxyNames(env)) {
    if (!sameBypassList(env[name], config.noProxy.join(','))) overridden.push(name)
  }
  return [...new Set(overridden)]
}

/** 写入队列：同一文件的并发保存串行化，避免共用临时文件互相踩踏。 */
const writeQueues = new Map<string, Promise<void>>()
let temporaryCounter = 0

/**
 * 原子写入 `.env`：保留其它行，只替换托管块；临时文件 + rename，权限 `0600`。
 * @param file - `.env` 路径。
 * @param config - 要保存的配置；`proxyUrl` 为空表示只移除托管块。
 */
export async function writeOutboundProxyConfig(file: string, config: OutboundProxyConfig): Promise<void> {
  const previous = writeQueues.get(file) ?? Promise.resolve()
  const queued = previous.catch(() => undefined).then(async () => {
    let existing = ''
    let existed = true
    try {
      existing = await readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw error
      existed = false
    }
    const next = mergeOutboundProxyEnv(existing, config)
    // 文件本来就不存在且清除后仍为空：不为了「清除」创建一份空 `.env`。
    if (!existed && next === '') return
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    temporaryCounter += 1
    const temporary = `${file}.${process.pid}.${temporaryCounter}.tmp`
    try {
      await writeFile(temporary, next, { mode: 0o600 })
      await rename(temporary, file)
    } catch (error) {
      await unlink(temporary).catch(() => undefined)
      throw error
    }
  })
  writeQueues.set(file, queued)
  try {
    await queued
  } finally {
    if (writeQueues.get(file) === queued) writeQueues.delete(file)
  }
}

/**
 * 已保存在 `.env` 的代理配置是否尚未被当前进程环境采用（需要重启 DSH Web）。
 *
 * 判断只比较当前进程环境里实际生效的变量：托管配置为空时无需重启（返回
 * false）；否则 `http_proxy` 与 `https_proxy` 都应等于代理地址，`no_proxy`
 * 条目集合也与保存值一致。继承环境优先造成的差异同样会让此值为 true，界面
 * 同时依据 `overridden` 区分原因。
 * @param env - 当前 DSH Web 进程环境。
 * @param config - 托管配置。
 */
export function outboundProxyPendingRestart(env: NodeJS.ProcessEnv, config: OutboundProxyConfig): boolean {
  const desired = config.proxyUrl.trim()
  if (desired === '') return false
  const http = effectiveEnvValue(env, 'http_proxy', 'HTTP_PROXY')
  const https = effectiveEnvValue(env, 'https_proxy', 'HTTPS_PROXY')
  if (http?.value !== desired || https?.value !== desired) return true
  const no = effectiveEnvValue(env, 'no_proxy', 'NO_PROXY')
  return !sameBypassList(no?.value, config.noProxy.join(','))
}
