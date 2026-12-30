import type { DocType, SealType, StampMethod } from '@/lib/types'

export const ALL_SEAL_TYPES: Array<SealType> = [
  'company_seal',
  'contract_seal',
  'finance_seal',
  'invoice_seal',
  'legal_rep_seal',
  'hr_seal',
  'other',
]

export const ALL_DOC_TYPES: Array<DocType> = [
  'contract',
  'bidding',
  'bank_tax',
  'business_license',
  'hr_cert',
  'other',
]

export const ALL_STAMP_METHODS: Array<StampMethod> = [
  'single',
  'perforation',
  'double_sided',
  'both',
]

export function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function defaultReturnDatetimeLocal(): string {
  const dt = new Date(Date.now() + 24 * 3_600_000)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}T18:00`
}

export function formatDateTimeShort(raw?: string | null): string {
  if (!raw) return '-'
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return raw.slice(0, 16).replace('T', ' ')
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d} ${hh}:${mm}`
}

export function formatDateShort(raw?: string | null): string {
  if (!raw) return '-'
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return raw.slice(0, 10)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function formatMoney(amount: number, compact = false): string {
  if (!Number.isFinite(amount) || amount <= 0) return '-'
  if (compact && amount >= 10000) {
    return `¥${(amount / 10000).toFixed(amount % 10000 === 0 ? 0 : 1)}万`
  }
  return `¥${amount.toLocaleString('zh-CN', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatDurationHours(hours: number, locale: 'zh' | 'en'): string {
  const h = Math.max(0, Math.round(hours))
  if (h < 24) {
    return locale === 'en' ? `${h}h` : `${h} 小时`
  }
  const days = Math.floor(h / 24)
  const rem = h % 24
  if (locale === 'en') {
    return rem > 0 ? `${days}d ${rem}h` : `${days}d`
  }
  return rem > 0 ? `${days} 天 ${rem} 小时` : `${days} 天`
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function isPreviewableImage(mime: string): boolean {
  return (
    mime.startsWith('image/') &&
    !mime.toLowerCase().includes('svg')
  )
}
