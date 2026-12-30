import { useEffect, useState } from 'react'
import { FileCheck2, FileText, Lock, TrendingUp } from 'lucide-react'
import {
  getCachedUserProfile,
  normalizeAvatarUrl,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { QuoteDocType, QuoteStatus } from '@/lib/types'

export function QuoteStatusBadge({ status }: { status: QuoteStatus }) {
  const { t } = useLocale()
  const styles: Record<QuoteStatus, string> = {
    draft: 'bg-[var(--fill)] text-[var(--text-2)]',
    sent: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    confirmed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    revision_requested: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    expired: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    void: 'bg-[var(--fill)] text-[var(--text-3)] line-through',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.draft}`}
    >
      {status === 'confirmed' && <Lock className="h-2.5 w-2.5 shrink-0" />}
      <span>{t(`status_${status}`)}</span>
    </span>
  )
}

export function DocTypeBadge({ docType }: { docType: QuoteDocType }) {
  const { t } = useLocale()
  const isStatement = docType === 'statement'
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
        isStatement
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
      }`}
    >
      {isStatement ? (
        <FileCheck2 className="h-3 w-3 shrink-0" />
      ) : (
        <FileText className="h-3 w-3 shrink-0" />
      )}
      <span>{t(`doc_${docType}`)}</span>
    </span>
  )
}

export function VersionPill({ version }: { version: number }) {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-2)]">
      v{version}
    </span>
  )
}

export function MarginBadge({ margin }: { margin: number }) {
  const { t } = useLocale()
  const color =
    margin >= 40
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : margin >= 20
        ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${color}`}
      title={t('internalOnlyBadge')}
    >
      <TrendingUp className="h-3 w-3 shrink-0" />
      <span>
        {t('grossMarginLabel')} {margin.toFixed(1)}%
      </span>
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
  const isPlaceholderName = !name || name === `用户#${userid}`
  const resolvedName =
    (!isPlaceholderName ? name : cached?.nickname) ||
    (userid > 0 ? `用户#${userid}` : '商务顾问')
  const resolvedAvatar = normalizeAvatarUrl(avatar || cached?.avatar || '')

  useEffect(() => {
    setImgFailed(false)
  }, [resolvedAvatar])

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
          className={`${dim} shrink-0 rounded-full object-cover ring-1 ring-black/5 dark:ring-white/10`}
        />
      ) : (
        <span
          className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
        >
          {initial}
        </span>
      )}
      <span className="shrink-0 whitespace-nowrap">{resolvedName}</span>
    </button>
  )
}
