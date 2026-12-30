import { useEffect, useState } from 'react'
import { AlertTriangle, Fuel, ShieldAlert, Wrench, Zap } from 'lucide-react'
import {
  getCachedUserProfile,
  normalizeAvatarUrl,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  CostRecordType,
  FuelType,
  TripStatus,
  VehicleStatus,
} from '@/lib/types'

export function TripStatusBadge({ status }: { status: TripStatus }) {
  const { t } = useLocale()
  const styles: Record<TripStatus, string> = {
    pending: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    approved: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    in_use: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    returned: 'bg-[var(--fill)] text-[var(--text-2)]',
    rejected: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    cancelled: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.pending}`}
    >
      {t(`trip_${status}`)}
    </span>
  )
}

export function VehicleStatusBadge({ status }: { status: VehicleStatus }) {
  const { t } = useLocale()
  const styles: Record<VehicleStatus, string> = {
    available: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    in_use: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    maintenance: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    retired: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[status] ?? styles.available}`}
    >
      {status === 'maintenance' && <Wrench className="h-3 w-3 shrink-0" />}
      <span>{t(`veh_${status}`)}</span>
    </span>
  )
}

export function FuelTypeTag({ fuel }: { fuel: FuelType }) {
  const { t } = useLocale()
  const isEv = fuel === 'ev'
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
      {isEv ? (
        <Zap className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
      ) : (
        <Fuel className="h-3 w-3 shrink-0 text-[var(--text-3)]" />
      )}
      <span>{t(`fuel_${fuel}`)}</span>
    </span>
  )
}

export function CostTypeBadge({ type }: { type: CostRecordType }) {
  const { t } = useLocale()
  const styles: Record<CostRecordType, string> = {
    fuel: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    charge: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    maintenance: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    violation: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    insurance: 'bg-[var(--fill)] text-[var(--text-2)]',
    other: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[type] ?? styles.other}`}
    >
      {t(`cost_${type}`)}
    </span>
  )
}

export function AlertBadge({
  severity,
  label,
}: {
  severity: 'critical' | 'warning'
  label: string
}) {
  const isCritical = severity === 'critical'
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${
        isCritical
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
      }`}
    >
      {isCritical ? (
        <ShieldAlert className="h-3 w-3 shrink-0" />
      ) : (
        <AlertTriangle className="h-3 w-3 shrink-0" />
      )}
      <span>{label}</span>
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
  const resolvedName =
    name || cached?.nickname || (userid > 0 ? `用户#${userid}` : '-')
  const resolvedAvatar = normalizeAvatarUrl(avatar || cached?.avatar || '')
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
          className={`${dim} shrink-0 rounded-full object-cover ring-1 ring-black/5`}
        />
      ) : (
        <span
          className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
        >
          {initial}
        </span>
      )}
      <span className="whitespace-nowrap shrink-0">{resolvedName}</span>
    </button>
  )
}
