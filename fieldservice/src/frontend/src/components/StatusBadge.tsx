import { useT } from '@/lib/i18n'
import type { Priority, ServiceType, TaskStatus } from '@/lib/types'

const statusStyles: Record<TaskStatus, string> = {
  draft: 'bg-[var(--fill)] text-[var(--text-2)]',
  assigned: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  en_route: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  on_site: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  working: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  pending_customer: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  cancelled: 'bg-[var(--fill)] text-[var(--text-3)]',
  revisit_required: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  const { t } = useT()
  const key = `status_${status}` as const
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusStyles[status] ?? statusStyles.draft}`}
    >
      {t(key)}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useT()
  const cls =
    priority === 'urgent'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : priority === 'high'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}
    >
      {t(`prio_${priority}` as const)}
    </span>
  )
}

export function ServiceTypeBadge({ type }: { type: ServiceType }) {
  const { t } = useT()
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
      {t(`type_${type}` as const)}
    </span>
  )
}
