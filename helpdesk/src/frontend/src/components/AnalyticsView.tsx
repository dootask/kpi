import { useEffect, useState } from 'react'
import { Download, FileSpreadsheet, Loader2, Star } from 'lucide-react'
import { PriorityBadge, UserChip } from '@/components/TicketBadges'
import {
  exportTicketsCsv,
  exportTicketsXlsx,
  fetchAnalytics,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { formatDurationMs } from '@/lib/sla'
import type { AnalyticsSummary } from '@/lib/types'

export function AnalyticsView({
  cachedAnalytics,
  onAnalyticsLoaded,
}: {
  cachedAnalytics: AnalyticsSummary | null
  onAnalyticsLoaded: (a: AnalyticsSummary) => void
}) {
  const { t, locale } = useLocale()
  const [data, setData] = useState<AnalyticsSummary | null>(cachedAnalytics)
  const [loading, setLoading] = useState(!cachedAnalytics)
  const [exportingXlsx, setExportingXlsx] = useState(false)
  const [exportingCsv, setExportingCsv] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (!cachedAnalytics) setLoading(true)
    fetchAnalytics()
      .then((res) => {
        if (cancelled) return
        setData(res.analytics)
        onAnalyticsLoaded(res.analytics)
      })
      .catch((err) => {
        if (!cancelled) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [cachedAnalytics, onAnalyticsLoaded])

  const handleExportXlsx = async () => {
    setExportingXlsx(true)
    try {
      await exportTicketsXlsx({ view: 'all' })
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setExportingXlsx(false)
    }
  }

  const handleExportCsv = async () => {
    setExportingCsv(true)
    try {
      await exportTicketsCsv({ view: 'all' })
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setExportingCsv(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="flex py-20 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
      </div>
    )
  }

  if (!data) return null

  const maxQueue = Math.max(1, ...data.byQueue.map((q) => q.count))
  const maxTrend = Math.max(
    1,
    ...data.trend7d.flatMap((d) => [d.created, d.resolved]),
  )

  return (
    <div className="space-y-4 hd-safe-bottom">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[var(--text-2)]">
          {t('analyticsTotal')}: {data.totalTickets}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingXlsx}
            onClick={() => void handleExportXlsx()}
            className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {exportingXlsx ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{exportingXlsx ? t('exporting') : t('exportXlsx')}</span>
          </button>
          <button
            type="button"
            disabled={exportingCsv}
            onClick={() => void handleExportCsv()}
            className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hd-hover-fill disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {exportingCsv ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : (
              <Download className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{exportingCsv ? t('exporting') : t('exportCsv')}</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard
          label={t('analyticsTotal')}
          value={String(data.totalTickets)}
        />
        <KpiCard
          label={t('analyticsPending')}
          value={String(data.pendingTickets)}
          accent={data.slaRiskCount > 0 ? 'danger' : undefined}
        />
        <KpiCard
          label={t('analyticsFrSla')}
          value={`${data.firstResponseSlaRate}%`}
          accent="brand"
        />
        <KpiCard
          label={t('analyticsResSla')}
          value={`${data.resolutionSlaRate}%`}
          accent="brand"
        />
        <KpiCard
          label={t('analyticsAvgRes')}
          value={
            data.avgResolutionMinutes > 0
              ? formatDurationMs(data.avgResolutionMinutes * 60_000, locale)
              : '-'
          }
        />
        <KpiCard
          label={t('analyticsCsat')}
          value={data.avgCsatScore !== null ? `${data.avgCsatScore} / 5` : '-'}
          icon={<Star className="h-4 w-4 fill-amber-400 text-amber-400" />}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('analyticsByQueue')}
          </h3>
          <div className="space-y-2.5">
            {data.byQueue.map((q) => (
              <div key={q.queueId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-[var(--text)]">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: q.color }}
                    />
                    {q.queueName}
                  </span>
                  <span className="font-medium tabular-nums text-[var(--text-2)]">
                    {q.count}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.round((q.count / maxQueue) * 100)}%`,
                      backgroundColor: q.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('analyticsTrend7d')}
          </h3>
          <div className="flex h-40 items-end justify-between gap-2 pt-2">
            {data.trend7d.map((d) => (
              <div
                key={d.date}
                className="flex flex-1 flex-col items-center gap-1.5"
              >
                <div className="flex h-28 w-full items-end justify-center gap-1">
                  <div
                    title={`新建: ${d.created}`}
                    className="w-3 rounded-t bg-[var(--info)] transition-all"
                    style={{
                      height: `${Math.max(4, Math.round((d.created / maxTrend) * 100))}%`,
                    }}
                  />
                  <div
                    title={`解决: ${d.resolved}`}
                    className="w-3 rounded-t bg-[var(--brand)] transition-all"
                    style={{
                      height: `${Math.max(4, Math.round((d.resolved / maxTrend) * 100))}%`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-[var(--text-3)]">
                  {d.date.slice(5)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-end gap-4 text-[11px] text-[var(--text-2)]">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[var(--info)]" />
              新建
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[var(--brand)]" />
              解决
            </span>
          </div>
        </div>
      </div>

      {/* Priority & Agent Workload */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('analyticsByPriority')}
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {data.byPriority.map((p) => (
              <div
                key={p.priority}
                className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
              >
                <PriorityBadge priority={p.priority} />
                <span className="text-base font-semibold tabular-nums text-[var(--text)]">
                  {p.count}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('analyticsWorkload')}
          </h3>
          {data.agentWorkload.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-3)]">-</p>
          ) : (
            <div className="space-y-2">
              {data.agentWorkload.map((ag) => (
                <div
                  key={ag.userid}
                  className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2"
                >
                  <UserChip
                    userid={ag.userid}
                    name={ag.nickname}
                    avatar={ag.avatar}
                  />
                  <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums text-[var(--text-2)]">
                    <span>处理中 {ag.activeCount}</span>
                    <span className="text-[var(--primary-text)] font-medium">
                      已解决 {ag.resolvedCount}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function KpiCard({
  label,
  value,
  accent,
  icon,
}: {
  label: string
  value: string
  accent?: 'brand' | 'danger'
  icon?: React.ReactNode
}) {
  return (
    <div className="rounded-2xl bg-[var(--block)] p-3.5 space-y-1">
      <div className="truncate text-xs text-[var(--text-3)]">{label}</div>
      <div
        className={`flex items-center gap-1.5 text-xl font-bold tabular-nums whitespace-nowrap ${
          accent === 'brand'
            ? 'text-[var(--primary-text)]'
            : accent === 'danger'
              ? 'text-[var(--danger-text)]'
              : 'text-[var(--text)]'
        }`}
      >
        {icon}
        <span className="truncate">{value}</span>
      </div>
    </div>
  )
}
