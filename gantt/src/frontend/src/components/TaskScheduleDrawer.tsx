import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  GitBranch,
  Link2,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import { UserAvatar } from '#/components/UserAvatar'
import { ApiError, createDependency, deleteDependency } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { openDooTaskTask, showToast } from '#/lib/dootask'
import {
  dayStartUtcMs,
  durationDaysInclusive,
  formatYmdUtc,
  parseYmdToUtcMs,
} from '#/lib/gantt-utils'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useI18n } from '#/lib/i18n'
import type { DepType, DependencyItem, TaskItem } from '#/lib/types'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export interface TaskScheduleDrawerProps {
  task: TaskItem | null
  allTasks: Array<TaskItem>
  dependencies: Array<DependencyItem>
  readonly?: boolean
  onClose: () => void
  onStageDateChange: (task: TaskItem, startMs: number, endMs: number) => void
  onCascadeShift: (task: TaskItem, startMs: number, endMs: number) => Promise<void>
  onDependenciesChanged: () => Promise<void>
}

export function TaskScheduleDrawer({
  task,
  allTasks,
  dependencies,
  readonly = false,
  onClose,
  onStageDateChange,
  onCascadeShift,
  onDependenciesChanged,
}: TaskScheduleDrawerProps) {
  const { t } = useI18n()
  const open = task !== null
  const { rendered, state } = useAnimatedPresence(open, 200)

  // Freeze task snapshot during exit animation to avoid jitter
  const frozenRef = useRef<TaskItem | null>(null)
  if (task) frozenRef.current = task
  const activeTask = task ?? frozenRef.current

  useBackLayer(open, onClose)
  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [startYmd, setStartYmd] = useState('')
  const [endYmd, setEndYmd] = useState('')
  const [predTaskId, setPredTaskId] = useState('')
  const [depType, setDepType] = useState<DepType>('FS')
  const [lagDays, setLagDays] = useState('0')
  const [submittingDep, setSubmittingDep] = useState(false)
  const [cascading, setCascading] = useState(false)

  useEffect(() => {
    if (!task) return
    setStartYmd(formatYmdUtc(task.startAtMs))
    setEndYmd(formatYmdUtc(task.endAtMs))
    setPredTaskId('')
    setDepType('FS')
    setLagDays('0')
  }, [task])

  const taskMap = useMemo(
    () => new Map(allTasks.map((item) => [item.taskId, item])),
    [allTasks],
  )

  const relatedDeps = useMemo(() => {
    if (!activeTask) return []
    return dependencies.filter(
      (d) =>
        d.predecessorTaskId === activeTask.taskId ||
        d.successorTaskId === activeTask.taskId,
    )
  }, [activeTask, dependencies])

  const predecessorOptions = useMemo(() => {
    if (!activeTask) return []
    return allTasks
      .filter((item) => item.taskId !== activeTask.taskId && item.scheduled)
      .map((item) => ({
        value: String(item.taskId),
        label: `#${item.taskId} ${item.name}`,
      }))
  }, [activeTask, allTasks])

  if (!rendered || !activeTask) return null

  const handleStage = () => {
    const s = parseYmdToUtcMs(startYmd)
    const e = parseYmdToUtcMs(endYmd)
    if (!s || !e) return
    onStageDateChange(activeTask, s, Math.max(s, e))
    onClose()
  }

  const handleCascade = async () => {
    const s = parseYmdToUtcMs(startYmd) || dayStartUtcMs(activeTask.startAtMs)
    const e = parseYmdToUtcMs(endYmd) || dayStartUtcMs(activeTask.endAtMs)
    if (!s || !e) return
    setCascading(true)
    try {
      await onCascadeShift(activeTask, s, Math.max(s, e))
    } finally {
      setCascading(false)
    }
  }

  const handleAddDep = async () => {
    const pred = Number(predTaskId)
    if (!pred || pred === activeTask.taskId) return
    setSubmittingDep(true)
    try {
      await createDependency({
        projectId: activeTask.projectId,
        predecessorTaskId: pred,
        successorTaskId: activeTask.taskId,
        depType,
        lagDays: Number(lagDays) || 0,
      })
      setPredTaskId('')
      setLagDays('0')
      await onDependenciesChanged()
      void showToast('success', t('addDependency'))
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CYCLE_DETECTED') {
        void showToast('error', t('depCycleError'))
      } else {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Failed to add dependency',
        )
      }
    } finally {
      setSubmittingDep(false)
    }
  }

  const handleDeleteDep = async (depId: string) => {
    try {
      await deleteDependency(depId)
      await onDependenciesChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to delete',
      )
    }
  }

  const currentDur = durationDaysInclusive(
    parseYmdToUtcMs(startYmd) || activeTask.startAtMs,
    parseYmdToUtcMs(endYmd) || activeTask.endAtMs,
  )

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="gt-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="gt-drawer-panel relative z-10 flex h-full w-full max-w-[440px] flex-col bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="gt-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] gt-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {t('drawerScheduleTitle')}
          </h2>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-5">
          {/* Task header summary */}
          <div className="rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--text)]">
                  {activeTask.name}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                  <span>#{activeTask.taskId}</span>
                  {activeTask.columnName && <span>{activeTask.columnName}</span>}
                  <span>{t('daysUnit', { n: currentDur })}</span>
                </div>
              </div>
              {!readonly && (
                <button
                  type="button"
                  onClick={() => void openDooTaskTask(activeTask.taskId)}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] ring-1 ring-[var(--separator)] gt-hover-fill hover:text-[var(--text)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('openInDooTask')}</span>
                </button>
              )}
            </div>

            {activeTask.assigneeIds.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {activeTask.assigneeIds.map((uid) => (
                  <UserAvatar
                    key={uid}
                    userid={uid}
                    size="xs"
                    showName
                    clickable={!readonly}
                  />
                ))}
              </div>
            )}

            {activeTask.baseline && (
              <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--block)] px-2.5 py-2 text-xs">
                <span className="text-[var(--text-3)]">
                  {t('baselinePrefix')}
                  {activeTask.baseline.baselineStartDate} ~{' '}
                  {activeTask.baseline.baselineEndDate}
                </span>
                <span
                  className={`font-semibold ${
                    activeTask.baseline.endDeltaDays > 0
                      ? 'text-[var(--danger-text)]'
                      : activeTask.baseline.endDeltaDays < 0
                        ? 'text-[var(--primary-text)]'
                        : 'text-[var(--text-2)]'
                  }`}
                >
                  {activeTask.baseline.endDeltaDays > 0
                    ? t('delayDays', { n: activeTask.baseline.endDeltaDays })
                    : activeTask.baseline.endDeltaDays < 0
                      ? t('aheadDays', { n: activeTask.baseline.endDeltaDays })
                      : t('onTrack')}
                </span>
              </div>
            )}
          </div>

          {/* Schedule date editors */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0 space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  {t('startDate')}
                </span>
                <input
                  type="date"
                  disabled={readonly}
                  value={startYmd}
                  onChange={(e) => setStartYmd(e.target.value)}
                  className="gt-input"
                />
              </label>
              <label className="block min-w-0 space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  {t('endDate')}
                </span>
                <input
                  type="date"
                  disabled={readonly}
                  value={endYmd}
                  min={startYmd}
                  onChange={(e) => setEndYmd(e.target.value)}
                  className="gt-input"
                />
              </label>
            </div>
          </div>

          {/* Dependencies Section */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
              <Link2 className="h-4 w-4 text-[var(--text-3)]" />
              <span>{t('dependenciesTitle')}</span>
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[10px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                <span>{relatedDeps.length}</span>
              </span>
            </div>

            {relatedDeps.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                {t('noDependencies')}
              </div>
            ) : (
              <div className="space-y-1.5">
                {relatedDeps.map((dep) => {
                  const pred = taskMap.get(dep.predecessorTaskId)
                  const succ = taskMap.get(dep.successorTaskId)
                  return (
                    <div
                      key={dep.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--separator)] px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate font-medium">
                          {pred?.name || `#${dep.predecessorTaskId}`}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                        <span className="truncate font-medium">
                          {succ?.name || `#${dep.successorTaskId}`}
                        </span>
                        <span className="shrink-0 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-2)]">
                          {dep.depType}
                          {dep.lagDays !== 0
                            ? `${dep.lagDays > 0 ? '+' : ''}${dep.lagDays}d`
                            : ''}
                        </span>
                      </div>
                      {!readonly && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDep(dep.id)}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-3)] gt-hover-fill hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {!readonly && predecessorOptions.length > 0 && (
              <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] font-semibold text-[var(--text-2)]">
                  {t('addDependency')}
                </div>
                <AppSelect
                  value={predTaskId}
                  onValueChange={setPredTaskId}
                  options={predecessorOptions}
                  placeholder={t('depPredecessor')}
                />
                <div className="grid grid-cols-2 gap-2">
                  <AppSelect
                    value={depType}
                    onValueChange={(v) => setDepType(v as DepType)}
                    options={[
                      { value: 'FS', label: t('depFS') },
                      { value: 'SS', label: t('depSS') },
                      { value: 'FF', label: t('depFF') },
                    ]}
                  />
                  <input
                    type="number"
                    value={lagDays}
                    onChange={(e) => setLagDays(e.target.value)}
                    placeholder={t('depLag')}
                    className="gt-input"
                  />
                </div>
                <button
                  type="button"
                  disabled={!predTaskId || submittingDep}
                  onClick={() => void handleAddDep()}
                  className="inline-flex h-10 md:h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('addDependency')}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {!readonly && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(16px+var(--safe-area-bottom))] md:px-5">
            <button
              type="button"
              disabled={cascading}
              onClick={() => void handleCascade()}
              className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)] hover:opacity-85 disabled:opacity-50"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>{t('cascadeShiftBtn')}</span>
            </button>
            <button
              type="button"
              onClick={handleStage}
              className="inline-flex h-10 md:h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white gt-hover-primary"
            >
              <span>{t('applyToQueue')}</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  )
}
