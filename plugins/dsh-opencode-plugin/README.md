# @tnnevol/dsh-opencode

DSH 的 OpenCode Console 账号登录、模型目录与套餐用量插件。登录后只注册一个 `OpenCode Console` 供应商，Go 套餐和按量模型都用它。

## 安装

插件发布在 npm，要求 DSH `0.4.0-rc.1`。安装命令如下。

```sh
dsh plugin --profile web add @tnnevol/dsh-opencode@11.0.10
```

装完重启 DSH Web profile。插件详情页在「插件 → OpenCode」，账号、套餐额度、模型目录和设置都在这一页。

## 功能

**账号**

- 浏览器设备码登录，也可用 Console 服务账号的 API Key 登录。
- 登录后显示邮箱、组织、登录方式、过期时间、当前套餐和判定依据；已登录时只保留「退出登录」，避免误触切换账号。
- 退出登录会删除本机凭据，`OpenCode Console` 供应商随之从模型选择器消失。

**模型**

- 模型名带 `· go`（Go 套餐）或 `· console`（Console 按量）后缀，内部 id 用 `go:` / `console:` 前缀区分，发请求前前缀会被剥掉。
- 按账号套餐整侧过滤，Go 账号只看到 `· go`，只有按量余额的账号只看到 `· console`；套餐判不出来时按 Go 口径处理。
- Go 侧模型集合与官方 `console/go#limits` 一致，顺序取该表倒序，按预计 5 小时请求数排列；`∞` 的模型排最前。
- 按量侧按「免费优先（新的在前）→ 付费按单价升序」排列。
- 启用或停用不影响排序，关掉某个模型不会把它挪到列表末尾。

**模型目录**

- 搜索按名称、id、家族、描述和协议族匹配。
- 工具栏的「全部 / 启用 / 禁用」按模型状态筛选，默认「全部」，筛选不改动排序。
- 工具栏左侧是刷新按钮，刷新成功后弹出「模型目录已刷新」提示；右侧的开关可以一次显示或隐藏全部可切换模型。
- 每行有逐模型显隐开关、能力图标和悬浮气泡。气泡里的思考等级、图片输入、免费标记都来自上游清单。
- 行内显示上下文、最大输出和 Go 侧的预计请求数。
- 停用或仅官方客户端可用的模型带标签，开关不可操作。

**设置**

- 用量胶囊可选 `auto`（选中 OpenCode 模型时显示）、`always`、`off`。
- 推理端点可选 `auto`、`go`、`console`。`auto` 跟随账号套餐，也可以固定只走一侧。
- 自动刷新间隔支持 0–240 分钟，0 表示关闭。

**用量**

- 详情页额度卡片显示 5 小时、每周、每月三个窗口的已用百分比和重置倒计时。
- 对话输入区右侧的用量胶囊固定展示最短的窗口（5 小时 → 每周 → 每月），只对 Go 套餐有数据。

## 已知限制

- `· console` 模型按 token 计费，需要 Console 余额；余额不足时上游返回 402。
- Console 按量侧的免费模型（`big-pickle`、`*-free` 等）只允许官方 OpenCode 客户端调用，DSH 里调用会返回 403 `FreeTierError`。插件把它们按「已停用 + 仅 OpenCode 客户端可用」展示，不放进模型选择器。
- Go 套餐额度只对 `· go` 模型有意义，`· console` 模型不显示套餐额度。
- 路由 id 是 `dsh-opencode`，不会覆盖你手工配置的 `opencode` / `opencode-go` 路由；手工配置同名 `dsh-opencode` 时才会冲突。
- 部分模型受地区限制，如 `muse-spark-1.2-contributor`、`muse-spark-1.3-contributor`、`beam-contributor`，上游返回 403 `RegionError`。
- `beam-contributor` 限制单次请求最多 128 个工具，插件不对工具做裁剪，超限时上游返回 400；目录卡会列出有工具上限的模型。
- Gemini 模型要求 Console 工作空间在 Privacy 设置里允许「会用于训练的付费端点」，否则上游返回 400。
- 图片生成、视频生成模型不参与对话，不会出现在可对话模型列表里。

## 图标

插件图标取自 OpenCode 官方站点 `https://opencode.ai/web-app-manifest-512x512.png`，只用于标识本插件接入的 OpenCode 服务。

更完整的说明见线上文档 <https://fndsh-doc.tnnevol.cn/plugins/dsh-opencode>。

## 赞助

如果这个项目帮到了你，欢迎通过爱发电支持开发（扫码或点击图片进入主页）：

<p align="center">
  <a href="https://ifdian.net/a/tnnevol">
    <img src="https://raw.githubusercontent.com/FNOSP/fnos-dsh/sponsors/afdian-qr.png" alt="爱发电赞助二维码" width="240" height="240">
  </a>
</p>
