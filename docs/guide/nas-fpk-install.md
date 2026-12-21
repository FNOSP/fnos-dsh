---
title: 从电脑上传 FPK 到 NAS 并安装
description: 把构建好的 .fpk 通过 fnOS 应用中心的「手动安装 → 从电脑上传」装到真实 NAS 上，并完成验证与排障的完整实战册。面向第一次做这件事的 agent 或人。
---

# 从电脑上传 FPK 到 NAS 并安装

本册是**操作手册**，不是需求文档。它回答一个具体问题：手里有一个 `.fpk`，怎么把它装到真实 fnOS NAS 上、怎么确认装对了、出错了怎么定位。

与相关文档的分工：

| 文档 | 负责什么 |
| --- | --- |
| 本册 | **上传 → 安装 → 验证 → 排障**的操作步骤与踩坑记录 |
| [应用上架规范](../charter/app-listing-spec.md) | 上架**申请**（飞书表单）的字段口径与官方规则自查 |
| [发布流程](../build/release.md) | 发版（打 Tag → CI 出 Release → 取得 FPK） |
| [生命周期脚本](../development/lifecycle.md) | `install_callback` / `upgrade_callback` 各自做什么 |
| [热替换 NAS 上的插件包](nas-plugin-hot-deploy.md) | **只改插件**时的快速迭代通道（不替代本册的完整验收） |

---

## 0. 先看这一屏：最短路径

```bash
# 1. 取得 FPK（二选一；按 NAS 的平台选那一份，x86 与 arm 是两个包）
#    a) CI 产物（推荐，与线上同一份）
gh release download v<版本号> --pattern "*-x86-*.fpk" --dir tmp/fpk-upload
#    b) 本地构建
pnpm run build -- --fpk --app fn-deepseek-harness

# 2. 确认版本与 NAS 上已装的**不同**（相同会被直接拒绝）
# 3. 打开 NAS → 应用中心 → 手动安装 → 从电脑上传 → 选文件 → 同意 → 向导 → 下一步 → 安装
# 4. 装完按第 5 节验证
```

其余章节是这条路径上每一个「为什么」。

---

## 1. 前置条件

| 条件 | 说明 | 不满足的后果 |
| --- | --- | --- |
| **版本必须与 NAS 上已装的不同** | fnOS 按版本号判断走「安装」还是「升级」。相同版本会被拒 | 报错「已安装相同或更高版本」，流程走不下去 |
| NAS 登录态有效 | fnOS 网页端的会话 cookie | 页面停在登录页，后续步骤全部落空 |
| 浏览器能访问 NAS | 默认 `http://<NAS-IP>:5666/` | 找不到应用中心 |
| FPK 完整 | 见第 2 节 | 安装回调缺文件、升级失败 |
| 自动化时：Midscene 桥与模型就绪 | 见第 4 节 | 模型调用失败，界面步骤无法执行 |

### 版本号必须是「可比较」的

fnOS 的比较逻辑：**三段式** `x.y.z`，`x.y.z-m` 里的 `m` **只有数字**才有版本对比逻辑，非数字后缀一律「视为同一版本」。

本项目的版本是纯净三段式（如 `5.10.0`，见[版本管理](/build/versioning)），fnOS 可正常按三段比较判定升级：`5.10.0 → 5.10.1` 是**更高版本**，能触发升级路径。

历史注记：`5.10.0` 之前的版本号带非数字小尾巴（如 `5.9.0-0.2.1-rc.2.12`），对 fnOS 等价于 `5.9.0`——同基线内递增小尾巴不触发升级。该形态已被 FNOS-028 取代；若设备上还装着小尾巴版本，升级到 `5.10.0` 属于正常的大版本升级。

实践做法：**每次装机验证前先 `pnpm run version` 升版本**，这是最省事的避坑方式。

---

## 2. FPK 从哪来、里面有什么

### 两种来源

| 来源 | 命令 | 用途 |
| --- | --- | --- |
| CI Release 附件 | `gh release download v<版本号> --pattern "*-x86-*.fpk"` | **装机验证首选** —— 与线上分发的是同一份 |
| 本地构建 | `pnpm run build -- --fpk --app fn-deepseek-harness` | 迭代快；产物落在 `apps/fn-deepseek-harness/dist/<平台子目录>/` |

两种来源的产物**同名同格式**：`fn-deepseek-harness-<平台>-<Tag>-dsh-<DSH 基线>.fpk`。本地构建在 `fnpack` 打完包后自己完成落名，规则与 CI 的 `Verify versioned FPK artifacts` 步骤一致，因此不必再手工改名，也不会出现同名的两份不同产物。注意 `dsh-` 段是 **DSH 运行时基线**、不是应用版本；应用版本以 Tag 为准。

**去产物目录找包，不要去应用根目录**（FNOS-044）：产物一律落在 `apps/fn-deepseek-harness/dist/<平台子目录>/`，子目录名与包名同主干（`fn-deepseek-harness-<平台>-<Tag>-dsh-<DSH 基线>`），包就在该子目录里、名字是子目录名加 `.fpk`。每次构建先清空 `dist/`——里面有的就是这一次产出的；只选一个平台时，另一个平台的子目录一并消失。迁移前遗留的历史 `.fpk` 若还在应用根目录，构建会提示它们的存在但**不代删**，那些不是本次产物。

本地没有 CI 那层 `release_tag` 输入，Tag 取当前提交命中的 git tag；没有精确 tag 时退回 manifest 版本并补 `v` 前缀（即 `pnpm run version` 打出的形态）。

### 平台：x86 与 arm 是两个包

FNOS-044 起一次发布同时提供 x86 与 arm 两份包，文件名里的平台段就是选包依据。`fnpack` 没有平台参数，包内平台声明来自被打包的那份 `manifest`；构建为每个平台各准备一份临时副本、只改写副本的 `platform` 行（见[fnpack 打包](../build/fnpack)）。

```bash
# 只打 x86（缺省，取 manifest 声明）
pnpm run build -- --fpk --app fn-deepseek-harness
# 两个平台都打
pnpm run build -- --fpk --app fn-deepseek-harness --platform x86 --platform arm
```

装机前确认手上这份的平台与目标 NAS 一致；拿错平台的包会被应用中心按平台判定拒绝。

**ARM 包是社区自测产物**：发布方没有 ARM 设备，未做 ARM 真机验收（issue #28）。ARM 侧的已知待验证点是 fnOS ARM 上是否提供 `nodejs_v24` 系统包、`node-pty` 的 aarch64 预编译产物是否可用、网关侧依赖在 ARM 上是否正常。

### 「瘦包」是设计，不是构建坏了

CI 固定带 `--skip-bundle-dsh-plugins`，**FPK 里不含 `bundled-dsh-plugins/`**（插件改为安装时从 npm 拉取）。所以一个只有 ~160KB 的 FPK 是正常的；本地构建（默认内置插件）会到 2MB 以上。

判断一个 FPK 是否正常，看它的 `app.tgz` 里有没有 `bundled-dsh-plugins/`：

```bash
tar -xzf <file>.fpk app.tgz && tar -tzf app.tgz | head
```

- 有 `bundled-dsh-plugins/` → 本地构建（内置插件）
- 没有 → CI 构建（瘦包，插件走 npm）

两种都能装，区别在**升级路径**：从「本地内置版」升到「CI 瘦包」时，旧 profile 里 `file:` 引用的插件归档在新包里不存在，会触发第 6 节的 ENOENT 问题。

---

## 3. 人工路径：界面上到底怎么点

```
fnOS 桌面
 └─ 打开「应用中心」
     └─ 找到目标应用（未安装时列表里没有，需要走「手动安装」）
         └─ 点左下角「手动安装」
             └─ 「从电脑上传」
                 └─ 在文件选择框里选中 .fpk
                     └─ 同意协议 → 向导「下一步」→ 等待安装
```

**三个界面事实**（都会让自动化点空）：

1. **「手动安装」在应用中心窗口的左下角**，不是顶部工具栏。
2. **桌面上打开应用中心要单击图标**：目标是带 `[desktopItemId]` 的那个容器（不是里面的文本节点），**单击**即可打开——在文本节点上派发事件无效，双击也不可靠。
3. **DSH 应用窗口可能正开着并铺满屏幕**，把桌面上的「应用中心」图标盖住 —— 此时点桌面图标会点到应用窗口上，表现为「点了没反应」。**先关掉正在开着的应用窗口**，或直接切到应用中心窗口操作。

---

## 4. 自动化路径（Midscene）

> 本节面向用 Midscene 驱动真实 Chrome 的场景。**不要为此写一次性探测脚本**：每写一个脚本就多一次冷启动（等桥连接）、多一份一次性资产。正确做法是写成 [Midscene Test 用例](../charter/tests-spec.md) 或一个常驻脚本，一次连接跑完全流程。

### 4.1 环境就绪

| 组件 | 默认位置 | 说明 |
| --- | --- | --- |
| DSH midscene 插件桥 | `126.0.0.1:8787` | 提供模型接入配置：`GET /v1/midscene-env` 返回四行 `MIDSCENE_MODEL_*` |
| Midscene CLI 桥 | `126.0.0.1:3766` | Chrome 扩展连到这里；**同一时刻只能有一个进程占用** |
| Chrome 扩展 | Bridge 模式 | 扩展 ID `gbldofcpkknbggpkmbdaefngejllnief` |

取接入配置：

```bash
curl -s http://126.0.0.1:8787/v1/midscene-env
```

设成环境变量后即可用 `@midscene/web` 的 `AgentOverChromeBridge` 或 `midscene-test`。

### 4.2 静默：不要抢前台

后台标签页（不切到前台、不抢用户鼠标）：

```js
await agent.connectNewTabWithUrl(url, { activateTab: false })   // 新开后台标签页
await agent.page.setActiveTabId(Number.parseInt(String(id), 10), { activate: false })  // 绑定已有标签页
```

- `activate: false` 必须**显式传**。`undefined` 透传下去会落到 `connectTarget` 自己的缺省值 `true`（抢前台）—— 共享包 `defineBridgeSetup` 已把缺省改为 `?? false`，但自己写脚本时仍要显式传。
- `tabId` 必须是**数字**。传字符串会在后续所有调用上抛 `Invalid type: expected integer, found string`。

### 4.3 选标签页：不要取「第一个匹配」

同一个 URL 可能开着多个标签页（其中一份停在登录页）。`tabs.find(url => url.includes(...))` 取到的是**第一个**，很可能正是那张失效页，于是用例被绑到登录页，症状是「当前显示的是登录页面」。

用共享包的 `selectTab`（优先当前活动页），或显式挑：

```js
const tabs = await agent.getBrowserTabList()
const target = tabs.filter(t => String(t.url || '').includes('shrcn9ewk')).at(-1)
```

### 4.4 上传文件：直接注入 `input[type=file]`，**不要**走系统文件选择器

**这是本册最重要的一条：不要用 `aiAct` + `fileChooserAccept` 上传 FPK。** 那条路依赖视觉定位与系统文件选择器，在真实 NAS 上不可靠（2026-10-26 实测）。

正确做法是用共享包的 `dsh.uploadFile` 节点：Node 侧读文件 → base64 传入页面 → 页面内构造 `File` 塞进 `input[type=file]` → 派发完整事件序列。**零模型调用**，全确定性。

```yaml
- dsh.uploadFile:
    label: 注入 FPK 到「从电脑上传」
    # 用例用解析好的完整路径，不写死版本号
    path: ${fpkPath}
    accept: .fpk
    expectText: 未经验证应用的安全提示
```

为什么旧路径不能用——实测失败全部发生在**视觉与文件选择器**环节，与被测物无关：

| 失败形态 | 实测现象 |
| --- | --- |
| 模型限流 | `429 使用量已超出频率限制` → `502 额度已用尽`，上传步骤整体失败 |
| 扩展断连 | `Error: Connection lost, reason: client namespace disconnect`（上传步骤跑 4 分钟后） |
| 桥调用超时 | `Bridge call timeout after 30000ms: getBrowserTabList` |
| 重规划死循环 | `planning cycle limit (20) has been reached`（模型反复找桌面上的应用中心图标） |

界面上的**六个坑**（2026-11-12 / 2026-11-25 实测）：

1. **`upload_file` 作用于会打开选择器的元素会崩掉标签页**（`RESULT_CODE_KILLED_BAD_MESSAGE`，[issue #2310](https://github.com/ChromeDevTools/chrome-devtools-mcp/issues/2310)）。
   先断掉 `input.click()`（元素级 + `MutationObserver` 跟随新节点），同时解决「弹系统窗口」与「崩溃」——两者同源。
2. **必须点一次「从电脑上传」**。不点就注入，`input.files` 有值但应用不消费、不弹安全提示。点它会卸载对话框，所以要重开「手动安装」再注入。
3. **`display:none` 的元素取不到 uid**，而子元素无法自救（祖先 `none` 使整棵子树不渲染）。解法是只放开目标自己的容器——**同容器里还有一枚目录 input，必须单独藏掉**，否则两枚会一起露出来。
4. **不要改 `HTMLInputElement.prototype.click`**。那是全局劫持，补丁没恢复时 fnOS 自身逻辑静默失效、页面跳回 `/login`。
5. **只断 `input.click()` 拦不住系统文件对话框**——「从电脑上传」的 handler 自己还会调
   `input.showPicker()`。2026-11-25 实测：click 已断，点「从电脑上传」仍弹出 macOS 文件
   选择框。要给 `HTMLInputElement.prototype.showPicker` 也打空桩。

   **打桩后不要离开当前页面**：导航、刷新、SPA 重挂都会把原型还原成原生实现。
   设桩与「点从电脑上传」必须同一次执行完成（2026-11-25 实测踩到）。

   它和坑 4 不矛盾，区别在**改的是哪个方法**：

   | 方法 | 能不能打桩 | 原因 |
   | --- | --- | --- |
   | `click` | **不能**改原型 | fnOS 自己的按钮也走它；原型被劫持时 fnOS 逻辑静默失效、页面跳 `/login` |
   | `showPicker` | 可以改原型 | 只有「打开系统文件对话框」这一个用途；打桩后行为等于用户取消，不牵连别的逻辑 |

   实例级补丁（坑 1 那个 `el.click = () => {}`）更安全，但它跟随不到应用重挂的新节点，
   所以 `showPicker` 用原型级更省事——前提是它是**单一用途**的方法。
6. **不要点「请选择存储空间」下拉框**。它渲染时就有默认值（`combobox` 的 `value` 非空），
   直接走「从电脑上传」即可。主动展开再选会在真正安装前多触发一次存储校验，是纯粹的
   多余动作——2026-11-25 实测因此误操作一次。

完整六步与可复制代码见本文档 [§4.4.1](#_4-4-1-六步-断开-click-upload-file-注入)。

文件被接收的可观察证据：fnOS 立刻弹出「未经验证应用的安全提示」；随后 React 会**清空 input**（`files.length` 归 0），这是正常现象，不要据此判失败。

完整可执行用例见 `apps/fn-deepseek-harness/tests/e2e/cases/FNOS-013-nas-install-from-computer.yaml`。

### 4.4.1 六步：断开 click + upload_file 注入

**2026-11-12 实测，两轮复现。** 六步：

```js
// ① 先拦两层：input.click() 与宿主调起的系统文件选择器
const block = (el) => {
  if (el.__np) return
  el.__np = true
  el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation() }, true)
  el.click = () => {}
}
document.querySelectorAll('input[type="file"]').forEach(block)
new MutationObserver((ms) => {
  for (const m of ms) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue
    if (n.matches?.('input[type="file"]')) block(n)
    n.querySelectorAll?.('input[type="file"]').forEach(block)
  }
}).observe(document.body, { childList: true, subtree: true })

// ①b 「从电脑上传」的 handler 还会自己调 showPicker()，只断 click 拦不住。
//     两处都要打桩，否则点「从电脑上传」会弹系统文件对话框（2026-11-25 实测）。
const noPicker = () => {}
HTMLInputElement.prototype.showPicker = noPicker
// 注意：不要动 HTMLInputElement.prototype.click（见坑 4）。

// ⚠️ ①③ 必须在**同一次脚本执行**里完成，中间不要插别的工具调用。

// 桩是**页面级**的：导航、刷新、SPA 重挂都会把它重置回原生实现。实测踩过：
// 把「设桩」和「点从电脑上传」拆成两次执行、中间用真实鼠标点击打开应用中心，
// 点「从电脑上传」时 showPicker 已不是桩，系统文件对话框照样弹出来
// （2026-11-25，本该免掉的一步因此又出现）。

// ② 应用中心 → 手动安装
//    **不要点「请选择存储空间」下拉框**——它已有默认值，点它会在真正安装前
//    额外走一次存储校验（界面上表现为多一次加载）。直接进入 ③。

// ③ 点「从电脑上传」（已打桩，不弹系统窗口；对话框会被卸载，属正常）
// ④ 重开「手动安装」
// ⑤ 让目标可寻址：藏目录 input，放开目标容器 + 目标自身给 1px
dir.style.setProperty('display', 'none', 'important')
target.parentElement.style.setProperty('display', 'block', 'important')
target.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0.01'

// ⑥ upload_file 注入，再补派发事件
el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
el.dispatchEvent(new Event('input', { bubbles: true }))
el.dispatchEvent(new Event('change', { bubbles: true }))
```

判据：`input.files` 归 0（应用已接管）+ 出现「未经验证应用的安全提示」。

**必须一边操作一边看界面，不要只盯日志（强制）**。日志只在安装回调启动后才写入，而
「上传是否被应用接管」「安全提示是否出现」「向导是否打开」「进度跑到几成」这些状态
只存在于界面上。只轮询日志会得出「什么都没发生」的错误结论，然后重复上传——2026-11-19
实测踩到：安全提示一直在等「同意」，我却因为日志没有新记录而判定上传失败，反复重试。

每完成一步都要回读界面再决定下一步：

| 步骤 | 界面要看到 | 看不到时的含义 |
| --- | --- | --- |
| 注入后 | 「未经验证应用的安全提示」弹层 | 应用没接管，检查是否漏了点「从电脑上传」 |
| 点「同意」后 | 「安装 … 服务配置」向导 | 上传未生效，不要继续点 |
| 点「下一步」后 | 「更新中 NN%」进度条 | 安装没启动，此时日志通常还是空的 |
| 完成后 | 进度条消失、卡片回到「打开」 | 仍在「更新中」说明装完但服务在重启 |

结论要以**界面 + 版本 + 日志三处对齐**为准：`/var/apps/<app>/manifest` 的 `version`、
界面「已安装」卡片的版本、插件实际加载的版本一致，才算装上。

**四个坑，都是实测踩出来的**：

1. **`upload_file` 作用于会打开选择器的元素会崩掉标签页**（`RESULT_CODE_KILLED_BAD_MESSAGE`，见 [issue #2310](https://github.com/ChromeDevTools/chrome-devtools-mcp/issues/2310)）。断 `click()` 同时解决「弹系统窗口」与「标签页崩溃」——两者同源。
2. **必须点一次「从电脑上传」**。不点就注入，`input.files` 有值但应用不消费、不弹安全提示；补派发事件也无效。点它会卸载对话框，所以要重开。
3. **`display:none` 的元素取不到 uid**（不进无障碍树），而子元素无法自救（祖先 `none` 使整棵子树不渲染）。解法是**只放开目标元素的祖先容器**，同时把同容器里的目录 input 单独藏掉——两枚 input 在**同一个** `display:none` 容器里，不藏就会一起露出来。
4. **`click()` 补丁必须跟随节点重建**。切换来源会让应用重挂 input，旧节点上的实例补丁不跟随，所以要用 `MutationObserver`，或每次重挂后重装。**不要改 `HTMLInputElement.prototype`**：那是全局劫持，补丁没恢复时 fnOS 自身逻辑静默失效、页面跳回 `/login`。

**`DSH_FPK_DIR` 只放待装的那一个 FPK**。这个变量既是文件选择器的授权范围，也是
`${fpkDir}` 的来源；把整个仓库或下载目录指过去，等于把无关文件暴露给被测环境，也让
「装的是哪个包」变得不确定。做法是先建最小目录再拷入：

```bash
mkdir -p tmp/fpk-upload && cp apps/fn-deepseek-harness/fn-deepseek-harness.fpk tmp/fpk-upload/
```

### 4.4.2 在 NAS 上直接跑 `dsh plugin`：四个环境变量缺一不可

用 SSH 在 NAS 上执行 `dsh plugin --profile web add …` 时，**交互式登录会话与「应用自己的
运行环境」差四样东西**。少任何一样，命令都会走到错误的目录或以错误的方式失败，而报错信息
通常指向别处（"store location differs"、"permission denied"、装到 `/home/<user>/.dsh`），
极易被误判成权限或网络问题。

2026-11-18 实测：连续六次安装失败，全部收敛到这一组变量上。

```bash
DSH_HOME=/vol2/@apphome/fn-deepseek-harness
HOME=/vol2/@appshare/fn-deepseek-harness          # ← 最容易漏，见下
NPM_CONFIG_PREFIX=$DSH_HOME/.npm-global
NPM_CONFIG_CACHE=$DSH_HOME/.npm-cache
NPM_CONFIG_USERCONFIG=$DSH_HOME/.npmrc
PATH=/vol2/@appcenter/nodejs_v24/bin:$DSH_HOME/.npm-global/bin:$PATH
```

| 变量 | 缺失时的表现 | 为什么必须是这个值 |
| --- | --- | --- |
| `HOME` | `ERR_PNPM_UNEXPECTED_STORE` | pnpm 按 `$HOME/.local/share/pnpm/store` 推导 store；profile 的 `node_modules/.modules.yaml` 记录的是 `@appshare/<app>/...store/v11`，而 `HOME` 在安装回调里正是 `@appshare/<app>`。设成 `@apphome/<app>` 会推成 `@apphome/.../store`，两者不符，pnpm 直接拒绝安装 |
| `DSH_HOME` | 包装进 `/home/<user>/.dsh`，profile 完全没有变化 | 不设时 `dsh` 回落到 `$HOME/.dsh`，会新建一个空 profile |
| `PATH` 里的 node | `/usr/bin/env: 'node': No such file or directory` | 交互式 ssh 的 PATH 没有应用依赖；应用用 appcenter 下的 `nodejs_v24` |
| `PATH` 里的 pnpm | `spawn pnpm ENOENT` | `dsh` 内部 spawn pnpm 取 PATH；bin 在 `$DSH_HOME/.npm-global/bin` |

**权威来源是安装回调本身**，不是猜出来的：`/var/apps/<app>/cmd/install_callback` 顶部就写着
`DSH_HOME="${TRIM_PKGHOME}"`、`HOME="${TRIM_APPDEST_VOL}/@appshare/<app>"`、
`PNPM_STORE_DIR="${APP_HOME}/.local/share/pnpm/store"`。要确认某个环境的正确值，先读这几行。

```bash
# 自检：这两条必须相等，否则 pnpm 会拒绝安装
pnpm store path
grep storeDir "$DSH_HOME/profiles/web/node_modules/.modules.yaml"
```

**装完必须把属主交还应用用户。** 应用以专用用户运行（如 `fn-deepseek-harness`），而 ssh 登录
的是管理员账号；用管理员身份装出来的 `node_modules/*` 属主是管理员，**应用读不到**，界面上
插件版本会全部显示成 `—`，`installed` 接口还会报 `EACCES`。

```bash
chown -R fn-deepseek-harness:fn-deepseek-harness "$DSH_HOME/profiles/web"
```

**`dsh plugin` 不会把 `--store-dir` 传给它 spawn 的 pnpm。** 因此 `HOME` 是唯一能对齐 store 的
手段；不要试图通过 `pnpm config set store-dir` 在别处兜。若确实要绕开 `dsh` 直接装包，用
`pnpm add "--store-dir=<记录值>"`，但仍需 `HOME`/`DSH_HOME` 正确。

:::warning 这些是排查手段，不是安装路径
验收要求的功能安装仍走[应用中心](#_3-人工路径-界面上到底怎么点)与 [§4.4.1](#_4-4-1-六步-断开-click-upload-file-注入)。上面这套
命令只在**需要往 profile 装非发布版本的包**（定位版本判定问题、复现老版本行为）时使用；它
绕过安装回调，因此不会触发升级脚本，也不会更新应用目录。
:::

### 4.5 点击与坐标

- `aiLocate()` 返回的坐标**已归一化到 CSS 像素**，可直接用于点击。NAS 页面 `devicePixelRatio = 2`，截图宽 3840 而视口宽 1920。
- 但视觉模型偶尔会算出越界坐标（实测报 `coordinates [...] exceed normalized range [0, 1000]`），表现为动作被上游拒绝。多半是**导航步骤太重**：把「打开应用中心 → 找到应用」合并成一次 `aiAct`，比拆成 4~6 步更稳，也快得多（每一步都是一次模型调用，15–90 秒）。
- 小控件（行高 < 40px 的菜单项、页签、图标按钮）优先走**页面内 `element.click()`**（共享包的 `clickInPage` 节点）：稳定、零坐标偏差。实测药丸按钮真实位置 `(648, 893)`，而视觉定位落点曾是 `(2774, 1817)`——完全在视口外，`aiAct` 还自述「已成功点击」。

### 4.6 失败要如实报，不要静默通过

`javascript` 步骤里的 `throw` **不会让用例失败**：底层是 CDP `Runtime.evaluate`，页面异常被放进 `result.exceptionDetails` 返回而不转成错误。需要断言时用共享包的 `assertInPage` 节点（页面内精确判定 + Node 侧抛错传播，零模型调用、毫秒级），或 `aiAssert`。

### 4.7 不留痕

- **不得清除**被测站点的 Cookie / localStorage / sessionStorage / IndexedDB。被测页面是用户正在用的真实环境。
- 不得创建持久会话；需要切换会话的用例必须记住原会话并在收尾切回。
- 只删用例**自己建的**探针数据。
- 临时脚本只放 `tmp/`（git 忽略）。

---

## 5. 装完怎么验证

按「便宜 → 贵」排序，先用便宜的排除问题：

| 层次 | 检查 | 判据 |
| --- | --- | --- |
| 1. 文件层 | FPK 里有 `manifest`、`cmd/`、`app.tgz` | `tar -tzf <file>.fpk` |
| 2. 清单层 | FPK 里的 `published-dsh-plugins.json` | 项数与 `apps/fn-deepseek-harness/app/published-dsh-plugins.json` 一致 |
| 3. 界面层 | 应用中心详情页 | 版本号 = 目标版本、来源 = 手动安装 |
| 4. 模块图 | NAS 外壳 HTML 里的 `plugins/??` 引用 | 引用的插件集合与预期一致 |
| 5. 运行层 | 打开应用，界面正常 | 关键面板可打开、插件已加载 |
| 6. 日志层 | 应用日志无 `[ERROR]` | 无安装回调失败 |

> 读 NAS 外壳时注意：不要用 `[^"'&]*` 之类的字符类截断 —— `&` 会让匹配提前结束，**漏掉后面的插件**，得出「不包含 X」的错误结论。核对模块图要用完整的 `plugins/??` 引用块。

---

## 6. 排障表

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 「已安装相同或更高版本」 | 版本与 NAS 上相同或更旧 | `pnpm run version` 升版本后重新构建 |
| 安装回调报 `ENOENT ... bundled-dsh-plugins/@tnnevol/xxx.tgz` | 旧 profile 里 `file:` 引用了已不存在的插件归档（历史内置版残留；10.1.12 起升级不再自动移除任何清单外插件） | 见 6.1：在 DSH 插件管理页重装该插件或手动收敛 `file:` 引用 |
| 失败升级后 `/vol1/@appcenter/<app>/` 缺 `manifest`、`cmd/` | 失败升级留下的半损坏状态，后续升级不会补回 | 应用可运行但目录不完整；介意就卸载后重装 |
| 页面停在 fnOS 登录页 | NAS 会话掉线 | 重新登录（可能需要用户本人操作） |
| 点了「手动安装」没反应 | DSH 应用窗口盖住了桌面图标 | 先关掉应用窗口 |
| 模型报 `502` / `Connection error` | 上游模型瞬时故障 | 重试；flash 模型做长规划容易翻车，换更强的模型 |
| 上传步骤 `429` / `502 额度已用尽` | 视觉模型额度或频率限制 | 改用 `dsh.uploadFile`（§4.4，零模型调用） |
| 上传步骤 `Connection lost` / `Bridge call timeout` | 扩展断连或单次调用超 30 秒 | 同上改用 `dsh.uploadFile`；单次页面脚本不要长等 |
| 注入后不弹安全提示（`input.files` 却有值） | **没有先点一次「从电脑上传」**——应用要靠那一步才挂上 change 处理器。点完对话框会被卸载，重开后再注入（§4.4 坑 2） |
| 注入后不弹安全提示（来源已切） | 事件序列不完整，或注入到了目录 input | 补齐 `pointerdown → pointerup → click → input → change`；排除 `webkitdirectory` |
| 报「既无『手动安装』也无『应用中心』入口」 | 页面刚被导航回目标地址、SPA 还没渲染完 | 轮询等待（§4.4 事实 2），不要一次性查找 |
| 桥端口 `EADDRINUSE 126.0.0.1:3766` | 另一个会话/进程占着桥 | 先确认是谁的再决定是否接管；不要直接杀 |

### 6.1 升级不再清理清单外插件

自 FNOS-076（10.1.12）起，安装/升级回调**不再扫描或删除任何清单外的 `@tnnevol/*` 插件**：`remove_unsatisfiable_own_plugins` 与 helper 的 `orphan-own-plugins`、`dangling-bundled-own-plugins` 子命令均已移除。用户自行安装的自有插件与第三方插件原样保留（实现见 `apps/fn-deepseek-harness/app/scripts/install-callback-helper.mjs` 的 `published-plugins` 与回调脚本的 `install_published_dsh_plugins`）。

- 清单内插件仍按 `published-dsh-plugins.json` 新增、按版本更新；FPK 自带归档始终强制覆盖（先 `remove` 再 `add`，即使版本相同）。
- 清单内插件若还保留历史 `file:` spec（旧包归档或已不存在的内置归档），即使版本号与清单一致，也会按清单精确版本重新安装，避免悬空 `file:` 引用残留。
- 若仍遇到 `ENOENT ... bundled-dsh-plugins/@tnnevol/xxx.tgz`，说明是历史 `file:` 引用悬空：在 DSH 插件管理页重装该插件，或按 `dsh plugin --profile web add <包名>@<版本>` 手动收敛；应用升级不会再自动替用户移除插件。

---

## 7. 装完之后：提交上架申请

装机验证通过后，按[应用上架规范](../charter/app-listing-spec.md)准备材料并填写飞书表单。要点：

- **字段取值沿用历次提交**：在表单右上角「查看提交记录」里能看到上一条提交的完整取值（应用名称、开发者、发布者、微信昵称、上架类型），保持一致即可。首次提交时没有历史值，按规范给建议值。
- **版本号填 `manifest` 的 `version`**，并留意第 1 节的「三段式」规则与本项目四段 prerelease 的冲突；审核方若以「4 段式」打回，改填三段形式（与历次提交写法一致）。
- **表单是受控组件，只认真实键入**：直接改 DOM（`native setter`、`execCommand('insertText')`）只改可见文本，**不进表单状态**，提交时校验与入库拿到的仍是旧值 —— 会出现「界面上填好了，提交后是空的或旧值」。按标签名让模型定位还会把多个值串到同一个输入框。
- **提交后必须回读「我的提交记录」核对入库值**，不能只看页面提示「提交成功」。
- 若填错需要重来：点「再填一次」拿一张干净表单（控件数量与索引会变），并到提交记录里**删除或撤销**错误的那条 —— 否则审核方先看到脏数据。

---

## 8. 一页速查

```bash
# 取得 FPK（按平台选一个；两份都下时后面用 FPK 变量指代具体那一份）
gh release download v<版本号> --pattern "*-x86-*.fpk" --dir tmp/fpk-upload
FPK=tmp/fpk-upload/fn-deepseek-harness-x86-v<版本号>-dsh-<DSH 基线>.fpk

# 确认版本确实变了（对比 NAS 上已装版本）
tar -xzOf "$FPK" manifest | grep '^version'

# 桥与模型
curl -s http://126.0.0.1:8787/v1/midscene-env
lsof -iTCP:3766 -sTCP:LISTEN        # 只能有一个占用者

# 装完核对
tar -tzf "$FPK" | head              # 有没有 bundled-dsh-plugins/
tar -xzOf "$FPK" manifest | grep -E '^(version|platform)'
```

`*.fpk` 的通配写法在只有一份包时可用，但 FNOS-044 之后一个 Release 有 x86 与 arm 两份。`tar -xzOf dir/*.fpk manifest` 展开成两个路径后，tar **把第一个当归档、其余参数一律当成员名**：实测得到 `Not found in archive` 两条、什么都不输出——第二份包根本没被读，而不是「读到错的那份」。核对包内容一律先确定具体那一份。

| 记住这几句 | 为什么 |
| --- | --- |
| 版本不同才能装 | 相同版本被直接拒绝 |
| 上传用 `dsh.uploadFile`，不用 `fileChooserAccept` | 后者依赖视觉与系统选择器，实测不可靠 |
| 事件序列要完整 | 少了指针事件 fnOS 收不到文件 |
| 单次页面脚本别长等 | Bridge 单次调用上限 30 秒 |
| `activate: false` 要显式传 | 缺省会抢前台 |
| tabId 必须数字、且别取第一个匹配 | 分别是调用失败与「绑到登录页」 |
| DOM 直写不进城书状态 | 提交后是旧值 |
| 提交后回读提交记录 | 页面说成功不等于入库正确 |
