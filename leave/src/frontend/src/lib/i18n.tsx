import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: Locale = readInitialLocale()
const listeners = new Set<() => void>()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn()
}

export function getAppLocale(): Locale {
  return currentLocale
}

const I18nContext = createContext<Locale>(currentLocale)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const sync = () => setLocale(currentLocale)
    listeners.add(sync)
    return () => {
      listeners.delete(sync)
    }
  }, [])
  return <I18nContext.Provider value={locale}>{children}</I18nContext.Provider>
}

export function useLocale(): Locale {
  return useContext(I18nContext)
}

export function useT() {
  const locale = useLocale()
  return (zh: string, en: string) => (locale === 'zh' ? zh : en)
}

export function fmtMinutes(mins: number, locale: Locale, unitMinutes = 480): string {
  const sign = mins < 0 ? '-' : ''
  const abs = Math.abs(mins)
  const hrs = Math.round((abs / 60) * 10) / 10
  const days = Math.round((abs / (unitMinutes || 480)) * 100) / 100
  if (locale === 'zh') {
    return `${sign}${days}天 (${hrs}h)`
  }
  return `${sign}${days}d (${hrs}h)`
}
