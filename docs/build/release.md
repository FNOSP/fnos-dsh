# 发布流程

## 发布新版本

在工作区干净且应用改动已完成后，使用根目录的 `fnos-dsh-cli` CLI 执行项目版本升级：

```bash
pnpm run version -- project patch
```

需要发布功能版本或大版本时，分别使用 `pnpm run version -- project minor` 或 `pnpm run version -- project major`。插件发布必须单独指定插件：

```bash
pnpm run version -- plugin fnos patch
```

**版本更新是发布的前置步骤**：修改插件或项目的功能结束后必须先执行对应的 `pnpm run version` 更新版本（见[版本管理 → 版本更新时机](./versioning.md#版本更新时机强制)），再进入发布流程；不允许改动落库后带着旧版本发布。版本命令产生的 Tag 只留在本地不推送，推送由发布者手动执行；非交互执行带 `--yes`。

脚本会创建类似下面的提交和 Tag：

```text
chore: release v5.0.7
v5.0.7
```

## 发布 npm 插件

发布统一使用 pnpm CLI：`pnpm pack` 打包、`pnpm publish` 上传、`pnpm dist-tag` 维护标签、`pnpm whoami` 鉴权自检。手动入口（推送 `v*` Tag 时 CI 会自动执行同一条发布链路）：

```bash
pnpm run publish                        # 交互多选要发布的插件
pnpm run publish -- --plugin fnos       # 只发一个
pnpm run publish -- --all               # 发全部插件（CI 与非交互环境用）
pnpm run publish -- --all --skip-market-index   # 跳过收尾的索引同步
pnpm run publish -- --all --skip-existing --skip-market-index   # CI 重跑安全模式：已发版本跳过
```

`--all` 与 `--plugin` 同时给出会**直接报错**，不会静默取其一——静默选择会让人以为「只发了指定的那个」而实际发了全部，这类误发无法撤回。

`--skip-existing` 让重跑安全：每个插件发布前向官方 registry 查询**精确版本**，只有 HTTP `200` 视为已在 npm 上存在并跳过该插件的发布与 dist-tag 同步；HTTP `404` 才继续 pack/publish；其它状态、网络错误或超时直接中止。已存在的版本被跳过时不会重动 `latest`/`next`，避免重跑旧 Tag 把标签拉回旧版本。不传该参数时保持原有发布行为。

**CI 自动发布**：推送 `v*` Tag 后，`.github/workflows/build-release.yml` 的 `publish-npm` 任务与 `build-dsh` 并行执行 `pnpm run publish -- --all --skip-existing --skip-market-index`：先安装依赖并重新构建全部插件与 CLI，再用 repository secret `NPM_TOKEN` 鉴权发布。`publish-release` 只有在 `build-dsh` 与 `publish-npm` 都成功后才定稿 Release；任一失败时 `report-failure` 保持草稿并在摘要列出 npm 阶段结果。详细步骤见[CI 构建](./ci.md)。

选定后逐个**串行**发布（不并发：同时启动会让 `pnpm` 在每个包上各弹一次授权，而首个凭据尚未落盘）。每个包先 `pnpm pack` 出产物并校验 `catalog:` 已解析，再交给 **`pnpm publish --tag next`** 上传这份产物；**发布成功后 `latest` 与 `next` 统一指向刚发布的版本**（FNOS-068），通过 `pnpm dist-tag add` 写入。共享的 `dsh-semi-ui` 包不参与发布。

### 发布只认 pnpm 凭据，且只打官方源

发布用的是 **`pnpm publish`**：`catalog:` 是 pnpm 的工作区协议，**只有 pnpm 的打包器会
把它换成真实版本号**，所以打包与上传都由 pnpm 完成，凭据也只需要 pnpm 这一份。

历史上曾出现「包由 `pnpm pack` 打、由 `npm publish` 上传」的做法，那要求两个工具各自
都登录，而它们读的配置文件不同（macOS 上 pnpm 在
`~/Library/Preferences/pnpm/config.yaml`，npm 在 `~/.npmrc`）。`pnpm login` 只写前者，
于是 `npm publish` 以 **E404 Not Found** 失败（npm 对无权限的 PUT 不返回 401），文案是
「could not be found or you do not have permission」——看起来像包不存在。现在不再有这种
分裂：**发布前只自检 pnpm**，未登录时一个包都不发并给出登录指引。

**registry 一律钉死官方源**。发布链路上的 `publish`、`dist-tag`、`whoami` 都显式
带 `--registry https://registry.npmjs.org/`，不读当前目录的 `.npmrc`：

- 镜像是只读缓存，`publish` 打过去会失败；
- 即便发布成功，若读 dist-tag 走镜像、写 dist-tag 走官方，标签判定会基于两份
  不同步的数据，表现为「刚发布却认为最新版还是旧版」。

CI 环境不交互登录：工作流把 repository secret `NPM_TOKEN` 通过环境变量注入临时 `NPM_CONFIG_USERCONFIG` 文件，不写入日志或命令行；鉴权文件内容只含官方源 `_authToken` 占位引用，并在发布前执行 `pnpm whoami --registry https://registry.npmjs.org/` 自检。`NPM_TOKEN` 由仓库管理员在 GitHub Actions Secrets 中维护，缺失时工作流立即失败，不回退到公共凭据。Token 过期前需更新 secret。

### 插件市场索引由发布命令自动同步

插件市场索引（`docs/public/plugins/market/index.json`）由上游生成器读取 **npm 上已发布版本**的
tarball 产出，不随源码或 `pnpm publish` 自动变化。发布命令在全部插件发完后自动重新生成，
因此不需要手动记这一步。

- 生成器不在本仓库内，位于上游检出。定位顺序：`DSH_DESKTOP_APP_DIR` → 工作区内的
  `fork-pj/deepseek-harness`。找不到时**只警告不中断**：包已经发出去了，索引是事后可补的动作。
- **CI 的 Tag 发布明确跳过索引同步**（`--skip-market-index`）：生成器不在本仓库内，CI
  checkout 中没有可用生成器，工作流不会生成也不会提交索引。`publish-npm` 成功后，由维护者在
  具备生成器的环境执行 `pnpm exec fnos-dsh-cli market:index`，核对
  `docs/public/plugins/market/index.json` 后提交并推送到 `main`，让文档站与索引一起更新。
  因此不能把 Actions 绿色误认为插件市场索引已刷新。
- 生成器不可用时（未配置检出、离线）事后补跑：`pnpm exec fnos-dsh-cli market:index`。
- **成功判据是「索引文件真被改动」而不是退出码**：pnpm 在没有任何项目匹配 filter 时也以 0 退出，
  只看退出码会把「命令成功、索引没变」误报成同步完成。
- 离线或不需要时用 `--skip-market-index` 跳过。
- 仓库测试守住一致性：索引里每个插件的最高版本必须等于 npm 上该插件的 `next` 标签（`latest` 与 `next` 同指最新版本，见下节），落后即失败并提示重新生成（见 [插件市场索引](/plugins/market)）。

### `latest` 与 `next` 统一指向最新版本（FNOS-068）

**规则（取代 FNOS-012-04 的代际规则）**：每次发布成功后，`latest` 与 `next` 都指向本次发布的版本，
`npm i <包>` 与 `npm i <包>@next` 得到同一版本。发布命令在每个插件 `pnpm publish` 成功后执行
`pnpm dist-tag add <包名>@<版本> latest` 与 `pnpm dist-tag add <包名>@<版本> next`（`--registry` 官方源），
输出 `latest/next: <版本>` 一行，可审计。

- 不再按代际把 `latest` 留在上一代稳定版；历史版本仍可由精确版本号安装。
- 判定与写入全部用 pnpm CLI，不使用 npm CLI（`pnpm dist-tag` 支持 `ls` / `add` / `rm`）。
- 同步失败（如凭据过期 401）**不中断整批发布**，降级为警告并打印可直接执行的补救命令：

```bash
pnpm dist-tag add <包名>@<版本> latest --registry https://registry.npmjs.org/
pnpm dist-tag add <包名>@<版本> next --registry https://registry.npmjs.org/
pnpm dist-tag ls <包名> --registry https://registry.npmjs.org/
```

`rc` 标签不再由发布命令维护，保持线上现状。

### 发布前复核产物（FNOS-012-05）

`keeps each compatibility package list aligned with source imports` 与
`keeps every documented install command on the released plugin version` 两条
用例只校验**仓库内**清单与安装命令，不校验已发布包的产物。因此：

- 发布前确认工作区干净：`git status` 无未提交改动，避免「源码已修、线上包未含」
  的时序漏网（FNOS-012-05 的真实缺口即由此产生——清单修正在发布后数十秒才提交）。
- 发布后若源码再改动产物相关文件（`compatibility.json`、`cordis.patch.yml`、
  `package.json`），必须随**下一次版本发布**进入线上包，不得让线上包与仓库源码
  长期不一致。
- 需要核对线上包内容时，下载已发布产物解包检查，不只看版本号：
  `npm pack <包名>@<版本>` 后解包读取 `compatibility.json`。

### 发布前必须在本地验证产物，不要靠发布后回看（强制性）

**任何进入公开 registry 的版本，其产物内容必须在 `pnpm run publish` 之前于
本地验证过。** 不得以「先发一版，看线上效果再补」的方式迭代。

验证对象是 `pnpm pack` 产出的 `.tgz`，不是工作区里的源码，也不是
`node_modules` 里的链接形态——只有 tarball 能反映 `files` 白名单、`exports`
映射与 `catalog:` 解析后的真实结果：

```bash
cd plugins/dsh-<插件>-plugin
pnpm pack
tar -tzf tnnevol-dsh-<插件>-<版本>.tgz   # 核对文件清单
```

按改动类型逐一核对：

| 改动内容 | 产物中必须看到 | 漏了会怎样 |
| --- | --- | --- |
| `keywords`、`icon` | `package.json` 的对应字段；`icon` 指向的文件本身 | 插件市场搜索与图标失效，发现页显示占位图 |
| `locale/*.json` | `locale/` 目录，且 `exports` 含 `./locale/*.json` | 插件市场条目标题回退成 npm 包名（`@scope/name`），用户认不出这是什么插件 |
| `compatibility.json`、`cordis.patch.yml` | 两个文件本身 | 兼容门禁失效或插件组合声明缺失，安装后不工作 |
| 新增依赖（尤其 `@deepseek-ai/dsh*`） | `package.json` 的 peer/dev 字段 | 类型解析失败，或运行时缺服务导致插件挂起 |

**对插件市场索引尤其重要**：索引生成器读取的是 **npm 上已发布版本**的
tarball，不是本地源码。元数据有缺时生成器**不会报错**，只是安静地少字段或
回退到包名。等到生成完索引、看见输出不对再补发新版本，等于在 registry 上留下
一个有缺陷的公开版本。

这条规则来自一次实测事故：`0.2.1-rc.2.1` 补齐了 `keywords` 与图标就发布并生成
索引，生成后才发现五个插件的标题全是包名——它们缺 `locale/`。补发
`0.2.1-rc.2.2` 后索引才正确，而 `0.2.1-rc.2.1` 成为已发布、无法撤回、也没人
使用的残次版本。若发布前跑一次 `pnpm pack` 看一眼文件清单，这轮补发不会发生。

同类误差还包括「本地看起来已经加了，但没进 `files` 白名单」：此时工作区正常、
tarball 里却没有，只有线上消费者会受影响。**以 tarball 为准，不以工作区为准。**

### 发布前必须重新构建产物（强制性）

`pnpm run publish` 只做 `pnpm pack` + `pnpm publish`，**不会执行 `pnpm build`**。
`lib/` 是磁盘上的构建产物，不随源码或 git 提交自动变化——**源码已修不等于线上
产物已修**。

发布前必须对每个待发布插件重新构建，再按上一节核对 tarball：

```bash
pnpm --filter <包名> run build
```

CI 的 `publish-npm` 同样在 `pnpm run publish` 前执行 `turbo run build --filter='./plugins/*...' --filter @tnnevol/fnos-dsh-cli`；手动发布仍需自己先执行构建，避免发布磁盘上的旧 `lib/`。

核对时不能只看版本号或文件是否存在，要**在解包后的产物里确认本次改动所在的
代码**：

```bash
pnpm pack
tar -xzf tnnevol-dsh-<插件>-<版本>.tgz
# 在 package/lib/ 下检索本次改动的标志（函数名、常量、字段名）
```

这条规则来自 2026-10-26 的实测事故：`@tnnevol/dsh-opencode@6.0.6` 发布时，源码
已包含用量胶囊修复（读取投影 `next`），但磁盘 `lib/client.js` 仍是修复前的构建
（读取 `pending`）。发布流程未重新构建，线上包因此仍带缺陷；用户更新到 6.0.6 后
症状不变。已发布版本无法撤回，只能补发新版本。

机械保障（另行评估）：给插件加 `prepack` 脚本执行构建，让 `pnpm pack` /
`pnpm publish` 不可能发出陈旧产物。

## npm 插件发布门禁（强制）

**任何定稿的 GitHub Release，`published-dsh-plugins.json` 里每一个插件版本都必须能在**
**目标 registry 上取得；CI 由 `publish-npm` 自动构建并发布这些版本，只有 `publish-npm`**
**成功后 `publish-release` 才能定稿 Release。`publish-npm` 失败时 Release 必须保持草稿，**
**不得手工绕过门禁发布或提交上架申请。**

### 为什么这条是硬门禁

FPK 是**瘦包**——CI 用 `--skip-bundle-dsh-plugins` 构建（见
[`.github/workflows/build-app.yml`](https://github.com/FNOSP/fnos-dsh/blob/main/.github/workflows/build-app.yml)
的 FPK 构建步骤），插件不随包内置。安装回调按 `published-dsh-plugins.json` 里的**精确版本**
从 registry 拉取，因此「版本没发到 npm」不是降级、不是回退，而是**整次安装直接失败**：

```text
Running dsh plugin --profile web add @tnnevol/dsh-codex-auth@<版本>
[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for @tnnevol/dsh-codex-auth@<版本>
[ERROR] Unable to install @tnnevol/dsh-codex-auth@<版本> with the dsh CLI
```

用户侧的后果比发布失败更糟：DSH 本体已经装好，插件缺失，应用解不开——而他装的是
一个「官方发布的稳定版」。换镜像、清缓存都无效，因为该版本在任何源上都不存在。

### CI 如何满足门禁

1. 推送 `v*` Tag（或 `workflow_dispatch` 传入 `release_tag`）后，`prepare-release` 先创建或重置草稿 Release。
2. `build-dsh` 与 `publish-npm` 并行启动。`publish-npm` 在干净的 runner 上安装依赖，先重新构建全部插件与 CLI，再用 `NPM_TOKEN` 配置官方源鉴权并通过 `pnpm whoami` 自检，最后执行 `pnpm run publish -- --all --skip-existing --skip-market-index`，发布仓库内入库的 7 个插件（`--all` 跳过 `localOnly` 的 `dsh-codebuddy-plugin`）。
3. `publish-release` 的 `needs` 同时包含 `build-dsh` 与 `publish-npm`；两者都成功才生成 Release 说明并定稿。任一阶段失败时 `report-failure` 保持草稿，并在 job summary 中列出「发布 npm 插件」结果。
4. 失败后用 `workflow_dispatch` 传入同一 Tag 重建；`--skip-existing` 只跳过官方 registry 已存在（HTTP `200`）的精确版本且不重动其 dist-tag，缺失版本继续发布。推 Tag 前不再要求先在本地手工发布 npm 插件；`published-dsh-plugins.json` 与插件版本由 `pnpm run version` 同步，不要手改。

### 校验命令（CI 后或排查时跑）

```bash
node -e '
const { readFileSync } = require("node:fs");
const { plugins } = JSON.parse(readFileSync("apps/fn-deepseek-harness/app/published-dsh-plugins.json", "utf8"));
(async () => {
  const missing = [];
  for (const p of plugins) {
    const res = await fetch("https://registry.npmjs.org/" + p.name.replace("/", "%2F") + "/" + p.version);
    console.log((res.ok ? "OK   " : "MISS ") + p.name + "@" + p.version + " (HTTP " + res.status + ")");
    if (!res.ok) missing.push(p.name + "@" + p.version);
  }
  if (missing.length > 0) { console.error("\n缺失 " + missing.length + " 个：" + missing.join(", ")); process.exit(1); }
  console.log("\n全部已发布，可以继续发布流程");
})();
'
```

判据是**退出码**，不是输出好看：

| 结果 | 含义 | 处置 |
| --- | --- | --- |
| 退出码 `0`，每行 `OK` | 清单里每个版本都能在 registry 取到 | 可继续上架或装机验证 |
| 退出码 `1`，出现 `MISS` | 至少一个版本不存在 | 查看 Actions 的 `publish-npm` 日志与 Release 是否保持 draft；修复后用 `workflow_dispatch` 重跑，门禁未通过前不要定稿 Release 或上架 |

第三方包（`dshmarket`）同样在校验范围内：它的注册表版本就是契约本身，缺了同样装不上。

### 缺失或失败时怎么修

- 查看失败 run 的 `publish-npm` 日志（鉴权、构建、发布或 registry 查询）；修复后用 `workflow_dispatch` 传入同一 `release_tag` 重跑。已存在的精确版本会被跳过，缺失版本继续发布。
- 若 `published-dsh-plugins.json` 与插件 `package.json` 版本不一致，先通过 `pnpm run version` 在版本流程中修正，不要手改清单（手改会被下一次版本命令覆盖）。若错误版本已经作为 Tag 推送，保持 Release 草稿并按失败发布处理，必要时发布新的 patch 版本 Tag，不要把缺失版本当成已上线。
- 仅当 CI 不可用需要本机补发时，仍可使用 `pnpm run publish -- --plugin <名字>` 或 `--all`，随后在具备生成器的环境补跑索引同步；之后再重跑 CI 时会因精确版本已存在而跳过发布。

### 事故记录（v6.0.2）

2026-10-26 发布的 v6.0.2 就是这么坏的：清单把三个插件锚到 `6.0.2`，而 registry 上只有 `6.0.0`
（`6.0.1`~`6.0.5` 一个都没发）。安装回调在插件步骤必然失败，报 `ERR_PNPM_NO_MATCHING_VERSION`。
处置是把 v6.0.2 下架并删除该 Release。若发布前跑一次上面的校验命令，这次发布不会发生。

## 推送并触发构建

推送 Tag 会自动构建 FPK、发布 npm 插件并定稿 Release。推 Tag 前确认工作区干净、本轮版本提交已由 `pnpm run version` 同步全部插件版本与 `published-dsh-plugins.json`；不需要提前手动发布 npm 插件。

```bash
git push origin main
git push origin v<版本号>
```

**先 `main` 后 Tag**：先 `git push origin main`，使 Tag 指向的提交包含本轮源码、版本与工作流改动；再推 `v<版本号>`，且一次只推一个 Tag。`build-dsh` 与 `publish-npm` 并行执行，两者都成功后才由 `publish-release` 生成说明并定稿 Release；任一失败时 Release 保持草稿，按[CI 构建](./ci.md)的失败处理排查并用 `workflow_dispatch` 传入原 Tag 重试。

CI 的 `publish-npm` 使用 `--skip-market-index`，因此 Tag 本身不包含发布后的插件市场索引快照；CI 成功后由维护者在具备上游生成器的环境执行 `pnpm exec fnos-dsh-cli market:index`，核对并提交 `docs/public/plugins/market/index.json` 到 `main`（见[插件市场索引](/plugins/market)）。历史 Tag 停在发布前的索引提交属于预期，不要为此改写已推送的 Tag。

构建与发布完成后检查：

- Actions：`build-dsh`、`publish-npm` 与 `publish-release` 均成功；任一失败时 Release 保持草稿且 job summary 有阶段状态表。
- 每个应用是否都有对应 `.fpk`。
- 文件名中的版本是否与 Tag 一致。
- Release 是否包含正确的提交记录。
- npm：`published-dsh-plugins.json` 中每个插件的精确版本都能从官方 registry 取到；本次新发布版本同步维护 `latest` 与 `next`（被 `--skip-existing` 跳过的版本不会重动标签）。插件市场索引按上节在 CI 成功后单独同步。

## 在真实 NAS 上装机验证

Release 附件里的 FPK 拿到后，建议先在真实 fnOS NAS 上装一次再提交上架申请。操作步骤、版本号比较规则与排障见[从电脑上传 FPK 到 NAS 并安装](/guide/nas-fpk-install)。

## 提交应用上架申请

Release 发布成功并取得 FPK 后，按[应用上架规范](../charter/app-listing-spec.md)准备材料并提交飞牛上架申请。该规范给出表单字段口径、平台与上架类型的取值、官方 7 条自查规则在本项目的落点，以及提交前检查清单。

## 手动发布前检查

- **发布清单与插件版本一致**：`published-dsh-plugins.json` 由 `pnpm run version` 自动同步，与待发布插件的 `package.json` 一致；CI 将在 `publish-npm` 中先构建再自动发布精确版本，推 Tag 前无需手工发布。
- 本地 `git diff --check` 通过。
- 目标应用可以通过 `fnpack build` 构建。
- 项目/FPK 版本命令涉及的 Manifest 与目标项目版本一致；独立维护版本的应用和插件不要求与根 `package.json` 相同。
- 应用 README、安装向导和文档没有遗留旧版本或旧路径。
- Manifest 的 `desc` 与 `changelog` 已随本轮功能完成及时更新：`desc` 富文本（HTML）内容与当前功能一致，`changelog` 概括本轮变更；发布前不再临时补写。
- 待发布插件的产物已在本地用 `pnpm pack` 验证过文件清单，改动项按[发布前必须在本地验证产物](#发布前必须在本地验证产物-不要靠发布后回看-强制性)逐项核对；涉及插件市场元数据时，生成索引后的条目内容也已确认。
- 每个待发布插件已在发布前**重新构建**（`pnpm --filter <包名> run build`），并确认 tarball 的 `package/lib/` 含本轮改动（见[发布前必须重新构建产物](#发布前必须重新构建产物-强制性)）。
- GitHub 仓库 Actions secrets 中存在有效的 `NPM_TOKEN`；需要更新时由管理员在仓库 Secrets 中替换，不要把 token 写入仓库或日志。
