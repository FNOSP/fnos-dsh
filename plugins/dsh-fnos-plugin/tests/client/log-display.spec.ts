import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { GATEWAY_LOG_SOURCE, presentLogEntry } from '../../src/client/log-display.ts'

describe('运行日志：代理请求不显示固定来源前缀', () => {
  it('新格式：网关来源在面板不渲染来源列，正文原样', () => {
    expect(GATEWAY_LOG_SOURCE).toBe('gateway-proxy')
    expect(presentLogEntry({ name: GATEWAY_LOG_SOURCE, text: 'GET /x → 200 (1ms)' })).toEqual({
      name: '',
      text: 'GET /x → 200 (1ms)',
    })
  })

  it('旧磁盘记录：本插件来源 + `[proxy] ` 正文也被归一', () => {
    expect(presentLogEntry({ name: '@tnnevol/dsh-fnos', text: '[proxy] GET /x → 200 (1ms)' })).toEqual({
      name: '',
      text: 'GET /x → 200 (1ms)',
    })
  })

  it('普通来源与同来源其它正文不受影响', () => {
    expect(presentLogEntry({ name: '@tnnevol/dsh-fnos', text: '[install] done' })).toEqual({
      name: '@tnnevol/dsh-fnos',
      text: '[install] done',
    })
    expect(presentLogEntry({ name: 'authorization-service', text: '[proxy] unrelated' })).toEqual({
      name: 'authorization-service',
      text: '[proxy] unrelated',
    })
  })

  it('日志面板按归一后的来源渲染且空来源不渲染 span', () => {
    const panel = readFileSync(new URL('../../src/components/RuntimeLogPanel.tsx', import.meta.url), 'utf8')
    expect(panel).toContain('presentLogEntry(entry)')
    expect(panel).toContain("display.name === '' ? null : <span className=\"dsh-fnos-logs-name\">{display.name}</span>")
    expect(panel).toContain('stripTimePrefix(display.text)')
  })
})
