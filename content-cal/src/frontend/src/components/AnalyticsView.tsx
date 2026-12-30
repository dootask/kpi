import { useMemo } from 'react'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Eye,
  Flag,
  Heart,
  MessageCircle,
  Share2,
  TrendingUp,
} from 'lucide-react'
import { CampaignStatusPill } from '@/components/ContentBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { openHostUserCard, useResolvedUsers } from '@/lib/dootask'
import { useLocale, type DictKey } from '@/lib/i18n'
import type { AnalyticsData, AnalyticsRange } from '@/lib/types'
import { formatCompactNumber } from '@/lib/utils'

const RANGES: Array<AnalyticsRange> = ['30d', '90d', '180d', 'all']

interface AnalyticsViewProps {
  data: AnalyticsData | null
  loading: boolean
  range: AnalyticsRange
  onRangeChange: (next: AnalyticsRange) => void
  onExportCsv: () => void
  onManageCampaigns: () => void
}

export function AnalyticsView({
  data,
  loading,
  range,
  onRangeChange,
  onExportCsv,
  onManageCampaigns,
}: AnalyticsViewProps) {
  const { t } = useLocale()

  const memberIds = useMemo(
    () => (data?.members ?? []).map((m) => m.userid).filter((id) => id > 0),
    [data],
  )
  const userOf = useResolvedUsers(memberIds)

  if (!data && loading) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
          />
        ))}
      </div>
    )
  }

  if (!data) return null

  const maxMonthly = Math.max(
    1,
    ...data.monthly.map((m) => Math.max(m.planned, m.published)),
  )
  const maxChannelTotal = Math.max(1, ...data.channels.map((c) => c.total))

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Range Segmented Switch + Campaign Manager + CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {RANGES.map((r) => {
            const active = range === r
            return (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                {t(`range_${r}` as DictKey)}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onManageCampaigns}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors cc-row-hover"
          >
            <Flag className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t('campaignsBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('exportCsv')}</span>
          </button>
        </div>
      </div>

      {/* Top 4 KPI Cards (keep white background in light mode on hover via .cc-card-hover) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="cc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>{t('kpiMonthPlanned')}</span>
            <BarChart3 className="h-4 w-4 text-[var(--info-text)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
              {data.kpis.thisMonthTotal}
            </span>
            <span className="text-xs tabular-nums text-[var(--primary-text)]">
              {data.kpis.thisMonthPublished} {t('status_published')}
            </span>
          </div>
        </div>

        <div className="cc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>{t('kpiPublished')}</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
              {data.rangeTotals.published}
            </span>
            <span className="text-xs tabular-nums text-[var(--text-3)]">
              / {data.rangeTotals.total}
            </span>
          </div>
        </div>

        <div className="cc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>{t('kpiOnTimeRate')}</span>
            <TrendingUp className="h-4 w-4 text-[var(--cyan-text)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-[var(--primary-text)]">
              {data.kpis.onTimeRate.toFixed(1)}%
            </span>
            <span className="text-xs tabular-nums text-[var(--text-3)]">
              {formatCompactNumber(data.rangeTotals.views)} {t('viewsLabel')}
            </span>
          </div>
        </div>

        <div className="cc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>{t('kpiOverdue')}</span>
            <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${
                data.kpis.overdue > 0
                  ? 'text-[var(--danger-text)]'
                  : 'text-[var(--text)]'
              }`}
            >
              {data.kpis.overdue}
            </span>
            <span className="text-xs tabular-nums text-[var(--text-3)]">
              {t('kpiOverdueRate', { rate: data.overdueRate.toFixed(1) })}
            </span>
          </div>
        </div>
      </div>

      {/* NEW: Marketing Campaigns Cross-Month Retrospective Section */}
      <div className="rounded-2xl bg-[var(--block)] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('campaignRetroTitle')}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--text-3)]">
              <span>{t('rangeEngagementSummary')}:</span>
              <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                <Eye className="h-3.5 w-3.5" />
                <strong>{formatCompactNumber(data.rangeTotals.views)}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                <Heart className="h-3.5 w-3.5" />
                <strong>{formatCompactNumber(data.rangeTotals.likes)}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                <MessageCircle className="h-3.5 w-3.5" />
                <strong>{formatCompactNumber(data.rangeTotals.comments)}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                <Share2 className="h-3.5 w-3.5" />
                <strong>{formatCompactNumber(data.rangeTotals.shares)}</strong>
              </span>
            </div>
          </div>
        </div>

        {data.campaigns.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-3)]">
            {t('campaignRetroEmpty')}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {data.campaigns.map((cmp) => {
              const countPct = Math.min(100, Math.round(cmp.countProgress))
              const viewsPct = Math.min(100, Math.round(cmp.viewsProgress))
              return (
                <div
                  key={cmp.campaignId}
                  className="flex flex-col justify-between gap-3 rounded-xl bg-[var(--block-2)] p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cmp.color }}
                        />
                        <h4 className="truncate text-sm font-semibold text-[var(--text)]">
                          {cmp.name}
                        </h4>
                      </div>
                      <CampaignStatusPill status={cmp.status} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                      <span>
                        {cmp.startDate || '—'} ~ {cmp.endDate || '—'}
                      </span>
                      {cmp.ownerName && <span>{cmp.ownerName}</span>}
                    </div>
                  </div>

                  {/* Progress Bars: Count & Views Achievement */}
                  <div className="space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-[var(--text-2)]">
                          {t('campaignCountProgress')}
                        </span>
                        <span className="font-medium text-[var(--text)]">
                          {cmp.publishedCount}/{cmp.targetCount}{' '}
                          <span className="text-[var(--primary-text)]">
                            ({cmp.countProgress.toFixed(0)}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(cmp.publishedCount > 0 ? 6 : 0, countPct)}%`,
                            backgroundColor: cmp.color,
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-[var(--text-2)]">
                          {t('campaignViewsProgress')}
                        </span>
                        <span className="font-medium text-[var(--text)]">
                          {formatCompactNumber(cmp.views)}/
                          {formatCompactNumber(cmp.targetViews)}{' '}
                          <span className="text-[var(--primary-text)]">
                            ({cmp.viewsProgress.toFixed(0)}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className="h-full rounded-full bg-[var(--brand)] transition-all"
                          style={{
                            width: `${Math.max(cmp.views > 0 ? 6 : 0, viewsPct)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Interaction Totals */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--separator)] pt-2.5 text-[11px] tabular-nums text-[var(--text-2)]">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3 w-3 text-[var(--text-3)]" />
                      {formatCompactNumber(cmp.views)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3 w-3 text-[var(--text-3)]" />
                      {formatCompactNumber(cmp.likes)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="h-3 w-3 text-[var(--text-3)]" />
                      {formatCompactNumber(cmp.comments)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Share2 className="h-3 w-3 text-[var(--text-3)]" />
                      {formatCompactNumber(cmp.shares)}
                    </span>
                  </div>

                  {/* Channel Contribution Breakdown Bar */}
                  {cmp.channelBreakdown.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        {cmp.channelBreakdown.map((cb) => (
                          <div
                            key={cb.channelId}
                            title={`${cb.name}: ${cb.sharePct.toFixed(0)}%`}
                            style={{
                              width: `${Math.max(4, cb.sharePct)}%`,
                              backgroundColor: cb.color,
                            }}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[10px] tabular-nums text-[var(--text-3)]">
                        {cmp.channelBreakdown.slice(0, 4).map((cb) => (
                          <span
                            key={cb.channelId}
                            className="inline-flex items-center gap-1"
                          >
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: cb.color }}
                            />
                            <span>
                              {cb.name} {cb.sharePct.toFixed(0)}%
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Monthly Output Trend */}
      <div className="rounded-2xl bg-[var(--block)] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('monthlyTrendTitle')}
            </h3>
            <div className="mt-1.5 flex items-center gap-4 text-xs text-[var(--text-3)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-[var(--info)]/35" />
                <span>{t('legendPlanned')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-[var(--brand)]" />
                <span>{t('legendPublished')}</span>
              </span>
            </div>
          </div>
        </div>

        <div
          className="grid items-end gap-3 pt-4"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, data.monthly.length)}, minmax(0, 1fr))`,
          }}
        >
          {data.monthly.map((m) => {
            const plannedH = Math.max(
              6,
              Math.round((m.planned / maxMonthly) * 132),
            )
            const pubH = Math.max(
              m.published > 0 ? 6 : 2,
              Math.round((m.published / maxMonthly) * 132),
            )
            return (
              <div key={m.month} className="flex flex-col items-center gap-2">
                <div className="flex h-[144px] w-full max-w-[68px] items-end justify-center gap-1.5">
                  <div className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {m.planned}
                    </span>
                    <div
                      className="w-full rounded-t-md bg-[var(--info)]/30 transition-all"
                      style={{ height: `${plannedH}px` }}
                    />
                  </div>
                  <div className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] font-medium tabular-nums text-[var(--primary-text)]">
                      {m.published}
                    </span>
                    <div
                      className="w-full rounded-t-md bg-[var(--brand)] transition-all"
                      style={{ height: `${pubH}px` }}
                    />
                  </div>
                </div>
                <span className="text-[11px] tabular-nums text-[var(--text-2)]">
                  {m.month.slice(2)}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Bottom 2-column grid: Channel Output & Member Leaderboard */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Channel Breakdown */}
        <div className="rounded-2xl bg-[var(--block)] p-5">
          <h3 className="mb-4 text-sm font-semibold text-[var(--text)]">
            {t('channelStatsTitle')}
          </h3>
          <div className="space-y-3.5">
            {data.channels.map((ch) => {
              const pct = Math.round((ch.total / maxChannelTotal) * 100)
              return (
                <div key={ch.channelId} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: ch.color }}
                      />
                      <span className="truncate font-medium text-[var(--text)]">
                        {ch.name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 tabular-nums text-[var(--text-2)]">
                      <span>
                        {ch.published}/{ch.total}
                      </span>
                      <span className="text-[var(--primary-text)]">
                        {ch.published > 0 ? `${ch.onTimeRate.toFixed(0)}%` : '—'}
                      </span>
                      {ch.views > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[var(--text-3)]">
                          <Eye className="h-3 w-3" />
                          {formatCompactNumber(ch.views)}
                          {ch.viewsShare > 0 && (
                            <span className="ml-0.5 text-[10px]">
                              ({ch.viewsShare.toFixed(0)}%)
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(ch.total > 0 ? 6 : 0, pct)}%`,
                        backgroundColor: ch.color,
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Member Output Leaderboard */}
        <div className="rounded-2xl bg-[var(--block)] p-5">
          <h3 className="mb-4 text-sm font-semibold text-[var(--text)]">
            {t('memberStatsTitle')}
          </h3>
          {data.members.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-3)]">—</p>
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2 pl-2 pr-3 font-medium whitespace-nowrap">
                      #
                    </th>
                    <th className="px-2 py-2 font-medium whitespace-nowrap">
                      {t('fieldWriter')}
                    </th>
                    <th className="px-2 py-2 text-right font-medium whitespace-nowrap">
                      {t('colOutput')}
                    </th>
                    <th className="px-2 py-2 text-right font-medium whitespace-nowrap">
                      {t('colOnTimeRate')}
                    </th>
                    <th className="py-2 pl-2 pr-2 text-right font-medium whitespace-nowrap">
                      {t('colViews')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {data.members.map((m, idx) => {
                    const resolved = m.userid > 0 ? userOf(m.userid) : null
                    const displayName =
                      resolved && !resolved.nickname.startsWith('#')
                        ? resolved.nickname
                        : m.name
                    const displayAvatar = resolved?.avatar || m.avatar
                    return (
                      <tr key={`${m.userid}-${m.name}`} className="cc-row-hover">
                        <td className="py-2.5 pl-2 pr-3 font-semibold tabular-nums text-[var(--text-3)]">
                          {idx + 1}
                        </td>
                        <td className="px-2 py-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (m.userid > 0) void openHostUserCard(m.userid)
                            }}
                            className="inline-flex items-center gap-2 font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
                          >
                            <UserAvatar
                              userid={m.userid}
                              name={displayName}
                              avatar={displayAvatar}
                              size="picker"
                            />
                            <span className="max-w-[120px] truncate">
                              {displayName}
                            </span>
                          </button>
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-[var(--text)]">
                          <span className="font-semibold text-[var(--primary-text)]">
                            {m.published}
                          </span>
                          <span className="text-[var(--text-3)]">
                            {' '}
                            / {m.total}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-[var(--text-2)]">
                          {m.published > 0
                            ? `${m.onTimeRate.toFixed(0)}%`
                            : '—'}
                        </td>
                        <td className="py-2.5 pl-2 pr-2 text-right tabular-nums text-[var(--text-2)]">
                          {formatCompactNumber(m.views)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
