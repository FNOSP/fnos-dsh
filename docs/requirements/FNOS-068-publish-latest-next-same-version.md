---
id: FNOS-068
title: FNOS-068 插件发布 latest 与 next 同指最新版本
description: 把插件 npm 发布后的 dist-tag 规则从「next 指向新版本、latest 按代际留在上一代」改为「latest 与 next 统一指向本次发布的版本」，发布、鉴权与 dist-tag 维护全部使用 pnpm CLI，并在发布命令中保证同步失败不中断整批发布。
status: completed
owner: tnnevol
targetVersion: 10.0.1
lastVerified: 2026-12-15
---

# FNOS-068 插件发布 latest 与 next 同指最新版本

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-068 |
| 提出日期 | 2026-12-15 |
| 需求状态 | 已完成（2026-12-15 提出人验收通过；发布链路代码与单测完成；已发布七个插件 10.0.1，npm 上 `latest` 与 `next` 均为 10.0.1） |
| 关联计划 | [PLAN-FNOS-068 插件发布 latest 与 next 同指最新版本](/plans/PLAN-FNOS-068-publish-latest-next-same-version) |
| 影响插件 | 七个入库插件（`@tnnevol/dsh-codex-auth`、`@tnnevol/dsh-failover-search`、`@tnnevol/dsh-fnos`、`@tnnevol/dsh-midscene`、`@tnnevol/dsh-opencode`、`@tnnevol/dsh-semi-ui-showcase`、`@tnnevol/dsh-zcode`） |
| 适用范围 | `tooling/fnos-dsh-cli` 的 `publish` 命令、发布前鉴权自检与发布文档 |

## 需求背景

此前发布规则（FNOS-012-04）把 `latest` 按代际维护：新代际首版发布时 `latest` 指向上一代最新稳定版，同代际迭代不动 `latest`；只有 `next` 指向新版本。实测 npm 上 `@tnnevol/dsh-fnos` 等插件出现 `latest: 8.3.35`、`next: 9.0.7` 的双头状态，`npm i <插件>` 默认安装的是旧版本。此外发布链路曾混用 npm 与 pnpm CLI 的鉴权自检，提醒把 pnpm 凭据同步给 npm；发布本身与 dist-tag 维护应统一到 pnpm 一套 CLI。

本需求把规则改为：**每次发布成功后，`latest` 与 `next` 都指向本次发布的版本**；发布、鉴权与标签维护全部基于 pnpm CLI，不使用 npm CLI 发布或维护标签。

## 调研结论

| 结论 | 出处 | 影响的功能 | 状态 |
| --- | --- | --- | --- |
| pnpm 11 支持 `pnpm dist-tag ls/add/rm`、`pnpm view`、`pnpm whoami`、`pnpm publish --tag` | pnpm CLI 11.16.0 帮助与实测 | FNOS-068-01、FNOS-068-02 | 已核实 |
| pnpm `dist-tag add <pkg>@<version> <tag> --registry <url>` 可用，重复执行幂等 | pnpm 源码 `distTagAdd` 与实测 `pnpm dist-tag ls @tnnevol/dsh-fnos` 输出 `latest: 8.3.35`、`next: 9.0.7` | FNOS-068-01 | 已核实 |
| `pnpm publish --tag next` 只移动 `next`；要同时移动 `latest` 需额外 `pnpm dist-tag add` | pnpm publish 行为与 dist-tag 接口 | FNOS-068-01 | 已核实 |
| `pnpm whoami` 可确认发布凭据；与 npm 凭据配置位置不同 | pnpm CLI 实测 | FNOS-068-02 | 已核实 |

## 需求目标

让插件发布后 npm dist-tags 不再双头：`latest` 与 `next` 统一指向本次发布版本，默认安装与推荐安装得到同一版本；发布命令全部走 pnpm CLI，且标签同步失败不阻断整批发布。

## 功能列表

| 编号 | 功能 | 优先级 |
| --- | --- | --- |
| FNOS-068-01 | 发布成功后 `latest` 与 `next` 统一指向本次发布版本 | P0 |
| FNOS-068-02 | 发布、鉴权自检、dist-tag 维护全部使用 pnpm CLI，不使用 npm CLI | P0 |
| FNOS-068-03 | 标签同步失败降级为警告并给出补救命令，不中断整批发布 | P1 |
| FNOS-068-04 | 发布文档与命令说明同步新规则 | P1 |

## 行为约束

- 不改变 `pnpm pack` + tarball 校验（`catalog:` 残留守卫）与 `pnpm publish <tarball>` 上传方式。
- 不改变 `--all` / `--plugin` / `--skip-market-index` 入口与市场索引重新生成收尾。
- `rc` 标签不再由发布命令维护，不主动删除或改写。
- 已发布版本不可撤回；规则变更只影响后续发布。

## 不在本次范围内

- npm registry 上的历史版本与既有标签清理。
- CI 发布流程改造（若后续接入）。
- 插件内 `publish:next` 手工脚本的行为变更。

## 验收条件与完成状态

| 编号 | 验收条件 | 判定方式 | 状态 |
| --- | --- | --- | --- |
| AC-01 | 发布成功后 `latest` 与 `next` 均指向本次发布版本 | CLI 单测 + 发布后 `pnpm dist-tag ls` 核对 | 通过（七个插件 `latest`/`next` 均为 10.0.1） |
| AC-02 | 发布链路只调用 pnpm CLI（pack/publish/whoami/dist-tag），不调用 npm CLI | CLI 单测与源码检查 | 通过 |
| AC-03 | dist-tag 同步失败不中断整批发布，输出可执行补救命令 | CLI 单测 | 通过 |
| AC-04 | 发布文档与命令说明更新为新规则 | 文档构建检查 | 通过 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-15 | 建立 FNOS-068：发布标签规则改为 latest 与 next 同指最新版本，全链路使用 pnpm CLI |
| 2026-12-15 | 验收通过 | 提出人验收通过，需求状态改为已完成；七个插件 10.0.1 已发布，npm 上 `latest` 与 `next` 均为 10.0.1，确认结果见[测试用例 FNOS-068](/tests/FNOS-068-publish-latest-next-same-version)。 |
