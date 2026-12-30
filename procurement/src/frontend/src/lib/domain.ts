import type { SupplierCategory } from '@/lib/types'

export const ALL_SUPPLIER_CATEGORIES: Array<SupplierCategory> = [
  'it_hardware',
  'office',
  'software',
  'marketing',
  'industrial',
  'service',
]

export function formatMoney(amount: number, currency = 'CNY'): string {
  const sym = currency === 'USD' ? '$' : '¥'
  const num = Number.isFinite(amount) ? amount : 0
  return `${sym}${num.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatCompactMoney(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0
  if (Math.abs(num) >= 10000) {
    return `¥${(num / 10000).toFixed(2)}万`
  }
  return formatMoney(num)
}

export function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDaysIsoClient(baseDate: string, days: number): string {
  const d = new Date(`${baseDate}T00:00:00`)
  if (Number.isNaN(d.getTime())) return todayIsoDate()
  d.setDate(d.getDate() + days)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
