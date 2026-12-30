import { useMemo, useState } from 'react'
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Layers,
  Plus,
} from 'lucide-react'
import { Popover as RadixPopover } from 'radix-ui'
import { ChannelChip, StatusPill } from '@/components/ContentBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { useResolvedUsers } from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { CampaignRecord, ChannelRecord, ContentRecord } from '@/lib/types'
import {
  currentYearMonth,
  formatDateOnly,
  formatTimeOnly,
  hexToSoftBg,
  pad2,
  shiftYearMonth,
} from '@/lib/utils'

interface CalendarViewProps {
  items: Array<ContentRecord>
  channels: Array<ChannelRecord>
  campaigns: Array<CampaignRecord>
  month: string
  onMonthChange: (next: string) => void
  onSelectContent: (item: ContentRecord) => void
  onQuickCreate: (dateStr: string) => void
  onReschedule: (
    item: ContentRecord,
    payload: { plannedDate?: string; deltaDays?: number },
  ) => void
}

function buildMonthGrid(
  ym: string,
): Array<{ dateStr: string; day: number; inMonth: boolean }> {
  const [yStr, mStr] = ym.split('-')
  const year = Number(yStr) || new Date().getFullYear()
  const monthIdx = (Number(mStr) || 1) - 1
  const first = new Date(year, monthIdx, 1)
  // Monday = 0 ... Sunday = 6
  const startOffset = (first.getDay() + 6) % 7
  const gridStart = new Date(year, monthIdx, 1 - startOffset)
  const cells: Array<{ dateStr: string; day: number; inMonth: boolean }> = []
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i,
    )
    const ds = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
    cells.push({
      dateStr: ds,
      day: d.getDate(),
      inMonth: d.getMonth() === monthIdx,
    })
  }
  return cells
}

function getMondayOfDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, (m || 1) - 1, d || 1)
  const offset = (dt.getDay() + 6) % 7
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - offset)
}

function formatDateObj(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function computeNextMondayDateStr(fromDateStr: string): string {
  const base = fromDateStr
    ? (() => {
        const [y, m, d] = fromDateStr.split('-').map(Number)
        return new Date(y, (m || 1) - 1, d || 1)
      })()
    : new Date()
  const day = base.getDay() // 0 = Sun, 1 = Mon ...
  const daysUntilNextMon = day === 0 ? 1 : 8 - day
  const target = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + daysUntilNextMon,
  )
  return formatDateObj(target)
}

function QuickReschedulePopover({
  item,
  onReschedule,
  compact = false,
}: {
  item: ContentRecord
  onReschedule: (
    item: ContentRecord,
    payload: { plannedDate?: string; deltaDays?: number },
  ) => void
  compact?: boolean
}) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
          }}
          title={t('quickReschedule')}
          aria-label={t('quickReschedule')}
          className={
            compact
              ? 'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-3)] opacity-0 invisible transition-opacity group-hover/item:opacity-100 group-hover/item:visible focus:opacity-100 focus:visible hover:bg-[var(--fill)] hover:text-[var(--text)]'
              : 'inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors cc-hover-fill hover:text-[var(--text)]'
          }
        >
          <CalendarClock className={compact ? 'h-3 w-3' : 'h-3 w-3'} />
          {!compact && <span>{t('quickReschedule')}</span>}
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="end"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          onClick={(e) => e.stopPropagation()}
          className="z-[90] min-w-[140px] rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)]"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onReschedule(item, { deltaDays: 1 })
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
          >
            <span>{t('reschedulePlus1')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onReschedule(item, { deltaDays: 3 })
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
          >
            <span>{t('reschedulePlus3')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              const nextMon = computeNextMondayDateStr(
                formatDateOnly(item.plannedAt),
              )
              onReschedule(item, { plannedDate: nextMon })
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
          >
            <span>{t('rescheduleNextMon')}</span>
          </button>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}

export function CalendarView({
  items,
  channels,
  campaigns,
  month,
  onMonthChange,
  onSelectContent,
  onQuickCreate,
  onReschedule,
}: CalendarViewProps) {
  const { locale, t } = useLocale()
  const [calMode, setCalMode] = useState<'month' | 'week'>('month')
  const todayStr = useMemo(() => formatDateObj(new Date()), [])
  const [selectedDay, setSelectedDay] = useState(todayStr)
  const [weekAnchor, setWeekAnchor] = useState(todayStr)

  // Drag-and-drop state
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverDate, setDragOverDate] = useState<string | null>(null)

  const channelMap = useMemo(() => {
    const map = new Map<string, ChannelRecord>()
    for (const c of channels) map.set(c.id, c)
    return map
  }, [channels])

  const campaignMap = useMemo(() => {
    const map = new Map<string, CampaignRecord>()
    for (const c of campaigns) map.set(c.id, c)
    return map
  }, [campaigns])

  const itemMap = useMemo(() => {
    const map = new Map<string, ContentRecord>()
    for (const it of items) map.set(it.id, it)
    return map
  }, [items])

  const userIds = useMemo(() => {
    const ids: Array<number> = []
    for (const it of items) {
      if (it.ownerUserid > 0) ids.push(it.ownerUserid)
      if (it.writerUserid > 0) ids.push(it.writerUserid)
    }
    return ids
  }, [items])
  const userOf = useResolvedUsers(userIds)

  const itemsByDate = useMemo(() => {
    const map = new Map<string, Array<ContentRecord>>()
    for (const item of items) {
      if (item.status === 'archived') continue
      const d = formatDateOnly(item.plannedAt)
      if (!d) continue
      const list = map.get(d) ?? []
      list.push(item)
      map.set(d, list)
    }
    return map
  }, [items])

  const monthCells = useMemo(() => buildMonthGrid(month), [month])
  const weekdays = useMemo(() => t('weekdays').split(','), [t])

  const weekDays = useMemo(() => {
    const mon = getMondayOfDate(weekAnchor)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)
      return {
        dateStr: formatDateObj(d),
        day: d.getDate(),
        monthNum: d.getMonth() + 1,
        weekdayLabel: weekdays[i] ?? '',
      }
    })
  }, [weekAnchor, weekdays])

  const monthLabel = useMemo(() => {
    const [y, m] = month.split('-')
    if (locale === 'zh') return `${y} 年 ${Number(m)} 月`
    const d = new Date(Number(y), Number(m) - 1, 1)
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long' })
  }, [month, locale])

  const weekRangeLabel = useMemo(() => {
    if (weekDays.length < 7) return ''
    return `${weekDays[0].dateStr.slice(5)} ~ ${weekDays[6].dateStr.slice(5)}`
  }, [weekDays])

  function handlePrev() {
    if (calMode === 'month') {
      onMonthChange(shiftYearMonth(month, -1))
    } else {
      const mon = getMondayOfDate(weekAnchor)
      const prev = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7)
      const nextStr = formatDateObj(prev)
      setWeekAnchor(nextStr)
      const ym = nextStr.slice(0, 7)
      if (ym !== month) onMonthChange(ym)
    }
  }

  function handleNext() {
    if (calMode === 'month') {
      onMonthChange(shiftYearMonth(month, 1))
    } else {
      const mon = getMondayOfDate(weekAnchor)
      const next = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 7)
      const nextStr = formatDateObj(next)
      setWeekAnchor(nextStr)
      const ym = nextStr.slice(0, 7)
      if (ym !== month) onMonthChange(ym)
    }
  }

  function handleToday() {
    const curYm = currentYearMonth()
    onMonthChange(curYm)
    setSelectedDay(todayStr)
    setWeekAnchor(todayStr)
  }

  /**
   * HTML5 transparent rounded dragImage helper per UI_GUIDELINES §6.3:
   * prevents white rectangular backdrop around rounded cards when dragging.
   */
  function handleDragStart(
    e: React.DragEvent<HTMLElement>,
    item: ContentRecord,
  ) {
    setDraggingId(item.id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', item.id)

    const source = e.currentTarget
    const rect = source.getBoundingClientRect()
    const wrapper = document.createElement('div')
    wrapper.style.position = 'fixed'
    wrapper.style.top = '-9999px'
    wrapper.style.left = '-9999px'
    wrapper.style.background = 'transparent'
    wrapper.style.pointerEvents = 'none'
    wrapper.style.width = `${Math.round(rect.width)}px`

    const clone = source.cloneNode(true) as HTMLElement
    clone.style.margin = '0'
    clone.style.width = '100%'
    clone.style.opacity = '0.96'
    clone.style.boxShadow = '0 8px 20px rgba(0, 0, 0, 0.16)'
    wrapper.appendChild(clone)
    document.body.appendChild(wrapper)
    e.dataTransfer.setDragImage(
      wrapper,
      Math.round(rect.width / 2),
      Math.round(rect.height / 2),
    )
    requestAnimationFrame(() => {
      if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper)
    })
  }

  function handleDragEnd() {
    setDraggingId(null)
    setDragOverDate(null)
  }

  function handleDropOnDate(e: React.DragEvent, targetDateStr: string) {
    e.preventDefault()
    const id = e.dataTransfer.getData('text/plain') || draggingId
    setDraggingId(null)
    setDragOverDate(null)
    if (!id) return
    const item = itemMap.get(id)
    if (!item) return
    if (formatDateOnly(item.plannedAt) === targetDateStr) return
    onReschedule(item, { plannedDate: targetDateStr })
  }

  const selectedDayItems = itemsByDate.get(selectedDay) ?? []

  return (
    <div className="space-y-3">
      {/* Sub-toolbar: Month/Week segmented switch + Period Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-full bg-[var(--block)] p-0.5">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Prev"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors cc-hover-fill hover:text-[var(--text)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[116px] px-2 text-center text-sm font-semibold tabular-nums text-[var(--text)]">
              {calMode === 'month' ? monthLabel : weekRangeLabel}
            </span>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors cc-hover-fill hover:text-[var(--text)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleToday}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors cc-row-hover hover:text-[var(--text)] select-none"
          >
            {t('today')}
          </button>
          <span className="hidden text-[11px] text-[var(--text-3)] lg:inline">
            {t('dragHint')}
          </span>
        </div>

        {/* Concentric segmented toggle: rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setCalMode('month')}
            className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
              calMode === 'month'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              calMode === 'month'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            {t('viewMonth')}
          </button>
          <button
            type="button"
            onClick={() => setCalMode('week')}
            className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
              calMode === 'week'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              calMode === 'week'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            {t('viewWeek')}
          </button>
        </div>
      </div>

      {/* MONTH VIEW */}
      {calMode === 'month' ? (
        <>
          {/* Desktop Month Grid with Drag & Drop + Quick Reschedule */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="grid grid-cols-7 border-b border-[var(--separator)] bg-[var(--block-2)]">
              {weekdays.map((wd) => (
                <div
                  key={wd}
                  className="px-3 py-2 text-xs font-medium text-[var(--text-3)]"
                >
                  {locale === 'zh' ? `周${wd}` : wd}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--separator)]">
              {monthCells.map((cell) => {
                const dayItems = itemsByDate.get(cell.dateStr) ?? []
                const isToday = cell.dateStr === todayStr
                const isDropTarget = dragOverDate === cell.dateStr
                const visible = dayItems.slice(0, 3)
                const extra = dayItems.length - visible.length
                return (
                  <div
                    key={cell.dateStr}
                    data-calendar-date={cell.dateStr}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      if (dragOverDate !== cell.dateStr) {
                        setDragOverDate(cell.dateStr)
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverDate === cell.dateStr) {
                        setDragOverDate(null)
                      }
                    }}
                    onDrop={(e) => handleDropOnDate(e, cell.dateStr)}
                    className={`group flex min-h-[122px] flex-col p-2 transition-colors ${
                      cell.inMonth ? 'bg-[var(--block)]' : 'bg-[var(--block-2)]/60'
                    } ${isDropTarget ? 'ring-2 ring-inset ring-[var(--brand)] bg-[var(--primary-soft)]/40' : ''}`}
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums leading-none ${
                          isToday
                            ? 'bg-[var(--brand)] text-white'
                            : cell.inMonth
                              ? 'text-[var(--text)]'
                              : 'text-[var(--text-4)]'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {/* Always-reserved slot with opacity toggle -> zero layout shift */}
                      <button
                        type="button"
                        onClick={() => onQuickCreate(cell.dateStr)}
                        title={t('quickCreateOnDay')}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-3)] opacity-0 invisible transition-opacity group-hover:opacity-100 group-hover:visible focus:opacity-100 focus:visible cc-hover-fill hover:text-[var(--primary-text)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-1 flex-col gap-1">
                      {visible.map((item) => {
                        const primaryCh = item.channelIds
                          .map((id) => channelMap.get(id))
                          .find(Boolean)
                        const cmp = item.campaignId
                          ? campaignMap.get(item.campaignId)
                          : undefined
                        const accentColor = item.overdue
                          ? 'var(--danger)'
                          : primaryCh?.color || cmp?.color || '#2F7AE5'
                        const bgColor = item.overdue
                          ? 'var(--danger-soft)'
                          : hexToSoftBg(primaryCh?.color || '#2F7AE5', 0.13)
                        return (
                          <div
                            key={item.id}
                            draggable
                            onDragStart={(e) => handleDragStart(e, item)}
                            onDragEnd={handleDragEnd}
                            onClick={() => onSelectContent(item)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                onSelectContent(item)
                              }
                            }}
                            className={`group/item flex w-full cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-left text-[11px] leading-tight transition-opacity select-none hover:opacity-90 ${
                              draggingId === item.id ? 'opacity-45' : ''
                            }`}
                            style={{
                              backgroundColor: bgColor,
                              borderLeft: `2.5px solid ${accentColor}`,
                            }}
                          >
                            {item.overdue && (
                              <AlertCircle className="h-3 w-3 shrink-0 text-[var(--danger-text)]" />
                            )}
                            {item.parentId ? (
                              <GitBranch className="h-2.5 w-2.5 shrink-0 text-[var(--cyan-text)]" />
                            ) : item.isMaster || item.childCount > 0 ? (
                              <Layers className="h-2.5 w-2.5 shrink-0 text-[var(--violet-text)]" />
                            ) : null}
                            <span className="min-w-0 flex-1 truncate font-medium text-[var(--text)]">
                              {item.title}
                            </span>
                            <QuickReschedulePopover
                              item={item}
                              onReschedule={onReschedule}
                              compact
                            />
                          </div>
                        )
                      })}
                      {extra > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDay(cell.dateStr)
                            if (dayItems[3]) onSelectContent(dayItems[3])
                          }}
                          className="px-1 text-left text-[11px] font-medium text-[var(--text-3)] hover:text-[var(--primary-text)]"
                        >
                          {t('moreItems', { n: extra })}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Mobile Compact Month Calendar + Selected Day Agenda */}
          <div className="space-y-3 md:hidden">
            <div className="overflow-hidden rounded-2xl bg-[var(--block)] p-3">
              <div className="mb-2 grid grid-cols-7 text-center">
                {weekdays.map((wd) => (
                  <span
                    key={wd}
                    className="text-[11px] font-medium text-[var(--text-3)]"
                  >
                    {wd}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-1">
                {monthCells.map((cell) => {
                  const dayItems = itemsByDate.get(cell.dateStr) ?? []
                  const isToday = cell.dateStr === todayStr
                  const isSelected = cell.dateStr === selectedDay
                  const hasOverdue = dayItems.some((it) => it.overdue)
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => setSelectedDay(cell.dateStr)}
                      className={`flex flex-col items-center justify-center rounded-xl py-1.5 transition-colors ${
                        isSelected
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : isToday
                            ? 'bg-[var(--fill)] text-[var(--text)]'
                            : 'text-[var(--text)]'
                      }`}
                    >
                      <span
                        className={`text-xs font-semibold tabular-nums leading-none ${
                          !cell.inMonth && !isSelected
                            ? 'text-[var(--text-4)]'
                            : ''
                        }`}
                      >
                        {cell.day}
                      </span>
                      <div className="mt-1 flex h-1.5 items-center gap-0.5">
                        {dayItems.slice(0, 3).map((it) => {
                          const ch = it.channelIds
                            .map((id) => channelMap.get(id))
                            .find(Boolean)
                          return (
                            <span
                              key={it.id}
                              className="size-1.5 rounded-full"
                              style={{
                                backgroundColor: it.overdue
                                  ? 'var(--danger)'
                                  : ch?.color || 'var(--brand)',
                              }}
                            />
                          )
                        })}
                        {dayItems.length === 0 && hasOverdue === false && (
                          <span className="size-1.5 opacity-0" />
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold tabular-nums text-[var(--text)]">
                  <CalendarIcon className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>{selectedDay}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickCreate(selectedDay)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('newContentShort')}</span>
                </button>
              </div>
              {selectedDayItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--text-3)]">
                  {t('noScheduleInDay')}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {selectedDayItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => onSelectContent(item)}
                      className="block w-full cursor-pointer rounded-xl bg-[var(--block-2)] p-3 text-left transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-medium text-[var(--text)]">
                          {item.title}
                        </span>
                        <StatusPill status={item.status} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {item.overdue && (
                          <span className="inline-flex h-[18px] items-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-medium text-[var(--danger-text)]">
                            {t('overdueBadge')}
                          </span>
                        )}
                        {item.channelIds.map((cid) => {
                          const ch = channelMap.get(cid)
                          return ch ? (
                            <ChannelChip key={cid} channel={ch} compact />
                          ) : null
                        })}
                        <div className="ml-auto flex items-center gap-2">
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {formatTimeOnly(item.plannedAt)}
                          </span>
                          <QuickReschedulePopover
                            item={item}
                            onReschedule={onReschedule}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* WEEK VIEW with Drag & Drop + Quick Reschedule */
        <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
          {weekDays.map((wd) => {
            const dayItems = itemsByDate.get(wd.dateStr) ?? []
            const isToday = wd.dateStr === todayStr
            const isDropTarget = dragOverDate === wd.dateStr
            return (
              <div
                key={wd.dateStr}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (dragOverDate !== wd.dateStr) setDragOverDate(wd.dateStr)
                }}
                onDragLeave={() => {
                  if (dragOverDate === wd.dateStr) setDragOverDate(null)
                }}
                onDrop={(e) => handleDropOnDate(e, wd.dateStr)}
                className={`flex flex-col overflow-hidden rounded-2xl bg-[var(--block)] transition-shadow ${
                  isDropTarget ? 'ring-2 ring-inset ring-[var(--brand)]' : ''
                }`}
              >
                <div
                  className={`flex items-center justify-between border-b border-[var(--separator)] px-3 py-2.5 ${
                    isToday ? 'bg-[var(--primary-soft)]' : 'bg-[var(--block-2)]'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--text-3)]">
                      {locale === 'zh'
                        ? `周${wd.weekdayLabel}`
                        : wd.weekdayLabel}
                    </span>
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        isToday
                          ? 'text-[var(--primary-text)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {wd.monthNum}/{wd.day}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onQuickCreate(wd.dateStr)}
                    title={t('quickCreateOnDay')}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors cc-hover-fill hover:text-[var(--primary-text)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-1 flex-col gap-2 p-2.5 md:min-h-[300px]">
                  {dayItems.length === 0 ? (
                    <span className="py-4 text-center text-[11px] text-[var(--text-4)]">
                      —
                    </span>
                  ) : (
                    dayItems.map((item) => {
                      const resolvedOwner =
                        item.ownerUserid > 0 ? userOf(item.ownerUserid) : null
                      const owner = {
                        userid: item.ownerUserid,
                        nickname:
                          resolvedOwner &&
                          !resolvedOwner.nickname.startsWith('#')
                            ? resolvedOwner.nickname
                            : item.ownerName || resolvedOwner?.nickname || '',
                        avatar: resolvedOwner?.avatar || item.ownerAvatar || '',
                      }
                      return (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, item)}
                          onDragEnd={handleDragEnd}
                          onClick={() => onSelectContent(item)}
                          className="group/item cc-card-hover flex cursor-pointer flex-col gap-1.5 rounded-xl bg-[var(--block-2)] p-2.5 text-left select-none"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-medium tabular-nums text-[var(--text-3)]">
                              {formatTimeOnly(item.plannedAt) || '10:00'}
                            </span>
                            <div className="flex items-center gap-1">
                              {item.overdue && (
                                <span className="inline-flex h-4 items-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-medium text-[var(--danger-text)]">
                                  {t('overdueBadge')}
                                </span>
                              )}
                              <QuickReschedulePopover
                                item={item}
                                onReschedule={onReschedule}
                                compact
                              />
                            </div>
                          </div>
                          <p className="line-clamp-2 text-xs font-medium text-[var(--text)]">
                            {item.title}
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {item.channelIds.slice(0, 2).map((cid) => {
                              const ch = channelMap.get(cid)
                              return ch ? (
                                <ChannelChip key={cid} channel={ch} compact />
                              ) : null
                            })}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-1.5">
                            <StatusPill status={item.status} />
                            {owner.nickname && (
                              <UserAvatar
                                userid={owner.userid}
                                name={owner.nickname}
                                avatar={owner.avatar}
                                size="xs"
                              />
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
