import { useEffect, useState } from 'react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  ChangelogCategory,
  CustomerTier,
  FeedbackCategory,
  FeedbackPriority,
  FeedbackStatus,
} from '@/lib/types'

export function StatusBadge({ status }: { status: FeedbackStatus }) {
  const { t } = useLocale()
  const config: Record<FeedbackStatus, { label: string; cls: string; dot: string }> = {
    under_review: {
      label: t('statusUnderReview'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
      dot: 'bg-[var(--warning)]',
    },
    planned: {
      label: t('statusPlanned'),
      cls: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
      dot: 'bg-[var(--violet)]',
    },
    in_progress: {
      label: t('statusInProgress'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
      dot: 'bg-[var(--info)]',
    },
    shipped: {
      label: t('statusShipped'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      dot: 'bg-[var(--brand)]',
    },
    declined: {
      label: t('statusDeclined'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
      dot: 'bg-[var(--text-3)]',
    },
  }
  const c = config[status] ?? config.under_review
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${c.cls}`}
    >
      <span className={`size-1.5 shrink-0 rounded-full ${c.dot}`} />
      <span className="leading-none">{c.label}</span>
    </span>
  )
}

export function CategoryBadge({ category }: { category: FeedbackCategory }) {
  const { t } = useLocale()
  const config: Record<FeedbackCategory, { label: string; cls: string }> = {
    feature: {
      label: t('catFeature'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    improvement: {
      label: t('catImprovement'),
      cls: 'bg-[var(--cyan-soft)] text-[var(--cyan-text)]',
    },
    bug: {
      label: t('catBug'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    integration: {
      label: t('catIntegration'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    ux: {
      label: t('catUx'),
      cls: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
    },
  }
  const c = config[category] ?? config.feature
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${c.cls}`}
    >
      <span className="leading-none">{c.label}</span>
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: FeedbackPriority }) {
  const { t } = useLocale()
  const config: Record<FeedbackPriority, { label: string; cls: string }> = {
    low: {
      label: t('prioLow'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    medium: {
      label: t('prioMedium'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    high: {
      label: t('prioHigh'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    urgent: {
      label: t('prioUrgent'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const c = config[priority] ?? config.medium
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${c.cls}`}
    >
      <span className="leading-none">{c.label}</span>
    </span>
  )
}

export function CustomerTierBadge({
  tier,
  customerName,
}: {
  tier?: CustomerTier
  customerName?: string
}) {
  const { t } = useLocale()
  if (!tier || (tier === 'standard' && !customerName)) return null
  const config: Record<CustomerTier, { label: string; cls: string }> = {
    standard: {
      label: t('tierStandard'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    core: {
      label: t('tierCore'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    strategic: {
      label: t('tierStrategic'),
      cls: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
    },
  }
  const c = config[tier] ?? config.standard
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${c.cls}`}
    >
      <span className="leading-none">{c.label}</span>
      {customerName ? (
        <span className="max-w-[96px] truncate leading-none opacity-85">
          · {customerName}
        </span>
      ) : null}
    </span>
  )
}

export function RiceScoreBadge({ score }: { score?: number }) {
  if (typeof score !== 'number' || !Number.isFinite(score) || score <= 0) {
    return null
  }
  const cls =
    score >= 300
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : score >= 150
        ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  const formatted = Number.isInteger(score) ? String(score) : score.toFixed(1)
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold tabular-nums whitespace-nowrap ${cls}`}
      title={`RICE ${formatted}`}
    >
      <span className="text-[10px] font-medium opacity-75 leading-none">
        RICE
      </span>
      <span className="leading-none">{formatted}</span>
    </span>
  )
}

export function SpaceDotBadge({
  name,
  color,
}: {
  name: string
  color?: string
}) {
  if (!name) return null
  return (
    <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: color || '#2E9E7F' }}
      />
      <span className="max-w-[110px] truncate leading-none">{name}</span>
    </span>
  )
}

export function ChangelogCategoryBadge({
  category,
}: {
  category: ChangelogCategory
}) {
  const { t } = useLocale()
  const config: Record<ChangelogCategory, { label: string; cls: string }> = {
    feature: {
      label: t('clCatFeature'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    improvement: {
      label: t('clCatImprovement'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    fix: {
      label: t('clCatFix'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
  }
  const c = config[category] ?? config.feature
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap ${c.cls}`}
    >
      <span className="leading-none">{c.label}</span>
    </span>
  )
}

/** 规范光学垂直居中圆形/胶囊数字角标 */
export function CountBadge({
  count,
  tone = 'muted',
}: {
  count: number
  tone?: 'muted' | 'brand' | 'info' | 'warning'
}) {
  const toneCls =
    tone === 'brand'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'info'
        ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
        : tone === 'warning'
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${toneCls}`}
    >
      <span>{count}</span>
    </span>
  )
}

const AVATAR_TONES = [
  'bg-[#5E9E48] text-white',
  'bg-[#2F7AE5] text-white',
  'bg-[#8A63D2] text-white',
  'bg-[#3FA89A] text-white',
  'bg-[#D9822B] text-white',
]

function hashName(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i += 1) {
    h = (h * 31 + name.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
  clickable = false,
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm' | 'md'
  clickable?: boolean
}) {
  const [, setTick] = useState(0)
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    if (!userid || userid <= 0) return
    requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((n) => n + 1))
  }, [userid])

  const cached = userid && userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedAvatar = !imgError ? cached?.avatar || avatar || '' : ''
  const resolvedName = cached?.nickname || name || '?'
  const initial = resolvedName.trim().charAt(0).toUpperCase() || '?'
  const tone = AVATAR_TONES[hashName(resolvedName) % AVATAR_TONES.length]

  const dimCls =
    size === 'xs'
      ? 'size-4 text-[10px]'
      : size === 'md'
        ? 'size-6 text-xs'
        : 'size-5 text-[11px]'

  const inner = resolvedAvatar ? (
    <img
      src={resolvedAvatar}
      alt={resolvedName}
      onError={() => setImgError(true)}
      className={`${dimCls} shrink-0 rounded-full object-cover`}
    />
  ) : (
    <span
      className={`inline-flex ${dimCls} shrink-0 items-center justify-center rounded-full font-semibold leading-none select-none ${tone}`}
    >
      {initial}
    </span>
  )

  if (clickable && userid && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className="inline-flex shrink-0 items-center rounded-full focus:outline-none"
        title={resolvedName}
      >
        {inner}
      </button>
    )
  }

  return inner
}

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="32" fill="#2E9E7F" />
      <g transform="translate(64 64) scale(0.85) translate(-64 -64)">
        <rect x="26" y="28" width="46" height="14" rx="7" fill="#FFFFFF" />
        <rect
          x="44"
          y="57"
          width="58"
          height="14"
          rx="7"
          fill="#FFFFFF"
          fillOpacity="0.92"
        />
        <rect
          x="26"
          y="86"
          width="38"
          height="14"
          rx="7"
          fill="#FFFFFF"
          fillOpacity="0.62"
        />
        <circle cx="88" cy="35" r="9" fill="#FFFFFF" />
        <circle cx="84" cy="93" r="11" fill="#FFFFFF" />
        <path
          d="M79.5 93.2L82.6 96.3L88.8 89.8"
          stroke="#2E9E7F"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}
