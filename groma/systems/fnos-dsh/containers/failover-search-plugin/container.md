---
type: C4 Container
title: Failover 搜索插件
status: stable
groma:
  id: failover-search-plugin
  parent: fnos-dsh
description: 接入 TinyFish/Tavily 搜索并按顺序故障转移到官方搜索
---

接入 TinyFish/Tavily 搜索并按顺序故障转移到官方搜索

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [Failover 搜索插件](container.md "failover-search-plugin") | [Search Providers](../../../../externals/search-providers.md "search-providers") | 调用搜索并按序转移 | HTTPS |
