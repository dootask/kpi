import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

type Listener = (loc: Locale) => void

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const s = raw.trim().toLowerCase()
  if (s.startsWith('zh')) return 'zh'
  return 'en'
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  if (typeof navigator !== 'undefined' && navigator.language) {
    return normalizeLocale(navigator.language)
  }
  return 'zh'
}

let currentLocale: Locale = detectInitialLocale()
const listeners = new Set<Listener>()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

export function getAppLocale(): Locale {
  return currentLocale
}

const I18nContext = createContext<{
  locale: Locale
  t: (zh: string, en: string) => string
}>({
  locale: 'zh',
  t: (zh) => zh,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const fn: Listener = (next) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const t = useCallback(
    (zh: string, en: string) => (locale === 'zh' ? zh : en),
    [locale],
  )

  const value = useMemo(() => ({ locale, t }), [locale, t])

  return (
    <I18nContext.Provider value={value}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}
