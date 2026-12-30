const YMD_RE = /^\d{4}-\d{2}-\d{2}$/
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/

export function isValidYmd(value: string): boolean {
  if (!YMD_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  )
}

export function isValidTimeStr(value: string): boolean {
  return HHMM_RE.test(value)
}

export function formatYmd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayYmd(now: Date = new Date()): string {
  return formatYmd(now)
}

export function parseYmdLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d, 0, 0, 0, 0)
}

export function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** ISO weekday: 1 = Monday .. 7 = Sunday */
export function getIsoWeekday(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return day === 0 ? 7 : day
}

export function isWeekendYmd(ymd: string): boolean {
  const wd = getIsoWeekday(ymd)
  return wd === 6 || wd === 7
}

/** Monday of the week containing input date/ymd */
export function getWeekStart(input: Date | string): string {
  const ymd = typeof input === 'string' ? input : formatYmd(input)
  const wd = getIsoWeekday(ymd)
  return addDaysYmd(ymd, -(wd - 1))
}

export function listWeekDates(weekStart: string): Array<string> {
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(weekStart, i))
}

/** Returns start & end YMD of the full calendar grid (Mon..Sun rows) covering a month YYYY-MM */
export function getMonthGridRange(year: number, month1To12: number): {
  monthStart: string
  monthEnd: string
  gridStart: string
  gridEnd: string
  dates: Array<string>
} {
  const mm = String(month1To12).padStart(2, '0')
  const monthStart = `${year}-${mm}-01`
  const lastDay = new Date(Date.UTC(year, month1To12, 0)).getUTCDate()
  const monthEnd = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`
  const gridStart = getWeekStart(monthStart)
  const endWd = getIsoWeekday(monthEnd)
  const gridEnd = addDaysYmd(monthEnd, 7 - endWd)
  const dates: Array<string> = []
  let cur = gridStart
  while (cur <= gridEnd) {
    dates.push(cur)
    cur = addDaysYmd(cur, 1)
  }
  return { monthStart, monthEnd, gridStart, gridEnd, dates }
}

/** Enumerate dates inclusively from startYmd to endYmd (capped at maxDays) */
export function listDateRange(
  startYmd: string,
  endYmd: string,
  maxDays = 366,
): Array<string> {
  if (!isValidYmd(startYmd) || !isValidYmd(endYmd) || startYmd > endYmd) {
    return []
  }
  const res: Array<string> = []
  let cur = startYmd
  while (cur <= endYmd && res.length < maxDays) {
    res.push(cur)
    cur = addDaysYmd(cur, 1)
  }
  return res
}

/** Parse "HH:MM" (including "24:00") into minutes from midnight [0..1440] */
export function parseTimeToMinutes(timeStr: string): number {
  if (timeStr === '24:00') return 1440
  const m = /^(\d{2}):(\d{2})$/.exec(timeStr.trim())
  if (!m) return 0
  return Number(m[1]) * 60 + Number(m[2])
}

/** Format Date's local time as "HH:MM" */
export function formatHm(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/**
 * Check if a shift (startTime..endTime) assigned on `dutyDate` is active at `now`.
 * Supports:
 * - Full day: 00:00 - 24:00
 * - Daytime: 09:00 - 18:00
 * - Overnight cross-midnight: e.g. 22:00 - 08:00 (active on dutyDate [22:00..24:00) and dutyDate+1 [00:00..08:00))
 */
export function isShiftActiveAt(
  dutyDate: string,
  startTime: string,
  endTime: string,
  now: Date,
): boolean {
  const nowYmd = formatYmd(now)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const startMin = parseTimeToMinutes(startTime)
  const endMin = parseTimeToMinutes(endTime)

  // Full day (00:00 - 24:00 or equal start/end)
  if (startMin === 0 && endMin === 1440) {
    return nowYmd === dutyDate
  }
  if (startMin === endMin) {
    return nowYmd === dutyDate
  }

  // Same-day shift
  if (startMin < endMin) {
    if (nowYmd !== dutyDate) return false
    return nowMin >= startMin && nowMin < endMin
  }

  // Overnight shift: startMin > endMin (e.g. 22:00 - 08:00)
  if (nowYmd === dutyDate && nowMin >= startMin) {
    return true
  }
  const nextDate = addDaysYmd(dutyDate, 1)
  if (nowYmd === nextDate && nowMin < endMin) {
    return true
  }
  return false
}
