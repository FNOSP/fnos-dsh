/**
 * 网关侧「Web 参数」控制逻辑（FNOS-069/070）：校验 → 写盘（配置 + 托管证书）→
 * 切换上游 → 重启 DSH Web，失败时恢复旧配置、旧证书与旧参数。
 * 由 `cli.ts` 用实际的上游与应用路径构造。
 */
import { rm } from 'node:fs/promises'
import {
  validateDshWebConfigInput,
  type DshWebConfigDocument,
  type DshWebConfigFieldError,
  type DshWebEnvValues,
  type DshWebConfigSource,
  type ResolvedDshWebConfig,
} from '../config/dsh-web-config.ts'
import {
  readDshWebConfigFile,
  resolveDshWebConfigFromFiles,
  systemHostAddresses,
  systemVirtualAddresses,
  writeDshWebConfigFile,
  type DshWebFilePaths,
} from '../config/dsh-web-files.ts'
import {
  dshWebTlsPaths,
  readTlsMaterial,
  removeTlsMaterial,
  writeTlsMaterial,
  type DshWebTlsMaterial,
  type DshWebTlsPaths,
} from '../config/dsh-web-tls.ts'
import type { GatewayUpstream, GatewayWebConfigControl, GatewayWebConfigSnapshot } from '../types/gateway.ts'
import { buildDshWebArgs } from '../config/dsh-web-args.ts'
import type { WebProcessController, WebProcessOptions, WebProcessSnapshot } from './web-process.ts'
import { WEB_CONTROL_CONFIG_PATH } from './web-process.ts'
import { formatHostPort } from '../config/dsh-web-config.ts'

export class DshWebConfigError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: DshWebConfigFieldError[] = [],
    readonly snapshot?: GatewayWebConfigSnapshot,
  ) {
    super(message)
    this.name = 'DshWebConfigError'
  }
}

export interface DshWebConfigRuntime {
  paths: DshWebFilePaths
  processEnv?: NodeJS.ProcessEnv
  webProcess?: WebProcessController
  /** 当前生效的上游地址，由控制逻辑在切换时同步更新。 */
  getUpstream: () => GatewayUpstream
  setUpstream: (target: GatewayUpstream) => void
  /** 上游切换或 DSH Web 重启后清理网关会话。 */
  onWebChanged?: () => void
  /** 构造 WebProcessOptions 的公共部分（命令、cwd、pid 文件等）。 */
  buildProcessOptions: (resolved: ResolvedDshWebConfig) => Omit<WebProcessOptions, 'args' | 'healthUrl'>
  /** 可注入的网卡地址集合（测试用）。 */
  availableHosts?: () => Set<string>
}

/** TLS 启用状态摘要（不包含证书/私钥内容）。 */
export interface DshWebTlsStatus {
  enabled: boolean
  ready: boolean
  /** 生效中的上游协议与健康检查地址来源。 */
  protocol: 'http' | 'https'
}

export async function readWebConfigSnapshot(runtime: DshWebConfigRuntime, web?: WebProcessSnapshot): Promise<GatewayWebConfigSnapshot> {
  const availableHosts = runtime.availableHosts?.()
  const configFile = await readDshWebConfigFile(runtime.paths.configPath)
  const { resolved } = await resolveDshWebConfigFromFiles({
    configPath: runtime.paths.configPath,
    envPath: runtime.paths.envPath,
    ...(runtime.processEnv === undefined ? {} : { processEnv: runtime.processEnv }),
    ...(availableHosts === undefined ? {} : { availableHosts }),
  })
  return {
    resolved,
    config: configFile.document,
    editable: runtime.webProcess !== undefined,
    hasConfig: Object.keys(configFile.document).some(key => key !== 'version'),
    tls: {
      enabled: resolved.tls,
      ready: resolved.tlsMaterialReady,
      protocol: resolved.tls && resolved.tlsMaterialReady ? 'https' : 'http',
    },
    tlsManaged: dshWebTlsPaths(runtime.paths.configPath),
    ...(web === undefined ? {} : { web }),
  }
}

function describeFields(fields: DshWebConfigFieldError[]): string {
  return fields.map(field => field.detail === undefined ? field.message : `${field.message}：${field.detail}`).join('；')
}

function healthUrlFor(resolved: Pick<ResolvedDshWebConfig, 'host' | 'port' | 'tls' | 'tlsMaterialReady'>): string {
  const scheme = resolved.tls && resolved.tlsMaterialReady ? 'https' : 'http'
  return `${scheme}://${formatHostPort(resolved.host, resolved.port)}/`
}

function upstreamFor(resolved: Pick<ResolvedDshWebConfig, 'host' | 'port' | 'tls' | 'tlsMaterialReady'>): GatewayUpstream {
  return {
    host: resolved.host,
    port: resolved.port,
    ...(resolved.tls && resolved.tlsMaterialReady ? { tls: true } : {}),
  }
}

function processOptionsFor(runtime: DshWebConfigRuntime, resolved: ResolvedDshWebConfig): WebProcessOptions {
  const tlsPaths = dshWebTlsPaths(runtime.paths.configPath)
  const useTls = resolved.tls && resolved.tlsMaterialReady
  return {
    ...runtime.buildProcessOptions(resolved),
    args: buildDshWebArgs({
      host: resolved.host,
      port: resolved.port,
      trustedHosts: resolved.trustedHostList,
      publicUrl: resolved.publicUrl,
      tls: useTls,
      tlsCert: useTls ? tlsPaths.certPath : undefined,
      tlsKey: useTls ? tlsPaths.keyPath : undefined,
    }),
    healthUrl: healthUrlFor(resolved),
  }
}

/** 读取当前解析结果（与快照读同一来源）。 */
async function resolveFromFiles(runtime: DshWebConfigRuntime): Promise<ResolvedDshWebConfig> {
  const availableHosts = runtime.availableHosts?.()
  return (await resolveDshWebConfigFromFiles({
    configPath: runtime.paths.configPath,
    envPath: runtime.paths.envPath,
    ...(runtime.processEnv === undefined ? {} : { processEnv: runtime.processEnv }),
    ...(availableHosts === undefined ? {} : { availableHosts }),
  })).resolved
}

export function createGatewayWebConfigControl(runtime: DshWebConfigRuntime): GatewayWebConfigControl {
  const read = async (): Promise<GatewayWebConfigSnapshot> => {
    const web = runtime.webProcess === undefined ? undefined : await runtime.webProcess.snapshot()
    return await readWebConfigSnapshot(runtime, web)
  }

  const apply = async (input: unknown): Promise<GatewayWebConfigSnapshot> => {
    const availableHosts = runtime.availableHosts?.() ?? systemHostAddresses()
    const tlsPaths = dshWebTlsPaths(runtime.paths.configPath)
    const previousTls = await readTlsMaterial(tlsPaths)
    const validation = validateDshWebConfigInput(input, {
      availableHosts,
      virtualAddresses: systemVirtualAddresses(),
      ...(previousTls.exists
        ? { existingTlsMaterial: { ...(previousTls.certPem === undefined ? {} : { certPem: previousTls.certPem }), ...(previousTls.keyPem === undefined ? {} : { keyPem: previousTls.keyPem }) } }
        : {}),
    })
    if (!validation.ok || validation.document === undefined) {
      throw new DshWebConfigError(400, 'invalid-dsh-web-config', describeFields(validation.errors), validation.errors, await read())
    }
    const nextDocument = validation.document
    const previousConfig = await readDshWebConfigFile(runtime.paths.configPath)
    const previousResolved = await resolveFromFiles(runtime)
    const previousUpstream = runtime.getUpstream()

    let wroteMaterial = false
    let removedMaterial = false
    const restoreMaterial = async (): Promise<void> => {
      if (previousTls.exists && previousTls.certPem !== undefined && previousTls.keyPem !== undefined) {
        if (wroteMaterial || removedMaterial) await writeTlsMaterial(tlsPaths, previousTls.certPem, previousTls.keyPem)
      } else if (wroteMaterial) {
        await removeTlsMaterial(tlsPaths)
      }
    }
    const restoreConfig = async (): Promise<void> => {
      if (previousConfig.exists && !previousConfig.corrupted) {
        await writeDshWebConfigFile(runtime.paths.configPath, previousConfig.document)
      } else {
        // 原来没有菜单文件（或损坏）：删除新文件，回退 env。
        await rm(runtime.paths.configPath, { force: true })
      }
    }

    try {
      // 先写证书（启用且本次携带新材料时），再写配置，最后按文件解析出实际生效参数。
      if (validation.tlsMaterial !== undefined && nextDocument.tls === true) {
        await writeTlsMaterial(tlsPaths, validation.tlsMaterial.certPem, validation.tlsMaterial.keyPem)
        wroteMaterial = true
      } else if (nextDocument.tls !== true && previousTls.exists) {
        await removeTlsMaterial(tlsPaths)
        removedMaterial = true
      }
      await writeDshWebConfigFile(runtime.paths.configPath, nextDocument)
    } catch (error: unknown) {
      await restoreMaterial().catch(() => undefined)
      await restoreConfig().catch(() => undefined)
      throw new DshWebConfigError(
        500,
        'dsh-web-config-write-failed',
        `保存 Web 参数失败：${error instanceof Error ? error.message : String(error)}`,
        [],
        await read(),
      )
    }
    const nextResolved = await resolveFromFiles(runtime)

    if (runtime.webProcess === undefined) {
      // 没有托管的 DSH Web（本地调试）：只持久化配置，下一次启动生效。
      runtime.setUpstream(upstreamFor(nextResolved))
      runtime.onWebChanged?.()
      return await read()
    }

    const nextProcessOptions = processOptionsFor(runtime, nextResolved)
    // 先切上游：新 DSH Web 在新地址（或 https）启动，会话也要按新权威重新换取。
    runtime.setUpstream(upstreamFor(nextResolved))
    runtime.onWebChanged?.()
    const result = await runtime.webProcess.reconfigure(nextProcessOptions)
    if (result.state !== 'error') {
      runtime.onWebChanged?.()
      return await readWebConfigSnapshot(runtime, result)
    }

    // 失败：恢复旧配置、旧证书、旧上游，并让控制器保持旧参数（reconfigure 已尝试恢复旧进程）。
    await restoreConfig().catch(() => undefined)
    await restoreMaterial().catch(() => undefined)
    runtime.setUpstream(previousUpstream)
    runtime.onWebChanged?.()
    const restoredOptions = processOptionsFor(runtime, previousResolved)
    if (runtime.webProcess.options.healthUrl !== restoredOptions.healthUrl || runtime.webProcess.options.args.join('\u0000') !== restoredOptions.args.join('\u0000')) {
      await runtime.webProcess.reconfigure(restoredOptions).catch(() => undefined)
    }
    const restored = await readWebConfigSnapshot(runtime, await runtime.webProcess.snapshot())
    throw new DshWebConfigError(
      422,
      'dsh-web-restart-failed',
      `保存未生效：新参数无法启动 DSH Web（${result.error ?? 'unknown error'}）；已恢复原配置与旧进程`,
      [],
      restored,
    )
  }

  return { read, apply }
}

/** 由已解析配置得到网关当前应使用的上游地址。 */
export function upstreamFromResolved(resolved: Pick<ResolvedDshWebConfig, 'host' | 'port' | 'tls' | 'tlsMaterialReady'>): GatewayUpstream {
  return upstreamFor(resolved)
}

/** TLS 状态出自解析结果的协议摘要（供日志或测试）。 */
export function tlsStatusOf(resolved: Pick<ResolvedDshWebConfig, 'tls' | 'tlsMaterialReady'>): DshWebTlsStatus {
  return {
    enabled: resolved.tls,
    ready: resolved.tlsMaterialReady,
    protocol: resolved.tls && resolved.tlsMaterialReady ? 'https' : 'http',
  }
}

export type { DshWebConfigSource, DshWebTlsMaterial, DshWebTlsPaths, DshWebEnvValues, DshWebConfigDocument }
export { WEB_CONTROL_CONFIG_PATH }
