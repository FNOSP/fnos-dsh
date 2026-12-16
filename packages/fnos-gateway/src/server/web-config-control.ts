/**
 * 网关侧「Web 参数」控制逻辑（FNOS-069）：校验 → 写盘 → 切换上游 → 重启 DSH Web，
 * 失败时恢复旧配置与旧参数。由 `cli.ts` 用实际的上游与应用路径构造。
 */
import { rm } from 'node:fs/promises'
import {
  validateDshWebConfigInput,
  type DshWebConfigDocument,
  type DshWebConfigFieldError,
  type DshWebEnvValues,
  type ResolvedDshWebConfig,
} from '../config/dsh-web-config.ts'
import {
  readDshWebConfigFile,
  resolveDshWebConfigFromFiles,
  systemHostAddresses,
  writeDshWebConfigFile,
  type DshWebFilePaths,
} from '../config/dsh-web-files.ts'
import type { GatewayWebConfigControl, GatewayWebConfigSnapshot } from '../types/gateway.ts'
import { buildDshWebArgs } from '../config/dsh-web-args.ts'
import type { WebProcessController, WebProcessOptions, WebProcessSnapshot } from './web-process.ts'
import { WEB_CONTROL_CONFIG_PATH } from './web-process.ts'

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
  getUpstream: () => { host: string, port: number }
  setUpstream: (target: { host: string, port: number }) => void
  /** 上游切换或 DSH Web 重启后清理网关会话。 */
  onWebChanged?: () => void
  /** 构造 WebProcessOptions 的公共部分（命令、cwd、pid 文件等）。 */
  buildProcessOptions: (resolved: { host: string, port: number, trustedHostList: string[] }) => Omit<WebProcessOptions, 'args' | 'healthUrl'>
  /** 可注入的网卡地址集合（测试用）。 */
  availableHosts?: () => Set<string>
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
    ...(web === undefined ? {} : { web }),
  }
}

function describeFields(fields: DshWebConfigFieldError[]): string {
  return fields.map(field => field.detail === undefined ? field.message : `${field.message}：${field.detail}`).join('；')
}

export function createGatewayWebConfigControl(runtime: DshWebConfigRuntime): GatewayWebConfigControl {
  const read = async (): Promise<GatewayWebConfigSnapshot> => {
    const web = runtime.webProcess === undefined ? undefined : await runtime.webProcess.snapshot()
    return await readWebConfigSnapshot(runtime, web)
  }

  const apply = async (input: unknown): Promise<GatewayWebConfigSnapshot> => {
    const availableHosts = runtime.availableHosts?.() ?? systemHostAddresses()
    const validation = validateDshWebConfigInput(input, { availableHosts })
    if (!validation.ok || validation.document === undefined) {
      throw new DshWebConfigError(400, 'invalid-dsh-web-config', describeFields(validation.errors), validation.errors)
    }
    const nextDocument = validation.document
    const previousConfig = await readDshWebConfigFile(runtime.paths.configPath)
    const previousResolved = (await resolveDshWebConfigFromFiles({
      configPath: runtime.paths.configPath,
      envPath: runtime.paths.envPath,
      ...(runtime.processEnv === undefined ? {} : { processEnv: runtime.processEnv }),
      availableHosts,
    })).resolved
    const previousUpstream = runtime.getUpstream()

    // 先把新配置写入文件，再按文件解析（保证菜单值优先且字段缺失回退 env）。
    await writeDshWebConfigFile(runtime.paths.configPath, nextDocument)
    const nextResolved = (await resolveDshWebConfigFromFiles({
      configPath: runtime.paths.configPath,
      envPath: runtime.paths.envPath,
      ...(runtime.processEnv === undefined ? {} : { processEnv: runtime.processEnv }),
      availableHosts,
    })).resolved

    const restoreConfig = async (): Promise<void> => {
      if (previousConfig.exists && !previousConfig.corrupted) {
        await writeDshWebConfigFile(runtime.paths.configPath, previousConfig.document)
      } else {
        // 原来没有菜单文件（或损坏）：删除新文件，回退 env。
        await rm(runtime.paths.configPath, { force: true })
      }
    }

    if (runtime.webProcess === undefined) {
      // 没有托管的 DSH Web（本地调试）：只持久化配置，下一次启动生效。
      runtime.setUpstream({ host: nextResolved.host, port: nextResolved.port })
      runtime.onWebChanged?.()
      return await read()
    }

    const args = buildDshWebArgs({ host: nextResolved.host, port: nextResolved.port, trustedHosts: nextResolved.trustedHostList })
    const baseOptions = runtime.buildProcessOptions({ host: nextResolved.host, port: nextResolved.port, trustedHostList: nextResolved.trustedHostList })
    const nextProcessOptions: WebProcessOptions = {
      ...baseOptions,
      args,
      healthUrl: `http://${formatHealthAuthority(nextResolved.host, nextResolved.port)}/`,
    }

    // 先切上游：新 DSH Web 在新地址启动，会话也要按新权威重新换取。
    runtime.setUpstream({ host: nextResolved.host, port: nextResolved.port })
    runtime.onWebChanged?.()
    const result = await runtime.webProcess.reconfigure(nextProcessOptions)
    if (result.state !== 'error') {
      runtime.onWebChanged?.()
      return await readWebConfigSnapshot(runtime, result)
    }

    // 失败：恢复旧配置、旧上游，并让控制器保持旧参数（reconfigure 已尝试恢复旧进程）。
    await restoreConfig()
    runtime.setUpstream({ host: previousUpstream.host, port: previousUpstream.port })
    runtime.onWebChanged?.()
    // reconfigure 内部已恢复旧参数；如果连旧进程也没拉起来，至少保证控制器参数回到旧值。
    if (runtime.webProcess.options.healthUrl !== `http://${formatHealthAuthority(previousResolved.host, previousResolved.port)}/`) {
      await runtime.webProcess.reconfigure({
        ...runtime.buildProcessOptions({ host: previousResolved.host, port: previousResolved.port, trustedHostList: previousResolved.trustedHostList }),
        args: buildDshWebArgs({ host: previousResolved.host, port: previousResolved.port, trustedHosts: previousResolved.trustedHostList }),
        healthUrl: `http://${formatHealthAuthority(previousResolved.host, previousResolved.port)}/`,
      })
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

function formatHealthAuthority(host: string, port: number): string {
  return `${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${String(port)}`
}

/** 由已解析配置得到网关当前应使用的上游地址。 */
export function upstreamFromResolved(resolved: Pick<ResolvedDshWebConfig, 'host' | 'port'>): { host: string, port: number } {
  return { host: resolved.host, port: resolved.port }
}

export { WEB_CONTROL_CONFIG_PATH }
export type { DshWebConfigDocument, DshWebEnvValues }
