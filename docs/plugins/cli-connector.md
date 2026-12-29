---
title: CLI 连接器插件开发
description: 独立 CLI 连接器插件包的契约、官方 cliAccounts 注册方式与最小示例。
---

# CLI 连接器插件开发

从 DSH `0.4.0-rc.1` 起，CLI 连接器采用**独立插件包 + 官方 `ctx.cliAccounts`** 的模型：每个连接器是一个独立的 DSH 插件包，自己的 Host 入口注册本机 CLI 与账号，账号显示在该包的插件页下。`@tnnevol/dsh-connector` 只负责发现、安装、启停与卸载这些插件包，不再把第三方 CLI 包装成 stdio MCP。

## 契约总览

一个 CLI 连接器插件包必须同时满足下面的约定：

| 部分 | 要求 | 负责方 |
| --- | --- | --- |
| 包与 bundle | npm 包名（通常 `@scope/dsh-<name>`）；`package.json` 声明 `engines.dsh`、`dsh.bundle.patch` 指向 `cordis.patch.yml`，入口插入一行 Host 插件 | 插件包 |
| 清单 | 包根提供 `cli-connector.json`（字段见下表），供连接器商城展示与分发；运行时事实仍以代码注册为准 | 插件包 |
| CLI 与账号 | Host 入口调用 `ctx.cliAccounts.register({...})`，`name` 全局唯一、`packageName` 指向自身包名 | 插件包（官方 `@deepseek-ai/dsh-cli-account`） |
| 安装与版本 | 通过 `prepare.run(signal)` 下载/安装 CLI 与技能；`control.run('version', [...])` 读取版本 | 插件包 |
| 授权 | 操作中调用 `control.offer(url)` 提供授权链接，`authorizationHosts` 只列可信 HTTPS 宿主；支持多步、设备流或本机回调，步骤由 `control.stage(phase)` 表达 | 插件包 |
| 状态与退登 | `perform('check' 或登录/退登操作)` 调用 CLI 查询并 `control.publish(account)`；退登操作走 CLI 自己的退出命令后重新检查 | 插件包 |
| 技能注入 | 通过 `ctx.skills.registerProvider` 注入随包技能入口，或在 `prepare` 中安装 CLI 自带技能 | 插件包 |
| 私有目录 | 配置/令牌放在 `$DSH_HOME/connector/cli/<name>` 等私有目录，用 CLI 的显式参数传入；不读写用户终端默认配置 | 插件包 |
| 分发 | 连接器按来源条目的 `packageName` / `version` 调用官方 `pluginManager.installBundle`，启停用 `setBundleEnabled`，卸载用 `removeBundle`；账号与授权在插件页完成 | `@tnnevol/dsh-connector` |

::: tip 一包一 CLI
`ctx.cliAccounts.register` 的 `name` 全局唯一，`packageName` 是插件页上账号的归属键。因此一个 CLI 连接器插件包只注册**自己的** CLI 与账号，不能由连接器插件集中注册多个第三方 CLI。
:::

## 包结构

最小示例位于 [`plugins/dsh-connector-plugin/examples/cli-connector`](https://github.com/FNOSP/fnos-dsh/tree/main/plugins/dsh-connector-plugin/examples/cli-connector)：

```text
plugins/dsh-connector-plugin/examples/cli-connector/
├── package.json              # name、engines.dsh、dsh.bundle.patch、bin
├── cordis.patch.yml          # insert 一行 Host 插件
├── cli-connector.json        # 商城/连接器清单
├── cli-connector.schema.json # 清单 JSON Schema（参考）
├── bin/example-cli.mjs       # 本机 CLI（真实插件替换为厂商 CLI）
├── skills/example-cli/SKILL.md
├── src/index.ts              # apply(ctx) 中调用 ctx.cliAccounts.register
├── src/skill.ts              # ctx.skills.registerProvider
└── tests/example.spec.ts
```

`package.json` 的关键字段（完整示例见示例包）：

```json
{
  "name": "@acme/dsh-example-cli",
  "type": "module",
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } },
  "engines": { "node": "^24.22.3 || >=26.13.1", "dsh": "0.4.0-rc.1" },
  "peerDependencies": {
    "@deepseek-ai/cordis": "catalog:",
    "@deepseek-ai/dsh-cli-account": "catalog:dsh"
  }
}
```

`cordis.patch.yml` 只需插入自身一行 Host 插件：

```yaml
- insert:
    - id: cli-connector-example
      name: '@acme/dsh-example-cli'
```

## cli-connector.json 清单

清单是连接器商城与连接器插件发现、展示、筛选 CLI 连接器的声明，运行时账号与操作仍由包自己的 `cliAccounts` 注册决定。字段与 JSON Schema（`cli-connector.schema.json`）保持一致：

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 固定为 `1` |
| `id` | 商城稳定标识，小写字母、数字与连字符 |
| `packageName` | npm 包名，必须与 `package.json` 的 `name` 一致，也是 `pluginManager` 的 bundle 名 |
| `displayName` / `description` | 本地化文案，`en` 必填，可带 `zh` |
| `cli.product` / `cli.program` | 产品名与官方 `cliAccounts` 的 `cli.program` |
| `accountName` | 官方 `cliAccounts` 的 `name` |
| `authorizationHosts` | 允许展示授权链接的 HTTPS 宿主（小写 ASCII），与注册一致 |
| `privateDir` | 私有目录约定，例如 `$DSH_HOME/connector/cli/<name>` |
| `permissions` | 可选：`network` / `filesystem` 声明 |
| `license` / `repository` / `homepage` / `icon` | 分发与展示信息，`license` 必填 |

## 官方 cliAccounts 注册

官方服务 `@deepseek-ai/dsh-cli-account` 提供 `ctx.cliAccounts`：它把 CLI 的绝对路径放进模型运行时上下文、一次只跑一个账号操作、按插件声明的可信宿主过滤授权链接，并把账号显示在插件页。插件只需给出自己的注册对象：

```ts
import type { Context } from '@deepseek-ai/cordis'
import type { CliAccountRegistration } from '@deepseek-ai/dsh-cli-account'
import type {} from '@deepseek-ai/dsh-cli-account'

export const name = 'example-cli-connector'
export const inject = ['cliAccounts']

export function apply(ctx: Context): void {
  const registration: CliAccountRegistration<Account, Kind, Phase, Command, TextKey> = {
    // name 全局唯一，packageName 必须是自身 npm 包名
    name: 'example-cli',
    packageName: '@acme/dsh-example-cli',
    cli: { product: 'Example CLI', program: 'example-cli', executable: '/abs/path/to/example-cli' },
    account: { state: 'unchecked' },
    check: 'check',
    cancellable: ['authorizing', 'signing-out'],
    authorizationHosts: ['example.com'],
    // 可选：首次检查前下载/安装 CLI 与技能
    prepare: { phase: 'preparing', unprepared: { state: 'not-installed' }, ready, run },
    async perform(kind, control, signal) {
      // control.run(command, args, signal, { awaitsUser, onLine })
      // control.stage(phase) / control.offer(url) / control.publish(account)
    },
    dictionaries,             // en 必填，可带 zh；operations/copy/present 的文案来源
    operations: text => [{ kind: 'check', notice: text('notice-checked') }],
    copy: text => ({ title, hint, activation: { title, body, connect } }),
    present: (view, text) => ({ phase, status, buttons, notes }),
  }
  ctx.cliAccounts.register(registration)
}
```

### 生命周期映射

| 能力 | 实现方式 |
| --- | --- |
| 安装 | `prepare.run(signal)` 下载/解包 CLI 与技能；`ready()` 判断是否就绪；`unprepared` 是未就绪时的无凭据状态 |
| 版本 | 注册 `version` 操作，`control.run('version', [...], signal)` 后把版本信息放进账号或页面提示 |
| 授权步骤 / URL 发现 | 注册登录操作，`control.stage(phase)` 标记阶段；`control.run(..., { onLine })` 逐行读取 CLI 输出，发现链接后调用 `control.offer(url)`（只接受 `authorizationHosts` 或其子域的 HTTPS 链接） |
| 状态判定 | 注册 `check` 操作，运行 CLI 的状态命令（建议 `--json`），解析后 `control.publish(account)`；账号状态不得包含令牌 |
| 退登 | 注册退出操作，运行 CLI 的登出命令并重新 `check` |
| 启停 / 卸载 | 不写在插件里：连接器调用官方 `pluginManager.setBundleEnabled` / `removeBundle`，卸载会撤销 `cliAccounts` 注册并清理 CLI 路径上下文 |
| 技能注入 | `ctx.skills.registerProvider` 注册随包技能；或把技能随 CLI 安装到私有/受管目录 |
| 私有目录隔离 | 通过 CLI 的显式参数（示例为 `--home <dir>`）把配置指向 `$DSH_HOME/connector/cli/<name>`；不要依赖 `HOME` 改造或写用户默认配置 |
| 取消与超时 | 把可中断阶段列进 `cancellable`；命令超时与输出上限由官方服务统一管理 |

::: warning 凭据与输出
`account` 与插件页展示只保存无凭据状态；命令的标准输出/错误可能含敏感信息，不要打印、落盘或放进账号状态。授权链接必须使用 HTTPS 且位于已声明宿主下。
:::

## 连接器如何分发 CLI 插件包

连接器来源适配器（`MarketSourceAdapter`）对 CLI 插件条目返回 `cliPlugin(ref) => { packageName, version?, program? }`。连接器安装条目时：

1. 调用官方 `pluginManager.installBundle('packageName@version', { enabled: true })`；未声明版本时按包名安装。
2. 安装记录写入 `extra.cliPlugin = true`、`packageName`、可选 `cliProgram` 与 `enabled`。
3. `startConnector` / `stopConnector` 分别调用 `setBundleEnabled(packageName, true/false)`；`uninstall` 调用 `removeBundle(packageName)`。
4. 账号的授权、状态、退登由该插件包自己的 `cliAccounts` 操作在插件页完成，连接器只展示“已安装 / 已停用”。

::: info 迁移说明
旧版 `@tnnevol/dsh-connector` 使用自研 `CliInstaller` + `cli-bridge.mjs` 把 WorkBuddy CLI 包装成 stdio MCP。该路径已移除：WorkBuddy 源中的纯 CLI 条目不再进入连接器列表，旧的 `extra.cli === true` 安装记录在加载时从已安装索引清理且不会恢复为 MCP。需要使用某个 CLI 连接器时，请安装对应的独立 CLI 连接器插件包（`dsh plugin --profile <profile> add <package>` 或通过连接器商城）。
:::

## 最小示例

示例包可直接作为新 CLI 连接器插件包的起点：

```sh
pnpm --filter @tnnevol/dsh-cli-connector-example run typecheck
pnpm --filter @tnnevol/dsh-cli-connector-example run test
pnpm --filter @tnnevol/dsh-cli-connector-example run build
```

示例演示了 `prepare` 可执行位检查、`status --json` 状态判定、`login --json` 授权链接发现与 `control.offer`、`logout` 退登、`version` 操作、`$DSH_HOME/connector/cli/example-cli` 私有目录、随包技能注入，以及 `cli-connector.json` 与注册对象一致性的单测。把 `bin/example-cli.mjs` 换成厂商 CLI，并按厂商的登录方式调整 `perform` 与 `authorizationHosts` 即可。

## 相关

- [dsh-connector 连接器](/plugins/dsh-connector)
- [插件使用指南](/guide/plugins)
