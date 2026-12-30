import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

let currentLocale: Locale = detectInitialLocale()
const listeners = new Set<(loc: Locale) => void>()

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

export function setAppLocale(loc: Locale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

const LocaleContext = createContext<Locale>(currentLocale)

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  return (
    <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
  )
}

export function useLocale(): Locale {
  return useContext(LocaleContext)
}

export function useT(): (zh: string, en: string) => string {
  const locale = useLocale()
  return (zh: string, en: string) => (locale === 'zh' ? zh : en)
}

export function formatMoney(
  minor: number | null | undefined,
  currency = 'CNY',
): string {
  if (minor === null || minor === undefined || Number.isNaN(minor)) {
    return '—'
  }
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '¥'
  const val = (minor / 100).toFixed(2)
  return `${symbol}${val}`
}

export function formatRateBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || bps < 0) return '—'
  return `${(bps / 100).toFixed(2)}%`
}

export function formatQty(val: number, unit: string): string {
  if (unit === 'g' && Math.abs(val) >= 1000) {
    return `${(val / 1000).toFixed(2)} kg`
  }
  if (unit === 'ml' && Math.abs(val) >= 1000) {
    return `${(val / 1000).toFixed(2)} L`
  }
  const num = Number.isInteger(val) ? String(val) : val.toFixed(2)
  return `${num} ${unit}`
}
