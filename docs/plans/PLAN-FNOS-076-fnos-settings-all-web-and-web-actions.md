---
id: PLAN-FNOS-076
title: PLAN-FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见
description: "在客户端按 DSH 运行时与统一环境判据放开刷新/重启与自定义菜单，新增宿主 Web 参数代理与只读快照，授权写按钮仅网关显示且独立页用 buildAppAuthUrl + openURL 新标签页授权；移除安装回调与 helper 的 @tnnevol/* 清理并收敛清单内 file: spec；补齐选择器详情与测试文档；10.1.18 patch 统一选择器命名「文件与文件夹」、只选文件禁用样式与非网关右键；10.1.20 非网关直连保存 Web 参数改为宿主先受理、网关后台执行、页面轮询最终结果；10.1.21 去掉「菜单配置」来源文案，对外访问地址不再自动补尾斜杠、按输入原样保存与回显；10.1.22 可信访问地址改共享 `DshTextArea` 多行输入并按行拼英文逗号提交，保存前检查对外地址域名/端口覆盖并弹框辅助补充；10.1.31 去掉 Web 参数卡片顶部静态保存说明与旧样式，九语言清理 `webConfigIntro`，失败反馈继续用 Toast；本轮授权目录刷新放开到所有环境并移除「无法校验权限」降级提示与对应九语言键，添加/取消授权仍仅网关。"
requirement: /requirements/FNOS-076-fnos-settings-all-web-and-web-actions
status: in-progress
owner: tnnevol
planDate: 2026-12-21
targetVersion: 11.0.7
lastVerified: 2026-12-25
---

# PLAN-FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-076 |
| 计划日期 | 2026-12-21 |
| 对应需求 | [FNOS-076](/requirements/FNOS-076-fnos-settings-all-web-and-web-actions) |
| 计划状态 | 真机复核修复中（10.1.12 已在真实 NAS 部署；10.1.13 修复右键遮挡与 Tooltip 折行；10.1.17 修复主题缓存回摆；10.1.18 统一选择器命名、文件过滤与禁用样式并完成真实 NAS iframe 复验；10.1.19 去掉 keep、持久化来源、完整托管路径与再次替换已在真实 NAS 升级复验；10.1.20 修复非网关直连保存被重启断流误报 404，改为受理后轮询最终结果；10.1.21 去掉「菜单配置」来源文案并让对外访问地址按输入原样保存（不自动补尾斜杠）；10.1.22 可信访问地址改多行输入、保存前检查对外访问地址域名与端口覆盖并辅助补充，均待真机复验；10.1.31 移除 Web 参数卡片顶部静态保存说明，失败继续用 Toast；本轮授权目录刷新全环境放开并移除「无法校验权限」降级提示，添加/取消授权仍仅网关；11.0.5 已在真实 NAS 安装启用并通过 changes.summary 空摘要回退验证；NAS 实际选文件替换与非网关直连页面待补验） |

## 计划目标

实现 FNOS-076-01 至 FNOS-076-08：所有 DSH Web 环境提供可用的刷新/重启与自定义「更多操作」菜单；授权目录与 Web 参数在所有环境展示真实数据，授权管理按钮仅网关显示且网关独立页用 `openURL` 新标签页授权；移除升级时的 `@tnnevol/*` 清理并保持内置清单安装能力；补移动端气泡、选择器右键/嵌套/禁用光标与 TLS 路径展示。

## 当前实现与目标设计

### 1. 全 Web 刷新与重启

- 网关 `POST /__fnos-gateway/control/web/restart` 不再校验 `x-trim-isadmin`：立即 `202 {accepted:true}`，`setImmediate` 后台 `webProcess.restart()`；成功后 `session.reset()` 并按新启动 Token `session.ensure()`，失败仅记录错误。`web/start` 与 `web/config` 仍保留管理员标记。
- 插件宿主新增 `POST /plugins/dsh-fnos/web-actions/restart`（`web-actions-routes.ts`，默认要求 DSH 登录态并校验同源）：
  - 继承 `GATEWAY_SOCKET` 时先 GET 预检 `/__fnos-gateway/control/web/status`，202 响应发出后经本机套接字请求网关重启（不带管理员标记）。
  - 无网关套接字且运行本地独立 `dsh web` 时，用 `local-web-restart.ts` 拉起脱离会话的等待助手，202 后 `appExit(0)`；助手等旧 PID 退出、端口释放，按原 Node、参数、工作目录与环境启动替代进程。
- 客户端 `web-actions.ts`：`getFnosWebActions()` 全环境返回 refresh/restart；`restartFnosWeb` 读取旧 PID → POST 宿主路由 → 轮询 `runtime/info` 直到新 PID → `location.reload()`，失败/超时抛可读错误。`FnosFooterEntry` 增加 `webRuntime`，DSH Desktop（`ctx.shortcuts.runtime !== 'web'`）不显示/执行刷新重启；`client/index.ts` 按 `webRuntime` 决定是否注册「更多操作」菜单与 fnOS 网关能力。

### 2. 自定义「更多操作」菜单与移动端气泡

- 所有 DSH Web 环境注册 `conversation.session.header.utilities` 的自定义菜单；仅宿主桥可用（`showsFnosFileManagerEntry`）时显示「在应用中打开」「导出到 NAS」；其余复制/下载到电脑/反馈全环境可用。
- 菜单触发器 `DshTooltip` 增加 `condition={!isMobileDevice()}`，移动端禁用气泡，`aria-label` 与点击不变。

### 3. 授权目录全环境展示与网关限定按钮

- `FnosConfigDialog` 去掉整组环境门控：授权目录与 Web 参数在所有环境渲染；移除 `configEmpty` 缺省页使用。
- `AuthorizedDirectoriesCard`：写操作 `showsAuthorizedMutations = isFnosGatewayEnvironment()`，仅门控添加授权与删除/取消授权；**刷新按钮独立无条件渲染**（所有环境可用），通过宿主同源路由读取授权目录，非网关无添加按钮时以 `.dsh-fnos-authorized-refresh { margin-left: auto }` 仍靠右对齐；「打开」继续按宿主桥 `showsFileManagerEntry` 显示；数据加载、已知失效项剔除、无法判定目录保留及持久化回写逻辑不变；降级结果不再产生或渲染提示。
- `FnosAuthorizedPicker`：`canManageDirectories = isFnosGatewayEnvironment()` 只控制新增授权按钮；`showsFileManagerEntry = showsFnosFileManagerEntry(environment)` 只控制右键「打开」（仅 NAS iframe/App）；`allowsContextMenu = allowContextMenu`，右键/长按菜单在所有环境按 props 显示。
- 授权流 `app-auth.ts`：`openFnosAppAuth(buildAppAuthUrl, openURL, state, environment)` 用 SDK `buildAppAuthUrl('pickSharedFile', params)` 生成系统授权页地址，再用 `sdk.openURL(url, '_blank')` 在新标签页打开（不传 features、不 noopener），保留 `state` 与 `redirectUri` 回调；`pickAuthorizedDirectory` 与卡片/选择器同步调用。网关独立页 `nas-web` 不再因无宿主桥隐藏添加入口。

### 4. Web 参数全环境读取与只读降级

- 客户端 `web-config-client.ts`：`dshWebConfigRequestUrl(gateway = isFnosGatewayEnvironment())` 网关返回 `gatewayControlUrl(FNOS_DSH_WEB_CONFIG_ROUTE)`，非网关返回 `FNOS_DSH_WEB_CONFIG_PROXY_ROUTE = '/plugins/dsh-fnos/web-config'`。
- 宿主新增 `host/web-config-routes.ts`，在 `src/index.ts` 注册（默认要求 DSH 登录态与同源）：
  - 有 `GATEWAY_SOCKET`：GET 经本机套接字转发到 `${GATEWAY_PREFIX}/__fnos-gateway/control/web/config`（无管理员标记）；非 2xx/非快照/连接失败降级本地快照。POST 读取原始 JSON（上限 512 KB）并补 `x-requested-with: fetch`、`x-trim-isadmin: true`，状态码/字段错误/回退快照原样透传。
  - 无网关套接字：GET 用 `resolveDshWebConfigFromFilesSync` 读取 `GATEWAY_DSH_WEB_CONFIG`/`GATEWAY_DSH_WEB_ENV` 或 `${TRIM_PKGVAR}/gateway/dsh-web.json`、`${TRIM_PKGVAR}/dsh-web.env` 与进程环境解析；菜单未固定的监听地址/端口用当前 DSH Web 监听器真实值覆盖并标记来源 `runtime`，`editable:false`。POST 返回 503 `web-config-readonly`，不写盘。
- 契约 `dsh-web-contract.ts` 增加 `FNOS_DSH_WEB_CONFIG_PROXY_ROUTE` 与 `DshWebConfigSource` 的 `runtime`；`WebRuntimeCard` 增加只读提示条 `webConfigReadonlyHint`、来源标签 `webConfigSourceRuntime`（九语言）；只读时正常回填字段，保存/恢复/放弃继续按 `editable` 禁用。

### 5. 移除升级时的 @tnnevol/* 清理

- `apps/fn-deepseek-harness/cmd/install_callback`：删除 `remove_unsatisfiable_own_plugins` 及其调用，合并重复定义的 `install_published_dsh_plugins`；清单内插件 `current_spec` 为 `link:*` 或版本不同或 `file:*` 时按清单版本重新安装，内置归档仍走 `force_install_bundled_plugin`（remove→add）；版本一致且为 registry 版本继续跳过。
- `packages/fnos-gateway/src/install-callback-helper/common.ts` 删除 `orphanOwnPlugins`、`danglingBundledOwnPlugins`、`pathExists`；`index.ts` 删除对应两个子命令与导入；保留 `published-plugins`、`bundled-plugin-version` 等。
- `published-dsh-plugins.json` 内容与版本不变；`build:app` 重建 `install-callback-helper.mjs` 并确认不含清理函数/子命令。

### 6. 选择器细节与 TLS 文件路径

- `FnosAuthorizedPicker` 新增 `hideShadow?: boolean`、`hideHeader?: boolean`（默认 false）：`hideShadow` 拼入 `dsh-fnos-picker--flat`（去阴影与透明底），`hideHeader` 不渲染 `.dsh-fnos-path-panel-header`。`WebRuntimeCard` 嵌套选择证书/私钥时传入两者。
- 工作区选择器 `onMouseDown` 仅处理左键（`event.button === 0`），右键放行使 `contextmenu` 正常弹出；同时由 `picker-layers.ts` 统一层级：工作区选择器 10000、右键菜单 10010、Modal 10020、Popconfirm 10030、Tooltip 10040，右键菜单/Modal/Popconfirm/Tooltip 显式取对应 zIndex；工作区入口把 `onFloatingChange` 接到 `floatingOpen`，外点关闭在 `floatingOpen` 为真或点击落在 `.dsh-fnos-path-context-menu`、`.dsh-fnos-create-dialog`、`.semi-popconfirm`、`.semi-popover`、`.semi-modal-wrap`、`.semi-tooltip-wrapper` 内时让路。
- 样式 `.dsh-fnos-path-panel-tree .semi-tree-option.semi-tree-option-disabled > .semi-tree-option-label { cursor: not-allowed; }`：禁用光标只在条目文字区，不作用于整行；不得写指向 `.semi-tree-option-expand-icon` 的禁用规则，保证只选文件时目录的展开/收起图标保持正常样式与交互。
- `WebRuntimeCard`：`SelectedFile` 改为 `{ path, content }`；NAS 选择成功存 `entry.semanticPath || result.name`，电脑上传存 `file.name`；证书/私钥两行由 `FILE_ROW_META` 统一渲染，行内只有标签、上传/选择按钮与成功后的路径（`.dsh-fnos-webconfig-file-path`，过长省略并 Tooltip 全称），不再渲染「未选择」占位、PEM 说明与成对提示；Tooltip 用专用类 `.dsh-fnos-webconfig-path-tip`（`white-space: nowrap`、`width: max-content`、`max-width: calc(100vw - 24px)`、`overflow-wrap: normal`）单行展示，不再沿用 Semi 默认 240px 折行。

### 7. 授权选择器统一命名、文件过滤与非网关右键（本轮补充）

- **组件名与显示名**：组件统一称 `FnosAuthorizedPicker`，中文名「飞牛授权picker组件」；所有场景可见名固定为「文件与文件夹」（`inputPickerTitle`，九种语言已有译名）。删除 `FnosAuthorizedPickerProps` 的 `title`（原 `@deprecated`）与 `ariaLabel`，组件内标题栏、根节点与 Tree `aria-label`、右键菜单 `aria-label` 均直接取 `inputPickerTitle`；`FnosInputPickerButton` 的 `title`/`aria-label`、`WebRuntimeCard` 的 TLS `DshModal title` 与会话/工作区调用同步；移除旧键 `inputPicker`、`webConfigTlsPickerTitle`，避免同一组件多个名字。工作区入口图标自身仍取 `workspaceAuthorized`（「已授权的 NAS 目录」），它是入口说明而非组件名。
- **只选文件夹时过滤文件**：把树整理抽为纯函数 `applyPickerSelection(nodes, entries, selectionType, allowedExtensions)`（`client/input-references/picker-tree.ts`），`selectionType === 'folder'` 时 `flatMap` 去掉文件，递归处理已加载子节点；根加载、懒加载子节点、新建后合并、重命名后重拉共用该函数。只选文件时目录保留（可展开/收起）且不打 `disabled`，仅不匹配后缀的文件标 `disabled`；多选 `onChange` 与单选 `onSelect` 仍按 `isPickerEntrySelectable` 过滤不可选路径。
- **禁用样式只作用于条目文字**：SCSS `.dsh-fnos-path-panel-tree .semi-tree-option.semi-tree-option-disabled > .semi-tree-option-label { cursor: not-allowed; }`；不再整行设 `not-allowed`，不覆盖展开/收起图标颜色或光标。`applyPickerSelection` 单测覆盖嵌套过滤、目录不带 `disabled`、后缀不匹配才禁用、双向选择不过滤。
- **非网关右键**：`allowsContextMenu = allowContextMenu`（会话 `allowContextMenu`、工作区 `allowContextMenu: true`）；「打开」仅在 `showsFileManagerEntry`（`nas-iframe`/`nas-app`）渲染；「新增授权」仍按 `canManageDirectories = isFnosGatewayEnvironment()`；新建/重命名/删除走宿主同源路由，复制完整路径改用共享 `writeClipboard`（非安全上下文回退），不依赖 fnOS SDK。

### 8. TLS 证书来源记忆、可替换与托管路径展示（FNOS-076-09，10.1.19）

- **去掉 keep 来源**：`TlsSource` 改为 `'off' | 'upload' | 'nas'`；`DshSelect` 移除 `keep` 选项，删除 `keep` 分支与旧提示渲染；九语言文案移除 `webConfigTlsSourceKeep`、`webConfigTlsReady`，卡片不再渲染旧的说明文案。
- **来源持久化与恢复**：网关 `DshWebConfigDocument` 新增 `tlsSource?: 'upload' | 'nas'`；`parseDshWebConfigDocument` 仅接受 `upload`/`nas` 且需 `tls === true`；`validateDshWebConfigInput` 在 `tls: true` 时接受合法来源写入文档，缺省不写（旧调用方保持兼容），非法值报 `field: 'tls'` 的 `invalid-tls-source`（或沿用 `invalid-tls-material` 编码）；`tls: false` 时忽略来源。`writeDshWebConfigFile` 仅在 `tls === true` 且来源合法时落盘 `tlsSource`。插件契约 `DshWebConfigDocumentView`、`DshWebConfigSaveInput` 同步；宿主 `toDocumentView` 透传。客户端 `applySnapshot`：`resolved.tls !== true` → `off`；否则 `config.tlsSource === 'nas' ? 'nas' : 'upload'`（旧配置默认上传，保留已有材料）。`buildInput` 在启用时携带 `tlsSource`，关闭或恢复默认不携带来源字段。
- **已有材料复用与替换**：`tlsIncomplete` 改为 `tlsEnabled && (replacing ? !(cert && key) : !hasExistingTls)`，`replacing = cert !== undefined || key !== undefined`。已有材料就绪时选择 upload/nas 且不选新文件可直接保存来源；任一文件新选后必须成对。切换来源时清空未保存的新选择（`resetSelection`）；切换后按钮仍可用于再次上传/选择并覆盖，`DshUpload` 保持 `limit={1} showUploadList={false}`、成功后不隐藏按钮，NAS 选择按钮同理；不因 `cert`/`key` 已存在而禁用。`readUpload` 只保留内容到组件状态，从未上传的文件名改为按目标显示托管路径；`chooseNasFile` 保存前展示所选来源的语义路径，保存后 `applySnapshot` 回到托管路径展示。
- **托管路径进快照**：`GatewayWebConfigSnapshot` 新增可选 `tlsManaged?: { directory: string, certPath: string, keyPath: string }`，由 `readWebConfigSnapshot` 调用 `dshWebTlsPaths(runtime.paths.configPath)` 填充（即使 TLS 关闭也给出，固定文件名不含 PEM）；插件契约 `DshWebConfigSnapshotResponse` 镜像同字段；`readLocalWebConfigSnapshot` 用本地 `paths.configPath` 生成 `dshWebTlsPaths`（configPath 为空时不填）；网关 socket 转发原样透传。
- **语义路径纯函数**：新增客户端纯模块（如 `src/client/services/tls-managed-path.ts` 或共享 `src/shared/readable-path.ts`）导出与宿主 `readableFallbackPath` 一致的 `/volN` → `存储空间N`（zh）或 `Storage N`（其他）转换；同时提供 `resolveManagedTlsDisplay(snapshot, language)` 或等价函数，从 `tlsManaged.certPath/keyPath` 得出两行展示值，并在缺失 `tlsManaged` 时由配置目录回退或不显示。宿主 `authorized-directories.ts` 复用该纯函数保持同一语义；新增单测覆盖 `/vol2/@appdata/.../dsh-web-tls/server-cert.pem` 中英文输出、根路径、非 `/vol` 原样。客户端不依赖网络转换，保证新上传未落盘也立即完整。
- **展示策略**：电脑上传选中后，证书行显示 `tlsManaged.certPath` 的完整语义路径、私钥行显示 `tlsManaged.keyPath`，而不是本地 `file.name`；NAS 选择后显示 `entry.semanticPath || result.name`（保存前表示来源文件）；已保存 TLS 材料就绪且本次未选新文件时，两行均显示托管路径（供确认当前生效位置）。`DshTooltip` 仍单行展示完整路径，CSS 省略不变。
- **测试**：网关 `dsh-web-config.spec.ts`/`dsh-web-tls.spec.ts`/`dsh-web-control`（如有）补 `tlsSource` 校验、持久化回读、legacy 无字段默认、关闭移除、快照 `tlsManaged` 精确内容与沿用时保存来源；插件 `web-config-routes.spec.ts` 补本地保存回读与快照 `tlsManaged`/`tlsSource`；`web-runtime-card.spec.ts` 更新 keep 相关断言，补纯函数导出测试、静态与客户端请求体断言（恢复来源、上传显示托管路径、保持可替换）。

### 9. 非网关直连保存断流修复（FNOS-076-10，10.1.20）

- **根因**：非网关页面只走 `/plugins/dsh-fnos/web-config`。有 `GATEWAY_SOCKET` 的宿主（NAS 由网关拉起、用户经外部域名反代直连 DSH Web 端口）同步转发到网关管理员保存接口；网关 `apply` 中 `webProcess.reconfigure` 先 `stop()` 旧 DSH Web（SIGTERM），旧宿主正是等待网关响应的那个进程，浏览器请求随宿主退出断开，外部反代对关闭中的上游返回 404；随后网关已拉起新实例，所以用户看到「接口 404 但网关已在重启 dsh web」。网关环境页面由独立网关进程接收请求，不依赖旧宿主回包，不受影响；本地独立 `dsh web` 已先回包再退出，也不受影响。
- **网关（`gateway-server.ts`、`web-config-control.ts`、`types/gateway.ts`）**：保留同步 `POST /__fnos-gateway/control/web/config`（网关环境与既有测试契约不变）。新增仅管理员可用的异步接口 `POST /__fnos-gateway/control/web/config/async` 与状态查询 `GET /__fnos-gateway/control/web/config/operation?id=<operationId>`（只接受本网关生成的不透明 id）。异步接口完成 JSON 读取（非法 JSON 400、超限 413 同步返回）后立即 `202 { accepted:true, operationId }`，`setImmediate` 后台 `await webConfig.apply(value)`；成功记录 `succeeded` 与 `{...snapshot, restarted:true}`，`DshWebConfigError` 原样记录 `failed` 的 HTTP 状态、`error`、`message`、`fields`、`snapshot`，其他异常记录 500 `web-config-save-failed`。操作表有界（按完成时间淘汰最旧），状态查询返回 `{ operationId, state: 'pending'|'succeeded'|'failed', status, result | error, message, fields, snapshot }`，未知 id 404 `web-config-operation-not-found`。需要测试注入延迟/决定函数以确定性断言先 202 后完成。
- **宿主（`web-config-routes.ts`）**：有网关套接字时 POST 先读请求体（超限 413、无效错误沿用），生成 `operationId`，先 `sendJson(res, 202, { ok:true, accepted:true, operationId, action:'gateway-async' })`，再在响应发出后（如 `setTimeout` 约 120ms，参考 `web-actions-routes` 的 `GATEWAY_DISPATCH_DELAY_MS`）调用网关异步保存；若触发失败（套接字不可用、网关 4xx/5xx），宿主本地记录该 `operationId` 的失败结果（message 可读），供页面查询。宿主增加 `GET ?operation=<id>`：优先查询宿主本地失败/待发记录，否则经套接字转发网关操作状态；连接失败或查询异常返回 503 `web-config-operation-unavailable` 并带可重试标志。未知/非法 `operation` 400；无 `operation` 的 GET 保持现状（读快照）。无网关套接字的本地独立 `dsh web` 保存分支保持同步 200/202 行为。注意触发的异步保存仍必须补 `x-requested-with: fetch` 与 `x-trim-isadmin: true`。
- **客户端（`web-config-client.ts`、`WebRuntimeCard.tsx`）**：`saveDshWebConfig` 识别 `202 { accepted:true, operationId }` 后进入轮询（可注入定时器、轮询间隔与总超时以便测试，默认间隔约 600–1000ms、总时限覆盖网关 120 秒健康检查并留余量，如 150 秒；每轮请求设超时）。轮询 GET 同源代理 `/plugins/dsh-fnos/web-config?operation=<encoded>`（带 `cache:'no-store'`、`credentials:'same-origin'`、`accept:'application/json'`，可带 `x-requested-with:'fetch'`）；期间网络错误、404（旧实例/反代短暂）、502/503、HTML/非 JSON 或 `pending` 继续，直到 `succeeded`（校验快照后返回）或 `failed`（抛 `DshWebConfigSaveError`，422 带回滚快照与字段）。超时抛 `DshWebConfigSaveError(504, 'web-config-save-timeout', 可读消息)` 或等价错误，不假成功。卡片在等待期间保持保存按钮 loading/禁用其他操作；收到成功快照后 `applySnapshot` 并 Toast 已保存；422/400 按既有文案展示并回填快照。同步成功/失败响应行为不变。
- **测试**：网关新增异步控制单测：管理员/缺标记 403、非法 JSON 400、先 202 后后台成功（含 `restarted:true` 与快照）、后台校验 400 字段错误、后台 422 回滚快照、未知 id 404、操作表有界淘汰；保留同步契约测试。宿主新增：POST 有网关时先返回 202 且不等待网关保存响应（桩延迟/永不回包）、响应发出后才收到网关异步保存请求（带管理员标记）、查询 `?operation=` 转发与本地失败记录、未知 operation 400、GET 无 operation 仍读快照；真实套接字集成测试验证旧宿主式请求在被网关停止前已收到 202（或至少宿主先写响应）。客户端新增：202→轮询 pending→succeeded 返回快照；轮询期间模拟 404/502/HTML/网络错误仍成功；failed 422 带快照抛错；400 字段错误；超时抛可读错误不假成功；同步 200/4xx 既有用例保持。卡片静态契约允许新文案/状态。

### 10. Web 参数来源文案与对外访问地址保留输入（FNOS-076-11，10.1.21）

- **去掉「菜单配置」来源标签**：`WebRuntimeCard` 不再为 `sources.* === 'config'` 渲染来源标签与「菜单配置」文案（`sourceTag` 对 `config` 返回 `null`），保留 `env`/`default`/`runtime` 的来源标签；九语言移除 `webConfigSourceConfig` 键，其余三个来源键与只读提示保留；字段标签仅显示字段名。
- **对外访问地址原样保存**：`parseDshWebPublicUrl` 仍校验绝对 http(s)、无空白/控制字符、无 query/fragment/凭据与主机名，但不再追加尾 `/` 并原样返回输入文本；`validateDshWebConfigInput`/`parseDshWebConfigDocument`/`resolveDshWebConfigFromFiles` 与 `writeDshWebConfigFile` 原样落盘和回显 `publicUrl`，`buildDshWebArgs` 原样传给 `--public-url`。说明：上游 DSH 0.3.0-rc.2 启动解析时仍会将内部公布地址规范化为尾斜杠，本仓库不写回用户配置，界面与 `dsh-web.json` 保留用户填写形式。
- **测试**：网关 `dsh-web-tls.spec.ts` 更新 publicUrl 规则/校验/解析/保存与回滚断言（无尾斜杠保留、带尾斜杠保留）；宿主 `web-config-routes.spec.ts` 本地保存 `publicUrl` 无尾斜杠后落盘/回读均原样、带斜杠亦正常；客户端 `web-runtime-card.spec.ts` 静态契约断言不再引用 `webConfigSourceConfig`，九语言无「菜单配置」文案。

### 11. 可信访问地址多行输入与对外访问地址辅助补充（FNOS-076-12，10.1.22）

- **可信访问地址改多行**：共享包 `@tnnevol/dsh-semi-ui` 新增导出 `DshTextArea`（转发 Semi `input/textarea` 与 `TextAreaProps`）；`WebRuntimeCard` 用 `DshTextArea` 渲染可信访问地址（`rows=4`、`placeholder={t('webConfigFieldTrustedPlaceholder')}`），placeholder 说明一行一个 `host[:port]`，其余输入框仍不使用 placeholder 充当默认值。快照里英文逗号串通过 `trustedTextFromComma` 展示为一行一个；`buildInput` 用 `trustedCommaFromText` 把多行文本按行拆分、trim、去空行、去重后拼成英文逗号串提交（兼容粘贴英文逗号）；`dirty` 比较也按规范化后的逗号串判断，避免仅空行/逗号差异误判有修改。九语言 `webConfigFieldTrustedHint`/`webConfigInvalidTrusted` 改为「一行一个 host[:port]」，新增 `webConfigFieldTrustedPlaceholder`、`webConfigTrustedMissingTitle/Body/Confirm`。
- **对外访问地址联动检查**：客户端新纯函数 `client/services/web-config-trusted.ts`：`checkPublicUrlTrusted(publicUrl, trustedText, listenerScheme)` 用与网关 `parseDshWebPublicUrl` 相同的格式限制解析对外地址，得到浏览器实际发送的 Host authority（`url.host`，小写、默认端口省略、IPv6 保留方括号）；按上游 `client-connection` 的 `isTrustedAuthority` 口径逐条判断：不带端口的条目匹配该域名任意端口，带端口的条目精确匹配 `hostname:port`；默认端口按监听协议解析（`listenerSchemeForTls(tlsEnabled)`：TLS 开为 `https:`，否则 `http:`），因此 `host:443` 只在 HTTPS 监听下覆盖无端口的 `https://host`，HTTP 监听下不误判。对外地址为空或格式非法返回 `undefined` 不弹补充提示；空的可信列表不会覆盖任何对外地址。
- **辅助补充交互**：点击保存（或 Ctrl/Cmd+S）时若检查到未覆盖，弹出 `DshModal` 确认框（标题 `webConfigTrustedMissingTitle`、正文 `webConfigTrustedMissingBody` 中的 `{address}` 替换为待补充的 authority、确认按钮「加入并保存」、取消按钮复用 `cancel`）；点确认调用 `appendTrustedEntry` 把 authority 作为新行追加到可信地址文本（已有同名条目忽略大小写不重复），把文本域更新为新列表并立即以同一份输入继续提交保存；点取消只关闭弹框，不保存且不改动用户已填输入。保存进行中/页面只读时行为不变；确认弹框不改变保存按钮的 loading/disabled 表达式。
- **测试**：新增 `tests/client/web-config-trusted.spec.ts` 8 条覆盖多行↔逗号互转/去重/追加、无端口与精确端口、默认端口按监听协议判断、IPv6、空值与非法地址不提示；`web-runtime-card.spec.ts` 增加 FNOS-076-12 静态契约（`DshTextArea`、唯一 placeholder、回填按行、提交按逗号、检查与确认追加调用、九语言键）；共享包 `components.spec.ts` 校验 `DshTextArea` 导出。

### 12. Web 参数卡片移除顶部保存说明（FNOS-076-13，10.1.31）

- `WebRuntimeCard` 顶部不再渲染 `<p className="dsh-fnos-webconfig-intro">{t('webConfigIntro')}</p>`；删除 `.dsh-fnos-webconfig-intro` 样式与九语言 `webConfigIntro` 键（中英文 + 其余七语言）。
- 保存/恢复/重启失败、TLS 文件读取失败继续在 catch 分支调用 `notifyFailure(...)`（Toast），成功调用 `notifySuccess(...)`；不在页面堆叠状态文案，不改变校验、回滚与只读环境行为。
- 静态契约测试 `web-runtime-card.spec.ts` 增加断言：卡片、样式与九语言均不含已删除的 intro 文案/键，保存与 TLS 失败分支仍调用 Toast。

## 影响范围分析

| 文件 | 变更 |
| --- | --- |
| `packages/fnos-gateway/src/server/gateway-server.ts` | 重启接口去管理员标记、202 后台重启、会话重置 |
| `packages/fnos-gateway/src/install-callback-helper/{common.ts,index.ts}` | 删除孤儿/悬空自有插件清理与子命令 |
| `apps/fn-deepseek-harness/cmd/install_callback` | 删除清理函数与调用、去重安装函数、`file:` spec 收敛 |
| `plugins/dsh-fnos-plugin/src/host/{web-config-routes.ts,web-actions-routes.ts,local-web-restart.ts}` | Web 参数宿主代理/只读快照、全 Web 重启路由与独立自重启助手 |
| `plugins/dsh-fnos-plugin/src/client/services/{web-config-client.ts,web-actions.ts,app-auth.ts,authorized-directory-picker.ts}` | 环境切换地址、轮询重载、`buildAppAuthUrl`+`openURL` 授权 |
| `plugins/dsh-fnos-plugin/src/client/{index.ts,shortcuts/workspace-authorized-shortcut.ts,picker-layers.ts}` | 运行时判据、移动端气泡禁用、工作区右键放行与选择器浮层层级/外点豁免 |
| `plugins/dsh-fnos-plugin/src/components/{FnosConfigDialog,AuthorizedDirectoriesCard,FnosAuthorizedPicker,WebRuntimeCard,FnosFooterEntry,FnosSessionLogHeaderAction}.tsx` | 全环境渲染、网关限定按钮、嵌套 props、路径展示、只读提示 |
| `plugins/dsh-fnos-plugin/src/client/locales*.ts` | 新增 `webConfigSourceRuntime`、`webConfigReadonlyHint`，更新 `webConfigUnavailableHint` |
| `plugins/dsh-fnos-plugin/src/styles/index.scss` | 嵌套透明/去阴影、路径与只读提示样式、禁用光标 |
| `plugins/dsh-fnos-plugin/tests/**`、`packages/fnos-gateway/tests/**` | 更新受影响契约断言，新增宿主代理/重启/选择器契约用例 |
| `docs/**`、i18n | FNOS-076 需求/计划/测试文档、索引、sidebar、插件文档与发布说明 |

未改动：上游 DSH 依赖与源码、`published-dsh-plugins.json` 内容、凭据与模型配置。

## 架构与数据流

```mermaid
flowchart LR
  subgraph Client["DSH Web 页面"]
    M["侧栏 飞牛OS 菜单"] -->|"POST /plugins/dsh-fnos/web-actions/restart"| H
    W["飞牛设置 Web 参数"] -->|"网关环境 GET/POST 控制接口"| G
    W -->|"非网关 GET/POST 宿主代理"| P
    A["授权目录添加授权"] -->|"nas-web: buildAppAuthUrl + openURL"| S["fnOS 系统授权页"]
  end
  H["宿主 web-actions-routes"] -->|"Unix socket POST web/restart"| G["fnOS 网关"]
  G --> R["webProcess.restart() 后台执行"]
  H -->|"独立 dsh web: helper + appExit"| N["新 DSH Web 进程"]
  P["宿主 web-config-routes"] -->|"有 GATEWAY_SOCKET 转发"| G
  P -->|"无网关: 本地只读快照 editable:false"| F["dsh-web.json / dsh-web.env / 进程实时值"]
```

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 | 状态 |
| --- | --- | --- | --- | --- | --- |
| PLAN-FNOS-076-T01 | FNOS-076-01 / AC-01 | 网关重启接口、宿主重启路由与独立自重启助手、客户端轮询重载、Desktop 判据 | 统一环境判定 | 网关 `web-restart` 4 条、宿主 `web-actions-routes` + `local-web-restart`、客户端 `web-actions` 单测 | 已完成 |
| PLAN-FNOS-076-T02 | FNOS-076-02 / AC-02 | 全 Web 注册自定义菜单，宿主桥条目按环境显隐，移动端禁用气泡 | T01 运行时判据 | `session-log-menu`、`package-contract` 静态契约 | 已完成 |
| PLAN-FNOS-076-T03 | FNOS-076-03 / AC-03 | 宿主 Web 参数代理与本地只读快照、客户端地址切换、只读提示与九语言 | FNOS-073 统一判据 | `web-config-routes` 9 条、`web-runtime-card` 单测与静态契约、类型检查 | 已完成 |
| PLAN-FNOS-076-T04 | FNOS-076-04 / AC-04 | 授权目录卡片/选择器按钮仅网关显示，`openFnosAppAuth` 改 `buildAppAuthUrl`+`openURL` | 网关判据 | `config-dialog`、`web-runtime-card`、`input-picker-geometry` 静态契约 | 已完成 |
| PLAN-FNOS-076-T05 | FNOS-076-05 / AC-05 | 移除 `@tnnevol/*` 清理与 helper 子命令，清单内 `file:` 收敛 | 引用会话确认的方案 | `bundled-plugin-install` 17 条、`bash -n`、`build:app` 产物无清理符号 | 已完成 |
| PLAN-FNOS-076-T06 | FNOS-076-06/07/08 / AC-06 | 移动端气泡、选择器右键/嵌套 props/禁用光标、TLS 路径与提示移除 | T04 | `web-runtime-card`、`config-dialog`、`input-picker-geometry`、插件构建 | 已完成 |
| PLAN-FNOS-076-T07 | 全部 / AC-07 | 补齐需求/计划/测试文档、索引/sidebar、插件文档与应用说明；按流程版本与构建；包级全量检查 | T01–T06 | 插件/网关全量单测、typecheck、build、`git diff --check`、`pnpm run version -- patch --yes` | 已完成（10.1.18 版本与真机复验见 validation 记录） |
| PLAN-FNOS-076-T08 | FNOS-076-09 / AC-07 | 去掉 keep 来源；`tlsSource` 持久化/恢复与契约同步；`tlsManaged` 快照路径；客户端语义化展示与可替换保存；九语言清理；文档与测试 | T06 | 插件/网关全量单测、typecheck、插件与网关 build、`git diff --check`；真实 NAS 待升级复验 | 已完成（包级与真实 NAS 升级复验；见 validation 10.1.19） |
| PLAN-FNOS-076-T09 | FNOS-076-10 / AC-09 | 网关异步保存与操作状态查询、宿主先 202 后触发并代理状态、客户端轮询成功/失败/超时；回归测试与文档 | T08 | 插件/网关全量单测（含真实进程回归）、typecheck、插件/网关 build、`git diff --check`；真实 NAS 待升级复验 | 包级完成，真机待复验 |
| PLAN-FNOS-076-T10 | FNOS-076-11 / AC-10 | 去掉「菜单配置」来源标签与九语言键；`publicUrl` 保留输入不自动补 `/`；更新网关/宿主/客户端测试与文档 | T09 | 插件/网关全量单测、typecheck、插件/网关 build、`git diff --check`、本地 x86 FPK；真实 NAS 待升级复验 | 进行中 |
| PLAN-FNOS-076-T11 | FNOS-076-12 / AC-11 | 共享包导出 `DshTextArea`；可信访问地址多行展示/编辑、placeholder 与九语言文案、按行拼英文逗号提交；对外地址域名/端口覆盖检查与确认补充弹框；纯函数与静态契约测试；文档与版本 | T10 | 共享包/插件/网关全量单测与类型检查、插件与网关构建、`git diff --check`、`fnos-dsh-cli check --sdd`、本地 x86 FPK；真实 NAS 待统一部署后复验 | 进行中（真实 NAS 待用户通知后验收） |
| PLAN-FNOS-076-T12 | FNOS-076-13 / AC-13 | 移除 `WebRuntimeCard` 顶部保存说明与旧样式；删除九语言 `webConfigIntro` 键；补静态契约与保存失败 Toast 分支断言；同步 `dsh-fnos` 插件文档、应用说明与九语言应用 changelog | T11 | `web-runtime-card.spec.ts`、插件全量单测与 typecheck、`check --sdd`、`check --i18n`、文档构建与本地构建产物检查；真实 NAS 应用中心升级与 Chrome 验收按用户指示暂缓，待通知后执行 | 包级完成，真机待通知后部署验收 |
| PLAN-FNOS-076-T13 | FNOS-076-14 / AC-13 | `AuthorizedDirectoriesCard` 刷新按钮移出网关门控并保留写操作显隐；删除降级提示状态写入与 `validateUnavailable` 九语言键，`authorized-directories-eviction.ts` 不再返回 `noticeKey`；同步卡片/剔除/加载契约测试、用户文档与 changelog | T04、T12 | `config-dialog.spec.ts`、`authorized-directories-card-eviction.spec.ts`、`menu-loading-states.spec.ts`、`dsh-fnos` 插件全量测试与 typecheck、`check --sdd --i18n`、本地 DSH Web 非网关页面复核 | 包级与本地 DSH Web 完成；真实 NAS 部署验收待用户通知 |
| PLAN-FNOS-076-T14 | FNOS-076-15 / AC-14 | 在 `dsh-fnos` 宿主侧包装 `workspaceChanges.summary`：监听 `workspace/changes` 事件把摘要按 Session 落盘到 profile，服务返回时优先实时值、其次缓存、最后有效空摘要；仅持久化摘要，不复制 diff 快照 | T04 | `workspace-changes-cache.spec.ts` 单测覆盖落盘/重启回读/事件写入时序/非法 Session id/服务释放；插件全量测试与 typecheck；本地非网关 `dsh web` 以真实 HTTP 请求验证历史会话 200 与缓存回读 | 包级与本地 DSH Web 完成；真实 NAS 部署验收待用户通知 |
| PLAN-FNOS-076-T15 | FNOS-076-16 / AC-15 | 日志页脚 `DshSwitch` 改为 Semi `size="small"`，外框 26×16，保留 24px 页脚行内居中；不覆盖 Semi 内部轨道/圆钮 | T04 | `log-auto-refresh.spec.ts` 静态契约；插件全量测试、typecheck；真实 NAS 11.0.7 测量开关与页脚尺寸 | 完成（包级 + 真实 NAS 11.0.7） |

## 验证层次与环境

- **包级（Vitest/Node）**：插件宿主路由、客户端服务、静态契约与语言包；网关重启接口与安装回调/helper。
- **构建**：`pnpm --filter @tnnevol/dsh-fnos build`、`pnpm --filter @tnnevol/fnos-gateway build:app`、`pnpm --filter @tnnevol/fnos-gateway build`；确认产物含新路由/文案且不含被删除的清理符号。
- **真实验证**：10.1.18 已在真实 x86 fnOS NAS 经应用中心升级并在应用中心 iframe 复验选择器统一命名、TLS 只选文件禁用样式与会话右键，见[真机记录](/validation/FNOS-076-nas-release-10.1.18-2026-12-22)；10.1.19 已在同一真实 NAS 升级并复验 TLS 来源下拉去 keep、上传显示完整托管语义路径与已选后替换、来源刷新恢复、已有材料只改来源、关闭后清理并恢复原配置，见[10.1.19 真机记录](/validation/FNOS-076-nas-release-10.1.19-2026-12-22)；只选文件夹过滤、非网关直连页面、NAS 实际选文件替换与 NAS App/独立页等其余环境仍待补验。
- **本轮验证（FNOS-076-14）**：插件 typecheck 与全量 **83 文件 / 1218 条**通过；本地 DSH Web（非网关环境）实际打开飞牛设置 → 授权目录：卡片顶部只显示刷新图标按钮（32×32、aria-label「Refresh」、靠右），不显示添加授权与取消授权；刷新后不出现「无法校验权限」提示；已知失效项剔除与无法判定项保留由单测覆盖。
- **本轮验证（FNOS-076-15）**：`workspace-changes-cache.spec.ts` 5 条通过，覆盖摘要落盘、模拟 Host 重启后由新 service 实例回读、事件 append 后写入时序、非法 Session id 拒绝与服务释放还原。本地非网关 `dsh web` 以真实 HTTP 验证：历史会话 `api/changes.summary?...` 由 404 变为 200 `{"turn":1,"cwd":"","files":[],"total":0,"added":0,"deleted":0}`；写入真实格式缓存后同一接口返回缓存中的 `turn/cwd/files/added/deleted`。边界：升级前已丢失的旧摘要与逐文件 diff 快照无法追溯重建。
- **本轮验证（FNOS-076-16）**：`log-auto-refresh.spec.ts` 断言开关使用 `size="small"` 且外框 26×16；真实 NAS 安装 11.0.7 后测量开关 `26×16px`（`semi-switch-small`）、页脚 `579×24`、工具条 `579×24`，视觉不再过大。
- **10.1.20 真机复验计划**：升级后经非网关直连入口保存 Web 参数，确认请求先返回 202、页面等待重启并最终显示保存成功（无 404 失败 Toast）、回填最终快照；再用非法端口/无法绑定的参数确认失败提示与回滚仍可读；若用户提供外部反向代理日志或请求记录，一并记录证据；验证后恢复 NAS 原配置。

## 风险与回滚

- 独立 `dsh web` 自重启依赖命令行形态（`web` 子命令与非内嵌模式）；非标准启动形态返回 409/503 可读错误，不误杀进程。
- 本地只读快照仅读取本机配置与进程环境，不写盘；保存能力仍只存在于网关控制接口。
- 异步保存的操作记录只保存在网关进程内存，网关重启会丢失；页面轮询超时提示用户刷新核对，不假成功。触发异步保存前宿主先回 202，若网关接口不可达，宿主本地失败记录需保留到页面查询或被淘汰（有界表）。
- 若需回滚，功能提交与版本提交分离，可按提交回退；发布远端由用户手动推送。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-21 | 初始计划：落地 T01–T06 源码与包级用例，T07 文档与版本收尾。 |
| 2026-12-22 | 10.1.12 真机复核后追加修复：选择器浮层层级常量与工作区入口外点豁免；TLS 路径 Tooltip 单行；补静态契约测试；目标版本 10.1.13。 |
| 2026-12-22 | 10.1.16 真机排查发现主题缓存 `unset systemTheme` 每 2.3–2.6s 重发并放大模型/翻译/凭据刷新；10.1.17 改为按会话目标值抑制并补回归，真机复验通过。 |
| 2026-12-22 | 10.1.18 真机复验（挂靠进行中的 FNOS-076）：应用中心从 10.1.17 升级成功；iframe 中验证输入区按钮/浮层/右键菜单/TLS 弹框统一「文件与文件夹」，只选文件时禁用类只在文件、样式只作用 label，目录及折叠图标保持正常；只选文件夹过滤、直连非网关页面与菜单写操作未覆盖。 |
| 2026-12-22 | `FnosAuthorizedPicker` 中文名定为「飞牛授权picker组件」，所有场景统一显示「文件与文件夹」；新增纯函数 `applyPickerSelection` 过滤只选文件夹时的文件；禁用光标仅落到条目文字、不落到展开图标；非网关右键可用且复制走共享回退。 |
| 2026-12-22 | 10.1.19：去掉「沿用已安装的证书」；`dsh-web.json` 持久化 `tlsSource`（upload/nas）并恢复；已有材料可只保存来源或成对替换；快照新增 `tlsManaged`，上传后立即展示完整 NAS 托管语义路径；补网关/宿主/客户端用例。 |
| 2026-12-22 | 10.1.20：非网关直连保存 Web 参数因旧宿主同步等待网关重启响应而断流误报 404；新增网关异步保存与操作状态查询，宿主先 202 后触发并代理状态，客户端轮询最终结果并容忍重启期瞬断；保留同步保存、管理员校验与 422 回滚。 |
| 2026-12-22 | 10.1.21：按用户截图反馈去掉 Web 参数卡片的「菜单配置」来源标签及九语言键；`publicUrl` 不再自动补尾斜杠，校验、保存、读取与回显原样保留用户输入（含无 `/` 与带 `/`）。 |
| 2026-12-22 | 10.1.22：可信访问地址改共享 `DshTextArea` 多行输入（一行一个 `host[:port]`，placeholder 说明格式，提交时按行拼英文逗号、去空行与重复）；新增 `web-config-trusted.ts` 检查对外访问地址域名与端口是否被可信地址覆盖（无端口条目覆盖任意端口、带端口条目精确匹配、按 TLS 监听协议解析默认端口），缺失时弹框确认追加到列表并继续保存；九语言文案与测试同步。 |
| 2026-12-24 | 10.1.31：`WebRuntimeCard` 去掉顶部「保存后重启 DSH Web，失败自动回滚。」静态说明及旧样式 `.dsh-fnos-webconfig-intro`，九语言删除 `webConfigIntro`；保存/恢复失败继续由 `notifyFailure` 弹出 Toast，补静态契约断言。同步 FNOS-076-13、文档与版本。 |
| 2026-12-25 | 按用户截图反馈追加 FNOS-076-14：授权目录刷新按钮全环境显示（保留添加/取消授权仅网关）；移除「已按保存的记录展示目录；当前无法校验权限」降级提示及九语言键 `validateUnavailable`，保持失效剔除/未知保留语义；新增回归断言与文档。 |
| 2026-12-25 | 追加 FNOS-076-15：`workspaceChanges.summary` 包装与 profile 摘要缓存；宿主重启后旧轮次 `changes.summary` 返回缓存摘要，未命中返回有效空摘要，消除 404 与客户端永久 missing。 |
| 2026-12-25 | 追加 FNOS-076-16：日志「自动刷新」开关改为 Semi 小号 26×16，页脚 24px 行内居中；补静态契约与真机尺寸验证。 |
