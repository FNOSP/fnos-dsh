/**
 * 「运行 / 日志」分组路由。
 *
 * FNOS-074：接口按数据种类拆分，读路径彼此独立：
 * - `runtime/info`：一次性运行信息（端口、平台、pid）；
 * - `runtime/metrics/stream`：指标 SSE（`metrics` 事件）；
 * - `runtime/processes/stream`：进程列表 SSE（`processes` 事件）；
 * - `runtime/logs/stream`：日志 SSE（首帧 `snapshot`，随后 `entry` 实时增量）；
 * - `runtime/kill` 与 `runtime/task-log` 保持独立。
 *
 * 所有流都要求同源可信请求；SSE 会话、帧与保活由 `better-sse` 统一生成。
 *
 * @module dsh-fnos/runtime-status-routes
 */

import { isTrustedPluginRequest } from '@tnnevol/dsh-plugin-kit'
import { managementDenial } from './platform-session.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import {
  FNOS_RUNTIME_INFO_ROUTE,
  FNOS_RUNTIME_KILL_ROUTE,
  FNOS_RUNTIME_LOGS_STREAM_ROUTE,
  FNOS_RUNTIME_METRICS_STREAM_ROUTE,
  FNOS_RUNTIME_PROCESSES_STREAM_ROUTE,
  FNOS_RUNTIME_TASK_LOG_ROUTE,
  RUNTIME_METRICS_INTERVAL_MS,
  RUNTIME_PROCESSES_INTERVAL_MS,
  type RuntimeLogEntry,
  type RuntimeLogLevel,
  type RuntimeProcessesSnapshot,
} from '../contracts/runtime-status-contract.ts'
import {
  matchesRuntimeLogFilter,
  readLogsWithScope,
  subscribeRuntimeLogs,
} from './runtime-logs.ts'
import {
  createMetricsSampler,
  readRuntimeInfo,
  readRuntimeProcesses,
} from './runtime-status.ts'
import { resolveDshWebConfigFromFilesSync } from '../../../../packages/fnos-gateway/src/config/dsh-web-files.ts'
import { ALLOWED_SIGNALS, killProcess, type KillSignal } from './runtime-processes.ts'
import { openFnosSse } from './sse.ts'

/** 测试可覆盖的推送与保活间隔（毫秒；保活传 `null` 关闭）。 */
export interface RuntimeStatusRouteOptions {
  readonly metricsIntervalMs?: number
  readonly processesIntervalMs?: number
  readonly sseKeepAliveMs?: number | null
}

function send(res: ServerResponse, status: number, value: unknown): void {
  // 指标每秒都在变，必须禁止缓存，否则轮询拿到的是同一份旧快照。
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

/**
 * 同源判定：只比 `host`，与其它路由保持同一口径。
 * @param req - 请求。
 * @returns 是否可信。
 */
function trusted(req: IncomingMessage): boolean { return isTrustedPluginRequest(req) }

function sseOptions(options: RuntimeStatusRouteOptions): { keepAlive?: number | null } {
  return options.sseKeepAliveMs === undefined ? {} : { keepAlive: options.sseKeepAliveMs }
}

/**
 * 注册运行与日志路由。
 * @param ctx - 宿主上下文（需已注入 `webServer`）。
 * @param options - 测试用间隔覆盖。
 */
export function registerRuntimeStatusRoutes(ctx: Context, options: RuntimeStatusRouteOptions = {}): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_RUNTIME_INFO_ROUTE,
    handler: (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== undefined && req.method !== 'GET' && req.method !== 'HEAD') {
        return send(res, 405, { error: 'method-not-allowed' })
      }
      try {
        // 请求本身带 host，可据此补出 DSH 端口——它比环境变量更贴近「用户实际访问的端口」。
        const env = { ...process.env }
        // FNOS-069：DSH Web 端口以统一配置（菜单配置 > 安装/升级探测的环境变量 > 默认）为准。
        const configPath = env.GATEWAY_DSH_WEB_CONFIG
        const envPath = env.GATEWAY_DSH_WEB_ENV
        if (typeof configPath === 'string' && configPath !== '') {
          const resolved = resolveDshWebConfigFromFilesSync({
            configPath,
            ...(typeof envPath === 'string' && envPath !== '' ? { envPath } : {}),
            processEnv: env,
          }).resolved
          env.DSH_UPSTREAM_PORT = String(resolved.port)
        }
        const host = req.headers.host
        if (typeof host === 'string' && env.DSH_UPSTREAM_PORT === undefined) {
          const port = /:(\d+)$/.exec(host)?.[1]
          if (port !== undefined) env.DSH_UPSTREAM_PORT = port
        }
        send(res, 200, readRuntimeInfo(env))
      } catch (error) {
        send(res, 500, { error: 'runtime-info-failed', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-fnos: runtime info')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_RUNTIME_METRICS_STREAM_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'GET') return send(res, 405, { error: 'method-not-allowed' })
      try {
        const connection = await openFnosSse(req, res, sseOptions(options))
        const sampler = createMetricsSampler()
        const interval = options.metricsIntervalMs ?? RUNTIME_METRICS_INTERVAL_MS
        let stopped = false
        let sampling = false
        const cleanup = (): void => {
          if (stopped) return
          stopped = true
          clearInterval(timer)
          res.removeListener('close', cleanup)
        }
        const sample = async (): Promise<void> => {
          if (stopped || sampling) return
          sampling = true
          try {
            const frame = await sampler()
            if (!stopped) connection.push('metrics', frame)
          } catch (error) {
            ctx.logger.warn('[dsh-fnos] runtime metrics sample failed', error)
          } finally {
            sampling = false
          }
        }
        const timer = setInterval(() => { void sample() }, interval)
        res.once('close', cleanup)
        connection.session.once('disconnected', cleanup)
        await sample()
      } catch (error) {
        ctx.logger.warn('[dsh-fnos] unable to open runtime metrics stream', error)
        if (!res.headersSent) send(res, 500, { error: 'runtime-metrics-stream-failed' })
      }
    },
  }), 'dsh-fnos: runtime metrics stream')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_RUNTIME_PROCESSES_STREAM_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'GET') return send(res, 405, { error: 'method-not-allowed' })
      try {
        const connection = await openFnosSse(req, res, sseOptions(options))
        const interval = options.processesIntervalMs ?? RUNTIME_PROCESSES_INTERVAL_MS
        let stopped = false
        let reading = false
        const cleanup = (): void => {
          if (stopped) return
          stopped = true
          clearInterval(timer)
          res.removeListener('close', cleanup)
        }
        const snapshot = async (): Promise<void> => {
          if (stopped || reading) return
          reading = true
          try {
            const frame: RuntimeProcessesSnapshot = await readRuntimeProcesses()
            if (!stopped) connection.push('processes', frame)
          } catch (error) {
            ctx.logger.warn('[dsh-fnos] runtime processes sample failed', error)
          } finally {
            reading = false
          }
        }
        const timer = setInterval(() => { void snapshot() }, interval)
        res.once('close', cleanup)
        connection.session.once('disconnected', cleanup)
        await snapshot()
      } catch (error) {
        ctx.logger.warn('[dsh-fnos] unable to open runtime processes stream', error)
        if (!res.headersSent) send(res, 500, { error: 'runtime-processes-stream-failed' })
      }
    },
  }), 'dsh-fnos: runtime processes stream')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_RUNTIME_LOGS_STREAM_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'GET') return send(res, 405, { error: 'method-not-allowed' })
      const url = new URL(req.url ?? '/', 'http://localhost')
      const rawLimit = url.searchParams.get('limit')
      const rawLevel = url.searchParams.get('level')
      const query = url.searchParams.get('q') ?? undefined
      /* `scope=files` 时连磁盘上按大小轮转的历史一起查。 */
      const scope = url.searchParams.get('scope') === 'files' ? 'files' as const : undefined
      const levels: readonly RuntimeLogLevel[] = ['error', 'warn', 'info', 'debug']
      // 非法级别当作「不过滤」而不是报错：这是只读面板，宽容一点更有用。
      const level = rawLevel !== null && (levels as readonly string[]).includes(rawLevel)
        ? rawLevel as RuntimeLogLevel
        : undefined
      const limit = rawLimit === null ? undefined : Number(rawLimit)
      try {
        const connection = await openFnosSse(req, res, sseOptions(options))
        const filter = {
          ...(level === undefined ? {} : { level }),
          ...(query === undefined ? {} : { query }),
        }
        /*
          先订阅再读快照：快照读取期间（尤其含磁盘历史文件时）新产生的日志先暂存，
          快照发出后再补发，既不丢也不重复（以 `seq` 去重）。
        */
        const pending: RuntimeLogEntry[] = []
        const maxPending = 5000
        let snapshotSent = false
        let closed = false
        const deliver = (entry: RuntimeLogEntry): void => {
          if (closed || !matchesRuntimeLogFilter(entry, filter)) return
          if (!snapshotSent) {
            pending.push(entry)
            if (pending.length > maxPending) pending.shift()
            return
          }
          connection.push('entry', entry)
        }
        const unsubscribe = subscribeRuntimeLogs(deliver)
        const cleanup = (): void => {
          if (closed) return
          closed = true
          unsubscribe()
          res.removeListener('close', cleanup)
        }
        res.once('close', cleanup)
        connection.session.once('disconnected', cleanup)
        try {
          const snapshot = await readLogsWithScope({
            ...(limit === undefined || !Number.isFinite(limit) ? {} : { limit }),
            ...(level === undefined ? {} : { level }),
            ...(query === undefined ? {} : { query }),
            ...(scope === undefined ? {} : { scope }),
          })
          if (closed) return
          const seen = new Set(snapshot.entries.map(entry => entry.seq))
          connection.push('snapshot', snapshot)
          snapshotSent = true
          for (const entry of pending) {
            if (!closed && !seen.has(entry.seq)) {
              seen.add(entry.seq)
              connection.push('entry', entry)
            }
          }
          pending.length = 0
        } catch (error) {
          ctx.logger.warn('[dsh-fnos] unable to read runtime logs snapshot', error)
          cleanup()
          connection.close()
        }
      } catch (error) {
        ctx.logger.warn('[dsh-fnos] unable to open runtime logs stream', error)
        if (!res.headersSent) send(res, 500, { error: 'runtime-logs-stream-failed' })
      }
    },
  }), 'dsh-fnos: runtime logs stream')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_RUNTIME_KILL_ROUTE,
    handler: async (req, res) => {
      /*
        结束进程是**写操作**，两道门槛都要过：
        1. 同源——跨站请求不能借这个路由杀掉宿主进程；
        2. POST——GET 会被预取/缓存机制意外触发，杀进程不能有这个可能。
      */
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'POST') return send(res, 405, { error: 'method-not-allowed' })
      const denial = managementDenial(req, process.env)
      if (denial !== undefined) return send(res, 403, { error: denial })
      try {
        const body = await readJsonBody(req)
        const pid = Number(body.pid)
        const signal = body.signal
        if (!Number.isInteger(pid) || pid <= 0) return send(res, 400, { error: 'invalid-pid' })
        if (typeof signal !== 'string' || !ALLOWED_SIGNALS.includes(signal as KillSignal)) {
          return send(res, 400, { error: 'signal-not-allowed' })
        }
        const result = await killProcess(pid, signal as KillSignal)
        if (!result.ok) return send(res, 409, { error: result.reason ?? 'kill-refused' })
        send(res, 200, { ok: true, pid, signal })
      } catch (error) {
        send(res, 500, { error: 'runtime-kill-failed', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-fnos: runtime kill')

  /*
    任务日志转交：浏览器侧的功能执行链经这里把日志交给宿主日志服务。

    ## 为什么绕这一圈

    `ctx.logger` 是**宿主**服务（Node 进程内），浏览器侧没有它。功能执行链（插件
    安装 / nrm / 依赖修复）都跑在浏览器里，日志要进「日志」页只能经 HTTP 交给宿主。

    ## 为什么用 GET 而不是 POST

    DSH 的 webServer 以资源语义提供路由：非 GET/HEAD 会在匹配前统一回 405。
    因此这里沿用查询参数形态，与插件内其它写日志调用一致。

    ## 安全性

    同源校验与长度上限都在：`trusted(req)` 拒绝跨站，`text` 截断到 8KB 单行，
    级别限定三个枚举值。它只能写日志，不能改配置或执行命令。
  */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_RUNTIME_TASK_LOG_ROUTE,
    handler: (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      const url = new URL(req.url ?? '/', 'http://x')
      const rawLevel = url.searchParams.get('level')
      const level = rawLevel === 'warn' || rawLevel === 'error' ? rawLevel : 'info'
      const raw = url.searchParams.get('text') ?? ''
      if (raw === '') return send(res, 400, { error: 'invalid-text' })
      /* 单行上限：超长说明客户端拼错了东西，截断比整份拒绝更有用。 */
      const text = raw.length > TASK_LOG_MAX_CHARS ? `${raw.slice(0, TASK_LOG_MAX_CHARS)}…` : raw
      /*
        可选来源：网关上报的代理请求用独立命名 logger `gateway-proxy`
        （仅用于检索，面板不渲染来源列），不再淹没在本插件的长包名里。
        缺省沿用本插件 logger。
      */
      const rawSource = url.searchParams.get('source')
      const gatewayLogger = rawSource === 'proxy' && typeof ctx.logger === 'function'
        ? ctx.logger('gateway-proxy')
        : undefined
      if (gatewayLogger !== undefined) gatewayLogger[level](text)
      else ctx.logger[level](text)
      send(res, 200, { ok: true })
    },
  }), 'dsh-fnos: runtime task log')
}

/** 请求体上限：只有 pid 与 signal，1KB 足够，超出即拒绝。 */
const MAX_BODY_BYTES = 1024

/**
 * 单行任务日志的字符上限。
 *
 * 走查询串传输，URL 长度天然受限；8KB 足以覆盖 pnpm 的单行输出，超出截断而不是
 * 拒绝——少半行日志仍比整条丢掉有用。
 */
const TASK_LOG_MAX_CHARS = 8 * 1024

/**
 * 读 JSON 请求体。
 *
 * 带体积上限：这个路由能杀进程，不能让调用方用一个巨大的 body 把宿主拖住。
 * @param req - 请求。
 * @returns 解析后的对象；非法 JSON 抛错。
 */
async function readJsonBody(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > limit) throw new Error('body-too-large')
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.length === 0) return {}
  const value: unknown = JSON.parse(text)
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}
