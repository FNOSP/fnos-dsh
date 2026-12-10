import { describe, expect, it } from 'vitest'
import { ConnectorAuth } from '../../src/host/connectors/auth.ts'

describe('连接器鉴权', () => {
  it('凭据齐全才算已授权，masked 透传', async () => {
    const auth = new ConnectorAuth()
    const fields = [{ key: 'DEMO_TOKEN', required: true }]
    await expect(auth.statusFor(fields)).resolves.toMatchObject({ authorized: false })
    auth.attach({
      describe: async () => ({ configured: true, masked: '****' }),
      set: async () => {},
    })
    await expect(auth.statusFor(fields)).resolves.toMatchObject({
      authorized: true,
      fields: [{ key: 'DEMO_TOKEN', configured: true, masked: '****' }],
    })
  })
})
