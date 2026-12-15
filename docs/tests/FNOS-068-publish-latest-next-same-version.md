---
id: FNOS-068
title: FNOS-068 插件发布 latest 与 next 同指最新版本测试用例
description: 验证发布后 latest 与 next 统一指向本次版本、发布链路仅使用 pnpm CLI、dist-tag 同步失败不中断整批发布，以及文档与全仓检查通过。
requirement: /requirements/FNOS-068-publish-latest-next-same-version
plan: /plans/PLAN-FNOS-068-publish-latest-next-same-version
status: 通过
owner: tnnevol
targetVersion: 10.0.1
lastVerified: 2026-12-15
verifiedAt: 2026-12-15
---

# FNOS-068 插件发布 latest 与 next 同指最新版本测试用例

> 关联需求：[FNOS-068 插件发布 latest 与 next 同指最新版本](/requirements/FNOS-068-publish-latest-next-same-version)；关联计划：[PLAN-FNOS-068](/plans/PLAN-FNOS-068-publish-latest-next-same-version)。

## 测试范围与需求分析

被测对象是 `fnos-dsh-cli publish` 的标签维护与鉴权自检。关键风险：标签写入只完成一半（只更新 next 或只更新 latest）、误用 npm CLI 导致与 pnpm 凭据分裂、标签同步异常拖垮整批发布。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| [FNOS-068-01](/requirements/FNOS-068-publish-latest-next-same-version) | latest 与 next 同时指向本次版本 | 只移动其中一个标签 |
| FNOS-068-02 | 全链路 pnpm CLI | 残留 npm publish/dist-tag/whoami |
| FNOS-068-03 | 同步失败不中断整批发布 | 单包异常导致后续插件未发布 |
| FNOS-068-04 | 文档与命令说明同步 | 文档仍写旧代际规则 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| FNOS-068-01/02/03 | 包级（Node / vitest） | `tooling/fnos-dsh-cli` 单测 |
| FNOS-068-01 | npm registry | 发布后 `pnpm dist-tag ls` 核对（已完成） |
| FNOS-068-04 | 文档站构建环境 | `pnpm run check -- --all` |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-068-01 | FNOS-068-01 | 同步模块依次写入 latest 与 next | AC-01 | 发布成功 | 调用 `syncReleaseTags('@tnnevol/dsh-fnos','10.0.1')` | 两次 `pnpm dist-tag add`，tags 为 latest、next，版本与官方 registry 参数正确 | P0 |
| TC-068-02 | FNOS-068-02 | 同步模块不使用 npm CLI | AC-02 | 无 | 断言 runCommand 第一个参数 | 全部为 `pnpm` | P0 |
| TC-068-03 | FNOS-068-02 | 鉴权自检只调用 pnpm whoami | AC-02 | 桩 pnpm 已登录 | `checkPublishAuth()` | ok=true，命令仅 `pnpm whoami --registry ...` | P0 |
| TC-068-04 | FNOS-068-02 | pnpm 未登录但有 npm 登录时仍判未登录 | AC-02 | 桩 npm 已登录、pnpm 失败 | `checkPublishAuth()` | ok=false，提示 pnpm 登录 | P0 |
| TC-068-05 | FNOS-068-03 | dist-tag 同步失败不中断整批发布 | AC-03 | 两个待发布插件，首个同步抛 E401 | `runPublish([])` | 两插件均发布、第二插件同步仍执行、警告含 pnpm 补救命令 | P0 |
| TC-068-06 | FNOS-068-03 | pnpm 未登录时一个包都不发 | AC-02 | 鉴权失败 | `runPublish([])` | 抛错且未执行 pack/publish | P0 |
| TC-068-07 | FNOS-068-03 | 发布本身失败仍抛出 | AC-03 | `pnpm publish` 失败 | `runPublish([])` | 抛出原错误 | P1 |
| TC-068-08 | FNOS-068-04 | 全仓 typecheck / 测试 / check --all | AC-04 | 工作区完成实现 | 运行命令 | 全部通过 | P1 |

## 执行结果

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| TC-068-01 ~ TC-068-07 | 通过 | `tooling/fnos-dsh-cli` vitest 17 文件 / 169 条通过（含 `publish-tags.spec.ts`、`publish.spec.ts`、`npm-auth.spec.ts`） |
| TC-068-08 | 通过 | 全仓 `pnpm run typecheck` 12/12、`pnpm run test` 25/25 任务（12 包 2612 条）、`pnpm run check -- --all` 退出码 0（SDD 67/67/56、i18n 9×46） |
| 真实发布核对 | 通过 | `pnpm run publish -- --all` 发布七个插件 10.0.1；`pnpm view <包> dist-tags --json` 七个均返回 `{"latest":"10.0.1","next":"10.0.1"}`；`pnpm view <包>@10.0.1 engines.dsh` 均为 `0.3.0-rc.2` |

## 问题记录

无。

## 最终结论

实现与真实发布均通过：`pnpm run publish -- --all` 发布七个插件 10.0.1 后，`latest` 与 `next` 统一指向 10.0.1；发布链路（pack/publish/whoami/dist-tag）全部使用 pnpm CLI；标签同步失败降级为警告不中断整批发布。结论**通过**。

## 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-15 | 验收通过 | 提出人验收通过，测试结论状态由待验收改为通过；状态值对齐测试用例规范（通过）。 |
