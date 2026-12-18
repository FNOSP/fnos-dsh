/** Browser-host detection shared without importing the browser SDK module. */

/**
 * 页面是否位于 iframe 中。
 *
 * 这只是 SDK 构造前的载体归一化条件（普通浏览器 iframe 里的 `FNAppVer/` 会被
 * SDK 误认成 Flutter 宿主），不是 fnOS 运行环境判据；环境统一由
 * `environment.ts` 按「先判网关环境，再按 SDK 标志分子环境」处理。
 */
export function isInIframe(): boolean {
  return typeof window !== 'undefined' && window.parent !== window
}

export function shouldForceWebCarrier(userAgent: string, inIframe: boolean): boolean {
  return inIframe && /FNAppVer\//iu.test(userAgent)
}
