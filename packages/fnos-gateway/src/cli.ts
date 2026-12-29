import { randomBytes } from 'node:crypto'
import { createGateway } from './server/gateway-server.js'
import { join } from 'node:path'
import { normalizePrefix } from './middleware/path-rewrite.js'
import { PathAllowlistStore } from './server/path-allowlist.js'
import { WebProcessController, type WebProcessOptions } from './server/web-process.js'
import { describeDshWebConfig, formatHostPort, type ResolvedDshWebConfig } from './config/dsh-web-config.ts'
import { buildDshWebArgs } from './config/dsh-web-args.js'
import { buildDshRuntimeEnv } from './config/dsh-runtime-env.js'
import { resolveDshWebConfigFromFilesSync, systemHostAddresses } from './config/dsh-web-files.ts'
import { dshWebTlsPaths } from './config/dsh-web-tls.ts'
import { createGatewayWebConfigControl, upstreamFromResolved } from './server/web-config-control.ts'
import { GATEWAY_INTERNAL_TOKEN_ENV } from './server/platform-identity.js'

const SOCKET_PATH = process.env.GATEWAY_SOCKET || '/var/apps/fn-deepseek-harness/target/app.sock'
const GATEWAY_PREFIX = normalizePrefix(process.env.GATEWAY_PREFIX || '/app/fn-deepseek-harness')
const PATH_ALLOWLIST_FILE = process.env.GATEWAY_PATH_ALLOWLIST || '/var/apps/fn-deepseek-harness/var/gateway/path-allowlist.json'
const DSH_BIN = process.env.DSH_BIN
const DSH_CWD = process.env.DSH_CWD || process.cwd()
const DSH_PID_FILE = process.env.DSH_PID_FILE
const DSH_HOME = process.env.DSH_HOME
const dshEnvironment = DSH_HOME === undefined ? undefined : buildDshRuntimeEnv(DSH_HOME)
/* TASK-101：网关与本机 DSH Web 插件共享的内部令牌；每次网关启动随机生成，浏览器无法获得。 */
const INTERNAL_TOKEN = randomBytes(32).toString('hex')

/*
  FNOS-069：运行参数优先级为菜单配置（GATEWAY_DSH_WEB_CONFIG，默认与
  GATEWAY_PATH_ALLOWLIST 同目录的 dsh-web.json）> 安装/升级探测写入的环境变量文件
  （GATEWAY_DSH_WEB_ENV）> 进程环境变量 > 内置默认。
*/
const GATEWAY_DIRECTORY = PATH_ALLOWLIST_FILE.replace(/[^/]+$/u, '').replace(/\/$/u, '')
const CONFIG_PATH = process.env.GATEWAY_DSH_WEB_CONFIG || join(GATEWAY_DIRECTORY, 'dsh-web.json')
const ENV_PATH = process.env.GATEWAY_DSH_WEB_ENV || (process.env.TRIM_PKGVAR ? join(process.env.TRIM_PKGVAR, 'dsh-web.env') : '')

const initial = resolveDshWebConfigFromFilesSync({
  configPath: CONFIG_PATH,
  ...(ENV_PATH === '' ? {} : { envPath: ENV_PATH }),
  processEnv: process.env,
})
for (const warning of initial.warnings) console.warn(`[fnos-gateway] ${warning}`)
console.log(`[fnos-gateway] DSH Web configuration: ${describeDshWebConfig(initial.resolved)}`)

let upstream = upstreamFromResolved(initial.resolved)
const getUpstream = () => upstream

function processBaseOptions(): Omit<WebProcessOptions, 'args' | 'healthUrl'> {
  if (!DSH_BIN || !DSH_PID_FILE) throw new Error('DSH_BIN and DSH_PID_FILE are required to manage DSH Web')
  return {
    command: DSH_BIN,
    // 插件只信任携带该令牌的网关转发请求与接口调用（TASK-101）。
    env: { ...(dshEnvironment ?? process.env), [GATEWAY_INTERNAL_TOKEN_ENV]: INTERNAL_TOKEN },
    cwd: DSH_CWD,
    pidFile: DSH_PID_FILE,
    startingPidFile: `${DSH_PID_FILE}.starting`,
    lockFile: process.env.DSH_START_LOCK_FILE || `${DSH_PID_FILE}.lock`,
    launchTokenFile: process.env.DSH_LAUNCH_TOKEN_FILE || `${DSH_PID_FILE}.token`,
    ...(DSH_HOME === undefined ? {} : { credentialsLockFile: join(DSH_HOME, '.credentials.yaml.lock') }),
  }
}

function processOptionsFor(resolved: ResolvedDshWebConfig): WebProcessOptions {
  const useTls = resolved.tls && resolved.tlsMaterialReady
  const tlsPaths = dshWebTlsPaths(CONFIG_PATH)
  return {
    ...processBaseOptions(),
    args: buildDshWebArgs({
      host: resolved.host,
      port: resolved.port,
      trustedHosts: resolved.trustedHostList,
      publicUrl: resolved.publicUrl,
      tls: useTls,
      tlsCert: useTls ? tlsPaths.certPath : undefined,
      tlsKey: useTls ? tlsPaths.keyPath : undefined,
    }),
    healthUrl: `${useTls ? 'https' : 'http'}://${formatHostPort(resolved.host, resolved.port)}/`,
  }
}

const webProcess = DSH_BIN && DSH_PID_FILE ? new WebProcessController(processOptionsFor(initial.resolved)) : undefined

let resetSession: (() => void) | undefined

const webConfig = createGatewayWebConfigControl({
  paths: { configPath: CONFIG_PATH, envPath: ENV_PATH },
  processEnv: process.env,
  ...(webProcess === undefined ? {} : { webProcess }),
  getUpstream: () => upstream,
  setUpstream: target => { upstream = target },
  onWebChanged: () => { resetSession?.() },
  buildProcessOptions: () => processBaseOptions(),
  availableHosts: () => systemHostAddresses(),
})

const { close, server, warmSession, resetSession: reset } = createGateway({
  socketPath: SOCKET_PATH,
  gatewayPrefix: GATEWAY_PREFIX,
  upstreamHost: upstream.host,
  upstreamPort: upstream.port,
  getUpstream,
  pathAllowlist: new PathAllowlistStore(PATH_ALLOWLIST_FILE),
  webConfig,
  internalToken: INTERNAL_TOKEN,
  ...(webProcess === undefined ? {} : { webProcess }),
})
resetSession = reset

if (webProcess !== undefined) server.once('listening', () => {
  void webProcess.start().then(snapshot => {
    console.log(`[fnos-gateway] DSH Web state: ${snapshot.state}${snapshot.error === undefined ? '' : `: ${snapshot.error}`}`)
    if (snapshot.state === 'running') void warmSession()
  })
})

let shuttingDown = false
const shutdown = (exitCode = 0): void => {
  if (shuttingDown) return
  shuttingDown = true
  void close().catch(error => {
    console.error('[fnos-gateway] shutdown failed', error)
    exitCode = 1
  }).finally(() => process.exit(exitCode))
}

process.once('SIGTERM', () => shutdown())
process.once('SIGINT', () => shutdown())
process.once('uncaughtException', error => {
  console.error('[fnos-gateway] uncaught exception', error)
  shutdown(1)
})
process.once('unhandledRejection', reason => {
  console.error('[fnos-gateway] unhandled rejection', reason)
  shutdown(1)
})
