---
id: PLAN-FNOS-065
title: PLAN-FNOS-065 插件路由同源判定误拒修复
description: 把 OpenCode / ZCode 插件的同源信任判定改为只按网关改写后的 host 比较权威，补齐回归用例并修正 ZCode 固化的错误期望。
requirement: /requirements/FNOS-065-plugin-route-origin-trust
status: in-progress
owner: tnnevol
targetVersion: 8.3.36
lastVerified: 2026-12-04
---

# PLAN-FNOS-065 插件路由同源判定误拒修复

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-065 |
| 关联需求 | [FNOS-065](/requirements/FNOS-065-plugin-route-origin-trust) |
| 目标版本 | 8.3.36 |
| 影响插件 | `@tnnevol/dsh-opencode`、`@tnnevol/dsh-zcode`、`@tnnevol/dsh-codex-auth` |

## 技术分析

`trustedRequest` 的左侧取值 `requestOrigin()` 优先读 `x-forwarded-host`，而右侧 `origin` 已被 fnOS 网关改写为回环权威，两者在远程访问下永不相等，写请求恒定 403。上游 DSH 的 `isTrustedApiRequest`（`@deepseek-ai/dsh-client-connection`）与已修复的 `@tnnevol/dsh-fnos` 都只用 `host` 做权威比较，因此这里对齐同一口径。

比较还需忽略 scheme：网关到 DSH 的最后一跳是明文回环，而浏览器 Origin 是 `https:`，两边 host 文本相同但协议不同。上游用「按 Origin 自身协议解析 Host 默认端口再比 host」处理这一点，这里沿用。

## 影响范围

| 文件 | 变更 |
| --- | --- |
| `plugins/dsh-opencode-plugin/src/host/routes.ts` | 删除 `x-forwarded-*` 参与判定；改为 `sameAuthority()` 只比 host |
| `plugins/dsh-zcode-plugin/src/host/routes.ts` | 同上；`requestOrigin()` 保留给授权回调构造地址 |
| `plugins/dsh-codex-auth-plugin/src/host/auth-routes.ts` | 同上 |
| `plugins/dsh-opencode-plugin/tests/host/trusted-request.spec.ts` | 新增：7 个基础场景 + https 直连 + 转发头洗白 |
| `plugins/dsh-zcode-plugin/tests/host/routes.spec.ts` | 改正「按 x-forwarded-* 判定」的错误期望，补洗白与直连场景 |
| `plugins/dsh-codex-auth-plugin/tests/host/trusted-request.spec.ts` | 补网关改写与转发头洗白用例 |

## 任务分解

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| T1 | OpenCode 插件改判定并加回归用例 | 完成 |
| T2 | ZCode 插件改判定并修正固化用例 | 完成 |
| T2-01 | Codex Auth 插件同形修复与用例 | 完成 |
| T3 | 包级验证（用例 / typecheck / lint / 构建） | 完成 |
| T4 | 真实 fnOS 远程域名验证退出登录 | 待执行 |

## 验证

- `vitest run`：OpenCode 21 文件 / 384 条通过；ZCode 16 文件 / 171 条通过；Codex Auth 22 文件 / 139 条通过。
- `tsc -p tsconfig.json --noEmit`：三个插件均通过。
- `eslint`（六个改动文件）：0 问题。
- `tsdown`：三插件 `lib/` 重建通过，产物中 `x-forwarded-host` 仅存在于注释。

## 回滚

两处改动均为单函数替换，回滚只需还原 `requestOrigin` 的转发头读取与 `sameAuthority` 调用点；无数据与配置变更。

## 风险

- 若未来网关改为**不再**改写 `host`（而是仅注入转发头），本判定会按公网域名直接比较，仍然成立；但若网关既不改写 `host` 又让浏览器看到不同权威，则需要重新对齐网关契约。
- 真机远程域名验证尚未执行，风险是网关在该部署下的头部改写细节与预期不同。
