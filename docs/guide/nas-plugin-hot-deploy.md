---
title: 热替换 NAS 上的飞牛插件包
description: 只改 DSH 插件时，用 fnos-cli 直接替换 NAS 上已解压的插件文件并重启应用，把一轮验证从「打包整装 FPK + 应用中心五步交互」压缩到半分钟。开发迭代专用通道。
---

# 热替换 NAS 上的飞牛插件包

本册是**操作手册**。它解决一个具体问题：只改了 `plugins/dsh-fnos-plugin` 的内容，怎么最快看到它在真实 NAS 上的效果。

## 适用边界

| 用它 | 不用它 |
| --- | --- |
| 改插件的前端 / 宿主代码、样式、文案、多语言 | 改了应用壳、`manifest`、生命周期脚本 |
| 改完要立刻在真机看效果 | **发布前的最终验收** |
| 排一个只在真机复现的 bug | 改了依赖（`package.json` 的 `dependencies`） |

**它不是「装应用」的替代品。** 热替换跳过这些环节：

- `pnpm` 的依赖解析与安装（`install_callback` 做的那些）
- bundle 装配与 `dsh.profile.bundles` 的选择
- FPK 打包本身的校验（版本一致性、`bundled-dsh-plugins` 内容）

所以**发布前仍必须走一次完整的 [FPK 安装验收](nas-fpk-install.md)**。热替换能证明「代码是对的」，不能证明「装得上」。

> 这一条不是保守：`react-virtuoso` 未被内联那次，热替换下完全看不出问题——因为依赖早就装在 `node_modules` 里了，问题只在**全新安装**时暴露。

---

## 前置：fnos-cli 登录

用 Skill `fnos-cli` 的 package-local 启动器，不要依赖 PATH 里的同名命令：

```bash
node "<Skill 目录>/../npm/run.cjs" --version
```

### 首次登录或会话过期

```bash
node "<launcher>" --profile <profile> --host <nas-host> --scheme https \
  login --authorize-only --agent-name '<agent 名>'
```

- 返回 JSON 里的 `authorization_url` 交给用户，在浏览器登录并授权；
- 用户把**一次性 code** 发回；
- **同一个 profile、同一个执行主机、同一个配置环境**下执行兑换：

```bash
node "<launcher>" --profile <profile> --host <nas-host> --scheme https \
  login --code '<code>'
```

成功判据是 `token_persisted: true` 与 `authorization_pending: false`。随后做一次只读验证：

```bash
node "<launcher>" --profile <profile> --host <nas-host> --scheme https \
  app status fn-deepseek-harness
```

### 两处易错

**① 不要用 `FNOS_CLI_CONFIG_DIR` 把配置指到项目目录。**
那会让授权绑定到一个临时设备 id，`login --code` 与后续请求用的却是默认目录里的另一套状态，表现为反复 `Operation not permitted` 或「登录了但读不到」。配置就走默认位置。

**② 令牌写入默认配置目录与 macOS Keychain，需要完整文件权限。**
沙箱只允许写工作区时，`login` 会报 `Operation not permitted (os error 1)`。运行时按需提升权限，而**不是**改写配置目录位置。

---

## 目标位置

插件在 NAS 上只有一处是**真正被加载**的：profile 里解压后的目录。

```text
/vol2/@apphome/fn-deepseek-harness/profiles/web/node_modules/@tnnevol/dsh-fnos/
├── lib/client.js     前端产物（改动最频繁）
├── lib/index.js      宿主产物
├── lib/style.css     样式
├── lib/assets/       静态资源
├── locale/           多语言
└── package.json      版本号
```

`profiles/web/package.json` 的依赖声明指明了它的来源：

```json
"@tnnevol/dsh-fnos": "file:/vol2/@appcenter/fn-deepseek-harness/bundled-dsh-plugins/@tnnevol/dsh-fnos.tgz"
```

**改 `bundled-dsh-plugins` 里的 `.tgz` 没有用**——那只在重新安装时被解压。要影响运行中的插件，改的是上面那个已解压目录。

> `profiles/web` 是 profile 名。换 profile 就换目录，多个 profile 各自独立。

---

## 四步

### 1. 构建

```bash
pnpm turbo run build --filter=@tnnevol/dsh-fnos
```

产物在 `plugins/dsh-fnos-plugin/lib/`。

**确认产物真的是新的**——Turbo 会命中缓存：

```bash
grep -c "<本轮新增的某个标识符>" plugins/dsh-fnos-plugin/lib/client.js
```

缓存骗人的场景真实发生过：`FULL TURBO` 秒过，但产物里没有刚写的代码。加一个只在最新提交里出现的字符串做校验，比看构建日志可靠。

### 2. 上传替换

`--overwrite` 的合法值是 `skip | replace | rename`，**不是** `true`：

```bash
node "<launcher>" --profile <profile> --host <nas-host> --scheme https \
  file upload "<目标目录>/lib" plugins/dsh-fnos-plugin/lib/client.js \
  --overwrite replace --yes
```

同一方式替换 `lib/index.js`、`lib/style.css`，以及顶层 `package.json`（版本号变了才需要，但建议一起传，否则卡片显示的还是旧版本）。

成功返回 `Uploaded <绝对路径>`。

### 3. 重启应用

```bash
node "<launcher>" --profile <profile> --host <nas-host> --scheme https \
  app restart fn-deepseek-harness --yes
```

返回 `Restarted app-center app fn-deepseek-harness`。

**必须重启，`setBundleEnabled` 代替不了。** 实测（2026-11-27）：

| 做法 | 结果 |
| --- | --- |
| 上传文件后调 `setBundleEnabled(name, true)`（已启用） | **返回 `ok`，但行为没变**，模块仍是内存里那份 |
| `app restart` | 生效 |

原因在 `plugin-manager` 的 `reload()`：它调 `hmr.reconcileProfile()`，而后者只在**模块被记录为 stale 且可替换**时才重新加载。一个**已启用**的插件没有被 dispose，模块留在内存里，单次 enable 不会把它踢掉。

那「先停用再启用」呢？理论上会 dispose 再重新 import。但这条路对**本插件**不可行：

- 停用后它注册的 HTTP 路由随之消失，那个「启用」请求再也发不出来；
- DSH 官方的插件管理界面（设置 → 内置插件）只列**内置**插件，不列 profile 装的 bundle，派不上用场。

所以 `app restart` 是当前唯一可靠的方式。它重启的是**应用进程**，不是重装应用——相比打包 FPK + 应用中心五步，仍然快一个数量级。

### 4. 验证

等约 40 秒让服务起来，然后：

1. 打开 `http://<nas-host>:<port>/app/fn-deepseek-harness/`；

   > **应用在 fnOS 桌面里以 iframe 打开。** 直接访问
   > `https://<nas-host>/app/fn-deepseek-harness/` 会被重定向回桌面，正确路径是
   > 先登录桌面、点应用图标，然后对那个 iframe 取内容。它与桌面同源，脚本里
   > `iframe.contentDocument` 可直接读——顶层 `document` 查不到插件 DOM，容易
   > 误判成「插件没加载」。
   >
   > **重启后直接打开这个地址可能返回 `invalid token`，或整个 fnOS 桌面回 401。**
   > 前者是 DSH 的 token 随进程重启变了，从 fnOS 桌面点应用图标进入即可；后者是
   > fnOS 自己的登录态过期，需要重新登录。
   > 只想确认 host 侧结果时，可以在 NAS 上直接请求接口（token 见
   > `/var/log/apps/fn-deepseek-harness.log` 的 `dsh web:` 那行）：
   >
   > ```bash
   > curl -s "http://127.0.0.1:3080/<接口>?token=<token>"
   > ```

2. 确认侧栏底部「飞牛 OS」入口在（不在说明 client 插件整个没加载）；
3. 在页面控制台确认没有 `Unsupported Web shortcut` 之类的插件级报错；
4. 针对本轮改动做具体验证。

等不到入口时先看应用日志，而不是盲目再传一遍。

---

## 一轮的耗时

| 步骤 | 约 |
| --- | --- |
| 构建（有缓存） | 3 秒 |
| 上传 4 个文件 | 5 秒 |
| 重启 + 等服务 | 45 秒 |
| **合计** | **约 1 分钟** |

对比完整 FPK 通道（打包 2~3 分钟 + 应用中心五步交互）——只改插件时不值得。

---

## 排障

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `invalid overwrite mode 'true'` | `--overwrite` 只收 `skip/replace/rename` | 用 `replace` |
| `Operation not permitted (os error 1)` | 默认配置目录 / Keychain 不可写 | 提升执行权限，**不要**改 `FNOS_CLI_CONFIG_DIR` |
| `saved proxy session is required` | 该 profile 还没登录 | 走上面的授权流程 |
| 替换后行为没变 | 没重启（单次 `setBundleEnabled` 不重载模块），或 Turbo 缓存给了旧产物 | `app restart` + 用标识符校验产物 |
| 入口消失、页面空白 | 前端产物有外部依赖未内联 | 看 `tsdown.config.ts` 的 `alwaysBundle`；这类问题只有全新安装才暴露，需走 FPK 通道复验 |
| 卡片版本号还是旧的 | 只换了 `lib/`，没换 `package.json` | 一起传 |

---

## 与完整安装通道的关系

```text
改插件 ──► 热替换通道 ──► 真机行为验证        （快，日常用）
                │
                └──► 发布前：FPK 安装通道 ──► 装得上 + 装对了  （慢，每次发布必走）
```

热替换是**开发手段**，FPK 安装是**验收手段**。两者不互相替代。