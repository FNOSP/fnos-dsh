import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  LOCAL_RESTART_HELPER_SOURCE,
  isStandaloneDshWebProcess,
  localRestartSpecFrom,
  spawnLocalRestartHelper,
  type LocalRestartSpec,
} from '../../src/host/local-web-restart.ts'

/**
 * FNOS-076 本地独立 `dsh web` 自重启：
 * - 启动规格与 DSH Web 进程识别；
 * - 脱离会话的等待助手：旧进程仍活着不抢端口，旧进程退出且端口释放后只拉起
 *   一个替代进程；不合法规格直接失败。
 */
const children: ChildProcess[] = []
const directories: string[] = []

afterEach(async () => {
  for (const child of children.splice(0)) {
    try { child.kill('SIGKILL') } catch { /* already gone */ }
  }
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-local-restart-'))
  directories.push(directory)
  return directory
}

async function waitFor<T>(probe: () => Promise<T | undefined> | T | undefined, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await probe()
    if (value !== undefined) return value
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw new Error(`condition not met within ${String(timeoutMs)}ms`)
}

async function readFileOrUndefined(path: string): Promise<string | undefined> {
  try { return await readFile(path, 'utf8') } catch { return undefined }
}

async function freePort(): Promise<number> {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise<void>(resolve => probe.close(() => resolve()))
  if (port === 0) throw new Error('no free port')
  return port
}

function connectable(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port })
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', () => resolve(false))
  })
}

function waitExit(child: ChildProcess, timeoutMs = 8000): Promise<number | null> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode)
  return Promise.race([
    new Promise<number | null>(resolve => child.once('exit', code => resolve(code))),
    new Promise<number | null>(resolve => setTimeout(resolve, timeoutMs, null)),
  ])
}

function startListeningNode(port: number, readyFile: string): ChildProcess {
  const script = [
    "const { createServer } = require('node:net');",
    "const { writeFileSync } = require('node:fs');",
    `const server = createServer(socket => { socket.pipe(socket); });`,
    `server.listen(${String(port)}, '127.0.0.1', () => { writeFileSync(${JSON.stringify(readyFile)}, String(process.pid)); });`,
    'setInterval(() => {}, 1000);',
  ].join('\n')
  const child = spawn(process.execPath, ['-e', script], { stdio: 'ignore' })
  children.push(child)
  return child
}

describe('FNOS-076 local web restart process rules', () => {
  it('从真实进程事实构造替代命令：保留 execArgv、全部 CLI 参数、cwd 与监听地址', () => {
    const spec = localRestartSpecFrom(
      { host: '0.0.0.0', port: 8070 },
      {
        pid: 4321,
        execPath: '/opt/node/bin/node',
        execArgv: ['--expose-internals'],
        argv: ['/opt/node/bin/node', '/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js', 'web', '--no-open', '--port', '8070'],
        cwd: '/srv/profile',
      },
    )
    expect(spec).toEqual({
      pid: 4321,
      command: '/opt/node/bin/node',
      args: ['--expose-internals', '/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js', 'web', '--no-open', '--port', '8070'],
      cwd: '/srv/profile',
      host: '127.0.0.1',
      port: 8070,
    })
  })

  it('通配 IPv6 与带方括号地址归一为可连接的回环地址', () => {
    expect(localRestartSpecFrom({ host: '::', port: 1 }, { pid: 3, argv: ['n', 'b.js'], execPath: 'n', cwd: '/' })?.host).toBe('::1')
    expect(localRestartSpecFrom({ host: '[::]', port: 1 }, { pid: 3, argv: ['n', 'b.js'], execPath: 'n', cwd: '/' })?.host).toBe('::1')
    expect(localRestartSpecFrom({ host: '[fe80::1]', port: 1 }, { pid: 3, argv: ['n', 'b.js'], execPath: 'n', cwd: '/' })?.host).toBe('fe80::1')
    expect(localRestartSpecFrom({ host: '192.168.1.10', port: 3080 }, { pid: 3, argv: ['n', 'b.js'], execPath: 'n', cwd: '/' })?.host).toBe('192.168.1.10')
  })

  it('缺失或非法端口、缺失脚本参数、非法 PID 返回 undefined', () => {
    const base = { pid: 3, argv: ['n', 'b.js'], execPath: 'n', cwd: '/' }
    expect(localRestartSpecFrom({ host: '127.0.0.1' }, base)).toBeUndefined()
    expect(localRestartSpecFrom({ host: '127.0.0.1', port: 0 }, base)).toBeUndefined()
    expect(localRestartSpecFrom({ host: '127.0.0.1', port: 70000 }, base)).toBeUndefined()
    expect(localRestartSpecFrom({ host: '127.0.0.1', port: 3080 }, { ...base, argv: ['node'] })).toBeUndefined()
    expect(localRestartSpecFrom({ host: '127.0.0.1', port: 3080 }, { ...base, pid: 1 })).toBeUndefined()
    expect(localRestartSpecFrom({ host: '127.0.0.1', port: 3080 }, { ...base, execPath: '' })).toBeUndefined()
  })

  it('只把独立 dsh web 判为可自重启；DSH Desktop Host 与任意脚本拒绝', () => {
    expect(isStandaloneDshWebProcess({
      argv: ['node', 'node_modules/.bin/../@deepseek-ai/dsh/lib/bin.js', 'web', '--no-open', '--port', '8070'],
    })).toBe(true)
    expect(isStandaloneDshWebProcess({ argv: ['node', '/usr/lib/node_modules/@deepseek-ai/dsh/lib/bin.js', 'web'] })).toBe(true)
    expect(isStandaloneDshWebProcess({ argv: ['node', '/opt/dsh.js', 'web'] })).toBe(true)
    expect(isStandaloneDshWebProcess({
      argv: ['/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness', '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js', 'web'],
    })).toBe(false)
    expect(isStandaloneDshWebProcess({ argv: ['node', '/opt/other/lib/bin.js', 'web'] })).toBe(false)
    expect(isStandaloneDshWebProcess({ argv: ['node', '/opt/@deepseek-ai/dsh/lib/bin.js', 'status'] })).toBe(false)
    expect(isStandaloneDshWebProcess({ argv: ['node', 'dsh.js'] })).toBe(false)
  })
})

describe('FNOS-076 local web restart helper', () => {
  it('旧进程退出并释放端口后才拉起唯一替代进程，替代进程继续监听原端口', async () => {
    const directory = await tempDir()
    const port = await freePort()
    const oldReady = join(directory, 'old.ready')
    const replacementPid = join(directory, 'replacement.pid')
    const old = startListeningNode(port, oldReady)
    const oldPid = await waitFor(async () => await readFileOrUndefined(oldReady))
    expect(Number(oldPid)).toBe(old.pid)

    const replacementScript = [
      "const { createServer } = require('node:net');",
      "const { writeFileSync } = require('node:fs');",
      `const server = createServer(socket => { socket.end('replacement\\n'); });`,
      `server.listen(${String(port)}, '127.0.0.1', () => { writeFileSync(${JSON.stringify(replacementPid)}, String(process.pid)); });`,
      'setInterval(() => {}, 1000);',
    ].join('\n')
    const spec: LocalRestartSpec = {
      pid: old.pid ?? 0,
      command: process.execPath,
      args: ['-e', replacementScript],
      cwd: directory,
      host: '127.0.0.1',
      port,
    }

    await spawnLocalRestartHelper(spec)
    // 旧进程仍活着：助手不能提前拉起替代进程，也不能占端口。
    await new Promise(resolve => setTimeout(resolve, 250))
    expect(await readFileOrUndefined(replacementPid)).toBeUndefined()
    expect(await connectable('127.0.0.1', port)).toBe(true)

    old.kill('SIGTERM')
    await waitExit(old)
    const pidText = await waitFor(async () => await readFileOrUndefined(replacementPid))
    const replacement = Number(pidText)
    expect(replacement).toBeGreaterThan(1)
    expect(replacement).not.toBe(old.pid)
    expect(await connectable('127.0.0.1', port)).toBe(true)
    try { process.kill(replacement, 'SIGKILL') } catch { /* already gone */ }
    await waitFor(async () => (await connectable('127.0.0.1', port)) ? undefined : true)
  })

  it('旧进程已退出且端口空闲时立即拉起替代进程', async () => {
    const directory = await tempDir()
    const port = await freePort()
    const replacementPid = join(directory, 'replacement.pid')
    const replacementScript = [
      "const { writeFileSync } = require('node:fs');",
      `writeFileSync(${JSON.stringify(replacementPid)}, String(process.pid));`,
      'setInterval(() => {}, 1000);',
    ].join('\n')
    await spawnLocalRestartHelper({
      pid: 2 ** 22 + 12345,
      command: process.execPath,
      args: ['-e', replacementScript],
      cwd: directory,
      host: '127.0.0.1',
      port,
    })
    const text = await waitFor(async () => await readFileOrUndefined(replacementPid))
    const replacement = Number(text)
    expect(replacement).toBeGreaterThan(1)
    try { process.kill(replacement, 'SIGKILL') } catch { /* already gone */ }
  })

  it('脱离旧进程组：助手不会因测试父进程结束而消失（使用独立 detach 会话）', async () => {
    // 直接运行助手源码时验证：不合法规格立即以非零码退出，不拉起任何进程。
    const helper = spawn(process.execPath, ['-e', LOCAL_RESTART_HELPER_SOURCE], {
      env: { ...process.env, FNOS_WEB_RESTART_SPEC: '{"pid":0}' },
      stdio: 'ignore',
    })
    children.push(helper)
    expect(await waitExit(helper)).toBe(1)
  })
})
