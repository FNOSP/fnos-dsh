import { describe, expect, it } from 'vitest'
import {
  appendTrustedEntry,
  checkPublicUrlTrusted,
  listenerSchemeForTls,
  trustedCommaFromText,
  trustedEntriesFromText,
  trustedTextFromComma,
} from '../../src/client/services/web-config-trusted.ts'

/**
 * FNOS-076-12：可信访问地址多行编辑与对外访问地址域名/端口覆盖检查的纯函数。
 *
 * 覆盖判断与上游 `client-connection` 的 `isTrustedAuthority` 一致：
 * - 不带端口的条目匹配该域名的任意端口；
 * - 带端口的条目按精确 authority 匹配；
 * - 上游按监听协议解析默认端口，所以 TLS 开关决定 `host:443` 之类的条目是否覆盖默认端口。
 */
describe('FNOS-076-12 可信访问地址多行文本与逗号串互转', () => {
  it('快照逗号串展示为一行一个', () => {
    expect(trustedTextFromComma('192.168.1.10,10.0.0.5')).toBe('192.168.1.10\n10.0.0.5')
    expect(trustedTextFromComma(' [fd00::1]:5666 , nas.example.com ')).toBe('[fd00::1]:5666\nnas.example.com')
    expect(trustedTextFromComma('')).toBe('')
    expect(trustedTextFromComma(' , ')).toBe('')
  })

  it('多行文本提交时拼成英文逗号串，去空行、trim、去重并保持顺序', () => {
    expect(trustedCommaFromText('192.168.1.10\n10.0.0.5')).toBe('192.168.1.10,10.0.0.5')
    expect(trustedCommaFromText('  192.168.1.10  \r\n\r\n nas:5666 \n192.168.1.10 ')).toBe('192.168.1.10,nas:5666')
    // 兼容粘贴进来的英文逗号串与逗号/换行混排。
    expect(trustedCommaFromText('nas,host:5666\n[fd00::1]')).toBe('nas,host:5666,[fd00::1]')
    expect(trustedCommaFromText('   ')).toBe('')
    expect(trustedEntriesFromText('a\n, b\nA')).toEqual(['a', 'b', 'A'])
  })

  it('追加补充条目：没有时加到末尾，已有（忽略大小写）不重复', () => {
    expect(appendTrustedEntry('192.168.1.10\n10.0.0.5', 'nas.example.com:5666')).toBe('192.168.1.10\n10.0.0.5\nnas.example.com:5666')
    expect(appendTrustedEntry('192.168.1.10\nNAS.example.com:5666', 'nas.example.com:5666')).toBe('192.168.1.10\nNAS.example.com:5666')
    expect(appendTrustedEntry('', 'nas.example.com')).toBe('nas.example.com')
    expect(appendTrustedEntry('  ', '  nas.example.com  ')).toBe('nas.example.com')
  })
})

describe('FNOS-076-12 对外访问地址与可信访问地址覆盖检查', () => {
  it('没有配置对外访问地址或地址非法时不提示', () => {
    expect(checkPublicUrlTrusted('', '192.168.1.10')).toBeUndefined()
    expect(checkPublicUrlTrusted('   ', '192.168.1.10')).toBeUndefined()
    expect(checkPublicUrlTrusted('nas.example.com', 'nas.example.com')).toBeUndefined()
    expect(checkPublicUrlTrusted('ftp://nas.example.com', 'nas.example.com')).toBeUndefined()
    expect(checkPublicUrlTrusted('https://nas.example.com/?a=1', 'nas.example.com')).toBeUndefined()
    expect(checkPublicUrlTrusted('https://user:pass@nas.example.com', 'nas.example.com')).toBeUndefined()
    expect(checkPublicUrlTrusted('https://nas.example.com/a#b', 'nas.example.com')).toBeUndefined()
  })

  it('无端口条目覆盖该域名的任意端口；精确端口条目只覆盖对应端口', () => {
    // 截图场景：可信列表已有 deepseek-xiaomi.tnnevol.cn（无端口），对外地址同域名不带端口 → 已覆盖。
    const covered = checkPublicUrlTrusted('https://deepseek-xiaomi.tnnevol.cn/', '192.168.1.10\ndeepseek-xiaomi.tnnevol.cn')
    expect(covered).toEqual({ authority: 'deepseek-xiaomi.tnnevol.cn', hostname: 'deepseek-xiaomi.tnnevol.cn', covered: true })

    // 无端口条目也覆盖带端口的对外地址（上游：不带端口匹配任意端口）。
    expect(checkPublicUrlTrusted('https://nas.example.com:8443/x', 'nas.example.com')?.covered).toBe(true)

    // 精确条目必须同端口；只写了另一个端口不算覆盖。
    expect(checkPublicUrlTrusted('https://nas.example.com:8443/', 'nas.example.com:8443')?.covered).toBe(true)
    expect(checkPublicUrlTrusted('https://nas.example.com:8443/', 'nas.example.com:9443')?.covered).toBe(false)
    // 域名大小写忽略。
    expect(checkPublicUrlTrusted('https://NAS.Example.com/x', 'nas.example.com')?.covered).toBe(true)
  })

  it('缺失时给出应补充的 authority（域名 + 非默认端口），默认端口不写进条目', () => {
    expect(checkPublicUrlTrusted('https://nas.example.com/', '192.168.1.10')).toEqual({ authority: 'nas.example.com', hostname: 'nas.example.com', covered: false })
    expect(checkPublicUrlTrusted('https://nas.example.com:8443/path', '192.168.1.10')).toEqual({ authority: 'nas.example.com:8443', hostname: 'nas.example.com', covered: false })
    expect(checkPublicUrlTrusted('http://192.168.0.19:33771/', '192.168.0.19')?.authority).toBe('192.168.0.19:33771')
    expect(checkPublicUrlTrusted('http://nas.example.com:80/', '192.168.1.10')?.authority).toBe('nas.example.com')
    expect(checkPublicUrlTrusted('https://nas.example.com:443/', '192.168.1.10')?.authority).toBe('nas.example.com')
    // 空的或只有空白行的可信列表不会覆盖配置了的对外地址。
    expect(checkPublicUrlTrusted('https://nas.example.com/', '')?.covered).toBe(false)
    expect(checkPublicUrlTrusted('https://nas.example.com/', '\n  \n')?.covered).toBe(false)
  })

  it('默认端口按监听协议（TLS 开关）判断，避免 HTTP 监听下把 host:443 误判为已覆盖', () => {
    expect(listenerSchemeForTls(false)).toBe('http:')
    expect(listenerSchemeForTls(true)).toBe('https:')
    // HTTP 监听：Host 为 nas.example.com；nas:443 精确条目不覆盖。
    expect(checkPublicUrlTrusted('https://nas.example.com/', 'nas.example.com:443', 'http:')?.covered).toBe(false)
    // HTTPS 监听：默认端口 443 被 URL 解析省略，nas:443 与 Host nas 的规范化结果一致。
    expect(checkPublicUrlTrusted('https://nas.example.com/', 'nas.example.com:443', 'https:')?.covered).toBe(true)
    // 无端口条目在任何监听协议下都覆盖。
    expect(checkPublicUrlTrusted('https://nas.example.com/', 'nas.example.com', 'http:')?.covered).toBe(true)
    expect(checkPublicUrlTrusted('https://nas.example.com/', 'nas.example.com', 'https:')?.covered).toBe(true)
  })

  it('IPv6 字面量使用方括号 authority 并校验端口', () => {
    expect(checkPublicUrlTrusted('https://[fd00::1]/', 'fd00::1')).toMatchObject({ covered: false })
    expect(checkPublicUrlTrusted('https://[fd00::1]/', '[fd00::1]')?.covered).toBe(true)
    expect(checkPublicUrlTrusted('https://[fd00::1]:8443/x', '[fd00::1]:8443')?.covered).toBe(true)
    expect(checkPublicUrlTrusted('https://[fd00::1]:8443/x', '[fd00::1]:9443')?.covered).toBe(false)
    expect(checkPublicUrlTrusted('https://[fd00::1]:8443/x', '[FD00::1]')?.authority).toBe('[fd00::1]:8443')
  })
})
