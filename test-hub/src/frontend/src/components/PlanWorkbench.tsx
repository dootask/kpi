import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertOctagon,
  ArrowLeft,
  Bug,
  CheckCircle2,
  Download,
  ExternalLink,
  Link2,
  MinusCircle,
  RefreshCw,
  Search,
  Send,
  Unlink,
  XCircle,
} from 'lucide-react'
import {
  CaseTypeBadge,
  ExecutionStatusBadge,
  ExecutionStatusDot,
  FiveColorProgressBar,
  PriorityBadge,
  VerdictBadge,
} from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createExportShortLinkApi,
  fetchDooTaskTasks,
  fetchPlanDetail,
  syncPlanBugsApi,
  updatePlanApi,
  updatePlanItemApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { buildBugTaskPrefill, todayIsoDate } from '#/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  openDooTaskAddTask,
  openDooTaskTask,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type {
  DooTaskTaskLite,
  ExecutionStatus,
  LinkedBug,
  StepResult,
  TestPlan,
  TestPlanItem,
} from '#/lib/types'

const NotifyReportModal = lazy(() =>
  import('#/components/NotifyReportModal').then((m) => ({
    default: m.NotifyReportModal,
  })),
)

interface PlanWorkbenchProps {
  planId: string
  initialItemId?: string | null
  onBack: () => void
  onChanged: () => void
}

const planDetailCache = new Map<string, TestPlan>()

export function PlanWorkbench({
  planId,
  initialItemId,
  onBack,
  onChanged,
}: PlanWorkbenchProps) {
  const { t } = useLocale()
  // 子页面返回拦截：escape=false 使桌面 Esc 仅关闭弹层不退出工作台，移动端返回键退出
  useBackLayer(true, onBack, { escape: false })

  const cachedPlan = planDetailCache.get(planId) ?? null
  const [plan, setPlan] = useState<TestPlan | null>(() => cachedPlan)
  const [loading, setLoading] = useState(() => !cachedPlan)
  const [statusFilter, setStatusFilter] = useState<ExecutionStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [activeItemId, setActiveItemId] = useState<string | null>(
    initialItemId ?? null,
  )
  const [mobileShowDetail, setMobileShowDetail] = useState(
    Boolean(initialItemId),
  )

  // 执行表单态
  const [actualResult, setActualResult] = useState('')
  const [stepResults, setStepResults] = useState<Array<StepResult>>([])
  const [autoAdvance, setAutoAdvance] = useState(true)
  const [saving, setSaving] = useState(false)

  // Bug 关联态
  const [linkPanelOpen, setLinkPanelOpen] = useState(false)
  const [projectTasks, setProjectTasks] = useState<Array<DooTaskTaskLite>>([])
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [selectedTaskId, setSelectedTaskId] = useState<string>('')
  const [manualTaskId, setManualTaskId] = useState('')
  const [syncingBugs, setSyncingBugs] = useState(false)

  // 导出与推送
  const [exporting, setExporting] = useState(false)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifyMounted, setNotifyMounted] = useState(false)

  useEffect(() => {
    if (notifyOpen) setNotifyMounted(true)
  }, [notifyOpen])

  const loadPlan = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchPlanDetail(planId)
      planDetailCache.set(planId, res.plan)
      setPlan(res.plan)
      const items = res.plan.items ?? []
      setActiveItemId((prev) => {
        if (initialItemId && items.some((i) => i.id === initialItemId)) {
          return initialItemId
        }
        if (prev && items.some((i) => i.id === prev)) return prev
        const firstUntested = items.find((i) => i.status === 'untested')
        return firstUntested?.id ?? items[0]?.id ?? null
      })
    } catch (err) {
      await showToast('error', (err as Error).message)
      onBack()
    } finally {
      setLoading(false)
    }
  }, [planId, initialItemId, onBack])

  useEffect(() => {
    void loadPlan()
  }, [loadPlan])

  const allItems = plan?.items ?? []

  const filteredItems = useMemo(() => {
    let list = allItems
    if (statusFilter !== 'all') {
      list = list.filter((i) => i.status === statusFilter)
    }
    const kw = search.trim().toLowerCase()
    if (kw) {
      list = list.filter(
        (i) =>
          i.caseCode.toLowerCase().includes(kw) ||
          i.title.toLowerCase().includes(kw) ||
          i.modulePath.toLowerCase().includes(kw),
      )
    }
    return list
  }, [allItems, statusFilter, search])

  const activeItem: TestPlanItem | null = useMemo(() => {
    if (!activeItemId) return filteredItems[0] ?? allItems[0] ?? null
    return allItems.find((i) => i.id === activeItemId) ?? null
  }, [activeItemId, allItems, filteredItems])

  // 切换选中用例时同步实际结果与步骤执行记录
  useEffect(() => {
    if (!activeItem) return
    setActualResult(activeItem.actualResult || '')
    const srMap = new Map(activeItem.stepResults.map((r) => [r.stepId, r]))
    setStepResults(
      activeItem.steps.map((s) => ({
        stepId: s.id,
        status: srMap.get(s.id)?.status ?? 'untested',
        actual: srMap.get(s.id)?.actual ?? '',
      })),
    )
    setLinkPanelOpen(false)
  }, [activeItem?.id])

  function findNextUntestedId(
    items: Array<TestPlanItem>,
    currentId: string,
  ): string | null {
    const idx = items.findIndex((i) => i.id === currentId)
    for (let i = idx + 1; i < items.length; i += 1) {
      if (items[i].status === 'untested') return items[i].id
    }
    for (let i = 0; i < idx; i += 1) {
      if (items[i].status === 'untested') return items[i].id
    }
    return null
  }

  async function handleMarkStatus(nextStatus: ExecutionStatus) {
    if (!plan || !activeItem) return
    setSaving(true)
    try {
      const res = await updatePlanItemApi(plan.id, activeItem.id, {
        status: nextStatus,
        actualResult,
        stepResults,
      })
      setPlan(res.plan)
      onChanged()

      const label = t(`status_${nextStatus}`)
      await showToast('success', `${activeItem.caseCode} 已标记为「${label}」`)

      // 仅在通过/跳过且开启自动跳转时跳到下一条未测；失败/阻塞默认停留方便提 Bug
      if (
        autoAdvance &&
        (nextStatus === 'passed' || nextStatus === 'skipped')
      ) {
        const nextId = findNextUntestedId(res.plan.items ?? [], activeItem.id)
        if (nextId) {
          setActiveItemId(nextId)
        }
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveNotesOnly() {
    if (!plan || !activeItem) return
    setSaving(true)
    try {
      const res = await updatePlanItemApi(plan.id, activeItem.id, {
        actualResult,
        stepResults,
      })
      setPlan(res.plan)
      await showToast('success', '执行记录已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function updateStepResult(
    stepId: string,
    patch: Partial<StepResult>,
  ) {
    setStepResults((prev) =>
      prev.map((sr) => (sr.stepId === stepId ? { ...sr, ...patch } : sr)),
    )
  }

  async function handleCreateBugTask() {
    if (!plan || !activeItem) return
    const prefill = buildBugTaskPrefill({
      planTitle: plan.title,
      version: plan.version,
      item: {
        ...activeItem,
        actualResult: actualResult || activeItem.actualResult,
      },
    })
    const outcome = await openDooTaskAddTask({
      name: prefill.name,
      content: prefill.content,
      projectId: plan.projectId,
    })
    if (outcome === 'unsupported') {
      await showToast(
        'info',
        '请在工作台内使用一键提 Bug，或直接下方关联已有任务 ID',
      )
    } else {
      await showToast(
        'success',
        '已唤起新建任务弹窗，提交后可在下方「关联已有任务」绑定追踪',
      )
    }
  }

  async function handleOpenLinkPanel() {
    if (!plan) return
    const next = !linkPanelOpen
    setLinkPanelOpen(next)
    if (next && projectTasks.length === 0) {
      setLoadingTasks(true)
      try {
        const res = await fetchDooTaskTasks({ projectId: plan.projectId })
        setProjectTasks(res.items ?? [])
      } catch {
        setProjectTasks([])
      } finally {
        setLoadingTasks(false)
      }
    }
  }

  async function handleBindBugTask(taskIdNum: number) {
    if (!plan || !activeItem || !Number.isInteger(taskIdNum) || taskIdNum <= 0) {
      await showToast('warning', '请输入有效的任务 ID')
      return
    }
    if (activeItem.linkedBugs.some((b) => b.taskId === taskIdNum)) {
      await showToast('info', `任务 #${taskIdNum} 已关联到当前用例`)
      return
    }

    let matched = projectTasks.find((tk) => tk.id === taskIdNum)
    if (!matched) {
      try {
        const res = await fetchDooTaskTasks({
          projectId: plan.projectId,
          taskId: taskIdNum,
        })
        matched = res.items?.[0]
      } catch {
        // fallback to manual id
      }
    }

    const nowIso = new Date().toISOString()
    const newBug: LinkedBug = {
      taskId: taskIdNum,
      title: matched?.name || `[Bug] 任务 #${taskIdNum}`,
      completed: matched?.completed ?? false,
      projectId: matched?.projectId ?? plan.projectId,
      linkedAt: nowIso,
      syncedAt: matched ? nowIso : null,
    }

    try {
      const res = await updatePlanItemApi(plan.id, activeItem.id, {
        linkedBugs: [...activeItem.linkedBugs, newBug],
      })
      setPlan(res.plan)
      setSelectedTaskId('')
      setManualTaskId('')
      setLinkPanelOpen(false)
      onChanged()
      await showToast('success', `已关联 Bug 任务 #${taskIdNum}`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleUnbindBug(taskId: number) {
    if (!plan || !activeItem) return
    const ok = await confirmAction({
      title: '解除关联任务',
      content: `确定解除用例 ${activeItem.caseCode} 与任务 #${taskId} 的关联吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const nextBugs = activeItem.linkedBugs.filter((b) => b.taskId !== taskId)
      const res = await updatePlanItemApi(plan.id, activeItem.id, {
        linkedBugs: nextBugs,
      })
      setPlan(res.plan)
      onChanged()
      await showToast('success', `已解除关联任务 #${taskId}`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleSyncBugs() {
    if (!plan) return
    setSyncingBugs(true)
    try {
      const res = await syncPlanBugsApi(plan.id)
      setPlan(res.plan)
      onChanged()
      await showToast(
        'success',
        res.syncedCount > 0
          ? `已同步 ${res.syncedCount} 个关联 Bug 任务状态`
          : '已刷新关联任务状态',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSyncingBugs(false)
    }
  }

  async function handleExportXlsx() {
    if (!plan) return
    setExporting(true)
    try {
      const { buildQualityReportXlsxBase64 } = await import('#/lib/excel')
      const contentBase64 = await buildQualityReportXlsxBase64(
        plan,
        plan.items ?? [],
      )
      const safeVer = plan.version.replace(/[^a-zA-Z0-9._-]/g, '_')
      const filename = `qa-report-${safeVer}-${todayIsoDate()}.xlsx`
      const res = await createExportShortLinkApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(res.url, res.filename)
      await showToast('success', '发版测试报告 (.xlsx) 已开始下载')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  async function handleToggleComplete() {
    if (!plan) return
    const nextStatus = plan.status === 'completed' ? 'active' : 'completed'
    const ok = await confirmAction({
      title: nextStatus === 'completed' ? '完成测试计划' : '重新打开测试计划',
      content:
        nextStatus === 'completed'
          ? `确定将「${plan.title}」标记为已完成归档验收吗？`
          : `确定重新激活「${plan.title}」继续执行吗？`,
    })
    if (!ok) return
    try {
      const res = await updatePlanApi(plan.id, { status: nextStatus })
      setPlan(res.plan)
      onChanged()
      await showToast('success', '计划状态已更新')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  if (loading && !plan) {
    return (
      <div className="space-y-3">
        <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-96 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }
  if (!plan) return null

  const s = plan.stats
  const statusFilters: Array<{ id: ExecutionStatus | 'all'; count: number }> = [
    { id: 'all', count: s.total },
    { id: 'untested', count: s.untested },
    { id: 'passed', count: s.passed },
    { id: 'failed', count: s.failed },
    { id: 'blocked', count: s.blocked },
    { id: 'skipped', count: s.skipped },
  ]

  const isIssueState =
    activeItem?.status === 'failed' || activeItem?.status === 'blocked'

  return (
    <div className="flex flex-col gap-3">
      {/* 顶部沉浸式执行汇总栏 */}
      <div className="rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill hover:text-[var(--text)] md:h-8 md:w-8"
              title={t('backToPlans')}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--primary-text)]">
                  {plan.version}
                </span>
                <h2 className="truncate text-sm font-semibold text-[var(--text)] md:text-[15px]">
                  {plan.title}
                </h2>
                <VerdictBadge verdict={s.verdict} />
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {plan.projectName} · {s.verdictReason}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingBugs}
              onClick={handleSyncBugs}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition th-hover-fill hover:text-[var(--text)] md:h-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${syncingBugs ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">{t('syncBugStatus')}</span>
            </button>
            <button
              type="button"
              onClick={() => setNotifyOpen(true)}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{t('pushReport')}</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportXlsx}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition th-hover-fill hover:text-[var(--text)] md:h-8"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Excel</span>
            </button>
            <button
              type="button"
              onClick={handleToggleComplete}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition th-hover-fill hover:text-[var(--text)] md:h-8"
            >
              <span>{plan.status === 'completed' ? '重新激活' : '结束计划'}</span>
            </button>
          </div>
        </div>

        {/* 五色实时进度条与核心数据 */}
        <div className="mt-3 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
              <span className="font-semibold text-[var(--primary-text)]">
                通过 {s.passed}
              </span>
              <span className="font-semibold text-[var(--danger-text)]">
                失败 {s.failed}
              </span>
              <span className="font-semibold text-[var(--warning-text)]">
                阻塞 {s.blocked}
              </span>
              <span className="text-[var(--skipped-text)]">
                跳过 {s.skipped}
              </span>
              <span className="text-[var(--text-3)]">未测 {s.untested}</span>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
              <span className="text-[var(--text-2)]">
                进度 {s.executed}/{s.total} ({s.executionRate}%)
              </span>
              <span className="text-[var(--primary-text)]">
                通过率 {s.passRate}%
              </span>
            </div>
          </div>
          <FiveColorProgressBar stats={s} height="h-2.5" />
        </div>
      </div>

      {/* 左右分栏沉浸式执行工作台 */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* 左侧用例队列 */}
        <div
          className={`flex flex-col rounded-2xl bg-[var(--block)] p-3 lg:col-span-4 ${
            mobileShowDetail ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索编号、标题或模块..."
              className="th-input with-icon !h-9 !rounded-full md:!h-8"
            />
          </div>

          {/* 状态筛选胶囊 */}
          <div className="th-no-scrollbar mt-2.5 flex items-center gap-1 overflow-x-auto pb-1">
            {statusFilters.map((sf) => {
              const active = statusFilter === sf.id
              return (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => setStatusFilter(sf.id)}
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  <span>{t(`status_${sf.id}`)}</span>
                  <span className="tabular-nums opacity-80">{sf.count}</span>
                </button>
              )
            })}
          </div>

          {/* 用例列表 */}
          <div className="mt-2 max-h-[62vh] space-y-1.5 overflow-y-auto pr-0.5">
            {filteredItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-3)]">
                当前筛选下暂无用例
              </div>
            ) : (
              filteredItems.map((item) => {
                const isSelected = activeItem?.id === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveItemId(item.id)
                      setMobileShowDetail(true)
                    }}
                    className={`w-full rounded-xl p-2.5 text-left transition ${
                      isSelected
                        ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--block-2)] th-hover-fill'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <ExecutionStatusDot status={item.status} />
                        <span className="font-mono text-[11px] font-semibold text-[var(--text-2)]">
                          {item.caseCode}
                        </span>
                        <PriorityBadge priority={item.priority} />
                      </div>
                      {item.linkedBugs.length > 0 && (
                        <span className="inline-flex h-[16px] shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                          <Bug className="h-2.5 w-2.5 shrink-0" />
                          <span>{item.linkedBugs.length}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs font-medium leading-snug text-[var(--text)]">
                      {item.title}
                    </div>
                    <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                      {item.modulePath}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* 右侧核对与执行区 */}
        <div
          className={`flex flex-col gap-3 lg:col-span-8 ${
            mobileShowDetail ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeItem ? (
            <div className="flex h-64 items-center justify-center rounded-2xl bg-[var(--block)] text-xs text-[var(--text-3)]">
              请选择左侧测试用例开始执行
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
              {/* 移动端返回列表按钮 */}
              <div className="flex items-center justify-between lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>返回用例队列</span>
                </button>
                <ExecutionStatusBadge status={activeItem.status} />
              </div>

              {/* 用例头部信息 */}
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--separator)] pb-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-2)]">
                      {activeItem.caseCode}
                    </span>
                    <PriorityBadge priority={activeItem.priority} />
                    <CaseTypeBadge caseType={activeItem.caseType} />
                    <span className="text-xs text-[var(--text-3)]">
                      {activeItem.modulePath}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-[15px] font-semibold leading-snug text-[var(--text)]">
                    {activeItem.title}
                  </h3>
                </div>
                <div className="hidden lg:block">
                  <ExecutionStatusBadge status={activeItem.status} />
                </div>
              </div>

              {/* 前置条件 */}
              {activeItem.preconditions && (
                <div className="rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs">
                  <div className="font-semibold text-[var(--text-2)]">
                    前置条件
                  </div>
                  <div className="mt-1 whitespace-pre-wrap text-[var(--text)]">
                    {activeItem.preconditions}
                  </div>
                </div>
              )}

              {/* 逐条步骤核对 */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  执行步骤核对（共 {activeItem.steps.length} 步）
                </div>
                {activeItem.steps.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
                    该用例未配置结构化步骤，可直接记录实际结果并标记状态。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeItem.steps.map((step, idx) => {
                      const sr = stepResults.find(
                        (r) => r.stepId === step.id,
                      ) ?? {
                        stepId: step.id,
                        status: 'untested' as ExecutionStatus,
                        actual: '',
                      }
                      return (
                        <div
                          key={step.id}
                          className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="font-medium text-[var(--text)]">
                                <span className="mr-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-[var(--fill)] px-1 text-[10px] font-semibold tabular-nums text-[var(--text-2)]">
                                  {idx + 1}
                                </span>
                                {step.action || '-'}
                              </div>
                              <div className="pl-5 text-[11px] text-[var(--text-2)]">
                                预期：{step.expected || '-'}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {(
                                ['passed', 'failed', 'blocked'] as Array<ExecutionStatus>
                              ).map((st) => {
                                const on = sr.status === st
                                const activeCls =
                                  st === 'passed'
                                    ? 'bg-[var(--brand)] text-white'
                                    : st === 'failed'
                                      ? 'bg-[var(--danger)] text-white'
                                      : 'bg-[var(--warning)] text-white'
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() =>
                                      updateStepResult(step.id, { status: st })
                                    }
                                    className={`inline-flex h-6 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium transition ${
                                      on
                                        ? activeCls
                                        : 'bg-[var(--block)] text-[var(--text-3)]'
                                    }`}
                                  >
                                    {t(`status_${st}`)}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 实际结果记录 */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--text)]">
                    {t('actualResultLabel')}
                  </label>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveNotesOnly}
                    className="text-xs font-medium text-[var(--primary-text)] hover:underline"
                  >
                    仅保存备注
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={actualResult}
                  onChange={(e) => setActualResult(e.target.value)}
                  placeholder={t('actualResultPlaceholder')}
                  className="th-textarea"
                />
              </div>

              {/* 一键标记结果操作区 */}
              <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    标记本条用例结果
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-2)] select-none">
                    <input
                      type="checkbox"
                      checked={autoAdvance}
                      onChange={(e) => setAutoAdvance(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand)]"
                    />
                    <span>{t('autoAdvance')}</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleMarkStatus('passed')}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] text-xs font-semibold text-white transition th-hover-primary disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>通过</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleMarkStatus('failed')}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--danger)] text-xs font-semibold text-white transition hover:bg-[var(--danger-hover)] disabled:opacity-60"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>失败</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleMarkStatus('blocked')}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--warning)] text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                  >
                    <AlertOctagon className="h-4 w-4" />
                    <span>阻塞</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleMarkStatus('skipped')}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--fill-button)] text-xs font-semibold text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] disabled:opacity-60"
                  >
                    <MinusCircle className="h-4 w-4" />
                    <span>跳过</span>
                  </button>
                </div>
              </div>

              {/* 失败一键提 Bug & 双向关联 DooTask 任务面板 */}
              <div
                className={`space-y-2.5 rounded-2xl p-3.5 ${
                  isIssueState
                    ? 'bg-[var(--danger-soft)]/60 ring-1 ring-inset ring-[var(--danger)]/35'
                    : 'bg-[var(--block-2)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Bug className="h-4 w-4 text-[var(--danger-text)]" />
                    <span>{t('bugTrackingTitle')}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCreateBugTask}
                      className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger)] px-3 text-xs font-medium text-white transition hover:bg-[var(--danger-hover)] md:h-8"
                    >
                      <Bug className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('createBugTask')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenLinkPanel}
                      className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition th-hover-block md:h-8"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                      <span>{t('linkExistingBug')}</span>
                    </button>
                  </div>
                </div>

                {/* 关联已有任务面板 */}
                {linkPanelOpen && (
                  <div className="space-y-2 rounded-xl bg-[var(--block)] p-3">
                    {loadingTasks ? (
                      <div className="text-xs text-[var(--text-3)]">
                        正在拉取项目任务列表...
                      </div>
                    ) : projectTasks.length > 0 ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <div className="min-w-0 flex-1">
                          <AppSelect
                            value={selectedTaskId}
                            onValueChange={setSelectedTaskId}
                            placeholder="从当前项目任务中选择..."
                            options={projectTasks.map((tk) => ({
                              value: String(tk.id),
                              label: `#${tk.id} ${tk.name}${tk.completed ? ' [已完成]' : ''}`,
                            }))}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={!selectedTaskId}
                          onClick={() =>
                            void handleBindBugTask(Number(selectedTaskId))
                          }
                          className="inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50 md:h-8 md:text-[13px]"
                        >
                          绑定任务
                        </button>
                      </div>
                    ) : null}

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        value={manualTaskId}
                        onChange={(e) => setManualTaskId(e.target.value)}
                        placeholder="或直接输入任务 ID（如 8801）"
                        className="th-input flex-1"
                      />
                      <button
                        type="button"
                        disabled={!manualTaskId.trim()}
                        onClick={() =>
                          void handleBindBugTask(Number(manualTaskId.trim()))
                        }
                        className="inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-50 md:h-8 md:text-[13px]"
                      >
                        按 ID 绑定
                      </button>
                    </div>
                  </div>
                )}

                {/* 已绑定 Bug 列表 */}
                {activeItem.linkedBugs.length === 0 ? (
                  <div className="text-[11px] text-[var(--text-3)]">
                    {isIssueState
                      ? '当前用例未通过，建议一键创建 Bug 任务或绑定已有缺陷单追踪修复进度。'
                      : '暂无关联缺陷任务。'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {activeItem.linkedBugs.map((bug) => (
                      <div
                        key={bug.taskId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block)] px-3 py-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => void openDooTaskTask(bug.taskId)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline"
                        >
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-[var(--danger-text)]">
                            #{bug.taskId}
                          </span>
                          <span className="truncate font-medium text-[var(--text)]">
                            {bug.title}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-[var(--text-3)]" />
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              bug.completed
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            }`}
                          >
                            {bug.completed ? t('bugCompleted') : t('bugOpen')}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleUnbindBug(bug.taskId)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            title="解除关联"
                          >
                            <Unlink className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {notifyMounted && (
        <Suspense fallback={null}>
          <NotifyReportModal
            open={notifyOpen}
            plan={plan}
            onClose={() => setNotifyOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
