import { describe, expect, it } from 'vitest'
import {
  managementAccess,
  managementDenial,
  pluginGatewayUserId,
  resolvePluginRequestAccess,
} from '../src/management-access.ts'

const TOKEN = 'test-control-token'
const env = { FNOS_GATEWAY_INTERNAL_TOKEN: TOKEN }
const adminHeaders = {
  'x-fnos-gateway-trust': TOKEN,
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
}
const userHeaders = {
  ...adminHeaders,
  'x-trim-userid': '1001',
  'x-trim-username': 'alice',
  'x-trim-isadmin': 'false',
}

describe('插件请求通道与管理权限（TASK-103）', () => {
  it('非网关请求按 DSH 实例所有者放行，并忽略客户端自设的 X-Trim-* 与伪造信任标记', () => {
    for (const headers of [
      {},
      { 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' },
      { ...adminHeaders, 'x-fnos-gateway-trust': 'wrong-token' },
    ]) {
      const access = resolvePluginRequestAccess({ headers }, env)
      expect(access).toEqual({ channel: 'owner', platformAdmin: false })
      expect(access.identity).toBeUndefined()
      expect(managementAccess({ headers }, env)).toEqual({ allowed: true })
      expect(managementDenial({ headers }, env)).toBeUndefined()
      expect(pluginGatewayUserId({ headers }, env)).toBeUndefined()
    }
  })

  it('有效网关信任标记下：管理员允许，普通用户拒绝，身份缺失拒绝', () => {
    expect(managementAccess({ headers: adminHeaders }, env)).toEqual({ allowed: true })
    expect(pluginGatewayUserId({ headers: adminHeaders }, env)).toBe(1000)
    expect(managementAccess({ headers: userHeaders }, env)).toEqual({ allowed: false, error: 'administrator-required' })
    expect(managementDenial({ headers: userHeaders }, env)).toBe('administrator-required')
    expect(managementAccess({ headers: { 'x-fnos-gateway-trust': TOKEN, 'x-trim-isadmin': 'true' } }, env)).toEqual({
      allowed: false,
      error: 'platform-session-required',
    })
    expect(managementAccess({ headers: adminHeaders }, {})).toEqual({ allowed: true })
  })
})
