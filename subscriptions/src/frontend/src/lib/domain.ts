import type {
  BillingCycle,
  CurrencyCode,
  SubscriptionCategory,
} from '@/lib/types'

export const ALL_CATEGORIES: Array<SubscriptionCategory> = [
  'domain',
  'ssl',
  'cloud',
  'saas',
  'ai_api',
  'broadband_rent',
  'other',
]

export const ALL_CYCLES: Array<BillingCycle> = [
  'monthly',
  'quarterly',
  'semiannual',
  'annual',
  'custom',
]

export const ALL_CURRENCIES: Array<CurrencyCode> = [
  'CNY',
  'USD',
  'EUR',
  'HKD',
  'GBP',
  'JPY',
]

export const DEFAULT_EXCHANGE_RATES: Record<CurrencyCode, number> = {
  CNY: 1,
  USD: 7.25,
  EUR: 7.85,
  HKD: 0.93,
  GBP: 9.15,
  JPY: 0.048,
}

export function currencySymbol(currency: string): string {
  switch (currency.toUpperCase()) {
    case 'USD':
      return '$'
    case 'EUR':
      return '€'
    case 'HKD':
      return 'HK$'
    case 'GBP':
      return '£'
    case 'JPY':
      return '¥'
    default:
      return '¥'
  }
}

export function formatMoney(
  amount: number,
  currency: string = 'CNY',
  compact = false,
): string {
  const num = Number.isFinite(amount) ? amount : 0
  const sym = currencySymbol(currency)
  if (compact && Math.abs(num) >= 100000) {
    return `${sym}${(num / 10000).toFixed(1)}w`
  }
  const hasFraction = Math.abs(num - Math.round(num)) > 0.005
  return `${sym}${num.toLocaleString('en-US', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  })}`
}

export function todayIsoDate(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function currentYearMonth(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr) || new Date().getFullYear()
  const m = Number(mStr) || new Date().getMonth() + 1
  const total = y * 12 + (m - 1) + deltaMonths
  const ny = Math.floor(total / 12)
  const nm = ((total % 12) + 12) % 12 + 1
  return `${ny}-${String(nm).padStart(2, '0')}`
}

export function formatDateShort(raw?: string | null): string {
  if (!raw) return '-'
  return raw.slice(0, 10)
}

export function formatDateTime(raw?: string | null): string {
  if (!raw) return '-'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16).replace('T', ' ')
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function computeNormalizedCosts(
  amount: number,
  exchangeRate: number,
  cycle: BillingCycle,
  customDays: number,
): { amountCny: number; monthlyCny: number; annualCny: number } {
  const rate = exchangeRate > 0 ? exchangeRate : 1
  const amountCny = Math.round(amount * rate * 100) / 100
  const days = customDays > 0 ? customDays : 30
  let monthly = amountCny
  let annual = amountCny * 12
  if (cycle === 'quarterly') {
    monthly = amountCny / 3
    annual = amountCny * 4
  } else if (cycle === 'semiannual') {
    monthly = amountCny / 6
    annual = amountCny * 2
  } else if (cycle === 'annual') {
    monthly = amountCny / 12
    annual = amountCny
  } else if (cycle === 'custom') {
    monthly = (amountCny * 30) / days
    annual = (amountCny * 365) / days
  }
  return {
    amountCny,
    monthlyCny: Math.round(monthly * 100) / 100,
    annualCny: Math.round(annual * 100) / 100,
  }
}

export function advanceBillingDateClient(
  dueDate: string,
  cycle: BillingCycle,
  customDays: number,
): string {
  const parts = dueDate.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return todayIsoDate()
  }
  const [y, m, d] = parts
  if (cycle === 'custom') {
    const dt = new Date(Date.UTC(y, m - 1, d))
    dt.setUTCDate(dt.getUTCDate() + Math.max(1, customDays || 30))
    return dt.toISOString().slice(0, 10)
  }
  const addMonths =
    cycle === 'monthly'
      ? 1
      : cycle === 'quarterly'
        ? 3
        : cycle === 'semiannual'
          ? 6
          : 12
  const total = y * 12 + (m - 1) + addMonths
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const maxDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  const nd = Math.min(d, maxDay)
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`
}
