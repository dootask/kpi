import { useEffect, useState } from 'react'
import { Star, X } from 'lucide-react'
import {
  getCachedUserAvatar,
  openUserCardSafe,
  resolveDooTaskUserAvatar,
} from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  OwnerRole,
  ProbationDecision,
  ProcessStage,
  ProcessStatus,
  ProcessType,
} from '@/lib/types'

export function ProcessTypeBadge({ type }: { type: ProcessType }) {
  const { t } = useLocale()
  const cls =
    type === 'offboarding'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}
    >
      {t(`type_${type}` as MessageKey)}
    </span>
  )
}

export function ProcessStatusBadge({ status }: { status: ProcessStatus }) {
  const { t } = useLocale()
  const map: Record<ProcessStatus, string> = {
    in_progress: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    probation_review: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    cancelled: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${map[status]}`}
    >
      {t(`status_${status}` as MessageKey)}
    </span>
  )
}

export function RoleBadge({ role }: { role: OwnerRole }) {
  const { t } = useLocale()
  const map: Record<OwnerRole, string> = {
    hr: 'bg-[var(--purple-soft)] text-[var(--purple-text)]',
    it: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    manager: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    mentor: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    employee: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${map[role]}`}
    >
      {t(`role_${role}` as MessageKey)}
    </span>
  )
}

export function StageBadge({ stage }: { stage: ProcessStage }) {
  const { t } = useLocale()
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
      {t(`stage_${stage}` as MessageKey)}
    </span>
  )
}

export function DecisionBadge({ decision }: { decision: ProbationDecision }) {
  const { t } = useLocale()
  const map: Record<ProbationDecision, string> = {
    pending: 'bg-[var(--fill)] text-[var(--text-2)]',
    regular: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    early: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    extended: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    terminated: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${map[decision]}`}
    >
      {t(`decision_${decision}` as MessageKey)}
    </span>
  )
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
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
  const finalAvatar = imgFailed ? '' : resolvedAvatar
  const sizeCls =
    size === 'xs'
      ? 'h-4 w-4 text-[10px]'
      : size === 'md'
        ? 'h-8 w-8 text-xs'
        : size === 'lg'
          ? 'h-11 w-11 text-sm'
          : 'h-5 w-5 text-[11px]'

  if (finalAvatar) {
    return (
      <img
        src={finalAvatar}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} shrink-0 rounded-full object-cover`}
      />
    )
  }
  return (
    <span
      className={`${sizeCls} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
  prefix,
  size = 'sm',
  onRemove,
}: {
  userid?: number
  name: string
  avatar?: string
  prefix?: string
  size?: 'xs' | 'sm'
  onRemove?: () => void
}) {
  const clickable = Boolean(userid && userid > 0)
  const textSize = size === 'xs' ? 'text-[11px]' : 'text-xs'

  if (onRemove) {
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--block)] py-0.5 pr-1 pl-0.5 whitespace-nowrap text-[var(--text)] ${textSize}`}
      >
        <button
          type="button"
          disabled={!clickable}
          onClick={(e) => {
            e.stopPropagation()
            if (userid && userid > 0) void openUserCardSafe(userid)
          }}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full pr-1 whitespace-nowrap text-[var(--text-2)] transition ${
            clickable ? 'hover:text-[var(--text)]' : 'cursor-default'
          }`}
        >
          <UserAvatar userid={userid} name={name} avatar={avatar} size={size} />
          <span className="max-w-[120px] truncate">
            {prefix ? `${prefix}: ` : ''}
            {name || '-'}
          </span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          aria-label="Remove"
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
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--fill-subtle)] py-0.5 pr-2 pl-0.5 whitespace-nowrap text-[var(--text-2)] transition ${
        clickable ? 'ob-hover-fill hover:text-[var(--text)]' : 'cursor-default'
      } ${textSize}`}
    >
      <UserAvatar userid={userid} name={name} avatar={avatar} size={size} />
      <span className="max-w-[120px] truncate">
        {prefix ? `${prefix}: ` : ''}
        {name || '-'}
      </span>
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
