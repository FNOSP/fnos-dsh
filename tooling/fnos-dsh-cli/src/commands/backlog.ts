import { spawn } from 'node:child_process'
import { repositoryRoot } from '../config/paths.js'
import { runCommand } from '../core/process.js'

/** 看板固定端口：后台启动时用户需要可预测的地址，不能让 CLI 自己漂移端口。 */
const BACKLOG_PORT = '6420'

function browserArgs(hasTui: boolean): string[] {
  const args = ['exec', 'backlog', 'browser', '--port', BACKLOG_PORT]
  if (!hasTui) args.push('--non-interactive', '--no-open')
  return args
}

/**
 * 前台启动 backlog 看板（browser 模式），独占终端。
 *
 * 仅当本次只选 backlog 时使用：它和 Turbo 的 TUI 不能同时占用 stdin/stdout。
 *
 * @param hasTui 是否有可用终端。无终端（CI、管道、后台任务）时不自动打开浏览器，
 *   并让 CLI 走非交互模式，避免在没有 stdin 的环境里卡住。
 */
export function runBacklog(hasTui: boolean): Promise<void> {
  return runCommand('pnpm', browserArgs(hasTui), repositoryRoot)
}

/**
 * 后台启动 backlog 看板，不占用终端。
 *
 * 与 docs / DSH Web / 插件 watch 同时启动时使用：Turbo 的 TUI 保持前台，
 * 看板作为独立 HTTP 服务在后台运行（detached + 脱离 stdio），互不抢终端。
 *
 * 用 `pnpm exec backlog` 而不是裸 `backlog`：项目已把 `backlog.md` 声明为根
 * devDependency，这样用的是仓库锁定的版本，而不是开发机 PATH 上碰巧存在的那个。
 *
 * @param hasTui 是否有终端。有终端时看板会自行打开浏览器；无终端时关闭该行为。
 */
export function startBacklogInBackground(hasTui: boolean): void {
  const child = spawn('pnpm', browserArgs(hasTui), {
    cwd: repositoryRoot,
    detached: true,
    stdio: 'ignore',
  })
  child.unref()
  console.log(`Backlog 看板已在后台启动：http://127.0.0.1:${BACKLOG_PORT}（停止：pkill -f "backlog browser"）`)
}
