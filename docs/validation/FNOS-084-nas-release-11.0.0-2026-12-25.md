---
feature: FNOS-084-01、FNOS-084-05、FNOS-084-06
acceptance: FNOS-084-05-AC-01、FNOS-084-05-AC-02
environment: 真实 fnOS NAS（192.168.0.19:5666），Chrome MCP 浏览器会话
fnosVersion: 1.2.1301
dshVersion: 0.3.0-rc.5
appVersion: 11.0.0
pluginVersion: 11.0.0
verifiedAt: 2026-12-25
status: passed
---

# FNOS-084 11.0.0 真实 NAS 升级与 fnOS 插件验收（2026-12-25）

> 关联：[需求](/requirements/FNOS-084-dsh-030-rc5-adaptation)、[计划](/plans/PLAN-FNOS-084-dsh-030-rc5-adaptation)、[测试](/tests/FNOS-084-dsh-030-rc5-adaptation)。本文只记录真实 NAS 与用户 Chrome MCP 标签页中的结果，不代替或改写[本地/上游记录](/validation/FNOS-084-rc5-local-2026-12-24)与[最终产物记录](/validation/FNOS-084-release-11.0.0-fpk-2026-12-24)。

## 环境和操作边界

- 目标是用户指定的 x86 fnOS NAS `http://192.168.0.19:5666/`。用户在 Chrome 中已登录并停留在应用中心详情；Chrome MCP 进程由用户提供，另一个 NAS、旧会话和其他页面不作为本次证据。只读的目录与运行证据取自会话所在应用的正常同源页面；未通过 SSH、设备文件通道、CLI 凭据或手工编辑 NAS 来安装或调试。
- Web 客户端把 `fnos-mi` 桌面和 fnOS 系统设置作为宿主。应用中心显示原应用 10.1.33，安装位置存储空间 2；应用中心“手动安装”允许选存储空间和上传 FPK。**没有卸载、清空、注销或重装用户数据**。
- 实际通过 `chrome mcp` 的 `upload_file` 交给应用中心原生的 `.fpk` 文件选择器，存储空间 2，npm 源保持官方默认。此前测试脚本向隐藏输入注入文件虽然返回“已赋值”，页面没有上传/安装向导，因此不记为提交或安装；之后的真实文件选择器才显示上传中并进入“安装 DeepSeek Harness－服务配置”。

## 升级、产物和保留

| 检查 | 实际结果 |
| --- | --- |
| 最终产物 | 从仓库 `dist` 的最终 x86 FPK 暂存副本上传；上传前 SHA-256 `61a889bea5c340cd7b29dd937bf623c2953f7b5ad3212351e8ef8cd3e54f3b88`、1,529,330 字节，副本与原文件相同；安装后原产物仍在、哈希未变（10:08 CST 复查） |
| 真实提交与完成 | 09:25 CST 左右，应用中心从“手动安装”进入服务配置，下一步后出现“**更新中 / DeepSeek Harness / 25%**”，随后到 35%、55%、100%。安装任务 ID `1798161929663780499-fn-deepseek-harness` 的界面轮询状态到 `progress: 100, status: 2` 且弹窗消失（09:28:52 CST）；不是用探活 200 代替升级结果 |
| 已升级状态 | 应用中心详情显示“当前版本 11.0.0 / 来源 手动安装 / 安装位置 存储空间2”；同源读取的已装应用与详情记录为 `version: "11.0.0", status: "running", source: "thirdparty"`；刷新后的界面仍为同一版本 |
| 实际运行基线 | 刷新旧应用查看页时弹“服务版本变化”，服务 `0.3.0-rc.2 → 0.3.0-rc.5`、页面也从 rc.2 提示升级。点刷新后 `window.__DSH_BOOT__.release.version = 0.3.0-rc.5`、commit `2166715`（网关构建实际报告）；DSH 设置页“当前版本：0.3.0-rc.5”；不是仅外层 manifest 改变 |
| 随包插件与实际来源 | 应用中心安装前最终 FPK 检查记录：内层 `published-dsh-plugins.json` 只列 `@tnnevol/dsh-fnos@11.0.0`，唯一随包 tgz SHA-256 `4dccf9d632545e90c4736f800a01c141c74d2ee7f903264105aaa2b988165452` 与工作区预打包件一致；NAS 同源路由 `/app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回目标 `@tnnevol/dsh-fnos` 的 `version: "11.0.0", bundled: true, enabled: true`（六项已装插件中仅这一项 bundled）；`runtime/info` 为 `platform: "fnos", processScope: "user", web port: 33771` |
| 保留与启动 | 实际应用页中九日前的原会话条目、工作区 `web` 与 `fn-deepseek-harness` 仍在，旧标题与历史内容保留，没有清空历史；应用中心表只报告 running。fnOS 设置授权目录显示两项目用户授权（`存储空间2/1000/Files`、`存储空间2/1000/fnos-fpk`）与四个应用共享目录仍在；Web 参数 `editable: true, hasConfig: true`、解析 host `192.168.0.19`/port `33771`、配置来自 config、TLS 默认关闭。未读取或回显凭据、模型密钥、Cookie、原应用完整配置，不能从工作区/会话可见推断每个账号服务都可重新请求。 |

**证据**：以上为 2026-12-25 的 Chrome MCP 页面/交互、同源只读响应和本地归档复核；已安装的 FPK 及站点状态在验证后仍为 11.0.0/running。原始请求头与浏览器会话不写入证据或仓库；可从[最终 FPK 核验](/validation/FNOS-084-release-11.0.0-fpk-2026-12-24)追溯相同产物（SHA-256 一致）。本轮未改源码，未重打版本或推送。

## fnOS 插件验收（真实 NAS）

**重要环境区分**：从旧应用页面直接打开的网关独立页 `window.top === window.self` 是 `nas-web`；其 DSH 外观选择器只切换 DSH 偏好，不会订阅 fnOS `os/theme`（源码 `environment.ts` / `theme-bridge.ts`）。真正 fnOS 嵌套验收使用应用中心“打开”后的桌面窗口：宿主页内一个 `iframe` 指向 `/app/fn-deepseek-harness`，实际 `iframe.contentWindow.__DSH_BOOT__.release.version=0.3.0-rc.5`、commit `2166715`，其飞牛设置也打开在 iframe 内部。独立页仅作落地配置/设置/会话辅助证据，不冒充 iframe 的实时宿主主题。

| 用例 | 实际步骤与结果 | 结论 |
| --- | --- | --- |
| TC-084-28：fnOS 主题跟随、动态切换、恢复 | 真实 iframe 初始 `data-ds-theme-source=system`、`theme-mode=light`、`data-ds-dark-theme` 不存在，计算 body 背景 `rgb(255,255,255)` / 字色 `rgb(15,17,21)`，与宿主亮模式一致。再打开 fnOS 的**文件管理 → 设置/个人账号 → 主题壁纸**（只查看此处，对文件未做操作），真实点击“暗模式”：约 2 秒后宿主和已在运行的 DSH 都成 dark，`data-ds-dark-theme` 出现、body 背景 `rgb(21,21,23)` / 字色 `rgb(249,250,251)`，来源仍为 system，未刷新页面或重启；fnOS `fnos-theme-mode=20`。随后点击“跟随系统”：两边的 `matchMedia('(prefers-color-scheme: dark)')` 均 true，宿主仍 dark、DSH dark、来源 system，单选为跟随系统、fnOS 值 `30`。再点回测试前 fnOS 的“亮模式”：宿主主题、计算背景与 iframe 一起恢复 light、`fnos-theme-mode=10`，来源仍 system，弹层单选亮模式。完整往返后关闭本次文件管理/主题窗口，保留 DSH 应用；DSH 自身偏好仍为“跟随系统”。 | **通过**（亮→暗实时跟随、OS 为暗的跟随状态、回到原亮模式与嵌套 iframe 均实测）。独立页外观往返：深 `rgb(21,21,23)` →浅 `rgb(255,255,255)` →深→跟随系统时为深，只作 DSH 偏好核验，不计宿主跟随 |
| TC-084-29：设置入口、运行、日志与授权目录 | 从 iframe 底部“飞牛 OS → 飞牛设置”打开插件自己的 `dsh-fnos-config-dialog`，五个可操作导航项为授权目录、工具箱、Web 参数、运行、日志。授权目录页有两项用户的“取消授权”和四个共享目录，并可见“打开”操作（真实嵌套宿主桥入口）；未点击取消授权或执行破坏性操作。运行页真实显示 DSH Web 端口 33771、网关通道“NAS 应用网关”、进程号 3059126、实时采样（首屏有内存读数，其余显示正在读取/—，不将首个未采样值当错误）。日志页真实显示级别“全部”、条数 200、搜索/自动刷新开启，含带时间戳的 `GET /plugins/dsh-fnos/runtime/processes/stream → 200`、`GET /plugins/dsh-fnos/runtime/metrics/stream → 200` 等持续新增记录；后滚动列表保留展开到 09:33 左右。配置页只验证入口与已有值，不重写 web-config、镜像、代理或凭据；未对工具箱各项、TLS 或其他无关全量功能作验收。 | **通过**（本次约定的真实入口、运行/日志与授权目录保留）；工具箱和其他未执行设置单列不作通过声明 |
| TC-084-30：复制 Session ID 与日志导出 | 在真实 NAS 打开既有会话（应用里 `请只回复一行：NAS_RC2_OK`，原有失败 `ACCOUNT_QUOTA` 保留，不把账户额度问题当成插件回归或发新消息）。会话菜单“更多操作”可见“复制会话为 Markdown / 下载 Session 日志 / 复制 Session ID / 反馈”，点复制 ID 看到“Session ID 已复制”；只读取本机剪贴板并检查格式、与导出的记录比对，不输出原 ID。展开下载菜单，在独立网关页显示官方“导出到电脑”（NAS 导出只对宿主桥可见，非 iframe 验收），真实点击后弹出“Session 导出已开始下载”并发出 `/app/fn-deepseek-harness/api/session.export`；官方客户端按 HEAD 成功与下载链接处理。`~/Downloads/未确认 779241.crdownload` 的大小 20,683 字节、修改时间 09:41:16、`zipfile.testzip()` 和 `unzip -t` 均通过；包内仅 `session.v4.jsonl`，未压缩 67,449 字节、22 条 JSONL 均能解析，首条 `id` 与剪贴板完整值相等。**浏览器在观察至 10:02 CST 后仍保留 `.crdownload`，没有变成最终 `dsh-session-…zip` 文件名**，未见另一步人工“保留”确认的证据；不把它写成浏览器最终改名成功，不删除或重命名该文件。按 TC-084-30 的“得到 ZIP 或下载反馈”判据，触发成功且实际下载内容是可读 ZIP，另有浏览器下载收尾观察，不作为产品失败或回退阻塞。 | **通过（下载反馈、ZIP 完整性、实际记录与复制的 ID 一致；Chrome 最终改名未确认，列非阻断观察）** |

**取证与脱敏**：证据位于本地忽略区 `tmp/fnos084-final-nas/`，不作为仓库凭据或原文用户数据提交：`01-real-app-light.png`（真实嵌套应用恢复亮后的宿主与 iframe，225,962 字节）；`session-export-verification.json`（只含包名/大小/CRC/摘要等元数据，不含会话 ID 或正文）；`copied-session-id.txt`（仅用于当次本地比对，权限 0600，**不纳入提交**）；`permission-evidence.json`（本轮非敏感状态汇总）。插件实时日志显示的是普通请求路径/状态，不复制带凭据的请求头或模型/会话内容。Chrome MCP 生成的屏幕图若仅回传工具结果而不保留本地文件，不伪造其摘要；关联元数据是直接观测工具返回。

## fnOS 脚本测试、回归和边界

- 本轮仅 UI/真实状态验收和文档回填，未改产品源码、依赖或版本；[本地验收](/validation/FNOS-084-rc5-local-2026-12-24)的 typecheck/test/check 及[产物核验](/validation/FNOS-084-release-11.0.0-fpk-2026-12-24)保持有效。不改写已提交历史记录、不推高版本或移动已存在的 `v11.0.0`。
- 真实安装日志除阶段进度和状态码外 API `outputText` 为空；应用中心未给显式失败标志，状态最终 running、实际服务/页面正常。未通过 SSH 读取 NAS 系统日志全文，不把空文本/首屏采样空白写成“全部日志无异常”。没有测试所有工具箱设置项、NAS 文件导出、/fn 实际插入、代理/TLS、所有旧账号的外部调用或 ARM；这些是本次验收未覆盖范围，不是确认故障。
- 对会话日志的服务端导出结果已核对 ZIP/CRC/JSONL 及 ID 对应，浏览器扩展名未完成是实际边界；账户额度在登录态及旧记录中出现，属外部服务配额，不以此判定 rc.5 升级失败。未出现经确认由本次适配引入的真实 NAS 阻塞 Bug，不登记莫须有的 BUG。

## 验收结论和状态

本轮确认真实 x86 fnOS 应用升级、运行版本、随包插件来源、已有数据/授权保留与 fnOS iframe 的核心功能均可用；**TC-26～30 按约定判据通过，FNOS-084-05-AC-01 与 FNOS-084-05-AC-02 均满足**。TC-30 的复制 ID、下载反馈、ZIP/CRC/JSONL 及实际会话 `id` 对应均有证据；Chrome 以 `.crdownload` 留存且最终改名未确认，保留为非阻断观察，待后续浏览器下载页确认后可追加记录。完整主题往返最终恢复原状态，无已确认由本次适配引入的真实 NAS 需求缺陷。整体需求按本轮目标完成；无远程发布、无源码或版本改动；保留此前本地阶段 ZCode 套餐额度限制和本次未覆盖项，不扩大验收范围。回滚如需执行，应只在备份/核实保留数据后通过应用中心正常重装既有 FPK，不修改 NAS 文件或卸载清数据。
