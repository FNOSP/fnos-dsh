---
feature: FNOS-067-05
acceptance: FNOS-067-05-AC-01
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.0.1
pluginVersion: 10.0.1
verifiedAt: 2026-12-16
status: passed
---

# FNOS-067 Release 10.0.1 真实 fnOS NAS 安装记录（2026-12-16）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（用户已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，从 9.0.7（DSH 0.3.0-rc.2 / 插件 9.0.7）升级到 **10.0.1**（DSH 0.3.0-rc.2 / 插件 10.0.1） |
| 安装方式 | fnOS 应用中心 → 已安装 → DeepSeek Harness → 手动安装 → 从电脑上传 → 选 FPK → 服务配置向导 |
| 输入文件 | GitHub Release `v10.0.1` 资产 `fn-deepseek-harness-x86-v10.0.1-dsh-0.3.0-rc.2.fpk`（216,049 字节，与 Release API 的 `sha256:b9d7bee08…698ab4` 一致） |
| 向导参数 | 监听端口 `3080`、可信访问地址 `xiaomi-cn.fnos.net,192.168.0.19:5666`、npm 镜像源 `npm`（沿用页面预填值与 NAS 已保存配置） |
| 验收人 | 用户确认在 192.168.0.19 的 NAS Web 安装（已登录）；agent 执行与取证 |

## 操作步骤与结果

1. **取得产物**：`gh release download v10.0.1 --pattern "*-x86-*.fpk"` 下载到 `tmp/fpk-upload/`；`shasum -a 256` 与 GitHub Release 资产 digest 一致（`216,049` 字节，CI 瘦包，不含内置插件归档）。
2. **失败路径记录**：先尝试 `fnos-cli app install-fpk … --dry-run --yes` 预检与带 `--custom-parameters` 的安装，均被 CLI 安全守卫拒绝：`app-center install has dependency app changes that require App Center UI`。按 CLI 技能约定，依赖变更必须走应用中心界面，因此改由 NAS Web 应用中心界面完成安装。
3. **界面安装**：在 `http://192.168.0.19:5666/` 应用中心「手动安装」对话框点击「从电脑上传」，注入上述 FPK 并提交（`input.files` 被应用接管）；弹出「安装 DeepSeek Harness - 服务配置」向导，三项参数保持预填值，点击「下一步」后出现「更新中」进度（35% → 完成）。
4. **应用中心详情**：`app/detail` 返回 `name: DeepSeek Harness`、`version: 10.0.1`、`status: running`、`source: 手动安装`；页面显示「当前版本 10.0.1 / 安装位置 存储空间2 / 来源 手动安装」，介绍文案含「运行基线为 DSH 0.3.0-rc.2」。
5. **运行版本核对**：打开应用 iframe，`__DSH_BOOT__.release` 为 `{"version":"0.3.0-rc.2","commit":"7196f87"}`，标题栏与侧栏正常渲染（含原有会话与工作区，升级保留数据）。
6. **fnOS 插件加载与版本**：插件页「已安装」卡片与 fnOS 插件详情显示 `v10.0.1`、`@tnnevol/dsh-fnos`、组件 1 个运行中、来源 `@tnnevol/dsh-fnos@10.0.1`、当前版本 `10.0.1`；页面内安装命令为 `dsh plugin --profile web add @tnnevol/dsh-fnos@10.0.1`，要求 DSH `0.3.0-rc.2`。
7. **fnOS 设置页签**：在 fnOS 桌面 iframe 弹窗内打开「飞牛设置」：
   - 授权目录：`存储空间2/1000/Files` 与四个应用共享目录（`@appshare`/`@apphome`/`@appdata`/`@appconf`），带「打开」「取消授权」入口。
   - 运行：DSH Web 端口 `3080`、网关端口 `3080`，进程含 `node …/dsh web --no-open --host 127.0.0.1 --port 3080 --trusted-host xiaomi-cn.fnos.net --trusted-host 192.168.0.19:5666`。
   - 日志：实时显示 `@tnnevol/dsh-fnos [proxy] … → 200` 记录（如 `/plugins/dsh-fnos/runtime/logs`、`/api/deviceHub/list`、`/api/remoteConnection/pairingRequests`）。
   - 飞牛设置入口在独立浏览器标签下显示「当前环境不支持」，在 fnOS 桌面 iframe 内则正常可用（宿主 SDK 仅在 iframe 内存在），符合设计。

## 遗留问题

- 本轮为安装与加载验证；未重复发送会话消息（上一轮已记录无可用模型配额导致 `ACCOUNT_QUOTA`，属账号状态）。
- 本次安装的是 CI Release 瘦包（216 KB，不含内置插件归档），内置插件由安装回调按发布清单从 npm 安装；除 fnOS 插件外的其他插件未在本轮 NAS 上逐一走查。
- 主题跟随仅确认 fnOS 插件正常运行与设置页可用，未在当前轮切换宿主主题做双向验证。

## 结论

通过 NAS Web 应用中心手动安装 GitHub Release `v10.0.1` 的 x86 FPK 成功：应用从 9.0.7 升级到 10.0.1，运行 DSH 0.3.0-rc.2，fnOS 插件 10.0.1 加载并在真实 fnOS iframe 内可用（授权目录、运行、日志）。FNOS-067-05-AC-01 复验通过。
