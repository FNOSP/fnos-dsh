import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  FNOS_OUTBOUND_PROXY_BLOCK_END,
  FNOS_OUTBOUND_PROXY_BLOCK_START,
  isValidNoProxyEntry,
  isValidOutboundProxyUrl,
  noProxyListFromText,
  noProxyTextFromList,
  validateOutboundProxyInput,
} from '../../src/contracts/outbound-proxy-contract.ts'
import {
  mergeOutboundProxyEnv,
  outboundProxyEnvFile,
  outboundProxyPendingRestart,
  overriddenOutboundProxyEnv,
  parseOutboundProxyBlock,
  readOutboundProxyConfig,
  resolveOutboundDshHome,
  stripOutboundProxyBlocks,
  writeOutboundProxyConfig,
} from '../../src/host/outbound-proxy-env.ts'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

async function tempDshHome(existing = ''): Promise<{ readonly home: string, readonly envFile: string }> {
  const home = await mkdtemp(join(tmpdir(), 'fnos-outbound-proxy-'))
  directories.push(home)
  const envFile = join(home, '.env')
  if (existing !== '') await writeFile(envFile, existing, 'utf8')
  return { home, envFile }
}

const BASE_ENV = '# 用户自己维护的配置\nDEEPSEEK_API_KEY=sk-existing\nDEEPSEEK_BASE_URL=https://api.example.com/v1\n'

describe('FNOS-077 出向代理纯校验', () => {
  it('仅接受 http/https 代理 URL，拒绝 SOCKS、无主机、空白/引号/反斜杠/片段', () => {
    for (const ok of [
      'http://127.0.0.1:7890',
      'http://192.168.1.10:7890',
      'https://proxy.example.com:8443',
      'http://user:password@proxy.example.com:8080',
      'http://user:p%40ss@proxy.example.com:8080',
      'http://[::1]:3128',
    ]) expect(isValidOutboundProxyUrl(ok), ok).toBe(true)
    for (const bad of [
      'socks5://127.0.0.1:1080',
      'socks://127.0.0.1:1080',
      'http://',
      'https://',
      '127.0.0.1:7890',
      'proxy.example.com:8080',
      'http://host:8080/a b',
      'http://host:8080/#frag',
      'http://host:8080/"q"',
      "http://host:8080/'q'",
      'http://host:8080/\\x',
      'http://host:99999',
      'http://user:pass@',
      '',
    ]) expect(isValidOutboundProxyUrl(bad), bad).toBe(false)
  })

  it('不走代理条目仅接受主机名/域名后缀/前导点或星号/端口/*', () => {
    for (const ok of ['localhost', 'internal.example.com', '.corp.example.com', '*.corp.example.com', '192.168.1.10:8080', '[::1]:3128', '*']) {
      expect(isValidNoProxyEntry(ok), ok).toBe(true)
    }
    for (const bad of [
      '10.0.0.0/8',
      'http://internal.example.com',
      'internal.example.com/path',
      'host:99999',
      'host:0',
      'host:abc',
      'fo..o',
      '-bad.example.com',
      'user@host:8080',
      'bad host',
      '*host:bad:port',
      '',
    ]) expect(isValidNoProxyEntry(bad), bad).toBe(false)
  })

  it('绕过列表按行/空白/逗号拆分、去空、去重且保持原顺序', () => {
    const list = noProxyListFromText(' *.corp.example.com, 192.168.1.10:8080\ninternal.local\n*.CORP.example.com\n')
    expect(list).toEqual(['*.corp.example.com', '192.168.1.10:8080', 'internal.local'])
    expect(noProxyTextFromList(list)).toBe('*.corp.example.com\n192.168.1.10:8080\ninternal.local')
  })

  it('归一化提交：空代理地址=清除且忽略绕过列表；非法字段带字段名返回', () => {
    expect(validateOutboundProxyInput({ proxyUrl: '  ', noProxy: ['bad/entry'] })).toEqual({
      ok: true,
      value: { proxyUrl: '', noProxy: [] },
    })
    expect(validateOutboundProxyInput({ proxyUrl: ' http://127.0.0.1:7890 ', noProxy: ['*.corp.example.com', 'localhost:8080', '*.corp.example.com'] })).toEqual({
      ok: true,
      value: { proxyUrl: 'http://127.0.0.1:7890', noProxy: ['*.corp.example.com', 'localhost:8080'] },
    })
    // 兼容直接提交多行文本。
    expect(validateOutboundProxyInput({ proxyUrl: 'http://127.0.0.1:7890', noProxy: 'a.local, b.local\nc.local:81' })).toEqual({
      ok: true,
      value: { proxyUrl: 'http://127.0.0.1:7890', noProxy: ['a.local', 'b.local', 'c.local:81'] },
    })
    const badUrl = validateOutboundProxyInput({ proxyUrl: 'socks5://127.0.0.1:1080', noProxy: [] })
    expect(badUrl.ok).toBe(false)
    if (!badUrl.ok) expect(badUrl.fields).toEqual([{ field: 'proxyUrl', code: 'invalid-proxy-url' }])
    const badList = validateOutboundProxyInput({ proxyUrl: 'http://127.0.0.1:7890', noProxy: ['10.0.0.0/8'] })
    expect(badList.ok).toBe(false)
    if (!badList.ok) expect(badList.fields).toEqual([{ field: 'noProxy', code: 'invalid-no-proxy' }])
    expect(validateOutboundProxyInput({ proxyUrl: 123 })).toEqual({
      ok: false,
      fields: [{ field: 'proxyUrl', code: 'invalid-proxy-url' }],
    })
  })
})

describe('FNOS-077 托管块与 .env 读写', () => {
  it('DSH Home 解析支持 DSH_HOME 与缺省 ~/.dsh', () => {
    expect(resolveOutboundDshHome({ DSH_HOME: '/srv/dsh-home' } as NodeJS.ProcessEnv)).toBe('/srv/dsh-home')
    expect(outboundProxyEnvFile({ DSH_HOME: '/srv/dsh-home' } as NodeJS.ProcessEnv)).toBe('/srv/dsh-home/.env')
    expect(resolveOutboundDshHome({} as NodeJS.ProcessEnv)).toMatch(/\.dsh$/u)
  })

  it('写入托管块保留用户其它行、权限 0600，重复保存只有一份托管块', async () => {
    const { home, envFile } = await tempDshHome(BASE_ENV)
    await writeOutboundProxyConfig(envFile, { proxyUrl: 'http://127.0.0.1:7890', noProxy: ['*.corp.example.com'] })
    const first = await readFile(envFile, 'utf8')
    expect(first).toContain('DEEPSEEK_API_KEY=sk-existing')
    expect(first).toContain('DEEPSEEK_BASE_URL=https://api.example.com/v1')
    expect(first).toContain('# 用户自己维护的配置')
    expect(first).toContain(FNOS_OUTBOUND_PROXY_BLOCK_START)
    expect(first).toContain('http_proxy="http://127.0.0.1:7890"')
    expect(first).toContain('https_proxy="http://127.0.0.1:7890"')
    expect(first).toContain('no_proxy="*.corp.example.com"')
    expect(first).toContain(FNOS_OUTBOUND_PROXY_BLOCK_END)
    const mode = (await stat(envFile)).mode & 0o777
    expect(mode).toBe(0o600)

    // 重复保存：替换而非追加。
    await writeOutboundProxyConfig(envFile, { proxyUrl: 'https://proxy.example.com:8443', noProxy: [] })
    const second = await readFile(envFile, 'utf8')
    expect(second.split(FNOS_OUTBOUND_PROXY_BLOCK_START)).toHaveLength(2)
    expect(second).toContain('http_proxy="https://proxy.example.com:8443"')
    expect(second).not.toContain('no_proxy=')
    expect(second).toContain('DEEPSEEK_API_KEY=sk-existing')
    const parsed = await readOutboundProxyConfig(envFile)
    expect(parsed).toEqual({
      ok: true,
      config: { proxyUrl: 'https://proxy.example.com:8443', noProxy: [] },
    })
    expect(home).not.toBe('')
  })

  it('文件不存在时视为空配置；空配置保存不创建空文件，首次保存会创建，清空代理地址只移除托管块', async () => {
    const { home, envFile } = await tempDshHome()
    expect(await readOutboundProxyConfig(envFile)).toEqual({
      ok: true,
      config: { proxyUrl: '', noProxy: [] },
    })
    // 清除请求对不存在的文件不产生副作用。
    await writeOutboundProxyConfig(envFile, { proxyUrl: '', noProxy: [] })
    await expect(stat(envFile)).rejects.toMatchObject({ code: 'ENOENT' })
    await writeOutboundProxyConfig(envFile, { proxyUrl: 'http://u:p@proxy.example.com:8080', noProxy: ['internal.local'] })
    expect((await stat(envFile)).mode & 0o777).toBe(0o600)
    expect((await stat(home)).mode & 0o777).toBe(0o700)

    await writeFile(envFile, `${await readFile(envFile, 'utf8')}EXTRA=kept\n`, 'utf8')
    await writeOutboundProxyConfig(envFile, { proxyUrl: '', noProxy: [] })
    const cleared = await readFile(envFile, 'utf8')
    expect(cleared).not.toContain(FNOS_OUTBOUND_PROXY_BLOCK_START)
    expect(cleared).not.toContain('http_proxy')
    expect(cleared).toBe('EXTRA=kept\n')
    expect(await readOutboundProxyConfig(envFile)).toEqual({
      ok: true,
      config: { proxyUrl: '', noProxy: [] },
    })
  })

  it('已有 .env 只有代理托管块且无其它内容时清空后得到空文件；未闭合残块会被移除', async () => {
    const onlyBlock = `${FNOS_OUTBOUND_PROXY_BLOCK_START}\nhttp_proxy="http://127.0.0.1:7890"\n${FNOS_OUTBOUND_PROXY_BLOCK_END}\n`
    expect(stripOutboundProxyBlocks(onlyBlock)).toEqual({ content: '', found: true })
    expect(mergeOutboundProxyEnv(onlyBlock, { proxyUrl: '', noProxy: [] })).toBe('')
    expect(mergeOutboundProxyEnv('A=1\n', { proxyUrl: 'http://h:80', noProxy: [] }))
      .toBe(`A=1\n${FNOS_OUTBOUND_PROXY_BLOCK_START}\nhttp_proxy="http://h:80"\nhttps_proxy="http://h:80"\n${FNOS_OUTBOUND_PROXY_BLOCK_END}\n`)
    // 末尾没有换行的原文件也保留原样并正确分隔。
    expect(mergeOutboundProxyEnv('A=1', { proxyUrl: 'http://h:80', noProxy: [] }))
      .toBe(`A=1\n${FNOS_OUTBOUND_PROXY_BLOCK_START}\nhttp_proxy="http://h:80"\nhttps_proxy="http://h:80"\n${FNOS_OUTBOUND_PROXY_BLOCK_END}\n`)
    // 残留未闭合块会在下次保存时一并清理。
    const dangling = `${BASE_ENV}${FNOS_OUTBOUND_PROXY_BLOCK_START}\nhttp_proxy="http://old:1"\n`
    expect(stripOutboundProxyBlocks(dangling).content).toBe(BASE_ENV)
    expect(parseOutboundProxyBlock(dangling)).toEqual({ proxyUrl: '', noProxy: [] })
  })

  it('解析仅读取托管块，不解析用户其它行；CRLF 保留', async () => {
    const content = `A=1\r\n${FNOS_OUTBOUND_PROXY_BLOCK_START}\r\nhttp_proxy="http://h:8080"\r\nhttps_proxy="http://h:8080"\r\nno_proxy=".corp.example.com,host:81"\r\n${FNOS_OUTBOUND_PROXY_BLOCK_END}\r\n`
    expect(parseOutboundProxyBlock(content)).toEqual({
      proxyUrl: 'http://h:8080',
      noProxy: ['.corp.example.com', 'host:81'],
    })
    expect(parseOutboundProxyBlock('http_proxy=http://not-managed:1\n')).toEqual({ proxyUrl: '', noProxy: [] })
  })

  it('待重启判断：托管配置为空恒为 false；非空时比较进程环境生效变量', () => {
    const config = { proxyUrl: 'http://127.0.0.1:7890', noProxy: ['internal.local'] }
    expect(outboundProxyPendingRestart({} as NodeJS.ProcessEnv, { proxyUrl: '', noProxy: [] })).toBe(false)
    expect(outboundProxyPendingRestart({} as NodeJS.ProcessEnv, config)).toBe(true)
    expect(outboundProxyPendingRestart({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      no_proxy: 'internal.local',
    } as NodeJS.ProcessEnv, config)).toBe(false)
    // NO_PROXY 大小写与顺序差异不视为未生效（重用相同集合）。
    expect(outboundProxyPendingRestart({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      NO_PROXY: 'internal.local',
    } as NodeJS.ProcessEnv, config)).toBe(false)
    // 仍使用旧代理地址或旧绕过列表 → 需重启。
    expect(outboundProxyPendingRestart({
      http_proxy: 'http://old:8080',
      https_proxy: 'http://old:8080',
    } as NodeJS.ProcessEnv, config)).toBe(true)
    expect(outboundProxyPendingRestart({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      no_proxy: 'other.local',
    } as NodeJS.ProcessEnv, config)).toBe(true)
    // 绕过列表只有顺序或大小写差异、以及上游追加的回环条目，都不算未生效。
    expect(outboundProxyPendingRestart({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      NO_PROXY: 'internal.local,127.0.0.1,localhost',
    } as NodeJS.ProcessEnv, config)).toBe(false)
    // 用户自己额外写了别的绕过条目（不是上游追加的回环条目）→ 进程环境与保存值不同。
    expect(outboundProxyPendingRestart({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      no_proxy: 'internal.local,EXTRA.local',
    } as NodeJS.ProcessEnv, config)).toBe(true)
  })

  it('继承环境提示只返回冲突变量名，不回传值；与托管配置相等的已生效值不算冲突', async () => {
    const config = { proxyUrl: 'http://127.0.0.1:7890', noProxy: ['internal.local'] }
    // 重启后 .env 的变量已 materialize 进 process.env：同名同值，不算覆盖。
    expect(overriddenOutboundProxyEnv({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      no_proxy: 'internal.local',
    } as NodeJS.ProcessEnv, config)).toEqual([])
    // 上游 dsh-http-proxy 启动时会把回环条目并入 no_proxy 写回进程环境：
    // 这些条目不算继承覆盖，也不应让界面误报需要重启。
    const withLoopback = {
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      no_proxy: 'internal.local,localhost,127.0.0.1,::1,[::1]',
    } as NodeJS.ProcessEnv
    expect(overriddenOutboundProxyEnv(withLoopback, config)).toEqual([])
    expect(outboundProxyPendingRestart(withLoopback, config)).toBe(false)
    // 继承环境提供不同的 HTTP_PROXY/NO_PROXY：列出变量名，不含值。
    const overridden = overriddenOutboundProxyEnv({
      HTTP_PROXY: 'http://inherited.example:3128',
      ALL_PROXY: 'socks5://127.0.0.1:1080',
      NO_PROXY: 'other.local',
    } as NodeJS.ProcessEnv, config)
    expect(overridden).toEqual(['HTTP_PROXY', 'NO_PROXY'])
    expect(overridden.join(' ')).not.toContain('inherited')
    // 托管配置为空时，任何继承的代理变量（含 ALL_PROXY）都会拦走流量，全部提示。
    expect(overriddenOutboundProxyEnv({
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      ALL_PROXY: 'socks5://127.0.0.1:1080',
    } as NodeJS.ProcessEnv, { proxyUrl: '', noProxy: [] })).toEqual(['http_proxy', 'https_proxy', 'ALL_PROXY'])
  })
})
