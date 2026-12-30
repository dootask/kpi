import { useEffect, useState } from 'react'
import {
  Flame,
  ArrowUpFromLine,
  Box,
  Zap,
  Anchor,
  Shovel,
  ShieldAlert,
} from 'lucide-react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import {
  RISK_LABELS,
  STATUS_LABELS,
  useLocale,
} from '@/lib/i18n'

const AVATAR_COLORS = [
  '#5E9E48',
  '#2F7AE5',
  '#D97706',
  '#8B5CF6',
  '#0D9488',
  '#E11D48',
]

function avatarColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

export function UserAvatar({
  userid,
  name,
  size = 20,
  clickable = false,
}: {
  userid: number
  name: string
  size?: number
  clickable?: boolean
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const avatar = cached?.avatar || ''
  const label = name || cached?.nickname || (userid > 0 ? `#${userid}` : '?')
  const first = label.trim().charAt(0).toUpperCase() || '?'

  const inner = avatar ? (
    <img
      src={avatar}
      alt={label}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.48)),
        backgroundColor: avatarColor(label),
      }}
    >
      {first}
    </span>
  )

  if (clickable && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className="inline-flex items-center gap-1.5 rounded-full text-left hover:opacity-85"
      >
        {inner}
        <span className="truncate text-xs text-[var(--text)]">{label}</span>
      </button>
    )
  }

  return inner
}

export function PermitStatusBadge({ status }: { status: string }) {
  const { locale } = useLocale()
  const label = STATUS_LABELS[status]?.[locale] ?? status
  const styleMap: Record<string, string> = {
    draft: 'bg-[var(--fill)] text-[var(--text-2)]',
    submitted: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    risk_review: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    awaiting_signoff: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    issued: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    active: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    suspended: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    closed: 'bg-[var(--fill)] text-[var(--text-2)]',
    expired: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    revoked: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  const dotColor =
    status === 'active'
      ? 'bg-[var(--brand)]'
      : status === 'suspended' || status === 'awaiting_signoff'
        ? 'bg-[var(--warning)]'
        : status === 'expired' || status === 'revoked'
          ? 'bg-[var(--danger)]'
          : ''

  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${
        styleMap[status] ?? 'bg-[var(--fill)] text-[var(--text-2)]'
      }`}
    >
      {dotColor && <span className={`size-1.5 shrink-0 rounded-full ${dotColor}`} />}
      <span>{label}</span>
    </span>
  )
}

export function RiskBadge({ risk }: { risk: string }) {
  const { locale } = useLocale()
  const label = RISK_LABELS[risk]?.[locale] ?? risk
  const cls =
    risk === 'critical'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : risk === 'high'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : 'bg-[var(--info-soft)] text-[var(--info-text)]'
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${cls}`}
    >
      {label}
    </span>
  )
}

export function PermitTypeIcon({
  code,
  className = 'size-4 shrink-0',
}: {
  code: string
  className?: string
}) {
  switch (code) {
    case 'hot_work':
      return <Flame className={className} />
    case 'working_at_height':
      return <ArrowUpFromLine className={className} />
    case 'confined_space':
      return <Box className={className} />
    case 'temp_electrical':
      return <Zap className={className} />
    case 'lifting':
      return <Anchor className={className} />
    case 'excavation':
      return <Shovel className={className} />
    default:
      return <ShieldAlert className={className} />
  }
}

export function CountPill({ count, active = false }: { count: number; active?: boolean }) {
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
        active
          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
      }`}
    >
      <span>{count}</span>
    </span>
  )
}
