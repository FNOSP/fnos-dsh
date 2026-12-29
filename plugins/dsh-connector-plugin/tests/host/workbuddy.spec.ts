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


  it('只有 CLI 的 WorkBuddy 插件不再进入连接器索引（改由独立 CLI 连接器插件包分发）', () => {
    const cli = mapWorkBuddyConnector(
      { name: 'feishu' },
      { extensions: { 'ai.workbuddy': { display: { name: '飞书' } } } },
      undefined,
      '/market',
      '/market/connectors/feishu',
      undefined,
    )
    expect(cli).toBeUndefined()
    const skillOnly = mapWorkBuddyConnector(
      { name: 'ec-crm-cli' },
      { extensions: { 'ai.workbuddy': { display: { name: 'EC CRM' } } } },
      { mcpServers: {} },
      '/market',
      '/market/connectors/ec-crm-cli',
      undefined,
    )
    expect(skillOnly).toBeUndefined()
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
