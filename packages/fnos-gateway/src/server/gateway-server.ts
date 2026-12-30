import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type { Socket } from 'node:net'
import { unlinkSync } from 'node:fs'
import connect from 'connect'
import type { GatewayOptions, GatewayServer } from '../types/gateway.js'
import { pathRewriteMiddleware, rewritePath } from '../middleware/path-rewrite.js'
import { createProxyHandler, browserSessionCookieName } from './proxy.js'
import { proxyRequestLogMiddleware } from './proxy-request-log-middleware.js'
import { UpstreamSession } from './upstream-session.js'
import { PATH_ALLOWLIST_EVENTS_PATH } from './path-allowlist.js'
import { appAuthCallback } from '../middleware/app-auth-callback.js'
import { WEB_CONTROL_CONFIG_ASYNC_PATH, WEB_CONTROL_CONFIG_OPERATION_PATH, WEB_CONTROL_CONFIG_PATH, WEB_CONTROL_RESTART_PATH, WEB_CONTROL_START_PATH, WEB_CONTROL_STATUS_PATH } from './web-process.js'
import { DshWebConfigError } from './web-config-control.js'
import { GATEWAY_CONTROL_TOKEN_HEADER, headerMatchesToken, isPlatformAdministrator, readPlatformIdentity } from './platform-identity.js'
import { createGatewayWebConfigOperations, type WebConfigOperations } from './web-config-operations.js'
import { createSession } from 'better-sse'
import { DEFAULT_SSE_KEEPALIVE_INTERVAL } from '../constants/index.js'
import { pluginManagementGuard } from './plugin-management-guard.js'

/** 异步保存操作 id 只接受随机 UUID；不是任意字符串都能被查询。 */
function isOperationId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)
}

function webControl(options: GatewayOptions, session: UpstreamSession, webConfigOperations: WebConfigOperations | undefined): connect.NextHandleFunction {
  const controlPaths = new Set<string>([
    WEB_CONTROL_STATUS_PATH,
    WEB_CONTROL_START_PATH,
    WEB_CONTROL_RESTART_PATH,
    WEB_CONTROL_CONFIG_PATH,
    WEB_CONTROL_CONFIG_ASYNC_PATH,
    WEB_CONTROL_CONFIG_OPERATION_PATH,
  ])
  return (req, res, next) => {
    const path = req.url?.split('?', 1)[0]
    if (path === undefined || !controlPaths.has(path)) return next()
    res.setHeader('content-type', 'application/json; charset=utf-8')

    /*
      TASK-101 / TASK-103：控制面有两条受信任通道。
      1. 本机 DSH Web 插件经受保护 Unix socket + 内部令牌调用，作为 DSH 实例所有者；
      2. fnOS 统一网关转发的请求携带平台身份（X-Trim-Userid / X-Trim-Username /
         X-Trim-Isadmin），三个头缺一不可，写操作要求平台管理员。
      x-requested-with 只作同源/CSRF 标记；浏览器没有内部令牌，直接访问控制端点
      且没有平台身份时仍被拒绝。携带平台身份时仍按平台管理员规则校验，内部令牌
      不会把普通用户提升为管理员。
    */
    const csrf = req.headers['x-requested-with'] === 'fetch'
    const identity = readPlatformIdentity(req.headers)
    const administrator = isPlatformAdministrator(identity)
    const internal = headerMatchesToken(req.headers[GATEWAY_CONTROL_TOKEN_HEADER], options.internalToken)
    const refuse = (status: number, error: string): void => {
      if (res.writableEnded) return
      res.statusCode = status
      res.end(JSON.stringify({ error }))
    }
    /**
     * 统一校验：
     * - 本机插件内部令牌且未携带平台身份：作为 DSH 实例所有者，允许所需操作；
     * - 携带平台身份：读操作要求平台已登录，管理操作要求平台管理员；
     *   `admin-internal` 还必须持有内部令牌；
     * - 既无身份也无内部令牌：拒绝。
     */
    const authorize = (level: 'read' | 'admin' | 'admin-internal'): boolean => {
      if (!csrf) { refuse(403, 'same-origin-required'); return false }
      if (identity === undefined) {
        if (internal) return true
        refuse(403, 'platform-session-required')
        return false
      }
      if (level === 'read') return true
      if (!administrator) { refuse(403, 'administrator-required'); return false }
      if (level === 'admin-internal' && !internal) { refuse(403, 'administrator-required'); return false }
      return true
    }

    if (path === WEB_CONTROL_CONFIG_ASYNC_PATH) {
      if (req.method !== 'POST') { refuse(405, 'method-not-allowed'); return }
      if (!authorize('admin-internal')) return
      if (options.webConfig === undefined || webConfigOperations === undefined) {
        refuse(404, 'web-config-unavailable')
        return
      }
      void readJsonBody(req, WEB_CONFIG_BODY_LIMIT).then(value => {
        // 宿主可传入自己生成的不透明 id，使 DSH Web 重启后新宿主仍能按同一 id 查询。
        const requestedId = new URL(req.url ?? '/', 'http://dsh-gateway.invalid').searchParams.get('operation')
        if (requestedId !== null && !isOperationId(requestedId)) {
          refuse(400, 'invalid-operation-id')
          return
        }
        if (requestedId !== null && webConfigOperations.get(requestedId) !== undefined) {
          refuse(409, 'operation-id-conflict')
          return
        }
        const operation = webConfigOperations.begin(requestedId ?? undefined)
        res.statusCode = 202
        res.end(JSON.stringify({ accepted: true, operationId: operation.operationId }))
        setImmediate(() => {
          void webConfigOperations.run(operation.operationId, value).then(() => {
            const finished = webConfigOperations.get(operation.operationId)
            if (finished?.state === 'failed') {
              console.error('[fnos-gateway] web config save failed', finished.error ?? finished.message)
            }
          })
        })
      }).catch((error: unknown) => {
        if (res.writableEnded) return
        if (error instanceof Error && error.message === 'body-too-large') {
          res.statusCode = 413
          res.end(JSON.stringify({ error: 'payload-too-large', message: '请求体过大，证书与私钥单份不能超过 128 KB' }))
          return
        }
        res.statusCode = 400
        res.end(JSON.stringify({ error: 'invalid-json' }))
      })
      return
    }
    if (path === WEB_CONTROL_CONFIG_OPERATION_PATH) {
      if (req.method !== 'GET') { refuse(405, 'method-not-allowed'); return }
      if (!authorize('admin-internal')) return
      const id = new URL(req.url ?? '/', 'http://dsh-gateway.invalid').searchParams.get('id') ?? ''
      if (!isOperationId(id)) {
        refuse(400, 'invalid-operation-id')
        return
      }
      const operation = webConfigOperations?.get(id)
      if (operation === undefined) {
        refuse(404, 'web-config-operation-not-found')
        return
      }
      res.statusCode = 200
      res.end(JSON.stringify(operation))
      return
    }
    if (path === WEB_CONTROL_CONFIG_PATH) {
      if (req.method !== 'GET' && req.method !== 'POST') { refuse(405, 'method-not-allowed'); return }
      if (options.webConfig === undefined) { refuse(404, 'web-config-unavailable'); return }
      if (req.method === 'GET') {
        // 读取只要求平台登录态（管理员与普通用户均可查看当前生效参数）。
        if (!authorize('read')) return
        void options.webConfig.read().then(value => {
          res.statusCode = 200
          res.end(JSON.stringify(value))
        }).catch((error: unknown) => {
          if (res.writableEnded) return
          res.statusCode = 503
          res.end(JSON.stringify({ error: 'web-config-failed', message: error instanceof Error ? error.message : String(error) }))
        })
        return
      }
      // 保存：平台管理员 + 本机插件内部令牌（浏览器直连控制路径不能保存）。
      if (!authorize('admin-internal')) return
      void readJsonBody(req, WEB_CONFIG_BODY_LIMIT).then(async value => {
        try {
          const snapshot = await options.webConfig!.apply(value)
          res.statusCode = 200
          res.end(JSON.stringify({ ...snapshot, restarted: true }))
        } catch (error) {
          if (res.writableEnded) return
          if (error instanceof DshWebConfigError) {
            res.statusCode = error.status
            res.end(JSON.stringify({
              error: error.code,
              message: error.message,
              fields: error.fields,
              ...(error.snapshot === undefined ? {} : { snapshot: error.snapshot }),
            }))
            return
          }
          res.statusCode = 500
          res.end(JSON.stringify({ error: 'web-config-save-failed', message: error instanceof Error ? error.message : String(error) }))
        }
      }).catch((error: unknown) => {
        if (res.writableEnded) return
        if (error instanceof Error && error.message === 'body-too-large') {
          res.statusCode = 413
          res.end(JSON.stringify({ error: 'payload-too-large', message: '请求体过大，证书与私钥单份不能超过 128 KB' }))
          return
        }
        res.statusCode = 400
        res.end(JSON.stringify({ error: 'invalid-json' }))
      })
      return
    }
    if (options.webProcess === undefined) { refuse(404, 'web-control-unavailable'); return }
    if (path === WEB_CONTROL_STATUS_PATH) {
      if (req.method !== 'GET') { refuse(405, 'method-not-allowed'); return }
      if (!authorize('read')) return
      void options.webProcess.snapshot().then(value => res.end(JSON.stringify(value))).catch(() => {
        if (res.writableEnded) return
        res.statusCode = 503
        res.end(JSON.stringify({ error: 'web-control-failed' }))
      })
      return
    }
    if (path === WEB_CONTROL_RESTART_PATH) {
      if (req.method !== 'POST') { refuse(405, 'method-not-allowed'); return }
      /*
        TASK-101：重启属于管理动作，必须由平台管理员会话发起（恢复页经 fnOS
        统一网关转发时由平台注入可信身份头）。重启在后台执行并立即回 202：
        DSH Web 随即被停止，同步等待完成再回包会断在正在关闭的连接上。
        调用方靠 DSH Web 的新 PID 判断是否恢复。
      */
      if (!authorize('admin')) return
      const webProcess = options.webProcess
      res.statusCode = 202
      res.end(JSON.stringify({ accepted: true }))
      setImmediate(() => {
        void webProcess.restart().then(value => {
          if (value.state === 'running') {
            // 新实例换了启动 Token；丢弃旧会话，按新 Token 重新换取。
            session.reset()
            void session.ensure().catch(() => undefined)
          } else {
            console.error('[fnos-gateway] web restart failed', value.error ?? value.state)
          }
        }).catch((error: unknown) => {
          console.error('[fnos-gateway] web restart failed', error)
        })
      })
      return
    }
    if (path === WEB_CONTROL_START_PATH) {
      if (req.method !== 'POST') { refuse(405, 'method-not-allowed'); return }
      // 启动控制与 Web 参数保存同样要求平台管理员 + 本机插件内部令牌。
      if (!authorize('admin-internal')) return
      void options.webProcess.start().then(value => {
        // 启动后预热会话，页面的首个 WebSocket 升级才能带上它
        if (value.state === 'running') void session.ensure().catch(() => undefined)
        res.statusCode = value.state === 'error' ? 503 : 200
        res.end(JSON.stringify(value))
      }).catch(() => {
        if (res.writableEnded) return
        res.statusCode = 503
        res.end(JSON.stringify({ error: 'web-control-failed' }))
      })
      return
    }
    refuse(405, 'method-not-allowed')
  }
}

/** Web 参数保存请求体上限：需容纳最多两份托管 PEM（上限 128KB/份）的 JSON 转义开销。 */
const WEB_CONFIG_BODY_LIMIT = 512 * 1024

/** 读取有大小上限的 JSON 请求体；非法 JSON 抛出。 */
export async function readJsonBody(req: IncomingMessage, limit = 16 * 1024): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk as Buffer)
    size += buffer.length
    if (size > limit) throw new Error('body-too-large')
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function pathAllowlistEvents(options: GatewayOptions): connect.NextHandleFunction {
  return (req, res, next) => {
    if (req.url?.split('?', 1)[0] !== PATH_ALLOWLIST_EVENTS_PATH) return next()
    if (req.method !== 'GET' || options.pathAllowlist === undefined) { res.statusCode = 404; res.end(); return }
    /*
      FNOS-074：网关自己的 allowlist 事件流改用 better-sse 生成响应头、事件帧与
      注释心跳（默认 15 秒；测试可经 sseKeepaliveInterval 覆写，null 关闭心跳）。
      与代理上游事件流一样，网关不再手写 `event:`/`data:` 或注释拼接。
    */
    const keepAlive = options.sseKeepaliveInterval === undefined ? DEFAULT_SSE_KEEPALIVE_INTERVAL : options.sseKeepaliveInterval
    void createSession(req, res, { keepAlive, retry: 2_000 }).then((session) => {
      let closed = false
      const unsubscribe = options.pathAllowlist!.subscribe(snapshot => {
        if (closed || !session.isConnected || res.destroyed || res.writableEnded) return
        try { session.push(snapshot, 'paths') } catch { /* 连接在检查与写入之间断开。 */ }
      })
      const cleanup = (): void => {
        if (closed) return
        closed = true
        unsubscribe()
      }
      session.once('disconnected', cleanup)
      req.once('close', cleanup)
      res.once('close', cleanup)
      res.once('error', cleanup)
    }).catch((error: unknown) => {
      console.error('[fnos-gateway] unable to open path allowlist events stream', error)
      if (!res.headersSent) { res.statusCode = 500; res.end() }
      else if (!res.writableEnded && !res.destroyed) res.destroy()
    })
  }
}

/** 代理前先备好网关持有的 DSH 会话（FNOS-030）；换取失败时照常转发，由上游的 401 或连接错误给出可恢复响应。 */
function upstreamSessionReady(options: GatewayOptions, session: UpstreamSession): connect.NextHandleFunction {
  return (_req, _res, next) => {
    if (options.webProcess === undefined || session.current() !== undefined) { next(); return }
    void session.ensure().catch(() => undefined).then(() => next())
  }
}

function removeSocket(socketPath: string): void {
  try {
    unlinkSync(socketPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
  }
}

export function createGateway(options: GatewayOptions): GatewayServer {
  const { socketPath, gatewayPrefix } = options

  const session = new UpstreamSession(options.getUpstream === undefined
    ? {
        upstreamHost: options.upstreamHost,
        upstreamPort: options.upstreamPort,
        cookieName: browserSessionCookieName(options.upstreamHost, options.upstreamPort),
        ...(options.webProcess === undefined ? {} : { webProcess: options.webProcess }),
      }
    : {
        getUpstream: options.getUpstream,
        ...(options.webProcess === undefined ? {} : { webProcess: options.webProcess }),
      })

  const app = connect()
  app.use(pathRewriteMiddleware(gatewayPrefix))
  /*
    授权回调页排在转发之前：它是应用自己的页面，不该被转到上游 DSH。
    必须放在 pathRewrite 之后——那时前缀已被剥掉，这里匹配的是 `/fnos-auth-callback`。
  */
  app.use(appAuthCallback())
  const webConfigOperations = options.webConfig === undefined ? undefined : createGatewayWebConfigOperations(options.webConfig)
  app.use(webControl(options, session, webConfigOperations))
  /*
    TASK-103：经统一网关进入的插件管理写操作在网关层统一要求平台管理员。
    业务插件（本仓库其他插件与三方插件）不实现平台权限判断，因此不会因为
    新增/升级插件而留下无管理员边界的写入口；非网关路径直接到达 DSH Web，
    由 DSH 登录态作为实例所有者。
  */
  app.use(pluginManagementGuard(options))
  app.use(pathAllowlistEvents(options))
  app.use(upstreamSessionReady(options, session))
  /*
    请求日志排在转发之前：它只挂 `res` 的 finish 钩子，不改请求本身。

    位置在这里而不是更早，是因为此前几个中间件（鉴权回调、web 控制、会话就绪）
    可能直接结束请求、根本不进代理——那些不该记成「插件请求」。
  */
  app.use(proxyRequestLogMiddleware(options, session))
  const proxy = createProxyHandler(options, session)
  app.use(proxy)

  const openSockets = new Set<import('node:net').Socket>()
  let stopping = false

  const server: Server = createServer(app)
  /**
   * HTTP middleware is not invoked for an upgrade request, so the connect chain
   * (including the prefix rewrite) never runs. This handler performs that
   * rewrite.
   *
   * **Both this handler and HPM's own one run, and that is load-bearing.**
   * HPM subscribes `server.on('upgrade')` itself the first time one of its
   * middleware functions sees an HTTP request, and neither subscription
   * cancels the other: Node's `emit` snapshots the listener list, so a
   * `removeListener` performed inside a handler cannot stop a sibling that is
   * already queued for the same emit.
   *
   * The two therefore form an implicit pipeline, in registration order:
   *
   *  1. this handler rewrites `req.url` (gateway prefix → upstream path) and
   *     calls `proxy.upgrade()`, which **deliberately does nothing here** — HPM
   *     guards its public wrapper with `wsInternalSubscribed`, and that flag is
   *     already `true` by the time any HTTP request has been served;
   *  2. HPM's own handler then proxies, reading the URL this handler just
   *     rewrote.
   *
   * Upgrade requests that arrive *before* the first HTTP request are proxied by
   * this handler directly (HPM has not subscribed yet, so the guard lets it
   * through), which is why both calls are needed rather than either one alone.
   *
   * Consequence to keep in mind when changing this: removing this handler
   * breaks the prefix rewrite (upstream sees `/app/...` and answers 404), and
   * removing HPM's breaks proxying entirely once a page has loaded. The
   * regression tests in `tests/websocket-upgrade.spec.ts` cover both the path
   * seen upstream and the number of upstream connections.
   */
  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    req.url = rewritePath(req.url, gatewayPrefix)
    // Node types the HTTP upgrade socket as Duplex, while HPM's public type
    // uses net.Socket; the runtime object supplied by Node is a net socket.
    proxy.upgrade(req, socket as Socket, head)
  }
  server.on('upgrade', onUpgrade)
  server.on('connection', (socket) => {
    openSockets.add(socket)
    socket.once('close', () => openSockets.delete(socket))
  })
  server.on('clientError', (_err, socket) => socket.destroy())

  const close = async (): Promise<void> => {
    if (stopping) {
      return
    }
    stopping = true
    for (const socket of openSockets) socket.destroy()
    options.pathAllowlist?.close()
    await options.webProcess?.stop()
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
      setTimeout(resolve, 5000).unref()
    })
    removeSocket(socketPath)
  }

  removeSocket(socketPath)
  const listen = (): void => {
    server.listen(socketPath, () => { console.log(`fnOS gateway listening on ${socketPath}`) })
  }
  if (options.pathAllowlist === undefined) listen()
  else void options.pathAllowlist.start().then(listen).catch(error => {
    console.error('[fnos-gateway] path allowlist watcher failed', error)
    server.emit('error', error)
  })

  const warmSession = async (): Promise<void> => {
    await session.ensure().catch(() => undefined)
  }

  return { server, close, warmSession, resetSession: () => { session.reset() } }
}
