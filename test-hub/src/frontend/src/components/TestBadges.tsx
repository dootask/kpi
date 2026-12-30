import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Circle,
  MinusCircle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import {
  fetchUserProfileCached,
  getCachedUserProfile,
  openUserCardSafe,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type {
  CasePriority,
  CaseType,
  ExecutionStatus,
  PlanStats,
  QualityVerdict,
} from '#/lib/types'

export function PriorityBadge({ priority }: { priority: CasePriority }) {
  const styles: Record<CasePriority, string> = {
    P0: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    P1: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    P2: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    P3: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-semibold tabular-nums ${styles[priority]}`}
    >
      {priority}
    </span>
  )
}

export function CaseTypeBadge({ caseType }: { caseType: CaseType }) {
  const { t } = useLocale()
  return (
    <span className="inline-flex h-5 items-center rounded-md bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]">
      {t(`type_${caseType}`)}
    </span>
  )
}

export function ExecutionStatusBadge({ status }: { status: ExecutionStatus }) {
  const { t } = useLocale()
  const config: Record<
    ExecutionStatus,
    { cls: string; icon: React.ReactNode }
  > = {
    passed: {
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      icon: <CheckCircle2 className="h-3 w-3" />,
    },
    failed: {
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
      icon: <XCircle className="h-3 w-3" />,
    },
    blocked: {
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
      icon: <AlertOctagon className="h-3 w-3" />,
    },
    skipped: {
      cls: 'bg-[var(--skipped-soft)] text-[var(--skipped-text)]',
      icon: <MinusCircle className="h-3 w-3" />,
    },
    untested: {
      cls: 'bg-[var(--fill)] text-[var(--text-3)]',
      icon: <Circle className="h-3 w-3" />,
    },
  }
  const c = config[status] ?? config.untested
  return (
    <span
      className={`inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${c.cls}`}
    >
      {c.icon}
      <span>{t(`status_${status}`)}</span>
    </span>
  )
}

export function ExecutionStatusDot({ status }: { status: ExecutionStatus }) {
  const color: Record<ExecutionStatus, string> = {
    passed: 'bg-[var(--brand)]',
    failed: 'bg-[var(--danger)]',
    blocked: 'bg-[var(--warning)]',
    skipped: 'bg-[var(--skipped)]',
    untested: 'bg-[var(--text-4)]',
  }
  return (
    <span
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${color[status] ?? color.untested}`}
    />
  )
}

export function VerdictBadge({
  verdict,
  size = 'sm',
}: {
  verdict: QualityVerdict
  size?: 'sm' | 'md'
}) {
  const { t } = useLocale()
  const map: Record<
    QualityVerdict,
    { cls: string; icon: React.ReactNode }
  > = {
    pass: {
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      icon: <ShieldCheck className="h-3.5 w-3.5" />,
    },
    risk: {
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
      icon: <AlertTriangle className="h-3.5 w-3.5" />,
    },
    block: {
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
    },
  }
  const c = map[verdict]
  const sizeCls =
    size === 'md'
      ? 'h-7 px-2.5 text-xs gap-1.5'
      : 'h-6 px-2 text-[11px] gap-1'
  return (
    <span
      className={`inline-flex items-center rounded-full font-semibold whitespace-nowrap ${sizeCls} ${c.cls}`}
    >
      {c.icon}
      <span>{t(`verdict_${verdict}`)}</span>
    </span>
  )
}

/** 五色分段进度条：通过（绿）/ 失败（红）/ 阻塞（橙）/ 跳过（灰）/ 未测（底槽） */
export function FiveColorProgressBar({
  stats,
  height = 'h-2',
}: {
  stats: Pick<
    PlanStats,
    'total' | 'passed' | 'failed' | 'blocked' | 'skipped' | 'untested'
  >
  height?: string
}) {
  const total = Math.max(1, stats.total)
  const pPass = (stats.passed / total) * 100
  const pFail = (stats.failed / total) * 100
  const pBlock = (stats.blocked / total) * 100
  const pSkip = (stats.skipped / total) * 100

  return (
    <div
      className={`flex w-full overflow-hidden rounded-full bg-[var(--fill)] ${height}`}
      title={`通过 ${stats.passed} / 失败 ${stats.failed} / 阻塞 ${stats.blocked} / 跳过 ${stats.skipped} / 未测 ${stats.untested}`}
    >
      {pPass > 0 && (
        <div
          className="h-full bg-[var(--brand)] transition-all duration-300"
          style={{ width: `${pPass}%` }}
        />
      )}
      {pFail > 0 && (
        <div
          className="h-full bg-[var(--danger)] transition-all duration-300"
          style={{ width: `${pFail}%` }}
        />
      )}
      {pBlock > 0 && (
        <div
          className="h-full bg-[var(--warning)] transition-all duration-300"
          style={{ width: `${pBlock}%` }}
        />
      )}
      {pSkip > 0 && (
        <div
          className="h-full bg-[var(--skipped)] transition-all duration-300"
          style={{ width: `${pSkip}%` }}
        />
      )}
    </div>
  )
}

const AVATAR_BG_PALETTE = [
  '#52a853',
  '#3b82f6',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#6366f1',
  '#f97316',
]

function pickAvatarColor(userid?: number | null, name?: string): string {
  if (userid && userid > 0) {
    return AVATAR_BG_PALETTE[Math.abs(userid) % AVATAR_BG_PALETTE.length]
  }
  const s = name || '?'
  let hash = 0
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0
  }
  return AVATAR_BG_PALETTE[Math.abs(hash) % AVATAR_BG_PALETTE.length]
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid?: number | null
  name: string
  avatar?: string
  size?: 'xs' | 'sm' | 'md'
}) {
  const [hydratedAvatar, setHydratedAvatar] = useState<string>(() => {
    if (avatar) return avatar
    if (userid && userid > 0) {
      return getCachedUserProfile(userid)?.avatar ?? ''
    }
    return ''
  })
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
    if (avatar) {
      setHydratedAvatar(avatar)
      return
    }
    if (!userid || userid <= 0) {
      setHydratedAvatar('')
      return
    }
    const cached = getCachedUserProfile(userid)
    if (cached !== undefined) {
      setHydratedAvatar(cached?.avatar ?? '')
      return
    }
    let cancelled = false
    void fetchUserProfileCached(userid).then((profile) => {
      if (!cancelled && profile?.avatar) {
        setHydratedAvatar(profile.avatar)
      }
    })
    return () => {
      cancelled = true
    }
  }, [userid, avatar])

  const effectiveSrc = avatar || hydratedAvatar
  const initial = (name || '?').trim().slice(0, 1).toUpperCase() || '?'
  const sizeCls =
    size === 'xs'
      ? 'h-4 w-4 text-[9px]'
      : size === 'md'
        ? 'h-6 w-6 text-[11px]'
        : 'h-5 w-5 text-[10px]'

  if (effectiveSrc && !imgFailed) {
    return (
      <img
        src={effectiveSrc}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} shrink-0 rounded-full object-cover`}
      />
    )
  }

  return (
    <span
      className={`inline-flex ${sizeCls} shrink-0 items-center justify-center rounded-full font-semibold text-white select-none`}
      style={{ backgroundColor: pickAvatarColor(userid, name) }}
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
}: {
  userid?: number | null
  name: string
  avatar?: string
}) {
  const clickable = Boolean(userid && userid > 0)

  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={(e) => {
        e.stopPropagation()
        if (userid) void openUserCardSafe(userid)
      }}
      className={`inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full text-left text-xs text-[var(--text-2)] transition ${
        clickable ? 'hover:text-[var(--text)]' : 'cursor-default'
      }`}
    >
      <UserAvatar userid={userid} name={name} avatar={avatar} size="sm" />
      <span className="truncate">{name || '-'}</span>
    </button>
  )
}
