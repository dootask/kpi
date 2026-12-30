export function formatDateYmd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseDateYmd(ymd: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!m) return new Date(NaN)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0)
}

export function isValidYmd(ymd: string): boolean {
  const d = parseDateYmd(ymd)
  return !Number.isNaN(d.getTime()) && formatDateYmd(d) === ymd.trim()
}

export function todayYmd(now: Date = new Date()): string {
  return formatDateYmd(now)
}

export function getWeekStart(dateOrYmd: Date | string = new Date()): string {
  const d =
    typeof dateOrYmd === 'string'
      ? parseDateYmd(dateOrYmd)
      : new Date(
          dateOrYmd.getFullYear(),
          dateOrYmd.getMonth(),
          dateOrYmd.getDate(),
          12,
          0,
          0,
          0,
        )
  if (Number.isNaN(d.getTime())) {
    return getWeekStart(new Date())
  }
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return formatDateYmd(d)
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = parseDateYmd(ymd)
  if (Number.isNaN(d.getTime())) return ymd
  d.setDate(d.getDate() + days)
  return formatDateYmd(d)
}

export function getLast30DaysRange(now: Date = new Date()): {
  start: string
  end: string
} {
  const end = formatDateYmd(now)
  const start = addDaysYmd(end, -29)
  return { start, end }
}
