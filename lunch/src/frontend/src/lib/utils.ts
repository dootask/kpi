import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatYuan(cents: number): string {
  const neg = cents < 0
  const abs = Math.abs(Math.round(cents))
  const yuan = Math.floor(abs / 100)
  const fen = abs % 100
  return `${neg ? '-' : ''}¥${yuan}.${fen < 10 ? `0${fen}` : fen}`
}

export function formatCountdown(cutoffAt: number, nowMs: number, isZh: boolean): string {
  const diff = cutoffAt - nowMs
  if (diff <= 0) return isZh ? '已截止' : 'Closed'
  const totalSec = Math.floor(diff / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h >= 24) {
    const days = Math.floor(h / 24)
    const rh = h % 24
    return isZh ? `剩 ${days}天 ${rh}小时` : `${days}d ${rh}h left`
  }
  if (h > 0) {
    return isZh ? `剩 ${h}时${m}分` : `${h}h ${m}m left`
  }
  return isZh ? `剩 ${m}分${s}秒` : `${m}m ${s}s left`
}

export function formatDateTimeShort(ms: number): string {
  if (!ms || ms <= 0) return '—'
  const d = new Date(ms)
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function formatPlainTextToTaskHtml(text: string): string {
  const escape = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  return text
    .split('\n')
    .map((line) => (line.trim() === '' ? '<p><br></p>' : `<p>${escape(line)}</p>`))
    .join('')
}

export function createIdempotencyKey(prefix = 'ord'): string {
  const rnd = Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now()}_${rnd}`
}
