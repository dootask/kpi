import { useI18n } from '@/lib/i18n'

type Tone = 'brand' | 'info' | 'warning' | 'danger' | 'neutral'

const toneClasses: Record<Tone, string> = {
  brand: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n()
  let tone: Tone = 'neutral'
  switch (status) {
    case 'reconciled':
    case 'settled':
    case 'closed':
      tone = 'brand'
      break
    case 'suggested':
    case 'partial':
      tone = 'info'
      break
    case 'claiming':
    case 'pending_review':
      tone = 'warning'
      break
    case 'locked':
    case 'void':
      tone = 'neutral'
      break
    default:
      tone = 'neutral'
  }
  const label = (t.status as Record<string, string>)[status] || status
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium leading-tight ${toneClasses[tone]}`}
    >
      {label}
    </span>
  )
}

export function CountBadge({ count, tone = 'neutral' }: { count: number; tone?: Tone }) {
  if (count <= 0) return null
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${toneClasses[tone]}`}
    >
      <span>{count}</span>
    </span>
  )
}
