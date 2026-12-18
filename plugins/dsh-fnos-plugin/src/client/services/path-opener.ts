/** Route DSH's existing path-open action through the fnOS gateway host bridge. */

import { classifyFnosEnvironment, hasFnosHostBridge, isFnosGatewayEnvironment } from './environment.ts'

export interface PathOpenerWorkspaces {
  openPath(path: string): Promise<void>
}

export interface PathOpenerSdk {
  readonly isWeb: boolean
  readonly isStandaloneWeb: boolean
  ready(): Promise<unknown>
  openFile(path: string): Promise<unknown>
}

export type PathOpenerMessageKey = 'pathOpenUnavailable'

export interface PathOpenerOptions {
  createSdk: () => PathOpenerSdk
  message?: (key: PathOpenerMessageKey) => string
}

/** The alpha.4 remote face used by DSH's chat and tool views to open paths. */
export interface PathOpenerRemote {
  open(request: { path: string }, signal?: AbortSignal): Promise<unknown>
}

const defaultMessages: Record<PathOpenerMessageKey, string> = {
  pathOpenUnavailable: 'Unable to open this path through fnOS.',
}

/**
 * Decorate the public DSH workspaces service and return a lifecycle disposer.
 * 只有非网关环境（本地开发/直连 DSH Web）才保留 DSH 原生 opener；网关环境内
 * 无论 NAS iframe、NAS App 还是 NAS Web 独立页，都不回落到 xdg-open——NAS
 * 容器里没有它。
 */
export function installFnosPathOpener(
  workspaces: PathOpenerWorkspaces,
  options: PathOpenerOptions,
): () => void {
  const originalOpenPath = workspaces.openPath
  const createSdk = options.createSdk
  const message = (key: PathOpenerMessageKey): string => options.message?.(key) ?? defaultMessages[key]
  let sdkPromise: Promise<PathOpenerSdk> | undefined

  const getSdk = (): Promise<PathOpenerSdk> => sdkPromise ??= (async () => {
    const sdk = createSdk()
    await sdk.ready()
    return sdk
  })()

  const wrappedOpenPath = async (path: string): Promise<void> => {
    // 非网关环境（本地开发/直连 DSH Web）：不创建 fnOS SDK，直接保留原生行为。
    if (!isFnosGatewayEnvironment()) {
      await originalOpenPath.call(workspaces, path)
      return
    }

    let sdk: PathOpenerSdk
    try {
      sdk = await getSdk()
    } catch (error: unknown) {
      throw new Error(message('pathOpenUnavailable'), { cause: error })
    }

    try {
      /*
        Never fall back to DSH's native opener inside fnOS. That opener runs
        xdg-open in the NAS service container, where the command is absent.
        环境统一判定：SDK 就绪后按网关子环境判断宿主桥是否可用。
      */
      const environment = classifyFnosEnvironment({
        isWeb: sdk.isWeb,
        isStandaloneWeb: sdk.isStandaloneWeb,
      })
      if (!hasFnosHostBridge(environment)) throw new Error('Opening files requires the fnOS app')
      // The SDK is the authority for opening a path. Do not preflight against
      // the plugin's displayed authorization roots: the list is intended for
      // browsing and selecting paths, but it can lag behind fnOS ACL state or
      // use a different path representation. A preflight here caused valid
      // NAS paths to be rejected before fnOS could make the real decision.
      await sdk.openFile(path)
    } catch (error: unknown) {
      throw new Error(message('pathOpenUnavailable'), { cause: error })
    }
  }

  workspaces.openPath = wrappedOpenPath
  return () => {
    if (workspaces.openPath === wrappedOpenPath) workspaces.openPath = originalOpenPath
  }
}

/**
 * Route the alpha.4 session path remote through fnOS while preserving DSH's
 * result contract for the chat view. The old workspace service exposed
 * `openPath`; alpha.4 moved the operation to `remote.session`; 0.3 再迁到 `remote.desktopFiles.open`。
 */
export function installFnosRemotePathOpener(
  remote: PathOpenerRemote,
  options: PathOpenerOptions,
): () => void {
  const originalOpenWorkspacePath = remote.open
  const createSdk = options.createSdk
  let sdkPromise: Promise<PathOpenerSdk> | undefined

  const getSdk = (): Promise<PathOpenerSdk> => sdkPromise ??= (async () => {
    const sdk = createSdk()
    await sdk.ready()
    return sdk
  })()

  const wrappedOpenWorkspacePath = async (
    request: { path: string },
    signal?: AbortSignal,
  ): Promise<unknown> => {
    // 非网关环境（本地开发/直连 DSH Web）：保留 DSH 原生行为。
    if (!isFnosGatewayEnvironment()) return originalOpenWorkspacePath.call(remote, request, signal)

    let sdk: PathOpenerSdk
    try {
      sdk = await getSdk()
    } catch (error) {
      return { ok: false, error: { code: 'gateway/internal', message: String(error) } }
    }

    try {
      const environment = classifyFnosEnvironment({
        isWeb: sdk.isWeb,
        isStandaloneWeb: sdk.isStandaloneWeb,
      })
      if (!hasFnosHostBridge(environment)) {
        return {
          ok: false,
          error: { code: 'gateway/internal', message: 'Opening files requires the fnOS app; open this session inside fnOS.' },
        }
      }
      await sdk.openFile(request.path)
      return { ok: true, value: { opened: true } }
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'gateway/internal',
          message: error instanceof Error ? error.message : String(error),
        },
      }
    }
  }

  remote.open = wrappedOpenWorkspacePath
  return () => {
    if (remote.open === wrappedOpenWorkspacePath) remote.open = originalOpenWorkspacePath
  }
}
