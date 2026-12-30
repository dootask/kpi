import { useI18n, type I18nKey } from '@/lib/i18n'

const STYLE_MAP: Record<string, string> = {
  draft: 'bg-[var(--fill)] text-[var(--text-2)]',
  pending_review: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  validation_failed: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  issued: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  revised: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  active: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  superseded: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  voided: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  revoked: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  expired: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  const key = `status_${status}` as I18nKey
  const label = t(key) || status
  const cls = STYLE_MAP[status] ?? 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  )
}
