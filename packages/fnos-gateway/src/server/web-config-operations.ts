/**
 * 网关 Web 参数异步保存操作表（FNOS-076-10）。
 *
 * 非网关直连页面经 DSH Web 宿主转发保存时，重启会先停止旧宿主；网关必须在
 * 停进程前把「已受理」交给旧宿主并让响应发出去，随后在后台完成校验、落盘与
 * 重启。最终结果保存在网关进程内，页面通过宿主轮询状态直到成功或失败。
 */
import { randomUUID } from 'node:crypto'
import type { GatewayWebConfigControl, GatewayWebConfigErrorField, GatewayWebConfigSnapshot } from '../types/gateway.js'
import { DshWebConfigError } from './web-config-control.js'

export type WebConfigOperationState = 'pending' | 'succeeded' | 'failed'

/** 一次异步保存的当前状态与最终结果（不包含提交的证书/私钥原文）。 */
export interface GatewayWebConfigOperation {
  readonly operationId: string
  readonly state: WebConfigOperationState
  /** 最终结果对应的 HTTP 状态：成功 200，失败为错误状态，等待中为 202。 */
  readonly status: number
  /** 成功或失败时回传的配置快照（成功时带 restarted:true）。 */
  readonly snapshot?: GatewayWebConfigSnapshot & { readonly restarted?: boolean }
  /** 失败时的错误码（与同步保存接口的 error 一致）。 */
  readonly error?: string
  readonly message?: string
  readonly fields?: GatewayWebConfigErrorField[]
}

/** 有界操作表：只保留最近完成的若干条，避免页面持续保存导致内存无限增长。 */
const DEFAULT_MAX_OPERATIONS = 32

export interface WebConfigOperations {
  /** 登记一条新的异步保存，返回初始 pending 记录；可传入调用方生成的不透明 id。 */
  begin: (operationId?: string) => GatewayWebConfigOperation
  /** 执行一条已登记的保存；永不 reject，结果写入操作表。 */
  run: (operationId: string, input: unknown) => Promise<void>
  /** 按不透明 id 读取当前记录。 */
  get: (operationId: string) => GatewayWebConfigOperation | undefined
}

function copyRecord(record: GatewayWebConfigOperation): GatewayWebConfigOperation {
  return {
    operationId: record.operationId,
    state: record.state,
    status: record.status,
    ...(record.snapshot === undefined ? {} : { snapshot: record.snapshot }),
    ...(record.error === undefined ? {} : { error: record.error }),
    ...(record.message === undefined ? {} : { message: record.message }),
    ...(record.fields === undefined ? {} : { fields: record.fields }),
  }
}

function failureOf(error: unknown): Pick<GatewayWebConfigOperation, 'status' | 'error' | 'message' | 'fields' | 'snapshot'> {
  if (error instanceof DshWebConfigError) {
    return {
      status: error.status,
      error: error.code,
      message: error.message,
      fields: error.fields,
      ...(error.snapshot === undefined ? {} : { snapshot: error.snapshot }),
    }
  }
  // 与同步接口未预期异常一致：500 + 可读 message，字段为空数组。
  return {
    status: 500,
    error: 'web-config-save-failed',
    message: error instanceof Error ? error.message : String(error),
    fields: [],
  }
}

export function createGatewayWebConfigOperations(
  control: GatewayWebConfigControl,
  options: { readonly maxOperations?: number } = {},
): WebConfigOperations {
  const max = Math.max(1, options.maxOperations ?? DEFAULT_MAX_OPERATIONS)
  const records = new Map<string, GatewayWebConfigOperation>()
  // 异步保存串行执行：写配置/证书与重启共用同一份文件与进程，并发 apply 可能互相覆盖；
  // 后来的操作保持 pending，等前一个完成后再运行。
  let queue: Promise<void> = Promise.resolve()

  /** 淘汰最早完成的记录（可保护刚完成、页面尚未读取的那一条）；pending 永不淘汰。 */
  const evict = (protectedId?: string): void => {
    while (records.size > max) {
      const oldestCompleted = [...records.values()].find(item => item.state !== 'pending' && item.operationId !== protectedId)
      if (oldestCompleted === undefined) break
      records.delete(oldestCompleted.operationId)
    }
  }

  return {
    begin: (requestedId?: string) => {
      // 新操作登记时先腾出名额；全部为 pending 时允许暂时超限，等有结果再收敛。
      while (records.size >= max) {
        const oldestCompleted = [...records.values()].find(item => item.state !== 'pending')
        if (oldestCompleted === undefined) break
        records.delete(oldestCompleted.operationId)
      }
      const record: GatewayWebConfigOperation = {
        operationId: requestedId ?? randomUUID(),
        state: 'pending',
        status: 202,
      }
      records.set(record.operationId, record)
      return copyRecord(record)
    },
    run: (operationId, input) => {
      const execute = async (): Promise<void> => {
        const current = records.get(operationId)
        if (current === undefined || current.state !== 'pending') return
        try {
          const result = await control.apply(input)
          records.set(operationId, {
            operationId,
            state: 'succeeded',
            status: 200,
            snapshot: { ...result, restarted: true },
          })
        } catch (error) {
          records.set(operationId, {
            operationId,
            state: 'failed',
            ...failureOf(error),
          })
        }
        // 不立刻淘汰刚完成的这一条，保证至少一次查询能读到结果；其余旧的已完成记录可淘汰。
        evict(operationId)
      }
      queue = queue.then(execute, execute)
      return queue
    },
    get: (operationId) => {
      const record = records.get(operationId)
      return record === undefined ? undefined : copyRecord(record)
    },
  }
}
