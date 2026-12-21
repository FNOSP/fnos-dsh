# @tnnevol/dsh-fnos

补齐 DSH 在 fnOS 应用里的系统集成，把主题、授权目录、文件打开和应用交互接上。

## 安装

插件随 `fn-deepseek-harness` 自动安装。其他 DSH 环境手动安装，要求 DSH `0.3.0-rc.2` ：

```sh
dsh plugin --profile web add @tnnevol/dsh-fnos@10.1.10
```

装完重启 Web profile 即可。fnOS 专属网关能力只在 fnOS 应用网关注入 `/app/` 前缀 `<base>` 的页面启用：网关内按 SDK 初始化完成后的标志分为 NAS iframe、NAS App 与 NAS Web 独立页；直连 DSH Web 端口或本地 `dsh web` 等非网关环境只保留 DSH 原生界面，不注册 fnOS 网关入口、不调用 fnOS SDK。飞牛设置快捷键（Web 默认 `Ctrl/Cmd + ,`）是例外：所有 DSH Web 环境都会拦截并打开飞牛设置，Linux Web 以只读固定组合提供。

## 功能

- 主题跟随 fnOS：DSH 设成跟随系统时，读取并监听 fnOS 当前主题
- 授权目录管理：在设置里查看和取消 NAS 目录访问权限
- 在应用中打开：把文件、链接丢进对应的 fnOS 应用
- 把 DSH 页面标题同步到 fnOS 应用窗口

更完整的说明见线上文档：<https://fndsh-doc.tnnevol.cn/plugins/dsh-fnos>
