# @tnnevol/dsh-cli-connector-example

最小可复用的**独立 CLI 连接器插件包**示例（TASK-089.02 / decision-014）：不把 CLI 包装成 MCP，而是作为 DSH 插件 bundle 发布，在 Host 入口用官方 `ctx.cliAccounts.register` 注册自己的本机 CLI 与账号，账号显示在本包的「插件」页下。

## 目录

- `package.json` / `cordis.patch.yml`：bundle 声明与 Host 入口插入
- `cli-connector.json` / `cli-connector.schema.json`：供连接器商城展示与分发的清单（运行时事实仍以代码注册为准）
- `bin/example-cli.mjs`：演示用的本机 CLI（`status` / `login` / `logout` / `version`，`--home <dir>` 指定私有目录）
- `src/index.ts`：`ctx.cliAccounts` 注册（`prepare`、`perform`、`operations`、`copy`、`present`）
- `src/skill.ts` + `skills/example-cli/SKILL.md`：通过 `ctx.skills.registerProvider` 注入随包技能
- `tests/example.spec.ts`：清单与注册一致性、状态/授权/退登/版本/展示映射测试

## 命令

```sh
pnpm --filter @tnnevol/dsh-cli-connector-example run typecheck
pnpm --filter @tnnevol/dsh-cli-connector-example run test
pnpm --filter @tnnevol/dsh-cli-connector-example run build
```

## 作为模板使用

1. 复制本目录到新的插件包，改 `package.json` 的 `name`/`version`/`bin` 与 `cordis.patch.yml` 的 id/name。
2. 把 `bin/example-cli.mjs` 换成厂商 CLI，并按厂商 CLI 调整 `src/index.ts` 中 `cli`、`authorizationHosts`、`prepare` 与 `perform`。
3. 更新 `cli-connector.json` 的 id、packageName、展示名、授权宿主与私有目录；保持与注册对象一致（测试会校验）。
4. 开发规范见 [CLI 连接器插件开发](https://fndsh-doc.tnnevol.cn/plugins/cli-connector)。
