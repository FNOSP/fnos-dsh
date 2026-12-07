---
id: FNOS-065
title: FNOS-065 测试用例
description: OpenCode / ZCode 插件同源信任判定修复的包级与真实 fnOS 远程域名测试用例。
requirement: /requirements/FNOS-065-plugin-route-origin-trust
plan: /plans/PLAN-FNOS-065-plugin-route-origin-trust
status: 部分通过
lastVerified: 2026-12-04
verifiedAt: 2026-12-04
---

# FNOS-065 测试用例

> 关联计划：[PLAN-FNOS-065 插件路由同源判定误拒修复](/plans/PLAN-FNOS-065-plugin-route-origin-trust)

## 测试范围与需求分析

被测对象是插件的 `trustedRequest`（同源信任边界）。要同时守住两个方向：远程域名下的同源写请求必须放行（否则退出登录不可用），跨站请求必须拒绝（否则写接口对任意站点敞开）。只测一侧会把修复做偏。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| [FNOS-065-01](/requirements/FNOS-065-plugin-route-origin-trust#fnos-065-01) | 网关改写后同源放行（含转发头） | 按转发头比较导致恒等失败 |
| [FNOS-065-02](/requirements/FNOS-065-plugin-route-origin-trust#fnos-065-02) | 外部 Origin、cross-site 拒绝 | 为放行而放弃校验 |
| [FNOS-065-03](/requirements/FNOS-065-plugin-route-origin-trust#fnos-065-03) | 转发头不能洗白外部 Origin | 中间人自授权 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| FNOS-065-01 ~ 03 | 包级（Node / vitest） | `trustedRequest` 直接驱动请求桩（三个插件） |
| FNOS-065-01、03 | 类型 / 静态 / 构建 | `tsc --noEmit`、`eslint`、`tsdown` |
| FNOS-065-01 | **真实 fnOS 远程域名** | 远程域名打开 DSH Web → OpenCode 详情页 → 点「退出登录」 |

## 测试用例

### FNOS-065-01 远程域名下写操作可用

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-065-01 | FNOS-065-01 | 网关改写后的同源请求放行 | AC-01 | 请求桩 | host/origin 均为回环权威 + `same-origin` | true | P0 |
| TC-065-02 | FNOS-065-01 | 带 `x-forwarded-*` 的同源请求放行 | AC-01 | 请求桩 | 追加 `x-forwarded-host: nas-*.fnos.net`、`x-forwarded-proto: https` | true | P0 |
| TC-065-03 | FNOS-065-01 | 转发头为逗号列表时仍放行 | AC-01 | 请求桩 | 多级反代形态的转发头 | true | P1 |
| TC-065-04 | FNOS-065-01 | https 公网域名直连放行 | AC-01 | 请求桩 | host 未被改写、origin 为 https 同名权威 | true | P1 |
| TC-065-05 | FNOS-065-01 | 远程域名下退出登录生效 | AC-04 | 真实 fnOS、远程域名 | 打开详情页点「退出登录」 | 状态变为未登录，不再显示 403 提示 | P0 |

### FNOS-065-02 跨站仍被拒绝

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-065-06 | FNOS-065-02 | 外部 Origin 拒绝 | AC-02 | 请求桩 | origin 为 `https://evil.example` | false | P0 |
| TC-065-07 | FNOS-065-02 | cross-site 优先拒绝 | AC-03 | 请求桩 | `sec-fetch-site: cross-site` 且 origin 看似同源 | false | P0 |
| TC-065-08 | FNOS-065-02 | 非回环且无 Origin 拒绝 | AC-02 | 请求桩 | 远端地址 + 无 Origin | false | P0 |
| TC-065-09 | FNOS-065-02 | 回环且无 Origin 放行 | AC-02 | 请求桩 | 本地直连 | true | P1 |

### FNOS-065-03 转发头不能洗白

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-065-10 | FNOS-065-03 | 转发头伪造同源仍拒绝 | AC-02 | 请求桩 | 外部 Origin + 转发头指向回环权威 | false | P0 |
| TC-065-11 | FNOS-065-03 | ZCode 转发头场景回归 | AC-02 | 请求桩 | ZCode 同形用例 | 与 OpenCode 一致 | P0 |
| TC-065-12 | FNOS-065-03 | Codex Auth 同形回归 | AC-02 | 请求桩 | 网关改写放行 + 转发头洗白拒绝 | 与 OpenCode 一致 | P0 |
| TC-065-13 | FNOS-065-01 | 本地实例的网关形态写请求 | AC-01 | 仓库 web profile | 带 `x-forwarded-*` 调 `POST /auth/logout` | 200，不再 403 | P0 |

## 执行结果

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| TC-065-01 ~ TC-065-04、TC-065-06 ~ TC-065-12 | 通过 | OpenCode `tests/host/trusted-request.spec.ts` 9 条；ZCode `tests/host/routes.spec.ts` 7 条；Codex Auth `tests/host/trusted-request.spec.ts` 6 条 |
| 全量回归 | 通过 | OpenCode 21 文件 / 384 条；ZCode 16 文件 / 171 条；Codex Auth 22 文件 / 139 条 |
| 静态与构建 | 通过 | `tsc --noEmit` 三插件通过；`eslint` 六个改动文件 0 问题；`tsdown` 重建通过 |
| TC-065-13（本地网关形态） | 通过 | 仓库 web profile 8071：带转发头的 `POST /auth/logout` 200；外部 Origin 与 cross-site 均 403 |
| TC-065-05（真实 fnOS 远程域名） | 未执行 | 需部署到真实 fnOS 后以远程域名验证 |

## 问题记录

| 编号 | 现象 | 定位 | 处置 |
| --- | --- | --- | --- |
| BUG-01 | ZCode 用例 `经网关代理时按 x-forwarded-* 判定同源` 把错误行为固化为期望 | 修复前的 `tests/host/routes.spec.ts` | 改为按改写后 host 判定，并补转发头洗白用例 |

## 最终结论

包级与本地实例通过：三个插件（OpenCode / ZCode / Codex Auth）的同源判定已改为只按网关改写后的 `host` 比较权威，同源放行与跨站拒绝两侧都有用例覆盖，ZCode 固化的错误期望已改正；仓库 web profile 上以网关形态请求头调用退出登录返回 200。真实 fnOS 远程域名的退出登录验证待执行，结论记为**部分通过**。
