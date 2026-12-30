import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Bug,
  CheckCircle2,
  Download,
  ExternalLink,
  FileBarChart2,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import {
  ExecutionStatusBadge,
  FiveColorProgressBar,
  PriorityBadge,
  VerdictBadge,
} from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createExportShortLinkApi,
  fetchPlanDetail,
  fetchQualityReportsSummary,
} from '#/lib/api'
import { todayIsoDate } from '#/lib/domain'
import {
  downloadDooTaskFile,
  openDooTaskTask,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { QualityReportSummary } from '#/lib/types'

const NotifyReportModal = lazy(() =>
  import('#/components/NotifyReportModal').then((m) => ({
    default: m.NotifyReportModal,
  })),
)

interface ReportsViewProps {
  projectId: number | 'all'
  exportTrigger: number
  onJumpToItem: (planId: string, itemId: string) => void
}

const reportSummaryCache = new Map<string, QualityReportSummary>()

export function ReportsView({
  projectId,
  exportTrigger,
  onJumpToItem,
}: ReportsViewProps) {
  const { t } = useLocale()
  const initialCached = reportSummaryCache.get(String(projectId)) ?? null
  const [summary, setSummary] = useState<QualityReportSummary | null>(
    () => initialCached,
  )
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    () => initialCached?.selectedPlan?.id ?? '',
  )
  const [loading, setLoading] = useState(() => !initialCached)
  const [exporting, setExporting] = useState(false)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifyMounted, setNotifyMounted] = useState(false)

  useEffect(() => {
    if (notifyOpen) setNotifyMounted(true)
  }, [notifyOpen])

  const loadSummary = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchQualityReportsSummary({
        projectId,
        planId: selectedPlanId || null,
      })
      setSummary(res)
      reportSummaryCache.set(String(projectId), res)
      if (!selectedPlanId && res.selectedPlan) {
        setSelectedPlanId(res.selectedPlan.id)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [projectId, selectedPlanId])

  useEffect(() => {
    const cached = reportSummaryCache.get(String(projectId)) ?? null
    if (cached) {
      setSummary(cached)
      setSelectedPlanId(cached.selectedPlan?.id ?? '')
    } else {
      setSummary(null)
      setSelectedPlanId('')
    }
  }, [projectId])

  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  const handleExportXlsx = useCallback(async () => {
    const targetPlan = summary?.selectedPlan
    if (!targetPlan) {
      await showToast('warning', '暂无可导出的测试计划报告')
      return
    }
    setExporting(true)
    try {
      const fullPlan = targetPlan.items
        ? targetPlan
        : (await fetchPlanDetail(targetPlan.id)).plan
      const { buildQualityReportXlsxBase64 } = await import('#/lib/excel')
      const contentBase64 = await buildQualityReportXlsxBase64(
        fullPlan,
        fullPlan.items ?? [],
      )
      const safeVer = fullPlan.version.replace(/[^a-zA-Z0-9._-]/g, '_')
      const filename = `qa-report-${safeVer}-${todayIsoDate()}.xlsx`
      const res = await createExportShortLinkApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(res.url, res.filename)
      await showToast(
        'success',
        `已导出双工作表发版报告：${res.filename}`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }, [summary?.selectedPlan])

  useEffect(() => {
    if (exportTrigger <= 0) return
    void handleExportXlsx()
  }, [exportTrigger])

  if (loading && !summary) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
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

  if (!summary || summary.plans.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
        <FileBarChart2 className="h-10 w-10 text-[var(--text-4)]" />
        <div className="mt-3 text-sm font-semibold text-[var(--text)]">
          暂无可汇总的质检报告
        </div>
        <div className="mt-1 text-xs text-[var(--text-3)]">
          先在「测试计划」中创建发版计划并执行用例，报告将自动生成
        </div>
      </div>
    )
  }

  const { overview, plans, selectedPlan, moduleHealth, blockers } = summary
  const planOptions = plans.map((p) => ({
    value: p.id,
    label: `${p.version} · ${p.title}`,
  }))

  const activePlan = selectedPlan ?? plans[0]
  const ps = activePlan.stats

  const verdictBannerCls =
    ps.verdict === 'pass'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : ps.verdict === 'block'
        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'

  return (
    <div className="space-y-4">
      {/* 顶部全局 KPI 指标卡片 */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>综合通过率</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--brand)]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {overview.overallPassRate}%
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
            覆盖 {overview.totalPlans} 个计划 / {overview.totalExecutions} 条执行
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>关联缺陷数</span>
            <Bug className="h-4 w-4 text-[var(--danger)]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {overview.totalLinkedBugs}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--danger-text)]">
            未关闭 {overview.unresolvedBugs} 个缺陷任务
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>当前计划门禁</span>
            {ps.verdict === 'pass' ? (
              <ShieldCheck className="h-4 w-4 text-[var(--brand)]" />
            ) : ps.verdict === 'block' ? (
              <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
            )}
          </div>
          <div className="mt-2">
            <VerdictBadge verdict={ps.verdict} size="md" />
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
            P0 失败 {ps.p0FailedCount} / P0 阻塞 {ps.p0BlockedCount}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
            <span>禁止发版计划</span>
            <ShieldAlert className="h-4 w-4 text-[var(--warning)]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
            {overview.blockedPlansCount}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
            进行中计划 {overview.activePlans} 个
          </div>
        </div>
      </div>

      {/* 选定测试计划质检结论与一键推送/导出面板 */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="shrink-0 text-xs font-medium text-[var(--text-3)]">
              报告对象
            </span>
            <div className="w-full sm:w-72">
              <AppSelect
                variant="pill"
                value={activePlan.id}
                onValueChange={setSelectedPlanId}
                options={planOptions}
                active
                className="w-full"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifyOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition th-hover-primary md:h-8"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{t('pushReport')}</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportXlsx()}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] disabled:opacity-50 md:h-8"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>{exporting ? '生成中...' : t('exportXlsxReport')}</span>
            </button>
          </div>
        </div>

        {/* 结论条 */}
        <div
          className={`mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium ${verdictBannerCls}`}
        >
          <div className="flex items-center gap-2">
            <VerdictBadge verdict={ps.verdict} />
            <span>{ps.verdictReason}</span>
          </div>
          <span className="tabular-nums opacity-90">
            执行 {ps.executed}/{ps.total}（{ps.executionRate}%） · 通过率{' '}
            {ps.passRate}%
          </span>
        </div>

        <div className="mt-3">
          <FiveColorProgressBar stats={ps} height="h-2.5" />
        </div>
      </div>

      {/* 下方双栏：模块健康度分布 + 阻塞与失败清单 */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
        {/* 模块健康度分布 */}
        <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-5">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('moduleHealthTitle')}
          </h3>
          <div className="mt-3 space-y-3">
            {moduleHealth.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-3)]">
                暂无模块数据
              </div>
            ) : (
              moduleHealth.map((mh) => (
                <div
                  key={mh.modulePath}
                  className="rounded-xl bg-[var(--block-2)] p-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-[var(--text)]">
                      {mh.modulePath}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--primary-text)]">
                      {mh.passRate}%
                    </span>
                  </div>
                  <div className="mt-2">
                    <FiveColorProgressBar stats={mh} height="h-2" />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span>
                      共 {mh.total} 条（通过 {mh.passed} / 失败 {mh.failed} / 阻塞{' '}
                      {mh.blocked}）
                    </span>
                    {mh.bugCount > 0 && (
                      <span className="font-medium text-[var(--danger-text)]">
                        {mh.bugCount} Bug
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* 阻塞与失败项清单 */}
        <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('blockersTitle')}
            </h3>
            <span className="inline-flex h-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold tabular-nums text-[var(--danger-text)]">
              {blockers.length} 项
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {blockers.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl bg-[var(--primary-soft)]/50 px-4 py-10 text-center text-xs text-[var(--primary-text)]">
                <ShieldCheck className="h-7 w-7" />
                <span className="mt-2 font-medium">{t('noBlockers')}</span>
              </div>
            ) : (
              blockers.map((b) => (
                <div
                  key={b.itemId}
                  className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-[var(--text-2)]">
                          {b.caseCode}
                        </span>
                        <PriorityBadge priority={b.priority} />
                        <ExecutionStatusBadge status={b.status} />
                        <span className="text-[11px] text-[var(--text-3)]">
                          {b.modulePath}
                        </span>
                      </div>
                      <div className="mt-1 font-semibold text-[var(--text)]">
                        {b.title}
                      </div>
                      {b.actualResult && (
                        <div className="mt-1 line-clamp-2 text-[11px] text-[var(--text-2)]">
                          实际结果：{b.actualResult}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onJumpToItem(b.planId, b.itemId)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] transition th-hover-block"
                    >
                      <span>去复测</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>

                  {b.linkedBugs.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[var(--separator)] pt-2">
                      {b.linkedBugs.map((bug) => (
                        <button
                          key={bug.taskId}
                          type="button"
                          onClick={() => void openDooTaskTask(bug.taskId)}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 py-1 text-[11px] transition th-hover-block"
                        >
                          <Bug className="h-3 w-3 shrink-0 text-[var(--danger-text)]" />
                          <span className="font-mono font-semibold text-[var(--danger-text)]">
                            #{bug.taskId}
                          </span>
                          <span className="truncate text-[var(--text)]">
                            {bug.title}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold ${
                              bug.completed
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            }`}
                          >
                            {bug.completed ? '已完成' : '处理中'}
                          </span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[var(--text-3)]" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {notifyMounted && (
        <Suspense fallback={null}>
          <NotifyReportModal
            open={notifyOpen}
            plan={activePlan}
            onClose={() => setNotifyOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
