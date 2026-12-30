import { useEffect, useState } from 'react'
import {
  getCachedUserProfile,
  normalizeAvatarUrl,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  Contract,
  ContractDirection,
  InvoiceStatus,
  PaymentPlanEffectiveStatus,
} from '@/lib/types'

const AVATAR_PALETTE = [
  '#4caf50',
  '#3b82f6',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#ef4444',
  '#14b8a6',
] as const

function avatarFallbackColor(userid: number, name: string): string {
  let seed = Math.abs(Number(userid) || 0)
  if (!seed && name) {
    for (let i = 0; i < name.length; i += 1) {
      seed = (seed * 31 + name.charCodeAt(i)) >>> 0
    }
  }
  return AVATAR_PALETTE[seed % AVATAR_PALETTE.length]
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid: number
  name: string
  avatar?: string
  size?: 'sm' | 'md'
}) {
  const directAvatar = normalizeAvatarUrl(avatar)
  const [cachedAvatar, setCachedAvatar] = useState<string>(
    () => directAvatar || getCachedUserProfile(userid)?.avatar || '',
  )
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    const resolved = directAvatar || getCachedUserProfile(userid)?.avatar || ''
    setCachedAvatar(resolved)
    setImgFailed(false)
    if (!resolved && userid > 0) {
      requestUserProfileAvatar(userid)
    }
    return subscribeUserProfiles(() => {
      const next = directAvatar || getCachedUserProfile(userid)?.avatar || ''
      setCachedAvatar((prev) => (prev === next ? prev : next))
    })
  }, [userid, directAvatar])

  const finalAvatar = directAvatar || cachedAvatar
  const initial = (name.trim() || `#${userid}` || '?').slice(0, 1).toUpperCase()
  const sizeClass =
    size === 'md' ? 'h-5 w-5 text-[11px]' : 'h-4 w-4 text-[10px]'

  if (finalAvatar && !imgFailed) {
    return (
      <img
        src={finalAvatar}
        alt={name || `#${userid}`}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover`}
      />
    )
  }

  return (
    <span
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none text-white select-none`}
      style={{ backgroundColor: avatarFallbackColor(userid, name) }}
    >
      {initial}
    </span>
  )
}

export function DirectionBadge({ direction }: { direction: ContractDirection }) {
  const { t } = useLocale()
  const cls =
    direction === 'receivable'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : direction === 'payable'
        ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}
    >
      {t(`dir_${direction}`)}
    </span>
  )
}

export function ContractStatusBadge({ contract }: { contract: Contract }) {
  const { t } = useLocale()
  if (contract.status === 'active') {
    if (contract.metrics.hasOverduePlan || contract.metrics.isExpired) {
      return (
        <span className="inline-flex items-center rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)] whitespace-nowrap">
          {t('status_overdue')}
        </span>
      )
    }
    if (contract.metrics.isExpiringSoon) {
      return (
        <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap">
          {t('status_expiring_soon')}
        </span>
      )
    }
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] whitespace-nowrap">
        {t('status_active')}
      </span>
    )
  }

  const map: Record<string, string> = {
    draft: 'bg-[var(--fill)] text-[var(--text-2)]',
    completed: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    terminated: 'bg-[var(--fill)] text-[var(--text-3)] line-through',
  }

  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${map[contract.status] ?? 'bg-[var(--fill)] text-[var(--text-2)]'}`}
    >
      {t(`status_${contract.status}`)}
    </span>
  )
}

export function PlanStatusBadge({
  status,
  daysOverdue,
}: {
  status: PaymentPlanEffectiveStatus
  daysOverdue?: number
}) {
  const { t } = useLocale()
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] whitespace-nowrap">
        {t('plan_paid')}
      </span>
    )
  }
  if (status === 'overdue') {
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)] whitespace-nowrap">
        {daysOverdue && daysOverdue > 0
          ? t('daysOverdue', { n: daysOverdue })
          : t('plan_overdue')}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap">
      {t('plan_pending')}
    </span>
  )
}

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  const { t } = useLocale()
  const cls =
    status === 'billed'
      ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
      : status === 'not_required'
        ? 'bg-[var(--fill)] text-[var(--text-3)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}
    >
      {t(`invoice_${status}`)}
    </span>
  )
}

export function ProgressBar({ percent }: { percent: number }) {
  const safe = Math.max(0, Math.min(100, Math.round(percent)))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
      <div
        className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
        style={{ width: `${safe}%` }}
      />
    </div>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
}: {
  userid: number
  name: string
  avatar?: string
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(userid)
      }}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--fill)] py-0.5 pl-1 pr-2 text-xs text-[var(--text)] transition ct-hover-fill"
    >
      <UserAvatar userid={userid} name={name} avatar={avatar} size="sm" />
      <span className="truncate">{name || `#${userid}`}</span>
    </button>
  )
}
