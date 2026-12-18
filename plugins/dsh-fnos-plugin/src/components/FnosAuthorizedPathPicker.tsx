/**
 * fnOS 授权目录选择器的会话浮层面板（会话适配层，FNOS-034/072）。
 *
 * 挂在 `conversation.input.overlay`：只负责会话相关的业务——工具栏开关 store、
 * 输入草稿与引用的插入/移除、面板收起时的外部点击与 Esc、滚动位置与展开状态
 * 的跨收起保留，以及按可用空间钳制的最大高度。
 *
 * 目录树、授权、右键菜单与新建/重命名/删除弹框已抽到独立通用组件
 * `FnosAuthorizedPicker`，这里不再重复实现。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { useAnchoredMaxHeight } from '@deepseek-ai/dsh-client-ui-primitives'
import { FNOS_REFERENCE_SOURCE, type FnosInputReference, createFnosInputReference } from '../client/input-references/input-references.ts'
import { planFnosOccurrenceRemovals, reconcileFnosOperationOccurrences, type PendingFnosOccurrence, type TrackedFnosOccurrence } from '../client/input-references/input-reference-operation.ts'
import { usePickerOpen, type PickerOpenStore } from '../client/input-references/picker-store.ts'
import type { AuthorizedEntry } from '../contracts/authorized-directories-contract.ts'
import { FnosAuthorizedPicker, type FnosAuthorizedPickerSelection } from './FnosAuthorizedPicker.tsx'

const EMPTY_TREE_VALUE: string[] = []

/**
 * 视口顶部的安全距离。
 *
 * 与上游斜杠菜单同一取值：会话头部占 76px，再留 8px 空气，面板长高时停在
 * 头部下方而不是从头部底下滑出去。
 */
const PANEL_TOP_MARGIN = 84

/** 面板设计上限高度；运行时按上方可用空间再钳制。 */
const PANEL_MAX_HEIGHT = 420

export type FnosAuthorizedPathPanelProps =
  & PropsRuntime<'conversation.input.overlay'>
  & PropsLocale<'settings.dsh-fnos'>
  & {
    /** 与工具栏触发器共享的开关 store。 */
    store: PickerOpenStore
    insertReferences: (input: { draft: string, draftRev: number, occurrences?: readonly { readonly length: number }[] }, references: readonly FnosInputReference[]) => readonly FnosInputReference[]
  }

/** 选择器浮层：展开时渲染树，收起时渲染 null（槽位锚点保持挂载）。 */
export function FnosAuthorizedPathPanel({ useInput, inputActions, sessionId, store, insertReferences, t }: FnosAuthorizedPathPanelProps) {
  const input = useInput((state: InputState) => state)
  // 必须走 store 的订阅钩子：直接读 `store.isOpen(...)` 不会在开关变化时重渲染。
  const open = usePickerOpen(store, sessionId)
  const panelRef = useRef<HTMLDivElement>(null)
  const [desiredPaths, setDesiredPaths] = useState<string[] | undefined>()
  const insertedTreePaths = useRef(new Set<string>())
  const pendingInsertedOccurrences = useRef(new Map<string, PendingFnosOccurrence>())
  const currentOperationOccurrences = useRef(new Map<number, TrackedFnosOccurrence>())
  const pendingRemovalPaths = useRef(new Set<string>())
  const operationBaselineOccurrenceIds = useRef(new Set<number>())
  const [reloadSignal, setReloadSignal] = useState(0)
  const [floatingOpen, setFloatingOpen] = useState(false)
  // 展开状态由面板持有：面板收起时子树会卸载，交给 Semi 的内部状态就丢了。
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  // 滚动位置同理：收起时记住，重新展开后还原（勾选状态不还原）。
  const scrollTopRef = useRef(0)
  const busy = input.phase === 'adjudicating' || input.phase === 'submitting'
  const value = desiredPaths ?? EMPTY_TREE_VALUE
  const maxHeight = useAnchoredMaxHeight(panelRef, PANEL_MAX_HEIGHT, open, PANEL_TOP_MARGIN)

  // 展开/收起时重置本次会话级选择与对账状态。
  const occurrencesRef = useRef(input.occurrences)
  occurrencesRef.current = input.occurrences
  useEffect(() => {
    operationBaselineOccurrenceIds.current.clear()
    insertedTreePaths.current.clear()
    pendingInsertedOccurrences.current.clear()
    currentOperationOccurrences.current.clear()
    pendingRemovalPaths.current.clear()
    if (!open) {
      setDesiredPaths(undefined)
      return
    }
    operationBaselineOccurrenceIds.current = new Set(
      occurrencesRef.current
        .filter(occurrence => occurrence.source === FNOS_REFERENCE_SOURCE)
        .map(occurrence => occurrence.occurrenceId),
    )
    setDesiredPaths(EMPTY_TREE_VALUE)
    setFloatingOpen(false)
    // 每次展开都要求通用组件重拉根列表。
    setReloadSignal(current => current + 1)
  }, [open])

  /**
   * 展开/收起与滚动位置跨「收起 → 重新展开」保留。
   * 面板收起时子树会卸载，Semi Tree 内部的展开与滚动状态随之丢失；
   * 勾选状态则按每次操作重新开始。
   */
  useEffect(() => {
    if (!open) return
    const treeHost = panelRef.current
    if (treeHost === null) return
    const container = treeHost.querySelector<HTMLElement>('.dsh-fnos-path-panel-tree')
    if (container === null) return
    const frame = requestAnimationFrame(() => {
      container.scrollTop = scrollTopRef.current
    })
    const onScroll = (): void => { scrollTopRef.current = container.scrollTop }
    container.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      container.removeEventListener('scroll', onScroll)
    }
  }, [open])

  const insertSelectedPaths = useCallback((paths: readonly string[]): void => {
    const pending = paths
      .filter(path => !insertedTreePaths.current.has(path))
      .map(path => ({ path, entry: entriesRef.current.get(path) }))
      .flatMap(item => {
        if (item.entry === undefined) return []
        const reference = createFnosInputReference(item.entry.kind, item.entry.path, item.entry.semanticPath)
        return reference === undefined ? [] : [{ path: item.path, reference }]
      })
    if (pending.length === 0) return
    const inserted = insertReferences(
      { draft: input.draft, draftRev: input.draftRev, occurrences: input.occurrences },
      pending.map(item => item.reference),
    )
    const insertedRefs = new Set(inserted.map(reference => reference.ref))
    for (const item of pending) {
      if (!insertedRefs.has(item.reference.ref)) continue
      insertedTreePaths.current.add(item.path)
      pendingInsertedOccurrences.current.set(item.reference.ref, {
        path: item.path,
        ref: item.reference.ref,
        trailingSeparator: true,
      })
    }
  }, [input.draft, input.draftRev, input.occurrences, insertReferences])

  // 供插入路径使用的条目缓存由通用组件通过回调传入的条目补充；这里只记录当前已知条目。
  const entriesRef = useRef(new Map<string, AuthorizedEntry>())

  useEffect(() => {
    if (desiredPaths === undefined) return
    // 异步加载的子节点在勾选那一刻可能还不在缓存里；选择变化时重试。
    insertSelectedPaths(desiredPaths)
  }, [desiredPaths, insertSelectedPaths])

  useEffect(() => {
    if (desiredPaths === undefined) return
    const result = reconcileFnosOperationOccurrences({
      baselineOccurrenceIds: operationBaselineOccurrenceIds.current,
      pendingOccurrences: pendingInsertedOccurrences.current,
      trackedOccurrences: currentOperationOccurrences.current,
      occurrences: input.occurrences,
      pendingRemovalPaths: pendingRemovalPaths.current,
    })
    pendingInsertedOccurrences.current = result.pendingOccurrences
    currentOperationOccurrences.current = result.trackedOccurrences
    if (result.removedPaths.size === 0) return
    for (const path of result.removedPaths) insertedTreePaths.current.delete(path)
    setDesiredPaths(current => current?.filter(path => !result.removedPaths.has(path)))
  }, [desiredPaths, input.occurrences])

  // 取消勾选（或条目被删除）后把对应引用从草稿里移除：逐个读取实时修订号，
  // 用空文本替换该 chip 的原子跨度，保留其余引用的 occurrence 不变。
  useEffect(() => {
    if (desiredPaths === undefined) return
    const steps = planFnosOccurrenceRemovals({
      draft: input.draft,
      occurrences: input.occurrences,
      trackedOccurrences: currentOperationOccurrences.current,
      pendingRemovalPaths: pendingRemovalPaths.current,
    })
    if (steps.length === 0) return
    for (const step of steps) {
      const draftRev = inputActions.captureInsertion().draftRev
      if (!inputActions.insertText('', { ...step.span, draftRev })) break
      pendingRemovalPaths.current.delete(step.path)
      currentOperationOccurrences.current.delete(step.occurrenceId)
    }
  }, [desiredPaths, input.draft, input.occurrences, inputActions])

  const close = useCallback(() => { store.set(sessionId, false) }, [store, sessionId])

  // 点击输入卡片之外收起。卡片内部（含面板自身与文本域）不关闭。
  useEffect(() => {
    if (!open || floatingOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) return
      if (panelRef.current?.contains(event.target) === true) return
      const card = panelRef.current?.closest('[data-composer-card]')
      if (card?.contains(event.target) === true) return
      // 通用组件里的 Modal/Popconfirm/右键菜单经 Portal 挂到 body，不在面板节点内；
      // 以 floatingOpen 标记让路，避免点击弹框内部误关面板。
      if (event.target instanceof Element && event.target.closest('.dsh-fnos-create-dialog, .dsh-fnos-path-context-menu, .semi-popconfirm, .semi-modal-wrap') !== null) return
      close()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => { document.removeEventListener('pointerdown', onPointerDown, true) }
  }, [open, floatingOpen, close])

  // Esc 同理：弹层自己处理 Esc，面板不能抢在它前面把自己整个关掉。
  useEffect(() => {
    if (!open || floatingOpen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown) }
  }, [open, floatingOpen, close])

  /** 多选变化：更新受控值并把新增勾选即时插入草稿引用（取消勾选在下方对账中移除）。 */
  const handleChange = useCallback((nextPaths: string[]): void => {
    for (const path of insertedTreePaths.current) {
      if (!nextPaths.includes(path)) {
        insertedTreePaths.current.delete(path)
        pendingRemovalPaths.current.add(path)
      }
    }
    setDesiredPaths(nextPaths)
    insertSelectedPaths(nextPaths)
  }, [insertSelectedPaths])

  /** 通用组件每次拉取到条目时同步缓存，供引用插入查找条目。 */
  const handleEntries = useCallback((entries: readonly AuthorizedEntry[], parent?: string): void => {
    if (parent === undefined) entriesRef.current.clear()
    for (const entry of entries) entriesRef.current.set(entry.path, entry)
  }, [])

  /** 单选（会话面板为多选，此回调仅用于保持接口完整）。 */
  const handleSelect = useCallback((_selection: FnosAuthorizedPickerSelection): void => {
    void _selection
  }, [])

  // 通用组件删除条目后，把被删条目对应的选中路径与已插入引用一并处理。
  const handleEntryRemoved = useCallback((path: string): void => {
    entriesRef.current.delete(path)
    setDesiredPaths(current => current?.filter(item => item !== path))
  }, [])

  const handleExpand = useCallback((keys: string[]): void => {
    setExpandedKeys(keys)
  }, [])

  if (!open) return null

  return (
    <div
      ref={panelRef}
      className="dsh-fnos-path-panel"
      style={{ maxHeight }}
      role="dialog"
      aria-label={t('inputPickerTitle')}
    >
      {/* 玻璃磨砂背景层：与 DSH 指令面板同一套 material，单独一层承载
          backdrop-filter，避免把面板变成 fixed 后代的包含块。 */}
      <div aria-hidden="true" className="dsh-fnos-path-panel-material" />
      <FnosAuthorizedPicker
        t={t}
        title={t('inputPickerTitle')}
        selectionMode="multiple"
        selectionType="both"
        showAuthorizeButton
        allowContextMenu
        value={value}
        expandedKeys={expandedKeys}
        onExpand={handleExpand}
        onChange={handleChange}
        onSelect={handleSelect}
        onFloatingChange={setFloatingOpen}
        onEntries={handleEntries}
        onEntryRemoved={handleEntryRemoved}
        reloadSignal={reloadSignal}
        disabled={busy}
        panelOnly
        onClose={close}
      />
    </div>
  )
}
