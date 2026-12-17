---
id: PLAN-FNOS-070
title: PLAN-FNOS-070 DSH Web 参数菜单反馈迭代
description: 实现 FNOS-070：统一插件请求信任判定、扩展配置模型与 TLS 托管、网关 HTTPS 上游、插件界面重做、运行页通道语义、测试与真机验收。
requirement: /requirements/FNOS-070-dsh-web-settings-feedback
status: completed
owner: tnnevol
targetVersion: 10.1.3
lastVerified: 2026-12-17
---

# PLAN-FNOS-070 DSH Web 参数菜单反馈迭代

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-070 |
| 关联需求 | [FNOS-070](/requirements/FNOS-070-dsh-web-settings-feedback) |
| 目标版本 | 10.1.3 |

## 技术分析

- **403**：DSH 自身 `/api` 的信任栅栏由 `client-connection` 的 `webserver/authorize` 钩子执行，Host 可信即可（无 Origin 时不看对端地址）；插件又在 handler 里做了第二层判定，无 Origin 时要求回环对端。监听地址改为内网 IP 后网关连接源地址是该 IP，于是插件自 403。统一把插件判定抽到 `@tnnevol/dsh-plugin-kit` 的 `isTrustedPluginRequest`，对齐上游语义，四个插件与 fnOS 插件的全部路由共用。
- **配置模型**：`dsh-web.json` 增加 `publicUrl?: string`、`tls?: boolean`、`trustedHostsExplicit?: boolean`。`ResolvedDshWebConfig` 增加 `publicUrl`、`tls` 及其 `sources`/`defaults`。托管 TLS 文件由配置路径派生，控制层负责校验 PEM 与配对、原子写入与回滚。
- **上游 TLS**：网关代理需支持 https 上游（http-proxy-middleware `secure:false`、会话换取与首页重放使用 `node:https`）；健康检查接受自签证书；Host/Origin 改写带 scheme。
- **安装升级**：`prepareDshWebEnv` 默认（无 `--force`）保留已有合法值并合并新探测到的内网网段；`install_callback` 不再传 `--force`。
- **界面**：输入框回填 `resolved` 真实值；新增 `publicUrl` 与 TLS 控件（使用选择器、来源选择：客户端上传 / NAS 授权目录选择）；NAS 文件读取新增受控 host 路由（授权目录 + 当前用户 ACL + 大小上限）；成功/失败用 Toast；保存按钮执行中只 `loading`；主题补齐禁用态。
- **运行页**：移除 `wizard_port` → `ports.gateway`，显示网关通道。

## 影响范围

| 文件 | 变更 |
| --- | --- |
| `packages/fnos-gateway/src/config/dsh-web-config.ts` | 配置文档/解析/校验新增 publicUrl、tls、trustedHostsExplicit；默认可信包含全部内网网段 |
| `packages/fnos-gateway/src/config/dsh-web-tls.ts`（新增） | PEM 证书/私钥配对校验、托管路径、读写 |
| `packages/fnos-gateway/src/config/dsh-web-files.ts` | 序列化/读取新字段；解析时检查 TLS 托管文件就绪 |
| `packages/fnos-gateway/src/config/dsh-web-args.ts` | `--public-url`、`--tls-cert`、`--tls-key` |
| `packages/fnos-gateway/src/server/web-config-control.ts` | 写证书/配置、TLS 回滚、快照 tls 状态、https 健康检查 |
| `packages/fnos-gateway/src/server/gateway-server.ts` | 控制接口 body 上限、透传字段 |
| `packages/fnos-gateway/src/server/web-process.ts` | https 健康检查（自签） |
| `packages/fnos-gateway/src/server/proxy.ts`、`upstream-session.ts`、`proxy-request-log-middleware.ts` | 支持 TLS 上游 |
| `packages/fnos-gateway/src/middleware/request-headers.ts` | Host/Origin 改写支持 https scheme |
| `packages/fnos-gateway/src/cli.ts` | 初始上游含 TLS；进程参数含全部选项 |
| `packages/fnos-gateway/src/install-callback-helper/web-runtime-detect.ts` | 保留既有合法配置、合并多网段 |
| `apps/fn-deepseek-harness/cmd/install_callback` | 去掉 `--force` |
| `packages/dsh-plugin-kit/src/request-trust.ts`（新增） | `isTrustedPluginRequest` |
| `plugins/dsh-fnos-plugin/src/host/*.ts` | 全部路由改用共享判定；新增授权目录文件读取路由 |
| `plugins/dsh-{codex-auth,opencode,zcode}-plugin/src/host/*routes.ts` | 改用共享判定 |
| `plugins/dsh-fnos-plugin/src/components/WebRuntimeCard.tsx` | 真实值回填、全量字段、TLS 选择器与上传/选择、Toast、loading |
| `plugins/dsh-fnos-plugin/src/components/RuntimeStatusCard.tsx` | 网关通道显示 |
| `plugins/dsh-fnos-plugin/src/host/runtime-status.ts`、契约 | 移除 `ports.gateway` |
| `plugins/dsh-fnos-plugin/src/contracts/*`、`src/client/services/*` | 新契约与客户端 |
| `plugins/dsh-fnos-plugin/src/client/locales*.ts` | 9 语言精简与新增 |
| `packages/dsh-semi-ui/src/theme.scss` | 各按钮变体禁用态语义变量、opacity 1 |
| 测试、文档、manifest | 回归用例、FNOS-070 文档、验收记录、版本 10.1.3 |

## 任务分解

| 编号 | 任务 | 负责 | 状态 |
| --- | --- | --- | --- |
| T01 | 插件共享信任判定、四个插件接入、授权文件读取路由与用例 | trust-fix | 已完成 |
| T02 | 网关配置模型、TLS 托管、参数拼装、控制与回滚 | lead | 已完成 |
| T03 | 网关上游客/会话/健康检查 TLS 支持与启动接线 | lead | 已完成 |
| T04 | 安装/升级保留配置与多网段合并 | lead | 已完成 |
| T05 | 插件界面：真实值、全量字段、TLS 选择与选择器、Toast、loading、禁用样式、9 语言 | plugin-ui | 已完成 |
| T06 | 运行页去掉 wizard_port 显示、通道契约与测试 | plugin-ui | 已完成 |
| T07 | 包级测试、类型检查、构建、`pnpm run check -- --all` | lead | 已完成（包级） |
| T08 | 版本 10.1.3、FPK 构建、真实 NAS 升级验收与文档回填 | lead | 已完成（10.1.3 FPK 构建、10.1.2 → 10.1.3 真机升级验收与文档回填） |

## 验证

- 网关 vitest（含新增 TLS/配置/保留/合并/控制回滚用例）、typecheck、build:app、build。
- 插件 vitest（host 信任、授权文件读取、Web 参数卡片、运行状态卡片、九语言键一致）、typecheck、build。
- 三个账号插件 vitest + typecheck。
- `pnpm run check -- --all` 全通过。
- 真机：升级 10.1.2 → 10.1.3 后，确认配置保留、默认值真实回填、授权目录等接口 200、运行页不再显示 3080、保存 publicUrl/TLS（自签证书）生效并可用 HTTPS 上游访问、跨站仍 403、失败回退。

### 已验证结果（2026-12-16，包级）

- `packages/fnos-gateway`：33 个测试文件、246 条用例通过；typecheck、build、build:app 通过（新增 `dsh-web-tls.spec.ts` 16 条，覆盖全量参数拼装、PEM 校验/加密私钥拒绝/配对、0700/0600 托管权限、快照不回传私钥、TLS 保存与关闭、切换失败恢复旧证书、自签 HTTPS 上游代理与会话、https 健康检查、https 请求日志、控制接口 403/413/200）。
- `plugins/dsh-fnos-plugin`：64 个测试文件、995 条用例通过；typecheck、build 通过（新增/更新 host 信任 9 条、授权文件读取路由 4 条、Web 参数卡片与客户端契约、运行页通道语义、9 语言键）。
- `packages/dsh-plugin-kit`：19 条通过（新增 request-trust 7 条）；`packages/dsh-semi-ui`：15 条通过、typecheck/build 通过；`plugins/dsh-midscene`：211 条通过、typecheck/build 通过；codex-auth 22 文件、zcode、opencode 21 文件 400 条均通过并 typecheck/build。
- `pnpm run typecheck`：12 个包全部通过。
- `pnpm run check -- --all`：27 个任务通过，SDD 文档检查、i18n 检查、VitePress build 通过。
- 已完成：`pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins` 构建 10.1.3 FPK；10.1.2 → 10.1.3 真实 NAS 升级验收（配置保留、真实值回填、授权目录 200、运行页网关通道、TLS 上传保存/HTTPS 上游/422 回滚/关闭删除材料/恢复默认）见[验收记录](/validation/FNOS-070-nas-release-10.1.3-2026-12-17)与[测试用例文档](/tests/FNOS-070-dsh-web-settings-feedback)。

## 回滚

- 功能可整体回退到 10.1.2 提交；配置新增字段向后兼容（旧版本忽略未知字段），TLS 托管目录仅在启用 TLS 时写入。
- 若新 TLS 配置导致 DSH Web 无法启动，控制层恢复旧配置、旧证书并重启旧进程；恢复失败时保留错误原因在快照中。

## 风险

- 自签证书链与浏览器信任由用户证书决定；网关仅对上游不做 CA 校验，不改变浏览器对访问入口的信任。
- 既有部署若把 `DSH_TRUSTED_HOSTS` 写成不含新探测网段的旧值，解析时会补入本机内网 IP；如需刻意收紧，可在新界面保存完整列表（写入 `trustedHostsExplicit: true`）。
- 官方 OAuth 回环限制与第三方 CLI 回调不在本仓库可控范围，无法自动修复，需要用户选择替代流程。
