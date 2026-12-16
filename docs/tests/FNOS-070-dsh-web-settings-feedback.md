---
id: FNOS-070
title: FNOS-070 测试用例
description: DSH Web 参数菜单反馈迭代的包级、静态与真实 fnOS NAS 测试用例。
requirement: /requirements/FNOS-070-dsh-web-settings-feedback
plan: /plans/PLAN-FNOS-070-dsh-web-settings-feedback
status: 待执行
lastVerified: 2026-12-16
verifiedAt: 2026-12-16
---

# FNOS-070 测试用例

> 关联需求：[FNOS-070 DSH Web 参数菜单反馈迭代](/requirements/FNOS-070-dsh-web-settings-feedback)
>
> 关联计划：[PLAN-FNOS-070 DSH Web 参数菜单反馈迭代](/plans/PLAN-FNOS-070-dsh-web-settings-feedback)

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-070-01 | 非回环上游、无 Origin 的同源 GET/POST 放行；外部 Origin、cross-site 拒绝；四个插件一致 | 为放行而放弃跨站拒绝 |
| FNOS-070-02 | publicUrl/TLS 解析与校验、参数拼装、保存生效与失败回滚、HTTPS 上游代理 | 证书配对错误、回滚不完整、自签健康检查失败 |
| FNOS-070-03 | 客户端上传与 NAS 授权目录读取证书、大小上限、未授权路径拒绝、私钥不回显 | 私钥泄露、越权读文件 |
| FNOS-070-04 | 升级保留已有合法 env 与菜单配置，只补缺失/非法键 | 覆盖用户已配置的端口/地址 |
| FNOS-070-05 | 多网段默认全量、旧 env/旧菜单配置缺网段自动补齐、显式保存的完整列表不被改写 | 永远补回用户刻意移除的地址 |
| FNOS-070-06 | 输入框显示 resolved 真实值；恢复默认回到探测值 | 仍为空输入 + placeholder |
| FNOS-070-07 | 文案精简；成功/失败 Toast；保存按钮 loading 且不再同时 disabled；禁用态样式 | 样式在亮暗主题不可读 |
| FNOS-070-08 | 不读取 wizard_port；运行页显示网关通道；契约不再有 gateway 端口 | 3080 残留 |
| FNOS-070-09 | 文档与回复交代官方回环限制、CLI 连接器现实，无法修复处询问用户 | 擅自绕过上游协议 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| 01–08 | 包级（Node / vitest） | 网关、插件、插件套件、semi-ui 单测 |
| 01–08 | 类型 / 构建 | `tsc --noEmit`、`tsdown`、`pnpm run check -- --all` |
| 01–08 | 真实 fnOS NAS | 升级到 10.1.3：应用内 Web 参数菜单、运行页、授权目录接口、TLS 证书保存与 HTTPS 上游 |
| 09 | 调研 | 上游源码与文档结论，用户确认 |

## 测试用例

### FNOS-070-01 插件请求信任统一

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-070-01 | 01 | 非回环对端、无 Origin、Host 为内网监听权威 | AC-01 | 请求桩 | remoteAddress=192.168.0.19，host=192.168.124.181:33771，无 Origin | true | P0 |
| TC-070-02 | 01 | cross-site 拒绝 | AC-02 | 请求桩 | `sec-fetch-site: cross-site` | false | P0 |
| TC-070-03 | 01 | 外部 Origin 拒绝 | AC-02 | 请求桩 | origin=https://evil.example | false | P0 |
| TC-070-04 | 01 | 同源 Origin 忽略 scheme 比较权威 | AC-01 | 请求桩 | host=127.0.0.1:33771，origin=http://127.0.0.1:33771 | true | P0 |
| TC-070-05 | 01 | 四个插件与 fnOS 插件全部委托共享判定 | AC-01 | 源码 | 检查各 trustedRequest/isTrustedFnosRequest | 一致委托 | P0 |
| TC-070-06 | 01 | 真机授权目录接口 200 | AC-01 | 真实 NAS、监听地址为内网 IP | iframe 同源 fetch 授权目录 | 200 返回目录 | P0 |

### FNOS-070-02 / 03 全量参数与 TLS

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-070-07 | 02 | buildDshWebArgs 全量参数 | AC-03 | 纯函数 | host/port/trusted×N/publicUrl/tls | 全部对应参数，TLS 成对 | P0 |
| TC-070-08 | 02 | publicUrl 校验 | AC-03 | 纯函数 | 非法（查询串、凭据、空白、非 http）与合法 | 非法报错，合法自动补 `/` | P0 |
| TC-070-09 | 02/03 | TLS PEM 配对校验 | AC-03 | 测试用自签证书与另一私钥 | 合法配对、不匹配、非 PEM、加密私钥 | 仅合法配对通过 | P0 |
| TC-070-10 | 02/03 | 保存 TLS 写入托管文件并重启 | AC-03 | 临时目录 + 假进程 | POST tlsEnabled+tlsCertPem+tlsKeyPem | 文件 0600、配置 tls:true、参数带 --tls-cert/--tls-key | P0 |
| TC-070-11 | 02 | 新参数启动失败回滚旧配置与旧证书 | AC-04 | 假进程 reconfigure 失败 | 保存非法但可写配置/证书 | 恢复原配置与原证书文件/删除，抛 422 带快照 | P0 |
| TC-070-12 | 02 | 关闭 TLS 删除托管文件 | AC-03 | 已启用 TLS | POST tlsEnabled:false | 配置无 tls，文件移除，回退 http 参数 | P1 |
| TC-070-13 | 02 | HTTPS 上游代理与会话换取 | AC-03 | 自签 HTTPS 上游 | 请求经网关转发、换取 Cookie | 请求到达上游，会话成功 | P0 |
| TC-070-14 | 02 | https 健康检查接受自签证书 | AC-03 | 自签 HTTPS 服务 | WebProcessController 启动 | running | P0 |
| TC-070-15 | 03 | NAS 授权目录读取证书文件 | AC-03 | 授权根内文件 | POST read-file | 200 返回内容 | P0 |
| TC-070-16 | 03 | 未授权路径/超限文件/非文件拒绝 | AC-03 | 授权根外文件、超大文件 | POST read-file | 403/413/400 | P0 |
| TC-070-17 | 03 | 前端：TLS 选择器与来源选择、选择文件 | AC-03 | 组件测试 | 切换 TLS、客户端上传、NAS 选择 | 状态与提交字段正确 | P0 |
| TC-070-18 | 02 | 真机保存 publicUrl 与 TLS 生效 | AC-03 | 真实 NAS | 上传自签证书启用 HTTPS | DSH Web 以 HTTPS 上游运行，网关访问正常，停止/回退正常 | P0 |

### FNOS-070-04 / 05 / 06 配置保留、多网段与真实回填

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-070-19 | 04 | 升级保留合法 host/port/trusted | AC-05 | 已有带代际标记 env | 本次探测不同 IP/端口，prepareDshWebEnv 无 force | 原值保留 | P0 |
| TC-070-20 | 04 | 缺失/非法键用探测补齐 | AC-05 | env 端口非法/缺 trusted | prepareDshWebEnv | 补齐合法探测值 | P0 |
| TC-070-21 | 05 | 默认环境变量 trusted 覆盖全部探测 IP | AC-06 | 多网卡探测 | detectWebRuntime / resolve | trusted 含全部内网 IP | P0 |
| TC-070-22 | 05 | 旧 env trusted 缺网段自动补齐 | AC-06 | 旧 env + 新 env 多 IP | resolve | 生效 trusted 合并全部 IP | P0 |
| TC-070-23 | 05 | 旧菜单配置缺网段自动补齐 | AC-06 | config.trustedHosts 无 explicit | resolve | 生效值补入探测网段 | P0 |
| TC-070-24 | 05 | 新界面保存后按用户完整列表为准 | AC-06 | config.trustedHostsExplicit=true | resolve | 不再补回被移除的地址 | P0 |
| TC-070-25 | 06 | 页面直接显示真实值非 placeholder | AC-07 | 组件测试 | 加载快照（resolved 与 config 不同） | 输入框 value=resolved 真实值 | P0 |
| TC-070-26 | 06 | 恢复默认提交空字段并回显默认真实值 | AC-07 | 组件测试 | 点恢复默认并确认 | POST 空值，回显 resolved 默认值 | P0 |

### FNOS-070-07 / 08 / 09 界面反馈、通道显示与结论

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-070-27 | 07 | 保存成功/失败用 Toast，无内联状态文案 | AC-08 | 组件测试 | 保存成功、失败、403 | notifySuccess/notifyFailure 被调用，无 saved/restored 内联文案 | P0 |
| TC-070-28 | 07 | 保存中只 loading 不 disabled | AC-08 | 组件测试 | busy 时查按钮属性 | loading=true、disabled=false | P0 |
| TC-070-29 | 07 | 禁用态主题样式覆盖各按钮变体 | AC-08 | 共享主题源码 | 检查语义变量与 opacity 1 | 亮暗可读、无硬编码色 | P1 |
| TC-070-30 | 07 | 九语言文案精简且键集合一致 | AC-08 | locale 文件 | 检查键与长度 | 键一致、说明精简 | P1 |
| TC-070-31 | 08 | resolveRuntimePorts 不再读取 wizard_port | AC-09 | 纯函数 | 传入 wizard_port=3080 | 无 gateway 字段 | P0 |
| TC-070-32 | 08 | 运行页显示网关通道 | AC-09 | 组件测试 | 渲染运行卡片 | 无 3080，显示网关通道 | P0 |
| TC-070-33 | 09 | 登录回调与 CLI 连接器结论已交代 | AC-10 | 调研 | 回复/文档核对 | 说明来源、限制与选项并询问用户 | P1 |
| TC-070-34 | 01–08 | 全仓 `check -- --all` 与真机升级 10.1.2 → 10.1.3 | AC-11 | 本地 + 真实 NAS | 执行检查、上传 FPK、应用中心升级并走查 | 全部通过，记录证据 | P0 |
