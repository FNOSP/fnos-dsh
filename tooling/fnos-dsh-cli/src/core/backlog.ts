import { spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { repositoryRoot } from '../config/paths.js'

/** 看板固定监听地址：开发态约定，不随端口占用自动漂移。 */
export const BACKLOG_HOST = '127.0.0.1'
export const BACKLOG_PORT = 6420
const SHUTDOWN_GRACE_MS = 5000

/**
 * 看板进程参数：固定端口和非交互模式。
 *
 * `--non-interactive` 让 backlog 不向 stdin 询问端口，`--no-open` 不自行拉起浏览器；
 * Turbo TUI 拥有键盘，两者缺一都会把交互或窗口留给看板进程。
 */
export function backlogBrowserArgs(): string[] {
  return ['browser', '--port', String(BACKLOG_PORT), '--host', BACKLOG_HOST, '--no-open', '--non-interactive']
}

/** 解析仓库锁定的 backlog CLI，避免使用开发机 PATH 上碰巧存在的版本。 */
export function resolveBacklogCli(): string {
  const require = createRequire(join(repositoryRoot, 'package.json'))
  try {
    return require.resolve('backlog.md/cli.js')
  } catch {
    throw new Error('缺少 backlog.md：请先在仓库根目录运行 pnpm install')
  }
}

/**
 * 启动前检查固定端口仍可用。
 *
 * `backlog browser --non-interactive` 遇到端口被占会自动改用下一个端口并继续启动。
 * 固定地址是开发约定，所以这里在启动前拒绝已被占用的端口，而不是让看板悄悄漂移。
 */
export async function assertBacklogPortFree(
  port: number = BACKLOG_PORT,
  host: string = BACKLOG_HOST,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer()
    probe.once('error', error => {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'EADDRINUSE') {
        reject(new Error(`Backlog 看板未启动：${host}:${port} 已被占用。请先停止占用该端口的进程，固定端口不会自动漂移。`))
        return
      }
      reject(error)
    })
    probe.listen({ port, host, exclusive: true }, () => {
      probe.close(error => (error ? reject(error) : resolve()))
    })
  })
}

/** 看板进程的终止信号来源；生产是 `process`，测试可替换为独立事件源。 */
export type BoardSignalSource = {
  on(signal: NodeJS.Signals, listener: () => void): unknown
  off(signal: NodeJS.Signals, listener: () => void): unknown
}

export type BoardSupervisionOptions = {
  signals?: BoardSignalSource
  /** 优雅停机等待上限；超时后向子进程发送 SIGKILL。 */
  graceMs?: number
}

/**
 * 托管看板子进程：收到终端或 Turbo 发来的退出信号时，向看板包装层发送 SIGTERM。
 *
 * backlog 的 Node 包装层对终端的 SIGINT 留空等待原生二进制自行处理；如果只把信号
 * 发给该包装层，原生看板不会收到。因此统一发送 SIGTERM，由包装层转发给原生二进制
 * 完成优雅停机；超时仍未退出则强制结束。子进程正常退出或启动失败后都会移除监听。
 */
export function superviseBacklogProcess(
  child: Pick<ChildProcess, 'once' | 'kill'>,
  options: BoardSupervisionOptions = {},
): Promise<void> {
  const signals = options.signals ?? process
  const graceMs = options.graceMs ?? SHUTDOWN_GRACE_MS

  return new Promise<void>((resolve, reject) => {
    const signalHandlers: Array<[NodeJS.Signals, () => void]> = []
    let stopping = false
    let settled = false
    let forceKill: NodeJS.Timeout | undefined

    const cleanup = () => {
      for (const [signal, listener] of signalHandlers) signals.off(signal, listener)
      if (forceKill !== undefined) clearTimeout(forceKill)
    }
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      cleanup()
      if (error === undefined) resolve()
      else reject(error)
    }
    const forwardShutdown = () => {
      if (stopping || settled) return
      stopping = true
      child.kill('SIGTERM')
      forceKill = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // 子进程可能恰好在优雅停机窗口结束时退出。
        }
      }, graceMs)
      forceKill.unref()
    }

    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      signalHandlers.push([signal, forwardShutdown])
      signals.on(signal, forwardShutdown)
    }

    child.once('error', (error: Error) => {
      finish(new Error(`无法启动 Backlog 看板：${error.message}`))
    })
    child.once('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      if (stopping || code === 0) {
        finish()
        return
      }
      finish(new Error(`Backlog 看板异常退出（${signal ?? `退出码 ${code}`}）`))
    })
  })
}

/** 在 Turbo task 内托管看板：固定 127.0.0.1:6420，并跟随父任务退出。 */
export async function runBacklogBoard(): Promise<void> {
  await assertBacklogPortFree()
  const cli = resolveBacklogCli()
  const child = spawn(process.execPath, [cli, ...backlogBrowserArgs()], {
    cwd: repositoryRoot,
    stdio: 'inherit',
  })
  await superviseBacklogProcess(child)
}
