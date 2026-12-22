/** Persist the resolved fnOS theme without changing DSH's theme preference. */

import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { DshThemePreference } from '../../host/theme-bootstrap.ts'
import { FNOS_SYSTEM_THEME_FIELD, type FnosSettings, type FnosTheme } from '../../contracts/theme-contract.ts'
import { log } from '../logger.ts'

/**
 * 本模块的职责：把 fnOS 解析出的主题缓存进 DSH 设置，供宿主在响应 index.html
 * 时注入 bootstrap，避免「跟随系统」下首屏闪 light/dark。
 *
 * 抑制逻辑按「本会话已发出的目标值」判断，而不是按快照是否收敛（issue #13 与
 * 10.1.16 真机复发的教训）：
 *
 * - 旧实现把「快照值等于目标」或「宿主 revision 越过写入点」当作解除抑制的条件。
 *   但设置层在 unset 之后并不稳定收敛：真机 10.1.16 上每次 unset 都被宿主接受、
 *   revision 每轮都增长，随后的 describe 却时而出 `systemTheme: "light"`、时而不出。
 *   revision 一涨就放行下一次写入，回摆又把 `current` 变回非目标值，于是同一个
 *   `unset systemTheme` 每 3–4 秒重发一次。每次写入都会让设置层发出
 *   `settings/document-updated`，扇出整页的 settings/describe、models/catalog、
 *   cotTranslation/limits、credentials/describe 重读，形成请求风暴。
 * - 现在同一目标值（`light` / `dark` / 清缓存 `undefined`）在一个页面会话里只发一次；
 *   只有目标值真实变化（用户切主题、fnOS 主题变化）才会发出新的写入。快照已等于
 *   目标值时无需写入，但不会解除已发出目标的抑制——回摆后不会重发。
 * - 写入被明确拒绝、同步抛出或传输失败时仍按原规则降级为不可写并停止重试；
 *   抑制状态不持久化，刷新页面后允许重新尝试一次，保证原本缺失的缓存能补上。
 */

export function createThemePersistence(scope: ConfigForm<FnosSettings>) {
  let pendingOperation: string | undefined
  /** 最近一次 sync 的输入：在途写入结算后据此复核，避免丢失在途期间的目标变化。 */
  let latestRequest: { preference: DshThemePreference; theme: FnosTheme | null } | undefined
  /** 本会话已发出的目标值；`sent` 区分「尚未写过」与「写过清缓存」。 */
  let sent = false
  let sentTarget: FnosTheme | undefined
  /**
   * 本次会话内被判定为不可写的字段：写入明确被拒或传输失败。
   * 降级只针对该字段，不阻塞其它字段与主题跟随；不持久化，重载后重试一次。
   */
  const unwritableFields = new Set<string>()

  const attempt = (): void => {
    if (latestRequest === undefined) return
    const snapshot = scope.getSnapshot()
    // 上游 0.2.1 移除了 `mode: 'host' | 'memory'`：设置一律走 Host 文档，能否写入
    // 只由 `writable`（以及不可用时的 `status`）表达，不再存在「进程内记忆模式」。
    if (snapshot.status !== 'ready' || !snapshot.writable) return

    const { preference, theme } = latestRequest
    const target = preference === 'system' && theme !== null ? theme : undefined
    const operation = target === undefined ? 'unset' : `set:${target}`
    const field = FNOS_SYSTEM_THEME_FIELD

    // 该字段已判定不可写：不再尝试，也不再产生日志噪音。
    if (unwritableFields.has(field)) return

    // 写入在途：结算后再按最新输入复核。
    if (pendingOperation !== undefined) return

    // 快照已是目标值：无需写入，但不清除 sent，防止快照回摆后重发同一目标。
    if (snapshot.value?.[field] === target) return

    // 同一目标值本会话已发出：不再因 revision 增长或快照回摆而重发。
    if (sent && sentTarget === target) return

    pendingOperation = operation
    sent = true
    sentTarget = target

    let request: Promise<boolean>
    try {
      request = target === undefined ? scope.unset(field) : scope.set(field, target)
    } catch (error) {
      // 同步抛出：视为本次不可写，降级而不是下轮重试。
      pendingOperation = undefined
      unwritableFields.add(field)
      log.warn('fnOS theme cache is not writable this session; stopping retries', error)
      return
    }

    void Promise.resolve(request)
      .then((accepted) => {
        // 宿主明确拒绝（false）：该字段本次会话不可写，停止重试。
        if (!accepted) {
          unwritableFields.add(field)
          log.warn(`host declined ${operation} for ${field}; marking it unwritable for this session`)
        }
      })
      .catch((error: unknown) => {
        // 传输失败同样降级：反复重试只会放大请求量，而缓存缺失是可接受的降级。
        unwritableFields.add(field)
        log.warn(`unable to persist fnOS theme snapshot (${operation}); marking ${field} unwritable for this session`, error)
      })
      .finally(() => {
        if (pendingOperation === operation) pendingOperation = undefined
        // 在途期间目标若已变化（用户切主题或 fnOS 主题变化），结算后补一次写入。
        attempt()
      })
  }

  const sync = (preference: DshThemePreference, theme: FnosTheme | null): void => {
    latestRequest = { preference, theme }
    attempt()
  }

  return {
    sync,
    /** 供测试与排错：本次会话被判定为不可写的字段。 */
    unwritableFields,
  }
}
