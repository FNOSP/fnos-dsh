---
type: C4 Container
title: Midscene 桥接插件
status: stable
groma:
  id: midscene-plugin
  parent: fnos-dsh
description: 托管本地 OpenAI 兼容桥接服务，把 Midscene 浏览器自动化接到 DSH 模型层
---

托管本地 OpenAI 兼容桥接服务，把 Midscene 浏览器自动化接到 DSH 模型层

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [Midscene 桥接插件](container.md "midscene-plugin") | [DeepSeek API](../../../../externals/deepseek-api.md "deepseek-api") | 经宿主模型层转发 | OpenAI 兼容 |
