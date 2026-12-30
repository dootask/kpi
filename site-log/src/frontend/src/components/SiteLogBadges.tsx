import { useEffect, useState } from 'react'
import {
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Lock,
  Sun,
  ThermometerSun,
  Wind,
} from 'lucide-react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  LogStatus,
  ObstacleSeverity,
  ObstacleStatus,
  WeatherCondition,
} from '@/lib/types'

const AVATAR_BG = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#EF4444',
  '#84C56A',
]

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
  const [imgErr, setImgErr] = useState(false)

  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const avatar = !imgErr ? cached?.avatar || '' : ''
  const label = (cached?.nickname || name || (userid > 0 ? `#${userid}` : '?')).trim()
  const initial = label.slice(0, 1).toUpperCase()
  const color = AVATAR_BG[Math.abs(userid || label.charCodeAt(0) || 0) % AVATAR_BG.length]

  const content = avatar ? (
    <img
      src={avatar}
      alt={label}
      onError={() => setImgErr(true)}
      className="h-full w-full rounded-full object-cover"
    />
  ) : (
    <span
      className="flex h-full w-full items-center justify-center rounded-full font-semibold text-white leading-none"
      style={{ backgroundColor: color, fontSize: Math.max(9, Math.round(size * 0.48)) }}
    >
      {initial}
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
        title={label}
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden"
      >
        {content}
      </button>
    )
  }

  return (
    <span
      style={{ width: size, height: size }}
      className="inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden"
    >
      {content}
    </span>
  )
}

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'primary' | 'danger' | 'warning'
}) {
  const toneClass =
    tone === 'primary'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'danger'
        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
        : tone === 'warning'
          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${toneClass}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function LogStatusBadge({ status }: { status: LogStatus }) {
  const { t } = useLocale()
  const cfg: Record<LogStatus, { label: string; cls: string; locked?: boolean }> = {
    draft: {
      label: t('statusDraft'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    submitted: {
      label: t('statusSubmitted'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    reviewed: {
      label: t('statusReviewed'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    locked: {
      label: t('statusLocked'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      locked: true,
    },
    returned: {
      label: t('statusReturned'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
  }
  const item = cfg[status] ?? cfg.draft
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${item.cls}`}
    >
      {item.locked && <Lock className="size-3 shrink-0" />}
      <span className="leading-none">{item.label}</span>
    </span>
  )
}

export function WeatherBadge({
  condition,
  tempMin,
  tempMax,
}: {
  condition: WeatherCondition
  tempMin?: number
  tempMax?: number
}) {
  const { t } = useLocale()
  const map: Record<
    WeatherCondition,
    { label: string; icon: typeof Sun; cls: string }
  > = {
    sunny: {
      label: t('weatherSunny'),
      icon: Sun,
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    cloudy: {
      label: t('weatherCloudy'),
      icon: Cloud,
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    rain: {
      label: t('weatherRain'),
      icon: CloudRain,
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    heavy_rain: {
      label: t('weatherHeavyRain'),
      icon: CloudLightning,
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    storm: {
      label: t('weatherStorm'),
      icon: CloudLightning,
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    typhoon: {
      label: t('weatherTyphoon'),
      icon: Wind,
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    snow: {
      label: t('weatherSnow'),
      icon: CloudSnow,
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    high_temp: {
      label: t('weatherHighTemp'),
      icon: ThermometerSun,
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
  }
  const item = map[condition] ?? map.cloudy
  const Icon = item.icon
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${item.cls}`}
    >
      <Icon className="size-3 shrink-0" />
      <span className="leading-none">
        {item.label}
        {tempMin !== undefined && tempMax !== undefined
          ? ` ${Math.round(tempMin)}~${Math.round(tempMax)}°C`
          : ''}
      </span>
    </span>
  )
}

export function SeverityBadge({ severity }: { severity: ObstacleSeverity }) {
  const { t } = useLocale()
  const map: Record<ObstacleSeverity, { label: string; cls: string }> = {
    low: { label: t('sevLow'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    medium: {
      label: t('sevMedium'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    high: {
      label: t('sevHigh'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    critical: {
      label: t('sevCritical'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const item = map[severity] ?? map.medium
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${item.cls}`}
    >
      <span className="leading-none">{item.label}</span>
    </span>
  )
}

export function ObstacleStatusBadge({ status }: { status: ObstacleStatus }) {
  const { t } = useLocale()
  const map: Record<ObstacleStatus, { label: string; cls: string }> = {
    open: {
      label: t('obOpen'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    in_progress: {
      label: t('obInProgress'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    resolved: {
      label: t('obResolved'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    escalated: {
      label: t('obEscalated'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const item = map[status] ?? map.open
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${item.cls}`}
    >
      <span className="leading-none">{item.label}</span>
    </span>
  )
}
