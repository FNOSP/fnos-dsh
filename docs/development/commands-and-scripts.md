# 命令与脚本

日常开发从根目录的 `pnpm run ...` 进入。根 `package.json` 是稳定入口，`tooling/fnos-dsh-cli` 中的 Commander 负责注册和分发命令。

## 先记住三件事

1. **根命令优先**：不要手写 `cd` 和任务编排，根脚本已经封装好。
2. **应用用 fnpack**：`apps/*` 没有统一的 Node.js workspace 任务，FPK 构建由 `fnpack` 完成。
3. **插件用 fnos-dsh-cli**：harness 插件的构建、检查和 watch 由 `fnos-dsh-cli` 调度，Turbo 负责依赖顺序和缓存。

## 命令地图

| 命令 | 用途 | 交互 |
| --- | --- | --- |
| `pnpm run start` | 启动 harness 插件 watch、文档服务和/或本地 DSH Web | 可选 |
| `pnpm run build` | 构建 FPK 应用、文档和 harness 插件（交互按此顺序询问；FPK 可再选 x86 / arm 平台，`--platform` 可重复指定） | 可选 |
| `pnpm run check` | 检查 SDD、文档、共享包、harness 插件和构建工具 | 可选 |
| `pnpm run version` | 统一维护项目与全部插件版本（同号，bumpp 档位 patch/minor/major） | 可选 |
| `pnpm run publish` | 发布 DSH 插件到 npm（pnpm CLI；发布后 `latest` 与 `next` 同指本次版本）：不带参数进入交互多选，`--plugin <名字>` 发单个，`--all` 发随仓发布的全部插件（跳过 `localOnly` 插件，非交互场景用）；`--skip-existing` 跳过官方 registry 已存在（HTTP 200）的精确版本且不重动其 dist-tag，供 CI 在推 `v*` Tag 时安全重跑（`build-release.yml` 的 `publish-npm` 使用 `--all --skip-existing --skip-market-index` 先构建再发布）；发布收尾自动重新生成插件市场索引，`--skip-market-index` 可跳过 | 可选 |
| `pnpm exec fnos-dsh-cli market:index` | 单独重新生成插件市场索引（发布时生成器不可用，或改了已发布版本元数据后刷新） | 可选 |
| `pnpm run release:notes` | 使用 `changelogithub` 生成 Release 说明 | 否 |
| `pnpm run typecheck` | 通过 Turbo 执行所有包的类型检查 | 否 |
| `pnpm run test` | 通过 Turbo 执行单元测试 | 否 |
| `pnpm run docs:preview` | 预览已经构建好的 VitePress 站点（端口 4173） | 否 |

另有仅供 CI 或网关构建使用的入口：

```bash
pnpm exec fnos-dsh-cli build:gateway
```

各命令的分支与调度细节见 [Turbo 任务](./turbo-tasks) 和 [CLI 命令参考](./cli-commands)。

## 构建 FPK

```bash
# 交互：选构建任务 → 选应用 → 选平台（x86 / arm 可多选）→ 是否内置插件
pnpm run build

# 按 manifest 声明的平台出一份（非交互不会进询问）
pnpm run build -- --fpk --app fn-deepseek-harness --skip-bundle-dsh-plugins

# 两个平台各出一份
pnpm run build -- --fpk --app fn-deepseek-harness --skip-bundle-dsh-plugins --platform x86 --platform arm
```

`--platform` 可重复给出，取值只有 `x86` 与 `arm`，非法值直接报错。产物落在 `apps/fn-deepseek-harness/dist/<平台子目录>/`，子目录与包名同为 `fn-deepseek-harness-<平台>-<Tag>-dsh-<DSH 基线>`（包名再加 `.fpk`），每次构建先清空 `dist/`，产物不落应用根目录；`fnpack` 没有平台参数，包内平台声明由构建为每个平台准备的临时副本决定，仓库 `manifest` 不被写入。细节见[fnpack 打包](../build/fnpack)与[CI 构建](../build/ci)。

## 文档开发

文档由 VitePress 构建，流程图与时序图由 `vitepress-mermaid-renderer` 在浏览器端渲染，不需要安装额外系统工具。

```bash
# 启动文档开发服务（端口 8876）
pnpm run start -- --docs

# 构建文档
pnpm run build -- --docs

# 预览已经构建好的站点（端口 4173，需先执行 build -- --docs）
pnpm run docs:preview
```

`start` 是开发服务的唯一根入口；CLI 通过 Turbo 的 `dev` 任务统一启动插件和 `docs` workspace 的 VitePress 服务。修改 `docs/` 下的 Markdown 后页面自动更新。`docs:preview` 与 `start` 无关，它用静态方式伺服 `docs/.vitepress/dist` 的构建产物，端口固定为 4173，不受 `vite.server.port` 配置影响。

Mermaid 图使用 ` ```mermaid ` 代码块，渲染结果跟随明暗主题自动切换。注意 `graph` 是 Mermaid 保留字，不能用作节点 id。

## 提交前检查

按改动范围选择检查，提交前建议执行完整门禁：

```bash
# 文档或规格改动
git diff --check
pnpm run check -- --sdd
pnpm run build -- --docs

# 共享包或 harness 插件改动
pnpm run check -- --packages --plugins

# 构建脚本、发布校验或 CLI 改动
pnpm run check -- --tooling

# 完整门禁
pnpm run check -- --all
```

`--all` 覆盖 SDD、文档、共享包、harness 插件和构建工具（`tooling/*`）。构建工具这一项不能少：CI 的 `sdd-check.yml` 会在 `tooling/**` 变化时触发，而发布校验和文档版本同步的实现与用例都在那里；漏掉它曾让过期版本常量、两处兼容性清单和 8 处安装命令版本同时通过全部门禁并发布到 tag。

涉及 FPK、权限、Docker、网关或生命周期的改动，还必须在真实 fnOS 设备上完成安装、启动、停止、升级和卸载验证。

## 已废弃入口

:::danger 不要继续使用

- 根目录的 `pnpm run dev`：根脚本不再提供该入口，请使用 `pnpm run start`。
- 根目录自定义 `bump` 脚本：已废弃，请使用 `pnpm run version`。
- 历史的 `fnos-gateway build:fpk`：已移除，请用 `pnpm exec fnos-dsh-cli build:gateway` 构建 Gateway，再走 FPK 模式构建应用。

:::

需要注意：workspace 包中的 `dev` 任务**没有废弃**，它是 `turbo watch` 使用的内部任务。开发者通过 `start` 间接调用它，不要把它当成根目录命令。

## 相关页面

- [开发环境](./environment)
- [Turbo 任务](./turbo-tasks)
- [CLI 命令参考](./cli-commands)
- [贡献指南](/contributing)
