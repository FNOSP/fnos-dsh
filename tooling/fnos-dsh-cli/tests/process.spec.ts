import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCommand } from '../src/core/process.js'

describe('runCommand 中断信号转发', () => {
  it('收到 SIGINT 时向常驻子进程发送 SIGTERM，并等它退出后返回', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fnos-dsh-process-'))
    const ready = join(dir, 'ready')
    const stopped = join(dir, 'stopped')
    const script = [
      "const fs = require('node:fs')",
      `fs.writeFileSync(${JSON.stringify(ready)}, 'ready')`,
      `process.on('SIGTERM', () => { fs.writeFileSync(${JSON.stringify(stopped)}, 'term'); process.exit(0) })`,
      'setInterval(() => {}, 1000)',
    ].join(';')
    try {
      const before = new Set(process.listeners('SIGINT'))
      const running = runCommand(process.execPath, ['-e', script], dir, { forwardSignals: true })
      for (let i = 0; i < 100; i++) {
        try {
          await readFile(ready, 'utf8')
          break
        } catch {
          await new Promise(resolve => setTimeout(resolve, 20))
        }
      }
      await readFile(ready, 'utf8')
      const installed = process.listeners('SIGINT').filter(listener => !before.has(listener))
      expect(installed).toHaveLength(1)
      ;(installed[0] as () => void)()
      await expect(running).resolves.toBeUndefined()
      await expect(readFile(stopped, 'utf8')).resolves.toBe('term')
      expect(process.listeners('SIGINT').filter(listener => !before.has(listener))).toHaveLength(0)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
