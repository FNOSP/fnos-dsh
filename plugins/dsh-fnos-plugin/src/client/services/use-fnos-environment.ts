/** React subscription to the resolved fnOS runtime environment. */

import { useSyncExternalStore } from 'react'
import { getFnosEnvironment, subscribeFnosEnvironment } from './runtime-env.ts'
import type { FnosEnvironment } from './environment.ts'

/**
 * 订阅已解析环境。网关页面在 SDK 就绪前返回 `undefined`，组件应按能力隐藏
 * 尚未判定的入口；解析完成后自动重渲染。
 */
export function useFnosEnvironment(): FnosEnvironment | undefined {
  return useSyncExternalStore(subscribeFnosEnvironment, getFnosEnvironment, getFnosEnvironment)
}
