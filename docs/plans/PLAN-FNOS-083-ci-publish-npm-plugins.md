---
id: PLAN-FNOS-083
title: PLAN-FNOS-083 v* Tag 自动发布 npm 插件
description: 在 build-release.yml 增加与 FPK 构建并行、在 Release 定稿前必须成功的 npm 发布任务；为 fnos-dsh-cli publish 增加 --skip-existing 并修复布尔参数还原，配置仓库 NPM_TOKEN 并同步测试与发布文档。
requirement: /requirements/FNOS-083-ci-publish-npm-plugins
status: completed
owner: tnnevol
planDate: 2026-12-24
targetVersion: 10.2.1
lastVerified: 2026-12-24
---

# PLAN-FNOS-083 v* Tag 自动发布 npm 插件

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-083 |
| 计划日期 | 2026-12-24 |
| 对应需求 | [FNOS-083 v* Tag 自动发布 npm 插件](/requirements/FNOS-083-ci-publish-npm-plugins) |
| 计划状态 | 已完成（2026-12-24 Release `v10.2.1` 真实发布成功：Actions run `51568579043` 各阶段通过，npm 7 个插件 `10.2.1` 与 `latest`/`next` 已核对，市场索引 `f0923e33` 已同步部署） |
| 目标版本 | 10.2.1（工具链与发布流程功能，patch；承接已本地打标的 10.2.0） |

## 当前与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| Tag 发布链路 | `prepare-release` 后只有 `build-dsh`，成功后 `publish-release` 定稿；不发布 npm 插件 | 增加 `publish-npm`，与 `build-dsh` 并行且都依赖 `prepare-release`；`publish-release` 依赖两者，`report-failure` 纳入 npm 结果 | 任一阶段失败均保持草稿；不改触发器与 FPK 构建内部 |
| CI 发布执行 | 无自动化 npm 发布，依赖维护者手工 `pnpm run publish` 并提前校验 | `publish-npm` 在 `ubuntu-latest` 上检出 Release 对应 ref，冻结安装，Turbo 构建全部随仓插件与 CLI，临时 npmrc 注入 `NPM_TOKEN`，`pnpm whoami` 自检后运行 `pnpm run publish -- --all --skip-existing --skip-market-index` | 所有插件发布复用仓库 CLI；不手写发布循环，不再强制推 Tag 前手工发 npm |
| 重跑幂等 | 已发布版本会触发 `EPUBLISHCONFLICT`，重跑旧 Tag 还可能重动 `latest`/`next` | CLI 新增 `--skip-existing`：按官方 registry 精确版本 `200/404` 跳过已存在版本且不动其 dist-tag；异常状态中止 | 未传参数时语义不变；`workflow_dispatch` 重跑同 Tag 可补齐缺失版本 |
| CLI 参数还原 | Commander action 用 `addBooleanArgs(..., ['all', 'skipMarketIndex'])` 生成 `--skipMarketIndex`，而发布实现检查 `--skip-market-index`，导致跳过索引失效 | 抽出 `publishArgs(options)`，显式把 `skipExisting`、`skipMarketIndex` 还原为 kebab-case；保留 `--plugin`/`--all` 原有冲突检查 | 既有 `--skip-market-index` 实际生效；新增 `--skip-existing` 帮助文本与单测 |
| 凭据与权限 | 无仓库 npm secret 配置；本地登录不适用于 CI | 仓库 `FNOSP/fnos-dsh` 配置 `NPM_TOKEN` repository secret；`publish-npm` 权限只读 `contents`，token 只通过步骤 `env` 与临时 npmrc 占位引用传递 | secret 不进入 git、日志或命令行；本方案留待后续轮换与 OIDC 迁移 |

## 实施设计

### 工作流

1. `publish-npm` 设置 `needs: prepare-release`、`runs-on: ubuntu-latest`、`timeout-minutes: 45`、`permissions: { contents: read }`。
2. checkout 使用 <code v-pre>ref: ${{ inputs.release_tag || github.ref }}</code>；通过 `pnpm/action-setup@v4`（11.16.0）与 `actions/setup-node@v4`（Node 24，pnpm 缓存）准备环境。
3. 先 `pnpm install --frozen-lockfile`，再 `pnpm exec turbo run build --filter='./plugins/*...' --filter @tnnevol/fnos-dsh-cli`：前者复现锁文件，后者确保磁盘上的插件 `lib/` 与本 Tag 源码一致且 CLI 可执行。此前已用 dry-run 确认该过滤集合包含 7 个随仓插件及其共享依赖，并包含 CLI 构建任务。
4. 鉴权步骤在 `env` 中传 <code v-pre>NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}</code>，检查非空后 `umask 077` 写 `$RUNNER_TEMP/.npmrc`，内容字面量使用 `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}`，并将 `NPM_CONFIG_USERCONFIG=$RUNNER_TEMP/.npmrc` 追加到 `GITHUB_ENV`。`Verify npm authentication` 使用同一 env 执行 `pnpm whoami --registry https://registry.npmjs.org/`。
5. 发布步骤同样只通过 env 接收 secret，执行 `pnpm run publish -- --all --skip-existing --skip-market-index`。复用 CLI 的 pack 校验、官方源发布与 `latest`/`next` 同步；不把 `NODE_AUTH_TOKEN` 写入命令参数。
6. `publish-release` 的 `needs` 改为 `[prepare-release, build-dsh, publish-npm]`；`report-failure` 的 `needs` 增加 `publish-npm`，条件检查 `needs.publish-npm.result != 'success'`，summary 表增加「发布 npm 插件 | `${NPM_RESULT}`」。`publish-release` 在 npm 失败时不会定稿 Release，也不会执行 `release:notes`。

### CLI 改动

- `src/core/npm-registry.ts`：新增 `isVersionPublished(packageName, version)`，请求 `${registry}${encodeURIComponent(packageName)}/${encodeURIComponent(version)}`，带 `accept: application/json` 与 30 秒超时；仅 `200` 返回 `true`、`404` 返回 `false`，其它 HTTP 状态与 fetch 异常抛出含包名/版本号的中文错误。
- `src/commands/publish.ts`：循环内先读取 package 版本；`--skip-existing` 开启时版本缺失即抛错，已存在则打印跳过日志并 `continue`，从而不执行 `pnpm pack`、`pnpm publish` 或 `syncReleaseTags`；未存在/未启用时按原路径发布并在成功后同步标签。发布鉴权检查仍在 pack/查询之前。保留 `--all` 与 `--plugin` 互斥报错、`--all` 跳过 `localOnly`。
- `publishArgs(options)` 导出并由 Commander action 调用，`--skip-existing` 与 `--skip-market-index` 还原为连字符形式；补充 CLI `--help` 描述。

### 配置与文档

- 通过 GitHub CLI API（admin 权限）把本地 npm 认证 token 从 stdin 写入 `FNOSP/fnos-dsh` repository secret `NPM_TOKEN`；只用 `gh secret list` 核对名称存在，未输出值。仓库没有提交任何 `.npmrc` 或真实 token。
- 更新 `docs/build/release.md`（CI 自动发布、跳过索引说明、重写发布门禁、失败修复与推送检查）、`docs/build/versioning.md` 发布步骤、`docs/build/ci.md` 流程与排障、`docs/development/github-workflows.md` 流程图/时序/职责/发布链路/检查清单、`docs/development/commands-and-scripts.md` 参数说明、`docs/charter/app-listing-spec.md` CI 自动流程表和失败处理、`docs/plugins/market.md` CI 跳过索引与人工补同步说明。
- 新增并登记 FNOS-083 需求、计划、测试文档及 VitePress sidebar/index。

## 影响范围

| 需求功能 | 代码/配置 | 测试 | 文档 | 环境 |
| --- | --- | --- | --- | --- |
| FNOS-083-01、02 | `.github/workflows/build-release.yml`、GitHub repository secret `NPM_TOKEN` | `tests/release-workflow.spec.ts` | `release.md`、`ci.md`、`github-workflows.md`、`commands-and-scripts.md`、`app-listing-spec.md`、`market.md` | GitHub Actions Ubuntu / Node 24 / pnpm 11.16.0 |
| FNOS-083-03 | `tooling/fnos-dsh-cli/src/commands/publish.ts`、`src/core/npm-registry.ts` | `tests/publish.spec.ts`、`tests/npm-registry.spec.ts`、`release-workflow.spec.ts` | `release.md`、`versioning.md`、`commands-and-scripts.md` | Node 与 vitest 包级；官方 npm registry 只读/发布 |
| FNOS-083-04 | 文档页与 SDD 登记 | `pnpm run check -- --sdd`、`pnpm run build -- --docs` | 同上 | 文档构建环境 |

## 任务分解

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| PLAN-FNOS-083-T01 | 核实工作流、CLI 发布链路、npm 官方源查询行为与仓库 secret 状态 | 完成 |
| PLAN-FNOS-083-T02 | 配置 `FNOSP/fnos-dsh` repository secret `NPM_TOKEN`（仅写不读取值） | 完成 |
| PLAN-FNOS-083-T03 | 新增 `publish-npm`、门禁/失败汇报接线与 `isVersionPublished`、`--skip-existing`、kebab-case 参数还原 | 完成 |
| PLAN-FNOS-083-T04 | 补 CLI/registry/工作流契约测试，同步发布、CI、工作流、规范与市场索引文档 | 完成 |
| PLAN-FNOS-083-T05 | 完成本地验证，按仓库版本策略生成功能提交与独立 `chore: release v10.2.1` 提交 | 完成 |
| PLAN-FNOS-083-T06 | 经用户确认推送 `main` 与 `v10.2.1`，验收首次 Actions、Release 与 npm 精确版本可见 | 完成（Release `v10.2.1`、run `51568579043`；无需清理异常 Release 或重推） |
| PLAN-FNOS-083-T07 | Release 后生成并提交插件市场索引，核对部署后的索引 | 完成（`market:index` 退出码 0；提交 `f0923e33`；文档部署 run `51570397420` 成功） |

## 执行与验收结果（2026-12-24）

- `git push origin main`（`d0d5bb9e`）与 `git push origin v10.2.1` 成功；GitHub Actions [Build FPK & Release run `51568579043`](https://github.com/FNOSP/fnos-dsh/actions/runs/51568579043) 由 `push v10.2.1` 触发并一次 `success`。`prepare-release`、`build-dsh`、`publish-npm`、`publish-release` 全部成功，`report-failure` 为 skipped，因此没有异常 Release 需要清理或重推。
- 真实 `publish-npm` 日志确认：冻结安装通过，Turbo 11/11 tasks 成功（0 cached），`pnpm whoami --registry https://registry.npmjs.org/` 返回 `better-vae`，7 个随仓库插件全部 `Published package ...@10.2.1` 并逐个输出 `latest/next: 10.2.1`，最后按 `--skip-market-index` 跳过 CI 内索引生成。日志中的 OIDC 警告是 `id-token` 未授权时的降级提示，token 发布成功。
- Release [`v10.2.1`](https://github.com/FNOSP/fnos-dsh/releases/tag/v10.2.1) 已定稿（`draft=false`、`prerelease=false`、`published_at=2026-12-24T10:48:35Z`、`gh release list` 标记 `Latest`），包含 x86 与 arm 两份 FPK（各 239,892 字节）及 `changelogithub` 生成的说明。
- 官方 registry 复核：`pnpm view <包>@10.2.1 version` 对 7 个插件均输出 `10.2.1`；`pnpm view <包> dist-tags --json` 对 7 个插件均包含 `latest: 10.2.1` 与 `next: 10.2.1`。发布后短暂读延迟在稍后缓存失效/复核后消失，无半发布。
- 市场索引：执行 `pnpm exec fnos-dsh-cli market:index` 成功（`7 plugin(s), 0 failed source(s)`），`docs/public/plugins/market/index.json` 增加 7 个 `10.2.1` 版本条目、更新 weekly downloads；提交 `f0923e33` 推送 `main`，Deploy Documentation run `51570397420` 成功，线上索引（`https://fndsh-doc.tnnevol.cn/plugins/market/index.json`）与本仓文件 SHA-256 均为 `a97fb9272cabc42f0d4007b2e55df124422b33afb10cdedb709de83a8044ae06`，7 个插件最高版本均为 `10.2.1`；`plugin-market-index.spec.ts` 3 条通过。
- 证据详情：[真实环境验收记录](/validation/FNOS-083-release-ci-10.2.1-2026-12-24)、[测试用例 FNOS-083](/tests/FNOS-083-ci-publish-npm-plugins)。

## 验证策略

- **包级**：在 `tooling/fnos-dsh-cli` 运行定向及全量 vitest、typecheck；覆盖 200/404/异常 registry 响应、已存在跳过与缺失继续、版本不可读拒绝、不启用参数不查 registry、`publishArgs` 映射、工作流 job 依赖与步骤顺序/密钥注入。
- **配置验证**：Ruby `YAML.load_file` 解析 `.github/workflows/build-release.yml` 的 jobs/needs；使用隔离 `HOME` 与仅含占位引用的临时 `NPM_CONFIG_USERCONFIG` 验证 pnpm 读取临时配置，并用故意无效的测试 token 得到 `401` 而不是回退到开发机原有登录；不打印任何真实 token。
- **仓库门禁**：`git diff --check`、`pnpm run check -- --sdd`、`pnpm run check -- --all`、`pnpm run build -- --docs`（含 Mermaid 渲染）；按仓库要求提交功能改动、独立版本提交及发布后索引与 SDD 收尾提交。实际结果见测试文档。
- **真实环境**：经用户授权推送 `main` 与 `v10.2.1`，观察真实 Actions `publish-npm`/`build-dsh`/`publish-release` 均成功，确认 Release 定稿且非 draft；随后官方源核对全部 7 个精确版本可 GET 且 `latest`/`next` 均为 `10.2.1`；手工 `market:index` 补同步索引并确认部署，页面无异常。未发生需要删除异常 Release 或修复后重推的情况。

## 风险与回滚

- **凭据风险（已实测，仍长期存在）**：`NPM_TOKEN` 是绕过 2FA 的个人 granular token，npm 已收紧此类令牌直接发布，且存在到期时间；本次真实 CI 证明当前可用，但不应视为永久方案。工作流日志显示 pnpm 尝试 OIDC 因缺少 `id-token: write` 而 `Skipped OIDC`，随后用 `NPM_TOKEN` 发布成功；后续建议轮换专用受限 token，并在 npm 配置 Trusted Publisher 后改用 OIDC。
- **首次 CI 已实测**：`pnpm install --frozen-lockfile`、Turbo 11/11 构建、`pnpm whoami` 与 7 个插件发布在 GitHub Actions Ubuntu runner 上均成功；安装阶段曾提示 CLI bin 缺失（在构建前发生），CLI 构建完成后发布正常。保留该顺序说明，后续勿删除 CLI 构建过滤项。
- **副作用边界**：npm 已发布版本不可撤回；本次 7 个插件 `10.2.1` 已公开。后续若 CI 任一步失败仍可能先前包已发布，用同 Tag `--skip-existing` 重跑补齐，或用新 patch 版本修正；Release 定稿以 `publish-npm` 成功为门禁。
- **回滚方案**：已推送的 Tag 不重写；若需回滚后续行为，回退后续版本 workflow/CLI 并发布新 patch 版本。已发布版本与历史 dist-tag 用 `pnpm dist-tag` 修复而不删除；本次无需回滚 FPK 产物内容，因为未修改 FPK 构建内部。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 建立计划并完成工作流、CLI、secret、测试与文档；本地验证通过，待首次真实 Actions 验收 |
| 2026-12-24 | 推送 `main`/`v10.2.1` 并完成首次真实 Release 验收；CI 一次成功，7 个 npm 插件 `10.2.1` 与 dist-tag 核对通过；补跑 `market:index` 提交 `f0923e33` 并验证部署，计划置为已完成 |
