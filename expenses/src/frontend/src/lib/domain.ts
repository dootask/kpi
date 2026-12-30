import type {
  ExpenseCategory,
  ExpensePolicy,
  InvoiceType,
} from '@/lib/types'

export const ALL_CATEGORIES: Array<ExpenseCategory> = [
  'travel',
  'hotel',
  'meal',
  'office',
  'software',
  'procurement',
  'other',
]

export const TAX_RATE_PRESETS = ['0', '1', '3', '6', '9', '13']

export function roundMoney(n: number): number {
  const res = Math.round(n * 100) / 100
  return Object.is(res, -0) ? 0 : res
}

export function formatMoney(
  amount: number,
  currency = 'CNY',
  compact = false,
): string {
  const sym =
    currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'HKD' ? 'HK$' : '¥'
  const val = Number.isFinite(amount) ? amount : 0
  const neg = val < 0 ? '-' : ''
  const abs = Math.abs(val)
  if (compact && abs >= 100_000) {
    return `${neg}${sym}${(abs / 10_000).toFixed(2)}万`
  }
  return `${neg}${sym}${abs.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function formatDateTime(tsMs: number | null | undefined): string {
  if (!tsMs || tsMs <= 0) return '-'
  const d = new Date(tsMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function formatDateShort(tsMs: number | null | undefined): string {
  if (!tsMs || tsMs <= 0) return '-'
  const d = new Date(tsMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function computeTaxPreview(
  amount: number,
  invoiceType: InvoiceType,
  taxRate: number,
): { amountExclTax: number; taxAmount: number; deductibleTax: number } {
  const gross = Number.isFinite(amount) && amount > 0 ? roundMoney(amount) : 0
  const rate =
    invoiceType === 'none' || !Number.isFinite(taxRate) || taxRate <= 0
      ? 0
      : Math.min(100, taxRate)
  if (rate <= 0) {
    return { amountExclTax: gross, taxAmount: 0, deductibleTax: 0 }
  }
  const amountExclTax = roundMoney(gross / (1 + rate / 100))
  const taxAmount = roundMoney(gross - amountExclTax)
  const deductibleTax = invoiceType === 'vat_special' ? taxAmount : 0
  return { amountExclTax, taxAmount, deductibleTax }
}

export function evaluateFormItemsAgainstPolicies(
  rows: Array<{
    category: ExpenseCategory
    expenseDate: string
    amount: number
    invoiceType: InvoiceType
    taxRate: number
  }>,
  policies: Array<ExpensePolicy>,
) {
  const map = new Map<ExpenseCategory, ExpensePolicy>()
  for (const p of policies) {
    if (p.enabled && p.maxAmount > 0) map.set(p.category, p)
  }
  const dailySums = new Map<string, number>()
  for (const r of rows) {
    const key = `${r.category}|${r.expenseDate}`
    dailySums.set(key, roundMoney((dailySums.get(key) ?? 0) + (r.amount > 0 ? r.amount : 0)))
  }
  const dailyCounted = new Set<string>()
  let totalAmount = 0
  let netExclTax = 0
  let deductibleTax = 0
  let overLimitAmount = 0
  let hasOverLimit = false

  const evaluated = rows.map((r) => {
    const gross = r.amount > 0 ? roundMoney(r.amount) : 0
    const tax = computeTaxPreview(gross, r.invoiceType, r.taxRate)
    const pol = map.get(r.category)
    let isOverLimit = false
    let overLimitDelta = 0
    let policyLimit = pol?.maxAmount ?? 0

    if (pol) {
      if (pol.limitType === 'daily') {
        const key = `${r.category}|${r.expenseDate}`
        const sum = dailySums.get(key) ?? gross
        if (sum > pol.maxAmount + 0.0001) {
          isOverLimit = true
          overLimitDelta = roundMoney(sum - pol.maxAmount)
          hasOverLimit = true
          if (!dailyCounted.has(key)) {
            dailyCounted.add(key)
            overLimitAmount = roundMoney(overLimitAmount + overLimitDelta)
          }
        }
      } else if (gross > pol.maxAmount + 0.0001) {
        isOverLimit = true
        overLimitDelta = roundMoney(gross - pol.maxAmount)
        hasOverLimit = true
        overLimitAmount = roundMoney(overLimitAmount + overLimitDelta)
      }
    }

    totalAmount = roundMoney(totalAmount + gross)
    netExclTax = roundMoney(netExclTax + tax.amountExclTax)
    deductibleTax = roundMoney(deductibleTax + tax.deductibleTax)
    return { ...tax, isOverLimit, overLimitDelta, policyLimit }
  })

  return {
    evaluated,
    totalAmount,
    netExclTax,
    deductibleTax,
    hasOverLimit,
    overLimitAmount,
  }
}

/** 将人民币数字金额转换为财务规范大写（如：人民币壹仟叁佰陆拾捌元整） */
export function numberToChineseRmb(amount: number): string {
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
  const units = ['', '拾', '佰', '仟']
  const bigUnits = ['', '万', '亿', '兆']
  const neg = amount < 0 ? '负' : ''
  const abs = Math.abs(roundMoney(amount))
  if (abs === 0) return '人民币零元整'

  const intPart = Math.floor(abs)
  const fracCents = Math.round((abs - intPart) * 100)
  const jiao = Math.floor(fracCents / 10)
  const fen = fracCents % 10

  let intStr = ''
  if (intPart > 0) {
    let n = intPart
    let unitPos = 0
    let zeroFlag = false
    while (n > 0) {
      const section = n % 10000
      if (section === 0) {
        if (intStr && !zeroFlag) {
          intStr = '零' + intStr
          zeroFlag = true
        }
      } else {
        let secStr = ''
        let secZero = false
        let s = section
        for (let i = 0; i < 4 && s > 0; i++) {
          const d = s % 10
          if (d === 0) {
            if (secStr && !secZero) {
              secStr = '零' + secStr
              secZero = true
            }
          } else {
            secStr = digits[d] + units[i] + secStr
            secZero = false
          }
          s = Math.floor(s / 10)
        }
        if (section < 1000 && Math.floor(n / 10000) > 0 && !secStr.startsWith('零')) {
          secStr = '零' + secStr
        }
        intStr = secStr + bigUnits[unitPos] + intStr
        zeroFlag = false
      }
      n = Math.floor(n / 10000)
      unitPos += 1
    }
    intStr = intStr.replace(/零+/g, '零').replace(/^零|零$/g, '') + '元'
  }

  let fracStr = ''
  if (jiao === 0 && fen === 0) {
    fracStr = '整'
  } else {
    if (jiao > 0) fracStr += `${digits[jiao]}角`
    else if (intStr) fracStr += '零'
    if (fen > 0) fracStr += `${digits[fen]}分`
  }

  return `人民币${neg}${intStr}${fracStr}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
