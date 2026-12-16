---
id: FNOS-069
title: FNOS-069 DSH Web 运行参数统一管理测试用例
description: 验证飞牛设置「Web 参数」菜单、配置优先级与来源、安装/升级探测内网 IP 与随机端口写入环境变量、向导字段移除、网关保存即重启与失败回退，以及真实 NAS 验收。
requirement: /requirements/FNOS-069-dsh-web-runtime-settings
plan: /plans/PLAN-FNOS-069-dsh-web-runtime-settings
status: 通过
owner: tnnevol
targetVersion: 10.1.0
lastVerified: 2026-12-16
verifiedAt: 2026-12-16
---

# FNOS-069 DSH Web 运行参数统一管理测试用例

> 关联需求：[FNOS-069 DSH Web 运行参数统一管理](/requirements/FNOS-069-dsh-web-runtime-settings)；关联计划：[PLAN-FNOS-069](/plans/PLAN-FNOS-069-dsh-web-runtime-settings)。

## 测试范围与需求分析

被测对象：`@tnnevol/fnos-gateway` 的配置解析/探测/控制逻辑、`fn-deepseek-harness` 的向导与生命周期脚本、`@tnnevol/dsh-fnos` 插件的「Web 参数」菜单。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-069-01 | 飞牛设置新增 Web 参数分组，三字段、来源、保存/恢复默认/错误提示 | 分组未登记或保存不生效 |
| FNOS-069-02 | 菜单 > 全局环境变量 > 内置默认，逐字段解析与来源标记 | 无效配置未回退、环境变量优先级错误 |
| FNOS-069-03 | 三份向导移除监听端口/可信地址字段，i18n 九语言清理 | 残留旧字段导致旧逻辑仍生效 |
| FNOS-069-04 | 安装/升级探测内网 IP（逗号分隔）写 `dsh-web.env`，默认取一个作为 host 与可信地址 | 回环/链路本地/虚拟网卡误选；升级覆盖已有值 |
| FNOS-069-05 | 安装探测随机可用端口写 `DSH_UPSTREAM_PORT`，网关默认按该端口启动 | 仍固定 3080；端口探测失败未中止安装 |
| FNOS-069-06 | 保存写 `dsh-web.json` 并重启 DSH Web；失败回退旧配置与旧进程 | 回退不完整、运行中请求打旧上游 |
| FNOS-069-07 | 升级保留配置、运行数据与文档回填 | 升级重置用户设置 |

## 测试环境

| 功能 | 目标环境 | 执行方式 |
| --- | --- | --- |
| FNOS-069-01/02/06 | 包级（Node / vitest） | `packages/fnos-gateway`、`plugins/dsh-fnos-plugin` 单测 |
| FNOS-069-03/04/05 | 包级 + 脚本文本断言 | `tooling/fnos-dsh-cli` 基线测试、安装助手在本机临时目录执行 |
| FNOS-069 全部 | 真实 fnOS NAS | Chrome 应用中心安装 FPK 后逐项验证（待执行） |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 关联验收 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-069-01 | FNOS-069-02 | 无配置时回退内置默认 | AC-02 | 无 | `resolveDshWebConfig({})` | host=127.0.0.1、port=3080、trusted 为空，来源均为 default | P0 |
| TC-069-02 | FNOS-069-02 | 菜单缺省时使用环境变量 | AC-02/04 | envFile 四个键 | 解析 | host/trusted 取 `DSH_WEB_HOST`，port 取 `DSH_UPSTREAM_PORT`，来源 env | P0 |
| TC-069-03 | FNOS-069-02 | 没有 `DSH_WEB_HOST` 时取 `DSH_INTRANET_IPS` 第一个内网 IP | AC-04 | env 只有 IP 列表与端口 | 解析 | host 与 trusted 回退第一个内网 IP | P0 |
| TC-069-04 | FNOS-069-02 | 菜单字段逐项优先于环境变量 | AC-02 | 菜单设置 host/port | 解析 | host/port 来源 config，未设置的 trusted 来源 env | P0 |
| TC-069-05 | FNOS-069-02 | 非法环境变量被忽略并告警 | AC-02 | `0.0.0.0`/越界端口/带协议头可信地址 | 解析 | 回退默认且 warnings 列出非法项 | P0 |
| TC-069-06 | FNOS-069-02 | 本机不存在的网卡地址被忽略或拒绝 | AC-02 | availableHosts 集合 | 解析与保存校验 | 解析回退 env；保存返回 400 host-not-local | P0 |
| TC-069-07 | FNOS-069-02 | `dsh-web.json` 损坏时回退 env 且不删文件 | AC-02 | 写入非法 JSON | `resolveDshWebConfigFromFiles` | 回退 env，warnings 含「不是合法 JSON」，原文件保留 | P1 |
| TC-069-08 | FNOS-069-02 | 写入权限 0600 与原子替换 | AC-02 | 临时目录 | 写两份文件并读回 | 内容一致，mode 0600，无残留临时文件 | P1 |
| TC-069-09 | FNOS-069-05 | 内网地址探测过滤回环/链路本地/虚拟网卡 | AC-04 | 假网卡表 | `selectIntranetAddresses` | 物理网卡私网 IPv4 优先，IPv6 带 zone/链路本地被过滤，去重 | P0 |
| TC-069-10 | FNOS-069-05 | 随机端口确实可用 | AC-05 | 无 | `detectFreePort()` | 返回 1024–65535 整数，可绑定 | P0 |
| TC-069-11 | FNOS-069-04 | 每次安装/升级按本次探测重写四个默认键并写代际标记 | AC-04 | 临时 dsh-web.env | `prepareDshWebEnv(force)` 两次不同探测结果 + 清理旧版 env | 每次写入本次内网 IP/随机端口/可信地址与 `DSH_WEB_DEFAULTS_REVISION=1`；旧版 3080 与旧可信地址被替换 | P0 |
| TC-069-12 | FNOS-069-04 | 旧向导端口/可信地址不进入默认值 | AC-04 | legacyPort/legacyTrustedHosts | `prepareDshWebEnv(force)` | 默认仍为探测结果，`migratedLegacy=false`，告警说明已忽略旧向导值 | P1 |
| TC-069-12b | FNOS-069-04 | 非强制模式只补缺失或非法键 | AC-04 | 已有 env 带非法端口 | `prepareDshWebEnv` 不带 force | 非法端口被新探测替换，合法 host/trusted 保留 | P1 |
| TC-069-13 | FNOS-069-03 | 三份向导字段只剩 npm 镜像源 | AC-03 | 仓库向导 JSON | 解析字段 | install/config/upgrade 字段均为 `['wizard_npm_registry']`，无 `wizard_host/port/trusted_hosts` | P0 |
| TC-069-14 | FNOS-069-03 | 安装助手 prepare-dsh-web-env/env-file-value 可执行 | AC-04 | 构建后的 helper | 在临时目录执行 | 输出 JSON 含四键，可读回单键；非法/缺参数按预期失败 | P0 |
| TC-069-15 | FNOS-069-03 | 启动脚本加载 env 文件并把配置路径交给网关 | AC-05 | 仓库 `cmd/main` | 文本断言 | 含 `load_dsh_web_environment`、`GATEWAY_DSH_WEB_CONFIG`、`GATEWAY_DSH_WEB_ENV`，无 wizard 变量 | P0 |
| TC-069-16 | FNOS-069-06 | 保存合法输入写盘、重构 Web 进程并切上游 | AC-06 | 假 WebProcessController | `control.apply(...)` | dsh-web.json 写入，reconfigure 收到新 args/healthUrl，getUpstream 更新，新来源为 config | P0 |
| TC-069-17 | FNOS-069-06 | 清空字段恢复环境变量默认 | AC-07 | 先保存菜单值 | 提交空字符串 | 文件为 `{version:1}`，解析回退 env，重启使用旧参数 | P0 |
| TC-069-18 | FNOS-069-06 | 非法输入 400 且不写盘不重启 | AC-06 | 无 | 提交 `0.0.0.0`/越界端口/带协议头可信地址 | 抛 400，fields 带字段，未调用 reconfigure | P0 |
| TC-069-19 | FNOS-069-06 | 新参数启动失败恢复旧配置与旧进程 | AC-06 | 假进程对新参数返回 error | 提交新 host/port | 抛 422，dsh-web.json 逐字恢复，上游与参数回旧值，快照为旧值 | P0 |
| TC-069-20 | FNOS-069-06 | 真实子进程 reconfigure 切换端口与失败回滚 | AC-06 | 假 DSH Node 脚本 | `WebProcessController.reconfigure` | 新端口健康、旧端口释放，并发调用合并；启动失败回到旧端口 | P0 |
| TC-069-21 | FNOS-069-06 | 控制路由权限：GET 可读，POST 需管理员标记 | AC-01/06 | socket 请求 | 无头/假管理员/真管理员 | 无头与假管理员 403；非法 400；成功 200 且 restarted=true | P0 |
| TC-069-22 | FNOS-069-06 | 动态上游：切换后请求打到新上游 | AC-06 | 两个假上游 | 修改 getUpstream 后再次请求 | 第一次到 A，第二次到 B，各一次 | P0 |
| TC-069-23 | FNOS-069-01 | 飞牛设置左侧菜单新增 Web 参数并渲染卡片 | AC-01 | 静态源码 | `config-dialog`/`web-runtime-card` 断言 | 分组顺序 directories→plugins→web→runtime→logs，卡片含三字段/来源/按钮/错误提示 | P0 |
| TC-069-24 | FNOS-069-01 | 客户端 GET/POST 与服务端错误解析 | AC-01/06 | stub fetch | `fetchDshWebConfig`/`saveDshWebConfig` | 走 `/__fnos-gateway/control/web/config`，POST 带 `x-requested-with: fetch`，422/400 抛出带字段与快照的错误 | P0 |
| TC-069-25 | FNOS-069-07 | 九语言文案齐全且样式无硬编码颜色 | AC-01/08 | 静态源码 | locale/SCSS 断言 | 26 个新键在 9 语言存在，`dsh-fnos-webconfig` 只用 `--dsw-*` token | P1 |
| TC-069-26 | FNOS-069-07 | 全仓 typecheck / test / check --all | AC-08 | 实现完成 | 根目录命令 | 全部通过 | P1 |
| TC-069-27 | FNOS-069-03/05 | 真实 NAS：升级向导只有 npm 源，安装后 dsh-web.env 生成，DSH Web 以探测 IP/随机端口启动 | AC-03/04/05 | Chrome 应用中心升级 10.1.1 FPK | 观察向导、网关配置接口、直连端口与运行页进程 | 向导只有 npm 源与说明文案；`DSH_INTRANET_IPS` 等多网段列表存在；DSH Web 监听 `192.168.124.181:35989`，旧 3080/回环端口无监听 | P0 |
| TC-069-28 | FNOS-069-01/02/06 | 真实 NAS：菜单显示默认值与来源，修改 host/port/trusted 保存后立即生效；非法值被拒；恢复默认；升级保留配置 | AC-01/02/06/07 | 安装后运行中 | 页面操作，网关配置接口与直连检查 | 菜单含「Web 参数」；默认来源为环境变量默认值；非法输入 400 就地报错；保存 `192.168.0.19:38901` 后生效、旧地址无监听；端口 1 启动失败 422 并回退旧配置与旧进程；恢复默认回 `192.168.124.181:35989`；升级 10.1.2 后菜单配置保留、默认值刷新为本次探测的 `192.168.124.181:33771` | P0 |

## 执行结果

| 用例 | 结果 | 证据 |
| --- | --- | --- |
| TC-069-01 ~ TC-069-12b | 通过 | `pnpm --filter @tnnevol/fnos-gateway exec vitest run tests/dsh-web-config.spec.ts`：25 条通过 |
| TC-069-13、TC-069-15 | 通过 | `pnpm --filter @tnnevol/fnos-dsh-cli test`（168 条）与 `trusted-hosts.spec.ts`、`fnos-007-baseline.spec.ts` |
| TC-069-14 | 通过 | 构建后的 `app/scripts/install-callback-helper.mjs prepare-dsh-web-env` 在本机临时目录输出四键（`DSH_INTRANET_IPS=192.168.124.177,192.168.0.15,172.16.2.199,fd0a:...`、host、port、trusted），文件 mode 0600；`env-file-value` 正确读回单键；`--legacy-port/--legacy-trusted-hosts` 迁移有单测覆盖 |
| TC-069-16 ~ TC-069-22 | 通过 | `tests/dsh-web-control.spec.ts` 11 条、`tests/web-process-reconfigure.spec.ts` 2 条通过；网关全量 32 文件 221 条通过 |
| TC-069-23 ~ TC-069-25 | 通过 | 插件 `tests/client/web-runtime-card.spec.ts` 10 条与全量 63 文件 984 条通过 |
| TC-069-26 | 通过 | `pnpm run check -- --all`：27 个任务成功（全仓 typecheck、单测、lint/格式、SDD 与 i18n 检查、文档站构建）；网关 `build:app` 与插件 `build` 成功；最终文档回填后再次通过 |
| TC-069-27、TC-069-28 | 通过 | 真实 fnOS NAS（x86，`http://192.168.0.19:5666/`）经应用中心从 10.0.1 逐级升级 10.1.0 → 10.1.1 → 10.1.2；证据见 [FNOS-069 NAS 验收记录](/validation/FNOS-069-nas-release-10.1.2-2026-12-16) |

## 问题记录

| 编号 | 现象 | 处理 |
| --- | --- | --- |
| BUG-069-01 | 内联共享模块被拆成 `app/dsh-web-files-*.mjs` 哈希 chunk，未在 `.gitignore` 里，且不被既有 `gateway-proxy.mjs` 静态产物列表覆盖 | 在 `.gitignore` 增加 `apps/fn-deepseek-harness/app/dsh-web-files-*.mjs`；FPK 打包复制整个 `app/` 目录，chunk 随包带入；文档与验证记录该生成物 |
| BUG-069-02 | 初版 `selectIntranetAddresses` 把虚拟网卡地址与物理网卡一起按私网排序，虚拟网卡优先级过高 | 改为先物理网卡（私网优先）再虚拟网卡兜底，并补充单测 |
| BUG-069-03 | 初版探测把 VPN/TUN 分配的公网风格地址（如 `0.0.1.1`）当作内网 IP 选为默认监听地址 | 探测只收 RFC1918/CGNAT IPv4 与 IPv6 ULA（`fc00::/7`），公网地址、链路本地、回环全部过滤；补充 ULA 与过滤单测 |
| BUG-069-04 | 网关请求头改写与日志上报地址写成 `${host}:${port}`，IPv6 监听地址会生成不带方括号的非法 Host/URL | `applyLoopbackHeaders` 与日志 URL 对 IPv6 自动加方括号；由既有 request-headers/proxy-request-log 用例与网关类型检查覆盖 |
| BUG-069-05 | 真机升级首版：旧向导迁入的 `3080` 与旧可信地址进入 `dsh-web.env`，默认值未按本次探测的内网 IP 与随机端口生成 | `install_callback` 以 `prepare-dsh-web-env --force` 按本次探测重写默认值，并写 `DSH_WEB_DEFAULTS_REVISION=1` 代际标记；旧向导字段只告警不迁入；菜单配置不受影响；已补充单测并将再次真机升级验证 |

## 最终结论

本地实现与真实 NAS 验收均已完成：网关 221 条、插件 984 条、CLI 168 条测试通过，`pnpm run check -- --all` 27 个任务成功；真实 fnOS NAS 从 10.0.1 逐级升级到 10.1.2，验证了向导字段移除、探测内网 IP 与随机端口、菜单校验/保存生效/失败回退/恢复默认以及升级保留菜单配置，FNOS-069 AC-01～AC-08 全部通过。
