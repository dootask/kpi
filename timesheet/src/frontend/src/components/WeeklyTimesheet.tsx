import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  DollarSign,
  Download,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react'
import {
  AppDialog,
  AppSelect,
  TimesheetStatusBadge,
  TruncatedTitle,
  focusFirstError,
} from '@/components/common'
import { api } from '@/lib/api'
import { addDaysYmd, getWeekStart, todayYmd } from '@/lib/dates'
import { confirmAction, downloadDooTaskFile, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DooTaskProjectLite,
  DooTaskTaskLite,
  TimesheetRow,
  WeeklyTimesheetResponse,
} from '@/lib/types'

const ImportTasksDialog = lazy(() =>
  import('@/components/ImportTasksDialog').then((m) => ({
    default: m.ImportTasksDialog,
  })),
)

const MANUAL_PROJECT = '__manual_project__'
const MANUAL_TASK = '__manual_task__'

function formatShortDate(ymd: string): string {
  const parts = ymd.split('-')
  return parts.length === 3 ? `${parts[1]}/${parts[2]}` : ymd
}

export function WeeklyTimesheet({
  weekStart,
  onWeekChange,
  data,
  loading,
  projects,
  onRefresh,
}: {
  weekStart: string
  onWeekChange: (week: string) => void
  data: WeeklyTimesheetResponse | null
  loading: boolean
  projects: Array<DooTaskProjectLite>
  onRefresh: () => void
}) {
  const { t } = useLocale()
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [exporting, setExporting] = useState(false)

  // 新增行弹窗状态
  const [addRowOpen, setAddRowOpen] = useState(false)
  const [importTasksOpen, setImportTasksOpen] = useState(false)
  const [importTasksMounted, setImportTasksMounted] = useState(false)

  function openImportTasksDialog() {
    setImportTasksMounted(true)
    setImportTasksOpen(true)
  }
  const [newProjectKey, setNewProjectKey] = useState<string>(
    projects.length > 0 ? String(projects[0].id) : MANUAL_PROJECT,
  )
  const [newManualProject, setNewManualProject] = useState('')
  const [newProjectTasks, setNewProjectTasks] = useState<Array<DooTaskTaskLite>>(
    [],
  )
  const [newTaskKey, setNewTaskKey] = useState<string>(MANUAL_TASK)
  const [newManualTask, setNewManualTask] = useState('')
  const [newBillable, setNewBillable] = useState(true)

  // 单元格明细编辑弹窗
  const [editCell, setEditCell] = useState<{
    row: TimesheetRow
    workDate: string
    hours: string
    note: string
    billable: boolean
  } | null>(null)

  // 窄屏按天切换选中日期
  const [mobileDay, setMobileDay] = useState<string>(() => todayYmd())

  useEffect(() => {
    if (!data) return
    const today = todayYmd()
    if (data.weekDays.includes(today)) {
      setMobileDay(today)
    } else if (data.weekDays.length > 0) {
      setMobileDay(data.weekDays[0])
    }
  }, [data?.weekStart])

  useEffect(() => {
    if (!addRowOpen) return
    if (
      projects.length > 0 &&
      newProjectKey === MANUAL_PROJECT &&
      !newManualProject
    ) {
      setNewProjectKey(String(projects[0].id))
    }
  }, [addRowOpen, projects, newProjectKey, newManualProject])

  useEffect(() => {
    if (!addRowOpen) return
    if (newProjectKey === MANUAL_PROJECT) {
      setNewProjectTasks([])
      setNewTaskKey(MANUAL_TASK)
      return
    }
    const pid = Number(newProjectKey)
    if (!Number.isInteger(pid) || pid <= 0) return
    let cancelled = false
    api
      .listProjectTasks(pid)
      .then((res) => {
        if (cancelled) return
        setNewProjectTasks(res.items)
        setNewTaskKey(
          res.items.length > 0 ? String(res.items[0].id) : MANUAL_TASK,
        )
      })
      .catch(() => {
        if (!cancelled) {
          setNewProjectTasks([])
          setNewTaskKey(MANUAL_TASK)
        }
      })
    return () => {
      cancelled = true
    }
  }, [addRowOpen, newProjectKey])

  const projectOptions = useMemo(
    () => [
      ...projects.map((p) => ({ value: String(p.id), label: p.name })),
      { value: MANUAL_PROJECT, label: t('timerManualProject') },
    ],
    [projects, t],
  )

  const taskOptions = useMemo(
    () => [
      ...newProjectTasks.map((tk) => ({ value: String(tk.id), label: tk.name })),
      { value: MANUAL_TASK, label: t('timerManualTask') },
    ],
    [newProjectTasks, t],
  )

  const hasDailyOver = useMemo(() => {
    if (!data) return false
    return Object.values(data.dailyTotals).some((h) => h > 12)
  }, [data])

  const hasWeeklyOver = useMemo(() => {
    if (!data) return false
    return data.weeklyCapacity > 0 && data.totalHours > data.weeklyCapacity
  }, [data])

  const overrideByDate = useMemo(() => {
    const map = new Map<string, { kind: 'holiday' | 'workday'; name: string }>()
    for (const ov of data?.calendarOverrides ?? []) {
      map.set(ov.date, { kind: ov.kind, name: ov.name })
    }
    return map
  }, [data?.calendarOverrides])

  async function saveCellHours(
    row: TimesheetRow,
    workDate: string,
    rawVal: string,
    extra?: { note?: string; billable?: boolean },
  ) {
    if (!data || data.locked) return
    const parsed = rawVal.trim() === '' ? 0 : Number.parseFloat(rawVal)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
      await showToast('warning', '工时需在 0 ~ 24 小时之间')
      return
    }
    const existing = row.days[workDate]
    const nextNote = extra?.note !== undefined ? extra.note : existing?.note ?? ''
    const nextBillable =
      extra?.billable !== undefined
        ? extra.billable
        : existing?.billable ?? row.billable

    if (
      existing &&
      existing.hours === parsed &&
      existing.note === nextNote &&
      existing.billable === nextBillable
    ) {
      return
    }

    const key = `${row.rowKey}::${workDate}`
    setSavingKey(key)
    try {
      await api.upsertEntry({
        weekStart: data.weekStart,
        projectId: row.projectId,
        projectName: row.projectName,
        taskId: row.taskId,
        taskName: row.taskName,
        workDate,
        hours: parsed,
        billable: nextBillable,
        note: nextNote,
      })
      onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSavingKey(null)
    }
  }

  async function handleAddRowSubmit() {
    if (!data) return
    let projectId = 0
    let projectName = ''
    if (newProjectKey === MANUAL_PROJECT) {
      projectName = newManualProject.trim()
      if (!projectName) {
        await showToast('warning', t('timerProjectNamePlaceholder'))
        focusFirstError(document.getElementById('ts-add-manual-project'))
        return
      }
    } else {
      const p = projects.find((x) => String(x.id) === newProjectKey)
      projectId = p?.id ?? 0
      projectName = p?.name ?? ''
    }

    let taskId = 0
    let taskName = ''
    if (newTaskKey === MANUAL_TASK) {
      taskName = newManualTask.trim()
      if (!taskName) {
        await showToast('warning', t('timerTaskNamePlaceholder'))
        focusFirstError(document.getElementById('ts-add-manual-task'))
        return
      }
    } else {
      const tk = newProjectTasks.find((x) => String(x.id) === newTaskKey)
      taskId = tk?.id ?? 0
      taskName = tk?.name ?? ''
    }

    setActionBusy(true)
    try {
      await api.upsertEntry({
        weekStart: data.weekStart,
        projectId,
        projectName,
        taskId,
        taskName,
        workDate: data.weekStart,
        hours: 0,
        billable: newBillable,
        note: '',
        keepZeroRow: true,
      })
      setAddRowOpen(false)
      setNewManualProject('')
      setNewManualTask('')
      onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '新增失败')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleDeleteRow(row: TimesheetRow) {
    if (!data) return
    const ok = await confirmAction({
      title: t('deleteRowConfirmTitle'),
      content: t('deleteRowConfirmContent', {
        project: row.projectName,
        task: row.taskName,
      }),
      okType: 'danger',
    })
    if (!ok) return
    setActionBusy(true)
    try {
      await api.deleteRow({
        weekStart: data.weekStart,
        projectId: row.projectId,
        projectName: row.projectName,
        taskId: row.taskId,
        taskName: row.taskName,
      })
      onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleCopyPrev() {
    if (!data) return
    const ok = await confirmAction({
      title: t('copyPrevConfirmTitle'),
      content: t('copyPrevConfirmContent'),
    })
    if (!ok) return
    setActionBusy(true)
    try {
      const res = await api.copyPreviousWeek(data.weekStart)
      if (res.copiedCount > 0) {
        await showToast('success', t('copiedRowsToast', { n: res.copiedCount }))
      } else {
        await showToast('info', t('noPrevRowsToast'))
      }
      onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '复制失败')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleSubmitWeek() {
    if (!data) return
    const ok = await confirmAction({
      title: t('submitConfirmTitle'),
      content: t('submitConfirmContent', { hours: data.totalHours }),
      okType: 'primary',
    })
    if (!ok) return
    setActionBusy(true)
    try {
      await api.submitTimesheet(data.weekStart)
      await showToast('success', t('submitSuccessToast'))
      onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '提交失败')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleWithdrawWeek() {
    if (!data) return
    const ok = await confirmAction({
      title: t('withdrawConfirmTitle'),
      content: t('withdrawConfirmContent'),
      okType: 'warning',
    })
    if (!ok) return
    setActionBusy(true)
    try {
      await api.withdrawTimesheet(data.weekStart)
      await showToast('success', t('withdrawSuccessToast'))
      onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '撤回失败')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleExportXlsx() {
    if (!data) return
    setExporting(true)
    try {
      const [{ buildTimesheetXlsxBase64 }, exportData] = await Promise.all([
        import('@/lib/export'),
        api.getExportData({
          type: 'timesheet',
          week: data.weekStart,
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

  const dayNames = [
    t('shortDay1'),
    t('shortDay2'),
    t('shortDay3'),
    t('shortDay4'),
    t('shortDay5'),
    t('shortDay6'),
    t('shortDay7'),
  ]

  const today = todayYmd()

  return (
    <div className="space-y-3">
      {/* 周次导航与主操作条 */}
      <div className="ts-card flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-[12px] bg-fill p-0.5 md:h-8">
            <button
              type="button"
              onClick={() => onWeekChange(addDaysYmd(weekStart, -7))}
              aria-label={t('prevWeek')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-2 transition-colors ts-hover-fill md:h-7 md:w-7"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onWeekChange(getWeekStart(todayYmd()))}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors ts-hover-fill md:h-7"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-primary-text" />
              <span>
                {data ? `${data.weekStart} ~ ${data.weekEnd}` : weekStart}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onWeekChange(addDaysYmd(weekStart, 7))}
              aria-label={t('nextWeek')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-2 transition-colors ts-hover-fill md:h-7 md:w-7"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {data ? <TimesheetStatusBadge status={data.timesheet.status} /> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data ? (
            <button
              type="button"
              disabled={actionBusy || data.locked}
              title={data.locked ? t('lockedHint') : t('importTasksBtn')}
              onClick={() => openImportTasksDialog()}
              className="ts-btn-secondary h-9 whitespace-nowrap shrink-0 md:h-8"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary-text" />
              <span className="sm:hidden">{t('importTasksBtnShort')}</span>
              <span className="hidden sm:inline">{t('importTasksBtn')}</span>
            </button>
          ) : null}

          {data && !data.locked ? (
            <>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setAddRowOpen(true)}
                className="ts-btn-secondary h-9 whitespace-nowrap shrink-0 md:h-8"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{t('addRowShort')}</span>
                <span className="hidden sm:inline">{t('addRow')}</span>
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleCopyPrev()}
                className="ts-btn-secondary h-9 whitespace-nowrap shrink-0 md:h-8"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{t('copyPrevWeekShort')}</span>
                <span className="hidden sm:inline">{t('copyPrevWeek')}</span>
              </button>
              <button
                type="button"
                disabled={actionBusy || data.totalHours <= 0}
                onClick={() => void handleSubmitWeek()}
                className="ts-btn-primary h-9 whitespace-nowrap shrink-0 md:h-8"
              >
                {actionBusy ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="sm:hidden">{t('submitWeekShort')}</span>
                <span className="hidden sm:inline">{t('submitWeek')}</span>
              </button>
            </>
          ) : null}

          {data && data.timesheet.status === 'submitted' ? (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleWithdrawWeek()}
              className="ts-btn-secondary h-9 whitespace-nowrap shrink-0 md:h-8"
            >
              <Undo2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('withdrawWeek')}</span>
            </button>
          ) : null}

          <button
            type="button"
            disabled={exporting || !data}
            onClick={() => void handleExportXlsx()}
            title={t('exportCsv')}
            className="ts-btn-secondary h-9 w-9 px-0 whitespace-nowrap shrink-0 sm:w-auto sm:px-3 md:h-8"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden sm:inline">{t('exportCsv')}</span>
          </button>
        </div>
      </div>

      {data?.timesheet.status === 'rejected' && data.timesheet.rejectReason ? (
        <div className="flex items-start gap-2.5 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t('rejectedBanner', { reason: data.timesheet.rejectReason })}
          </span>
        </div>
      ) : null}

      {data?.locked ? (
        <div className="flex items-center gap-2 rounded-2xl bg-info-soft px-4 py-2.5 text-xs text-info-text">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>{t('lockedHint')}</span>
        </div>
      ) : null}

      {(hasDailyOver || hasWeeklyOver) && data ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning-soft px-4 py-2.5 text-xs text-warning-text">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {hasWeeklyOver ? (
            <span>
              {t('weeklyOverWarning', {
                hours: data.totalHours,
                capacity: data.weeklyCapacity,
              })}
            </span>
          ) : null}
          {hasDailyOver ? <span>{t('dailyOverWarning')}</span> : null}
        </div>
      ) : null}

      {data ? (
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('weeklyTotalLabel')}</div>
            <div className="mt-1 text-lg font-bold tabular-nums text-foreground">
              {data.totalHours}
              <span className="ml-1 text-xs font-normal text-text-3">h</span>
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="text-xs text-text-3">{t('billableTotalLabel')}</div>
            <div className="mt-1 text-lg font-bold tabular-nums text-primary-text">
              {data.billableHours}
              <span className="ml-1 text-xs font-normal text-text-3">h</span>
            </div>
          </div>
          <div className="rounded-2xl bg-block p-3.5">
            <div className="flex items-center justify-between gap-1 text-xs text-text-3">
              <span>{t('capacityLabel')}</span>
              {data.holidayCount > 0 ? (
                <span className="truncate rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning-text">
                  {t('capacityHolidayNote', { n: data.holidayCount })}
                </span>
              ) : data.makeupWorkdayCount > 0 ? (
                <span className="truncate rounded-full bg-info-soft px-1.5 py-0.5 text-[10px] font-medium text-info-text">
                  {t('capacityMakeupNote', { n: data.makeupWorkdayCount })}
                </span>
              ) : null}
            </div>
            <div className="mt-1 text-lg font-bold tabular-nums text-foreground">
              {data.weeklyCapacity}
              <span className="ml-1 text-xs font-normal text-text-3">h</span>
            </div>
          </div>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="ts-card space-y-3">
          <div className="h-8 w-full animate-pulse rounded-lg bg-fill" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-fill" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-fill" />
        </div>
      ) : null}

      {data && data.rows.length === 0 ? (
        <div className="ts-card py-12 text-center">
          <div className="text-sm font-medium text-foreground">
            {t('emptyRowsTitle')}
          </div>
          <div className="mt-1 text-xs text-text-3">{t('emptyRowsHint')}</div>
          {!data.locked ? (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openImportTasksDialog()}
                className="ts-btn-primary"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('importTasksBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => setAddRowOpen(true)}
                className="ts-btn-secondary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addRow')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyPrev()}
                className="ts-btn-secondary"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t('copyPrevWeek')}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 宽屏周工时网格 (>= 768px) */}
      {data && data.rows.length > 0 ? (
        <div className="hidden overflow-x-auto rounded-2xl bg-block md:block">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-separator text-xs text-text-3">
                <th className="min-w-[220px] whitespace-nowrap px-4 py-3 text-left font-medium">
                  {t('projectTaskCol')}
                </th>
                {data.weekDays.map((ymd, idx) => {
                  const isToday = ymd === today
                  const ov = overrideByDate.get(ymd)
                  return (
                    <th
                      key={ymd}
                      title={ov?.name}
                      className={`w-[76px] whitespace-nowrap px-1.5 py-3 text-center font-medium ${
                        isToday ? 'text-primary-text' : ''
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>{dayNames[idx]}</span>
                        {ov ? (
                          <span
                            className={`rounded px-1 text-[10px] font-medium ${
                              ov.kind === 'holiday'
                                ? 'bg-warning-soft text-warning-text'
                                : 'bg-info-soft text-info-text'
                            }`}
                          >
                            {ov.kind === 'holiday'
                              ? t('holidayShort')
                              : t('workdayShort')}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-[11px] font-normal">
                        {formatShortDate(ymd)}
                      </div>
                    </th>
                  )
                })}
                <th className="w-[74px] whitespace-nowrap px-3 py-3 text-right font-medium">
                  {t('rowTotalCol')}
                </th>
                {!data.locked ? <th className="w-[48px] pl-2 pr-4 py-3" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {data.rows.map((row) => (
                <tr key={row.rowKey} className="group">
                  <td className="px-4 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-block max-w-[140px] truncate rounded-md bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary-text">
                        {row.projectName}
                      </span>
                      {row.billable ? (
                        <DollarSign className="h-3 w-3 shrink-0 text-primary-text" />
                      ) : null}
                    </div>
                    <div className="mt-1 max-w-[240px]">
                      <TruncatedTitle
                        text={row.taskName}
                        className="text-sm font-medium text-foreground"
                      />
                    </div>
                  </td>

                  {data.weekDays.map((ymd) => {
                    const cell = row.days[ymd]
                    const cellKey = `${row.rowKey}::${ymd}`
                    const isSaving = savingKey === cellKey
                    return (
                      <td
                        key={ymd}
                        className="px-1.5 py-2 text-center align-middle"
                      >
                        <div className="relative mx-auto w-[64px]">
                          <GridHourInput
                            value={cell?.hours ?? 0}
                            disabled={data.locked || isSaving}
                            onCommit={(val) =>
                              void saveCellHours(row, ymd, val)
                            }
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditCell({
                                row,
                                workDate: ymd,
                                hours: cell?.hours ? String(cell.hours) : '',
                                note: cell?.note ?? '',
                                billable: cell?.billable ?? row.billable,
                              })
                            }
                            title={cell?.note || t('editCellTitle')}
                            className={`absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full transition-opacity ${
                              cell?.note
                                ? 'bg-primary-soft text-primary-text opacity-100 visible'
                                : 'bg-fill text-text-3 opacity-0 invisible group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible'
                            }`}
                          >
                            <MessageSquare className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </td>
                    )
                  })}

                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-foreground">
                    {row.totalHours}h
                  </td>

                  {!data.locked ? (
                    <td className="pl-2 pr-4 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => void handleDeleteRow(row)}
                        title={t('delete')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-text-3 transition-colors hover:bg-danger-soft hover:text-danger-text"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-separator bg-block-2/60 font-semibold">
                <td className="px-4 py-3 text-xs text-text-2">
                  {t('dailyTotalRow')}
                </td>
                {data.weekDays.map((ymd) => {
                  const total = data.dailyTotals[ymd] ?? 0
                  return (
                    <td
                      key={ymd}
                      className={`px-1.5 py-3 text-center text-xs tabular-nums ${
                        total > 12 ? 'text-warning-text' : 'text-foreground'
                      }`}
                    >
                      {total > 0 ? `${total}h` : '—'}
                    </td>
                  )
                })}
                <td className="px-3 py-3 text-right text-sm tabular-nums text-primary-text">
                  {data.totalHours}h
                </td>
                {!data.locked ? <td /> : null}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}

      {/* 窄屏卡片式录入 (< 768px)，零横向溢出 */}
      {data && data.rows.length > 0 ? (
        <div className="space-y-3 md:hidden">
          <div className="grid grid-cols-7 gap-1 rounded-2xl bg-block p-1.5">
            {data.weekDays.map((ymd, idx) => {
              const active = ymd === mobileDay
              const dayTotal = data.dailyTotals[ymd] ?? 0
              const ov = overrideByDate.get(ymd)
              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => setMobileDay(ymd)}
                  className={`relative flex flex-col items-center rounded-xl py-2 text-xs transition-colors ${
                    active
                      ? 'bg-brand text-white'
                      : 'bg-transparent text-text-2'
                  }`}
                >
                  {ov ? (
                    <span
                      className={`absolute right-1 top-0.5 text-[9px] font-semibold ${
                        active
                          ? 'text-white/90'
                          : ov.kind === 'holiday'
                            ? 'text-warning-text'
                            : 'text-info-text'
                      }`}
                    >
                      {ov.kind === 'holiday'
                        ? t('holidayShort')
                        : t('workdayShort')}
                    </span>
                  ) : null}
                  <span className="font-medium">{dayNames[idx]}</span>
                  <span className="mt-0.5 text-[10px] opacity-80">
                    {ymd.slice(8)}
                  </span>
                  <span
                    className={`mt-1 text-[10px] font-semibold tabular-nums ${
                      active
                        ? 'text-white'
                        : dayTotal > 12
                          ? 'text-warning-text'
                          : 'text-primary-text'
                    }`}
                  >
                    {dayTotal > 0 ? `${dayTotal}h` : '·'}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="space-y-2.5">
            {data.rows.map((row) => {
              const cell = row.days[mobileDay]
              return (
                <div key={row.rowKey} className="rounded-2xl bg-block p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-block max-w-[160px] truncate rounded-md bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary-text">
                          {row.projectName}
                        </span>
                        <span className="text-[11px] text-text-3">
                          {row.totalHours}h
                        </span>
                      </div>
                      <div className="mt-1">
                        <TruncatedTitle
                          text={row.taskName}
                          className="text-sm font-semibold text-foreground"
                        />
                      </div>
                    </div>
                    {!data.locked ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteRow(row)}
                        aria-label={t('delete')}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-3"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <div className="w-24 shrink-0">
                      <GridHourInput
                        value={cell?.hours ?? 0}
                        disabled={data.locked}
                        onCommit={(val) =>
                          void saveCellHours(row, mobileDay, val)
                        }
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditCell({
                          row,
                          workDate: mobileDay,
                          hours: cell?.hours ? String(cell.hours) : '',
                          note: cell?.note ?? '',
                          billable: cell?.billable ?? row.billable,
                        })
                      }
                      className="ts-input flex flex-1 items-center gap-1.5 truncate text-left text-xs text-text-2"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-text-3" />
                      <span className="truncate">
                        {cell?.note || t('notePlaceholder')}
                      </span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {importTasksMounted ? (
        <Suspense fallback={null}>
          <ImportTasksDialog
            open={importTasksOpen}
            onOpenChange={setImportTasksOpen}
            weekStart={data?.weekStart ?? weekStart}
            onImported={onRefresh}
          />
        </Suspense>
      ) : null}

      <AppDialog
        open={addRowOpen}
        onOpenChange={setAddRowOpen}
        title={t('addRow')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddRowOpen(false)}
              className="ts-btn-secondary h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleAddRowSubmit()}
              className="ts-btn-primary h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
            >
              {actionBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                t('confirm')
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('timerSelectProject')}
            </label>
            <AppSelect
              value={newProjectKey}
              onValueChange={setNewProjectKey}
              options={projectOptions}
              placeholder={t('timerSelectProject')}
            />
            {newProjectKey === MANUAL_PROJECT ? (
              <input
                id="ts-add-manual-project"
                type="text"
                value={newManualProject}
                onChange={(e) => setNewManualProject(e.target.value)}
                placeholder={t('timerProjectNamePlaceholder')}
                className="ts-input mt-2"
              />
            ) : null}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('timerSelectTask')}
            </label>
            <AppSelect
              value={newTaskKey}
              onValueChange={setNewTaskKey}
              options={taskOptions}
              placeholder={t('timerSelectTask')}
            />
            {newTaskKey === MANUAL_TASK ? (
              <input
                id="ts-add-manual-task"
                type="text"
                value={newManualTask}
                onChange={(e) => setNewManualTask(e.target.value)}
                placeholder={t('timerTaskNamePlaceholder')}
                className="ts-input mt-2"
              />
            ) : null}
          </div>

          <div className="flex items-center justify-between rounded-xl bg-fill p-3">
            <span className="text-sm font-medium text-foreground">
              {t('billable')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={newBillable}
              onClick={() => setNewBillable((v) => !v)}
              className="ts-switch"
            />
          </div>
        </div>
      </AppDialog>

      <AppDialog
        open={Boolean(editCell)}
        onOpenChange={(open) => {
          if (!open) setEditCell(null)
        }}
        title={t('editCellTitle')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditCell(null)}
              className="ts-btn-secondary h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            {data && !data.locked ? (
              <button
                type="button"
                onClick={async () => {
                  if (!editCell) return
                  await saveCellHours(
                    editCell.row,
                    editCell.workDate,
                    editCell.hours,
                    {
                      note: editCell.note,
                      billable: editCell.billable,
                    },
                  )
                  setEditCell(null)
                }}
                className="ts-btn-primary h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
              >
                {t('save')}
              </button>
            ) : null}
          </>
        }
      >
        {editCell ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-fill p-3 text-xs">
              <div className="font-medium text-primary-text">
                {editCell.row.projectName}
              </div>
              <div className="mt-0.5 text-sm font-semibold text-foreground">
                {editCell.row.taskName}
              </div>
              <div className="mt-1 text-text-3">
                {t('workDateLabel')}：{editCell.workDate}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-2">
                {t('hoursLabel')}
              </label>
              <input
                type="number"
                step="0.25"
                min="0"
                max="24"
                disabled={data?.locked}
                value={editCell.hours}
                onChange={(e) =>
                  setEditCell({ ...editCell, hours: e.target.value })
                }
                className="ts-input"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-2">
                {t('noteLabel')}
              </label>
              <textarea
                disabled={data?.locked}
                value={editCell.note}
                onChange={(e) =>
                  setEditCell({ ...editCell, note: e.target.value })
                }
                placeholder={t('notePlaceholder')}
                className="ts-textarea"
              />
            </div>

            <div className="flex items-center justify-between rounded-xl bg-fill p-3">
              <span className="text-sm font-medium text-foreground">
                {t('billable')}
              </span>
              <button
                type="button"
                role="switch"
                disabled={data?.locked}
                aria-checked={editCell.billable}
                onClick={() =>
                  setEditCell({ ...editCell, billable: !editCell.billable })
                }
                className="ts-switch"
              />
            </div>
          </div>
        ) : null}
      </AppDialog>
    </div>
  )
}

function GridHourInput({
  value,
  disabled,
  onCommit,
}: {
  value: number
  disabled?: boolean
  onCommit: (raw: string) => void
}) {
  const [text, setText] = useState(value > 0 ? String(value) : '')

  useEffect(() => {
    setText(value > 0 ? String(value) : '')
  }, [value])

  return (
    <input
      type="number"
      inputMode="decimal"
      step="0.25"
      min="0"
      max="24"
      disabled={disabled}
      value={text}
      placeholder="0"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onCommit(text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          ;(e.currentTarget as HTMLInputElement).blur()
        }
      }}
      className="ts-input px-1.5 text-center tabular-nums"
    />
  )
}
