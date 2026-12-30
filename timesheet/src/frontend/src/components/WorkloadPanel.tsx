import { useEffect, useState } from 'react'
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
} from 'lucide-react'
import {
  TimesheetStatusBadge,
  UserAvatarBadge,
  WorkloadStatusBadge,
} from '@/components/common'
import { api } from '@/lib/api'
import { addDaysYmd, getWeekStart, todayYmd } from '@/lib/dates'
import { downloadDooTaskFile, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { swrCache } from '@/lib/swr-cache'
import type { WorkloadReportResponse, WorkloadStatus } from '@/lib/types'

function barColor(status: WorkloadStatus): string {
  switch (status) {
    case 'overloaded':
      return 'bg-danger'
    case 'saturated':
      return 'bg-warning'
    case 'normal':
      return 'bg-brand'
    case 'low':
      return 'bg-text-3'
  }
}

export function WorkloadPanel({
  weekStart,
  onWeekChange,
}: {
  weekStart: string
  onWeekChange: (w: string) => void
}) {
  const { t } = useLocale()
  const [report, setReport] = useState<WorkloadReportResponse | null>(
    () => swrCache.workloads.get(weekStart) ?? null,
  )
  const [loading, setLoading] = useState(() => !swrCache.workloads.has(weekStart))
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    let cancelled = false
    const cached = swrCache.workloads.get(weekStart)
    if (cached) {
      setReport(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    api
      .getWorkloadReport(weekStart)
      .then((res) => {
        if (!cancelled) {
          swrCache.workloads.set(weekStart, res)
          setReport(res)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          void showToast('error', err instanceof Error ? err.message : '加载失败')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [weekStart])

  async function handleExport() {
    setExporting(true)
    try {
      const [{ buildTimesheetXlsxBase64 }, exportData] = await Promise.all([
        import('@/lib/export'),
        api.getExportData({
          type: 'workload',
          week: weekStart,
        }),
      ])
      const contentBase64 = await buildTimesheetXlsxBase64(exportData)
      const filename = `timesheet-workload-${exportData.fromDate}_${exportData.toDate}.xlsx`
      const signed = await api.createExportShortLink({
        filename,
        contentBase64,
      })
      await downloadDooTaskFile(signed.downloadUrl, signed.filename)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '导出失败')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="ts-card flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-[12px] bg-fill p-0.5 md:h-8">
            <button
              type="button"
              onClick={() => onWeekChange(addDaysYmd(weekStart, -7))}
              aria-label={t('prevWeek')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-2 ts-hover-fill md:h-7 md:w-7"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onWeekChange(getWeekStart(todayYmd()))}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap text-foreground ts-hover-fill md:h-7"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-primary-text" />
              <span>
                {report ? `${report.weekStart} ~ ${report.weekEnd}` : weekStart}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onWeekChange(addDaysYmd(weekStart, 7))}
              aria-label={t('nextWeek')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-2 ts-hover-fill md:h-7 md:w-7"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {report &&
          (report.holidayCount > 0 || report.makeupWorkdayCount > 0) ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning-text">
              {t('capacityLabel')} {report.capacity}h
              {report.holidayCount > 0
                ? ` · ${t('capacityHolidayNote', { n: report.holidayCount })}`
                : ''}
              {report.makeupWorkdayCount > 0
                ? ` · ${t('capacityMakeupNote', { n: report.makeupWorkdayCount })}`
                : ''}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="ts-btn-secondary h-9 whitespace-nowrap shrink-0 md:h-8"
        >
          {exporting ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{t('exportCsv')}</span>
        </button>
      </div>

      {report ? (
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('summaryMembers')}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
              {report.summary.memberCount}
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('summaryTotalHours')}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
              {report.summary.totalHours}h
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('summaryAvgUtil')}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-primary-text">
              {report.summary.avgUtilizationPct}%
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('summaryOverloaded')}</div>
            <div
              className={`mt-1 text-xl font-bold tabular-nums ${
                report.summary.overloadedCount > 0
                  ? 'text-danger-text'
                  : 'text-foreground'
              }`}
            >
              {report.summary.overloadedCount}
            </div>
          </div>
        </div>
      ) : null}

      {loading && !report ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="ts-card h-24 animate-pulse" />
          ))}
        </div>
      ) : null}

      {report && report.members.length === 0 ? (
        <div className="ts-card py-12 text-center text-sm text-text-3">
          {t('emptyWorkload')}
        </div>
      ) : null}

      <div className="space-y-2.5">
        {report?.members.map((m) => (
          <div key={m.userid} className="ts-card space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <UserAvatarBadge
                  userid={m.userid}
                  name={m.userName}
                  avatar={m.userAvatar}
                />
                <WorkloadStatusBadge status={m.workloadStatus} />
                <TimesheetStatusBadge status={m.status} />
              </div>
              <div className="text-sm font-semibold tabular-nums text-foreground">
                {m.totalHours}h
                <span className="mx-1 font-normal text-text-3">/</span>
                <span className="font-normal text-text-2">{m.capacity}h</span>
                <span className="ml-2 text-primary-text">
                  {m.utilizationPct}%
                </span>
              </div>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-fill">
              <div
                className={`h-full rounded-full transition-all ${barColor(m.workloadStatus)}`}
                style={{
                  width: `${Math.min(100, Math.max(0, m.utilizationPct))}%`,
                }}
              />
            </div>

            {m.projects.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {m.projects.map((p) => (
                  <span
                    key={`${p.projectId}-${p.projectName}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-fill px-2 py-0.5 text-xs text-text-2"
                  >
                    <span className="max-w-[160px] truncate">
                      {p.projectName}
                    </span>
                    <span className="font-medium tabular-nums text-foreground">
                      {p.hours}h
                    </span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}
