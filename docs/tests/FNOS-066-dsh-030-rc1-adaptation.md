---
id: FNOS-066
title: FNOS-066 DSH 0.3.0-rc.1 基线升级测试用例
description: 验证运行基线、七插件锚定、Node 24.22.3 门槛、Host/Client 接缝适配、安装期字面量补丁与本地构建；真实 NAS 与双客户端验收等待用户通知。
status: in-progress
owner: tnnevol
targetVersion: 9.0.0
lastVerified: 2026-12-14
---

# FNOS-066 DSH 0.3.0-rc.1 基线升级测试用例

关联需求：[FNOS-066 DSH 0.3.0-rc.1 基线升级](/requirements/FNOS-066-dsh-030-rc1-adaptation)；关联计划：[PLAN-FNOS-066](/plans/PLAN-FNOS-066-dsh-030-rc1-adaptation)。

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-066 |
| 测试状态 | 真实 fnOS NAS 升级安装通过；DSH Web 与 DSH Desktop 真实交互均通过；2 条会话用例受上游账号额度/配置限制未通过 |
| 执行日期 | 2026-12-14 |
| 执行环境 | 本仓库 `main` 工作区；Node.js `v24.23.0`；pnpm `11.16.0`；DSH `0.3.0-rc.1`；Chrome 157 + chrome-devtools MCP（DSH Web）、CDP `9333`（DSH Desktop）与真实 fnOS NAS 应用中心（手动安装）；上游对照检出 `fork-pj/deepseek-harness` 的 `dsh-v0.3.0-rc.1` |
| 真实设备 | 未执行（按用户要求等待通知） |

## 测试结果

| 编号 | 场景 | 预期 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| TC-001 | catalog 默认段与命名段基线 | `@deepseek-ai/dsh` 与 `catalogs.dsh` 全部为 `0.3.0-rc.1` | 通过 | `grep -c '0.2.2-rc.5' pnpm-workspace.yaml` 为 0；`0.3.0-rc.1` 出现 381 次 |
| TC-002 | 发布龄期豁免清单基线 | `minimumReleaseAgeExclude` 无旧基线残留 | 通过 | 全文件旧基线 0 处；删除上游已移除的 9 个包条目 |
| TC-003 | 安装回调基线常量 | `DSH_VERSION=0.3.0-rc.1`、`DSH_MIN_NODE_VERSION=24.22.3` | 通过 | `cmd/install_callback` diff；`bash -n` 通过 |
| TC-004 | 七插件引擎与兼容声明 | `engines.dsh` 与 `compatibility.json` 均为 `0.3.0-rc.1`，Node 声明与上游一致 | 通过 | `tooling/fnos-dsh-cli/tests/fnos-007-baseline.spec.ts` 18 文件 181 条全绿 |
| TC-005 | 已删除客户端包清理 | 仓库无 `@deepseek-ai/dsh-client-ui-settings-plugins` 引用 | 通过 | 源码、`package.json`、`compatibility.json` 零残留 |
| TC-006 | 依赖安装与锁文件 | `pnpm install` 成功，锁文件与 catalog 一致 | 通过 | 安装耗时约 2 分钟；`pnpm --filter ...` 解析到 `0.3.0-rc.1` |
| TC-007 | 模型目录 Remote 迁移 | `remote.session.modelCatalog` 改为 `remote.models.catalog` | 通过 | codex-auth `model-catalog.spec.ts` 3 条通过 |
| TC-008 | pi-ai 图片预算字段迁移 | `requestImageMaxBytes` 改为 `maxImageBytes` + `requestImageBudgetCount` | 通过 | codex-auth 139 条、opencode 397 条、zcode 171 条单测通过 |
| TC-009 | Session/桌面文件 Remote 迁移 | `ctx.remote.session.openWorkspacePath` 改为 `ctx.remote.desktopFiles.open` | 通过 | fnos 62 文件 971 条单测通过 |
| TC-010 | SlotCore 测试入口 | 客户端包根入口不再提供值，测试改用 `/client` 或 `src/client` 源入口 | 通过 | `header-utility-order` 与 `input-picker-panel` 21 条通过 |
| TC-011 | 网关路由鉴权 | 真实 WebServer 在测试夹具中放行最小 Peer，路由返回 200 | 通过 | `gateway-proxy-e2e.spec.ts` 8 条通过 |
| TC-012 | 全仓 typecheck | 无类型错误 | 通过 | `pnpm run typecheck` 退出码 0 |
| TC-013 | 全仓测试 | 所有 workspace 测试通过 | 通过 | `pnpm run test` 25/25 任务；12 个包共 2614 条通过 |
| TC-014 | 仓库检查 | SDD、i18n、文档、共享包、插件、工具链全部通过 | 通过 | `pnpm run check -- --all` 退出码 0；SDD 65/65/53；i18n 9 语言 × 46 键 |
| TC-015 | 文档站构建 | VitePress 构建通过 | 通过 | `build complete in 27.64s` |
| TC-016 | FPK 构建 | 产物构建成功，命名带 `dsh-0.3.0-rc.1` | 通过 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v8.3.36-dsh-0.3.0-rc.1/fn-deepseek-harness-x86-v8.3.36-dsh-0.3.0-rc.1.fpk` |
| TC-017 | attachment-local 补丁锚点 | `0.3.0-rc.1` 产物三处锚点各命中 1 次 | 通过 | 下载 `@deepseek-ai/dsh-attachment-local@0.3.0-rc.1`，`path imports` / `durability boundary` / `attachment root and cache` 计数均为 1 |
| TC-018 | fnOS 首页主题替换锚点 | `const preference = "system"` 仍存在于 ui-theme 启动脚本 | 通过 | 上游 `packages/client/ui-theme/src/boot-theme.ts` 与 `tests/config.host.spec.ts` 仍断言该文本 |
| TC-019 | DSH CLI 版本 | 本地 CLI 报告 `0.3.0-rc.1` | 通过 | `./node_modules/.bin/dsh --version` 输出 `0.3.0-rc.1` |
| TC-020 | DSH Web 本地启动 | 插件加载、插件管理页与代表插件配置页可用 | 通过（修正 profile 后） | 清理 `.dsh/profiles/web` 中不存在的 `@tnnevol/dsh-connector` 后 `pnpm run start -- --web` 启动成功（`http://127.0.0.1:8070`，DSH `0.3.0-rc.1`）；三个三方插件的兼容警告只导致其被跳过，不影响本仓库七插件 |
| TC-021 | 真实 fnOS NAS 安装/升级 | 应用中心安装后服务启动、版本报告 `0.3.0-rc.1` | 待执行 | 等待用户通知 |
| TC-022 | DSH Web 与 DSH Desktop 人工走查 | 插件加载、配置入口、主题与核心功能正常 | DSH Web 通过；DSH Desktop 待执行 | Chrome DevTools 真实交互见 TC-023～TC-028；DSH Desktop 等待用户通知 |

| TC-023 | failover-search「智能搜索」开关（真实点击） | 点击后写入 200，按钮状态与 `aria-pressed` 翻转 | 通过（修复后） | 首轮发现 `toggle`/`toggle-set` 返回 400：插件仍调用 0.3 已移除的 `connection.requestRejection()`；改为依赖 WebServer 内置鉴权后，两次点击均 `200`，标签在「已开启/已关闭」间正确切换 |
| TC-024 | failover-search 路由鉴权与同源拒绝 | 无 cookie 401、外部 Origin 403、同源 Origin 200 | 通过 | curl 实测：无 cookie `401`；`Origin: http://evil.example` `403`；同源 `200 {"ok":true,"value":{"enabled":false}}` |
| TC-025 | 插件管理页与七个插件详情 | 已安装列表列全七插件，详情页版本 `9.0.0` 且不崩溃 | 通过 | Chrome 实点：Codex、Failover Search、fnOS、Midscene、OpenCode、Semi UI、ZCode 均在列表；OpenCode 与 Failover 详情页完整渲染账号/用量/设置区 |
| TC-026 | OpenCode 详情页接口 | auth/status、usage、catalog 均 200 | 通过 | Network：`/plugins/dsh-opencode/auth/status`、`/usage`、`/catalog` 均 200；页面显示账号、套餐额度与模型目录 |
| TC-027 | Semi UI 组件总览与暗色主题 | Button/Table 页面渲染，暗色切换生效 | 通过 | `#/plugins/semi-ui/button` 与 `/table` 正常渲染；暗色切换后 `body[theme-mode=dark]`，按钮文案变为「切换到亮色模式」 |
| TC-028 | fnOS 插件客户端入口（启用后） | 侧栏入口、文件管理面板、设置对话框与运行/日志页签可用，非 fnOS 环境降级不崩溃 | 通过 | 启用后出现「飞牛 OS」侧栏菜单与「文件管理」按钮；文件面板显示空态并可关；飞牛设置对话框显示运行页（端口/进程号/内存）与日志页；授权目录接口在非 fnOS 环境返回 502，界面以空态提示而非崩溃；测试后已恢复为停用 |

| TC-029 | OpenCode 真实会话 | 新建会话、流式回复与用量统计正常 | 通过 | 新建会话发送「请只回复一行：DSH 0.3 Web 会话测试通过。」，7 秒后返回完全一致的文本；会话列表新增条目，用量 31.7K tok |
| TC-030 | Failover Search 真实搜索会话 | web_search 经本插件链路返回结果并生成带来源回答 | 通过 | 同一会话发送联网搜索请求，14 秒完成；回答引用 GitHub 官方 Release、Pandaily、AI123；搜索工具调用正常 |
| TC-031 | Failover 开关结构稳定（回归） | 渲染后不再反复请求 `/toggle` | 通过（修复后） | 修复前 6 秒内出现 150+ 次 `/toggle`；把注册闭包的 `load`/`set` 用 `useCallback` 固定后，页面加载仅 1 次、6 秒后仍为 1 次 |
| TC-032 | Codex 详情与全局模型目录 | 详情页不再报「加载 Codex 模型目录失败」 | 通过（修复后） | 客户端 `inject` 增加 `remote.models` 后，全局模型下拉列出 GPT-6-Luna、GPT-5.6-Luna，选择后「设置为全局模型」启用 |
| TC-033 | Codex 真实会话 | 选择 Codex 模型发送消息得到回复 | 未通过（账号/配置限制） | 发送「请只回复：CODEX_OK」返回 `Provider is not configured: openai-codex`（`PI_AI_ERROR`），同时界面显示「每月使用限额 · 剩余 0%」；属上游账号额度/提供方配置限制，非 UI 崩溃 |
| TC-034 | ZCode 详情与模型页 | 账号、额度、模型与设置完整渲染 | 通过 | 已登录 `gr****ew@foxmail.com`；额度页显示「账号没有返回额度记录」并回落内置 3 个模型；刷新按钮 `/plugins/dsh-zcode/catalog/refresh` 200 |
| TC-035 | ZCode 真实会话 | 选择 ZCode 模型发送消息得到回复 | 未通过（账号额度限制） | 在旧服务上选择 GLM-5.3-Flash 发送消息，界面立即显示「额度不可用」且无回复；详情页同期显示「账号可能尚未订阅 Start Plan」 |
| TC-036 | Midscene 桥接服务 | `/v1/health`、`/v1/models`、`/v1/midscene-env` 与 `/v1/chat/completions` 可用 | 通过 | 8804 健康检查返回 resolvedModel `dsh-opencode/go:deepseek-v4.1-flash`、11 个模型；带接入密钥的 chat completion 返回 `MIDSCENE_BRIDGE_OK` |
| TC-037 | fnOS 会话日志导出 | 菜单「下载 Session 日志」启动 ZIP 下载 | 通过 | 点击后弹出「Session 导出已开始下载」，写明 session id 与浏览器 ZIP 下载 |
| TC-038 | 测试后状态还原 | 测试启用的插件恢复停用、智能搜索恢复开启、临时 mock provider 移除 | 通过 | Codex/ZCode/Midscene/fnOS 开关均恢复为 false；mock provider 已从 profile 移除 |

| TC-039 | fnOS「更多操作」复制 Session ID | 点击后剪贴板得到完整 Session ID | 通过 | DSH Web 与 DSH Desktop 均实测：菜单出现「复制 Session ID」，点击后 `navigator.clipboard.readText()` 返回 `session-f0346744-…` / `session-d00037f6-…`，与当前会话一致 |
| TC-040 | DSH Desktop 插件页与详情页 | 六个插件卡片与详情页渲染，版本 `9.0.2` | 通过 | Desktop 插件页出现「已安装插件」分组与 Codex / Failover Search / Midscene / OpenCode / Semi UI / ZCode 六张卡片；逐个进入详情页均渲染账号/设置/模型区 |
| TC-041 | DSH Desktop 真实会话 | 新建会话并收到模型回复 | 通过 | 默认 ZCode 模型首轮返回「DESKTOP_SESSION_OK」；切换 OpenCode 模型后同会话再发一轮，5 秒返回，用量 23.2K tok |
| TC-042 | DSH Desktop 模型选择器 | 三个 provider 的模型全部可选 | 通过 | 选择器列出 GPT-6-Luna、GPT-5.6-Luna、GLM-5.3-Flash/5.2/Turbo 与 6 个 OpenCode 模型；切换后输入区标签与推理等级同步刷新 |
| TC-043 | DSH Desktop Codex 全局模型 | 级联选择器可展开并列出模型 | 通过 | Codex 详情页「全局模型」显示「请选择模型 · 提供方默认」，展开后列出「模型 / 思考强度 / GPT-6-Luna / GPT-5.6-Luna」 |
| TC-044 | DSH Desktop OpenCode 模型目录 | 搜索按模型名过滤 | 通过 | 详情页 31 个模型；搜索框输入 `kimi` 后仅剩 Kimi K3.1 Pro 与 Kimi K3 |
| TC-045 | DSH Desktop 智能搜索开关 | 点击后状态翻转，无重复请求 | 通过 | 连续两次点击在「已开启/已关闭」间翻转；12 秒网络采样仅 1 个请求、0 次 `/toggle` 风暴 |
| TC-046 | DSH Desktop 主题切换 | Semi UI 总览暗色/亮色往返 | 通过 | 点击「切换到暗色模式」后 `theme-mode=dark`，再点击恢复 `light` |
| TC-047 | DSH Desktop Midscene 桥接 | 桥接服务可用，账号额度限制如实报错 | 通过（受限项一致） | 8789 端口 `/v1/health` 返回 resolvedModel `openai-codex/gpt-6-luna`；`/v1/chat/completions` 返回 `Codex error: The usage limit has been reached`，与 Web 端 Codex 额度 0% 一致 |

| TC-048 | 真实 fnOS NAS 升级安装（9.0.3） | 应用中心手动安装上传 FPK，向导默认值直接下一步，安装成功 | 通过 | 192.168.0.19 上从 8.3.35（DSH 0.2.2-rc.5）升级到 9.0.3（DSH 0.3.0-rc.1）；安装位置为默认「存储空间2」；向导端口 3080、可信访问地址 `xiaomi-cn.fnos.net,192.168.0.19:5666`、npm 源均沿用现值未改动；安装进度 55% 后完成，应用详情页「当前版本」显示 9.0.3 |
| TC-049 | NAS 上 DSH 运行基线 | 应用启动后 DSH 报告 0.3.0-rc.1 | 通过 | `/app/fn-deepseek-harness` 入口可正常打开会话界面；插件详情页 fnOS 插件显示 `v9.0.3`，应用介绍已更新为「运行基线 DSH 0.3.0-rc.1」 |
| TC-050 | NAS 上 `dshmarket` 兼容性判定 | 不兼容插件被跳过而非崩溃 | 通过 | 「已安装插件」列表里 dshmarket 标为「未运行」，并提示与当前 DSH 版本不兼容；fnOS 插件正常运行 |
| TC-051 | NAS 上「复制 Session ID」（真机回归） | 点击后复制成功且不报 createRoot 错误 | 通过（修复后） | 首轮点击报 `[Semi UI] createRoot is not available`（React 19 下 Toast 无法渲染）；在共享半包层注入 `@douyinfe/semi-ui/react19-adapter` 并热更后，Toast 正常显示「Session ID 已复制」，createRoot 报错消失 |
| TC-052 | fnOS 插件热替换通道 | 上传产物 + 重启应用即可生效 | 通过 | 用 `fnos-cli` 上传 `lib/client.js`、`lib/index.js`、`lib/style.css` 到 `/vol2/@apphome/fn-deepseek-harness/profiles/web/node_modules/@tnnevol/dsh-fnos/lib`，`app restart` 后刷新页面即生效，未重装 FPK |

| TC-053 | 会话头部「更多操作」去重（真机） | 只出现一个「更多操作」入口 | 通过（修复后） | 首轮真机截图确认并排出现两个「…」：官方那颗被 Semi `Tooltip` 包了一层无类名 `<span>`，而插件样式用的是 `headerUtilities >` 直接子选择器，一条都匹配不到，规则从未生效。改为后代选择器并连带隐藏那层空 `span` 后，官方按钮与其包裹层计算样式均为 `display: none`，可见按钮数由 2 降为 1 |
| TC-054 | 一级菜单顺序对齐官方（真机） | 与官方会话头部菜单同序 | 通过（修复后） | 官方按注册 order 排列（复制 Markdown/下载 100 → 复制 Session ID 200 → 在应用中打开 500 → 反馈 600）；插件菜单原把「复制 Session ID」放在「下载」之后，调整为 `复制会话为 Markdown → 下载 Session 日志 → 复制 Session ID → 反馈`，真机实测一致 |
| TC-055 | 去重后功能不回退（真机） | 唯一入口点击可用 | 通过 | 点击「复制 Session ID」弹出「Session ID 已复制」，无 createRoot 报错；两项修复均按热替换通道生效，未重装 FPK |

| TC-056 | 官方连接器图标静态资源（真机） | 连接器页 7 个图标正常显示 | 通过（修复后） | 修复前 7 个 `<img>` 的 `naturalWidth` 全为 0：DSH 的 `require.asset()` 返回**相对**路径，页面 URL `/app/fn-deepseek-harness` 无结尾斜杠，按 RFC 3986 解析丢掉应用段，请求落到 `/app/plugins/...` 而 404。网关 bridge 补按前缀重算基址后，图标 URL 变为 `/app/fn-deepseek-harness/plugins/...`，7 个图标全部显示、失败请求 0 |
| TC-057 | 相对资源修复的边界（单测） | 绝对地址与外部来源不被改写 | 通过 | 新增用例覆盖：外部 `https://example.com/...` 不接管；站点根 `/plugins/...` 仍按原有语义加前缀；无斜杠页面下的相对资源补回应用段 |
| TC-058 | 9.0.6 上既有修复回归（真机） | 头部去重与菜单顺序仍生效 | 通过 | 升级到 9.0.6 后复测：可见「更多操作」按钮 1 个，菜单顺序仍是「复制会话为 Markdown → 下载 Session 日志 → 复制 Session ID → 反馈」 |

| TC-059 | 飞牛设置四个页签（真机 iframe） | 授权目录 / 插件管理 / 运行 / 日志 均可打开并有数据 | 通过 | 必须在 fnOS 桌面的 iframe 内测：顶层标签页直开时 `isTop === true`，环境探测判为非 fnOS 宿主并显示「当前环境不支持」，属测试方式问题而非缺陷。iframe 内授权目录列出 5 个目录、插件管理显示工具箱与 npm 镜像、运行页显示端口/进程/内存、日志页显示实时 `[proxy] … → 200` 行 |
| TC-060 | 网关反代卡片·自动识别展示（真机） | 自动识别状态与识别到的前缀可见 | 通过 | 显示「自动识别 已启用」并列出 6 个前缀：`/connect` 1 条、`/dsh-market` 66 条、`/fnos-plugins` 2 条、`/open-in-app` 3 条、`/pairing` 4 条、`/timeline` 1 条 |
| TC-061 | 网关反代卡片·保存手动前缀（真机） | 保存成功且自动识别状态不被误降级 | 通过（修复后） | 首轮发现真实缺陷：PUT 响应的 `auto` 是字符串数组，而 GET 是识别结果对象；卡片保存后 `setAuto()` 拿到数组，`available` 为 undefined，界面立刻翻成「已关闭 / 读不到宿主路由表」，而同时 GET 仍报 `available: true`。服务端改为 PUT 也返回完整识别结果后，保存后仍显示「已启用」、无假告警，且 `paths` 正确落盘 |

| TC-062 | 真实 WebSocket 转发（真机） | `/api/remote.mux` 握手成功 | 通过 | iframe 内用真实 `WebSocket` 连 DSH 会话流端点，bridge 改写为 `ws://…/app/fn-deepseek-harness/api/remote.mux` 后进入 `OPEN`。这是会话流的核心通道，握手成功说明 upgrades 表里的前缀确实被转发 |
| TC-063 | 真实 SSE 事件流（真机） | 插件事件流可建立 | 通过 | 用真实 `EventSource` 连 `installed-updates-stream` 与网关 allowlist 事件流，均进入 `OPEN`，后者收到 `{version:1, paths:[…]}` 推送 |
| TC-064 | 自动识别·动态生效（真机） | 装/启插件后前缀自动出现 | 通过 | 已装插件 `dshmarket` 的 66 条路由被识别为 `/dsh-market`，直接请求 `/dsh-market/api/v1/capabilities` 返回 200 + `marketVersion 1.88.2`——这是「三方插件绝对路径经网关自动代理」最直接的证据 |
| TC-065 | 自动识别·生命周期回收（真机） | 停用插件后前缀撤销、启用后恢复 | 通过 | 停用 `dshmarket` 后 6 秒内 `/dsh-market` 从识别集合消失（6→5 个前缀）；重新启用后自动恢复（5→6），接口重新 200 |
| TC-066 | 三层路径判定（真机） | 已识别 / 手动 / 未登记 三者行为可区分 | 通过 | 已识别：改写为 `/app/…/dsh-market/…` → 200 JSON；手动前缀但插件未装：改写为 `/app/…/dsh-taskboard/…` → 404 无 content-type（已到达 DSH）；完全未登记：`/no-such-plugin/api` 不改写 → 404 + `text/html`（宿主拦截）。三种响应特征互不相同，证明改写只对登记前缀生效 |
| TC-067 | bridge 注入形态（真机） | 配置交接变量不残留、补丁生效 | 通过 | `xhr.open` 已被包装、`__FNOS_GATEWAY_CONFIG__` 在执行后被主动删除——`hasBridgeConfig: false` 是设计行为，不是注入失败 |

| TC-068 | 授权目录·添加（真机） | 选择目录并确认授权，列表新增该目录 | 通过 | 点「添加授权目录」弹出 fnOS 选择器（我的文件/外接存储/远程挂载/他人共享/我的收藏，列 Files、fnos-fpk、harness workspace 等）；选中 `harness workspace` 后「确认授权」由禁用变可用；确认后接口 `authorized-directories` 已含该目录，重开设置可见。注：选择器渲染在 fnOS 宿主层（顶层文档），不在 DSH iframe 内 |
| TC-069 | 授权目录·打开（真机） | 点「打开」弹出文件管理器并定位到目录 | 通过 | 程序化点击无反应（缺用户手势），用真实点击后文件管理器窗口弹出并进入 `/Files`，列出左岸、xiaomi、win11 三个目录 |
| TC-070 | 授权目录·取消授权（真机） | 二次确认后目录被移除 | 通过 | 「取消授权」弹出 Semi 确认框（放弃/确认）；点「确认」后接口返回的目录列表里 `harness workspace` 消失，恢复为原有 5 个目录。注：确认框渲染在 body 末尾，只看设置弹框文本会误判为「点了没反应」 |
| TC-071 | `/fn` 文件引用（真机） | 输入区 fnOS 图标打开文件面板并可插入/移除引用 | 通过 | 点输入区「文件管理」展开 `dsh-fnos-path-panel`；目录树按需加载（展开 Files 出现 fygonas/win11/左岸）；勾选节点即在输入区插入 `q44v1G_reference yAWgPa_chip` 引用 chip，取消勾选即移除——双向对账正常 |
| TC-072 | 会话日志导出到 NAS（真机） | 菜单导出到 NAS 并生成 zip | 通过 | 更多操作 →「下载 Session 日志」→「导出到 NAS」弹目录选择；选目录并「导出」后对话框关闭，NAS 上 `/vol2/1000/Files` 实际生成 `dsh-session-session-444556ef-…-1797298222433.zip`（15252 字节） |
| TC-073 | npm 镜像切换（真机） | 切到其它源再切回 | 通过 | 点「切换」后界面与 `/npm/mirrors` 接口都变为 `yarn`（current:true）；再用 `mirror-use` 切回 `npm`，接口确认当前源为 npm |
| TC-074 | 依赖修复诊断（真机） | 诊断返回可修复条目 | 通过 | `dependency-repair/diagnose` 返回 `available:true` 与 4 条 `pipe-union` 范围条目，profileDirectory 指向 `/vol2/@apphome/fn-deepseek-harness/profiles/web` |

## 说明

- 本地通过不等于真机验收完成；TC-021、TC-022 必须在用户通知后执行并回填证据。
- TC-020 的本地 profile 清理仅删除 `.dsh/profiles/web` 中主分支不存在的 `@tnnevol/dsh-connector`（已备份到 `tmp/profile-web-package.json.bak`）；测试后 fnOS 插件已切回停用、智能搜索已恢复开启。
- 三个三方插件（`dsh-subagent-codex`、`dsh-mcp-connector`、`dshmarket`）的兼容性警告属 profile 内既有安装，需按[发布流程](/build/release)在真实基线上升级或授予精确版本豁免；不影响本仓库七插件与应用的适配结论。