import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Diamond,
  ExternalLink,
  Flame,
  FolderKanban,
  Layers,
} from 'lucide-react'
import { UserAvatar } from '#/components/UserAvatar'
import { openDooTaskTask } from '#/lib/dootask'
import {
  DAY_MS,
  barGeometry,
  buildDependencyPath,
  buildTimelineHeaders,
  computeTimelineRange,
  dayStartUtcMs,
  durationDaysInclusive,
  formatShortMdUtc,
  msToX,
  projectAccentColor,
  todayUtcMs,
} from '#/lib/gantt-utils'
import { useI18n } from '#/lib/i18n'
import type {
  ColumnItem,
  DependencyItem,
  MemberSwimlane,
  MilestoneItem,
  ProjectItem,
  TaskItem,
  ViewTab,
  ZoomScale,
} from '#/lib/types'

export interface GanttTimelineHandle {
  scrollToToday: () => void
}

export interface GanttTimelineProps {
  mode: ViewTab
  scale: ZoomScale
  projects: Array<ProjectItem>
  columns: Array<ColumnItem>
  tasks: Array<TaskItem>
  dependencies: Array<DependencyItem>
  milestones: Array<MilestoneItem>
  memberSchedules: Array<MemberSwimlane>
  highlightCriticalPath: boolean
  pendingTaskIds: Set<number>
  readonly?: boolean
  onBarDateChange: (task: TaskItem, newStartMs: number, newEndMs: number) => void
  onSelectTask: (task: TaskItem) => void
  onSelectMilestone?: (milestone: MilestoneItem) => void
}

const ROW_HEIGHT = 44
const PROJECT_ROW_HEIGHT = 38
const COLUMN_ROW_HEIGHT = 34
const MEMBER_SUBLANE_HEIGHT = 34
const MEMBER_MIN_HEIGHT = 56
const HEADER_HEIGHT = 54

type TreeRow =
  | { kind: 'project'; key: string; project: ProjectItem; height: number }
  | {
      kind: 'column'
      key: string
      projectId: number
      columnId: number
      name: string
      count: number
      height: number
    }
  | {
      kind: 'task'
      key: string
      task: TaskItem
      depth: number
      hasChildren: boolean
      height: number
    }

interface DragState {
  task: TaskItem
  kind: 'move' | 'resize-left' | 'resize-right'
  originClientX: number
  origStartMs: number
  origEndMs: number
  deltaDays: number
  moved: boolean
}

export const GanttTimeline = forwardRef<GanttTimelineHandle, GanttTimelineProps>(
  function GanttTimeline(
    {
      mode,
      scale,
      projects,
      columns,
      tasks,
      dependencies,
      milestones,
      memberSchedules,
      highlightCriticalPath,
      pendingTaskIds,
      readonly = false,
      onBarDateChange,
      onSelectTask,
      onSelectMilestone,
    },
    ref,
  ) {
    const { locale, t } = useI18n()
    const scrollRef = useRef<HTMLDivElement | null>(null)
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
    const [drag, setDrag] = useState<DragState | null>(null)
    const dragRef = useRef<DragState | null>(null)
    dragRef.current = drag

    const range = useMemo(
      () => computeTimelineRange(tasks, milestones, scale),
      [tasks, milestones, scale],
    )
    const { topTicks, subTicks } = useMemo(
      () => buildTimelineHeaders(range, scale, locale),
      [range, scale, locale],
    )

    const todayX = useMemo(() => {
      const x = msToX(todayUtcMs(), range)
      return x >= 0 && x <= range.totalWidth ? x + range.dayWidth / 2 : -1
    }, [range])

    const scrollToToday = () => {
      const el = scrollRef.current
      if (!el || todayX < 0) return
      const targetLeft = Math.max(0, todayX - el.clientWidth * 0.35)
      el.scrollTo({ left: targetLeft, behavior: 'smooth' })
    }

    useImperativeHandle(ref, () => ({ scrollToToday }), [todayX])

    // Scroll near today on initial load or scale change
    const didInitialScrollRef = useRef(false)
    useEffect(() => {
      const el = scrollRef.current
      if (!el || todayX < 0) return
      if (!didInitialScrollRef.current) {
        didInitialScrollRef.current = true
        el.scrollLeft = Math.max(0, todayX - Math.min(el.clientWidth * 0.3, 220))
      }
    }, [todayX])

    // Pointer drag handlers for move / resize-left / resize-right
    useEffect(() => {
      if (!drag) return
      const onPointerMove = (e: PointerEvent) => {
        const cur = dragRef.current
        if (!cur) return
        const dx = e.clientX - cur.originClientX
        const rawDays = Math.round(dx / range.dayWidth)
        const moved = cur.moved || Math.abs(dx) > 4
        if (rawDays !== cur.deltaDays || moved !== cur.moved) {
          setDrag({ ...cur, deltaDays: rawDays, moved })
        }
      }
      const onPointerUp = () => {
        const cur = dragRef.current
        setDrag(null)
        if (!cur) return
        if (!cur.moved) {
          onSelectTask(cur.task)
          return
        }
        if (cur.deltaDays === 0) return
        const { nextStart, nextEnd } = computeDraggedDates(cur)
        if (nextStart !== cur.origStartMs || nextEnd !== cur.origEndMs) {
          onBarDateChange(cur.task, nextStart, nextEnd)
        }
      }
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerUp)
      return () => {
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onPointerUp)
      }
    }, [Boolean(drag), range.dayWidth, onBarDateChange, onSelectTask])

    const startDrag = (
      e: React.PointerEvent,
      task: TaskItem,
      kind: 'move' | 'resize-left' | 'resize-right',
    ) => {
      if (e.button !== 0) return
      if (readonly) {
        onSelectTask(task)
        return
      }
      e.stopPropagation()
      setDrag({
        task,
        kind,
        originClientX: e.clientX,
        origStartMs: dayStartUtcMs(task.startAtMs),
        origEndMs: dayStartUtcMs(task.endAtMs),
        deltaDays: 0,
        moved: false,
      })
    }

    const toggleCollapse = (key: string) => {
      setCollapsed((prev) => {
        const next = new Set(prev)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
    }

    const taskById = useMemo(
      () => new Map(tasks.map((item) => [item.taskId, item])),
      [tasks],
    )

    // ---- Build Task Tree Rows ----
    const treeRows = useMemo<Array<TreeRow>>(() => {
      if (mode !== 'gantt') return []
      const rows: Array<TreeRow> = []
      const colsByProj = new Map<number, Array<ColumnItem>>()
      for (const c of columns) {
        const arr = colsByProj.get(c.projectId) ?? []
        arr.push(c)
        colsByProj.set(c.projectId, arr)
      }

      const tasksByProj = new Map<number, Array<TaskItem>>()
      for (const tsk of tasks) {
        const arr = tasksByProj.get(tsk.projectId) ?? []
        arr.push(tsk)
        tasksByProj.set(tsk.projectId, arr)
      }

      for (const proj of projects) {
        const pKey = `p:${proj.projectId}`
        rows.push({
          kind: 'project',
          key: pKey,
          project: proj,
          height: PROJECT_ROW_HEIGHT,
        })
        if (collapsed.has(pKey)) continue

        const projTasks = tasksByProj.get(proj.projectId) ?? []
        const childrenByParent = new Map<number, Array<TaskItem>>()
        const projTaskIds = new Set(projTasks.map((x) => x.taskId))
        for (const tsk of projTasks) {
          if (tsk.parentId > 0 && projTaskIds.has(tsk.parentId)) {
            const arr = childrenByParent.get(tsk.parentId) ?? []
            arr.push(tsk)
            childrenByParent.set(tsk.parentId, arr)
          }
        }
        const rootTasks = projTasks.filter(
          (tsk) => !(tsk.parentId > 0 && projTaskIds.has(tsk.parentId)),
        )

        const projCols = colsByProj.get(proj.projectId) ?? []
        const colIdsSeen = new Set<number>()
        const grouped: Array<{ id: number; name: string; items: Array<TaskItem> }> =
          []
        for (const c of projCols) {
          colIdsSeen.add(c.columnId)
          const items = rootTasks.filter((x) => x.columnId === c.columnId)
          if (items.length > 0) {
            grouped.push({ id: c.columnId, name: c.name, items })
          }
        }
        const leftovers = rootTasks.filter((x) => !colIdsSeen.has(x.columnId))
        if (leftovers.length > 0) {
          const byName = new Map<number, Array<TaskItem>>()
          for (const item of leftovers) {
            const arr = byName.get(item.columnId) ?? []
            arr.push(item)
            byName.set(item.columnId, arr)
          }
          for (const [cid, items] of byName.entries()) {
            grouped.push({
              id: cid,
              name: items[0]?.columnName || `#${cid}`,
              items,
            })
          }
        }

        const pushTaskSubtree = (tsk: TaskItem, depth: number) => {
          const subs = childrenByParent.get(tsk.taskId) ?? []
          const tKey = `t:${tsk.taskId}`
          rows.push({
            kind: 'task',
            key: tKey,
            task: tsk,
            depth,
            hasChildren: subs.length > 0,
            height: ROW_HEIGHT,
          })
          if (subs.length > 0 && !collapsed.has(tKey)) {
            for (const child of subs) {
              pushTaskSubtree(child, depth + 1)
            }
          }
        }

        for (const g of grouped) {
          const cKey = `c:${proj.projectId}:${g.id}`
          rows.push({
            kind: 'column',
            key: cKey,
            projectId: proj.projectId,
            columnId: g.id,
            name: g.name,
            count: g.items.length,
            height: COLUMN_ROW_HEIGHT,
          })
          if (collapsed.has(cKey)) continue
          for (const root of g.items) {
            pushTaskSubtree(root, 0)
          }
        }
      }
      return rows
    }, [mode, projects, columns, tasks, collapsed])

    // Compute row vertical offsets + bar coordinates for SVG dependency curves
    const { totalBodyHeight, taskRowGeometry, projectRowTopMap } = useMemo(() => {
      let y = 0
      const geom = new Map<
        number,
        { left: number; width: number; centerY: number }
      >()
      const projTop = new Map<number, { top: number; height: number }>()

      if (mode === 'gantt') {
        for (const r of treeRows) {
          if (r.kind === 'project') {
            projTop.set(r.project.projectId, { top: y, height: r.height })
          } else if (r.kind === 'task') {
            const eff = getEffectiveDates(r.task, drag)
            const g = barGeometry(eff.startMs, eff.endMs, range)
            geom.set(r.task.taskId, {
              left: g.left,
              width: g.width,
              centerY: y + r.height / 2,
            })
          }
          y += r.height
        }
      } else {
        for (const m of memberSchedules) {
          const h = Math.max(
            MEMBER_MIN_HEIGHT,
            m.laneCount * MEMBER_SUBLANE_HEIGHT + 16,
          )
          y += h
        }
      }
      return {
        totalBodyHeight: Math.max(y, 180),
        taskRowGeometry: geom,
        projectRowTopMap: projTop,
      }
    }, [mode, treeRows, memberSchedules, drag, range])

    // Weekend bands for day/week scales
    const weekendBands = useMemo(() => {
      if (scale !== 'day' && scale !== 'week') return []
      const bands: Array<{ left: number; width: number; key: string }> = []
      for (let i = 0; i < range.totalDays; i++) {
        const ms = range.startMs + i * DAY_MS
        const dow = new Date(ms).getUTCDay()
        if (dow === 0 || dow === 6) {
          bands.push({
            key: `wk-${i}`,
            left: i * range.dayWidth,
            width: range.dayWidth,
          })
        }
      }
      return bands
    }, [range, scale])

    const leftColWidthClass = 'w-[220px] sm:w-[270px] lg:w-[310px]'

    const isEmpty =
      mode === 'gantt' ? tasks.length === 0 : memberSchedules.length === 0

    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
        {isEmpty ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            <CalendarClock className="h-10 w-10 text-[var(--text-4)]" />
            <p className="max-w-md text-xs text-[var(--text-3)]">
              {t('emptyTimelineHint')}
            </p>
          </div>
        ) : (
          <div
            ref={scrollRef}
            className="relative min-h-0 flex-1 overflow-auto select-none"
          >
            <div
              className="relative flex min-w-max flex-col"
              style={{ width: `calc(${range.totalWidth}px + 310px)` }}
            >
              {/* Sticky Timeline Header */}
              <div
                className="sticky top-0 z-30 flex border-b border-[var(--separator)] bg-[var(--block)]"
                style={{ height: HEADER_HEIGHT }}
              >
                {/* Top-Left Corner Header */}
                <div
                  className={`${leftColWidthClass} sticky left-0 z-40 flex shrink-0 items-center justify-between border-r border-[var(--separator)] bg-[var(--block)] px-3.5 text-xs font-semibold text-[var(--text-2)]`}
                >
                  <span className="truncate">
                    {mode === 'gantt' ? t('colTaskTree') : t('colMemberLane')}
                  </span>
                  <span className="text-[11px] font-normal tabular-nums text-[var(--text-3)]">
                    {mode === 'gantt' ? tasks.length : memberSchedules.length}
                  </span>
                </div>

                {/* Right Timeline Ticks */}
                <div
                  className="relative shrink-0 bg-[var(--block)]"
                  style={{ width: range.totalWidth, height: HEADER_HEIGHT }}
                >
                  {/* Top group ticks (Month / Quarter) */}
                  <div className="relative h-[26px] border-b border-[var(--separator)]">
                    {topTicks.map((tk) => (
                      <div
                        key={tk.key}
                        className="absolute top-0 flex h-full items-center border-r border-[var(--separator)] px-2 text-[11px] font-semibold text-[var(--text-2)]"
                        style={{ left: tk.left, width: tk.width }}
                      >
                        <span className="truncate">{tk.label}</span>
                      </div>
                    ))}
                  </div>
                  {/* Sub ticks (Day / Week / Month) */}
                  <div className="relative h-[28px]">
                    {subTicks.map((tk) => (
                      <div
                        key={tk.key}
                        className={`absolute top-0 flex h-full items-center justify-center border-r border-[var(--separator)] text-[10px] tabular-nums ${
                          tk.isToday
                            ? 'bg-[var(--danger-soft)] font-bold text-[var(--danger-text)]'
                            : tk.isWeekend
                              ? 'bg-[var(--weekend-bg)] text-[var(--text-3)]'
                              : 'text-[var(--text-3)]'
                        }`}
                        style={{ left: tk.left, width: tk.width }}
                      >
                        <span className="truncate px-0.5">{tk.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Body Rows + Right Canvas Overlay */}
              <div className="relative flex">
                {/* Left Sticky Column */}
                <div
                  className={`${leftColWidthClass} sticky left-0 z-20 shrink-0 border-r border-[var(--separator)] bg-[var(--block)]`}
                >
                  {mode === 'gantt'
                    ? treeRows.map((row) => {
                        if (row.kind === 'project') {
                          const isCol = collapsed.has(row.key)
                          const accent = projectAccentColor(
                            row.project.projectId,
                          )
                          return (
                            <div
                              key={row.key}
                              style={{ height: row.height }}
                              className="flex items-center gap-2 border-b border-[var(--separator)] bg-[var(--block-2)] px-3"
                            >
                              <button
                                type="button"
                                onClick={() => toggleCollapse(row.key)}
                                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-3)] gt-hover-fill"
                              >
                                {isCol ? (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <FolderKanban
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: accent }}
                              />
                              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text)]">
                                {row.project.name}
                              </span>
                            </div>
                          )
                        }

                        if (row.kind === 'column') {
                          const isCol = collapsed.has(row.key)
                          return (
                            <div
                              key={row.key}
                              style={{ height: row.height }}
                              className="flex items-center gap-1.5 border-b border-[var(--separator)] bg-[var(--block)] pr-3 pl-6 text-[11px] font-medium text-[var(--text-2)]"
                            >
                              <button
                                type="button"
                                onClick={() => toggleCollapse(row.key)}
                                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-3)] gt-hover-fill"
                              >
                                {isCol ? (
                                  <ChevronRight className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                              <Layers className="h-3 w-3 shrink-0 text-[var(--text-3)]" />
                              <span className="truncate">{row.name}</span>
                              <span className="ml-auto shrink-0 tabular-nums text-[10px] text-[var(--text-3)]">
                                {row.count}
                              </span>
                            </div>
                          )
                        }

                        const tsk = row.task
                        const isCol = collapsed.has(row.key)
                        const isPending = pendingTaskIds.has(tsk.taskId)
                        return (
                          <div
                            key={row.key}
                            style={{
                              height: row.height,
                              paddingLeft: `${28 + row.depth * 14}px`,
                            }}
                            className="group flex items-center gap-1.5 border-b border-[var(--separator)] bg-[var(--block)] pr-2 transition-colors gt-hover-block"
                          >
                            {row.hasChildren ? (
                              <button
                                type="button"
                                onClick={() => toggleCollapse(row.key)}
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-3)] gt-hover-fill"
                              >
                                {isCol ? (
                                  <ChevronRight className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                            ) : (
                              <span className="w-4 shrink-0" />
                            )}

                            {tsk.completed ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
                            ) : tsk.overdue ? (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                            ) : (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor:
                                    tsk.pColor ||
                                    projectAccentColor(tsk.projectId),
                                }}
                              />
                            )}

                            <button
                              type="button"
                              onClick={() => onSelectTask(tsk)}
                              title={tsk.name}
                              className={`min-w-0 flex-1 truncate text-left text-xs transition-colors hover:text-[var(--primary-text)] ${
                                tsk.completed
                                  ? 'text-[var(--text-3)] line-through'
                                  : 'font-medium text-[var(--text)]'
                              }`}
                            >
                              {tsk.name}
                            </button>

                            {isPending && (
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--warning)]" />
                            )}

                            {highlightCriticalPath && tsk.isCritical && (
                              <Flame className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                            )}

                            {tsk.assigneeIds[0] > 0 && (
                              <UserAvatar
                                userid={tsk.assigneeIds[0]}
                                size="xs"
                                clickable={!readonly}
                              />
                            )}

                            {!readonly && (
                              <button
                                type="button"
                                title={t('openInDooTask')}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void openDooTaskTask(tsk.taskId)
                                }}
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-3)] opacity-0 pointer-events-none transition-opacity gt-hover-fill hover:text-[var(--text)] group-hover:opacity-100 group-hover:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )
                      })
                    : memberSchedules.map((lane) => {
                        const h = Math.max(
                          MEMBER_MIN_HEIGHT,
                          lane.laneCount * MEMBER_SUBLANE_HEIGHT + 16,
                        )
                        return (
                          <div
                            key={`m-${lane.userid}`}
                            style={{ height: h }}
                            className="flex flex-col justify-start gap-1.5 border-b border-[var(--separator)] bg-[var(--block)] px-3 py-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <UserAvatar
                                userid={lane.userid}
                                size="sm"
                                showName
                                clickable={!readonly}
                                className="min-w-0 flex-1"
                              />
                              <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--text-2)]">
                                {lane.saturationPct}%
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {lane.hasConflict ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)] whitespace-nowrap">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  <span>
                                    {t('conflictBadge', {
                                      n: lane.maxParallel,
                                    })}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-[11px] text-[var(--text-3)]">
                                  {t('activeTasksCount', {
                                    n: lane.activeTasks,
                                  })}
                                </span>
                              )}
                              {lane.conflictDays > 0 && (
                                <span className="text-[10px] text-[var(--danger-text)]">
                                  {t('conflictDays', { n: lane.conflictDays })}
                                </span>
                              )}
                            </div>

                            {/* Saturation mini bar */}
                            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.min(100, lane.saturationPct)}%`,
                                  backgroundColor: lane.hasConflict
                                    ? 'var(--danger)'
                                    : lane.saturationPct >= 80
                                      ? 'var(--warning)'
                                      : 'var(--brand)',
                                }}
                              />
                            </div>
                          </div>
                        )
                      })}
                </div>

                {/* Right Timeline Grid & Bars */}
                <div
                  className="relative shrink-0"
                  style={{ width: range.totalWidth, minHeight: totalBodyHeight }}
                >
                  {/* Weekend shading columns */}
                  {weekendBands.map((b) => (
                    <div
                      key={b.key}
                      className="pointer-events-none absolute top-0 bottom-0 bg-[var(--weekend-bg)]"
                      style={{ left: b.left, width: b.width }}
                    />
                  ))}

                  {/* Vertical grid lines */}
                  {subTicks.map((tk) => (
                    <div
                      key={`gl-${tk.key}`}
                      className="pointer-events-none absolute top-0 bottom-0 border-r border-[var(--separator)]/60"
                      style={{ left: tk.left + tk.width }}
                    />
                  ))}

                  {/* Today Red Vertical Line */}
                  {todayX >= 0 && (
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 z-10 w-[1.5px] bg-[var(--danger)]"
                      style={{ left: todayX }}
                    />
                  )}

                  {/* Mode 1: Task Tree Rows */}
                  {mode === 'gantt' &&
                    treeRows.map((row) => {
                      if (row.kind === 'project') {
                        return (
                          <div
                            key={`tr-${row.key}`}
                            style={{ height: row.height }}
                            className="relative border-b border-[var(--separator)] bg-[var(--block-2)]/65"
                          />
                        )
                      }
                      if (row.kind === 'column') {
                        return (
                          <div
                            key={`tr-${row.key}`}
                            style={{ height: row.height }}
                            className="relative border-b border-[var(--separator)]"
                          />
                        )
                      }

                      const tsk = row.task
                      const eff = getEffectiveDates(tsk, drag)
                      const { left, width } = barGeometry(
                        eff.startMs,
                        eff.endMs,
                        range,
                      )
                      const isDraggingThis = drag?.task.taskId === tsk.taskId
                      const isPending = pendingTaskIds.has(tsk.taskId)
                      const accent = projectAccentColor(tsk.projectId)
                      const barColor = tsk.completed
                        ? 'var(--brand)'
                        : tsk.overdue
                          ? 'var(--danger)'
                          : highlightCriticalPath && tsk.isCritical
                            ? '#e04f3e'
                            : accent

                      const baselineGeom = tsk.baseline
                        ? barGeometry(
                            tsk.baseline.baselineStartAtMs,
                            tsk.baseline.baselineEndAtMs,
                            range,
                          )
                        : null

                      const dur = durationDaysInclusive(eff.startMs, eff.endMs)

                      return (
                        <div
                          key={`tr-${row.key}`}
                          style={{ height: row.height }}
                          className="relative border-b border-[var(--separator)]"
                        >
                          {/* Baseline grey underlay bar */}
                          {baselineGeom && (
                            <div
                              className="pointer-events-none absolute bottom-[3px] h-[5px] rounded-full"
                              style={{
                                left: baselineGeom.left,
                                width: baselineGeom.width,
                                backgroundColor: 'var(--baseline-bar)',
                              }}
                              title={`${tsk.baseline?.baselineStartDate} ~ ${tsk.baseline?.baselineEndDate}`}
                            />
                          )}

                          {/* Interactive Gantt Task Bar */}
                          <div
                            onPointerDown={(e) => startDrag(e, tsk, 'move')}
                            className={`group/bar absolute top-[7px] z-[5] flex h-[26px] items-center rounded-lg px-2 text-[11px] font-medium text-white shadow-xs transition-shadow ${
                              readonly ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                            } ${
                              isDraggingThis
                                ? 'z-20 ring-2 ring-[var(--text)]/40 shadow-md'
                                : isPending
                                  ? 'ring-2 ring-[var(--warning)]'
                                  : highlightCriticalPath && tsk.isCritical
                                    ? 'ring-2 ring-[var(--danger)]/75'
                                    : ''
                            }`}
                            style={{
                              left,
                              width,
                              backgroundColor: barColor,
                              opacity: tsk.completed ? 0.65 : 1,
                            }}
                            title={`${tsk.name} (${formatShortMdUtc(eff.startMs)} - ${formatShortMdUtc(eff.endMs)}, ${t('daysUnit', { n: dur })})`}
                          >
                            {/* Left resize handle */}
                            {!readonly && (
                              <div
                                onPointerDown={(e) =>
                                  startDrag(e, tsk, 'resize-left')
                                }
                                className="absolute top-0 bottom-0 left-0 w-2.5 cursor-ew-resize rounded-l-lg hover:bg-black/20"
                              />
                            )}

                            <span className="truncate leading-none">
                              {width >= 60 ? tsk.name : ''}
                            </span>

                            {/* Right resize handle */}
                            {!readonly && (
                              <div
                                onPointerDown={(e) =>
                                  startDrag(e, tsk, 'resize-right')
                                }
                                className="absolute top-0 right-0 bottom-0 w-2.5 cursor-ew-resize rounded-r-lg hover:bg-black/20"
                              />
                            )}
                          </div>

                          {/* Right-side compact date + baseline variance label */}
                          <div
                            className="pointer-events-none absolute top-[11px] z-[4] flex items-center gap-1.5 whitespace-nowrap text-[10px] text-[var(--text-3)]"
                            style={{ left: left + width + 6 }}
                          >
                            <span>
                              {formatShortMdUtc(eff.startMs)}–
                              {formatShortMdUtc(eff.endMs)}
                            </span>
                            {tsk.baseline && tsk.baseline.endDeltaDays !== 0 && (
                              <span
                                className={`rounded px-1 py-0.5 font-semibold tabular-nums ${
                                  tsk.baseline.endDeltaDays > 0
                                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                    : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                }`}
                              >
                                {tsk.baseline.endDeltaDays > 0
                                  ? t('delayDays', {
                                      n: tsk.baseline.endDeltaDays,
                                    })
                                  : t('aheadDays', {
                                      n: tsk.baseline.endDeltaDays,
                                    })}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}

                  {/* Milestone Diamond Markers on Project Header Rows */}
                  {mode === 'gantt' &&
                    milestones.map((ms) => {
                      const pPos = projectRowTopMap.get(ms.projectId)
                      if (!pPos || ms.targetDateMs <= 0) return null
                      const x =
                        msToX(ms.targetDateMs, range) + range.dayWidth / 2
                      if (x < 0 || x > range.totalWidth) return null
                      return (
                        <button
                          key={ms.id}
                          type="button"
                          onClick={() => onSelectMilestone?.(ms)}
                          title={`${ms.title} (${ms.targetDate})`}
                          className="absolute z-15 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full bg-[var(--block)]/95 px-2 py-0.5 text-[10px] font-semibold text-[var(--text)] shadow-xs ring-1 ring-[var(--separator)] transition-transform hover:scale-105"
                          style={{
                            left: x,
                            top: pPos.top + pPos.height / 2,
                          }}
                        >
                          <Diamond
                            className="h-3 w-3 shrink-0 fill-current"
                            style={{
                              color:
                                ms.status === 'delayed'
                                  ? 'var(--danger)'
                                  : ms.color || 'var(--brand)',
                            }}
                          />
                          <span className="max-w-[110px] truncate">
                            {ms.title}
                          </span>
                        </button>
                      )
                    })}

                  {/* SVG Bezier Dependency Arrows Layer */}
                  {mode === 'gantt' && dependencies.length > 0 && (
                    <svg
                      className="pointer-events-none absolute inset-0 z-[6]"
                      width={range.totalWidth}
                      height={totalBodyHeight}
                    >
                      <defs>
                        <marker
                          id="gt-arrow-normal"
                          viewBox="0 0 10 10"
                          refX="8"
                          refY="5"
                          markerWidth="6"
                          markerHeight="6"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#8f959e" />
                        </marker>
                        <marker
                          id="gt-arrow-critical"
                          viewBox="0 0 10 10"
                          refX="8"
                          refY="5"
                          markerWidth="6"
                          markerHeight="6"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#f04a4a" />
                        </marker>
                      </defs>
                      {dependencies.map((dep) => {
                        const from = taskRowGeometry.get(dep.predecessorTaskId)
                        const to = taskRowGeometry.get(dep.successorTaskId)
                        if (!from || !to) return null
                        const d = buildDependencyPath(from, to, dep.depType)
                        const isCrit = highlightCriticalPath && dep.isCritical
                        return (
                          <path
                            key={dep.id}
                            d={d}
                            fill="none"
                            stroke={isCrit ? '#f04a4a' : '#8f959e'}
                            strokeWidth={isCrit ? 2 : 1.4}
                            strokeOpacity={isCrit ? 0.9 : 0.7}
                            markerEnd={
                              isCrit
                                ? 'url(#gt-arrow-critical)'
                                : 'url(#gt-arrow-normal)'
                            }
                          />
                        )
                      })}
                    </svg>
                  )}

                  {/* Mode 2: Member Resource Swimlanes */}
                  {mode === 'members' &&
                    memberSchedules.map((lane) => {
                      const h = Math.max(
                        MEMBER_MIN_HEIGHT,
                        lane.laneCount * MEMBER_SUBLANE_HEIGHT + 16,
                      )
                      return (
                        <div
                          key={`mr-${lane.userid}`}
                          style={{ height: h }}
                          className="relative border-b border-[var(--separator)]"
                        >
                          {/* Conflict date band highlights */}
                          {lane.conflicts.map((seg, idx) => {
                            const g = barGeometry(
                              seg.startAtMs,
                              seg.endAtMs,
                              range,
                            )
                            return (
                              <div
                                key={`cf-${lane.userid}-${idx}`}
                                className="pointer-events-none absolute top-0 bottom-0 bg-[var(--conflict-bg)]"
                                style={{ left: g.left, width: g.width }}
                                title={`${seg.startDate} ~ ${seg.endDate} (${seg.parallelCount})`}
                              />
                            )
                          })}

                          {/* Stacked sub-lane task bars */}
                          {lane.placements.map((pl) => {
                            const tsk = taskById.get(pl.taskId)
                            if (!tsk) return null
                            const eff = getEffectiveDates(tsk, drag)
                            const { left, width } = barGeometry(
                              eff.startMs,
                              eff.endMs,
                              range,
                            )
                            const top = 8 + pl.laneIndex * MEMBER_SUBLANE_HEIGHT
                            const isPending = pendingTaskIds.has(tsk.taskId)
                            const barColor = pl.hasConflict
                              ? 'var(--danger)'
                              : tsk.overdue
                                ? 'var(--warning)'
                                : projectAccentColor(tsk.projectId)

                            return (
                              <div
                                key={`mp-${lane.userid}-${pl.taskId}`}
                                onPointerDown={(e) =>
                                  startDrag(e, tsk, 'move')
                                }
                                style={{
                                  top,
                                  left,
                                  width,
                                  backgroundColor: barColor,
                                }}
                                title={`${tsk.name} (${formatShortMdUtc(eff.startMs)} - ${formatShortMdUtc(eff.endMs)})`}
                                className={`absolute z-[5] flex h-[26px] items-center rounded-lg px-2 text-[11px] font-medium text-white shadow-xs ${
                                  readonly
                                    ? 'cursor-pointer'
                                    : 'cursor-grab active:cursor-grabbing'
                                } ${isPending ? 'ring-2 ring-[var(--warning)]' : ''}`}
                              >
                                {!readonly && (
                                  <div
                                    onPointerDown={(e) =>
                                      startDrag(e, tsk, 'resize-left')
                                    }
                                    className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize rounded-l-lg hover:bg-black/20"
                                  />
                                )}
                                <span className="truncate leading-none">
                                  {width >= 48 ? tsk.name : ''}
                                </span>
                                {!readonly && (
                                  <div
                                    onPointerDown={(e) =>
                                      startDrag(e, tsk, 'resize-right')
                                    }
                                    className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize rounded-r-lg hover:bg-black/20"
                                  />
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )
                    })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  },
)

function computeDraggedDates(cur: DragState): {
  nextStart: number
  nextEnd: number
} {
  const deltaMs = cur.deltaDays * DAY_MS
  if (cur.kind === 'move') {
    return {
      nextStart: cur.origStartMs + deltaMs,
      nextEnd: cur.origEndMs + deltaMs,
    }
  }
  if (cur.kind === 'resize-left') {
    const candidate = cur.origStartMs + deltaMs
    return {
      nextStart: Math.min(candidate, cur.origEndMs),
      nextEnd: cur.origEndMs,
    }
  }
  const candidate = cur.origEndMs + deltaMs
  return {
    nextStart: cur.origStartMs,
    nextEnd: Math.max(cur.origStartMs, candidate),
  }
}

function getEffectiveDates(
  task: TaskItem,
  drag: DragState | null,
): { startMs: number; endMs: number } {
  if (drag && drag.task.taskId === task.taskId && drag.deltaDays !== 0) {
    const res = computeDraggedDates(drag)
    return { startMs: res.nextStart, endMs: res.nextEnd }
  }
  return { startMs: task.startAtMs, endMs: task.endAtMs }
}
