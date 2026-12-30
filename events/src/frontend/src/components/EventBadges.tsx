import { useLocale } from '@/lib/i18n'
import type {
  EventStatus,
  EventType,
  EventVisibility,
  RegistrationStatus,
} from '@/lib/types'
import { cn } from '@/lib/utils'

const EVENT_STATUS_STYLE: Record<EventStatus, string> = {
  ongoing: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  published: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  draft: 'bg-[var(--fill)] text-[var(--text-2)]',
  ended: 'bg-[var(--fill)] text-[var(--text-3)]',
  cancelled: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
}

const EVENT_TYPE_STYLE: Record<EventType, string> = {
  team_building: 'bg-[var(--cyan-soft)] text-[var(--cyan-text)]',
  salon: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  training: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
  launch: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  seminar: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
}

const REG_STATUS_STYLE: Record<RegistrationStatus, string> = {
  approved: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  pending: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  waitlisted: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  cancelled: 'bg-[var(--fill)] text-[var(--text-3)]',
}

export function EventStatusBadge({
  status,
  className,
}: {
  status: EventStatus
  className?: string
}) {
  const { t } = useLocale()
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none',
        EVENT_STATUS_STYLE[status] ?? 'bg-[var(--fill)] text-[var(--text-2)]',
        className,
      )}
    >
      {status === 'ongoing' && (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand)]" />
      )}
      <span>{t(`status_${status}`)}</span>
    </span>
  )
}

export function EventTypeBadge({
  eventType,
  className,
}: {
  eventType: EventType
  className?: string
}) {
  const { t } = useLocale()
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none',
        EVENT_TYPE_STYLE[eventType] ?? 'bg-[var(--fill)] text-[var(--text-2)]',
        className,
      )}
    >
      <span>{t(`type_${eventType}`)}</span>
    </span>
  )
}

export function VisibilityBadge({
  visibility,
  className,
}: {
  visibility: EventVisibility
  className?: string
}) {
  const { t } = useLocale()
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-2)]',
        className,
      )}
    >
      <span>{t(`vis_${visibility}`)}</span>
    </span>
  )
}

export function RegStatusBadge({
  status,
  waitlistPosition,
  className,
}: {
  status: RegistrationStatus
  waitlistPosition?: number
  className?: string
}) {
  const { t } = useLocale()
  const label =
    status === 'waitlisted' && waitlistPosition && waitlistPosition > 0
      ? t('waitlistRank', { n: waitlistPosition })
      : t(`regStatus_${status}`)
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none',
        REG_STATUS_STYLE[status] ?? 'bg-[var(--fill)] text-[var(--text-2)]',
        className,
      )}
    >
      <span>{label}</span>
    </span>
  )
}
