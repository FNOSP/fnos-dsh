---
feature: FNOS-076
acceptance: FNOS-076-07 选择器命名、目录展开与禁用样式、非网关能力隐藏（10.1.18 真机复验；挂靠进行中的 FNOS-076）
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.18
pluginVersion: 10.1.18
verifiedAt: 2026-12-22
status: passed
---

# FNOS-076 Release 10.1.18 授权选择器统一命名与交互真机复验（2026-12-22）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，从 **10.1.17** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.18**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.18） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.18-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.18-dsh-0.3.0-rc.2.fpk`（1,467,620 字节，SHA-256 `7d3472731d9f8159e0dfc8f7f5dd3274eb013d034a5a94d6c9db7c33901e7746`，含内置 `@tnnevol/dsh-fnos` 10.1.18 归档） |
| 验收人 | agent 执行页面操作与只读取证 |

## 升级与安装

1. 在应用中心打开「手动安装」，选择预填的存储空间 2，经「从电脑上传」路径注入上述 FPK。本次 FPK 不在 Chrome DevTools MCP 的 workspace root 内，改用页面内同源 `fetch` 从临时本机文件服务读取 FPK（`127.0.0.1:8792`，仅临时存在、升级后即停止），构造 `File` 填入文件输入并派发事件；未修改原型 `click`、未使用 SSH、未改动 NAS 文件。
2. 界面弹出「安装 DeepSeek Harness - 服务配置」向导，点「下一步」后显示「更新中 DeepSeek Harness」35% → 55% → 85%，随后弹框自动关闭。
3. 新标签页打开 `http://192.168.0.19:5666/app/fn-deepseek-harness/`，标题页与会话正常加载；`GET /plugins/dsh-fnos/runtime/info` 返回 `{"pid":2898703,"platform":"fnos","ports":{"web":33771},"processScope":"user","uid":992}`，`GET /plugins/dsh-fnos/plugins/installed` 中 `@tnnevol/dsh-fnos` 为 `"version":"10.1.18","hasClient":true,"bundled":true,"enabled":true`。

## 10.1.18 界面复验

以下均在真实 NAS 的应用中心 iframe 页面（`http://192.168.0.19:5666/app/fn-deepseek-harness/`）中通过页面 DOM 与计算样式读取，未修改用户数据。

### 1. 输入区选择器与统一命名

- 会话输入区工具栏触发按钮的 `aria-label` 与 `title` 均为 **「文件与文件夹」**（旧值「文件管理」不再出现）。
- 点击后打开的浮层根节点 `role="dialog"` 的 `aria-label` 与标题 `.dsh-fnos-path-panel-title` 均为 **「文件与文件夹」**；根节点列出 6 个授权根目录（`存储空间2/1000/Files`、`存储空间2/1000/fnos-fpk` 与 `@appshare/@apphome/@appdata/@appconf/fn-deepseek-harness`）。
- 在该浮层内对首行触发 `contextmenu`，右键菜单 `role="menu"` 的 `aria-label` 为「文件与文件夹」（不再是旧的「新建文件夹」）；菜单项为 **重命名、新建文件夹、新建文件、复制原始路径、删除**，没有「打开」（当前页面无 fnOS 宿主桥，符合按宿主桥隐藏「打开」的设计）；菜单中没有「新增授权」类 SDK 能力项。菜单项可见、可点击区域正常。

### 2. TLS 证书选择（只允许选文件）

- 从「飞牛 OS → 飞牛设置 → Web 参数」将证书来源切到「NAS 授权目录」，出现「选择证书」「选择私钥」按钮，未保存任何配置。
- 点「选择证书」后，弹框标题 `.semi-modal-title` 为 **「文件与文件夹」**（不是旧的「选择证书文件」）；内嵌选择器的重复标题栏不存在（`hideHeader` 生效），根节点 `aria-label` 为「文件与文件夹」。
- 选择器树中 6 个授权根目录均带折叠图标且 `disabled=false`；展开 `存储空间2/1000/Files` 后，其子目录（`_.tnnevol.cn`、`fygonas`、`win11`、左岸）`disabled=false`，而一个 `.zip` 文件节点带 `semi-tree-option-disabled` 类，其余子目录不带禁用类。
- 计算样式与样式规则：
  - 禁用的 `.zip` 节点：label 的 `cursor: not-allowed`，整行（`.semi-tree-option`）仍为 `pointer`；无展开图标。
  - 未禁用的目录节点（根 `Files` 与子目录 `win11`）：label、整行与折叠图标 `cursor` 均为 `pointer`；折叠图标颜色 `rgb(173, 178, 184)`，节点不带 `semi-tree-option-disabled` 类，未被灰掉。
  - 已加载样式表包含 `.dsh-fnos-path-panel-tree .semi-tree-option.semi-tree-option-disabled > .semi-tree-option-label { cursor: not-allowed; }`，不存在把禁用样式指向 `.semi-tree-option-expand-icon` 的规则。

### 3. 会话面板右键与插件版本

- 输入区选择器在会话面板（`selectionType=both`、`allowContextMenu=true`）中右键菜单可正常显示，未出现之前的遮挡或点不了。
- 「飞牛设置」五个页签「授权目录 / 插件管理 / Web 参数 / 运行 / 日志」均可打开；「运行」页显示 DSH Web 端口 **33771**、网关通道「NAS 应用网关」、主进程为 `dsh web --no-open --host 192.168.0.19 --port 33771 …`。检查结束后通过各弹框关闭按钮退出，未保存、未重启、未改配置。

## 包级验证（同提交）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 插件单测 | `pnpm --filter @tnnevol/dsh-fnos test` | 74 文件 / 1119 条通过（新增 `applyPickerSelection` 3 条与「非网关右键」契约 1 条） |
| 类型检查 | `pnpm --filter @tnnevol/dsh-fnos exec tsc -p tsconfig.json --noEmit` | 通过 |
| Lint | 修改的 10 个源码/测试文件 `pnpm exec eslint …` | 0 error（仅仓库既有 warning） |
| 插件构建 | `pnpm --filter @tnnevol/dsh-fnos build` | 通过；`lib/client.js` 5.05 MB、`lib/style.css` 313.81 kB |
| FPK 构建 | `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86` | 通过；产物内 `bundled-dsh-plugins/@tnnevol/dsh-fnos.tgz` 解包为 10.1.18，含 `applyPickerSelection` 与仅 label 的禁用样式，无 `webConfigTlsPickerTitle` |
| 空白检查 | `git diff --check` | 通过 |

## 未覆盖与说明

- **只选文件夹时过滤文件**（工作区目录选择器）未在本次真机界面打开验证：由 `picker-tree.ts` 的 `applyPickerSelection` 纯函数单测（根与懒加载子节点、嵌套递归）与静态契约覆盖。输入区（`both`）与证书（`file`）场景已在真机验证。
- **非网关页面（直连 33771 端口）** 未完成本次真机复验：直达 `http://192.168.0.19:33771/` 出现 DSH「连接到此 Host」登录配对页，需用户设备配对，本轮未登录该入口；非网关右键可用、隐藏 SDK/宿主桥入口与剪贴板回退由 `web-runtime-card.spec.ts` 契约断言与共享 `writeClipboard` 实现覆盖，真实非网关浏览器交互待用户验收时复核。
- **右键菜单各动作的真实执行**（复制原始路径、重命名、新建、删除）本次只验证菜单渲染与可点击，未执行写操作，避免改动 NAS 用户目录；这些动作的路由与实现与 10.1.17 一致，仅有复制改用共享 `writeClipboard`。
- 实际 iframe 页面无 fnOS 宿主桥（`window.trim` 未定义），因此即使网关环境也不显示「打开」；与「按宿主桥显隐」逻辑一致。

## 结论

10.1.18 已通过应用中心在真实 x86 fnOS NAS 上从 10.1.17 升级成功并运行。真机复验确认：输入区触发按钮、会话选择器浮层与右键菜单、TLS 证书弹框均统一显示「文件与文件夹」；只选文件时目录不带禁用样式、折叠图标保持正常颜色与 `pointer` 光标，只有后缀不匹配的文件文字显示 `not-allowed` 且整行不被禁用；会话面板右键菜单正常显示。包级 1119 条测试、类型检查、构建与 FPK 内置版本检查均通过。只选文件夹过滤、非网关直连页面与右键动作真实执行留待补充验证，详见上节。
