import { useCallback, useEffect, useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react'
import { CategoryIcon } from '@/components/SubscriptionBadges'
import { fetchCalendar } from '@/lib/api'
import {
  currentYearMonth,
  formatMoney,
  shiftYearMonth,
  todayIsoDate,
} from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CalendarEvent, CalendarResponse } from '@/lib/types'

interface CalendarViewProps {
  refreshKey: number
  onSelectSubscription: (id: string) => void
}

export function CalendarView({
  refreshKey,
  onSelectSubscription,
}: CalendarViewProps) {
  const { t } = useLocale()
  const [month, setMonth] = useState<string>(() => currentYearMonth())
  const [data, setData] = useState<CalendarResponse | null>(null)
  const [loading, setLoading] = useState(false)

  const loadMonth = useCallback(async (ym: string) => {
    setLoading(true)
    try {
      const res = await fetchCalendar(ym)
      setData(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMonth(month)
  }, [month, refreshKey, loadMonth])

  const today = todayIsoDate()
  const weekdays = t('calendar.weekdays').split(',')
  const year = data?.year ?? Number(month.slice(0, 4))
  const monthNum = data?.monthNumber ?? Number(month.slice(5, 7))
  const daysInMonth = data?.daysInMonth ?? 30
  const firstWeekday = data?.firstWeekday ?? 0
  const events = data?.events ?? []

  const eventsByDay = new Map<string, Array<CalendarEvent>>()
  for (const ev of events) {
    const arr = eventsByDay.get(ev.date) ?? []
    arr.push(ev)
    eventsByDay.set(ev.date, arr)
  }

  const cells: Array<{ day: number | null; iso: string }> = []
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push({ day: null, iso: `pad-start-${i}` })
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = `${year}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    cells.push({ day: d, iso })
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, iso: `pad-end-${cells.length}` })
  }

  const groupedDates = Array.from(eventsByDay.entries()).sort((a, b) =>
    a[0].localeCompare(b[0]),
  )

  return (
    <div className="space-y-4">
      {/* Month control & summary bar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-[var(--block)] p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
            aria-label={t('calendar.prevMonth')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div className="min-w-[116px] text-center text-[15px] font-semibold text-[var(--text)] tabular-nums">
            {t('calendar.monthFormat', {
              year,
              month: String(monthNum).padStart(2, '0'),
            })}
          </div>
          <button
            type="button"
            onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
            aria-label={t('calendar.nextMonth')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
          >
            <ChevronRight className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setMonth(currentYearMonth())}
            className="ml-1 inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] whitespace-nowrap"
          >
            {t('calendar.today')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] tabular-nums">
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-3)]">
              {t('calendar.monthTotal')}
            </span>
            <span className="font-semibold text-[var(--text)]">
              {formatMoney(data?.monthTotalCny ?? 0, 'CNY')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-3)]">
              {t('calendar.autoRenewTotal')}
            </span>
            <span className="font-semibold text-[var(--warning-text)]">
              {formatMoney(data?.autoRenewTotalCny ?? 0, 'CNY')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-3)]">
              {t('calendar.eventCount')}
            </span>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1.5 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
              <span>{data?.eventCount ?? 0}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Desktop 7-column renewal calendar grid */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="grid grid-cols-7 border-b border-[var(--separator)] bg-[var(--block-2)]">
          {weekdays.map((wd) => (
            <div
              key={wd}
              className="py-2.5 text-center text-[12px] font-medium text-[var(--text-2)]"
            >
              {wd}
            </div>
          ))}
        </div>
        <div
          className={`grid grid-cols-7 divide-x divide-y divide-[var(--separator)] transition-opacity ${
            loading ? 'opacity-70' : 'opacity-100'
          }`}
        >
          {cells.map((cell) => {
            const isToday = cell.day !== null && cell.iso === today
            const dayEvents = cell.day !== null ? eventsByDay.get(cell.iso) ?? [] : []
            return (
              <div
                key={cell.iso}
                className={`min-h-[112px] p-2 ${
                  cell.day === null ? 'bg-[var(--fill-subtle)]' : ''
                }`}
              >
                {cell.day !== null && (
                  <>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] font-medium leading-none tabular-nums ${
                          isToday
                            ? 'bg-[var(--brand)] text-white'
                            : 'text-[var(--text-2)]'
                        }`}
                      >
                        <span>{cell.day}</span>
                      </span>
                      {dayEvents.length > 0 && (
                        <span className="text-[11px] font-medium text-[var(--text-3)] tabular-nums">
                          {formatMoney(
                            dayEvents.reduce((sum, e) => sum + e.amountCny, 0),
                            'CNY',
                            true,
                          )}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      {dayEvents.map((ev) => {
                        const tone =
                          ev.daysUntilDue < 0
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : ev.daysUntilDue <= 7
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        return (
                          <button
                            key={`${ev.subscriptionId}-${ev.date}`}
                            type="button"
                            onClick={() =>
                              onSelectSubscription(ev.subscriptionId)
                            }
                            className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-[11px] font-medium transition-opacity hover:opacity-85 ${tone}`}
                            title={`${ev.name} · ${formatMoney(ev.amountCny, 'CNY')}`}
                          >
                            <span className="flex min-w-0 items-center gap-1">
                              {ev.autoRenew && (
                                <RefreshCw className="size-2.5 shrink-0" />
                              )}
                              <span className="truncate">{ev.name}</span>
                            </span>
                            <span className="shrink-0 tabular-nums">
                              {formatMoney(ev.amountCny, 'CNY', true)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Mobile agenda timeline grouped by date */}
      <div className="space-y-3 md:hidden">
        {groupedDates.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
            <CalendarDays className="mb-2 size-8 text-[var(--text-4)]" />
            <div className="text-[13px] text-[var(--text-3)]">
              {t('calendar.emptyMonth')}
            </div>
          </div>
        ) : (
          groupedDates.map(([dateStr, items]) => (
            <div
              key={dateStr}
              className="overflow-hidden rounded-2xl bg-[var(--block)]"
            >
              <div className="flex items-center justify-between bg-[var(--block-2)] px-4 py-2 text-[12px] font-medium">
                <span
                  className={
                    dateStr === today
                      ? 'text-[var(--primary-text)]'
                      : 'text-[var(--text-2)]'
                  }
                >
                  {dateStr}
                </span>
                <span className="text-[var(--text-3)] tabular-nums">
                  {formatMoney(
                    items.reduce((sum, e) => sum + e.amountCny, 0),
                    'CNY',
                  )}
                </span>
              </div>
              <div className="divide-y divide-[var(--separator)]">
                {items.map((ev) => (
                  <button
                    key={`${ev.subscriptionId}-${ev.date}`}
                    type="button"
                    onClick={() => onSelectSubscription(ev.subscriptionId)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors sub-hover-block"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <CategoryIcon
                          category={ev.category}
                          className="size-3.5 shrink-0 text-[var(--text-3)]"
                        />
                        <span className="truncate text-[13px] font-medium text-[var(--text)]">
                          {ev.name}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-[var(--text-3)]">
                        <span>{ev.department || ev.vendor || '-'}</span>
                        {ev.autoRenew && (
                          <span className="inline-flex items-center gap-0.5 text-[var(--warning-text)]">
                            <RefreshCw className="size-3" />
                            {t('filter.autoRenewOnly')}
                          </span>
                        )}
                        {ev.isProjected && (
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px]">
                            {t('calendar.projected')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-[13px] font-semibold text-[var(--text)]">
                        {formatMoney(ev.amountCny, 'CNY')}
                      </div>
                      {ev.currency !== 'CNY' && (
                        <div className="text-[11px] text-[var(--text-3)]">
                          {formatMoney(ev.amount, ev.currency)}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
