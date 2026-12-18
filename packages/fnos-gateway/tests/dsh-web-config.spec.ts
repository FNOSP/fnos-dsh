import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_DSH_WEB_HOST,
  DEFAULT_DSH_WEB_PORT,
  formatTrustedAuthority,
  isValidWebHost,
  parseDshWebEnvText,
  parseDshWebPort,
  resolveDshWebConfig,
  serializeDshWebEnvText,
  validateDshWebConfigInput,
} from '../src/config/dsh-web-config.ts'
import {
  dshWebFilePaths,
  readDshWebConfigFile,
  readDshWebEnvFile,
  resolveDshWebConfigFromFiles,
  resolveDshWebConfigFromFilesSync,
  writeDshWebConfigFile,
  writeDshWebEnvFile,
} from '../src/config/dsh-web-files.ts'
import { detectFreePort, prepareDshWebEnv, selectIntranetAddresses } from '../src/install-callback-helper/web-runtime-detect.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-dsh-web-config-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  return directory
}

describe('FNOS-069 DSH Web 配置解析优先级', () => {
  const envFile = {
    DSH_INTRANET_IPS: '192.168.1.10,10.0.0.5',
    DSH_WEB_HOST: '192.168.1.10',
    DSH_UPSTREAM_PORT: '45678',
    DSH_TRUSTED_HOSTS: '192.168.1.10',
  }

  it('没有任何配置时回退内置默认', () => {
    const resolved = resolveDshWebConfig({})
    expect(resolved.host).toBe(DEFAULT_DSH_WEB_HOST)
    expect(resolved.port).toBe(DEFAULT_DSH_WEB_PORT)
    expect(resolved.trustedHosts).toBe('')
    expect(resolved.publicUrl).toBe('')
    expect(resolved.tls).toBe(false)
    expect(resolved.sources).toEqual({ host: 'default', port: 'default', trustedHosts: 'default', publicUrl: 'default', tls: 'default' })
  })

  it('菜单缺省时使用安装/升级探测写入的环境变量', () => {
    const resolved = resolveDshWebConfig({ envFile })
    expect(resolved.host).toBe('192.168.1.10')
    expect(resolved.port).toBe(45678)
    // FNOS-070：默认可信地址包含探测到的全部内网网段
    expect(resolved.trustedHosts).toBe('192.168.1.10,10.0.0.5')
    expect(resolved.sources).toEqual({ host: 'env', port: 'env', trustedHosts: 'env', publicUrl: 'default', tls: 'default' })
  })

  it('没有 DSH_WEB_HOST 时从 DSH_INTRANET_IPS 取第一个内网 IP；可信地址同样回退', () => {
    const resolved = resolveDshWebConfig({ envFile: { DSH_INTRANET_IPS: '10.0.0.5,192.168.1.10', DSH_UPSTREAM_PORT: '41000' } })
    expect(resolved.host).toBe('10.0.0.5')
    expect(resolved.trustedHosts).toBe('10.0.0.5,192.168.1.10')
    expect(resolved.sources.host).toBe('env')
    expect(resolved.sources.trustedHosts).toBe('env')
  })

  it('菜单字段逐项优先于环境变量', () => {
    const resolved = resolveDshWebConfig({
      envFile,
      config: { version: 1, webHost: '10.0.0.5', webPort: 50000 },
    })
    expect(resolved.host).toBe('10.0.0.5')
    expect(resolved.port).toBe(50000)
    expect(resolved.trustedHosts).toBe('192.168.1.10,10.0.0.5')
    expect(resolved.sources).toEqual({ host: 'config', port: 'config', trustedHosts: 'env', publicUrl: 'default', tls: 'default' })
  })

  it('菜单的显式可信地址（含端口）优先并被拆分', () => {
    const resolved = resolveDshWebConfig({
      config: { version: 1, trustedHosts: 'nas.local:5666,[fd00::1]:5666' },
    })
    expect(resolved.trustedHostList).toEqual(['nas.local:5666', '[fd00::1]:5666'])
    expect(resolved.sources.trustedHosts).toBe('config')
  })

  it('非法环境变量被忽略并给告警，不阻止使用其它有效值', () => {
    const resolved = resolveDshWebConfig({
      processEnv: { DSH_WEB_HOST: '0.0.0.0', DSH_UPSTREAM_PORT: '99999', DSH_TRUSTED_HOSTS: 'http://bad' },
    })
    expect(resolved.host).toBe('127.0.0.1')
    expect(resolved.port).toBe(3080)
    expect(resolved.trustedHosts).toBe('')
    expect(resolved.warnings.join('\n')).toContain('DSH_WEB_HOST')
    expect(resolved.warnings.join('\n')).toContain('DSH_UPSTREAM_PORT')
    expect(resolved.warnings.join('\n')).toContain('DSH_TRUSTED_HOSTS')
  })

  it('IPv6 监听地址与方括号可信地址', () => {
    const resolved = resolveDshWebConfig({ envFile: { DSH_WEB_HOST: 'fd00::1', DSH_UPSTREAM_PORT: '41000', DSH_TRUSTED_HOSTS: '[fd00::1]' } })
    expect(resolved.host).toBe('fd00::1')
    expect(resolved.trustedHosts).toBe('[fd00::1]')
    expect(formatTrustedAuthority('fd00::1')).toBe('[fd00::1]')
  })

  it('本机网卡地址集合存在时，不在集合内的配置被忽略并回退', () => {
    const resolved = resolveDshWebConfig({
      config: { version: 1, webHost: '10.9.9.9' },
      envFile: { DSH_WEB_HOST: '192.168.1.10' },
      availableHosts: new Set(['192.168.1.10', '127.0.0.1']),
    })
    expect(resolved.host).toBe('192.168.1.10')
    expect(resolved.sources.host).toBe('env')
    expect(resolved.warnings.join('\n')).toContain('不是本机网卡地址')
  })
})

describe('FNOS-069 输入校验', () => {
  it('空字段表示删除菜单值，校验通过并生成空文档', () => {
    const result = validateDshWebConfigInput({ webHost: '', webPort: '', trustedHosts: '' })
    expect(result.ok).toBe(true)
    expect(result.document).toEqual({ version: 1 })
  })

  it('接受合法 host / port / trustedHosts', () => {
    const result = validateDshWebConfigInput({ webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10:5666,[fd00::1]' })
    expect(result.ok).toBe(true)
    expect(result.document).toEqual({ version: 1, webHost: '192.168.1.10', webPort: 45678, trustedHosts: '192.168.1.10:5666,[fd00::1]', trustedHostsExplicit: true })
  })

  it('拒绝通配监听地址与主机名', () => {
    for (const host of ['0.0.0.0', '::', 'localhost', 'nas.local', '192.168.1', ' 192.168.1.10']) {
      expect(isValidWebHost(host), host).toBe(false)
      expect(validateDshWebConfigInput({ webHost: host }).errors[0]?.code).toBe('invalid-host')
    }
  })

  it('端口 1-65535 的整数，拒绝前导零、小数、0 与越界', () => {
    expect(parseDshWebPort('1')).toBe(1)
    expect(parseDshWebPort('65535')).toBe(65535)
    expect(parseDshWebPort(45678)).toBe(45678)
    for (const value of ['0', '65536', '01234', '12.5', 'abc', '']) {
      expect(parseDshWebPort(value), value).toBeUndefined()
    }
    expect(parseDshWebPort(12.5)).toBeUndefined()
    expect(validateDshWebConfigInput({ webPort: '70000' }).errors[0]?.code).toBe('invalid-port')
  })

  it('可信地址沿用 DSH 口径：不做静默改写，错误带详情', () => {
    const result = validateDshWebConfigInput({ trustedHosts: 'http://192.168.1.10' })
    expect(result.ok).toBe(false)
    expect(result.errors[0]?.field).toBe('trustedHosts')
    expect(result.errors[0]?.detail).toContain('协议头')
  })

  it('本机地址校验：不在网卡集合内的地址被拒绝', () => {
    const result = validateDshWebConfigInput({ webHost: '10.9.9.9' }, { availableHosts: new Set(['192.168.1.10']) })
    expect(result.ok).toBe(false)
    expect(result.errors[0]?.code).toBe('host-not-local')
  })
})

describe('FNOS-069 dsh-web.env 与 dsh-web.json 持久化', () => {
  it('env 文本只认四个约定键，忽略注释与未知键', () => {
    const parsed = parseDshWebEnvText('# c\nDSH_WEB_HOST=192.168.1.10\nDSH_UPSTREAM_PORT="45678"\nOTHER=1\n\nDSH_TRUSTED_HOSTS=192.168.1.10\n')
    expect(parsed).toEqual({ DSH_WEB_HOST: '192.168.1.10', DSH_UPSTREAM_PORT: '45678', DSH_TRUSTED_HOSTS: '192.168.1.10' })
    const serialized = serializeDshWebEnvText(parsed)
    expect(parseDshWebEnvText(serialized)).toEqual(parsed)
    expect(serialized).not.toContain('OTHER=')
  })

  it('原子写入两份文件（0600）并读回', async () => {
    const directory = await temporaryDirectory()
    const paths = dshWebFilePaths(directory)
    await writeDshWebConfigFile(paths.configPath, { version: 1, webHost: '192.168.1.10', webPort: 45678, trustedHosts: 'nas:5666' })
    await writeDshWebEnvFile(paths.envPath, { DSH_WEB_HOST: '192.168.1.11', DSH_UPSTREAM_PORT: '40000' })
    const config = await readDshWebConfigFile(paths.configPath)
    expect(config.document).toEqual({ version: 1, webHost: '192.168.1.10', webPort: 45678, trustedHosts: 'nas:5666' })
    const env = await readDshWebEnvFile(paths.envPath)
    expect(env.env).toEqual({ DSH_WEB_HOST: '192.168.1.11', DSH_UPSTREAM_PORT: '40000' })
    const resolved = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(resolved.resolved.sources).toEqual({ host: 'config', port: 'config', trustedHosts: 'config', publicUrl: 'default', tls: 'default' })
    const sync = resolveDshWebConfigFromFilesSync({ configPath: paths.configPath, envPath: paths.envPath })
    expect(sync.resolved.host).toBe('192.168.1.10')
    const { stat } = await import('node:fs/promises')
    expect((await stat(paths.configPath)).mode & 0o777).toBe(0o600)
    expect((await stat(paths.envPath)).mode & 0o777).toBe(0o600)
  })

  it('dsh-web.json 损坏时回退环境变量并给出告警，不删除文件', async () => {
    const directory = await temporaryDirectory()
    const paths = dshWebFilePaths(directory)
    await mkdir(join(directory, 'gateway'), { recursive: true })
    await writeFile(paths.configPath, '{not json', 'utf8')
    await writeDshWebEnvFile(paths.envPath, { DSH_WEB_HOST: '192.168.1.10', DSH_UPSTREAM_PORT: '45678' })
    const resolved = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(resolved.resolved.host).toBe('192.168.1.10')
    expect(resolved.resolved.port).toBe(45678)
    expect(resolved.resolved.warnings.join('\n')).toContain('不是合法 JSON')
    expect(await readFile(paths.configPath, 'utf8')).toBe('{not json')
  })

  it('菜单文件里非法字段被忽略', async () => {
    const directory = await temporaryDirectory()
    const paths = dshWebFilePaths(directory)
    await mkdir(join(directory, 'gateway'), { recursive: true })
    await writeFile(paths.configPath, JSON.stringify({ version: 1, webHost: '0.0.0.0', webPort: 45678 }), 'utf8')
    const resolved = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(resolved.resolved.port).toBe(45678)
    expect(resolved.resolved.host).toBe('127.0.0.1')
    expect(resolved.resolved.warnings.join('\n')).toContain('监听地址不合法')
  })
})

describe('FNOS-069 安装期探测', () => {
  it('只选物理网卡上启用中的非回环单播地址，排除 Docker/虚拟网卡地址', () => {
    const addresses = selectIntranetAddresses({
      docker0: [{ address: '172.17.0.1', netmask: '255.255.0.0', family: 'IPv4', mac: '', internal: false, cidr: '172.17.0.1/16' }],
      eth0: [
        { address: 'fe80::1', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', mac: '', internal: false, cidr: 'fe80::1/64', scopeid: 2 },
        { address: '8.8.4.4', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '8.8.4.4/24' },
        { address: '192.168.1.10', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '192.168.1.10/24' },
        { address: '169.254.1.2', netmask: '255.255.0.0', family: 'IPv4', mac: '', internal: false, cidr: '169.254.1.2/16' },
      ],
      lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '', internal: true, cidr: '127.0.0.1/8' }],
      'br-abc': [{ address: '10.0.0.5', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '10.0.0.5/24' }],
    })
    // 只收内网地址（公网 8.8.4.4、链路本地与回环都被过滤）；docker0 / br-abc 等虚拟网卡地址不进入默认内网/可信地址（FNOS-072）。
    expect(addresses).toEqual(['192.168.1.10'])
  })

  it('IPv6 唯一本地地址（ULA）可作为内网兜底，链路本地与公网 IPv6 被过滤', () => {
    const addresses = selectIntranetAddresses({
      eth0: [
        { address: '2001:db8::1', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', mac: '', internal: false, cidr: '2001:db8::1/64' },
        { address: 'fe80::1', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', mac: '', internal: false, cidr: 'fe80::1/64', scopeid: 2 },
        { address: 'fd12:3456:789a::1', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', mac: '', internal: false, cidr: 'fd12:3456:789a::1/64' },
      ],
    })
    expect(addresses).toEqual(['fd12:3456:789a::1'])
  })

  it('没有可用内网 IP 时回退 127.0.0.1 并告警', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    const result = await prepareDshWebEnv({
      envPath,
      interfaces: { lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '', internal: true, cidr: '127.0.0.1/8' }] },
      detectPort: async () => 45678,
    })
    expect(result.env.DSH_WEB_HOST).toBe('127.0.0.1')
    expect(result.env.DSH_UPSTREAM_PORT).toBe('45678')
    expect(result.env.DSH_TRUSTED_HOSTS).toBeUndefined()
    expect(result.warnings.join('\n')).toContain('未探测到可用的内网 IP')
  })

  it('随机可用端口确实可绑定', async () => {
    const port = await detectFreePort()
    expect(Number.isInteger(port)).toBe(true)
    expect(port).toBeGreaterThan(1024)
    expect(port).toBeLessThanOrEqual(65535)
  })

  it('每次安装/升级探测都按本次结果重写四个默认键并带代际标记', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    const interfaces = {
      eth0: [{ address: '192.168.1.10', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '192.168.1.10/24' }],
    }
    const first = await prepareDshWebEnv({ envPath, interfaces, detectPort: async () => 45678, force: true })
    expect(first.env).toEqual({
      DSH_INTRANET_IPS: '192.168.1.10',
      DSH_WEB_HOST: '192.168.1.10',
      DSH_UPSTREAM_PORT: '45678',
      DSH_TRUSTED_HOSTS: '192.168.1.10',
      DSH_WEB_DEFAULTS_REVISION: '1',
    })
    expect(first.changed).toBe(true)
    const written = await readFile(envPath, 'utf8')
    expect(written).toContain('DSH_WEB_DEFAULTS_REVISION=1')
    // 升级：即使旧默认值仍合法，也改用本次探测得到的内网 IP 与随机端口（旧默认值不再沿用）。
    const second = await prepareDshWebEnv({
      envPath,
      interfaces: { eth0: [{ address: '10.0.0.8', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '10.0.0.8/24' }] },
      detectPort: async () => 55555,
      force: true,
    })
    expect(second.env).toMatchObject({ DSH_WEB_HOST: '10.0.0.8', DSH_UPSTREAM_PORT: '55555', DSH_TRUSTED_HOSTS: '10.0.0.8', DSH_INTRANET_IPS: '10.0.0.8' })
    expect(second.changed).toBe(true)
    // 旧版写入的 env（缺代际标记、带旧向导迁入值）在强制模式下被替换为新探测结果。
    await writeDshWebEnvFile(envPath, { DSH_WEB_HOST: '192.168.124.181', DSH_UPSTREAM_PORT: '3080', DSH_TRUSTED_HOSTS: 'xiaomi-cn.fnos.net,192.168.0.19:5666' })
    const third = await prepareDshWebEnv({ envPath, interfaces, detectPort: async () => 50001, force: true })
    expect(third.env.DSH_UPSTREAM_PORT).toBe('50001')
    expect(third.env.DSH_TRUSTED_HOSTS).toBe('192.168.1.10')
    expect(third.env.DSH_WEB_HOST).toBe('192.168.1.10')
  })

  it('旧向导字段不进入默认值：仅记录告警，默认仍是探测到的内网 IP 与随机端口', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    const interfaces = {
      eth0: [{ address: '192.168.1.10', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '192.168.1.10/24' }],
    }
    const result = await prepareDshWebEnv({ envPath, interfaces, detectPort: async () => 45678, force: true, legacyPort: '3080', legacyTrustedHosts: 'xiaomi-cn.fnos.net,192.168.0.19:5666' })
    expect(result.migratedLegacy).toBe(false)
    expect(result.env.DSH_UPSTREAM_PORT).toBe('45678')
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('192.168.1.10')
    expect(result.env.DSH_WEB_HOST).toBe('192.168.1.10')
    expect(result.warnings.join('\n')).toContain('不再作为默认值')
  })

  it('非强制模式只补缺失或非法的键，保留已有合法值', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    const interfaces = {
      eth0: [{ address: '192.168.1.10', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '192.168.1.10/24' }],
    }
    await writeDshWebEnvFile(envPath, { DSH_WEB_HOST: '192.168.1.10', DSH_TRUSTED_HOSTS: '192.168.1.10', DSH_UPSTREAM_PORT: '99999' })
    const result = await prepareDshWebEnv({ envPath, interfaces, detectPort: async () => 50001 })
    expect(result.env.DSH_UPSTREAM_PORT).toBe('50001')
    expect(result.env.DSH_WEB_HOST).toBe('192.168.1.10')
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('192.168.1.10')
  })
})

describe('FNOS-070 反馈 3/5/6：升级保留配置、多网段默认可信、真实回填默认', () => {
  const multiInterfaces = {
    eth0: [{ address: '192.168.0.19', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '192.168.0.19/24' }],
    eth1: [{ address: '192.168.124.181', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '192.168.124.181/24' }],
    docker0: [{ address: '172.18.0.1', netmask: '255.255.0.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '172.18.0.1/16' }],
    veth1: [{ address: '172.20.0.1', netmask: '255.255.0.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '172.20.0.1/16' }],
  }

  async function tempEnv() {
    const directory = await temporaryDirectory()
    return { directory, envPath: join(directory, 'dsh-web.env') }
  }

  it('升级保留已配置的监听地址、端口与可信地址（不再强制覆盖）', async () => {
    const { envPath } = await tempEnv()
    await writeDshWebEnvFile(envPath, {
      DSH_INTRANET_IPS: '192.168.0.19,192.168.124.181,172.18.0.1',
      DSH_WEB_HOST: '192.168.0.19',
      DSH_UPSTREAM_PORT: '45678',
      DSH_TRUSTED_HOSTS: '192.168.0.19,192.168.124.181,172.18.0.1',
      DSH_WEB_DEFAULTS_REVISION: '1',
    })
    const result = await prepareDshWebEnv({ envPath, interfaces: multiInterfaces, detectPort: async () => 50001 })
    expect(result.env.DSH_WEB_HOST).toBe('192.168.0.19')
    expect(result.env.DSH_UPSTREAM_PORT).toBe('45678')
    // 旧 env 里的 Docker 网桥地址在升级时被清理并写回（FNOS-072），其余配置保留。
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('192.168.0.19,192.168.124.181')
    expect(result.env.DSH_INTRANET_IPS).toBe('192.168.0.19,192.168.124.181')
    expect(result.changed).toBe(true)
    expect(result.warnings.join('\n')).toContain('Docker')
    const rewritten = parseDshWebEnvText(await readFile(envPath, 'utf8'))
    expect(rewritten.DSH_TRUSTED_HOSTS).not.toContain('172.18.0.1')
    const again = await prepareDshWebEnv({ envPath, interfaces: multiInterfaces, detectPort: async () => 50001 })
    expect(again.changed).toBe(false)
  })

  it('升级把新探测到的多网段并入旧 env 的探测列表与可信地址，保留旧条目顺序', async () => {
    const { envPath } = await tempEnv()
    await writeDshWebEnvFile(envPath, {
      DSH_INTRANET_IPS: '192.168.0.19',
      DSH_WEB_HOST: '192.168.0.19',
      DSH_UPSTREAM_PORT: '45678',
      DSH_TRUSTED_HOSTS: 'nas.example.test,192.168.0.19',
      DSH_WEB_DEFAULTS_REVISION: '1',
    })
    const result = await prepareDshWebEnv({ envPath, interfaces: multiInterfaces, detectPort: async () => 50001 })
    expect(result.env.DSH_INTRANET_IPS).toBe('192.168.0.19,192.168.124.181')
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('nas.example.test,192.168.0.19,192.168.124.181')
    expect(result.env.DSH_UPSTREAM_PORT).toBe('45678')
    expect(result.changed).toBe(true)
    // 再次执行幂等
    const again = await prepareDshWebEnv({ envPath, interfaces: multiInterfaces, detectPort: async () => 50002 })
    expect(again.env).toEqual(result.env)
    expect(again.changed).toBe(false)
  })

  it('升级只补齐缺失或非法的键，探测到的端口只用于缺失时', async () => {
    const { envPath } = await tempEnv()
    await writeDshWebEnvFile(envPath, {
      DSH_WEB_HOST: '192.168.0.19',
      DSH_UPSTREAM_PORT: '99999',
      DSH_WEB_DEFAULTS_REVISION: '1',
    })
    const result = await prepareDshWebEnv({ envPath, interfaces: multiInterfaces, detectPort: async () => 50001 })
    expect(result.env.DSH_WEB_HOST).toBe('192.168.0.19')
    expect(result.env.DSH_UPSTREAM_PORT).toBe('50001')
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('192.168.0.19,192.168.124.181')
  })

  it('首次探测默认 trusted 覆盖全部物理内网网段，监听地址取第一个', async () => {
    const { envPath } = await tempEnv()
    const result = await prepareDshWebEnv({ envPath, interfaces: multiInterfaces, detectPort: async () => 45678 })
    expect(result.env.DSH_WEB_HOST).toBe('192.168.0.19')
    expect(result.env.DSH_INTRANET_IPS).toBe('192.168.0.19,192.168.124.181')
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('192.168.0.19,192.168.124.181')
  })

  it('环境变量默认 trusted 合并探测到的全部物理网段并过滤 Docker 地址', () => {
    const resolved = resolveDshWebConfig({
      envFile: {
        DSH_INTRANET_IPS: '192.168.0.19,192.168.124.181,172.18.0.1,172.20.0.1,172.190.0.1',
        DSH_WEB_HOST: '192.168.0.19',
        DSH_UPSTREAM_PORT: '45678',
        DSH_TRUSTED_HOSTS: '192.168.0.19,172.18.0.1',
      },
    })
    // 172.18.0.1/172.20.0.1 是 Docker 桥网关风格被剔除；172.190.0.1 不属于 Docker 常见网段保留（物理地址不被误删）。
    expect(resolved.trustedHosts).toBe('192.168.0.19,192.168.124.181,172.190.0.1')
    expect(resolved.defaults.trustedHosts).toBe('192.168.0.19,192.168.124.181,172.190.0.1')
    expect(resolved.defaults.host).toBe('192.168.0.19')
    expect(resolved.warnings.join('\n')).toContain('Docker')
  })

  it('旧菜单配置缺少网段时自动补齐；新界面显式保存的完整列表不被改写', () => {
    const envFile = {
      DSH_INTRANET_IPS: '192.168.0.19,192.168.124.181,172.18.0.1',
      DSH_WEB_HOST: '192.168.0.19',
      DSH_UPSTREAM_PORT: '45678',
      DSH_TRUSTED_HOSTS: '192.168.0.19,192.168.124.181,172.18.0.1',
    }
    const old = resolveDshWebConfig({ envFile, config: { version: 1, trustedHosts: '192.168.0.19' } })
    expect(old.trustedHosts).toBe('192.168.0.19,192.168.124.181')
    expect(old.sources.trustedHosts).toBe('config')
    const explicit = resolveDshWebConfig({ envFile, config: { version: 1, trustedHosts: 'nas.example.test', trustedHostsExplicit: true } })
    expect(explicit.trustedHosts).toBe('nas.example.test')
    expect(explicit.trustedHostList).toEqual(['nas.example.test'])
  })

  it('真实回填所需：config 未设置字段时 resolved 给出探测默认值，defaults 同步', () => {
    const resolved = resolveDshWebConfig({
      envFile: { DSH_INTRANET_IPS: '192.168.0.19,192.168.124.181', DSH_WEB_HOST: '192.168.0.19', DSH_UPSTREAM_PORT: '45678', DSH_TRUSTED_HOSTS: '192.168.0.19,192.168.124.181' },
      config: { version: 1, publicUrl: 'https://nas.example.test/', tls: false },
    })
    expect(resolved.host).toBe('192.168.0.19')
    expect(resolved.port).toBe(45678)
    expect(resolved.trustedHosts).toBe('192.168.0.19,192.168.124.181')
    expect(resolved.publicUrl).toBe('https://nas.example.test/')
    expect(resolved.defaults).toEqual({ host: '192.168.0.19', port: 45678, trustedHosts: '192.168.0.19,192.168.124.181', publicUrl: '', tls: false })
  })

  it('保存菜单时 trusted 为空则删除菜单值并回退环境默认（不被当作显式列表）', () => {
    const result = validateDshWebConfigInput({ trustedHosts: '' })
    expect(result.ok).toBe(true)
    expect(result.document).toEqual({ version: 1 })
  })
})

describe('FNOS-070 旧版无代际标记 env 的升级语义', () => {
  it('旧向导遗留且无代际标记的文件按本次探测重新生成（不保留旧 wizard 值）', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    await writeDshWebEnvFile(envPath, { DSH_WEB_HOST: '192.168.124.181', DSH_UPSTREAM_PORT: '3080', DSH_TRUSTED_HOSTS: 'xiaomi-cn.fnos.net,192.168.0.19:5666' })
    const interfaces = {
      eth0: [{ address: '192.168.1.10', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '192.168.1.10/24' }],
      eth1: [{ address: '10.0.0.8', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal: false, cidr: '10.0.0.8/24' }],
    }
    const result = await prepareDshWebEnv({ envPath, interfaces, detectPort: async () => 50001 })
    expect(result.env).toMatchObject({
      DSH_WEB_HOST: '192.168.1.10',
      DSH_UPSTREAM_PORT: '50001',
      DSH_INTRANET_IPS: '192.168.1.10,10.0.0.8',
      DSH_TRUSTED_HOSTS: '192.168.1.10,10.0.0.8',
      DSH_WEB_DEFAULTS_REVISION: '1',
    })
    expect(result.warnings.join('\n')).toContain('代际标记')
    // 已带标记后不再覆盖用户改过的值
    const again = await prepareDshWebEnv({ envPath, interfaces, detectPort: async () => 55555 })
    expect(again.env.DSH_UPSTREAM_PORT).toBe('50001')
    expect(again.env.DSH_WEB_HOST).toBe('192.168.1.10')
  })
})


describe('FNOS-072 可信访问地址过滤 Docker/虚拟网卡地址', () => {
  it('只有虚拟接口时回退 127.0.0.1 并告警（不再把 docker0 当兜底）', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    const result = await prepareDshWebEnv({
      envPath,
      interfaces: {
        docker0: [{ address: '172.17.0.1', netmask: '255.255.0.0', family: 'IPv4', mac: '', internal: false, cidr: '172.17.0.1/16' }],
        'br-abc': [{ address: '192.168.88.1', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '192.168.88.1/24' }],
        veth1: [{ address: '10.10.0.2', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '10.10.0.2/24' }],
      },
      detectPort: async () => 45678,
    })
    expect(result.env.DSH_WEB_HOST).toBe('127.0.0.1')
    expect(result.env.DSH_INTRANET_IPS).toBeUndefined()
    expect(result.env.DSH_TRUSTED_HOSTS).toBeUndefined()
    expect(result.warnings.join('\n')).toContain('未探测到可用的内网 IP')
  })

  it('升级清理旧 env 中的多种 Docker 网关地址并保留物理 172 地址、主机名与带端口条目', async () => {
    const directory = await temporaryDirectory()
    const envPath = join(directory, 'dsh-web.env')
    await writeDshWebEnvFile(envPath, {
      DSH_INTRANET_IPS: '192.168.0.19,172.18.0.1,172.190.0.1,172.20.0.1,172.18.5.20',
      DSH_WEB_HOST: '192.168.0.19',
      DSH_UPSTREAM_PORT: '45678',
      DSH_TRUSTED_HOSTS: 'nas.example.test:5666,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1,172.190.0.1,172.18.5.20,[fd00::1],localhost:8080',
      DSH_WEB_DEFAULTS_REVISION: '1',
    })
    const result = await prepareDshWebEnv({
      envPath,
      interfaces: {
        eth0: [{ address: '192.168.0.19', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '192.168.0.19/24' }],
      },
      detectPort: async () => 45678,
    })
    expect(result.env.DSH_WEB_HOST).toBe('192.168.0.19')
    expect(result.env.DSH_UPSTREAM_PORT).toBe('45678')
    // 172.18.0.1 / 172.19.0.1 / 172.20.0.1 为 Docker 桥网关形态被清理；172.18.5.20 是普通主机地址、172.190.0.1 不属于 Docker 常见网段，均保留。
    expect(result.env.DSH_TRUSTED_HOSTS).toBe('nas.example.test:5666,192.168.0.19,172.190.0.1,172.18.5.20,[fd00::1],localhost:8080')
    expect(result.env.DSH_INTRANET_IPS).toBe('192.168.0.19,172.190.0.1,172.18.5.20')
    expect(result.changed).toBe(true)
    expect(result.warnings.join('\n')).toContain('清理 Docker')
    const fileText = await readFile(envPath, 'utf8')
    expect(fileText).not.toContain('172.18.0.1')
    expect(fileText).not.toContain('172.19.0.1')
    expect(fileText).not.toContain('172.20.0.1')
    expect(fileText).toContain('172.18.5.20')
    // 幂等：再次升级不再变化。
    const again = await prepareDshWebEnv({ envPath, interfaces: { eth0: [{ address: '192.168.0.19', netmask: '255.255.255.0', family: 'IPv4', mac: '', internal: false, cidr: '192.168.0.19/24' }] }, detectPort: async () => 45678 })
    expect(again.changed).toBe(false)
  })

  it('按当前虚拟网卡接口归属过滤任意地址（即使不是 Docker 常见网段）', async () => {
    const resolved = resolveDshWebConfig({
      envFile: {
        DSH_INTRANET_IPS: '192.168.0.19,10.77.0.5',
        DSH_WEB_HOST: '192.168.0.19',
        DSH_UPSTREAM_PORT: '45678',
        DSH_TRUSTED_HOSTS: '192.168.0.19,10.77.0.5:5666,10.77.0.5',
      },
      virtualAddresses: new Set(['10.77.0.5']),
    })
    expect(resolved.trustedHosts).toBe('192.168.0.19')
    expect(resolved.defaults.trustedHosts).toBe('192.168.0.19')
    expect(resolved.warnings.join('\n')).toContain('Docker/虚拟网卡')
  })

  it('旧菜单配置（含显式保存）中的 Docker 地址在解析时被过滤并提示', () => {
    const resolved = resolveDshWebConfig({
      envFile: { DSH_INTRANET_IPS: '192.168.0.19', DSH_WEB_HOST: '192.168.0.19', DSH_UPSTREAM_PORT: '45678', DSH_TRUSTED_HOSTS: '192.168.0.19' },
      config: { version: 1, trustedHosts: '192.168.0.19,172.18.0.1,172.20.0.1,nas.example.test', trustedHostsExplicit: true },
    })
    expect(resolved.trustedHosts).toBe('192.168.0.19,nas.example.test')
    expect(resolved.trustedHostList).toEqual(['192.168.0.19', 'nas.example.test'])
    expect(resolved.warnings.join('\n')).toContain('Docker')
  })

  it('保存校验过滤提交的 Docker 地址，全部被过滤时视为清空跟随默认', () => {
    const cleaned = validateDshWebConfigInput({ trustedHosts: '192.168.0.19,172.18.0.1,172.190.0.1,nas.example.test:5666' })
    expect(cleaned.ok).toBe(true)
    expect(cleaned.document?.trustedHosts).toBe('192.168.0.19,172.190.0.1,nas.example.test:5666')
    expect(cleaned.document?.trustedHostsExplicit).toBe(true)
    const empty = validateDshWebConfigInput({ trustedHosts: '172.17.0.1,172.20.0.1' })
    expect(empty.ok).toBe(true)
    expect(empty.document?.trustedHosts).toBeUndefined()
    expect(empty.document?.trustedHostsExplicit).toBeUndefined()
    // 带端口的 Docker 网关同样被过滤；物理 172 网段普通地址保留。
    const ported = validateDshWebConfigInput({ trustedHosts: '172.18.0.1:5666,172.18.5.20:5666' })
    expect(ported.document?.trustedHosts).toBe('172.18.5.20:5666')
  })

  it('文件层读取时用当前虚拟网卡地址过滤遗留配置', async () => {
    const directory = await temporaryDirectory()
    const paths = dshWebFilePaths(directory)
    await mkdir(join(directory, 'gateway'), { recursive: true })
    await writeFile(paths.configPath, JSON.stringify({ version: 1, trustedHosts: '192.168.0.19,172.18.0.1', trustedHostsExplicit: true }), 'utf8')
    const resolved = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(resolved.resolved.trustedHosts).toBe('192.168.0.19')
    expect(resolved.warnings.join('\n')).toContain('Docker')
  })
})
