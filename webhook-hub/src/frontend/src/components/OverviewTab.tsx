import {
  Activity,
  CheckCircle2,
  Clock,
  Plug,
  RefreshCw,
} from 'lucide-react'
import {
  DeliveryStatusBadge,
  ProviderBadge,
  formatTimeShort,
} from '#/components/StatusBadge'
import { TruncatedTitle } from '#/components/TruncatedTitle'
import { useI18n } from '#/lib/i18n'
import type { DeliveryRecord, OverviewStats } from '#/lib/types'

export function OverviewTab({
  stats,
  recentDeliveries,
  loading,
  onSelectDelivery,
  onJumpToLogs,
  onRefresh,
}: {
  stats: OverviewStats | null
  recentDeliveries: Array<DeliveryRecord>
  loading: boolean
  onSelectDelivery: (d: DeliveryRecord) => void
  onJumpToLogs: () => void
  onRefresh: () => void
}) {
  const { t, locale } = useI18n()

  if (loading && !stats) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl bg-block p-4"
            />
          ))}
        </div>
        <div className="h-56 animate-pulse rounded-2xl bg-block p-5" />
      </div>
    )
  }

  const s = stats ?? {
    activeConnectors: 0,
    totalConnectors: 0,
    deliveries24h: 0,
    successRate24h: 100,
    failed24h: 0,
    avgDurationMs24h: 0,
    trend7d: [],
    providerBreakdown: [],
  }

  const maxTrend = Math.max(1, ...s.trend7d.map((d) => d.total))
  const totalProvider = s.providerBreakdown.reduce((acc, p) => acc + p.total, 0)

  return (
    <div className="space-y-4">
      {/* KPI 卡片 */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <div className="rounded-2xl bg-block p-4 md:p-5">
          <div className="flex items-center justify-between text-xs text-text-2">
            <span>{t('kpiActiveConnectors')}</span>
            <Plug className="h-4 w-4 text-primary-text" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-semibold text-foreground">
              {s.activeConnectors}
            </span>
            <span className="text-xs text-text-3">/ {s.totalConnectors}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-block p-4 md:p-5">
          <div className="flex items-center justify-between text-xs text-text-2">
            <span>{t('kpiDeliveries24h')}</span>
            <Activity className="h-4 w-4 text-info-text" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-semibold text-foreground">
              {s.deliveries24h}
            </span>
            {s.failed24h > 0 && (
              <span className="inline-flex items-center whitespace-nowrap rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium leading-none tabular-nums text-danger-text">
                {s.failed24h} {t('failedUnit')}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-block p-4 md:p-5">
          <div className="flex items-center justify-between text-xs text-text-2">
            <span>{t('kpiSuccessRate')}</span>
            <CheckCircle2 className="h-4 w-4 text-primary-text" />
          </div>
          <div className="mt-2 flex items-baseline gap-1 tabular-nums">
            <span className="text-2xl font-semibold text-foreground">
              {s.successRate24h}%
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-block p-4 md:p-5">
          <div className="flex items-center justify-between text-xs text-text-2">
            <span>{t('kpiAvgLatency')}</span>
            <Clock className="h-4 w-4 text-warning-text" />
          </div>
          <div className="mt-2 flex items-baseline gap-1 tabular-nums">
            <span className="text-2xl font-semibold text-foreground">
              {s.avgDurationMs24h}
            </span>
            <span className="text-xs text-text-3">ms</span>
          </div>
        </div>
      </div>

      {/* 7天趋势 & 来源分布 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-2xl bg-block p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              {t('trendTitle')}
            </h2>
            <div className="flex items-center gap-3 text-xs text-text-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-brand" />
                {t('statusSuccess')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-danger" />
                {t('statusFailed')}
              </span>
            </div>
          </div>

          <div className="flex h-40 items-end gap-2 pt-4 md:gap-4">
            {s.trend7d.map((day) => {
              const totalPct = Math.round((day.total / maxTrend) * 100)
              const okPct =
                day.total > 0 ? Math.round((day.success / day.total) * 100) : 0
              const failPct = day.total > 0 ? 100 - okPct : 0
              return (
                <div
                  key={day.date}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                >
                  <span className="text-[11px] font-medium text-text-2">
                    {day.total > 0 ? day.total : ''}
                  </span>
                  <div className="flex h-28 w-full max-w-[36px] flex-col justify-end overflow-hidden rounded-lg bg-fill-subtle">
                    {day.total > 0 && (
                      <div
                        className="flex w-full flex-col justify-end transition-all"
                        style={{ height: `${Math.max(10, totalPct)}%` }}
                      >
                        {day.failed > 0 && (
                          <div
                            className="w-full bg-danger"
                            style={{ height: `${Math.max(14, failPct)}%` }}
                          />
                        )}
                        {day.success > 0 && (
                          <div
                            className="w-full bg-brand"
                            style={{ height: `${Math.max(14, okPct)}%` }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] text-text-3">
                    {day.date.slice(5)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-block p-5">
          <h2 className="mb-4 text-sm font-semibold text-foreground">
            {t('providerDistTitle')}
          </h2>
          {s.providerBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-text-3">
              {t('noDataYet')}
            </div>
          ) : (
            <div className="space-y-3">
              {s.providerBreakdown.map((item) => {
                const pct =
                  totalProvider > 0
                    ? Math.round((item.total / totalProvider) * 100)
                    : 0
                return (
                  <div key={item.provider} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <ProviderBadge provider={item.provider} />
                      <span className="text-text-2">
                        {item.total} ({pct}%)
                        {item.failed > 0 && (
                          <span className="ml-1.5 text-danger-text">
                            · {item.failed} {t('failedUnit')}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-fill">
                      <div
                        className="h-full rounded-full bg-brand transition-all"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* 最近投递动态 */}
      <div className="overflow-hidden rounded-2xl bg-block">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h2 className="text-sm font-semibold text-foreground">
            {locale === 'zh' ? '最近投递记录' : 'Recent Deliveries'}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="wh-btn wh-btn-secondary wh-btn-icon"
              aria-label="Refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onJumpToLogs}
              className="text-xs font-medium text-primary-text hover:underline"
            >
              {locale === 'zh' ? '查看全部' : 'View all'}
            </button>
          </div>
        </div>

        {recentDeliveries.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-text-3">
            {t('noDataYet')}
          </div>
        ) : (
          <div className="divide-y divide-separator">
            {recentDeliveries.slice(0, 6).map((d) => (
              <div
                key={d.id}
                onClick={() => onSelectDelivery(d)}
                className="wh-hover-block flex cursor-pointer items-center gap-3 px-5 py-2.5 transition-colors"
              >
                <ProviderBadge provider={d.provider} />
                <div className="min-w-0 flex-1">
                  <TruncatedTitle
                    text={d.normalized?.title || d.errorMessage || d.eventType}
                    className="text-sm font-medium text-foreground"
                  />
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-3">
                    <span>{d.connectorName}</span>
                    <span>{d.eventType}</span>
                    <span>{d.durationMs}ms</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <DeliveryStatusBadge status={d.status} />
                  <span className="text-[11px] text-text-3">
                    {formatTimeShort(d.createdAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
