/**
 * 工具箱里「一个模块」的统一外壳。
 *
 * ## 为什么要有它
 *
 * 工具箱里三块内容（npm 镜像管理、修复插件安装异常、清理 agent skill）原先各写
 * 一套结构：
 *
 * | 模块 | 标题元素 | 字号 |
 * | --- | --- | --- |
 * | npm 镜像管理 | `<strong class="…mirror-title">` | 14px |
 * | 修复插件安装异常 | `<h3 class="…authorized-card-name">` | 16px |
 * | 清理 agent skill | `<strong>`（无类名，继承） | 随父级 |
 *
 * 同一列卡片里字号与层级各不相同，看起来像三个不同来源拼在一起。这里收敛成
 * 一个组件：**标题 16px、说明与其余文案不超过 16px、动作一律右对齐**。
 *
 * ## 骨架也在这里
 *
 * 数据未就绪时不再用「检测中…」这样一行字顶着——那一行既没有真实行的尺寸，加载
 * 完成时会让整块高度跳变，也不该与「未安装」「已安装」这两种真实状态共用视觉。
 * `ToolboxSectionSkeleton` 用**真实行同名的类名**占位，高度与加载完成后一致。
 *
 * @module dsh-fnos/components/ToolboxSection
 */

import type { ReactNode } from 'react'
import { DshSkeleton } from '@tnnevol/dsh-semi-ui'

export interface ToolboxSectionProps {
  /** 标题元素的 id；`aria-labelledby` 指向它。 */
  readonly id: string
  /** 模块标题。 */
  readonly title: ReactNode
  /** 标题右侧的徽标（如 `nrm 2.1.0`），跟随标题基线。 */
  readonly badge?: ReactNode
  /** 标题下方的一句话说明。 */
  readonly description?: ReactNode
  /** 右侧动作；多个按钮直接并列即可。 */
  readonly action?: ReactNode
  /** 模块主体：列表、结果、空态等。 */
  readonly children?: ReactNode
}

/**
 * 工具箱的一个模块。
 * @param props - 见 {@link ToolboxSectionProps}。
 * @returns 区块。
 */
export function ToolboxSection(
  { id, title, badge, description, action, children }: ToolboxSectionProps,
): ReactNode {
  return (
    <section className="dsh-fnos-tool-section" aria-labelledby={id}>
      <header className="dsh-fnos-tool-section-head">
        <div className="dsh-fnos-tool-section-text">
          <h3 id={id} className="dsh-fnos-tool-section-title">
            {title}
            {badge}
          </h3>
          {description === undefined ? null : (
            <p className="dsh-fnos-tool-section-description">{description}</p>
          )}
        </div>
        {action === undefined ? null : <div className="dsh-fnos-tool-section-action">{action}</div>}
      </header>
      {children}
    </section>
  )
}

export interface ToolboxSectionSkeletonProps {
  /** 占位的行数；默认 2。 */
  readonly rows?: number
  /** 每行右端是否留一个按钮宽度的占位（列表带动作时用）。 */
  readonly withAction?: boolean
  /** 读屏播报的文案（「加载中」）。 */
  readonly label: string
}

/**
 * 模块加载骨架。
 *
 * 用真实行的类名（`dsh-fnos-tool-section-row`）做占位，保证加载完成前后高度一致；
 * 只呈现灰条与 shimmer，**不呈现**「未安装」「已安装」这类真实状态的任何元素。
 *
 * `placeholder` 必须走属性而不是 children：Semi 的 `Skeleton` 把 children 当作
 * 「加载完成后要显示的内容」，`loading` 为真时不渲染，于是产出空 DOM、高度 0
 * ——真机上表现为一片空白。
 *
 * @param props - 见 {@link ToolboxSectionSkeletonProps}。
 * @returns 骨架。
 */
export function ToolboxSectionSkeleton(
  { rows = 2, withAction = false, label }: ToolboxSectionSkeletonProps,
): ReactNode {
  return (
    <div className="dsh-fnos-tool-section-skeleton" aria-busy="true" aria-live="polite">
      <span className="dsh-fnos-visually-hidden">{label}</span>
      <DshSkeleton
        active
        placeholder={(
          <>
            {Array.from({ length: rows }, (_unused, index) => (
              <div key={index} className="dsh-fnos-tool-section-row dsh-fnos-tool-section-skeleton-row">
                <DshSkeleton.Title className="dsh-fnos-tool-section-skeleton-line" />
                {withAction ? <DshSkeleton.Button className="dsh-fnos-tool-section-skeleton-action" /> : null}
              </div>
            ))}
          </>
        )}
      />
    </div>
  )
}