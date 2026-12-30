import { useI18n } from '@/lib/i18n'

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const map: Record<string, { label: string; cls: string }> = {
    draft: { label: t('statusDraft'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    invited: { label: t('statusInvited'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    confirmed: { label: t('statusConfirmed'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    in_progress: { label: t('statusInProgress'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    partially_received: { label: t('statusPartiallyReceived'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    received: { label: t('statusReceived'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    closed: { label: t('statusClosed'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    on_hold: { label: t('statusOnHold'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    cancelled: { label: t('statusCancelled'), cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
    dispatched: { label: t('statusDispatched'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    exception: { label: t('statusException'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    exception_open: { label: t('statusExceptionOpen'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    exception_resolved: { label: t('statusExceptionResolved'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    open: { label: t('statusOpen'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    in_rectification: { label: t('statusInRectification'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    verified: { label: t('statusVerified'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    pending_reconfirm: { label: t('pendingReconfirmBadge'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    reconfirmed: { label: t('statusConfirmed'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    active: { label: t('statusActive'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    revoked: { label: t('statusRevoked'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    expired: { label: t('statusExpired'), cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
  }
  const entry = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${entry.cls}`}
    >
      {entry.label}
    </span>
  )
}

export function CountPill({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'warning' | 'danger' | 'primary'
}) {
  const toneCls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : tone === 'primary'
          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${toneCls}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function QuantityProgressBar({
  ordered,
  ok,
  ng,
  short,
  pending,
}: {
  ordered: number
  ok: number
  ng: number
  short: number
  pending: number
}) {
  const denom = Math.max(1, ordered)
  const okPct = Math.min(100, (ok / denom) * 100)
  const ngPct = Math.min(100 - okPct, (ng / denom) * 100)
  const shPct = Math.min(100 - okPct - ngPct, (short / denom) * 100)
  const pdPct = Math.min(100 - okPct - ngPct - shPct, (pending / denom) * 100)
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)] flex">
      {okPct > 0 ? (
        <div
          className="h-full bg-[var(--brand)]"
          style={{ width: `${okPct}%` }}
        />
      ) : null}
      {ngPct > 0 ? (
        <div
          className="h-full bg-[var(--danger)]"
          style={{ width: `${ngPct}%` }}
        />
      ) : null}
      {shPct > 0 ? (
        <div
          className="h-full bg-[var(--warning)]"
          style={{ width: `${shPct}%` }}
        />
      ) : null}
      {pdPct > 0 ? (
        <div
          className="h-full bg-[var(--info)] opacity-60"
          style={{ width: `${pdPct}%` }}
        />
      ) : null}
    </div>
  )
}
