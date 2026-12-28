# @tnnevol/dsh-fnos

补齐 DSH 在 fnOS 应用里的系统集成，把主题、授权目录、文件打开和应用交互接上。

## 安装

插件随 `fn-deepseek-harness` 自动安装。其他 DSH 环境手动安装，要求 DSH `0.3.0-rc.5` ：

```sh
dsh plugin --profile web add @tnnevol/dsh-fnos@11.0.10
```

装完重启 Web profile 即可。fnOS 专属网关能力只在 fnOS 应用网关注入 `/app/` 前缀 `<base>` 的页面启用：网关内按 SDK 初始化完成后的标志分为 NAS iframe、NAS App 与 NAS Web 独立页；直连 DSH Web 端口或本地 `dsh web` 等非网关环境只保留 DSH 原生界面，不注册 fnOS 网关入口、不调用 fnOS SDK。飞牛设置快捷键（Web 默认 `Ctrl/Cmd + ,`）是例外：所有 DSH Web 环境都会拦截并打开飞牛设置，Linux Web 以只读固定组合提供。

## 功能

- 主题跟随 fnOS：DSH 设成跟随系统时，读取并监听 fnOS 当前主题
- 授权目录管理：在设置里查看和取消 NAS 目录访问权限（所有环境展示数据与刷新按钮，添加/取消授权等写操作仅网关环境显示；独立 Web 用 `openURL` 在新标签页打开系统授权页）
- Web 参数：所有环境展示 DSH Web 当前监听地址、端口、可信地址与 TLS 状态；网关环境可保存并重启，非网关环境可保存本地配置，独立 `dsh web` 会按新参数重启
- 刷新与重启：侧栏「飞牛 OS」菜单在所有 DSH Web 环境提供页面刷新与 DSH Web 重启；自定义会话「更多操作」菜单全 Web 显示，「在应用中打开」仅在 fnOS 宿主桥可用时显示
- 会话日志导出：所有 DSH Web 环境的「更多操作 → 下载 Session 日志」子菜单始终显示「导出到 NAS」；请求按页面网关 `<base>` 解析应用前缀，真正写入仍需当前 fnOS 宿主与目录授权，非 fnOS 宿主或无权限时给出真实失败提示
- 会话改动文件卡片：每轮改动摘要保存到 DSH profile，DSH Web 重启或 Session 释放后重新打开历史会话仍可显示；未记录轮次返回空摘要而不是 `changes.summary` 404
- 在应用中打开：把文件、链接丢进对应的 fnOS 应用
- 把 DSH 页面标题同步到 fnOS 应用窗口
- 应用升级不再清理用户自行安装的 `@tnnevol/*` 插件

更完整的说明见线上文档：<https://fndsh-doc.tnnevol.cn/plugins/dsh-fnos>

## 赞助

如果这个项目帮到了你，欢迎通过爱发电支持开发（扫码或点击图片进入主页）：

<p align="center">
  <a href="https://ifdian.net/a/tnnevol">
    <img src="https://raw.githubusercontent.com/FNOSP/fnos-dsh/sponsors/afdian-qr.png" alt="爱发电赞助二维码" width="240" height="240">
  </a>
</p>
