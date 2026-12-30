import * as React from 'react'
import { CalendarIcon, X } from 'lucide-react'
import { Calendar } from '#/components/ui/calendar.tsx'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover.tsx'
import { cn } from '#/lib/utils.ts'
import { fieldBaseClass, fieldSizeClass } from '#/components/ui/controls'

// 字符串 'YYYY-MM-DD' <-> Date（按本地日期，避免时区偏移）
function toDate(value?: string | null): Date | undefined {
  if (!value) return undefined
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return undefined
  return new Date(y, m - 1, d)
}
function toStr(date?: Date): string | undefined {
  if (!date) return undefined
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * 统一的日期选择器（shadcn Popover + Calendar）。插件内所有日期选择都用它。
 * value/onChange 走 'YYYY-MM-DD' 字符串，便于直接存库与传接口。
 */
export function DatePicker({
  value,
  onChange,
  placeholder = '选择日期',
  clearable = true,
  className,
  id,
}: {
  value?: string | null
  onChange: (value: string | undefined) => void
  placeholder?: string
  clearable?: boolean
  className?: string
  id?: string
}) {
  const [open, setOpen] = React.useState(false)
  const selected = toDate(value)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            fieldBaseClass,
            fieldSizeClass,
            'flex w-full items-center gap-2 text-left [&_svg]:size-4 [&_svg]:shrink-0',
            !selected && 'text-text-4',
            className,
          )}
        >
          <CalendarIcon className="text-text-3" />
          <span className="min-w-0 truncate">
            {selected ? value?.slice(0, 10) : placeholder}
          </span>
          {clearable && selected && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="清除"
              className="ml-auto inline-flex rounded p-0.5 text-text-3 hover:bg-fill-hover hover:text-foreground"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onChange(undefined)
              }}
            >
              <X className="size-3.5" />
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          onSelect={(d) => {
            onChange(toStr(d))
            setOpen(false)
          }}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  )
}
