---
type: C4 Container
title: fnOS 统一网关
status: stable
groma:
  id: fnos-gateway
  parent: fnos-dsh
description: 以 Unix Socket 与 fnOS 统一网关对接，把请求代理到本机 DSH Web，并处理鉴权、TLS 与安装回调
---

以 Unix Socket 与 fnOS 统一网关对接，把请求代理到本机 DSH Web，并处理鉴权、TLS 与安装回调

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [fnOS 统一网关](container.md "fnos-gateway") | [fnOS Platform](../../../../externals/fnos-platform.md "fnos-platform") | 经 Unix Socket 接入统一网关 | Unix Socket |
| [fnOS 统一网关](container.md "fnos-gateway") | [DeepSeek API](../../../../externals/deepseek-api.md "deepseek-api") | 转发模型请求 | HTTP/HTTPS |
| [fnOS 统一网关](container.md "fnos-gateway") | [npm Registry](../../../../externals/npm-registry.md "npm-registry") | 拉取插件依赖 | HTTPS |
