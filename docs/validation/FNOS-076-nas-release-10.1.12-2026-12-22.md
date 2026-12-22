---
feature: FNOS-076
acceptance: FNOS-076 真机部署验证（10.1.12）
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.12
pluginVersion: 10.1.12
verifiedAt: 2026-12-22
status: passed
---

# FNOS-076 Release 10.1.12 真实 fnOS NAS 升级与运行验证（2026-12-22）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（同机 `http://192.168.124.181:5666/`，已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，经应用中心「手动安装 → 选择存储空间 2 → 从电脑上传」从 **10.1.9** 升级到 **10.1.12**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.12） |
| 安装方式 | Chrome DevTools MCP 操作 NAS 应用中心界面；按 `docs/guide/nas-fpk-install.md` 在页面内拦截 `.fpk` input 的 `click`/`showPicker`，通过 MCP `upload_file` 注入 FPK，`change` 事件触发后由应用接管；向导保持预填的 npm 官方源，点「下一步」等待界面「更新中 DeepSeek Harness」结束 |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.12-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.12-dsh-0.3.0-rc.2.fpk`（1,461,589 字节，含内置 `@tnnevol/dsh-fnos.tgz`） |
| 验收人 | agent 执行页面操作与只读取证；用户在 NAS Web 授权本次部署 |

## 升级前状态

- `fnos-cli app status fn-deepseek-harness`：`version: 10.1.9`，`status: running`，`source: thirdparty`，`manualInstall: true`。
- 预检：`app install-fpk --dry-run --yes` 上传与解析通过（`canUpgrade: true`，包校验 `status: verified`、`requiresConfirmation: false`），但 CLI 因 `constraint.dependencyApps` 含 `nodejs_v24` 拒绝对话框外的安装：`app-center install has dependency app changes that require App Center UI`。NAS 返回数据中该依赖 `isInstalled: true`、`isMatch: true`、`installedAppInfo.version: 24.24.0-1`，实际无需变更依赖。
- 按用户指示改走应用中心界面，未用 CLI 绕过守卫、未用 SSH 改动 NAS 文件。

## 界面操作与结果

1. 打开 `http://192.168.0.19:5666/` 的 fnOS 桌面，单击「应用中心」图标，应用中心窗口加载完成。
2. 点击左下角「手动安装」；对话框默认选中「存储空间 2 79.43 GB 可用」，未展开存储空间下拉。
3. 在同一次脚本执行内：给两个 `input[type=file][accept=.fpk]` 绑定捕获阶段 `click` 拦截（实例级，不改 `HTMLInputElement.prototype.click`）、订阅 `MutationObserver` 跟随重挂节点、把 `HTMLInputElement.prototype.showPicker` 打空桩，随后点「从电脑上传」。对话框关闭，无系统文件选择器弹出。
4. 重新打开「手动安装」，隐藏目录 input、放开目标文件 input，经 Chrome DevTools MCP 的 `upload_file` 注入上述 FPK；补发 `pointerdown/pointerup/click/input/change` 后 input 被 React 清空（应用已接管），弹出「安装 DeepSeek Harness - 服务配置」向导。
5. 向导仅含「npm 镜像源」（预填 `npm`，未改）与「下一步」；点击「下一步」后出现「更新中 DeepSeek Harness」进度，依次经过 25% / 35% / 85% 并自动关闭。

## 升级后验证

- `fnos-cli app status fn-deepseek-harness`：`version: 10.1.12`、`status: running`、`source: thirdparty`、`manualInstall: true`、`control.isOpen: true`。
- fnOS 系统日志（`fnos-cli logger list`）：id 676582「应用 DeepSeek Harness 更新成功」、id 676583「应用 DeepSeek Harness 启用成功」。
- 轮询期间曾短暂观察到 `status: starting`，随后稳定为 `running`。
- 独立标签页打开 `http://192.168.0.19:5666/app/fn-deepseek-harness/`（刷新到新版本）：标题正常、`__DSH_BOOT__.release = {version: "0.3.0-rc.2", commit: "7196f87"}`，原有工作区与会话列表可见（升级保留数据）。
- 「飞牛 OS」菜单显示 **飞牛设置 / 刷新 / 重启** 三项；进入「飞牛设置」后五个页签为「授权目录 / 插件管理 / Web 参数 / 运行 / 日志」，全部可切换并展示真实数据：
  - 授权目录：6 个授权根（`存储空间2/1000/Files`、`存储空间2/1000/fnos-fpk` 与 `@appshare/@apphome/@appdata/@appconf/fn-deepseek-harness`）；
  - 插件管理：已加载 5 个插件卡片，其中内置 fnOS 显示 **10.1.12**，插件市场 1.88.2、fnOS CLI 0.8.0、钉钉/飞书 0.3.0-rc.2 均在列；
  - Web 参数：显示监听地址/端口/可信访问地址/对外访问地址/TLS 等字段与「保存后重启 DSH Web，失败自动回滚」提示；
  - 运行：DSH Web 端口 **33771**，网关通道「NAS 应用网关」，进程含 `gateway-proxy.mjs` 与 `dsh web --no-open --host 192.168.0.19 --port 33771 --trusted-host … --public-url https://deepseek-xiaomi.tnnevol.cn/ --tls-cert … --tls-key …`；
  - 日志：实时出现 `@tnnevol/dsh-fnos [proxy] GET … → 200` 与 `[authorized-directories] refresh-success {"count":6}`。
- 页面控制台在加载时出现一条 `Manifest: Line: 1, column: 1, Syntax error.`，不影响应用加载与上述功能（属既有 PWA manifest 探测告警，非本次升级引入）。

## 遗留与说明

- 本次仅验证升级安装、应用运行、fnOS 插件加载与飞牛设置读取；未逐项点击 10.1.12 新增的重启/刷新、openURL 授权按钮等交互（这些由本地单测覆盖，真机交互回归另行验收）。
- 界面检查期间 NAS 上同时有一条用户发起的「小雅 Alist」更新，与本应用无关，未触碰。
- 验证使用的临时上传副本（OS 临时目录与 profile 下的临时目录）已删除；仓库工作区无改动。

## 结论

FNOS-076 / v10.1.12 的真实 FPK 已通过 fnOS 应用中心界面从 10.1.9 原地升级到 10.1.12 并处于 `running`；应用、网关、内置 fnOS 插件（10.1.12）加载正常，飞牛设置五个页签均显示真实数据。部署通过。
