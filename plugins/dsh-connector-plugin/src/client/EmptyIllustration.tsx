/**
 * 连接器缺省页插画。
 *
 * 复用 `dsh-fnos-plugin` 的缺省页几何线稿（空容器 + 断开连线），
 * 不引入 Semi 的人偶插画，保持与 DSH 面板一致的克制风格。
 * `stroke="currentColor"` 自动跟随亮/暗主题，不需要维护两套图片。
 *
 * @module dsh-connector/client/EmptyIllustration
 */
export interface EmptyIllustrationProps {
  /** 边长（px）。缺省页里通常用 120–160。 */
  readonly size?: number
  readonly className?: string
}

export function EmptyIllustration({ size = 140, className }: EmptyIllustrationProps): React.ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 140 140"
      fill="none"
      className={className}
      role="img"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="26" y="40" width="88" height="62" rx="10" opacity="0.55" />
      <path d="M40 58h26M40 70h16" opacity="0.35" />
      <path d="M78 84h10" opacity="0.55" />
      <circle cx="97" cy="84" r="4" opacity="0.55" />
      <circle cx="70" cy="24" r="3.5" opacity="0.35" />
    </svg>
  )
}
