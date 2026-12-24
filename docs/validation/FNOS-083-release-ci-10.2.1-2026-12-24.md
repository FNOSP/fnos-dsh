---
feature: FNOS-083-01、FNOS-083-02、FNOS-083-03、FNOS-083-04
acceptance: AC-01、AC-02、AC-03、AC-04、AC-05
environment: GitHub Actions / npm 官方 registry / GitHub Pages（非 NAS 设备）
appVersion: 10.2.1
pluginVersion: 10.2.1
verifiedAt: 2026-12-24
status: passed
---

# FNOS-083 Release 10.2.1 CI 自动发布 npm 插件验收（2026-12-24）

| 项目 | 内容 |
| --- | --- |
| 被测对象 | `.github/workflows/build-release.yml` 的 `publish-npm`、`build-dsh`、`publish-release`、`report-failure`；`tooling/fnos-dsh-cli` 的 `publish --skip-existing` |
| 操作授权 | 用户明确授权「完成后就可以推送代码和新的 tag，如果 ci 异常了就删除异常的 release，修复异常重新推送」 |
| 推送提交 | `main`：`7c5f663f..d0d5bb9e`（功能提交 `ee476745`、独立版本提交 `d0d5bb9e`）；Tag：`v10.2.1` 指向 `d0d5bb9e` |
| 触发工作流 | [`Build FPK & Release` run `51568579043`](https://github.com/FNOSP/fnos-dsh/actions/runs/51568579043)，`push`、`v10.2.1`、`d0d5bb9e` |
| 结论 | **passed**：一次成功，无需删除/重建异常 Release 或重新推送 Tag；7 个随仓库插件已发布 `10.2.1` 且 dist-tag 一致 |
| 范围边界 | 本记录验收 GitHub Actions、GitHub Release、npm 官方 registry 与文档站市场索引；**未执行**真实 fnOS NAS 上用 `v10.2.1` 升级安装 FPK、失败路径的线上故障注入、OIDC 无 token 发布 |

## 发布前状态与推送

- 本地验证见 [FNOS-083 测试用例](/tests/FNOS-083-ci-publish-npm-plugins)：CLI 全量 19 文件 183 条、定向 21 条、`pnpm run check -- --all`（含 SDD、i18n、文档、包与工具检查）与最终 VitePress 文档构建通过。
- `gh secret list --repo FNOSP/fnos-dsh` 只核对名称确认存在 `NPM_TOKEN`（及其它既有 secret），未读取或输出值；本地仓库未写入真实 token。
- 执行 `git push origin main:main` 成功（`7c5f663f..d0d5bb9e`），随后 `git push origin refs/tags/v10.2.1:refs/tags/v10.2.1` 成功；本地与远端指向同一版本提交，工作区干净。

## 操作步骤与实际结果

1. **草稿 Release**：push Tag 后 `Create draft release` 于 `10:46:04Z` 启动、`10:46:11Z` 成功，创建/重置 `v10.2.1` 草稿。
2. **并行执行 FPK 构建与 npm 发布**：
   - `Build DeepSeek Harness FPK`：`10:46:26Z` → `10:47:00Z` 成功，包含依赖安装、fnpack、`Build fn-deepseek-harness FPK`、`Verify versioned FPK artifacts`、`Upload FPK assets to release`。
   - `Publish npm plugins`：`10:46:19Z` → `10:47:55Z` 成功。日志中步骤依次为 `Install dependencies`、`Build plugins and CLI before publishing`、`Configure npm authentication`、`Verify npm authentication`、`Publish plugins to npm`，均为 `success`。Turbo 构建 `11 successful, 11 total`（0 cached），确认不是用缓存旧产物或跳过构建；`pnpm whoami --registry https://registry.npmjs.org/` 输出 `better-vae`。
   - npm 发布日志（未打印凭据值）：7 个插件逐个出现 `Publishing npm package`、`✅ Published package ...@10.2.1` 与 `latest/next: 10.2.1`：
     - `@tnnevol/dsh-codex-auth@10.2.1`（`10:47:18Z`）
     - `@tnnevol/dsh-failover-search@10.2.1`（`10:47:22Z`）
     - `@tnnevol/dsh-fnos@10.2.1`（`10:47:27Z`）
     - `@tnnevol/dsh-midscene@10.2.1`（`10:47:31Z`）
     - `@tnnevol/dsh-opencode@10.2.1`（`10:47:35Z`）
     - `@tnnevol/dsh-semi-ui-showcase@10.2.1`（`10:47:40Z`）
     - `@tnnevol/dsh-zcode@10.2.1`（`10:47:44Z`）
   - 发布末尾输出 `已跳过插件市场索引同步（--skip-market-index）`。每个包发布前均出现 `[WARN] Skipped OIDC: ERR_PNPM_ID_TOKEN_GITHUB_WORKFLOW_INCORRECT_PERMISSIONS` 提示，随后由配置的 `NPM_TOKEN` 发布成功；非阻塞、非本次发布失败。
3. **Release 定稿**：`Publish release` 于 `10:48:05Z` 启动、`10:48:38Z` 成功，Generate release notes 与 Publish existing release 均成功；`Report failed release` 条件不满足并 `skipped`。`gh api repos/FNOSP/fnos-dsh/releases/tags/v10.2.1` 返回 `draft:false`、`prerelease:false`、`published_at:2026-12-24T10:48:35Z`、`html_url:https://github.com/FNOSP/fnos-dsh/releases/tag/v10.2.1`；`gh release list` 将 `v10.2.1` 标为 `Latest`。Release 正文由 `changelogithub` 生成，包含 `ci: V* Tag 发布自动推送 npm 插件` 条目。
4. **Release 附件**：`fn-deepseek-harness-x86-v10.2.1-dsh-0.3.0-rc.2.fpk` 与 `fn-deepseek-harness-arm-v10.2.1-dsh-0.3.0-rc.2.fpk`，各 239,892 字节，状态 `uploaded`；未在本任务中下载或安装到设备。
5. **npm 官方源核对**：发布结束后通过 `pnpm view <包>@10.2.1 version --registry https://registry.npmjs.org/` 对 7 个包全部得到 `10.2.1`；`pnpm view <包> dist-tags --json` 对 7 个包全部得到 `latest:10.2.1` 与 `next:10.2.1`；另核对 `@tnnevol/dsh-failover-search@10.2.1` 的 `dist.tarball` 为 `https://registry.npmjs.org/@tnnevol/dsh-failover-search/-/dsh-failover-search-10.2.1.tgz`。最早一次直接 GET 曾只读到 4 个包的即时更新，少量包返回旧索引/404；稍后越过缓存重查全部 7/7 一致，不将边缘缓存延迟视为发布失败。
6. **市场索引补同步**：CI 成功后执行 `pnpm exec fnos-dsh-cli market:index`，退出码 0，生成器输出 `wrote .../docs/public/plugins/market/index.json: 7 plugin(s), 0 failed source(s)`；标题/图标用本地元数据覆盖 2 个条目，图标文件名未变化。7 个插件条目均在 `versions[0]` 写入 `10.2.1`（含 npm `publishTimestamp` 与 `engines: {"dsh":"0.3.0-rc.2"}`），同时更新部分周下载量；`git diff` 为 `77 insertions(+), 7 deletions(-)`。`tests/plugin-market-index.spec.ts` 3 条通过。
7. **提交并部署索引**：索引提交 `f0923e33 chore(market): 同步插件市场索引到 10.2.1` 已推送 `main`；[`Deploy Documentation` run `51570397420`](https://github.com/FNOSP/fnos-dsh/actions/runs/51570397420) 于 `10:57:22Z` → `10:58:52Z` 成功（build 与 deploy 都成功）。随后 GET `https://fndsh-doc.tnnevol.cn/plugins/market/index.json` 返回 HTTP 200，7 个插件最高版本均为 `10.2.1`，与仓库内文件 SHA-256 同为 `a97fb9272cabc42f0d4007b2e55df124422b33afb10cdedb709de83a8044ae06`。

## 异常处理与遗留

- **异常 Release 清理**：本次真实 CI run 一次成功，Release `v10.2.1` 正常定稿，因此**没有删除任何异常 Release、没有修复后重推**；用户授权的异常处置分支未触发。
- **未实例化分支**：真实运行验证成功路径；`publish-npm` 失败阻止 Release 定稿并由 `report-failure` 保持草稿的分支由本地工作流契约/单测覆盖，但未在线上注入故障。`--skip-existing` 本次发布前 7 个版本均为 404，因此真实 CI 走的是全部发布路径，实际跳过重复版本仍由 mock 单测覆盖。
- **凭据与后续**：`NPM_TOKEN` 工作正常但属于绕过 2FA 的 granular token，有到期时间且 npm 对这类令牌持续收紧；建议到期前轮换专用受限 token 或迁移 npm Trusted Publishing (OIDC)，不要将本次成功视为可以永久依赖绕过 2FA 令牌。OIDC 警告仅说明工作流未授予 `id-token: write`，本次未改权限，不影响 `NPM_TOKEN` 实际发布。
- **索引后续**：CI 按设计不运行市场索引生成器，每次 Release 后都必须按本次步骤补跑 `market:index`、核对并提交/部署；否则「插件 → 发现」会停留旧快照。
- **回滚**：不重写已推送公开 Tag；若需回滚后续发布行为，应回退后续版本的 workflow/CLI 并推新 patch 版本。已发布的 npm 版本不可撤回，必要时通过 `pnpm dist-tag add/rm` 修正标签；本次 7 个包正确，无需回滚 FPK 构建内部。

## 验收结论

操作人：DeepSeek Harness Agent；授权与最终验收人：用户 `tnnevol`（本次用户明确授权推送与异常处置）。FNOS-083 真实发布链路、Release 门禁、npm 精确版本与 dist-tag、市场索引补同步均通过；唯一遗留是长期凭据策略与每次发布后的索引维护，不是本次 `v10.2.1` 发布缺陷。
