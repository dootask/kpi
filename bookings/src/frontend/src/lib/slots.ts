import type {
  AvailabilityException,
  Booking,
  TimeRange,
  TimeSlot,
  UserLite,
  WeeklyHours,
} from '@/lib/types'

export const DEFAULT_TIMEZONE = 'Asia/Shanghai'

export const ALLOWED_DURATIONS = [15, 30, 45, 60, 90] as const

export const SUPPORTED_TIMEZONES = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Asia/Singapore',
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
] as const

export function defaultWeeklyHours(): WeeklyHours {
  const workday: Array<TimeRange> = [
    { start: '09:30', end: '12:00' },
    { start: '14:00', end: '18:00' },
  ]
  return {
    '0': [],
    '1': workday.map((r) => ({ ...r })),
    '2': workday.map((r) => ({ ...r })),
    '3': workday.map((r) => ({ ...r })),
    '4': workday.map((r) => ({ ...r })),
    '5': workday.map((r) => ({ ...r })),
    '6': [],
  }
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64)
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date())
    return true
  } catch {
    return false
  }
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return h * 60 + min
}

export function formatMinutesToHHmm(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60) % 24
  const m = totalMinutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** 提取指定 Date 在目标 IANA 时区下的年月日时分 */
export function getZonedParts(
  date: Date,
  timezone = DEFAULT_TIMEZONE,
): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number // 0=Sun .. 6=Sat
  isoDate: string // YYYY-MM-DD
  hhmm: string // HH:mm
} {
  const tz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  })
  const parts = dtf.formatToParts(date)
  const map: Record<string, string> = {}
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value
  }
  const year = Number(map.year)
  const month = Number(map.month)
  const day = Number(map.day)
  const hour = Number(map.hour === '24' ? '0' : map.hour)
  const minute = Number(map.minute)
  const second = Number(map.second)
  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  }
  const weekday = wdMap[map.weekday] ?? 0
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday,
    isoDate: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  }
}

/** 将目标时区的本地日期与时分转换为精确 UTC Date */
export function zonedLocalToUtc(
  isoDate: string,
  hhmm: string,
  timezone = DEFAULT_TIMEZONE,
): Date {
  const tz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  const tm = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!dm || !tm) {
    throw new Error(`Invalid date or time: ${isoDate} ${hhmm}`)
  }
  const year = Number(dm[1])
  const month = Number(dm[2])
  const day = Number(dm[3])
  const hour = Number(tm[1])
  const minute = Number(tm[2])

  // 初次猜测为同一数字的 UTC 时间，然后通过 getZonedParts 修正偏移（支持任意 IANA 时区含 DST）
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0)
  let guess = new Date(targetAsUtcMs)
  for (let i = 0; i < 2; i++) {
    const zp = getZonedParts(guess, tz)
    const zonedAsUtcMs = Date.UTC(
      zp.year,
      zp.month - 1,
      zp.day,
      zp.hour,
      zp.minute,
      zp.second,
      0,
    )
    const diffMs = targetAsUtcMs - zonedAsUtcMs
    if (diffMs === 0) break
    guess = new Date(guess.getTime() + diffMs)
  }
  return guess
}

export function addDaysIsoDate(isoDate: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!m) return isoDate
  const dt = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays),
  )
  return dt.toISOString().slice(0, 10)
}

export function diffCalendarDays(fromIsoDate: string, toIsoDate: string): number {
  const a = Date.parse(`${fromIsoDate}T00:00:00Z`)
  const b = Date.parse(`${toIsoDate}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

export function getWeekdayForIsoDate(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!m) return 0
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()
}

export interface ExistingBookingInterval {
  id?: string
  startTime: string
  endTime: string
  bufferBeforeMinutes: number
  bufferAfterMinutes: number
  status: string
  eventTypeId?: string
}

export interface ComputeUserDaySlotsInput {
  date: string // YYYY-MM-DD in target timezone
  timezone: string
  durationMinutes: number
  bufferBeforeMinutes: number
  bufferAfterMinutes: number
  minNoticeHours: number
  maxAdvanceDays: number
  dailyLimit: number
  weeklyHours: WeeklyHours
  exception?: Pick<AvailabilityException, 'isUnavailable' | 'slots'> | null
  existingBookings: Array<ExistingBookingInterval>
  eventTypeId?: string
  excludeBookingId?: string
  now?: Date
}

/** 区间重叠判定（含双向缓冲时间） */
export function hasIntervalConflict(
  candStartMs: number,
  candEndMs: number,
  candBufBeforeMin: number,
  candBufAfterMin: number,
  existing: ExistingBookingInterval,
): boolean {
  if (existing.status !== 'confirmed') return false
  const existStartMs = Date.parse(existing.startTime)
  const existEndMs = Date.parse(existing.endTime)
  if (Number.isNaN(existStartMs) || Number.isNaN(existEndMs)) return false

  const blockedStart = existStartMs - Math.max(0, existing.bufferBeforeMinutes) * 60_000
  const blockedEnd = existEndMs + Math.max(0, existing.bufferAfterMinutes) * 60_000

  const candWindowStart = candStartMs - Math.max(0, candBufBeforeMin) * 60_000
  const candWindowEnd = candEndMs + Math.max(0, candBufAfterMin) * 60_000

  // 若候选项本身与已有预约（含各自缓冲）存在交叉即冲突
  const candHitsExistBuffer = candStartMs < blockedEnd && candEndMs > blockedStart
  const existHitsCandBuffer = existStartMs < candWindowEnd && existEndMs > candWindowStart
  return candHitsExistBuffer || existHitsCandBuffer
}

/**
 * 纯函数冲突检测与时间槽计算引擎：
 * 自动排除例外不可用日、过去/超出预约窗口日期、单日预约上限、最少提前小时数、已确认预约及前后缓冲时间。
 */
export function computeUserDaySlots(
  input: ComputeUserDaySlotsInput,
): Array<TimeSlot> {
  const tz = isValidTimezone(input.timezone) ? input.timezone : DEFAULT_TIMEZONE
  const now = input.now ?? new Date()
  const todayIso = getZonedParts(now, tz).isoDate

  const dayDiff = diffCalendarDays(todayIso, input.date)
  if (dayDiff < 0) return []
  if (input.maxAdvanceDays > 0 && dayDiff > input.maxAdvanceDays) return []

  // 例外日期优先：若标记不可用则整日无槽；否则若配置自定义区间则覆盖周模板
  if (input.exception) {
    if (input.exception.isUnavailable) return []
  }

  const weekday = String(getWeekdayForIsoDate(input.date))
  const ranges: Array<TimeRange> =
    input.exception && !input.exception.isUnavailable && input.exception.slots.length > 0
      ? input.exception.slots
      : (input.weeklyHours[weekday] ?? [])

  if (ranges.length === 0) return []

  const activeBookings = input.existingBookings.filter(
    (b) => b.status === 'confirmed' && (!input.excludeBookingId || b.id !== input.excludeBookingId),
  )

  // 单日预约上限检查（按目标时区当日已确认的预约计数）
  if (input.dailyLimit > 0) {
    const dayConfirmedCount = activeBookings.filter((b) => {
      if (input.eventTypeId && b.eventTypeId && b.eventTypeId !== input.eventTypeId) {
        return false
      }
      const bDate = getZonedParts(new Date(b.startTime), tz).isoDate
      return bDate === input.date
    }).length
    if (dayConfirmedCount >= input.dailyLimit) {
      return []
    }
  }

  const duration = Math.max(5, input.durationMinutes)
  const step = duration <= 15 ? 15 : 30
  const earliestStartMs = now.getTime() + Math.max(0, input.minNoticeHours) * 3_600_000

  const slots: Array<TimeSlot> = []
  const seenStarts = new Set<string>()

  for (const range of ranges) {
    const startMin = parseTimeToMinutes(range.start)
    const endMin = parseTimeToMinutes(range.end)
    if (startMin === null || endMin === null || endMin <= startMin) continue

    for (let m = startMin; m + duration <= endMin; m += step) {
      const startLabel = formatMinutesToHHmm(m)
      const endLabel = formatMinutesToHHmm(m + duration)
      const startUtc = zonedLocalToUtc(input.date, startLabel, tz)
      const endUtc = new Date(startUtc.getTime() + duration * 60_000)
      const startMs = startUtc.getTime()
      const endMs = endUtc.getTime()

      if (startMs < earliestStartMs) continue

      const isoStart = startUtc.toISOString()
      if (seenStarts.has(isoStart)) continue

      const conflict = activeBookings.some((b) =>
        hasIntervalConflict(
          startMs,
          endMs,
          input.bufferBeforeMinutes,
          input.bufferAfterMinutes,
          b,
        ),
      )
      if (conflict) continue

      seenStarts.add(isoStart)
      slots.push({
        startTime: isoStart,
        endTime: endUtc.toISOString(),
        label: startLabel,
        endLabel,
      })
    }
  }

  slots.sort((a, b) => a.startTime.localeCompare(b.startTime))
  return slots
}

/**
 * 团队轮询（Round-Robin）选人纯函数：
 * 在该时段空闲的成员中，优先分配给近期接单数最少的成员；接单数相同则按配置顺序确定性分配。
 */
export function pickRoundRobinHost(params: {
  hosts: Array<UserLite>
  availableHostIds: Set<number>
  recentBookingCounts: Map<number, number>
}): UserLite | null {
  let best: UserLite | null = null
  let bestCount = Number.POSITIVE_INFINITY

  for (const host of params.hosts) {
    if (!params.availableHostIds.has(host.userid)) continue
    const cnt = params.recentBookingCounts.get(host.userid) ?? 0
    if (cnt < bestCount) {
      best = host
      bestCount = cnt
    }
  }
  return best
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function formatIcsUtc(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  )
}

/** 生成标准 RFC 5545 `.ics` 日历文件内容 */
export function buildIcsContent(
  booking: Pick<
    Booking,
    | 'bookingCode'
    | 'eventTitle'
    | 'startTime'
    | 'endTime'
    | 'meetingType'
    | 'meetingLocation'
    | 'hostUserName'
    | 'guestName'
    | 'guestNotes'
    | 'status'
  >,
): string {
  const nowUtc = formatIcsUtc(new Date().toISOString())
  const dtStart = formatIcsUtc(booking.startTime)
  const dtEnd = formatIcsUtc(booking.endTime)
  const summary = `${booking.eventTitle} (${booking.bookingCode})`

  const meetingLabel =
    booking.meetingType === 'online'
      ? '线上会议'
      : booking.meetingType === 'phone'
        ? '电话沟通'
        : '线下面谈'

  const descParts = [
    `预约编号: ${booking.bookingCode}`,
    `接待人: ${booking.hostUserName}`,
    `预约访客: ${booking.guestName}`,
    `会议方式: ${meetingLabel}`,
  ]
  if (booking.meetingLocation) {
    descParts.push(`会议地址/链接: ${booking.meetingLocation}`)
  }
  if (booking.guestNotes) {
    descParts.push(`访客备注: ${booking.guestNotes}`)
  }

  const icsStatus = booking.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bookings//Calendar 0.1.0//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${booking.bookingCode}@bookings.local`,
    `DTSTAMP:${nowUtc}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    `LOCATION:${escapeIcsText(booking.meetingLocation || meetingLabel)}`,
    `STATUS:${icsStatus}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]

  return `${lines.join('\r\n')}\r\n`
}

export function formatBookingTimeRange(
  startIso: string,
  endIso: string,
  timezone = DEFAULT_TIMEZONE,
): { date: string; startHHmm: string; endHHmm: string; full: string } {
  const s = getZonedParts(new Date(startIso), timezone)
  const e = getZonedParts(new Date(endIso), timezone)
  return {
    date: s.isoDate,
    startHHmm: s.hhmm,
    endHHmm: e.hhmm,
    full: `${s.isoDate} ${s.hhmm}-${e.hhmm}`,
  }
}
