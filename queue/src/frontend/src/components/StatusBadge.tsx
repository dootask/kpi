import { useI18n } from '@/lib/i18n'
import type { TicketPriority, TicketStatus } from '@/lib/types'

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const { t } = useI18n()
  const styles: Record<TicketStatus, { cls: string; label: string }> = {
    waiting: {
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
      label: t('statusWaiting'),
    },
    called: {
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
      label: t('statusCalled'),
    },
    serving: {
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      label: t('statusServing'),
    },
    completed: {
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
      label: t('statusCompleted'),
    },
    missed: {
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
      label: t('statusMissed'),
    },
    cancelled: {
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
      label: t('statusCancelled'),
    },
    transferred: {
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
      label: t('statusTransferred'),
    },
    expired: {
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
      label: t('statusExpired'),
    },
  }
  const s = styles[status] ?? styles.waiting
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${s.cls}`}
    >
      {s.label}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  const { t } = useI18n()
  if (priority === 'normal') return null
  const isVip = priority === 'vip'
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap ${
        isVip
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
      }`}
    >
      {isVip ? t('prioVip') : t('prioPriority')}
    </span>
  )
}

export function WindowStatusBadge({
  status,
}: {
  status: 'open' | 'paused' | 'closed'
}) {
  const { t } = useI18n()
  const cls =
    status === 'open'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : status === 'paused'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : 'bg-[var(--fill)] text-[var(--text-3)]'
  const label =
    status === 'open'
      ? t('windowOpen')
      : status === 'paused'
        ? t('windowPaused')
        : t('windowClosed')
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  )
}
