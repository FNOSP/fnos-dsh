/** Browser half of the standalone Codex OAuth plugin. */

import '../styles/index.scss'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: 拉入 ui-session 对 SessionStandardProps 的合并（含 useProjection），
// 会话作用域座位的标准套件才不会是空对象。
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: 拉入插件管理页对 `plugins.bundle.settings` 的登记契约
// （`PluginDetailProps`）。该包只在类型层使用，运行时不 import——
// 客户端模块表里没有它，运行时引入会直接报模块缺失。
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { CodexAuthSection } from '../components/CodexAuthSection.tsx'
import type { CodexAuthSectionProps, CodexAuthSubject } from '../components/CodexAuthSection.tsx'
import { CodexUsageStatus } from '../components/CodexUsageStatus.tsx'
import type { CodexUsageStatusInjected } from '../components/CodexUsageStatus.tsx'
import { en, zh } from './locales.ts'
import { de } from './locales.de.ts'
import { es } from './locales.es.ts'
import { fr } from './locales.fr.ts'
import { it } from './locales.it.ts'
import { ja } from './locales.ja.ts'
import { ko } from './locales.ko.ts'
import { ru } from './locales.ru.ts'
import { ensurePluginLanguages, registerPluginDictionaries } from './language-pack.ts'
import type { CodexAuthLocaleKey } from './locales.ts'
import { installSemiDshTheme } from '@tnnevol/dsh-semi-ui'
import { installCodexModelDiscoveryBridge } from './services/model-discovery.ts'

// Keep the renderer-provided slot service visible to consumers that resolve the
// renderer package through a different peer dependency path.
declare module '@deepseek-ai/cordis' {
  interface Context {
    slots: SlotRegistry
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'settings.dsh-codex-auth': CodexAuthLocaleKey
  }
}

export const name = 'dsh-codex-auth-plugin-client'
// `remote` only exposes the namespaces whose services this fiber declares, and
// its proxy throws `cannot get property "remote:<ns>" without inject` on any
// other access. The model-discovery bridge below reads `remote.llm`, so it must
// be listed here (`remote:llm`) next to the `remote:session` catalog it is bridged onto;
// otherwise the whole client fiber fails and every registration it owns — most
// visibly the `plugins.bundle.settings` settings block — silently disappears.
// Same shape as the in-box consumer, `dsh-client-ui-settings-models`.
export const inject = ['slots', 'locale', 'connection', 'remote', 'remote:llm', 'remote:models', 'remote:session', 'std:timer']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => installSemiDshTheme(), 'dsh-codex-auth-plugin: Semi DSH theme')
  const namespace = 'settings.dsh-codex-auth'
  ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'dsh-codex-auth-plugin: locale')
  ctx.effect(() => ensurePluginLanguages(ctx), 'dsh-codex-auth-plugin: language pack')
  ctx.effect(
    () => registerPluginDictionaries(ctx, namespace, { de, es, fr, it, ja, ko, ru }),
    'dsh-codex-auth-plugin: locale dictionaries',
  )
  const t = ctx.locale.bind(namespace) as CodexAuthSectionProps['t']
  const connection = ctx.get('connection') as ConnectionHandle
  // DSH exposes the merged Remote API on `ctx.remote`. Using `ctx.get('remote')`
  // only resolves the base service and omits namespaces such as `session`.
  const remote = ctx.remote as unknown
  ctx.effect(
    () => installCodexModelDiscoveryBridge(remote),
    'dsh-codex-auth-plugin: shared Codex model discovery',
  )
  const timer = ctx.get('std:timer') as CodexUsageStatusInjected['timer']
  /**
   * 配置入口只挂在插件管理页组合包详情页的「设置」tab。
   *
   * 上游 `plugins.bundle.settings` 只在设置 tab 内渲染（官方配置 → 设置区块 →
   * 组件行）；「概览」只显示插件详情文档与描述，不会渲染这份配置。
   *
   * 该座位是 **list**（非 keyed）：页面会向已注册的节点传入当前打开页面的
   * `subject`，因此组件必须自己判断——不是本插件的组合包就返回 `null`，否则
   * 这段界面会出现在别的插件详情页上（见 `CodexAuthSection` 的 subject 判定）。
   * list 座位要求 `id`，且不能声明 `inject`（owner props 由页面传入）。
   */
  ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
    name: 'plugins.bundle.settings',
    id: 'codex-auth',
    order: 50,
  }, (props: { subject?: CodexAuthSubject | undefined }) =>
    <CodexAuthSection t={t} connection={connection} remote={remote} subject={props.subject} />))
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'codex-usage',
    order: 1,
    inject: (): CodexUsageStatusInjected => ({ t, timer }),
  }, CodexUsageStatus))
}
