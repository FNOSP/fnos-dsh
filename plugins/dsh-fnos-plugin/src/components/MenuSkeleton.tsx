/**
 * 菜单数据块的统一加载骨架。
 *
 * 占位内容必须经 Semi `Skeleton` 的 `placeholder` 传入：`children` 是加载完成后
 * 才渲染的真实内容，写在 children 里会在 loading 默认值 true 时产出空 DOM。
 * 这里统一补上 `active`、`aria-busy` 与读屏文案，各菜单只决定行数与动作占位。
 *
 * @module dsh-fnos/components/MenuSkeleton
 */

import type { ReactNode } from 'react'
import { DshSkeleton } from '@tnnevol/dsh-semi-ui'

export interface MenuSkeletonProps {
  /** 占位行数；默认 3。 */
  readonly rows?: number
  /** 每行右侧是否保留一个动作按钮宽度的占位。 */
  readonly withAction?: boolean
  /** 读屏播报的加载文案。 */
  readonly label: string
  /** 附加在根容器的类名。 */
  readonly className?: string
  /** 自定义占位内容（图表、表单字段等特殊形状）；提供时忽略 rows/withAction。 */
  readonly placeholder?: ReactNode
  /** `form` 用标签 + 输入框 + 操作按钮的风形骨架，`runtime` 用运行读数与图表骨架。 */
  readonly variant?: 'list' | 'form' | 'runtime' | 'runtime-ports' | 'runtime-metrics'
}

/**
 * 统一骨架块。
 * @param props - 见 {@link MenuSkeletonProps}。
 * @returns 带可访问性语义的骨架。
 */
export function MenuSkeleton(
  { rows = 3, withAction = false, label, className, placeholder, variant = 'list' }: MenuSkeletonProps,
): ReactNode {
  const rootClass = className === undefined ? 'dsh-fnos-menu-skeleton' : `dsh-fnos-menu-skeleton ${className}`
  if (variant === 'form') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite">
        <span className="dsh-fnos-visually-hidden">{label}</span>
        <div className="dsh-fnos-webconfig-skeleton">
          <DshSkeleton
            active
            placeholder={(
              <>
                {Array.from({ length: rows }, (_unused, index) => (
                  <div key={index} className="dsh-fnos-webconfig-skeleton-field">
                    <DshSkeleton.Title className="dsh-fnos-webconfig-skeleton-label" />
                    <DshSkeleton.Title className="dsh-fnos-webconfig-skeleton-input" />
                  </div>
                ))}
                {withAction ? (
                  <div className="dsh-fnos-webconfig-skeleton-actions">
                    <DshSkeleton.Button className="dsh-fnos-webconfig-skeleton-action" />
                    <DshSkeleton.Button className="dsh-fnos-webconfig-skeleton-action" />
                  </div>
                ) : null}
              </>
            )}
          />
        </div>
      </div>
    )
  }
  if (variant === 'runtime' || variant === 'runtime-ports' || variant === 'runtime-metrics') {
    return (
      <div className={rootClass} aria-busy="true" aria-live="polite">
        <span className="dsh-fnos-visually-hidden">{label}</span>
        <DshSkeleton
          active
          placeholder={(
            <>
              {variant === 'runtime-metrics' ? null : (
                <div className="dsh-fnos-runtime-ports-skeleton">
                  {[0, 1, 2].map(index => (
                    <div key={index}>
                      <DshSkeleton.Title className="dsh-fnos-runtime-skeleton-label" />
                      <DshSkeleton.Title className="dsh-fnos-runtime-skeleton-value" />
                    </div>
                  ))}
                </div>
              )}
              {variant === 'runtime-ports' ? null : (
                <>
                  <div className="dsh-fnos-runtime-now-skeleton">
                    {[0, 1, 2, 3, 4].map(index => (
                      <div key={index}>
                        <DshSkeleton.Title className="dsh-fnos-runtime-skeleton-label" />
                        <DshSkeleton.Title className="dsh-fnos-runtime-skeleton-value" />
                      </div>
                    ))}
                  </div>
                  <div className="dsh-fnos-runtime-chart-skeleton">
                    <DshSkeleton.Title className="dsh-fnos-runtime-chart-skeleton-line" />
                  </div>
                </>
              )}
            </>
          )}
        />
      </div>
    )
  }
  return (
    <div className={rootClass} aria-busy="true" aria-live="polite">
      <span className="dsh-fnos-visually-hidden">{label}</span>
      <DshSkeleton
        active
        placeholder={placeholder ?? (
          <>
            {Array.from({ length: rows }, (_unused, index) => (
              <div key={index} className="dsh-fnos-menu-skeleton-row">
                <DshSkeleton.Title className="dsh-fnos-menu-skeleton-line" />
                {withAction ? <DshSkeleton.Button className="dsh-fnos-menu-skeleton-action" /> : null}
              </div>
            ))}
          </>
        )}
      />
    </div>
  )
}
