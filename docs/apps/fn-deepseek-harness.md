<AppIcon name="fn-deepseek-harness" alt="DeepSeek Harness 图标" />

# DeepSeek Harness 应用

在飞牛 fnOS 上以应用形式运行 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，通过 NAS Web 的统一网关打开 dsh Web UI，不需要对外开放端口。

## 应用介绍

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（简称 DSH）是 DeepSeek AI 开源的插件化智能代理工具，提供可扩展的会话、工具调用与插件体系。它本身是通用工具，不感知 fnOS。

本应用把 DSH 打包为 fnOS Native 应用，并补齐它在 NAS 环境中缺失的部分：

- **统一网关访问**：通过 fnOS 应用入口以 iframe 打开 dsh Web UI，Web 服务只监听本机回环地址，不单独暴露端口。
- **开箱可用**：安装时自动准备 Node.js 运行时、DSH CLI、pnpm 及所需插件；版本已满足时直接复用，无需手工配置环境。
- **fnOS 系统集成**：适配 fnOS 主题切换，接入 NAS 目录授权与文件访问，支持会话日志导出和文件应用打开。
- **数据留在 NAS**：会话、配置与工作区保存在应用数据目录；升级保留用户数据，卸载可自行选择是否清空。

为跑通这些能力所做的适配（网关转发、插件挂载、主题与权限对接等）集中在[应用适配说明](./adaptation)中。

| 项目 | 值 |
| --- | --- |
| 应用版本 | `8.1.136` |
| 目标平台 | x86（已真机验证）；arm（Releases 提供，社区自测） |
| 运行依赖 | `nodejs_v24` |
| DSH 基线 | `0.3.0-rc.2` |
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

开发调试时也可以在 fnOS 设备上进入应用目录执行：

```bash
appcenter-cli install-local
```

安装向导只询问可选的 npm 镜像源；DSH Web 的监听地址、监听端口、可信访问地址、对外访问地址与 TLS 在安装时自动探测默认（取一个物理网卡内网 IP 与随机可用端口，默认可信地址覆盖全部物理网卡内网网段、不含 Docker/容器虚拟网卡地址、不启用 TLS），不再由向导手填。

## 运行设置

DSH Web 的启动参数统一在 **飞牛设置 → Web 参数** 中管理，覆盖上游 `dsh web` 的全部用户可配参数（`--no-open` 固定传入，不提供菜单项）。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| 监听地址 | 安装时探测的本机内网 IP（没有时 `127.0.0.1`） | 必须是本机网卡上的 IPv4/IPv6 地址；不支持 `0.0.0.0`、`::` 或主机名 |
| 监听端口 | 安装时探测的随机可用端口 | 1–65535 的整数；不再固定 `3080`，NAS 的访问入口不变 |
| 可信访问地址 | 探测到的物理网卡内网 IP | 多行输入，一行一个裸 `host` 或 `host:port`（提交时按行拼成英文逗号串保存）；不要带协议头或路径，IPv6 加方括号；不带端口的条目匹配该域名任意端口，带端口的条目精确匹配该端口；Docker/容器等虚拟网卡地址自动过滤 |
| 对外访问地址 | 留空 | 可选，传给 `--public-url`：绝对 `http(s)` 地址，不含查询串、片段或凭据。保存与回显保留你填写的原样（不自动补尾 `/`，带不带 `/` 均可）。只用于公布链接（打印、打开、`DSH_WEB_URL`），不增加 Host 信任 |
| TLS | 关闭 | DSH Web 以 HTTPS 监听（`--tls-cert` / `--tls-key`）。「证书来源」下拉只有关闭、从电脑上传或从 NAS 已授权目录选择（NAS 选择器仅文件、单选、无右键菜单），不再提供「沿用已安装的证书」；上次保存的上传/NAS 来源会记住并在重新打开时恢复，旧配置默认按上传恢复。证书与私钥必须成对、PEM 格式、未加密私钥且互相匹配；已有托管材料时可只保存来源继续复用，也可随时再次上传/选择成对替换；选关闭并保存会删除托管证书与来源记忆 |

默认值按「菜单配置 > 安装/升级探测写入的全局环境变量（`dsh-web.env`）> 内置默认」逐项解析：

- 输入框直接显示当前生效的真实值（便于复制），不使用 placeholder 充当默认值（可信访问地址的 placeholder 只说明「一行一个 host[:port]」的格式）；已保存的字段不显示来源标签，其余字段在未覆盖时标注默认/环境/运行来源。
- 保存后菜单配置写入 `${TRIM_PKGVAR}/gateway/dsh-web.json`（`tlsSource` 仅在启用 TLS 时记录 `upload` 或 `nas`），托管证书与私钥写入同目录的 `dsh-web-tls/server-cert.pem` 与 `server-key.pem`（文件权限 `0600`、目录 `0700`，界面与接口不回显内容）；证书来源选择或上传后，界面在按钮右侧显示完整托管语义路径（如 `存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem`），已保存 TLS 时两行显示当前托管的证书与私钥路径。网关立即按新参数重启 DSH Web，TLS 启用时网关到上游改用 HTTPS。新参数无法启动时自动恢复旧配置、旧证书文件与旧进程，并通过 Toast 提示原因。
- 可信访问地址输入框带格式提示（一行一个 `host[:port]`），不与「默认值」占位混淆；其余输入框仍直接回填真实值。
- **对外访问地址联动检查**：保存前检查对外访问地址的域名与端口是否已包含在可信访问地址中（不带端口的条目覆盖该域名任意端口，带端口的条目只匹配该端口，并按当前 TLS 开关对应的监听协议解析默认端口）。缺失时弹出确认框说明将要加入的条目；点「加入并保存」会把它追加到可信地址列表（一行一个，去重）并继续本次保存，点取消则不保存且保留你已填写的输入。对外访问地址为空或格式非法时不弹补充提示（格式错误仍由保存校验提示）。
- 点击「恢复默认」会清空菜单值并关闭 TLS、删除托管证书，重新跟随环境变量默认值；放弃则回到当前生效值。
- 保存只影响 DSH Web 的内部监听参数，浏览器仍经 fnOS 统一网关访问，NAS 的访问入口不变；只有 NAS 管理员可以保存。
- Web 参数卡片顶部不显示「保存后重启 DSH Web，失败自动回滚。」静态说明；保存、恢复、失败等接口反馈使用 Toast，不在页面堆叠状态文案；保存执行中按钮显示 loading，不进入禁用态。
- 非网关直连页面（经外部反向代理或直连 DSH Web 端口）保存时，宿主先立即受理，再由网关在后台完成校验、写入与重启；页面会等待最终结果，重启期间的短暂断流（404、502/503 或连接失败）不再显示为保存失败。成功后提示已保存并回填新快照；校验失败或新参数无法启动时仍提示原因并恢复旧配置。

安装或升级保留已有配置：`dsh-web.json` 始终保留；`dsh-web.env` 已有的合法监听地址、端口与可信访问地址不再被覆盖（旧版本向导遗留的无代际标记文件除外，会按本次探测重新生成），只补齐缺失或非法的键，并把本次新探测到的全部物理网卡内网网段追加到探测列表与默认可信地址。旧菜单配置（未带 `trustedHostsExplicit`）在解析时同样补入新网段；在新界面保存后以用户保存的完整列表为准。Docker/容器等虚拟网卡地址不再写入默认值，已持久化在 `dsh-web.env` 或 `dsh-web.json` 中的此类地址会在升级或读取解析时自动清除（物理网卡上的 172.16–31 地址与手写主机名/带端口条目保留），并有配置提示。工作区目录弹框的 fnOS 图标入口同样使用新的授权目录选择器（仅文件夹、单选），选择后回填官方路径输入并继续原目录流程。

### 代理

在 **飞牛设置 → 工具箱 → 高级设置** 的「代理」卡片中，可让模型请求、插件接口与插件安装进程经 HTTP(S) 代理出网（FNOS-077）：

- 代理地址仅接受 `http://` 或 `https://`（可含凭据），例如 `http://192.168.0.15:7897`；不走代理列表一行或逗号一个，支持主机名/域名后缀、前导 `.` 或 `*.`、`host:port` 与 `*`，不支持 CIDR，本机回环地址始终直连；不支持 SOCKS。
- 保存写入 `$DSH_HOME/.env` 的托管块，只管理其中的 `http_proxy`/`https_proxy`/`no_proxy`，逐行保留其它变量（API key、`DEEPSEEK_BASE_URL` 等）；重复保存只有一份托管块，清空代理地址保存只移除托管块。
- **保存即重启生效**：卡片不提供独立的重启按钮或待重启提示；点击「保存」（或 `Ctrl+S` / `⌘S`）后同一个动作写入配置并重启 DSH Web，等待新实例就绪后页面自动重载；重启失败以 Toast 提示手动重启。DSH Web 进程环境已有的代理变量优先于 `.env`，界面会提示冲突变量名。

### 登录回调与内网监听

把监听地址改为内网 IP、更换端口或启用 TLS 后，官方 Web 账号登录仍会显示 `http://127.0.0.1:<当前 DSH 端口>` 的回调地址：这是官方账号协议只接受回环回调地址所致，也是本应用插件为提高可用性主动改写的结果。登录时按页面提示在浏览器打开回调地址并粘贴回来；插件会在服务端连接 DSH 的**实际监听地址与协议**（内网 IP / HTTPS 自签）并把 Host 保持为该回调地址，由官方在 NAS 本机完成换取。这条链路不需要用户电脑能访问 NAS 的 127.0.0.1，也不会因修改监听地址或端口而失效。官方 CLI 连接器（飞书、企业微信等）使用设备码或扫码，不受影响。Codex、Claude Code 等第三方 CLI 的 `localhost` 回调由它们自己生成，DSH 与网关无法通用改写，请按其官方说明使用设备码登录或 SSH 端口转发。

## 安装选项

安装向导中还有一项可选配置：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| npm 镜像源 | 留空（官方源） | 网络受限时选择可用镜像，安装失败不会自动切换，需重新选择后重试 |

选择的源会持久化到 `${HOME}/.npmrc`，由 npm、pnpm 和 DSH CLI 统一读取。

## 内置插件

FPK 安装和升级时会按发布清单以精确版本准备插件：

| 插件 | 提供能力 |
| --- | --- |
| [`@tnnevol/dsh-fnos`](/plugins/dsh-fnos) | fnOS 主题、授权目录、NAS 文件访问、会话日志导出 |

精确版本由发布清单 `apps/fn-deepseek-harness/app/published-dsh-plugins.json` 持有，本页不重复登记（避免两处版本号漂移）。

以下插件**不随本应用内置**，需要时在「插件 → 发现」里安装，或执行 `dsh plugin --profile web add <包名>`：

| 插件 | 提供能力 | 安装命令 |
| --- | --- | --- |
| [`@tnnevol/dsh-codex-auth`](/plugins/dsh-codex-auth) | ChatGPT 账号登录 Codex、模型目录、用量与图片输入 | `dsh plugin --profile web add @tnnevol/dsh-codex-auth` |
| [`@tnnevol/dsh-failover-search`](/plugins/dsh-failover-search) | 三方网页搜索与网页抓取兜底、平台用量展示 | `dsh plugin --profile web add @tnnevol/dsh-failover-search` |
| [`@tnnevol/dsh-midscene`](/plugins/dsh-midscene) | 浏览器自动化桥接 | `dsh plugin --profile web add @tnnevol/dsh-midscene` |

Codex Auth 与 Failover Search 自 8.1.136 起不再随 FPK 内置：早前内置是因为其 registry 版本在 DSH `0.2.0-rc.2` 上会因 `@deepseek-ai/dsh-settings` 不再导出 `settingsNamespace` 而使 DSH Web 启动失败；该依赖现已不存在，两个插件可正常从 registry 安装。升级老用户时既有的凭据、模型配置和 profile bundle 不会被卸载或覆盖。

`dshmarket`（三方插件市场）不进入 FPK，安装阶段由 DSH CLI 单独安装，已安装时不会覆盖用户版本。

插件功能与兼容版本的细节维护在[插件总览](/plugins/)中，本页不重复记录插件内部实现。

## 内置 Skill

应用内置的 Agent Skill 是 **`fnos-cli`**（来自 [`fnnas-labs/fnos-cli-skill`](https://github.com/fnnas-labs/fnos-cli-skill)，随包放在 `${APP_DEST}/skills/fnos-cli`），安装或升级时复制到 `${HOME}/.agents/skills/fnos-cli`，供应用用户和 Agent 使用。

**用户自己装过就跳过**：`${HOME}/.agents/skills/fnos-cli` 已存在时整目录跳过，不覆盖、不合并，避免抹掉用户自己升级或改过的版本。

该 Skill 自带启动器 `scripts/fnos-cli`，首次执行时自行下载并校验对应版本的 CLI，不依赖全局 npm 安装，也不需要 Node。

## 数据与卸载

应用使用 `${DSH_HOME}` 保存 dsh 相关数据，并通过 fnOS 的共享目录声明管理。卸载时可以选择保留数据，或卸载 `@deepseek-ai/dsh` 并清空应用数据目录。

## 相关链接

- [应用适配说明](./adaptation)
- [上游项目](https://github.com/deepseek-ai/deepseek-harness)
- [应用源码](https://github.com/FNOSP/fnos-dsh/tree/main/apps/fn-deepseek-harness)
- [问题排查](/troubleshooting)
