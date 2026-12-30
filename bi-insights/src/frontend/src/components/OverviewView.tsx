import { useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FolderKanban,
  RefreshCw,
  Timer,
  TrendingUp,
} from 'lucide-react'
import { useLocale } from '#/lib/i18n'
import type {
  OverviewResponse,
  ProjectHealthItem,
  TrendPoint,
} from '#/lib/types'

export interface OverviewViewProps {
  data: OverviewResponse | null
  loading: boolean
  syncing: boolean
  focusedProjectIds: Array<number>
  onToggleProjectFocus: (projectId: number) => void
  onSyncNow: () => void
  onNavigateTab: (tab: 'workload' | 'risks') => void
}

function HealthBadge({ status }: { status: ProjectHealthItem['healthStatus'] }) {
  const { t } = useLocale()
  if (status === 'red') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--danger-text)] whitespace-nowrap shrink-0">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
        {t('healthRed')}
      </span>
    )
  }
  if (status === 'yellow') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--warning-text)] whitespace-nowrap shrink-0">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" />
        {t('healthYellow')}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary-text)] whitespace-nowrap shrink-0">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)]" />
      {t('healthGreen')}
    </span>
  )
}

function DeliveryTrendChart({ points }: { points: Array<TrendPoint> }) {
  const { t } = useLocale()
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const chart = useMemo(() => {
    const w = 720
    const h = 210
    const padL = 34
    const padR = 34
    const padT = 16
    const padB = 28
    const plotW = w - padL - padR
    const plotH = h - padT - padB

    const maxBar = Math.max(
      1,
      ...points.map((p) => Math.max(p.createdCount, p.completedCount)),
    )
    const maxLine = Math.max(1, ...points.map((p) => p.remainingCount))
    const n = Math.max(1, points.length)
    const step = plotW / n
    const barW = Math.max(3, Math.min(14, step * 0.34))

    const lineCoords = points.map((p, i) => {
      const cx = padL + i * step + step / 2
      const cy = padT + plotH - (p.remainingCount / maxLine) * plotH
      return { x: cx, y: cy }
    })
    const linePath = lineCoords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ')

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      maxBar,
      maxLine,
      step,
      barW,
      lineCoords,
      linePath,
    }
  }, [points])

  if (points.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-[var(--text-3)]">
        {t('noData')}
      </div>
    )
  }

  const labelInterval = points.length <= 8 ? 1 : points.length <= 16 ? 2 : 5
  const hovered = hoverIdx !== null ? points[hoverIdx] : null

  return (
    <div className="relative">
      <div className="mb-2 flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[var(--text-2)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[var(--info)]" />
            {t('legendCreated')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[var(--brand)]" />
            {t('legendCompleted')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full bg-[var(--warning)]" />
            {t('legendRemaining')}
          </span>
        </div>
        <div
          aria-hidden={!hovered}
          className={`inline-flex h-6 items-center gap-2.5 whitespace-nowrap rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] tabular-nums transition-opacity duration-100 ${
            hovered ? 'opacity-100' : 'pointer-events-none invisible opacity-0'
          }`}
        >
          <span className="text-[var(--text-2)]">
            {hovered?.date ?? '0000-00-00'}
          </span>
          <span className="text-[var(--info-text)]">
            +{hovered?.createdCount ?? 0}
          </span>
          <span className="inline-flex items-center gap-0.5 text-[var(--primary-text)]">
            <Check className="h-3 w-3 shrink-0" />
            {hovered?.completedCount ?? 0}
          </span>
          <span className="text-[var(--warning-text)]">
            {t('legendRemaining')} {hovered?.remainingCount ?? 0}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chart.w} ${chart.h}`}
        className="h-52 w-full select-none overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = chart.padT + chart.plotH * (1 - ratio)
          const leftVal = Math.round(chart.maxBar * ratio)
          const rightVal = Math.round(chart.maxLine * ratio)
          return (
            <g key={ratio}>
              <line
                x1={chart.padL}
                x2={chart.w - chart.padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-[var(--separator)]"
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
              />
              <text
                x={chart.padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-[var(--text-3)] text-[10px] tabular-nums"
              >
                {leftVal}
              </text>
              <text
                x={chart.w - chart.padR + 6}
                y={y + 3}
                textAnchor="start"
                className="fill-[var(--text-3)] text-[10px] tabular-nums"
              >
                {rightVal}
              </text>
            </g>
          )
        })}

        {/* Bars & interactive columns */}
        {points.map((pt, i) => {
          const cx = chart.padL + i * chart.step + chart.step / 2
          const createdH = (pt.createdCount / chart.maxBar) * chart.plotH
          const completedH = (pt.completedCount / chart.maxBar) * chart.plotH
          const isHover = hoverIdx === i
          const showLabel = i % labelInterval === 0 || i === points.length - 1
          return (
            <g
              key={pt.date}
              onMouseEnter={() => setHoverIdx(i)}
              className="cursor-pointer"
            >
              {isHover && (
                <rect
                  x={chart.padL + i * chart.step}
                  y={chart.padT}
                  width={chart.step}
                  height={chart.plotH}
                  rx={4}
                  className="fill-[var(--fill)]"
                />
              )}
              <rect
                x={cx - chart.barW - 1}
                y={chart.padT + chart.plotH - createdH}
                width={chart.barW}
                height={Math.max(0, createdH)}
                rx={2}
                className="fill-[var(--info)] opacity-85 transition-opacity"
              />
              <rect
                x={cx + 1}
                y={chart.padT + chart.plotH - completedH}
                width={chart.barW}
                height={Math.max(0, completedH)}
                rx={2}
                className="fill-[var(--brand)] opacity-90 transition-opacity"
              />
              {/* Invisible hit target */}
              <rect
                x={chart.padL + i * chart.step}
                y={chart.padT}
                width={chart.step}
                height={chart.plotH + 18}
                fill="transparent"
              />
              {showLabel && (
                <text
                  x={cx}
                  y={chart.h - 6}
                  textAnchor="middle"
                  className="fill-[var(--text-3)] text-[10px] tabular-nums"
                >
                  {pt.date.slice(5)}
                </text>
              )}
            </g>
          )
        })}

        {/* Remaining burndown line */}
        {chart.linePath && (
          <path
            d={chart.linePath}
            fill="none"
            stroke="var(--warning)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {hoverIdx !== null && chart.lineCoords[hoverIdx] && (
          <circle
            cx={chart.lineCoords[hoverIdx].x}
            cy={chart.lineCoords[hoverIdx].y}
            r={4}
            fill="var(--warning)"
            stroke="var(--block)"
            strokeWidth={2}
          />
        )}
      </svg>
    </div>
  )
}

export function OverviewView({
  data,
  loading,
  syncing,
  focusedProjectIds,
  onToggleProjectFocus,
  onSyncNow,
  onNavigateTab,
}: OverviewViewProps) {
  const { t } = useLocale()

  if (!data && loading) {
    return (
      <div className="space-y-3.5">
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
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

  const hasSyncedData =
    data &&
    (data.availableProjects.length > 0 ||
      data.projects.length > 0 ||
      data.kpi.totalTasks > 0)

  if (!hasSyncedData) {
    return (
      <div className="rounded-2xl bg-[var(--block)] p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
          <FolderKanban className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-[var(--text)]">
          {t('syncEmptyTitle')}
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-[var(--text-2)]">
          {t('syncEmptyDesc')}
        </p>
        {data?.lastSync && data.lastSync.status === 'failed' && (
          <div className="mx-auto mt-3 max-w-lg rounded-xl bg-[var(--warning-soft)] px-3.5 py-2 text-xs text-[var(--warning-text)]">
            {data.lastSync.errorMessage || t('syncFailedBanner')}
          </div>
        )}
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncNow}
            className="inline-flex h-10 md:h-9 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition bi-hover-primary disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? t('syncing') : t('syncNow')}
          </button>
        </div>
      </div>
    )
  }

  const { kpi, projects, trend } = data
  const totalPrioTasks = Math.max(
    1,
    trend.priorityBreakdown.reduce((s, b) => s + b.total, 0),
  )

  return (
    <div className="space-y-4">
      {/* 5 Core Executive KPI Cards */}
      <section className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiActiveProjects')}</span>
            <FolderKanban className="h-4 w-4 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-[var(--text)] tabular-nums">
            {kpi.activeProjects}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
            <span className="text-[var(--primary-text)]">● {kpi.greenProjects}</span>
            <span className="text-[var(--warning-text)]">● {kpi.yellowProjects}</span>
            <span className="text-[var(--danger-text)]">● {kpi.redProjects}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('workload')}
          className="rounded-2xl bg-[var(--block)] p-4 text-left bi-card-hover"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiInProgress')}</span>
            <Activity className="h-4 w-4 text-[var(--info-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-[var(--text)] tabular-nums">
            {kpi.inProgressTasks}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
            {t('kpiCompletedTotal', {
              c: kpi.completedTasks,
              t: kpi.totalTasks,
            })}
          </div>
        </button>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiOnTimeRate')}</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-[var(--text)] tabular-nums">
            {kpi.onTimeRate.toFixed(1)}%
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
            {t('kpiAvgCycle', { d: trend.avgCycleDays.toFixed(1) })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('risks')}
          className="rounded-2xl bg-[var(--block)] p-4 text-left bi-card-hover"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiOverdue')}</span>
            <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
          </div>
          <div
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              kpi.overdueTasks > 0
                ? 'text-[var(--danger-text)]'
                : 'text-[var(--text)]'
            }`}
          >
            {kpi.overdueTasks}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
            {t('kpiOverloadedHint', { n: kpi.overloadedMembers })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('risks')}
          className="col-span-2 rounded-2xl bg-[var(--block)] p-4 text-left bi-card-hover md:col-span-1"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiStale')}</span>
            <Clock className="h-4 w-4 text-[var(--warning-text)]" />
          </div>
          <div
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              kpi.staleTasks > 0
                ? 'text-[var(--warning-text)]'
                : 'text-[var(--text)]'
            }`}
          >
            {kpi.staleTasks}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
            {t('kpiStaleRule', { d: data.staleDays })}
          </div>
        </button>
      </section>

      {/* Delivery Trend Chart + Priority Breakdown */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                <TrendingUp className="h-4 w-4 text-[var(--primary-text)]" />
                {t('trendTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">
                {t('trendSub')} · {trend.startDate} ~ {trend.endDate}
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="inline-flex h-[20px] items-center justify-center whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2.5 font-medium leading-none tabular-nums text-[var(--info-text)]">
                <span>+{trend.totalCreated}</span>
              </span>
              <span className="inline-flex h-[20px] items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 font-medium leading-none tabular-nums text-[var(--primary-text)]">
                <Check className="h-3 w-3 shrink-0" />
                <span>{trend.totalCompleted}</span>
              </span>
            </div>
          </div>
          <DeliveryTrendChart points={trend.points} />
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Timer className="h-4 w-4 text-[var(--info-text)]" />
              {t('priorityTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('kpiOnTimeRate')} {trend.onTimeRate.toFixed(1)}% ·{' '}
              {t('kpiAvgCycle', { d: trend.avgCycleDays.toFixed(1) })}
            </p>

            {trend.priorityBreakdown.length === 0 ? (
              <div className="mt-10 text-center text-xs text-[var(--text-3)]">
                {t('priorityEmpty')}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {trend.priorityBreakdown.map((b) => {
                  const pct = Math.round((b.total / totalPrioTasks) * 100)
                  return (
                    <div key={b.level} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: b.color }}
                          />
                          <span className="truncate">{b.label}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-2)] tabular-nums">
                          {b.total} ({pct}%)
                          {b.overdue > 0 && (
                            <span className="ml-1.5 text-[var(--danger-text)]">
                              · {b.overdue} {t('colOverdue')}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.max(4, pct)}%`,
                            backgroundColor: b.color,
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('kpiOnTimeRate')}
              </div>
              <div className="mt-0.5 text-base font-bold text-[var(--primary-text)] tabular-nums">
                {trend.onTimeRate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('kpiAvgCycle', { d: '' }).trim()}
              </div>
              <div className="mt-0.5 text-base font-bold text-[var(--text)] tabular-nums">
                {trend.avgCycleDays.toFixed(1)}d
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Project Portfolio Health Traffic-Light Board */}
      <section className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('portfolioHealthTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('portfolioHealthSub')}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                <th className="py-2.5 pl-3 pr-3 whitespace-nowrap">{t('colProject')}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{t('colStatus')}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{t('healthScore')}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{t('colProgress')}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colInProgress')}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colOverdue')}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colStale')}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colOnTime')}</th>
                <th className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">{t('col7dActive')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {projects.map((p) => {
                const isFocused = focusedProjectIds.includes(p.projectId)
                const scoreColor =
                  p.healthStatus === 'red'
                    ? 'var(--danger)'
                    : p.healthStatus === 'yellow'
                      ? 'var(--warning)'
                      : 'var(--brand)'
                return (
                  <tr
                    key={p.projectId}
                    onClick={() => onToggleProjectFocus(p.projectId)}
                    className={`cursor-pointer transition-colors ${
                      isFocused
                        ? 'bg-[var(--primary-soft)]/50'
                        : 'hover:bg-[var(--fill-subtle)]'
                    }`}
                  >
                    <td className="py-3 pl-3 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--text)]">
                          {p.projectName}
                        </span>
                        {isFocused && (
                          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--primary-text)] whitespace-nowrap shrink-0">
                            {t('focused')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-3">
                      <HealthBadge status={p.healthStatus} />
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${p.healthScore}%`,
                              backgroundColor: scoreColor,
                            }}
                          />
                        </div>
                        <span className="font-semibold tabular-nums text-[var(--text)]">
                          {p.healthScore}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-3 tabular-nums text-[var(--text-2)]">
                      {p.completionRate.toFixed(0)}% ({p.completedTasks}/
                      {p.totalTasks})
                    </td>
                    <td className="px-2 py-3 text-right font-medium tabular-nums text-[var(--text)]">
                      {p.inProgressTasks}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">
                      <span
                        className={
                          p.overdueTasks > 0
                            ? 'font-semibold text-[var(--danger-text)]'
                            : 'text-[var(--text-3)]'
                        }
                      >
                        {p.overdueTasks}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">
                      <span
                        className={
                          p.staleTasks > 0
                            ? 'font-semibold text-[var(--warning-text)]'
                            : 'text-[var(--text-3)]'
                        }
                      >
                        {p.staleTasks}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums text-[var(--text-2)]">
                      {p.onTimeRate.toFixed(0)}%
                    </td>
                    <td className="py-3 pl-2 pr-3 text-right tabular-nums text-[var(--text-2)]">
                      {p.recent7dActive}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
