# @tnnevol/dsh-zcode

DSH 的 ZCode 账号登录、模型目录与套餐用量插件。登录后注册唯一的 `ZCode` 供应商，模型清单按账号权益动态下发。

## 安装

插件发布在 npm，要求 DSH `0.3.0-rc.5`。安装命令：

```sh
dsh plugin --profile web add @tnnevol/dsh-zcode@11.0.10
```

装完重启 Web profile。插件详情页在「插件 → ZCode」，账号登录、模型目录、额度与设置均在该页。

## 功能

- 支持 ZCode Start Plan 账号的 BigModel（国内）与 Z.ai（海外）授权登录，无需安装 ZCode 客户端或配置 API Key
- 登录后注册 `ZCode` 供应商，模型目录按账号权益动态下发，并展示上下文窗口、最大输出、图片输入与思考等级
- 额度按模型与周期展示在详情页和输入区用量胶囊
- 插件直接收发 Anthropic Messages 请求，工具调用继续交给 DSH 的审批与执行流程
- 支持通过 `DSH_ZCODE_CALLBACK_URL` 自定义反向代理环境下的登录回调地址

更完整的说明见线上文档：<https://fndsh-doc.tnnevol.cn/plugins/dsh-zcode>

## 赞助

如果这个项目帮到了你，欢迎通过爱发电支持开发（扫码或点击图片进入主页）：

<p align="center">
  <a href="https://ifdian.net/a/tnnevol">
    <img src="https://raw.githubusercontent.com/FNOSP/fnos-dsh/sponsors/afdian-qr.png" alt="爱发电赞助二维码" width="240" height="240">
  </a>
</p>
