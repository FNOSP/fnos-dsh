<AppIcon name="fn-deepseek-harness" alt="DeepSeek Harness 图标" />

# DeepSeek Harness 应用

在飞牛 fnOS 上以应用形式运行 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，通过 NAS Web 的统一网关打开 dsh Web UI，不需要对外开放端口。

## 应用介绍

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（简称 DSH）是 DeepSeek AI 开源的插件化智能代理工具，提供可扩展的会话、工具调用与插件体系。它本身是通用工具，不感知 fnOS。

本应用把 DSH 打包为 fnOS 应用，并补齐它在 NAS 环境中的使用体验：

- **统一网关访问**：通过 fnOS 应用入口以 iframe 打开 dsh Web UI，Web 服务只监听本机回环地址，不单独暴露端口。
- **开箱可用**：安装时自动准备 Node.js 运行时、DSH CLI、pnpm 及所需插件；版本已满足时直接复用，无需手工配置环境。
- **fnOS 系统集成**：适配 fnOS 主题切换，接入 NAS 目录授权与文件访问，支持会话日志导出和文件应用打开。
- **数据留在 NAS**：会话、配置与工作区保存在应用数据目录；升级保留用户数据，卸载可自行选择是否清空。

| 项目 | 值 |
| --- | --- |
| 应用版本 | `11.2.4` |
| 运行依赖 | `nodejs_v24` |
| DSH 基线 | `0.4.0-rc.2` |
| 入口形态 | iframe / `/app/fn-deepseek-harness` |
| 分发 | [GitHub Releases](https://github.com/FNOSP/fnos-dsh/releases) |

## 安装

从 [GitHub Releases](https://github.com/FNOSP/fnos-dsh/releases) 下载 `.fpk` 文件，在 fnOS 应用中心选择手动安装，按向导完成配置即可。

一次发布会提供两份安装包，按设备的架构选那一份：

| 文件 | 适用设备 | 状态 |
| --- | --- | --- |
| `fn-deepseek-harness-x86-v<版本>-dsh-<基线>.fpk` | Intel / AMD 机型 | 已在真实设备验证 |
| `fn-deepseek-harness-arm-v<版本>-dsh-<基线>.fpk` | ARM64 机型 | **未经发布方真机验证**，由使用者自测 |

两份包内容相同，只差包内清单的平台声明——那是应用中心判定「这台机器能不能装」的依据，拿错平台的包会被拒绝安装。ARM 包之所以单列而不写成「全平台」，是因为发布方没有 ARM 设备：装机前请确认自己的机型并自行验证。

安装向导只询问可选的 npm 镜像源；DSH Web 的监听地址、监听端口、可信访问地址、对外访问地址与 TLS 在安装时自动探测默认（取一个物理网卡内网 IP 与随机可用端口，默认可信地址覆盖全部物理网卡内网网段、不含 Docker/容器虚拟网卡地址、不启用 TLS），不再由向导手填。

## 运行设置

DSH Web 的启动参数统一在 **飞牛设置 → Web 参数** 中管理。默认值按「菜单配置 > 安装时探测写入的全局环境变量 > 内置默认」逐项解析，输入框直接回填当前生效的真实值。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| 监听地址 | 安装时探测的本机内网 IP（没有时 `127.0.0.1`） | 本机网卡上的 IPv4/IPv6 地址；不支持 `0.0.0.0`、`::` 或主机名 |
| 监听端口 | 安装时探测的随机可用端口 | 1–65535 的整数；NAS 访问入口不变 |
| 可信访问地址 | 探测到的物理网卡内网 IP | 一行一个裸 `host` 或 `host:port`，不带协议头或路径；IPv6 加方括号；Docker/容器等虚拟网卡地址自动过滤 |
| 对外访问地址 | 留空 | 可选，绝对 `http(s)` 地址；只用于公布链接，不增加访问信任 |
| TLS | 关闭 | 关闭、从电脑上传或从 NAS 已授权目录选择证书与私钥；证书必须成对、PEM 格式且私钥未加密 |

- 保存后网关立即按新参数重启 DSH Web；新参数无法启动时自动恢复旧配置并提示原因。
- 保存前会检查对外访问地址是否已被可信访问地址覆盖，缺失时询问是否追加条目。
- 点击「恢复默认」会清空菜单值并关闭 TLS。
- 保存只影响 DSH Web 的内部监听参数，浏览器仍经 fnOS 统一网关访问；经 fnOS 统一网关访问时只有 NAS 管理员可以保存，反向代理、直连 DSH Web 或本地独立 `dsh web` 中由已登录的 DSH 会话所有者管理。
- 安装或升级保留已有配置，并自动清理旧配置中的 Docker/虚拟网卡地址。

### 代理

在 **飞牛设置 → 工具箱 → 高级设置 → 代理** 中填写 HTTP(S) 代理地址（例如 `http://192.168.0.15:7897`），可让模型请求、插件接口与插件安装进程经代理出网。

- 支持 `http://` 或 `https://`，不支持 SOCKS；本机回环地址始终直连。
- 「不走代理的地址」一行一个或逗号分隔，支持主机名、域名后缀、通配符 `*` 与 `host:port`，不支持 CIDR。
- 点击「保存」（或 `Ctrl+S` / `⌘S`）后自动重启 DSH Web 并在就绪后重载页面；重启失败时会提示手动重启。
- 清空代理地址并保存即恢复直连。DSH Web 进程环境已有的代理变量优先于这里的配置。

### 登录回调与内网监听

把监听地址改为内网 IP、更换端口或启用 TLS 后，官方账号登录仍可能显示 `http://127.0.0.1:<当前 DSH 端口>` 的回调地址：这是官方账号协议只接受回环回调地址所致，也是本应用插件为提高可用性主动改写的结果。登录时按页面提示在浏览器打开回调地址并粘贴回来即可。

Codex、Claude Code 等第三方 CLI 的 `localhost` 回调由它们自己生成，本应用无法通用改写，请按其官方说明使用设备码登录或 SSH 端口转发。

## 安装选项

安装向导中还有一项可选配置：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| npm 镜像源 | 留空（官方源） | 网络受限时选择可用镜像，安装失败不会自动切换，需重新选择后重试 |

## 内置插件

`fn-deepseek-harness` 安装和升级时会自动准备 [fnOS 系统集成](/plugins/dsh-fnos) 插件，提供 fnOS 主题、授权目录、NAS 文件访问与会话日志导出能力。

以下插件**不随本应用内置**，需要时可在 DSH 的「插件 → 发现」页安装，或执行 `dsh plugin --profile web add <包名>`：

| 插件 | 提供能力 | 安装命令 |
| --- | --- | --- |
| [Codex Auth](/plugins/dsh-codex-auth) | ChatGPT 账号登录 Codex、模型目录、用量与图片输入 | `dsh plugin --profile web add @tnnevol/dsh-codex-auth` |
| [Failover Search](/plugins/dsh-failover-search) | 三方网页搜索与网页抓取兜底、平台用量展示 | `dsh plugin --profile web add @tnnevol/dsh-failover-search` |
| [Midscene Bridge](/plugins/dsh-midscene) | 浏览器自动化桥接 | `dsh plugin --profile web add @tnnevol/dsh-midscene` |

插件功能与兼容要求见[插件总览](/plugins/)。

## 内置 Skill

应用内置 Agent Skill **`fnos-cli`**，安装或升级时自动提供给应用用户和 Agent 使用；首次执行时会自行下载并校验对应版本的 CLI，无需另行安装。

## 数据与卸载

应用使用 `${DSH_HOME}` 保存会话、配置、凭据与工作区等数据。卸载时可以选择保留数据，或同时卸载 `@deepseek-ai/dsh` 并清空应用数据目录。

## 相关链接

- [安装指南](/guide/install)
- [常用配置](/guide/configure)
- [常见问题](/guide/faq)
- [插件总览](/plugins/)
- [上游项目](https://github.com/deepseek-ai/deepseek-harness)
