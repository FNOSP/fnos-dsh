/**
 * 本地独立 `dsh web` 的自重启启动器（FNOS-076）。
 *
 * 当前 DSH Web 进程没有进程监管者，也没有上游重启接口。要让同一条 `dsh web`
 * 命令以相同环境与参数重新上线，只能由当前进程留下一个脱离会话的小助手：
 *
 * 1. 助手在旧进程退出、监听端口释放之前只等待，不去争抢端口；
 * 2. 旧进程响应完浏览器后通过宿主 `appExit(0)` 优雅退出，并保留凭据与会话；
 * 3. 助手确认旧 PID 已结束且端口不再监听后，用原 Node 可执行文件、原 CLI 参数、
 *    原工作目录与环境启动替代进程，自己随即退出。
 *
 * 助手通过独立进程组与忽略标准输入输出脱离旧进程，旧进程退出不会把它带走。
 * 只替换 DSH Web 自身；不触碰 fnOS 应用网关或 DSH Desktop 壳进程。
 *
 * @module dsh-fnos/host/local-web-restart
 */

import { spawn } from 'node:child_process'

/** 替代进程的启动规格；仅传给本地小助手，不发给浏览器。 */
export interface LocalRestartSpec {
  readonly pid: number
  readonly command: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly host: string
  readonly port: number
}

/** 创建替代进程规格时可覆盖的运行时事实（测试用）。 */
export interface LocalRestartRuntime {
  readonly pid: number
  readonly execPath: string
  readonly execArgv: readonly string[]
  readonly argv: readonly string[]
  readonly cwd: string
  readonly host: string
  readonly port: number
}

function connectableHost(host: string | undefined): string {
  const value = (host ?? '').trim()
  if (value === '' || value === '0.0.0.0') return '127.0.0.1'
  if (value === '::' || value === '[::]') return '::1'
  return value.replace(/^\[(.*)\]$/u, '$1')
}

/**
 * 从当前 Node/DSH CLI 进程事实构造替代进程规格。
 *
 * `argv.slice(1)` 保留 `dsh web --no-open --port …` 等全部启动参数；`execArgv`
 * 保留 `--expose-internals` 一类 Node 启动选项。无法确认可重放的命令或监听端口
 * 时返回 `undefined`，由路由返回可诊断错误，而不是盲目拉起错误进程。
 */
export function localRestartSpecFrom(
  server: { readonly host?: string | undefined; readonly port?: number | undefined },
  overrides: Partial<LocalRestartRuntime> = {},
): LocalRestartSpec | undefined {
  const pid = overrides.pid ?? process.pid
  const command = overrides.execPath ?? process.execPath
  const execArgv = overrides.execArgv ?? process.execArgv
  const argv = overrides.argv ?? process.argv
  const cwd = overrides.cwd ?? process.cwd()
  const host = connectableHost(server.host ?? overrides.host)
  const port = server.port ?? overrides.port
  const scriptArgs = argv.slice(1)
  if (!Number.isInteger(pid) || pid <= 1 || command === '' || scriptArgs.length === 0) return undefined
  if (typeof port !== 'number' || !Number.isInteger(port) || port <= 0 || port > 65535) return undefined
  return {
    pid,
    command,
    args: [...execArgv, ...scriptArgs],
    cwd,
    host,
    port,
  }
}

/**
 * 判断当前进程是否是可安全自拉起的独立 `dsh web`。
 *
 * fnOS 应用网关托管的 DSH Web 走网关重启，不进入这里；DSH Desktop 的 Host
 * 由 Electron 进程管理，退出后不会自动拉起，也不能被插件冒充本地 `dsh web`
 * 替换，因此没有 `dsh ... web` 命令形态时一律拒绝自重启。
 */
export function isStandaloneDshWebProcess(runtime: Pick<LocalRestartRuntime, 'argv'> = { argv: process.argv }): boolean {
  const argv = runtime.argv
  const script = argv[1] ?? ''
  if (!/[@/\\]dsh(?:[/\\][^/\\]+)*[/\\](?:lib[/\\])?(?:bin(?:\.js)?|installed-bin(?:\.js)?)$/u.test(script)
    && !/(?:^|[/\\])dsh(?:\.js|\.mjs|\.cjs)?$/u.test(script)) return false
  return argv.includes('web')
}

/**
 * 脱离旧进程的等待/拉起脚本源码。
 *
 * 以 `node -e` 运行，不落地临时文件；只通过继承的环境变量接收启动规格，不把
 * 环境或凭据放到命令行里。旧进程仍活着时最多等待 20 秒，随后放弃启动，绝不
 * 叠加第二个实例；旧进程退出后最多再等端口释放 10 秒。
 */
export const LOCAL_RESTART_HELPER_SOURCE = [
  "const { spawn } = require('node:child_process');",
  "const { connect } = require('node:net');",
  "const spec = JSON.parse(process.env.FNOS_WEB_RESTART_SPEC || '{}');",
  "delete process.env.FNOS_WEB_RESTART_SPEC;",
  "const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));",
  "function alive(pid) { try { process.kill(pid, 0); return true } catch (error) { return Boolean(error && error.code === 'EPERM') } }",
  "function listening(host, port) {",
  "  return new Promise(resolve => {",
  "    const socket = connect({ host, port });",
  "    let settled = false;",
  "    const finish = value => { if (settled) return; settled = true; socket.destroy(); resolve(value); };",
  "    socket.setTimeout(500, () => finish(false));",
  "    socket.once('connect', () => finish(true));",
  "    socket.once('error', () => finish(false));",
  "  });",
  "}",
  "async function main() {",
  "  if (typeof spec.pid !== 'number' || typeof spec.command !== 'string' || !Array.isArray(spec.args) || typeof spec.cwd !== 'string' || typeof spec.host !== 'string' || typeof spec.port !== 'number') process.exit(1);",
  "  const exitDeadline = Date.now() + 20000;",
  "  while (Date.now() < exitDeadline && alive(spec.pid)) await sleep(100);",
  "  if (alive(spec.pid)) process.exit(1);",
  "  const portDeadline = Date.now() + 10000;",
  "  while (Date.now() < portDeadline && await listening(spec.host, spec.port)) await sleep(100);",
  "  if (await listening(spec.host, spec.port)) process.exit(1);",
  "  const child = spawn(spec.command, spec.args, { cwd: spec.cwd, env: process.env, detached: true, stdio: 'ignore', windowsHide: true });",
  "  child.once('error', () => process.exit(1));",
  "  child.once('spawn', () => { child.unref(); process.exit(0); });",
  "}",
  "void main().catch(() => process.exit(1));",
].join('\n')

/**
 * 启动脱离会话的本地等待助手。只等待助手进程本身创建成功，不等待旧进程退出或
 * 新 DSH 上线——那由浏览器轮询新实例 PID 来确认。
 */
export async function spawnLocalRestartHelper(spec: LocalRestartSpec): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const helper = spawn(process.execPath, ['-e', LOCAL_RESTART_HELPER_SOURCE], {
      cwd: spec.cwd,
      env: { ...process.env, FNOS_WEB_RESTART_SPEC: JSON.stringify(spec) },
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    helper.once('error', reject)
    helper.once('spawn', () => {
      helper.unref()
      resolve()
    })
  })
}
