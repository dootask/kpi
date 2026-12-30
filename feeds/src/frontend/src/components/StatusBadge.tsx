import { useI18n } from '@/lib/i18n'

export function CountPill({
  count,
  tone = 'muted',
}: {
  count: number
  tone?: 'muted' | 'brand' | 'danger' | 'warning'
}) {
  if (count <= 0) return null
  const cls =
    tone === 'brand'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'danger'
        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
        : tone === 'warning'
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count > 999 ? '999+' : count}</span>
    </span>
  )
}

export function SourceStatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const map: Record<string, { label: string; cls: string; dot: string }> = {
    active: {
      label: t('sourceActive'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      dot: 'bg-[var(--brand)]',
    },
    backoff: {
      label: t('sourceBackoff'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
      dot: 'bg-[var(--warning)]',
    },
    paused: {
      label: t('sourcePaused'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
      dot: 'bg-[var(--danger)]',
    },
    pending: {
      label: t('sourcePending'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
      dot: 'bg-[var(--text-3)]',
    },
  }
  const info = map[status] ?? map.pending
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${info.cls}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${info.dot}`} />
      <span>{info.label}</span>
    </span>
  )
}

export function TriageStatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const map: Record<string, { label: string; cls: string }> = {
    pending: {
      label: t('triagePending'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    claimed: {
      label: t('triageClaimed'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    followed: {
      label: t('triageFollowed'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    ignored: {
      label: t('triageIgnored'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
  }
  const info = map[status] ?? map.pending
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${info.cls}`}
    >
      {info.label}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: string }) {
  const { t } = useI18n()
  if (priority === 'normal') return null
  const cls =
    priority === 'urgent'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${cls}`}
    >
      {priority === 'urgent' ? t('priorityUrgent') : t('priorityHigh')}
    </span>
  )
}
