import { describe, expect, it } from 'vitest'
import { satisfiesPnpmVersion } from '../src/install-callback-helper/pnpm-version.ts'

describe('pnpm 版本门禁', () => {
  const RANGE = '>=11.16.0'

  it('低于下界要重装，等于或高于则跳过', () => {
    expect(satisfiesPnpmVersion('11.7.0', RANGE)).toBe(false)
    expect(satisfiesPnpmVersion('11.15.9', RANGE)).toBe(false)
    expect(satisfiesPnpmVersion('11.16.0', RANGE)).toBe(true)
    expect(satisfiesPnpmVersion('11.29.0', RANGE)).toBe(true)
    expect(satisfiesPnpmVersion('12.0.0', RANGE)).toBe(true)
  })

  it('分段位长度不齐时按数值比较，不是字典序', () => {
    /*
      字典序会把 `11.9.0` 判成大于 `11.16.0`（"9" > "1"），是这类门禁最常见的
      实现错误。
    */
    expect(satisfiesPnpmVersion('11.9.0', RANGE)).toBe(false)
    expect(satisfiesPnpmVersion('11.100.0', RANGE)).toBe(true)
  })

  it('预发布版本不满足正式版下界', () => {
    // 手写比较常把 `11.16.0-rc.1` 当成 ≥ `11.16.0`；semver 的语义是低于。
    expect(satisfiesPnpmVersion('11.16.0-rc.1', RANGE)).toBe(false)
  })

  it('非法输入按不满足处理', () => {
    // 拿不到合法版本号时宁可多装一次已知版本，也不要放行来路不明的版本。
    for (const bad of ['', '  ', 'garbage', 'v', '11', '11.16.0.0']) {
      expect(satisfiesPnpmVersion(bad, RANGE)).toBe(false)
    }
  })

  it('容忍首尾空白（pnpm --version 输出可能带换行）', () => {
    expect(satisfiesPnpmVersion(' 11.16.0\n', RANGE)).toBe(true)
  })

  it('范围本身非法时按不满足处理', () => {
    expect(satisfiesPnpmVersion('11.16.0', 'not a range')).toBe(false)
  })
})
