import { useI18n } from '@/lib/i18n'
import type { CaseStatus, Severity } from '@/lib/types'

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    S1: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    S2: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    S3: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    S4: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold leading-none tabular-nums whitespace-nowrap ${styles[severity] || styles.S3}`}
    >
      {severity}
    </span>
  )
}

export function StatusBadge({ status }: { status: CaseStatus }) {
  const { t } = useI18n()
  const styles: Record<CaseStatus, string> = {
    new: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    triaged: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    contained: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    investigating: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    actioning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    verifying: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    closed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    rejected: 'bg-[var(--fill)] text-[var(--text-3)]',
    reopened: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status] || styles.new}`}
    >
      {t.status[status] || status}
    </span>
  )
}

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'danger' | 'brand'
}) {
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'brand'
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
