import { useEffect, useMemo, useState } from 'react'
import { DollarSign, Loader2, Play, Square, X } from 'lucide-react'
import { AppSelect, TruncatedTitle, focusFirstError } from '@/components/common'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DooTaskProjectLite,
  DooTaskTaskLite,
  RunningTimer,
} from '@/lib/types'

const MANUAL_PROJECT = '__manual_project__'
const MANUAL_TASK = '__manual_task__'

function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':')
}

export function TimerBar({
  projects,
  timer,
  onTimerChange,
  onEntryLogged,
}: {
  projects: Array<DooTaskProjectLite>
  timer: RunningTimer | null
  onTimerChange: (timer: RunningTimer | null) => void
  onEntryLogged: () => void
}) {
  const { t } = useLocale()
  const [selectedProjectKey, setSelectedProjectKey] = useState<string>(
    projects.length > 0 ? String(projects[0].id) : MANUAL_PROJECT,
  )
  const [manualProjectName, setManualProjectName] = useState('')
  const [tasks, setTasks] = useState<Array<DooTaskTaskLite>>([])
  const [selectedTaskKey, setSelectedTaskKey] = useState<string>(MANUAL_TASK)
  const [manualTaskName, setManualTaskName] = useState('')
  const [note, setNote] = useState('')
  const [billable, setBillable] = useState(true)
  const [busy, setBusy] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)

  useEffect(() => {
    if (
      projects.length > 0 &&
      selectedProjectKey === MANUAL_PROJECT &&
      !manualProjectName
    ) {
      setSelectedProjectKey(String(projects[0].id))
    }
  }, [projects, selectedProjectKey, manualProjectName])

  useEffect(() => {
    if (selectedProjectKey === MANUAL_PROJECT) {
      setTasks([])
      setSelectedTaskKey(MANUAL_TASK)
      return
    }
    const pid = Number(selectedProjectKey)
    if (!Number.isInteger(pid) || pid <= 0) return

    let cancelled = false
    api
      .listProjectTasks(pid)
      .then((res) => {
        if (cancelled) return
        setTasks(res.items)
        if (res.items.length > 0) {
          setSelectedTaskKey(String(res.items[0].id))
        } else {
          setSelectedTaskKey(MANUAL_TASK)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTasks([])
          setSelectedTaskKey(MANUAL_TASK)
        }
      })
    return () => {
      cancelled = true
    }
  }, [selectedProjectKey])

  useEffect(() => {
    if (!timer) {
      setElapsedSec(0)
      return
    }
    setNote(timer.note || '')
    setBillable(timer.billable)
    const calc = () => {
      const started = Date.parse(timer.startedAt)
      if (!Number.isFinite(started)) return 0
      return Math.max(0, Math.floor((Date.now() - started) / 1000))
    }
    setElapsedSec(calc())
    const id = window.setInterval(() => setElapsedSec(calc()), 1000)
    return () => window.clearInterval(id)
  }, [timer])

  const projectOptions = useMemo(
    () => [
      ...projects.map((p) => ({ value: String(p.id), label: p.name })),
      { value: MANUAL_PROJECT, label: t('timerManualProject') },
    ],
    [projects, t],
  )

  const taskOptions = useMemo(
    () => [
      ...tasks.map((tk) => ({ value: String(tk.id), label: tk.name })),
      { value: MANUAL_TASK, label: t('timerManualTask') },
    ],
    [tasks, t],
  )

  async function handleStart() {
    let projectId = 0
    let projectName = ''
    if (selectedProjectKey === MANUAL_PROJECT) {
      projectName = manualProjectName.trim()
      if (!projectName) {
        await showToast('warning', t('timerProjectNamePlaceholder'))
        focusFirstError(document.getElementById('ts-timer-manual-project'))
        return
      }
    } else {
      const p = projects.find((x) => String(x.id) === selectedProjectKey)
      projectId = p?.id ?? 0
      projectName = p?.name ?? ''
    }

    let taskId = 0
    let taskName = ''
    if (selectedTaskKey === MANUAL_TASK) {
      taskName = manualTaskName.trim()
      if (!taskName) {
        await showToast('warning', t('timerTaskNamePlaceholder'))
        focusFirstError(document.getElementById('ts-timer-manual-task'))
        return
      }
    } else {
      const tk = tasks.find((x) => String(x.id) === selectedTaskKey)
      taskId = tk?.id ?? 0
      taskName = tk?.name ?? ''
    }

    setBusy(true)
    try {
      const res = await api.startTimer({
        projectId,
        projectName,
        taskId,
        taskName,
        note: note.trim(),
        billable,
      })
      onTimerChange(res.timer)
      await showToast('success', t('timerStartedToast'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '启动失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleStop() {
    setBusy(true)
    try {
      const res = await api.stopTimer({ note: note.trim(), billable })
      onTimerChange(null)
      setNote('')
      onEntryLogged()
      await showToast('success', t('timerStoppedToast', { hours: res.addedHours }))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '结算失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleCancel() {
    const ok = await confirmAction({
      title: t('timerConfirmCancelTitle'),
      content: t('timerConfirmCancelContent'),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.cancelTimer()
      onTimerChange(null)
      await showToast('info', t('timerCancelledToast'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '取消失败')
    } finally {
      setBusy(false)
    }
  }

  if (timer) {
    return (
      <div className="ts-card bg-primary-soft/60">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="inline-flex h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-brand" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="shrink-0 rounded-md bg-block px-2 py-0.5 text-xs font-medium text-primary-text">
                  {timer.projectName}
                </span>
                <TruncatedTitle
                  text={timer.taskName}
                  className="text-sm font-semibold text-foreground"
                />
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t('timerNotePlaceholder')}
                  className="ts-input bg-block/80"
                />
                <button
                  type="button"
                  onClick={() => setBillable((v) => !v)}
                  title={billable ? t('billable') : t('nonBillable')}
                  className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors md:h-8 ${
                    billable
                      ? 'bg-primary-soft text-primary-text'
                      : 'bg-block text-text-3'
                  }`}
                >
                  <DollarSign className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">
                    {billable ? t('billable') : t('nonBillable')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 md:justify-end">
            <span className="font-mono text-xl font-bold tabular-nums text-primary-text">
              {formatElapsed(elapsedSec)}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStop()}
                className="ts-btn-primary min-w-[84px]"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span className="sm:hidden">{t('timerStopShort')}</span>
                    <span className="hidden sm:inline">{t('timerStop')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancel()}
                aria-label={t('timerCancel')}
                title={t('timerCancel')}
                className="ts-btn-danger w-10 px-0 md:w-8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="ts-card">
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12 md:items-start">
        <div className="min-w-0 md:col-span-3">
          <AppSelect
            value={selectedProjectKey}
            onValueChange={setSelectedProjectKey}
            options={projectOptions}
            placeholder={t('timerSelectProject')}
          />
          {selectedProjectKey === MANUAL_PROJECT ? (
            <input
              id="ts-timer-manual-project"
              type="text"
              value={manualProjectName}
              onChange={(e) => setManualProjectName(e.target.value)}
              placeholder={t('timerProjectNamePlaceholder')}
              className="ts-input mt-2"
            />
          ) : null}
        </div>

        <div className="min-w-0 md:col-span-3">
          <AppSelect
            value={selectedTaskKey}
            onValueChange={setSelectedTaskKey}
            options={taskOptions}
            placeholder={t('timerSelectTask')}
          />
          {selectedTaskKey === MANUAL_TASK ? (
            <input
              id="ts-timer-manual-task"
              type="text"
              value={manualTaskName}
              onChange={(e) => setManualTaskName(e.target.value)}
              placeholder={t('timerTaskNamePlaceholder')}
              className="ts-input mt-2"
            />
          ) : null}
        </div>

        <div className="min-w-0 md:col-span-3">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('timerNotePlaceholder')}
            className="ts-input"
          />
        </div>

        <div className="flex items-center justify-between gap-2 md:col-span-3 md:justify-end">
          <button
            type="button"
            onClick={() => setBillable((v) => !v)}
            title={billable ? t('billable') : t('nonBillable')}
            className={`inline-flex h-10 shrink-0 items-center gap-1 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors md:h-8 md:rounded-lg ${
              billable
                ? 'bg-primary-soft text-primary-text'
                : 'bg-fill text-text-3'
            }`}
          >
            <DollarSign className="h-3.5 w-3.5 shrink-0" />
            <span>{billable ? t('billable') : t('nonBillable')}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleStart()}
            className="ts-btn-primary min-w-[92px] flex-1 md:flex-none"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span className="sm:hidden">{t('timerStartShort')}</span>
                <span className="hidden sm:inline">{t('timerStart')}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
