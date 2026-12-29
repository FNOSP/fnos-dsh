/**
 * 「Web 参数」菜单的契约（FNOS-069/070 / TASK-101）。
 *
 * 页面统一调用插件宿主同源代理；宿主在网关模式下经本机套接字调用应用网关的
 * 控制接口（携带内部令牌与已验证的平台身份头），读取或保存 DSH Web 运行参数：
 * - GET 返回当前生效值、每项来源与默认值；
 * - POST 由网关校验、写入 dsh-web.json 并按新参数重启 DSH Web，失败自动回退。
 *
 * 这里是网关快照的独立镜像（插件不直接依赖网关源码），新增字段时须与
 * `packages/fnos-gateway` 的 `ResolvedDshWebConfig` / 快照类型保持一致。
 *
 * 路径与网关侧 `WEB_CONTROL_CONFIG_PATH` 保持一致。
 */

export const FNOS_DSH_WEB_CONFIG_ROUTE = '/__fnos-gateway/control/web/config'

/**
 * 插件宿主侧的 Web 参数读取/保存代理路由（默认要求 DSH 登录态与同源）。
 *
 * 浏览器不再直接请求应用网关的 `/__fnos-gateway/...` 控制接口。宿主路由在网关
 * 模式下经本机套接字转发读取/保存，保存要求经 fnOS 统一网关验证的管理员会话；
 * 缺少可信平台身份或网关不可达时返回当前运行值与磁盘配置组成的只读快照。
 */
export const FNOS_DSH_WEB_CONFIG_PROXY_ROUTE = '/plugins/dsh-fnos/web-config'

/** `runtime` 表示本地回退时来自当前 DSH Web 监听器的真实运行值。 */
export type DshWebConfigSource = 'config' | 'env' | 'default' | 'runtime'

/** 上次保存的 TLS 证书来源：从电脑上传，或从 NAS 授权目录选择。 */
export type DshWebTlsSource = 'upload' | 'nas'

export interface DshWebRuntimeDefaults {
  host: string
  port: number
  trustedHosts: string
  /** 对外公布的访问地址默认值（未保存菜单配置时的生效值），'' 表示未设置。 */
  publicUrl: string
  /** 默认是否启用 TLS（托管证书的 HTTPS 监听）。 */
  tls: boolean
}

export interface DshWebRuntimeSnapshot {
  host: string
  port: number
  trustedHosts: string
  /** 对外公布的访问地址（`--public-url`），'' 表示未设置；只影响公布链接，不增加信任。 */
  publicUrl: string
  /** 是否请求启用托管证书的 HTTPS 监听。 */
  tls: boolean
  /** 托管证书与私钥是否就绪；`tls` 为真但它为假时 DSH Web 仍以 HTTP 启动。 */
  tlsMaterialReady: boolean
  sources: {
    host: DshWebConfigSource
    port: DshWebConfigSource
    trustedHosts: DshWebConfigSource
    publicUrl: DshWebConfigSource
    tls: DshWebConfigSource
  }
  defaults: DshWebRuntimeDefaults
  warnings: string[]
}

/** 菜单保存的配置文档（`dsh-web.json`），仅镜像界面会用到的字段。 */
export interface DshWebConfigDocumentView {
  webHost?: string
  webPort?: number
  trustedHosts?: string
  /** 用户显式保存过完整可信列表：解析时不再自动补入探测到的网段。 */
  trustedHostsExplicit?: boolean
  publicUrl?: string
  tls?: boolean
  /** 上次保存的 TLS 证书来源；仅在 `tls: true` 时持久化。 */
  tlsSource?: DshWebTlsSource
}

/** TLS 开关与托管材料就绪状态（不含证书/私钥内容）。 */
export interface DshWebTlsStatus {
  enabled: boolean
  ready: boolean
  protocol: 'http' | 'https'
}

/** 托管 TLS 证书/私钥的固定位置（不含 PEM 内容）。 */
export interface DshWebTlsManagedPaths {
  directory: string
  certPath: string
  keyPath: string
}

export interface DshWebConfigSnapshotResponse {
  resolved: DshWebRuntimeSnapshot
  config: DshWebConfigDocumentView
  editable: boolean
  hasConfig?: boolean
  tls?: DshWebTlsStatus
  tlsManaged?: DshWebTlsManagedPaths
  web?: { state: 'running' | 'starting' | 'stopped' | 'error', pid?: number, error?: string }
  restarted?: boolean
}

export interface DshWebConfigFieldError {
  field: 'webHost' | 'webPort' | 'trustedHosts' | 'publicUrl' | 'tls'
  code: string
  message: string
  detail?: string
}

export interface DshWebConfigSaveInput {
  webHost?: string
  webPort?: string | number
  trustedHosts?: string
  publicUrl?: string
  tls?: boolean
  /** 启用 TLS 时的证书来源；关闭 TLS 时不提交。 */
  tlsSource?: DshWebTlsSource
  /** PEM 证书文本；仅本次更换 TLS 材料时与 `tlsKeyPem` 成对提交，不入库、不回显。 */
  tlsCertPem?: string
  /** PEM 私钥文本；仅本次更换 TLS 材料时与 `tlsCertPem` 成对提交，不落日志、不回显。 */
  tlsKeyPem?: string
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
