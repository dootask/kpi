import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  Bug,
  Calendar,
  ClipboardCheck,
  Download,
  Play,
  Search,
  Send,
  Trash2,
} from 'lucide-react'
import {
  FiveColorProgressBar,
  UserChip,
  VerdictBadge,
} from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createExportShortLinkApi,
  deletePlanApi,
  fetchPlanDetail,
  fetchPlans,
} from '#/lib/api'
import { todayIsoDate } from '#/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type {
  AuthUser,
  DooTaskProjectLite,
  PlanStatus,
  TestPlan,
} from '#/lib/types'

const NotifyReportModal = lazy(() =>
  import('#/components/NotifyReportModal').then((m) => ({
    default: m.NotifyReportModal,
  })),
)
const PlanFormModal = lazy(() =>
  import('#/components/PlanFormModal').then((m) => ({
    default: m.PlanFormModal,
  })),
)
const PlanWorkbench = lazy(() =>
  import('#/components/PlanWorkbench').then((m) => ({
    default: m.PlanWorkbench,
  })),
)

interface PlansViewProps {
  projectId: number | 'all'
  projects: Array<DooTaskProjectLite>
  defaultProjectId: number
  currentUser: AuthUser | null
  createTrigger: number
  activePlanId: string | null
  activeItemId: string | null
  onOpenPlan: (planId: string | null, itemId?: string | null) => void
  onDataChanged: () => void
}

const plansCache = new Map<string, Array<TestPlan>>()

export function PlansView({
  projectId,
  projects,
  defaultProjectId,
  currentUser,
  createTrigger,
  activePlanId,
  activeItemId,
  onOpenPlan,
  onDataChanged,
}: PlansViewProps) {
  const { t } = useLocale()
  const cacheKey = String(projectId)
  const initialCached = plansCache.get(cacheKey)
  const [plans, setPlans] = useState<Array<TestPlan>>(
    () => initialCached ?? [],
  )
  const [loading, setLoading] = useState(() => !initialCached)
  const [hasLoaded, setHasLoaded] = useState(() => Boolean(initialCached))
  const [statusFilter, setStatusFilter] = useState<PlanStatus | 'all'>('all')
  const [keyword, setKeyword] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [createMounted, setCreateMounted] = useState(false)
  const [notifyPlan, setNotifyPlan] = useState<TestPlan | null>(null)
  const [notifyMounted, setNotifyMounted] = useState(false)
  const [exportingId, setExportingId] = useState<string | null>(null)

  useEffect(() => {
    if (createOpen) setCreateMounted(true)
  }, [createOpen])

  useEffect(() => {
    if (notifyPlan) setNotifyMounted(true)
  }, [notifyPlan])

  useEffect(() => {
    const cached = plansCache.get(String(projectId))
    if (cached) {
      setPlans(cached)
      setHasLoaded(true)
    } else {
      setHasLoaded(false)
    }
  }, [projectId])

  useEffect(() => {
    if (createTrigger <= 0) return
    setCreateOpen(true)
  }, [createTrigger])

  const loadPlans = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchPlans({
        projectId,
        status: statusFilter,
        keyword,
      })
      const next = res.items ?? []
      setPlans(next)
      setHasLoaded(true)
      if (statusFilter === 'all' && !keyword.trim()) {
        plansCache.set(String(projectId), next)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [projectId, statusFilter, keyword])

  useEffect(() => {
    if (activePlanId) return
    void loadPlans()
  }, [loadPlans, activePlanId])

  async function handleDeletePlan(plan: TestPlan) {
    const ok = await confirmAction({
      title: '删除测试计划',
      content: `确定永久删除测试计划「${plan.title}（${plan.version}）」及其全部执行记录吗？用例库不会受影响。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deletePlanApi(plan.id)
      await showToast('success', '测试计划已删除')
      await loadPlans()
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExportPlan(plan: TestPlan) {
    setExportingId(plan.id)
    try {
      const detail = plan.items ? { plan } : await fetchPlanDetail(plan.id)
      const fullPlan = detail.plan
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
      await showToast('success', `已导出「${plan.title}」发版报告 (.xlsx)`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExportingId(null)
    }
  }

  if (activePlanId) {
    return (
      <Suspense
        fallback={
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-96 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        }
      >
        <PlanWorkbench
          planId={activePlanId}
          initialItemId={activeItemId}
          onBack={() => {
            onOpenPlan(null, null)
            void loadPlans()
          }}
          onChanged={onDataChanged}
        />
      </Suspense>
    )
  }

  const statusOptions = [
    { value: 'all', label: t('planStatus_all') },
    { value: 'active', label: t('planStatus_active') },
    { value: 'completed', label: t('planStatus_completed') },
    { value: 'archived', label: t('planStatus_archived') },
  ]

  return (
    <div className="space-y-3.5">
      {/* 筛选工具栏 */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-xs md:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('searchPlanPlaceholder')}
            className="th-input with-icon !h-9 !rounded-full !bg-[var(--block)] md:!h-8"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as PlanStatus | 'all')}
            options={statusOptions}
          />
        </div>
      </div>

      {loading && !hasLoaded ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <ClipboardCheck className="h-10 w-10 text-[var(--text-4)]" />
          <div className="mt-3 text-sm font-semibold text-[var(--text)]">
            {t('emptyPlans')}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)]">
            {t('emptyPlansHint')}
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="mt-4 inline-flex h-10 items-center whitespace-nowrap rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition th-hover-primary md:h-8 md:text-[13px]"
          >
            {t('newPlan')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {plans.map((plan) => {
            const s = plan.stats
            return (
              <div
                key={plan.id}
                onClick={() => onOpenPlan(plan.id, null)}
                className="group flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition th-card-hover"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--primary-text)]">
                          {plan.version}
                        </span>
                        <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                          {t(`planStatus_${plan.status}`)}
                        </span>
                        <VerdictBadge verdict={s.verdict} />
                      </div>
                      <h3 className="mt-2 truncate text-[15px] font-semibold text-[var(--text)]">
                        {plan.title}
                      </h3>
                      <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                        {plan.projectName}
                      </div>
                    </div>
                  </div>

                  {/* 五色进度条与统计 */}
                  <div className="mt-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-2)] tabular-nums">
                        执行 {s.executed}/{s.total}（{s.executionRate}%）
                      </span>
                      <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                        通过率 {s.passRate}%
                      </span>
                    </div>
                    <FiveColorProgressBar stats={s} height="h-2" />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums">
                      <span className="text-[var(--primary-text)]">
                        通过 {s.passed}
                      </span>
                      <span className="text-[var(--danger-text)]">
                        失败 {s.failed}
                      </span>
                      <span className="text-[var(--warning-text)]">
                        阻塞 {s.blocked}
                      </span>
                      <span className="text-[var(--text-3)]">
                        未测 {s.untested}
                      </span>
                      {s.linkedBugCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 font-medium text-[var(--danger-text)]">
                          <Bug className="h-3 w-3" />
                          <span>
                            {s.linkedBugCount} Bug（{s.unresolvedBugCount} 未关）
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 底部元信息与操作按钮 */}
                <div
                  className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-3 text-[11px] text-[var(--text-3)]">
                    <UserChip
                      userid={plan.ownerId}
                      name={plan.ownerName}
                      avatar={plan.ownerAvatar}
                    />
                    {plan.dueDate && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar className="h-3 w-3" />
                        <span>{plan.dueDate}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNotifyPlan(plan)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill hover:text-[var(--primary-text)]"
                      title={t('pushReport')}
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={exportingId === plan.id}
                      onClick={() => void handleExportPlan(plan)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill hover:text-[var(--primary-text)]"
                      title={t('exportXlsxReport')}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePlan(plan)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      title={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPlan(plan.id, null)}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>{t('enterWorkbench')}</span>
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {createMounted && (
        <Suspense fallback={null}>
          <PlanFormModal
            open={createOpen}
            projects={projects}
            defaultProjectId={defaultProjectId}
            currentUser={currentUser}
            onClose={() => setCreateOpen(false)}
            onCreated={(plan) => {
              onDataChanged()
              onOpenPlan(plan.id, null)
            }}
          />
        </Suspense>
      )}

      {notifyMounted && (
        <Suspense fallback={null}>
          <NotifyReportModal
            open={Boolean(notifyPlan)}
            plan={notifyPlan}
            onClose={() => setNotifyPlan(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
