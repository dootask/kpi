import { cn } from '@/lib/utils'

export function BadgeCount({
  count,
  tone = 'neutral',
  className,
}: {
  count: number | string
  tone?: 'neutral' | 'primary' | 'warning' | 'danger' | 'info'
  className?: string
}) {
  const toneClass =
    tone === 'primary'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : tone === 'danger'
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : tone === 'info'
            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
            : 'bg-[var(--fill)] text-[var(--text-2)]'

  return (
    <span
      className={cn(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums',
        toneClass,
        className,
      )}
    >
      <span>{count}</span>
    </span>
  )
}
