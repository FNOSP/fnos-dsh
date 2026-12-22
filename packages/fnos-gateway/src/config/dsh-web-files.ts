/**
 * DSH Web 配置/环境变量文件的读取与原子写入（FNOS-069）。
 *
 * - 菜单配置：`${TRIM_PKGVAR}/gateway/dsh-web.json`
 * - 安装/升级探测写入的全局环境变量：`${TRIM_PKGVAR}/dsh-web.env`
 *
 * 读取永不抛出：缺失或损坏的文件按空内容处理，并把原因放进 warnings。
 */
import { readFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { networkInterfaces } from 'node:os'
import {
  DSH_WEB_CONFIG_FILENAME,
  DSH_WEB_ENV_FILENAME,
  isVirtualInterfaceName,
  parseDshWebConfigDocument,
  parseDshWebEnvText,
  resolveDshWebConfig,
  serializeDshWebEnvText,
  type DshWebConfigDocument,
  type DshWebEnvValues,
  type ResolvedDshWebConfig,
} from './dsh-web-config.ts'
import { dshWebTlsPaths } from './dsh-web-tls.ts'

export interface DshWebFilePaths {
  configPath: string
  envPath: string
}

/** 由应用运行数据目录（TRIM_PKGVAR）得到两份配置文件路径。 */
export function dshWebFilePaths(runtimeDir: string): DshWebFilePaths {
  return {
    configPath: join(runtimeDir, DSH_WEB_CONFIG_FILENAME),
    envPath: join(runtimeDir, DSH_WEB_ENV_FILENAME),
  }
}

export interface ReadDshWebEnvFileResult {
  env: DshWebEnvValues
  exists: boolean
  error?: string
}

export async function readDshWebEnvFile(envPath: string | undefined): Promise<ReadDshWebEnvFileResult> {
  if (envPath === undefined || envPath === '') return { env: {}, exists: false }
  try {
    const text = await readFile(envPath, 'utf8')
    return { env: parseDshWebEnvText(text), exists: true }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { env: {}, exists: false }
    return { env: {}, exists: true, error: error instanceof Error ? error.message : String(error) }
  }
}

export interface ReadDshWebConfigFileResult {
  document: DshWebConfigDocument
  exists: boolean
  corrupted: boolean
  warnings: string[]
}

export async function readDshWebConfigFile(configPath: string | undefined): Promise<ReadDshWebConfigFileResult> {
  const empty: DshWebConfigDocument = { version: 1 }
  if (configPath === undefined || configPath === '') return { document: empty, exists: false, corrupted: false, warnings: [] }
  let text: string
  try {
    text = await readFile(configPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { document: empty, exists: false, corrupted: false, warnings: [] }
    return { document: empty, exists: true, corrupted: true, warnings: [`无法读取 dsh-web.json：${error instanceof Error ? error.message : String(error)}`] }
  }
  try {
    const parsed: unknown = JSON.parse(text)
    const { document, warnings } = parseDshWebConfigDocument(parsed)
    return { document, exists: true, corrupted: false, warnings }
  } catch {
    return { document: empty, exists: true, corrupted: true, warnings: ['dsh-web.json 不是合法 JSON，已忽略菜单配置并按环境变量默认启动'] }
  }
}

export interface ResolveDshWebFilesOptions {
  configPath?: string | undefined
  envPath?: string | undefined
  processEnv?: NodeJS.ProcessEnv | undefined
  /** 传入时校验监听地址是否仍是本机网卡地址。 */
  availableHosts?: ReadonlySet<string> | undefined
}

export interface ResolvedDshWebFiles {
  resolved: ResolvedDshWebConfig
  configExists: boolean
  envExists: boolean
  warnings: string[]
}

/** 托管证书/私钥两份文件是否都存在且非空（不读取内容到内存之外）。 */
async function tlsMaterialExistsSyncLike(paths: { certPath: string, keyPath: string }): Promise<boolean> {
  const [cert, key] = await Promise.all([
    readFile(paths.certPath, 'utf8').catch(() => ''),
    readFile(paths.keyPath, 'utf8').catch(() => ''),
  ])
  return cert.trim() !== '' && key.trim() !== ''
}

/** 读取菜单配置与环境变量文件并解析出当前生效值。 */
export async function resolveDshWebConfigFromFiles(options: ResolveDshWebFilesOptions = {}): Promise<ResolvedDshWebFiles> {
  const [configFile, envFile] = await Promise.all([
    readDshWebConfigFile(options.configPath),
    readDshWebEnvFile(options.envPath),
  ])
  const tlsMaterialReady = options.configPath === undefined ? false : await tlsMaterialExistsSyncLike(dshWebTlsPaths(options.configPath))
  const resolved = resolveDshWebConfig({
    config: configFile.document,
    envFile: envFile.env,
    ...(options.processEnv === undefined ? {} : { processEnv: options.processEnv }),
    ...(options.availableHosts === undefined ? {} : { availableHosts: options.availableHosts }),
    tlsMaterialReady,
    virtualAddresses: systemVirtualAddresses(),
  })
  const warnings = [...configFile.warnings, ...(envFile.error === undefined ? [] : [`无法读取 dsh-web.env：${envFile.error}`]), ...resolved.warnings]
  return {
    resolved: { ...resolved, warnings },
    configExists: configFile.exists,
    envExists: envFile.exists,
    warnings,
  }
}

/** 当前操作系统虚拟网卡（Docker/容器网桥等）的地址集合（FNOS-072），用于解析时过滤遗留配置。 */
export function systemVirtualAddresses(interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): Set<string> {
  const addresses = new Set<string>()
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!isVirtualInterfaceName(name)) continue
    for (const entry of entries ?? []) {
      const raw = entry.address.split('%', 1)[0] ?? ''
      if (raw !== '') addresses.add(raw)
    }
  }
  return addresses
}

/** 读取当前操作系统网卡上的所有具体 IP 地址（含回环），用于保存菜单时校验监听地址。 */
export function systemHostAddresses(interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): Set<string> {
  const addresses = new Set<string>()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.address !== '') addresses.add(entry.address)
    }
  }
  return addresses
}

let temporarySequence = 0

/** 原子写入文本文件：同目录临时文件 + rename，权限 0600。 */
export async function writeFileAtomic(file: string, content: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  temporarySequence += 1
  const temporary = `${file}.${process.pid}.${temporarySequence}.tmp`
  try {
    await writeFile(temporary, content, { mode: 0o600 })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
}

/** 原子写入菜单配置（JSON）。字段为 undefined 的不落盘，保持「清空即跟随默认」。 */
export async function writeDshWebConfigFile(configPath: string, document: DshWebConfigDocument): Promise<void> {
  const clean: Record<string, unknown> = { version: 1 }
  if (document.webHost !== undefined && document.webHost !== '') clean.webHost = document.webHost
  if (document.webPort !== undefined) clean.webPort = document.webPort
  if (document.trustedHosts !== undefined && document.trustedHosts !== '') clean.trustedHosts = document.trustedHosts
  if (document.trustedHostsExplicit === true && document.trustedHosts !== undefined && document.trustedHosts !== '') clean.trustedHostsExplicit = true
  if (document.publicUrl !== undefined && document.publicUrl !== '') clean.publicUrl = document.publicUrl
  if (document.tls === true) clean.tls = true
  if (document.tls === true && (document.tlsSource === 'upload' || document.tlsSource === 'nas')) clean.tlsSource = document.tlsSource
  await writeFileAtomic(configPath, `${JSON.stringify(clean, null, 2)}\n`)
}

/** 原子写入环境变量文件（只输出约定键）。 */
export async function writeDshWebEnvFile(envPath: string, values: DshWebEnvValues): Promise<void> {
  await writeFileAtomic(envPath, serializeDshWebEnvText(values))
}

/** 同步版本（CLI 启动时使用）：读取菜单配置与环境变量文件并解析当前生效值。 */
export function resolveDshWebConfigFromFilesSync(options: ResolveDshWebFilesOptions = {}): ResolvedDshWebFiles {
  const emptyConfig: DshWebConfigDocument = { version: 1 }
  let configDocument = emptyConfig
  let configExists = false
  const warnings: string[] = []
  if (options.configPath !== undefined && options.configPath !== '') {
    try {
      const text = readFileSync(options.configPath, 'utf8')
      configExists = true
      try {
        const parsed = parseDshWebConfigDocument(JSON.parse(text))
        configDocument = parsed.document
        warnings.push(...parsed.warnings)
      } catch {
        warnings.push('dsh-web.json 不是合法 JSON，已忽略菜单配置并按环境变量默认启动')
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') warnings.push(`无法读取 dsh-web.json：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let env: DshWebEnvValues = {}
  let envExists = false
  if (options.envPath !== undefined && options.envPath !== '') {
    try {
      env = parseDshWebEnvText(readFileSync(options.envPath, 'utf8'))
      envExists = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') warnings.push(`无法读取 dsh-web.env：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let tlsMaterialReady = false
  if (options.configPath !== undefined && options.configPath !== '') {
    const tlsPaths = dshWebTlsPaths(options.configPath)
    try {
      tlsMaterialReady = readFileSync(tlsPaths.certPath, 'utf8').trim() !== '' && readFileSync(tlsPaths.keyPath, 'utf8').trim() !== ''
    } catch {
      tlsMaterialReady = false
    }
  }
  const resolved = resolveDshWebConfig({
    config: configDocument,
    envFile: env,
    ...(options.processEnv === undefined ? {} : { processEnv: options.processEnv }),
    ...(options.availableHosts === undefined ? {} : { availableHosts: options.availableHosts }),
    tlsMaterialReady,
    virtualAddresses: systemVirtualAddresses(),
  })
  return {
    resolved: { ...resolved, warnings: [...warnings, ...resolved.warnings] },
    configExists,
    envExists,
    warnings: [...warnings, ...resolved.warnings],
  }
}
