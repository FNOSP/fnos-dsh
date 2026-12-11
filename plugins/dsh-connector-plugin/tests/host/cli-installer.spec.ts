import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CliInstaller } from '../../src/host/installers/cli.ts'
import { McpInstaller, type McpManagerFace } from '../../src/host/installers/mcp.ts'
import { resolveSkillLocation } from '../../src/host/skill-scan.ts'

describe('CLI 连接器安装器', () => {
  it('按 cli.json 安装技能与 MCP 桥，启停同步技能，卸载清理', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cli-installer-'))
    process.env.DSH_HOME = join(root, 'dsh')
    const pluginDir = join(root, 'connector')
    await mkdir(join(pluginDir, 'skills', 'demo-skill'), { recursive: true })
    await writeFile(join(pluginDir, 'skills', 'demo-skill', 'SKILL.md'), '---\nname: demo-skill\n---\nbody\n', 'utf8')
    const binary = join(root, 'demo-cli')
    await writeFile(binary, '#!/bin/sh\necho 1.0.0\n', 'utf8')
    await import('node:fs/promises').then(({ chmod }) => chmod(binary, 0o755))

    const registrations = new Map<string, Record<string, unknown>>()
    const manager: McpManagerFace = {
      register(name, entry) {
        registrations.set(name, entry)
        return () => { registrations.delete(name) }
      },
      list: () => [],
    }
    const mcp = new McpInstaller()
    mcp.attach(manager)
    const installer = new CliInstaller(mcp)
    const artifact = await installer.install({ sourceId: 'workbuddy', kind: 'mcp', id: 'demo' }, {
      id: 'demo',
      name: 'Demo CLI',
      pluginDir,
      versionCommand: `${binary} --version`,
      minVersion: '1.0.0',
      init: '',
      authCommands: [],
      authSteps: [],
      unAuth: '',
      status: '',
      env: {},
    })
    expect(artifact.extra?.cli).toBe(true)
    expect(registrations.size).toBe(1)
    const entry = [...registrations.values()][0]!
    expect(JSON.stringify(entry)).toContain('cli-bridge.mjs')
    const skillPath = JSON.parse(String(artifact.extra?.cliSkillPaths))[0] as string
    expect((await stat(skillPath)).isDirectory()).toBe(true)
    const config = JSON.parse(await readFile(String(artifact.extra?.cliConfigPath), 'utf8')) as { binary: string }
    expect(config.binary).toBe(binary)

    await installer.setSkillsEnabled(artifact, false)
    const hidden = await resolveSkillLocation(skillPath)
    expect(hidden?.disabled).toBe(true)
    expect(await stat(skillPath).then(() => true).catch(() => false)).toBe(false)
    await installer.setSkillsEnabled(artifact, true)
    expect((await stat(skillPath)).isDirectory()).toBe(true)

    await installer.uninstall(artifact)
    expect(registrations.size).toBe(0)
    expect(await stat(skillPath).then(() => true).catch(() => false)).toBe(false)
  })

  it('多步授权会继续更新授权 URL', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cli-auth-multi-'))
    process.env.DSH_HOME = join(root, 'dsh')
    const pluginDir = join(root, 'connector')
    await mkdir(pluginDir, { recursive: true })
    const binary = join(root, 'multi-auth-cli')
    await writeFile(binary, `#!/bin/sh
case "$1" in
  version) echo 1.0.0 ;;
  auth)
    case "$2" in
      status) echo '{"identity":"bot"}' ;;
      login) echo 'https://example.com/first'; sleep 0.2; echo 'https://example.com/second' ;;
    esac ;;
esac
`, 'utf8')
    await import('node:fs/promises').then(({ chmod }) => chmod(binary, 0o755))
    const manager: McpManagerFace = { register: () => () => {}, list: () => [] }
    const mcp = new McpInstaller()
    mcp.attach(manager)
    const installer = new CliInstaller(mcp)
    const entry = {
      id: 'multi-auth',
      name: 'Multi Auth',
      pluginDir,
      versionCommand: `${binary} version`,
      minVersion: '1.0.0',
      init: '',
      authCommands: [`${binary} auth login`],
      authSteps: [{ id: 'auth', command: `${binary} auth login` }],
      unAuth: '',
      status: `${binary} auth status`,
      statusMatch: '',
      statusMatchJson: { identity: 'user' },
      env: {},
    }
    const started = await installer.beginAuth(entry)
    expect(started.url).toBe('https://example.com/first')
    await new Promise(resolve => setTimeout(resolve, 500))
    const status = await installer.authStatus(entry)
    expect(status.authUrl).toBe('https://example.com/second')
  })

  it('检测未授权、轮询授权结果并可退登', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cli-auth-'))
    process.env.DSH_HOME = join(root, 'dsh')
    const pluginDir = join(root, 'connector')
    await mkdir(pluginDir, { recursive: true })
    const statePath = join(root, 'authorized')
    const binary = join(root, 'auth-cli')
    await writeFile(binary, `#!/bin/sh
case "$1" in
  version) echo 1.0.0 ;;
  auth)
    case "$2" in
      status) if [ -f "${statePath}" ]; then echo '{"identity":"user"}'; else echo '{"identity":"bot"}'; fi ;;
      login) echo "https://example.com/oauth" ;;
      logout) rm -f "${statePath}" ;;
    esac ;;
esac
`, 'utf8')
    await import('node:fs/promises').then(({ chmod }) => chmod(binary, 0o755))
    const manager: McpManagerFace = { register: () => () => {}, list: () => [] }
    const mcp = new McpInstaller()
    mcp.attach(manager)
    const installer = new CliInstaller(mcp)
    const entry = {
      id: 'auth-demo',
      name: 'Auth Demo',
      pluginDir,
      versionCommand: `${binary} version`,
      minVersion: '1.0.0',
      init: '',
      authCommands: [`${binary} auth login`],
      authSteps: [{ id: 'auth', command: `${binary} auth login` }],
      unAuth: `${binary} auth logout`,
      status: `${binary} auth status`,
      statusMatch: '',
      statusMatchJson: { identity: 'user' },
      env: {},
    }
    const artifact = await installer.install({ sourceId: 'workbuddy', kind: 'mcp', id: 'auth-demo' }, entry)
    expect(artifact.extra?.cliAuthRequired).toBe(true)
    expect(artifact.extra?.cliCanLogout).toBe(true)
    expect(artifact.extra?.cliAuthorized).toBe(false)
    expect(artifact.extra?.cliAuthUrl).toBe('https://example.com/oauth')

    await writeFile(statePath, '1')
    expect(await installer.isAuthorized(entry, undefined, true)).toBe(true)
    const status = await installer.authStatus(entry)
    expect(status).toMatchObject({ authorized: true, canLogout: true })

    expect(await installer.logout(entry)).toBe(true)
    expect((await installer.authStatus(entry)).authorized).toBe(false)
  })
})
