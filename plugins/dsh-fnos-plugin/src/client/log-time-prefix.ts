/**
 * 剥离日志文本自带的 `[HH:MM:SS]` 前缀。
 *
 * ## 为什么需要
 *
 * 宿主写盘时给每行加了时间前缀（`appendLog`），而两个渲染面都在**左侧单独渲染**
 * 完整时间戳（`YYYY-MM-DD HH:mm:ss`）。两者叠在一起就是：
 *
 * ```
 * 2026-11-27 09:49:45 [01:49:45] 准备安装 dsh-pet@0.4.9
 * ```
 *
 * 行内那个「01:49:45」还常常与左侧的时刻对不上（宿主的 `appendLog` 用的是
 * `toISOString()`，即 **UTC**；左侧是本地时区），所以它不只是多余，还是**错的**。
 *
 * ## 为什么在渲染层剥，而不是改宿主
 *
 * `appendLog` 有 30+ 处调用，且那份 `install-log.txt` 也供日志 API 直接下载阅读
 * ——纯文本没有表格结构时，自带时间反而更方便。渲染层剥掉前缀，两边各自保持合适。
 *
 * @module dsh-fnos/client/log-time-prefix
 */

/**
 * 行首（可能先有一个 `[feature]` 标签）的 `[HH:MM:SS]` 前缀（含其后的空白）。
 *
 * 两种形态都要认：
 *
 * - `[01:50:03] 更新完成…` —— 宿主 `appendLog` 写盘的原样；
 * - `[install] [01:50:03] 更新完成…` —— 已经被 `logPanelStore` 加了来源标签的。
 *
 * 只认行首那个 `[HH:MM:SS]`；标签保留（它是「哪个功能的日志」，有用）。
 * `$1` 把标签原样带回来。
 */
const TIME_PREFIX = /^(\[[^\]]*\]\s*)?\[\d{2}:\d{2}:\d{2}\]\s*/u

/**
 * 去掉行首的 `[HH:MM:SS]`。
 * @param text - 原始日志行。
 * @returns 去掉前缀的文本。
 */
export function stripTimePrefix(text: string): string {
  return text.replace(TIME_PREFIX, '$1')
}
