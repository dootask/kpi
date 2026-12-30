import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: Array<ClassValue>): string {
  return twMerge(clsx(inputs))
}

export function formatEventTimeRange(
  startTime: string,
  endTime: string,
  locale: 'zh' | 'en' = 'zh',
): string {
  if (!startTime) return ''
  const s = startTime.replace('T', ' ').slice(0, 16)
  const e = endTime ? endTime.replace('T', ' ').slice(0, 16) : ''
  if (!e) return s
  if (s.slice(0, 10) === e.slice(0, 10)) {
    return `${s} – ${e.slice(11, 16)}`
  }
  return locale === 'zh' ? `${s} 至 ${e}` : `${s} – ${e}`
}

export function formatTimestamp(tsMs: number, locale: 'zh' | 'en' = 'zh'): string {
  if (!tsMs || tsMs <= 0) return '—'
  const d = new Date(tsMs)
  if (Number.isNaN(d.getTime())) return '—'
  const y = d.getFullYear()
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const da = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return locale === 'zh' ? `${y}-${mo}-${da} ${h}:${mi}` : `${y}-${mo}-${da} ${h}:${mi}`
}

export function formatCountdown(
  startTime: string,
  endTime: string,
  status: string,
  locale: 'zh' | 'en',
): string {
  if (status === 'cancelled') return locale === 'zh' ? '已取消' : 'Cancelled'
  if (status === 'ended') return locale === 'zh' ? '已结束' : 'Ended'
  if (status === 'ongoing') return locale === 'zh' ? '正在进行中' : 'Happening now'
  const start = new Date(startTime).getTime()
  const end = endTime ? new Date(endTime).getTime() : 0
  const now = Date.now()
  if (Number.isNaN(start)) return ''
  if (end > 0 && now > end) return locale === 'zh' ? '已结束' : 'Ended'
  if (now >= start) return locale === 'zh' ? '正在进行中' : 'In progress'
  const diffMin = Math.max(1, Math.round((start - now) / 60000))
  const days = Math.floor(diffMin / 1440)
  const hours = Math.floor((diffMin % 1440) / 60)
  const mins = diffMin % 60
  if (days > 0) {
    return locale === 'zh'
      ? `距开始还有 ${days} 天 ${hours} 小时`
      : `Starts in ${days}d ${hours}h`
  }
  if (hours > 0) {
    return locale === 'zh'
      ? `距开始还有 ${hours} 小时 ${mins} 分钟`
      : `Starts in ${hours}h ${mins}m`
  }
  return locale === 'zh'
    ? `距开始还有 ${mins} 分钟`
    : `Starts in ${mins}m`
}
