import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  Building2,
  Cloud,
  Cpu,
  Globe,
  Layers,
  MessageSquare,
  PauseCircle,
  PieChart,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  BillingCycle,
  CostAllocation,
  EffectiveStatus,
  SeatSummary,
  SubscriptionCategory,
} from '@/lib/types'

export function CategoryIcon({
  category,
  className = 'size-3.5 shrink-0',
}: {
  category: SubscriptionCategory | string
  className?: string
}) {
  switch (category) {
    case 'domain':
      return <Globe className={className} />
    case 'ssl':
      return <ShieldCheck className={className} />
    case 'cloud':
      return <Cloud className={className} />
    case 'saas':
      return <Layers className={className} />
    case 'ai_api':
      return <Cpu className={className} />
    case 'broadband_rent':
      return <Building2 className={className} />
    default:
      return <Layers className={className} />
  }
}

export function CategoryBadge({
  category,
}: {
  category: SubscriptionCategory | string
}) {
  const { t } = useLocale()
  const label = t(`cat.${category}`)
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 text-[12px] font-medium leading-none text-[var(--text-2)] whitespace-nowrap">
      <CategoryIcon category={category} className="size-3 shrink-0 text-[var(--text-3)]" />
      <span>{label}</span>
    </span>
  )
}

export function StatusBadge({
  status,
  isOverdue = false,
}: {
  status: EffectiveStatus
  isOverdue?: boolean
}) {
  const { t } = useLocale()
  if (isOverdue && (status === 'active' || status === 'expiring')) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 py-1 text-[12px] font-medium leading-none text-[var(--danger-text)] whitespace-nowrap">
        <span className="size-1.5 shrink-0 rounded-full bg-[var(--danger)]" />
        <span>{t('status.overdue')}</span>
      </span>
    )
  }
  switch (status) {
    case 'expiring':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-1 text-[12px] font-medium leading-none text-[var(--warning-text)] whitespace-nowrap">
          <span className="size-1.5 shrink-0 rounded-full bg-[var(--warning)]" />
          <span>{t('status.expiring')}</span>
        </span>
      )
    case 'paused':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[12px] font-medium leading-none text-[var(--text-2)] whitespace-nowrap">
          <PauseCircle className="size-3 shrink-0 text-[var(--text-3)]" />
          <span>{t('status.paused')}</span>
        </span>
      )
    case 'archived':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[12px] font-medium leading-none text-[var(--text-3)] whitespace-nowrap">
          <Archive className="size-3 shrink-0" />
          <span>{t('status.archived')}</span>
        </span>
      )
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[12px] font-medium leading-none text-[var(--primary-text)] whitespace-nowrap">
          <span className="size-1.5 shrink-0 rounded-full bg-[var(--brand)]" />
          <span>{t('status.active')}</span>
        </span>
      )
  }
}

export function AutoRenewBadge({
  autoRenew,
  isZombieRisk = false,
}: {
  autoRenew: boolean
  isZombieRisk?: boolean
}) {
  const { t } = useLocale()
  if (!autoRenew) return null
  if (isZombieRisk) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--warning-text)] whitespace-nowrap">
        <AlertTriangle className="size-3 shrink-0" />
        <span>{t('status.zombie')}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--info-text)] whitespace-nowrap">
      <RefreshCw className="size-3 shrink-0" />
      <span>{t('filter.autoRenewOnly')}</span>
    </span>
  )
}

export function PriceChangeBadge({
  percent,
}: {
  percent?: number | null
}) {
  const { t } = useLocale()
  if (percent == null || Math.abs(percent) < 0.1) return null
  if (percent > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[var(--danger-text)] whitespace-nowrap tabular-nums">
        <TrendingUp className="size-3 shrink-0" />
        <span>{t('price.hikeBadge', { pct: percent })}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[var(--primary-text)] whitespace-nowrap tabular-nums">
      <TrendingDown className="size-3 shrink-0" />
      <span>{t('price.dropBadge', { pct: percent })}</span>
    </span>
  )
}

export function SeatUsageBadge({
  seatManaged,
  summary,
}: {
  seatManaged?: boolean
  summary?: SeatSummary
}) {
  const { t } = useLocale()
  if (!seatManaged || !summary || summary.totalSeats <= 0) return null
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--text-2)] tabular-nums">
        <Users className="size-3 shrink-0 text-[var(--text-3)]" />
        <span>
          {t('seats.assignedSummary', {
            assigned: summary.assignedCount,
            total: summary.totalSeats,
          })}
        </span>
      </span>
      {summary.idleCount > 0 && (
        <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--warning-text)] tabular-nums">
          {t('seats.idleBadge', { count: summary.idleCount })}
        </span>
      )}
    </span>
  )
}

export function AllocationBadge({
  allocations,
}: {
  allocations?: Array<CostAllocation>
}) {
  const { t } = useLocale()
  if (!allocations || allocations.length <= 1) return null
  const tip = allocations.map((a) => `${a.department} ${a.percent}%`).join(' / ')
  return (
    <span
      title={tip}
      className="inline-flex items-center gap-1 rounded-md bg-[var(--info-soft)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--info-text)] whitespace-nowrap"
    >
      <PieChart className="size-3 shrink-0" />
      <span>{t('alloc.badge', { count: allocations.length })}</span>
    </span>
  )
}

export function CycleText({
  cycle,
  customDays,
}: {
  cycle: BillingCycle
  customDays: number
}) {
  const { t } = useLocale()
  if (cycle === 'custom') {
    return <>{t('cycle.customDays', { days: customDays || 30 })}</>
  }
  return <>{t(`cycle.${cycle}`)}</>
}

export function DueCountdownText({
  daysUntilDue,
  status,
}: {
  daysUntilDue: number
  status: string
}) {
  const { t } = useLocale()
  if (status === 'paused' || status === 'archived') {
    return <span className="text-[12px] text-[var(--text-3)]">-</span>
  }
  if (daysUntilDue < 0) {
    return (
      <span className="text-[12px] font-medium text-[var(--danger-text)] tabular-nums">
        {t('due.overdueDays', { days: Math.abs(daysUntilDue) })}
      </span>
    )
  }
  if (daysUntilDue === 0) {
    return (
      <span className="text-[12px] font-medium text-[var(--danger-text)]">
        {t('due.today')}
      </span>
    )
  }
  const colorClass =
    daysUntilDue <= 7
      ? 'text-[var(--danger-text)] font-medium'
      : daysUntilDue <= 30
        ? 'text-[var(--warning-text)] font-medium'
        : 'text-[var(--text-3)]'
  return (
    <span className={`text-[12px] tabular-nums ${colorClass}`}>
      {t('due.inDays', { days: daysUntilDue })}
    </span>
  )
}

const AVATAR_PALETTE = [
  '#2B8A7E',
  '#3B7BF6',
  '#5E9E48',
  '#D9822B',
  '#7C5CFA',
  '#C95B7A',
]

function avatarColor(seed: string | number): string {
  const s = String(seed || 'u')
  let hash = 0
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]
}

export function UserChip({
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

  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((v) => v + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedAvatar = cached?.avatar || avatar || ''
  const resolvedName = cached?.nickname || name || (userid > 0 ? `#${userid}` : '-')
  const initial = resolvedName.slice(0, 1).toUpperCase()

  const content = (
    <>
      {resolvedAvatar ? (
        <img
          src={resolvedAvatar}
          alt={resolvedName}
          style={{ width: size, height: size }}
          className="shrink-0 rounded-full object-cover"
        />
      ) : (
        <span
          style={{
            width: size,
            height: size,
            backgroundColor: avatarColor(userid || resolvedName),
          }}
          className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-semibold leading-none text-white"
        >
          {initial}
        </span>
      )}
      <span className="truncate text-[13px] text-[var(--text)]">{resolvedName}</span>
    </>
  )

  if (userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className="inline-flex max-w-[140px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full py-0.5 pr-1.5 text-left transition-opacity hover:opacity-80"
      >
        {content}
      </button>
    )
  }

  return (
    <span className="inline-flex max-w-[140px] shrink-0 items-center gap-1.5 whitespace-nowrap">
      {content}
    </span>
  )
}

/**
 * 选人框：已选态固定 20×20（size-5）头像 + pl-[10px] gap-1.5，
 * 与相邻带 16×16 图标输入框（px-3 gap-2）实现 0px 圆心（20px）与文字起点（36px）共心对齐。
 */
export function OwnerPickerButton({
  userid,
  name,
  avatar,
  placeholder,
  onClick,
  disabled = false,
}: {
  userid: number
  name: string
  avatar?: string
  placeholder: string
  onClick: () => void
  disabled?: boolean
}) {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((v) => v + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedAvatar = cached?.avatar || avatar || ''
  const resolvedName = cached?.nickname || name
  const hasSelection = Boolean(resolvedName)

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[16px] md:text-[13px] pointer-coarse:text-[16px] outline-none transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50 ${
        hasSelection ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
      }`}
    >
      {hasSelection ? (
        resolvedAvatar ? (
          <img
            src={resolvedAvatar}
            alt={resolvedName}
            className="size-5 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            style={{ backgroundColor: avatarColor(userid || resolvedName) }}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold leading-none text-white"
          >
            {resolvedName.slice(0, 1).toUpperCase()}
          </span>
        )
      ) : (
        <UserIcon className="size-4 shrink-0 text-[var(--text-3)]" />
      )}
      <span
        className={`min-w-0 flex-1 truncate ${
          hasSelection ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
        }`}
      >
        {hasSelection ? resolvedName : placeholder}
      </span>
    </button>
  )
}

export function GroupPickerButton({
  dialogId,
  dialogName,
  placeholder,
  clearLabel,
  onPick,
  onClear,
  disabled = false,
}: {
  dialogId: number
  dialogName: string
  placeholder: string
  clearLabel: string
  onPick: () => void
  onClear: () => void
  disabled?: boolean
}) {
  const hasGroup = dialogId > 0
  return (
    <div className="flex items-center gap-2 min-w-0">
      <button
        type="button"
        disabled={disabled}
        onClick={onPick}
        className="inline-flex h-10 md:h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center gap-2 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 text-left text-[16px] md:text-[13px] pointer-coarse:text-[16px] outline-none transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50"
      >
        <MessageSquare className="size-4 shrink-0 text-[var(--text-3)]" />
        <span
          className={`min-w-0 flex-1 truncate ${
            hasGroup ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
          }`}
        >
          {hasGroup ? dialogName || `#${dialogId}` : placeholder}
        </span>
      </button>
      {hasGroup && !disabled && (
        <button
          type="button"
          onClick={onClear}
          title={clearLabel}
          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-2.5 text-xs text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] whitespace-nowrap"
        >
          <X className="size-3.5 shrink-0" />
          <span>{clearLabel}</span>
        </button>
      )}
    </div>
  )
}
