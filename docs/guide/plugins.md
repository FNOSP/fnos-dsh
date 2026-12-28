# 插件使用

插件用于扩展 DeepSeek Harness 的能力。按需安装，未安装的插件不会影响基本使用。

## 在 fnOS 应用中安装

`fn-deepseek-harness` 安装或升级时会自动准备内置插件（如 [fnOS 系统集成](/plugins/dsh-fnos)）。其它插件可在 DSH 的「插件」页中浏览、安装、启用或卸载。

## 在其他 DSH 环境中安装

在插件「发现」页添加[插件市场索引](/plugins/market)后选择版本安装；也可以按插件页面给出的命令安装，例如：

```sh
dsh plugin --profile web add @tnnevol/dsh-codex-auth@11.0.10
```

安装完成后按提示重启 DSH Web profile。

## 可用插件

见[插件总览](/plugins/)。

## 停用与卸载

在 DSH 的「插件」页停用或卸载插件即可；禁用或卸载后该插件提供的功能自动失效，网页搜索等能力恢复为官方来源。
