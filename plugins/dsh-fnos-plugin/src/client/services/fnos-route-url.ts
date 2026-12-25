/**
 * 解析插件同源路由地址（FNOS-086）。
 *
 * fnOS 统一网关把应用挂在 `/app/<应用名>/`，页面 `<base href>` 指向应用前缀。
 * 浏览器由 `<base>` 解析相对地址，但直接发起的前导 `/plugins/...` 请求会落到
 * 站点根，绕过应用前缀（例如已经在运行的应用网关独立页没有 iframe 宿主桥时）。
 * 这里按页面网关 base 统一补全前缀；非网关环境保持原路径，交给 DSH 自身路由。
 *
 * @param path - 以 `/` 开头的插件/DSH 同源路径（可带查询串）。
 * @returns 网关环境为带应用前缀的同源 URL；其余环境返回原路径。
 */
export function resolveFnosRouteUrl(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path
  if (typeof document === 'undefined') return path
  const base = document.querySelector('base')?.href
  if (base === undefined) return path
  try {
    const resolvedBase = new URL(base)
    // 只有 fnOS 统一网关的应用前缀才改写；其它页面上的 base 不属于本插件。
    if (!resolvedBase.pathname.startsWith('/app/')) return path
    return new URL(path.slice(1), resolvedBase).toString()
  } catch {
    return path
  }
}
