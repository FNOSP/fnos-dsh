/**
 * fnOS 平台身份与内部信任通道。
 *
 * 实现位于共享包 `@tnnevol/dsh-plugin-kit`，网关与插件使用同一份协议常量与校验逻辑。
 */
export {
  GATEWAY_CONTROL_TOKEN_HEADER,
  GATEWAY_INTERNAL_TOKEN_ENV,
  GATEWAY_TRUST_HEADER,
  PLATFORM_ISADMIN_HEADER,
  PLATFORM_USERID_HEADER,
  PLATFORM_USERNAME_HEADER,
  headerMatchesToken,
  headerText,
  isPlatformAdministrator,
  readPlatformIdentity,
  type PlatformIdentity,
} from '@tnnevol/dsh-plugin-kit'
