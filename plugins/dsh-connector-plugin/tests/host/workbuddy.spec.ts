import { describe, expect, it } from 'vitest'
import { mapWorkBuddyConnector } from '../../src/host/sources/workbuddy.ts'

describe('WorkBuddy 连接器市场映射', () => {
  it('streamable-http 连接器使用中文展示名、描述与图标', () => {
    const connector = mapWorkBuddyConnector(
      { name: 'westock-mcp', version: '1.2.3+wb.abc' },
      {
        extensions: {
          'ai.workbuddy': {
            display: {
              name: '腾讯自选股',
              name_en: 'WeStock',
              description_zh: '实时行情',
              description_en: 'Realtime quotes',
            },
          },
        },
      },
      { mcpServers: { westock: { type: 'streamable-http', url: 'https://example.com/mcp' } } },
      '/market',
      '/market/connectors/westock-mcp',
      '/market/connectors/westock-mcp/ai.workbuddy/assets/icon.svg',
    )
    expect(connector?.name).toBe('腾讯自选股')
    expect(connector?.description).toBe('实时行情')
    expect(connector?.version).toBe('1.2.3')
    expect(connector?.transport).toBe('streamable-http')
    expect(connector?.iconPath).toContain('icon.svg')
  })


  it('只有 CLI 的插件也进入索引，但不生成 MCP 配置', () => {
    const cli = mapWorkBuddyConnector(
      { name: 'feishu' },
      { extensions: { 'ai.workbuddy': { display: { name: '飞书' } } } },
      undefined,
      '/market',
      '/market/connectors/feishu',
      undefined,
      {
        init: { darwin: 'npm install -g @larksuite/cli', linux: 'npm install -g @larksuite/cli' },
        versionCheck: { command: { darwin: 'lark-cli --version', linux: 'lark-cli --version' }, minVersion: '1.0.0' },
        auth: [{ command: { darwin: 'lark-cli auth login', linux: 'lark-cli auth login' } }],
        unAuth: { darwin: 'lark-cli auth logout', linux: 'lark-cli auth logout' },
        status: { darwin: 'lark-cli auth status', linux: 'lark-cli auth status' },
      },
    )
    expect(cli?.transport).toBe('cli')
    expect(cli?.name).toBe('飞书')
    expect(cli?.cliInstall).toContain('@larksuite/cli')
    expect(cli?.cli?.authCommands.length).toBeGreaterThan(0)
    expect(cli?.cli?.versionCommand).toContain('lark-cli')
  })

  it('单对象 auth 也能识别为授权步骤', () => {
    const cli = mapWorkBuddyConnector(
      { name: 'ec-crm-cli' },
      { extensions: { 'ai.workbuddy': { display: { name: 'EC CRM' } } } },
      undefined,
      '/market',
      '/market/connectors/ec-crm-cli',
      undefined,
      {
        init: { darwin: 'npm install -g @workec/ec-crm', linux: 'npm install -g @workec/ec-crm' },
        auth: { darwin: 'ec-crm login qrcode', linux: 'ec-crm login qrcode' },
        unAuth: { darwin: 'ec-crm login logout', linux: 'ec-crm login logout' },
        status: { darwin: 'ec-crm login poll', linux: 'ec-crm login poll' },
        statusMatch: 'Logged in',
      },
    )
    expect(cli?.cli?.authSteps).toEqual([{ id: 'step-1', command: 'ec-crm login qrcode' }])
    expect(cli?.cli?.statusMatch).toBe('Logged in')
    expect(cli?.cli?.authCommands).toEqual(['ec-crm login qrcode'])
  })
  it('stdio 敏感 env 生成凭据字段，无 MCP 的插件被跳过', () => {
    const stdio = mapWorkBuddyConnector(
      { name: 'demo' },
      { extensions: { 'ai.workbuddy': { display: { name: '演示' } } } },
      { mcpServers: { demo: { type: 'stdio', command: 'npx', args: ['-y', 'demo'], env: { DEMO_TOKEN: 'secret' } } } },
      '/market',
      '/market/connectors/demo',
    )
    expect(stdio?.transport).toBe('stdio')
    expect(stdio?.credentialFields.map(field => field.key)).toEqual(['WORKBUDDY_DEMO_DEMO_TOKEN'])
    expect(mapWorkBuddyConnector({ name: 'skills-only' }, {}, {}, '/market', '/market/connectors/skills-only')).toBeUndefined()
  })
})
