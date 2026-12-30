/**
 * 「高级设置 → 代理」的宿主同源路由（FNOS-077）。
 *
 * - `GET /plugins/dsh-fnos/outbound-proxy`：返回当前托管配置与冲突的进程环境
 *   代理变量名（仅变量名，不回传值、不回传 `.env` 其它内容）。
 * - `PUT /plugins/dsh-fnos/outbound-proxy`：校验后把托管块写入 `$DSH_HOME/.env`
 *   （保留其它行、权限 `0600`、原子替换），返回保存后的配置。`proxyUrl` 为空
 *   表示移除托管块。
 *
 * 路由默认要求 DSH 登录态（WebServer 鉴权先于处理器），处理器内再校验同源。
 * 保存不会自动重启：上游只在 DSH Web 启动时读取 `.env`，页面据返回结果提示
 * 用户并复用既有的 `POST /plugins/dsh-fnos/web-actions/restart`。
 *
 * @module dsh-fnos/host/outbound-proxy-routes
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { isTrustedPluginRequest } from '@tnnevol/dsh-plugin-kit'
import { managementDenial } from './platform-session.ts'
import {
  FNOS_OUTBOUND_PROXY_ROUTE,
  validateOutboundProxyInput,
  type OutboundProxyConfig,
  type OutboundProxyErrorBody,
  type OutboundProxyFieldError,
  type OutboundProxySnapshot,
} from '../contracts/outbound-proxy-contract.ts'
import {
  outboundProxyEnvFile,
  outboundProxyPendingRestart,
  overriddenOutboundProxyEnv,
  readOutboundProxyConfig,
  writeOutboundProxyConfig,
} from './outbound-proxy-env.ts'

/** 保存请求体上限：代理地址 2 KiB + 最多 256 个绕过条目，远小于该值。 */
const MAX_BODY_BYTES = 64 * 1024

/** 路由可注入的依赖（测试用）。 */
export interface OutboundProxyRouteOptions {
  /** 进程环境；默认 `process.env`。可注入以验证继承代理变量提示。 */
  readonly env?: NodeJS.ProcessEnv
  /** 覆盖 `.env` 路径（测试用）；默认由 `DSH_HOME` 解析。 */
  readonly envFile?: string
}

function sendJson(res: ServerResponse, status: number, body: OutboundProxySnapshot | OutboundProxyErrorBody): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function readBody(req: IncomingMessage): Promise<{ readonly text: string, readonly tooLarge: boolean }> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk)
    total += buffer.length
    if (total > MAX_BODY_BYTES) return { text: '', tooLarge: true }
    chunks.push(buffer)
  }
  return { text: Buffer.concat(chunks).toString('utf8'), tooLarge: false }
}

function fieldErrorsMessage(fields: readonly OutboundProxyFieldError[]): string {
  const parts: string[] = []
  if (fields.some(field => field.field === 'proxyUrl')) parts.push('proxy URL must be http(s)://host[:port] with host')
  if (fields.some(field => field.field === 'noProxy')) parts.push('no-proxy entries must be host, .suffix, *.suffix, host:port or *')
  return parts.join('; ')
}

/**
 * 注册代理配置的同源读写路由（默认要求 DSH 登录态）。
 * @param ctx - 宿主上下文，需要 webServer。
 * @param options - 测试注入。
 */
export function registerOutboundProxyRoutes(ctx: Context, options: OutboundProxyRouteOptions = {}): void {
  const env = options.env ?? process.env
  const fileFor = (): string => options.envFile ?? outboundProxyEnvFile(env)

  const snapshotOf = (config: OutboundProxyConfig): OutboundProxySnapshot => ({
    available: true,
    config,
    overridden: overriddenOutboundProxyEnv(env, config),
    pendingRestart: outboundProxyPendingRestart(env, config),
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_OUTBOUND_PROXY_ROUTE,
    handler: async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      try {
        if (!isTrustedPluginRequest(req)) {
          sendJson(res, 403, { error: 'remote-web-origin-not-trusted' })
          return
        }
        if (req.method === 'GET') {
          const file = fileFor()
          const result = await readOutboundProxyConfig(file)
          if (!result.ok) {
            sendJson(res, 500, { error: 'outbound-proxy-read-failed' })
            return
          }
          sendJson(res, 200, snapshotOf(result.config))
          return
        }
        if (req.method !== 'PUT') {
          sendJson(res, 405, { error: 'method-not-allowed' })
          return
        }
        const denial = managementDenial(req, env)
        if (denial !== undefined) {
          sendJson(res, 403, { error: denial })
          return
        }
        const body = await readBody(req)
        if (body.tooLarge) {
          sendJson(res, 413, { error: 'outbound-proxy-body-too-large' })
          return
        }
        let parsed: unknown
        try {
          parsed = JSON.parse(body.text)
        } catch {
          sendJson(res, 400, { error: 'invalid-outbound-proxy', fields: [{ field: 'proxyUrl', code: 'invalid-proxy-url' }] })
          return
        }
        const validation = validateOutboundProxyInput(parsed)
        if (!validation.ok) {
          // 错误消息只说明规则，不含用户提交的代理 URL（可能带凭据）。
          const bodyError: OutboundProxyErrorBody = {
            error: 'invalid-outbound-proxy',
            fields: validation.fields,
            message: fieldErrorsMessage(validation.fields),
          }
          sendJson(res, 400, bodyError)
          return
        }
        const file = fileFor()
        try {
          await writeOutboundProxyConfig(file, validation.value)
        } catch (error) {
          // 只记录错误消息，不记录代理 URL 或 `.env` 内容。
          console.error('[dsh-fnos] unable to save outbound proxy', errorMessage(error))
          sendJson(res, 500, { error: 'outbound-proxy-write-failed' })
          return
        }
        sendJson(res, 200, snapshotOf(validation.value))
      } catch (error) {
        console.error('[dsh-fnos] outbound proxy route failed', errorMessage(error))
        if (!res.headersSent) sendJson(res, 500, { error: 'outbound-proxy-failed' })
      }
    },
  }), 'dsh-fnos: outbound proxy')
}
