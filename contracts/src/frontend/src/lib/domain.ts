export function todayIsoDate(nowMs = Date.now()): string {
  const d = new Date(nowMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatMoney(
  amount: number,
  currency = 'CNY',
  compact = false,
): string {
  const symbols: Record<string, string> = {
    CNY: '¥',
    USD: '$',
    HKD: 'HK$',
    EUR: '€',
    JPY: '¥',
  }
  const sym = symbols[currency] ?? `${currency} `
  const val = Number(amount) || 0
  if (compact && Math.abs(val) >= 10_000) {
    return `${sym}${(val / 10_000).toFixed(2).replace(/\.00$/, '')}万`
  }
  return `${sym}${val.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`
}
