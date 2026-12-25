---
type: C4 System
title: fnOS DeepSeek Harness
status: stable
groma:
  id: fnos-dsh
description: 把 DeepSeek Harness 打包为飞牛 fnOS 原生应用，并维护可装进任意 DSH 客户端的插件、网关与构建工具
---

该系统让 DeepSeek Harness（DSH）在飞牛 fnOS 上以原生应用形态安装与运行：安装时准备 Node/DSH/pnpm 运行时，运行时通过 fnOS 统一网关（Unix Socket）把请求代理到仅监听本机的 DSH Web；fnOS 系统集成插件补齐主题、授权目录、NAS 文件访问与会话日志导出。另有一组 DSH 插件把第三方模型账号（Codex/OpenCode/ZCode）、搜索故障转移与浏览器自动化桥接接入 DSH。构建发布 CLI 统一完成检查、FPK 打包、版本与 npm 发布。
