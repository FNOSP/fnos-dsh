/**
 * 「Web 参数」菜单的契约（FNOS-069）。
 *
 * 菜单直接调用应用网关的控制接口读取与保存 DSH Web 运行参数：
 * - GET 返回当前生效值、每项来源与默认值；
 * - POST 由网关校验、写入 dsh-web.json 并按新参数重启 DSH Web，失败自动回退。
 *
 * 路径与网关侧 `WEB_CONTROL_CONFIG_PATH` 保持一致。
 */

export const FNOS_DSH_WEB_CONFIG_ROUTE = '/__fnos-gateway/control/web/config'

export type DshWebConfigSource = 'config' | 'env' | 'default'

export interface DshWebRuntimeDefaults {
  host: string
  port: number
  trustedHosts: string
}

export interface DshWebRuntimeSnapshot {
  host: string
  port: number
  trustedHosts: string
  sources: {
    host: DshWebConfigSource
    port: DshWebConfigSource
    trustedHosts: DshWebConfigSource
  }
  defaults: DshWebRuntimeDefaults
  warnings: string[]
}

export interface DshWebConfigSnapshotResponse {
  resolved: DshWebRuntimeSnapshot
  config: { webHost?: string, webPort?: number, trustedHosts?: string }
  editable: boolean
  hasConfig?: boolean
  web?: { state: 'running' | 'starting' | 'stopped' | 'error', pid?: number, error?: string }
  restarted?: boolean
}

export interface DshWebConfigFieldError {
  field: 'webHost' | 'webPort' | 'trustedHosts'
  code: string
  message: string
  detail?: string
}

export interface DshWebConfigSaveInput {
  webHost?: string
  webPort?: string
  trustedHosts?: string
}

export interface DshWebConfigSaveFailure {
  error: string
  message?: string
  fields?: DshWebConfigFieldError[]
  snapshot?: DshWebConfigSnapshotResponse
}

/** 判断给定值与提交值是否相等（仅用于测试与界面比较时的简单辅助）。 */
export function hasConfigValues(snapshot: DshWebConfigSnapshotResponse): boolean {
  return snapshot.hasConfig === true
}
