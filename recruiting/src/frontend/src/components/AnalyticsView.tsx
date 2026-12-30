import {
  Award,
  Briefcase,
  CalendarClock,
  FileSpreadsheet,
  TrendingUp,
  Users,
} from 'lucide-react'
import { JobStatusBadge } from '@/components/RecruitingBadges'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type { AnalyticsResponse } from '@/lib/types'

interface AnalyticsViewProps {
  analytics: AnalyticsResponse | null
  loading: boolean
  exporting: boolean
  onExportExcel: () => void
}

export function AnalyticsView({
  analytics,
  loading,
  exporting,
  onExportExcel,
}: AnalyticsViewProps) {
  const { t } = useLocale()

  if (loading && !analytics) {
    return (
      <div className="rc-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }

  if (!analytics) return null

  const { kpi, funnel, rejectedCount, jobProgress, sourceDistribution } =
    analytics

  const maxReached = Math.max(1, ...funnel.map((f) => f.reachedCount))

  return (
    <div className="rc-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      {/* 顶部 4 张 KPI 卡片 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiOpenJobs')}</span>
            <Briefcase className="h-4 w-4 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--text)]">
            {kpi.openJobs}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            在招总 HC {kpi.totalHeadcount} 人 · 已入职 {kpi.hiredCount} 人
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiActiveCandidates')}</span>
            <Users className="h-4 w-4 text-[var(--info-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--text)]">
            {kpi.activeCandidates}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            待初筛新投递 {kpi.newCandidates} 人 · 累计 {kpi.totalCandidates} 人
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiInterviewsWeek')}</span>
            <CalendarClock className="h-4 w-4 text-[var(--warning-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--text)]">
            {kpi.interviewsThisWeek}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            本周已排期且待完成面试场次
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>{t('kpiOfferRate')}</span>
            <Award className="h-4 w-4 text-[var(--primary-text)]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
            {kpi.offerConversionRate}%
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            Offer + 入职 {kpi.offerCount + kpi.hiredCount} / 总候选人{' '}
            {kpi.totalCandidates}
          </div>
        </div>
      </div>

      {/* 阶段转化漏斗 + 渠道分布 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3.5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-[var(--primary-text)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t('funnelTitle')}
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-3)]">
              已淘汰归档 {rejectedCount} 人
            </span>
          </div>

          <div className="space-y-3">
            {funnel.map((step, idx) => {
              const widthPct = Math.max(
                6,
                Math.round((step.reachedCount / maxReached) * 100),
              )
              const opacity = 1 - idx * 0.1
              return (
                <div key={step.stage} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {t(`stage_${step.stage}` as MessageKey)}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        当前停留 {step.count} 人
                      </span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-semibold text-[var(--text)]">
                        累计到达 {step.reachedCount}
                      </span>
                      <span className="w-12 text-right font-medium text-[var(--primary-text)]">
                        {step.conversionRate}%
                      </span>
                    </div>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full bg-[var(--brand)] transition-all"
                      style={{ width: `${widthPct}%`, opacity }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* 投递来源分布 */}
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('sourceDistTitle')}
          </h2>

          <div className="space-y-3">
            {sourceDistribution.map((item) => (
              <div key={item.source} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text)]">
                    {t(`source_${item.source}` as MessageKey)}
                  </span>
                  <span className="tabular-nums text-[var(--text-2)]">
                    {item.count} 人（{item.percentage}%）
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--info)] transition-all"
                    style={{
                      width: `${item.count > 0 ? Math.max(6, item.percentage) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--separator)]">
            <button
              type="button"
              disabled={exporting}
              onClick={onExportExcel}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--primary-soft)] text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] disabled:opacity-60"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>
                {exporting
                  ? '正在生成双工作表 .xlsx...'
                  : '导出双工作表 Excel 报表 (.xlsx)'}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* 按职位招聘进度条（已入职 / HC） */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('jobProgressTitle')}
          </h2>
          <span className="text-[11px] text-[var(--text-3)]">
            共 {jobProgress.length} 个职位
          </span>
        </div>

        {jobProgress.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--text-3)]">
            暂无职位数据
          </p>
        ) : (
          <div className="space-y-3">
            {jobProgress.map((row) => (
              <div
                key={row.jobId}
                className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-xs font-semibold text-[var(--text)]">
                      {row.title}
                    </span>
                    {row.departmentName && (
                      <span className="text-[11px] text-[var(--text-3)]">
                        {row.departmentName}
                      </span>
                    )}
                    <JobStatusBadge status={row.status} />
                  </div>
                  <div className="text-xs font-semibold tabular-nums text-[var(--text)]">
                    已入职 {row.hiredCount} / HC {row.headcount}（
                    {row.hcCompletionRate}%）
                  </div>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--brand)] transition-all"
                    style={{ width: `${row.hcCompletionRate}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                  <span>总投递 {row.totalCandidates}</span>
                  <span>新投递 {row.newCount}</span>
                  <span>初筛 {row.screeningCount}</span>
                  <span>一面 {row.interview1Count}</span>
                  <span>复试 {row.interview2Count}</span>
                  <span className="text-[var(--primary-text)] font-medium">
                    Offer {row.offerCount}
                  </span>
                  <span>Offer 转化率 {row.offerConversionRate}%</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
