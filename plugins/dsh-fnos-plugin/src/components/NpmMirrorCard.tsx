import { notifyFailure, notifySuccess } from '../client/notify.ts'
/**
 * 「npm 镜像管理」卡片：检测 nrm、列出加速源、切换当前源。
 *
 * ## 未安装时不代装
 *
 * 安装 nrm 是 `npm i -g`（全局写入用户的 node_modules）。这种跨项目的改动不该
 * 由应用替用户决定，界面给出命令、用户自己执行，然后重新检测。
 *
 * ## 为什么列全部源而不是只给推荐
 *
 * nrm 的源列表是用户自己维护的（他可以 `nrm add`）。界面照着 `nrm ls` 输出展示
 * 才和他的环境一致；替他筛「推荐几个」会让自定义的源消失。
 *
 * @module dsh-fnos/components/NpmMirrorCard
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { DshButton, DshEmpty } from '@tnnevol/dsh-semi-ui'
import type { FnosLocaleKey } from '../client/locales.ts'
import { logPanelStore } from '../client/log-panel-store.ts'
import { levelOfInstallLine } from '../client/log-line-level.ts'
import { taskStore, useTaskSlot } from '../client/task-store.ts'
import { ToolboxSection, ToolboxSectionSkeleton } from './ToolboxSection.tsx'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'
import { fetchNpmMirrorStatus, installNrm, switchNpmMirror, uninstallNrm, type NpmMirrorStatus } from '../client/services/npm-mirror-client.ts'
import { fetchInstallLog } from '../client/services/gateway-proxy-client.ts'

type Translate = (key: FnosLocaleKey) => string

/** 组件参数。 */
export interface NpmMirrorCardProps {
  readonly t: Translate
}

/**
 * npm 镜像管理。
 * @param props - 组合后的 props。
 * @param props.t - 翻译函数。
 * @returns 卡片元素。
 */
export function NpmMirrorCard({ t }: NpmMirrorCardProps): React.ReactNode {
  const [status, setStatus] = useState<NpmMirrorStatus>()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string>()
  /**
   * 安装/卸载的运行态放在**模块级 store**，不用组件内 `useState`。
   *
   * 飞牛设置弹框一关，这张卡片整棵卸载，`useState` 随之归零；重开时按钮又回到
   * 「安装」，看起来像根本没执行过——而宿主侧命令可能还在跑。放到 store 后重挂载
   * 能读回来。
   */
  const task = useTaskSlot('nrm')
  const installing = task.running
  /** 安装失败的原因（成功时清空）。 */
  const [installError, setInstallError] = useState<string>()
  /** 上一次是否是失败：由 store 记，重挂载后仍然成立。 */
  const failed = task.outcome === 'failed' 
  /**
   * 正在拉取，避免并发重复消费同一段日志。
   *
   * 定时器与结束时的补拉会同时触发：两次 `pull` 读到同一个 `offset`，同一段
   * 文本被追两遍——日志中心里每行出现两次就是这么来的。
   */
  const pullingRef = useRef(false)

  /**
   * 日志轮询的字节偏移。
   *
   * 日志内容本身不再存在本组件的 state 里——它进任务日志浮层与运行日志中心，
   * 卡片只保留「装/没装/失败」这三个必要状态。这里仍要偏移量，因为轮询接口
   * 按字节增量返回。
   */
  const logOffsetRef = useRef(0)
  const [error, setError] = useState<string>()

  const load = useCallback(async () => {
    setLoading(true)
    setError(undefined)
    setInstallError(undefined)
    try {
      setStatus(await fetchNpmMirrorStatus())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  /*
    已装好就把上一次的失败标记清掉。

    否则「上次安装失败、这次在别处装上了」会让卡片一直显示「重新安装」，
    与实际状态矛盾。
  */
  useEffect(() => {
    /*
      只在「上次失败、但现在确实装好了」时清——这是两者矛盾的情形。

      `outcome === 'ok'` 不清：那是刚装成功的正常结果，清掉反而看不出「刚做过
      什么」。成功后按钮本来也不显示「重新安装」。
    */
    if (status?.available === true && task.outcome === 'failed' && !task.running) taskStore.clear('nrm')
  }, [status?.available, task.outcome, task.running])

  /**
   * 安装 nrm：`npm i -g nrm`，过程实时展示日志。
   *
   * 安装要几十秒，只显示一个「正在安装…」用户无法判断是在下载还是卡住了。
   * 日志与「插件安装」共用同一个文件与 offset 增量接口，不另建一套。
   */
  const install = useCallback(async () => {
    taskStore.begin('nrm')
    setInstallError(undefined)
    logOffsetRef.current = 0

    /*
      日志走任务浮层：开始一轮新任务，随后每拉到一段就追加。

      同一行由 `logPanelStore.append` 同时写进运行日志中心，因此卡片不必再
      保存整份日志，也不必再提供「复制」——需要全文时去日志中心导出。
    */
    logPanelStore.beginTask({ feature: 'mirror', title: t('mirrorInstallTask') })

    const pull = async (): Promise<void> => {
      if (pullingRef.current) return
      pullingRef.current = true
      try {
        const next = await fetchInstallLog(logOffsetRef.current, 'mirror')
        if (next.text === '') return
        logOffsetRef.current = next.offset
        for (const line of next.text.split('\n')) {
          if (line.trim() !== '') logPanelStore.append(levelOfInstallLine(line), line)
        }
      } finally {
        pullingRef.current = false
      }
    }

    const timer = setInterval(() => { void pull() }, 800)

    try {
      await installNrm()
      // 结束时再拉一次：最后几行可能在停止轮询之后才落盘。
      await pull()
      await load()
      logPanelStore.finish('ok')
      taskStore.finish('nrm', 'ok')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setInstallError(message)
      logPanelStore.append('error', message)
      logPanelStore.finish('failed')
      taskStore.finish('nrm', 'failed', message)
    } finally {
      clearInterval(timer)
    }
  }, [load, t])

  /**
   * 卸载 nrm：`npm uninstall -g nrm`。
   *
   * 与安装同一套日志链路——写 `mirror-log.txt` 并推进任务浮层，所以卡片上不必
   * 再显示日志框；用户看浮层或日志中心即可。
   */
  const uninstall = useCallback(async () => {
    taskStore.begin('nrm')
    setInstallError(undefined)
    logOffsetRef.current = 0
    logPanelStore.beginTask({ feature: 'mirror', title: t('mirrorUninstallTask') })

    const pull = async (): Promise<void> => {
      if (pullingRef.current) return
      pullingRef.current = true
      try {
        const next = await fetchInstallLog(logOffsetRef.current, 'mirror')
        if (next.text === '') return
        logOffsetRef.current = next.offset
        for (const line of next.text.split('\n')) {
          if (line.trim() !== '') logPanelStore.append(levelOfInstallLine(line), line)
        }
      } finally {
        pullingRef.current = false
      }
    }

    const timer = setInterval(() => { void pull() }, 800)
    try {
      await uninstallNrm()
      await pull()
      await load()
      logPanelStore.finish('ok')
      taskStore.finish('nrm', 'ok')
      notifySuccess(t('mirrorUninstalled'))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setInstallError(message)
      logPanelStore.append('error', message)
      logPanelStore.finish('failed')
      taskStore.finish('nrm', 'failed', message)
    } finally {
      clearInterval(timer)
    }
  }, [load, t])

  const switchTo = useCallback(async (name: string) => {
    setBusy(name)
    try {
      await switchNpmMirror(name)
      await load()
      setError(undefined)
      notifySuccess(t('mirrorSwitched'))
    } catch (cause) {
      notifyFailure(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(undefined)
    }
  }, [load, t])

  return (
    <ToolboxSection
      id="dsh-fnos-mirror-title"
      title={t('mirrorTitle')}
      badge={!loading && error === undefined && status?.version !== undefined
        ? <span className="dsh-fnos-installed-badge">{`nrm ${status.version}`}</span>
        : undefined}
      action={(
        <>
        {/*
          「安装」放**右侧**，与「修复插件安装异常」那张卡一致：一列卡片里动作都在
          右边缘，视线不用来回跳。

          未安装时只有一个按钮，原先它掉在标题下面自成一行；移到头部右侧后，这一块
          与其它卡片是同一种排布。
        */}
        {!loading && error === undefined && status !== undefined && !status.available ? (
          <DshButton
            htmlType="button"
            theme="solid"
            type="primary"
            loading={installing}
            onClick={() => { void install() }}
          >
            {/* 失败过就说「重新安装」——「安装」会让人以为上次根本没执行。 */}
            {installing ? t('mirrorInstalling') : failed ? t('mirrorReinstall') : t('mirrorInstall')}
          </DshButton>
        ) : null}
        {/*
          已安装时给「卸载」。

          装得上去不掉，用户只能去终端手动处理——而这个界面已经承担了安装。
          用 borderless 弱化：它是退路，不是主路径，不该与「切换」抢注意力。
        */}
        {!loading && error === undefined && status?.available === true ? (
          <DshButton
            htmlType="button"
            theme="borderless"
            type="tertiary"
            loading={installing}
            onClick={() => { void uninstall() }}
          >
            {t('mirrorUninstall')}
          </DshButton>
        ) : null}
        </>
      )}
    >
      {/*
        **未就绪时只给骨架。**

        原先这里是一行「检测中…」文字，而下面「未安装」那一块仍照常渲染——用户同时
        看到「检测中」和「安装」按钮，等于在状态未知时就给了结论。现在整个主体换成
        骨架，既不出现「安装」也不出现镜像列表，加载完成才落到真实状态。
      */}
      {loading ? <ToolboxSectionSkeleton rows={3} label={t('mirrorLoading')} /> : null}
      {!loading && error === undefined && status !== undefined && !status.available ? (
        <DshEmpty
          className="dsh-fnos-authorized-empty"
          image={<FnosEmptyIllustration size={96} />}
          description={`${t(status.reason === 'nrm-not-installed' ? 'mirrorNrmMissing' : 'mirrorNrmFailed')}${status.error ?? ''}`}
        />
      ) : null}

      {/*
        未安装：只给一个「安装」按钮，不解释。

        安装 nrm 是 `npm i -g`（全局写入、跨项目生效）。这类跨项目的改动不该由
        应用替用户决定，所以不代装——但也不必把命令、原因、刷新串成一段话：
        按钮点下去就是执行「安装 nrm 并刷新状态」，用户不需要先读懂它。
        装了之后这一块整块消失，直接展示镜像列表。
      */}
      {!loading && error === undefined && status !== undefined && !status.available && installError !== undefined ? (
        <div className="dsh-fnos-mirror-missing">
          <pre className="dsh-fnos-mirror-error">{installError}</pre>
        </div>
      ) : null}

      {/* 已安装：列出全部源，当前源高亮，其余可切换。 */}
      {!loading && error === undefined && status?.available === true && status.mirrors.length > 0 ? (
        <ul className="dsh-fnos-mirror-list">
          {status.mirrors.map(mirror => (
            <li key={mirror.name} className={`dsh-fnos-mirror-item${mirror.current ? ' dsh-fnos-mirror-item--current' : ''}`}>
              <div className="dsh-fnos-mirror-item-main">
                <span className="dsh-fnos-mirror-name">{mirror.name}</span>
                <code className="dsh-fnos-mirror-registry" title={mirror.registry}>{mirror.registry}</code>
              </div>
              {mirror.current ? (
                <span className="dsh-fnos-installed-badge dsh-fnos-installed-badge--ok">{t('mirrorCurrent')}</span>
              ) : (
                <DshButton
                  htmlType="button"
                  size="small"
                  theme="light"
                  type="primary"
                  /*
                    **切换中只给 `loading`，不给 `disabled`。**

                    `disabled` 会先把按钮压成灰色不可点态，把 `loading` 的转圈
                    一起压掉——用户看到的是「按钮坏了」。而"别的源正在切换"这一
                    情况并不需要禁掉本行：`loading` 已经拦住重复点击，其余行保持
                    正常外观即可（真被点到也会被 `busy` 判据忽略）。
                  */
                  loading={busy === mirror.name}
                  onClick={() => { void switchTo(mirror.name) }}
                >
                  {t('mirrorUse')}
                </DshButton>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {!loading && error === undefined && status?.available === true && status.mirrors.length === 0 ? (
        <DshEmpty
          className="dsh-fnos-authorized-empty"
          image={<FnosEmptyIllustration size={96} />}
          description={t('mirrorEmpty')}
        />
      ) : null}

      {error === undefined ? null : (
        <>
          <p className="dsh-fnos-repair-error" role="alert">{error}</p>
          <button type="button" className="dsh-fnos-authorized-button" onClick={() => { void load() }}>{t('retry')}</button>
        </>
      )}
    </ToolboxSection>
  )
}
