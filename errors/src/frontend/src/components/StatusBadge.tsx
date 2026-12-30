import { t, type Lang } from '@/lib/i18n'
import type { IssuePriority, IssueStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

export function StatusBadge({ status, lang }: { status: IssueStatus; lang: Lang }) {
  const map: Record<IssueStatus, { label: string; cls: string }> = {
    open: {
      label: t(lang, 'statusOpen'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    in_progress: {
      label: t(lang, 'statusInProgress'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    resolved: {
      label: t(lang, 'statusResolved'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    regressed: {
      label: t(lang, 'statusRegressed'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)] font-semibold',
    },
    snoozed: {
      label: t(lang, 'statusSnoozed'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
  }
  const item = map[status] ?? map.open
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none',
        item.cls,
      )}
    >
      {item.label}
    </span>
  )
}

export function PriorityBadge({ priority, lang }: { priority: IssuePriority; lang: Lang }) {
  const map: Record<IssuePriority, { label: string; cls: string }> = {
    p0: { label: t(lang, 'priorityP0'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    p1: { label: t(lang, 'priorityP1'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    p2: { label: t(lang, 'priorityP2'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    p3: { label: t(lang, 'priorityP3'), cls: 'bg-[var(--fill-subtle)] text-[var(--text-3)]' },
  }
  const item = map[priority] ?? map.p2
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none tabular-nums',
        item.cls,
      )}
    >
      {item.label}
    </span>
  )
}

export function NumericPill({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'danger' | 'primary'
}) {
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'primary'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={cn(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums',
        cls,
      )}
    >
      <span>{count}</span>
    </span>
  )
}
