import type { Server } from 'node:http'
import type { PathAllowlistStore } from '../server/path-allowlist.js'
import type { WebProcessController, WebProcessSnapshot } from '../server/web-process.js'
import type { DshWebConfigDocument, DshWebConfigFieldError, ResolvedDshWebConfig } from '../config/dsh-web-config.ts'

/** 当前上游（DSH Web）地址。`tls` 为真时网关经 HTTPS 连接上游（自签证书不做 CA 校验）。 */
export interface GatewayUpstream {
  host: string
  port: number
  tls?: boolean
}

/**
 * 菜单保存 Web 参数时由网关执行的动作（FNOS-069）。
 *
 * `apply` 负责：校验输入 → 写 `dsh-web.json` → 切换上游 → 重启 DSH Web；
 * 失败时恢复旧配置与旧参数并抛出带 state/code 的错误。
 */
export interface GatewayWebConfigControl {
  /** 读取当前生效配置与每项来源。 */
  read: () => Promise<GatewayWebConfigSnapshot>
  /** 保存菜单输入（允许空字段 = 跟随环境变量默认）。 */
  apply: (input: unknown) => Promise<GatewayWebConfigSnapshot>
}

export interface GatewayWebConfigErrorField extends DshWebConfigFieldError {}

export interface GatewayWebConfigSnapshot {
  resolved: ResolvedDshWebConfig
  config: DshWebConfigDocument
  editable: boolean
  /** 菜单文件是否存在且至少保存了一个字段（界面用来区分「菜单配置」与「跟随默认」）。 */
  hasConfig?: boolean
  /** 最近一次切换的结果（running/error），由实现附加。 */
  web?: WebProcessSnapshot
  /** TLS 开关与托管材料就绪状态（不含证书/私钥内容）。 */
  tls?: { enabled: boolean, ready: boolean, protocol: 'http' | 'https' }
  /** 托管 TLS 材料的固定位置（由 dsh-web.json 所在目录决定，不含文件内容）。 */
  tlsManaged?: { directory: string, certPath: string, keyPath: string }
}

export interface GatewayOptions {
  socketPath: string
  gatewayPrefix: string
  upstreamHost: string
  upstreamPort: number
  /**
   * 网关自身 allowlist 事件流的 better-sse 保活间隔（毫秒）；`null` 关闭心跳。
   * 默认 `DEFAULT_SSE_KEEPALIVE_INTERVAL`（15 秒）。代理中的上游 SSE 不再由网关
   * 注入心跳，由生产者自行保活。
   */
  sseKeepaliveInterval?: number | null
  pathAllowlist?: PathAllowlistStore
  webProcess?: WebProcessController
  /** 动态上游（FNOS-069）：提供时替代 `upstreamHost/upstreamPort`。 */
  getUpstream?: () => GatewayUpstream
  /** 菜单保存 Web 参数的控制逻辑（FNOS-069）。 */
  webConfig?: GatewayWebConfigControl
  /**
   * 网关与本机 DSH Web 插件共享的内部令牌（TASK-101）。
   * 网关用它给代理请求签发身份信任标记，控制端点也据此区分本机插件与浏览器。
   * 未提供时：不签发信任标记，并拒绝所有需要内部令牌的特权控制操作。
   */
  internalToken?: string
}

export interface GatewayServer {
  server: Server
  close: () => Promise<void>
  /** 预热网关持有的 DSH 会话；DSH Web 启动后调用。 */
  warmSession: () => Promise<void>
  /** 丢弃网关持有的上游会话（上游地址切换或 DSH Web 重启后调用，FNOS-069）。 */
  resetSession: () => void
}
