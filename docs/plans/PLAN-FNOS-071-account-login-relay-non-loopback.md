---
id: PLAN-FNOS-071
title: PLAN-FNOS-071 修改监听地址/端口后官方账号登录回调仍可用
description: 修复账号回调服务端中继在非回环监听/TLS 下连接 127.0.0.1 失败的问题，并同步修复会话日志导出的内部取数协议与地址处理。
status: in-review
owner: tnnevol
planDate: 2026-12-17
targetVersion: 10.1.6
lastVerified: 2026-12-17
---

# PLAN-FNOS-071 修改监听地址/端口后官方账号登录回调仍可用

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-071 |
| 计划日期 | 2026-12-17 |
| 对应需求 | [FNOS-071](/requirements/FNOS-071-account-login-relay-non-loopback) |
| 计划状态 | 已完成（包级与真实 NAS 10.1.6 验证；完整账号授权闭环待用户确认） |

## 技术分析

- **回调中继**：`plugins/dsh-fnos-plugin/src/host/account-login-relay.ts` 原先硬编码 `fetch(http://127.0.0.1:{port}/oauth/callback?...)`。改为：
  - `accountCallbackRelayTarget(listener)` 从 `webServer.host/port/protocol` 计算连接目标：通配地址回落回环、IPv6 去掉方括号作为 `host`、`Host` 仍为 `127.0.0.1:{port}`；端口尚未就绪返回 `undefined`。
  - `deliverAccountCallback(listener, code, state, callbackAuthority?)` 用 `node:http`/`node:https` 请求，`Host` 取本次登录尝试实际登记的 callbackOrigin 权威（如用户通过 SSH 本地端口发起时为 `127.0.0.1:<本地端口>`），否则用 `127.0.0.1:{port}`；TLS 时 `rejectUnauthorized:false`（自签）；仍不跟随重定向、仅看状态码。
  - `patchCallbackOrigin` 的 `onUsed` 回调在 `startSignIn` 返回后记录本次实际使用的 origin 与返回的 attempt id；若官方复用了已有进行中尝试（同一 attempt id 且已有记录）则不覆盖。`loopbackOrigin()` 每次实时读 `webServer.port`，不在插件加载时冻结端口。
  - `cancelCurrentAccountAttempt(account)` 读取 `getState().attempt.id` 后调用官方 `cancelSignIn(id)`；旧实现调用的 `service.cancel?.()` 在官方服务上不存在，可选链让取消静默成功、残留 `waiting-browser` 尝试（真机 10.1.5 发现，见 BUG-071-03）。
  - `POST /plugins/dsh-fnos/account/login-start` 传入官方 `AccountClientMetadata` 对象（`version: getDshRuntimeVersion()`、`locale`、`timezoneOffsetSeconds`），不再传来源字符串（BUG-071-02）。
- **会话日志导出**：`fetchSessionLogZip` 读取 `webServer.host/port/protocol`：监听内网 IP 时直接连接该地址（回环监听取回环，通配地址回落回环），TLS 时用 `node:https` + `rejectUnauthorized:false`，并携带当前浏览器 Cookie 与 Host 权威；维持原有 abort 信号与状态码语义。

## 影响范围

| 文件 | 变更 |
| --- | --- |
| `plugins/dsh-fnos-plugin/src/host/account-login-relay.ts` | 中继目标解析（实际监听地址/协议）、`deliverAccountCallback`、`patchCallbackOrigin` 记录实际 origin、动态回环端口 |
| `plugins/dsh-fnos-plugin/src/host/authorized-directories.ts` | `fetchSessionLogZip` 适配非回环监听与 TLS、IPv6/通配地址 |
| `plugins/dsh-fnos-plugin/tests/client/account-login.spec.ts` | 更新静态断言，新增目标解析、实际投递、TLS、SSH 权威与 override 非法值测试 |
| `plugins/dsh-fnos-plugin/tests/host/session-log-export-source.spec.ts` | 新增非回环、IPv6、自签 HTTPS 会话日志取数测试 |
| 文档、索引、manifest、i18n | FNOS-071 需求/计划/测试、用户文档、10.1.6 版本与更新说明 |

## 任务分解

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| T01 | 账号回调中继适配实际监听地址/协议/TLS 与 attempt 权威记录 | 已完成 |
| T02 | 会话日志导出内部取数适配非回环与 TLS | 已完成 |
| T03 | 单测、类型检查、Lint、全仓检查 | 已完成（类型/Lint/单测见测试文档） |
| T04 | 版本 10.1.6、FPK 构建、真实 NAS 升级与登录路由/中继验证、文档回填 | 已完成（10.1.4 → 10.1.5 → 10.1.6 逐次通过应用中心手动安装升级；真机结果见验收记录） |

## 验证

- `plugins/dsh-fnos-plugin` 全量 vitest（64 文件 / 1007 条）、typecheck、eslint、build 通过；全仓 `pnpm run check -- --all` 27/27 任务通过。
- 真机 10.1.3 → 10.1.6 后（10.1.4、10.1.5、10.1.6 均经应用中心手动安装从电脑上传升级）：在 Web 参数为内网监听地址时：
  - `POST /plugins/dsh-fnos/account/login-start` 返回真实 `authorizeUrl`，回调地址为新的 `127.0.0.1:{DSH 端口}`；
  - 以无效 `code/state` 调 `POST /plugins/dsh-fnos/account/login-relay`，不再返回 502 `callback-unreachable`，而是到达官方 `/oauth/callback` 监听器并返回其 400 状态（`upstreamStatus:400`、`ok:false`），证明中继在实际内网监听地址下可投递；
  - TLS 模式下同样可投递（真机 10.1.6 启用 TLS 后中继返回 `upstreamStatus:400`，随后恢复 `tls:false`）；
  - 真机实测：10.1.4/10.1.5 暴露的 BUG-071-02（login-start 500）与 BUG-071-03（取消未清残留尝试）已修复并在 10.1.6 复测；
  - 会话日志导出到 NAS 仅包级验证（真实自签 HTTPS 服务），真机界面未验证；完整账号授权闭环待用户确认。

## 回滚

- 可整体回退到 `v10.1.3` 提交；FNOS-071 只改插件宿主侧两个文件与测试、文档、版本，不影响网关与配置格式。

## 风险

- 真实账号 OAuth 授权闭环需要用户在浏览器完成平台登录；自动化可验证到登录发起成功、authorizeUrl 生成与中继到达官方回调监听器并正确响应状态，最终换取凭据由用户在真实账号下确认。
- `rejectUnauthorized:false` 仅用于连接用户自己配置的托管自签证书/回环地址，且只在 NAS 进程内部这一跳；浏览器入口的信任仍由用户证书与 fnOS 网关决定。
