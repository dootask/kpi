import { useI18n } from '@/lib/i18n'

export function PriorityBadge({ priority }: { priority: string }) {
  const { t } = useI18n()
  const map: Record<string, { label: string; cls: string }> = {
    critical: {
      label: t('prioCritical'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    high: {
      label: t('prioHigh'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    medium: {
      label: t('prioMedium'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    low: {
      label: t('prioLow'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    unknown: {
      label: t('prioUnknown'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
  }
  const item = map[priority] ?? map.unknown
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium leading-none ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const map: Record<string, { label: string; cls: string }> = {
    new: { label: t('statusNew'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    triaged: { label: t('statusTriaged'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    assigned: { label: t('statusAssigned'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    remediating: { label: t('statusRemediating'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    pending_retest: { label: t('statusPendingRetest'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    resolved: { label: t('statusResolved'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    reopened: { label: t('statusReopened'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    false_positive_pending: { label: t('statusFpPending'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    false_positive: { label: t('statusFalsePositive'), cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
    exception_pending: { label: t('statusExcPending'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    accepted_risk: { label: t('statusAcceptedRisk'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
  }
  const item = map[status] ?? { label: status, cls: 'bg-[var(--fill)] text-[var(--text-2)]' }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium leading-none ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function CountPill({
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
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count}</span>
    </span>
  )
}
