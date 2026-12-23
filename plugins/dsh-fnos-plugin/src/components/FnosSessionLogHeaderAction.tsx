/** fnOS Session log menu: preserve DSH computer export and add NAS export. */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconCopyOutlineRegular, IconDownloadOutlineRegular, IconEllipsisOutlineRegular, IconFolderOpenOutlineRegular, IconPaperPlaneOutlineRegular, IconRightUpOutlineRegular, Menu, isMobileDevice, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import { DshEmpty, DshIconFolder, DshModal, DshToast, DshTooltip, DshTree } from '@tnnevol/dsh-semi-ui'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'
import { FnosFileManagerIcon } from './FnosFileManagerIcon.tsx'
import { requestAuthorizedEntries, type AuthorizedEntriesResult } from '../client/services/authorized-directories-client.ts'
import { showsFnosFileManagerEntry } from '../client/services/environment.ts'
import { useFnosEnvironment } from '../client/services/use-fnos-environment.ts'
import { exportSessionLogToNas } from '../client/services/session-log-export-client.ts'
import { copySessionMarkdown } from '../client/services/session-markdown-copy.ts'
import { openFnosFileManager } from '../client/services/file-manager.ts'
import { createTrimApp } from '../client/services/sdk.ts'
import { notifyFailure } from '../client/notify.ts'
import { MenuSkeleton } from './MenuSkeleton.tsx'
import type { AuthorizedEntry } from '../contracts/authorized-directories-contract.ts'

/**
 * 会话工作目录的读取形状。
 *
 * 与 `FnosOpenInHeaderAction` 同一理由：`useSessions` 的 selector 参数在本插件
 * 的依赖图里解析成 `any`，与其为读一个字段引入整套会话状态类型，这里显式声明
 * 用到的那一层，保持类型检查有效。
 */
interface SessionListStateLike {
  byId: Record<string, { cwd?: string } | undefined>
}

/** 反馈入口：本仓库地址。 */
const FEEDBACK_URL = 'https://github.com/FNOSP/fnos-dsh'

type HeaderProps = PropsRuntime<'conversation.session.header.utilities'> & PropsLocale<'settings.dsh-fnos'> & {
  sessionId: SessionId
  exportToComputer: (sessionId: SessionId) => Promise<void>
}

/** 在文件管理器中打开会话工作目录；失败经 Toast 报出，不留在按钮上。 */
async function openSessionDirectoryInFileManager(cwd: string | undefined, t: HeaderProps['t']): Promise<void> {
  if (cwd === undefined || cwd === '') return
  try {
    await openFnosFileManager(cwd, () => createTrimApp())
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    notifyFailure(message.includes('fnos-open-blocked') === true
      ? t('openFileManagerBlocked')
      : t('openFileManagerFailed'))
  }
}

interface DirectoryTreeNode {
  key: string
  value: string
  label: ReactNode
  isLeaf: boolean
  children?: DirectoryTreeNode[]
}

function displayName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.at(-1) ?? path
}

function directoryNode(entry: AuthorizedEntry, showFullPath = false, isLeaf = false): DirectoryTreeNode {
  return {
    key: entry.path,
    value: entry.path,
    label: (
      <span className="dsh-fnos-session-log-tree-label">
        <DshIconFolder size="small" />
        <span>{showFullPath ? entry.semanticPath : displayName(entry.semanticPath)}</span>
      </span>
    ),
    isLeaf,
  }
}

function replaceChildren(nodes: readonly DirectoryTreeNode[], key: string, children: DirectoryTreeNode[]): DirectoryTreeNode[] {
  return nodes.map(node => {
    if (node.key === key) return { ...node, children, isLeaf: children.length === 0 }
    if (node.children === undefined) return node
    return { ...node, children: replaceChildren(node.children, key, children) }
  })
}

function directoryNodes(result: AuthorizedEntriesResult, showFullPath = false): DirectoryTreeNode[] {
  return result.entries
    .filter(entry => entry.kind === 'directory')
    .map(entry => directoryNode(entry, showFullPath))
}

function describeLoadError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'string' && error.trim() !== '') return error
  return fallback
}

export function FnosSessionLogHeaderAction({ sessionId, exportToComputer, useSessions, t }: HeaderProps) {
  const environment = useFnosEnvironment()
  const showsFileManagerEntry = showsFnosFileManagerEntry(environment)

  const [open, setOpen] = useState(false)
  const cwd = useSessions((state: SessionListStateLike) => state.byId[String(sessionId)]?.cwd)
  const [nasDialogVisible, setNasDialogVisible] = useState(false)
  const [treeData, setTreeData] = useState<DirectoryTreeNode[]>([])
  const [selectedDirectory, setSelectedDirectory] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [retryTick, setRetryTick] = useState(0)
  const [exporting, setExporting] = useState(false)
  /** 目录读取失败：与空目录、导出失败互斥，单独进入错误缺省页。 */
  const [loadError, setLoadError] = useState<string>()
  /** 导出动作失败：是一次操作的结果，不替换已读取的目录树。 */
  const [error, setError] = useState<string>()
  /** 复制动作的瞬时反馈：菜单关掉后由触发按钮的 aria-busy 与提示承载。 */
  const [copying, setCopying] = useState(false)

  useEffect(() => {
    if (!nasDialogVisible) return
    let cancelled = false
    setLoading(true)
    setLoadError(undefined)
    void requestAuthorizedEntries().then(result => {
      if (!cancelled) setTreeData(directoryNodes(result, true))
    }).catch((error: unknown) => {
      if (!cancelled) {
        setTreeData([])
        setLoadError(describeLoadError(error, t('sessionLogNasLoadFailed')))
      }
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [nasDialogVisible, t, retryTick])

  const loadData = useCallback(async (node: unknown) => {
    const key = typeof node === 'object' && node !== null && 'key' in node && typeof node.key === 'string'
      ? node.key
      : undefined
    if (key === undefined) return
    try {
      const result = await requestAuthorizedEntries(key)
      setTreeData(current => replaceChildren(current, key, directoryNodes(result)))
    } catch (error: unknown) {
      setLoadError(describeLoadError(error, t('sessionLogNasLoadFailed')))
    }
  }, [t])

  const openNasDialog = useCallback(() => {
    setSelectedDirectory(undefined)
    setError(undefined)
    setLoadError(undefined)
    setTreeData([])
    setLoading(true)
    setNasDialogVisible(true)
  }, [])

  const closeNasDialog = useCallback(() => {
    if (exporting) return
    setNasDialogVisible(false)
    setSelectedDirectory(undefined)
    setError(undefined)
    setLoadError(undefined)
  }, [exporting])

  const confirmNasExport = useCallback(async () => {
    if (selectedDirectory === undefined) return
    setExporting(true)
    setError(undefined)
    try {
      await exportSessionLogToNas(sessionId, selectedDirectory)
      setNasDialogVisible(false)
      setSelectedDirectory(undefined)
    } catch {
      setError(t('sessionLogNasExportFailed'))
    } finally {
      setExporting(false)
    }
  }, [selectedDirectory, sessionId, t])

  // 反馈入口指向本仓库。用新窗口打开并带 noreferrer，避免把 DSH 页面作为
  // referrer 传给外站，也让 iframe 内的点击不接管当前页。
  const openFeedbackPage = useCallback(() => {
    window.open(FEEDBACK_URL, '_blank', 'noopener,noreferrer')
  }, [])

  const nasExportEnabled = selectedDirectory !== undefined && !loading && loadError === undefined
  const loadErrorDetail = loadError === undefined || loadError === t('sessionLogNasLoadFailed') ? undefined : loadError
  /*
    与官方 session-log-export 一致：菜单项自带图标，触发按钮不带文字。
    结构也对齐官方：第一项是「下载 Session 日志」，本插件额外提供的两种落点
    （电脑 / NAS）挂在它的子菜单里，而不是平铺成两个同级项；第二项是反馈。

    「导出到 NAS」需要 fnOS 宿主桥与授权目录（宿主的导出路由依赖 fnOS 路径
    授权），NAS Web 独立页与非网关环境没有宿主桥，因此该子项按统一环境能力
    隐藏——菜单本身与「下载到电脑」照常可用。
    刷新与重启已移到侧栏底部的「飞牛 OS」下拉菜单：它们是应用级动作，不该和
    当前会话绑在一起。
  */
  const menuItems: MenuEntry[] = [
    {
      id: 'copy',
      label: t('sessionLogCopyMarkdown'),
      icon: <IconCopyOutlineRegular />,
      ...(copying ? { disabled: true } : {}),
    },
    {
      id: 'download',
      label: t('sessionLogDownload'),
      icon: <IconDownloadOutlineRegular />,
      submenu: [
        { id: 'computer', label: t('sessionLogExportComputer'), icon: <IconDownloadOutlineRegular /> },
        ...(showsFileManagerEntry
          ? [{ id: 'nas', label: t('sessionLogExportNas'), icon: <IconFolderOpenOutlineRegular /> }]
          : []),
      ],
    },
    {
      // 一级顺序对齐官方会话头部菜单的注册 order：
      // 复制 Markdown + 下载（session-log-export，order 100）→
      // 复制 Session ID（ui-workspace session.id，order 200）→
      // 在应用中打开（ui-open-in-app，order 500）→ 反馈（session-log-export，order 600）。
      // 因此「复制 Session ID」必须排在「下载」之后，与官方一致。
      id: 'copySessionId',
      label: t('sessionLogCopySessionId'),
      icon: <IconCopyOutlineRegular />,
    },
    /*
      「在应用中打开」：与官方 `open-in-app` 的同名项对齐，但二级只保留
      「文件管理」。

      官方那个菜单项按编译期常量表探测本机应用，会列出 Zed、VS Code 等桌面
      程序，并使用 `openPath` 的关联打开语义；在 fnOS 上那些程序不在 NAS 上，
      列出来也点不开。fnOS 侧真正可用的落点只有一个：用 `openFileManager`
      把会话工作目录交给 NAS 的文件管理器。

      **只在宿主桥可用的网关子环境显示**（NAS iframe 与 NAS App）：

      - 两者都有 fnOS 宿主桥，`openFileManager` 由宿主 API 执行；
      - NAS Web 独立页没有宿主桥，`openFileManager` 必然失败；
      - 非网关环境（含直连 DSH Web 端口与本地 `dsh web`）没有 fnOS 宿主桥，
        不显示 fnOS 入口；菜单本身与复制、下载到电脑仍显示（FNOS-076）。
    */
    /*
      「在应用中打开」单独成一个单元：上下各一条分割线。

      它是一个**跳出去**的动作（把会话目录交给 NAS 文件管理器），性质与
      「复制」「下载」这类在 DSH 内完成的动作不同。用分割线把它与前后分开，
      读起来是「先做站内的三件事，再决定是否跳出去」，而不是一长串并列项。
      `MenuSeparator` 是官方菜单自带的分组分隔，样式与其它菜单一致。
    */
    ...(showsFileManagerEntry
      ? [
          { type: 'separator' as const, id: 'openInApp-before' },
          {
            id: 'openInApp',
            label: t('sessionLogOpenInApp'),
            // 与官方 `open-in-app` 的 session-open-with 同一枚箭头：那个菜单项的
            // icon 是 `open-in-app.application`，未取到应用图标时回退到
            // `IconRightUpOutlineRegular`。这里直接用同一枚，视觉对齐。
            icon: <IconRightUpOutlineRegular />,
            submenu: [
              // 用 NAS 彩色的文件管理器图标：与侧栏那个「文件管理」入口同一枚，
              // 18px 是该组件文档里给的菜单行尺寸。
              { id: 'fileManager', label: t('sessionLogOpenInFileManager'), icon: <FnosFileManagerIcon size={18} /> },
            ],
          },
          { type: 'separator' as const, id: 'openInApp-after' },
        ]
      : []),
    { id: 'feedback', label: t('sessionLogFeedback'), icon: <IconPaperPlaneOutlineRegular /> },
  ]

  /**
   * 复制整段会话为 Markdown。
   *
   * 与官方同源：走 `/api/session.markdown`。功能性失败不弹窗（会打断菜单），
   * 复用菜单行文案承载结果的做法在这里不合适——复制是瞬时动作，因此只在
   * 忙碌期间禁用该行，失败时保持原标签，用户重试即可。
   */
  const copyMarkdown = useCallback(async (): Promise<void> => {
    setCopying(true)
    try {
      await copySessionMarkdown(String(sessionId))
    } finally {
      setCopying(false)
    }
  }, [sessionId])

  /**
   * 复制完整 Session ID。
   *
   * 与官方 `ui-workspace` 的 `copySessionId` 同一实现：走共享的
   * `writeClipboard`，成功/失败都用 Toast 告知，不改按钮状态。
   */
  const copySessionId = useCallback(async (): Promise<void> => {
    try {
      const copied = await writeClipboard(String(sessionId))
      if (copied) DshToast.success({ content: t('sessionIdCopied') })
      else DshToast.error({ content: t('sessionIdCopyFailed') })
    } catch {
      DshToast.error({ content: t('sessionIdCopyFailed') })
    }
  }, [sessionId, t])

  return (
    <>
      <Menu
        open={open}
        align="end"
        dense
        // listClassName 是官方留给 portaled 列表的唯一样式钩子：子菜单卡片也在
        // 这个列表里，只有靠它才能把「二级菜单固定向左」限制在本菜单内。
        listClassName="dsh-fnos-session-log-menu"
        items={menuItems}
        onClose={() => { setOpen(false) }}
        onSelect={(id) => {
          setOpen(false)
          if (id === 'copy') void copyMarkdown()
          else if (id === 'copySessionId') void copySessionId()
          else if (id === 'computer') void exportToComputer(sessionId)
          else if (id === 'nas') openNasDialog()
          else if (id === 'fileManager') void openSessionDirectoryInFileManager(cwd, t)
          else if (id === 'feedback') openFeedbackPage()
        }}
        anchor={(
          /*
            悬停提示与官方「更多操作」一致：官方那个触发器是
            `Tooltip(label, side=bottom, align=end, portal)` 包着的图标按钮。
            这里用共享半包层的 `DshTooltip` 达到同样效果。
            移动端没有悬停态，按设备判定禁用气泡（`condition` 同时阻断
            悬停与聚焦触发）；`aria-label` 仍提供可访问名称，按钮点击不变。
          */
          <DshTooltip
            content={t('sessionLogMoreActions')}
            position="bottom"
            condition={!isMobileDevice()}
          >
            <button
              type="button"
              className="dsh-fnos-session-log-button"
              aria-label={t('sessionLogMoreActions')}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => { setOpen(value => !value) }}
            >
              <IconEllipsisOutlineRegular />
            </button>
          </DshTooltip>
        )}
      />
      {/*
        「导出到电脑」不再弹本插件自己的进度框。

        官方 `session-log-export` 在导出时已经弹出它自己的进度/结果提示，我们再弹
        一个就会出现两层弹框叠在一起（真机截图确认过）。导出动作与它的反馈一并
        交给官方，这里只保留菜单项本身。
      */}
      <DshModal
        visible={nasDialogVisible}
        title={t('sessionLogNasTitle')}
        okText={t('sessionLogNasConfirm')}
        cancelText={t('sessionLogNasCancel')}
        confirmLoading={exporting}
        okButtonProps={{
          type: 'primary',
          disabled: !nasExportEnabled,
        }}
        onOk={() => { void confirmNasExport() }}
        onCancel={closeNasDialog}
        width={560}
        className="dsh-fnos-nas-dialog"
      >
        <div className="dsh-fnos-session-log-dialog-body">
          {loading ? <MenuSkeleton rows={5} withAction label={t('sessionLogNasLoading')} /> : null}
          {!loading && loadError !== undefined ? (
            <DshEmpty
              className="dsh-fnos-picker-empty"
              image={<FnosEmptyIllustration size={96} />}
              title={t('sessionLogNasLoadFailed')}
              description={(
                <span className="dsh-fnos-proxy-empty-desc">
                  {loadErrorDetail}
                  <button
                    type="button"
                    className="dsh-fnos-authorized-button"
                    onClick={() => { setTreeData([]); setLoadError(undefined); setLoading(true); setRetryTick(value => value + 1) }}
                  >
                    {t('retry')}
                  </button>
                </span>
              )}
            />
          ) : null}
          {!loading && loadError === undefined ? (
            <DshTree
              aria-label={t('sessionLogNasTreeLabel')}
              treeData={treeData}
              value={selectedDirectory}
              selectedKey={selectedDirectory}
              loadData={loadData}
              onSelect={(key: string, selected: boolean) => {
                if (selected) setSelectedDirectory(key)
              }}
              defaultExpandAll={false}
              className="dsh-fnos-session-log-tree"
              // 没有可用目录时给缺省组件，与面板里其它空状态一致。
              emptyContent={(
                <DshEmpty
                  className="dsh-fnos-picker-empty"
                  image={<FnosEmptyIllustration size={96} />}
                  description={t('sessionLogNasEmpty')}
                />
              )}
            />
          ) : null}
          {error === undefined ? null : <p className="dsh-fnos-session-log-error" role="alert">{error}</p>}
        </div>
      </DshModal>
    </>
  )
}
