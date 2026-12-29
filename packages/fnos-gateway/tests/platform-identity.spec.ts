import { describe, expect, it } from 'vitest'
import {
  GATEWAY_CONTROL_TOKEN_HEADER,
  GATEWAY_TRUST_HEADER,
  headerMatchesToken,
  headerText,
  isPlatformAdministrator,
  readPlatformIdentity,
} from '../src/server/platform-identity.ts'

describe('platform identity context (TASK-101)', () => {
  it('要求 X-Trim-Userid / X-Trim-Username / X-Trim-Isadmin 三头齐全且合法', () => {
    expect(readPlatformIdentity({
      'x-trim-userid': '1000',
      'x-trim-username': 'admin',
      'x-trim-isadmin': 'true',
    })).toEqual({ userId: 1000, username: 'admin', isAdmin: true })
    expect(readPlatformIdentity({
      'x-trim-userid': '1001',
      'x-trim-username': 'alice',
      'x-trim-isadmin': 'FALSE',
    })).toEqual({ userId: 1001, username: 'alice', isAdmin: false })
  })

  it('只有 x-trim-isadmin 或 x-requested-with 时不算平台身份', () => {
    expect(readPlatformIdentity({ 'x-trim-isadmin': 'true', 'x-requested-with': 'fetch' })).toBeUndefined()
    expect(readPlatformIdentity({ 'x-trim-isadmin': 'true', 'x-trim-userid': '1000' })).toBeUndefined()
    expect(readPlatformIdentity({ 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' })).toBeUndefined()
    expect(isPlatformAdministrator(readPlatformIdentity({ 'x-trim-isadmin': 'true' }))).toBe(false)
  })

  it('拒绝重复头、非法 uid 与非法 isadmin 值', () => {
    expect(readPlatformIdentity({ 'x-trim-userid': '1000, 1001', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' })).toBeUndefined()
    expect(readPlatformIdentity({ 'x-trim-userid': 'abc', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' })).toBeUndefined()
    expect(readPlatformIdentity({ 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true, false' })).toBeUndefined()
    expect(readPlatformIdentity({ 'x-trim-userid': '1000', 'x-trim-username': '', 'x-trim-isadmin': 'true' })).toBeUndefined()
    expect(readPlatformIdentity({ 'x-trim-userid': ['1000'], 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' } as never)).toBeUndefined()
  })

  it('管理员判定只看完整身份里的 isAdmin', () => {
    const admin = readPlatformIdentity({ 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' })
    const user = readPlatformIdentity({ 'x-trim-userid': '1001', 'x-trim-username': 'alice', 'x-trim-isadmin': 'false' })
    expect(isPlatformAdministrator(admin)).toBe(true)
    expect(isPlatformAdministrator(user)).toBe(false)
    expect(isPlatformAdministrator(undefined)).toBe(false)
  })

  it('内部令牌常量时间比较：缺失、错误、长度不同都失败', () => {
    expect(headerMatchesToken('secret', 'secret')).toBe(true)
    expect(headerMatchesToken('secret', 'wrong!')).toBe(false)
    expect(headerMatchesToken('secret', undefined)).toBe(false)
    expect(headerMatchesToken(undefined, 'secret')).toBe(false)
    expect(headerMatchesToken('', 'secret')).toBe(false)
    expect(headerMatchesToken(['secret'], 'secret')).toBe(false)
    expect(headerMatchesToken('secret', '')).toBe(false)
  })

  it('导出稳定的头名称与环境约定', () => {
    expect(GATEWAY_TRUST_HEADER).toBe('x-fnos-gateway-trust')
    expect(GATEWAY_CONTROL_TOKEN_HEADER).toBe('x-fnos-control-token')
    expect(headerText({ 'x-trim-username': ' admin ' }, 'x-trim-username')).toBe('admin')
    expect(headerText({}, 'x-trim-username')).toBeUndefined()
  })
})
