---
id: FNOS-071
title: FNOS-071 修改监听地址/端口后官方账号登录回调仍可用
description: 修复 DSH Web 改为监听内网 IP（或启用 TLS）后，插件账号登录中继仍硬编码连接 127.0.0.1 导致回调投递失败的问题：中继改连 webServer 实际监听地址与协议，Host 头仍保持本次登录登记的 loopback 权威；会话日志导出到 NAS 的内部取数同步适配。登录交互（粘贴 127.0.0.1 回调地址）不变。
status: in-review
owner: tnnevol
targetVersion: 10.1.6
lastVerified: 2026-12-17
---

# FNOS-071 修改监听地址/端口后官方账号登录回调仍可用

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-071 |
| 提出日期 | 2026-12-17 |
| 需求状态 | 待验收（10.1.6 已部署真实 NAS：内网监听、改端口、TLS 下登录发起、回调到达官方监听器与取消尝试均验证；完整真实账号授权闭环待用户确认） |
| 关联计划 | [PLAN-FNOS-071 修改监听地址/端口后官方账号登录回调仍可用](/plans/PLAN-FNOS-071-account-login-relay-non-loopback) |
| 前序需求 | [FNOS-053](/requirements/FNOS-053-account-login-callback-relay)、[FNOS-070](/requirements/FNOS-070-dsh-web-settings-feedback) |
| 影响应用 | `fn-deepseek-harness`（FPK）、`@tnnevol/dsh-fnos` |
| 目标版本 | 10.1.6（patch） |

## 需求背景

FNOS-070 完成 Web 参数菜单后，用户可以把 DSH Web 的监听地址从回环改为内网 IP、更换端口或启用 TLS。此时官方账号登录的浏览器交互仍显示 `http://127.0.0.1:{新端口}/oauth/callback?...`（FNOS-053 的回调改道 + 粘贴中继），但用户反馈要求：**修改 host 和端口后，官方回调 127 地址在当前交互模式下仍能正常登录**。

## 根因

- 官方账号协议只接受 `http://127.0.0.1:{port}` 等回环回调（`loginOrigin`），插件 FNOS-053 的做法是把非回环 `window.location.origin` 改写为 `http://127.0.0.1:{webServer.port}`，由用户粘贴回调地址、插件在服务端向 `/oauth/callback` 投递 `code/state` 完成 PKCE 换码。
- FNOS-053 的服务端中继把目标写死为 `http://127.0.0.1:{webServer.port}/oauth/callback` 并直接 `fetch`。当 DSH Web 监听地址改为内网 IP（默认）或启用 TLS 后，127.0.0.1:{port} 没有监听（或协议不匹配），中继返回 502 `callback-unreachable`（真机 10.1.3 复现：`fetch failed`）。
- 同样的问题存在于「会话日志导出到 NAS」的上游取数：它虽读取 `webServer.host`，但把协议写死为 `http`，TLS 监听时失败；且未处理 IPv6 方括号与通配 `::`。

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-071-01 | P0 | 官方账号回调中继适配实际监听 | 修改监听地址/端口或启用 TLS 后，在现有 fnOS iframe 交互下仍可粘贴 127.0.0.1 回调地址并完成中继（中继连接实际监听地址与协议，Host 保持本次登录登记的 loopback 权威） | 已验证（10.1.6 真机：内网监听与 TLS 下中继均到达官方回调监听器） |
| FNOS-071-02 | P0 | 回调地址与端口实时 | 保存新的 DSH 监听端口后，下次发起登录生成的回调地址使用新端口；中继也使用新端口 | 已验证（10.1.6 真机：保存 38907 后新进程监听 38907，登录发起成功且中继可达；取消后再次登录生成新 attempt） |
| FNOS-071-03 | P1 | 会话日志导出内部取数适配 | 监听内网 IP 或启用 TLS 时，「导出 Session 日志到 NAS」仍可回源 DSH 取数（HTTPS 自签不做 CA 校验） | 包级已验证（真实自签 HTTPS 服务；真机界面未验证） |

## 行为约束

- **不改上游协议**：回调地址仍为 `http://127.0.0.1:{webServer.port}`（或 `localhost`/`[::1]` 原样），粘贴交互与文案不变。
- **连接地址只来自宿主 `webServer`**：中继连接 `webServer.host`（通配 `0.0.0.0` → `127.0.0.1`、`::` → `::1`、空 → `127.0.0.1`）与 `webServer.port`；`webServer.protocol === 'https:'` 时走 `node:https`（`rejectUnauthorized:false`，仅限本机/自身监听的自签材料）。
- **Host 头只来自本次登录尝试**：记录 `startSignIn` 实际采用的 callbackOrigin 权威；已有进行中尝试复用时不覆盖（避免第二次调用来自不同地址时记错 Host）。无记录时回退 `127.0.0.1:{port}`。仅接受无空白、无 `/ \ ? # @` 的权威文本。
- **请求目标固定**：仍只接受 `code`/`state` 两个具名参数，目标路径固定 `/oauth/callback`，不接受调用方给 URL（防 SSRF）。
- **取消登录按官方签名**：官方只提供 `cancelSignIn(attemptId)`；插件「取消」路由先读当前 attempt id 再按 id 取消，并在成功后清空本地记录的 callbackOrigin 权威；没有进行中尝试时视为已取消。
- **向后兼容**：回环监听时行为与原实现一致；账号路由同源校验不变。

## 不在范围内

- 把回调地址从 127.0.0.1 改成 NAS 地址或修改上游 `loginOrigin`/平台白名单。
- 自动完成第三方 CLI（Codex/Claude Code 等）的 localhost 回调。
