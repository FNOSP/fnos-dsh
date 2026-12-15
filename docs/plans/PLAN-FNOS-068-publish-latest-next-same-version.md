---
id: PLAN-FNOS-068
title: PLAN-FNOS-068 插件发布 latest 与 next 同指最新版本
description: 改造 fnos-dsh-cli publish 链路：发布成功后用 pnpm dist-tag 把 latest 与 next 都指向本次版本，鉴权自检改为 pnpm whoami，删除代际 latest 维护逻辑并更新测试与文档。
status: completed
owner: tnnevol
planDate: 2026-12-15
targetVersion: 10.0.1
lastVerified: 2026-12-15
---

# PLAN-FNOS-068 插件发布 latest 与 next 同指最新版本

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-068 |
| 计划日期 | 2026-12-15 |
| 对应需求 | [FNOS-068 插件发布 latest 与 next 同指最新版本](/requirements/FNOS-068-publish-latest-next-same-version) |
| 计划状态 | 已完成（2026-12-15 提出人验收通过；T01–T05 全部完成：七个插件已发布 10.0.1，`latest` 与 `next` 均指向 10.0.1） |

## 当前与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| dist-tag 规则 | 发布前读取 `next`/`rc`，发布后用 `npm dist-tag add ... latest` 指向发布前的 next/rc，或按代际指向上一代稳定版（`publish-latest.ts`） | 发布后用 `pnpm dist-tag add <pkg>@<version> latest` 与 `next` 指向本次发布版本（`publish-tags.ts`） | 删除代际维护模块与旧单测；新增同步模块与单测 |
| 鉴权自检 | `npm whoami` 优先；npm 未登录但 pnpm 已登录时提示同步凭据给 npm | 只调用 `pnpm whoami --registry ...`；未登录给出 `pnpm login` 指引 | `npm-auth.ts` 与单测改写 |
| CLI 调用 | 发布与打包已用 pnpm；dist-tag 用 npm | 全部同类命令均为 pnpm | `publish.ts`、`publish-tags.ts`、文档 |

## 影响范围

| 需求功能 | 代码模块 | 配置/数据 | 测试 | 文档 | 目标环境 |
| --- | --- | --- | --- | --- | --- |
| FNOS-068-01 / 03 | `tooling/fnos-dsh-cli/src/commands/publish.ts`、`src/commands/publish-tags.ts` | 无 | `tests/publish.spec.ts`、`tests/publish-tags.spec.ts` | `docs/build/release.md`、`docs/development/commands-and-scripts.md` | npm registry（发布后核对） |
| FNOS-068-02 | `tooling/fnos-dsh-cli/src/core/npm-auth.ts` | 无 | `tests/npm-auth.spec.ts` | 同上 | 本地/发布环境 |
| FNOS-068-04 | 同左 | 无 | `check --all` | 同左 | 文档站构建环境 |

## 任务分解

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| T01 | 新增 `publish-tags.ts`，用 pnpm dist-tag 同步 latest 与 next | 完成 |
| T02 | 鉴权自检改为仅 pnpm whoami | 完成 |
| T03 | 删除 `publish-latest.ts` 与旧测试，更新 `publish.ts` 与测试 | 完成 |
| T04 | 更新 release.md 与 commands-and-scripts.md | 完成 |
| T05 | 版本提交后执行真实发布并核对 dist-tags | 完成 |

## 验证

- `tooling/fnos-dsh-cli` typecheck 与 vitest（169 条）通过。
- 全仓 `pnpm run typecheck`、`pnpm run test`、`pnpm run check -- --all`。
- 发布后 `pnpm dist-tag ls <包名> --registry https://registry.npmjs.org/` 核对 `latest` 与 `next` 同为发布版本。

## 回滚

回滚 `tooling/fnos-dsh-cli/src/commands/publish-tags.ts`、`publish.ts`、`npm-auth.ts` 与对应测试，以及插件的版本提交；不删除已发布 npm 版本，必要时用 pnpm dist-tag 手工校正标签。

## 风险

- 若发布时 pnpm 凭据过期，`pnpm dist-tag` 可能 401；已按降级为警告并输出补救命令处理，不中断整批发布。
- 发布命令不删除 `rc` 标签；若历史 `rc` 仍指向旧版本，不影响 `latest`/`next` 规则。

## 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-15 | 验收通过 | 提出人验收通过，计划状态改为已完成；T01–T05 全部完成，七个插件 10.0.1 已发布，npm 上 `latest` 与 `next` 均为 10.0.1。发布核对结果见[测试用例 FNOS-068](/tests/FNOS-068-publish-latest-next-same-version)。 |
