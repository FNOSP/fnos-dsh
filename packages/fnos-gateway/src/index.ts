export { createGateway } from './server/gateway-server.js'
export type { GatewayOptions, GatewayServer } from './types/gateway.js'
export { PathAllowlistStore, normalizeProxyPaths, PATH_ALLOWLIST_EVENTS_PATH } from './server/path-allowlist.js'
export { WebProcessController, WEB_CONTROL_RESTART_PATH, WEB_CONTROL_START_PATH, WEB_CONTROL_STATUS_PATH, WEB_CONTROL_CONFIG_PATH, WEB_CONTROL_CONFIG_ASYNC_PATH, WEB_CONTROL_CONFIG_OPERATION_PATH } from './server/web-process.js'
export { browserSessionCookieName, type UpstreamTarget } from './server/upstream-session.js'
export * from './config/dsh-web-config.ts'
export * from './config/dsh-web-files.ts'
export type { WebProcessOptions, WebProcessSnapshot } from './server/web-process.js'
export { buildDshWebArgs, type DshWebArgsOptions } from './config/dsh-web-args.ts'
export {
  DSH_WEB_TLS_DIRECTORY,
  DSH_WEB_TLS_CERT_FILENAME,
  DSH_WEB_TLS_KEY_FILENAME,
  DSH_WEB_TLS_MAX_BYTES,
  dshWebTlsPaths,
  validateTlsMaterial,
  readTlsMaterial,
  hasTlsMaterial,
  writeTlsMaterial,
  removeTlsMaterial,
  type DshWebTlsPaths,
  type DshWebTlsValidation,
  type DshWebTlsMaterial,
} from './config/dsh-web-tls.ts'
export { createGatewayWebConfigControl, readWebConfigSnapshot, upstreamFromResolved, tlsStatusOf, DshWebConfigError as GatewayDshWebConfigError, WEB_CONTROL_CONFIG_PATH as GATEWAY_WEB_CONFIG_PATH } from './server/web-config-control.ts'
