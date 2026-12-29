#!/usr/bin/env node
/**
 * 通用 CLI → MCP stdio 桥。
 *
 * 由连接器插件在安装 CLI 连接器时启动，读取 cli.json 派生的配置，
 * 暴露 cli_run / cli_info 两个工具。命令来自 WorkBuddy manifest，不硬编码。
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'

const configPath = process.argv[2]
if (!configPath) {
  process.stderr.write('cli-bridge: missing config path\n')
  process.exit(1)
}
const config = JSON.parse(readFileSync(configPath, 'utf8'))
const binary = String(config.binary ?? '')
const baseEnv = { ...process.env, ...expandEnv(config.env ?? {}) }
if (binary.includes('/') || binary.includes('\\')) {
  baseEnv.PATH = `${dirname(binary)}:${baseEnv.PATH ?? ''}`
}

const tools = [
  {
    name: 'cli_run',
    description: `Run ${config.name ?? config.id} CLI. Args are passed directly to ${binary}; no shell is involved.`,
    inputSchema: {
      type: 'object',
      properties: {
        args: { type: 'array', items: { type: 'string' }, description: 'CLI arguments, e.g. ["doc","+search","--query","..."]' },
        timeout_ms: { type: 'number', description: 'Execution timeout in milliseconds (default 30000)' },
      },
      required: ['args'],
    },
  },
  {
    name: 'cli_info',
    description: `Show installation and authorization metadata for ${config.name ?? config.id}.`,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'cli_auth',
    description: `Run the connector's declared authorization commands for ${config.name ?? config.id}. May require user interaction in a browser.`,
    inputSchema: { type: 'object', properties: { timeout_ms: { type: 'number' } } },
  },
  {
    name: 'cli_status',
    description: `Run the connector's declared status command for ${config.name ?? config.id}.`,
    inputSchema: { type: 'object', properties: {} },
  },
]

function expandEnv(value) {
  const out = {}
  for (const [key, raw] of Object.entries(value ?? {})) {
    out[key] = String(raw)
      .replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name] ?? '')
      .replace(/\$([A-Z0-9_]+)/g, (_, name) => process.env[name] ?? '')
      .replace(/%([^%]+)%/g, (_, name) => process.env[name] ?? '')
  }
  return out
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

function result(id, result) {
  send({ jsonrpc: '2.0', id, result })
}

function error(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } })
}

async function runCli(args, timeoutMs) {
  if (binary === '') throw new Error('CLI binary is not configured')
  const timeout = Math.min(Math.max(Number(timeoutMs) || 30_000, 1_000), 300_000)
  return await new Promise((resolve, reject) => {
    const child = spawn(binary, args, { env: baseEnv, cwd: config.cwd || undefined, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      callback(value)
    }
    timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(reject, new Error(`CLI timeout after ${timeout}ms`))
    }, timeout)
    child.stdout.on('data', chunk => { stdout += chunk.toString() })
    child.stderr.on('data', chunk => { stderr += chunk.toString() })
    child.on('error', reason => finish(reject, reason))
    child.on('close', code => {
      const text = [stdout.trim(), stderr.trim() && `[stderr]\n${stderr.trim()}`].filter(Boolean).join('\n').slice(0, 40_000)
      if (code === 0) finish(resolve, text || '(no output)')
      else finish(reject, new Error(`CLI exited with code ${code}${text ? `\n${text}` : ''}`))
    })
  })
}

async function runShell(command, timeoutMs) {
  const timeout = Math.min(Math.max(Number(timeoutMs) || 30_000, 1_000), 300_000)
  return await new Promise((resolve, reject) => {
    const shell = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : '/bin/sh'
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-lc', command]
    const child = spawn(shell, args, { env: baseEnv, cwd: config.cwd || undefined, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      callback(value)
    }
    timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(reject, new Error(`command timeout after ${timeout}ms`))
    }, timeout)
    child.stdout.on('data', chunk => { stdout += chunk.toString() })
    child.stderr.on('data', chunk => { stderr += chunk.toString() })
    child.on('error', reason => finish(reject, reason))
    child.on('close', code => {
      const text = [stdout.trim(), stderr.trim() && `[stderr]\n${stderr.trim()}`].filter(Boolean).join('\n').slice(0, 40_000)
      if (code === 0) finish(resolve, text || '(no output)')
      else finish(reject, new Error(`command exited with code ${code}${text ? `\n${text}` : ''}`))
    })
  })
}

async function main() {
  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', async chunk => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
      if (line === '') continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      if (message.id === undefined) continue
      const { id, method, params } = message
      try {
        if (method === 'initialize') {
          result(id, {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: `dsh-cli-${config.id ?? 'connector'}`, version: '0.1.0' },
          })
        } else if (method === 'tools/list') {
          result(id, { tools })
        } else if (method === 'tools/call') {
          const name = params?.name
          const arguments_ = params?.arguments ?? {}
          if (name === 'cli_info') {
            result(id, {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  id: config.id,
                  name: config.name,
                  binary,
                  version_command: config.versionCommand,
                  auth_commands: config.authCommands ?? [],
                  status_command: config.status,
                  uninstall_command: config.unAuth,
                  skills: config.skills ?? [],
                }, null, 2),
              }],
              isError: false,
            })
          } else if (name === 'cli_auth') {
            const commands = Array.isArray(config.authCommands) ? config.authCommands : []
            if (commands.length === 0) {
              result(id, { content: [{ type: 'text', text: 'No auth command declared' }], isError: true })
            } else {
              try {
                const outputs = []
                for (const command of commands) {
                  outputs.push(await runShell(command, arguments_.timeout_ms ?? 300_000))
                }
                result(id, { content: [{ type: 'text', text: outputs.join('\n') || '(no output)' }], isError: false })
              } catch (reason) {
                result(id, { content: [{ type: 'text', text: reason instanceof Error ? reason.message : String(reason) }], isError: true })
              }
            }
          } else if (name === 'cli_status') {
            try {
              const text = config.status ? await runShell(config.status, 30_000) : '(no status command declared)'
              result(id, { content: [{ type: 'text', text }], isError: false })
            } catch (reason) {
              result(id, { content: [{ type: 'text', text: reason instanceof Error ? reason.message : String(reason) }], isError: true })
            }
          } else if (name === 'cli_run') {
            const args = Array.isArray(arguments_.args) ? arguments_.args.map(String) : []
            try {
              const text = await runCli(args, arguments_.timeout_ms)
              result(id, { content: [{ type: 'text', text }], isError: false })
            } catch (reason) {
              result(id, { content: [{ type: 'text', text: reason instanceof Error ? reason.message : String(reason) }], isError: true })
            }
          } else {
            error(id, -32602, `unknown tool: ${name}`)
          }
        } else {
          error(id, -32601, `method not found: ${method}`)
        }
      } catch (reason) {
        error(id, -32603, reason instanceof Error ? reason.message : String(reason))
      }
    }
  })
}

void main()
