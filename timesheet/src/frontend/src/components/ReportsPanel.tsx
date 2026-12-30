import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Download,
  Loader2,
  Pencil,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import {
  AppDrawer,
  AppSelect,
  UserAvatarBadge,
  UserAvatarCircle,
  focusFirstError,
} from '@/components/common'
import { api } from '@/lib/api'
import { getLast30DaysRange } from '@/lib/dates'
import {
  confirmAction,
  downloadDooTaskFile,
  fetchDooTaskUsersBasic,
  pickDooTaskSingleUser,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { swrCache } from '@/lib/swr-cache'
import type {
  BudgetStatus,
  DooTaskProjectLite,
  ProjectReportItem,
  ProjectsReportResponse,
} from '@/lib/types'

type RangeType = 'week' | 'month' | '30d' | 'custom'

function budgetBarColor(status: BudgetStatus): string {
  switch (status) {
    case 'exceeded':
      return 'bg-danger'
    case 'warning':
      return 'bg-warning'
    case 'normal':
      return 'bg-brand'
    default:
      return 'bg-fill-strong'
  }
}

function formatMoney(amount: number): string {
  if (!Number.isFinite(amount)) return '0'
  return amount.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
}

export function ReportsPanel({
  isAdmin,
  projects,
}: {
  isAdmin: boolean
  projects: Array<DooTaskProjectLite>
}) {
  const { t } = useLocale()
  const [range, setRange] = useState<RangeType>('30d')
  const [customStart, setCustomStart] = useState(
    () => getLast30DaysRange().start,
  )
  const [customEnd, setCustomEnd] = useState(() => getLast30DaysRange().end)
  const cacheKey =
    range === 'custom' ? `custom::${customStart}::${customEnd}` : range

  const [report, setReport] = useState<ProjectsReportResponse | null>(
    () => swrCache.reports.get(cacheKey) ?? null,
  )
  const [loading, setLoading] = useState(() => !swrCache.reports.has(cacheKey))
  const [exporting, setExporting] = useState(false)

  // 预算设置弹窗状态
  const [budgetModalOpen, setBudgetModalOpen] = useState(false)
  const [editingLockedProject, setEditingLockedProject] = useState(false)
  const [budgetProjectKey, setBudgetProjectKey] = useState<string>('')
  const [budgetHoursInput, setBudgetHoursInput] = useState<string>('160')
  const [budgetDaysInput, setBudgetDaysInput] = useState<string>('20')
  const [costRateInput, setCostRateInput] = useState<string>('0')
  const [billableRateInput, setBillableRateInput] = useState<string>('0')
  const [thresholdInput, setThresholdInput] = useState<string>('80')
  const [ownerUserId, setOwnerUserId] = useState<number | null>(null)
  const [ownerLabel, setOwnerLabel] = useState<string>('')
  const [ownerAvatar, setOwnerAvatar] = useState<string>('')
  const [savingBudget, setSavingBudget] = useState(false)

  const loadReport = useCallback(async () => {
    if (
      range === 'custom' &&
      (!customStart || !customEnd || customStart > customEnd)
    ) {
      return
    }
    const cached = swrCache.reports.get(cacheKey)
    if (cached) {
      setReport(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const res = await api.getProjectsReport({
        range,
        start: range === 'custom' ? customStart : undefined,
        end: range === 'custom' ? customEnd : undefined,
      })
      swrCache.reports.set(cacheKey, res)
      setReport(res)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [cacheKey, range, customStart, customEnd])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  const availableProjects = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of projects) {
      if (p.id > 0) map.set(String(p.id), p.name)
    }
    for (const p of report?.projects ?? []) {
      if (p.projectId > 0 && !map.has(String(p.projectId))) {
        map.set(String(p.projectId), p.projectName)
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({
      value,
      label,
    }))
  }, [projects, report])

  function openNewBudgetModal() {
    const first = availableProjects[0]
    setEditingLockedProject(false)
    setBudgetProjectKey(first?.value ?? '')
    setBudgetHoursInput('160')
    setBudgetDaysInput('20')
    setCostRateInput('0')
    setBillableRateInput('0')
    setThresholdInput('80')
    setOwnerUserId(null)
    setOwnerLabel('')
    setOwnerAvatar('')
    setBudgetModalOpen(true)
  }

  function openEditBudgetModal(item: ProjectReportItem) {
    setEditingLockedProject(true)
    setBudgetProjectKey(String(item.projectId))
    const hrs = item.budgetHours ?? 160
    setBudgetHoursInput(String(hrs))
    setBudgetDaysInput(String(Math.round((hrs / 8) * 100) / 100))
    setCostRateInput(String(item.costRate || 0))
    setBillableRateInput(String(item.billableRate || 0))
    setThresholdInput(String(item.alertThresholdPct ?? 80))
    const oid = item.ownerUserId
    setOwnerUserId(oid)
    if (oid && oid > 0) {
      const matchedMember =
        item.members.find((m) => m.userid === oid) ??
        report?.projects
          .flatMap((p) => p.members)
          .find((m) => m.userid === oid)
      setOwnerLabel(matchedMember?.userName || `用户#${oid}`)
      setOwnerAvatar(matchedMember?.userAvatar || '')
      void fetchDooTaskUsersBasic([oid]).then((map) => {
        const fetched = map.get(oid)
        if (!fetched) return
        setOwnerUserId((current) => {
          if (current !== oid) return current
          if (fetched.nickname) setOwnerLabel(fetched.nickname)
          if (fetched.userimg) setOwnerAvatar(fetched.userimg)
          return current
        })
      })
    } else {
      setOwnerLabel('')
      setOwnerAvatar('')
    }
    setBudgetModalOpen(true)
  }

  function handleHoursChange(val: string) {
    setBudgetHoursInput(val)
    const num = Number.parseFloat(val)
    if (Number.isFinite(num) && num >= 0) {
      setBudgetDaysInput(String(Math.round((num / 8) * 100) / 100))
    }
  }

  function handleDaysChange(val: string) {
    setBudgetDaysInput(val)
    const num = Number.parseFloat(val)
    if (Number.isFinite(num) && num >= 0) {
      setBudgetHoursInput(String(Math.round(num * 8 * 100) / 100))
    }
  }

  async function handlePickOwner() {
    const picked = await pickDooTaskSingleUser(ownerUserId)
    if (picked) {
      setOwnerUserId(picked.userid)
      setOwnerLabel(picked.nickname)
      setOwnerAvatar(picked.userimg)
    }
  }

  async function handleSaveBudget() {
    if (!budgetProjectKey) {
      await showToast('warning', t('budgetNoProjectHint'))
      return
    }
    const hrs = Number.parseFloat(budgetHoursInput)
    if (!Number.isFinite(hrs) || hrs <= 0) {
      await showToast('warning', '预算工时必须大于 0')
      focusFirstError(document.getElementById('ts-budget-hours'))
      return
    }
    const threshold = Number.parseInt(thresholdInput, 10)
    if (!Number.isInteger(threshold) || threshold < 10 || threshold > 100) {
      await showToast('warning', '预警阈值需在 10 ~ 100 之间')
      focusFirstError(document.getElementById('ts-budget-threshold'))
      return
    }

    const projName =
      availableProjects.find((p) => p.value === budgetProjectKey)?.label ||
      report?.projects.find((p) => String(p.projectId) === budgetProjectKey)
        ?.projectName ||
      `项目#${budgetProjectKey}`

    setSavingBudget(true)
    try {
      await api.saveBudget(budgetProjectKey, {
        projectName: projName,
        budgetHours: hrs,
        costRate: Number.parseFloat(costRateInput) || 0,
        billableRate: Number.parseFloat(billableRateInput) || 0,
        alertThresholdPct: threshold,
        ownerUserId,
      })
      setBudgetModalOpen(false)
      await showToast('success', t('budgetSavedToast'))
      void loadReport()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSavingBudget(false)
    }
  }

  async function handleDeleteBudget(item: ProjectReportItem) {
    const ok = await confirmAction({
      title: t('budgetDeleteConfirmTitle'),
      content: t('budgetDeleteConfirmContent', { project: item.projectName }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteBudget(item.projectId)
      await showToast('success', t('budgetDeletedToast'))
      void loadReport()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  async function handleExport() {
    setExporting(true)
    try {
      const [{ buildTimesheetXlsxBase64 }, exportData] = await Promise.all([
        import('@/lib/export'),
        api.getExportData({
          type: 'projects',
          range,
          start: range === 'custom' ? customStart : undefined,
          end: range === 'custom' ? customEnd : undefined,
        }),
      ])
      const contentBase64 = await buildTimesheetXlsxBase64(exportData)
      const filename = `timesheet-report-${exportData.fromDate}_${exportData.toDate}.xlsx`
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

  const maxProjectHours =
    report && report.projects.length > 0
      ? Math.max(...report.projects.map((p) => p.totalHours), 1)
      : 1

  const rangeTabs: Array<{ key: RangeType; label: string }> = [
    { key: 'week', label: t('rangeWeek') },
    { key: 'month', label: t('rangeMonth') },
    { key: '30d', label: t('range30d') },
    { key: 'custom', label: t('rangeCustom') },
  ]

  return (
    <div className="space-y-3">
      <div className="ts-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {rangeTabs.map((rt) => (
              <button
                key={rt.key}
                type="button"
                onClick={() => setRange(rt.key)}
                className={`h-9 rounded-full px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors md:h-8 ${
                  range === rt.key
                    ? 'bg-primary-soft text-primary-text'
                    : 'bg-fill text-text-2 ts-hover-fill'
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && availableProjects.length > 0 ? (
              <button
                type="button"
                onClick={openNewBudgetModal}
                className="ts-btn-primary h-9 whitespace-nowrap shrink-0 md:h-8"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>{t('budgetSetBtn')}</span>
              </button>
            ) : null}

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
        </div>

        {range === 'custom' ? (
          <div className="grid grid-cols-2 gap-2.5 sm:max-w-md">
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-text-3">
                {t('startDate')}
              </label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="ts-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-text-3">
                {t('endDate')}
              </label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="ts-input"
              />
            </div>
          </div>
        ) : null}
      </div>

      {report ? (
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('totalManDays')}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-primary-text">
              {report.totalManDays}
              <span className="ml-1 text-xs font-normal text-text-3">
                {t('manDaysUnit')} ({report.totalHours}h)
              </span>
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">
              {t('budgetSummaryBudgeted')}
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
              {report.budgetSummary.budgetedProjectCount}
              <span className="ml-1.5 text-xs font-normal text-text-3">
                / {report.projects.length} {t('projectCount')}
              </span>
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('budgetSummaryAlert')}</div>
            <div
              className={`mt-1 text-xl font-bold tabular-nums ${
                report.budgetSummary.alertProjectCount > 0
                  ? 'text-warning-text'
                  : 'text-foreground'
              }`}
            >
              {report.budgetSummary.alertProjectCount}
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">
              {report.budgetSummary.hasRates
                ? `${t('budgetSummaryCost')} / ${t('budgetSummaryRevenue')}`
                : t('billableRatio')}
            </div>
            {report.budgetSummary.hasRates ? (
              <div className="mt-1 text-sm font-bold tabular-nums text-foreground">
                <span>
                  ¥{formatMoney(report.budgetSummary.totalEstimatedCost)}
                </span>
                <span className="mx-1 font-normal text-text-3">/</span>
                <span className="text-primary-text">
                  ¥{formatMoney(report.budgetSummary.totalEstimatedRevenue)}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
                {report.billablePct}%
              </div>
            )}
          </div>
        </div>
      ) : null}

      {loading && !report ? (
        <div className="space-y-2.5">
          {[1, 2].map((n) => (
            <div key={n} className="ts-card h-28 animate-pulse" />
          ))}
        </div>
      ) : null}

      {report && report.projects.length === 0 ? (
        <div className="ts-card py-12 text-center text-sm text-text-3">
          {t('emptyReports')}
        </div>
      ) : null}

      <div className="space-y-2.5">
        {report?.projects.map((p) => {
          const widthPct = Math.max(
            4,
            Math.round((p.totalHours / maxProjectHours) * 100),
          )
          const hasBudget = p.budgetHours !== null && p.burnPct !== null
          const remainingDays =
            p.remainingHours !== null
              ? Math.round((Math.abs(p.remainingHours) / 8) * 10) / 10
              : 0

          return (
            <div
              key={`${p.projectId}-${p.projectName}`}
              className="ts-card space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {p.projectName}
                    </span>
                    {hasBudget ? (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          p.budgetStatus === 'exceeded'
                            ? 'bg-danger-soft text-danger-text'
                            : p.budgetStatus === 'warning'
                              ? 'bg-warning-soft text-warning-text'
                              : 'bg-primary-soft text-primary-text'
                        }`}
                      >
                        {p.budgetStatus === 'exceeded' ||
                        p.budgetStatus === 'warning' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : null}
                        {p.burnPct}%{' '}
                        {p.budgetStatus === 'exceeded'
                          ? t('budgetStatusExceeded')
                          : p.budgetStatus === 'warning'
                            ? t('budgetStatusWarning')
                            : t('budgetStatusNormal')}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-3">
                    <span>{t('membersParticipated', { n: p.memberCount })}</span>
                    <span>
                      {t('billable')} {p.billablePct}%
                    </span>
                    {p.costRate > 0 ? (
                      <span>
                        {t('budgetSummaryCost')} ¥
                        {formatMoney(p.estimatedCost)}
                      </span>
                    ) : null}
                    {p.billableRate > 0 ? (
                      <span className="text-primary-text">
                        {t('budgetSummaryRevenue')} ¥
                        {formatMoney(p.estimatedRevenue)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="text-right tabular-nums">
                    <span className="text-base font-bold text-foreground">
                      {p.totalHours}h
                    </span>
                    <span className="ml-1.5 rounded-md bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary-text">
                      {p.manDays} {t('manDaysUnit')}
                    </span>
                  </div>

                  {isAdmin && p.projectId > 0 ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditBudgetModal(p)}
                        title={t('budgetEditBtn')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-fill text-text-2 transition-colors ts-hover-fill"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {hasBudget ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteBudget(p)}
                          title={t('delete')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-fill text-text-3 transition-colors hover:bg-danger-soft hover:text-danger-text"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              {hasBudget ? (
                <div className="space-y-1.5 rounded-xl bg-block-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-text-2">
                      {t('budgetProgressLabel', {
                        used: p.allTimeHours,
                        budget: p.budgetHours ?? 0,
                        days: p.budgetPersonDays ?? 0,
                      })}
                    </span>
                    <span
                      className={`font-medium tabular-nums ${
                        (p.remainingHours ?? 0) < 0
                          ? 'text-danger-text'
                          : 'text-text-2'
                      }`}
                    >
                      {(p.remainingHours ?? 0) < 0
                        ? t('budgetOverDays', { days: remainingDays })
                        : t('budgetRemainingDays', { days: remainingDays })}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-fill">
                    <div
                      className={`h-full rounded-full transition-all ${budgetBarColor(p.budgetStatus)}`}
                      style={{
                        width: `${Math.min(100, Math.max(2, p.burnPct ?? 0))}%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-fill">
                  <div
                    className="flex h-full overflow-hidden rounded-full"
                    style={{ width: `${widthPct}%` }}
                  >
                    <div
                      className="h-full bg-brand"
                      style={{ width: `${p.billablePct}%` }}
                    />
                    <div
                      className="h-full bg-info/60"
                      style={{ width: `${100 - p.billablePct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {p.members.map((m) => (
                  <div
                    key={m.userid}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-fill px-2 py-1"
                  >
                    <UserAvatarBadge
                      userid={m.userid}
                      name={m.userName}
                      avatar={m.userAvatar}
                      size="sm"
                    />
                    <span className="text-xs font-semibold tabular-nums text-text-2">
                      {m.hours}h
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <AppDrawer
        open={budgetModalOpen}
        onOpenChange={setBudgetModalOpen}
        title={t('budgetModalTitle')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setBudgetModalOpen(false)}
              className="ts-btn-secondary px-4 whitespace-nowrap shrink-0"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={savingBudget}
              onClick={() => void handleSaveBudget()}
              className="ts-btn-primary min-w-[84px] px-4 whitespace-nowrap shrink-0"
            >
              {savingBudget ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                t('save')
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('budgetProjectLabel')}
            </label>
            <AppSelect
              value={budgetProjectKey}
              onValueChange={setBudgetProjectKey}
              options={availableProjects}
              disabled={editingLockedProject}
              placeholder={t('timerSelectProject')}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label
                htmlFor="ts-budget-hours"
                className="mb-1.5 block text-xs font-medium text-text-2"
              >
                {t('budgetHoursLabel')}
              </label>
              <input
                id="ts-budget-hours"
                type="number"
                min="1"
                step="1"
                value={budgetHoursInput}
                onChange={(e) => handleHoursChange(e.target.value)}
                className="ts-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-text-2">
                {t('budgetDaysLabel')}
              </label>
              <input
                type="number"
                min="0.1"
                step="0.5"
                value={budgetDaysInput}
                onChange={(e) => handleDaysChange(e.target.value)}
                className="ts-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-text-2">
                {t('budgetCostRateLabel')}
              </label>
              <input
                type="number"
                min="0"
                step="10"
                value={costRateInput}
                onChange={(e) => setCostRateInput(e.target.value)}
                className="ts-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-text-2">
                {t('budgetBillableRateLabel')}
              </label>
              <input
                type="number"
                min="0"
                step="10"
                value={billableRateInput}
                onChange={(e) => setBillableRateInput(e.target.value)}
                className="ts-input"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="ts-budget-threshold"
              className="mb-1.5 block text-xs font-medium text-text-2"
            >
              {t('budgetThresholdLabel')}
            </label>
            <input
              id="ts-budget-threshold"
              type="number"
              min="10"
              max="100"
              step="5"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              className="ts-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('budgetOwnerLabel')}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePickOwner()}
                className={`ts-input flex min-w-0 flex-1 items-center text-left ${
                  ownerUserId ? '!pl-[10px] !pr-3 gap-1.5' : '!px-3 gap-2'
                }`}
              >
                {ownerUserId ? (
                  <>
                    <UserAvatarCircle
                      userid={ownerUserId}
                      name={ownerLabel || `用户#${ownerUserId}`}
                      avatar={ownerAvatar}
                      size="xs"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {ownerLabel || `用户#${ownerUserId}`}
                    </span>
                  </>
                ) : (
                  <>
                    <UserPlus className="size-4 shrink-0 text-text-3" />
                    <span className="min-w-0 flex-1 truncate text-sm text-text-3">
                      {t('budgetPickOwner')}
                    </span>
                  </>
                )}
              </button>
              {ownerUserId ? (
                <button
                  type="button"
                  onClick={() => {
                    setOwnerUserId(null)
                    setOwnerLabel('')
                    setOwnerAvatar('')
                  }}
                  aria-label={t('budgetClearOwner')}
                  title={t('budgetClearOwner')}
                  className="ts-btn-secondary shrink-0 px-2.5"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </AppDrawer>
    </div>
  )
}
