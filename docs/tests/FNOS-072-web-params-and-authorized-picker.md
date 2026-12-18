---
id: FNOS-072
title: FNOS-072 授权目录选择组件与 Web 参数交互优化测试用例
description: 验证 TLS 来源化交互、下拉视觉修正、共享上传组件、独立授权选择器及工作区/证书两处接入，以及可信访问地址对 Docker/虚拟接口地址的过滤与旧数据清理。
requirement: /requirements/FNOS-072-web-params-and-authorized-picker
plan: /plans/PLAN-FNOS-072-web-params-and-authorized-picker
status: 通过（真机部分项待补验）
owner: tnnevol
targetVersion: 10.1.8
lastVerified: 2026-12-18
verifiedAt: 2026-12-18
---

# FNOS-072 授权目录选择组件与 Web 参数交互优化测试用例

> 关联需求：[FNOS-072](/requirements/FNOS-072-web-params-and-authorized-picker)；关联计划：[PLAN-FNOS-072](/plans/PLAN-FNOS-072-web-params-and-authorized-picker)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-072-01 | TLS 来源四态（关闭/沿用/上传/NAS）的切换、保存、回填、放弃、恢复默认、dirty、不完整校验 | 沿用托管证书被误判为不完整；切来源后旧文件残留提交；关闭 TLS 仍要求证书 |
| FNOS-072-02 | Select 与 Input 等高、仅选中项显示 ✓、选中项底色、亮暗主题 | 插件全局 `.semi-*` 覆盖再次让未选项显示勾选；选中项层级不区分 |
| FNOS-072-03 | 共享包导出并渲染 DshUpload；上传证书/私钥读取、大小与后缀限制、失败提示；无原生 file input | 仍用原生 input；customRequest 未接管导致真实 POST；超限文件仍读入 |
| FNOS-072-04 | 独立选择器组件 props：标题、宽高、单选/多选、选择类型、后缀过滤、授权按钮显隐（默认显示）、右键开关、选择事件；会话面板原行为不回退 | 组件依赖会话业务；类型/后缀 disabled 失效；右键关闭仍有监听；旧面板引用插入/对账、滚动展开保留破坏 |
| FNOS-072-05 | 工作区选择：仅文件夹、单选、新组件打开/关闭、选择后回填官方路径并提交、Esc/外点关闭、保留焦点 | 点击浮层导致官方 onBlur 取消编辑；目录无法展开；仍残留 Dropdown 旧实现 |
| FNOS-072-06 | 证书/私钥选择：仅文件、单选、无右键、按 target 后缀过滤、读取成功/失败 | 证书可选 .key、私钥可选 .crt；右键菜单仍出现；读取失败仍关闭弹框 |
| FNOS-072-07 | 探测排除 docker0/br-/veth 等虚拟接口；解析/保存/升级清理旧 env 与菜单中的 Docker IP；保留物理 172 网段、主机名与带端口条目、localhost；告警 | 误删用户合法 172.16–31 物理地址；旧持久化数据继续回填；仅探测层过滤而升级保留旧值 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- |
| TC-072-01 | 01 | 共享包导出 DshUpload 并被 Web 参数引用 | 源码 | 检查 `@tnnevol/dsh-semi-ui` 组件导出、index 再导出与 `components.spec.ts` | `DshUpload` 从共享包导出且 `WebRuntimeCard` 不再出现 `<input type="file">` 或 `DshSwitch` | P0 |
| TC-072-02 | 01 | TLS 来源选项随托管状态变化 | 快照 tls 未启用 / 已启用且材料就绪 / 配置 tls=true 但材料缺失 | 展示来源下拉 | 未启用：选项含关闭/电脑上传/NAS；材料就绪且配置启用：增加沿用已托管证书并作为默认；材料缺失：不提供沿用或视为不完整 | P0 |
| TC-072-03 | 01 | 保存/回填/放弃/恢复默认 | 已托管证书 | 保持沿用保存、切换到关闭保存、重新上传一对、只传一个、放弃、恢复默认 | 沿用不携带 PEM；关闭提交 tls:false；上传一对携带 PEM；缺一对时保存禁用并提示；放弃恢复初始来源并清空已选文件；恢复默认提交 tls:false | P0 |
| TC-072-04 | 02 | Select 与 Input 等高 | 真实界面/构建产物 | 量取 Web 参数表单中下拉与输入框高度 | 高度一致（不出现 24px 对 32px） | P0 |
| TC-072-05 | 02 | 仅选中项显示 ✓ 且有底色 | 打开来源下拉，比较已选与未选项 | 检查勾选图标与背景；切到深色主题重复 | 未选项无可见勾选图标；选中项图标为前景色且有与未选项不同的背景；亮暗均成立 | P0 |
| TC-072-06 | 02 | 插件样式中无 `.semi-*` 主题覆盖 | 源码 | 搜索插件 `src/styles/index.scss` 的 `.semi-select-option-icon` 等 | 旧全局覆盖已删除，主题规则位于共享包 `theme.scss` 的 `body[data-dsh-semi-theme]` 作用域 | P0 |
| TC-072-07 | 03 | DshUpload 上传读取证书/私钥 | 组件渲染/单测桩 File | 选择合法文件、超 128KiB 文件、非允许后缀、读取抛错 | 合法文件读出文本仅存状态不回显；超限提示且不保留；不支持后缀被接受过滤或不写入；读取失败提示 | P0 |
| TC-072-08 | 04 | 选择器组件源码独立性 | 源码 | 检查新组件文件 import 与引用 | 不出现 `useInput`、`inputActions`、`insertReferences`、`PickerOpenStore`、`FnosInputReference`、会话对账模块 | P0 |
| TC-072-09 | 04 | 选择器 props 与选择事件 | 单测/静态契约 | 检查组件 props 类型与使用 | 存在 title/width/height/selectionMode/selectionType/allowedExtensions/showAuthorizeButton（默认 true）/allowContextMenu（默认 true）/onSelect 等；单选点击事件、多选变化事件向外暴露 | P0 |
| TC-072-10 | 04 | 选择类型与后缀 disabled 规则 | 树数据含目录与多类文件 | `selectionType` 分别 folder/file/both，`allowedExtensions=[".pem"]` | 不可选节点被禁用（或不可触发选择）；目录始终可展开；`allowedExtensions` 大小写不敏感且支持并不带点写法 | P0 |
| TC-072-11 | 04 | 授权按钮显隐与右键开关 | 组件渲染 | `showAuthorizeButton=false`；`allowContextMenu=false` | 隐藏授权按钮且不订阅授权回调；不传 `onContextMenu`、不挂长按监听、不渲染菜单；默认两者为开启 | P0 |
| TC-072-12 | 04 | 会话面板复用新组件且原行为不回退 | 既有插件测试集 | 运行 `input-picker-geometry`、`app-auth-callback`、`delete-entry-contract`、`entry-actions-contract`、`input-picker-panel`、`package-contract` | 外部点击/Esc 收起、floatingOpen 守卫、勾选插入引用/取消移除、滚动展开保留、授权回调刷新、右键新建/重命名/删除/打开/复制全部保持；测试按新文件结构更新并有意义 | P0 |
| TC-072-13 | 05 | 工作区入口使用新选择器 | 源码/真实界面 | 打开工作区目录弹框，点击路径栏左侧 fnOS 图标 | 弹出新选择器组件（仅文件夹、单选）；不再出现旧 Dropdown 顶层目录列表 | P0 |
| TC-072-14 | 05 | 选择目录回填官方路径并提交 | 真实界面 | 在弹框中逐级展开授权目录，选择一层子目录 | 官方路径输入框被写入该目录完整路径并触发原 Enter 流程进入该目录；弹框保持可用 | P0 |
| TC-072-15 | 05 | 工作区浮层关闭与焦点 | 真实界面 | Esc、点击浮层外部、再点图标 | 浮层关闭；官方路径编辑不因点击浮层被取消；无残留监听 | P1 |
| TC-072-16 | 06 | 证书/私钥选择器配置 | 源码/真实界面 | 分别点证书与私钥的「从 NAS 选择」 | 弹框内为仅文件、单选、`allowContextMenu=false`；证书后缀 `.pem/.crt/.cer`，私钥 `.pem/.key`；右击无自定义菜单 | P0 |
| TC-072-17 | 06 | 选择文件读取结果 | 真实界面 | 选择合法证书/私钥；模拟读取失败/超大 | 成功回填文件名并关闭；失败给出 Toast 且不写入状态；不展示文件内容 | P0 |
| TC-072-18 | 07 | 探测排除虚拟接口 | 注入 `docker0`、`br-abc`、`eth0`、`lo` | 调 `selectIntranetAddresses` 与 `prepareDshWebEnv` | 返回只含物理网卡内网地址；`DSH_INTRANET_IPS`/`DSH_TRUSTED_HOSTS` 不含 Docker 地址；只有虚拟接口时回退 `127.0.0.1` 并告警 | P0 |
| TC-072-19 | 07 | 升级清理旧 env 中的 Docker IP | 旧 `dsh-web.env` 含 `172.18.0.1`、`172.17.0.1`、`172.190.0.1` 或 `172.20.0.1` 等 | `prepareDshWebEnv` 非强制升级 | 旧虚拟地址从 env 文件中被移除并写回；物理地址与主机名保留；二次执行幂等；`changed=true` | P0 |
| TC-072-20 | 07 | 解析/保存过滤与不误删 | 配置或 env 含 Docker 地址、物理 172 地址、`nas.example.test`、`localhost:5668`、`[fd00::1]` | `resolveDshWebConfig`、`validateDshWebConfigInput` | 解析结果、defaults、界面回填与保存后的配置均无 Docker 虚拟地址；物理 `172.16–31` 普通主机地址、主机名、带端口写法与 localhost 保留；有移除时产生告警 | P0 |
| TC-072-21 | 07 | 真机升级清理与界面回填 | 真实 NAS 10.1.7 | 只读查看升级前 `dsh-web.env`/`dsh-web.json`，应用中心升级后检查文件、Web 参数回填与网关生效参数 | 文件不再含虚拟接口地址；可信访问地址输入框只显示真实网卡/域名；保存/重启正常；验收后恢复原配置 | P0 |
| TC-072-22 | 01–07 | 包级与全仓检查 | 最终代码 | 各包 typecheck/test/build、eslint、`pnpm run check -- --all` | 全部通过并记录条数 | P0 |
| TC-072-23 | 08 | 独立 Web 授权目录渲染与入口隐藏 | 真实 NAS 10.1.8 独立浏览器页面（非 iframe、网关托管） | 打开「飞牛设置 → 授权目录」 | 渲染授权目录卡片与目录列表（用户目录 + 应用共享目录），不显示「当前环境不支持」；无「添加授权」图标按钮；每行无「打开」，用户目录保留「取消授权」；「刷新」可用 | P0 |
| TC-072-24 | 08 | 独立 Web 取消授权仍可用 | 真实 NAS 10.1.8 独立浏览器页面 | 在授权目录卡片点某用户目录「取消授权」→确认；再次刷新 | 请求走 Host 路由并完成，列表移除该目录且给出 Toast 结果；不依赖宿主桥。验证后若影响用户目录须恢复 | P1 |
| TC-072-25 | 08 | 独立 Web 选择器头部无新增授权、本地开发态仍为缺省页 | 源码/单测 + 真实 NAS 10.1.8 | 检查 `FnosAuthorizedPicker` 头部条件与 `runtime-env` 显示矩阵；本地 `dsh web` 打开授权目录分组 | 独立 Web 选择器（如会话文件面板/工作区浮层）头部不显示「新增授权」；`none` 环境授权目录分组显示缺省页 | P1 |

## 执行结果

### 包级（2026-12-18，10.1.7 代码）

- `@tnnevol/dsh-semi-ui`：`typecheck` 通过；`test` **5 文件 / 20 条通过**（含 `DshUpload` 导出与 Select 主题断言）；`build` 通过（`lib/index.js`、`lib/style.css`、`lib/index.d.ts`）。
- `@tnnevol/fnos-gateway`：`typecheck` 通过；`test` **33 文件 / 252 条通过**（含新增 Docker 过滤、旧 env 清理、按虚拟网卡集合过滤、保存过滤与文件层读取用例）；`build:app` 重新生成 `gateway-proxy.mjs` / `install-callback-helper.mjs`。
- `@tnnevol/dsh-fnos`：`typecheck` 通过；`test` **65 文件 / 1019 条通过**（含新增 `picker-selection.spec.ts` 4 条与 `web-runtime-card.spec.ts` 新增 7 条）；`build` 通过；改动文件 `eslint` 0 error（仅 React 编译器风格警告）。
- 全仓 `pnpm run check -- --all`：**27 任务全部成功，退出码 0**；SDD 校验 71 需求 / 71 计划 / 60 测试文档、i18n 9 语言 × 22 键、VitePress 构建通过。
- 说明：上述静态契约测试已按拆分后的文件更新（读取 `FnosAuthorizedPicker.tsx` 验证树/授权/右键/弹框，读取 `FnosAuthorizedPathPicker.tsx` 验证会话适配层的定位、关闭出口与滚动保留）。

### 真实 NAS（10.1.7，2026-12-18，详见 [验收记录](/validation/FNOS-072-nas-release-10.1.7-2026-12-18)）

- 经应用中心「手动安装 → 从电脑上传」从 10.1.6 升级到 10.1.7 成功（`fnos-cli app status`：`version=10.1.7`、`status=running`）。
- **TC-072-01/03**：TLS 区无独立开关；首屏来源为「关闭」；选「从电脑上传」出现两个 DshUpload（`选择证书`/`选择私钥`，accept 分别为 `.pem,.crt,.cer` 与 `.pem,.key`）；注入 `server-cert.pem`/`server-key.pem` 后显示文件名并启用保存；保存后 `tls=true, tlsMaterialReady=true, protocol=https`，重载后来源回填「沿用已安装的证书」并提示「已安装证书」；改回「关闭」保存后 `tls=false, protocol=http`，证书清理。放弃会清空已选文件并恢复原来源。
- **TC-072-04/05**：4 个输入框 Semi 包装层均 32px，TLS 来源下拉 32px；选中项图标 `rgb(15,17,21)` 可见、背景 `rgba(38,49,72,0.1)`；未选项图标透明、背景透明。
- **TC-072-08~12**：源码级断言（组件独立、props/事件齐全、disabled 规则）与会话输入区真机回归：文件与文件夹面板（6 个已授权根）、右键菜单 6 项（打开/重命名/新建文件夹/新建文件/复制原始路径/删除）、Esc 只关菜单不关面板、再次点图标收起面板。
- **TC-072-13~15**：工作区「添加工作区」→「选择工作区目录」→ 路径栏左侧 fnOS 图标按钮（`data-dsh-fnos-workspace-shortcut`）→ 弹出 320×360 新选择器（标题「已授权的 NAS 目录」、仅文件夹可选、无旧 Dropdown 菜单）；点击 `存储空间2/1000/fnos-fpk` 后面板收起、官方弹框显示 `/ vol2 1000 fnos-fpk` 面包屑；点「取消」关闭（未提交新工作区）。
- **TC-072-16/17**：NAS 证书选择器高 420px、标题「选择证书」、无「新增授权」按钮；根目录节点全部 `disabled`（仅文件），展开后 `.zip` 等不匹配项为 `disabled`；根区域右键无自定义菜单。**未实际选中一个可用 `.pem` 证书完成读取**（当前已授权目录下无适配测试证书），记为待补验；读取错误分支由包级测试覆盖。
- **TC-072-18~21**：升级前 `defaults.trustedHosts` 含 `172.18/172.19/172.20/172.21.0.1`、`dsh-web.env` 373B；升级后 `defaults.trustedHosts = "192.168.124.181,192.168.0.19"`、`env` 无 Docker 地址、`dsh-web.env` 285B，用户显式可信列表与监听地址/端口/publicUrl 保留，`warnings=[]`，界面「可信访问地址」回填无 Docker IP。
- **TC-072-22**：包级与全仓 `pnpm run check -- --all` 27 任务通过（同前）。

### 独立 Web 反馈修复（10.1.8，2026-12-18，详见 [验收记录](/validation/FNOS-072-nas-release-10.1.8-2026-12-18)）

- 包级：`@tnnevol/dsh-fnos` typecheck 通过；`test` **65 文件 / 1021 条通过**（新增 `runtime-env.spec.ts` 授权目录显示矩阵 1 条、`config-dialog.spec.ts` 独立 Web 渲染与入口隐藏 1 条，另更新两处授权按钮条件断言）；`build` 通过。
- 其余包本轮未改动；`pnpm run check -- --all` **27 任务全部成功、退出码 0**。
- **TC-072-23（真机通过）**：独立浏览器标签页（非 iframe、`<base>` 命中 `/app/fn-deepseek-harness/`）打开 10.1.8 →「飞牛设置 → 授权目录」不再显示「当前环境不支持」，卡片渲染 6 行（2 个用户目录带「取消授权」+ 4 个应用共享目录只读）；图标按钮仅「刷新」1 个（无「添加授权目录」）；每行无「打开」；点刷新后 `data-spinning` 恢复 `false`、列表仍 6 行。
- **TC-072-24（部分真机）**：点用户目录「取消授权」弹出确认框（取消授权 / 放弃 / 确认），「放弃」关闭、列表仍 6 行；`GET /plugins/dsh-fnos/authorized-directories` 在独立 Web 下返回 200。**未点「确认」执行真实撤销**（避免删除用户真实授权），撤销请求处理本次未改动，由既有 Host 测试覆盖。
- **TC-072-25（真机 + 单测）**：独立 Web 下会话「文件与文件夹」面板头部只有「关闭选择器」（无 `dsh-fnos-path-panel-new`）；工作区目录浮层 320×360 头部无「新增授权」、点击目录可回填官方面包屑；`runtime-env.spec.ts` 新增授权目录显示矩阵：embedded/standalone/App 为 true，本地 `none` 为 false。内嵌 iframe 回归：图标按钮为「添加授权目录」「刷新」，用户目录行「打开 | 取消授权」，共享目录行「打开」。
- **结论**：独立 Web 过度屏蔽已修复并通过真实 NAS 验证；本地 `dsh web` 缺省页仅由单测矩阵覆盖，未起本地实例实测。

### 结论

包级测试与全仓检查全部通过；真实 NAS 上 Web 参数交互、DshUpload、下拉视觉、Docker 地址清理与两个选择器入口的界面表现已验证。遗留待补验：① NAS 证书选择器实际选中并读取真实 `.pem` 文件；② 工作区弹框点击「打开」提交创建（为避免改动用户工作区暂未执行）；③ 深色主题截图与窄屏/触屏长按定位。以上不阻塞本次发布，由后续真机补验。
