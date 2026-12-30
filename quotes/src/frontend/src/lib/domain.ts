import type {
  CatalogCategory,
  CurrencyCode,
  DiscountType,
  QuoteItemInput,
} from '@/lib/types'

export const ALL_CURRENCIES: Array<CurrencyCode> = ['CNY', 'USD', 'EUR', 'HKD']
export const ALL_TAX_RATES: Array<number> = [0, 6, 9, 13]
export const ALL_CATALOG_CATEGORIES: Array<CatalogCategory> = [
  'software',
  'service',
  'hardware',
  'support',
  'other',
]

export function round2(v: number): number {
  if (!Number.isFinite(v)) return 0
  const r = Math.round((v + Number.EPSILON) * 100) / 100
  return Object.is(r, -0) ? 0 : r
}

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo
  return Math.min(hi, Math.max(lo, v))
}

export function currencySymbol(currency: string): string {
  switch ((currency || 'CNY').toUpperCase()) {
    case 'USD':
      return '$'
    case 'EUR':
      return '€'
    case 'HKD':
      return 'HK$'
    default:
      return '¥'
  }
}

export function formatMoney(
  amount: number,
  currency: string = 'CNY',
  compact = false,
): string {
  const sym = currencySymbol(currency)
  const val = Number.isFinite(amount) ? amount : 0
  if (compact && Math.abs(val) >= 1000000) {
    return `${sym}${(val / 10000).toFixed(1)}万`
  }
  return `${sym}${val.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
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

export function offsetIsoDate(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDateTime(ms: number): string {
  if (!ms || ms <= 0) return '-'
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${h}:${min}`
}

export interface LiveQuoteTotals {
  lines: Array<{
    lineSubtotal: number
    lineTax: number
    lineTotal: number
    lineCost: number
  }>
  subtotalExclTax: number
  discountTotal: number
  taxTotal: number
  grandTotal: number
  costTotal: number
  grossProfit: number
  grossMargin: number
}

export function calculateQuoteTotals(
  items: Array<QuoteItemInput>,
  discountType: DiscountType,
  discountValue: number,
): LiveQuoteTotals {
  const rawSubs: Array<number> = []
  const lineCosts: Array<number> = []
  let rawSubSum = 0
  let lineDiscSum = 0
  let costSum = 0

  for (const it of items) {
    const qty = Math.max(0, Number(it.quantity) || 0)
    const up = Math.max(0, Number(it.unitPrice) || 0)
    const cp = Math.max(0, Number(it.costPrice) || 0)
    const dp = clamp(Number(it.discountPercent) || 0, 0, 100)
    const gross = round2(qty * up)
    const lDisc = round2((gross * dp) / 100)
    const lSub = round2(gross - lDisc)
    const lCost = round2(qty * cp)
    rawSubs.push(lSub)
    lineCosts.push(lCost)
    rawSubSum = round2(rawSubSum + lSub)
    lineDiscSum = round2(lineDiscSum + lDisc)
    costSum = round2(costSum + lCost)
  }

  let orderDisc = 0
  if (discountType === 'percent') {
    orderDisc = round2((rawSubSum * clamp(Number(discountValue) || 0, 0, 100)) / 100)
  } else if (discountType === 'amount') {
    orderDisc = round2(clamp(Number(discountValue) || 0, 0, rawSubSum))
  }

  const ratio = rawSubSum > 0 ? orderDisc / rawSubSum : 0
  const lines: LiveQuoteTotals['lines'] = []
  let taxSum = 0

  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    const lSub = rawSubs[i]
    const lCost = lineCosts[i]
    const tr = clamp(Number(it.taxRate) || 0, 0, 100)
    const taxable = orderDisc > 0 ? round2(lSub * (1 - ratio)) : lSub
    const lTax = round2((taxable * tr) / 100)
    const lTotal = round2(taxable + lTax)
    taxSum = round2(taxSum + lTax)
    lines.push({
      lineSubtotal: lSub,
      lineTax: lTax,
      lineTotal: lTotal,
      lineCost: lCost,
    })
  }

  const subtotalExclTax = round2(rawSubSum - orderDisc)
  const discountTotal = round2(lineDiscSum + orderDisc)
  const grandTotal = round2(subtotalExclTax + taxSum)
  const grossProfit = round2(subtotalExclTax - costSum)
  const grossMargin =
    subtotalExclTax > 0 ? round2((grossProfit / subtotalExclTax) * 100) : 0

  return {
    lines,
    subtotalExclTax,
    discountTotal,
    taxTotal: taxSum,
    grandTotal,
    costTotal: costSum,
    grossProfit,
    grossMargin,
  }
}

/** 人民币金额大写转换（用于 A4 打印级报价单 / Invoice） */
export function toRmbUppercase(num: number): string {
  if (!Number.isFinite(num) || num < 0) return '零元整'
  const fraction = ['角', '分']
  const digit = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
  const unit = [
    ['元', '万', '亿'],
    ['', '拾', '佰', '仟'],
  ]
  const n = Math.round(num * 100)
  if (n === 0) return '零元整'

  let decPart = ''
  const jiao = Math.floor((n % 100) / 10)
  const fen = n % 10
  if (jiao > 0) decPart += digit[jiao] + fraction[0]
  if (fen > 0) {
    if (jiao === 0) decPart += '零'
    decPart += digit[fen] + fraction[1]
  }
  if (!decPart) decPart = '整'

  let intNum = Math.floor(n / 100)
  let intPart = ''
  for (let i = 0; i < unit[0].length && intNum > 0; i++) {
    let p = ''
    for (let j = 0; j < unit[1].length && intNum > 0; j++) {
      p = digit[intNum % 10] + unit[1][j] + p
      intNum = Math.floor(intNum / 10)
    }
    p = p.replace(/(零.)*零$/, '').replace(/^$/, '零')
    intPart = p + unit[0][i] + intPart
  }
  const combined =
    intPart
      .replace(/(零.)*零元/, '元')
      .replace(/(零.)+/g, '零')
      .replace(/^元/, '') || '零元'
  return combined + decPart
}
