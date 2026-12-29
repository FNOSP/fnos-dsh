import { createServer, type Server } from 'node:https'
import { createServer as createTcpServer } from 'node:net'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildDshWebArgs,
  dshWebFilePaths,
  dshWebTlsPaths,
  formatHostPort,
  parseDshWebConfigDocument,
  parseDshWebPublicUrl,
  resolveDshWebConfig,
  validateDshWebConfigInput,
  validateTlsMaterial,
  writeTlsMaterial,
  readTlsMaterial,
  writeDshWebConfigFile,
  writeDshWebEnvFile,
  resolveDshWebConfigFromFiles,
  createGatewayWebConfigControl,
  createGateway,
  WebProcessController,
  type DshWebConfigRuntime,
  type WebProcessOptions,
  type WebProcessSnapshot,
} from '../src/index.ts'

const FIXTURES = new URL('./fixtures/tls/', import.meta.url)
async function fixture(name: string): Promise<string> {
  return await readFile(new URL(name, FIXTURES), 'utf8')
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function directory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'fnos-web-tls-'))
  cleanups.push(async () => rm(dir, { recursive: true, force: true }))
  return dir
}

describe('FNOS-070 全量参数拼装与校验', () => {
  it('buildDshWebArgs 包含全部上游选项且 TLS 成对添加', () => {
    expect(buildDshWebArgs({
      host: '192.168.1.10',
      port: 45678,
      trustedHosts: ['192.168.1.10', 'nas.local:5666'],
      publicUrl: 'https://nas.example.test/',
      tls: true,
      tlsCert: '/var/cert.pem',
      tlsKey: '/var/key.pem',
    })).toEqual([
      'web', '--no-open', '--host', '192.168.1.10', '--port', '45678',
      '--trusted-host', '192.168.1.10', '--trusted-host', 'nas.local:5666',
      '--public-url', 'https://nas.example.test/',
      '--tls-cert', '/var/cert.pem', '--tls-key', '/var/key.pem',
    ])
  })

  it('未启用 TLS 或有半个证书路径时不传 TLS 参数', () => {
    expect(buildDshWebArgs({ host: '127.0.0.1', port: 3080, trustedHosts: [] })).toEqual(['web', '--no-open', '--host', '127.0.0.1', '--port', '3080'])
    expect(buildDshWebArgs({ host: '127.0.0.1', port: 3080, trustedHosts: [], tls: true, tlsCert: '/a' })).not.toContain('--tls-cert')
    expect(buildDshWebArgs({ host: '127.0.0.1', port: 3080, trustedHosts: [], tls: true, tlsCert: '/a', tlsKey: '/b' })).toContain('--tls-key')
  })

  it('publicUrl 校验保留输入原样，不自动补尾斜杠', () => {
    expect(parseDshWebPublicUrl('https://nas.example.test/prefix')).toEqual({ ok: true, value: 'https://nas.example.test/prefix' })
    expect(parseDshWebPublicUrl('https://nas.example.test/prefix/')).toEqual({ ok: true, value: 'https://nas.example.test/prefix/' })
    expect(parseDshWebPublicUrl('http://192.168.1.10:5666')).toEqual({ ok: true, value: 'http://192.168.1.10:5666' })
    expect(parseDshWebPublicUrl('https://deepseek-xiaomi.tnnevol.cn')).toEqual({ ok: true, value: 'https://deepseek-xiaomi.tnnevol.cn' })
    for (const bad of ['ftp://nas', '/relative', 'https://user@nas', 'https://nas/?a=1', 'https://nas/#x', 'https://nas /x', 'https:///ui', '']) {
      expect(parseDshWebPublicUrl(bad).ok, bad).toBe(false)
    }
  })

  it('TLS：合法配对通过；不匹配、非 PEM、加密私钥、缺失被拒绝', async () => {
    const cert = await fixture('server-cert.pem')
    const key = await fixture('server-key.pem')
    const other = await fixture('other-cert.pem')
    expect(validateTlsMaterial(cert, key)).toMatchObject({ ok: true })
    expect(validateTlsMaterial(cert, 'not a pem')).toMatchObject({ ok: false, code: 'tls-key-invalid' })
    expect(validateTlsMaterial('not a pem', key)).toMatchObject({ ok: false, code: 'tls-cert-invalid' })
    expect(validateTlsMaterial(cert, '-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----')).toMatchObject({ ok: false, code: 'tls-key-encrypted' })
    expect(validateTlsMaterial(cert, '')).toMatchObject({ ok: false, code: 'tls-key-missing' })
    expect(validateTlsMaterial('', key)).toMatchObject({ ok: false, code: 'tls-cert-missing' })
    const mismatch = validateTlsMaterial(other, key)
    expect(mismatch.ok).toBe(false)
    expect(mismatch.code).toBe('tls-key-mismatch')
  })

  it('输入校验：publicUrl 与 TLS 字段', async () => {
    const cert = await fixture('server-cert.pem')
    const key = await fixture('server-key.pem')
    const other = await fixture('other-cert.pem')
    expect(validateDshWebConfigInput({ publicUrl: 'https://nas.example.test/ui' }).document).toEqual({ version: 1, publicUrl: 'https://nas.example.test/ui' })
    expect(validateDshWebConfigInput({ publicUrl: 'https://nas.example.test/ui/' }).document).toEqual({ version: 1, publicUrl: 'https://nas.example.test/ui/' })
    expect(validateDshWebConfigInput({ publicUrl: 'https://nas.example.test' }).document).toEqual({ version: 1, publicUrl: 'https://nas.example.test' })
    expect(validateDshWebConfigInput({ publicUrl: 'https://nas.example.test/?q=1' }).errors[0]?.field).toBe('publicUrl')
    expect(validateDshWebConfigInput({ tls: true }).errors[0]?.code).toBe('tls-material-required')
    expect(validateDshWebConfigInput({ tls: true, tlsCertPem: cert }).errors[0]?.code).toBe('tls-pair-required')
    expect(validateDshWebConfigInput({ tls: true, tlsCertPem: cert, tlsKeyPem: key })).toMatchObject({ ok: true, document: { tls: true } })
    expect(validateDshWebConfigInput({ tls: true, tlsCertPem: other, tlsKeyPem: key }).errors[0]?.code).toBe('invalid-tls-material')
    // 沿用已托管材料
    expect(validateDshWebConfigInput({ tls: true }, { existingTlsMaterial: { certPem: cert, keyPem: key } })).toMatchObject({ ok: true, document: { tls: true } })
    expect(validateDshWebConfigInput({ tls: false, tlsCertPem: cert, tlsKeyPem: key })).toMatchObject({ ok: true, document: { version: 1 } })
  })
})

describe('FNOS-070 TLS 托管与解析', () => {
  it('托管文件目录 0700、文件 0600；快照解析 tlsMaterialReady 与 https 来源', async () => {
    const dir = await directory()
    const paths = dshWebFilePaths(dir)
    const tlsPaths = dshWebTlsPaths(paths.configPath)
    await writeTlsMaterial(tlsPaths, await fixture('server-cert.pem'), await fixture('server-key.pem'))
    expect((await stat(tlsPaths.directory)).mode & 0o777).toBe(0o700)
    expect((await stat(tlsPaths.certPath)).mode & 0o777).toBe(0o600)
    expect((await stat(tlsPaths.keyPath)).mode & 0o777).toBe(0o600)
    expect(await readTlsMaterial(tlsPaths)).toMatchObject({ exists: true })
    await writeDshWebConfigFile(paths.configPath, { version: 1, tls: true, publicUrl: 'https://nas.example.test/' })
    const resolved = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(resolved.resolved.tls).toBe(true)
    expect(resolved.resolved.tlsMaterialReady).toBe(true)
    expect(resolved.resolved.publicUrl).toBe('https://nas.example.test/')
    expect(resolved.resolved.sources.publicUrl).toBe('config')
    expect(resolved.resolved.sources.tls).toBe('config')
    expect(JSON.stringify(resolved.resolved)).not.toContain('BEGIN CERTIFICATE')
    expect(JSON.stringify(resolved.resolved)).not.toContain('PRIVATE KEY')
  })

  it('开启 TLS 但托管材料缺失时给出告警且 tlsMaterialReady=false', async () => {
    const dir = await directory()
    const paths = dshWebFilePaths(dir)
    await writeDshWebConfigFile(paths.configPath, { version: 1, tls: true })
    const resolved = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(resolved.resolved.tls).toBe(true)
    expect(resolved.resolved.tlsMaterialReady).toBe(false)
    expect(resolved.resolved.warnings.join('\n')).toContain('TLS')
    // 同步读取同样识别
    const syncResolved = resolveDshWebConfig({ config: { version: 1, tls: true } })
    expect(syncResolved.tlsMaterialReady).toBe(false)
  })

  it('parseDshWebConfigDocument 保留新字段与 publicUrl 原样（含无尾斜杠），忽略非法 publicUrl', () => {
    const parsed = parseDshWebConfigDocument({ version: 1, publicUrl: 'https://nas.example.test/x', tls: true, trustedHosts: 'nas.local', trustedHostsExplicit: true })
    expect(parsed.document).toEqual({ version: 1, publicUrl: 'https://nas.example.test/x', tls: true, trustedHosts: 'nas.local', trustedHostsExplicit: true })
    const legacySlash = parseDshWebConfigDocument({ version: 1, publicUrl: 'https://nas.example.test/x/' })
    expect(legacySlash.document.publicUrl).toBe('https://nas.example.test/x/')
    const bad = parseDshWebConfigDocument({ version: 1, publicUrl: 'javascript:alert(1)' })
    expect(bad.document.publicUrl).toBeUndefined()
    expect(bad.warnings.join('\n')).toContain('对外访问地址')
  })

  it('FNOS-076-09 tlsSource 只接受 upload/nas 且随 tls:true 解析；关闭 TLS 或非法值忽略', async () => {
    expect(parseDshWebConfigDocument({ version: 1, tls: true, tlsSource: 'nas' }).document).toEqual({ version: 1, tls: true, tlsSource: 'nas' })
    expect(parseDshWebConfigDocument({ version: 1, tls: true, tlsSource: 'upload' }).document).toEqual({ version: 1, tls: true, tlsSource: 'upload' })
    const off = parseDshWebConfigDocument({ version: 1, tlsSource: 'nas' })
    expect(off.document).toEqual({ version: 1 })
    const keep = parseDshWebConfigDocument({ version: 1, tls: true, tlsSource: 'keep' })
    expect(keep.document).toEqual({ version: 1, tls: true })
    expect(keep.warnings.join('\n')).toContain('TLS 证书来源不合法')

    const dir = await directory()
    const paths = dshWebFilePaths(dir)
    await writeDshWebConfigFile(paths.configPath, { version: 1, tls: true, tlsSource: 'nas' })
    expect(JSON.parse(await readFile(paths.configPath, 'utf8'))).toEqual({ version: 1, tls: true, tlsSource: 'nas' })
    const back = await resolveDshWebConfigFromFiles({ configPath: paths.configPath, envPath: paths.envPath })
    expect(back.resolved.config.tlsSource).toBe('nas')
    // 关闭 TLS 时 tlsSource 不落盘。
    await writeDshWebConfigFile(paths.configPath, { version: 1, tls: false, tlsSource: 'nas' })
    expect(JSON.parse(await readFile(paths.configPath, 'utf8'))).toEqual({ version: 1 })
  })

  it('FNOS-076-09 校验 tlsSource：启用时接受 upload/nas，非法值报字段错误；沿用已有材料无需重传 PEM', async () => {
    const certPem = await fixture('server-cert.pem')
    const keyPem = await fixture('server-key.pem')
    const existing = { existingTlsMaterial: { certPem, keyPem } }
    const nas = validateDshWebConfigInput({ tls: true, tlsSource: 'nas' }, existing)
    expect(nas.ok).toBe(true)
    expect(nas.document).toMatchObject({ tls: true, tlsSource: 'nas' })
    expect(nas.tlsMaterial).toBeUndefined()
    const upload = validateDshWebConfigInput({ tls: true, tlsSource: 'upload', tlsCertPem: certPem, tlsKeyPem: keyPem })
    expect(upload.ok).toBe(true)
    expect(upload.document?.tlsSource).toBe('upload')
    const legacy = validateDshWebConfigInput({ tls: true }, existing)
    expect(legacy.ok).toBe(true)
    expect(legacy.document?.tlsSource).toBeUndefined()
    const bad = validateDshWebConfigInput({ tls: true, tlsSource: 'keep' }, existing)
    expect(bad.ok).toBe(false)
    expect(bad.errors).toEqual([expect.objectContaining({ field: 'tls', code: 'invalid-tls-source' })])
    const half = validateDshWebConfigInput({ tls: true, tlsSource: 'nas', tlsCertPem: certPem }, { existingTlsMaterial: { certPem, keyPem } })
    expect(half.ok).toBe(false)
    const sourceOff = validateDshWebConfigInput({ tls: false, tlsSource: 'nas' }, existing)
    expect(sourceOff.ok).toBe(true)
    expect(sourceOff.document).toEqual({ version: 1 })
  })
})

function fakeProcess(initial: WebProcessOptions, decide: (next: WebProcessOptions) => WebProcessSnapshot) {
  let current = initial
  const calls: WebProcessOptions[] = []
  let last: WebProcessSnapshot = { state: 'running', pid: 9 }
  return {
    get options() { return current },
    calls,
    async reconfigure(next: WebProcessOptions): Promise<WebProcessSnapshot> {
      calls.push(next)
      const result = decide(next)
      if (result.state === 'error') {
        current = initial
        return result
      }
      current = next
      last = result
      return result
    },
    async snapshot() { return last },
    async restart() { return { state: 'running', pid: 9 } },
    async start() { return { state: 'running', pid: 9 } },
    async stop() {},
    getLaunchToken: () => 'token',
  }
}

async function controlSetup(decide: (next: WebProcessOptions) => WebProcessSnapshot = () => ({ state: 'running', pid: 9 })) {
  const dir = await directory()
  const paths = dshWebFilePaths(dir)
  await writeDshWebEnvFile(paths.envPath, {
    DSH_INTRANET_IPS: '192.168.1.10',
    DSH_WEB_HOST: '192.168.1.10',
    DSH_UPSTREAM_PORT: '45678',
    DSH_TRUSTED_HOSTS: '192.168.1.10',
  })
  let upstream = { host: '192.168.1.10', port: 45678, tls: false }
  const base = (resolved: { host: string, port: number }) => ({
    command: '/usr/bin/dsh',
    cwd: dir,
    pidFile: join(dir, 'app.pid'),
    startingPidFile: join(dir, 'app.pid.starting'),
    lockFile: join(dir, 'app.pid.lock'),
    env: { DSH_WEB_HOST: resolved.host, DSH_UPSTREAM_PORT: String(resolved.port) },
  })
  const initial: WebProcessOptions = {
    ...base({ host: '192.168.1.10', port: 45678 }),
    args: buildDshWebArgs({ host: '192.168.1.10', port: 45678, trustedHosts: ['192.168.1.10'] }),
    healthUrl: 'http://192.168.1.10:45678/',
  }
  const webProcess = fakeProcess(initial, decide)
  const runtime: DshWebConfigRuntime = {
    paths,
    processEnv: {},
    webProcess: webProcess as never,
    getUpstream: () => upstream,
    setUpstream: target => { upstream = target },
    buildProcessOptions: (resolved) => base(resolved),
    availableHosts: () => new Set(['192.168.1.10', '127.0.0.1']),
  }
  const control = createGatewayWebConfigControl(runtime)
  return { dir, paths, control, webProcess, tlsPaths: dshWebTlsPaths(paths.configPath), getUpstream: () => upstream }
}

describe('FNOS-070 控制逻辑：TLS 保存、关闭与回滚', () => {
  it('保存 TLS + publicUrl：写托管材料、按 https 重启、快照不带内容', async () => {
    const { control, webProcess, tlsPaths, getUpstream, paths } = await controlSetup()
    const cert = await fixture('server-cert.pem')
    const key = await fixture('server-key.pem')
    const saved = await control.apply({
      webHost: '192.168.1.10',
      webPort: '45678',
      trustedHosts: '192.168.1.10',
      publicUrl: 'https://nas.example.test/ui',
      tls: true,
      tlsCertPem: cert,
      tlsKeyPem: key,
    })
    expect(saved.tls).toEqual({ enabled: true, ready: true, protocol: 'https' })
    expect(saved.tlsManaged).toEqual(dshWebTlsPaths(paths.configPath))
    expect(saved.resolved.tlsMaterialReady).toBe(true)
    expect(JSON.stringify(saved)).not.toContain('PRIVATE KEY')
    expect(webProcess.calls).toHaveLength(1)
    const args = webProcess.calls[0]?.args ?? []
    expect(args).toContain('--public-url')
    expect(args).toContain('https://nas.example.test/ui')
    expect(args).toContain('--tls-cert')
    expect(args).toContain(tlsPaths.certPath)
    expect(args).toContain('--tls-key')
    expect(webProcess.calls[0]?.healthUrl).toBe('https://192.168.1.10:45678/')
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45678, tls: true })
    expect((await stat(tlsPaths.keyPath)).mode & 0o777).toBe(0o600)
    const raw = JSON.parse(await readFile(paths.configPath, 'utf8')) as Record<string, unknown>
    expect(raw.tls).toBe(true)
    expect(raw.publicUrl).toBe('https://nas.example.test/ui')
    expect(JSON.stringify(raw)).not.toContain('BEGIN')

    // 仅开关实体：沿用已托管证书不重新上传
    const again = await control.apply({ webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10', tls: true })
    expect(again.tls).toEqual({ enabled: true, ready: true, protocol: 'https' })
    expect(webProcess.calls).toHaveLength(2)

    // 关闭 TLS：删除托管材料并回退 http 参数
    const off = await control.apply({ webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10', tls: false })
    expect(off.tls).toEqual({ enabled: false, ready: false, protocol: 'http' })
    await expect(readFile(tlsPaths.keyPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    expect(webProcess.calls.at(-1)?.args).not.toContain('--tls-cert')
    expect(webProcess.calls.at(-1)?.healthUrl).toBe('http://192.168.1.10:45678/')
    expect(webProcess.calls.at(-1)?.args).not.toContain('--public-url')
  })

  it('TLS 新参数启动失败：恢复旧配置与旧证书文件、旧上游', async () => {
    let failTls = false
    const { control, webProcess, tlsPaths, paths, getUpstream } = await controlSetup(next =>
      failTls && next.args.includes('--tls-cert') ? { state: 'error', error: 'cert rejected' } : { state: 'running', pid: 9 })
    // 先以纯 HTTP 保存一份旧配置，之后启用 TLS 时失败：应恢复 HTTP 且没有证书文件残留。
    await control.apply({ webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10' })
    const before = await readFile(paths.configPath, 'utf8')
    failTls = true
    const error = await control.apply({
      webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10',
      tls: true, tlsCertPem: await fixture('server-cert.pem'), tlsKeyPem: await fixture('server-key.pem'),
    }).catch((cause: unknown) => cause) as { status: number, snapshot?: { tls?: unknown, resolved: { host: string, port: number } } }
    expect(error.status).toBe(422)
    expect(await readFile(paths.configPath, 'utf8')).toBe(before)
    await expect(readFile(tlsPaths.certPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45678 })
    expect(webProcess.options.args).not.toContain('--tls-cert')
    expect(error.snapshot?.tls).toEqual({ enabled: false, ready: false, protocol: 'http' })
  })

  it('FNOS-076-09 保存 tlsSource 后回读；切换来源只保存来源并沿用托管材料；替换后来源随新材料更新', async () => {
    const { control, paths, tlsPaths, webProcess } = await controlSetup()
    const cert = await fixture('server-cert.pem')
    const key = await fixture('server-key.pem')
    const savedUpload = await control.apply({
      webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10',
      tls: true, tlsSource: 'upload', tlsCertPem: cert, tlsKeyPem: key,
    })
    expect(savedUpload.config.tlsSource).toBe('upload')
    expect(savedUpload.tlsManaged).toEqual(tlsPaths)
    expect(JSON.parse(await readFile(paths.configPath, 'utf8'))).toMatchObject({ tls: true, tlsSource: 'upload' })
    // 刷新快照仍能读到来源。
    expect((await control.read()).config.tlsSource).toBe('upload')

    // 切到 NAS 来源但不重传 PEM：沿用现有材料，只更新来源。
    const callsBefore = webProcess.calls.length
    const savedNas = await control.apply({ tls: true, tlsSource: 'nas' })
    expect(savedNas.config.tlsSource).toBe('nas')
    expect(savedNas.tls).toEqual({ enabled: true, ready: true, protocol: 'https' })
    expect(await readFile(tlsPaths.certPath, 'utf8')).toBe(cert)
    expect(await readFile(tlsPaths.keyPath, 'utf8')).toBe(key)
    expect((await control.read()).config).toMatchObject({ tls: true, tlsSource: 'nas' })
    expect(webProcess.calls.length).toBeGreaterThan(callsBefore)
    expect(JSON.stringify(savedNas)).not.toContain('PRIVATE KEY')

    // 再次上传替换材料，来源与新材料一起保存。
    const replaced = await control.apply({
      tls: true, tlsSource: 'upload', tlsCertPem: cert, tlsKeyPem: key,
    })
    expect(replaced.config.tlsSource).toBe('upload')
    expect(replaced.resolved.tlsMaterialReady).toBe(true)
    // 关闭 TLS：两字段都移除。
    const off = await control.apply({ tls: false })
    expect(JSON.parse(await readFile(paths.configPath, 'utf8'))).toEqual({ version: 1 })
    expect(off.tlsManaged).toEqual(tlsPaths)
  })

  it('已启用 TLS 后关闭 TLS 的切换失败：恢复旧配置与旧证书内容', async () => {
    let failWhenNoTls = false
    const { control, tlsPaths, paths, getUpstream } = await controlSetup(next =>
      failWhenNoTls && !next.args.includes('--tls-cert') ? { state: 'error', error: 'boom' } : { state: 'running', pid: 9 })
    const cert = await fixture('server-cert.pem')
    const key = await fixture('server-key.pem')
    await control.apply({ webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10', tls: true, tlsCertPem: cert, tlsKeyPem: key })
    const oldCert = await readFile(tlsPaths.certPath, 'utf8')
    const oldKey = await readFile(tlsPaths.keyPath, 'utf8')
    const oldConfig = await readFile(paths.configPath, 'utf8')
    failWhenNoTls = true
    await expect(control.apply({ webHost: '192.168.1.10', webPort: '45678', trustedHosts: '192.168.1.10', tls: false }))
      .rejects.toMatchObject({ status: 422 })
    expect(await readFile(tlsPaths.certPath, 'utf8')).toBe(oldCert)
    expect(await readFile(tlsPaths.keyPath, 'utf8')).toBe(oldKey)
    expect(await readFile(paths.configPath, 'utf8')).toBe(oldConfig)
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45678, tls: true })
  })

  it('非法 TLS 输入 400：不写证书、不重启、不改上游', async () => {
    const { control, paths, tlsPaths, webProcess, getUpstream } = await controlSetup()
    await expect(control.apply({ tls: true, tlsCertPem: await fixture('other-cert.pem'), tlsKeyPem: await fixture('server-key.pem') }))
      .rejects.toMatchObject({ status: 400 })
    await expect(readFile(tlsPaths.certPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(paths.configPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    expect(webProcess.calls).toHaveLength(0)
    expect(getUpstream()).toEqual({ host: '192.168.1.10', port: 45678, tls: false })
  })
})

describe('FNOS-070 HTTPS 上游：会话换取、代理、日志与健康检查', () => {
  it('自签 HTTPS 上游经网关代理、带 Host 权威、接受会话 Cookie', async () => {
    const dir = await directory()
    const seen: Array<{ host: string | undefined, url: string | undefined, cookie: string | undefined }> = []
    const { browserSessionCookieName } = await import('../src/index.ts')
    const cert = await readFile(new URL('server-cert.pem', FIXTURES))
    const key = await readFile(new URL('server-key.pem', FIXTURES))
    const upstream = createServer({ cert, key }, (req, res) => {
      if (req.url?.startsWith('/?token=')) {
        // 模拟上游 requestAudience：Host 必须是裸 authority，session cookie 名由 https 协议 + Host 派生。
        expect(req.headers.host).toBe(`127.0.0.1:${String(upstreamPort)}`)
        res.writeHead(302, { 'set-cookie': [`${browserSessionCookieName('127.0.0.1', upstreamPort, true)}=session-value; Path=/; HttpOnly`], location: '/' })
        res.end()
        return
      }
      seen.push({ host: req.headers.host, url: req.url, cookie: req.headers.cookie })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    cleanups.push(async () => new Promise<void>(resolve => { upstream.closeAllConnections(); upstream.close(() => resolve()) }))
    const address = upstream.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    const upstreamPort = address.port

    const socketPath = join(dir, 'gateway.sock')
    const webProcess = {
      getLaunchToken: () => 'launch-token',
      waitForLaunchToken: async () => 'launch-token',
      snapshot: async () => ({ state: 'running', pid: 1 }),
      start: async () => ({ state: 'running', pid: 1 }),
      stop: async () => undefined,
    }
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: '/app/fn-deepseek-harness',
      upstreamHost: '127.0.0.1',
      upstreamPort,
      getUpstream: () => ({ host: '127.0.0.1', port: upstreamPort, tls: true }),
      webProcess: webProcess as never,
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => { await gateway.close() })

    const { request } = await import('node:http')
    const result = await new Promise<{ status: number, body: string }>((resolve, reject) => {
      const req = request({ socketPath, path: '/app/fn-deepseek-harness/plugins/x', method: 'GET', headers: { host: 'nas.example.test', accept: 'application/json' } }, res => {
        const chunks: Buffer[] = []
        res.on('data', c => chunks.push(Buffer.from(c)))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
      })
      req.on('error', reject)
      req.end()
    })
    expect(result.status).toBe(200)
    expect(result.body).toBe('{"ok":true}')
    expect(seen.at(-1)?.url).toBe('/plugins/x')
    expect(seen.at(-1)?.cookie).toBe(`${browserSessionCookieName('127.0.0.1', upstreamPort, true)}=session-value`)
    expect(seen.at(-1)?.host).toBe(formatHostPort('127.0.0.1', upstreamPort))
  })

  it('WebProcessController 对自签 HTTPS 上游健康检查通过并启动', async () => {
    const dir = await directory()
    const cert = await readFile(new URL('server-cert.pem', FIXTURES))
    const key = await readFile(new URL('server-key.pem', FIXTURES))
    const tlsPaths = dshWebTlsPaths(join(dir, 'gateway', 'dsh-web.json'))
    await writeTlsMaterial(tlsPaths, cert.toString('utf8'), key.toString('utf8'))
    const probe = createTcpServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const address = probe.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    const port = address.port
    await new Promise<void>(resolve => probe.close(() => resolve()))
    const script = [
      'const https = require("node:https")',
      'const fs = require("node:fs")',
      'const port = Number(process.argv[process.argv.indexOf("--port") + 1])',
      `https.createServer({ cert: fs.readFileSync(${JSON.stringify(tlsPaths.certPath)}), key: fs.readFileSync(${JSON.stringify(tlsPaths.keyPath)}) }, (req, res) => { res.writeHead(200); res.end("ok") }).listen(port, "127.0.0.1")`,
      'setInterval(() => {}, 1000)',
    ].join(';')
    const controller = new WebProcessController({
      command: process.execPath,
      args: ['-e', script, 'web', '--port', String(port)],
      cwd: dir,
      healthUrl: `https://127.0.0.1:${String(port)}/`,
      pidFile: join(dir, 'web.pid'),
      startingPidFile: join(dir, 'web.pid.starting'),
      lockFile: join(dir, 'web.lock'),
      healthTimeoutMs: 8_000,
      terminationTimeoutMs: 300,
    })
    try {
      const snapshot = await controller.start()
      expect(snapshot.state).toBe('running')
    } finally {
      await controller.stop()
    }
  })

  it('https 代理日志上报走自签 TLS 且带会话 Cookie', async () => {
    const cert = await readFile(new URL('server-cert.pem', FIXTURES))
    const key = await readFile(new URL('server-key.pem', FIXTURES))
    let seen: { url: string | undefined, cookie: string | undefined } | undefined
    const upstream: Server = createServer({ cert, key }, (req, res) => {
      seen = { url: req.url, cookie: req.headers.cookie }
      res.writeHead(200)
      res.end()
    })
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    cleanups.push(async () => new Promise<void>(resolve => { upstream.closeAllConnections(); upstream.close(() => resolve()) }))
    const address = upstream.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    const { reportProxyRequest } = await import('../src/server/proxy-request-log.ts')
    await reportProxyRequest({ host: '127.0.0.1', port: address.port, tls: true }, { method: 'GET', path: '/x', status: 200, durationMs: 1 }, 'sid=abc')
    expect(seen?.url).toContain('/plugins/dsh-fnos/runtime/task-log')
    expect(seen?.cookie).toBe('sid=abc')
  })
})

describe('FNOS-070 网关控制接口：大请求体与 TLS 字段', () => {
  async function startControl() {
    const dir = await directory()
    const paths = dshWebFilePaths(dir)
    const { createServer: createHttpServer } = await import('node:http')
    void createHttpServer
    const runtime: DshWebConfigRuntime = {
      paths,
      processEnv: {},
      getUpstream: () => ({ host: '127.0.0.1', port: 3080 }),
      setUpstream: () => undefined,
      buildProcessOptions: () => { throw new Error('no process in this test') },
      availableHosts: () => new Set(['127.0.0.1']),
    }
    const webConfig = createGatewayWebConfigControl(runtime)
    const socketPath = join(dir, 'gw.sock')
    const gateway = createGateway({ socketPath, gatewayPrefix: '/app/fn-deepseek-harness', upstreamHost: '127.0.0.1', upstreamPort: 1, webConfig, internalToken: 'test-control-token' })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())
    return { gateway, socketPath, paths }
  }
  async function post(socketPath: string, body: string, headers: Record<string, string> = {}) {
    const { request } = await import('node:http')
    return await new Promise<{ status: number, json: Record<string, unknown> }>((resolve, reject) => {
      const req = request({
        socketPath,
        path: '/app/fn-deepseek-harness/__fnos-gateway/control/web/config',
        method: 'POST',
        headers: {
          'x-requested-with': 'fetch',
          'x-trim-userid': '1000',
          'x-trim-username': 'admin',
          'x-trim-isadmin': 'true',
          'x-fnos-control-token': 'test-control-token',
          'content-type': 'application/json',
          ...headers,
        },
      }, res => {
        const chunks: Buffer[] = []
        res.on('data', c => chunks.push(Buffer.from(c)))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> }))
      })
      req.on('error', reject)
      req.end(body)
    })
  }
  it('POST 保存 TLS + publicUrl 成功（JSON 中含 PEM 文本）；无管理员头 403；超大请求 413；证书私钥不回传', async () => {
    const { socketPath } = await startControl()
    const body = JSON.stringify({
      webHost: '127.0.0.1', webPort: '3080', trustedHosts: '', publicUrl: 'https://nas.example.test/',
      tls: true, tlsCertPem: await fixture('server-cert.pem'), tlsKeyPem: await fixture('server-key.pem'),
    })
    const ok = await post(socketPath, body)
    expect(ok.status).toBe(200)
    expect(JSON.stringify(ok.json)).not.toContain('PRIVATE KEY')
    expect((ok.json.tls as { enabled: boolean }).enabled).toBe(true)
    expect(ok.json.restarted).toBe(true)
    const forbidden = await post(socketPath, body, { 'x-trim-isadmin': 'false' })
    expect(forbidden.status).toBe(403)
    const tooLarge = await post(socketPath, JSON.stringify({ webHost: 'x'.repeat(600 * 1024) }))
    expect(tooLarge.status).toBe(413)
    expect(tooLarge.json.error).toBe('payload-too-large')
  })
})
