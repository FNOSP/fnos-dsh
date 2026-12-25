---
id: FNOS-076
title: FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见测试用例
description: 验证所有 DSH Web 环境刷新/重启与自定义菜单、授权目录和 Web 参数全环境展示与网关限定按钮、openURL 新标签授权、升级不再清理清单外插件、移动端气泡与选择器/TLS 细节；10.1.18 已在真实 NAS iframe 复验选择器命名/禁用样式/会话右键与升级，10.1.19 已复验 TLS 来源记忆与托管路径，10.1.20 以包级与真实进程回归覆盖非网关保存 404 修复，10.1.21 补充去掉「菜单配置」来源文案与对外访问地址按输入原样保存（不自动补尾斜杠）的包级回归；10.1.22 补充可信访问地址多行输入/按行拼逗号提交与对外访问地址域名端口覆盖检查/辅助补充的包级与静态契约回归；10.1.31 补充移除 Web 参数卡片顶部静态保存说明、保存失败继续使用 Toast 的包级与真机回归；真机升级复验待补。
requirement: /requirements/FNOS-076-fnos-settings-all-web-and-web-actions
plan: /plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions
status: in-progress
owner: tnnevol
targetVersion: 11.0.7
lastVerified: 2026-12-25
verifiedAt: 2026-12-25
---

# FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见测试用例

> 关联需求：[FNOS-076](/requirements/FNOS-076-fnos-settings-all-web-and-web-actions)；关联计划：[PLAN-FNOS-076](/plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-076-01 | 网关重启接口去管理员标记、202 后台执行、会话重置；宿主重启路由默认鉴权、同源校验、网关套接字与独立自重启；客户端轮询新 PID 后重载、超时/失败可读 | 直接暴露网关接口给浏览器；同步等待导致断流；独立自重启杀旧进程前未拉起助手；Desktop 误显示 |
| FNOS-076-02 | 所有 DSH Web 注册自定义菜单；宿主桥条目按环境显隐；移动端 Tooltip 禁用 | 非网关不显示菜单；非网关塞出必然失败的 fnOS 入口；移动端出现悬停气泡 |
| FNOS-076-03 | 设置弹框全环境渲染授权目录与 Web 参数；宿主代理 GET/POST 转发、本地只读快照与 runtime 来源、只读提示与保存禁用 | 非网关仍显示环境缺省页；代理漏管理员标记或漏同源校验；本地保存假成功或写盘 |
| FNOS-076-04 | 授权卡片/模块按钮仅网关显示，右键菜单由 `allowContextMenu` 单独控制；独立页 `buildAppAuthUrl` + `openURL('_blank')` 打开系统授权页并按 `state` 回调 | 独立页无宿主桥隐藏添加入口；`noopener` 丢 opener；非网关仍可触发授权管理 |
| FNOS-076-05 | 移除 `@tnnevol/*` 孤儿/悬空清理与子命令；保留清单新增/更新/内置归档覆盖；`file:` spec 在版本一致时按清单重装；第三方不动 | 升级删除用户自行安装插件；清单内插件不再更新；悬空 `file:` 残留 |
| FNOS-076-06 | 移动端「更多操作」气泡禁用，点击与 `aria-label` 不变 | 桌面端气泡回归或移动端仍弹 |
| FNOS-076-07 | 所有场景名称统一「文件与文件夹」；只选文件夹过滤文件；禁用样式只作用条目文字、不落到展开图标；工作区/会话右键（含非网关）；嵌套 `hideShadow`/`hideHeader` | 标题/aria 不一致；文件百出；目录展开图标被灰/禁点；右键被拦截或非网关被隐藏；嵌套双层阴影 |
| FNOS-076-08 | TLS 证书/私钥不再显示「未选择」与红框提示；上传显示文件名、从电脑上传显示托管目录的完整语义化路径，NAS 显示所选文件语义化路径，已保存 TLS 显示托管路径路径并省略悬停 | 内部 `/vol` 路径暴露；布局被长路径撑破；提示误删沿用证书说明 |
| FNOS-076-10 | 非网关直连保存 Web 参数先 202 受理，网关后台保存并记录结果，宿主代理状态、客户端轮询成功/失败/超时；保留管理员校验、同步 POST 与 422 回滚；重启期 404/502/503/断网不当最终失败 | 旧宿主同步等待网关重启而被停导致成功保存断流误报 404；异步结果丢失或假成功；并发保存互相覆盖；PEM 不落入操作记录 |

## 测试环境

| 环境 | 用途 | 说明 |
| --- | --- | --- |
| 包级（Vitest，Node） | 宿主路由、客户端服务、静态契约、网关控制与安装回调 | 本轮实际执行：插件 74 文件 1133 条、网关 37 文件 269 条（新增 `web-config-async.spec.ts` 8 条、`web-config-handoff.spec.ts` 1 条，全部通过）；插件/网关 `tsc --noEmit` 通过 |
| 构建产物 | 插件 `lib/index.js`、`lib/client.js`、网关 `lib/index.js`、`apps/fn-deepseek-harness/app/{gateway-proxy.mjs,scripts/install-callback-helper.mjs}` | 本轮执行 `pnpm --filter @tnnevol/dsh-fnos build` 与 `pnpm --filter @tnnevol/fnos-gateway build:app`，确认新符号存在、被删除的清理符号不存在；10.1.19 另用 `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86` 构建 x86 FPK 并升级真实 NAS |
| 真实 fnOS NAS（部分执行） | 10.1.18 升级与应用中心 iframe 中输入区/会话/TLS 选择器与设置弹框 | 10.1.18 已升级并复验选择器命名、TLS 只选文件禁用样式、会话右键、五页签读取（见 validation 记录）；只选文件夹过滤、非网关直连、NAS App/独立页与右键动作真实执行未覆盖 |
| DSH Desktop / 本地 `dsh web` / 直连非网关（未执行） | Desktop 不显示 Web 刷新重启与自定义菜单；本地独立 `dsh web` 重启、只读快照、非网关右键与移动端气泡 | 直连 33771 端口为 DSH 配对登录页，未登录该入口；由包级契约覆盖 |
| 真实应用升级（部分执行） | 应用中心从 10.1.17 升级到 10.1.18 | 升级成功并加载内置 `@tnnevol/dsh-fnos` 10.1.18；用户自装 `@tnnevol/*` 插件保留验证仍以包级/既有记录为准，本次未逐项盘点 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-076-01 | 01 | 网关重启接口不要求管理员标记并立即 202 | 网关 `web/restart` 测试夹具（假 WebProcess、上游桩） | 不带 `x-trim-isadmin` POST `web/restart`；观察响应与后台 `restart()` 调用 | 立即返回 202 `{accepted:true}`；后台执行 restart；成功后 `session.reset()` 并按新 Token `ensure()`；失败只记录错误 | P0 | 通过（包级 `web-restart.spec.ts`） |
| TC-076-02 | 01 | 网关 `web/start` 与 `web/config` 仍保留管理员校验 | 同上 | 不带/错误管理员标记请求 start 与 config 保存；带正确标记再请求 | 缺失或错误标记返回 403 `administrator-required`；带 `x-requested-with: fetch` 与 `x-trim-isadmin: true` 才执行 | P0 | 通过（包级） |
| TC-076-03 | 01 | 宿主重启路由默认鉴权、同源校验与方法限制 | 假宿主上下文或真实 WebServer；不可信 Origin | 检查注册参数；不可信 Origin、GET/PUT 请求；缺少登录态请求真实 WebServer | 注册 `exact` 且不显式设置 `auth`（默认 required）；不可信 Origin 403；非 POST 405；缺少登录态由 WebServer 返回 401 | P0 | 通过（包级 `web-actions-routes.spec.ts`） |
| TC-076-04 | 01 | 网关托管：状态预检后 202，响应发出后经套接字请求重启 | 真实本机 Unix socket 网关桩 | POST 宿主重启路由；记录网关收到的请求 | 先 GET `.../status`，再 POST `.../restart`（均带应用前缀）；重启请求带 `x-requested-with: fetch`、不带管理员标记与 Cookie；宿主立即 202 | P0 | 通过（包级） |
| TC-076-05 | 01 | 本地独立 `dsh web` 自重启规格与助手 | 独立启动 argv/监听端口/进程信息 | 调用 `local-web-restart.spec.ts` 与宿主路由的独立分支 | 识别独立形态；202 后先拉起助手再 `appExit(0)`；并发不重复拉起；非独立形态 409；缺退出接口/端口 503 可读错误 | P0 | 通过（包级 `local-web-restart.spec.ts`、`web-actions-routes.spec.ts`） |
| TC-076-06 | 01 | 客户端重启：预取旧 PID → POST → 轮询新 PID → reload；失败/超时抛错 | stub fetch 与定时器 | 分别覆盖成功换 PID、POST 非 2xx、超时未换 PID、轮询中请求失败恢复 | 成功后才调用 reload；失败与超时抛可读错误且不 reload；桌面端 `getFnosWebActions`/Footer 不显示刷新重启 | P0 | 通过（包级 `web-actions.spec.ts`） |
| TC-076-07 | 02 | 自定义「更多操作」菜单全 DSH Web 注册、宿主桥条目按环境显隐 | 读插件 `client/index.ts`、`FnosSessionLogHeaderAction.tsx` | 运行 `session-log-menu.spec.ts`、`package-contract.spec.ts` 相关断言 | 所有 Web 运行时注册菜单；仅 webRuntime 注册；宿主桥缺失时「在应用中打开」「导出到 NAS」不显示；复制/下载电脑/反馈保留 | P0 | 通过（包级） |
| TC-076-08 | 02、06 | 移动端禁用 Tooltip 气泡，桌面保留且 aria-label 不变 | 静态契约与 `isMobileDevice` | 检查 `DshTooltip` 的 `condition={!isMobileDevice()}` | 移动端不弹气泡；按钮、点击与 `aria-label` 不变；桌面保留气泡 | P1 | 通过（包级） |
| TC-076-09 | 03 | 宿主 Web 参数代理注册鉴权与同源 | 假上下文/真实 WebServer | 检查注册参数；不可信 Origin、PUT；真实 WebServer 无登录态与放行后 GET | 默认 required；不可信 Origin 403、PUT 405；未登录 401，放行后 200 `editable:false` 只读快照 | P0 | 通过（包级 `web-config-routes.spec.ts`） |
| TC-076-10 | 03 | 有网关套接字：GET 转发、POST 补管理员标记、422 透传、404/连接失败降级 | 真实 Unix socket 网关桩与本地 config/env 夹具 | GET；POST 成功；POST 返回 422 字段/回退快照；网关 GET 返回 404；套接字不存在 | GET 带前缀无管理员标记；POST 原样转发 JSON 并补 `x-requested-with: fetch`、`x-trim-isadmin: true`；422 错误与回退快照透传；GET 失败降级本地只读快照 | P0 | 通过（包级） |
| TC-076-11 | 03 | 无网关套接字：GET 实时运行值只读快照、POST 503 不写盘、超限 413 | 本地 config/env 与 `webServer {host,port}` | 读取快照；POST 保存；提交 >512KB 请求体 | 未固定的监听地址/端口取实时值并标 `runtime`；`editable:false`；保存 503 `web-config-readonly` 且配置文件字节不变；超限 413 | P0 | 通过（包级） |
| TC-076-12 | 03 | 客户端按环境切换地址，WebRuntimeCard 只读提示与九语言 | stub `isFnosGatewayEnvironment` 与 fetch | 调用 `dshWebConfigRequestUrl(true/false)`；检查卡片、SCSS 与九语言文件 | 网关返回 `gatewayControlUrl(FNOS_DSH_WEB_CONFIG_ROUTE)`，非网关返回 `/plugins/dsh-fnos/web-config`；只读时渲染 `webConfigReadonlyHint`；新增两个文案键九语言齐备 | P0 | 通过（包级 `web-runtime-card.spec.ts`） |
| TC-076-13 | 04 | 设置弹框全环境渲染授权目录/Web 参数，授权按钮仅网关显示 | 静态源码检查 | 运行 `config-dialog.spec.ts`、`web-runtime-card.spec.ts`、`input-picker-geometry.spec.ts` | 弹框不再按环境替换缺省页；卡片添加/刷新/删除与选择器「新增授权」按 `isFnosGatewayEnvironment()`；右键菜单只由 `allowContextMenu` 控制；宿主桥只影响「打开」 | P0 | 通过（包级静态契约） |
| TC-076-14 | 04 | 授权页地址用 `buildAppAuthUrl` 生成、`sdk.openURL(url, '_blank')` 打开并保留回调 | 假 SDK 记录调用 | 调用 `openFnosAppAuth`/`pickAuthorizedDirectory`（nas-web）；检查参数与返回状态 | 生成授权地址后传 `_blank` 给 `openURL`、不传 features；`redirectUri` 同源、`state` 校验；取消/错误分类不变；回调 `postMessage` 通知原页 | P0 | 通过（包级 `authorized-directory-picker.spec.ts`、`app-auth-callback.spec.ts` 与静态契约） |
| TC-076-15 | 05 | 安装回调不再清理清单外插件，helper 无对应子命令 | `install_callback` 源码与构建产物 | 运行 `bundled-plugin-install.spec.ts`；`rg` 检查 `mjs` 产物 | 不含 `remove_unsatisfiable_own_plugins`、`orphan-own-plugins`、`dangling-bundled-own-plugins`、`orphanOwnPlugins`、`danglingBundledOwnPlugins`；`bash -n` 通过 | P0 | 通过（包级） |
| TC-076-16 | 05 | 清单内插件新增/更新/同版本跳过/内置归档覆盖与 `file:` spec 收敛 | 抽取真实 shell 函数与 helper CLI | 运行 `bundled-plugin-install.spec.ts` 17 条 | 缺失时 add；版本不同时 add；registry 同版本跳过；归档存在时 force remove→add；`file:` spec 即便版本一致也按清单重装；第三方不处理 | P0 | 通过（包级） |
| TC-076-17 | 07 | 工作区选择器允许右键，菜单层级高于宿主选择器且外点不提前关闭 | 静态源码检查 + 真实 NAS 复核 | 检查 `onMouseDown`、`allowContextMenu: true`、`picker-layers.ts` 层级常量、右键菜单 style zIndex、`onFloatingChange` 与外点豁免选择器；真机在 10.1.12/10.1.13 中右键检查 `elementFromPoint` | `event.button !== 0` 先 return，再对左键 `preventDefault()`；菜单 zIndex 10010 > 面板 10000，Modal 10020、Popconfirm 10030、Tooltip 10040 同向；`floatingOpen` 为真或点击落在 Portal 子层选择器内时不关闭工作区选择器 | P1 | 10.1.12 真机失败（菜单 z-index 1000 被面板 10000 盖住）；10.1.13 修复后 10.1.13 真机复验通过，10.1.18 会话右键再次验证通过（工作区入口本次未重验） |
| TC-076-18 | 07 | 嵌套使用 `hideShadow`/`hideHeader`；禁用样式只作用于条目文字、不落到展开/收起图标 | 静态源码与 SCSS + 纯函数单测 | 检查选择器 props 默认 false、WebRuntimeCard TLS 弹框传入；检查 SCSS 的 `.semi-tree-option-disabled > .semi-tree-option-label` 光标；`applyPickerSelection` 只选文件时目录无 `disabled` | 仅嵌套时去阴影/透明底并隐藏标题栏；`cursor: not-allowed` 只在不可选条目文字；无针对 `.semi-tree-option-expand-icon` 的禁用规则，目录保持正常样式与展开交互 | P1 | 通过（包级静态契约与 `picker-selection.spec.ts`） |
| TC-076-22 | 07 | 选择器统一命名「文件与文件夹」、只选文件夹时过滤文件、非网关右键可用 | 静态源码、纯函数单测与九语言检查 | 运行 `picker-selection.spec.ts`、`web-runtime-card.spec.ts`、`entry-actions-contract.spec.ts`、`config-dialog.spec.ts`；`pnpm --filter @tnnevol/dsh-fnos test` | 组件名 `FnosAuthorizedPicker`（中文名：飞牛授权picker组件）；标题/根节点与 Tree aria/输入区触发按钮气泡统一为 `inputPickerTitle`，无 `title`/`ariaLabel` 覆盖与旧键；只选文件夹时文件和嵌套子文件被过滤；非网关/所有允许右键的位置显示菜单，隐藏「打开」「新增授权」，复制走可回退 `writeClipboard` | P1 | 通过（包级 1119 条；真实 NAS iframe 复验通过，见 validation 记录；只选文件夹过滤与直连非网关待补验） |
| TC-076-19 | 08 | TLS 证书/私钥不再显示「未选择」与提示，成功后显示文件名/语义化路径，Tooltip 单行不折行 | 静态源码与 SCSS + 页面 DOM 样式 | 检查 `SelectedFile.path`、`FILE_ROW_META`、NAS 分支 `entry.semanticPath`、上传分支使用 `tlsManagedDisplayPaths`（不再用本地 `file.name`）、`dsh-fnos-webconfig-path-tip` 与 `.semi-tooltip-wrapper.dsh-fnos-webconfig-path-tip` 的 `white-space: nowrap` / `max-width: calc(100vw - 24px)` / `overflow-wrap: normal` | 从电脑上传显示托管目录的完整语义化路径，NAS 显示所选文件语义化路径，已保存 TLS 显示托管路径路径、上传显示文件名；路径过长省略并悬停全称且单行显示；NAS/上传行下无 PEM 说明与成对提示；沿用证书缺材料说明保留 | P1 | 10.1.12 真机提示折行；10.1.13 修复并真机复验通过（见 10.1.13 validation 记录）；10.1.18 未重新走查路径展示 |
| TC-076-20 | 01–04 | 真实 NAS 全 Web 环境：刷新/重启、更多操作菜单、授权添加（NAS Web 独立页新标签打开系统授权页）、授权目录与 Web 参数展示 | 用户统一部署 10.1.12 后，fnOS 应用中心 iframe、NAS App、NAS Web 独立页、直连 DSH Web 端口分别打开 | 各环境执行刷新/重启；检查更多操作菜单及宿主桥条目；NAS Web 独立页点击添加授权观察新标签与回调；本地 `dsh web` 查看授权/Web 参数只读；Desktop 检查不显示刷新重启与自定义菜单；检查无整组「当前环境不支持」缺省页 | 全部符合需求；独立 `dsh web` 重启后按原参数恢复并自动刷新 | P0 | 待执行（等待用户统一部署） |
| TC-076-21 | 05 | 真实 NAS 升级：用户自行安装的 `@tnnevol/*` 插件保留，内置清单插件更新 | 测试机 profile 装有清单外 `@tnnevol/dsh-opencode` 等与清单内 `@tnnevol/dsh-fnos`，升级到 10.1.12 | 应用中心升级；检查 profile `package.json` 与已安装插件；再安装/升级内置插件验证 | 清单外插件不再被卸载、仍可在插件列表看到；内置 `@tnnevol/dsh-fnos` 按新版本/归档更新；第三方插件保留 | P0 | 待执行（等待用户统一部署与升级验证） |
| TC-076-23 | 09 | 证书来源去掉 keep，保存后恢复上传/NAS 来源，旧配置默认上传 | 纯函数与网关/宿主/客户端测试夹具 | 运行 `web-runtime-card.spec.ts`、`dsh-web-tls.spec.ts`、`web-config-routes.spec.ts`：`restoredTlsSource`、解析/校验 `tlsSource`、本地保存回读快照与网关 `apply({ tls:true, tlsSource })` | 下拉只剩 upload/nas/off，无 `keep`；`tls:true` 时持久化合法来源并在 `control.read()`/本地 GET 恢复；旧配置无来源按 `upload` 保留材料；`tls:false` 与恢复默认移除字段；非法来源返回 `invalid-tls-source` 字段错误 | P1 | 通过（包级 + 10.1.19 真实 NAS 刷新恢复） |
| TC-076-24 | 09 | 已有托管材料只保存来源，成对替换；未选齐时不可保存 | 纯函数、网关控制与宿主保存用例 | 依次 `apply` 上传带 PEM、仅改 `tlsSource` 不重传、成对重传替换、关闭 TLS；`tlsSelectionIncomplete` 边界 | 已有材料时只保存来源可沿用证书；任一文件新选而另一未选时 `tlsIncomplete=true`；成对后可保存；关闭后托管材料与 `tlsSource` 移除；快照不含 PEM | P1 | 通过（包级 + 10.1.19 真实 NAS 只保存来源/关闭清理） |
| TC-076-25 | 09 | 上传/已保存显示完整 NAS 托管语义路径，按钮始终可再次替换 | 客户端纯函数与静态契约、网关/宿主快照 | 检查 `tlsManaged` 快照字段、`readableFallbackPath`/`tlsManagedDisplayPaths`（zh/en/ja、根路径、非 `/vol`）、卡片上传分支、`DshUpload` 与 NAS 按钮 disabled 条件 | 网关与本地快照均返回 `dsh-web-tls/server-cert.pem`/`server-key.pem` 实际路径；zh 显示 `存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem`，en 显示 `Storage 2/…`；上传选中后显示该托管路径；已保存 TLS 两行显示托管路径；上传/选择按钮仅 busy/只读禁用，可反复替换 | P1 | 通过（包级 + 10.1.19 真实 NAS 升级复验） |

| TC-076-26 | 10 | 网关异步保存受理、校验错误、422 回滚、同步接口兼容与操作表有界 | `web-config-async.spec.ts`：真实 Unix socket 网关桩与假 `webConfig.apply` | 无管理员标记/错误标记 POST `/config/async`、其他方法 GET `/operation`；不带管理员校验合法/错参/422/抛错；非法 JSON/超 413；重复 operationId 409、非法 UUID 400；未知 id 404；并发两笔保存与记录超过上限 | 仅管理员且 `x-requested-with: fetch` + `x-trim-isadmin: true`；先 202 `{accepted:true, operationId}`，后台记录 `pending`→`succeeded`（快照含 `restarted:true`）或 `failed`（保留 400/422/500 状态、`error`、`message`、`fields`、`snapshot`）；同步 POST 仍直接 200/400；不存 PEM；并发保存串行执行，刚完成的记录至少可查一次 | P0 | 通过（包级 8 条） |
| TC-076-27 | 10 | 宿主有网关时先回 202 再在响应发出后触发异步保存并代理状态查询 | `web-config-routes.spec.ts`：真实 Unix socket 网关桩，`dispatchDelayMs:0/80`，固定 operationId | POST 保存；等待计时器后观察网关收到的路径与方法、请求头与原 JSON body；GET `?operation=` 转发成功/失败/非法 id/404/网关 503/非 JSON/不可达；网关不可达或拒绝时保存触发失败的本地记录；静默不回的网关下 POST 仍立即 202；无 `operation` 参数的 GET 仍读快照 | POST 返回 `202 {accepted:true, operationId, action:'gateway-async'}` 且原请求未等网关回包；触发为 `POST .../config/async?operation=<id>` 带 `x-requested-with: fetch`、`x-trim-isadmin: true`、原 JSON body；查询为 `GET .../config/operation?id=<id>` 同管理员标记；成功/失败记录原样透传；非法 id 400、未知 404、暂不可用 503 `retryable:true`；无网关的本地保存与只读快照不变 | P0 | 通过（宿主 14 条，含新增 6 条） |
| TC-076-28 | 10 | 客户端收到 202 后轮询最终结果：兼容重启期瞬断、区分最终失败与超时、不假成功 | `web-runtime-card.spec.ts`：stub `fetch`、`sleep` 递减注入时钟 | 202 + operationId → pending → succeeded；轮询中依次 404 HTML、502、503、200 非 JSON、TypeError、pending → succeeded；最终 failed 422 带回滚快照与 failed 400 字段错误；一直 pending/404/503 到超时；同步 200、同步 4xx 与 202 缺 operationId | GET 同源 `/plugins/dsh-fnos/web-config?operation=<id>` 带 `accept`/`x-requested-with`、`same-origin`、`no-store`；最终返回 `succeeded` 的完整快照；瞬断继续轮询；422 抛 `DshWebConfigSaveError{status:422, code:'dsh-web-restart-failed', snapshot}`，400 保留字段错误；超时抛 `status:504, code:'web-config-save-timeout'` 且文案为「确认保存结果超时…」不提示旧参数仍生效；同步路径与缺 id 不进入轮询 | P0 | 通过（新增 5 条） |
| TC-076-29 | 10 | 真实进程回归：旧宿主同步保存断流、202 后台保存后旧宿主被杀仍由新实例确认成功 | `web-config-handoff.spec.ts`：真实 `WebProcessController`、假 DSH 子进程、真实网关 Unix socket | 先让旧宿主经同步 `/config` 保存切到 portB（旧宿主被 SIGTERM，页面请求连接断开）；再让 portB 宿主按新协议先回 202 后经 `/config/async` 保存切到 portC；轮询网关 `/operation` 并由最终状态读取快照 | 旧同步保存的调用方观察到连接错误而非结果（与线上旧版现象一致），但新实例在 portB 健康、上游已切换；新协议下页面立即拿到 202，旧宿主被替换后同一 operationId 查询为 `succeeded`、`restarted:true`、新端口与运行实例快照 | P0 | 通过（1 条，实测约 1.8 秒） |

| TC-076-30 | 11 | Web 参数卡片不再显示「菜单配置」来源标签，其余来源标签保留 | `web-runtime-card.spec.ts` 静态契约 + 九语言文件 | 检查 `WebRuntimeCard` 的 `SOURCE_LABEL_KEY`、`sourceTag` 与各字段渲染；检查九份 locale 文件的来源键 | `sourceTag('config')` 返回 `null`，模板不含 `webConfigSourceConfig`/`config:` 映射；`env`/`default`/`runtime` 标签与只读提示仍在；九语言不含 `webConfigSourceConfig` 键及「菜单配置」文案；已保存字段不渲染来源标签 | P1 | 通过（包级） |
| TC-076-31 | 11 | 对外访问地址（`publicUrl`）保存与回显按输入原样保留，不强制或自动补尾斜杠 | 网关 `dsh-web-tls.spec.ts` 纯函数/控制用例 + 宿主 `web-config-routes.spec.ts` 本地保存用例 | 分别以 `https://nas.example.test/prefix`、无路径域名、带尾 `/`、非法值验证 `parseDshWebPublicUrl`/`validateDshWebConfigInput`/`parseDshWebConfigDocument`；网关保存后检查 `--public-url` 参数、落盘与快照；宿主本地保存无 `/` 与带 `/` 并回读 | 无尾 `/` 的输入保存、落盘、快照与 `args` 均为原文本；带 `/` 时保留 `/`；非法查询串/凭据/空白等仍被拒绝；旧版带 `/` 配置读取不受影响 | P1 | 通过（包级） |
| TC-076-32 | 12 | 可信访问地址以多行文本展示与编辑：一行一个，提交时拼英文逗号串并去空行/重复 | `web-config-trusted.spec.ts` 纯函数用例 + `web-runtime-card.spec.ts` 静态契约 | `trustedTextFromComma`/`trustedCommaFromText`/`trustedEntriesFromText`；卡片 `DshTextArea`、`trustedTextFromComma(next.resolved.trustedHosts)`、`trustedHosts: trustedCommaFromText(trustedText)`、`dirty` 规范化比较 | 快照 `a,b` 展示为两行；多行输入提交 `a,b`；空行/空白/重复被清理；兼容粘贴逗号串并通过静态契约与单测 |
| TC-076-33 | 12 | placeholder 说明一行一个 host[:port]，九语言文案同步且其他输入框不再用 placeholder | `web-runtime-card.spec.ts` 静态契约与九语言键检查 + 共享包 `components.spec.ts` | 检查 `DshTextArea` 的 `placeholder={t('webConfigFieldTrustedPlaceholder')}` 为卡片唯一 placeholder；九语言键列表含 4 个新键；`webConfigFieldTrustedHint`/`webConfigInvalidTrusted` 不再写逗号分隔；共享包导出 `DshTextArea` 与 `DshTextAreaProps` | 通过：placeholder 只出现 1 次且为格式说明；九语言均含新键；共享包 21 条通过 |
| TC-076-34 | 12 | 保存前检查对外访问地址的域名与端口是否已被可信地址覆盖 | `web-config-trusted.spec.ts` `checkPublicUrlTrusted` 用例 | 覆盖无端口条目（任意端口）、精确端口条目、域名大小写、IPv6 方括号、HTTP/HTTPS 默认端口按监听协议解析、对外地址为空/非法不提示、可信列表为空不覆盖 | 通过：截图场景 `https://deepseek-xiaomi.tnnevol.cn/` 与可信 `deepseek-xiaomi.tnnevol.cn` 判定已覆盖；缺失时返回应补 authority（默认端口省略）；8 条全部通过 |
| TC-076-35 | 12 | 对外地址未被覆盖时弹框辅助补充：确认追加并继续保存，取消不保存且保留输入 | `web-config-trusted.spec.ts` `appendTrustedEntry` 用例 + `web-runtime-card.spec.ts` 静态契约 | 检查 `appendTrustedEntry` 追加去重（忽略大小写）；卡片保存时 `checkPublicUrlTrusted(...)` 未覆盖进入确认分支、`confirmTrustedAddition` 调 `appendTrustedEntry` 与 `void submit(buildInput(nextTrusted), 'save')`、`closeTrustedPrompt` 仅关闭弹框；确认框文案与按钮键存在 | 通过（包级静态契约与纯函数；Confirm 弹框实际点击与重启流程待真机/界面复验） |
| TC-076-36 | 13 | Web 参数卡片顶部不再显示「保存后重启 DSH Web，失败自动回滚。」静态说明，失败反馈仍为 Toast | `web-runtime-card.spec.ts` 静态契约 + 九语言文件；真机 Chrome 待用户通知后执行 | 断言 `WebRuntimeCard` 不含 intro 段落/旧文案/旧样式、九语言不含 `webConfigIntro`；断言 `submit` 的 403/超时/422/字段错误/413/保存失败分支和 TLS 文件读取失败分支仍调用 `notifyFailure`；真机步骤：打开「Web 参数」确认顶部无静态说明，保存成功与非法端口保存失败仅通过 Toast 反馈 | 包级静态契约通过（插件 81 文件 1201 条）；真实 NAS 页面按用户要求暂不部署验收 | P1 | 包级通过，真机待通知后验收 |
| TC-076-37 | 14 | 授权目录刷新全环境显示，添加/取消授权仅网关；无法校验权限时保留目录但不显示降级提示 | `config-dialog.spec.ts`、`authorized-directories-card-eviction.spec.ts`、`menu-loading-states.spec.ts` 静态契约、九语言文件与本地 DSH Web 非网关页面 | 断言 `showsAuthorizedMutations = isFnosGatewayEnvironment()` 只门控添加与取消授权，刷新按钮不套该条件且有独立类名与右侧对齐样式；断言 `noticeKey` 不再生成、九语言不含 `validateUnavailable` 与旧中文文案；`valid === undefined` 保留、`valid === false` 剔除与持久化不变；本地打开授权目录页核对按钮显隐、截图与刷新后无提示 | 通过：插件 83 文件 1218 条；本地 DSH Web 页面仅有刷新按钮（32×32、aria-label「Refresh」），无添加/取消授权与降级文案；真实 NAS 部署复验待用户通知 | P1 | 通过（包级 + 本地 DSH Web）；真机待补验 |
| TC-076-38 | 15 | Host 重启或 Session 释放后重新打开历史会话，`api/changes.summary` 不再 404，已缓存摘要可回读 | `workspace-changes-cache.spec.ts` 单测 + 本地非网关 `dsh web` 真实 HTTP | 单测：模拟 live service 返回摘要→事件 append 后落盘→新 service 实例（重启）读回；未知坐标返回有效空摘要；非法 Session id 不写文件；dispose 还原方法。本地：对历史会话请求 `api/changes.summary?sessionId=…&seq=…`，再写入真实格式缓存文件后重试 | 通过：插件 84 文件 1223 条（新增 5 条）；历史会话由 404 变 200 空摘要；缓存写入后返回完整摘要；真实 NAS 11.0.5 插件安装启用后同一请求返回 200 空摘要 | P1 | 通过（包级 + 本地 DSH Web + 真实 NAS 安装/空摘要回退）；真机新摘要生成待补 |
| TC-076-39 | 16 | 日志页脚「自动刷新」开关使用 Semi 小号 26×16，在 24px 行内居中 | `log-auto-refresh.spec.ts` 静态契约 + 真实 NAS 页面 DOM 测量 | 断言 `DshSwitch size="small"`、外框宽 26 高 16、页脚行高 24；真实 NAS 打开日志页测量 `.semi-switch` 26×16、页脚 24 | 包级通过；真实 NAS 待 11.0.6 部署后回填 | P2 | 通过（包级 84 文件 1223 条；真实 NAS 11.0.7 实测开关 26×16、页脚与工具条 24） |

> 边界说明：包级单测、类型检查与插件构建在本机执行；另已通过应用中心页面在真实 x86 NAS 从 10.1.17 升级到 10.1.18，并在应用中心 iframe 复验选择器统一命名、TLS 只选文件禁用样式与会话右键（详见 `docs/validation/FNOS-076-nas-release-10.1.18-2026-12-22.md`）。只选文件夹过滤、直连非网关页面、NAS App/独立页、右键动作真实执行与其余真机项未覆盖，等待后续测试或用户验收。

## 测试执行结果

| 范围 | 命令 | 结果 |
| --- | --- | --- |
| 插件单测 | `pnpm --filter @tnnevol/dsh-fnos test` | **74 文件 / 1133 条通过**（10.1.19 为 1124 条；10.1.20 新增 `web-runtime-card.spec.ts` 5 条 202 轮询/瞬断容忍/422/400/超时用例，`web-config-routes.spec.ts` 由 10 条增至 14 条，覆盖 202 后异步触发、状态代理、失败记录与静默网关） |
| 插件类型检查 | `pnpm --filter @tnnevol/dsh-fnos exec tsc -p tsconfig.json --noEmit` | 通过 |
| 网关单测 | `pnpm --filter @tnnevol/fnos-gateway test` | **37 文件 / 269 条通过**（10.1.19 为 35 文件 260 条；10.1.20 新增 `web-config-async.spec.ts` 8 条覆盖异步受理/校验/422/500/并发串行/有界表，新增 `web-config-handoff.spec.ts` 1 条真实进程回归） |
| 网关类型检查 | `pnpm --filter @tnnevol/fnos-gateway exec tsc -p tsconfig.json --noEmit` | 通过 |
| 安装回调语法 | `bash -n apps/fn-deepseek-harness/cmd/install_callback` | 通过（输出 `SYNTAX_OK`） |
| 插件构建 | `pnpm --filter @tnnevol/dsh-fnos build` | 通过（10.1.20 重新构建 `lib`，`lib/client.js` 5.06 MB、`lib/style.css` 313.81 kB；10.1.19 为 5.05 MB）
| FPK 构建与真机升级 | `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86`；fnOS 应用中心升级 | 通过；x86 FPK 1,467,620 字节（SHA-256 `7d3472731d9f8159e0dfc8f7f5dd3274eb013d034a5a94d6c9db7c33901e7746`）；应用中心从 10.1.17 升级到 10.1.18，`GET /plugins/dsh-fnos/plugins/installed` 显示 `@tnnevol/dsh-fnos` 10.1.18 `enabled:true`，租户 iframe 真机复验通过 |；产物含 `applyPickerSelection`，样式为 `.semi-tree-option-disabled>.semi-tree-option-label{cursor:not-allowed}`，已不含旧 `webConfigTlsPickerTitle` |
| 本地 x86 FPK（10.1.20，未部署） | `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86` | 通过；输出 `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.20-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.20-dsh-0.3.0-rc.2.fpk`（1,485,618 字节，SHA-256 `ceff4bf67b6287f986c6f0ee468dfb25bfdc9c268a98afd415493ce60c44982c`）；仅本地构建，未上传/安装到 NAS（用户告知本次无需部署、待统一部署） |
| 本地 x86 FPK（10.1.21，未部署） | `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86` | 通过；输出 `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.21-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.21-dsh-0.3.0-rc.2.fpk`（1,496,512 字节，SHA-256 `a242b02489a082d44b2611c04af6164f4ed335641d3128397ad2fbbf36c075ee`）；仅本地构建，未上传/安装到 NAS（用户告知本次无需部署、待统一部署） |
| 网关应用构建 | `pnpm --filter @tnnevol/fnos-gateway build:app` | 通过（10.1.20 重新生成 `gateway-proxy.mjs` 386.65 kB、`install-callback-helper.mjs` 208.25 kB 等）；；产物不再含 `orphanOwnPlugins`/`danglingBundledOwnPlugins`/`remove_unsatisfiable_own_plugins` 等清理符号 |
| 全仓检查 | `git diff --check` | 通过（无空白错误） |

| 插件单测（10.1.21） | `pnpm --filter @tnnevol/dsh-fnos test` | **74 文件 / 1133 条通过**（更新 `web-runtime-card.spec.ts` 静态契约：不再引用 `webConfigSourceConfig`、九语言移除「菜单配置」；宿主 `web-config-routes.spec.ts` 增加本地保存对外访问地址无尾斜杠/带尾斜杠回读断言） |
| 网关单测（10.1.21） | `pnpm --filter @tnnevol/fnos-gateway test` | **37 文件 / 269 条通过**（更新 `dsh-web-tls.spec.ts`：`publicUrl` 无尾斜杠原样保留、带尾斜杠保留、落盘与 `--public-url` 参数原样） |
| 类型检查（10.1.21） | 插件/网关 `tsc -p tsconfig.json --noEmit` | 通过 |
| 插件单测（FNOS-076-14） | `pnpm --filter @tnnevol/dsh-fnos test`、`typecheck` | 通过（83 文件 / 1218 条；新增授权卡片刷新全环境与降级提示移除断言） |
| 本地 DSH Web（FNOS-076-14） | 非网关本地 profile 页面 Chrome 核对 | 通过（授权目录页显示刷新按钮、无添加/取消授权、无「无法校验权限」文案；`.dsh-fnos-authorized-refresh` 32×32 靠右） |
| 插件单测（FNOS-076-15） | `pnpm --filter @tnnevol/dsh-fnos test`、`typecheck` | 通过（83 文件 / 1223 条；新增 `workspace-changes-cache.spec.ts` 5 条） |
| 本地 DSH Web（FNOS-076-15） | 非网关本地 profile 真实 HTTP | 通过（历史会话 `api/changes.summary` 404→200 空摘要；真实格式缓存回读返回完整摘要） |
| 真实 NAS（FNOS-076-15） | 11.0.5 独立插件经应用页安装启用；Chrome MCP 网关 iframe 同源请求 | 通过（`/plugins/dsh-fnos/plugins/installed` 返回 11.0.5/enabled；客户端入口 rev `24557c4e5b6c`；`api/changes.summary` 未知会话返回 200 空摘要；应用保持 11.0.0/running） |
| 真实 NAS（FNOS-076-16） | 11.0.7 独立插件安装启用后打开日志页测量 | 通过（`.semi-switch` 26×16、`semi-switch-small`；页脚 `579×24`、工具条 `579×24`） |

## Bug 记录

| 编号 | 描述 | 状态 |
| --- | --- | --- |
| BUG-01 | 首版 `web-config-routes.ts` 在 `sources` 类型中直接写 `'runtime'` 与网关解析模型的来源枚举冲突，`tsc` 报 TS2322；改用插件契约的 `DshWebConfigSource` 记录运行时来源 | 已修复（类型检查通过） |
| BUG-02 | 首版新增德语等语言包文案使用单引号且德国文案含 `fnOS` 子串，违反「非中文语言包统一用 Fygo」既有守卫；改为双引号与 `Fygo`/`DSH Web` 措辞 | 已修复（语言包守卫通过） |
| BUG-03 | 旧静态测试断言 `hasBridge` 门控与网关直连地址，与新行为不符；已按新行为更新并补充只读/开放按钮/路径展示/嵌套/禁用光标用例 | 已修复（相关测试通过） |
| BUG-04 | 10.1.12 真机：工作区选择器右键后 `.dsh-fnos-path-context-menu` 已在 DOM 出现（z-index 1000），但被工作区选择器浮层（内联 zIndex 10000）盖住，`elementFromPoint` 落在树节点上；且工作区入口的 `pointerdown` 外点关闭未豁免 Portal 菜单，点击菜单项会先关闭整个选择器。上次只放行了右键 mousedown，未处理层级与外点关闭 | 10.1.13 修复（`picker-layers.ts` 统一层级，菜单/Modal/Popconfirm/Tooltip 显式 zIndex，`onFloatingChange` + 选择器豁免） |
| BUG-05 | 10.1.12 真机：TLS 证书/私钥路径的 Tooltip 被 Semi 默认 `max-width: 240px` 与 `overflow-wrap: break-word` 折成两行 | 10.1.13 修复（专用类 `.dsh-fnos-webconfig-path-tip` 单行，视口宽内才省略） |
| BUG-06 | 10.1.16 真机排查：活跃页每 2.3–2.6s 重发 `settings/mutate(unset systemTheme)`；旧 `isSettled` 以 revision 增长放行重发，但 describe 的 `systemTheme` 在缺失/light 间回摆；每次写入扇出 `models/catalog`、`cotTranslation/limits`、`settings/describe`、`credentials/describe` 重读 | 10.1.17 修复（按会话目标值抑制，同一目标只写一次；真机稳态 33s 内 API 增量 0） |
| BUG-08 | 本轮自查：`readLocalWebConfigSnapshot` 新增 `tlsSource`/`tlsManaged` 后宿主测试夹具缺少 `readFile` 导入；已补导入并验证本地保存回读。另 `web-runtime-card.spec.ts` 旧断言仍期待 keep 与上传显示 `file.name`，已按新行为更新。 | 已修复（相关测试通过） |
| BUG-07 | 10.1.18 真机复验未发现命名/样式缺陷；本轮自查发现禁用样式曾对目录展开图标加了全局颜色与 cursor 覆盖，已改为只对 label 设 `not-allowed` 并加测试拒绝展开图标禁用规则，避免只选文件模式目录被灰掉 | 已在功能提交 `26d4598f` 修复（真机 iframe 目录折叠图标颜色与 pointer 光标正常、仅 zip 文件 label not-allowed） |
| BUG-09 | 非网关直连页面保存 Web 参数报 `POST https://deepseek-xiaomi.tnnevol.cn/plugins/dsh-fnos/web-config` 404，但网关实际已重启 DSH Web。定位为旧宿主同步等待网关响应，网关 `apply→reconfigure` 先 SIGTERM 旧宿主导致回包断流，外部反代对关闭中的上游返回 404 | 10.1.20 修复（网关异步保存+操作查询、宿主先 202 后触发、客户端轮询最终结果；真实进程回归覆盖旧同步断流与新协议成功；真实 NAS 升级复验待补） |
| BUG-10 | 用户 2026-12-22 截图反馈：Web 参数卡片字段标签旁显示「菜单配置」，且对外访问地址保存后输入值被自动补上尾 `/`（`https://deepseek-xiaomi.tnnevol.cn/`），用户不希望强制补尾斜杠 | 10.1.21 修复：已保存字段不再渲染「菜单配置」来源标签并删除九语言对应键；`publicUrl` 校验/保存/回读原样保留输入，不再自动补尾 `/`（带不带 `/` 均可）；包级回归与本地构建通过，真机复验待补 |
| BUG-11 | 用户 2026-12-24 截图反馈红框标出 Web 参数卡片顶部「保存后重启 DSH Web，失败自动回滚。」，要求去除该文案，失败时改由 Toast 提示 | 10.1.31 修复（包级完成）：移除 `WebRuntimeCard` 顶部 intro 段落与 `.dsh-fnos-webconfig-intro` 样式，九语言删除 `webConfigIntro`；保存/恢复/重启/TLS 读取失败继续走 `notifyFailure` Toast，静态契约通过；真实 NAS 验收按用户要求暂缓，待通知后部署复验 |
| BUG-12 | 用户 2026-12-25 截图反馈两点：授权目录页出现「已按保存的记录展示目录；当前无法校验权限。」文案要求去掉；刷新按钮只在网关环境显示，要求所有环境都显示 | FNOS-076-14 修复：删除降级提示状态渲染与九语言 `validateUnavailable` 键，剔除服务不再返回 `noticeKey`；刷新按钮移出 `showsAuthorizedMutations` 条件，所有环境显示，添加/取消授权保持网关限定；包级 83 文件 1218 条与本地 DSH Web 验证通过，真实 NAS 部署复验待用户通知 |
| BUG-13 | 非网关环境 `api/changes.summary?sessionId=xxx` 返回 404；排查确认是 DSH 上游 `workspaceChanges` 摘要仅在 Host 进程内存保存，重启/释放 Session 后旧轮次无法提供，客户端把 404 永久缓存为 missing；所有环境（网关/非网关/Desktop）同源问题 | FNOS-076-15 修复：`dsh-fnos` 宿主侧监听 `workspace/changes` 并把摘要落盘到 profile，包装 `workspaceChanges.summary` 在服务缺失时回读缓存；未知轮次返回有效空摘要，避免 404。包级 84 文件 1223 条、typecheck 与本地非网关真实 HTTP 验证通过；真实 NAS 11.0.5 安装启用后未知会话 `changes.summary` 返回 200 空摘要。升级前已丢失的旧摘要与 diff 快照无法追溯，Desktop 需上游修复或单独安装插件 |
| BUG-14 | 用户 2026-12-25 截图反馈日志「自动刷新」开关仍显示默认 40×24，视觉过大 | FNOS-076-16 修复：改用 Semi `size="small"`（26×16），页脚 `min-height:24px` 保持与工具条同高；真实 NAS 11.0.7 实测开关 26×16、页脚/工具条 24；包级契约通过 |

## 最终结论

10.1.12 已在真实 NAS 升级部署并完成基础验证（见 `docs/validation/FNOS-076-nas-release-10.1.12-2026-12-22.md`），真机复核发现 BUG-04/05 两项选择器细节缺陷，10.1.13 修复并复验；10.1.16 真机排查发现 BUG-06 主题缓存回摆重发，10.1.17 修复后包级单测 74 文件 1115 条、类型检查与插件构建通过，并在真实 x86 NAS 升级复验：稳态 33 秒窗口 API 增量为 0、仅 30s 市场通知轮询 1 次（见 `docs/validation/FNOS-076-nas-release-10.1.17-2026-12-22.md`）。10.1.18 进一步统一选择器命名、只选文件禁用样式与非网关右键，经应用中心从 10.1.17 升级并在真实 NAS 应用中心 iframe 复验：输入区触发按钮、浮层、右键菜单与 TLS 证书弹框均为「文件与文件夹」；只选文件时目录不带禁用类、折叠图标颜色与 `pointer` 光标正常，仅 `.zip` 等不匹配文件的 label 显示 `not-allowed` 且整行仍 `pointer`；会话面板右键菜单正常显示。该轮包级 74 文件 1119 条、类型检查、构建与 x86 FPK 通过（见 `docs/validation/FNOS-076-nas-release-10.1.18-2026-12-22.md`）。只选文件夹过滤、直连非网关页面与右键动作真实执行未覆盖，保留为待补验；任务状态保持 `in-review`，未推送到远端。

### 10.1.19 TLS 来源记忆与托管路径（本轮追加，挂靠进行中的 FNOS-076）

- 本轮改动只涉及包级与文档：`dsh-web.json` 支持 `tlsSource`（upload/nas，仅 `tls: true` 时写入）、网关与本机快照增加 `tlsManaged`、卡片去掉「沿用已安装的证书」并恢复记忆的来源、上传显示完整托管语义路径、已有材料可只保存来源或成对替换；九语言文案删除旧 keep/ready 键并更新应用 changelog。
- 包级结果：插件 74 文件 1124 条、网关 35 文件 260 条通过；插件/网关 `tsc --noEmit`、插件构建与网关 `build:app` 通过；`git diff --check` 通过。
- 真实 x86 fnOS NAS 已在应用中心从 10.1.18 升级到 10.1.19（x86 FPK 1,480,100 字节），复验通过：来源下拉仅「从电脑上传 / NAS 授权目录 / 关闭」；上传文件后两行显示完整托管语义路径且可再次替换，成对前保存禁用；关掉重开设置恢复上次来源与托管路径；已有材料切到 NAS 后不重选 PEM 可直接保存来源并沿用材料；关闭 TLS 后配置恢复不含 `tls`/`tlsSource`，详见 `docs/validation/FNOS-076-nas-release-10.1.19-2026-12-22.md`。
- 仍未覆盖：NAS 授权目录实际选中 PEM 并替换、非中文浏览器语言（en 字样由纯函数测试覆盖）、非网关直连/本地独立 `dsh web`、Desktop 与移动端真机。

### 10.1.20 非网关直连保存断流修复（本轮追加，挂靠进行中的 FNOS-076）

- 根因：有 `GATEWAY_SOCKET` 的 DSH Web 宿主把 `/plugins/dsh-fnos/web-config` 保存同步转发给网关；网关 `apply` 重启会先 SIGTERM 旧宿主，而旧宿主正是等待网关回包的进程，浏览器/反向代理因此看到连接断开/404，尽管新实例随后已启动。
- 修复：网关新增仅管理员可用的异步保存 `/__fnos-gateway/control/web/config/async` 与状态查询 `/operation?id=`，后台串行执行 `apply` 并记录有界操作表（不保存 PEM）；宿主保存先回 202 + operationId，响应发出后再触发网关异步保存，`GET ?operation=` 代理查询并在网关不可达/拒绝时记录可读失败；客户端轮询直到 `succeeded`/`failed`/超时，重启期网络错误与 404/502/503 继续重试，最终失败保留 422 回滚快照与字段错误，超时不假成功。同步 POST、管理员校验、本地独立 `dsh web` 保存和非 `operation` 的 GET 快照行为不变。
- 包级结果：插件 **74 文件 1133 条**、网关 **37 文件 269 条**全部通过（新增网关 `web-config-async.spec.ts` 8 条、`web-config-handoff.spec.ts` 1 条，宿主测试新增 6 条、客户端卡片测试新增 5 条；真实进程回归覆盖旧同步保存断流与新协议旧宿主被杀后查询成功）；插件/网关 `tsc --noEmit`、插件构建与网关 `build:app` 通过；`git diff --check` 通过。
- **尚未真机复验**：当前只在包级、typecheck、构建、真实子进程回归与本地 x86 FPK 构建中验证；用户告知本次无需部署、等通知统一部署，未在真实 NAS 升级到 10.1.20，也未从外部非网关门面实际点保存。升级后需从非网关入口验证「保存先 202、无 404 失败提示、最终 Toast 已保存并回填新快照」，再验证非法参数可读失败与回滚，验证后恢复原配置；真实 NAS 配置验证记录待执行后补写。
- 本地版本：功能提交 `af3dcf92`，版本提交 `dab10d72`（`chore: release v10.1.20`）；Tag `v10.1.20` 仅在本地，未推送、未部署。

### 10.1.21 来源文案与对外访问地址原样保存（本轮追加，挂靠进行中的 FNOS-076）

- 用户截图反馈两点：已配置字段标题旁显示「菜单配置」来源标签；对外访问地址保存后总是带尾 `/`。
- 修复：`WebRuntimeCard` 对 `config` 来源不渲染标签（其余环境/默认/运行来源保留），九语言删除 `webConfigSourceConfig`；`parseDshWebPublicUrl` 仍做合法性校验但原样返回输入，配置保存、快照回填、`--public-url` 参数与 `dsh-web.json` 不再自动补尾 `/`。上游 DSH 自身解析 `--public-url` 时仍会按上游规则规范化内部公布链接，本仓库不改上游、不写回用户输入。
- 包级结果：插件 **74 文件 1133 条**、网关 **37 文件 269 条**通过；插件/网关 `tsc --noEmit` 通过；真实 NAS 真机复验待用户统一部署后进行。
- 本地版本：功能提交 `ed947fc5`，版本提交 `92e2a548`（`chore: release v10.1.21`）；Tag `v10.1.21` 仅在本地，未推送、未部署。
- 边界：上游 DSH 0.3.0-rc.2 自己解析 `--public-url` 时仍可能把内部公布链接规范化为带尾 `/`；本仓库只保证 fnOS 设置界面的保存/回填、`dsh-web.json` 落盘与传给上游的参数保留用户输入，不改上游行为。

### 10.1.22 可信访问地址多行输入与对外访问地址辅助补充（本轮追加，挂靠进行中的 FNOS-076）

- 本轮改动：共享包 `@tnnevol/dsh-semi-ui` 导出 `DshTextArea`/`DshTextAreaProps`；`WebRuntimeCard` 可信访问地址改用 `DshTextArea`（一行一个 `host[:port]`，placeholder 说明格式），快照用 `trustedTextFromComma` 拆行展示、保存用 `trustedCommaFromText` 按行去空行/去重后拼英文逗号提交；新增 `web-config-trusted.ts` 的 `checkPublicUrlTrusted`/`appendTrustedEntry`/`listenerSchemeForTls` 等纯函数，保存前检查对外访问地址域名与端口是否被可信列表覆盖，缺失时弹出 `DshModal` 确认框，确认后追加 authority 到列表并继续保存，取消只关闭弹框；九语言同步新键与「一行一个」文案。
- 包级结果：插件 **75 文件 / 1142 条通过**（新增 `web-config-trusted.spec.ts` 8 条、`web-runtime-card.spec.ts` 增至 37 条），共享包 `@tnnevol/dsh-semi-ui` **5 文件 / 21 条通过**；插件、共享包与网关 `tsc --noEmit` 通过；共享包、插件与网关 `build:app` 构建通过（`lib/client.js` 5.10 MB、`lib/style.css` 321.04 kB，样式中含 `.semi-input-textarea` 规则）。
- 尚未真机复验：用户告知本轮无需部署、等通知统一部署，未在真实 NAS 升级到 10.1.22，也未从浏览器实际点击验证 TextArea 行高/placeholder 展示、弹框确认后保存与取消保留输入；待统一部署后按既有 FNOS-076 真机记录方式补验并补充验证文档。
- 本地版本：功能提交 `00cc5c01`，版本提交 `2103a553`（`chore: release v10.1.22`）；Tag `v10.1.22` 仅在本地，未推送、未部署。
- 本地 x86 FPK（10.1.22，未部署）：`pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86` 通过；输出 `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.22-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.22-dsh-0.3.0-rc.2.fpk`（1,506,816 字节，SHA-256 `4a5cb414599f0cae29707bd891b9d89b067dc956e171784085585d3e8706120b`）；产物 `lib/style.css` 已含 `.semi-input-textarea` 规则，`lib/client.js` 含新增九语言文案。
- 自查：`git diff --check` 通过；`pnpm exec fnos-dsh-cli check --sdd` 通过（75 份需求、75 份计划、64 份测试文档）。

### 10.1.31 移除 Web 参数顶部保存说明并保留失败 Toast（本轮追加，挂靠进行中的 FNOS-076）

- 用户 2026-12-24 截图反馈：Web 参数卡片顶部红框「保存后重启 DSH Web，失败自动回滚。」静态说明去掉；保存失败时通过 Toast 提示即可。
- 实现：`WebRuntimeCard` 移除顶部 intro 段落，删除 `.dsh-fnos-webconfig-intro` 样式、九语言 `webConfigIntro` 键；保存/恢复失败、重启失败、TLS 文件读取失败继续调用 `notifyFailure`（Toast），不改变校验、保存、回滚与只读逻辑。
- 包级验证：`web-runtime-card.spec.ts` 新增/更新静态断言（不渲染 intro 段落/样式/旧文案，保存/重启/TLS 失败仍走 Toast）。
