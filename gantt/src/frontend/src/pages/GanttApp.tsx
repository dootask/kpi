import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarCheck2,
  CheckSquare,
  Download,
  Flame,
  FolderKanban,
  GanttChartSquare,
  GitCompareArrows,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import {
  GanttTimeline,
  type GanttTimelineHandle,
} from '#/components/GanttTimeline'
import { PendingChangesBar } from '#/components/PendingChangesBar'
import {
  PmManageDrawer,
  type PmDrawerTab,
} from '#/components/PmManageDrawer'
import { ProjectMultiSelect } from '#/components/ProjectMultiSelect'
import { TaskScheduleDrawer } from '#/components/TaskScheduleDrawer'
import { AppSelect } from '#/components/ui/AppSelect'
import { UnscheduledPool } from '#/components/UnscheduledPool'
import {
  batchScheduleTasks,
  computeCascadeShift,
  fetchBootstrap,
  fetchGanttData,
  saveProjectPreferences,
} from '#/lib/api'
import {
  getCachedUserProfile,
  openDooTaskAddTask,
  prefetchUserProfiles,
  showToast,
  useDooTask,
} from '#/lib/dootask'
import { exportGanttWorkbook } from '#/lib/excel'
import {
  dayStartUtcMs,
  durationDaysInclusive,
  formatDooTaskTimesStr,
  formatYmdUtc,
} from '#/lib/gantt-utils'
import { useI18n } from '#/lib/i18n'
import type {
  GanttDataPayload,
  PendingScheduleEdit,
  ProjectItem,
  TaskItem,
  ViewTab,
  ZoomScale,
} from '#/lib/types'

export interface GanttAppProps {
  embed: boolean
  hideHeader: boolean
}

export function GanttApp({ embed, hideHeader }: GanttAppProps) {
  const { status: hostStatus, hosted } = useDooTask()
  const { locale, t } = useI18n()
  const timelineRef = useRef<GanttTimelineHandle | null>(null)

  const [booting, setBooting] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [allProjects, setAllProjects] = useState<Array<ProjectItem>>([])
  const [selectedProjectIds, setSelectedProjectIds] = useState<Array<number>>(
    [],
  )
  const [data, setData] = useState<GanttDataPayload | null>(null)
  const [upstreamHint, setUpstreamHint] = useState('')

  // View & filter controls
  const [tab, setTab] = useState<ViewTab>(() => {
    const qp = new URLSearchParams(window.location.search).get('tab')
    return qp === 'members' ? 'members' : 'gantt'
  })
  const [scale, setScale] = useState<ZoomScale>('week')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'overdue' | 'completed'
  >('all')
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all')
  const [showCompleted, setShowCompleted] = useState(false)
  const [highlightCpm, setHighlightCpm] = useState(false)
  const [activeBaselineId, setActiveBaselineId] = useState('')

  // Pending schedule edits (dragged, resized, quick-scheduled, cascaded)
  const [pendingMap, setPendingMap] = useState<Map<number, PendingScheduleEdit>>(
    () => new Map(),
  )
  const [committing, setCommitting] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Drawers
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null)
  const [pmDrawerOpen, setPmDrawerOpen] = useState(false)
  const [pmDrawerTab, setPmDrawerTab] = useState<PmDrawerTab>('milestones')

  // Load Gantt data silently (SWR - keeps previous data visible, zero flicker!)
  const loadGantt = useCallback(
    async (
      pids: Array<number>,
      opts?: { baselineId?: string; showCompleted?: boolean; refresh?: boolean },
    ) => {
      if (pids.length === 0) {
        setData(null)
        return
      }
      setRefreshing(true)
      try {
        const res = await fetchGanttData({
          projectIds: pids,
          baselineId: opts?.baselineId ?? activeBaselineId,
          showCompleted: opts?.showCompleted ?? showCompleted,
          refresh: opts?.refresh ?? true,
        })
        setData(res)
        setUpstreamHint(res.upstreamError ? t('upstreamFallbackHint') : '')

        // Prefetch DooTask avatars/names in a single batched call
        const uids: Array<number> = []
        for (const task of [...res.tasks, ...res.unscheduledTasks]) {
          for (const uid of task.assigneeIds) uids.push(uid)
        }
        for (const m of res.memberSchedules) uids.push(m.userid)
        if (uids.length > 0) {
          void prefetchUserProfiles(uids)
        }
      } catch (err) {
        if (!data) {
          setUpstreamHint(
            err instanceof Error ? err.message : t('upstreamFallbackHint'),
          )
        }
      } finally {
        setRefreshing(false)
      }
    },
    [activeBaselineId, showCompleted, t, data],
  )

  // Initial bootstrap once host status resolves
  useEffect(() => {
    if (hostStatus === 'loading') return
    let alive = true

    async function init() {
      setBooting(true)
      try {
        const boot = await fetchBootstrap()
        if (!alive) return
        setAllProjects(boot.projects)
        setScale(boot.defaultScale || 'week')
        if (!new URLSearchParams(window.location.search).get('tab')) {
          setTab(boot.viewMode === 'members' ? 'members' : 'gantt')
        }
        setSelectedProjectIds(boot.selectedProjectIds)
        setUpstreamHint(boot.upstreamError ? t('upstreamFallbackHint') : '')

        if (boot.selectedProjectIds.length > 0) {
          await loadGantt(boot.selectedProjectIds, {
            baselineId: '',
            showCompleted: false,
            refresh: true,
          })
        }
      } catch (err) {
        if (!alive) return
        if (!hosted) {
          setUpstreamHint(t('standaloneHint'))
        } else {
          setUpstreamHint(
            err instanceof Error ? err.message : t('upstreamFallbackHint'),
          )
        }
      } finally {
        if (alive) setBooting(false)
      }
    }

    void init()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostStatus])

  // Re-fetch silently when baseline or showCompleted changes
  const didMountRef = useRef(false)
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      return
    }
    if (selectedProjectIds.length > 0) {
      void loadGantt(selectedProjectIds, {
        baselineId: activeBaselineId,
        showCompleted,
        refresh: false,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBaselineId, showCompleted])

  const handleProjectSelectionChange = (nextIds: Array<number>) => {
    setSelectedProjectIds(nextIds)
    void saveProjectPreferences({ projectIds: nextIds, scale, viewMode: tab }).catch(
      () => {},
    )
    if (nextIds.length > 0) {
      void loadGantt(nextIds, { refresh: true })
    } else {
      setData(null)
    }
  }

  const handleScaleChange = (next: ZoomScale) => {
    setScale(next)
    if (selectedProjectIds.length > 0) {
      void saveProjectPreferences({
        projectIds: selectedProjectIds,
        scale: next,
        viewMode: tab,
      }).catch(() => {})
    }
  }

  const handleTabChange = (next: ViewTab) => {
    setTab(next)
    if (selectedProjectIds.length > 0) {
      void saveProjectPreferences({
        projectIds: selectedProjectIds,
        scale,
        viewMode: next,
      }).catch(() => {})
    }
  }

  // Merge pending schedule edits into visible tasks & unscheduled pool
  const { mergedScheduledTasks, mergedUnscheduledTasks, allMergedTasks } =
    useMemo(() => {
      if (!data) {
        return {
          mergedScheduledTasks: [] as Array<TaskItem>,
          mergedUnscheduledTasks: [] as Array<TaskItem>,
          allMergedTasks: [] as Array<TaskItem>,
        }
      }
      const scheduled: Array<TaskItem> = []
      const unscheduled: Array<TaskItem> = []

      const applyEdit = (task: TaskItem): TaskItem => {
        const ed = pendingMap.get(task.taskId)
        if (!ed) return task
        return {
          ...task,
          startAtMs: ed.newStartAtMs,
          endAtMs: ed.newEndAtMs,
          startDate: formatYmdUtc(ed.newStartAtMs),
          endDate: formatYmdUtc(ed.newEndAtMs),
          scheduled: true,
          durationDays: durationDaysInclusive(ed.newStartAtMs, ed.newEndAtMs),
          overdue: !task.completed && ed.newEndAtMs < data.nowMs,
        }
      }

      for (const tsk of data.tasks) {
        scheduled.push(applyEdit(tsk))
      }
      for (const tsk of data.unscheduledTasks) {
        if (pendingMap.has(tsk.taskId)) {
          scheduled.push(applyEdit(tsk))
        } else {
          unscheduled.push(tsk)
        }
      }

      return {
        mergedScheduledTasks: scheduled,
        mergedUnscheduledTasks: unscheduled,
        allMergedTasks: [...scheduled, ...unscheduled],
      }
    }, [data, pendingMap])

  // Apply search / status / assignee / showCompleted filters
  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase()
    return mergedScheduledTasks.filter((tsk) => {
      if (!showCompleted && statusFilter !== 'completed' && tsk.completed) {
        return false
      }
      if (statusFilter === 'active' && tsk.completed) return false
      if (statusFilter === 'overdue' && !tsk.overdue) return false
      if (statusFilter === 'completed' && !tsk.completed) return false
      if (assigneeFilter !== 'all') {
        const uid = Number(assigneeFilter)
        if (!tsk.assigneeIds.includes(uid) && tsk.ownerUserid !== uid) {
          return false
        }
      }
      if (q) {
        const hay = `${tsk.name} ${tsk.columnName} #${tsk.taskId}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [
    mergedScheduledTasks,
    search,
    statusFilter,
    assigneeFilter,
    showCompleted,
  ])

  const filteredMemberSchedules = useMemo(() => {
    if (!data) return []
    const visibleIds = new Set(filteredTasks.map((x) => x.taskId))
    return data.memberSchedules
      .filter((lane) => {
        if (assigneeFilter !== 'all' && String(lane.userid) !== assigneeFilter) {
          return false
        }
        return lane.placements.some((p) => visibleIds.has(p.taskId))
      })
      .map((lane) => ({
        ...lane,
        placements: lane.placements.filter((p) => visibleIds.has(p.taskId)),
      }))
  }, [data, filteredTasks, assigneeFilter])

  const assigneeOptions = useMemo(() => {
    const uids = new Set<number>()
    for (const tsk of allMergedTasks) {
      for (const u of tsk.assigneeIds) {
        if (u > 0) uids.add(u)
      }
    }
    return [
      { value: 'all', label: t('assigneeAll') },
      ...Array.from(uids)
        .sort((a, b) => a - b)
        .map((uid) => {
          const p = getCachedUserProfile(uid)
          return {
            value: String(uid),
            label: p?.nickname || `#${uid}`,
          }
        }),
    ]
  }, [allMergedTasks, t])

  const baselineOptions = useMemo(() => {
    const list = data?.baselines ?? []
    return [
      { value: '', label: t('baselineNone') },
      ...list.map((b) => ({
        value: b.id,
        label: `${t('baselinePrefix')}${b.name}`,
      })),
    ]
  }, [data, t])

  const pendingEditsList = useMemo(
    () => Array.from(pendingMap.values()),
    [pendingMap],
  )
  const pendingTaskIds = useMemo(
    () => new Set(pendingMap.keys()),
    [pendingMap],
  )

  const stageScheduleChange = useCallback(
    (task: TaskItem, newStartMs: number, newEndMs: number) => {
      const s = dayStartUtcMs(newStartMs)
      const e = Math.max(s, dayStartUtcMs(newEndMs))
      setPendingMap((prev) => {
        const next = new Map(prev)
        const existingOrig = next.get(task.taskId)
        const origStart = existingOrig
          ? existingOrig.oldStartAtMs
          : dayStartUtcMs(task.startAtMs)
        const origEnd = existingOrig
          ? existingOrig.oldEndAtMs
          : dayStartUtcMs(task.endAtMs)
        const wasUnscheduled = existingOrig
          ? existingOrig.wasUnscheduled
          : !task.scheduled

        if (!wasUnscheduled && s === origStart && e === origEnd) {
          next.delete(task.taskId)
        } else {
          next.set(task.taskId, {
            taskId: task.taskId,
            projectId: task.projectId,
            taskName: task.name,
            oldStartAtMs: origStart,
            oldEndAtMs: origEnd,
            newStartAtMs: s,
            newEndAtMs: e,
            wasUnscheduled,
          })
        }
        return next
      })
    },
    [],
  )

  const handleCascadeShift = useCallback(
    async (anchor: TaskItem, newStartMs: number, newEndMs: number) => {
      if (selectedProjectIds.length === 0) return
      // Ensure anchor change itself is staged first
      stageScheduleChange(anchor, newStartMs, newEndMs)
      try {
        const res = await computeCascadeShift({
          projectIds: selectedProjectIds,
          anchorTaskId: anchor.taskId,
          newStartAtMs: newStartMs,
          newEndAtMs: newEndMs,
          pendingOverrides: pendingEditsList.map((e) => ({
            taskId: e.taskId,
            startAtMs: e.newStartAtMs,
            endAtMs: e.newEndAtMs,
          })),
        })
        if (res.shifts.length === 0) {
          void showToast('info', t('cascadeNone'))
          return
        }
        setPendingMap((prev) => {
          const next = new Map(prev)
          for (const sh of res.shifts) {
            const existing = next.get(sh.taskId)
            next.set(sh.taskId, {
              taskId: sh.taskId,
              projectId: sh.projectId,
              taskName: sh.taskName,
              oldStartAtMs: existing ? existing.oldStartAtMs : sh.oldStartAtMs,
              oldEndAtMs: existing ? existing.oldEndAtMs : sh.oldEndAtMs,
              newStartAtMs: sh.newStartAtMs,
              newEndAtMs: sh.newEndAtMs,
              wasUnscheduled: existing ? existing.wasUnscheduled : false,
            })
          }
          return next
        })
        void showToast('success', t('cascadeApplied', { n: res.shifts.length }))
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Cascade calculation failed',
        )
      }
    },
    [selectedProjectIds, pendingEditsList, stageScheduleChange, t],
  )

  const handleCommitBatch = async () => {
    if (pendingEditsList.length === 0) return
    setCommitting(true)
    try {
      const payload = pendingEditsList.map((e) => ({
        taskId: e.taskId,
        startAtMs: e.newStartAtMs,
        endAtMs: e.newEndAtMs,
        startStr: formatDooTaskTimesStr(e.newStartAtMs, false),
        endStr: formatDooTaskTimesStr(e.newEndAtMs, true),
      }))
      const res = await batchScheduleTasks(payload)
      const succeededIds = new Set(
        res.results.filter((r) => r.ok).map((r) => r.taskId),
      )
      setPendingMap((prev) => {
        const next = new Map(prev)
        for (const id of succeededIds) next.delete(id)
        return next
      })
      if (res.failedCount === 0) {
        void showToast('success', t('saveSuccess', { n: res.updatedCount }))
      } else {
        void showToast(
          'warning',
          t('savePartial', { ok: res.updatedCount, fail: res.failedCount }),
        )
      }
      await loadGantt(selectedProjectIds, { refresh: true })
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Batch write-back failed',
      )
    } finally {
      setCommitting(false)
    }
  }

  const handleExportExcel = async () => {
    if (!data) return
    setExporting(true)
    try {
      await exportGanttWorkbook(data, locale)
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Export failed',
      )
    } finally {
      setExporting(false)
    }
  }

  const handleNewTask = async () => {
    const res = await openDooTaskAddTask({ name: '', content: '' })
    if (res === 'unsupported') {
      void showToast('info', t('standaloneHint'))
    }
  }

  const editingTask = useMemo(
    () =>
      editingTaskId !== null
        ? (allMergedTasks.find((x) => x.taskId === editingTaskId) ?? null)
        : null,
    [allMergedTasks, editingTaskId],
  )

  return (
    <div
      className={`flex h-full flex-col overflow-hidden ${
        embed ? 'bg-transparent' : 'bg-[var(--canvas)]'
      }`}
    >
      {/* Borderless transparent header aligned with DooTask host capsule */}
      {!hideHeader && (
        <header className="gt-header flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#4B7BF5' }}>
              <GanttChartSquare className="h-4 w-4" />
            </div>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </h1>

            {/* Desktop primary view tabs */}
            <div className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
              <button
                type="button"
                onClick={() => handleTabChange('gantt')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-all ${
                  tab === 'gantt'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <GanttChartSquare className="h-3.5 w-3.5" />
                <span>{t('tabGantt')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('members')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-all ${
                  tab === 'members'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>{t('tabMembers')}</span>
                {(data?.summary.conflictMembers ?? 0) > 0 && (
                  <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
                    <span>{data?.summary.conflictMembers}</span>
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Right actions: hide secondary buttons on narrow mobile (<640px) */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPmDrawerTab('milestones')
                setPmDrawerOpen(true)
              }}
              className="hidden h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] gt-hover-block hover:text-[var(--text)] sm:inline-flex"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              <span>{t('pmTools')}</span>
            </button>

            <button
              type="button"
              disabled={!data || exporting}
              onClick={() => void handleExportExcel()}
              className="hidden h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] gt-hover-block hover:text-[var(--text)] disabled:opacity-50 sm:inline-flex"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{exporting ? t('exporting') : t('exportExcel')}</span>
            </button>

            <button
              type="button"
              disabled={refreshing || selectedProjectIds.length === 0}
              onClick={() =>
                void loadGantt(selectedProjectIds, { refresh: true })
              }
              title={t('refresh')}
              className="hidden h-8 w-8 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] gt-hover-block hover:text-[var(--text)] disabled:opacity-50 sm:inline-flex"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => void handleNewTask()}
              className="inline-flex h-[var(--capsule-height,30px)] md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white gt-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('newTask')}</span>
              <span className="sm:hidden">{t('newTaskShort')}</span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile Primary Tabs Strip */}
      {!hideHeader && (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => handleTabChange('gantt')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-all ${
                tab === 'gantt'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-2)]'
              }`}
            >
              <GanttChartSquare className="h-3.5 w-3.5" />
              <span>{t('tabGantt')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('members')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-all ${
                tab === 'members'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-2)]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>{t('tabMembers')}</span>
              {(data?.summary.conflictMembers ?? 0) > 0 && (
                <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
                  <span>{data?.summary.conflictMembers}</span>
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Full-width Main Content: px-6 on desktop, 16px top spacing from header */}
      <main className="gt-safe-bottom flex min-h-0 flex-1 flex-col gap-3 px-4 pt-0 md:px-6 md:pt-4">
        {/* Upstream notice if degraded */}
        {upstreamHint && (
          <div className="flex shrink-0 items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2 text-xs text-[var(--warning-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1">{upstreamHint}</span>
          </div>
        )}

        {/* Filter & Zoom Control Strip (adaptive pill widths, gap-2, zero fixed-width wrappers) */}
        <div className="gt-no-scrollbar flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <ProjectMultiSelect
              projects={allProjects}
              selectedIds={selectedProjectIds}
              onChange={handleProjectSelectionChange}
            />

            <div className="relative min-w-[150px] flex-1 sm:w-48 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="gt-input with-icon !rounded-full !bg-[var(--block)]"
              />
            </div>

            <AppSelect
              variant="pill"
              value={statusFilter}
              onValueChange={(v) =>
                setStatusFilter(
                  v as 'all' | 'active' | 'overdue' | 'completed',
                )
              }
              options={[
                { value: 'all', label: t('statusAll') },
                { value: 'active', label: t('statusActive') },
                { value: 'overdue', label: t('statusOverdue') },
                { value: 'completed', label: t('statusCompleted') },
              ]}
            />

            <AppSelect
              variant="pill"
              value={assigneeFilter}
              onValueChange={setAssigneeFilter}
              options={assigneeOptions}
            />

            {(data?.baselines.length ?? 0) > 0 && (
              <AppSelect
                variant="pill"
                value={activeBaselineId}
                onValueChange={setActiveBaselineId}
                options={baselineOptions}
              />
            )}

            <button
              type="button"
              onClick={() => setShowCompleted((v) => !v)}
              className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                showCompleted
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)] gt-hover-block hover:text-[var(--text)]'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>{t('showCompleted')}</span>
            </button>

            {/* Mobile access to PM Tools & Export right inside filter bar */}
            <button
              type="button"
              onClick={() => {
                setPmDrawerTab('milestones')
                setPmDrawerOpen(true)
              }}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] gt-hover-block sm:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t('pmTools')}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 4-Scale Zoom Segmented Switch */}
            <div className="inline-flex h-10 md:h-8 items-center rounded-full bg-[var(--block)] p-0.5">
              {(['day', 'week', 'month', 'quarter'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => handleScaleChange(sc)}
                  className={`inline-flex h-full items-center justify-center whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-colors ${
                    scale === sc
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {sc === 'day'
                    ? t('scaleDay')
                    : sc === 'week'
                      ? t('scaleWeek')
                      : sc === 'month'
                        ? t('scaleMonth')
                        : t('scaleQuarter')}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => timelineRef.current?.scrollToToday()}
              className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] gt-hover-block hover:text-[var(--text)] whitespace-nowrap"
            >
              <CalendarCheck2 className="h-3.5 w-3.5" />
              <span>{t('today')}</span>
            </button>

            <button
              type="button"
              onClick={() => setHighlightCpm((v) => !v)}
              className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                highlightCpm
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)] gt-hover-block hover:text-[var(--text)]'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              <span>{t('criticalPath')}</span>
            </button>
          </div>
        </div>

        {/* Main Workspace Canvas */}
        {booting && !data ? (
          <div className="flex flex-1 items-center justify-center rounded-2xl bg-[var(--block)]">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
          </div>
        ) : allProjects.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
            <FolderKanban className="h-10 w-10 text-[var(--text-4)]" />
            <div className="text-sm font-semibold text-[var(--text)]">
              {t('noProjectsFound')}
            </div>
            <p className="max-w-md text-xs text-[var(--text-3)]">
              {t('noProjectsHint')}
            </p>
          </div>
        ) : (
          <>
            <GanttTimeline
              ref={timelineRef}
              mode={tab}
              scale={scale}
              projects={data?.projects ?? []}
              columns={data?.columns ?? []}
              tasks={filteredTasks}
              dependencies={data?.dependencies ?? []}
              milestones={data?.milestones ?? []}
              memberSchedules={filteredMemberSchedules}
              highlightCriticalPath={highlightCpm}
              pendingTaskIds={pendingTaskIds}
              onBarDateChange={stageScheduleChange}
              onSelectTask={(tsk) => setEditingTaskId(tsk.taskId)}
              onSelectMilestone={() => {
                setPmDrawerTab('milestones')
                setPmDrawerOpen(true)
              }}
            />

            {/* Collapsible Bottom Unscheduled Task Pool */}
            <UnscheduledPool
              tasks={mergedUnscheduledTasks}
              projects={data?.projects ?? []}
              onQuickSchedule={stageScheduleChange}
            />
          </>
        )}
      </main>

      {/* Pending Schedule Changes Queue & Batch Write-Back Bar */}
      <PendingChangesBar
        edits={pendingEditsList}
        saving={committing}
        onUndoOne={(tid) =>
          setPendingMap((prev) => {
            const next = new Map(prev)
            next.delete(tid)
            return next
          })
        }
        onUndoAll={() => setPendingMap(new Map())}
        onCommit={() => void handleCommitBatch()}
        onCascadeFromEdit={(ed) => {
          const found = allMergedTasks.find((x) => x.taskId === ed.taskId)
          if (found) {
            void handleCascadeShift(found, ed.newStartAtMs, ed.newEndAtMs)
          }
        }}
      />

      {/* Precision Task Schedule & Dependency Slide-over Drawer */}
      <TaskScheduleDrawer
        task={editingTask}
        allTasks={allMergedTasks}
        dependencies={data?.dependencies ?? []}
        onClose={() => setEditingTaskId(null)}
        onStageDateChange={stageScheduleChange}
        onCascadeShift={handleCascadeShift}
        onDependenciesChanged={async () => {
          await loadGantt(selectedProjectIds, { refresh: false })
        }}
      />

      {/* PM Advanced Tools Drawer (Milestones / Baselines / Read-Only Shares) */}
      <PmManageDrawer
        open={pmDrawerOpen}
        initialTab={pmDrawerTab}
        projects={allProjects}
        selectedProjectIds={selectedProjectIds}
        milestones={data?.milestones ?? []}
        baselines={data?.baselines ?? []}
        activeBaselineId={activeBaselineId}
        baselineSummary={data?.baselineSummary ?? null}
        onClose={() => setPmDrawerOpen(false)}
        onSelectBaseline={setActiveBaselineId}
        onDataMutated={async () => {
          await loadGantt(selectedProjectIds, { refresh: false })
        }}
      />
    </div>
  )
}
