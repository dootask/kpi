import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Wrench,
} from 'lucide-react'
import { VehicleStatusBadge } from '@/components/FleetBadges'
import { formatTimeHM, startOfDayMs, startOfWeekMs } from '@/lib/domain'
import { useLocale } from '@/lib/i18n'
import type { TripRequest, Vehicle } from '@/lib/types'

const DAY_START_HOUR = 7
const DAY_END_HOUR = 21
const DAY_HOURS = Array.from(
  { length: DAY_END_HOUR - DAY_START_HOUR },
  (_, i) => DAY_START_HOUR + i,
)

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export interface DispatchTimelineProps {
  vehicles: Array<Vehicle>
  trips: Array<TripRequest>
  onBookSlot: (vehicleId: string, startAt: number, endAt: number) => void
  onSelectTrip: (tripId: string) => void
}

export function DispatchTimeline({
  vehicles,
  trips,
  onBookSlot,
  onSelectTrip,
}: DispatchTimelineProps) {
  const { t, locale } = useLocale()
  const [mode, setMode] = useState<'day' | 'week'>('day')
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date())

  const { rangeStart, rangeEnd, rangeLabel, weekDays } = useMemo(() => {
    if (mode === 'day') {
      const day0 = startOfDayMs(anchorDate)
      const rs = day0 + DAY_START_HOUR * 3_600_000
      const re = day0 + DAY_END_HOUR * 3_600_000
      const wd =
        locale === 'en'
          ? WEEKDAY_EN[anchorDate.getDay()]
          : WEEKDAY_ZH[anchorDate.getDay()]
      const lbl = `${anchorDate.getFullYear()}-${String(anchorDate.getMonth() + 1).padStart(2, '0')}-${String(anchorDate.getDate()).padStart(2, '0')} (${wd})`
      return { rangeStart: rs, rangeEnd: re, rangeLabel: lbl, weekDays: [] as Array<Date> }
    }
    const ws = startOfWeekMs(anchorDate)
    const we = ws + 7 * 86_400_000
    const days = Array.from({ length: 7 }, (_, i) => new Date(ws + i * 86_400_000))
    const d0 = days[0]
    const d6 = days[6]
    const fmt = (d: Date) =>
      `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
    return {
      rangeStart: ws,
      rangeEnd: we,
      rangeLabel: `${d0.getFullYear()} · ${fmt(d0)} ~ ${fmt(d6)}`,
      weekDays: days,
    }
  }, [anchorDate, mode, locale])

  const totalSpan = Math.max(1, rangeEnd - rangeStart)

  function shiftAnchor(dir: -1 | 1) {
    const next = new Date(anchorDate)
    next.setDate(next.getDate() + (mode === 'day' ? dir : dir * 7))
    setAnchorDate(next)
  }

  function handleSlotClick(v: Vehicle, slotIdx: number) {
    if (v.status === 'maintenance' || v.status === 'retired') return
    if (mode === 'day') {
      const hour = DAY_START_HOUR + slotIdx
      const day0 = startOfDayMs(anchorDate)
      const s = day0 + hour * 3_600_000
      const e = s + 2 * 3_600_000
      onBookSlot(v.id, s, e)
    } else {
      const d = weekDays[slotIdx]
      const day0 = startOfDayMs(d)
      const s = day0 + 9 * 3_600_000
      const e = day0 + 12 * 3_600_000
      onBookSlot(v.id, s, e)
    }
  }

  const nowMs = Date.now()
  const nowPercent =
    nowMs >= rangeStart && nowMs <= rangeEnd
      ? ((nowMs - rangeStart) / totalSpan) * 100
      : null

  const visibleTripsByVehicle = useMemo(() => {
    const map = new Map<string, Array<TripRequest>>()
    for (const tr of trips) {
      if (tr.status === 'rejected' || tr.status === 'cancelled') continue
      if (tr.endAt <= rangeStart || tr.startAt >= rangeEnd) continue
      const arr = map.get(tr.vehicleId) ?? []
      arr.push(tr)
      map.set(tr.vehicleId, arr)
    }
    return map
  }, [trips, rangeStart, rangeEnd])

  function blockStyle(status: TripRequest['status']): string {
    if (status === 'in_use') {
      return 'bg-[var(--brand)] text-white shadow-xs'
    }
    if (status === 'approved') {
      return 'bg-[var(--info)] text-white shadow-xs'
    }
    if (status === 'pending') {
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)] ring-1 ring-inset ring-[var(--warning)]/60'
    }
    return 'bg-[var(--fill-strong)] text-[var(--text-2)]'
  }

  return (
    <section className="rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('timelineTitle')}
            </h2>
            <span className="hidden text-xs text-[var(--text-3)] lg:inline">
              {t('timelineHint')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date navigation */}
          <div className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-1">
            <button
              type="button"
              onClick={() => shiftAnchor(-1)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-2)] transition fl-hover-block hover:text-[var(--text)]"
              aria-label="Previous"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 text-xs font-medium tabular-nums text-[var(--text)]">
              {rangeLabel}
            </span>
            <button
              type="button"
              onClick={() => shiftAnchor(1)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-2)] transition fl-hover-block hover:text-[var(--text)]"
              aria-label="Next"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAnchorDate(new Date())}
            className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition fl-hover-fill hover:text-[var(--text)]"
          >
            {t('today')}
          </button>

          {/* Day / Week switch */}
          <div className="inline-flex h-8 shrink-0 items-center rounded-full bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setMode('day')}
              className={`inline-flex h-7 items-center whitespace-nowrap rounded-full px-2.5 text-xs transition ${
                mode === 'day'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                  : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {t('dayView')}
            </button>
            <button
              type="button"
              onClick={() => setMode('week')}
              className={`inline-flex h-7 items-center whitespace-nowrap rounded-full px-2.5 text-xs transition ${
                mode === 'week'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                  : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {t('weekView')}
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 pb-2.5 text-[11px] text-[var(--text-3)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--brand)]" />
          {t('trip_in_use')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--info)]" />
          {t('trip_approved')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--warning-soft)] ring-1 ring-[var(--warning)]" />
          {t('trip_pending')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="fl-maintenance-stripes h-2.5 w-4 rounded-sm ring-1 ring-[var(--danger)]/40" />
          {t('veh_maintenance')}
        </span>
      </div>

      {/* Horizontal scroll container for timeline grid */}
      <div className="overflow-x-auto rounded-xl border border-[var(--separator)]">
        <div className="min-w-[680px]">
          {/* Time axis header */}
          <div className="flex border-b border-[var(--separator)] bg-[var(--block-2)] text-[11px] font-medium text-[var(--text-3)]">
            <div className="sticky left-0 z-30 w-[132px] shrink-0 border-r border-[var(--separator)] bg-[var(--block-2)] px-3 py-2 sm:w-[172px]">
              {t('tabVehicles')} ({vehicles.length})
            </div>
            <div className="relative flex flex-1">
              {mode === 'day'
                ? DAY_HOURS.map((h) => (
                    <div
                      key={h}
                      className="flex-1 border-r border-[var(--separator)]/60 py-2 text-center tabular-nums last:border-r-0"
                    >
                      {String(h).padStart(2, '0')}:00
                    </div>
                  ))
                : weekDays.map((d, idx) => {
                    const isToday =
                      startOfDayMs(d) === startOfDayMs(new Date())
                    const wd =
                      locale === 'en'
                        ? WEEKDAY_EN[d.getDay()]
                        : WEEKDAY_ZH[d.getDay()]
                    return (
                      <div
                        key={idx}
                        className={`flex-1 border-r border-[var(--separator)]/60 py-2 text-center last:border-r-0 ${
                          isToday
                            ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                            : ''
                        }`}
                      >
                        {wd} {String(d.getMonth() + 1).padStart(2, '0')}/
                        {String(d.getDate()).padStart(2, '0')}
                      </div>
                    )
                  })}
            </div>
          </div>

          {/* Vehicle rows */}
          {vehicles.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('noVehicles')}
            </div>
          ) : (
            vehicles.map((v) => {
              const vTrips = visibleTripsByVehicle.get(v.id) ?? []
              const isLocked =
                v.status === 'maintenance' || v.status === 'retired'
              const slotCount = mode === 'day' ? DAY_HOURS.length : 7

              return (
                <div
                  key={v.id}
                  className="flex border-b border-[var(--separator)] last:border-b-0"
                >
                  {/* Left vehicle info column */}
                  <div className="sticky left-0 z-30 flex w-[132px] shrink-0 flex-col justify-center gap-1 border-r border-[var(--separator)] bg-[var(--block)] px-3 py-2.5 sm:w-[172px]">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-[var(--text)]">
                        {v.plateNo}
                      </span>
                      {v.hasAlert && (
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]"
                          aria-label="Alert"
                        />
                      )}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-3)]">
                      {v.brand} {v.model} · {v.seats}
                      {t('seatsUnit')}
                    </div>
                    <div className="pt-0.5">
                      <VehicleStatusBadge status={v.status} />
                    </div>
                  </div>

                  {/* Right timeline track */}
                  <div
                    className={`relative flex min-h-[64px] flex-1 ${
                      isLocked ? 'fl-maintenance-stripes' : 'bg-[var(--block)]'
                    }`}
                  >
                    {/* Clickable empty grid cells */}
                    {Array.from({ length: slotCount }, (_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleSlotClick(v, idx)}
                        title={isLocked ? t('maintenanceLocked') : t('clickToBook')}
                        className={`group relative flex-1 border-r border-[var(--separator)]/45 last:border-r-0 ${
                          isLocked
                            ? 'cursor-not-allowed'
                            : 'transition-colors hover:bg-[var(--primary-soft)]/50'
                        }`}
                      >
                        {!isLocked && (
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                            <Plus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          </span>
                        )}
                      </button>
                    ))}

                    {/* Maintenance / Retired banner */}
                    {isLocked && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--block)]/90 px-3 py-1 text-xs font-medium text-[var(--danger-text)] shadow-xs ring-1 ring-[var(--danger)]/25">
                          <Wrench className="h-3.5 w-3.5" />
                          {v.status === 'maintenance'
                            ? t('maintenanceLocked')
                            : t('retiredLocked')}
                        </span>
                      </div>
                    )}

                    {/* Current time indicator line */}
                    {nowPercent !== null && (
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 z-10 w-[1.5px] bg-[var(--danger)]/70"
                        style={{ left: `${nowPercent}%` }}
                      />
                    )}

                    {/* Trip blocks */}
                    {vTrips.map((tr) => {
                      const clampedStart = Math.max(tr.startAt, rangeStart)
                      const clampedEnd = Math.min(tr.endAt, rangeEnd)
                      const leftPct =
                        ((clampedStart - rangeStart) / totalSpan) * 100
                      const widthPct = Math.max(
                        mode === 'day' ? 5 : 9,
                        ((clampedEnd - clampedStart) / totalSpan) * 100,
                      )
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelectTrip(tr.id)
                          }}
                          style={{
                            left: `${leftPct}%`,
                            width: `${Math.min(100 - leftPct, widthPct)}%`,
                          }}
                          title={`${tr.requestNo} · ${tr.applicantName} · ${tr.destination} (${formatTimeHM(tr.startAt)}-${formatTimeHM(tr.endAt)})`}
                          className={`absolute top-2 bottom-2 z-20 flex flex-col justify-center overflow-hidden rounded-lg px-2 text-left transition hover:brightness-95 ${blockStyle(tr.status)}`}
                        >
                          <div className="flex items-center gap-1 truncate text-[11px] font-semibold leading-tight">
                            <span className="truncate">{tr.applicantName}</span>
                            <span className="hidden opacity-85 sm:inline">
                              · {tr.destination}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 truncate text-[10px] opacity-85 tabular-nums">
                            <Clock className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              {formatTimeHM(tr.startAt)}-{formatTimeHM(tr.endAt)}
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </section>
  )
}
