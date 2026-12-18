/**
 * 安装/升级期的 DSH Web 运行参数探测（FNOS-069）。
 *
 * - 内网 IP：遍历本机网卡，取启用中的非回环单播地址，物理网卡优先，多个网段用
 *   英文逗号分隔；第一个地址作为默认监听地址，**全部**内网地址作为默认可信访问地址。
 * - 虚拟网卡（Docker/容器网桥等）地址不作为内网或可信访问地址（FNOS-072）。
 * - 随机可用端口：向操作系统申请一个空闲 TCP 端口后立即释放。
 *
 * 结果写入 `${TRIM_PKGVAR}/dsh-web.env`，作为菜单配置缺失时的兜底默认值。
 * 已存在且合法的键在普通安装/升级中保留（不覆盖用户已配置的端口与地址），只把本次
 * 新探测到的内网网段合并进探测列表与可信地址（FNOS-070 反馈 3/5）。
 */
import { createServer, isIPv4, isIPv6 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { DSH_WEB_DEFAULTS_REVISION, DSH_WEB_DEFAULTS_REVISION_KEY, DSH_WEB_ENV_KEYS, filterTrustedHostsText, formatTrustedAuthorities, isDockerBridgeGateway, isVirtualInterfaceName, isValidWebHost, mergeTrustedHosts, parseDshWebEnvText, parseDshWebPort, serializeDshWebEnvText, type DshWebEnvValues } from '../config/dsh-web-config.ts'
import { readDshWebEnvFile, writeDshWebEnvFile } from '../config/dsh-web-files.ts'
import { validateTrustedHosts } from './trusted-hosts.ts'

/** 从 networkInterfaces() 结果中收集虚拟网卡（Docker/容器网桥等）的地址集合。 */
export function collectVirtualInterfaceAddresses(interfaces: ReturnType<typeof networkInterfaces>): Set<string> {
  const result = new Set<string>()
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!isVirtualInterfaceName(name)) continue
    for (const entry of entries ?? []) {
      const raw = entry.address.split('%', 1)[0] ?? ''
      if (raw !== '') result.add(raw)
    }
  }
  return result
}

function isPrivateIPv4(address: string): boolean {
  if (!isIPv4(address)) return false
  const [a, b] = address.split('.').map(part => Number.parseInt(part, 10))
  if (a === 10) return true
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 169 && b === 254) return false
  if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true
  return false
}

/** 从 `networkInterfaces()` 结果中挑选内网 IP，仅保留物理网卡，去重，IPv4 优先于 IPv6。 */
export function selectIntranetAddresses(interfaces: ReturnType<typeof networkInterfaces>): string[] {
  const physical: Array<{ address: string, rank: number }> = []
  const seen = new Set<string>()
  for (const [name, entries] of Object.entries(interfaces)) {
    if (entries === undefined || entries === null) continue
    // FNOS-072：容器/虚拟网卡（docker0、br-*、veth 等）不再进入内网/可信地址，
    // 也不作为监听地址兜底（其地址对用户访问 NAS 没有意义）。
    if (isVirtualInterfaceName(name)) continue
    for (const entry of entries) {
      const raw = entry.address.split('%', 1)[0] ?? ''
      if (raw === '' || seen.has(raw)) continue
      if (entry.internal) continue
      // 仅接受 IPv4 或非链路本地 IPv6（fe80::/10 不可路由，不能作为可信访问地址）。
      // 只收内网地址：RFC1918 + CGNAT 的 IPv4，以及 IPv6 唯一本地地址（fc00::/7）。
      // 公网地址（含 VPN 可能分配的 0.0.1.1 等）不作为默认监听/可信地址。
      if (entry.family === 'IPv4') {
        if (!isIPv4(raw) || !isPrivateIPv4(raw)) continue
      } else if (entry.family === 'IPv6') {
        if (!isIPv6(raw) || !/^f[cd][0-9a-f]{2}:/iu.test(raw)) continue
      } else continue
      if (!isValidWebHost(raw)) continue
      if (isDockerBridgeGateway(raw)) continue
      seen.add(raw)
      // 排序：私网 IPv4 优先于 IPv6。
      const rank = isIPv4(raw) ? 0 : 1
      physical.push({ address: raw, rank })
    }
  }
  return physical.sort((a, b) => a.rank - b.rank).map(item => item.address)
}

/** 向操作系统申请一个随机空闲端口并立即释放（监听 127.0.0.1）。 */
export async function detectFreePort(host = '127.0.0.1'): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', error => reject(error))
    server.listen({ port: 0, host, exclusive: true }, () => {
      const address = server.address()
      if (address === null || typeof address === 'string' || !Number.isInteger(address.port) || address.port < 1) {
        server.close(() => reject(new Error('无法从操作系统获取随机可用端口')))
        return
      }
      const port = address.port
      server.close(error => {
        if (error !== undefined) reject(error)
        else resolve(port)
      })
    })
  })
}

export interface DetectedWebRuntime {
  intranetIps: string[]
  env: DshWebEnvValues
}

/** 探测内网 IP 与随机可用端口，生成环境变量。 */
export async function detectWebRuntime(options: { interfaces?: ReturnType<typeof networkInterfaces>, detectPort?: () => Promise<number> } = {}): Promise<DetectedWebRuntime> {
  const intranetIps = selectIntranetAddresses(options.interfaces ?? networkInterfaces())
  const port = await (options.detectPort ?? detectFreePort)()
  const first = intranetIps[0]
  const env: DshWebEnvValues = {
    ...(intranetIps.length > 0 ? { DSH_INTRANET_IPS: intranetIps.join(',') } : {}),
    DSH_WEB_HOST: first ?? '127.0.0.1',
    DSH_UPSTREAM_PORT: String(port),
    ...(intranetIps.length === 0 ? {} : { DSH_TRUSTED_HOSTS: formatTrustedAuthorities(intranetIps).join(',') }),
  }
  return { intranetIps, env }
}

export interface PrepareDshWebEnvOptions {
  envPath: string
  /**
   * 忽略既有探测结果，按本次探测重写（仅在显式需要重置时使用；安装/升级不再传入）。
   * 缺省保留已有合法配置，只补缺失/非法键并合并新网段。
   */
  force?: boolean
  /** 可选的旧版向导字段：不迁入默认值；仅用于在告警中说明已忽略。 */
  legacyPort?: string
  legacyTrustedHosts?: string
  interfaces?: ReturnType<typeof networkInterfaces>
  detectPort?: () => Promise<number>
}

export interface PrepareDshWebEnvResult {
  env: DshWebEnvValues
  detected: DetectedWebRuntime
  changed: boolean
  migratedLegacy: boolean
  warnings: string[]
}

/**
 * 安装/升级时准备 `dsh-web.env`（FNOS-069/070）。
 *
 * 默认保留已有合法配置（FNOS-070 反馈 3）：用户配置过的监听地址、端口与可信地址
 * 在重新安装/升级后不被覆盖，只补齐缺失或非法的键；缺失的内网探测结论用本次探测
 * 填充，新探测到的网段会合并进 `DSH_INTRANET_IPS` 与 `DSH_TRUSTED_HOSTS`（反馈 5）。
 * 不带代际标记的旧文件（FNOS-069 之前的向导遗留迁入值）按旧语义重新探测生成。
 * 传入 `force` 时始终写入本次探测结果（仅供显式重置或测试）。旧版本向导字段不会迁入
 * 默认值，只会记录一条告警。
 */
export async function prepareDshWebEnv(options: PrepareDshWebEnvOptions): Promise<PrepareDshWebEnvResult> {
  const warnings: string[] = []
  const existing = await readDshWebEnvFile(options.envPath)
  if (existing.error !== undefined) warnings.push(`读取既有 dsh-web.env 失败，将重新生成：${existing.error}`)
  if (options.legacyPort !== undefined && options.legacyPort !== '' || options.legacyTrustedHosts !== undefined && options.legacyTrustedHosts !== '') {
    warnings.push('旧版本向导的监听端口/可信访问地址不再作为默认值，已忽略；请在飞牛设置 → Web 参数 中按需设置')
  }
  const detected = await detectWebRuntime({
    ...(options.interfaces === undefined ? {} : { interfaces: options.interfaces }),
    ...(options.detectPort === undefined ? {} : { detectPort: options.detectPort }),
  })
  if (detected.intranetIps.length === 0) {
    warnings.push('未探测到可用的内网 IP，DSH Web 默认监听 127.0.0.1，可在飞牛设置 → Web 参数 中手动指定')
  }
  const detectedEnv: DshWebEnvValues = { ...detected.env }
  const next: DshWebEnvValues = { ...detected.env, [DSH_WEB_DEFAULTS_REVISION_KEY]: DSH_WEB_DEFAULTS_REVISION }

  // 不带代际标记的文件来自 FNOS-069 之前的旧向导迁入值：旧版本可能把向导端口/可信地址
  // 写成了默认值，升级时按旧语义重新探测生成（与 10.1.2 首次升级时的处理一致）。
  const legacyUnmarked = existing.exists && existing.env[DSH_WEB_DEFAULTS_REVISION_KEY] === undefined
  if (legacyUnmarked) {
    warnings.push('既有 dsh-web.env 缺少代际标记（旧向导遗留），已按本次探测重新生成默认值')
  }
  if (options.force !== true && existing.exists && !legacyUnmarked) {
    // 非强制模式：只补齐既有文件里不合法或缺失的键，探测结果不覆盖合法的已有值。
    for (const key of DSH_WEB_ENV_KEYS) {
      const previous = existing.env[key]
      const valid = key === 'DSH_WEB_HOST' || key === 'DSH_INTRANET_IPS'
        ? previous !== undefined && previous !== '' && (key === 'DSH_INTRANET_IPS' || isValidWebHost(previous))
        : key === 'DSH_UPSTREAM_PORT'
          ? previous !== undefined && parseDshWebPort(previous) !== undefined
          : previous !== undefined && previous !== '' && validateTrustedHosts(previous).ok
      if (valid && previous !== undefined) next[key] = previous
    }
    // 反馈 5：新探测到的内网网段并入探测列表与可信访问地址，既有条目与顺序保留。
    // 仅当旧文件可信地址自身有效（含全部条目）时才合并；非法旧值已被探测默认替换，不能把坏条目掺回去。
    const previousTrustedValid = existing.env.DSH_TRUSTED_HOSTS !== undefined
      && existing.env.DSH_TRUSTED_HOSTS.trim() !== ''
      && validateTrustedHosts(existing.env.DSH_TRUSTED_HOSTS).ok
    if (existing.env[DSH_WEB_DEFAULTS_REVISION_KEY] !== undefined && previousTrustedValid) {
      if (detectedEnv.DSH_INTRANET_IPS !== undefined) {
        next.DSH_INTRANET_IPS = mergeTrustedHosts(next.DSH_INTRANET_IPS ?? '', detectedEnv.DSH_INTRANET_IPS)
      }
      if (detectedEnv.DSH_TRUSTED_HOSTS !== undefined) {
        next.DSH_TRUSTED_HOSTS = mergeTrustedHosts(next.DSH_TRUSTED_HOSTS ?? '', detectedEnv.DSH_TRUSTED_HOSTS)
      }
    }
  }

  // FNOS-072：清理既有配置里遗留的 Docker/虚拟网卡地址；只在非强制模式下保留用户配置时执行。
  if (options.force !== true) {
    const virtualAddresses = collectVirtualInterfaceAddresses(options.interfaces ?? networkInterfaces())
    const removed: string[] = []
    if (next.DSH_INTRANET_IPS !== undefined) {
      const kept = next.DSH_INTRANET_IPS.split(',').map(item => item.trim()).filter(item => {
        if (item === '') return false
        if (isDockerBridgeGateway(item) || virtualAddresses.has(item)) { removed.push(item); return false }
        return true
      })
      const unique = [...new Set(kept)]
      if (unique.length > 0) next.DSH_INTRANET_IPS = unique.join(',')
      else delete next.DSH_INTRANET_IPS
    }
    if (next.DSH_TRUSTED_HOSTS !== undefined) {
      const filtered = filterTrustedHostsText(next.DSH_TRUSTED_HOSTS, virtualAddresses)
      removed.push(...filtered.removed)
      if (filtered.text !== '') next.DSH_TRUSTED_HOSTS = filtered.text
      else delete next.DSH_TRUSTED_HOSTS
    }
    if (next.DSH_WEB_HOST !== undefined && (isDockerBridgeGateway(next.DSH_WEB_HOST) || virtualAddresses.has(next.DSH_WEB_HOST))) {
      removed.push(next.DSH_WEB_HOST)
      if (detected.env.DSH_WEB_HOST !== undefined) next.DSH_WEB_HOST = detected.env.DSH_WEB_HOST
      else delete next.DSH_WEB_HOST
    }
    if (removed.length > 0) warnings.push(`已从 dsh-web.env 清理 Docker/虚拟网卡地址：${[...new Set(removed)].join(', ')}`)
  }

  const serializedBefore = serializeDshWebEnvText(existing.env)
  const serializedAfter = serializeDshWebEnvText(next)
  const changed = serializedBefore !== serializedAfter || !existing.exists
  if (changed) await writeDshWebEnvFile(options.envPath, next)
  return { env: next, detected, changed, migratedLegacy: false, warnings }
}

/** 从文本读取（供测试或命令输出）。 */
export function parseEnvText(text: string): DshWebEnvValues {
  return parseDshWebEnvText(text)
}
