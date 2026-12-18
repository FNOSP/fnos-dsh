---
feature: FNOS-072
acceptance: AC-01~AC-07
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.7
pluginVersion: 10.1.7
verifiedAt: 2026-12-18
status: partial
---

# FNOS-072 Release 10.1.7 真实 fnOS NAS 验收记录（2026-12-18）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（已登录 Chrome 会话，Chrome DevTools MCP） |
| 应用 | `fn-deepseek-harness`，经应用中心「手动安装 → 从电脑上传」从 10.1.6 → **10.1.7**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.7） |
| 安装方式 | fnOS 应用中心 → 手动安装 → 选择存储空间 2 → 从电脑上传（本机临时文件服务提供 FPK，向 `.fpk` 文件输入注入该文件）→ 下一步 → 等待「更新中」完成 |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.7-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.7-dsh-0.3.0-rc.2.fpk`（1,427,073 字节） |
| 验收人 | agent 通过 Chrome DevTools 操作 NAS 桌面与 DSH iframe；NAS 仅用 `fnos-cli app status` / `file ls` 只读查询，未用 SSH 改动任何已安装文件 |
| 验收范围 | 代码 10.1.7 已安装并验证 Web 参数、Docker 过滤、选择器集成；未能真机验证项见文末 |

## 发布范围自查

- `git log v10.1.6..HEAD --no-merges`：`d1b73033 feat(fnos): 统一授权目录选择组件并重构 Web 参数交互与 Docker 地址过滤` 与 `14d43de5 chore: release v10.1.7`，均属 FNOS-072；目标版本 `10.1.7` 与需求/计划/测试文档一致。
- 包级检查（10.1.7 代码）：`@tnnevol/dsh-semi-ui` typecheck/test **5 文件 20 条**/build 通过；`@tnnevol/fnos-gateway` typecheck/test **33 文件 252 条**/build:app 通过；`@tnnevol/dsh-fnos` typecheck/test **65 文件 1019 条**/build 通过；`pnpm run check -- --all` **27 任务全部成功，退出码 0**。

## 升级前状态（10.1.6，只读取证）

- `fnos-cli app status fn-deepseek-harness`：`status = "running"`，`version = "10.1.6"`。
- `GET /app/fn-deepseek-harness/__fnos-gateway/control/web/config`：
  - `resolved.defaults.trustedHosts = "192.168.124.181,192.168.0.19,172.18.0.1,172.19.0.1,172.20.0.1,172.21.0.1"`，`env.DSH_INTRANET_IPS` 含 `172.18.0.1,172.19.0.1,172.20.0.1`，`env.DSH_TRUSTED_HOSTS` 含 `172.18.0.1,172.19.0.1,172.20.0.1,172.21.0.1` —— 复现「可信访问地址出现 Docker IP」的来源是 `dsh-web.env` 的旧探测默认值（`/vol2/@appdata/fn-deepseek-harness/dsh-web.env` 升级前 373 字节）。
  - 用户菜单配置 `dsh-web.json` 已是显式保存的干净列表：`xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,deepseek-xiaomi.tnnevol.cn`，因此界面回填当时不含 Docker 地址；含 Docker 地址的是环境默认值（恢复默认或清空可信列表时会回退到它）。

## 升级后状态（10.1.7）

- `fnos-cli app status fn-deepseek-harness`：`version = "10.1.7"`，`status = "running"`；Web 参数保持用户配置：`webHost = "192.168.0.19"`、`webPort = 33771`、`publicUrl = "https://deepseek-xiaomi.tnnevol.cn/"`、`tls = false`、`trustedHostsExplicit = true`。
- `dsh-web.env` 由 373 字节变为 **285 字节**（升级迁移已写回清理后的内容）；`GET .../control/web/config`：
  - `resolved.defaults.trustedHosts = "192.168.124.181,192.168.0.19"`，`resolved.defaults.host = "192.168.124.181"`，`resolved.warnings = []`。
  - `env` 中不再出现任何 `172.18/172.19/172.20/172.21` Docker 网桥地址；`resolved.trustedHosts` 保持用户手写列表 `xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,deepseek-xiaomi.tnnevol.cn`。

## 验收结果

### AC-01（FNOS-072-01）TLS 来源化：去掉独立开关

- 打开 DSH iframe → 飞牛 OS → 飞牛设置 → Web 参数：TLS 区不再出现独立开关；首屏仅显示「证书来源」下拉，当前值「关闭」，右侧有来源标签。
- 下拉选项（未安装证书时）为「从电脑上传 / NAS 授权目录 / 关闭」；选择「从电脑上传」后显示证书与私钥两行上传按钮与提示。符合。

### AC-02（FNOS-072-02）下拉视觉

- 实测 `getBoundingClientRect().height`：4 个输入框的 Semi 包装层均为 **32px**，TLS 来源下拉为 **32px**（等高）。
- 展开下拉实测计算样式：选中项「关闭」的 `.semi-select-option-icon` 颜色为 `rgb(15, 17, 21)`（可见 ✓），背景 `rgba(38, 49, 72, 0.1)`；未选项「从电脑上传」「NAS 授权目录」图标颜色 `rgba(0, 0, 0, 0)`（透明不可见），背景透明。仅选中项显示勾选且有选中底色。符合（深色主题未真机逐项复测，主题规则共用 DSH 语义变量）。

### AC-03（FNOS-072-03）证书/私钥上传改用共享组件

- 选「从电脑上传」后，DOM 中为两个 `.semi-upload.dsh-fnos-webconfig-upload`（DshUpload 渲染，含隐藏 `input`，但由共享组件管理），按钮「选择证书」「选择私钥」；`accept` 分别为 `.pem,.crt,.cer` 与 `.pem,.key`；`showUploadList=false` 无默认列表。
- 通过页面内构造 `File` 注入共享上传组件的隐藏 input：选入 `server-cert.pem` 与 `server-key.pem` 后界面仅显示文件名并启用「保存」；点「放弃」后恢复来源「关闭」、清空两个文件名，保存/放弃按钮回到禁用。点击「保存」后 `POST .../control/web/config` 生效：`resolved.tls = true`、`tlsMaterialReady = true`、`protocol = "https"`、`tls.enabled = true`、`tls.ready = true`，新进程运行；重载 iframe 后 Web 参数回填为「沿用已安装的证书」并提示「已安装证书」（未要求重选文件）。
- 随后把来源改为「关闭」并保存：`tls = false`、`tlsMaterialReady = false`、`protocol = "http"`，新进程运行，托管证书被移除。符合。

### AC-04（FNOS-072-04）独立授权选择器组件

- 源码拆分与 props 契约、纯规则测试见 `plugins/dsh-fnos-plugin/tests/client/picker-selection.spec.ts`、`web-runtime-card.spec.ts` 新增用例；组件不 import 会话业务（测试断言无 `useInput`/`inputActions`/`insertReferences`/`PickerOpenStore` 等）。
- 真机回归会话输入区：点击输入区「文件管理」图标 → 弹出「文件与文件夹」面板（复用新组件），列出 6 个已授权根；右键根条目弹出「打开 / 重命名 / 新建文件夹 / 新建文件 / 复制原始路径 / 删除」；Esc 收起菜单而面板保留；再次点击图标收起面板。符合原会话交互不回退。

### AC-05（FNOS-072-05）工作区目录选择使用新组件

- 点击侧栏「添加工作区」→ 弹出「选择工作区目录」；路径栏左侧出现新的 fnOS 图标按钮（`data-dsh-fnos-workspace-shortcut`，旧 Dropdown 实现已替换）。
- 点击该按钮 → 在按钮下方弹出新选择器（`320×360px`，标题「已授权的 NAS 目录」，无旧式顶层目录下拉菜单）；根节点均为可选（仅文件夹，未出现文件；`selectionMode=single`）。点击「存储空间2/1000/fnos-fpk」→ 选择器收起，官方弹框路径栏更新为面包屑 `/ vol2 1000 fnos-fpk`（官方路径编辑流程被触发）；随后点「取消」关闭弹框，未创建新工作区。逐级展开（懒加载展开后，不匹配后缀的文件被置灰不可选）在证书选择器中验证（见 AC-06）。符合（**未在自动化中真正确认进入新目录后的「打开」按钮提交**，因会改变用户工作区；路径面包屑更新已证明官方输入与 Enter 提交被触发）。

### AC-06（FNOS-072-06）NAS 证书/私钥选择使用新组件

- Web 参数 TLS 来源切「NAS 授权目录」后点「选择证书」→ 弹出新选择器（`420px` 高，标题「选择证书」），不显示「新增授权」按钮；根条目为目录且全部 `disabled`（证书模式只允许文件），点箭头可懒加载子项，文件条目中 `.zip` 等不匹配项为 `disabled`；在根区域右键不出现自定义菜单。与 AC-03 已保存/关闭证书的状态联动正常。
- 当前已授权目录（`/vol2/1000/Files`、`/vol2/1000/fnos-fpk`、各应用共享目录）下未找到 `.pem/.crt/.cer` 测试文件，因此**未能真机选中一个真实证书文件完成 NAS 读取**；该路径由包级测试（`requestAuthorizedFileRead`、选择器单选/后缀规则）覆盖，待后续补一次真机取证。右键关闭与「新增授权」按钮的隐藏已实测。符合部分。

### AC-07（FNOS-072-07）可信访问地址过滤 Docker IP

- 升级前复现：`defaults.trustedHosts` 与 `env` 含 `172.18.0.1,172.19.0.1,172.20.0.1,172.21.0.1`。
- 应用中心安装 10.1.7 后：`resolved.defaults.trustedHosts = "192.168.124.181,192.168.0.19"`、`env` 中无任何 Docker 地址、`dsh-web.env` 文件缩小为 285 字节（旧 Docker 列表已清理写回）；用户显式可信列表、监听地址 `192.168.0.19`、端口 `33771`、`publicUrl` 均原样保留；`warnings = []`。界面「可信访问地址」回填值保持用户列表不含 Docker IP。符合。

### 验收结论与未覆盖项

- **通过（真机）**：AC-01、AC-02、AC-03（上传/保存启用 TLS/回填沿用/关闭清理）、AC-04（源码与真机会话面板回归）、AC-05（入口替换、浮层尺寸与单选、点击目录后官方路径面包屑更新）、AC-06（选择器仅文件、后缀过滤与无右键菜单的界面表现）、AC-07（旧 env 清理、默认值与界面回填无 Docker IP）。
- **未在真机覆盖，需后续补验**：
  1. NAS 文件选择器**实际选中一个 `.pem` 文件完成读取与保存**（当前授权目录中没有合适的测试证书文件；可由用户放一个或在授权目录新建后复测）。
  2. 工作区弹框中真正点击「打开」确认新工作区创建（自动化只验证到面包屑路径更新，未提交以避免改动用户工作区）。
  3. 深色主题下的下拉选中底色/勾选可见性（使用同一套 DSH 语义 token，未单独截图取证）。
  4. 工作区浮层在窄屏/移动端的定位与触屏长按（桌面 1280+ 视口验证）。
- **测试收尾状态**：所有验证性写入（TLS 测试证书、临时重启）均已关闭并恢复原 TLS 关闭状态；用户原有 `webHost = 192.168.0.19`、`webPort = 33771`、`trustedHosts`（显式）、`publicUrl` 保持；旧 `dsh-web.env` 的 Docker 地址已按新逻辑清理（预期行为）。临时文件服务已停止。
