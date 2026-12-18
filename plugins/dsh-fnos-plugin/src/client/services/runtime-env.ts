/**
 * 运行时环境快照与订阅。
 *
 * 网关判据（`<base href="/app/...">`）同步可得；网关内的子环境必须等
 * `@trimjs/web-app` 的 `init()` 完成后再读 `isWeb` / `isStandaloneWeb`。
 * 因此在 SDK 就绪前，网关页面的快照是 `undefined`（尚未判定），非网关页面
 * 直接是 `non-gateway`。
 *
 * 客户端入口启动时调用 `resolveFnosEnvironment(createTrimApp)` 完成一次判定；
 * 组件用 `useFnosEnvironment()` 订阅结果，避免各业务自行读取初始标志或按 UA
 * 猜测。
 *
 * @module dsh-fnos/services/runtime-env
 */

import {
  classifyGatewayEnvironment,
  isFnosGatewayEnvironment,
  type FnosEnvironment,
  type FnosEnvironmentFlags,
} from './environment.ts'

/** SDK 最小就绪能力面。 */
export interface FnosEnvironmentSdk extends FnosEnvironmentFlags {
  ready(): Promise<unknown>
}

type Listener = () => void

let snapshot: FnosEnvironment | undefined
let initialized = false
let resolving: Promise<FnosEnvironment> | undefined
const listeners = new Set<Listener>()

/** 当前已解析的环境；网关页面在 SDK 就绪前为 `undefined`。 */
export function getFnosEnvironment(): FnosEnvironment | undefined {
  if (!initialized) {
    initialized = true
    snapshot = isFnosGatewayEnvironment() ? undefined : 'non-gateway'
  }
  return snapshot
}

/** 订阅环境快照变化（React `useSyncExternalStore` 或其他调用方）。 */
export function subscribeFnosEnvironment(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** 写入已解析环境并通知订阅方。 */
export function setFnosEnvironment(environment: FnosEnvironment): void {
  initialized = true
  if (snapshot === environment) return
  snapshot = environment
  for (const listener of [...listeners]) listener()
}

/**
 * 解析最终环境：非网关直接返回 `non-gateway`；网关环境创建 SDK，等待
 * `ready()` 后按 `isWeb` / `isStandaloneWeb` 分类。结果在同一页面生命周期内缓存。
 */
export function resolveFnosEnvironment(createSdk: () => FnosEnvironmentSdk): Promise<FnosEnvironment> {
  if (snapshot !== undefined) return Promise.resolve(snapshot)
  if (resolving !== undefined) return resolving
  resolving = (async () => {
    if (!isFnosGatewayEnvironment()) {
      setFnosEnvironment('non-gateway')
      return 'non-gateway'
    }
    const sdk = createSdk()
    await sdk.ready()
    const environment = classifyGatewayEnvironment({ isWeb: sdk.isWeb, isStandaloneWeb: sdk.isStandaloneWeb })
    setFnosEnvironment(environment)
    return environment
  })()
  void resolving.then(() => { resolving = undefined }, () => { resolving = undefined })
  return resolving
}

/** 仅供测试重置模块内快照。 */
export function resetFnosEnvironmentForTests(): void {
  snapshot = undefined
  initialized = false
  resolving = undefined
  listeners.clear()
}
