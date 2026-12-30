import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react'
import { AnimatedModal } from '@/components/AnimatedModal'
import { UserChip } from '@/components/UserChip'
import { api } from '@/lib/api'
import { swrCache } from '@/lib/swr-cache'
import {
  addDaysYmd,
  getIsoWeekday,
  getMonthGridRange,
  getWeekStart,
  isWeekendYmd,
  listWeekDates,
  todayYmd,
} from '@/lib/dates'
import { downloadDooTaskFile, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useHydrateUsers } from '@/lib/user-profiles'
import type {
  AuthUser,
  CurrentOncallEntry,
  DutyAssignment,
  ScheduleGroup,
} from '@/lib/types'

const DayOverrideModalContent = lazy(() =>
  import('@/components/CalendarModals').then((m) => ({
    default: m.DayOverrideModalContent,
  })),
)
const AutoGenerateModalContent = lazy(() =>
  import('@/components/CalendarModals').then((m) => ({
    default: m.AutoGenerateModalContent,
  })),
)

const modalSuspenseFallback = (
  <div className="space-y-3 p-5">
    <div className="h-5 w-36 animate-pulse rounded-lg bg-fill" />
    <div className="h-28 animate-pulse rounded-xl bg-block-2" />
    <div className="h-10 animate-pulse rounded-xl bg-block-2" />
  </div>
)

interface CalendarPanelProps {
  user: AuthUser
  schedules: Array<ScheduleGroup>
  currentOncall: Array<CurrentOncallEntry>
  initialDate?: string
  initialScheduleId?: string
  autoGenTrigger?: number
  onRefreshAll: () => Promise<void>
  onOpenSwapForAssignment: (assignment: DutyAssignment) => void
  onOpenHandoverForAssignment: (assignment: DutyAssignment) => void
}

type ViewMode = 'week' | 'month'

export function CalendarPanel({
  user,
  schedules,
  currentOncall,
  initialDate,
  initialScheduleId,
  autoGenTrigger,
  onRefreshAll,
  onOpenSwapForAssignment,
  onOpenHandoverForAssignment,
}: CalendarPanelProps) {
  const { t } = useLocale()
  const today = todayYmd()

  const [viewMode, setViewMode] = useState<ViewMode>('week')
  const [anchorDate, setAnchorDate] = useState<string>(initialDate || today)
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(
    initialScheduleId || 'all',
  )
  const initialCacheKey = useMemo(() => {
    const ws = getWeekStart(initialDate || today)
    const end = addDaysYmd(ws, 6)
    return `${ws}:${end}:${initialScheduleId || 'all'}`
  }, [initialDate, initialScheduleId, today])
  const [assignments, setAssignments] = useState<Array<DutyAssignment>>(
    () => swrCache.assignments.get(initialCacheKey) ?? [],
  )
  const [loading, setLoading] = useState(
    () => !swrCache.assignments.has(initialCacheKey),
  )
  const [exporting, setExporting] = useState(false)

  // Modals (retain last payload so exit animation renders smoothly)
  const [editModal, setEditModal] = useState<{
    date: string
    assignment?: DutyAssignment
    scheduleId?: string
    shiftId?: string
  } | null>(null)
  const [lastEditModal, setLastEditModal] = useState<{
    date: string
    assignment?: DutyAssignment
    scheduleId?: string
    shiftId?: string
  } | null>(null)
  const [autoGenOpen, setAutoGenOpen] = useState(false)

  useEffect(() => {
    if (editModal) setLastEditModal(editModal)
  }, [editModal])

  const activeEditModal = editModal ?? lastEditModal

  useEffect(() => {
    if (autoGenTrigger && autoGenTrigger > 0) {
      setAutoGenOpen(true)
    }
  }, [autoGenTrigger])

  const dateRange = useMemo(() => {
    if (viewMode === 'week') {
      const ws = getWeekStart(anchorDate)
      const dates = listWeekDates(ws)
      return {
        start: ws,
        end: dates[6],
        dates,
        monthPrefix: anchorDate.slice(0, 7),
        label: `${ws} ~ ${dates[6]}`,
      }
    }
    const [y, m] = anchorDate.split('-').map(Number)
    const grid = getMonthGridRange(y, m)
    return {
      start: grid.gridStart,
      end: grid.gridEnd,
      dates: grid.dates,
      monthPrefix: `${y}-${String(m).padStart(2, '0')}`,
      label: `${y}-${String(m).padStart(2, '0')}`,
    }
  }, [viewMode, anchorDate])

  const loadAssignments = useCallback(
    async (force = false) => {
      const cacheKey = `${dateRange.start}:${dateRange.end}:${selectedScheduleId}`
      const cached = swrCache.assignments.get(cacheKey)
      if (cached) {
        setAssignments(cached)
        setLoading(false)
        const fetchedAt = swrCache.assignmentsFetchedAt.get(cacheKey) ?? 0
        if (!force && Date.now() - fetchedAt < 3_000) {
          return
        }
      } else {
        setLoading(true)
      }
      try {
        const res = await api.listAssignments({
          start: dateRange.start,
          end: dateRange.end,
          scheduleId:
            selectedScheduleId !== 'all' ? selectedScheduleId : undefined,
        })
        swrCache.assignments.set(cacheKey, res.items)
        swrCache.assignmentsFetchedAt.set(cacheKey, Date.now())
        setAssignments(res.items)
      } catch (err) {
        await showToast(
          'error',
          err instanceof Error ? err.message : '加载排班失败',
        )
      } finally {
        setLoading(false)
      }
    },
    [dateRange.start, dateRange.end, selectedScheduleId],
  )

  useEffect(() => {
    void loadAssignments()
  }, [loadAssignments])

  const allUserIds = useMemo(() => {
    const ids: Array<number> = []
    for (const c of currentOncall) {
      if (c.primary?.userid) ids.push(c.primary.userid)
      if (c.backup?.userid) ids.push(c.backup.userid)
    }
    for (const a of assignments) {
      ids.push(a.primaryUserId)
      if (a.backupUserId) ids.push(a.backupUserId)
    }
    for (const s of schedules) {
      for (const m of s.members) ids.push(m.userid)
    }
    return ids
  }, [currentOncall, assignments, schedules])
  useHydrateUsers(allUserIds)

  const assignmentsByDate = useMemo(() => {
    const map = new Map<string, Array<DutyAssignment>>()
    for (const a of assignments) {
      const list = map.get(a.dutyDate) ?? []
      list.push(a)
      map.set(a.dutyDate, list)
    }
    return map
  }, [assignments])

  const shiftPeriod = (dir: -1 | 1) => {
    if (viewMode === 'week') {
      setAnchorDate(addDaysYmd(anchorDate, dir * 7))
    } else {
      const [y, m] = anchorDate.split('-').map(Number)
      const dt = new Date(Date.UTC(y, m - 1 + dir, 1))
      const yy = dt.getUTCFullYear()
      const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
      setAnchorDate(`${yy}-${mm}-01`)
    }
  }

  const handleExportExcel = async () => {
    setExporting(true)
    try {
      const [res, { buildScheduleXlsxBase64 }] = await Promise.all([
        api.listAssignments({
          start: dateRange.start,
          end: dateRange.end,
          scheduleId:
            selectedScheduleId !== 'all' ? selectedScheduleId : undefined,
        }),
        import('@/lib/export'),
      ])
      const contentBase64 = await buildScheduleXlsxBase64(res.items)
      const filename = `oncall-schedule-${dateRange.start}_${dateRange.end}.xlsx`
      const exported = await api.exportFile({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(
        exported.downloadUrl || exported.url,
        exported.filename,
      )
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : '导出失败',
      )
    } finally {
      setExporting(false)
    }
  }

  const visibleOncall = useMemo(() => {
    if (selectedScheduleId === 'all') return currentOncall
    return currentOncall.filter((c) => c.scheduleId === selectedScheduleId)
  }, [currentOncall, selectedScheduleId])

  const handleCellClick = (date: string, assignment?: DutyAssignment) => {
    if (assignment) {
      setEditModal({
        date,
        assignment,
        scheduleId: assignment.scheduleId,
        shiftId: assignment.shiftId,
      })
    } else if (user.isAdmin && schedules.length > 0) {
      const defSched =
        selectedScheduleId !== 'all'
          ? schedules.find((s) => s.id === selectedScheduleId) ?? schedules[0]
          : schedules[0]
      setEditModal({
        date,
        scheduleId: defSched.id,
        shiftId: defSched.shifts[0]?.id,
      })
    }
  }

  const weekdayLabels = [
    t('wd1'),
    t('wd2'),
    t('wd3'),
    t('wd4'),
    t('wd5'),
    t('wd6'),
    t('wd7'),
  ]

  // For mobile narrow view in month mode, only show days belonging to the active month
  const mobileDates = useMemo(() => {
    if (viewMode === 'week') return dateRange.dates
    return dateRange.dates.filter((d) => d.startsWith(dateRange.monthPrefix))
  }, [viewMode, dateRange])

  return (
    <div className="space-y-4">
      {/* 1. 当前当班高亮卡片 */}
      <section aria-label={t('oncallNowTitle')}>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-brand" />
            <h2 className="text-sm font-semibold text-foreground">
              {t('oncallNowTitle')}
            </h2>
          </div>
          <span className="text-xs text-text-3">{today}</span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleOncall.map((entry) => (
            <div
              key={`${entry.scheduleId}-${entry.shiftId}`}
              className="oc-card relative overflow-hidden"
            >
              <div
                className="absolute inset-y-0 left-0 w-1"
                style={{ backgroundColor: entry.scheduleColor || '#84c56a' }}
              />
              <div className="flex flex-wrap items-start justify-between gap-2 pl-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {entry.scheduleName}
                    </span>
                    {entry.shiftName ? (
                      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium tabular-nums text-primary-text">
                        {entry.shiftName} {entry.startTime}-{entry.endTime}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="mt-3 pl-2">
                {entry.primary ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <UserChip
                      userid={entry.primary.userid}
                      name={entry.primary.name}
                      avatar={entry.primary.avatar}
                      roleBadge={t('primaryRole')}
                      size="md"
                    />
                    {entry.backup ? (
                      <UserChip
                        userid={entry.backup.userid}
                        name={entry.backup.name}
                        avatar={entry.backup.avatar}
                        roleBadge={t('backupRole')}
                        size="md"
                      />
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-text-3">{t('noOncallNow')}</p>
                )}
                {entry.note ? (
                  <p className="mt-2 truncate text-xs text-text-2">
                    {entry.note}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. 控制栏：排班组筛选 + 周/月切换 + 导航 + 自动排班/导出 */}
      <section className="oc-card space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* 排班组筛选胶囊 */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedScheduleId('all')}
              className={`inline-flex h-9 md:h-8 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${
                selectedScheduleId === 'all'
                  ? 'bg-brand text-white'
                  : 'bg-fill text-text-2 oc-hover-fill'
              }`}
            >
              {t('allSchedules')}
            </button>
            {schedules.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedScheduleId(s.id)}
                className={`inline-flex h-9 md:h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${
                  selectedScheduleId === s.id
                    ? 'bg-brand text-white'
                    : 'bg-fill text-text-2 oc-hover-fill'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor:
                      selectedScheduleId === s.id ? '#ffffff' : s.color,
                  }}
                />
                <span>{s.name}</span>
              </button>
            ))}
          </div>

          {/* 右侧操作按钮（导出 Excel；自动排班已统一收口至顶栏右侧主按钮） */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting}
              className="oc-btn-secondary !h-9 md:!h-8 !px-3.5 !text-xs whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? t('exporting') : t('exportExcel')}</span>
            </button>
          </div>
        </div>

        {/* 日期导航 + 周/月视图切换 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              className="oc-btn-secondary !h-9 md:!h-8 !w-9 md:!w-8 !px-0"
              aria-label="Previous"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(today)}
              className="oc-btn-secondary !h-9 md:!h-8 !px-3 !text-xs"
            >
              {t('today')}
            </button>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              className="oc-btn-secondary !h-9 md:!h-8 !w-9 md:!w-8 !px-0"
              aria-label="Next"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="ml-1 text-sm font-semibold text-foreground">
              {dateRange.label}
            </span>
          </div>

          <div className="inline-flex h-9 md:h-8 shrink-0 items-center rounded-[12px] bg-fill p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`inline-flex h-full items-center whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                viewMode === 'week'
                  ? 'bg-segment text-foreground shadow-xs'
                  : 'text-text-2'
              }`}
            >
              {t('viewWeek')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`inline-flex h-full items-center whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                viewMode === 'month'
                  ? 'bg-segment text-foreground shadow-xs'
                  : 'text-text-2'
              }`}
            >
              {t('viewMonth')}
            </button>
          </div>
        </div>

        {/* 3A. 宽屏矩阵日历网格 (>= 768px) */}
        <div className="hidden md:block">
          <div className="grid grid-cols-7 gap-2 pb-2">
            {weekdayLabels.map((lbl, idx) => (
              <div
                key={lbl}
                className={`text-center text-xs font-medium ${
                  idx >= 5 ? 'text-text-3' : 'text-text-2'
                }`}
              >
                {lbl}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {dateRange.dates.map((date) => {
              const dayItems = assignmentsByDate.get(date) ?? []
              const isToday = date === today
              const isOtherMonth =
                viewMode === 'month' && !date.startsWith(dateRange.monthPrefix)
              const weekend = isWeekendYmd(date)

              return (
                <div
                  key={date}
                  onClick={() => handleCellClick(date)}
                  className={`group flex flex-col rounded-xl p-2 transition-colors ${
                    viewMode === 'week' ? 'min-h-[156px]' : 'min-h-[108px]'
                  } ${
                    isToday
                      ? 'bg-primary-soft/60 ring-1 ring-brand'
                      : weekend
                        ? 'bg-fill-subtle'
                        : 'bg-block-2'
                  } ${isOtherMonth ? 'opacity-45' : ''} ${
                    user.isAdmin ? 'cursor-pointer oc-hover-fill' : ''
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold ${
                        isToday ? 'text-primary-text' : 'text-foreground'
                      }`}
                    >
                      {date.slice(5)}
                    </span>
                    {user.isAdmin ? (
                      <span className="opacity-0 transition-opacity group-hover:opacity-100">
                        <Plus className="h-3.5 w-3.5 text-text-3" />
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-1 flex-col gap-1.5">
                    {loading && dayItems.length === 0 ? (
                      <div className="h-6 animate-pulse rounded bg-fill" />
                    ) : dayItems.length === 0 ? (
                      <span className="text-[11px] text-text-4">
                        {t('emptyDay')}
                      </span>
                    ) : (
                      dayItems.map((item) => (
                        <div
                          key={item.id}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleCellClick(date, item)
                          }}
                          className="cursor-pointer rounded-lg bg-block p-1.5 text-left transition-colors oc-hover-fill"
                          style={{
                            borderLeft: `3px solid ${item.scheduleColor || '#84c56a'}`,
                          }}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[10px] font-medium text-text-3">
                              {item.scheduleName} · {item.shiftName}
                            </span>
                            {item.source === 'swap' ? (
                              <span className="shrink-0 rounded bg-warning-soft px-1 text-[9px] font-medium text-warning-text">
                                换
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <UserChip
                              userid={item.primaryUserId}
                              name={item.primaryName}
                              avatar={item.primaryAvatar}
                            />
                            {viewMode === 'week' && item.backupUserId ? (
                              <UserChip
                                userid={item.backupUserId}
                                name={item.backupName}
                                avatar={item.backupAvatar}
                                roleBadge="备"
                              />
                            ) : null}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* 3B. 窄屏按天色块卡片 (< 768px，零横向溢出) */}
        <div className="space-y-2 md:hidden">
          {mobileDates.map((date) => {
            const dayItems = assignmentsByDate.get(date) ?? []
            const isToday = date === today
            const wd = getIsoWeekday(date)

            return (
              <div
                key={date}
                className={`rounded-xl p-3 ${
                  isToday ? 'bg-primary-soft/60 ring-1 ring-brand' : 'bg-block-2'
                }`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-sm font-semibold ${
                        isToday ? 'text-primary-text' : 'text-foreground'
                      }`}
                    >
                      {date}
                    </span>
                    <span className="text-xs text-text-3">
                      {t(`wd${wd}`)}
                    </span>
                    {isToday ? (
                      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-brand px-2 py-0.5 text-[10px] font-medium text-white">
                        {t('today')}
                      </span>
                    ) : null}
                  </div>
                  {user.isAdmin && schedules.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleCellClick(date)}
                      className="inline-flex items-center gap-1 rounded-lg bg-fill-button px-2 py-1 text-xs font-medium text-foreground"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t('addShiftShort')}</span>
                    </button>
                  ) : null}
                </div>

                {dayItems.length === 0 ? (
                  <p className="text-xs text-text-4">{t('emptyDay')}</p>
                ) : (
                  <div className="space-y-2">
                    {dayItems.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => handleCellClick(date, item)}
                        className="rounded-xl bg-block p-2.5"
                        style={{
                          borderLeft: `3px solid ${item.scheduleColor || '#84c56a'}`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {item.scheduleName} · {item.shiftName}
                          </span>
                          <span className="shrink-0 text-[11px] text-text-3">
                            {item.startTime}-{item.endTime}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <UserChip
                            userid={item.primaryUserId}
                            name={item.primaryName}
                            avatar={item.primaryAvatar}
                            roleBadge={t('primaryRole')}
                          />
                          {item.backupUserId ? (
                            <UserChip
                              userid={item.backupUserId}
                              name={item.backupName}
                              avatar={item.backupAvatar}
                              roleBadge={t('backupRole')}
                            />
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* 单日排班编辑 / 快捷操作弹窗（按需懒加载 + 平滑进出场过渡） */}
      <AnimatedModal
        open={Boolean(editModal)}
        onClose={() => setEditModal(null)}
        maxWidthClass="max-w-md"
      >
        {activeEditModal ? (
          <Suspense fallback={modalSuspenseFallback}>
            <DayOverrideModalContent
              key={`${activeEditModal.date}-${activeEditModal.assignment?.id ?? activeEditModal.shiftId ?? 'new'}`}
              user={user}
              schedules={schedules}
              initial={activeEditModal}
              onClose={() => setEditModal(null)}
              onSaved={async () => {
                setEditModal(null)
                await Promise.all([loadAssignments(true), onRefreshAll()])
              }}
              onRequestSwap={(asgn) => {
                setEditModal(null)
                onOpenSwapForAssignment(asgn)
              }}
              onWriteHandover={(asgn) => {
                setEditModal(null)
                onOpenHandoverForAssignment(asgn)
              }}
            />
          </Suspense>
        ) : null}
      </AnimatedModal>

      {/* 一键自动排班弹窗（按需懒加载 + 平滑进出场过渡） */}
      <AnimatedModal
        open={autoGenOpen}
        onClose={() => setAutoGenOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <Suspense fallback={modalSuspenseFallback}>
          <AutoGenerateModalContent
            schedules={schedules}
            defaultScheduleId={
              selectedScheduleId !== 'all'
                ? selectedScheduleId
                : schedules[0]?.id || ''
            }
            onClose={() => setAutoGenOpen(false)}
            onApplied={async () => {
              setAutoGenOpen(false)
              await Promise.all([loadAssignments(true), onRefreshAll()])
            }}
          />
        </Suspense>
      </AnimatedModal>
    </div>
  )
}
