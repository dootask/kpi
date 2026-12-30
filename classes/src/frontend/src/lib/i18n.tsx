import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const listeners = new Set<(locale: AppLocale) => void>()

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: AppLocale = readInitialLocale()

export function getAppLocale(): AppLocale {
  return currentLocale
}

export function setAppLocale(next: AppLocale): void {
  if (currentLocale === next) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const l of listeners) l(next)
}

interface I18nValue {
  locale: AppLocale
  isZh: boolean
  t: (zh: string, en: string) => string
}

const I18nContext = createContext<I18nValue>({
  locale: 'zh',
  isZh: true,
  t: (zh) => zh,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(() => getAppLocale())

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
    }
    const handler = (next: AppLocale) => setLocale(next)
    listeners.add(handler)
    return () => {
      listeners.delete(handler)
    }
  }, [locale])

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      isZh: locale === 'zh',
      t: (zh, en) => (locale === 'zh' ? zh : en),
    }),
    [locale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}
