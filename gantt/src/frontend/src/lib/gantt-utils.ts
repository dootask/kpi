import type { DepType, MilestoneItem, TaskItem, ZoomScale } from '#/lib/types'

export const DAY_MS = 86_400_000

export function dayWidthForScale(scale: ZoomScale): number {
  switch (scale) {
    case 'day':
      return 44
    case 'week':
      return 26
    case 'month':
      return 12
    case 'quarter':
      return 5
  }
}

export function dayStartUtcMs(ms: number): number {
  if (!ms || ms <= 0) return 0
  return Math.floor(ms / DAY_MS) * DAY_MS
}

export function todayUtcMs(): number {
  const now = new Date()
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
}

export function formatYmdUtc(ms: number): string {
  if (!ms || ms <= 0) return ''
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${mo}-${day}`
}

export function formatShortMdUtc(ms: number): string {
  if (!ms || ms <= 0) return ''
  const d = new Date(ms)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`
}

export function parseYmdToUtcMs(ymd: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!m) return 0
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/**
 * Format timestamp for DooTask `api/project/task/update` `times: ["YYYY-MM-DD HH:mm", "YYYY-MM-DD HH:mm"]`.
 */
export function formatDooTaskTimesStr(ms: number, isEnd: boolean): string {
  const ymd = formatYmdUtc(ms)
  if (!ymd) return ''
  return `${ymd} ${isEnd ? '18:00' : '09:00'}`
}

export function durationDaysInclusive(startMs: number, endMs: number): number {
  if (startMs <= 0 || endMs <= 0) return 0
  const s = dayStartUtcMs(startMs)
  const e = dayStartUtcMs(endMs)
  return Math.max(1, Math.round((e - s) / DAY_MS) + 1)
}

export interface TimelineRange {
  startMs: number
  endMs: number
  totalDays: number
  dayWidth: number
  totalWidth: number
}

export function computeTimelineRange(
  tasks: Array<TaskItem>,
  milestones: Array<MilestoneItem>,
  scale: ZoomScale,
): TimelineRange {
  const today = todayUtcMs()
  let minMs = today - 10 * DAY_MS
  let maxMs = today + 35 * DAY_MS

  for (const t of tasks) {
    if (t.startAtMs > 0) {
      const s = dayStartUtcMs(t.startAtMs)
      if (s < minMs) minMs = s
    }
    if (t.endAtMs > 0) {
      const e = dayStartUtcMs(t.endAtMs)
      if (e > maxMs) maxMs = e
    }
    if (t.baseline) {
      const bs = dayStartUtcMs(t.baseline.baselineStartAtMs)
      const be = dayStartUtcMs(t.baseline.baselineEndAtMs)
      if (bs > 0 && bs < minMs) minMs = bs
      if (be > 0 && be > maxMs) maxMs = be
    }
  }
  for (const m of milestones) {
    if (m.targetDateMs > 0) {
      const d = dayStartUtcMs(m.targetDateMs)
      if (d < minMs) minMs = d
      if (d > maxMs) maxMs = d
    }
  }

  const padBefore = scale === 'quarter' ? 21 : scale === 'month' ? 14 : 7
  const padAfter = scale === 'quarter' ? 45 : scale === 'month' ? 28 : 14
  const startMs = minMs - padBefore * DAY_MS
  const endMs = maxMs + padAfter * DAY_MS
  const minDays =
    scale === 'quarter' ? 180 : scale === 'month' ? 90 : scale === 'week' ? 45 : 28
  const rawDays = Math.round((endMs - startMs) / DAY_MS) + 1
  const totalDays = Math.max(minDays, rawDays)
  const dayWidth = dayWidthForScale(scale)
  return {
    startMs,
    endMs: startMs + (totalDays - 1) * DAY_MS,
    totalDays,
    dayWidth,
    totalWidth: totalDays * dayWidth,
  }
}

export function msToX(ms: number, range: TimelineRange): number {
  const dayIdx = (dayStartUtcMs(ms) - range.startMs) / DAY_MS
  return dayIdx * range.dayWidth
}

export function barGeometry(
  startMs: number,
  endMs: number,
  range: TimelineRange,
): { left: number; width: number } {
  const s = dayStartUtcMs(startMs)
  const e = Math.max(s, dayStartUtcMs(endMs))
  const left = ((s - range.startMs) / DAY_MS) * range.dayWidth
  const days = Math.round((e - s) / DAY_MS) + 1
  const width = Math.max(range.dayWidth, days * range.dayWidth)
  return { left, width }
}

export interface HeaderGroupTick {
  key: string
  label: string
  left: number
  width: number
}

export interface HeaderSubTick {
  key: string
  label: string
  left: number
  width: number
  isWeekend: boolean
  isToday: boolean
}

export function buildTimelineHeaders(
  range: TimelineRange,
  scale: ZoomScale,
  locale: 'zh' | 'en',
): { topTicks: Array<HeaderGroupTick>; subTicks: Array<HeaderSubTick> } {
  const today = todayUtcMs()
  const topTicks: Array<HeaderGroupTick> = []
  const subTicks: Array<HeaderSubTick> = []

  // Top ticks: Year-Month (for day/week/month) or Year-Quarter (for quarter)
  let curTopKey = ''
  let curTopStart = 0
  let curTopDays = 0

  const flushTop = () => {
    if (!curTopKey || curTopDays <= 0) return
    topTicks.push({
      key: `${curTopKey}-${curTopStart}`,
      label: curTopKey,
      left: curTopStart * range.dayWidth,
      width: curTopDays * range.dayWidth,
    })
  }

  for (let i = 0; i < range.totalDays; i++) {
    const ms = range.startMs + i * DAY_MS
    const d = new Date(ms)
    const y = d.getUTCFullYear()
    const mo = d.getUTCMonth() + 1
    const day = d.getUTCDate()
    const dow = d.getUTCDay()
    const isWeekend = dow === 0 || dow === 6
    const isToday = ms === today

    const topLabel =
      scale === 'quarter'
        ? `${y} Q${Math.floor((mo - 1) / 3) + 1}`
        : locale === 'zh'
          ? `${y}年${mo}月`
          : `${y}-${String(mo).padStart(2, '0')}`

    if (topLabel !== curTopKey) {
      flushTop()
      curTopKey = topLabel
      curTopStart = i
      curTopDays = 1
    } else {
      curTopDays += 1
    }

    if (scale === 'day') {
      const wd =
        locale === 'zh'
          ? ['日', '一', '二', '三', '四', '五', '六'][dow]
          : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][dow]
      subTicks.push({
        key: `d-${i}`,
        label: `${day} ${wd}`,
        left: i * range.dayWidth,
        width: range.dayWidth,
        isWeekend,
        isToday,
      })
    } else if (scale === 'week') {
      subTicks.push({
        key: `w-${i}`,
        label: String(day),
        left: i * range.dayWidth,
        width: range.dayWidth,
        isWeekend,
        isToday,
      })
    } else if (scale === 'month') {
      // Show week start labels (Monday or 1st)
      if (dow === 1 || i === 0) {
        subTicks.push({
          key: `m-${i}`,
          label: `${mo}/${day}`,
          left: i * range.dayWidth,
          width: 7 * range.dayWidth,
          isWeekend: false,
          isToday: false,
        })
      }
    } else {
      // Quarter: show month ticks
      if (day === 1 || i === 0) {
        const nextMonth = Date.UTC(y, mo, 1)
        const spanDays = Math.max(
          1,
          Math.min(
            range.totalDays - i,
            Math.round((nextMonth - ms) / DAY_MS),
          ),
        )
        subTicks.push({
          key: `q-${i}`,
          label: locale === 'zh' ? `${mo}月` : `M${mo}`,
          left: i * range.dayWidth,
          width: spanDays * range.dayWidth,
          isWeekend: false,
          isToday: false,
        })
      }
    }
  }
  flushTop()
  return { topTicks, subTicks }
}

/**
 * Compute smooth SVG cubic Bezier path for FS / SS / FF task dependency arrow.
 */
export function buildDependencyPath(
  from: { left: number; width: number; centerY: number },
  to: { left: number; width: number; centerY: number },
  depType: DepType,
): string {
  const x1 = depType === 'SS' ? from.left : from.left + from.width
  const y1 = from.centerY
  const x2 = depType === 'FF' ? to.left + to.width : to.left
  const y2 = to.centerY

  if (depType === 'FS') {
    const dx = x2 - x1
    if (dx >= 14) {
      const midX = x1 + Math.max(16, dx * 0.5)
      return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
    }
    // Wrap-around elbow for overlapping/backward FS
    const outX = x1 + 14
    const inX = x2 - 14
    const midY = y1 + (y2 >= y1 ? 18 : -18)
    return `M ${x1} ${y1} L ${outX} ${y1} Q ${outX + 6} ${y1} ${outX + 6} ${midY} L ${inX - 6} ${midY} Q ${inX} ${midY} ${inX} ${y2} L ${x2} ${y2}`
  }

  if (depType === 'SS') {
    const bendX = Math.min(x1, x2) - 18
    return `M ${x1} ${y1} C ${bendX} ${y1}, ${bendX} ${y2}, ${x2} ${y2}`
  }

  // FF
  const bendX = Math.max(x1, x2) + 18
  return `M ${x1} ${y1} C ${bendX} ${y1}, ${bendX} ${y2}, ${x2} ${y2}`
}

const PROJECT_COLORS = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#8b5cf6',
  '#0ea5e9',
  '#ec4899',
  '#14b8a6',
]

export function projectAccentColor(projectId: number): string {
  return PROJECT_COLORS[Math.abs(projectId) % PROJECT_COLORS.length]
}
