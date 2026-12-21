import { afterEach, describe, expect, it, vi } from 'vitest'
import { DependencyRepairRequestError, runDependencyRepairStreaming } from '../../src/client/services/dependency-repair-client.ts'

/** 构造可控的 SSE 响应：按给定分片逐块入队。 */
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

afterEach(() => vi.unstubAllGlobals())

describe('FNOS-074 依赖修复客户端 eventsource-parser', () => {
  it('跨分片、CRLF、注释心跳、多行 data 都能解析 log 与 result', async () => {
    const chunks = [
      ': heartbeat\r\n\r\n',
      'event: log\r\ndata: {"line":"第一行"}\r\n\r\n',
      'event: log\ndata: {"li',
      'ne":"跨分片"}\n\n',
      'event: result\ndata: {"ok":true,"steps":[{"id":"s1","status":"ok"}]}\n\n',
    ]
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(chunks)))
    const logs: string[] = []
    const result = await runDependencyRepairStreaming(line => logs.push(line))
    expect(logs).toEqual(['第一行', '跨分片'])
    expect(result).toEqual({ ok: true, steps: [{ id: 's1', status: 'ok' }] })
  })

  it('显式 error 事件抛出 DependencyRepairRequestError 并带 message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(['event: error\ndata: {"message":"boom"}\n\n'])))
    await expect(runDependencyRepairStreaming(() => undefined))
      .rejects.toMatchObject({ name: 'DependencyRepairRequestError', code: 'boom' })
  })

  it('缺少 result 时报 no-result', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(['event: log\ndata: {"line":"x"}\n\n'])))
    await expect(runDependencyRepairStreaming(() => undefined)).rejects.toBeInstanceOf(DependencyRepairRequestError)
    await expect(runDependencyRepairStreaming(() => undefined)).rejects.toMatchObject({ code: 'no-result' })
  })

  it('HTTP 错误用 JSON error 字段作为 code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })))
    await expect(runDependencyRepairStreaming(() => undefined)).rejects.toMatchObject({ code: 'forbidden', status: 403 })
  })
})
