/**
 * DSH Web 运行参数（监听地址、监听端口、可信访问地址、对外访问地址、TLS）的统一配置模型（FNOS-069/070）。
 *
 * 优先级：菜单配置（`dsh-web.json`）> 全局环境变量（安装/升级探测写入
 * `dsh-web.env`）> 内置默认。纯函数，不读写文件，便于网关、安装助手与插件共用
 * 同一套解析和校验口径。
 */
import { isIP } from 'node:net'
import { formatTrustedHostIssues, validateTrustedHosts } from '../install-callback-helper/trusted-hosts.ts'
import { validateTlsMaterial } from './dsh-web-tls.ts'

export const DEFAULT_DSH_WEB_HOST = '127.0.0.1'
export const DEFAULT_DSH_WEB_PORT = 3080

/** 安装/升级写入的全局环境变量文件名（位于应用运行数据目录）。 */
export const DSH_WEB_ENV_FILENAME = 'dsh-web.env'
/** 菜单保存的配置文件名（位于应用运行数据目录的 gateway 子目录）。 */
export const DSH_WEB_CONFIG_FILENAME = 'gateway/dsh-web.json'

/** 由安装/升级探测写入的四个环境变量键。 */
export const DSH_WEB_ENV_KEYS = [
  'DSH_INTRANET_IPS',
  'DSH_WEB_HOST',
  'DSH_UPSTREAM_PORT',
  'DSH_TRUSTED_HOSTS',
] as const

/**
 * 探测写入代际标记（`dsh-web.env` 内的第五个键，不导出为运行时环境变量）。
 *
 * 值为 `1` 表示这些默认值是 FNOS-069 探测写入的合法配置。旧版 10.1.0 之前
 * 可能把旧向导的端口/可信地址迁入而缺少该标记，升级时据此丢弃并重新探测；
 * 带标记的文件在安装/升级时保留用户已配置的合法值，只补齐缺失/非法键与新网段。
 */
export const DSH_WEB_DEFAULTS_REVISION_KEY = 'DSH_WEB_DEFAULTS_REVISION'
export const DSH_WEB_DEFAULTS_REVISION = '1'

/** 明显属于容器/虚拟交换机的接口前缀（FNOS-072：不再作为内网/可信访问地址候选）。 */
export const VIRTUAL_INTERFACE_PREFIXES = [
  'lo', 'docker', 'br-', 'veth', 'virbr', 'tun', 'tap', 'vnet', 'cni', 'flannel', 'kube',
  'podman', 'lxc', 'lxd', 'vmnet', 'vboxnet', 'zt', 'tailscale',
] as const

/** 判断网卡名是否属于容器/虚拟接口。 */
export function isVirtualInterfaceName(name: string): boolean {
  const lower = name.toLowerCase()
  return VIRTUAL_INTERFACE_PREFIXES.some(prefix => lower === prefix || lower.startsWith(prefix))
}

/**
 * Docker 等容器默认网桥网关地址特征（用于清理旧配置里已不在本机网卡上的遗留地址）。
 *
 * 仅匹配 Docker/Compose 常见网桥网关形态：`172.17.0.1`（docker0 默认）以及
 * `172.18–31.x.1`（用户自定义网桥常取的网段网关）。不匹配普通主机地址（如
 * 172.18.5.20、172.20.0.25），避免误删用户真实使用的 172.16–31 私网段地址。
 */
export function isDockerBridgeGateway(address: string): boolean {
  const octets = address.split('.')
  if (octets.length !== 4) return false
  if (octets.some(part => !/^\d{1,3}$/u.test(part) || Number(part) > 255)) return false
  const [a, b, c, d] = octets.map(part => Number(part))
  if (a !== 172 || b === undefined || c === undefined || d === undefined) return false
  if (b === 17 && c === 0 && d === 1) return true
  if (b >= 18 && b <= 31 && c <= 1 && d === 1) return true
  return false
}

/** 主机部分：去掉 IPv6 方括号，主机名保持原样。 */
function hostPartOfTrustedEntry(entry: string): string {
  const trimmed = entry.trim()
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']')
    if (close > 0) return trimmed.slice(1, close)
  }
  const colon = trimmed.indexOf(':')
  return colon > 0 ? trimmed.slice(0, colon) : trimmed
}

/**
 * 从可信访问地址列表中剔除 Docker/容器虚拟网卡地址（FNOS-072）。
 *
 * - 已知的虚拟网卡地址集合（当前接口探测结果，或旧配置里按接口名推断归类的）
 *   优先匹配；另外命中 `isDockerBridgeGateway` 的遗留网关地址也会被清除。
 * - 保留主机名、`localhost`、带端口写法的主机部分不匹配者、方括号 IPv6 与
 *   普通物理网卡地址（含 172.16–31 私网段）。
 */
export function filterVirtualTrustedEntries(entries: readonly string[], virtualAddresses?: ReadonlySet<string>): { kept: string[], removed: string[] } {
  const kept: string[] = []
  const removed: string[] = []
  for (const entry of entries) {
    const host = hostPartOfTrustedEntry(entry)
    const isVirtual = (virtualAddresses?.has(host) === true) || isDockerBridgeGateway(host)
    if (isVirtual) removed.push(entry)
    else kept.push(entry)
  }
  return { kept, removed }
}

/** 把逗号分隔的可信地址文本过滤为保留列表（去重、保持顺序）。 */
export function filterTrustedHostsText(raw: string, virtualAddresses?: ReadonlySet<string>): { text: string, removed: string[] } {
  const { kept, removed } = filterVirtualTrustedEntries(splitList(raw), virtualAddresses)
  const unique: string[] = []
  for (const entry of kept) if (!unique.includes(entry)) unique.push(entry)
  return { text: unique.join(','), removed }
}

function splitList(raw: string): string[] {
  return raw.split(',').map(item => item.trim()).filter(Boolean)
}

export type DshWebEnvKey = (typeof DSH_WEB_ENV_KEYS)[number]
export type DshWebEnvValues = Partial<Record<DshWebEnvKey | typeof DSH_WEB_DEFAULTS_REVISION_KEY, string>>
export type DshWebConfigSource = 'config' | 'env' | 'default'

/** 用户上次保存的 TLS 证书来源：从电脑上传，或从 NAS 授权目录选择。 */
export type DshWebTlsSource = 'upload' | 'nas'

export interface DshWebConfigDocument {
  version: 1
  webHost?: string
  webPort?: number
  trustedHosts?: string
  /** 用户在新界面显式保存过完整可信列表：解析时不再自动补入探测到的网段。 */
  trustedHostsExplicit?: boolean
  /** 对外公布的访问地址（`--public-url`），只影响公布的链接，不增加信任。 */
  publicUrl?: string
  /** 是否启用托管证书的 HTTPS 监听（`--tls-cert` / `--tls-key`）。 */
  tls?: boolean
  /** 上次保存的 TLS 证书来源；仅在 `tls: true` 时有效，旧配置缺省按上传处理。 */
  tlsSource?: DshWebTlsSource
}

export interface DshWebRuntimeDefaults {
  host: string
  port: number
  trustedHosts: string
  publicUrl: string
  tls: boolean
}

export interface ResolvedDshWebConfig {
  host: string
  port: number
  trustedHosts: string
  trustedHostList: string[]
  publicUrl: string
  /** 是否请求了 TLS；仅当 `tlsMaterialReady` 为真时启动参数才带证书。 */
  tls: boolean
  /** 托管证书与私钥是否存在且非空。 */
  tlsMaterialReady: boolean
  sources: {
    host: DshWebConfigSource
    port: DshWebConfigSource
    trustedHosts: DshWebConfigSource
    publicUrl: DshWebConfigSource
    tls: DshWebConfigSource
  }
  /** 未保存菜单配置时的生效值（环境变量或内置默认），供界面展示「恢复默认」后的结果。 */
  defaults: DshWebRuntimeDefaults
  config: DshWebConfigDocument
  env: DshWebEnvValues
  warnings: string[]
}

export type DshWebConfigFieldName = 'webHost' | 'webPort' | 'trustedHosts' | 'publicUrl' | 'tls'

export interface DshWebConfigFieldError {
  field: DshWebConfigFieldName
  code:
    | 'invalid-host'
    | 'host-not-local'
    | 'invalid-port'
    | 'invalid-trusted-hosts'
    | 'invalid-public-url'
    | 'invalid-tls-material'
    | 'invalid-tls-source'
    | 'tls-material-required'
    | 'tls-pair-required'
  message: string
  detail?: string
}

export interface DshWebConfigInputResult {
  ok: boolean
  document?: DshWebConfigDocument
  errors: DshWebConfigFieldError[]
  /** 本次提交携带且通过配对校验的证书/私钥（仅启用 TLS 时生效）。 */
  tlsMaterial?: { certPem: string; keyPem: string }
}

export interface ResolveDshWebConfigOptions {
  config?: DshWebConfigDocument | undefined
  envFile?: DshWebEnvValues | undefined
  processEnv?: NodeJS.ProcessEnv | undefined
  /** 可选的「本机网卡地址」校验；传入时配置/environment 中不在集合内的地址会被忽略。 */
  availableHosts?: ReadonlySet<string> | undefined
  /** 托管 TLS 材料是否就绪（由文件层检查后传入）。 */
  tlsMaterialReady?: boolean | undefined
  /** 当前虚拟网卡（Docker 等）地址集合；提供时会在解析阶段一并剔除（FNOS-072）。 */
  virtualAddresses?: ReadonlySet<string> | undefined
}

/** 判断一个字符串是否是可用于监听的具体 IP 地址（拒绝通配地址与主机名）。 */
export function isValidWebHost(host: string): boolean {
  if (typeof host !== 'string' || host.length === 0 || /\s/u.test(host)) return false
  const family = isIP(host)
  if (family !== 4 && family !== 6) return false
  return host !== '0.0.0.0' && host !== '::'
}

/** 解析端口输入：整数或十进制数字字符串，范围 1-65535，拒绝前导零。 */
export function parseDshWebPort(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : undefined
  }
  if (typeof value !== 'string' || !/^[1-9]\d{0,4}$/u.test(value)) return undefined
  const port = Number.parseInt(value, 10)
  return port <= 65535 ? port : undefined
}

/** 把主机地址格式化为 URL 主机部分（IPv6 加方括号）。 */
export function formatUrlHost(host: string): string {
  if (host.startsWith('[') && host.endsWith(']')) return host
  return isIP(host) === 6 ? `[${host}]` : host
}

/** `host:port` 形式，IPv6 自动加方括号，用于 URL、Host 头与健康检查。 */
export function formatHostPort(host: string, port: number): string {
  return `${formatUrlHost(host)}:${String(port)}`
}

/** 把单个 IP 地址转成可信访问地址条目（IPv6 必须加方括号）。 */
export function formatTrustedAuthority(address: string): string {
  return isIP(address) === 6 ? `[${address}]` : address
}

/**
 * 校验并规范化对外访问地址（`--public-url`），规则与上游 `dsh-web-app/src/public-url.ts` 一致：
 * - 不能含 ASCII 空白或控制字符；
 * - 必须是绝对 http(s) URL；
 * - 不能带 `?query` 或 `#fragment`、不能带凭据；
 * - 路径自动补尾 `/`；只影响公布链接，不授予信任。
 */
export function parseDshWebPublicUrl(value: string): { ok: true, value: string } | { ok: false, message: string } {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x20 || code === 0x7F) return { ok: false, message: '对外访问地址不能包含空格或控制字符' }
  }
  if (!/^https?:\/\//iu.test(value)) return { ok: false, message: '对外访问地址必须以 http:// 或 https:// 开头' }
  if (value.includes('?') || value.includes('#')) return { ok: false, message: '对外访问地址不能包含查询串或片段（? 或 #）' }
  const colon = value.indexOf('://')
  const [authority = ''] = value.slice(colon + 3).split(/[/\\]/, 1)
  if (authority === '') return { ok: false, message: '对外访问地址缺少主机名' }
  if (authority.includes('@')) return { ok: false, message: '对外访问地址不能包含用户名或密码' }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return { ok: false, message: '对外访问地址不是合法的 http(s) URL' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:' || url.hostname === '') {
    return { ok: false, message: '对外访问地址不是合法的 http(s) URL' }
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return { ok: true, value: url.href }
}

/** 解析安装/升级写入的 `KEY=VALUE` 文本；只认四个约定键与代际标记，忽略空行与注释。 */
export function parseDshWebEnvText(text: string): DshWebEnvValues {
  const values: DshWebEnvValues = {}
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    const separator = line.indexOf('=')
    if (separator <= 0) continue
    const key = line.slice(0, separator).trim()
    const knownKeys: readonly string[] = [...DSH_WEB_ENV_KEYS, DSH_WEB_DEFAULTS_REVISION_KEY]
    if (!knownKeys.includes(key)) continue
    let value = line.slice(separator + 1).trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1)
    }
    if (value === '') continue
    values[key as keyof DshWebEnvValues] = value
  }
  return values
}

/** 序列化环境变量文件内容；只输出有值的键。 */
export function serializeDshWebEnvText(values: DshWebEnvValues): string {
  const lines = ['# Generated by fn-deepseek-harness (FNOS-069). Values are read as plain KEY=VALUE, never evaluated by a shell.']
  for (const key of DSH_WEB_ENV_KEYS) {
    const value = values[key]
    if (value === undefined || value.length === 0) continue
    if (/[\r\n]/u.test(value)) continue
    lines.push(`${key}=${value}`)
  }
  const revision = values[DSH_WEB_DEFAULTS_REVISION_KEY]
  if (revision !== undefined && revision !== '') lines.push(`${DSH_WEB_DEFAULTS_REVISION_KEY}=${revision}`)
  return `${lines.join('\n')}\n`
}

/** 从 `DSH_INTRANET_IPS` 里挑出第一个合法内网 IP。 */
export function firstIntranetAddress(env: DshWebEnvValues): string | undefined {
  for (const candidate of splitList(env.DSH_INTRANET_IPS ?? '')) {
    if (isValidWebHost(candidate) && !isDockerBridgeGateway(candidate)) return candidate
  }
  return undefined
}

/** `DSH_INTRANET_IPS` 中全部合法的内网 IP（保持探测顺序）。 */
export function intranetAddresses(env: DshWebEnvValues): string[] {
  const result: string[] = []
  for (const candidate of splitList(env.DSH_INTRANET_IPS ?? '')) {
    if (isValidWebHost(candidate) && !isDockerBridgeGateway(candidate) && !result.includes(candidate)) result.push(candidate)
  }
  return result
}

/** 把探测到的全部内网 IP 格式化为可信访问地址条目。 */
export function formatTrustedAuthorities(addresses: readonly string[]): string[] {
  const result: string[] = []
  for (const address of addresses) {
    const formatted = formatTrustedAuthority(address)
    if (!result.includes(formatted)) result.push(formatted)
  }
  return result
}

/**
 * 默认的可信访问地址：包含 `DSH_INTRANET_IPS` 中探测到的**全部**内网网段地址。
 * 没有内网 IP 列表时回退到单个内网监听地址或环境变量中的可信地址。
 */
export function defaultTrustedHosts(env: DshWebEnvValues): string {
  const intranet = intranetAddresses(env)
  if (intranet.length > 0) return formatTrustedAuthorities(intranet).join(',')
  const host = env.DSH_WEB_HOST
  if (host !== undefined && isValidWebHost(host) && host !== '127.0.0.1' && host !== '::1' && !isDockerBridgeGateway(host)) return formatTrustedAuthority(host)
  const configured = env.DSH_TRUSTED_HOSTS
  if (configured !== undefined && configured.trim() !== '' && validateTrustedHosts(configured).ok) {
    return filterTrustedHostsText(configured).text
  }
  return ''
}

/** 合并可信地址列表（保持既有顺序，把缺失的新网段追加入后，去重）。 */
export function mergeTrustedHosts(existing: string, additions: string): string {
  const result: string[] = []
  for (const entry of [...splitList(existing), ...splitList(additions)]) {
    if (!result.includes(entry)) result.push(entry)
  }
  return result.join(',')
}

function validDshWebEnv(values: DshWebEnvValues, availableHosts?: ReadonlySet<string>, virtualAddresses?: ReadonlySet<string>): { env: DshWebEnvValues, removedTrusted: string[], removedIntranet: string[] } {
  const result: DshWebEnvValues = {}
  const removedTrusted: string[] = []
  const removedIntranet: string[] = []
  const isVirtualAddress = (address: string): boolean => isDockerBridgeGateway(address) || virtualAddresses?.has(address) === true
  const host = values.DSH_WEB_HOST
  if (host !== undefined && isValidWebHost(host) && !isVirtualAddress(host) && (availableHosts === undefined || availableHosts.has(host))) {
    result.DSH_WEB_HOST = host
  }
  const port = parseDshWebPort(values.DSH_UPSTREAM_PORT)
  if (port !== undefined) result.DSH_UPSTREAM_PORT = String(port)
  const trusted = values.DSH_TRUSTED_HOSTS
  if (trusted !== undefined && trusted.length > 0 && validateTrustedHosts(trusted).ok) {
    const filtered = filterTrustedHostsText(trusted, virtualAddresses)
    removedTrusted.push(...filtered.removed)
    if (filtered.text !== '') result.DSH_TRUSTED_HOSTS = filtered.text
  }
  const intranet = values.DSH_INTRANET_IPS
  if (intranet !== undefined && intranet !== '') {
    const all = splitList(intranet).filter(address => {
      const valid = isValidWebHost(address) && (availableHosts === undefined || availableHosts.has(address))
      if (valid && isVirtualAddress(address)) { removedIntranet.push(address); return false }
      return valid
    })
    if (all.length > 0) result.DSH_INTRANET_IPS = all.join(',')
  }
  return { env: result, removedTrusted, removedIntranet }
}

/** 解析菜单配置文档（已经过 JSON.parse 的值）。非法字段被丢弃并给出告警。 */
export function parseDshWebConfigDocument(value: unknown): { document: DshWebConfigDocument; warnings: string[] } {
  const warnings: string[] = []
  const document: DshWebConfigDocument = { version: 1 }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    if (value !== undefined) warnings.push('dsh-web.json 不是对象，已忽略菜单配置')
    return { document, warnings }
  }
  const record = value as Record<string, unknown>
  if (record.version !== undefined && record.version !== 1) warnings.push(`dsh-web.json 版本 ${String(record.version)} 不受支持，已按可用字段读取`)
  if (typeof record.webHost === 'string' && record.webHost.length > 0) {
    if (isValidWebHost(record.webHost)) document.webHost = record.webHost
    else warnings.push(`菜单配置的监听地址不合法，已忽略：${record.webHost}`)
  }
  if (record.webPort !== undefined && record.webPort !== '') {
    const port = parseDshWebPort(record.webPort)
    if (port !== undefined) document.webPort = port
    else warnings.push(`菜单配置的监听端口不合法，已忽略：${String(record.webPort)}`)
  }
  if (typeof record.trustedHosts === 'string' && record.trustedHosts.length > 0) {
    if (validateTrustedHosts(record.trustedHosts).ok) {
      const filtered = filterTrustedHostsText(record.trustedHosts)
      if (filtered.removed.length > 0) warnings.push(`菜单配置的可信访问地址已忽略 Docker/虚拟网卡地址：${filtered.removed.join(', ')}`)
      if (filtered.text !== '') {
        document.trustedHosts = filtered.text
        if (record.trustedHostsExplicit === true) document.trustedHostsExplicit = true
      }
    } else warnings.push(`菜单配置的可信访问地址不合法，已忽略：${record.trustedHosts}`)
  }
  if (typeof record.publicUrl === 'string' && record.publicUrl.length > 0) {
    const parsed = parseDshWebPublicUrl(record.publicUrl)
    if (parsed.ok) document.publicUrl = parsed.value
    else warnings.push(`菜单配置的对外访问地址不合法，已忽略：${parsed.message}`)
  }
  if (record.tls === true) {
    document.tls = true
    if (record.tlsSource === 'upload' || record.tlsSource === 'nas') document.tlsSource = record.tlsSource
    else if (record.tlsSource !== undefined) warnings.push(`菜单配置的 TLS 证书来源不合法，已忽略：${String(record.tlsSource)}`)
  }
  return { document, warnings }
}

function resolveFields(config: DshWebConfigDocument, env: DshWebEnvValues, availableHosts?: ReadonlySet<string>, tlsMaterialReady = false, virtualAddresses?: ReadonlySet<string>): ResolvedDshWebConfig {
  const warnings: string[] = []
  const hostAllowed = (value: string): boolean => isValidWebHost(value) && (availableHosts === undefined || availableHosts.has(value))

  if (config.webHost !== undefined && !hostAllowed(config.webHost)) {
    warnings.push(`菜单配置的监听地址当前不是本机网卡地址，已回退：${config.webHost}`)
  }
  let host: string
  let hostSource: DshWebConfigSource
  if (config.webHost !== undefined && hostAllowed(config.webHost) && !(isDockerBridgeGateway(config.webHost) || virtualAddresses?.has(config.webHost) === true)) {
    host = config.webHost
    hostSource = 'config'
  } else if (env.DSH_WEB_HOST !== undefined && hostAllowed(env.DSH_WEB_HOST)) {
    host = env.DSH_WEB_HOST
    hostSource = 'env'
  } else {
    const intranet = firstIntranetAddress(env)
    if (intranet !== undefined && hostAllowed(intranet)) {
      host = intranet
      hostSource = 'env'
    } else {
      host = DEFAULT_DSH_WEB_HOST
      hostSource = 'default'
    }
  }

  let port: number
  let portSource: DshWebConfigSource
  if (config.webPort !== undefined) {
    port = config.webPort
    portSource = 'config'
  } else {
    const envPort = parseDshWebPort(env.DSH_UPSTREAM_PORT)
    if (envPort !== undefined) {
      port = envPort
      portSource = 'env'
    } else {
      port = DEFAULT_DSH_WEB_PORT
      portSource = 'default'
    }
  }

  const envDefaultTrustedRaw = defaultTrustedHosts(env)
  const envDefaultFiltered = filterTrustedHostsText(envDefaultTrustedRaw, virtualAddresses)
  const envDefaultTrusted = envDefaultFiltered.text
  let trustedHosts: string
  let trustedSource: DshWebConfigSource
  const removedTrusted: string[] = []
  if (config.trustedHosts !== undefined && config.trustedHosts.length > 0 && validateTrustedHosts(config.trustedHosts).ok) {
    // 旧菜单配置（未带 explicit 标记）或从旧版本升级的用户：把本次探测到的新网段补进默认可信列表；
    // 新界面显式保存过的完整列表（trustedHostsExplicit）以用户保存的为准，不再自动补回。
    // 两种来源都过滤 Docker/虚拟网卡地址（FNOS-072）。
    const configFiltered = filterTrustedHostsText(config.trustedHosts, virtualAddresses)
    removedTrusted.push(...configFiltered.removed)
    const mergedRaw = config.trustedHostsExplicit === true
      ? configFiltered.text
      : mergeTrustedHosts(configFiltered.text, envDefaultTrusted)
    const filteredMerged = filterTrustedHostsText(mergedRaw, virtualAddresses)
    trustedHosts = filteredMerged.text
    trustedSource = 'config'
  } else if (env.DSH_TRUSTED_HOSTS !== undefined && env.DSH_TRUSTED_HOSTS.trim().length > 0 && validateTrustedHosts(env.DSH_TRUSTED_HOSTS).ok) {
    const envFiltered = filterTrustedHostsText(env.DSH_TRUSTED_HOSTS, virtualAddresses)
    removedTrusted.push(...envFiltered.removed)
    const filteredMerged = filterTrustedHostsText(mergeTrustedHosts(envFiltered.text, envDefaultTrusted), virtualAddresses)
    trustedHosts = filteredMerged.text
    trustedSource = 'env'
  } else if (envDefaultTrusted !== '') {
    trustedHosts = envDefaultTrusted
    trustedSource = 'env'
  } else {
    trustedHosts = ''
    trustedSource = 'default'
  }
  if (removedTrusted.length > 0) warnings.push(`已从可信访问地址移除 Docker/虚拟网卡地址：${[...new Set(removedTrusted)].join(', ')}`)

  const publicUrl = config.publicUrl !== undefined && config.publicUrl.length > 0 ? config.publicUrl : ''
  const publicUrlSource: DshWebConfigSource = publicUrl === '' ? 'default' : 'config'
  const tls = config.tls === true
  if (tls && !tlsMaterialReady) {
    warnings.push('菜单配置已启用 TLS，但托管的证书或私钥缺失；DSH Web 仍以 HTTP 启动，请重新上传证书与私钥')
  }

  const trustedHostList = trustedHosts === '' ? [] : trustedHosts.split(',').map(value => value.trim()).filter(Boolean)
  return {
    host,
    port,
    trustedHosts,
    trustedHostList,
    publicUrl,
    tls,
    tlsMaterialReady: tls && tlsMaterialReady,
    sources: {
      host: hostSource,
      port: portSource,
      trustedHosts: trustedSource,
      publicUrl: publicUrlSource,
      tls: tls ? 'config' : 'default',
    },
    defaults: { host: DEFAULT_DSH_WEB_HOST, port: DEFAULT_DSH_WEB_PORT, trustedHosts: '', publicUrl: '', tls: false },
    config,
    env,
    warnings,
  }
}

/** 按优先级解析当前生效运行参数，并计算环境变量级别的默认值。 */
export function resolveDshWebConfig(options: ResolveDshWebConfigOptions = {}): ResolvedDshWebConfig {
  const availableHosts = options.availableHosts
  const mergedEnvRaw: DshWebEnvValues = {}
  for (const key of DSH_WEB_ENV_KEYS) {
    const fromProcess = options.processEnv?.[key]
    if (typeof fromProcess === 'string' && fromProcess.length > 0) mergedEnvRaw[key] = fromProcess
  }
  for (const key of DSH_WEB_ENV_KEYS) {
    const fromFile = options.envFile?.[key]
    if (typeof fromFile === 'string' && fromFile.length > 0) mergedEnvRaw[key] = fromFile
  }
  const virtualAddresses = options.virtualAddresses
  const validated = validDshWebEnv(mergedEnvRaw, availableHosts, virtualAddresses)
  const env = validated.env
  const warnings: string[] = []
  if (validated.removedIntranet.length > 0) warnings.push(`已忽略 Docker/虚拟网卡内网地址：${[...new Set(validated.removedIntranet)].join(', ')}`)
  if (validated.removedTrusted.length > 0) warnings.push(`已从可信访问地址移除 Docker/虚拟网卡地址：${[...new Set(validated.removedTrusted)].join(', ')}`)
  for (const key of ['DSH_WEB_HOST', 'DSH_UPSTREAM_PORT', 'DSH_TRUSTED_HOSTS'] as const) {
    if (mergedEnvRaw[key] !== undefined && env[key] === undefined && !(key === 'DSH_TRUSTED_HOSTS' && validateTrustedHosts(mergedEnvRaw[key] ?? '').entries === 0)) {
      // 过滤后为空属于有意清理，不重复报「不合法」。
      if (!(key === 'DSH_TRUSTED_HOSTS' && validateTrustedHosts(mergedEnvRaw[key] ?? '').ok)) {
        warnings.push(`环境变量 ${key} 的值不合法，已忽略：${mergedEnvRaw[key] ?? ''}`)
      }
    }
  }
  const defaultsResolved = resolveFields({ version: 1 }, env, availableHosts, false, virtualAddresses)
  const resolved = resolveFields(options.config ?? { version: 1 }, env, availableHosts, options.tlsMaterialReady === true, virtualAddresses)
  return {
    ...resolved,
    defaults: {
      host: defaultsResolved.host,
      port: defaultsResolved.port,
      trustedHosts: defaultsResolved.trustedHosts,
      publicUrl: defaultsResolved.publicUrl,
      tls: defaultsResolved.tls,
    },
    warnings: [...warnings, ...resolved.warnings],
  }
}

export interface ValidateDshWebConfigInputOptions {
  availableHosts?: ReadonlySet<string>
  /** 已托管在磁盘上的证书/私钥（启用 TLS 但本次未重新上传时沿用）。 */
  existingTlsMaterial?: { certPem?: string, keyPem?: string } | undefined
  /** 当前虚拟网卡地址集合；保存时一并剔除这些地址（FNOS-072）。 */
  virtualAddresses?: ReadonlySet<string> | undefined
}

/**
 * 校验菜单位置提交的完整输入。
 *
 * 规则：空字符串或 undefined 表示删除该字段的菜单值（回退环境变量默认）；
 * 不做静默改写；错误带字段和原因。TLS 开启时证书与私钥必须同时可用且配对：
 * 要么本次同时提供两份 PEM，要么沿用已托管且配对有效的材料。
 */
export function validateDshWebConfigInput(value: unknown, options: ValidateDshWebConfigInputOptions = {}): DshWebConfigInputResult {
  const errors: DshWebConfigFieldError[] = []
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, errors: [{ field: 'webHost', code: 'invalid-host', message: '请求体必须是 JSON 对象' }] }
  }
  const record = value as Record<string, unknown>
  const document: DshWebConfigDocument = { version: 1 }

  const webHost = record.webHost
  if (webHost !== undefined && webHost !== null && webHost !== '') {
    if (typeof webHost !== 'string' || !isValidWebHost(webHost)) {
      errors.push({ field: 'webHost', code: 'invalid-host', message: '监听地址必须是本机网卡上的 IPv4 或 IPv6 地址，不能是 0.0.0.0、:: 或主机名' })
    } else if (options.availableHosts !== undefined && !options.availableHosts.has(webHost)) {
      const available = [...options.availableHosts].sort().join(', ')
      errors.push({ field: 'webHost', code: 'host-not-local', message: `监听地址 ${webHost} 不是本机网卡地址`, detail: available })
    } else {
      document.webHost = webHost
    }
  }
  const webPort = record.webPort
  if (webPort !== undefined && webPort !== null && webPort !== '') {
    const port = parseDshWebPort(webPort)
    if (port === undefined) {
      errors.push({ field: 'webPort', code: 'invalid-port', message: '监听端口必须是 1-65535 的整数，不能有前导零' })
    } else {
      document.webPort = port
    }
  }
  const trustedHosts = record.trustedHosts
  if (trustedHosts !== undefined && trustedHosts !== null && trustedHosts !== '') {
    if (typeof trustedHosts !== 'string') {
      errors.push({ field: 'trustedHosts', code: 'invalid-trusted-hosts', message: '可信访问地址必须是逗号分隔的字符串' })
    } else {
      const validation = validateTrustedHosts(trustedHosts)
      if (!validation.ok) {
        errors.push({ field: 'trustedHosts', code: 'invalid-trusted-hosts', message: '可信访问地址不合法', detail: formatTrustedHostIssues(validation.issues) })
      } else {
        // FNOS-072：保存时过滤 Docker/容器默认网桥网关地址；过滤后为空视为清空列表跟随默认。
        const filtered = filterTrustedHostsText(trustedHosts, options.virtualAddresses)
        if (filtered.text !== '') {
          document.trustedHosts = filtered.text
          // 通过新界面保存的非空可信列表视为用户显式确认的完整列表。
          document.trustedHostsExplicit = true
        }
      }
    }
  }
  const publicUrl = record.publicUrl
  if (publicUrl !== undefined && publicUrl !== null && publicUrl !== '') {
    if (typeof publicUrl !== 'string') {
      errors.push({ field: 'publicUrl', code: 'invalid-public-url', message: '对外访问地址必须是字符串' })
    } else {
      const parsed = parseDshWebPublicUrl(publicUrl)
      if (!parsed.ok) errors.push({ field: 'publicUrl', code: 'invalid-public-url', message: parsed.message })
      else document.publicUrl = parsed.value
    }
  }

  let tlsMaterial: { certPem: string; keyPem: string } | undefined
  const tlsRaw = record.tls
  if (tlsRaw !== undefined && typeof tlsRaw !== 'boolean') {
    errors.push({ field: 'tls', code: 'invalid-tls-material', message: 'TLS 开关必须是布尔值' })
  }
  const tlsRequested = tlsRaw === true
  const certInput = record.tlsCertPem
  const keyInput = record.tlsKeyPem
  const certText = typeof certInput === 'string' ? certInput.trim() : ''
  const keyText = typeof keyInput === 'string' ? keyInput.trim() : ''
  if (certInput !== undefined && certInput !== null && typeof certInput !== 'string') {
    errors.push({ field: 'tls', code: 'invalid-tls-material', message: 'TLS 证书必须是 PEM 文本' })
  }
  if (keyInput !== undefined && keyInput !== null && typeof keyInput !== 'string') {
    errors.push({ field: 'tls', code: 'invalid-tls-material', message: 'TLS 私钥必须是 PEM 文本' })
  }
  const hasCertInput = certText !== ''
  const hasKeyInput = keyText !== ''
  if (hasCertInput !== hasKeyInput) {
    errors.push({ field: 'tls', code: 'tls-pair-required', message: '更换 TLS 证书时必须同时提供证书与私钥' })
  } else if (hasCertInput && hasKeyInput) {
    const validation = validateTlsMaterial(certText, keyText)
    if (!validation.ok) {
      errors.push({ field: 'tls', code: 'invalid-tls-material', message: validation.message ?? 'TLS 证书与私钥无效' })
    } else {
      tlsMaterial = { certPem: certText, keyPem: keyText }
    }
  }

  if (tlsRequested) {
    document.tls = true
    const tlsSourceRaw = record.tlsSource
    if (tlsSourceRaw !== undefined && tlsSourceRaw !== null && tlsSourceRaw !== '') {
      if (tlsSourceRaw === 'upload' || tlsSourceRaw === 'nas') {
        document.tlsSource = tlsSourceRaw
      } else {
        errors.push({ field: 'tls', code: 'invalid-tls-source', message: 'TLS 证书来源只能是从电脑上传或 NAS 授权目录' })
      }
    }
    const certPem = tlsMaterial?.certPem ?? options.existingTlsMaterial?.certPem
    const keyPem = tlsMaterial?.keyPem ?? options.existingTlsMaterial?.keyPem
    if (certPem === undefined || certPem.trim() === '' || keyPem === undefined || keyPem.trim() === '') {
      errors.push({ field: 'tls', code: 'tls-material-required', message: '启用 TLS 需要先上传或选择证书与私钥' })
    } else if (tlsMaterial === undefined) {
      // 沿用托管材料：再校验一次配对，避免材料被替换或损坏后带着坏证书重启。
      const validation = validateTlsMaterial(certPem, keyPem)
      if (!validation.ok) errors.push({ field: 'tls', code: 'invalid-tls-material', message: validation.message ?? '已托管的 TLS 证书与私钥无效，请重新上传' })
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, document, errors, ...(tlsMaterial === undefined ? {} : { tlsMaterial }) }
}

/** 判断解析出的运行参数能否用于启动 DSH Web（用于日志和测试断言）。 */
export function describeDshWebConfig(resolved: ResolvedDshWebConfig): string {
  const parts = [
    `host=${resolved.host}`,
    `port=${String(resolved.port)}`,
    `trustedHosts=${resolved.trustedHosts === '' ? '(none)' : resolved.trustedHosts}`,
  ]
  if (resolved.publicUrl !== '') parts.push(`publicUrl=${resolved.publicUrl}`)
  if (resolved.tls) parts.push(`tls=${resolved.tlsMaterialReady ? 'https' : 'unavailable'}`)
  return parts.join(' ')
}
