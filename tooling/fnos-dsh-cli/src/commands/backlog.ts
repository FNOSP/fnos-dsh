import { repositoryRoot } from '../config/paths.js'
import { runCommand } from '../core/process.js'

/**
 * 启动 backlog 看板（browser 模式）。
 *
 * backlog 不在 pnpm workspace 内（它是一个独立工具，数据目录 `backlog/` 还挂在
 * 另一个 git 分支上），因此不能像 docs 那样作为 Turbo 任务参与同一个 watch，
 * 只能直接前台运行：Turbo 的 TUI 与这个前台进程会同时抢终端输入输出。
 *
 * 用 `pnpm exec backlog` 而不是裸 `backlog`：项目已把 `backlog.md` 声明为根
 * devDependency，这样用的是仓库锁定的版本，而不是开发机 PATH 上碰巧存在的那个。
 *
 * @param hasTui 是否有可用终端。无终端（CI、管道、后台任务）时不自动打开浏览器，
 *   并让 CLI 自己挑空闲端口，避免交互式询问在没有 stdin 的环境里卡住。
 */
export function runBacklog(hasTui: boolean): Promise<void> {
  const args = ['exec', 'backlog', 'browser']
  if (!hasTui) args.push('--non-interactive', '--no-open')
  return runCommand('pnpm', args, repositoryRoot)
}
