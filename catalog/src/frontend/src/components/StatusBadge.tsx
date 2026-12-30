export type BadgeTone = 'primary' | 'warning' | 'danger' | 'info' | 'neutral'

const TONE_CLASS: Record<BadgeTone, string> = {
  primary: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
}

export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: BadgeTone
  children: React.ReactNode
  className?: string
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${TONE_CLASS[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function CountPill({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: BadgeTone
}) {
  if (count <= 0) return null
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${TONE_CLASS[tone]}`}
    >
      <span>{count > 99 ? '99+' : count}</span>
    </span>
  )
}
