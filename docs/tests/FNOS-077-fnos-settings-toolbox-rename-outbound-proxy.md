---
id: FNOS-077
title: FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理测试用例
description: 验证飞牛设置一级菜单与内部 tab 更名为「工具箱 / 高级设置 / 插件管理 / 统一网关」及九语言同步、统一网关文案统一；验证「高级设置」出向反向代理卡片的读取/保存/清除、`$DSH_HOME/.env` 托管块写入保留其它行与 0600 权限、http(s) 代理 URL 与绕过条目校验、同源与登录态边界、继承环境提示和重启入口；包级验证，真实 NAS 待统一部署后验收。
requirement: /requirements/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy
plan: /plans/PLAN-FNOS-077-fnos-settings-toolbox-rename-outbound-proxy
status: passed
owner: tnnevol
targetVersion: 10.1.26
lastVerified: 2026-12-23
verifiedAt: 2026-12-23
---

# FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理测试用例

> 关联需求：[FNOS-077](/requirements/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy)；关联计划：[PLAN-FNOS-077](/plans/PLAN-FNOS-077-fnos-settings-toolbox-rename-outbound-proxy)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-077-01/02 | 一级菜单「插件管理」→「工具箱」；tab「工具箱/已安装插件/反代」→「高级设置/插件管理/统一网关」；九语言同步；统一网关说明包含「将三方接口自动或配置接入飞牛统一网关」并保留三行结构与示例 | 菜单与 tab 名称混淆或只改中文；语言键缺失导致回退英文；说明结构或示例丢失 |
| FNOS-077-03 | 出向代理路由与客户端服务；`.env` 托管块写入/读取/清除、保留其它 `.env` 行、原子写入与 `0600`；卡片位于高级设置、重启提示与重启按钮；继承环境提示（`overridden`）与待重启标志（`pendingRestart`）；npm 镜像源列表最多三行内部滚动 | 覆盖用户其它 `.env` 配置（API key、`DEEPSEEK_BASE_URL`）；重复追加托管块；清空配置残留代理变量；重启入口失效；错误地自动重启 |
| FNOS-077-04 | 仅接受 http/https 代理 URL；空代理地址=清除；绕过条目按行/逗号拆分、去空去重与非法条目拒绝；非法输入 400 且不写盘；GET/PUT 方法限制；默认 DSH 登录态与同源校验；代理 URL 凭据不写日志；CIDR 不支持说明 | SOCKS/非法 URL 写入导致 DSH 启动失败；错误信息或日志泄露凭据；跨源写入；非法绕过条目静默保存 |

## 测试环境

| 环境 | 用途 | 说明 |
| --- | --- | --- |
| 包级（Vitest，Node） | `outbound-proxy-env`、`outbound-proxy-routes`、客户端静态契约与九语言键、既有回归 | 本轮实际执行结果见下文用例状态与变更记录 |
| 类型检查与构建 | 插件类型检查与构建、共享包/网关回归 | 见用例状态 |
| 真实 fnOS NAS（未执行） | 升级后核对菜单/tab 与统一网关文案；保存代理并重启，观察模型请求、插件安装与代理变量生效；`.env` 其它变量保留；清除后移除代理变量 | 等待用户统一部署后验收 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 | 结果证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-077-01 | 01 | 九语言一级菜单与 tab 文案更名 | `locales.ts` 与 7 个语言文件 | 检查 `configSectionPlugins` / `gatewayProxyTabToolbox` / `gatewayProxyTabInstalled` / `gatewayProxyTabProxy` 九语言值 | 中文依次为「工具箱」「高级设置」「插件管理」「统一网关」；英文对应 Toolbox / Advanced settings / Plugin management / Unified gateway；其它语言同步；键集合完整 | P1 | 通过 | `locales.ts` 与 7 个语言文件中 `configSectionPlugins` / `gatewayProxyTabToolbox` / `gatewayProxyTabInstalled` / `gatewayProxyTabProxy` 九语言值一致；`tests/client/outbound-proxy.spec.ts` 断言中英文更名，`config-dialog.spec.ts` 类型约束九语言键完整 |
| TC-077-02 | 02 | 统一网关说明文案与三行结构 | `gatewayProxyDescription` | 检查中文源码字面量含 `\n` 转义并可拆为三行 | 第一行表达「将三方接口自动或配置接入飞牛统一网关」，三行含是什么/怎么写/举例子与 `/plugin-api/get/me` 示例；`gatewayProxyTitle` 为「统一网关」 | P1 | 通过 | `gatewayProxyDescription` 中文三行含「将三方接口自动或配置接入飞牛统一网关」及 `/plugin-api/get/me` 示例；`detail-section-ui.spec.ts`（41 条）通过 |
| TC-077-03 | 01/02 | 弹框与 tab 结构与顺序不变 | `FnosConfigDialog.tsx`、`GatewayProxyCard.tsx` | 静态断言 tab 顺序、`itemKey`、菜单分组 | 左菜单仍有五个分组；tab 顺序为 高级设置 → 插件管理 → 统一网关；原卡片与代理面板仍在各自 tab | P1 | 通过 | `config-dialog.spec.ts` tab 顺序与位置断言通过；`OutboundProxyCard` 位于 `toolbox` tab 的 `PluginIndexPanel` 之后，`outbound-proxy.spec.ts` 断言 `toolbox → installed → proxy` |
| TC-077-04 | 03 | `.env` 托管块写入、保留其它行 | 临时 DSH Home 与已有 `.env`（含 API key、注释、`DEEPSEEK_BASE_URL`） | 调用写入函数保存代理地址与绕过列表；重新读取 | 原内容逐行保留；追加带起止标记的托管块，写入 `http_proxy`/`https_proxy`/`no_proxy`；读取得到相同配置；文件权限 `0600`；重复保存只有一份托管块 | P0 | 通过 | `tests/host/outbound-proxy.spec.ts`（11 条）：保留 API key/注释/`DEEPSEEK_BASE_URL`、追加托管块、`0600` 权限、重复保存仅一份托管块、CRLF 与未闭合残块处理 |
| TC-077-05 | 03 | 清空代理地址仅移除托管块 | 同上已存在代理托管块 | 保存空代理地址 | 托管块被移除；其它 `.env` 行与注释保持；读取返回空配置；原文件其它内容不受影响 | P0 | 通过 | `outbound-proxy.spec.ts` 与 `outbound-proxy-routes.spec.ts`：空代理地址保存只移除托管块，其它行保留，读回空配置 |
| TC-077-06 | 04 | 代理 URL 与绕过条目校验 | 纯函数/路由 | 提交 `socks5://`、非 URL、缺少主机、空代理、合法 http/https（含账号密码与 IPv6）；绕过列表含 `*.corp.example.com`、`.local`、`host:8080`、`*`、逗号/换行混合、CIDR、含路径、非法端口 | 仅合法 http/https 通过；空串表示清除；合法绕过条目被拆分去重；SOCKS、无主机、CIDR、含 `/` 等非法条目被拒绝并返回字段错误 | P0 | 通过 | `outbound-proxy.spec.ts` 校验用例：合法 http/https（含账号密码与 IPv6）通过；SOCKS、缺主机、CIDR、含 `/`、非法端口被拒并返回字段错误 |
| TC-077-07 | 04 | 路由鉴权、同源与方法边界 | 注册路由到 WebServer 或桩 | 检查注册不显式放开鉴权；不可信 Origin 请求；GET/PUT 之外方法；缺少登录态（真实 WebServer） | 默认 required 鉴权；不可信 Origin 403；其它方法 405；缺少登录态 401；仅同源已登录可读写 | P0 | 通过 | `outbound-proxy-routes.spec.ts`（10 条）：不显式设置 `auth`；不可信 Origin 403；POST/DELETE/PATCH 405；真实 WebServer 下未登录 401 `unauthorized`、放行后 200 |
| TC-077-08 | 03/04 | 路由保存/读取/非法输入不写盘 | 临时 DSH Home | GET 空配置 → PUT 合法 → GET → PUT 非法 → PUT 空；检查文件内容与响应 | 空配置返回空；保存返回新配置；非法返回 400 且文件不变；清空移除托管块；响应不回传其它 `.env` 内容 | P0 | 通过 | `outbound-proxy-routes.spec.ts`：GET 空配置 → PUT 合法 → GET → PUT 非法 400 不写盘 → PUT 空清除；响应不含 `.env` 其它内容；超大请求体 413；读写失败 500 且日志不含代理凭据 |
| TC-077-09 | 04 | 继承环境代理变量提示 | 进程环境含 `HTTP_PROXY` 等 | GET 快照；核对是否回传值 | `overridden` 列出冲突变量名且快照不含代理变量值；无环境变量时为空数组；`pendingRestart` 在保存未重启时为 true、重启生效后为 false | P1 | 通过 | `outbound-proxy.spec.ts` 与 `outbound-proxy-routes.spec.ts`：快照 `overridden` 只返回冲突变量名（`HTTP_PROXY`/`ALL_PROXY`/`NO_PROXY` 等），不含变量值；`pendingRestart` 在保存未重启时为 true、重启后环境变量与保存值一致为 false |
| TC-077-10 | 03 | 高级设置「代理」卡片与保存即重启 | `OutboundProxyCard.tsx`、`GatewayProxyCard.tsx`、客户端服务 | 静态断言卡片位于 `toolbox` tab 的 `PluginIndexPanel` 之后；客户端 GET/PUT 同源路由；保存成功/失败 Toast；保存成功后同一动作调用 `restartFnosWeb`；九语言新键齐全 | 卡片标题为「代理」（九语言同步），位于「高级设置」内；无硬编码颜色与奇数字号；保存后立即重启并等待重载，不再有独立重启按钮或待重启提示；错误有可读提示 | P1 | 通过 | `tests/client/outbound-proxy.spec.ts`（11 条）：卡片位置、共享 Semi 组件与 `ToolboxSection`、无硬编码颜色/奇数字号、保存成功/失败 Toast、重启按钮调用 `restartFnosWeb`、Ctrl/⌘+S、继承环境提示、九语言键齐全 |
| TC-077-11 | 全部 | 回归、类型检查、构建与文档校验 | 工作区 | 运行插件测试、共享包测试、网关测试、类型检查、构建、`check --sdd`、`check --i18n`、`git diff --check` | 全部通过；版本推进到 10.1.26；tag 仅本地不推送 | P0 | 通过（本轮未部署、未 push） | `pnpm --filter @tnnevol/dsh-fnos test` 78 文件 1175 条通过；`@tnnevol/dsh-semi-ui` 5 文件 21 条通过；`@tnnevol/fnos-gateway` 37 文件 269 条通过；`tsc --noEmit` 通过；插件 `build` 通过；`check --sdd`、`check --i18n`、`git diff --check` 通过；版本提交推进到 10.1.25（版本提交另见版本记录） |
| TC-077-12 | 03 | 真实 NAS 验收 | 真实 fnOS NAS，统一部署 10.1.24 / 10.1.26 后 | 升级应用；打开飞牛设置核对菜单/tab 与统一网关文案；保存代理并重启；检查模型请求、插件安装日志、进程代理变量；清空保存并重启 | 菜单/tab 名称正确；重启后代理生效、模型请求与插件安装经代理；清理后代理变量移除且 `.env` 其它内容保留 | P0 | 通过（真机；真实外网代理连通未实测） | 10.1.24 经应用中心「手动安装 → 从电脑上传」从 10.1.23 升级到 10.1.24（产物 1,528,417 字节，SHA-256 `11b3d2f7…`），核对菜单「工具箱」、页签「高级设置/插件管理/统一网关」、npm 列表 7 源 180px 三行内部滚动（scrollTop 0→248）、代理保存 Toast/待重启提示/重启按钮与接口读写。10.1.25（产物 1,528,685 字节，SHA-256 `82246722…`）经应用中心从 10.1.24 升级后复验：保存 `http://127.0.0.1:7890` + 两条绕过条目，重启 DSH Web（202 gateway-restart，短暂 502 后 200）后 GET `overridden: []`、`pendingRestart: false`，卡片回填保存值且不再显示待重启提示/重启按钮；清空保存并重启后 GET `config.proxyUrl=""`、`noProxy: []`、无残留。详见 `docs/validation/FNOS-077-nas-release-10.1.24-2026-12-23.md`、`docs/validation/FNOS-077-nas-release-10.1.25-2026-12-23.md`；真实外网代理出网连通性（模型请求/插件安装实际走代理）与 DSH Desktop/非中文界面未实测 |
| TC-077-13 | 03 | npm 镜像源列表最多三行，超出内部滚动 | `NpmMirrorCard.tsx`、`styles/index.scss` | 静态检查 `.dsh-fnos-mirror-list` 与 `.dsh-fnos-mirror-item` 规则 | 列表容器 `max-height` 为 3 行行高 + 2 个间隙且 `overflow-y: auto`；列表项固定行高、不随 flex 压缩；下方卡片不被大量源顶远 | P1 | 通过 | `config-dialog.spec.ts` 新增断言通过；插件 78 文件 1175 条通过 |
| TC-077-14 | 04 | 上游追加回环 `no_proxy` 不误报待重启/继承覆盖 | `outbound-proxy-env.ts`、上游 `dsh-http-proxy` 行为 | 进程环境 `no_proxy` 含保存值 + `localhost,127.0.0.1,::1,[::1]`；大小写或顺序不同；额外用户条目；空配置清除 | `outboundProxyPendingRestart` 返回 false（回环条目被剔除、按集合比较）；`overriddenOutboundProxyEnv` 不回环误报；用户额外条目或代理地址不同仍报告（同时列出 `no_proxy`/`NO_PROXY` 两套变量）；空配置清除不创建空 `.env` | P1 | 通过 | `tests/host/outbound-proxy.spec.ts` 新增回环/集合比较/空配置断言；插件全量 78 文件 1175 条通过，类型检查与 ESLint 通过 |
| TC-077-15 | 03/04 | 10.1.26 反馈项与多环境验证 | `192.168.0.19`（应用中心 iframe、NAS Web 独立页、直连 33771）、390×844 移动视口、测试代理 `http://192.168.0.15:7897` | 核对卡片标题与九语言文案；独立页与 iframe 保存代理并观察自动重启重载/回读/清空；对照实验验证代理生效；移动视口核对布局 | 卡片标题为「代理」；保存后无独立重启按钮，直接自动重启并重载回填保存值（`overridden:[]`、`pendingRestart:false`）；清空保存后配置为空且无残留；移动视口无横向溢出 | P0 | 通过（10.1.26 真机） | 10.1.26 升级后验证：卡片标题「代理」，仅「放弃」「保存」，无重启按钮/待重启提示；独立页保存 `http://192.168.0.15:7897` + `api.deepseek.com` 后自动重启（PID 444510→450208）并 reload，回读 `overridden:[]`、`pendingRestart:false`；清空绕过列表保存再次自动重启；将代理改为关闭的 `127.0.0.1:1` 后 index-status 的 sources 无 label（出网失败），恢复 `192.168.0.15:7897` 后成功取回两个推荐源标题（出网经代理）；iframe 环境（`isTop=false`）清空保存自动重启（PID→463801）；390×844 移动视口弹框 390×844、页签宽 60/64/64、高 52、npm 列表 353×180 可滚动、卡片 353×302；直连 33771 为 401 配对页；结束后清空配置无残留。详见 `docs/validation/FNOS-077-nas-release-10.1.26-2026-12-23.md` |

## 结论

包级与真机验证通过：TC-077-01 至 TC-077-11、TC-077-13、TC-077-14 已完成（插件 78 文件 1175 条、共享包 5 文件 21 条、网关 37 文件 269 条、类型检查、插件构建与文档/i18n 校验）；版本提交 10.1.24 与 10.1.25 均已部署到真实 x86 fnOS NAS。真机验证：菜单/tab 更名、npm 源列表 180px 三行内部滚动、出向反向代理保存/重启/回读/清空，以及 10.1.25 修复后重启不再误报 `no_proxy`（`overridden: []`、`pendingRestart: false`）。真实外网代理连通性、DSH Desktop 与非中文界面未实测；tag 仅本地、未推送到远端。10.1.26 将卡片标题改为「代理」并把保存与重启合并（无独立重启按钮/待重启提示），已补静态测试，待构建部署到 NAS 后用测试代理 `http://192.168.0.15:7897` 复验。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-22 | 初始登记 12 条用例：菜单/tab 更名、统一网关文案、`.env` 托管块读写与清除、继承环境提示、URL/绕过校验、路由鉴权/同源边界、卡片位置与重启入口、回归/构建与真实 NAS 验收。 |
| 2026-12-22 | 包级回归完成：实现九语言更名/统一网关文案、出向代理契约/托管 `.env` 模块/宿主同源路由/客户端/卡片；TC-077-01~11 通过（插件 78 文件 1174 条、共享包 5 文件 21 条、网关 37 文件 269 条、类型检查与构建通过），TC-077-12 真实 NAS 待统一部署；快照字段按实现更新为 `overridden`/`pendingRestart`。 |
| 2026-12-22 | 跟进修复（10.1.24）：npm 镜像源列表最多显示三行、超出内部滚动；新增 TC-077-13 与 `config-dialog.spec.ts` 静态断言（插件 1175 条通过），同步应用九语言 changelog 与版本记录。 |
| 2026-12-23 | 真机部署 10.1.24 并验证：菜单/tab 更名、npm 镜像源列表三行内部滚动、出向代理卡片读写与重启/清除；真机发现上游 `dsh-http-proxy` 启动时把回环条目追加进 `no_proxy`/`NO_PROXY`，原比较逻辑重启后误报 `overridden:["no_proxy"]`/`pendingRestart:true`；10.1.25 修复为剔除回环条目并按集合比较（同时报告两套大小写变量名），空配置清除不创建空 `.env`，新增 TC-077-14 与 `outbound-proxy.spec.ts` 断言（插件 1175 条通过），真实 NAS 记录见 `docs/validation/FNOS-077-nas-release-10.1.24-2026-12-23.md`。 |
| 2026-12-23 | 10.1.25 真机复验通过：在真实 NAS 从 10.1.24 升级到 10.1.25 后复验出向代理保存/重启/回读/清空，确认 `no_proxy` 回环误报已修复（`overridden: []`、`pendingRestart: false`）且卡片不再显示待重启提示/重启按钮；TC-077-12 状态更新为通过，测试文档 `status: passed`，详见 `docs/validation/FNOS-077-nas-release-10.1.25-2026-12-23.md`。 |
| 2026-12-23 | 0.19 多环境测试（10.1.25）：应用中心 iframe、NAS Web 独立页、390×844 移动视口、本机 8070 非网关页面与直连 33771 配对页；真机发现 `http://192.168.0.19:5666/plugins/dsh-fnos/outbound-proxy` 等根路径属于 fnOS 桌面前端路由、需经 `/app/fn-deepseek-harness/` 前缀访问，属预期。用户随后反馈（10.1.26）：卡片文案改为「代理」，去掉独立重启按钮与待重启提示，保存即自动重启生效，使用测试代理 `http://192.168.0.15:7897` 验证。 |
| 2026-12-23 | 10.1.26 反馈与多环境测试：卡片更名「代理」，保存即自动重启（无独立重启按钮/待重启提示），删除 `outboundProxyRestartNow`/`outboundProxyRestartNeeded` 并同步九语言保存/清空/重启文案；在 0.19 完成独立页、iframe、移动视口、直连 33771 验证，并用 `http://192.168.0.15:7897` 做可用/不可用对照证明宿主出网经该代理；TC-077-15 通过，详见 `docs/validation/FNOS-077-nas-release-10.1.26-2026-12-23.md`。 |
