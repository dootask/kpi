import { useEffect, useState } from 'react'
import { Star, X } from 'lucide-react'
import {
  getCachedUserAvatar,
  openUserCardSafe,
  resolveDooTaskUserAvatar,
} from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  CandidateSource,
  CandidateStage,
  EmploymentType,
  EvaluationRecommendation,
  JobStatus,
} from '@/lib/types'

export function StageBadge({
  stage,
  compact = false,
}: {
  stage: CandidateStage
  compact?: boolean
}) {
  const { t } = useLocale()
  const styleMap: Record<CandidateStage, string> = {
    new: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    screening: 'bg-[var(--purple-soft)] text-[var(--purple-text)]',
    interview_1: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    interview_2: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    offer: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    hired: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  const key = `stage_${stage}` as MessageKey
  return (
    <span
      className={`inline-flex items-center rounded-md font-medium whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      } ${styleMap[stage]}`}
    >
      {t(key)}
    </span>
  )
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const { t } = useLocale()
  const styleMap: Record<JobStatus, string> = {
    open: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    paused: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    closed: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  const key = `jobStatus_${status}` as MessageKey
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styleMap[status]}`}
    >
      {t(key)}
    </span>
  )
}

export function EmploymentTypeBadge({ type }: { type: EmploymentType }) {
  const { t } = useLocale()
  const key = `emp_${type}` as MessageKey
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs font-medium text-[var(--text-2)] whitespace-nowrap">
      {t(key)}
    </span>
  )
}

export function SourceBadge({ source }: { source: CandidateSource }) {
  const { t } = useLocale()
  const key = `source_${source}` as MessageKey
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
      {t(key)}
    </span>
  )
}

export function RecommendationBadge({
  recommendation,
}: {
  recommendation: EvaluationRecommendation
}) {
  const { t } = useLocale()
  const styleMap: Record<EvaluationRecommendation, string> = {
    strong_yes: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    recommend: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    undecided: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    no: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  const key = `rec_${recommendation}` as MessageKey
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styleMap[recommendation]}`}
    >
      {t(key)}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
  size = 'sm',
  onRemove,
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm'
  onRemove?: () => void
}) {
  const [resolvedAvatar, setResolvedAvatar] = useState<string>(() => {
    if (avatar) return avatar
    if (userid && userid > 0) return getCachedUserAvatar(userid) || ''
    return ''
  })
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
    if (avatar) {
      setResolvedAvatar(avatar)
      return
    }
    if (!userid || userid <= 0) {
      setResolvedAvatar('')
      return
    }
    const cached = getCachedUserAvatar(userid)
    if (cached !== undefined) {
      setResolvedAvatar(cached)
      return
    }
    let cancelled = false
    void resolveDooTaskUserAvatar(userid).then((url) => {
      if (!cancelled && url) setResolvedAvatar(url)
    })
    return () => {
      cancelled = true
    }
  }, [userid, avatar])

  const initial = (name || '?').trim().slice(0, 1).toUpperCase()
  const clickable = Boolean(userid && userid > 0)
  const finalAvatar = imgFailed ? '' : resolvedAvatar
  const avatarCls = size === 'xs' ? 'h-4 w-4 text-[10px]' : 'h-5 w-5 text-[11px]'

  const avatarEl = finalAvatar ? (
    <img
      src={finalAvatar}
      alt={name}
      onError={() => setImgFailed(true)}
      className={`${size === 'xs' ? 'h-4 w-4' : 'h-5 w-5'} shrink-0 rounded-full object-cover`}
    />
  ) : (
    <span
      className={`${avatarCls} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
    >
      {initial}
    </span>
  )

  if (onRemove) {
    return (
      <span
        className={`inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--block)] py-0.5 pr-1 pl-0.5 text-[var(--text)] ${
          size === 'xs' ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <button
          type="button"
          disabled={!clickable}
          onClick={(e) => {
            e.stopPropagation()
            if (userid && userid > 0) void openUserCardSafe(userid)
          }}
          className={`inline-flex min-w-0 items-center gap-1.5 rounded-full pr-1 text-[var(--text-2)] transition ${
            clickable ? 'hover:text-[var(--text)]' : 'cursor-default'
          }`}
        >
          {avatarEl}
          <span className="max-w-[110px] truncate">{name || '-'}</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          aria-label="移除"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
    )
  }

  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={(e) => {
        e.stopPropagation()
        if (userid && userid > 0) void openUserCardSafe(userid)
      }}
      className={`inline-flex items-center gap-1.5 rounded-full bg-[var(--fill-subtle)] py-0.5 pr-2 pl-0.5 text-[var(--text-2)] transition ${
        clickable ? 'rc-hover-fill hover:text-[var(--text)]' : 'cursor-default'
      } ${size === 'xs' ? 'text-[11px]' : 'text-xs'}`}
    >
      {avatarEl}
      <span className="max-w-[110px] truncate">{name || '-'}</span>
    </button>
  )
}

export function StarRating({
  value,
  onChange,
  size = 'sm',
}: {
  value: number
  onChange?: (next: number) => void
  size?: 'xs' | 'sm' | 'md'
}) {
  const iconCls =
    size === 'xs' ? 'h-3 w-3' : size === 'md' ? 'h-5 w-5' : 'h-4 w-4'
  return (
    <div className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= Math.round(value)
        if (!onChange) {
          return (
            <Star
              key={n}
              className={`${iconCls} ${
                filled
                  ? 'fill-[var(--warning)] text-[var(--warning)]'
                  : 'text-[var(--text-4)]'
              }`}
            />
          )
        }
        return (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className="p-0.5 transition hover:scale-110"
            aria-label={`${n} stars`}
          >
            <Star
              className={`${iconCls} ${
                filled
                  ? 'fill-[var(--warning)] text-[var(--warning)]'
                  : 'text-[var(--text-4)]'
              }`}
            />
          </button>
        )
      })}
    </div>
  )
}
