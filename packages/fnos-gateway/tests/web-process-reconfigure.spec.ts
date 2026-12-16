import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WebProcessController, type WebProcessOptions } from '../src/server/web-process.ts'

/** 找一个当前空闲的端口（关闭后交给假 DSH 进程监听）。 */
async function freePort(): Promise<number> {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  if (address === null || typeof address === 'string') throw new Error('no port')
  await new Promise<void>(resolve => probe.close(() => resolve()))
  return address.port
}

/** 假 DSH Web：解析 `--port` 并在 127.0.0.1 上监听；端口以 1 结尾时直接退出模拟启动失败。 */
const FAKE_DSH = [
  'const http = require("node:http")',
  'const portIndex = process.argv.indexOf("--port")',
  'const port = Number(process.argv[portIndex + 1])',
  'if (process.argv.includes("--fail")) process.exit(1)',
  'http.createServer((req, res) => { res.writeHead(200); res.end("ok") }).listen(port, "127.0.0.1")',
  'setInterval(() => {}, 1000)',
].join(';')

function processOptions(directory: string, port: number): WebProcessOptions {
  return {
    command: process.execPath,
    args: [],
    cwd: directory,
    pidFile: join(directory, 'web.pid'),
    startingPidFile: join(directory, 'web.pid.starting'),
    lockFile: join(directory, 'web.lock'),
    healthUrl: `http://127.0.0.1:${String(port)}/`,
    healthTimeoutMs: 4_000,
    terminationTimeoutMs: 200,
  }
}

function spawnArgs(port: number, fail = false): string[] {
  return ['-e', FAKE_DSH, 'web', '--no-open', '--host', '127.0.0.1', '--port', String(port), '--trusted-host', 'nas.local', ...(fail ? ['--fail'] : [])]
}

async function healthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/`, { signal: AbortSignal.timeout(500) })
    return response.ok
  } catch {
    return false
  }
}

describe('FNOS-069 WebProcessController.reconfigure', () => {
  it('按新 args/healthUrl 重启：新端口健康、旧端口释放；并发调用合并为一次切换', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'fnos-web-reconfigure-'))
    const portA = await freePort()
    const portB = await freePort()
    const safeB = portB
    const initial: WebProcessOptions = { ...processOptions(directory, portA), args: spawnArgs(portA) }
    const next: WebProcessOptions = { ...processOptions(directory, safeB), args: spawnArgs(safeB) }
    const controller = new WebProcessController(initial)
    try {
      const started = await controller.start()
      expect(started.state).toBe('running')
      expect(await healthy(portA)).toBe(true)
      const [a, b] = await Promise.all([controller.reconfigure(next), controller.reconfigure(next)])
      expect(a.state).toBe('running')
      expect(b.state).toBe('running')
      expect(controller.options.healthUrl).toBe(`http://127.0.0.1:${String(safeB)}/`)
      // 旧进程已停止：已释放端口上不再有服务；新端口可访问。
      expect(await healthy(portA)).toBe(false)
      expect(await healthy(safeB)).toBe(true)
      expect(controller.options.args).toContain(String(safeB))
    } finally {
      await controller.stop()
      await rm(directory, { recursive: true, force: true })
    }
  }, 30_000)

  it('新参数启动失败时恢复旧参数并重新拉起旧进程，返回 error 带原因', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'fnos-web-reconfigure-fail-'))
    const port = await freePort()
    const badPort = await freePort()
    const initial: WebProcessOptions = { ...processOptions(directory, port), args: spawnArgs(port) }
    const bad: WebProcessOptions = { ...processOptions(directory, badPort), args: spawnArgs(badPort, true) }
    const controller = new WebProcessController(initial)
    try {
      expect((await controller.start()).state).toBe('running')
      expect(await healthy(port)).toBe(true)
      const result = await controller.reconfigure(bad)
      expect(result.state).toBe('error')
      expect(result.error).toContain('exited with code 1')
      // 参数恢复为旧值，旧端口重新可用。
      expect(controller.options.healthUrl).toBe(`http://127.0.0.1:${String(port)}/`)
      expect(controller.options.args).toContain(String(port))
      expect(await healthy(port)).toBe(true)
      expect(await healthy(badPort)).toBe(false)
    } finally {
      await controller.stop()
      await rm(directory, { recursive: true, force: true })
    }
  }, 30_000)
})
