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
})
