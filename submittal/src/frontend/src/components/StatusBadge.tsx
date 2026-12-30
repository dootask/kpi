import { useI18n } from '@/lib/i18n'
import type { SubmittalStatus } from '@/lib/types'

const STATUS_STYLE: Record<SubmittalStatus, string> = {
  draft: 'bg-[var(--fill)] text-[var(--text-2)]',
  precheck: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  under_review: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  revise_required: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  approved_with_conditions: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  approved: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  distributed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  superseded: 'bg-[var(--fill)] text-[var(--text-3)] line-through',
}

export function StatusBadge({ status }: { status: SubmittalStatus }) {
  const { t } = useI18n()
  const cls = STATUS_STYLE[status] ?? 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${cls}`}
    >
      {t(`status_${status}`)}
    </span>
  )
}
