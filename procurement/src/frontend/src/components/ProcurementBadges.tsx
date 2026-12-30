import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  ApStatus,
  ApprovalStepStatus,
  PoStatus,
  PrStatus,
  PrUrgency,
  QcStatus,
  RmaStatus,
  RmaType,
  SupplierTier,
  ThreeWayMatchStatus,
} from '@/lib/types'

export function PrStatusBadge({ status }: { status: PrStatus }) {
  const { t } = useLocale()
  const styles: Record<PrStatus, string> = {
    draft: 'bg-[var(--fill)] text-[var(--text-2)]',
    pending_approval: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    comparing: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    ordered: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`pr.status.${status}`)}
    </span>
  )
}

export function UrgencyBadge({ urgency }: { urgency: PrUrgency }) {
  const { t } = useLocale()
  if (urgency === 'normal') return null
  const cls =
    urgency === 'critical'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  return (
    <span
      className={`inline-flex h-[20px] shrink-0 items-center rounded-full px-1.5 text-[10px] font-semibold leading-none whitespace-nowrap ${cls}`}
    >
      {t(`pr.urgency.${urgency}`)}
    </span>
  )
}

export function PoStatusBadge({ status }: { status: PoStatus }) {
  const { t } = useLocale()
  const styles: Record<PoStatus, string> = {
    pending_confirm: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    ordered: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    partial_received: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    cancelled: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`po.status.${status}`)}
    </span>
  )
}

export function QcStatusBadge({ status }: { status: QcStatus }) {
  const { t } = useLocale()
  const styles: Record<QcStatus, string> = {
    passed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    partial_issue: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    failed: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`qc.status.${status}`)}
    </span>
  )
}

export function ApStatusBadge({
  status,
  overdueDays = 0,
}: {
  status: ApStatus
  overdueDays?: number
}) {
  const { locale, t } = useLocale()
  const styles: Record<ApStatus, string> = {
    unpaid: 'bg-[var(--fill)] text-[var(--text-2)]',
    partial: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    paid: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    overdue: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  const suffix =
    status === 'overdue' && overdueDays > 0
      ? locale === 'zh'
        ? ` ${overdueDays}天`
        : ` ${overdueDays}d`
      : ''
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap tabular-nums ${styles[status]}`}
    >
      {t(`ap.status.${status}`)}
      {suffix}
    </span>
  )
}

export function SupplierTierBadge({ tier }: { tier: SupplierTier }) {
  const styles: Record<SupplierTier, string> = {
    S: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    A: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    B: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    C: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex h-[20px] min-w-[24px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-none tabular-nums ${styles[tier]}`}
    >
      <span>{tier}</span>
    </span>
  )
}

export function RmaTypeBadge({ rmaType }: { rmaType: RmaType }) {
  const { t } = useLocale()
  const styles: Record<RmaType, string> = {
    return_refund: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    price_deduction: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    replacement: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  }
  return (
    <span
      className={`inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[10px] font-semibold leading-none whitespace-nowrap ${styles[rmaType]}`}
    >
      {t(`rma.type.${rmaType}`)}
    </span>
  )
}

export function RmaStatusBadge({ status }: { status: RmaStatus }) {
  const { t } = useLocale()
  const styles: Record<RmaStatus, string> = {
    open: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    confirmed: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  }
  return (
    <span
      className={`inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[10px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`rma.status.${status}`)}
    </span>
  )
}

export function InvoiceMatchBadge({ status }: { status: ThreeWayMatchStatus }) {
  const { t } = useLocale()
  const styles: Record<ThreeWayMatchStatus, string> = {
    pending: 'bg-[var(--fill)] text-[var(--text-2)]',
    partial: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    matched: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    over_invoiced: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`inv.match.${status}`)}
    </span>
  )
}

export function ApprovalStepStatusBadge({
  status,
}: {
  status: ApprovalStepStatus
}) {
  const { t } = useLocale()
  const styles: Record<ApprovalStepStatus, string> = {
    waiting: 'bg-[var(--fill)] text-[var(--text-3)]',
    pending: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    approved: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[10px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`step.status.${status}`)}
    </span>
  )
}

export function StarRatingDisplay({ rating }: { rating: number }) {
  const full = Math.round(rating)
  return (
    <span className="inline-flex items-center gap-0.5 tabular-nums">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`h-3 w-3 shrink-0 ${
            n <= full
              ? 'fill-[var(--warning)] text-[var(--warning)]'
              : 'text-[var(--text-4)]'
          }`}
        />
      ))}
      <span className="ml-1 text-[11px] font-semibold leading-none text-[var(--text-2)]">
        {rating.toFixed(1)}
      </span>
    </span>
  )
}

const AVATAR_COLORS = [
  '#3B6FD8',
  '#2B8A7E',
  '#6E59CF',
  '#C47D2B',
  '#3B8B59',
  '#C24B6B',
]

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 20,
}: {
  userid: number
  name: string
  avatar?: string
  size?: number
}) {
  const [, setTick] = useState(0)
  const [imgErr, setImgErr] = useState(false)

  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const src = !imgErr ? (avatar || cached?.avatar || '') : ''
  const label = name || cached?.nickname || (userid > 0 ? `#${userid}` : '?')
  const initial = label.trim().slice(0, 1).toUpperCase() || '?'
  const bg = AVATAR_COLORS[Math.abs(userid || label.charCodeAt(0)) % AVATAR_COLORS.length]

  if (src) {
    return (
      <img
        src={src}
        alt={label}
        onError={() => setImgErr(true)}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full object-cover"
      />
    )
  }
  return (
    <span
      style={{ width: size, height: size, backgroundColor: bg }}
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-semibold leading-none text-white select-none"
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  className = '',
}: {
  userid: number
  name: string
  className?: string
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])
  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedName = name || cached?.nickname || (userid > 0 ? `成员#${userid}` : '—')

  if (!userid && !name) {
    return <span className="text-xs text-[var(--text-3)]">—</span>
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid > 0) void openUserCardSafe(userid)
      }}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full py-0.5 pr-1 text-left transition-colors hover:text-[var(--primary-text)] ${className}`}
    >
      <UserAvatar userid={userid} name={resolvedName} size={20} />
      <span className="truncate text-xs text-[var(--text-2)]">
        {resolvedName}
      </span>
    </button>
  )
}
