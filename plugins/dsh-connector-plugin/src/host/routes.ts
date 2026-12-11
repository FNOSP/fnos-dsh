import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve, sep } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { ConnectorHub } from './hub.ts'
import type { TranslatorBridge } from './translator.ts'
import type { OAuthFlowManager } from './connectors/oauth.ts'
import { httpGet } from './http.ts'
import { connectorHome } from './paths.ts'
import { InstallConflictError, UnmanagedResourceError } from './hub.ts'
import type { DeclarativeSourceDefinition, InstallRequest, ResourceKind, ResourceRef, UninstallRequest } from '../shared/types.ts'

const PREFIX = '/dsh-connector'
const MAX_BODY_BYTES = 1 * 1024 * 1024

function json(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

function ok(res: ServerResponse, value: unknown): void {
  json(res, 200, { ok: true, value })
}

function fail(res: ServerResponse, status: number, code: string, message: string): void {
  json(res, status, { ok: false, error: { code, message } })
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.length
    if (total > MAX_BODY_BYTES) throw new Error('请求体超过大小上限')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
}

function refFromQuery(url: URL): { sourceId: string; kind: ResourceKind; id: string; version?: string } {
  const sourceId = url.searchParams.get('sourceId') ?? ''
  const kind = url.searchParams.get('kind') ?? ''
  const id = url.searchParams.get('id') ?? ''
  const version = url.searchParams.get('version') ?? undefined
  return { sourceId, kind: kind as ResourceKind, id, ...(version !== undefined && version !== '' ? { version } : {}) }
}

/** 注册连接器同源路由；返回清理函数。 */
export function registerConnectorRoutes(ctx: Context, hub: ConnectorHub, translator: TranslatorBridge, oauth: OAuthFlowManager): () => void {
  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname
      if (req.method === 'GET' && path === `${PREFIX}/oauth/mcp/callback`) {
        const result = await hub.handleMcpOAuthCallback(url)
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        res.end(`<!doctype html><meta charset="utf-8"><title>DSH Connector OAuth</title><style>body{font:16px system-ui;padding:40px;max-width:560px;margin:auto}code{background:#eee;padding:2px 6px;border-radius:4px}</style><h1>${result.ok ? '授权成功' : '授权失败'}</h1><p>${result.message}</p><p>可以关闭此页面并返回 DSH 连接器。</p>`)
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/icon`) {
        /*
          回传本地技能图标。

          浏览器不能直接读绝对文件路径，所以由宿主读出字节。路径**必须**来自
          已扫描到的技能图标清单，不能接受任意路径——否则这就是一个可读任意
          文件的接口。
        */
        const requested = url.searchParams.get('path') ?? ''
        const allowed = await hub.iconFiles()
        const normalized = resolve(requested)
        const workbuddyRoot = resolve(homedir(), '.workbuddy', 'connectors-marketplace-sources')
        const workbuddyIcon = normalized.startsWith(`${workbuddyRoot}${sep}`)
          && /(?:^|[\\/])ai\.workbuddy[\\/]assets[\\/]icon\.(?:svg|png|webp|jpg|jpeg)$/i.test(normalized)
        const onlineRoot = resolve(connectorHome('cache/workbuddy-marketplace'))
        const onlineWorkbuddyIcon = normalized.startsWith(`${onlineRoot}${sep}`)
          && /(?:^|[\\/])ai\.workbuddy[\\/]assets[\\/]icon\.(?:svg|png|webp|jpg|jpeg)$/i.test(normalized)
        if (!allowed.has(requested) && !workbuddyIcon && !onlineWorkbuddyIcon) {
          fail(res, 404, 'not-found', '图标不存在')
          return
        }
        const bytes = await readFile(normalized).catch(() => undefined)
        if (bytes === undefined) {
          fail(res, 404, 'not-found', '图标不存在')
          return
        }
        const ext = normalized.slice(normalized.lastIndexOf('.') + 1).toLowerCase()
        const mime = ext === 'svg' ? 'image/svg+xml'
          : ext === 'png' ? 'image/png'
            : ext === 'webp' ? 'image/webp'
              : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
                : 'application/octet-stream'
        res.writeHead(200, { 'content-type': mime, 'cache-control': 'private, max-age=300' })
        res.end(bytes)
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/members`) {
        // 只回仍可用的绑定：成员早就不在线的记录对界面没有意义。
        const members = hub.listMembers()
        const names = new Set(members.map(member => member.name))
        const bindings = hub.store.snapshot().bindings.filter(binding => names.has(binding.targetName))
        ok(res, { members, bindings })
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/bindings/prune`) {
        // 清掉指向已不存在成员的绑定记录（测试残留、已归档会话留下的）。
        const names = new Set(hub.listMembers().map(member => member.name))
        const stale = hub.store.snapshot().bindings.filter(binding => !names.has(binding.targetName))
        for (const binding of stale) await hub.store.unbind(binding.targetName)
        ok(res, { removed: stale.map(binding => binding.targetName) })
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/dispatch-diagnostics`) {
        ok(res, hub.dispatchDiagnostics())
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/bound-agents`) {
        ok(res, { agents: hub.boundAgents() })
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/binding-diagnostics`) {
        ok(res, { diagnostics: hub.bindingDiagnostics(), bindings: hub.store.snapshot().bindings })
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/state`) {
        ok(res, await hub.state())
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/diagnose`) {
        const started = Date.now()
        const report: Record<string, unknown> = { node: process.version }
        try {
          const response = await httpGet('https://api.skillhub.cn/api/skills?sortBy=score&page=1&pageSize=1', {}, 10_000)
          report.status = response.status
          report.channel = response.channel
          report.bytes = response.text.length
        } catch (error) {
          report.error = error instanceof Error ? error.message : String(error)
        }
        report.ms = Date.now() - started
        ok(res, report)
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/refresh`) {
        hub.clearCache()
        ok(res, await hub.state())
        return
      }
      /*
        翻译能力探测与调用。

        翻译插件（@deepseek-ai/dsh-experimental-cot-translation-bundle）是可选
        依赖：启用时 Cordis 才有 `translator` 服务。没有服务时这里返回
        `available: false`，前端据此完全不显示翻译入口。
      */
      if (req.method === 'GET' && path === `${PREFIX}/translate/status`) {
        ok(res, { available: translator.available, maxTextChars: translator.maxTextChars })
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/translate`) {
        if (!translator.available) {
          ok(res, { available: false, translated: '' })
          return
        }
        const body = await readBody(req)
        const text = typeof body.text === 'string' ? body.text : ''
        const targetLanguage = typeof body.targetLanguage === 'string' && body.targetLanguage !== ''
          ? body.targetLanguage
          : 'zh-CN'
        if (text.trim() === '') {
          fail(res, 400, 'bad-request', 'text 不能为空')
          return
        }
        try {
          const translated = await translator.translate(text, targetLanguage)
          ok(res, { available: true, translated: translated ?? '' })
        } catch (reason) {
          // 翻译失败不影响详情本身：返回 available: true 但空译文，由前端静默忽略。
          ok(res, { available: true, translated: '', error: reason instanceof Error ? reason.message : String(reason) })
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connectors/credential`) {
        const body = await readBody(req)
        const connectorId = typeof body.connectorId === 'string' ? body.connectorId : ''
        const key = typeof body.key === 'string' ? body.key : ''
        const value = typeof body.value === 'string' ? body.value : ''
        const sourceId = typeof body.sourceId === 'string' ? body.sourceId : undefined
        if (connectorId === '' || key === '' || value === '') {
          fail(res, 400, 'bad-request', 'connectorId、key、value 均不能为空')
          return
        }
        try {
          await hub.setConnectorCredential(connectorId, key, value, sourceId)
          ok(res, { saved: true })
        } catch (reason) {
          fail(res, 400, 'credential-failed', reason instanceof Error ? reason.message : String(reason))
        }
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/oauth/callback`) {
        const matched = oauth.handleCallback(url)
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        res.end(`<!doctype html><meta charset="utf-8"><title>OAuth</title><p>${matched ? '授权完成，可以关闭此页面。' : '授权请求已失效。'}</p>`)
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/list`) {
        const kind = url.searchParams.get('kind') ?? ''
        if (!['skill', 'mcp', 'expert', 'team'].includes(kind)) {
          fail(res, 400, 'bad-request', 'kind 必须是 skill/mcp/expert/team')
          return
        }
        const query = url.searchParams.get('query') ?? undefined
        const category = url.searchParams.get('category') ?? undefined
        const sourceId = url.searchParams.get('sourceId') ?? undefined
        const limitText = url.searchParams.get('limit')
        const cursor = url.searchParams.get('cursor') ?? undefined
        ok(res, await hub.list({
          kind: kind as ResourceKind,
          ...(query !== undefined && query !== '' ? { query } : {}),
          ...(category !== undefined && category !== '' ? { category } : {}),
          ...(sourceId !== undefined && sourceId !== '' ? { sourceId } : {}),
          ...(limitText !== null ? { limit: Number(limitText) } : {}),
          ...(cursor !== undefined && cursor !== '' ? { cursor } : {}),
        }))
        return
      }
      if (req.method === 'GET' && path === `${PREFIX}/detail`) {
        const detail = await hub.detail(refFromQuery(url), url.searchParams.get('path') ?? undefined)
        if (detail === undefined) fail(res, 404, 'not-found', '资源不存在或来源不可用')
        else ok(res, detail)
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/install`) {
        const body = await readBody(req)
        try {
          ok(res, await hub.install(body as unknown as InstallRequest))
        } catch (error) {
          if (error instanceof InstallConflictError) {
            // 409 让界面区分「需要确认覆盖」与真正的失败。
            json(res, 409, {
              ok: false,
              error: { code: 'install-conflict', message: error.message, targets: error.targets },
            })
            return
          }
          throw error
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/skill/enabled`) {
        const body = await readBody(req)
        const ref = body.ref as { sourceId: string; kind: ResourceKind; id: string } | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', '缺少 ref')
          return
        }
        ok(res, await hub.setSkillEnabled(ref, body.enabled === true))
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/mcp-oauth/authorize`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        try {
          ok(res, await hub.authorizeMcpOAuth(ref))
        } catch (reason) {
          fail(res, 400, 'mcp-oauth-failed', reason instanceof Error ? reason.message : String(reason))
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/mcp-oauth/status`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        ok(res, await hub.mcpOAuthStatus(ref))
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/cli-auth`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        try {
          ok(res, await hub.authorizeCli(ref))
        } catch (reason) {
          fail(res, 400, 'cli-auth-failed', reason instanceof Error ? reason.message : String(reason))
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/cli-auth/status`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        try {
          ok(res, await hub.cliAuthStatus(ref))
        } catch (reason) {
          fail(res, 400, 'cli-auth-status-failed', reason instanceof Error ? reason.message : String(reason))
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/cli-logout`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        try {
          ok(res, await hub.logoutCli(ref))
        } catch (reason) {
          fail(res, 400, 'cli-logout-failed', reason instanceof Error ? reason.message : String(reason))
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/start`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        ok(res, await hub.startConnector(ref))
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/connector/stop`) {
        const body = await readBody(req)
        const ref = body.ref as ResourceRef | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', 'ref 不能为空')
          return
        }
        ok(res, await hub.stopConnector(ref))
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/uninstall`) {
        const body = await readBody(req)
        try {
          ok(res, await hub.uninstall(body as unknown as UninstallRequest))
        } catch (error) {
          if (error instanceof UnmanagedResourceError) {
            fail(res, 409, 'unmanaged-resource', error.message)
            return
          }
          throw error
        }
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/update`) {
        const body = await readBody(req)
        const ref = body.ref as { sourceId: string; kind: ResourceKind; id: string; version?: string } | undefined
        if (ref === undefined) {
          fail(res, 400, 'bad-request', '缺少 ref')
          return
        }
        ok(res, await hub.update(ref, { force: body.force === true }))
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/source`) {
        const body = await readBody(req)
        const sourceId = typeof body.sourceId === 'string' ? body.sourceId : ''
        if (sourceId === '') {
          fail(res, 400, 'bad-request', '缺少 sourceId')
          return
        }
        await hub.store.setSourceState(sourceId, { enabled: body.enabled === true })
        hub.clearCache()
        ok(res, { sourceId, enabled: body.enabled === true })
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/source/declarative`) {
        const body = await readBody(req)
        const definition = body as unknown as DeclarativeSourceDefinition
        if (typeof definition.id !== 'string' || definition.id === '' || !Array.isArray(definition.kinds)) {
          fail(res, 400, 'bad-request', '声明式来源缺少 id 或 kinds')
          return
        }
        await hub.store.upsertDeclarativeSource(definition)
        await hub.refreshDeclarativeSources()
        hub.clearCache()
        ok(res, definition)
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/import`) {
        const body = await readBody(req)
        const sourcePath = typeof body.path === 'string' ? body.path : ''
        if (sourcePath === '') {
          fail(res, 400, 'bad-request', '缺少 path')
          return
        }
        ok(res, await hub.importLocalPackage(sourcePath))
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/dispatch`) {
        // 测试与人工验收用：按团队/专家启动一个子智能体（与 connector_dispatch 工具同路径）。
        const body = await readBody(req)
        const name = typeof body.name === 'string' ? body.name.trim() : ''
        const prompt = typeof body.prompt === 'string' ? body.prompt : ''
        const expertId = typeof body.expertId === 'string' ? body.expertId : undefined
        const teamId = typeof body.teamId === 'string' ? body.teamId : undefined
        if (name === '' || prompt === '') {
          fail(res, 400, 'bad-request', '缺少 name 或 prompt')
          return
        }
        if (expertId === undefined && teamId === undefined) {
          fail(res, 400, 'bad-request', 'expertId 与 teamId 至少提供一个')
          return
        }
        const root = hub.rootAgent()
        if (root === undefined || hub.subagents === undefined) {
          fail(res, 503, 'unavailable', '子智能体服务或在线主智能体不可用（需在该宿主里有活动会话）')
          return
        }
        await hub.store.bind({ targetName: name, ...(expertId !== undefined ? { expertId } : {}), ...(teamId !== undefined ? { teamId } : {}), createdAt: Date.now() })
        const activation = await hub.subagents.startActivation({
          provider: 'spawn',
          label: name,
          name,
          prompt: [{ type: 'text', text: prompt }],
          parent: root,
          signal: AbortSignal.timeout(120_000),
          delivery: 'parent',
        })
        ok(res, { name: activation.name, childId: activation.childId })
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/bind`) {
        const body = await readBody(req)
        const targetName = typeof body.targetName === 'string' ? body.targetName.trim() : ''
        if (targetName === '') {
          fail(res, 400, 'bad-request', '缺少 targetName')
          return
        }
        await hub.store.bind({
          targetName,
          ...(typeof body.expertId === 'string' ? { expertId: body.expertId } : {}),
          ...(typeof body.teamId === 'string' ? { teamId: body.teamId } : {}),
          createdAt: Date.now(),
        })
        ok(res, { targetName })
        return
      }
      if (req.method === 'POST' && path === `${PREFIX}/unbind`) {
        const body = await readBody(req)
        const targetName = typeof body.targetName === 'string' ? body.targetName : ''
        await hub.store.unbind(targetName)
        ok(res, { targetName })
        return
      }
      fail(res, 404, 'not-found', `未知路由：${req.method ?? ''} ${path}`)
    } catch (error) {
      fail(res, 500, 'internal', error instanceof Error ? error.message : String(error))
    }
  }
  return ctx.webServer.register({ kind: 'prefix', path: PREFIX, handler })
}

/** 导出路由前缀供测试与客户端复用。 */
export { PREFIX as CONNECTOR_ROUTE_PREFIX }
