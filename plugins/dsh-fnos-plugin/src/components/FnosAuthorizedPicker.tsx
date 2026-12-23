/**
 * fnOS 授权目录选择器（独立通用组件，FNOS-072）。
 *
 * 组件名 `FnosAuthorizedPicker`（中文名：飞牛授权picker组件），所有场景的
 * 可见标题与无障碍名称统一为「文件与文件夹」（`inputPickerTitle`），调用方
 * 不再覆盖名称。支持单选/多选、可选类型（文件夹 / 文件 / 两者）、可选文件后缀、
 * 外部指定宽高、显示/隐藏新增授权按钮、开关右键菜单。
 *
 * 组件只依赖授权目录数据服务与纯选择逻辑，不依赖会话草稿、引用插入、输入框
 * 状态或会话面板开关；会话输入区的 `FnosAuthorizedPathPicker` 与工作区目录、
 * NAS 证书/私钥选择都复用它。
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  DshIconClose as IconClose,
  DshIconCopy as IconCopy,
  DshIconDelete as IconDelete,
  DshIconEdit as IconEdit,
  DshIconFile as IconFile,
  DshIconFolder as IconFolder,
  DshIconFolderOpen as IconFolderOpen,
  DshIconPlus as IconPlus,
  DshInput as Input,
  DshTooltip as Tooltip,
  DshModal as Modal,
  DshEmpty,
  DshPopconfirm as Popconfirm,
  DshToast as Toast,
  DshTree as Tree,
  DshTypography as Typography,
} from '@tnnevol/dsh-semi-ui'
import {
  createAuthorizedEntry,
  deleteAuthorizedEntry,
  renameAuthorizedEntry,
  requestAuthorizedEntries,
  requestPersistAuthorizedDirectories,
  type AuthorizedEntriesResult,
} from '../client/services/authorized-directories-client.ts'
import { listenFnosAppAuthResult } from '../client/services/app-auth.ts'
import { MenuSkeleton } from './MenuSkeleton.tsx'
import { pickAuthorizedDirectory } from '../client/services/authorized-directory-picker.ts'
import { isFnosGatewayEnvironment, showsFnosFileManagerEntry } from '../client/services/environment.ts'
import { useFnosEnvironment } from '../client/services/use-fnos-environment.ts'
import { openFnosEntry } from '../client/services/file-opener.ts'
import {
  PICKER_CONTEXT_MENU_Z_INDEX,
  PICKER_MODAL_Z_INDEX,
  PICKER_POPCONFIRM_Z_INDEX,
  PICKER_TOOLTIP_Z_INDEX,
} from '../client/picker-layers.ts'
import { createTrimApp } from '../client/services/sdk.ts'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'
import { applyPickerSelection, displayName, selectedPaths, toTreeNode, updateChildren, type PickerTreeNode } from '../client/input-references/picker-tree.ts'
import { isPickerEntrySelectable, normalizeAllowedExtensions, type FnosAuthorizedPickerSelectionType } from '../client/input-references/picker-selection.ts'
import type { AuthorizedEntry, AuthorizedEntryKind } from '../contracts/authorized-directories-contract.ts'
import type { FnosLocaleKey } from '../client/locales.ts'
import { log } from '../client/logger.ts'

type Translate = (key: FnosLocaleKey) => string

/** 选择模式：单选（点击即选）或多选（复选，父子独立）。 */
export type FnosAuthorizedPickerSelectionMode = 'single' | 'multiple'
export type { FnosAuthorizedPickerSelectionType } from '../client/input-references/picker-selection.ts'

/** 一次选择事件的载荷：选中的条目（含完整路径与条目元数据）。 */
export interface FnosAuthorizedPickerSelection {
  readonly path: string
  readonly kind: AuthorizedEntryKind
  readonly semanticPath: string
  readonly entry: AuthorizedEntry
}

/** 新组件对外暴露的 props 契约。 */
export interface FnosAuthorizedPickerProps {
  /** 文案翻译函数。 */
  t: Translate
  /** 浮层宽度，由外部定义。 */
  width?: number | string
  /** 浮层高度（最大高度），由外部定义。 */
  height?: number | string
  /** 单选或多选，默认单选。 */
  selectionMode?: FnosAuthorizedPickerSelectionMode
  /** 允许选择的条目类型，默认文件夹与文件。 */
  selectionType?: FnosAuthorizedPickerSelectionType
  /** 允许选择的文件后缀（如 `['.pem', '.crt']`，大小写不敏感），只对文件生效。 */
  allowedExtensions?: readonly string[]
  /** 是否显示「新增授权」按钮，默认显示。 */
  showAuthorizeButton?: boolean
  /** 是否允许右键（含移动端长按）弹出自定义菜单，默认允许。 */
  allowContextMenu?: boolean
  /** 多选选中列表变化时回调（单选时数组长度 0 或 1，取消选中时为空）。 */
  onChange?: (paths: string[]) => void
  /** 单选点击选中条目时回调（取消选中不触发）。 */
  onSelect?: (selection: FnosAuthorizedPickerSelection) => void
  /** 浮层内右键菜单或新建/重命名弹框开关变化时通知外层（用于外部点击/Esc 让路）。 */
  onFloatingChange?: (open: boolean) => void
  /** 组件根节点类名。 */
  className?: string
  /** 组件根节点样式。 */
  style?: CSSProperties
  /** 外部要求重新拉取根列表的递增标记（每次变化即重拉）。 */
  reloadSignal?: number
  /** 受控选中路径；不传时由组件自己维护。 */
  value?: readonly string[]
  /** 受控展开路径；不传时由组件自己维护。 */
  expandedKeys?: readonly string[]
  /** 展开状态变化回调。 */
  onExpand?: (keys: string[]) => void
  /** 是否需要显示关闭按钮（浮层场景）以及关闭回调。 */
  onClose?: () => void
  /** 拉取到条目后回调（parent 为空表示根列表快照，需整表替换）。 */
  onEntries?: (entries: readonly AuthorizedEntry[], parent?: string) => void
  /** 条目被删除后回调。 */
  onEntryRemoved?: (path: string) => void
  /** 操作进行中（禁用树交互与授权按钮）。 */
  disabled?: boolean
  /** 只渲染内容，不包根节点（供外层已有定位容器与磨砂层的会话面板复用）。 */
  panelOnly?: boolean
  /**
   * 嵌套在其它弹层/卡片里使用时去掉自身投影与独立背景，避免与外层容器叠出两层阴影。
   * 仅嵌套场景传入；默认 false 保持独立浮层外观。
   */
  hideShadow?: boolean
  /** 嵌套使用时隐藏自身标题栏（外层弹框标题已说明用途），默认 false 保持标题栏。 */
  hideHeader?: boolean
}

/** 把右键菜单落点夹进视口。 */
function clampMenuPosition(x: number, y: number, width: number, height: number): { x: number, y: number } {
  if (typeof window === 'undefined') return { x, y }
  const margin = 8
  return {
    x: Math.max(margin, Math.min(x, window.innerWidth - width - margin)),
    y: Math.max(margin, Math.min(y, window.innerHeight - height - margin)),
  }
}

/** 目录名：用 Semi `Typography.Text` 的 `ellipsis` 做单行省略。 */
function nodeLabel(entry: AuthorizedEntry, showFullPath = false): ReactNode {
  const name = showFullPath ? entry.semanticPath : displayName(entry.semanticPath)
  const Icon = entry.kind === 'directory' ? IconFolder : IconFile
  return (
    <span className="dsh-fnos-tree-node-label">
      <Icon size="small" />
      <Typography.Text
        className="dsh-fnos-tree-node-label-text"
        ellipsis={{ showTooltip: { opts: { zIndex: PICKER_TOOLTIP_Z_INDEX } }, rows: 1 }}
      >
        {name}
      </Typography.Text>
    </span>
  )
}

/** 从树里摘掉一个节点（含其子树），返回新数组。 */
function removeNode(nodes: readonly PickerTreeNode[], key: string): PickerTreeNode[] {
  return nodes.flatMap(node => {
    if (node.key === key) return []
    if (node.children === undefined) return [node]
    return [{ ...node, children: removeNode(node.children, key) }]
  })
}

/** 取某个节点当前的子节点。 */
function findChildren(nodes: readonly PickerTreeNode[], key: string): PickerTreeNode[] | undefined {
  for (const node of nodes) {
    if (node.key === key) return node.children
    if (node.children === undefined) continue
    const nested = findChildren(node.children, key)
    if (nested !== undefined) return nested
  }
  return undefined
}

/** 把删除失败的错误码翻成用户能照着处理的文案。 */
function deleteErrorMessage(error: unknown, t: Translate): string {
  const code = error instanceof Error ? error.message : ''
  switch (code) {
    case 'fnos-delete-root-forbidden': return t('deleteDialogRootForbidden')
    case 'fnos-delete-permission-denied':
    case 'fnos-path-not-authorized':
      return t('deleteDialogDenied')
    case 'fnos-delete-read-only': return t('deleteDialogReadOnly')
    case 'fnos-delete-busy':
    case 'fnos-delete-not-empty':
      return t('deleteDialogBusy')
    case 'fnos-entry-not-found': return t('deleteDialogNotFound')
    default: return t('deleteDialogFailed')
  }
}

/** 把授权失败的错误码翻成可操作文案。 */
function authorizeErrorMessage(code: string, t: Translate): string {
  switch (code) {
    case 'fnos-authorized-directory-permission-denied': return t('authorizeDenied')
    default: return t('authorizeFailed')
  }
}

/** 把宿主错误码翻成用户能照着处理的文案。 */
function createErrorMessage(error: unknown, t: Translate): string {
  const code = error instanceof Error ? error.message : ''
  switch (code) {
    case 'fnos-entry-exists': return t('createDialogExists')
    case 'fnos-create-permission-denied':
    case 'fnos-user-permission-denied':
    case 'authorized-directory-not-readable':
      return t('createDialogDenied')
    case 'fnos-create-no-space': return t('createDialogNoSpace')
    case 'fnos-create-read-only': return t('createDialogReadOnly')
    case 'invalid-fnos-create-request': return t('createDialogInvalid')
    default: return t('createDialogFailed')
  }
}

/** 把重命名的宿主错误码翻成用户能照着处理的文案。 */
function renameErrorMessage(error: unknown, t: Translate): string {
  const code = error instanceof Error ? error.message : ''
  switch (code) {
    case 'fnos-entry-exists': return t('createDialogExists')
    case 'fnos-rename-permission-denied':
    case 'fnos-user-permission-denied':
    case 'authorized-directory-not-readable':
      return t('createDialogDenied')
    case 'fnos-rename-read-only': return t('createDialogReadOnly')
    case 'fnos-rename-root-forbidden': return t('renameDialogRootForbidden')
    case 'fnos-entry-not-found': return t('renameDialogNotFound')
    case 'fnos-rename-busy': return t('renameDialogBusy')
    case 'invalid-fnos-rename-request': return t('createDialogInvalid')
    default: return t('createDialogFailed')
  }
}

/** 取父目录路径；根目录的父级就是它自己。 */
function parentPathOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index <= 0 ? '/' : path.slice(0, index)
}

/**
 * 独立授权目录选择器组件。
 */
export function FnosAuthorizedPicker({
  t,
  width,
  height,
  selectionMode = 'single',
  selectionType = 'both',
  allowedExtensions,
  showAuthorizeButton = true,
  allowContextMenu = true,
  onChange,
  onSelect,
  onFloatingChange,
  className,
  style,
  reloadSignal,
  onClose,
  value: valueProp,
  expandedKeys: expandedKeysProp,
  onExpand: onExpandProp,
  onEntries,
  onEntryRemoved,
  disabled = false,
  panelOnly = false,
  hideShadow = false,
  hideHeader = false,
}: FnosAuthorizedPickerProps): React.ReactNode {
  const environment = useFnosEnvironment()
  /*
    依赖 fnOS SDK / 宿主桥的能力：新增授权只在网关环境出现；「打开」只在
    NAS iframe / App 有宿主桥时出现。右键菜单本身（新建、重命名、删除、复制）
    走宿主同源路由或浏览器能力，由 `allowContextMenu` 控制，所有环境可用。
  */
  const showsFileManagerEntry = showsFnosFileManagerEntry(environment)
  const canManageDirectories = isFnosGatewayEnvironment()
  const allowsContextMenu = allowContextMenu

  const panelRef = useRef<HTMLDivElement>(null)
  const [treeData, setTreeData] = useState<PickerTreeNode[]>([])
  const entries = useRef(new Map<string, AuthorizedEntry>())
  const [internalExpandedKeys, setInternalExpandedKeys] = useState<string[]>([])
  const [loadingRoots, setLoadingRoots] = useState(true)
  const [rootsError, setRootsError] = useState<string>()
  const [internalSelectedPaths, setInternalSelectedPaths] = useState<string[]>([])
  const [authorizing, setAuthorizing] = useState(false)
  const authListenerRef = useRef<(() => void) | undefined>(undefined)
  const [contextMenu, setContextMenu] = useState<{
    path: string
    semanticPath: string
    kind: AuthorizedEntryKind
    removable: boolean
    x: number
    y: number
  } | undefined>()
  const menuRef = useRef<HTMLDivElement>(null)
  /** 树的容器：NAS App 的长按监听挂在它上面。 */
  const treeRef = useRef<HTMLDivElement>(null)
  // 删除目标独立存一份：Popconfirm 确认时菜单可能已卸载，不能依赖 state。
  const deleteTargetRef = useRef<{ path: string, semanticPath: string } | undefined>(undefined)
  const [renameTarget, setRenameTarget] = useState<{ path: string, semanticPath: string, kind: AuthorizedEntryKind } | undefined>()
  const [renameName, setRenameName] = useState('')
  const [renameError, setRenameError] = useState<string | undefined>()
  const [renaming, setRenaming] = useState(false)
  const [createTarget, setCreateTarget] = useState<{ parent: string, kind: AuthorizedEntryKind } | undefined>()
  const [createName, setCreateName] = useState('')
  const [createError, setCreateError] = useState<string | undefined>()
  const [creating, setCreating] = useState(false)
  const normalizedExtensions = useMemo(() => normalizeAllowedExtensions(allowedExtensions), [allowedExtensions])
  const multiple = selectionMode === 'multiple'
  const normalizedExtensionsKey = normalizedExtensions.join(',')
  const expandedKeys: string[] = expandedKeysProp === undefined ? internalExpandedKeys : [...expandedKeysProp]
  const selectedPathsState: string[] = valueProp === undefined ? internalSelectedPaths : [...valueProp]

  const emitFloating = useCallback((open: boolean): void => {
    onFloatingChange?.(open)
  }, [onFloatingChange])

  const floatingOpen = createTarget !== undefined || renameTarget !== undefined || contextMenu !== undefined
  useEffect(() => {
    emitFloating(floatingOpen)
  }, [floatingOpen, emitFloating])
  useEffect(() => () => { emitFloating(false) }, [emitFloating])

  const applyEntries = useCallback((result: AuthorizedEntriesResult, parent?: string) => {
    /*
      **根列表是一次整表快照，必须先把缓存清空再写入。**
      带 `parent` 的调用是「加载某个节点的子目录」，那是有意增量，不清。
    */
    if (parent === undefined) entries.current.clear()
    for (const entry of result.entries) entries.current.set(entry.path, entry)
    onEntries?.(result.entries, parent)
    const children = result.entries.map(entry => toTreeNode(entry, nodeLabel(entry)))
    // 根节点显示完整语义路径；子节点只显示目录/文件名（与原会话面板一致）。
    setTreeData(current => applyPickerSelection(parent === undefined
      ? result.entries.map(entry => toTreeNode(entry, nodeLabel(entry, true)))
      : updateChildren(current, parent, children), entries.current, selectionType, normalizedExtensions))
  }, [normalizedExtensionsKey, onEntries, selectionType])

  const reloadRoots = useCallback(async (): Promise<void> => {
    setLoadingRoots(true)
    setRootsError(undefined)
    try {
      const result = await requestAuthorizedEntries()
      applyEntries(result)
    } catch (error: unknown) {
      setTreeData([])
      entries.current.clear()
      onEntries?.([], undefined)
      setRootsError(error instanceof Error ? error.message : t('loadFailed'))
    } finally {
      setLoadingRoots(false)
    }
  }, [applyEntries, onEntries, t])

  useEffect(() => {
    setLoadingRoots(true)
    void reloadRoots()
  }, [reloadRoots, reloadSignal])

  /** 记住展开状态；子树卸载后靠这份 state 还原。 */
  const handleExpand = useCallback((keys: unknown) => {
    const next = Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : []
    if (expandedKeysProp === undefined) setInternalExpandedKeys(next)
    onExpandProp?.(next)
  }, [expandedKeysProp, onExpandProp])

  /** 条目消失或换了路径后，把它与它名下子树的展开记录清掉。 */
  const forgetExpandedKeys = useCallback((path: string) => {
    const next = expandedKeys.filter(key => key !== path && !key.startsWith(`${path}/`))
    if (expandedKeysProp === undefined) setInternalExpandedKeys(next)
    else onExpandProp?.(next)
  }, [expandedKeys, expandedKeysProp, onExpandProp])

  const handleTreeChange = useCallback((next: unknown) => {
    // 文件夹只作导航时，Semi 仍可能把它们带进选择结果；这里按选择规则过滤。
    const nextPaths = selectedPaths(next).filter((path) => {
      const entry = entries.current.get(path)
      return entry === undefined || isPickerEntrySelectable(entry, selectionType, normalizedExtensions)
    })
    if (valueProp === undefined) setInternalSelectedPaths(nextPaths)
    onChange?.(nextPaths)
  }, [normalizedExtensions, onChange, selectionType, valueProp])

  const handleNodeSelect = useCallback((selectedKey: string, selected: boolean) => {
    if (!multiple) {
      if (!selected) return
      const entry = entries.current.get(selectedKey)
      if (entry !== undefined && isPickerEntrySelectable(entry, selectionType, normalizedExtensions)) {
        onSelect?.({ path: entry.path, kind: entry.kind, semanticPath: entry.semanticPath, entry })
      }
    }
    // 多选在 `onChange` 里统一向外暴露；这里只处理单选点击。
  }, [multiple, normalizedExtensions, onSelect, selectionType])

  const loadData = useCallback(async (node: unknown) => {
    const key = typeof node === 'object' && node !== null && 'key' in node && typeof node.key === 'string'
      ? node.key
      : undefined
    if (key === undefined) return
    try {
      const result = await requestAuthorizedEntries(key)
      applyEntries(result, key)
    } catch (error: unknown) {
      setRootsError(error instanceof Error ? error.message : t('loadFailed'))
    }
  }, [applyEntries, t])

  /**
   * 在面板内新增一个授权目录：唤起 fnOS 原生选择器，成功后刷新根列表并持久化。
   */
  const authorizeDirectory = useCallback(async () => {
    if (authorizing) return
    if (!isFnosGatewayEnvironment()) {
      Toast.warning({ content: t('authorizeUnsupportedHere') })
      return
    }
    setAuthorizing(true)
    try {
      const outcome = await pickAuthorizedDirectory({
        title: t('authorizeDirectory'),
        okText: t('inputPickerConfirm'),
      })
      if (outcome.status === 'cancelled') return
      if (outcome.status === 'authorization-pending') {
        const state = outcome.state
        const off = listenFnosAppAuthResult(state, (result) => {
          if (result.status === 'error') {
            Toast.error({ content: authorizeErrorMessage(result.error ?? '', t) })
            return
          }
          if (result.status === 'cancel') return
          void requestAuthorizedEntries().then((fresh) => {
            applyEntries(fresh)
            const paths = fresh.entries
              .filter(entry => entry.kind === 'directory')
              .map(entry => entry.path)
            void requestPersistAuthorizedDirectories(paths)
              .then(() => { Toast.success({ content: t('authorizeSucceeded') }) })
              .catch(() => { Toast.warning({ content: t('authorizePersistFailed') }) })
          }).catch((error: unknown) => {
            Toast.error({ content: authorizeErrorMessage(error instanceof Error ? error.message : '', t) })
          })
        })
        // 组件卸载或下一次授权时解除上一次的订阅。
        authListenerRef.current?.()
        authListenerRef.current = off
        return
      }
      if (outcome.status === 'failed') {
        Toast.error({ content: authorizeErrorMessage(outcome.code, t) })
        return
      }
      const result = await requestAuthorizedEntries()
      applyEntries(result)
      // 只持久化用户可移除的根（当前列表里全部是根）。
      const paths = result.entries.filter(entry => entry.kind === 'directory').map(entry => entry.path)
      try {
        await requestPersistAuthorizedDirectories(paths)
      } catch {
        Toast.warning({ content: t('authorizePersistFailed') })
      }
      Toast.success({ content: t('authorizeSucceeded') })
    } catch (error: unknown) {
      const code = error instanceof Error ? error.message : ''
      Toast.error({ content: authorizeErrorMessage(code, t) })
    } finally {
      setAuthorizing(false)
    }
  }, [authorizing, applyEntries, t])

  /**
   * 右键命中一个条目：在鼠标位置弹出上下文菜单。
   * 菜单自己画并经 Portal 挂到 body，避免面板的 backdrop-filter 成为包含块。
   */
  const handleContextMenu = useCallback((event: { preventDefault: () => void, clientX?: number, clientY?: number }, node: unknown) => {
    if (!allowsContextMenu) return
    const key = typeof node === 'object' && node !== null && 'key' in node && typeof node.key === 'string'
      ? node.key
      : undefined
    if (key === undefined) return
    const entry = entries.current.get(key)
    if (entry === undefined) return
    event.preventDefault()
    const position = clampMenuPosition(event.clientX ?? 0, event.clientY ?? 0, 132, 240)
    deleteTargetRef.current = { path: entry.path, semanticPath: entry.semanticPath }
    setContextMenu({ path: entry.path, semanticPath: entry.semanticPath, kind: entry.kind, removable: entry.removable !== false, x: position.x, y: position.y })
  }, [allowsContextMenu])

  /*
    **App 端长按唤出同一个菜单。** 仅在允许右键菜单时挂载。
  */
  useEffect(() => {
    if (!allowsContextMenu) return
    if (environment !== 'nas-app') return
    const root = treeRef.current
    if (root === null) return

    let timer: ReturnType<typeof setTimeout> | undefined
    let startX = 0
    let startY = 0
    let fired = false

    const clear = (): void => {
      if (timer !== undefined) { clearTimeout(timer); timer = undefined }
    }

    const onTouchStart = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (touch === undefined) return
      startX = touch.clientX
      startY = touch.clientY
      fired = false
      clear()
      timer = setTimeout(() => {
        fired = true
        const row = (document.elementFromPoint(startX, startY) as Element | null)
          ?.closest<HTMLElement>('.semi-tree-option')
        const key = row?.getAttribute('data-key')
        const entry = key === null || key === undefined ? undefined : entries.current.get(key)
        if (entry === undefined) return
        const position = clampMenuPosition(startX, startY, 132, 240)
        deleteTargetRef.current = { path: entry.path, semanticPath: entry.semanticPath }
        setContextMenu({ path: entry.path, semanticPath: entry.semanticPath, kind: entry.kind, removable: entry.removable !== false, x: position.x, y: position.y })
      }, 500)
    }

    const onTouchMove = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (touch === undefined) return
      if (Math.abs(touch.clientX - startX) > 10 || Math.abs(touch.clientY - startY) > 10) clear()
    }

    const onTouchEnd = (event: TouchEvent): void => {
      clear()
      if (fired) { event.preventDefault(); fired = false }
    }

    root.addEventListener('touchstart', onTouchStart, { passive: true })
    root.addEventListener('touchmove', onTouchMove, { passive: true })
    root.addEventListener('touchend', onTouchEnd)
    return () => {
      clear()
      root.removeEventListener('touchstart', onTouchStart)
      root.removeEventListener('touchmove', onTouchMove)
      root.removeEventListener('touchend', onTouchEnd)
    }
  }, [allowsContextMenu, environment])

  /*
    **菜单渲染后再按实测尺寸校正一次位置。**
  */
  useLayoutEffect(() => {
    if (contextMenu === undefined) return
    const el = menuRef.current
    if (el === null) return
    const rect = el.getBoundingClientRect()
    const next = clampMenuPosition(contextMenu.x, contextMenu.y, rect.width, rect.height)
    if (next.x !== contextMenu.x || next.y !== contextMenu.y) {
      setContextMenu(current => (current === undefined ? current : { ...current, x: next.x, y: next.y }))
    }
  }, [contextMenu])

  // 菜单打开期间：点击菜单之外或按 Esc 收起（与系统右键菜单一致）。
  useEffect(() => {
    if (contextMenu === undefined) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return
      if (menuRef.current?.contains(event.target) === true) return
      // Popconfirm 的弹层由 Semi portal 到 body，不在 menuRef 内。豁免它，
      // 否则点「确定」会被判成菜单外点击导致 onConfirm 永不触发。
      if (event.target instanceof Element && event.target.closest('.semi-popconfirm') !== null) return
      setContextMenu(undefined)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setContextMenu(undefined)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [contextMenu])

  // 卸载时解绑授权回调订阅。
  useEffect(() => () => {
    authListenerRef.current?.()
    authListenerRef.current = undefined
  }, [])

  /** 从上下文菜单进入新建弹框；菜单随即收起。 */
  const createFromContextMenu = useCallback((kind: AuthorizedEntryKind) => {
    const target = contextMenu
    setContextMenu(undefined)
    if (target === undefined) return
    setCreateError(undefined)
    setCreateName('')
    setCreateTarget({ parent: target.path, kind })
  }, [contextMenu])

  /** 用 fnOS 自己的界面打开条目。 */
  const openFromContextMenu = useCallback(async () => {
    const target = contextMenu
    setContextMenu(undefined)
    if (target === undefined) return
    try {
      await openFnosEntry(target.path, target.kind, () => createTrimApp())
    } catch {
      Toast.error({ content: t('openEntryFailed') })
    }
  }, [contextMenu, t])

  /** 复制条目的完整绝对路径。 */
  const copyFullPath = useCallback(async () => {
    const target = contextMenu
    setContextMenu(undefined)
    if (target === undefined) return
    try {
      // 非网关页面可能不是安全上下文（没有 navigator.clipboard）；共享实现会
      // 退回 textarea + execCommand，保证右键「复制完整路径」仍可用。
      const copied = await writeClipboard(target.path)
      if (copied) Toast.success({ content: t('copyPathSucceeded') })
      else Toast.error({ content: t('copyPathFailed') })
    } catch {
      Toast.error({ content: t('copyPathFailed') })
    }
  }, [contextMenu, t])

  /** 从上下文菜单进入重命名弹框。 */
  const renameFromContextMenu = useCallback(() => {
    const target = contextMenu
    setContextMenu(undefined)
    if (target === undefined) return
    setRenameError(undefined)
    setRenameName(displayName(target.semanticPath))
    setRenameTarget({ path: target.path, semanticPath: target.semanticPath, kind: target.kind })
  }, [contextMenu])

  /** 提交重命名：成功后只重取父目录那一层。 */
  const submitRename = useCallback(async () => {
    if (renameTarget === undefined || renaming) return
    const name = renameName.trim()
    if (name.length === 0) {
      setRenameError(t('createDialogEmpty'))
      return
    }
    setRenaming(true)
    setRenameError(undefined)
    try {
      const entry = await renameAuthorizedEntry(renameTarget.path, name)
      entries.current.delete(renameTarget.path)
      entries.current.set(entry.path, entry)
      forgetExpandedKeys(renameTarget.path)
      const parent = parentPathOf(renameTarget.path)
      applyEntries(await requestAuthorizedEntries(parent), parent)
      setRenameTarget(undefined)
      setRenameName('')
    } catch (error: unknown) {
      setRenameError(renameErrorMessage(error, t))
    } finally {
      setRenaming(false)
    }
  }, [renameTarget, renameName, renaming, applyEntries, forgetExpandedKeys, t])

  /**
   * Popconfirm 确认后执行删除。
   * 删除目标存在 ref 中，不依赖会随菜单卸载而消失的 state。
   */
  const confirmDeleteFromContextMenu = useCallback(async () => {
    const target = deleteTargetRef.current
    log.info('[dsh-fnos][delete] confirm', { hasTarget: target !== undefined, path: target?.path })
    if (target === undefined) return
    deleteTargetRef.current = undefined
    setContextMenu(undefined)
    try {
      await deleteAuthorizedEntry(target.path)
      log.info('[dsh-fnos][delete] succeeded', { path: target.path })
      entries.current.delete(target.path)
      setTreeData(current => removeNode(current, target.path))
      const nextSelected = selectedPathsState.filter(path => path !== target.path)
      if (valueProp === undefined) setInternalSelectedPaths(nextSelected)
      onChange?.(nextSelected)
      forgetExpandedKeys(target.path)
      onEntryRemoved?.(target.path)
    } catch (error: unknown) {
      log.warn('[dsh-fnos][delete] failed', {
        path: target.path,
        reason: error instanceof Error ? error.message : String(error),
      })
      Toast.error({ content: deleteErrorMessage(error, t) })
    }
  }, [forgetExpandedKeys, onChange, onEntryRemoved, selectedPathsState, t, valueProp])

  /** 提交新建：成功后把新条目并进当前层。 */
  const submitCreate = useCallback(async () => {
    if (createTarget === undefined || creating) return
    const name = createName.trim()
    if (name.length === 0) {
      setCreateError(t('createDialogEmpty'))
      return
    }
    setCreating(true)
    setCreateError(undefined)
    try {
      const entry = await createAuthorizedEntry(createTarget.parent, name, createTarget.kind)
      entries.current.set(entry.path, entry)
      setTreeData(current => applyPickerSelection(
        updateChildren(current, createTarget.parent, [
          ...(findChildren(current, createTarget.parent) ?? []),
          toTreeNode(entry, nodeLabel(entry)),
        ]),
        entries.current,
        selectionType,
        normalizedExtensions,
      ))
      setCreateTarget(undefined)
      setCreateName('')
    } catch (error: unknown) {
      setCreateError(createErrorMessage(error, t))
    } finally {
      setCreating(false)
    }
  }, [createTarget, createName, creating, t, selectionType, normalizedExtensionsKey])

  const deleteConfirmContent = t('deleteDialogBody').replace(
    '{name}',
    displayName(contextMenu?.semanticPath ?? ''),
  )
  const value: string[] = multiple ? [...selectedPathsState] : (selectedPathsState[0] === undefined ? [] : [selectedPathsState[0]])

  return (
    <div
      ref={panelRef}
      className={panelOnly
        ? undefined
        : ['dsh-fnos-picker', hideShadow ? 'dsh-fnos-picker--flat' : undefined, className].filter(Boolean).join(' ')}
      style={panelOnly
        ? { display: 'contents' }
        : { ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { maxHeight: height, height }), ...style }}
      role={panelOnly ? undefined : 'dialog'}
      aria-label={t('inputPickerTitle')}
    >
      {panelOnly ? null : <div aria-hidden="true" className="dsh-fnos-path-panel-material" />}
      {hideHeader ? null : (
      <div className="dsh-fnos-path-panel-header">
        <span className="dsh-fnos-path-panel-title">{t('inputPickerTitle')}</span>
        {/*
          「新增授权」只在网关环境显示：NAS iframe/App 直调宿主选择器，
          NAS Web 独立页用 `openURL` 在新标签页打开系统授权页；非网关隐藏。
        */}
        {showAuthorizeButton && canManageDirectories ? (
          <Tooltip content={t('authorizeNewDirectory')} zIndex={PICKER_TOOLTIP_Z_INDEX}>
            <button
              type="button"
              className="dsh-fnos-path-panel-new"
              aria-label={t('authorizeNewDirectory')}
              disabled={disabled || authorizing}
              onClick={() => { void authorizeDirectory() }}
            >
              <IconPlus size="small" />
            </button>
          </Tooltip>
        ) : null}
        {onClose === undefined ? null : (
          <button
            type="button"
            className="dsh-fnos-path-panel-close"
            aria-label={t('inputPickerClose')}
            onClick={onClose}
          >
            <IconClose size="small" />
          </button>
        )}
      </div>
      )}
      <div
        ref={treeRef}
        className="dsh-fnos-path-panel-tree-host"
        // 显式关闭自定义右键菜单时，同时拦掉浏览器原生菜单，避免在树区域弹出「另存为/检查」等无关项。
        {...(allowsContextMenu ? {} : { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault() } })}
      >
        {loadingRoots ? (
          <div className="dsh-fnos-path-panel-loading">
            <MenuSkeleton rows={8} withAction className="dsh-fnos-path-panel-skeleton" label={t('loading')} />
          </div>
        ) : rootsError !== undefined ? (
          <DshEmpty
            className="dsh-fnos-picker-empty"
            image={<FnosEmptyIllustration size={96} />}
            title={t('loadFailed')}
            description={(
              <>
                <span>{rootsError}</span>
                <button type="button" className="dsh-fnos-authorized-button" onClick={() => { void reloadRoots() }}>{t('retry')}</button>
              </>
            )}
          />
        ) : treeData.length === 0 ? (
          <DshEmpty
            className="dsh-fnos-picker-empty"
            image={<FnosEmptyIllustration size={96} />}
            description={t('inputPickerEmpty')}
          />
        ) : (
          <Tree
            aria-label={t('inputPickerTitle')}
            multiple={multiple}
            {...(multiple ? { checkRelation: 'unRelated' } : {})}
            treeData={treeData}
            value={value}
            expandedKeys={expandedKeys}
            onExpand={handleExpand}
            loadData={loadData}
            onChange={handleTreeChange}
            onSelect={handleNodeSelect}
            {...(allowsContextMenu ? { onContextMenu: handleContextMenu } : {})}
            disabled={disabled}
            showLine={false}
            className="dsh-fnos-path-panel-tree"
            emptyContent={(
              <DshEmpty
                className="dsh-fnos-picker-empty"
                image={<FnosEmptyIllustration size={96} />}
                description={t('inputPickerEmpty')}
              />
            )}
          />
        )}
      </div>
      {allowsContextMenu && contextMenu !== undefined ? createPortal(
        <div
          ref={menuRef}
          className="dsh-fnos-path-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y, zIndex: PICKER_CONTEXT_MENU_Z_INDEX }}
          role="menu"
          aria-label={t('inputPickerTitle')}
        >
          {showsFileManagerEntry && (
            <button
              type="button"
              className="dsh-fnos-path-context-item"
              role="menuitem"
              onClick={() => { void openFromContextMenu() }}
            >
              {contextMenu.kind === 'directory' ? <IconFolderOpen size="small" /> : <IconFile size="small" />}
              {t('openEntry')}
            </button>
          )}
          {contextMenu.removable ? (
            <button
              type="button"
              className="dsh-fnos-path-context-item"
              role="menuitem"
              onClick={renameFromContextMenu}
            >
              <IconEdit size="small" />
              {t('renameEntry')}
            </button>
          ) : null}
          {contextMenu.removable ? (
            <div className="dsh-fnos-path-context-separator" aria-hidden="true" />
          ) : null}
          {contextMenu.kind !== 'directory' ? null : (
            <>
              <button
                type="button"
                className="dsh-fnos-path-context-item"
                role="menuitem"
                onClick={() => { createFromContextMenu('directory') }}
              >
                <IconFolder size="small" />
                {t('createFolder')}
              </button>
              <button
                type="button"
                className="dsh-fnos-path-context-item"
                role="menuitem"
                onClick={() => { createFromContextMenu('file') }}
              >
                <IconFile size="small" />
                {t('createFile')}
              </button>
            </>
          )}
          <button
            type="button"
            className="dsh-fnos-path-context-item"
            role="menuitem"
            onClick={() => { void copyFullPath() }}
          >
            <IconCopy size="small" />
            {t('copyFullPath')}
          </button>
          {contextMenu.removable ? (
          <Popconfirm
            icon={null}
            zIndex={PICKER_POPCONFIRM_Z_INDEX}
            title={t('deleteDialogTitle')}
            content={deleteConfirmContent}
            okText={t('deleteDialogConfirm')}
            cancelText={t('createDialogCancel')}
            okButtonProps={{ className: 'dsh-fnos-delete-confirm' }}
            position="left"
            onConfirm={() => { void confirmDeleteFromContextMenu() }}
            onCancel={() => { setContextMenu(undefined) }}
          >
            <button
              type="button"
              className="dsh-fnos-path-context-item is-danger"
              role="menuitem"
            >
              <IconDelete size="small" />
              {t('deleteEntry')}
            </button>
          </Popconfirm>
          ) : null}
        </div>,
        document.body,
      ) : null}
      <Modal
        title={createTarget?.kind === 'file' ? t('createDialogFileTitle') : t('createDialogTitle')}
        visible={createTarget !== undefined}
        zIndex={PICKER_MODAL_Z_INDEX}
        onCancel={() => { setCreateTarget(undefined) }}
        onOk={() => { void submitCreate() }}
        okText={t('createDialogConfirm')}
        cancelText={t('createDialogCancel')}
        confirmLoading={creating}
        centered
        width={454}
        className="dsh-fnos-create-dialog"
        okButtonProps={{ className: 'dsh-fnos-create-confirm' }}
        cancelButtonProps={{ className: 'dsh-fnos-create-cancel' }}
      >
        <div className="dsh-fnos-create-form">
          <label className="dsh-fnos-create-label" htmlFor="dsh-fnos-create-name">
            {createTarget?.kind === 'file' ? t('createDialogFileLabel') : t('createDialogFolderLabel')}
            <span className="dsh-fnos-create-required" aria-hidden="true">*</span>
          </label>
          <Input
            id="dsh-fnos-create-name"
            autoFocus
            placeholder={createTarget?.kind === 'file' ? t('createDialogFileTitle') : t('createDialogTitle')}
            value={createName}
            onChange={(value: string) => { setCreateName(value) }}
            onEnterPress={() => { void submitCreate() }}
            {...(createError === undefined ? {} : { validateStatus: 'error' as const })}
          />
          {createError === undefined ? null : <p className="dsh-fnos-create-error">{createError}</p>}
        </div>
      </Modal>
      <Modal
        title={t('renameDialogTitle')}
        visible={renameTarget !== undefined}
        zIndex={PICKER_MODAL_Z_INDEX}
        onCancel={() => { setRenameTarget(undefined) }}
        onOk={() => { void submitRename() }}
        okText={t('createDialogConfirm')}
        cancelText={t('createDialogCancel')}
        confirmLoading={renaming}
        centered
        width={454}
        className="dsh-fnos-create-dialog"
        okButtonProps={{ className: 'dsh-fnos-create-confirm' }}
        cancelButtonProps={{ className: 'dsh-fnos-create-cancel' }}
      >
        <div className="dsh-fnos-create-form">
          <label className="dsh-fnos-create-label" htmlFor="dsh-fnos-rename-name">
            {renameTarget?.kind === 'file' ? t('createDialogFileLabel') : t('createDialogFolderLabel')}
            <span className="dsh-fnos-create-required" aria-hidden="true">*</span>
          </label>
          <Input
            id="dsh-fnos-rename-name"
            autoFocus
            placeholder={displayName(renameTarget?.semanticPath ?? '')}
            value={renameName}
            onChange={(value: string) => { setRenameName(value) }}
            onEnterPress={() => { void submitRename() }}
            {...(renameError === undefined ? {} : { validateStatus: 'error' as const })}
          />
          {renameError === undefined ? null : <p className="dsh-fnos-create-error">{renameError}</p>}
        </div>
      </Modal>
    </div>
  )
}
