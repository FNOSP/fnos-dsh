/**
 * 授权流程的适配器模型。
 *
 * 来源适配器只负责把各家的 auth 配置映射成 AuthStep[]；
 * 执行器（CLI / MCP OAuth）负责推进步骤、提取 URL、轮询状态。
 *
 * @module dsh-connector/host/connectors/auth-flow
 */

/** 一个可执行的授权步骤。 */
export interface AuthStep {
  /** 稳定 id，用于 UI 展示与日志定位。 */
  id: string
  /** 实际执行命令。 */
  command: string
  /** 用户可读的步骤名称，例如「配置飞书应用」。 */
  label?: string
  /** 退出码为 0 时跳过本步骤。 */
  skipIf?: string
  /** 是否等待命令退出后再进入下一步（默认 true）。 */
  waitForExit?: boolean
}

/** 授权流程当前进度，供 UI/状态接口消费。 */
export interface AuthProgress {
  phase: 'idle' | 'running' | 'waiting-user' | 'authorized' | 'failed'
  /** 当前步骤，1-based；0 表示尚未开始。 */
  step: number
  total: number
  stepId?: string
  label?: string
  url?: string
  message?: string
}

/** 来源适配器产出的授权流程描述。 */
export interface AuthFlowDefinition {
  steps: AuthStep[]
}
