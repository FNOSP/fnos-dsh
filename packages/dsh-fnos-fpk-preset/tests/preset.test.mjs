import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, join, relative } from 'node:path'
// eslint-disable-next-line test/no-import-node-test -- 纯配置包使用 Node 内置测试，不引入 Vitest
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const text = file => readFileSync(join(root, file), 'utf8')
const manifest = JSON.parse(text('package.json'))
const patchText = text('cordis.patch.yml')
const patch = parseDocument(patchText)
const skill = text('skills/fnos-fpk/SKILL.md')

/** 按配置树展开插件 id；分组也在同一行级清单中。 */
function flatten(rows) {
  return rows.flatMap(row => [row.id, ...(row.group === true ? flatten(row.config ?? []) : [])])
}

function preset() {
  assert.equal(patch.errors.length, 0, patch.errors.map(error => error.message).join('\n'))
  const top = patch.toJS()
  assert.ok(Array.isArray(top), 'patch 顶层应为数组')
  assert.equal(top.length, 1)
  assert.deepEqual(Object.keys(top[0]), ['insert'])
  assert.equal(top[0].insert.length, 1)
  const row = top[0].insert[0]
  assert.equal(row.id, 'preset-fnos-fpk')
  assert.equal(row.name, '@deepseek-ai/dsh-agent-preset')
  return row.config
}

test('manifest 声明一个无需构建的私有 DSH bundle', () => {
  assert.equal(manifest.name, '@tnnevol/dsh-fnos-fpk-preset')
  assert.equal(manifest.private, true)
  assert.equal(manifest.type, 'module')
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(manifest.description.length > 0)
  assert.ok(!manifest.dependencies, '纯配置包不增加运行时依赖')
})

test('patch 只插入独立预设，不覆盖内置预设', () => {
  const config = preset()
  assert.equal(config.id, 'fnos-fpk')
  assert.equal(config.order, 6)
  assert.ok(config.name && config.description)
  assert.match(config.description, /任意 fnOS|fnOS 项目/)
  assert.doesNotMatch(patchText, /^\s*-?\s*id:\s*preset-standard\s*$/m)
  const top = patch.toJS()
  for (const entry of top.slice(1)) assert.ok(entry.insert, '不能有替换或禁用其它行的条目')
})

test('pins complete standard preset composition and local skill discovery', () => {
  const config = preset()
  const expected = [
    'persona', 'agent-instructions', 'time-context', 'tool-bash', 'tool-pwsh', 'tool-fs',
    'tool-fs-search', 'tool-jobs', 'tool-schedule', 'skill-filesystem', 'tool-skill',
    'command-goal', 'tool-goal', 'planning', 'plan-mode', 'compaction', 'compaction-basic',
    'command-compact', 'tool-result-pruner', 'delegation', 'tool-subagent-control', 'tool-subagent',
    'tool-subagent-fork', 'workflow-ptc', 'tool-workflow', 'tool-ask-user', 'tool-todo',
    'tool-web', 'tool-cordis', 'present', 'tool-document', 'tool-plugin-manager', 'tool-plugin-market',
  ]
  assert.deepEqual(flatten(config.plugins), expected)
  const group = id => config.plugins.find(row => row.id === id)
  assert.equal(group('planning').group, true)
  assert.deepEqual(group('planning').isolate, { planMode: true })
  assert.deepEqual(group('compaction').isolate, { compaction: true, toolResultPruner: true })
  assert.deepEqual(group('delegation').isolate, { workflowEngine: true })
  const skillFs = config.plugins.find(row => row.id === 'skill-filesystem')
  assert.equal(skillFs.config.customSkillDirs.length, 2)
  assert.ok(skillFs.config.customSkillDirs.every(path => path.endsWith("'skills')")))
  assert.match(skillFs.config.customSkillDirs[0], /@deepseek-ai\/dsh-agent-preset\/package\.json/)
  assert.match(skillFs.config.customSkillDirs[1], /@tnnevol\/dsh-fnos-fpk-preset\/package\.json/)
  assert.match(skillFs.config.customSkillDirs[1], /baseUrl/)
  assert.equal(config.plugins.find(row => row.id === 'tool-bash').disabled, "process.platform === 'win32'")
  assert.equal(config.plugins.find(row => row.id === 'tool-pwsh').disabled, "process.platform !== 'win32'")
  assert.match(config.plugins.find(row => row.id === 'tool-plugin-manager').disabled, /profileContext/)
  assert.equal(config.plugins.find(row => row.id === 'tool-plugin-market').disabled, true)
})

test('persona 是通用的，不依赖具体项目或设备', () => {
  const persona = preset().plugins.find(row => row.id === 'persona').config.prefix
  assert.match(persona, /任意 fnOS|任意 fnos/)
  assert.match(persona, /fnnas-docs/)
  assert.match(persona, /fnos-cli/)
  assert.match(persona, /dry-run/)
  assert.match(persona, /授权/)
  assert.doesNotMatch(persona, /\{\{/)
  for (const scenario of ['fn-deepseek-harness', '192.168.', '/Users/', 'tnnevol']) {
    assert.ok(!persona.includes(scenario), `persona 不应绑定 ${scenario}`)
  }
})

test('fnos-fpk skill 有可触发的 metadata，并覆盖关键安全边界', () => {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(skill)
  assert.ok(frontmatter)
  assert.match(frontmatter[1], /^name: fnos-fpk$/m)
  assert.match(frontmatter[1], /^description: .*fnOS.*FPK/m)
  for (const needle of [
    'fnnas-docs', 'fnos-cli', 'fnpack create', '--template docker', 'manifest 是 INI',
    'run-as: package', 'TRIM_APPDEST', '--nosign', 'x86 与 arm', '--help',
    'dry-run', '--yes', '--volume-id', '--accept-package-risk', 'fingerprint',
    '明确同意', '只读', 'logger list', 'monitor', '脱敏',
    '不要通过 SSH', '不要默认 localhost', '不自动追加 `--yes`',
  ]) {
    assert.ok(skill.includes(needle), `skill 缺少关键约束: ${needle}`)
  }
  assert.match(skill, /预演.*不会调用安装任务/s)
  assert.match(skill, /预演.*授权|授权.*预演/s)
  assert.match(skill, /不要.*令牌|令牌.*不要|不要.*密码/s)
  assert.doesNotMatch(skill, /--no-sign/)
})

test('包内文本没有开发者绝对路径或具体测试设备', () => {
  const walk = dir => readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : extname(full) === '.md' || extname(full) === '.json' ? [full] : []
  })
  const files = ['README.md', 'cordis.patch.yml', ...walk('tests').map(file => relative(root, file)), ...walk('skills')]
  // 测试代码自身包含被禁止的检查样例，不扫描它。
  for (const file of files.filter(file => !file.startsWith('tests/'))) {
    const content = readFileSync(join(root, file), 'utf8')
    assert.doesNotMatch(content, /\/Users\/[A-Za-z0-9._-]+\/|C:\\Users\\|(?:192\.168|10\.\d{1,3})\.\d{1,3}\.\d{1,3}/, file)
  }
})
