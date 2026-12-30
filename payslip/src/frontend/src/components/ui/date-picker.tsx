import * as React from 'react'
import { CalendarIcon, ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import { fieldBaseClass, fieldSizeClass } from '#/components/ui/controls'
import { cn } from '#/lib/utils.ts'
import { dateFnsLocale, dt, intlLocale } from '#/lib/i18n.ts'
import { Button } from '#/components/ui/button.tsx'
import { Calendar } from '#/components/ui/calendar.tsx'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover.tsx'

// 日期/时间表单控件（参照审批系统 date-picker 设计）。
// 对外一律用「本地时间字符串」，不做时区偏移，便于和 format.ts 的 localInputToISO/utcToLocalInput 衔接：
//   DatePicker      → 'YYYY-MM-DD'
//   TimePicker      → 'HH:mm'
//   DateTimePicker  → 'YYYY-MM-DDTHH:mm'（datetime-local 兼容）
//   MonthPicker     → 'YYYY-MM'

const pad2 = (n: number) => String(n).padStart(2, '0')

function strToDate(s?: string): Date | undefined {
  if (!s) return undefined
  const [y, m, d] = s.split('-').map(Number)
  if (!y || !m || !d) return undefined
  const parsed = new Date(y, m - 1, d)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}
function dateToStr(d?: Date): string {
  if (!d) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

// ───────────────────────── 日期（YYYY-MM-DD） ─────────────────────────
export function DatePicker({
  value,
  onChange,
  disabled,
  placeholder,
  className,
}: {
  value?: string
  onChange: (v: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = React.useState(false)
  const date = strToDate(value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            fieldBaseClass,
            fieldSizeClass,
            'flex w-full items-center gap-2 text-left',
            !value && 'text-text-4',
            className,
          )}
        >
          <CalendarIcon className="size-4 shrink-0 text-text-3" />
          <span className="min-w-0 truncate">
            {value || placeholder || dt('pickDate')}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={dateFnsLocale()}
          selected={date}
          defaultMonth={date}
          onSelect={(d) => {
            onChange(dateToStr(d))
            setOpen(false)
          }}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  )
}

// ───────────────────────── 时间（HH:mm，时/分滚动列） ─────────────────────────
const HOURS = Array.from({ length: 24 }, (_, i) => pad2(i))
const MINUTES = Array.from({ length: 60 }, (_, i) => pad2(i))

function TimeColumn({
  items,
  active,
  onPick,
}: {
  items: Array<string>
  active: string
  onPick: (v: string) => void
}) {
  const ref = React.useRef<HTMLButtonElement | null>(null)
  React.useEffect(() => {
    ref.current?.scrollIntoView({ block: 'center' })
  }, [])
  return (
    <div className="h-52 w-16 overflow-y-auto py-1">
      {items.map((it) => {
        const on = it === active
        return (
          <button
            key={it}
            ref={on ? ref : undefined}
            type="button"
            onClick={() => onPick(it)}
            className={cn(
              'block w-full rounded-md py-1 text-center text-sm tabular-nums',
              on
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-accent hover:text-accent-foreground',
            )}
          >
            {it}
          </button>
        )
      })}
    </div>
  )
}

export function TimePicker({
  value,
  onChange,
  disabled,
  placeholder,
  className,
}: {
  value?: string
  onChange: (v: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [h = '', m = ''] = (value ?? '').split(':')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            fieldBaseClass,
            fieldSizeClass,
            'flex w-full items-center gap-2 text-left',
            !value && 'text-text-4',
            className,
          )}
        >
          <Clock className="size-4 shrink-0 text-text-3" />
          <span className="min-w-0 truncate">
            {value || placeholder || dt('time')}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <div className="flex divide-x">
          <TimeColumn
            items={HOURS}
            active={h}
            onPick={(hh) => onChange(`${hh}:${m || '00'}`)}
          />
          <TimeColumn
            items={MINUTES}
            active={m}
            onPick={(mm) => onChange(`${h || '00'}:${mm}`)}
          />
        </div>
        <div className="border-t p-2">
          <Button
            type="button"
            size="sm"
            className="w-full"
            onClick={() => setOpen(false)}
          >
            {dt('confirm')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ───────────────────────── 日期时间（YYYY-MM-DDTHH:mm，日期+时间分开） ─────────────────────────
function splitDateTime(s?: string): { date: string; time: string } {
  if (!s) return { date: '', time: '' }
  const [d = '', t = ''] = s.trim().split(/[ T]/)
  return { date: d, time: t.slice(0, 5) }
}
function joinDateTime(date: string, time: string): string {
  if (!date) return ''
  return `${date}T${time || '00:00'}`
}

export function DateTimePicker({
  value,
  onChange,
  disabled,
  className,
}: {
  value?: string
  onChange: (v: string) => void
  disabled?: boolean
  className?: string
}) {
  const { date, time } = splitDateTime(value)
  return (
    <div className={cn('flex gap-2', className)}>
      <DatePicker
        value={date}
        disabled={disabled}
        className="flex-1"
        onChange={(d) => onChange(joinDateTime(d, time))}
      />
      <TimePicker
        value={time}
        disabled={disabled || !date}
        className="w-28"
        onChange={(tm) => onChange(joinDateTime(date, tm))}
      />
    </div>
  )
}

// ───────────────────────── 月份（YYYY-MM，年导航 + 12 月网格） ─────────────────────────
export function MonthPicker({
  value,
  onChange,
  disabled,
  placeholder,
  className,
}: {
  value?: string
  onChange: (v: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [vy, vm] = (value ?? '').split('-').map(Number)
  const [viewYear, setViewYear] = React.useState(
    () => vy || new Date().getFullYear(),
  )
  // 打开时把视图年对齐到当前选中值
  React.useEffect(() => {
    if (open && vy) setViewYear(vy)
  }, [open, vy])

  // 本地化月份名 / 年份显示（按当前界面语言）。
  const monthLabels = React.useMemo(() => {
    const fmt = new Intl.DateTimeFormat(intlLocale(), { month: 'short' })
    return Array.from({ length: 12 }, (_, i) =>
      fmt.format(new Date(2020, i, 1)),
    )
  }, [])
  const yearLabel = React.useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale(), { year: 'numeric' }).format(
        new Date(viewYear, 0, 1),
      ),
    [viewYear],
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            fieldBaseClass,
            fieldSizeClass,
            'flex w-full items-center gap-2 text-left',
            !value && 'text-text-4',
            className,
          )}
        >
          <CalendarIcon className="size-4 shrink-0 text-text-3" />
          <span className="min-w-0 truncate">
            {value || placeholder || dt('pickMonth')}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <div className="mb-2 flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setViewYear((y) => y - 1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-sm font-medium tabular-nums">{yearLabel}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setViewYear((y) => y + 1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {monthLabels.map((label, i) => {
            const on = vy === viewYear && vm === i + 1
            return (
              <Button
                key={label}
                type="button"
                variant={on ? 'default' : 'ghost'}
                size="sm"
                onClick={() => {
                  onChange(`${viewYear}-${pad2(i + 1)}`)
                  setOpen(false)
                }}
              >
                {label}
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
