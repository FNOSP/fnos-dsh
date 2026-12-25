---
id: FNOS-084
title: FNOS-084 DSH 0.3.0-rc.5 基线升级测试用例
description: 验证 DSH 0.3.0-rc.5 运行基线、安装与插件声明、必要接口适配、全量包级回归与 FPK 产物，以及本地 DSH Web、开发态 DSH Desktop 六个非 fnOS 插件和真实 fnOS NAS 升级部署与 fnOS 插件验收。
requirement: /requirements/FNOS-084-dsh-030-rc5-adaptation
plan: /plans/PLAN-FNOS-084-dsh-030-rc5-adaptation
status: 通过
owner: tnnevol
targetVersion: 11.0.0
lastVerified: 2026-12-25
verifiedAt: 2026-12-25
---

# FNOS-084 DSH 0.3.0-rc.5 基线升级测试用例

> 关联需求：[FNOS-084 DSH 0.3.0-rc.5 基线升级](/requirements/FNOS-084-dsh-030-rc5-adaptation)；关联计划：[PLAN-FNOS-084](/plans/PLAN-FNOS-084-dsh-030-rc5-adaptation)。

## 测试范围与需求分析

被测对象为仓库运行与打包基线、应用安装回调、七个入库插件的兼容声明、实际受影响调用面，以及从 rc.2 升级后用户在 DSH Web、DSH Desktop、真实 fnOS NAS 上可观察的行为。关键风险是累计三个预发布版本可能改变客户端、Remote、工具契约或安装期补丁；只改版本号或单测不足，必须验证真实加载和交互。开发机不执行 fnOS 插件功能测试，其结论只取真实 NAS。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-084-01 | 三段 catalog、安装常量、七插件双声明、Node 门槛、锁/CLI | 漏改承载处、旧值残留、Node 门禁漂移、`allowBuilds` 布尔值被覆盖 |
| FNOS-084-02 | 上游契约影响、必要适配、全量类型/单测/静态、安装锚点 | 未识别接口变化；无依据兼容层；安装回调找不到补丁锚点 |
| FNOS-084-03 | DSH Web 六个非 fnOS 插件、真实会话/搜索、桥接与主题 | profile 串用、旧产物、开关反复请求、外部额度/网络限制 |
| FNOS-084-04 | 上游开发态 Desktop 六个非 fnOS 插件及 Web 差异 | 继承个人 profile、壳版本陈旧、`link:` 解析 catalog、双端争用会话 |
| FNOS-084-05 | x86 FPK 内容、CLI 预演与正常升级、真实 NAS fnOS 插件 | 随包旧基线、版本不一致、应用未就绪、升级数据丢失、通过 SSH 写设备 |
| FNOS-084-06 | 九语言与清单、文档/索引/侧栏、独立版本提交与本地 tag | 过度承诺、失效链接或 Vue 插值、版本档位不正确、误推送/误发布 |

## 测试环境

| 对象 | 目标环境 | 执行方式 |
| --- | --- | --- |
| 基线、接口适配单测与静态守卫 | 开发工作区 | Node.js `24.23.0`、pnpm `11.16.0`；仓库内安装与调用 CLI，命令/结果在执行结果回填 |
| 文档与打包 | 文档站构建环境、FPK 构建环境 | `pnpm run build -- --docs`、FPK 构建、`check --all`、差异检查 |
| 六个非 fnOS 插件 | DSH Web、DSH Desktop | Web 用仓库入口与项目 `.dsh`、约定端口 8070；Desktop 用上游 `fork-pj/deepseek-harness` 开发态，由 `DSH_DESKTOP_APP_DIR` 指定，项目 `.dsh/profiles/desktop`、CDP 9333；开发机不验收 fnOS 插件功能 |
| 应用升级、网关、fnOS 插件与数据保留 | 真实 fnOS NAS | 用户指定 `http://192.168.0.19:5666/`；包内 fnos-cli 读取/预演、应用中心正常升级、浏览器 iframe/网关交互及只读证据；实际设备版本与架构以执行记录为准 |

## 测试用例

### FNOS-084-01 运行基线与声明

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-084-01 | FNOS-084-01-AC-01 | 基线改动已落盘 | 核对工作区默认 catalog、`catalogs.dsh`、`minimumReleaseAgeExclude` 的 DSH 条目均为 `0.3.0-rc.5`，无旧基线残留，`allowBuilds` 与改动前一致 | 通过：默认 catalog 与豁免 394 条由现有改写器推进到 rc.5；`catalogs.dsh` 多包条目均为 rc.5；`allowBuilds` 与 HEAD 深度一致 |
| TC-084-02 | FNOS-084-01-AC-01 | 安装回调已更新 | `DSH_VERSION=0.3.0-rc.5`、`DSH_MIN_NODE_VERSION=24.22.3`；`bash -n` 通过；安装脚本与签名策略未放宽 | 通过：常量实读一致；语法检查退出码 0；未改审批、权限或签名策略 |
| TC-084-03 | FNOS-084-01-AC-01 | 七插件已同步 | 七个 `package.json#engines.dsh` 与 `compatibility.json#dshPluginApi.version` 均为 rc.5，Node 引擎和兼容包列表与上游核实一致，旧基线无残留 | 通过：七包十四处声明同 rc.5、Node 门槛不变；审计确认公开导出/必填字段未破坏；兼容清单增补会话控制器用于类型解析 |
| TC-084-34 | FNOS-084-01-AC-03 | 私有预设声明已同步 | `packages/dsh-fnos-fpk-preset/package.json` 的 `engines.dsh=0.3.0-rc.5`、Node 范围不变、不随 FPK 打包；预设配置、安全边界与技能守卫通过 | 通过：定向 `node --test tests/*.test.mjs` 6/6；仅改声明，未扩打包范围；最终 FPK 内嵌核验见 TC-084-25 |
| TC-084-04 | FNOS-084-01-AC-01 | 依赖已重装 | `pnpm install` 成功；仓库 `dsh --version` 输出 `0.3.0-rc.5`，直接依赖与锁一致，Node 满足引擎 | 通过：Node v24.23.0，仓库 CLI 输出 `0.3.0-rc.5`；锁文件无 DSH rc.2 条目，cordis/schemastery 对齐后重装成功（第三方 peer 仍有警告，未放宽为产品缺陷） |

### FNOS-084-02 契约核实、适配与全仓验证

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-084-05 | FNOS-084-02-AC-01 | 上游检出在 rc.5 | 对 rc.2→rc.5 的发布、公开导出、实际调用面与兼容加载规则逐项审计；每个已证实/不适用结论附源码、diff 或提交依据；真实不兼容进入修复 | 通过（契约核实）：rc.2→rc.5 为 91 个非合并提交/742 文件（含版本行）；未发现七插件直接公开导出被删或新增必填字段；审批/问题可选属性、超时内部改写、可选 Shell 描述与 CUA/窗口指南未影响调用面；不新增无关兼容分支。契约登记及计划 BUG 见下 |
| TC-084-06 | FNOS-084-02-AC-01 | T01/T06 完成 | 确认有变化时，相关适配回归与对应包 typecheck 通过；无需适配项有证据，无未证实兼容分支 | 通过（本地）：仅补齐会话控制器类型声明/兼容登记及 vendor 范围；未改上游生成声明或业务公共接口。12/12 typecheck、fnOS 81 文件 1201 条与最终全仓回归通过；真实 NAS 运行差异留在 TC-084-35 |
| TC-084-07 | FNOS-084-02-AC-02 | 依赖及源码适配完成 | 全仓 `turbo run typecheck`、`turbo run test` 通过，记录实际任务/文件/用例计数；改动文件 ESLint 无错误 | 通过：typecheck 12/12（3 缓存、9 执行）；`turbo run test` 26/26、12 个含 Vitest 输出的包共 242 文件 2951 条全部通过；预设 node:test 6 条；ESLint 退出码见执行结果 |
| TC-084-08 | FNOS-084-02-AC-02 | 代码与资料可检查 | `check --all`、`build --docs`、`git diff --check` 通过，SDD/i18n/文档无错误，工作区无意外产物 | 本地最终资料与全量检查结果见下方“最终收口与证据”；版本命令按回填后资料再次执行相同检查 |
| TC-084-09 | FNOS-084-02-AC-02 | rc.5 依赖已安装 | 解包/查看已发布 `@deepseek-ai/dsh-attachment-local@0.3.0-rc.5` 产物，三处补丁锚点各命中一次；主题启动脚本 `preference` 形态存在；变化时已修复并重验 | 通过（产物锚点）：实际安装 rc.5 的 attachment-local `lib/index.js` 三处锚点各 1 次，无 fallback；上游 ui-theme 的 `const preference = ...` 匹配主题替换器，主题单测通过；真实安装执行仍待 TC-084-26/27 |
| TC-084-35 | FNOS-084-02-AC-01 | rc.5 类型检查已发现 fnOS `ctx.sessions` 声明缺失 | `dsh-fnos` 的产品源码引入会话控制器 `/client` 类型并显式声明 peer/dev，兼容清单登记；定向类型检查、单测与基线守卫通过；真实 NAS 走查 `/fn` 目录/文件引用插入与取消，功能保持一致 | 本地类型修复通过（BUG-01）：产品两入口补规范类型导入，显式 peer/dev 及兼容/契约守卫；未在开发机执行 fnOS 功能；真实 NAS `/fn` 行为待 TC-084-27～30 补证 |
| TC-084-36 | FNOS-084-02-AC-03 | rc.5 类型检查暴露 Remote 的 desktopFiles 类型增强未合并 | 对齐上游 vendor 到 cordis 4.2.1/schemastery 3.20.1 并重装；锁文件无同包旧版本，fnos/failover-search/midscene 及 Codex 实际解析版本正确；12/12 typecheck、相关单测与基线守卫通过，并在双客户端验证 Remote 包装、搜索开关与 Schema 表单 | 本地通过（BUG-02）：锁无 cordis 4.2.0/schemastery 3.20.0 条目，插件实际解析 cordis 4.2.1/schemastery 3.20.1；双客户端真实搜索开关/Schema 表单及内置插件详情可用，无插件加载异常；仅 host webserver 的 Remote 路由已由 Web 认证首页验证 |

### FNOS-084-03 DSH Web

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-084-10 | FNOS-084-03-AC-01 | 本地产物与 Web profile 就绪 | 仓库入口启动 Web，核对实际版本 rc.5、`DSH_HOME` 指向仓库 `.dsh`、带认证 URL 可访问；六个非 fnOS 插件加载正常，无旧产物或兼容拒绝 | 通过：项目 `.dsh` 启动 Web 于 8070；认证 HTML `__DSH_BOOT__.release.version=0.3.0-rc.5`，插件页显示七插件，六个非 fnOS 卡片均可打开，页面异常 0。测试 profile 的旧 rc.2 官方三方扩展已升 rc.5，未改交付源码 |
| TC-084-11 | FNOS-084-03-AC-01 | Web 已启动 | 打开六个非 fnOS 插件详情/配置，核对账号/模型目录、设置与状态错误；亮暗主题核对可读性，不可用外部能力留真实证据 | 通过（可用项）：七插件详情逐一展开；Card 显示 `10.2.1 / 运行中`，无加载失败；Codex 已登录，OpenCode 套餐/目录可见，Failover 有两账号条目，Midscene/Semi 正常；ZCode 无套餐记录/回退清单作为外部账号限制；亮色首屏及 Semi 暗/亮往返核对有截图 |
| TC-084-12 | FNOS-084-03-AC-01 | OpenCode 模型可用 | 用 OpenCode 新建会话发送简短确定性输入得到一致回复，核对流式/用量；模型不可用时保留真实错误并覆盖目录与其他功能 | 通过：真实编辑器输入 `请只回复一行：RC084_WEB_OK`，页面最终“已完成，用时 6 秒”，回复内容匹配；约 34K tok、1 轮 1 步；浏览器执行上下文无 pageerror |
| TC-084-13 | FNOS-084-03-AC-01 | Codex/ZCode 详情可打开 | 核对 Codex 全局模型菜单、ZCode 账号/模型目录与刷新；外部额度/配置限制只程实记录，不冒充真实会话通过 | Web 部分通过：Codex 全局选择器实际展开并看到 `GPT-6-Luna`、`GPT-5.6-Luna`；ZCode 显示“额度接口未返回任何套餐记录”“回落到内置模型清单”及 GLM-5.3-Flash/GLM-5.2/GLM-5-Turbo；额度受外部账号限制。Desktop 端的真实刷新见 TC-084-20 |
| TC-084-14 | FNOS-084-03-AC-01 | 搜索配置可用 | 两次点击 Failover Search 开关并核对标签/响应翻转、无 `/toggle` 风暴；真实 web_search 经插件返回带来源结果，出网/额度失败另列 | 通过：智能搜索开关开→关→开且稳定，每次点击仅 `POST /plugins/dsh-failover-search/toggle-set` 1 次、等待 2.5s 无重复；真实会话经 web_search 完成约 20.6s，返回官方 GitHub Release、GitHub API、npm 三个来源（1 轮 3 步，显示约 108K tok） |
| TC-084-15 | FNOS-084-03-AC-01 | Midscene 桥接实际端口确定 | 查询 `/v1/health`、`/v1/models`；有测试配置时核对受控桥接请求，不输出密钥；未启用时记录实际端口/错误 | 通过：Web 实际监听 127.0.0.1:8805；`/v1/health` HTTP 200/status ok，`/v1/models` 200 且 16 项含三提供方；真实 `POST /v1/chat/completions` 200，回复 `RC084_WEB_BRIDGE_OK`、finish_reason stop，87 tokens；未泄露接入密钥 |
| TC-084-16 | FNOS-084-03-AC-01 | Semi UI 总览可访问 | 组件页渲染；真实点击主题，暗/亮往返后核对 `theme-mode`/样式与日志；有动画时等待过渡结束 | 通过：会话头部真实进入组件总览，Button 等组件目录与演示已渲染；真实切亮→暗→亮，`theme-mode` light/dark/light、body 背景 rgb(255,255,255)/rgb(21,21,23)/rgb(255,255,255)，按钮标签回原值，页面错误 0 |

### FNOS-084-04 DSH Desktop

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-084-17 | FNOS-084-04-AC-01 | Web 已退出，开发态 Desktop 依赖就绪 | 用项目 `.dsh`、上游源码检出、CDP 9333 启动开发态 Desktop；核对实际 rc.5、profile 和隔离用户数据，六个非 fnOS 插件加载 | 通过：上游开发态壳由本检出构建并启动（进程命令为检出 `.desktop-build/development/Harness Dev.app`），`__DSH_BOOT__` 报 `0.3.0-rc.5-42235f1-dirty`；项目 `.dsh`/隔离 userData 路径实读确认，8070 已释放；六插件实体测试副本与仓库产物 `10.2.1/rc.5` 一致，卡片全部列出 |
| TC-084-18 | FNOS-084-04-AC-01 | Desktop 已运行 | 六个非 fnOS 插件详情展示正常，核对版本、账号/模型/设置；不出现加载异常；亮暗主题下核对可读性 | 通过：六个非 fnOS 详情均 `10.2.1`、“运行中”，无页面/加载异常；Codex 已登录、OpenCode 账号与目录可用、Midscene/Semi 运行、ZCode/额度回退限制真实保留；Desktop 暗/亮字体和宿主主题样式可读（计算值变化见 TC-084-23） |
| TC-084-19 | FNOS-084-04-AC-01 | Desktop 会话可用 | CDP 真实输入到新会话，发送简短确定性请求，用可用模型取得回复并核对流式/用量；额度等外部错误如实记录 | 通过：使用 OpenCode 模型真输入 `请只回复一行：RC084_DESKTOP_OK`，界面最终“已完成，用时 6 秒”，回复匹配；约 28K tok、缓存命中 0%、1 轮 1 步；CDP 输入，不注入硬件级键鼠；会话保留在项目 `.dsh` |
| TC-084-20 | FNOS-084-04-AC-01 | Desktop 模型入口就绪 | 核对 Codex 全局模型菜单、ZCode 模型/额度及切换、OpenCode 选择/搜索或目录；外部不可用项保留状态 | 通过（可用功能）：Codex 全局模型级联实测展开，列出 `GPT-6-Luna` 与 `GPT-5.6-Luna`；ZCode 点刷新仅一次 `GET /plugins/dsh-zcode/catalog/refresh` 返回 200，保留未返回额度记录与回退三项 GLM 的提示；选择器显示当前 DeepSeek V4.1 Flash 1214 · go 和推理强度 Default；未把 ZCode 回退菜单当真实套餐额度 |
| TC-084-21 | FNOS-084-04-AC-01 | 搜索配置与网络情况明确 | 两次点击 Failover 搜索开关，状态翻转且无重复 `/toggle`；进行真实来源搜索，失败保留确切错误并区分环境 | 通过：开关开→关→开，每次仅 1 次 `POST /plugins/dsh-failover-search/toggle-set`、等待 2.5s 无重复；真实 web_search 约 14.0s 完成，页面“已完成，用时 12 秒”、回复区分官方 `deepseek-ai/deepseek-harness` 来源和第三方镜像 `EIGHTfs/DeepSeekHarness-NAS`，显示两来源链接/约 58K tok、1 轮 2 步 |
| TC-084-22 | FNOS-084-04-AC-01 | Midscene 实际端口可读 | 核对 Desktop 下 `/v1/health`、`/v1/models` 及有配置时的受控回复；不把 Web 的桥接结果移到 Desktop | 通过：本机实例实际监听 127.0.0.1:8789（Web 的 8805 已关闭）；`/v1/health` 200/status ok/port 8789，`/v1/models` 200/16 项；真实 `POST /v1/chat/completions` 200，`RC084_DESKTOP_BRIDGE_OK`、finish stop、85 tokens；未回显凭据 |
| TC-084-23 | FNOS-084-04-AC-01 | Semi UI 在 Desktop 打开 | CDP 真实点击暗/亮，核对主题状态与样式往返；不注入硬件级键鼠 | 通过：从已完成会话头部打开 Semi UI 总览并渲染 Button 演示；点击主题亮→暗→亮，`theme-mode` light/dark/light、主题背景 token `#fff/#151517/#fff`、计算文字色与样例文字色随主题变化后恢复；Desktop body 背景透明属宿主样式，首轮断言误取 body 背景已纠正并复验 |
| TC-084-24 | FNOS-084-04-AC-01 | Desktop 走查结束 | 恢复测试开关/临时状态、仅按上游检出路径关闭本次开发态进程并核对 CDP/宿主端口释放；不触碰发行版壳 | 通过（仅本地测试环境）：结束本次由上游检出启动的 Electron 进程树后，9333、8789（以及 8070/8805）均未监听；Web/Desktop 搜索开关恢复开启、主体默认亮色、测试适配模型为 OpenCode；候选用户 profile/发行版壳未修改；测试前 profile 备份在忽略区；会话/证据记录保留供复核 |

### FNOS-084-05 真实 NAS 部署

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-084-25 | FNOS-084-05-AC-01 | x86 FPK 构建完成 | 产物名含当前版本和 `dsh-0.3.0-rc.5`；核对 manifest 与实际内嵌 `/bundled-dsh-plugins/@tnnevol/*.tgz` 的包版本/引擎；排除旧产物错装 | 通过：独立版本 `f97fb66a` 后构建 `fn-deepseek-harness-x86-v11.0.0-dsh-0.3.0-rc.5.fpk`（1,529,330 字节，SHA-256 `61a889…f3b88`）；外层 manifest 为 11.0.0/x86 且签名成员齐全；内层 `app.tgz` 的 published 清单仅 `@tnnevol/dsh-fnos@11.0.0`，唯一 `bundled-dsh-plugins/@tnnevol/dsh-fnos.tgz` 与工作区预打包件 SHA-256 一致、插件 `engines.dsh`/兼容版本 rc.5、host/client 文件齐全；见 [最终 FPK 核验](/validation/FNOS-084-release-11.0.0-fpk-2026-12-24) |
| TC-084-26 | FNOS-084-05-AC-01 | 指定目标已认证、产物为最终版 | 记录升级前版本及保留事实；核对目标、版本、产物与影响，按授权正常安装；应用中心详情版本 `11.0.0` 且运行 | 通过（实际路径变更）：原 CLI OAuth 未完成，未执行 CLI dry-run 或写入；用户明确要求 Chrome MCP 从电脑上传后，核对 `192.168.0.19:5666` 应用中心旧版 10.1.33、安装位置存储空间2、展示最终 FPK（原产物 1,529,330 字节/哈希不变）。原生 `.fpk` 选择器上载并进入“服务配置”，保持存储空间2/npm 官方源，下一步后从“更新中 25%→35%→55%→100%”；09:28:52 CST 任务 status=2、弹窗消失，应用中心接口为 11.0.0/running。没有卸载清空、SSH 写或使用旧版/错误架构包；见[真机验收](/validation/FNOS-084-nas-release-11.0.0-2026-12-25) |
| TC-084-27 | FNOS-084-05-AC-01 | NAS 升级完成且壳就绪 | 经真实 NAS 页面/网关确认 `__DSH_BOOT__.release.version=0.3.0-rc.5`、设置显示同版本、日志无阻碍服务异常；随包/已装七插件为 `11.0.0` | 通过（应用与 fnOS 随包插件落点）：旧页提示服务 rc.2→rc.5，刷新及实际 DSH iframe 的 boot/version=rc.5、commit2166715，设置页同为 rc.5；真实 installed API 目标 `@tnnevol/dsh-fnos@11.0.0 bundled:true enabled:true`，其它六项非 bundled、未声称在 NAS 逐项重验；runtime/info `platform:fnos`、端口 33771，日志实际返回并持续显示 200 记录。旧会话/工作区/六项授权仍显示，应用中心仍 running。无已确认的 rc.5 安装阻塞；未读 NAS 全量系统日志、API 空文本不作异常结论 |
| TC-084-28 | FNOS-084-05-AC-02 | NAS iframe 中 fnOS 插件可操作 | 真实走查 fnOS 主题跟随与切换、首屏来源/缓存；对照既有配置/数据在升级后可用；不把开发机结果外推 | 通过：应用中心打开真实 iframe，初始 data-ds-theme-source=system/light、白底深字，与宿主亮模式一致；在 fnOS 文件管理的主题壁纸真实点暗模式，运行中 iframe 不刷新即变 dark、背景 `rgb(21,21,23)`、字色变浅、source 保持 system；恢复跟随系统时 OS 实际 prefers dark，两边同步 dark，再按测试前选择点亮模式，两边恢复 light，弹层选择亮模式、fnOS 值 10，关闭主题弹层。独立网关页的 DSH 深→浅→深→system 仅补充 DSH 偏好，不当宿主实时验证。证据见[真机记录](/validation/FNOS-084-nas-release-11.0.0-2026-12-25) |
| TC-084-29 | FNOS-084-05-AC-02 | fnOS 设置入口可见 | 独立页/iframe 中打开飞牛设置代表入口（运行、日志、插件管理等），核对授权目录、运行数据与操作入口仍可用；不重复无关全量验收 | 通过（代表入口）：iframe 底部飞牛 OS→飞牛设置真实打开插件 dsh-fnos-config-dialog，五项导航授权目录、工具箱、Web 参数、运行、日志；授权目录保留两用户目录与四共享目录及嵌套页面“打开”，看到保留的 Leaves/Files、fnos-fpk 所在存储空间2条目。运行页真实端口33771、NAS 应用网关、进程3059126、采样读数和图表；日志页实时加载全部/200条/自动刷新，有当前 fns-runtime 请求200连续刷新。Web参数只读核对 host/port/TLS、editable，未保存或覆盖镜像/代理，未宣称其它未执行设置全通过 |
| TC-084-30 | FNOS-084-05-AC-02 | 有真实会话且 fnOS 菜单可用 | 验证「复制 Session ID」与当前会话一致，触发会话日志导出得到 ZIP 或下载反馈；必要时只读取日志佐证，输出不含凭据 | 通过（按得到 ZIP 或下载反馈判据）：对真实既有会话菜单点复制 ID 得到“Session ID 已复制”，44 字符 `session-…` 格式并与导出首条 `id` 完整相等，文档无原始 ID。独立网关页「更多操作→下载 Session 日志→导出到电脑」真实点击，出现“Session 导出已开始下载”、官方 `/api/session.export` 请求；Chrome 下载临时文件20,683字节，ZIP CRC通过，仅含 `session.v4.jsonl` 67,449字节、22条可解析，ID核对未输出。观察至10:02仍 `.crdownload`，最终改名未确认，作为非阻断浏览器收尾观察，不删除/改名或误称下载已最终命名；服务端/下载内容实际可用，非确认产品缺陷 |

### FNOS-084-06 资料与版本收尾

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-084-31 | FNOS-084-06-AC-01 | 实现/验收结论已定 | 九语言 `desc`/`changelog`、应用清单与用户文档准确描述 rc.5 基线、版本和仍可用能力；历史记录未回改，i18n/文档构建通过 | 本地通过（最终赋值前）：九份 locale 的 desc 单向改为 rc.5 并更新本次基线与兼容说明更新日志（其余历史能力描述保留）；应用文档/版本说明/插件 README 基线同步；i18n 与 docs 构建见最终收口。版本赋值由随后的本地版本命令完成 |
| TC-084-32 | FNOS-084-06-AC-01 | 三端验收完成 | 回填本测试文档结果、Bug、结论，追加真实 NAS 验收记录，更新需求/计划/索引；环境限制不等于全部通过 | 通过：本测试文档追加真机结果、无确认的需求阻塞缺陷与环境边界；新增[真机验收](/validation/FNOS-084-nas-release-11.0.0-2026-12-25)并登记 validation/需求/计划/测试索引，需求与计划 completed、测试通过。仅本地文档另提交，不改版本/tag、不推送/发布；文档和 i18n 检查以本地命令回执为准 |
| TC-084-33 | FNOS-084-06-AC-02 | 功能与资料已提交、工作区干净 | 版本命令推进 `major --baseline 0.3.0-rc.5`；核对应用/七插件/随包清单/文案为 `11.0.0` 且基线 rc.5；功能与版本提交分离，本地 tag 指向版本提交；无 push/publish | 通过：功能提交 `61fdeca1` 后，在干净工作区执行 `pnpm run version -- major --yes` 产生独立 `f97fb66a chore: release v11.0.0`（目录版本升级与基线已先改；`--baseline` 等值守卫会拒绝重复改写）；附注本地 tag `v11.0.0` 指向该版本提交，32 个版本/命令同步文件；应用/七插件/随包清单/文案为 11.0.0；远端跟踪仍 `02868956`，无 bash push/publish；最终资料回填另本地提交不移动 tag |

## 测试执行结果

**本地阶段结果**（执行日期 2026-12-24，基于候选提交前的最终源码/资料）：

- **依赖与基线**：重装 rc.5 依赖退出码 0；仓库 CLI `0.3.0-rc.5`。项目对齐 cordis `~4.2.1`、schemastery `~3.20.1` 后锁文件无同包旧次版本；安装输出的部分第三方 peer 策略警告保留，不声称“零警告”。
- **类型/单测**：`pnpm run typecheck` exit 0，12/12 个任务（3 cached、9 executed）；`pnpm run test` exit 0，26/26 个任务成功（25 cached、1 executed），12 个测试包的实际已跑/回放输出共 **242 个测试文件、2951 条用例全部通过**：CLI 19/184、fnOS 81/1201、fnos-gateway 37/269、semi-ui 5/21、e2e-kit 2/56、plugin-kit 2/19、midscene 12/211、semi-ui-showcase 2/39、codex-auth 22/139、failover-search 23/241、opencode 21/400、zcode 16/171。私有预设 `node --test` 6/6。最终日志在 `tmp/fnos084-final-typecheck.log`、`tmp/fnos084-final-tests.log`、`tmp/fnos084-final-preset-test.log`；首次失败日志保留仅用于问题追溯，未替代最终结果。
- **系统测试与静态**：改动 TS 文件及文档配置 ESLint exit 0；基线定向复测 CLI 184 条通过。最终 `check --all`、`build --docs`、`git diff --check` 结果见下节。全仓首轮测试中曾因并行 build 读到惰性产物出现 failover-search artifact 失败，重新构建后该包 241 条及最终全仓测试均通过，属于执行编排问题。
- **真实交互证据（本地）**：开发机项目忽略区实测产物在 `tmp/fnos084-evidence/`：`web-detail-*.json`、`web-chat.json`、`web-toggle-count.json`、`web-search-real.json`、`web-semi-theme.json`；Desktop 的 `desktop-details.json`、`desktop-chat.json`、`desktop-toggle-count.json`、`desktop-search-real.json`、`desktop-semi-theme-styles.json`、`desktop-bridge-{endpoints,call}.json`、`desktop-codex-global.json`。截图与未脱敏的本地测试日志只保留在忽略目录；文档/提交只引路径、状态与脱敏事实，不写测试凭据或账号信息。
- **外部限制**：ZCode 的额度接口未返回套餐记录，页面真实提示并回落 GLM 内置清单；未验证该账号套餐权益或 ZCode 推理。由于该限制，真实会话使用可用 OpenCode 通道，Codex 验证全局模型菜单/目录，Midscene 验证真实本地桥接及模型回复；failover-search 的真实来源搜索已返回、未把“开关翻转”等同“联网搜索成功”。

| 类别 | 通过 | 失败 | 阻塞 | 未执行 |
| --- | --- | --- | --- | --- |
| 基线、适配与仓库检查 | TC-01～09、25、31、33、34～36；最终检查见下节 | 0（已知测试环境问题均已纠正） | 0 | 0（真实安装期运行行为归于 NAS 用例） |
| DSH Web | TC-10～16；ZCode 额度受外部限制 | 0 | ZCode 真实套餐额度/推理（外部账号，不影响已验入口） | 0 |
| DSH Desktop | TC-17～24；ZCode 额度受外部限制 | 0 | ZCode 真实套餐额度/推理（外部账号，不当作真实会话） | 0 |
| 真实 fnOS NAS | 0（最终 FPK 本地产物核验已列 TC-25 通过，非设备验收） | 0 | TC-26～30：等待 `fnos084` 授权；安装前只读核查/dry-run 未开始 | TC-26～30 在认证、产物展示/授权后执行 |

## Bug 记录

| 编号 | 发现与原因 | 处置与证据 | 状态 |
| --- | --- | --- | --- |
| BUG-01 | 首次全仓 typecheck，`dsh-fnos` 缺少 `ctx.sessions` 类型（3 处），间接类型增强不足 | 显式 `api-session-controller` peer/dev、两处规范 `/client` 类型导入、compat 清单及守卫；fnOS 包 81 文件 1201 条及最终全仓通过 | 本地类型修复关闭；真实 `/fn` 运行回归待 TC-084-28～30，不预判通过 |
| BUG-02 | 补会话类型后 `ctx.remote.desktopFiles` 缺失；规范 `/remote` 声明实际存在，但项目 cordis/schemastery 落后于 rc.5 vendor，双副本使类型增强未合到运行时 Context | catalog 对齐 `~4.2.1` / `~3.20.1`（含 codex-peer）并重装；检查锁和直接使用方实际解析版本，typecheck 12/12、fnOS 包通过 | 本地修复/复验关闭：双客户端真实加载/搜索/桥接/主题运行，未发现 Context/Schema 被旧副本破坏；NAS 真机安装期仍随 TC-084-26/27 |
| BUG-03 | 全仓 test/check 首轮各命中 CLI 旧范围守卫，要求 cordis `^4.`、schemastery `3.`，拒绝新 vendor 范围 | 更新旧守卫到对齐后的范围并添加锁文件旧次版本残留断言，最终 CLI 184 条与全量检查通过 | 已修复并回归关闭 |
| BUG-04（测试守卫误报） | FNOS-080 历史 `log-auto-refresh.spec.ts` 把当前发布日志与旧批次「自动刷新」说明绑定；本次按实际更新内容替换后，最终 `check --all` 的 fnOS 检查 1200/1201、1 条失败 | 将该项更新为守卫当前九语言日志包含 rc.5、不含 rc.2、长度与单条格式及非中文发布日志禁用品牌词；保留插件多语言功能说明/主题守卫。曾临时加宽 desc 品牌断言，定位旧 desc 一直含平台括注且非本次范围，已收窄回原契约；定向该文件/整包 81 文件 1201 条通过 | 已修复并复验，不改变产品运行时/品牌文案 |
| BUG-05（测试时序误报，两条） | 最终并发全仓 `test`/`check --all` 分别在既有 FNOS-076 与 FNOS-051 路由测试遇到单条失败：Web 参数异步保存只固定等 160ms（真实派发延迟 80ms + 并发负载），网关前缀并发写盘测试未等注册时 fire-and-forget 的空镜像写完就检查 `.tmp`；产品源码未变，两用例均先重复单跑通过 | `web-config-routes.spec.ts` 用最长 2s 的有限轮询等实际套接字请求，保持立即 0 请求和转发内容断言；`gateway-proxy-route.spec.ts` 先等待空镜像落盘再并发射两个 PUT，仍断言无临时文件、无覆盖/丢失；定向 14/14、并发用例单文件 19/19 连续 5 次及最终全仓通过，未跳过或收紧超时/隐藏产品写盘 | 已修复并最终顺序回归关闭 |

其他测试驱动/检查脚本问题（非产品 Bug）：首轮插件走查因脚本未逐项回导航超时；首次 Desktop 搜索脚本未退出 Semi UI 总览遮罩；Desktop 主题首次误取透明 body 背景；归档核验脚本先后误加 app/ 前缀与错误筛选前导斜杠。均按实际 DOM/归档成员修正后重验；曾并行 build 读产物造成 failover-search 误报，改用顺序执行通过。保留日志区别真实失败与实际验证。

## 测试结论

**最终通过（需求范围，2026-12-25）。** 本地实现、仓库类型/单测/预设/文档、本地 DSH Web 与上游开发态 Desktop 六个非 fnOS 插件核心实测，以及最终 x86 FPK 产物核验已通过。用户改用 Chrome MCP 后，通过真实 NAS 应用中心从电脑上传最终 FPK，正常升级/运行版本、随包 fnOS 插件、保留数据/授权以及真实 iframe 主题动态往返、设置运行日志、会话 ID/日志导出均取得证据；TC-26～30 按各自判据通过。ZCode 外部套餐额度（本地阶段）继续单列；fnOS 未覆盖的工具箱各项/其它设置项、全量 NAS 日志和浏览器日志临时名收尾未声称完成。浏览器可读 ZIP 已实测、最终改名保留为非阻断观察；无已确认的本需求真机缺陷或未解决阻塞。真机原文和敏感值不纳入提交；验收见[2026-12-25 真机记录](/validation/FNOS-084-nas-release-11.0.0-2026-12-25)。

## 最终收口与证据

- 本地/上游验收记录见 [FNOS-084 本地与上游 rc.5 实测记录](/validation/FNOS-084-rc5-local-2026-12-24)（仅开发工作区与项目忽略区证据，非真实 NAS 记录）。
- **本地版本与最终 FPK 回执**：功能提交 `61fdeca1`，独立版本提交 `f97fb66a`，附注标签 `v11.0.0` 指向版本提交；最终 FPK x86 1,529,330 字节，SHA-256 `61a889…f3b88`；外层 11.0.0/x86、带签名成员，内嵌唯一插件 tgz SHA-256 与工作区 11.0.0/rc.5 打包产物一致；细节与未执行的真机步骤见 [Final x86 FPK 核验记录](/validation/FNOS-084-release-11.0.0-fpk-2026-12-24)。
- **最终检查回执（2026-12-24，最终守卫修复后）**：`pnpm run check -- --all` exit 0：28/28 任务全过（0 cached），SDD 82 需求/82 计划/71 测试文档、i18n 9 locale × 22 keys / 6 插件，docs 最终构建 23.64s；全部包/插件/工具链检查通过，fnOS 81 文件 1201 条。改动 TS 文件及 docs 配置 `eslint` exit 0，`git diff --check` exit 0。
- **最终顺序复核（两条测试时序修复后）**：`typecheck` 12/12、`pnpm run test` exit 0（26/26；此前同轮类型检查亦 exit 0），再执行 `pnpm run check -- --all` exit 0（28/28，26 cached）；SDD 82/82/71、i18n 9×22/6 插件、文档 final build 26.03s、各包/插件/工具链检查全通过，fnOS 81/1201；改动 TS/文档配置 ESLint exit 0、差异检查 exit 0。日志 `tmp/fnos084-handoff-typecheck.log`、`tmp/fnos084-verified-tests.log`、`tmp/fnos084-verified-check-all.log`；此前失败及单文件 5 次复现记录留在 `tmp/fnos084-handoff-*.log`、`tmp/fnos084-gw-route-covered-*.log`，未把重试当首次成功。
- **最终真机收尾（2026-12-25，仅文档回填）**：实际为 Chrome MCP 上载/更新完成、11.0.0/running、DSH rc.5、fnOS 11.0.0 bundled+enabled、保留和动态主题/运行/日志/授权/会话操作；CLI OAuth/dry-run 未执行，已注明切换为按用户 Chrome 授权的原生应用中心安装。追溯[本次真机验收](/validation/FNOS-084-nas-release-11.0.0-2026-12-25)；保留本地材料作为独立历史，不覆盖此前未认证的文件。验收后仅受管理文档变更并另本地提交，源码、版本、tag 和远端不变。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 按 FNOS-084 / PLAN-FNOS-084 登记 33 条用例骨架与环境口径；状态为执行中，未声明任何用例通过。 |
| 2026-12-24 | 基线核对补记仓内私有开发预设的引擎声明为另一独立承载点，追加 FNOS-084-01-AC-03 与 TC-084-34；不扩展为产品功能或 FPK 随包范围。 |
| 2026-12-24 | 回填候选最终源码的本地契约/回归与双客户端真实证据：Web 与桌面开发态均验证 rc.5、六插件、开关单请求、真实搜索来源及主题；修正测试驱动问题并保留真实限制；真实 NAS 未授权未执行，不下整体通过结论（该日结论现由 2026-12-25 真机追加记录接续）。 |
| 2026-12-25 | 回填真实 NAS Chrome MCP 正常升级与 fnOS 插件实测：TC-26～30 按实际结果通过并追加脱敏验收；OS 主题暗/跟随系统/恢复亮、真实 iframe 来源 system、保留授权及运行日志；会话 ID 与可读 ZIP 核对，Chrome `.crdownload` 最终改名未确认单独观察，不作为产品缺陷或通过替代。 |
