import { cn } from '@/lib/utils'

interface BadgeCountProps {
  count: number
  tone?: 'neutral' | 'primary' | 'warning' | 'danger' | 'info'
  className?: string
}

const toneClasses: Record<NonNullable<BadgeCountProps['tone']>, string> = {
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
  primary: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
}

export function BadgeCount({ count, tone = 'neutral', className }: BadgeCountProps) {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums',
        toneClasses[tone],
        className,
      )}
    >
      <span>{count}</span>
    </span>
  )
}
