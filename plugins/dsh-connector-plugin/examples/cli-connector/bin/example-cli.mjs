#!/usr/bin/env node
/**
 * 示例 CLI：模拟一个自带登录态的第三方命令行程序。
 *
 * 仅用于演示独立 CLI 连接器插件包如何通过官方 cliAccounts 驱动本机 CLI：
 * 支持 --home <目录> 指定私有配置目录，status/login/logout/version 均输出 JSON。
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const argv = process.argv.slice(2)
let home = process.env.EXAMPLE_CLI_HOME ?? join(process.env.HOME ?? process.cwd(), '.example-cli')
const rest = []
for (let index = 0; index < argv.length; index += 1) {
  if (argv[index] === '--home' && argv[index + 1] !== undefined) {
    home = argv[index + 1]
    index += 1
    continue
  }
  rest.push(argv[index])
}
const [command, ...args] = rest
const json = args.includes('--json')
const accountFile = join(home, 'account.json')

function out(value) {
  process.stdout.write(`${typeof value === 'string' ? value : JSON.stringify(value)}\n`)
}

function readAccount() {
  try {
    return JSON.parse(readFileSync(accountFile, 'utf8'))
  } catch {
    return undefined
  }
}

switch (command) {
  case 'version':
    out('example-cli 0.4.0')
    break
  case 'status': {
    const account = readAccount()
    if (json) out(account?.token ? { state: 'connected', user: account.user ?? 'demo' } : { state: 'signed-out' })
    else out(account?.token ? 'connected' : 'signed-out')
    break
  }
  case 'login': {
    // 真实 CLI 通常会打印授权链接并等待浏览器/设备授权完成；这里立即完成，便于自动化测试。
    out(json ? { event: 'authorization', url: 'https://example.com/authorize?device=demo-code' } : 'Open https://example.com/authorize?device=demo-code')
    mkdirSync(home, { recursive: true })
    writeFileSync(accountFile, JSON.stringify({ token: 'demo-token', user: 'demo' }))
    out(json ? { event: 'authorized', user: 'demo' } : 'authorized')
    break
  }
  case 'logout':
    rmSync(accountFile, { force: true })
    out('signed out')
    break
  default:
    process.stderr.write(`example-cli: unknown command ${command ?? ''}\n`)
    process.exit(2)
}
