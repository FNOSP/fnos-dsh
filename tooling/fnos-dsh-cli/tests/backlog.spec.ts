import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import {
  assertBacklogPortFree,
  BACKLOG_HOST,
  BACKLOG_PORT,
  backlogBrowserArgs,
  superviseBacklogProcess,
  type BoardSignalSource,
} from '../src/core/backlog.js'
import { DEV_BACKLOG_TASK } from '../src/core/turbo.js'

describe('Backlog 看板 Turbo 根任务', () => {
  it('在根 turbo.json 中声明为持久且不缓存的任务', () => {
    const turbo = JSON.parse(readFileSync(new URL('../../../turbo.json', import.meta.url), 'utf8')) as {
      tasks: Record<string, Record<string, unknown>>
    }
    expect(DEV_BACKLOG_TASK).toBe('//#dev:backlog')
    expect(turbo.tasks[DEV_BACKLOG_TASK]).toEqual({ cache: false, persistent: true })
  })

  it('根 dev:backlog 脚本交给 CLI 的看板任务，不自行后台化', () => {
    const rootPackage = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>
    }
    const script = rootPackage.scripts['dev:backlog']
    expect(script).toBe('pnpm exec fnos-dsh-cli backlog:board')
    expect(script).not.toMatch(/&|detached|nohup/u)
  })

  it('固定监听 127.0.0.1:6420，且始终非交互、不自动开浏览器', () => {
    expect(BACKLOG_HOST).toBe('127.0.0.1')
    expect(BACKLOG_PORT).toBe(6420)
    expect(backlogBrowserArgs()).toEqual([
      'browser',
      '--port',
      '6420',
      '--host',
      '127.0.0.1',
      '--no-open',
      '--non-interactive',
    ])
  })
})

describe('Backlog 看板固定端口预检', () => {
  async function occupiedPort(): Promise<{ port: number, close: () => Promise<void> }> {
    const server = createServer()
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, BACKLOG_HOST, () => resolve())
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('未能取得测试端口')
    return {
      port: address.port,
      close: () => new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve()))),
    }
  }

  it('目标端口已被占用时拒绝启动，不交给 backlog 自动改用下一个端口', async () => {
    const occupied = await occupiedPort()
    try {
      await expect(assertBacklogPortFree(occupied.port, BACKLOG_HOST)).rejects.toThrow(
        `${BACKLOG_HOST}:${occupied.port}`,
      )
    } finally {
      await occupied.close()
    }
  })

  it('目标端口空闲时放行，测试用临时端口释放后可用', async () => {
    const available = await occupiedPort()
    await available.close()
    await expect(assertBacklogPortFree(available.port, BACKLOG_HOST)).resolves.toBeUndefined()
  })
})

class FakeBoardChild extends EventEmitter {
  kill = vi.fn(() => true)
}

function createSupervisor(graceMs = 5000) {
  const signals = new EventEmitter()
  const child = new FakeBoardChild()
  const settled = superviseBacklogProcess(child as unknown as Pick<ChildProcess, 'once' | 'kill'>, {
    signals: signals as unknown as BoardSignalSource,
    graceMs,
  })
  return { signals, child, settled }
}

describe('Backlog 看板退出托管', () => {
  it.each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)('收到 %s 时向看板包装层转发 SIGTERM 并等待其退出', async (signal) => {
    const { signals, child, settled } = createSupervisor()
    signals.emit(signal)
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')

    child.emit('exit', 0, null)
    await expect(settled).resolves.toBeUndefined()
    for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      expect(signals.listenerCount(name)).toBe(0)
    }
  })

  it('优雅停机超时后升级为 SIGKILL', async () => {
    vi.useFakeTimers()
    try {
      const { signals, child, settled } = createSupervisor(3000)
      signals.emit('SIGINT')
      expect(child.kill).toHaveBeenLastCalledWith('SIGTERM')
      vi.advanceTimersByTime(2999)
      expect(child.kill).not.toHaveBeenCalledWith('SIGKILL')
      vi.advanceTimersByTime(1)
      expect(child.kill).toHaveBeenLastCalledWith('SIGKILL')
      child.emit('exit', null, 'SIGKILL')
      await expect(settled).resolves.toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('重复的退出信号只触发一次转发', async () => {
    const { signals, child, settled } = createSupervisor()
    signals.emit('SIGINT')
    signals.emit('SIGTERM')
    expect(child.kill).toHaveBeenCalledTimes(1)
    child.emit('exit', 0, null)
    await expect(settled).resolves.toBeUndefined()
  })

  it('看板异常退出时以错误结束并清理信号监听', async () => {
    const { signals, child, settled } = createSupervisor()
    child.emit('exit', 1, null)
    await expect(settled).rejects.toThrow('Backlog 看板异常退出（退出码 1）')
    for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      expect(signals.listenerCount(name)).toBe(0)
    }
  })
})
