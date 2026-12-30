import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Lock,
  Printer,
  Send,
  Share2,
  ShieldCheck,
} from 'lucide-react'
import { TrendChart } from '@/components/Charts'
import type { DimensionRow, Site, SiteSummary } from '@/lib/types'
import type { Dict } from '@/lib/i18n'
import { formatDuration, formatNumber, formatPercent } from '@/lib/utils'

function DeltaTag({ pct, label }: { pct: number | null; label: string }) {
  if (pct === null) {
    return <span className="text-[11px] tabular-nums text-[var(--text-3)]">{label} —</span>
  }
  const positive = pct >= 0
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${
        positive ? 'text-[var(--primary-text)]' : 'text-[var(--danger-text)]'
      }`}
    >
      {positive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {positive ? '+' : ''}
      {pct.toFixed(1)}% {label}
    </span>
  )
}

function DimensionTableCard({
  title,
  colLabel,
  rows,
  dict,
}: {
  title: string
  colLabel: string
  rows: DimensionRow[]
  dict: Dict
}) {
  return (
    <div className="overflow-hidden rounded-2xl bg-[var(--block)] print-break-avoid">
      <div className="flex items-center justify-between px-4 py-3.5 md:px-5">
        <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
        <span className="text-xs tabular-nums text-[var(--text-3)]">{rows.length}</span>
      </div>

      {rows.length === 0 ? (
        <div className="px-4 pb-6 pt-2 text-center text-xs text-[var(--text-3)]">
          {dict.common.empty}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-t border-[var(--separator)] text-[var(--text-3)]">
                  <th className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium">{colLabel}</th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                    {dict.overview.colSessions}
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                    {dict.overview.colPv}
                  </th>
                  <th className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-medium">
                    {dict.overview.colRate}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.key}
                    className="border-t border-[var(--separator)] pa-row-hover transition-colors"
                  >
                    <td className="max-w-[220px] truncate py-2.5 pl-5 pr-3 font-medium text-[var(--text)]">
                      {r.label}
                    </td>
                    {r.suppressed ? (
                      <td colSpan={3} className="py-2.5 pl-3 pr-5 text-right">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                          <Lock className="h-3 w-3" />
                          {dict.common.suppressedBadge}
                        </span>
                      </td>
                    ) : (
                      <>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[var(--text)]">
                          {formatNumber(r.sessions)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[var(--text-2)]">
                          {formatNumber(r.pageviews)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-medium tabular-nums text-[var(--primary-text)]">
                          {formatPercent(r.conversionRate)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards (< 768px) */}
          <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)] md:hidden">
            {rows.map((r) => (
              <div key={r.key} className="space-y-1.5 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text)]">{r.label}</span>
                  {r.suppressed ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                      <Lock className="h-3 w-3" />
                      {dict.common.suppressedBadge}
                    </span>
                  ) : (
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--primary-text)]">
                      {formatPercent(r.conversionRate)}
                    </span>
                  )}
                </div>
                {!r.suppressed && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span>
                      {dict.overview.colSessions}: {formatNumber(r.sessions)}
                    </span>
                    <span>
                      {dict.overview.colPv}: {formatNumber(r.pageviews)}
                    </span>
                    <span>
                      {dict.overview.colConv}: {formatNumber(r.goalConversions)}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function OverviewPage({
  site,
  summary,
  loading,
  dict,
  onExportCsv,
  onOpenShare,
  onSendDigest,
}: {
  site: Site | null
  summary: SiteSummary | null
  loading: boolean
  dict: Dict
  onExportCsv: () => void
  onOpenShare: () => void
  onSendDigest: () => void
}) {
  if (!summary && loading) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
        ))}
      </div>
    )
  }

  if (!summary || !site) {
    return (
      <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
        {dict.common.empty}
      </div>
    )
  }

  const kpis = [
    {
      label: dict.overview.pageviews,
      value: formatNumber(summary.pageviews.current),
      delta: summary.pageviews.deltaPct,
      sub: summary.anonPageviews > 0 ? `${dict.overview.anonPvNote}: ${formatNumber(summary.anonPageviews)}` : null,
    },
    {
      label: dict.overview.sessions,
      value: formatNumber(summary.sessions.current),
      delta: summary.sessions.deltaPct,
      sub: `${dict.overview.bounceRate}: ${formatPercent(summary.bounceRate)}`,
    },
    {
      label: dict.overview.visitors,
      value: formatNumber(summary.visitors.current),
      delta: summary.visitors.deltaPct,
      sub: `${dict.overview.avgDuration}: ${formatDuration(summary.avgDurationSec)}`,
    },
    {
      label: dict.overview.conversions,
      value: formatNumber(summary.goalConversions.current),
      delta: summary.goalConversions.deltaPct,
      sub: `${dict.overview.consentCoverage}: ${formatPercent(summary.consentCoveragePct)}`,
    },
  ]

  return (
    <div className="space-y-4">
      {/* Live status + Quick actions row */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--block)] px-3 py-1 font-medium text-[var(--text)]">
            <span className="h-2 w-2 rounded-full bg-[var(--brand)]" />
            {dict.common.live30m}:{' '}
            <strong className="tabular-nums">{formatNumber(summary.liveActiveSessions)}</strong>
          </span>
          <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] text-[var(--text-2)]">
            {site.consentMode === 'consent_required'
              ? dict.common.consentRequired
              : dict.common.anonymousPv}
          </span>
          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
            {summary.dateFrom} ~ {summary.dateTo} ({summary.timezone})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] pa-row-hover"
          >
            <Download className="h-3.5 w-3.5 text-[var(--text-2)]" />
            {dict.common.exportCsv}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] pa-row-hover"
          >
            <Printer className="h-3.5 w-3.5 text-[var(--text-2)]" />
            {dict.common.printDaily}
          </button>
          <button
            type="button"
            onClick={onSendDigest}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] pa-row-hover"
          >
            <Send className="h-3.5 w-3.5 text-[var(--text-2)]" />
            {dict.common.weeklyDigest}
          </button>
          <button
            type="button"
            onClick={onOpenShare}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pa-hover-primary"
          >
            <Share2 className="h-3.5 w-3.5" />
            {dict.common.shareReport}
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="pa-card-hover rounded-2xl bg-[var(--block)] p-4 print-break-avoid"
          >
            <div className="text-xs font-medium text-[var(--text-2)]">{k.label}</div>
            <div className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums text-[var(--text)]">
              {k.value}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
              <DeltaTag pct={k.delta} label={dict.common.vsPrevPeriod} />
              {k.sub && (
                <span className="truncate text-[11px] text-[var(--text-3)]">{k.sub}</span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Trend chart */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 print-break-avoid">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text)]">{dict.overview.trendTitle}</h3>
          {summary.kAnonymityApplied && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
              <Lock className="h-3 w-3" />
              {dict.common.suppressedHint}
            </span>
          )}
        </div>
        <TrendChart data={summary.trend} dict={dict} />
      </div>

      {/* Dimensions 2x2 grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DimensionTableCard
          title={dict.overview.channelsTitle}
          colLabel={dict.overview.colChannel}
          rows={summary.channels}
          dict={dict}
        />
        <DimensionTableCard
          title={dict.overview.landingTitle}
          colLabel={dict.overview.colPage}
          rows={summary.landingPages}
          dict={dict}
        />
        <DimensionTableCard
          title={dict.overview.exitTitle}
          colLabel={dict.overview.colPage}
          rows={summary.exitPages}
          dict={dict}
        />
        <DimensionTableCard
          title={dict.overview.devicesTitle}
          colLabel={dict.overview.colDevice}
          rows={summary.devices}
          dict={dict}
        />
      </div>

      {/* Filter health & isolated historical summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 print-break-avoid">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
            {dict.overview.filterHealthTitle}
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {[
              { label: dict.overview.botFiltered, value: summary.filterTotals.totalBotFiltered },
              { label: dict.overview.internalFiltered, value: summary.filterTotals.totalInternalFiltered },
              { label: dict.overview.consentDropped, value: summary.filterTotals.totalConsentDropped },
              { label: dict.overview.dedupCount, value: summary.filterTotals.totalDedup },
              { label: dict.overview.lateRecomputed, value: summary.filterTotals.totalLateRecomputed },
              { label: dict.events.quotaUsage, value: `${summary.filterTotals.quotaUtilizationPct}%` },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">{item.label}</div>
                <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {typeof item.value === 'number' ? formatNumber(item.value) : item.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 print-break-avoid">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <Activity className="h-4 w-4 text-[var(--info-text)]" />
            {dict.overview.historicalTitle}
          </h3>
          <p className="mt-1.5 text-xs text-[var(--text-3)]">{dict.overview.historicalDesc}</p>
          {summary.historicalSummary.available ? (
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">Range</div>
                <div className="mt-1 text-xs font-semibold tabular-nums text-[var(--text)]">
                  {summary.historicalSummary.dateFrom} ~ {summary.historicalSummary.dateTo}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">Historical PV</div>
                <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {formatNumber(summary.historicalSummary.totalPageviews)}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">Historical Sessions</div>
                <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {formatNumber(summary.historicalSummary.totalSessions)}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
              {dict.common.empty}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
