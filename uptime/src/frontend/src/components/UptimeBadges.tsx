import { useEffect, useState } from 'react'
import { ShieldAlert, ShieldCheck, Users } from 'lucide-react'
import {
  hydrateUserProfile,
  normalizeHostAvatar,
  openUserCardSafe,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type {
  GroupLite,
  HeartbeatBar,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
  MonitorType,
  UserLite,
} from '#/lib/types'

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatMttr(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '-'
  if (seconds < 60) return `${seconds}s`
  const mins = Math.round(seconds / 60)
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const rem = mins % 60
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`
}

export function StatusDot({ status }: { status: MonitorStatus }) {
  const color =
    status === 'up'
      ? 'bg-[var(--brand)]'
      : status === 'degraded'
        ? 'bg-[var(--warning)]'
        : status === 'down'
          ? 'bg-[var(--danger)]'
          : 'bg-[var(--text-4)]'
  return (
    <span className="relative inline-flex h-2.5 w-2.5 shrink-0">
      {status === 'down' && (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--danger)] opacity-60" />
      )}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${color}`} />
    </span>
  )
}

export function MonitorStatusPill({ status }: { status: MonitorStatus }) {
  const { t } = useLocale()
  const styles: Record<MonitorStatus, string> = {
    up: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    degraded: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    down: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    paused: 'bg-[var(--fill)] text-[var(--text-3)]',
    pending: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  }
  const labels: Record<MonitorStatus, string> = {
    up: t('status_up'),
    degraded: t('status_degraded'),
    down: t('status_down'),
    paused: t('status_paused'),
    pending: t('status_pending'),
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles[status]}`}
    >
      <StatusDot status={status} />
      {labels[status]}
    </span>
  )
}

export function MonitorTypePill({ type }: { type: MonitorType }) {
  const map: Record<MonitorType, string> = {
    http: 'HTTP',
    tcp: 'TCP',
    dns: 'DNS',
    heartbeat: 'HB',
  }
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--text-2)] uppercase">
      {map[type]}
    </span>
  )
}

export function SslBadge({ days }: { days: number | null }) {
  const { t } = useLocale()
  if (days === null) return null
  const isDanger = days <= 14
  const isWarn = days > 14 && days <= 30
  const cls = isDanger
    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
    : isWarn
      ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
      : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap ${cls}`}
    >
      {isDanger || isWarn ? (
        <ShieldAlert className="h-3 w-3 shrink-0" />
      ) : (
        <ShieldCheck className="h-3 w-3 shrink-0" />
      )}
      {days <= 0 ? t('sslExpired') : `SSL ${days}${t('sslDaysUnit')}`}
    </span>
  )
}

export function HeartbeatStrip({
  bars,
  count = 30,
}: {
  bars: Array<HeartbeatBar>
  count?: number
}) {
  const padded: Array<HeartbeatBar | null> = []
  const slice = bars.slice(-count)
  const missing = Math.max(0, count - slice.length)
  for (let i = 0; i < missing; i++) padded.push(null)
  for (const b of slice) padded.push(b)

  return (
    <div
      className="flex items-center gap-[2px] h-6"
      aria-label="recent heartbeats"
    >
      {padded.map((bar, idx) => {
        if (!bar) {
          return (
            <span
              key={`empty-${idx}`}
              className="h-4 flex-1 min-w-[3px] max-w-[7px] rounded-[2px] bg-[var(--fill)]"
            />
          )
        }
        const cls =
          bar.status === 'up'
            ? 'bg-[var(--brand)]'
            : bar.status === 'degraded'
              ? 'bg-[var(--warning)]'
              : 'bg-[var(--danger)]'
        const tip = `${formatShortTime(bar.checkedAt)} · ${bar.latencyMs}ms · ${bar.message || bar.status}`
        return (
          <span
            key={bar.id}
            title={tip}
            className={`h-5 flex-1 min-w-[3px] max-w-[7px] rounded-[2px] transition-opacity hover:opacity-75 ${cls}`}
          />
        )
      })}
    </div>
  )
}

export function LatencySparkline({ bars }: { bars: Array<HeartbeatBar> }) {
  const points = bars.slice(-30)
  if (points.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center rounded-xl bg-[var(--block-2)] text-xs text-[var(--text-3)]">
        暂无足够响应时间采样数据
      </div>
    )
  }

  const latencies = points.map((p) => Math.max(1, p.latencyMs))
  const maxVal = Math.max(...latencies, 20)
  const minVal = Math.min(...latencies)
  const avgVal = Math.round(
    latencies.reduce((a, b) => a + b, 0) / latencies.length,
  )

  const W = 560
  const H = 132
  const padX = 12
  const padY = 14
  const plotW = W - padX * 2
  const plotH = H - padY * 2

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * plotW
    const y = padY + plotH - (Math.max(1, p.latencyMs) / maxVal) * plotH
    return { x, y, p }
  })

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(H - padY).toFixed(1)} L${coords[0].x.toFixed(1)},${(H - padY).toFixed(1)} Z`

  return (
    <div className="rounded-xl bg-[var(--block-2)] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)] tabular-nums">
        <span>Min {minVal} ms</span>
        <span className="font-medium text-[var(--primary-text)]">
          Avg {avgVal} ms
        </span>
        <span>Max {maxVal} ms</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-32 w-full overflow-visible"
        role="img"
        aria-label="Response latency chart"
      >
        <defs>
          <linearGradient id="uptimeLatGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={padY + plotH / 2}
          x2={W - padX}
          y2={padY + plotH / 2}
          stroke="var(--separator)"
          strokeDasharray="3 3"
        />
        <path d={areaPath} fill="url(#uptimeLatGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {coords.map((c) => (
          <circle
            key={c.p.id}
            cx={c.x}
            cy={c.y}
            r={c.p.status === 'down' ? 3.5 : 2.2}
            fill={
              c.p.status === 'down'
                ? 'var(--danger)'
                : c.p.status === 'degraded'
                  ? 'var(--warning)'
                  : 'var(--brand)'
            }
          >
            <title>{`${formatShortTime(c.p.checkedAt)} · ${c.p.latencyMs}ms`}</title>
          </circle>
        ))}
      </svg>
    </div>
  )
}

export function IncidentStatusPill({ status }: { status: IncidentStatus }) {
  const { t } = useLocale()
  const styles: Record<IncidentStatus, string> = {
    investigating: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    identified: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    monitoring: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    resolved: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    scheduled: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    in_progress: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    completed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  }
  const key = `incStatus_${status}` as const
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles[status]}`}
    >
      {t(key)}
    </span>
  )
}

export function SeverityPill({ severity }: { severity: IncidentSeverity }) {
  const { t } = useLocale()
  const styles: Record<IncidentSeverity, string> = {
    minor: 'bg-[var(--fill)] text-[var(--text-2)]',
    major: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    critical: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    maintenance: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  }
  const key = `sev_${severity}` as const
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${styles[severity]}`}
    >
      {t(key)}
    </span>
  )
}

const AVATAR_TONES = [
  'bg-[#e8f5e2] text-[#2f7518] dark:bg-[#243d1c] dark:text-[#9ad682]',
  'bg-[#e6f0fc] text-[#1c6bd5] dark:bg-[#1c2f4a] dark:text-[#6aa6f5]',
  'bg-[#fef3dc] text-[#a05e00] dark:bg-[#423015] dark:text-[#ffb340]',
  'bg-[#fde8e8] text-[#d12c32] dark:bg-[#472022] dark:text-[#ff7a72]',
  'bg-[#efe8fc] text-[#6d3bd1] dark:bg-[#31234a] dark:text-[#b597f6]',
]

function avatarToneClass(userid: number): string {
  const idx = Math.abs(userid || 0) % AVATAR_TONES.length
  return AVATAR_TONES[idx]
}

export function UserChip({
  user,
  onRemove,
}: {
  user: UserLite
  onRemove?: () => void
}) {
  const [hydrated, setHydrated] = useState<UserLite | null>(null)
  const [imgFailed, setImgFailed] = useState(false)

  const initialAvatar = normalizeHostAvatar(user.avatar)
  const needsHydrate =
    user.userid > 0 &&
    (!initialAvatar || !user.nickname || user.nickname === `用户#${user.userid}`)

  useEffect(() => {
    setImgFailed(false)
  }, [user.userid, user.avatar, hydrated?.avatar])

  useEffect(() => {
    if (!needsHydrate) return
    let cancelled = false
    void hydrateUserProfile(user.userid).then((profile) => {
      if (!cancelled && profile) {
        setHydrated(profile)
      }
    })
    return () => {
      cancelled = true
    }
  }, [needsHydrate, user.userid])

  const displayName =
    hydrated?.nickname && (!user.nickname || user.nickname === `用户#${user.userid}`)
      ? hydrated.nickname
      : user.nickname || hydrated?.nickname || `用户#${user.userid}`
  const avatarSrc = initialAvatar || normalizeHostAvatar(hydrated?.avatar)

  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-[var(--fill)] py-0.5 pr-2 pl-1 text-xs text-[var(--text)]">
      <button
        type="button"
        onClick={() => void openUserCardSafe(user.userid)}
        className="inline-flex min-w-0 items-center gap-1.5 text-left hover:underline"
      >
        {avatarSrc && !imgFailed ? (
          <img
            src={avatarSrc}
            alt={displayName}
            onError={() => setImgFailed(true)}
            className="h-5 w-5 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${avatarToneClass(user.userid)}`}
          >
            {displayName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="max-w-[120px] truncate">{displayName}</span>
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--danger-text)]"
          aria-label="Remove"
        >
          ×
        </button>
      )}
    </span>
  )
}

export function GroupChip({
  group,
  onRemove,
}: {
  group: GroupLite
  onRemove?: () => void
}) {
  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-[var(--fill)] py-0.5 pr-2 pl-1 text-xs text-[var(--text)]">
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] text-[var(--info-text)]">
        <Users className="h-3 w-3" />
      </span>
      <span className="max-w-[160px] truncate">{group.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--danger-text)]"
          aria-label="Remove"
        >
          ×
        </button>
      )}
    </span>
  )
}
