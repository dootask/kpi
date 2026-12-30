import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  DEFAULT_TIMEZONE,
  addDaysIsoDate,
  getZonedParts,
} from '@/lib/slots'

interface CalendarPickerProps {
  selectedDate: string // YYYY-MM-DD
  onSelectDate: (isoDate: string) => void
  timezone?: string
  maxAdvanceDays?: number
  locale?: 'zh' | 'en'
}

export function CalendarPicker({
  selectedDate,
  onSelectDate,
  timezone = DEFAULT_TIMEZONE,
  maxAdvanceDays = 30,
  locale = 'zh',
}: CalendarPickerProps) {
  const todayIso = useMemo(
    () => getZonedParts(new Date(), timezone).isoDate,
    [timezone],
  )
  const maxIso = useMemo(
    () => addDaysIsoDate(todayIso, Math.max(1, maxAdvanceDays)),
    [todayIso, maxAdvanceDays],
  )

  const initialYear = Number((selectedDate || todayIso).slice(0, 4))
  const initialMonth = Number((selectedDate || todayIso).slice(5, 7)) - 1
  const [viewYear, setViewYear] = useState(initialYear)
  const [viewMonth, setViewMonth] = useState(initialMonth)

  const weekHeaders =
    locale === 'en'
      ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['日', '一', '二', '三', '四', '五', '六']

  const cells = useMemo(() => {
    const firstDay = new Date(Date.UTC(viewYear, viewMonth, 1))
    const startWeekday = firstDay.getUTCDay()
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate()

    const list: Array<{ iso: string | null; day: number }> = []
    for (let i = 0; i < startWeekday; i++) {
      list.push({ iso: null, day: 0 })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${String(viewYear).padStart(4, '0')}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      list.push({ iso, day: d })
    }
    return list
  }, [viewYear, viewMonth])

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const monthTitle =
    locale === 'en'
      ? `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`
      : `${viewYear} 年 ${viewMonth + 1} 月`

  return (
    <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={prevMonth}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-2)] bk-hover-fill"
          aria-label="上个月"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-semibold tabular-nums">{monthTitle}</span>
        <button
          type="button"
          onClick={nextMonth}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-2)] bk-hover-fill"
          aria-label="下个月"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {weekHeaders.map((w) => (
          <div
            key={w}
            className="text-[11px] font-medium text-[var(--text-3)] py-1"
          >
            {w}
          </div>
        ))}
        {cells.map((cell, idx) => {
          if (!cell.iso) {
            return <div key={`empty-${idx}`} className="h-8" />
          }
          const disabled = cell.iso < todayIso || cell.iso > maxIso
          const isSelected = cell.iso === selectedDate
          const isToday = cell.iso === todayIso

          return (
            <button
              key={cell.iso}
              type="button"
              disabled={disabled}
              onClick={() => onSelectDate(cell.iso!)}
              className={`h-8 rounded-lg text-xs font-medium tabular-nums transition-colors relative ${
                isSelected
                  ? 'bg-[var(--brand)] text-white font-semibold'
                  : disabled
                    ? 'text-[var(--text-4)] opacity-50'
                    : 'text-[var(--text)] bk-hover-fill'
              }`}
            >
              {cell.day}
              {isToday && !isSelected && (
                <span className="w-1 h-1 rounded-full bg-[var(--brand)] absolute bottom-1 left-1/2 -translate-x-1/2" />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
