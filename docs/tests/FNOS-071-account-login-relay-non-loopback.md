---
id: FNOS-071
title: FNOS-071 修改监听地址/端口后官方账号登录回调仍可用测试用例
description: 验证非回环监听与 TLS 下官方账号回调中继（实际监听地址、回环 Host 权威、实时端口）与会话日志内部取数；包级测试与真机验证。
requirement: /requirements/FNOS-071-account-login-relay-non-loopback
plan: /plans/PLAN-FNOS-071-account-login-relay-non-loopback
status: 通过
owner: tnnevol
targetVersion: 10.1.6
lastVerified: 2026-12-17
verifiedAt: 2026-12-17
---

# FNOS-071 修改监听地址/端口后官方账号登录回调仍可用测试用例

> 关联需求：[FNOS-071](/requirements/FNOS-071-account-login-relay-non-loopback)；关联计划：[PLAN-FNOS-071](/plans/PLAN-FNOS-071-account-login-relay-non-loopback)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-071-01 | 中继连接实际监听 host/port，Host 为回调 origin 权威，TLS 走 HTTPS 自签；官方回调监听器按 Host 认领 | 仍连 127.0.0.1 导致 ECONNREFUSED；TLS 明文/证书校验失败 |
| FNOS-071-02 | 回调地址与中继端口实时读取 `webServer.port`；已有尝试复用时不被第二次调用的来源覆盖权威 | 端口在插件加载时冻结；SSH 本地端口场景 Host 不匹配 |
| FNOS-071-03 | 会话日志导出的内部取数在非回环监听与 TLS 下可用 | `fetch` 不支持自签；连错地址 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- |
| TC-071-01 | 01 | 目标解析：内网 IP + HTTP | 纯函数 | `accountCallbackRelayTarget({host:'192.168.124.181',port:33771,protocol:'http:'})` | `{host:'192.168.124.181',port:33771,secure:false,hostHeader:'127.0.0.1:33771'}` | P0 |
| TC-071-02 | 01 | 目标解析：TLS、IPv6、通配、端口未就绪 | 纯函数 | 各种 listener 输入 | TLS secure=true；IPv6 去括号；`0.0.0.0`→`127.0.0.1`、`::`→`::1`；port 缺失/0 返回 undefined | P0 |
| TC-071-03 | 01 | 实际投递 302 回调并带 Host 回环权威 | 本地 HTTP 服务 | `deliverAccountCallback({host:'127.0.0.1',port:ephemeral,protocol:'http:'},'the-code','the-state')` | 请求 `/oauth/callback?code=the-code&state=the-state`，Host=`127.0.0.1:{port}`，返回 302 | P0 |
| TC-071-04 | 01/02 | `patchCallbackOrigin` 透传 startSignIn 并记录实际 origin 与结果 | 桩服务 | 调两次 `startSignIn` | 原方法收到改写后的 origin；回调收到 used origin 与返回结果 | P0 |
| TC-071-05 | 01/02 | 调用方登记的 authority 覆盖 Host（SSH 本地端口） | 本地 HTTP 服务 | `deliverAccountCallback(...,'127.0.0.1:49000')` 与非法带空白/斜杠的值 | 合法覆盖 Host；非法值回退 `127.0.0.1:{port}` | P0 |
| TC-071-06 | 03 | 非回环监听取数直连实际地址 | fetch 桩 | `fetchSessionLogZip(context('192.168.124.181',38903))` | URL 为 `http://192.168.124.181:38903/api/session.export`，Cookie 原样转发 | P0 |
| TC-071-07 | 03 | IPv6 方括号与 TLS 自签取数 | fetch 桩 / 本地自签 HTTPS 服务 | IPv6 监听；`protocol:'https:'` 且服务返回 zip/404 | IPv6 URL 带方括号；HTTPS 请求到达服务且携带 Host/Cookie，200 返回 zip、404 原样返回 | P0 |
| TC-071-08 | 01 | 真机：内网监听下中继到达官方 `/oauth/callback` 监听器 | 真实 NAS 10.1.6、Web 参数为内网地址 | 在应用 iframe 内 `POST /plugins/dsh-fnos/account/login-relay` 带无效 code/state | 不再 502 `callback-unreachable`；返回 `ok:false` 且 `upstreamStatus:400`（官方回调监听器按 Host/state 校验拒绝无效 state） | P0 |
| TC-071-09 | 02 | 真机：登录发起返回授权地址，回调端口等于当前 DSH 端口 | 真实 NAS 10.1.6 | 改端口保存后 `POST /plugins/dsh-fnos/account/login-start` 后读 `/account/login-state` | 返回 `phase:waiting-browser` 与真实 `authorizeUrl`；`redirect_uri` 为 `http://127.0.0.1:{当前监听端口}/oauth/callback`（或新端口保存后为更新后的端口） | P0 |
| TC-071-10 | 01 | 真机：TLS 模式下中继可达（可选） | 真实 NAS 10.1.6 | 启用 TLS（自签夹具）保存，再调中继无效 code/state | 返回官方监听器的 400 而非 502；验收后恢复原配置 | P1 |
| TC-071-11 | 01–03 | 真实账号完整登录闭环 | 真实用户账号 | 用户完成平台授权并粘贴 127 回调地址 | 宿主变为已登录（自动化只验到中继到达；需用户确认） | P1 |
| TC-071-12 | 01 | 取消登录清理残留尝试，再次登录生成新 attempt | 真实 NAS 10.1.6 / 单测 | `login-cancel` 后读 `login-state`，再 `login-start` | 取消后 `phase = cancelled`；再次登录为新 `attemptId`（不再复用旧授权链接） | P0 |

## 执行结果

### 包级（2026-12-17，最终代码 10.1.6）

- `plugins/dsh-fnos-plugin`：`pnpm --filter @tnnevol/dsh-fnos typecheck` 通过；`eslint`（改动文件）通过；全量 `test` **64 文件 / 1007 条通过**。相关：`tests/client/account-login.spec.ts` 40 条（含 TC-071-01..05、12 的取消与元数据用例）、`tests/host/session-log-export-source.spec.ts` 8 条（含 TC-071-06/07）；新增 HTTPS 自签投递与取消尝试单测。`build` 通过。
- 全仓 `pnpm run check -- --all`：**27 任务全部成功、退出码 0**（SDD 70 需求 / 70 计划 / 59 测试文档；i18n 9 语言 × 22 键；VitePress 构建通过）。

### 真机（2026-12-17，10.1.3 → 10.1.4 → 10.1.5 → 10.1.6）

- 应用中心「手动安装 → 从电脑上传」依次升级，只读 `fnos-cli app status` 确认最终 `status = running`、`version = 10.1.6`。
- 结果：TC-071-08/09/10/12 **通过**（内网监听 192.168.0.19:33771、改端口 38907、启用 TLS 自签三种状态下，`login-start` 返回平台 `authorizeUrl` 并进入 `waiting-browser`；`login-relay` 带无效 `code/state` 返回 `200 {"ok":false,"upstreamStatus":400}`，证明到达并按官方 Host/state 校验；取消后 `cancelled`，再次登录生成新 attempt）。TC-071-11 完整真实账号登录闭环**待用户确认**（自动化只验到中继到达官方监听器）。
- 10.1.4 首次装机发现 BUG-071-02；10.1.5 装机发现 BUG-071-03；10.1.6 复测均修复。验收后已恢复原配置（host 192.168.0.19、port 33771、publicUrl、trustedHosts 保持，tls:false），托管证书目录已移除，所有测试登录尝试已取消。
- 完整步骤与原始读数见[验收记录](/validation/FNOS-071-nas-release-10.1.6-2026-12-17)。

## Bug 记录

- **BUG-071-01（已修复）**：FNOS-070 后 DSH Web 默认监听内网 IP（或 TLS），账号回调中继仍 `fetch(http://127.0.0.1:{port})`，真机 10.1.3 调中继返回 502 `callback-unreachable: fetch failed`；会话日志导出内部取数在 TLS 下也会失败。已按计划修复，单测覆盖。
- **BUG-071-02（已修复，10.1.5）**：FNOS-053 遗留的宿主直调路由 `POST /plugins/dsh-fnos/account/login-start` 把字符串 `'web'` 当作官方 `startSignIn` 的 `client: AccountClientMetadata` 传入，官方 `platformWireLocale(client.locale)` 抛 `Cannot read properties of undefined (reading 'toLowerCase')`，路由 500。真机 10.1.4 验证时发现；改为传 `{ version: getDshRuntimeVersion(), locale, timezoneOffsetSeconds }`（与官方 Web 客户端 `accountClientMetadata` 同构），补静态断言。该路由不在插件正常界面流程中（正常流程由官方弹框的「登录」按钮调用官方 Remote），但属于 FNOS-071 声称可用的宿主 API，一并修复并纳入 10.1.5。

- **BUG-071-03（已修复，10.1.6）**：插件 `POST /plugins/dsh-fnos/account/login-cancel` 调用 `service.cancel?.()`，但官方账号服务只暴露 `cancelSignIn(attemptId)`，没有无参 `cancel`；可选链让调用静默成功、返回 `{ok:true}` 却什么都不取消。真机 10.1.5 验证：关闭登录对话框后 `login-state` 仍是同一 `attemptId` 的 `waiting-browser`，再次点登录会复用残留的旧授权链接。改为 `cancelCurrentAccountAttempt`：先 `getState()` 取当前 attempt id 再 `cancelSignIn(id)`，成功后清空登记的 callbackOrigin 权威；补单测（含仅有无参 cancel 的旧替身兼容）。

## 最终结论

**通过（残留：真实账号完整授权闭环待用户确认；会话日志导出到 NAS 仅包级验证）**。包级 64 文件 / 1007 条、typecheck、eslint、build 与全仓 `check --all` 全部通过；真实 NAS 10.1.6 上非回环监听、改端口、TLS 三种状态均验证登录发起、回调中继到达官方监听器与取消清理残留尝试，证据见[验收记录](/validation/FNOS-071-nas-release-10.1.6-2026-12-17)。
