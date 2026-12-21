/**
 * 插件宿主侧 SSE 会话封装。
 *
 * 所有流式路由统一经 `better-sse` 创建会话、推送事件与保活，不再手写
 * 响应头、`event:`/`data:` 帧或注释心跳。断开后的写入在这里收口为无操作，
 * 调用方不需要在每个 `push` 前重复判断连接状态。
 *
 * @module dsh-fnos/sse
 */

import { createSession, type Session } from 'better-sse'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** 会话保活与重连提示参数（毫秒）；传 `null` 关闭对应行为。 */
export interface FnosSseOptions {
  readonly keepAlive?: number | null
  readonly retry?: number | null
}

/** 一条打开的 SSE 连接。 */
export interface FnosSseConnection {
  /** 底层 better-sse 会话，供监听 `disconnected` 等事件。 */
  readonly session: Session
  /** 连接仍可写入：会话已连接且响应未结束、未销毁。 */
  readonly isOpen: boolean
  /** 推送一个命名事件；连接已关闭时静默忽略。 */
  push(event: string, data: unknown): void
  /** 正常结束响应；已结束或已销毁时无操作。 */
  close(): void
}

/** 插件流默认保活间隔：10 秒注释心跳，低于常见反向代理 60 秒空闲超时。 */
export const FNOS_SSE_KEEPALIVE_MS = 10_000
/** 建议浏览器重连间隔。 */
export const FNOS_SSE_RETRY_MS = 2_000

/**
 * 在已通过鉴权的路由内打开一个 SSE 会话。
 *
 * @param req - HTTP 请求。
 * @param res - HTTP 响应。
 * @param options - 可覆盖的保活/重连间隔。
 * @returns 统一写口；连接状态变化时 `isOpen` 实时反映。
 */
export async function openFnosSse(
  req: IncomingMessage,
  res: ServerResponse,
  options: FnosSseOptions = {},
): Promise<FnosSseConnection> {
  const session = await createSession(req, res, {
    keepAlive: options.keepAlive === undefined ? FNOS_SSE_KEEPALIVE_MS : options.keepAlive,
    retry: options.retry === undefined ? FNOS_SSE_RETRY_MS : options.retry,
  })
  return {
    session,
    get isOpen() {
      return session.isConnected && !res.writableEnded && !res.destroyed
    },
    push(event, data) {
      if (!session.isConnected || res.writableEnded || res.destroyed) return
      try {
        session.push(data, event)
      } catch {
        // 检查与写入之间连接刚好断开：SSE 是带内推送，丢掉这一帧即可。
      }
    },
    close() {
      if (!res.writableEnded && !res.destroyed) res.end()
    },
  }
}
