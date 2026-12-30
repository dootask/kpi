import { useI18n } from '@/lib/i18n'

export function statusTone(status: string): string {
  switch (status) {
    case 'calibrated':
    case 'active':
    case 'approved_pass':
    case 'approved':
    case 'closed':
    case 'allowed':
    case 'sent':
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    case 'due_soon':
    case 'sent_out':
    case 'awaiting_review':
    case 'results_entered':
    case 'in_review':
    case 'allowed_temp_release':
    case '30d':
    case '7d':
    case 'pending':
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
    case 'failed':
    case 'quarantined':
    case 'approved_fail':
    case 'overdue':
    case '1d':
    case 'blocked':
    case 'open':
      return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
    case 'planned':
      return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    default:
      return 'bg-[var(--fill)] text-[var(--text-2)]'
  }
}

export function StatusBadge({
  status,
  prefix = 'status_',
  label,
}: {
  status: string
  prefix?: string
  label?: string
}) {
  const { t } = useI18n()
  const text = label ?? t(`${prefix}${status}`)
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${statusTone(status)}`}
    >
      {text}
    </span>
  )
}
