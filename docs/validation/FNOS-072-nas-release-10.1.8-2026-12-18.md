---
feature: FNOS-072
acceptance: AC-07 (FNOS-072-08)
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.8
pluginVersion: 10.1.8
verifiedAt: 2026-12-18
status: passed
---

# FNOS-072 Release 10.1.8 独立 Web 授权目录降级修复真实 NAS 验收（2026-12-18）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（Chrome DevTools，已登录） |
| 应用 | `fn-deepseek-harness`，经应用中心「手动安装 → 选择存储空间 2 → 从电脑上传」从 10.1.7 升级到 **10.1.8**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.8） |
| 安装方式 | FPK 由本机临时文件服务提供（8799 端口，仅暴露该 FPK）；页面内构造同内容 `File` 注入应用中心的 `.fpk` 输入框，点「下一步」后等待安装完成；`fnos-cli app status` 只读确认 `version = 10.1.8`、`status = running`；未用 SSH 改动任何已安装文件 |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.8-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.8-dsh-0.3.0-rc.2.fpk`（1,427,171 字节） |
| 发布范围 | `git log v10.1.7..v10.1.8 --no-merges`：`56dd951c fix(fnos): 独立 Web 下授权目录照常展示列表并隐藏不可操作入口` + 版本提交；同属 FNOS-072（目标版本推进到 10.1.8，patch）。 |

## 问题复现（10.1.7）

- 在**独立浏览器标签页**打开 `http://192.168.0.19:5666/app/fn-deepseek-harness/`（`window.parent === window`、`<base>` 命中 `/app/fn-deepseek-harness/`，属于 fnOS 网关托管但无宿主桥）→ 打开「飞牛设置 → 授权目录」：整组显示缺省页「当前环境不支持 / 这些设置项需要运行在 fnOS 中」（用户截图）。
- 根因：`FnosConfigDialog` 以 `HAS_FNOS_HOST_BRIDGE` 判断渲染 `AuthorizedDirectoriesCard` 还是缺省页；而卡片数据（`GET /plugins/dsh-fnos/authorized-directories`）、刷新与取消授权（`POST /plugins/dsh-fnos/authorized-directories/delete`）走的是插件 Host 路由，只要求请求受信（fnOS 网关同源），不依赖宿主桥。独立 Web 被过度屏蔽。

## 修复（10.1.8 代码）

- `client/services/runtime-env.ts` 新增 `SHOWS_AUTHORIZED_DIRECTORIES = IS_FNOS_GATEWAY_HOSTED || HAS_FNOS_HOST_BRIDGE`（后者兜底 App 环境）。
- `FnosConfigDialog` 的「授权目录」分组改用 `SHOWS_AUTHORIZED_DIRECTORIES`：网关托管即渲染卡片，仅本地 `dsh web`（网关未托管且无宿主桥）显示缺省页。
- `AuthorizedDirectoriesCard`：列表上方「添加授权」图标按钮包在 `HAS_FNOS_HOST_BRIDGE ? ... : null`（独立 Web 隐藏）；每行「打开」原已按 `SHOWS_FILE_MANAGER_ENTRY`（仅内嵌 Web）隐藏；「刷新」与用户目录的「取消授权」不门控。
- `FnosAuthorizedPicker`：头部「新增授权」按钮条件改为 `showAuthorizeButton && HAS_FNOS_HOST_BRIDGE`（独立 Web 即使调用方传 `showAuthorizeButton` 也不出现）；会话多选与工作区选择器在独立 Web 下仍可浏览/选择已授权目录。

## 真机验证（10.1.8，独立浏览器标签页 page 6）

打开 `http://192.168.0.19:5666/app/fn-deepseek-harness/`（新标签页、非 iframe：`window.parent !== window` 为真、无 `<iframe>`）。打开「飞牛设置 → 授权目录」：

- 页面**不再显示**「当前环境不支持」缺省页；`.dsh-fnos-config-dialog` 内 `.dsh-fnos-authorized-card` 存在并渲染 6 行：用户目录 `存储空间2/1000/Files`、`存储空间2/1000/fnos-fpk`（各带「取消授权」），应用共享目录 `@appshare/@apphome/@appdata/@appconf/fn-deepseek-harness`（只读、无取消授权）。符合。
- 卡片操作行图标按钮仅 **1 个：`aria-label="刷新"`**（无「添加授权目录」按钮）；点击刷新后 `data-spinning` 恢复 `false`，列表仍为 6 行。符合。
- 每行无「打开」按钮。符合。
- 点用户目录「取消授权」弹出确认框（「取消授权 / 放弃 / 确认」），点「放弃」关闭，列表仍 6 行、无改写。Host 接口请求 `GET /plugins/dsh-fnos/authorized-directories` 在独立 Web 下返回 **200**（Performance 资源记录），证明列表数据与取消授权接口均可达。**为不删除用户真实授权，未点「确认」执行实际撤销**，该点击后的 Host 处理与内嵌/独立无关（同一 `POST .../delete` 路由），记为包级覆盖、真机未执行删除。
- 会话输入区「文件管理」面板（独立 Web）：头部按钮只有「关闭选择器」，**无 `dsh-fnos-path-panel-new`（新增授权）**；树列出 6 个已授权根。符合。
- 工作区目录弹框（独立 Web）→ 点路径栏左侧 fnOS 图标 → 弹出选择器 320×360，头部无「新增授权」，列出根目录；点击首个目录后浮层收起、官方弹框路径更新为 `/ vol2 1000 Files …`（面包屑）→ 点「取消」关闭，未提交工作区。符合。
- 飞牛桌面内嵌 iframe（应用中心打开的 10.1.8）：打开「飞牛设置 → 授权目录」仍显示卡片；图标按钮为 **`添加授权目录`、`刷新`** 两个；用户目录行有「打开 | 取消授权」，共享目录行有「打开」。内嵌环境能力未回退。符合。

## 包级与全仓检查（10.1.8 代码）

- `@tnnevol/dsh-fnos`：`typecheck` 通过；`test` **65 文件 / 1021 条通过**（新增 `runtime-env.spec.ts` 授权目录显示矩阵 1 条、`config-dialog.spec.ts` 独立 Web 渲染与入口隐藏 1 条）；`build` 通过；改动源文件 eslint 0 error（仅既有 React 风格 warning）；未改动其他包（semi-ui 20 条、gateway 252 条沿用 10.1.7 结果）。
- 全仓 `pnpm run check -- --all`：**27 任务全部成功，退出码 0**；SDD 校验 71 需求 / 71 计划 / 60 测试文档；i18n 9 语言 × 22 键、VitePress 构建通过（日志 `tmp/check-all-1018.log`）。

## 结论与遗留

- **通过（真机独立浏览器页面 + 内嵌 iframe）**：独立 Web 下授权目录列表、刷新、取消授权入口（含确认弹框）正常渲染；「添加授权」「打开」「新增授权」等不可操作入口已隐藏；内嵌 iframe 能力不变；本地 `dsh web` 缺省页由 `SHOWS_AUTHORIZED_DIRECTORIES` 单测矩阵覆盖（未起本地开发实例实测）。
- **未在真机点击「确认」执行取消授权**：避免删除用户真实授权目录，仅验证到确认弹框与接口可达（GET 200）；实际删除逻辑本次未改动。
- 验证过程只读；未修改用户配置（升级保留原有 `dsh-web.json` 与 `dsh-web.env`），临时文件服务已停止，新增的独立标签页已关闭。
