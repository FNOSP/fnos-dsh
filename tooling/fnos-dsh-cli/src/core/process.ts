import { execFile, spawn } from 'node:child_process'

export type RunCommandOptions = {
  /** Replacement environment for the child; defaults to the inherited one. */
  env?: NodeJS.ProcessEnv
  /**
   * 将父进程收到的中断信号转发给子进程，并等待子进程收尾后再返回。
   *
   * 无 TTY 的常驻任务不会和父进程共用终端前台进程组，父进程直接退出会把子进程留成
   * 孤儿；`turbo` 的 Node 包装层在非 Windows 上又吞掉直接发给自己的 SIGINT，所以
   * 这里统一改用它支持的 SIGTERM 触发优雅关闭。
   */
  forwardSignals?: boolean
}

export function runCommand(command: string, args: string[], cwd: string, options: RunCommandOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      ...(options.env === undefined ? {} : { env: options.env }),
    })
    const signalHandlers: Array<[NodeJS.Signals, () => void]> = []
    const removeSignalHandlers = () => {
      for (const [signal, handler] of signalHandlers) process.off(signal, handler)
    }
    if (options.forwardSignals) {
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
        const handler = () => {
          if (!child.killed) child.kill('SIGTERM')
        }
        signalHandlers.push([signal, handler])
        process.on(signal, handler)
      }
    }
    child.once('error', error => {
      removeSignalHandlers()
      reject(error)
    })
    child.once('exit', code => {
      removeSignalHandlers()
      if (code === 0) resolve()
      else reject(new Error(`${command} ${args.join(' ')} exited with code ${code ?? 'unknown'}`))
    })
  })
}

/**
 * 捕获命令的 stdout，用于读取 git 这类需要回读结果的小查询。
 *
 * 失败返回 `undefined` 而不是抛错：调用方通常有「取不到就退回另一来源」的分支
 * （`git describe` 在未打 tag 的提交上必然非零退出，那是正常状态而非错误）。
 */
export function captureCommandOutput(command: string, args: string[], cwd: string): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile(command, args, { cwd }, (error, stdout) => {
      resolve(error === null ? stdout : undefined)
    })
  })
}
