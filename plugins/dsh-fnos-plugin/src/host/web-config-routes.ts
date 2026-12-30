/**
 * 「Web 参数」菜单的宿主同源代理路由（FNOS-076 / TASK-101）。
 *
 * 页面统一调用本路由 `/plugins/dsh-fnos/web-config`：
 *
 * 1. 进程继承了 `GATEWAY_SOCKET` 时经本机 Unix 套接字访问网关控制接口。
 *    管理员权限只认平台可信会话：请求须由 fnOS 统一网关转发、携带完整
 *    `X-Trim-*` 身份且 `X-Trim-Isadmin: true`，并带有网关代理写入的内部信任
 *    标记；插件不再伪造 `x-trim-isadmin`。普通用户或直连 DSH Web 的伪造身份头
 *    一律 403。GET 读取在可信平台登录态下转发网关快照，缺少可信身份时降级为
 *    本地只读快照；POST 先回 202 与 operationId，响应发出后再带内部令牌与平台
 *    身份头触发网关异步保存（FNOS-076-10）。
 * 2. 没有网关套接字（本地独立 `dsh web`）时，GET 从本机配置文件与环境解析只读
 *    快照；POST 在本地校验写盘，独立 `dsh web` 会自重启（FNOS-076），否则提示
 *    下次启动生效。
 *
 * 路由默认要求 DSH 登录态（WebServer 鉴权先于处理器），处理器内再校验同源。
 *
 * @module dsh-fnos/host/web-config-routes
 */

import { randomUUID } from 'node:crypto'
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { isTrustedPluginRequest, resolvePluginRequestAccess } from '@tnnevol/dsh-plugin-kit'
import {
  FNOS_DSH_WEB_CONFIG_PROXY_ROUTE,
  FNOS_DSH_WEB_CONFIG_ROUTE,
  type DshWebConfigDocumentView,
  type DshWebConfigSaveFailure,
  type DshWebConfigSnapshotResponse,
  type DshWebConfigSource,
} from '../contracts/dsh-web-contract.ts'
import {
  resolveDshWebConfigFromFilesSync,
  systemHostAddresses,
  systemVirtualAddresses,
  writeDshWebConfigFile,
  type DshWebFilePaths,
} from '../../../../packages/fnos-gateway/src/config/dsh-web-files.ts'
import {
  validateDshWebConfigInput,
  type DshWebConfigDocument,
} from '../../../../packages/fnos-gateway/src/config/dsh-web-config.ts'
import { dshWebTlsPaths, readTlsMaterial, removeTlsMaterial, writeTlsMaterial } from '../../../../packages/fnos-gateway/src/config/dsh-web-tls.ts'
import { buildDshWebArgs } from '../../../../packages/fnos-gateway/src/config/dsh-web-args.ts'
import { isStandaloneDshWebProcess, localRestartSpecFrom, spawnLocalRestartHelper, type LocalRestartSpec } from './local-web-restart.ts'
import { controlTokenHeaders, platformIdentityHeaders } from './platform-session.ts'

const DEFAULT_GATEWAY_PREFIX = '/app/fn-deepseek-harness'
/** 网关 GET 转发超时：控制接口只读快照，应很快返回。 */
const DEFAULT_GET_TIMEOUT_MS = 5000
/** 网关 POST 转发超时：保存会重启 DSH Web，网关自身健康检查上限 120 秒。 */
const DEFAULT_SAVE_TIMEOUT_MS = 150_000
/** 保存请求体上限：与网关一致，容纳最多两份 128 KiB PEM 的 JSON 转义。 */
const MAX_BODY_BYTES = 512 * 1024
/** 转发响应体上限：快照与失败快照都远小于该值。 */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
/**
 * 先给页面返回 202，再经套接字触发网关异步保存；留一点时间让响应先发出，
 * 参考 web-actions-routes 的 GATEWAY_DISPATCH_DELAY_MS。
 */
const GATEWAY_DISPATCH_DELAY_MS = 120
/** 异步保存操作的查询超时：单次状态读取应很快返回。 */
const DEFAULT_OPERATION_TIMEOUT_MS = 5000
/** 宿主持有的本地操作记录上限（仅记录尚未触发成功或触发失败的保存）。 */
const MAX_LOCAL_OPERATIONS = 32

/** 宿主路由可注入的依赖（测试用）。 */
export interface WebConfigRouteOptions {
  readonly env?: NodeJS.ProcessEnv
  /** 覆盖网关转发超时（毫秒）。 */
  readonly getTimeoutMs?: number
  readonly saveTimeoutMs?: number
  /** 覆盖异步保存触发前的延迟（毫秒，测试用）。 */
  readonly dispatchDelayMs?: number
  /** 覆盖异步保存操作 id 生成（测试用）。 */
  readonly createOperationId?: () => string
  /** 覆盖操作状态查询超时（毫秒）。 */
  readonly operationTimeoutMs?: number
  /** 覆盖网关套接字路径；传空字符串强制走本地只读快照。 */
  readonly gatewaySocket?: string
  /** 覆盖网关前缀。 */
  readonly gatewayPrefix?: string
  /** 覆盖本地解析的配置文件路径。 */
  readonly configPath?: string
  readonly envPath?: string
  /** 覆盖当前 DSH Web 监听器事实（测试用）。 */
  readonly webServer?: { readonly host?: string | undefined, readonly port?: number | undefined }
  /** DSH profile 目录；非网关环境用它兜底 gateway/dsh-web.json。 */
  readonly profileDirectory?: string
  /** 覆盖进程参数（测试用）。 */
  readonly argv?: readonly string[]
  /** 覆盖本地重启所需的退出/助手函数（测试用）。 */
  readonly requestExit?: (code: number) => void
  readonly spawnHelper?: (spec: LocalRestartSpec) => Promise<void>
  /** 覆盖“本机网卡地址”集合（测试用）。 */
  readonly availableHosts?: ReadonlySet<string>
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 与网关 CLI 的 `normalizePrefix` 口径一致：空或 `/` 表示无前缀。 */
function normalizeGatewayPrefix(value: string | undefined): string {
  const trimmed = (value ?? '').trim()
  if (trimmed === '' || trimmed === '/') return ''
  return '/' + trimmed.replace(/^\/+|\/+$/gu, '')
}

function gatewayPath(prefix: string, path: string): string {
  return prefix === '' ? path : `${prefix}${path}`
}

/** 读取宿主请求体（带大小上限）。超过上限时错误码为 `body-too-large`。 */
export async function readWebConfigBody(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk as Buffer)
    size += buffer.length
    if (size > limit) throw new Error('body-too-large')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

interface GatewayReply {
  readonly status: number
  readonly body: string
}

/** 经本机网关套接字转发一次 Web 参数请求；extraHeaders 是已验证的平台身份头或内部令牌头。 */
function forwardToGateway(
  socketPath: string,
  path: string,
  method: 'GET' | 'POST',
  body: Buffer | undefined,
  timeoutMs: number,
  extraHeaders: Readonly<Record<string, string>> = {},
): Promise<GatewayReply> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      accept: 'application/json',
      'x-requested-with': 'fetch',
      ...extraHeaders,
    }
    if (method === 'POST') {
      headers['content-type'] = 'application/json'
    }
    if (body !== undefined) headers['content-length'] = String(body.length)
    const request = httpRequest({ socketPath, path, method, headers }, (response) => {
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          request.destroy()
          reject(new Error('gateway-response-too-large'))
          return
        }
        chunks.push(chunk)
      })
      response.on('error', reject)
      response.on('end', () => {
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
      })
    })
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error('gateway-control-timeout'))
    })
    request.on('error', reject)
    if (body !== undefined) request.write(body)
    request.end()
  })
}

/** 只挑选界面会用到的文档字段，避免把未知字段透给客户端。 */
function toDocumentView(document: DshWebConfigDocument): DshWebConfigDocumentView {
  return {
    ...(document.webHost === undefined ? {} : { webHost: document.webHost }),
    ...(document.webPort === undefined ? {} : { webPort: document.webPort }),
    ...(document.trustedHosts === undefined ? {} : { trustedHosts: document.trustedHosts }),
    ...(document.trustedHostsExplicit === true ? { trustedHostsExplicit: true } : {}),
    ...(document.publicUrl === undefined ? {} : { publicUrl: document.publicUrl }),
    ...(document.tls === true ? { tls: true } : {}),
    ...(document.tls === true && (document.tlsSource === 'upload' || document.tlsSource === 'nas') ? { tlsSource: document.tlsSource } : {}),
  }
}

/** 当前 DSH Web 监听器事实：取 WebServer 暴露的 host/port（未监听时缺省）。 */
function listenerFacts(options: WebConfigRouteOptions, ctx: Context): { host?: string, port?: number } {
  const source = options.webServer ?? (ctx.webServer as unknown as { host?: string, port?: number } | undefined)
  const host = typeof source?.host === 'string' && source.host.length > 0 ? source.host : undefined
  const port = typeof source?.port === 'number' && Number.isInteger(source.port) && source.port > 0 ? source.port : undefined
  return {
    ...(host === undefined ? {} : { host }),
    ...(port === undefined ? {} : { port }),
  }
}

/** 解析本地配置路径：TRIM 运行时优先，DSH profile 兜底。 */
function localConfigPaths(options: WebConfigRouteOptions, env: NodeJS.ProcessEnv): DshWebFilePaths {
  const runtimeDir = env.TRIM_PKGVAR?.trim() ?? ''
  const profile = options.profileDirectory?.trim() ?? ''
  const base = runtimeDir !== '' ? runtimeDir : profile
  return {
    configPath: options.configPath ?? (env.GATEWAY_DSH_WEB_CONFIG?.trim() || (base === '' ? '' : join(base, 'gateway', 'dsh-web.json'))),
    envPath: options.envPath ?? (env.GATEWAY_DSH_WEB_ENV?.trim() || (base === '' ? '' : join(base, 'dsh-web.env'))),
  }
}

/** 解析本地只读快照。 */
export function readLocalWebConfigSnapshot(options: WebConfigRouteOptions, ctx: Context): DshWebConfigSnapshotResponse {
  const env = options.env ?? process.env
  const paths = localConfigPaths(options, env)
  const files = resolveDshWebConfigFromFilesSync({
    ...(paths.configPath === '' ? {} : { configPath: paths.configPath }),
    ...(paths.envPath === '' ? {} : { envPath: paths.envPath }),
    processEnv: env,
    availableHosts: options.availableHosts ?? systemHostAddresses(),
  })
  const resolved = { ...files.resolved }
  // 网关解析模型的来源枚举不含 runtime；回退快照的实时运行值用插件契约的扩展枚举表达。
  const sources: Record<keyof typeof resolved.sources, DshWebConfigSource> = { ...resolved.sources }
  const listener = listenerFacts(options, ctx)
  // 菜单配置未固定监听地址/端口时，以当前实际监听的 DSH Web 为准（本地独立 dsh web 的启动参数才是真相）。
  if (sources.host !== 'config' && listener.host !== undefined) {
    resolved.host = listener.host
    sources.host = 'runtime'
  }
  if (sources.port !== 'config' && listener.port !== undefined) {
    resolved.port = listener.port
    sources.port = 'runtime'
  }
  return {
    resolved: { ...resolved, sources },
    config: toDocumentView(files.resolved.config),
    editable: paths.configPath !== '',
    hasConfig: Object.keys(files.resolved.config).some(key => key !== 'version'),
    tls: {
      enabled: resolved.tls,
      ready: resolved.tlsMaterialReady,
      protocol: resolved.tls && resolved.tlsMaterialReady ? 'https' : 'http',
    },
    ...(paths.configPath === '' ? {} : { tlsManaged: dshWebTlsPaths(paths.configPath) }),
  }
}

/**
 * 注册 Web 参数宿主代理路由（默认要求 DSH 登录态）。
 * @param ctx - 宿主上下文，需要 webServer。
 * @param options - 测试注入。
 */
/** 用保存后的配置重建本地 DSH Web 启动参数；保留当前命令前缀，只替换 web 段参数。 */
function nextWebArgv(currentArgv: readonly string[], resolved: ReturnType<typeof resolveDshWebConfigFromFilesSync>['resolved'], configPath: string): string[] {
  const webIndex = currentArgv.indexOf('web')
  const prefix = webIndex >= 0
    ? currentArgv.slice(0, webIndex + 1)
    : [currentArgv[0] ?? process.execPath, currentArgv[1] ?? '', 'web']
  const tlsPaths = dshWebTlsPaths(configPath)
  const useTls = resolved.tls && resolved.tlsMaterialReady
  const generated = buildDshWebArgs({
    host: resolved.host,
    port: resolved.port,
    trustedHosts: resolved.trustedHostList,
    publicUrl: resolved.publicUrl,
    tls: useTls,
    tlsCert: useTls ? tlsPaths.certPath : undefined,
    tlsKey: useTls ? tlsPaths.keyPath : undefined,
  })
  return [...prefix, ...generated.slice(1)]
}

/**
 * 非网关本地保存：写 dsh-web.json（和可选 TLS 材料），再按新参数自重启。
 * DSH Desktop 不是独立 `dsh web` 进程，无法自动退出重启；此时仍保存配置并返回
 * `restarted:false`，由下一次启动生效。
 */
async function applyLocalWebConfig(
  options: WebConfigRouteOptions,
  env: NodeJS.ProcessEnv,
  ctx: Context,
  rawBody: Buffer,
): Promise<DshWebConfigSnapshotResponse> {
  const paths = localConfigPaths(options, env)
  if (paths.configPath === '') {
    throw Object.assign(new Error('没有可写的本地 DSH Web 配置目录'), { status: 503, code: 'web-config-readonly' })
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody.toString('utf8')) as unknown
  }
  catch {
    throw Object.assign(new Error('请求体必须是 JSON 对象'), { status: 400, code: 'invalid-dsh-web-config', fields: [] })
  }
  const tlsPaths = dshWebTlsPaths(paths.configPath)
  const previousTls = await readTlsMaterial(tlsPaths)
  const validation = validateDshWebConfigInput(parsed, {
    availableHosts: options.availableHosts ?? systemHostAddresses(),
    virtualAddresses: systemVirtualAddresses(),
    ...(previousTls.exists && previousTls.certPem !== undefined && previousTls.keyPem !== undefined
      ? { existingTlsMaterial: { certPem: previousTls.certPem, keyPem: previousTls.keyPem } }
      : {}),
  })
  if (!validation.ok || validation.document === undefined) {
    throw Object.assign(new Error('Web 参数校验失败'), {
      status: 400,
      code: 'invalid-dsh-web-config',
      fields: validation.errors,
    })
  }
  try {
    if (validation.document.tls === true && validation.tlsMaterial !== undefined) {
      await writeTlsMaterial(tlsPaths, validation.tlsMaterial.certPem, validation.tlsMaterial.keyPem)
    }
    else if (validation.document.tls !== true && previousTls.exists) {
      await removeTlsMaterial(tlsPaths)
    }
    await writeDshWebConfigFile(paths.configPath, validation.document)
  }
  catch (error) {
    throw Object.assign(new Error(`保存 Web 参数失败：${errorMessage(error)}`), { status: 500, code: 'dsh-web-config-write-failed', fields: [] })
  }
  const files = resolveDshWebConfigFromFilesSync({
    configPath: paths.configPath,
    envPath: paths.envPath,
    processEnv: env,
    availableHosts: systemHostAddresses(),
  })
  const snapshot = readLocalWebConfigSnapshot({ ...options, configPath: paths.configPath, envPath: paths.envPath }, ctx)
  const argv = options.argv ?? process.argv
  const standalone = isStandaloneDshWebProcess({ argv })
  if (!standalone) return { ...snapshot, restarted: false }
  const server = options.webServer ?? (ctx.webServer as unknown as { host?: string, port?: number })
  const spec = localRestartSpecFrom(server, { argv: nextWebArgv(argv, files.resolved, paths.configPath) })
  if (spec === undefined) return { ...snapshot, restarted: false }
  const spawnHelper = options.spawnHelper ?? spawnLocalRestartHelper
  await spawnHelper(spec)
  const exit = options.requestExit ?? ctx.get('appExit') as ((code: number) => void) | undefined
  if (typeof exit === 'function') setTimeout(exit, 30, 0)
  return { ...snapshot, restarted: true }
}

export function registerWebConfigRoutes(ctx: Context, options: WebConfigRouteOptions = {}): void {
  const env = options.env ?? process.env
  const getTimeoutMs = options.getTimeoutMs ?? DEFAULT_GET_TIMEOUT_MS
  const saveTimeoutMs = options.saveTimeoutMs ?? DEFAULT_SAVE_TIMEOUT_MS
  const gatewaySocket = (options.gatewaySocket ?? env.GATEWAY_SOCKET)?.trim() ?? ''
  const prefix = normalizeGatewayPrefix(options.gatewayPrefix ?? env.GATEWAY_PREFIX ?? DEFAULT_GATEWAY_PREFIX)
  const gatewayConfigPath = gatewayPath(prefix, FNOS_DSH_WEB_CONFIG_ROUTE)
  const gatewayAsyncPath = `${gatewayConfigPath}/async`
  const gatewayOperationPath = `${gatewayConfigPath}/operation`
  const dispatchDelayMs = options.dispatchDelayMs ?? GATEWAY_DISPATCH_DELAY_MS
  const operationTimeoutMs = options.operationTimeoutMs ?? DEFAULT_OPERATION_TIMEOUT_MS
  const createOperationId = options.createOperationId ?? randomUUID
  /** 网关触发失败（不可达/拒绝）的本地记录：新宿主进程不继承，查询时以网关结果为准。 */
  const localOperations = new Map<string, GatewayOperationRecord>()

  const rememberLocal = (record: GatewayOperationRecord): void => {
    localOperations.set(record.operationId, record)
    while (localOperations.size > MAX_LOCAL_OPERATIONS) {
      const oldest = localOperations.keys().next().value
      if (oldest === undefined) break
      localOperations.delete(oldest)
    }
  }

  /** 响应发出后触发网关异步保存；网关不可达/拒绝时在本地记录失败供页面读取。 */
  const dispatchGatewaySave = (operationId: string, body: Buffer, authHeaders: Readonly<Record<string, string>>): void => {
    void forwardToGateway(gatewaySocket, `${gatewayAsyncPath}?operation=${encodeURIComponent(operationId)}`, 'POST', body, saveTimeoutMs, authHeaders).then((reply) => {
      if (reply.status === 202) {
        // 网关已受理：后续以网关状态为准，避免旧宿主缓存遮蔽最终结果。
        localOperations.delete(operationId)
        return
      }
      let parsed: Record<string, unknown> = {}
      try {
        const value = reply.body === '' ? undefined : JSON.parse(reply.body) as unknown
        if (typeof value === 'object' && value !== null && !Array.isArray(value)) parsed = value as Record<string, unknown>
      } catch { /* 非 JSON 响应按状态码给出可读失败。 */ }
      rememberLocal({
        operationId,
        state: 'failed',
        status: reply.status >= 400 ? reply.status : 503,
        error: typeof parsed.error === 'string' ? parsed.error : 'web-config-dispatch-failed',
        message: typeof parsed.message === 'string' ? parsed.message : `fnOS 网关未受理 Web 参数保存（HTTP ${String(reply.status)}）`,
        ...(Array.isArray(parsed.fields) ? { fields: parsed.fields as DshWebConfigSaveFailure['fields'] } : {}),
        ...(isGatewaySnapshot(parsed.snapshot) ? { snapshot: parsed.snapshot as DshWebConfigSnapshotResponse } : {}),
      })
    }).catch((error: unknown) => {
      rememberLocal({
        operationId,
        state: 'failed',
        status: 503,
        error: 'web-config-unavailable',
        message: `fnOS 网关控制接口不可用：${errorMessage(error)}`,
      })
    })
  }

  /** 查询一次异步保存的最终/等待状态：本地分派失败优先，否则转发网关。 */
  const queryOperation = async (operationId: string, res: ServerResponse, authHeaders: Readonly<Record<string, string>>): Promise<void> => {
    const local = localOperations.get(operationId)
    if (local !== undefined) {
      sendJson(res, 200, local)
      return
    }
    try {
      const reply = await forwardToGateway(gatewaySocket, `${gatewayOperationPath}?id=${encodeURIComponent(operationId)}`, 'GET', undefined, operationTimeoutMs, authHeaders)
      if (reply.status === 200) {
        let parsed: unknown
        try { parsed = JSON.parse(reply.body) as unknown } catch { parsed = undefined }
        if (isOperationRecord(parsed)) {
          sendJson(res, 200, parsed)
          return
        }
        sendJson(res, 503, {
          error: 'web-config-operation-unavailable',
          retryable: true,
          message: 'fnOS 网关返回了无法解析的保存操作状态',
        } satisfies DshWebConfigSaveFailure & { retryable: true })
        return
      }
      if (reply.status === 404) {
        sendJson(res, 404, { error: 'web-config-operation-not-found' })
        return
      }
      sendJson(res, 503, {
        error: 'web-config-operation-unavailable',
        retryable: true,
        message: `fnOS 网关暂时无法查询保存结果（HTTP ${String(reply.status)}）`,
      } satisfies DshWebConfigSaveFailure & { retryable: true })
    } catch (error) {
      sendJson(res, 503, {
        error: 'web-config-operation-unavailable',
        retryable: true,
        message: `fnOS 网关控制接口不可用：${errorMessage(error)}`,
      } satisfies DshWebConfigSaveFailure & { retryable: true })
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_DSH_WEB_CONFIG_PROXY_ROUTE,
    handler: async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      if (!isTrustedPluginRequest(req)) {
        sendJson(res, 403, { error: 'remote-web-origin-not-trusted' })
        return
      }
      const method = req.method
      if (method !== 'GET' && method !== 'POST') {
        sendJson(res, 405, { error: 'method-not-allowed' })
        return
      }

      // TASK-103：按请求实际通道授权。只有带有效网关信任标记的请求才采信平台身份；
      // 反向代理/直连 DSH Web/本地独立 dsh web 以 DSH 登录态作为实例所有者。
      const access = resolvePluginRequestAccess(req, env)
      const identity = access.identity
      const platformAdmin = access.platformAdmin
      const identityHeaders = identity === undefined ? {} : platformIdentityHeaders(identity)
      // 网关通道转发已验证的平台身份与内部令牌；所有者通道只带内部令牌，
      // 绝不把客户端自设的 X-Trim-* 带给网关控制面。
      const privilegedHeaders = access.channel === 'gateway' && identity !== undefined
        ? { ...identityHeaders, ...controlTokenHeaders(env) }
        : controlTokenHeaders(env)

      if (method === 'POST') {
        // 经 fnOS 统一网关的请求要求完整平台身份且为管理员；非网关请求为实例所有者。
        if (access.channel === 'gateway') {
          if (identity === undefined) {
            sendJson(res, 403, { error: 'platform-session-required', message: '需要经 fnOS 统一网关验证的完整平台身份' })
            return
          }
          if (!platformAdmin) {
            sendJson(res, 403, { error: 'administrator-required', message: '需要经 fnOS 统一网关验证的管理员会话' })
            return
          }
        }
        let body: Buffer
        try {
          body = await readWebConfigBody(req)
        } catch (error) {
          sendJson(res, errorMessage(error) === 'body-too-large' ? 413 : 400, errorMessage(error) === 'body-too-large'
            ? { error: 'payload-too-large', message: '请求体过大，证书与私钥单份不能超过 128 KB' }
            : { error: 'invalid-request-body' })
          return
        }
        if (gatewaySocket === '') {
          try {
            const snapshot = await applyLocalWebConfig(options, env, ctx, body)
            sendJson(res, snapshot.restarted === true ? 202 : 200, snapshot)
          }
          catch (error) {
            const detail = error as { status?: number, code?: string, fields?: unknown }
            sendJson(res, detail.status ?? 500, {
              error: detail.code ?? 'web-config-save-failed',
              message: errorMessage(error),
              ...(Array.isArray(detail.fields) ? { fields: detail.fields } : {}),
            } satisfies DshWebConfigSaveFailure)
          }
          return
        }
        // FNOS-076-10：不能同步等待网关保存完成——网关会先停止当前 DSH Web，
        // 也就是承载本请求的宿主进程。先生成可查询的 operationId 并回 202，
        // 响应发出后再触发网关后台保存，页面轮询最终结果。
        const operationId = createOperationId()
        sendJson(res, 202, { ok: true, accepted: true, operationId, action: 'gateway-async' })
        // 等 202 真正刷到内核/反向代理后再触发重启，而不是仅排队发送。
        // finish 之前客户端就断开（或反向代理关连接）时仍在 close 后触发，避免保存丢失。
        let dispatched = false
        const dispatch = (): void => {
          if (dispatched) return
          dispatched = true
          setTimeout(() => { dispatchGatewaySave(operationId, body, privilegedHeaders) }, dispatchDelayMs)
        }
        if (res.writableFinished) dispatch()
        else {
          res.once('finish', dispatch)
          res.once('close', dispatch)
        }
        return
      }

      // GET ?operation=<id>：查询一次异步保存的最终结果，不降级为只读快照。
      const requestUrl = new URL(req.url ?? '/', 'http://dsh-fnos.invalid')
      if (requestUrl.searchParams.has('operation')) {
        const operationId = requestUrl.searchParams.get('operation') ?? ''
        if (!isOperationId(operationId)) {
          sendJson(res, 400, { error: 'invalid-operation-id' })
          return
        }
        if (gatewaySocket === '') {
          sendJson(res, 404, { error: 'web-config-operation-not-found' })
          return
        }
        if (access.channel === 'gateway') {
          if (identity === undefined) {
            sendJson(res, 403, { error: 'platform-session-required', message: '需要经 fnOS 统一网关验证的完整平台身份' })
            return
          }
          if (!platformAdmin) {
            sendJson(res, 403, { error: 'administrator-required', message: '需要经 fnOS 统一网关验证的管理员会话' })
            return
          }
        }
        await queryOperation(operationId, res, privilegedHeaders)
        return
      }

      // GET：有网关套接字时优先读网关快照。网关通道要求完整平台身份（任何已登录
      // 平台用户可读），用平台身份头转发；所有者通道用内部令牌访问控制面，不转发
      // 客户端自设的 X-Trim-*。网关拒绝、连接失败或返回非快照时降级为本地只读快照。
      if (gatewaySocket !== '') {
        if (access.channel === 'gateway' && identity === undefined) {
          sendJson(res, 403, { error: 'platform-session-required', message: '需要经 fnOS 统一网关验证的完整平台身份' })
          return
        }
        const readHeaders = identity === undefined ? controlTokenHeaders(env) : identityHeaders
        try {
          const reply = await forwardToGateway(gatewaySocket, gatewayConfigPath, 'GET', undefined, getTimeoutMs, readHeaders)
          if (reply.status === 200) {
            let parsed: unknown
            try { parsed = JSON.parse(reply.body) as unknown } catch { parsed = undefined }
            if (isGatewaySnapshot(parsed)) {
              sendJson(res, 200, parsed)
              return
            }
          }
        } catch {
          // 降级读取本地快照。
        }
      }
      try {
        sendJson(res, 200, readLocalWebConfigSnapshot(options, ctx))
      } catch (error) {
        sendJson(res, 500, { error: 'web-config-read-failed', message: errorMessage(error) })
      }
    },
  }), 'dsh-fnos: web config proxy')
}

/** 判断网关返回的是否为 Web 参数快照（至少有 resolved 对象）。 */
function isGatewaySnapshot(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && typeof (value as { resolved?: unknown }).resolved === 'object' && (value as { resolved?: unknown }).resolved !== null
}

/** 一次异步保存的状态记录（与网关操作表响应同形）。 */
interface GatewayOperationRecord {
  readonly operationId: string
  readonly state: 'pending' | 'succeeded' | 'failed'
  readonly status: number
  readonly snapshot?: DshWebConfigSnapshotResponse
  readonly error?: string
  readonly message?: string
  readonly fields?: DshWebConfigSaveFailure['fields']
}

function isOperationRecord(value: unknown): value is GatewayOperationRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as { operationId?: unknown, state?: unknown, status?: unknown }
  return typeof record.operationId === 'string'
    && (record.state === 'pending' || record.state === 'succeeded' || record.state === 'failed')
}

function isOperationId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)
}
