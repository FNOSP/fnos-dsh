# GitHub 工作流

本页说明 `.github/workflows/` 当前有效的 GitHub Actions，以及它们与仓库文件、包和外部工具的依赖关系。

## 工作流总览

当前自动化分成四条路径：

- `v*` Tag 触发发布链路，构建 FPK、发布 npm 插件并发布 GitHub Release。
- Pull Request 或手动触发质量链路，检查 SDD、文档、共享包和 harness 插件。
- `v*` Tag 或手动触发文档部署链路，构建并部署 VitePress。
- 定时、手动或 `afdian-order` 事件触发赞助者名单更新，结果写入 `sponsors` orphan 分支。

```mermaid
flowchart TD
  tag["推送 v* Tag"]
  releaseWorkflow[".github/workflows/build-release.yml"]
  prepare["prepare-release：创建或重置草稿 Release"]
  dsh["build-dsh：可复用工作流"]
  npm["publish-npm：构建插件并用 pnpm run publish 发布 npm"]
  publish["publish-release：上传完成并生成 Release 说明"]
  releaseStatus{"发布链路成功？"}
  releaseDone["是：发布 Release"]
  releaseFailure["否：report-failure 保留失败草稿"]

  tag --> releaseWorkflow --> prepare
  prepare --> dsh
  prepare --> npm
  dsh --> publish
  npm --> publish
  publish --> releaseStatus
  releaseStatus -->|是| releaseDone
  releaseStatus -->|否| releaseFailure
  prepare -->|失败| releaseFailure
  dsh -->|失败| releaseFailure
  npm -->|失败| releaseFailure

  qualityTrigger["Pull Request / workflow_dispatch"]
  sddWorkflow[".github/workflows/sdd-check.yml"]
  sddRun["pnpm run check -- --all"]
  sddDone["SDD、文档、包和 harness 插件检查完成"]

  qualityTrigger --> sddWorkflow --> sddRun --> sddDone

  docsTrigger["v* Tag / workflow_dispatch"]
  docsWorkflow[".github/workflows/deploy-docs.yml"]
  docsRun["pnpm exec fnos-dsh-cli build --docs"]
  pages["上传 Pages artifact → 部署 GitHub Pages"]

  docsTrigger --> docsWorkflow --> docsRun --> pages
```

## 发布任务的时序

`prepare-release` 完成后，`build-dsh` 作为可复用工作流与 `publish-npm` 并行执行；两者都完成后 `publish-release` 才会继续。

```mermaid
sequenceDiagram
  participant github as GitHub Actions
  participant prepare as prepare-release<br/>创建或重置草稿 Release
  participant dsh as build-dsh<br/>可复用工作流
  participant npm as publish-npm<br/>构建并发布 npm 插件
  participant gateway as build:gateway<br/>构建 fnOS Gateway
  participant dshBuild as build<br/>构建 Harness FPK + 上传
  participant registry as npm 官方 registry<br/>精确版本查询与发布
  participant publish as publish-release<br/>等待构建与 npm 发布
  participant notes as pnpm run release:notes<br/>调用 changelogithub
  participant release as GitHub Release

  github->>prepare: push v* Tag
  prepare->>github: release_id
  prepare->>dsh: workflow_call(release_tag, release_id)
  dsh->>gateway: fnos-dsh-cli build:gateway
  gateway->>dsh: Gateway bundle
  dsh->>dshBuild: fnos-dsh-cli build --fpk
  dshBuild->>dsh: FPK asset uploaded
  prepare->>npm: 并行启动（needs: prepare-release）
  npm->>npm: 构建插件与 CLI → pnpm whoami
  npm->>registry: --skip-existing 精确查询 → pnpm publish / dist-tag
  registry-->>npm: 200 跳过，404 发布
  npm->>publish: completed
  dsh->>publish: completed
  Note over dsh,npm: build-dsh 与 publish-npm 都成功后 publish-release 才启动
  publish->>notes: assets 全部上传后
  notes->>release: changelogithub 执行完成
  release->>github: 发布 Release
```

### `changelogithub` 的执行时机

Release 日志不是在 `build-app.yml` 中生成的，而是在 `build-release.yml` 的 `publish-release` 任务中执行。具体顺序是：

1. `prepare-release` 创建或重置草稿 Release，并输出 `release_id`。
2. `build-dsh` 构建并上传 Harness FPK；同时 `publish-npm` 安装依赖、重建插件与 CLI、通过 `NPM_TOKEN` 配置临时 npmrc、`pnpm whoami` 自检并执行 `pnpm run publish -- --all --skip-existing --skip-market-index` 发布 npm 插件。
3. FPK 构建与 npm 发布**都成功**后，`publish-release` 才开始发布任务；成功路径不再写入自定义 Release `name/body`。
4. `publish-release` 设置 Node.js / pnpm，安装 CLI 依赖。
5. 执行 `pnpm run release:notes`，由 `fnos-dsh-cli release:notes` 调用 `changelogithub`，生成并写入完整 Release `name/body`。
6. Release 日志生成完成后，GitHub Release 才会被发布；任一阶段失败时 `report-failure` 只把诊断信息（含 `publish-npm` 结果）写入 Actions Summary，并保留草稿。

成功路径不再通过 `gh api` 写入自定义 Release `name` 或 `body`，避免与 `changelogithub` 的完整更新结果产生覆盖或拼接耦合。失败信息属于运行诊断，写入 `$GITHUB_STEP_SUMMARY`，不作为 Release 日志内容。

### `build-app.yml` 内部步骤

```mermaid
flowchart TD
  workflow["build-app.yml"]
  checkout["checkout"]
  tooling["Node 24 + pnpm 11"]
  install["安装 fnos-gateway... 与 CLI 依赖"]
  gateway["fnos-dsh-cli build:gateway"]
  fnpack["安装 fnpack 1.2.1"]
  build["fnos-dsh-cli build --fpk --app fn-deepseek-harness<br/>--platform x86 --platform arm"]
  rename["在 apps/&lt;app&gt;/dist 逐平台核对 &lt;主干&gt;/&lt;主干&gt;.fpk：平台 + Tag(项目版本) + catalog 派生 DSH 基线"]
  upload["逐个上传两份 FPK 到 Release"]
  status{"全部上传成功？"}
  done["是：构建完成"]
  uploadFail["否：单个产物重试 5 次后整体失败"]

  workflow --> checkout --> tooling --> install --> gateway --> fnpack
  fnpack --> build --> rename --> upload --> status
  status -->|是| done
  status -->|否| uploadFail
```

`build-app.yml` 只接受 `workflow_call`，不会自行响应 push；它必须由 `build-release.yml` 传入 `release_tag` 和 `release_id`。

FNOS-044 起一次构建产出 **x86 与 arm 两份** FPK：`--platform` 必须显式传，因为仓库 `manifest` 只声明 `x86`，缺省会只得到一份 x86 包。产物落在 `apps/fn-deepseek-harness/dist/<主干>/` 下（`<主干>` 即 `<app>-<平台>-<Tag>-dsh-<DSH 基线>`，包名是 `<主干>.fpk`，与子目录同名），核对与上传两步的工作目录仍是 `apps/fn-deepseek-harness/dist`，按 `${PACKAGE_NAME}/${PACKAGE_NAME}.fpk` 逐平台取包。核对步骤按平台逐个检查产物是否存在，缺任一份即失败——不采用「取目录里第一个 `.fpk`」的写法，那种写法只会处理其中一份，另一份既不核对也不上传，而步骤照样成功；也不做「发现 fnpack 固定名就顺手改名」的兜底，`dist` 里出现固定名只可能是构建的落成步骤没跑成，CI 静默补一刀会把发布链路上的真缺陷藏起来。命名模板与本地构建侧由 `tests/fpk-release-naming.spec.ts` 钉成同形，详见[CI 构建](../build/ci.md)。

## 工作流与文件、包的依赖关系

下图只展示运行时真正读取或调用的边界：工作流调用 CLI，CLI 再调用 Turbo、VitePress、fnpack 或包内脚本；应用的 `manifest` 决定是否进入 FPK 矩阵。

```mermaid
flowchart LR
  subgraph workflows["GitHub 工作流"]
    release[".github/workflows/build-release.yml"]
    dsh[".github/workflows/build-app.yml"]
    docs[".github/workflows/deploy-docs.yml"]
    sdd[".github/workflows/sdd-check.yml"]
  end

  subgraph repo["仓库入口与配置"]
    rootPackage["package.json"]
    lockfile["pnpm-lock.yaml"]
    turbo["turbo.json"]
    docsConfig["docs/.vitepress/config.mts"]
  end

  subgraph cli["fnos-dsh-cli CLI"]
    program["tooling/fnos-dsh-cli/src/program.ts"]
    commands["tooling/fnos-dsh-cli/src/commands/*.ts"]
    build["build / build:gateway"]
    check["check"]
    releaseNotes["release:notes"]
    publishCmd["publish"]
  end

  subgraph packages["Workspace packages"]
    gateway["packages/fnos-gateway"]
    sharedUi["packages/dsh-semi-ui"]
    harnessPlugins["plugins/* harness 插件"]
  end

  subgraph apps["FPK 应用"]
    manifests["apps/*/manifest"]
    harnessApp["apps/fn-deepseek-harness"]
  end

  subgraph tools["外部工具与发布服务"]
    fnpack["fnpack 1.2.1（CI）"]
    github["GitHub Release / Pages API"]
    npmregistry["npm 官方 registry"]
  end

  release -->|workflow_call| dsh
  release -->|publish-npm job| publishCmd
  publishCmd -->|pnpm pack / publish / dist-tag / whoami| npmregistry
  release --> releaseNotes
  dsh -->|build:gateway + FPK| build
  dsh --> gateway
  dsh --> harnessApp
  dsh --> fnpack
  dsh -->|上传 FPK| github
  docs -->|--docs| build
  docs --> docsConfig
  docs -->|Pages| github
  sdd -->|--all| check
  sdd --> docsConfig
  sdd --> rootPackage
  sdd --> lockfile
  sdd --> harnessPlugins
  sdd --> manifests

  build --> turbo
  build -->|^build| sharedUi
  build -->|build:app| gateway
  check --> turbo
  check --> sharedUi
  check --> harnessPlugins
  turbo --> sharedUi
  turbo --> harnessPlugins
```

## 各工作流的职责

| 工作流 | 触发方式 | 主要职责 | 关键输入 |
| --- | --- | --- | --- |
| `build-release.yml` | 推送 `v*` Tag | 创建草稿 Release、调用 FPK 构建、并行发布 npm 插件、在两者都成功后发布 Release | `github.ref_name`、Release ID、`NPM_TOKEN` |
| `build-app.yml` | 仅 `workflow_call` | 构建 Gateway、构建 Harness FPK | `release_tag`、`release_id` |
| `deploy-docs.yml` | `v*` Tag / 手动 | 构建 VitePress 并部署 GitHub Pages | `DOCS_BASE=/` |
| `sdd-check.yml` | Pull Request / 手动 | 执行完整 SDD、文档、包和 harness 插件检查 | 变更路径 |
| `sponsors.yml` | 定时 / 手动 / `afdian-order` 事件 | 生成赞助者名单 SVG 并提交到 `sponsors` orphan 分支 | 爱发电 Secret |

### 赞助图分支

赞助二维码 `afdian-qr.png` 与 SponsorKit 生成的 `sponsors.svg` 存放在独立的 `sponsors` orphan 分支，主分支不再保存副本：

- main 的 `README.md` 以 `raw.githubusercontent.com` 地址引用两张图；
- `sponsors.yml` 只改动 `sponsors` 分支，不再向 main 提交，因此不会与人工提交冲突；
- 本地没有该分支时，`git fetch origin sponsors` 可取到。

## 发布链路

### 1. 创建版本 Tag

版本命令由根 CLI 执行，项目/FPK 使用 `v<版本号>` Tag：

```bash
pnpm run version -- patch
git push origin main
git push origin v<版本号>
```

### 2. 构建 DeepSeek Harness FPK

`build-app.yml` 的顺序不能省略：

1. 安装 Gateway 和 FPK 构建依赖。
2. 执行 `pnpm exec fnos-dsh-cli build --fpk --app fn-deepseek-harness --skip-bundle-dsh-plugins`，由构建流程先编译 Gateway，再构建 FPK；node-pty 使用上游 npm 包自带的平台预编译产物，构建阶段不再准备原生产物。
3. 按 Release Tag 和 DSH 版本重命名并上传 FPK。

### 3. 发布 npm 插件

`publish-npm` 与 `build-dsh` 并行运行，在全新 runner 上执行 `pnpm install --frozen-lockfile` 与 `pnpm exec turbo run build --filter='./plugins/*...' --filter @tnnevol/fnos-dsh-cli` 重新构建全部随仓发布插件与 CLI，再用 repository secret `NPM_TOKEN` 配置临时 npmrc 鉴权并执行 `pnpm whoami --registry https://registry.npmjs.org/` 自检，最后运行：

```bash
pnpm run publish -- --all --skip-existing --skip-market-index
```

命令先逐个插件按官方 registry 的精确版本查询判断是否已存在（仅 HTTP `200` 跳过，`404` 继续发布，网络错误或其它状态中止），已存在版本既不重新发布也不重动 `latest`/`next`；新版本经 `pnpm pack` 校验 `catalog:` 已解析后发布并同步 `latest` 和 `next`。`--all` 跳过 `localOnly` 的 `dsh-codebuddy-plugin`。CI 使用 `--skip-market-index`，因为市场索引生成器不在仓库内；发布成功后需要在具备生成器的环境执行 `pnpm exec fnos-dsh-cli market:index` 并提交索引，见[插件市场索引](/plugins/market)。

### 4. 发布 Release

两份 FPK（x86 与 arm）上传成功**且** `publish-npm` 成功后，`publish-release` 执行根 `release:notes`：

```bash
pnpm run release:notes
```

任一阶段（包括 `publish-npm`）失败时，`report-failure` 会将阶段状态（含 npm 结果）写回草稿 Release 的 Summary，并保持草稿；草稿不会被误发布。使用 `workflow_dispatch` 传入原 `release_tag` 重跑即可，`--skip-existing` 使已发布版本跳过、未发布版本继续。

## 文档与 SDD 链路

文档和 SDD 工作流都会构建 VitePress，因此页面里的 Mermaid 图会一并渲染：

```bash
pnpm run build -- --docs
pnpm run check -- --all
```

- `deploy-docs.yml` 构建 `docs/.vitepress/dist`，上传后由 `deploy-pages` 发布。
- `sdd-check.yml` 对 Pull Request 的指定路径执行完整 `check --all`。
- 只修改 `apps/**` 时，仍会触发 SDD 工作流，因为它在路径过滤器中；FPK 的真实安装行为还必须在 fnOS 设备上验收。

## 修改工作流的检查清单

- [ ] 新增或修改触发器后，更新本页的触发条件和总览图。
- [ ] 可复用工作流的输入、输出和 `needs` 关系保持一致。
- [ ] `publish-npm` 继续先构建再发布、`publish-release` 的 `needs` 包含 `build-dsh` 与 `publish-npm`、`report-failure` 纳入 npm 阶段；`NPM_TOKEN` 只通过 `env` 注入，不写入日志或命令行。
- [ ] FPK 构建继续通过 `fnos-dsh-cli` 和 `fnpack`，不在工作流中复制 CLI 逻辑。
- [ ] 版本与 fnpack 版本来源保持一致；node-pty 的预编译产物由上游 npm 包提供，不在仓库内固定。
- [ ] 文档或 Mermaid 图改动通过 `pnpm run build -- --docs`。
- [ ] 提交前运行 `pnpm run check -- --all`。
- [ ] 不把 `.fpk` 或 GitHub Token 写入仓库。

## 相关文档

- [开发环境](./environment)
- [Turbo 任务](./turbo-tasks)
- [CI 构建](../build/ci)
- [版本管理](../build/versioning)
- [发布流程](../build/release)
