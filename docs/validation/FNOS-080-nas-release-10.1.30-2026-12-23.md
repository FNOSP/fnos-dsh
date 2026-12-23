---
feature: FNOS-080, FNOS-079, FNOS-078
acceptance: 真实 NAS 应用中心升级 10.1.30 后，用 Chrome 验证日志自动刷新开关默认态、关闭断开 SSE 保留记录、暂停不重连、开启按当前筛选重连；同步复核 10.1.29 遗留修复与日志前缀回归
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.30
pluginVersion: 10.1.30
verifiedAt: 2026-12-23
status: passed
---

# FNOS-080 / FNOS-079 10.1.30 真实 fnOS NAS Chrome 验收记录（2026-12-23）

> 关联：[需求 FNOS-080](/requirements/FNOS-080-runtime-log-auto-refresh)、[计划 PLAN-FNOS-080](/plans/PLAN-FNOS-080-runtime-log-auto-refresh)、[测试 FNOS-080](/tests/FNOS-080-runtime-log-auto-refresh)、[需求 FNOS-079](/requirements/FNOS-079-settings-menu-loading-states)、[测试 FNOS-079](/tests/FNOS-079-settings-menu-loading-states)、[FNOS-078](/requirements/FNOS-078-runtime-log-request-prefix)。前序首验见 [10.1.28 验收记录](/validation/FNOS-079-nas-release-10.1.28-2026-12-23)。

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64，真实 fnOS NAS `192.168.0.19:5666`（已登录 Chrome 会话） |
| 升级方式 | 应用中心 → 手动安装 → 从电脑上传：本机临时静态文件服务（127.0.0.1:8792，带 CORS/PNA 响应头）提供 10.1.30 FPK；页面内构造 `File` 与 `DataTransfer` 填入应用中心文件选择器并触发 `change`。**未使用 SSH 改动 NAS 文件、配置、凭据或授权数据**。 |
| 升级结果 | 安装向导进入「安装 DeepSeek Harness → 服务配置 → 下一步」后显示「更新中 DeepSeek Harness」35%→55%→完成；更新后驱动短暂重启期间应用接口出现 502，随后 `GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 200，`@tnnevol/dsh-fnos` 版本为 **10.1.30**（独立页与后续 iframe 复核一致）。 |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.30-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.30-dsh-0.3.0-rc.2.fpk`，1,539,575 字节，SHA-256 `0ee2174a7e1671e359d6ade5d97bd5553304803dd38881efc2b026fa0e4fdd17`；构建日志 `tmp/fnos080-10.1.30-fpk-build.log`；提交 `a5a7f960`（飞牛插件功能）与 `ae0d988d`（版本提交，本地 tag `v10.1.30` 未推送）。 |
| 验收人 | agent 通过 Chrome DevTools 操作 NAS Web 独立页（page 25）、NAS 桌面应用中心 iframe（page 30）并读取只读状态；人工可见截图：10.1.30 运行日志页底部「自动刷新」开关（截图 sha256 `ae92e81f…`，深色主题）。 |
| 页面状态清理 | 所有 mock 只在当前页面/当前 iframe 生效：日志 SSE 观察通过临时包装 `EventSource` 追踪，验证后已恢复原构造器；代理/索引/运行信息临时改写 `fetch` 的页面已刷新；iframe 内页面已取消弹框；临时 FPK 服务已停止，8792 端口空闲。未改 NAS 持久配置。 |

## 一、升级与开机

- 应用中心从电脑上传 10.1.30 成功，安装完成；安装期间 NAS 进行了系统更新并重启（桌面更新提示结束后页面可访问）。重启后独立页重新加载，`plugins/installed` 返回 `@tnnevol/dsh-fnos 10.1.30`。
- 打开「飞牛设置 → 日志」真实加载：运行日志页签默认「全部」、条数 200，真实收到 `dsh-pet` 的 `GET /dsh-pet-7340/state → 200 (约 1007ms)` 实时行；无旧 `[proxy]`/来源前缀，其它来源显示规则未回归。

## 二、FNOS-080 自动刷新开关（10.1.30 Chrome 实测）

在打开设置弹框前给独立页面临时包装 `EventSource`（只记录 URL、`readyState`、`close()` 调用），随后进入真实「飞牛设置 → 日志」页签。

### 1. 可见性与默认态

- 真实 DOM：面板底部 `.dsh-fnos-logs-footer` 内有 `<label class="dsh-fnos-logs-auto-refresh"><span>自动刷新</span>` 与共享 `DshSwitch`；开关为 `input[type=checkbox][role=switch]`，`aria-checked="true"`、`aria-label="自动刷新"`、`checked=true`、尺寸 40×24。
- 350ms 轮询/打开后：页脚 `footer.bottom=645 ≤ panel.bottom=661`、`body.bottom=611`，列表 `body` 高度 483 未被页脚挤压；截图可见日志底栏右侧「自动刷新」及开启的开关。无工具条溢出、无硬编码颜色告警；视觉样式使用主题语义色。
- 日志列表真实 31 行，首两行时间戳持续变化，说明默认处于实时刷新状态。

### 2. 关闭：断开当前 SSE、保留已显示日志

- 点击开关（`sw.click()`）后约 300ms：开关 `checked=false`、`aria-checked="false"`；当前日志 SSE（URL `/plugins/dsh-fnos/runtime/logs/stream?limit=200&scope=memory`）的 `readyState` 从 `1`（OPEN）变为 `2`（CLOSED），追踪对象 `closeCalls=1`；日志骨架不存在、错误 alert 不存在、无暂停说明（因有 31 条已显示记录），31 行仍显示且首行文本与点击前快照完全一致。
- 等待 3.5 秒再取：页面追踪的日志 SSE 仍只有 **1** 条（未新建连接），其 `readyState=2`、`closeCalls=1`；行数 31，内容保持（`dsh-pet` 仍在后台写入，但面板不再追加/刷新）。

### 3. 暂停期间筛选变化不联网、保留已显示记录

- 关闭状态下用受控输入 setter 将日志搜索框改为 `dsh-pet`：输入框值更新为 `dsh-pet`；1 秒后日志 SSE 仍 1 条且已关闭，31 行内容与暂停时快照完全一致（`unchanged=true`），无骨架、无错误。
- 继续在关闭状态打开级别下拉（选项「全部 / 错误 / 警告 / 信息 / 调试」）并选「错误」：下拉显示「错误」，日志 SSE 仍 1 条已关闭，31 行仍与冻结快照完全一致，无骨架、无错误。证明暂停时编辑筛选不会建立新连接，输入值在界面保留。

### 4. 开启：按当前筛选新连接，骨架先于数据，恢复实时更新

- 在级别「错误」、搜索词 `dsh-pet` 的暂停状态下点击开关：约 80ms 后 `checked=true`、`aria-checked="true"`，面板处于骨架（`.dsh-fnos-logs-skeleton` 存在）、日志行数 0、无 alert，无暂停说明。
- 约 3 秒后：页面日志 SSE 追踪为 2 条：旧连接 `readyState=2`、`closeCalls=1`；**新连接** URL 为 `/plugins/dsh-fnos/runtime/logs/stream?limit=200&level=error&q=dsh-pet&scope=files`、`readyState=1`，证明按当前级别、搜索词、条数重建并带历史文件范围；骨架已结束。该筛选组合真实结果为空，面板显示 `DshEmpty`「暂无日志。」（`entries` 为空），无错误。
- 在开启状态把级别改回「全部」（搜索词仍为 `dsh-pet`）：约 100ms 时仍无骨架/错误、旧连接已关闭；约 2.5 秒后得到第三条连接 `/plugins/dsh-fnos/runtime/logs/stream?limit=200&q=dsh-pet&scope=files`（旧 error 筛选连接 `readyState=2`、`closeCalls=1`），面板恢复 34 行真实 `dsh-pet` 日志；2.2 秒后再次读取，首两行时间/内容从 `18:09:04` 等更新为 `18:09:07` 等（新一轮实时追加 `changed=true`），总行数仍受条数 200 限制。

### 5. 开启时无结果、暂停显示暂停说明、空态下重开

- 开启状态搜索 `no-such-log-needle-fnos080`：约 1.2 秒后真实新连接 `…?limit=200&q=no-such-log-needle-fnos080&scope=files` `readyState=1`；骨架消失，无错误，`DshEmpty` 文案「暂无日志。」，日志行 0。
- 在此空态下关闭开关：约 350ms 后 `checked=false`，该连接 `readyState=2`、`closeCalls=1`；`DshEmpty` 文案变为「自动刷新已关闭，开启后继续接收日志。」，无骨架、无错误 alert、无日志行。等待 1.8 秒：总日志 SSE 追踪仍 4 条（未新建），最后一条仍为 CLOSED，说明文字保持不变。验证了「暂停且没有已显示记录时不误报暂无日志」。
- 在空态暂停时点击开关：约 60ms 后 `checked=true`、骨架出现、`DshEmpty` 消失；约 1.2 秒后追踪到第 5 条新连接，URL 仍带当前 `q=no-such-log-needle-fnos080&scope=files`，骨架结束，空结果重新显示「暂无日志。」；旧 4 条连接均 CLOSED。
- 清空搜索框后恢复实时日志：最新连接 `/plugins/dsh-fnos/runtime/logs/stream?limit=200&scope=memory` 为 OPEN，31 行真实日志重新出现，开关保持开启。

### 6. 弹框打开/关闭与重新打开

- 在开关开启并收到实时日志时，点击设置弹框右上角关闭按钮：约 900ms 后 `.dsh-fnos-config-dialog` 不存在；最后一条日志 SSE `readyState=2`、`closeCalls=1`（组件卸载清理连接）。
- 重新从底部「飞牛 OS → 飞牛设置 → 日志」打开：默认开关 `checked=true`、`aria-label="自动刷新"`、页脚在面板底部之内；产生一条新的日志 SSE（`readyState=1`）并恢复真实日志 33 行；之前临时改过的搜索框与级别回到空值与「全部」。开关状态不持久化，符合设计。

## 三、FNOS-079 10.1.29 遗留修复在 10.1.30 的复验

CSS 选择器与页面数据来自 10.1.30 真实 Chrome（独立页与 iframe 两个入口）；其中失败状态仅用当前页面/iframe 内临时 fetch 规则注入，未改 NAS 配置。

### 1. 清理 agent skill：无可清理项不再显示缺省页（BUG-08 / 用户截图）

- 独立页与 iframe 的「工具箱 → 高级设置 → 清理 agent skill」真实无待清理项：区块 innerText 只有标题「清理 agent skill」、说明「「@fnnas-labs/fnos-cli」插件内已内置同名 skill…」与「清理」按钮；**无 `DshEmpty`、无插画 SVG、无「没有需要清理的 skill。」文本**；「清理」按钮 `disabled=true`。顶部说明与置灰按钮保留。10.1.28 截图中的缺省页已消失。
- 相关的加载骨架、错误重试分支在源码契约中仍保留；真机此处真实空结果仅验证了空结果分支，没有执行真实清理（避免删除数据）。

### 2. 出向代理：读取失败与能力不可用分开，重试回骨架（BUG-07）

- 在独立页与 iframe 对 `/plugins/dsh-fnos/outbound-proxy` GET 注入 HTTP 500（body `{error:"mock"}`）后切回工具箱：代理区只显示缺省组件「无法读取代理配置 / 读取代理配置失败，请稍后重试。/ 重试」，**不含**「当前环境无法配置代理」或 `.env` 字样。
- 把同一 mock 改为延迟 1200ms 后点重试：点击约 250–300ms 时缺省页消失、显示 `MenuSkeleton` 表单骨架，可读隐藏文案「正在读取代理配置…」，无同时并存的旧错误；延迟结束后再次显示同一读取失败提示。这与「可用/不可用」是两个独立分支一致。
- 清空 mock 并再点重试：返回真实代理表单，标签「代理地址」「不走代理的地址」，放弃/保存禁用，真实配置读取正常。
- 能力不可用分支另用 GET 200 `{available:false,config:{proxyUrl:"",noProxy:[]},overridden:[],pendingRestart:false}` 在 iframe 复核：仍显示「当前环境无法配置代理 / 无法定位 DSH 主目录的 .env 文件。/ 重试」，说明分开后原环境不可用提示未丢失；清空 mock 后恢复真实表单。

### 3. NAS 导出目录：读取失败保留真实原因、标题不重复（BUG-06）

- 在应用中心 iframe 打开「更多操作 → 下载 Session 日志 → 导出到 NAS」，对 `/plugins/dsh-fnos/authorized-directories/entries` POST 注入 503 `{error:"HTTP 503 backend down (mock)"}` 并延迟 900ms：280ms 时弹框内只有 5 行表单骨架 `MenuSkeleton`，可见/读屏「正在加载授权目录…」，无 Tree/空态，导出按钮禁用。
- 约 1.3 秒后弹框体为：标题「无法加载授权目录。」；描述/内容只出现一次具体原因「HTTP 503 backend down (mock)」+「重试」，不再重复标题两次，且实际原因被保留下来。缺省页有插画，导出仍禁用。
- 点「重试」并保持相同 mock 延迟 1000ms：280ms 时只骨架、无 Tree/空态/错误，导出禁用；延迟后回到同样的单标题 + 真实原因 + 重试。取消弹框并清空 mock 后恢复。未执行真实导出写 NAS。

### 4. 加载骨架读屏文案专用化（BUG-05）

- 独立页在真实 /runtime/info 延迟 1200ms、metrics/processes SSE 挂起时切到「运行」：350ms 时三个骨架隐藏读屏标签分别为「正在读取运行信息…」「正在读取实时指标…」「正在读取进程列表…」，不含「授权目录」，三个骨架同时存在且未显示旧值；满足 `aria-busy` 的骨架样式。真实返回后信息区显示 DSH Web 端口 33771、网关通道 NAS 应用网关、进程号（随后显示真实值），无 alert。
- 独立页工具箱对真实 `/plugins/dsh-fnos/plugins/index-status` 延迟 1500ms：350ms 时 `.dsh-fnos-idx-skeleton` 文本及隐藏标签为「正在读取插件索引源…」（非「正在加载授权目录…」），骨架 `aria-busy=true`；约 3 秒后加载完成显示「两个推荐源都已配置。」真实内容。
- 日志骨架文案在 10.1.28 已正确，本次仍为「正在读取运行日志…」；未观察到回归。

## 四、10.1.30 其它只读回归

- 真实 NAS 日志：升级前页面的 `dsh-pet` `/state` 日志及 10.1.30 日志页真实行仍按 `时间 / 级别 / GET /dsh-pet-7340/state → 200 (…ms)` 展示，无 `[proxy]` 与来源列；本次日志面板开关回归期间实时追加正常。
- 运行信息真实返回端口/网关通道/进程号；metrics 与 processes 在恢复原生 EventSource 后真实加载并正常显示（无 alert、无残留骨架），开关只影响日志通道。
- NAS 导出目录在清空 mock、恢复原生 fetch 后重新由应用中心 iframe 打开：真实 6 个授权目录/节点加载成功（无错误），证明该入口与真实取数未受影响。

## 五、未覆盖 / 说明

- 未执行会改 NAS 状态的动作：未保存/恢复 Web 参数，未保存代理/npm/网关配置，未增删改目录，未执行真实清理 agent skill，未真实导出写 NAS；这些不属于本次开关与修复复验范围，避免改动用户真实配置。
- 未在 Chrome 中测试非中文界面（插件九语言通过包级静态键检查与应用 i18n 校验；真机为中文）。移动端/窄视口未针对页脚做单独截图；页脚布局由 flex `0 0 auto` 与右对齐约束并有源码契约测试。
- 10.1.29 阶段因用户要求等待通知未单独升级验证；10.1.30 在保持 10.1.29 修复代码的基础上补齐真机复验。10.1.29 的包级证据保留在前序文档中，本记录只记载 10.1.30 实测。
- 安装/更新后短暂 502 为应用驱动更新期间重启，不影响最终版本与服务；未通过 SSH 改动任何文件。
- 页面临时 mock 属于故障注入工具，验证后清除；真实页面恢复后核心功能正常。

## 结论

10.1.30 x86 FPK 经应用中心「从电脑上传」升级到真实 fnOS NAS 成功，`@tnnevol/dsh-fnos` 10.1.30 正常加载。Chrome 实测证明：日志底部「自动刷新」开关默认开启、可见文案与可访问名称均为「自动刷新」；关闭时日志 SSE 的 `close()` 被调用且 `readyState=2`，已显示日志行原样保留，暂停期间等待 3.5 秒及修改搜索/级别均不建立新连接；空态暂停时显示暂停说明而非「暂无日志」；重新开启时先回到骨架，并按当前 level/query/limit 建立新连接，收到快照/空结果后恢复实时追加；关闭弹框同样断开日志连接，重开恢复默认开启。10.1.29 的四项遗留修复（清理 agent skill 无缺省页、加载读屏文案、出向代理错误分支、NAS 导出失败原因去重）在 10.1.30 真机页面均复核通过；同时复核真实运行信息、运行日志与 NAS 导出目录树正常。10.1.30 未重复 10.1.28 已通过的其它菜单 mock 分支，故 FNOS-079 的结论为：10.1.28 全菜单首验主要四态通过并记录缺陷，10.1.30 复验缺陷修复及相关真实数据通过。FNOS-080 与 FNOS-079 验收通过。
