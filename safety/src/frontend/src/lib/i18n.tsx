import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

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

let currentLocale: Locale = detectInitialLocale()
const listeners = new Set<(loc: Locale) => void>()

export function setAppLocale(loc: Locale): void {
  if (loc === currentLocale) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

export function getAppLocale(): Locale {
  return currentLocale
}

const LocaleContext = createContext<{
  locale: Locale
  t: (zh: string, en: string) => string
}>({
  locale: currentLocale,
  t: (zh, en) => (currentLocale === 'zh' ? zh : en),
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const onChange = (next: Locale) => setLocale(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  const t = (zh: string, en: string) => (locale === 'zh' ? zh : en)

  return (
    <LocaleContext.Provider value={{ locale, t }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale() {
  return useContext(LocaleContext)
}
