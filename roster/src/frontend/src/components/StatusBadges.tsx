import { useLocale } from '@/lib/i18n'
import type {
  ContractAlertTier,
  CredentialAlertTier,
  EmployeeStatus,
  EmploymentType,
  MovementType,
  ProbationAlertTier,
} from '@/lib/types'

export function EmployeeStatusBadge({ status }: { status: EmployeeStatus | string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    active: {
      label: t('statusActive'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    probation: {
      label: t('statusProbation'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    resigning: {
      label: t('statusResigning'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    resigned: {
      label: t('statusResigned'),
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function EmploymentTypeLabel({ type }: { type: EmploymentType | string }) {
  const { t } = useLocale()
  const map: Record<string, string> = {
    full_time: t('empFullTime'),
    probation: t('empProbation'),
    intern: t('empIntern'),
    part_time: t('empPartTime'),
    outsource: t('empOutsource'),
  }
  return (
    <span className="whitespace-nowrap text-xs text-[var(--text-3)]">
      {map[type] ?? type}
    </span>
  )
}

export function ContractAlertBadge({
  daysLeft,
  tier,
  contractType,
}: {
  daysLeft: number | null
  tier: ContractAlertTier
  contractType: string
}) {
  const { t } = useLocale()
  if (contractType === 'open_ended') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-2)]">
        {t('openEndedLabel')}
      </span>
    )
  }
  if (daysLeft === null || tier === 'none') {
    return (
      <span className="whitespace-nowrap text-xs text-[var(--text-3)]">
        {t('noContractDate')}
      </span>
    )
  }
  if (tier === 'expired') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
        {t('overdueDays', { days: Math.abs(daysLeft) })}
      </span>
    )
  }
  if (tier === 'urgent_15') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
        {daysLeft === 0 ? t('todayDue') : t('daysLeft', { days: daysLeft })}
      </span>
    )
  }
  if (tier === 'soon_30' || tier === 'upcoming_60') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
        {t('daysLeft', { days: daysLeft })}
      </span>
    )
  }
  return (
    <span className="whitespace-nowrap text-xs tabular-nums text-[var(--text-2)]">
      {t('daysLeft', { days: daysLeft })}
    </span>
  )
}

export function MovementTypeBadge({ type }: { type: MovementType | string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    regularization: {
      label: t('movRegularization'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    promotion: {
      label: t('movPromotion'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    transfer: {
      label: t('movTransfer'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    salary_adjust: {
      label: t('movSalaryAdjust'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    contract_renew: {
      label: t('movContractRenew'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    resignation: {
      label: t('movResignation'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    rehire: {
      label: t('movRehire'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
  }
  const item = map[type] ?? {
    label: type,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function ProbationAlertBadge({
  daysLeft,
  tier,
}: {
  daysLeft: number | null
  tier: ProbationAlertTier
}) {
  const { t } = useLocale()
  if (daysLeft === null || tier === 'none') return null
  if (tier === 'overdue') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
        {t('probationOverdueDays', { days: Math.abs(daysLeft) })}
      </span>
    )
  }
  if (tier === 'urgent_7') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
        {daysLeft === 0
          ? t('probationDueToday')
          : t('probationDaysLeft', { days: daysLeft })}
      </span>
    )
  }
  if (tier === 'soon_15' || tier === 'upcoming_30') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
        {t('probationDaysLeft', { days: daysLeft })}
      </span>
    )
  }
  return (
    <span className="whitespace-nowrap text-[11px] tabular-nums text-[var(--text-3)]">
      {t('probationDaysLeft', { days: daysLeft })}
    </span>
  )
}

export function CredentialAlertBadge({
  daysLeft,
  tier,
}: {
  daysLeft: number | null
  tier: CredentialAlertTier
}) {
  const { t } = useLocale()
  if (daysLeft === null || tier === 'none') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-2)]">
        {t('credLongTerm')}
      </span>
    )
  }
  if (tier === 'expired') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
        {t('overdueDays', { days: Math.abs(daysLeft) })}
      </span>
    )
  }
  if (tier === 'urgent_15') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
        {daysLeft === 0 ? t('todayDue') : t('daysLeft', { days: daysLeft })}
      </span>
    )
  }
  if (tier === 'soon_30' || tier === 'upcoming_60') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
        {t('daysLeft', { days: daysLeft })}
      </span>
    )
  }
  return (
    <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium leading-none tabular-nums text-[var(--primary-text)]">
      {t('credValid')}
    </span>
  )
}

export function ChangeRequestStatusBadge({
  status,
}: {
  status: 'pending' | 'approved' | 'rejected'
}) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    pending: {
      label: t('reviewStatusPending'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    approved: {
      label: t('reviewStatusApproved'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    rejected: {
      label: t('reviewStatusRejected'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const item = map[status] ?? map.pending
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${item.cls}`}
    >
      {item.label}
    </span>
  )
}
