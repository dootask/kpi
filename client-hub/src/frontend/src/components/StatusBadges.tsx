import { useI18n } from '@/lib/i18n'
import type {
  ClientRequestStatus,
  MilestoneStatus,
  ProjectStatus,
} from '@/lib/types'

const PROJECT_TONE: Record<ProjectStatus, string> = {
  preparing: 'bg-[var(--fill)] text-[var(--text-2)]',
  delivering: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  accepting: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  archived: 'bg-[var(--fill)] text-[var(--text-3)]',
}

const MILESTONE_TONE: Record<MilestoneStatus, string> = {
  not_started: 'bg-[var(--fill)] text-[var(--text-3)]',
  in_progress: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  pending_acceptance: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  approved: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  changes_requested: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
}

const REQUEST_TONE: Record<ClientRequestStatus, string> = {
  pending: 'bg-[var(--fill)] text-[var(--text-2)]',
  submitted: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  approved: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  revision_requested: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const { t } = useI18n()
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${PROJECT_TONE[status] || PROJECT_TONE.delivering}`}
    >
      {t(`status.${status}`)}
    </span>
  )
}

export function MilestoneStatusBadge({ status }: { status: MilestoneStatus }) {
  const { t } = useI18n()
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${MILESTONE_TONE[status] || MILESTONE_TONE.not_started}`}
    >
      {t(`ms.${status}`)}
    </span>
  )
}

export function ClientRequestStatusBadge({
  status,
}: {
  status: ClientRequestStatus
}) {
  const { t } = useI18n()
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${REQUEST_TONE[status] || REQUEST_TONE.pending}`}
    >
      {t(`reqStatus.${status}`)}
    </span>
  )
}
