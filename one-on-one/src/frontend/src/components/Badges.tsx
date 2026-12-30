import { useEffect, useState } from 'react'
import {
  Award,
  Battery,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  Compass,
  Flag,
  Frown,
  Gauge,
  Meh,
  Smile,
  SmilePlus,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  GrowthCategory,
  PairRole,
  PairStatus,
  SessionStatus,
  WorkloadLevel,
} from '@/lib/types'

const AVATAR_COLORS = [
  '#6D5BD0',
  '#2F7AE5',
  '#2B8A7E',
  '#3B8B59',
  '#C47D2B',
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
  const src = !imgErr ? avatar || cached?.avatar || '' : ''
  const label = name || cached?.nickname || (userid > 0 ? `#${userid}` : '?')
  const initial = label.trim().slice(0, 1).toUpperCase() || '?'
  const bg =
    AVATAR_COLORS[
      Math.abs(userid || label.charCodeAt(0)) % AVATAR_COLORS.length
    ]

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
      style={{
        width: size,
        height: size,
        backgroundColor: bg,
        fontSize: size >= 32 ? 13 : 10,
      }}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none text-white select-none"
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  size = 20,
  className = '',
}: {
  userid: number
  name: string
  size?: number
  className?: string
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])
  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedName =
    name || cached?.nickname || (userid > 0 ? `成员#${userid}` : '—')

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
      <UserAvatar userid={userid} name={resolvedName} size={size} />
      <span className="truncate text-xs text-[var(--text-2)]">
        {resolvedName}
      </span>
    </button>
  )
}

export function PairRoleBadge({
  role,
  compact = false,
}: {
  role: PairRole
  compact?: boolean
}) {
  const { t } = useLocale()
  const cls =
    role === 'manager'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : 'bg-[var(--info-soft)] text-[var(--info-text)]'
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${cls}`}
    >
      {t(compact ? `role.short.${role}` : `role.${role}`)}
    </span>
  )
}

export function PairStatusBadge({ status }: { status: PairStatus }) {
  const { t } = useLocale()
  const styles: Record<PairStatus, string> = {
    active: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    paused: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    archived: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`pair.status.${status}`)}
    </span>
  )
}

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  const { t } = useLocale()
  const styles: Record<SessionStatus, string> = {
    scheduled: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    in_progress: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[status]}`}
    >
      {t(`session.status.${status}`)}
    </span>
  )
}

export function MoodIcon({
  score,
  className = 'size-3.5 shrink-0',
}: {
  score: number
  className?: string
}) {
  if (score <= 1) return <Frown className={className} />
  if (score === 2) return <BatteryLow className={className} />
  if (score === 3) return <Meh className={className} />
  if (score === 4) return <Smile className={className} />
  return <SmilePlus className={className} />
}

export function moodToneClasses(score: number): string {
  if (score <= 1) return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  if (score === 2) return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  if (score === 3) return 'bg-[var(--info-soft)] text-[var(--info-text)]'
  return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
}

export function MoodBadge({
  score,
  showLabel = true,
}: {
  score: number | null
  showLabel?: boolean
}) {
  const { t } = useLocale()
  if (score === null || score < 1) {
    return <span className="text-xs text-[var(--text-3)]">—</span>
  }
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap tabular-nums ${moodToneClasses(score)}`}
    >
      <MoodIcon score={score} className="size-3.5 shrink-0" />
      <span>{score}/5</span>
      {showLabel && <span>{t(`mood.${score}`)}</span>}
    </span>
  )
}

export function WorkloadBadge({ level }: { level: WorkloadLevel | '' }) {
  const { t } = useLocale()
  if (!level) return null
  const styles: Record<WorkloadLevel, string> = {
    light: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    balanced: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    heavy: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    overloaded: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  const Icon =
    level === 'light'
      ? Battery
      : level === 'balanced'
        ? BatteryMedium
        : level === 'heavy'
          ? BatteryFull
          : Gauge
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[level]}`}
    >
      <Icon className="size-3 shrink-0" />
      <span>{t(`workload.${level}`)}</span>
    </span>
  )
}

export function GrowthCategoryBadge({
  category,
}: {
  category: GrowthCategory
}) {
  const { t } = useLocale()
  const styles: Record<GrowthCategory, string> = {
    milestone: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    recognition: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    skill: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    career: 'bg-[var(--private-soft)] text-[var(--private-text)]',
    review: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  const Icon =
    category === 'milestone'
      ? Flag
      : category === 'recognition'
        ? Award
        : category === 'skill'
          ? TrendingUp
          : category === 'career'
            ? Compass
            : Sparkles
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${styles[category]}`}
    >
      <Icon className="size-3 shrink-0" />
      <span>{t(`growth.${category}`)}</span>
    </span>
  )
}

export function CountPill({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'warning' | 'primary' | 'danger'
}) {
  if (count <= 0) return null
  const cls =
    tone === 'warning'
      ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
      : tone === 'primary'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : tone === 'danger'
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count}</span>
    </span>
  )
}
