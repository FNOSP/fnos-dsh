---
id: PLAN-FNOS-072
title: PLAN-FNOS-072 授权目录选择组件与 Web 参数交互优化
description: 共享上传组件与 Semi 下拉主题修正、独立授权选择器拆分及三处接入、TLS 来源化交互重构，以及探测/解析/迁移三层过滤 Docker 等虚拟接口地址。
status: in-progress
owner: tnnevol
planDate: 2026-12-18
targetVersion: 10.1.8
lastVerified: 2026-12-18
---

# PLAN-FNOS-072 授权目录选择组件与 Web 参数交互优化

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-072 |
| 计划日期 | 2026-12-18 |
| 对应需求 | [FNOS-072](/requirements/FNOS-072-web-params-and-authorized-picker) |
| 计划状态 | 已完成（10.1.7 与 10.1.8 均已构建 FPK 并在真实 NAS 升级验证；遗留补验项见验收记录） |

## 技术分析

### 1. 下拉视觉（FNOS-072-02）

- 根因一：`packages/dsh-semi-ui/src/components.ts` 已转发 Semi Select，但 `plugins/dsh-fnos-plugin/src/styles/index.scss` 存在全局覆盖 `body[data-dsh-semi-theme] .semi-select-option-icon { color: currentColor !important }`，把 Semi 默认只给 `.semi-select-option-selected .semi-select-option-icon` 上色的规则压平，导致未选项也可见勾选图标。按 UI 规范删除插件内 `.semi-*` 主题覆盖，改为在共享包 `theme.scss` 用 `body[data-dsh-semi-theme]` 作用域维护：选中项图标使用 `--dsw-alias-label-primary`，未选中项保持透明不可见。
- 根因二：Semi 选中项 `.semi-select-option-selected` 仅有加粗、无背景；在共享主题里给选中项设置 `--dsw-alias-interactive-bg-active` 底色（悬停用 hover token），确保与未选项有区分。
- 根因三：`WebRuntimeCard` 中 `DshInput` 未传 `size`（默认 32px），`DshSelect` 传了 `size="small"`（24px）。统一移除 `size="small"`，并在共享包补 `.semi-select` 高度与输入框对齐的主题规则（仅在必要处），保持默认尺寸一致。
- 共享包改动后需重建 `@tnnevol/dsh-semi-ui` 并验证其组件导出单测。

### 2. 共享上传组件（FNOS-072-03）

- `packages/dsh-semi-ui/src/components.ts` 新增 `export { default as DshUpload } from '@douyinfe/semi-ui/lib/es/upload/index'`，`src/index.ts` 同步再导出；`tests/components.spec.ts` 加入导出名单。
- Semi Upload 的 `action` 为必填、`customRequest` 可接管本地上传。Web 参数场景不上传服务器：`DshUpload` 以 `showUploadList={false}`、`limit={1}`、`accept={TLS_FILE_ACCEPT}` 包裹选择按钮，`customRequest` 内用 `fileInstance`（File）经既有 `readUpload`/大小校验读取文本并写入状态；禁用态透传 `disabled`；不再出现原生 `<input type="file">`。
- 同步迁移/更新 `web-runtime-card.spec.ts` 中对原生 input 与 `DshSwitch` 的静态断言。

### 3. TLS 交互重构（FNOS-072-01）

- 去掉 `tlsEnabled` 布尔态与 `DshSwitch`，将来源建模为单一四态：`off`（关闭 TLS）、`keep`（沿用已托管的证书/私钥）、`upload`（从电脑上传）、`nas`（从 NAS 选择）。下拉选项按当前能力给出：已托管就绪（`snapshot.config.tls === true` 且 `tlsMaterialReady`）时显示「沿用已托管证书」；否则默认 `upload`，NAS 始终可选，`off` 始终可选。
- 状态推导：`tlsEnabled = tlsSource !== 'off'`；`replacingTls = cert !== undefined || key !== undefined`；`tlsIncomplete = tlsEnabled && (replacingTls ? 缺 cert/key : tlsSource === 'keep' ? !hasExistingTls : 缺 cert/key)`。切到 `off`、`keep` 或其它来源时清空已选的 cert/key（`keep` 不需重选）；`keep` 选择沿用托管证书则提交 `tls:true` 且不带 PEM。
- `baseline` 记录 `tls: boolean` 与初始来源（`hasExistingTls ? 'keep' : 'off'`）；`dirty` 比较 `tlsEnabled`、来源变化与 cert/key 是否存在（切到同一来源再切回不产生脏态，除非选了文件）；放弃恢复初始来源并清空 cert/key；恢复默认提交 `{..., tls:false}`；保存成功 `applySnapshot` 后重置来源。
- 文案：新增 `webConfigTlsSourceOff`、`webConfigTlsSourceKeep`（九语言），保留原有 key 兼容；去掉「开关」相关提示，补「沿用已托管证书」说明。

### 4. 独立授权选择器组件（FNOS-072-04）

- 新建 `plugins/dsh-fnos-plugin/src/components/FnosAuthorizedPicker.tsx`（纯 UI/数据访问，不 import `useInput`、`inputActions`、`insertReferences`、`PickerOpenStore`、`FnosInputReference*` 等会话模块）。Props 契约（`FnosAuthorizedPickerProps`）：
  - `t: Translate`（文案注入）
  - `title?: ReactNode`（缺省用 `inputPickerTitle`）
  - `width?: number | string`、`height?: number | string`（外部定义；组件根节点 `width` 与 `height/maxHeight` 使用外部值）
  - `selectionMode?: 'single' | 'multiple'`（默认 `'single'`）
  - `selectionType?: 'folder' | 'file' | 'both'`（默认 `'both'`）
  - `allowedExtensions?: readonly string[]`（仅对文件生效，大小写不敏感，自动补前导点）
  - `showAuthorizeButton?: boolean`（默认 `true`）
  - `allowContextMenu?: boolean`（默认 `true`）
  - `onChange?: (paths: string[]) => void`（多选每次勾选变化、单选变化；单选数组长度 0/1）
  - `onSelect?: (selection: FnosAuthorizedPickerSelection) => void`（单选点击选中条目时触发，携带 `{ path, kind, semanticPath, entry }`）
  - `onFloatingChange?: (open: boolean) => void`（右键菜单或新建/重命名弹框开合时通知外层）
  - 可选：`value/expandedKeys/onExpand`（受控）、`reloadSignal`（重拉根列表）、`onEntries/onEntryRemoved`（条目缓存同步）、`disabled`、`panelOnly`（复用外层定位容器与磨砂层）、`onClose`、`className/style/ariaLabel`
- 树数据：通用组件内部用 `requestAuthorizedEntries` 懒加载、`toTreeNode/updateChildren/selectedPaths/displayName` 与纯规则 `client/input-references/picker-selection.ts`（`normalizeAllowedExtensions`、`isPickerEntrySelectable`）；按选择类型与后缀给不可选节点打 `disabled: true`，目录保留子节点与展开能力；单选 `multiple={false}` 点击即 `onSelect`，多选 `multiple checkRelation="unRelated"` 通过 `onChange` 暴露。为保证右侧文案/类名稳定，组件沿用 `.dsh-fnos-path-panel-*` 内部类名与 `.dsh-fnos-picker` 根节点。
- 授权按钮默认显示，内部复用原 `authorizeDirectory` 逻辑（`isFnosHosted`、`pickAuthorizedDirectory`、`listenFnosAppAuthResult`、`requestPersistAuthorizedDirectories`、Toast）；`showAuthorizeButton=false` 时不渲染且不建立回调订阅。
- 右键菜单：`allowContextMenu` 为真时保留原自绘菜单（Portal、clamp、长按、打开/复制/新建/重命名/删除/Popconfirm）；为假时 Tree 不传 `onContextMenu`、不挂 touch 长按监听、不渲染菜单。
- 旧 `FnosAuthorizedPathPicker.tsx` 改为会话适配层：只保留 `useInput`、引用插入/对账、`usePickerOpen`、外部点击/Esc 收起、滚动/展开记忆与锚定高度，渲染 `<FnosAuthorizedPicker selectionMode="multiple" showAuthorizeButton allowContextMenu value expandedKeys onExpand onChange onEntries onEntryRemoved reloadSignal panelOnly onClose ...>`。
- 拆分后更新读取旧文件的静态契约测试：与面板几何/关闭出口相关的断言仍读旧文件；与树、授权、右键、弹框、删除/重命名/打开、省略提示相关的断言改读新组件文件。

### 5. 工作区目录选择接入（FNOS-072-05）

- `workspace-authorized-shortcut.ts` 的 `AuthorizedDirectoryDropdown` 改为：fnOS 图标按钮点击打开浮层（Portal 到 `document.body`，fixed 定位到按钮下方/上方，宽 300 高 360），内部渲染 `<FnosAuthorizedPicker selectionMode="single" selectionType="folder" showAuthorizeButton allowContextMenu width="320px" height={360} onSelect={selection => fillAfterOpening(dialog, selection.path)} />`，选择后关闭浮层并执行既有 `fillAfterOpening`（native setter + input/change + rAF 调 `onKeyDown`）。浮层保留 `onMouseDown: preventDefault` 的等价焦点保护（外层容器阻止 mousedown 默认行为，避免官方路径编辑 onBlur 取消），点击外部或 Esc 关闭，授权按钮的回调保护沿用。
- 不再使用 `DshDropdown`、`DshTypography` 省略组件实现顶层目录菜单；更新 `workspace-authorized-tooltip.spec.ts` 与 `package-contract.spec.ts` 的相关断言（保留 `fillAfterOpening`、`submitPathInput`、`submitAfterInputUpdate`、不 `blur()`、不构造 `KeyboardEvent` 等防回归约束）。

### 6. NAS 证书/私钥选择接入（FNOS-072-06）

- `WebRuntimeCard` 删除旧 `DshModal` 手写列表与 picker 状态；点击「从 NAS 选择」按钮时打开 `DshModal`（或组件内浮层），内容为 `<FnosAuthorizedPicker selectionMode="single" selectionType="file" allowedExtensions={target === 'cert' ? ['.pem','.crt','.cer'] : ['.pem','.key']} showAuthorizeButton={false} allowContextMenu={false} width={480} height={440} onSelect={entry => chooseNasFile(target, entry)} t={t}/>`；读取成功回填 cert/key 并关闭，失败 Toast 提示并保持打开。`allowedExtensions` 按 target 传入；关闭/重试/loading 状态归属卡片或组件。
- 清理 `index.scss` 中 `.dsh-fnos-webconfig-picker*`、`.dsh-fnos-webconfig-file input[type="file"]` 等旧样式，保留新 TLS 区样式。

### 7. Docker IP 过滤（FNOS-072-07）

- 探测层：`web-runtime-detect.ts` 的 `selectIntranetAddresses` 直接把虚拟接口（`isVirtualInterface(name)` 命中的 docker0/br-/veth/virbr/tun/tap/vnet/cni/flannel/kube/podman/lxc/lxd/vmnet/vboxnet/zt/tailscale，以及回环）整体排除，不再作为兜底候选；虚拟接口地址既不进 `DSH_INTRANET_IPS` 也不进 `DSH_TRUSTED_HOSTS`/默认监听。若只剩虚拟接口，按无内网 IP 处理（回退 127.0.0.1 并告警）。`prepareDshWebEnv` 升级保留既有配置时，对新合并的 `DSH_INTRANET_IPS`/`DSH_TRUSTED_HOSTS` 先剔除虚拟接口地址，再写回并在有变化时 `changed=true`；新增告警说明已清理遗留的容器网桥地址。
- 识别依据：虚拟接口名（当前 `networkInterfaces()` 或测试注入的 `interfaces` 中 `isVirtualInterface(name)` 为真且地址匹配）→ 该地址属于容器/虚拟网卡。为覆盖「旧 env 里的 Docker IP 当前不一定还有同名网卡」，再提供纯函数 `isDockerVirtualAddress(address)`：对 IPv4 只把 Docker 默认地址池特征（`172.17.0.1` 为主的常见 docker0/桥网关，以及 `172.18.0.1`、`172.19–31.0.1` 这类 `.0.1` 桥网关）视为高置信容器地址；物理网卡上的普通主机地址（如 `172.18.5.20`）不误判。用户显式填写的其它 `172.16–31` 地址不猜测过滤。
- 解析层：`dsh-web-config.ts` 新增 `filterVirtualTrustedHosts(raw, env/currentInterfaces?)`：从可信地址列表中移除匹配当前虚拟接口的 IP 主机（含带端口写法）和高置信 Docker 网关地址；`intranetAddresses`、`defaultTrustedHosts`、`resolveFields`（config trustedHosts、env DSH_TRUSTED_HOSTS、envDefaultTrusted、explicit 保存值）全部过一遍过滤，保证 `/control/web/config` 快照回填不再出现 Docker IP。过滤后出现条目被删时在 `warnings` 记录被移除的地址；不改变用户写的 hostname/端口/用户显式地址。
- 校验层：`validateDshWebConfigInput` 保存时对 `trustedHosts` 做同样的高置信 Docker 虚拟地址剔除（返回清理后的 `document.trustedHosts` 并提示；若全部被删则为空即跟随默认）。`web-config-control` 保存后重新解析并返回快照。
- 文件层：`resolveDshWebConfigFromFiles`/`Sync` 传入当前接口虚拟地址集合给解析函数，保证旧 `dsh-web.env` 与 `dsh-web.json` 中遗留 Docker IP 在读取时即被过滤；`prepareDshWebEnv` 在升级时把清理后的 env 写回文件（移除旧 Docker IP）。
- 真实 NAS 遗留：`dsh-web.env`（373B）与 `dsh-web.json`（250B）将在 10.1.7 应用中心升级时由新逻辑清理；验收时只读核对升级前内容与升级后菜单回填/文件内容。
- 更新 `packages/fnos-gateway/tests/dsh-web-config.spec.ts` 中期待 `172.17.0.1`/`172.18.0.1` 的用例为「虚拟网卡地址被排除」，并新增旧 env 清理、显式保存过滤、物理 172 网段保留、主机名/带端口条目保留等用例；同步 FNOS-070 文档说明本次迁移。

### 8. 独立 Web 授权目录降级（FNOS-072-08）

- 根因：`FnosConfigDialog` 用 `HAS_FNOS_HOST_BRIDGE` 决定「授权目录」整组是渲染卡片还是缺省页；但授权列表、刷新与取消授权走的是插件自己的 Host 路由（`/plugins/dsh-fnos/authorized-directories*`），只要求页面由 fnOS 网关托管，不依赖宿主桥。独立 Web（新标签页直接打开 `/app/fn-deepseek-harness/`，`<base>` 命中但非 iframe）因此被过度屏蔽。
- 改动：`runtime-env.ts` 新增 `SHOWS_AUTHORIZED_DIRECTORIES = IS_FNOS_GATEWAY_HOSTED || HAS_FNOS_HOST_BRIDGE`（后者兜底 App 环境）；`FnosConfigDialog` 的「授权目录」分组改用它判断缺省页/卡片。`AuthorizedDirectoriesCard` 的「添加授权」图标按钮包在 `HAS_FNOS_HOST_BRIDGE ? (...) : null` 中，独立 Web 隐藏；每行「打开」已由 `SHOWS_FILE_MANAGER_ENTRY`（仅内嵌 web）隐藏，取消授权与刷新不门控。通用组件 `FnosAuthorizedPicker` 头部的「新增授权」按钮改为 `showAuthorizeButton && HAS_FNOS_HOST_BRIDGE`，独立 Web 即使调用方传 `showAuthorizeButton` 也不出现；会话多选、工作区选择器在独立 Web 下仍可浏览与选择已授权目录。
- 测试：更新 `config-dialog.spec.ts`（缺省页判据改为 `SHOWS_AUTHORIZED_DIRECTORIES`，新增独立 Web 卡片渲染与入口隐藏断言）、`runtime-env.spec.ts`（新增授权目录显示矩阵）、`web-runtime-card.spec.ts`（授权按钮条件改为 `showAuthorizeButton && HAS_FNOS_HOST_BRIDGE`）；真实 NAS 升级 10.1.8 后验证独立 Web 界面。

## 影响范围

| 文件 | 变更 |
| --- | --- |
| `packages/dsh-semi-ui/src/components.ts`、`src/index.ts`、`src/theme.scss`、`tests/components.spec.ts` | 导出 `DshUpload`；修复 Select 选中项勾选/底色与高度主题规则 |
| `plugins/dsh-fnos-plugin/src/components/WebRuntimeCard.tsx` | TLS 来源化、去掉独立开关、DshUpload 上传、NAS 选择器接入 |
| `plugins/dsh-fnos-plugin/src/components/FnosAuthorizedPicker.tsx`（新增） | 独立通用授权选择器组件 |
| `plugins/dsh-fnos-plugin/src/components/FnosAuthorizedPathPicker.tsx` | 改为会话适配层，复用新组件 |
| `plugins/dsh-fnos-plugin/src/client/shortcuts/workspace-authorized-shortcut.ts` | 工作区入口改为新选择器浮层 |
| `plugins/dsh-fnos-plugin/src/styles/index.scss` | 移除 `.semi-select-option-icon` 覆盖与旧 picker 样式，补新选择器布局样式 |
| `plugins/dsh-fnos-plugin/src/client/locales*.ts`（9 语言） | 新增 TLS 来源相关文案，清理不再使用的键或保留兼容 |
| `packages/fnos-gateway/src/install-callback-helper/web-runtime-detect.ts` | 探测排除虚拟接口；升级清理 |
| `packages/fnos-gateway/src/config/dsh-web-config.ts`、`dsh-web-files.ts` | 解析/校验过滤 Docker 地址 |
| 测试、文档、索引、manifest、i18n | 见「验证」与 T06 |
| `plugins/dsh-fnos-plugin/src/client/services/runtime-env.ts` | 新增 `SHOWS_AUTHORIZED_DIRECTORIES` 能力常量（FNOS-072-08） |
| `plugins/dsh-fnos-plugin/tests/client/config-dialog.spec.ts`、`runtime-env.spec.ts`、`web-runtime-card.spec.ts` | 更新授权目录门控与授权按钮条件断言 |

## 任务分解

| 编号 | 任务 | 状态 |
| --- | --- | --- |
| T01 | 共享包：导出 DshUpload、Select 主题/高度修复、构建与单测 | 已完成 |
| T02 | 独立授权选择器组件，迁移旧会话面板为适配层并更新相关静态测试 | 已完成 |
| T03 | WebRuntimeCard：TLS 来源化 + DshUpload + NAS 选择器接入，九语言与样式 | 已完成 |
| T04 | 工作区目录选择接入新选择器并更新相关测试 | 已完成 |
| T05 | Docker/虚拟接口 IP 过滤：探测、解析、保存、升级清理与单测 | 已完成 |
| T06 | 测试、全仓检查、文档与索引、版本 10.1.7、FPK 构建与真实 NAS 验收 | 已完成 |
| T07 | 独立 Web 授权目录降级修复（卡片照常渲染、隐藏添加授权/打开入口）、测试与文档、10.1.8 真机验收 | 已完成 |

## 验证

- 包级：`@tnnevol/dsh-semi-ui` typecheck/test/build；`@tnnevol/dsh-fnos` typecheck/test/build；`@tnnevol/fnos-gateway`（或对应包名）typecheck/test；改动文件 eslint；`pnpm run check -- --all`。
- 真机：10.1.7 经应用中心升级后，在飞牛设置 Web 参数验证 TLS 无开关、来源切换与保存/回填/放弃/恢复默认、下拉高度/勾选/底色、DshUpload 上传、NAS 证书/私钥选择器仅文件单选无右键；工作区目录选择仅文件夹单选并成功回填；可信访问地址不再含 Docker IP，旧 env/json 已清理；验证后恢复用户配置并回填验收记录与测试文档。
