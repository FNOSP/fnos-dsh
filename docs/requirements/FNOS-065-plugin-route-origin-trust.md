---
id: FNOS-065
title: FNOS-065 插件路由同源判定误拒修复
description: 修复经 fnOS 远程域名访问时 OpenCode / ZCode / Codex Auth 插件写路由（退出登录、登录、目录刷新）返回 403 remote-web-origin-not-trusted 的问题：信任判定把外部可注入的 x-forwarded-* 头当作权威来源，与网关改写后的 origin 必然比对失败；改为只按网关改写后的 host 比较权威，并且不放松跨站拒绝。
status: in-progress
owner: tnnevol
targetVersion: 8.3.36
lastVerified: 2026-12-07
---

# FNOS-065 插件路由同源判定误拒修复

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-065 |
| 提出日期 | 2026-12-04 |
| 需求状态 | 待验收（包级 384 / 171 / 139 条通过、typecheck 与 lint 通过、`lib/` 已重建；本地实例以网关形态调用 `POST /auth/logout` 返回 200；随 8.3.36 发布；真实 fnOS 远程域名待验证） |
| 关联计划 | [PLAN-FNOS-065 插件路由同源判定误拒修复](/plans/PLAN-FNOS-065-plugin-route-origin-trust) |
| 关联需求 | [FNOS-017](/requirements/FNOS-017-fnos-route-403)（同形缺陷，已修 `@tnnevol/dsh-fnos`） |
| 影响插件 | `@tnnevol/dsh-opencode`、`@tnnevol/dsh-zcode`、`@tnnevol/dsh-codex-auth` |
| 适用范围 | 三个账号插件的同源 HTTP 路由信任边界 |

## 问题

经 fnOS 远程域名（如 `https://newblue.5ddd.com`）访问 DSH Web 时，OpenCode 详情页的**「退出登录」按钮点了没有反应**，页面上常驻红字「当前浏览器来源未被 DSH Web 服务信任」。同一页面上的只读内容（账号状态、模型目录）看起来正常，因此容易被误判成界面问题。ZCode 与 Codex Auth 插件使用同一份判定代码，存在同样问题。

## 根因

`trustedRequest` 的 Origin 比较两边取自**不同来源**：

- 左侧 `requestOrigin()` 优先读 `x-forwarded-host` / `x-forwarded-proto`；
- 右侧 `origin` 头已被 fnOS 网关**改写**成回环权威（`http://127.0.0.1:<port>`）。

`x-forwarded-host` 由平台反代注入，仍指向公网域名。两者一个来自请求头、一个来自网关改写，在任何远程访问下都不相等，于是每个带 Origin 的写请求都被判为不可信并返回 403 `remote-web-origin-not-trusted`。只读内容之所以看起来正常，是因为 `deb`/GET 路径在部分场景走无 Origin 的本机分支，问题被掩盖。

这与 [FNOS-017](/requirements/FNOS-017-fnos-route-403) 记录的缺陷同形——当时只修了 `@tnnevol/dsh-fnos`，OpenCode、ZCode 与 Codex Auth 插件沿用了同样的错误写法。此外 ZCode 的用例把错误行为固化成了期望（`经网关代理时按 x-forwarded-* 判定同源`），所以缺陷一直没被发现。

安全边界也要一并守住：**不能**为了放行而改成「有 Origin 就放行」，否则等于对任意站点敞开写接口。

## 功能列表

| 编号 | 优先级 | 功能 | 用户可观察结果 | 状态 |
| --- | --- | --- | --- | --- |
| FNOS-065-01 | P0 | 远程域名下写操作可用 | 远程域名访问时三个插件的「退出登录」「登录」「刷新目录」正常生效 | 包级与本地网关形态通过，真实远程域名待验证 |
| FNOS-065-02 | P0 | 跨站仍被拒绝 | 外部站点发起的同源声明请求仍返回 403 | 包级通过 |
| FNOS-065-03 | P0 | 转发头不参与判定 | 自行添加 `x-forwarded-*` 不能把外部 Origin 洗成同源 | 包级通过 |

## 行为约束

- 权威只取网关改写后的 `host`；`x-forwarded-host` / `x-forwarded-proto` **不参与**同源判定。
- 只比较权威（host 与端口），不比较 scheme：网关到 DSH 是明文回环，浏览器看到的是 https。
- `Sec-Fetch-Site: cross-site` 仍然最先拒绝，优先级高于 Origin 比较。
- 无 Origin 时维持原语义：仅有回环对端放行。
- ZCode 授权回调仍用 `requestOrigin()` 构造回调地址（该用途与同源判定无关），不回退。

## 不在本次范围内

- `@tnnevol/dsh-midscene` 的同源判定；它只读 `host`，已确认无此缺陷，不在本次范围。
- 网关侧的头部改写策略。

## 验收条件与完成状态

| 编号 | 验收条件 | 判定方式 | 状态 |
| --- | --- | --- | --- |
| AC-01 | 网关改写后同源请求放行（含带 `x-forwarded-*` 的情形） | 包级用例 | 通过 |
| AC-02 | 外部 Origin 被拒绝；转发头不能洗白 | 包级用例 | 通过 |
| AC-03 | `cross-site` 优先拒绝 | 包级用例 | 通过 |
| AC-04 | 远程域名下退出登录生效 | 真实 fnOS 远程域名 | 待验证 |
| AC-05 | 两插件全量用例、typecheck、lint、构建通过 | 命令 | 通过 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-04 | 建立需求：同源判定改为只按网关改写后的 host 比较权威；补回归用例并把 ZCode 固化的错误期望改正 |
| 2026-12-07 | 复核发现 Codex Auth 同形，纳入范围并补用例 |
