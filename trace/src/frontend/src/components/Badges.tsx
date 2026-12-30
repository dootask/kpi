import { useI18n } from '@/lib/i18n'

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'brand' | 'warning' | 'danger' | 'neutral'
}) {
  const cls =
    tone === 'brand'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : tone === 'danger'
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : 'bg-[var(--fill-button)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function LotStatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const label =
    (t.lotStatus as Record<string, string>)[status] ?? status
  const cls =
    status === 'quarantined' || status === 'scrapped'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : status === 'open' || status === 'released'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : status === 'partially_consumed'
          ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${cls}`}>
      {label}
    </span>
  )
}

export function DataQualityBadge({ quality }: { quality: string }) {
  const { t } = useI18n()
  const label = (t.quality as Record<string, string>)[quality] ?? quality
  if (quality === 'complete') {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium leading-tight text-[var(--primary-text)]">
        {label}
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium leading-tight text-[var(--warning-text)]">
      <span className="size-1.5 rounded-full bg-[var(--warning)]" />
      {label}
    </span>
  )
}

export function LotTypeBadge({ lotType }: { lotType: string }) {
  const { t } = useI18n()
  const label = (t.lotType as Record<string, string>)[lotType] ?? lotType
  const cls =
    lotType === 'rework'
      ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
      : lotType === 'finished'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : lotType === 'subcontract'
          ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium leading-tight ${cls}`}>
      {label}
    </span>
  )
}

export function RecallStatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const label = (t.recallStatus as Record<string, string>)[status] ?? status
  const cls =
    status === 'closed'
      ? 'bg-[var(--fill)] text-[var(--text-2)]'
      : status === 'approved' || status === 'executing'
        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
        : status === 'assessed'
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--info-soft)] text-[var(--info-text)]'
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${cls}`}>
      {label}
    </span>
  )
}
