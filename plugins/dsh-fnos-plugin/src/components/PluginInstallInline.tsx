/**
 * 卡片内联的安装/更新进度条（**不含日志**）。
 *
 * ## 职责边界
 *
 * 这里只表达三件事：正在装、装好了、装失败了。**日志不在这里显示** ——
 * 它由任务日志浮层（右下角，实时滚动）与运行日志中心（全量历史，可搜可导出）
 * 承担。两者同源，卡片不再保存整份日志。
 *
 * 为什么删掉原来的可展开日志区：
 *
 * - **信息重复**：同一份 pnpm 输出在卡片、浮层、日志中心各存一份，三处可能不同步；
 * - **高度抖动**：安装输出长度不可预期，展开会把下面的卡片顶走；
 * - **留不住**：卡片随列表刷新卸载，日志跟着没了，而日志中心不会。
 *
 * ## 为什么不再用弹框
 *
 * 弹框会「弹中弹」（配置弹框里再叠一层）、挡住列表、关掉即失——这三点内联进度条
 * 都能避开，因此保留内联形态、只把日志移出去。
 *
 * @module dsh-fnos/components/PluginInstallInline
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { IconifyIcon } from './IconifyIcon.tsx'
import { cancelPluginInstall, fetchInstallLog, fetchInstallState, startPluginInstall } from '../client/services/gateway-proxy-client.ts'
import type { FnosLocaleKey } from '../client/locales.ts'
import { logPanelStore } from '../client/log-panel-store.ts'
import { levelOfInstallLine } from '../client/log-line-level.ts'
import { reconcileInstallSlot, taskStore, useTaskSlot } from '../client/task-store.ts'

type Translate = (key: FnosLocaleKey) => string

/** 拉日志的间隔（毫秒）。与弹框版一致。 */
/**
 * 取消请求的重试参数。
 *
 * `updateBundle` 先移除旧版本再安装新版本，`requestId` 只在「安装」阶段才在宿主
 * 登记。移除阶段通常几秒，所以窗口留 10 秒；间隔 400ms 既能尽快抓住登记完成的
 * 那一刻，又不会把宿主刷成十几条并发请求。
 */
const CANCEL_RETRY_INTERVAL_MS = 400
const CANCEL_RETRY_WINDOW_MS = 10_000

const LOG_POLL_MS = 800

/** 组件参数。 */
export interface PluginInstallInlineProps {
  readonly name: string
  /**
   * 这次是更新而不是首次安装。
   *
   * 只影响任务浮层的标题（「更新插件」 vs 「安装插件」）——同一个 `dsh plugin add`
   * 命令承担两件事，但对用户而言是两种操作。
   */
  readonly isUpdate: boolean
  readonly t: Translate
  /** 结束时回调；`ok` 表示是否成功。 */
  readonly onSettled: (ok: boolean) => void
  /** 用户收起这一块（成功后自动收，失败由用户决定）。 */
  readonly onDismiss: () => void
}

/**
 * 卡片内的安装进度条 + 可展开日志。
 * @param props - 组合后的 props。
 * @param props.name - 包名。
 * @param props.isUpdate - 是否为更新。
 * @param props.t - 翻译函数。
 * @param props.onSettled - 结束回调。
 * @param props.onDismiss - 收起回调。
 * @returns 内联进度与日志。
 */
export function PluginInstallInline({ name, isUpdate, t, onSettled, onDismiss }: PluginInstallInlineProps): React.ReactNode {
  /**
   * 运行态放模块级 store：弹框关闭会卸载本组件，`useState` 随之归零，重开时
   * 按钮又回到「安装」而宿主侧可能还在装。
   */
  const task = useTaskSlot('plugin-install')
  const status = task.running ? 'running' : task.outcome === 'ok' ? 'succeeded' : task.outcome === 'failed' ? 'failed' : 'running'
  const error = task.error
  /**
   * 「正在取消」只影响这一颗按钮的态。
   *
   * 放 `useState` 而不是 store：取消是一次瞬时交互，弹框关掉后重新打开时这次
   * 取消早就有结论了，没必要跨卸载保留。
   */
  const [cancelling, setCancelling] = useState(false)
  /**
   * 取消已受理，正在等宿主真正停下来。
   *
   * 与 `cancelling` 分开：那个表示「取消请求在飞」，请求一到就结束；这个表示
   * 「已经开始收尾了」。中间那段宿主还在 abort pnpm、还原 profile 文件，按钮
   * 若在这时就恢复可点，用户会以为没取消成、再点一次。
   */
  const cancelRequestedRef = useRef(false)
  const offsetRef = useRef(0)

  /**
   * 拉一段增量日志并推进任务浮层。
   *
   * 日志不再存在本组件里：它进任务浮层与运行日志中心，卡片只保留进度与结果。
   * 偏移量仍需保留——接口按字节增量返回。
   */
  /** 本次运行的标识；取消时用它定位。 */
  const requestIdRef = useRef<string | undefined>(undefined)

  /**
   * 拉日志的重入锁。
   *
   * 定时器每 800ms 拉一次，而安装结束时还会**再拉一次**取最后几行——两者可能并发。
   * `offsetRef` 要等响应回来才推进，于是并发的第二次会读到**同一段**文本并把那些
   * 行再追加一遍：真机上表现为「更新完成：0.4.8 → 0.4.9」重复出现两次。
   *
   * 用 ref 而不是 state：它只是同一帧内的互斥，不需要触发渲染。
   */
  const pullingRef = useRef(false)

  const pull = useCallback(async (): Promise<void> => {
    if (pullingRef.current) return
    pullingRef.current = true
    try {
      const next = await fetchInstallLog(offsetRef.current)
      if (next.text === '') return
      offsetRef.current = next.offset
      for (const line of next.text.split('\n')) {
        if (line.trim() !== '') logPanelStore.append(levelOfInstallLine(line), line)
      }
    } finally {
      pullingRef.current = false
    }
  }, [])

  /*
    挂载时先用宿主状态校准一次。

    store 是浏览器侧的记忆，宿主才是事实来源：宿主重启、或安装在本卡片卸载
    期间结束时，store 里可能还挂着「正在跑」。不校准的话按钮会永久转圈。
  */
  useEffect(() => {
    void reconcileInstallSlot('plugin-install', fetchInstallState)
  }, [])

  useEffect(() => {
    let cancelled = false
    /* 新一轮任务：浮层整体替换内容并展开。 */
    taskStore.begin('plugin-install', name)
    /*
      **安装与更新的来源标签分开。**

      两者走同一条代码路径，但日志里标成 `[install]` 会让人以为「又装了一遍」；
      升级覆盖已有版本，标成 `[upgrade]` 才与「0.4.8 → 0.4.9」这件事对得上。
    */
    logPanelStore.beginTask({
      feature: isUpdate ? 'upgrade' : 'install',
      title: `${t(isUpdate ? 'pluginUpdateTask' : 'pluginInstallTask')} ${name}`,
    })
    const timer = setInterval(() => { void pull() }, LOG_POLL_MS)
    /*
      **每次安装一个运行标识。**

      官方 `cancelInstall` 按它取消而不是按包名——同一个包可能先后装好几次，按名字
      会误伤后一次。标识在客户端生成、随安装请求提交，取消时原样带回。
    */
    const requestId = crypto.randomUUID()
    requestIdRef.current = requestId

    void startPluginInstall(name, requestId).then(async (result) => {
      // 结束时再拉一次：最后几行可能在关闭轮询之后才落盘。
      await pull()
      /*
        **收尾状态一定要写，`cancelled` 只挡 UI 回调。**

        组件可能在安装期间被卸载（用户关掉弹框）。此前的写法是 `cancelled` 为真
        就整个 return——`logPanelStore.finish()` 也一起被跳过，于是任务浮层永远
        停在「执行中」的蓝色脉冲点，即便日志里早已写着「安装成功」。

        浮层与 `taskStore` 都在模块作用域里，卸载后仍可安全写入。
      */
      const ok = result.status === 'succeeded'
      if (result.error !== undefined) logPanelStore.append('error', result.error)
      logPanelStore.finish(ok ? 'ok' : 'failed')
      taskStore.finish('plugin-install', ok ? 'ok' : 'failed', result.error)
      clearInterval(timer)
      /* 任务真正结束：取消按钮的禁用态到这里才放开。 */
      cancelRequestedRef.current = false
      setCancelling(false)
      if (!cancelled) onSettled(ok)
    }).catch((cause: unknown) => {
      const message = cause instanceof Error ? cause.message : String(cause)
      logPanelStore.append('error', message)
      logPanelStore.finish('failed')
      taskStore.finish('plugin-install', 'failed', message)
      clearInterval(timer)
      if (!cancelled) onSettled(false)
    })

    return () => { cancelled = true; clearInterval(timer) }
  }, [name, pull, onSettled, t])

  /*
    成功自动收起（延迟一点让用户看到绿条），失败**常驻**——失败需要用户处理，
    自动消失等于把问题藏起来。
  */
  useEffect(() => {
    if (status !== 'succeeded') return
    const timer = setTimeout(onDismiss, 3000)
    return () => { clearTimeout(timer) }
  }, [status, onDismiss])

  /*
    文案区分安装与更新：同一个进度条，用户要知道自己在等哪种操作。
    「正在更新」比「安装中」更准确地描述了覆盖已有版本这件事。
  */
  const statusText = status === 'running'
    ? t(isUpdate ? 'installStatusUpdating' : 'installStatusRunning')
    : status === 'succeeded' ? t('installStatusSucceeded') : t('installStatusFailed')

  /**
   * 取消本次运行。
   *
   * 走官方 `cancelInstall`：它会中止 pnpm 并按自己的事务语义还原 profile 文件。
   * `too-late` 表示已进入收尾阶段，改不动了——那时如实提示比假装成功好。
   */
  const cancel = useCallback(async (): Promise<void> => {
    const id = requestIdRef.current
    if (id === undefined || cancelling) return
    setCancelling(true)
    try {
      /*
        **宿主可能还没接管这次运行——要重试，不能让用户点第二次。**

        `updateBundle` 在启用 HMR 时先 `removeBundle`（移除旧版本）**再**
        `installBundle`，而 `requestId` 只在后者注册。于是在「移除」那几秒里
        `cancelInstall` 查不到它，返回 `not-running`：用户点了取消、按钮复位、
        日志没有任何反应，只能再点一次才有用。

        官方 UI 用 `waitingForStart` 标记，并在宿主的 `installing` 事件到达时自动
        重发（见 `manager-store` 的 `sendCancellation` 与 `installProgress`）。我们
        没订阅那条事件流，所以改成主动轮询：只要任务还在跑就继续尝试，直到宿主
        接管（`cancelled`）、进入收尾（`too-late`）或超时。
      */
      const deadline = Date.now() + CANCEL_RETRY_WINDOW_MS
      for (;;) {
        const result = await cancelPluginInstall(id)
        if (result.status === 'cancelled') {
          /*
            **不在这里收尾。**

            官方 `cancelInstall` 返回 `cancelled` 时，pnpm 已退出、profile 已还原，
            但 `updateBundle` 的 promise 还要再走一段才 resolve（我们据此写
            「已取消」与最终状态）。这期间按钮必须保持禁用态——它在等宿主，不是
            在等这个请求。

            `cancelling` 由「任务结束」收尾（见下面 effect 里的 `setCancelling(false)`）。
          */
          cancelRequestedRef.current = true
          logPanelStore.append('info', t('installCancelled'))
          return
        }
        if (result.status === 'too-late') {
          /* 进入收尾，改不动了：把按钮还回去，让用户知道这不是「已取消」。 */
          logPanelStore.append('warn', t('installCancelTooLate'))
          setCancelling(false)
          return
        }
        /*
          `not-running`：宿主还没开始（移除阶段）——只要任务仍在跑就再试。
          任务已经停下、或窗口用尽时收手，避免按钮永远转圈。
        */
        const stillRunning = taskStore.getSnapshot().slots['plugin-install'].running
        if (!stillRunning || Date.now() >= deadline) {
          logPanelStore.append('warn', t('installCancelTooLate'))
          setCancelling(false)
          return
        }
        await new Promise(resolve => setTimeout(resolve, CANCEL_RETRY_INTERVAL_MS))
      }
    } catch (cause) {
      logPanelStore.append('error', cause instanceof Error ? cause.message : String(cause))
      setCancelling(false)
    }
  }, [cancelling, t])

  return (
    <div className={`dsh-fnos-install-inline dsh-fnos-install-inline--${status}`}>
      <div className="dsh-fnos-install-inline-bar">
        {/*
          状态用**图标 + 文字 + 颜色**三重表达，不只靠颜色：色盲用户也要能分辨
          成功与失败。
        */}
        <span className="dsh-fnos-install-inline-icon" aria-hidden="true">
          <IconifyIcon name={
            status === 'running' ? 'lucide:loader' : status === 'succeeded' ? 'lucide:circle-check' : 'lucide:circle-x'
          } />
        </span>
        <span className="dsh-fnos-install-inline-text">{statusText}</span>
        {status === 'running'
          ? (
            /*
              **运行中给「取消」文字按钮，不给关闭叉。**

              这里原先什么都不渲染：用户看着进度条却没有中途退出的手段，只能等它
              跑完或关掉整个弹框（而关掉弹框并不会中止安装）。取消走官方
              `cancelInstall`，它会真正中止 pnpm 并还原 profile。

              用文字而不是图标：取消是有后果的动作，不该只靠一个图形让人猜。
            */
            <button
              type="button"
              className="dsh-fnos-install-inline-cancel"
              disabled={cancelling}
              onClick={() => { void cancel() }}
            >
              {cancelling ? <span className="dsh-fnos-install-inline-spin" aria-hidden="true"><IconifyIcon name="lucide:loader" /></span> : null}
              {t('pluginUpdateCancel')}
            </button>
          )
          : (
            <button type="button" className="dsh-fnos-install-inline-close" aria-label={t('close')} onClick={onDismiss}>
              <IconifyIcon name="lucide:x" />
            </button>
          )}
      </div>
      {error === undefined ? null : <p className="dsh-fnos-install-inline-error">{error}</p>}
    </div>
  )
}
