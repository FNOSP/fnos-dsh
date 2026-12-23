---
feature: FNOS-079, FNOS-078
acceptance: 真实 NAS 应用中心升级 10.1.28 后，用 Chrome 逐项复核 FNOS-079 设置菜单加载骨架/数据/空态/失败重试与 FNOS-078 日志前缀清理
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.28
pluginVersion: 10.1.28
verifiedAt: 2026-12-23
status: partial
---

# FNOS-079 / FNOS-078 Release 10.1.28 真实 fnOS NAS 逐菜单验收记录（2026-12-23）

> 关联：[需求 FNOS-079](/requirements/FNOS-079-settings-menu-loading-states)、[计划 PLAN-FNOS-079](/plans/PLAN-FNOS-079-settings-menu-loading-states)、[测试 FNOS-079](/tests/FNOS-079-settings-menu-loading-states)、[需求 FNOS-078](/requirements/FNOS-078-runtime-log-request-prefix)、[测试 FNOS-078](/tests/FNOS-078-runtime-log-request-prefix)。

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | NAS 桌面 `http://192.168.0.19:5666/`（已登录 Chrome 会话）；应用中心 iframe 与 NAS Web 独立页 `http://192.168.0.19:5666/app/fn-deepseek-harness/` |
| 应用 | `fn-deepseek-harness`，从 **10.1.27** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.28**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.28） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.28-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.28-dsh-0.3.0-rc.2.fpk`（1,534,823 字节，SHA-256 `cbe9c61d7e2b0b9ce255a554727a830e45bbd2514193859129569c726ea9bbb9`）；构建日志 `tmp/fnos079-fpk-build.log` |
| 验收人 | agent 通过 Chrome DevTools 操作 0.19 页面并读取只读接口；未用 SSH 改动 NAS 文件、配置、凭据或授权数据 |
| 升级方式与结果 | 在桌面打开应用中心 DeepSeek Harness → 手动安装/更新 → 从电脑上传上述 FPK（临时本机文件服务提供同源下载，验证后停止）；向导显示「更新中 DeepSeek Harness」35% → 85% → 完成；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 `@tnnevol/dsh-fnos` **10.1.28**，应用页正常加载 |
| 测试注入方式 | 运行/日志/选择器的慢请求、SSE 断流、空数据与失败分支均通过 Chrome 页面内临时 `fetch`/`EventSource` mock 观察；只影响当前页面、不修改 NAS；结束前清理页面 hook 并刷新；Web 参数、代理、npm 镜像、目录写操作与会话导出未执行真实保存，未改 NAS 持久配置 |

## 升级与版本确认

- 本地构建 x86 FPK 后，经 Chrome 在应用中心按正常升级入口上传；安装向导完成。
- 升级后 `GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 中 `@tnnevol/dsh-fnos` 版本为 `10.1.28`；`GET .../outbound-proxy` 返回 `available:true, proxyUrl:"", noProxy:[]`；`GET .../web-config` 与 `.../plugins/installed` 正常返回真实数据。
- 所有菜单测试均在真实 NAS 的已登录页面进行；页面内临时 mock 未持久化到 NAS。

## FNOS-079 逐项验证结果

### 1. 授权目录 AuthorizedDirectoriesCard

- 延迟 `/plugins/dsh-fnos/authorized-directories` 1200ms 切回「授权目录」：只渲染 `.dsh-fnos-authorized-skeleton` 3 行，`aria-busy=true`、`aria-live=polite`、隐藏文案「正在加载授权目录…」；无旧列表、无空态；返回后 2 个用户目录 + 4 个共享目录真实数据。
- 点刷新并延迟同一接口：只骨架、无旧列表/空态，刷新按钮 `data-spinning=true` 且 disabled；完成恢复 `false` 与真实列表。
- mock 空 `{directories:[]}`：只显示 `.dsh-fnos-authorized-empty` 缺省组件「当前应用尚未授权 NAS 目录。」与插画，无骨架、无列表、无重试。
- mock 503 `{error:"fnos-authorized-directory-request-failed"}`：只显示缺省组件「当前环境无法使用 fnOS 授权接口。」+「重试」；点重试并延迟 1200ms 时错误消失、回到 3 行骨架，完成后恢复真实 2+4 数据。通过。

### 2. Web 参数 WebRuntimeCard

- 延迟 `/__fnos-gateway/control/web/config` 或 `/plugins/dsh-fnos/web-config` 1400ms：只显示 3 个 `.dsh-fnos-webconfig-skeleton-field` 表单骨架（`aria-busy=true`、文案「正在读取 Web 参数…」），无表单、无缺省页；完成后回填真实监听地址、端口、可信访问地址、对外访问地址与 TLS（HTTPS）字段。
- 两路由 mock 503：只显示 `DshEmpty`「无法读取 Web 参数 / 读取 Web 参数失败，请稍后重试。」+「重试」，无输入项；点重试延迟 1200ms 时回到 3 字段骨架，完成后恢复真实输入。通过。未执行保存/恢复默认。

### 3. 工具箱 → 高级设置

- 慢请求/失败注入验证 npm 镜像（`ToolboxSectionSkeleton` 三行工具骨架）、依赖修复（`ToolboxSectionSkeleton rows=1`）、自定义索引（`.dsh-fnos-idx-skeleton` 三行）、出向代理（`MenuSkeleton variant="form" rows=2` 带动作）：各区域加载时只显示自身形态骨架，均不闪缺省页；完成后显示真实 npm nrm 2.1.0 与 7 个镜像源（npm 当前高亮）、依赖修复正常表单/结论区、索引「已开启」+两个推荐源及设置/移除、出向代理空表单与禁用放弃/保存。
- **npm 镜像**：mock 500 只显示 `role=alert`「HTTP 500」+「重试」，无骨架/列表/缺省页；延迟重试回到三行工具骨架；mock `{available:true,version:"2.1.0",mirrors:[]}` 显示缺省组件「还没有配置 npm 镜像源。」+卸载；mock `{available:false,reason:"nrm-not-installed"}` 显示「未检测到 nrm。安装后即可管理 npm 加速源：」+安装按钮；恢复真实 7 源。通过。
- **依赖修复 → agent skill**：mock 503 时显示独立 alert「HTTP 503」+「重试」，无骨架、无缺省页、无操作按钮；延迟重试显示单行工具骨架；mock 空 `{root:...,present:[]}` 时真实显示缺省组件「没有需要清理的 skill。」与插画（**BUG-08：用户截图要求去除该缺省页**）；恢复真实空结果。加载骨架文案为 `menuLoading`「正在加载…」。失败/重试/空态互斥通过；缺省页按用户反馈在 10.1.29 去除。
- **自定义索引 PluginIndexPanel**：mock 空源 `{marketAvailable:true,configured:[],missing:[],recommended:[],marketEnabled:true,sources:[]}` 时头部正常 + `DshEmpty`「还没有配置自定义插件索引源。」+ 插画；有源两行（`源甲 https://... 移除` 与 `https://... 添加`）；mock 500 为独立 alert「HTTP 500」+「重试」且无开关；延迟重试显示 `.dsh-fnos-idx-skeleton` 三行后恢复。**BUG-05**：加载骨架读屏文案使用 `t('loading')`，朗读为「正在加载授权目录…」而非索引语义；10.1.29 改用 `indexLoading`「正在读取插件索引源…」。状态互斥通过。
- **出向代理 OutboundProxyCard**：mock GET 500 时显示缺省组件标题「当前环境无法配置代理」与提示「无法定位 DSH 主目录的 .env 文件。」+重试（**BUG-07**：读取失败被误报为环境不可用）；延迟重试显示 `MenuSkeleton variant="form" rows=2 withAction`（2 字段 + 2 动作），完成后恢复空表单、放弃/保存禁用；真实 GET 返回 `{available:true,proxyUrl:"",noProxy:[]}`。未保存真实配置。状态互斥通过；错误分支 10.1.29 修正为「无法读取代理配置 / 读取代理配置失败，请稍后重试。」。

### 4. 工具箱 → 插件管理（InstalledPluginsPanel）

- 延迟 `/plugins/dsh-fnos/plugins/installed`（含 `?updates=1`）1500ms 并强制挂起 updates SSE：只显示 4 行 `MenuSkeleton`（每行带动作占位，label「正在读取已安装插件…」），无工具栏、无卡片、无 alert；完成后显示 6 张真实卡片（fnOS 10.1.28 内置、插件市场 1.88.8、fnOS CLI 0.9.0、钉钉 0.3.0-rc.2、飞书 0.3.0-rc.2、dsh-pet 0.4.14），`data-spinning=false`。
- 点刷新（SSE 等待中）：工具栏消失、只 4 行骨架；收到 `snapshot` 恢复卡片且 `data-spinning=true`；收到 `updates` 卡片更新「有新版本 1.2.0」且仍 spinning；收到 `done` 后 `data-spinning=false`、流关闭。
- mock 500：只显示 `role=alert`「读取已安装插件失败：HTTP 500」+「重试」；延迟重试显示 4 行骨架；mock `{available:true,plugins:[]}` 显示缺省组件「还没有安装任何插件。」；mock `{available:false,reason:"profile-unreadable",plugins:[]}` 显示「读不到插件列表：profile-unreadable」。恢复真实 6 卡。通过。未实际拨动 SwitchWithLoading 开关（避免改真实插件启停状态）。

### 5. 工具箱 → 统一网关（GatewayProxyCard）

- 延迟 `/plugins/dsh-fnos/gateway/proxy-paths`：只显示 3 行 `MenuSkeleton`（label「正在读取统一网关设置…」），无 textarea/缺省页；完成后真实显示「已启用」7 个自动分组：`/connect`(1)、`/dsh-market`(68)、`/dsh-pet-7340`(1)、`/fnos-plugins`(2)、`/open-in-app`(3)、`/pairing`(4)、`/timeline`(1) + 手动补充 textarea + 放弃/保存。
- mock 503：显示 `DshEmpty`「当前环境不支持统一网关配置」+说明+重试，无编辑区；点重试延迟后回到 3 行骨架，再恢复真实数据。
- mock `auto:{available:false,reason:"websocket-unavailable",groups:[],prefixes:[]}`：自动区 `DshEmpty`「无法自动识别」+红色原因，手动表单仍可用；mock `auto.available:true, groups:[], prefixes:[]`：自动区 `DshEmpty`「还没有插件注册绝对路径路由。」+插画，手动补充仍显示；mock 分组 `[{prefix:"/dsh-pet-7340",pluginName:"dsh-pet",routes:["/state"],kinds:["prefix"]}]` 与 `paths:["/api/custom"]`：分组显示 `/dsh-pet-7340 1 条路由`，textarea 值为 `/api/custom`。通过。未保存真实配置。

### 6. 运行（RuntimeStatusCard + RuntimeProcessList）

- 首次延迟 `/plugins/dsh-fnos/runtime/info` 1400ms 并挂起指标/进程 SSE：三块各自显示骨架——信息 3 段 ports 骨架、指标 now 5 项 + chart 骨架、进程 3 行带动作骨架；不显示旧/真实读数、进程或空态。信息先返回：真实显示 DSH Web 端口 33771、网关通道 NAS 应用网关、进程号 882407；指标/进程仍各自骨架，独立加载。
- mock info 500：仅信息区 `DshEmpty`「读取运行状态失败：」+ desc `HTTP 500` + 重试；指标/进程不受影响仍各自骨架。点重试延迟：信息回到 3 段 ports 骨架，再恢复。通过。
- 强制 SSE 发 `error`（CONNECTING）：指标区与进程区分别独立显示错误 `DshEmpty`（`runtime-metrics-stream-interrupted` / `runtime-processes-stream-interrupted` + 重试），保留旧 ports；点指标重试会新建 EventSource、关闭旧订阅并立即进入 metrics now+chart 骨架，进程错误仍在；点进程重试同理独立进入 3 行骨架并恢复。
- 向新 metrics SSE 发帧（`at`、`rssBytes`、`cpuPercent`、`diskReadBytes/WriteBytes`、`netRxBytes/TxBytes`）：显示 5 个 `.dsh-fnos-runtime-now-item` 与 ECharts canvas；向进程 SSE 发 snapshot（`pid:4242,ppid:1,name:"mock-agent",command:"node mock.js",rssBytes:10485760,cpuPercent:1.2,state:"S",isRoot:false,canKill:true`）：显示行与「结束/强制结束」按钮。
- SSE 重连收到 `open`：metrics `onOpen` 恢复 loading 并清旧 frame/图表 → 仅 now+chart 骨架（旧读数/图表消失）；processes `onOpen` 清旧 snapshot → 3 行骨架；新帧到达恢复。空进程 `{processes:[],processTreeAvailable:true,processScope:"user"}` 显示缺省组件「当前没有运行中的进程。」；`processTreeAvailable:false` 显示「当前环境读不到进程树（没有 /proc）。」。通过；未实际结束真实进程。
- **BUG-05**：运行信息/指标与进程的骨架读屏及隐藏文本仍为 `t('loading')`→「正在加载授权目录…」；10.1.29 改用 `runtimeInfoLoading` / `runtimeMetricsLoading` / `runtimeProcessLoading`。

### 7. 日志 RuntimeLogPanel 与 FNOS-078 TC-078-08

- 强制 SSE 挂起：首屏只显示 `<MenuSkeleton rows=6 className="dsh-fnos-logs-skeleton" label="正在读取运行日志…">`，`aria-busy=true`、无日志行、无缺省页；恢复后真实日志。
- 受控 SSE 发 snapshot 四条（新 `gateway-proxy`、旧 `@tnnevol/dsh-fnos` + `[proxy] `、其它来源 `dsh-pet`、同来源普通正文）：前两者不渲染 `.dsh-fnos-logs-name` 来源列、旧正文已剥 `[proxy] `，`dsh-pet` 来源列正常，同来源普通正文不误剥；空 snapshot 显示「暂无日志。」；`error` 显示 `DshEmpty`「读取日志失败： runtime-logs-stream-interrupted」+重试；点重试立即回骨架、旧 SSE 关闭并新建，恢复后显示结果。
- 真实搜索输入 `needle`：旧列表消失回到骨架，新 URL `/plugins/dsh-fnos/runtime/logs/stream?limit=200&q=needle&scope=files`，随后结果恢复；期间 23 次骨架采样均无旧列表与骨架并存。
- **10.1.28 真实 NAS 复核（reload 后原生 SSE）**：新行只显示时间/级别/正文，如 `GET /dsh-pet-7340/state → 200 (1004ms)`、`POST /dsh-pet-7340/page-visible → 200 (5ms)`、`GET /dsh-pet-7340/thumb/...webm → 200 (9ms)`，无来源列；主动 `GET /plugins/dsh-fnos/runtime/info` 后出现 `GET /plugins/dsh-fnos/runtime/info → 200 (9ms)`，无 `[proxy]`/来源列。搜索 `proxy`/`[proxy]` 命中旧磁盘代理日志，同样无来源列和前缀；搜索 `authorized-directories` 与 `@tnnevol/dsh-fnos` 时其它本插件来源仍显示 `@tnnevol/dsh-fnos` 与正文 `[dsh-fnos] [authorized-directories] refresh-success {"count":6}`；搜索 `no-such-log-needle-xyz` 只显示「暂无日志。」空态；清空恢复。通过。

### 8. 文件与文件夹选择器 FnosAuthorizedPicker（独立页输入区）

- 延迟 `/plugins/dsh-fnos/authorized-directories/entries`（POST，body `{}`）1500ms：`.dsh-fnos-path-panel-loading` 内只显示 `MenuSkeleton rows=8 withAction`，label「正在加载授权目录…」为正确语义；无 Tree 节点、无空态；恢复后真实 6 个根节点（2 用户 + 4 共享）。
- mock `{entries:[]}`：缺省组件「当前没有可选择的授权文件或目录。」+插画，无骨架/树/重试。
- mock 503 `{error:"backend down"}`：缺省组件标题「无法加载授权目录。」+ desc「backend down」+重试；点重试延迟后只 8 行骨架，随后恢复真实 6 节点。通过。未执行目录新增/删除/重命名/复制等写操作。

### 9. NAS 导出目录选择 FnosSessionLogHeaderAction（应用中心 iframe）

- 会话「更多操作」→「下载 Session 日志」子菜单含「导出到电脑 / 导出到 NAS」；点「导出到 NAS」打开标题「导出 Session log 到 NAS」弹框，footer 取消/禁用中的导出。
- 在 iframe 页面内临时 hook `/plugins/dsh-fnos/authorized-directories` 后延迟 1600ms：弹框体只显示 `<MenuSkeleton rows=5 withAction>` 与「正在加载授权目录…」、`aria-busy=true`，无 Tree/空态，导出按钮禁用；完成后真实 `/authorized-directories/entries` 返回 6 个授权目录。
- entries mock 500：缺省组件文本显示「无法加载授权目录。」两次（标题与描述相同），真实错误原因未显示——**BUG-06**；重试延迟后回到 5 行骨架，无旧错误/树/空态，导出禁用；mock entries 两个目录返回后显示「存储空间2/1000/Files/out」与「…/export」两节点。
- 点击目录节点选中：导出按钮启用；mock `/plugins/dsh-fnos/session-log/export` 500 时仅 `role=alert` `.dsh-fnos-session-log-error`「无法将 Session log 导出到 NAS。」独立显示，已加载两节点保留、按钮仍可用；未触发真实写 NAS。取消关闭后再次打开并 mock `entries:[]`：延迟期间 5 行骨架，随后空态「没有可用的授权目录。」无重试、导出禁用。通过（错误文案缺陷 10.1.29 修复：desc 显示真实原因且不与标题重复）。

## 10.1.28 发现的问题与修复状态

| 编号 | 现象 | 原因 | 10.1.29 修复 | 状态 |
| --- | --- | --- | --- | --- |
| BUG-05 | 运行信息、实时指标、进程、自定义索引骨架读屏文案为「正在加载授权目录…」 | 复用授权目录专用 `loading` 键 | 新增 `runtimeInfoLoading`、`runtimeMetricsLoading`、`runtimeProcessLoading`、`indexLoading` 九语言键并替换；授权目录/选择器保留 `loading` | 包级修复通过，待真机复验 |
| BUG-06 | NAS 导出目录 entries 失败时标题与描述重复「无法加载授权目录。」且丢失真实原因 | catch 丢弃 error 并固定写标题文案，缺省页标题又用同一键 | 捕获真实 error，`describeLoadError` 取非空 `message`（无则回退）；desc 仅在异于标题时显示详情 | 包级修复通过，待真机复验 |
| BUG-07 | 出向代理 GET 500 显示「当前环境无法配置代理 / 无法定位 DSH 主目录的 .env 文件」 | 把读取失败与 `snapshot.available === false` 混为一个分支 | 分离读取失败（新 `outboundProxyLoadFailedTitle/Hint`，可重试）与 `!snapshot.available`（保留原提示与重试） | 包级修复通过，待真机复验 |
| BUG-08 | 工具箱「清理 agent skill」无可清理项时仍显示带插画的缺省页和「没有需要清理的 skill。」 | 空数组走 `DshEmpty` 分支 | 按用户截图要求，无待清理项时不渲染内容区，保留标题/说明与置灰清理按钮；加载骨架、错误重试不变；删除无引用的 `agentSkillsNone` 九语言键 | 包级修复通过，待真机复验 |

> 修复提交为 `fed29eb5`（`fix(fnos): 修正设置菜单失败提示并去除清理空态`），版本提交 `e3934d0e`（`chore: release v10.1.29`，本地 tag `v10.1.29` 未推送）；10.1.29 x86 FPK 为 1,537,499 字节，SHA-256 `ece385b2ab59d10102a72ed96a0aafdf8463833f83eefcb6f9e7bd18bec57aff`，构建日志 `tmp/fnos079-10.1.29-fpk-build.log`。本记录只记载 10.1.28 真机结果与缺陷，10.1.29 未部署。

## 未覆盖项与说明

- 未在真机实际拨动已安装插件的启停开关（`SwitchWithLoading`），未真实结束运行进程，未执行真实目录写操作/会话导出写 NAS，未在真机保存 Web 参数、代理、npm 镜像（均避免修改 NAS 状态）。
- 未测试非中文界面、移动端视口与 DSH Desktop；DSH Desktop 不提供本插件飞牛设置。
- 10.1.29 修复后需按用户通知再在真实 NAS 升级复验 BUG-05～08（含去除缺省页的视觉确认）与关键回归；届时另追加验收记录。
- 测试用临时 FPK 文件服务与浏览器页面临时 hook 属测试工具，验证后停止/清理；NAS 未改任何配置。

## 结论

10.1.28 包级构建经应用中心正常升级到真实 x86 fnOS NAS，`@tnnevol/dsh-fnos` 10.1.28 正常加载。Chrome 在真实页面逐项复核 FNOS-079 的授权目录、Web 参数、工具库各卡片、已安装插件、统一网关、运行、日志、文件与文件夹选择器、NAS 导出目录选择，以及 FNOS-078 日志前缀清理：加载骨架、数据、空结果、读取失败与重试的互斥总体通过，TC-078-08 真实通过。真机发现 BUG-05～08（4 项文案/空态缺陷），已在 10.1.29 修复并完成插件类型检查与 80 文件 1193 条测试、SDD/i18n 检查；10.1.29 尚未部署，按用户要求等待通知后再进行真机复验。因此本记录 `status: partial`。
