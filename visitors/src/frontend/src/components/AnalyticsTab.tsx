import { useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Car,
  Clock,
  FileCheck2,
  ParkingCircle,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { ApiError, visitorsApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AnalyticsReport, AuthUser, ParkingSpot } from '@/lib/types'

export function AnalyticsTab({
  analytics,
  currentUser,
  onReload,
}: {
  analytics: AnalyticsReport | null
  currentUser: AuthUser | null
  onReload: () => void
}) {
  const { t } = useLocale()
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const [addingSpot, setAddingSpot] = useState(false)
  const [newZone, setNewZone] = useState('B1')
  const [newCode, setNewCode] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [busySpotId, setBusySpotId] = useState('')

  if (!analytics) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }

  const maxDaily = Math.max(
    1,
    ...analytics.dailyTrend.map((d) => d.total),
  )
  const maxCompany = Math.max(
    1,
    ...analytics.topCompanies.map((c) => c.visitCount),
  )
  const activePoint =
    hoveredIdx !== null ? analytics.dailyTrend[hoveredIdx] : null

  const formatStay = (mins: number) => {
    if (mins <= 0) return '—'
    if (mins < 60) return `${mins} ${t('analyticsMinutesUnit')}`
    const h = Math.floor(mins / 60)
    const m = mins % 60
    return m > 0 ? `${h}h ${m}m` : `${h} ${t('analyticsHoursUnit')}`
  }

  const canManageParking = Boolean(
    currentUser?.isAdmin || currentUser?.isReception,
  )

  const handleAddSpot = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCode.trim()) return
    try {
      await visitorsApi.createParkingSpot({
        zone: newZone.trim() || 'B1',
        code: newCode.trim(),
        label: newLabel.trim(),
      })
      void showToast('success', t('toastParkingCreated'))
      setNewCode('')
      setNewLabel('')
      setAddingSpot(false)
      onReload()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '添加车位失败',
      )
    }
  }

  const handleReleaseSpot = async (spot: ParkingSpot) => {
    const ok = await confirmAction({
      title: t('confirmReleaseParkingTitle'),
      content: `${spot.code}${spot.currentPlate ? ` · ${spot.currentPlate}` : ''}\n${t('confirmReleaseParkingDesc')}`,
      okType: 'primary',
    })
    if (!ok) return
    setBusySpotId(spot.id)
    try {
      await visitorsApi.updateParkingSpot(spot.id, { action: 'release' })
      void showToast('success', t('toastParkingReleased'))
      onReload()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '释放失败',
      )
    } finally {
      setBusySpotId('')
    }
  }

  const totalChannels =
    analytics.sourceBreakdown.invite +
    analytics.sourceBreakdown.public +
    analytics.sourceBreakdown.kiosk

  return (
    <div className="space-y-4">
      {/* 4 项核心分析指标卡 */}
      <div className="grid grid-cols-2 gap-2.5 md:gap-3 lg:grid-cols-4">
        <div className="vs-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('analyticsNdaRate')}
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <FileCheck2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
            {analytics.ndaStats.rate}%
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {analytics.ndaStats.signedCount} / {analytics.ndaStats.requiredCount}{' '}
            {t('ndaSigned')}
          </div>
        </div>

        <div className="vs-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('analyticsAvgStay')}
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--info-soft)] text-[var(--info-text)]">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
            {formatStay(analytics.stayStats.avgStayMinutes)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {analytics.stayStats.completedCount} {t('analyticsVisitsUnit')}{' '}
            {t('statusCheckedOut')}
          </div>
        </div>

        <div className="vs-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('analyticsOverstayRate')}
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
            {analytics.stayStats.overstayRate}%
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {analytics.stayStats.overstayCount} {t('analyticsVisitsUnit')}{' '}
            {t('overstayTag')}
          </div>
        </div>

        <div className="vs-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('analyticsParkingRate')}
            </span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)]">
              <Car className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
            {analytics.parkingStats.occupied} / {analytics.parkingStats.total}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {t('parkingAvailableLabel')} {analytics.parkingStats.available} ·{' '}
            {analytics.parkingStats.occupancyRate}%
          </div>
        </div>
      </div>

      {/* 近 14 天每日来访趋势 + Top 5 高频单位 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 14-day Trend Bar Chart */}
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-2 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {t('analyticsTrendTitle')}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">
                {t('analyticsTrendHint')}
              </p>
            </div>

            {/* 固定高度悬停数值栏：零布局抖动 (§6.3) */}
            <div className="flex h-7 items-center rounded-lg bg-[var(--block-2)] px-3 text-xs tabular-nums">
              {activePoint ? (
                <span className="text-[var(--text)]">
                  <strong>{activePoint.date}</strong> · {activePoint.total}{' '}
                  {t('analyticsVisitsUnit')} / {activePoint.guestTotal}{' '}
                  {t('peopleUnit')}
                </span>
              ) : (
                <span className="text-[var(--text-3)]">
                  {analytics.totalVisits} {t('analyticsVisitsUnit')} ·{' '}
                  {analytics.totalGuests} {t('peopleUnit')}
                </span>
              )}
            </div>
          </div>

          {/* 14 columns vertical bar chart */}
          <div className="pt-2">
            <div className="grid h-44 grid-cols-14 items-end gap-1.5 sm:gap-2">
              {analytics.dailyTrend.map((point, idx) => {
                const pct =
                  point.total > 0
                    ? Math.max(12, Math.round((point.total / maxDaily) * 100))
                    : 4
                const isToday = idx === analytics.dailyTrend.length - 1
                const isActive = hoveredIdx === idx
                return (
                  <button
                    key={point.date}
                    type="button"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                    onClick={() =>
                      setHoveredIdx((prev) => (prev === idx ? null : idx))
                    }
                    className="group flex h-full flex-col items-center justify-end gap-1.5 outline-none"
                    aria-label={`${point.date}: ${point.total}`}
                  >
                    <div className="flex w-full flex-1 flex-col items-center justify-end gap-1">
                      <span
                        className={`text-[10px] font-semibold leading-none tabular-nums transition-opacity ${
                          point.total > 0
                            ? isActive
                              ? 'text-[var(--primary-text)] opacity-100'
                              : 'text-[var(--text-3)] opacity-85'
                            : 'opacity-0'
                        }`}
                      >
                        {point.total}
                      </span>
                      <div
                        className={`w-full max-w-[26px] rounded-t-md transition-all duration-200 ${
                          point.total === 0
                            ? 'bg-[var(--fill)]'
                            : isActive || isToday
                              ? 'bg-[var(--brand)]'
                              : 'bg-[var(--primary-soft-hover)] group-hover:bg-[var(--brand)]'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] tabular-nums leading-none ${
                        isToday || isActive
                          ? 'font-semibold text-[var(--text)]'
                          : 'text-[var(--text-3)]'
                      }`}
                    >
                      {point.label.slice(3)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 渠道分布条 */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--separator)] pt-3 text-xs">
            <span className="font-medium text-[var(--text-2)]">
              {t('analyticsSourceTitle')}
            </span>
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                <span className="h-2 w-2 rounded-full bg-[var(--brand)]" />
                {t('sourceInvite')}：{analytics.sourceBreakdown.invite}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                <span className="h-2 w-2 rounded-full bg-[var(--info)]" />
                {t('sourcePublic')}：{analytics.sourceBreakdown.public}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                <span className="h-2 w-2 rounded-full bg-[var(--warning)]" />
                {t('sourceKiosk')}：{analytics.sourceBreakdown.kiosk}
              </span>
              {totalChannels > 0 ? (
                <span className="text-[var(--text-3)]">
                  ({totalChannels} {t('analyticsVisitsUnit')})
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Top 5 高频来访单位 */}
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('analyticsTopCompaniesTitle')}
            </h2>
          </div>

          {analytics.topCompanies.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">
              {t('analyticsTopCompaniesEmpty')}
            </div>
          ) : (
            <div className="space-y-3.5">
              {analytics.topCompanies.map((item, idx) => {
                const widthPct = Math.max(
                  14,
                  Math.round((item.visitCount / maxCompany) * 100),
                )
                return (
                  <div key={item.company} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                            idx === 0
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          <span>{idx + 1}</span>
                        </span>
                        <span className="truncate font-medium text-[var(--text)]">
                          {item.company}
                        </span>
                      </div>
                      <span className="shrink-0 text-[11px] text-[var(--text-2)] tabular-nums">
                        {item.visitCount} {t('analyticsVisitsUnit')} ·{' '}
                        {item.guestCount} {t('peopleUnit')}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)] transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* 临时访客车位实时看板 */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ParkingCircle className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('analyticsParkingBoardTitle')}
            </h2>
            <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] tabular-nums">
              {t('parkingAvailableLabel')} {analytics.parkingStats.available}
            </span>
            <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] tabular-nums">
              {t('parkingOccupiedLabel')} {analytics.parkingStats.occupied}
            </span>
          </div>

          {canManageParking ? (
            <button
              type="button"
              onClick={() => setAddingSpot((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('parkingAddBtn')}</span>
            </button>
          ) : null}
        </div>

        {addingSpot && canManageParking ? (
          <form
            onSubmit={handleAddSpot}
            className="grid grid-cols-1 gap-2.5 rounded-xl bg-[var(--block-2)] p-3.5 sm:grid-cols-4"
          >
            <input
              type="text"
              value={newZone}
              onChange={(e) => setNewZone(e.target.value)}
              placeholder="区域（如 B1）"
              className="vs-input !bg-[var(--block)]"
            />
            <input
              type="text"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder={t('parkingCodePlaceholder')}
              className="vs-input !bg-[var(--block)]"
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder={t('parkingLabelPlaceholder')}
              className="vs-input !bg-[var(--block)]"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="inline-flex h-10 md:h-8 flex-1 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vs-hover-primary"
              >
                {t('confirm')}
              </button>
              <button
                type="button"
                onClick={() => setAddingSpot(false)}
                className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                {t('cancel')}
              </button>
            </div>
          </form>
        ) : null}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {analytics.parkingStats.spots.map((spot) => {
            const occupied = spot.status === 'occupied'
            const disabled = spot.status === 'disabled'
            return (
              <div
                key={spot.id}
                className={`flex flex-col justify-between rounded-xl p-3.5 transition-colors ${
                  occupied
                    ? 'bg-[var(--warning-soft)]'
                    : disabled
                      ? 'bg-[var(--fill)] opacity-60'
                      : 'bg-[var(--block-2)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-bold text-[var(--text)]">
                      {spot.code}
                    </div>
                    {spot.label ? (
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                        {spot.label}
                      </div>
                    ) : null}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      occupied
                        ? 'bg-[var(--warning)] text-white'
                        : disabled
                          ? 'bg-[var(--fill-strong)] text-[var(--text-2)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    {occupied
                      ? t('parkingOccupiedLabel')
                      : disabled
                        ? t('parkingDisabledLabel')
                        : t('parkingAvailableLabel')}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                  {occupied ? (
                    <>
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[var(--text)]">
                          {spot.currentPlate || '未登记车牌'}
                        </span>
                        {spot.currentVisitorName ? (
                          <span className="ml-1.5 text-[11px] text-[var(--text-2)]">
                            {spot.currentVisitorName}
                          </span>
                        ) : null}
                      </div>
                      {canManageParking ? (
                        <button
                          type="button"
                          disabled={busySpotId === spot.id}
                          onClick={() => void handleReleaseSpot(spot)}
                          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--block)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                        >
                          <RotateCcw className="h-3 w-3 shrink-0" />
                          <span>{t('parkingReleaseBtn')}</span>
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-[11px] text-[var(--text-3)]">
                      {t('parkingEmptyTag')}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
