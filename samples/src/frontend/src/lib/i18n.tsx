import { createContext, useContext, useEffect, useState } from 'react'

export type AppLocale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: AppLocale = readInitialLocale()
const listeners = new Set<(loc: AppLocale) => void>()

export function setAppLocale(loc: AppLocale): void {
  if (loc === currentLocale) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

export function getAppLocale(): AppLocale {
  return currentLocale
}

const LocaleContext = createContext<AppLocale>('zh')

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(() => readInitialLocale())
  useEffect(() => {
    const onChange = (next: AppLocale) => setLocale(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])
  return (
    <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
  )
}

export function useLocale(): AppLocale {
  return useContext(LocaleContext)
}

export function useT() {
  const locale = useLocale()
  return (zh: string, en: string) => (locale === 'zh' ? zh : en)
}
