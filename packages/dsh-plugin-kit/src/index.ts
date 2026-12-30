/** 共享的 DSH 插件 host 侧助手（本仓库内各插件单点复用）。 */
export {
  assessCredentialFile,
  assessCredentialMode,
  ownerUnreadableError,
  type CredentialFileFacts,
  type CredentialFileState,
} from './credential-permission.ts'
export { isTrustedPluginRequest } from './request-trust.ts'
export {
  GATEWAY_CONTROL_TOKEN_HEADER,
  GATEWAY_INTERNAL_TOKEN_ENV,
  GATEWAY_TRUST_HEADER,
  PLATFORM_ISADMIN_HEADER,
  PLATFORM_USERID_HEADER,
  PLATFORM_USERNAME_HEADER,
  gatewayInternalToken,
  headerMatchesToken,
  headerText,
  isPlatformAdministrator,
  readPlatformIdentity,
  type PlatformIdentity,
} from './platform-identity.ts'
export {
  managementAccess,
  managementDenial,
  pluginGatewayUserId,
  resolvePluginRequestAccess,
  type ManagementAccess,
  type ManagementAccessError,
  type PluginRequestAccess,
  type PluginRequestChannel,
} from './management-access.ts'
