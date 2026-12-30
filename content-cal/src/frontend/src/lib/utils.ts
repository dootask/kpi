import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: Array<ClassValue>): string {
  return twMerge(clsx(inputs))
}

export function formatShortDateTime(raw: string): string {
  if (!raw) return '—'
  return raw.replace('T', ' ').slice(0, 16)
}

export function formatDateOnly(raw: string): string {
  if (!raw) return ''
  return raw.slice(0, 10)
}

export function formatTimeOnly(raw: string): string {
  if (!raw || raw.length < 16) return ''
  return raw.slice(11, 16)
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatCompactNumber(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}w`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function currentYearMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
}

export function shiftYearMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr) || new Date().getFullYear()
  const m = (Number(mStr) || 1) - 1 + delta
  const d = new Date(y, m, 1)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
}

export function formatTimestamp(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function hexToSoftBg(hex: string, alpha = 0.14): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return `rgba(47, 122, 229, ${alpha})`
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
