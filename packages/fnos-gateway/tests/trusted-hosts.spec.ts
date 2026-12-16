import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { formatTrustedHostIssues, validateTrustedHosts } from '../src/install-callback-helper/trusted-hosts.ts'

/**
 * FNOS-043：「可信访问地址」的校验（issue #30）。
 *
 * 事故链条：向导放行 `http://192.0.2.10` → DSH 的 `assertTrustedAuthority()`
 * 以「不是裸 host[:port]」拒绝 → `connection` 是 required 插件 → `dsh web`
 * exit 1 → 界面报「请检查 Node.js 依赖」，用户无法自救。
 *
 * 因此这里钉住三件事：与 DSH 相同的接受面、明确拒绝的诱因、以及三处实现
 * （向导正则 / 安装回调 / 启动日志）**判定一致**——两套规则漂移就会重新放行。
 */

const accepted = [
  '192.0.2.10',
  '192.0.2.10:5666',
  'nas',
  'nas.local',
  'nas.local:5666',
  'xn--fiqs8s.example',
  '[fd00::1]',
  '[fd00::1]:5666',
  'a.b-c_d:1',
  '192.0.2.10:65535',
]

const rejected: Array<[string, string]> = [
  ['http://192.0.2.10', 'scheme'],
  ['https://nas', 'scheme'],
  ['192.0.2.10/', 'path'],
  ['nas/web', 'path'],
  ['user@nas', 'userinfo'],
  ['nas 5666', 'whitespace'],
  ['nas\t5666', 'whitespace'],
  ['::1', 'ipv6-unbracketed'],
  ['fd00::1', 'ipv6-unbracketed'],
  ['[fd00::1', 'ipv6-unbracketed'],
  ['nas:', 'port-invalid'],
  ['nas:0', 'port-invalid'],
  ['nas:65536', 'port-invalid'],
  ['nas:05666', 'port-leading-zero'],
  ['-nas', 'host-invalid'],
  ['nas-', 'host-invalid'],
]

describe('FNOS-043 单条目判定与 DSH 一致', () => {
  it('接受裸 host / host:port / 方括号 IPv6 / punycode', () => {
    for (const value of accepted) {
      expect(validateTrustedHosts(value), value).toMatchObject({ ok: true, issues: [] })
    }
  })

  it('拒绝带协议头、路径、userinfo、空白、裸 IPv6 与非法端口', () => {
    for (const [value, problem] of rejected) {
      const result = validateTrustedHosts(value)
      expect(result.ok, value).toBe(false)
      expect(result.issues[0]?.problem, value).toBe(problem)
    }
  })

  it('多条目逐个判定，好的不掩盖坏的', () => {
    const result = validateTrustedHosts('nas:5666,http://bad,other:1')
    expect(result.ok).toBe(false)
    expect(result.entries).toBe(3)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toEqual({ entry: 'http://bad', problem: 'scheme' })
  })

  it('空条目（多余逗号）被拒', () => {
    expect(validateTrustedHosts('a,,b').issues.map(i => i.problem)).toEqual(['empty'])
    expect(validateTrustedHosts('a,').issues.map(i => i.problem)).toEqual(['empty'])
    expect(validateTrustedHosts(',a').issues.map(i => i.problem)).toEqual(['empty'])
  })

  it('整体为空视为未配置（升级路径上可能没有该值）', () => {
    expect(validateTrustedHosts('')).toEqual({ ok: true, entries: 0, issues: [] })
  })

  it('日志文案带上条目原文与原因', () => {
    const detail = formatTrustedHostIssues(validateTrustedHosts('http://192.0.2.10').issues)
    expect(detail).toContain('http://192.0.2.10')
    expect(detail).toContain('协议头')
  })
})

describe('FNOS-069 向导不再询问可信访问地址，改由安装/升级探测与菜单管理', () => {
  const wizards = ['install', 'config', 'upgrade'] as const
  const readWizard = (name: string): Array<{ items: Array<{ field?: string }> }> => JSON.parse(readFileSync(
    new URL(`../../../apps/fn-deepseek-harness/wizard/${name}`, import.meta.url),
    'utf8',
  )) as Array<{ items: Array<{ field?: string }> }>

  it('三份向导都不再包含监听端口与可信访问地址字段', () => {
    for (const name of wizards) {
      const fields = (readWizard(name)[0]?.items ?? []).map(item => item.field).filter((field): field is string => typeof field === 'string')
      expect(fields, name).toEqual(['wizard_npm_registry'])
      expect(fields, name).not.toContain('wizard_port')
      expect(fields, name).not.toContain('wizard_trusted_hosts')
      expect(fields, name).not.toContain('wizard_host')
    }
  })
})

describe('FNOS-043 安装与启动两侧都接上校验', () => {
  const installCallback = readFileSync(
    new URL('../../../apps/fn-deepseek-harness/cmd/install_callback', import.meta.url),
    'utf8',
  )
  const mainScript = readFileSync(
    new URL('../../../apps/fn-deepseek-harness/cmd/main', import.meta.url),
    'utf8',
  )

  it('安装回调改为探测并写入 dsh-web.env，不再依赖向导的可信地址字段', () => {
    const shellVariable = (name: string): string => '$' + `{${name}}`
    expect(installCallback).toContain('prepare_dsh_web_environment')
    expect(installCallback).toContain('prepare-dsh-web-env')
    expect(installCallback).toContain(`DSH_WEB_ENV_FILE="${shellVariable('TRIM_PKGVAR')}/dsh-web.env"`)
    // 老版本向导字段只作为兼容迁移输入，不再作为校验入口。
    expect(installCallback).not.toContain('validate_trusted_hosts()')
    // 探测失败（例如无法拿到端口）必须中止安装。
    expect(installCallback).toMatch(/prepare-dsh-web-env[\s\S]*fail_install/u)
  })

  it('启动脚本把非法值记进日志，并点明不是依赖问题', () => {
    expect(mainScript).toContain('report_trusted_hosts_configuration')
    expect(mainScript).toContain("validate-trusted-hosts")
    expect(mainScript).toContain('不是 Node.js 依赖问题')
    // 只记录，不改写用户输入。
    expect(mainScript).not.toContain('sed -e \'s#^[A-Za-z]')
  })

  it('启动脚本从探测写入的环境变量读取默认值，并把配置文件路径交给网关', () => {
    const shellVariable = (name: string): string => '$' + `{${name}}`
    expect(mainScript).toContain(`DSH_WEB_ENV_FILE="${shellVariable('TRIM_PKGVAR')}/dsh-web.env"`)
    expect(mainScript).toContain(`DSH_WEB_CONFIG_FILE="${shellVariable('TRIM_PKGVAR')}/gateway/dsh-web.json"`)
    expect(mainScript).toContain('load_dsh_web_environment')
    expect(mainScript).toContain(`GATEWAY_DSH_WEB_CONFIG="${shellVariable('DSH_WEB_CONFIG_FILE')}"`)
    expect(mainScript).toContain(`GATEWAY_DSH_WEB_ENV="${shellVariable('DSH_WEB_ENV_FILE')}"`)
    // 旧的向导变量默认值已移除。
    expect(mainScript).not.toContain('wizard_port')
    expect(mainScript).not.toContain('wizard_trusted_hosts')
  })
})

