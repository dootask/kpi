import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import {
  getCachedUserProfile,
  normalizeAvatarUrl,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { ClaimStatus, ExpenseCategory, LoanStatus } from '@/lib/types'

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  const { t } = useLocale()
  const styles: Record<ClaimStatus, string> = {
    draft: 'bg-[var(--fill)] text-[var(--text-2)]',
    pending: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    approved: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    paid: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.draft}`}
    >
      {t(`status_${status}`)}
    </span>
  )
}

export function LoanStatusBadge({ status }: { status: LoanStatus }) {
  const { t } = useLocale()
  const styles: Record<LoanStatus, string> = {
    pending: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    approved: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    disbursed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    settled: 'bg-[var(--fill)] text-[var(--text-2)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.pending}`}
    >
      {t(`loan_${status}`)}
    </span>
  )
}

export function OverLimitBadge({ amount }: { amount: number }) {
  const { t } = useLocale()
  if (!amount || amount <= 0) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
      <AlertTriangle className="h-3 w-3 shrink-0" />
      <span>{t('overLimitBadge', { v: amount.toFixed(0) })}</span>
    </span>
  )
}

export function CategoryTag({ category }: { category: ExpenseCategory }) {
  const { t } = useLocale()
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
      {t(`cat_${category}`)}
    </span>
  )
}

export function BudgetProgressBar({
  percent,
  warnPercent = 80,
  exceeded = false,
}: {
  percent: number
  warnPercent?: number
  exceeded?: boolean
}) {
  const clamped = Math.max(0, Math.min(100, percent))
  const barColor = exceeded
    ? 'bg-[var(--danger)]'
    : percent >= warnPercent
      ? 'bg-[var(--warning)]'
      : 'bg-[var(--brand)]'
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
      <div
        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm'
}) {
  const [, setTick] = useState(0)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((n) => n + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedName = name || cached?.nickname || (userid > 0 ? `用户#${userid}` : '-')
  const resolvedAvatar = normalizeAvatarUrl(avatar || cached?.avatar || '')
  const initial = resolvedName.slice(0, 1).toUpperCase()
  const dim = size === 'xs' ? 'h-4 w-4 text-[10px]' : 'h-5 w-5 text-[11px]'

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid > 0) void openUserCardSafe(userid)
      }}
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full text-left text-xs text-[var(--text-2)] transition hover:text-[var(--text)]"
      title={resolvedName}
    >
      {resolvedAvatar && !imgFailed ? (
        <img
          src={resolvedAvatar}
          alt={resolvedName}
          onError={() => setImgFailed(true)}
          className={`${dim} shrink-0 rounded-full object-cover ring-1 ring-black/5`}
        />
      ) : (
        <span
          className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
        >
          {initial}
        </span>
      )}
      <span className="whitespace-nowrap shrink-0">{resolvedName}</span>
    </button>
  )
}
