/**
 * 安装/升级期的 DSH Web 运行参数探测（FNOS-069）。
 *
 * - 内网 IP：遍历本机网卡，取启用中的非回环单播地址，物理网卡优先，多个网段用
 *   英文逗号分隔；第一个地址同时作为默认监听地址与默认可信访问地址。
 * - 随机可用端口：向操作系统申请一个空闲 TCP 端口后立即释放。
 *
 * 结果写入 `${TRIM_PKGVAR}/dsh-web.env`，作为菜单配置缺失时的兜底默认值。
 * 已存在且合法的键在普通升级中保留（不覆盖用户已生效的端口与地址）。
 */
import { createServer, isIPv4, isIPv6 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { parseDshWebPort, formatTrustedAuthority, isValidWebHost, parseDshWebEnvText, serializeDshWebEnvText, type DshWebEnvValues } from '../config/dsh-web-config.ts'
import { readDshWebEnvFile, writeDshWebEnvFile } from '../config/dsh-web-files.ts'
import { validateTrustedHosts } from './trusted-hosts.ts'

/** 明显属于容器/虚拟交换机的接口前缀：不作为默认内网访问地址的首选。 */
const VIRTUAL_INTERFACE_PREFIXES = [
  'lo', 'docker', 'br-', 'veth', 'virbr', 'tun', 'tap', 'vnet', 'cni', 'flannel', 'kube',
  'podman', 'lxc', 'lxd', 'vmnet', 'vboxnet', 'zt', 'tailscale',
]

function isVirtualInterface(name: string): boolean {
  const lower = name.toLowerCase()
  return VIRTUAL_INTERFACE_PREFIXES.some(prefix => lower === prefix || lower.startsWith(prefix))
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

/** 从 `networkInterfaces()` 结果中挑选内网 IP，物理网卡优先，去重，IPv4 优先于 IPv6。 */
export function selectIntranetAddresses(interfaces: ReturnType<typeof networkInterfaces>): string[] {
  const physical: Array<{ address: string, rank: number }> = []
  const virtual: Array<{ address: string, rank: number }> = []
  const seen = new Set<string>()
  for (const [name, entries] of Object.entries(interfaces)) {
    if (entries === undefined || entries === null) continue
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
      seen.add(raw)
      // 排序：私网 IPv4 优先于 IPv6。
      const rank = isIPv4(raw) ? 0 : 1
      const bucket = isVirtualInterface(name) ? virtual : physical
      bucket.push({ address: raw, rank })
    }
  }
  // 先物理网卡（其中私网 IPv4 优先），再虚拟网卡（容器桥等仅作为兜底候选）。
  const ordered = [
    ...physical.sort((a, b) => a.rank - b.rank),
    ...virtual.sort((a, b) => a.rank - b.rank),
  ]
  return ordered.map(item => item.address)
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
    ...(first === undefined ? {} : { DSH_TRUSTED_HOSTS: formatTrustedAuthority(first) }),
  }
  return { intranetIps, env }
}

export interface PrepareDshWebEnvOptions {
  envPath: string
  force?: boolean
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
 * 安装/升级时准备 `dsh-web.env`。
 *
 * - 已有且合法的键保持不变（升级不覆盖用户正在使用的值）；
 * - 旧版本向导留下的 `wizard_port` / `wizard_trusted_hosts` 只在对应环境变量缺失
 *   或非法时迁入一次，作为升级兼容；
 * - 缺失的键用本次探测结果补齐；`--force` 用探测结果覆盖全部键。
 */
export async function prepareDshWebEnv(options: PrepareDshWebEnvOptions): Promise<PrepareDshWebEnvResult> {
  const warnings: string[] = []
  const existing = await readDshWebEnvFile(options.envPath)
  if (existing.error !== undefined) warnings.push(`读取既有 dsh-web.env 失败，将重新生成：${existing.error}`)
  const detected = await detectWebRuntime({
    ...(options.interfaces === undefined ? {} : { interfaces: options.interfaces }),
    ...(options.detectPort === undefined ? {} : { detectPort: options.detectPort }),
  })
  if (detected.intranetIps.length === 0) {
    warnings.push('未探测到可用的内网 IP，DSH Web 默认监听 127.0.0.1，可在飞牛设置 → Web 参数 中手动指定')
  }
  const previous = options.force === true ? {} : existing.env
  const next: DshWebEnvValues = { ...previous }
  let migratedLegacy = false

  if (next.DSH_UPSTREAM_PORT === undefined) {
    const legacyPort = parseDshWebPort(options.legacyPort)
    if (legacyPort !== undefined) {
      next.DSH_UPSTREAM_PORT = String(legacyPort)
      migratedLegacy = true
    } else {
      if (options.legacyPort !== undefined && options.legacyPort !== '') warnings.push(`旧向导端口不合法，已改为随机端口：${options.legacyPort}`)
      next.DSH_UPSTREAM_PORT = detected.env.DSH_UPSTREAM_PORT ?? '3080'
    }
  }

  if (next.DSH_INTRANET_IPS === undefined) {
    if (detected.env.DSH_INTRANET_IPS !== undefined) next.DSH_INTRANET_IPS = detected.env.DSH_INTRANET_IPS
  }

  if (next.DSH_WEB_HOST === undefined) {
    next.DSH_WEB_HOST = detected.env.DSH_WEB_HOST ?? '127.0.0.1'
  }

  if (next.DSH_TRUSTED_HOSTS === undefined) {
    const legacyTrusted = options.legacyTrustedHosts ?? ''
    if (legacyTrusted !== '') {
      if (validateTrustedHosts(legacyTrusted).ok) {
        next.DSH_TRUSTED_HOSTS = legacyTrusted
        migratedLegacy = true
      } else {
        warnings.push(`旧向导的可信访问地址不合法，已忽略：${legacyTrusted}`)
      }
    }
    if (next.DSH_TRUSTED_HOSTS === undefined && detected.env.DSH_TRUSTED_HOSTS !== undefined) {
      next.DSH_TRUSTED_HOSTS = detected.env.DSH_TRUSTED_HOSTS
    }
  }

  const serializedBefore = serializeDshWebEnvText(existing.env)
  const serializedAfter = serializeDshWebEnvText(next)
  const changed = serializedBefore !== serializedAfter || !existing.exists
  if (changed) await writeDshWebEnvFile(options.envPath, next)
  return { env: next, detected, changed, migratedLegacy, warnings }
}

/** 从文本读取（供测试或命令输出）。 */
export function parseEnvText(text: string): DshWebEnvValues {
  return parseDshWebEnvText(text)
}
