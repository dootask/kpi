import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FileCheck2,
  MapPin,
  ShieldAlert,
  Stamp,
} from 'lucide-react'
import { formatDurationHours } from '@/lib/domain'
import {
  getCachedUserProfile,
  normalizeAvatarUrl,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DocType,
  RequestMode,
  RequestStatus,
  SealStatus,
  SealType,
} from '@/lib/types'

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  const { t } = useLocale()
  const styles: Record<RequestStatus, string> = {
    pending: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    approved: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    stamped: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    checked_out: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    archived: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.pending}`}
    >
      {t(`status_${status}`)}
    </span>
  )
}

export function SealStatusBadge({
  status,
  isOverdue = false,
}: {
  status: SealStatus
  isOverdue?: boolean
}) {
  const { t } = useLocale()
  if (status === 'checked_out' && isOverdue) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>{t('status_overdue')}</span>
      </span>
    )
  }
  const styles: Record<SealStatus, string> = {
    in_stock: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    checked_out: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    disabled: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.in_stock}`}
    >
      {status === 'disabled' && <ShieldAlert className="h-3 w-3 shrink-0" />}
      {status === 'in_stock' && <CheckCircle2 className="h-3 w-3 shrink-0" />}
      {status === 'checked_out' && <Clock className="h-3 w-3 shrink-0" />}
      <span>{t(`sealStatus_${status}`)}</span>
    </span>
  )
}

export function ModeBadge({ mode }: { mode: RequestMode }) {
  const { t } = useLocale()
  const isOuting = mode === 'outing'
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
        isOuting
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
      }`}
    >
      {isOuting ? (
        <MapPin className="h-3 w-3 shrink-0" />
      ) : (
        <Building2 className="h-3 w-3 shrink-0" />
      )}
      <span>{t(`mode_${mode}`)}</span>
    </span>
  )
}

export function OverdueBadge({ hours }: { hours: number }) {
  const { locale, t } = useLocale()
  if (!hours || hours <= 0) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
      <AlertTriangle className="h-3 w-3 shrink-0" />
      <span>
        {t('overdueTag', { h: formatDurationHours(hours, locale) })}
      </span>
    </span>
  )
}

export function UsageNoBadge({ usageNo }: { usageNo?: string }) {
  if (!usageNo) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-tight text-[var(--primary-text)]">
      <Stamp className="h-3 w-3 shrink-0" />
      <span>{usageNo}</span>
    </span>
  )
}

export function DocTypeTag({ docType }: { docType: DocType }) {
  const { t } = useLocale()
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
      {t(`doc_${docType}`)}
    </span>
  )
}

export function SealTypeTag({ sealType }: { sealType: SealType }) {
  const { t } = useLocale()
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
      {t(`sealType_${sealType}`)}
    </span>
  )
}

export function ProofStatusBadge({
  requireProof,
  proofCount,
}: {
  requireProof: boolean
  proofCount: number
}) {
  const { t } = useLocale()
  if (proofCount > 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
        <FileCheck2 className="h-3 w-3 shrink-0" />
        <span>
          {t('proofDone')} ({proofCount})
        </span>
      </span>
    )
  }
  if (!requireProof) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
      <Clock className="h-3 w-3 shrink-0" />
      <span>{t('proofPending')}</span>
    </span>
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
  const resolvedName =
    name || cached?.nickname || (userid > 0 ? `用户#${userid}` : '-')
  const resolvedAvatar = normalizeAvatarUrl(avatar || cached?.avatar || '')
  const initial = resolvedName.slice(0, 1).toUpperCase()
  const dim = size === 'xs' ? 'h-4 w-4 text-[10px]' : 'h-5 w-5 text-[11px]'

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid > 0 && userid < 9000) void openUserCardSafe(userid)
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
