import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const listeners = new Set<(loc: AppLocale) => void>()

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: AppLocale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

export function getAppLocale(): AppLocale {
  return currentLocale
}

export function setAppLocale(next: AppLocale): void {
  if (currentLocale === next) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

interface LocaleCtx {
  locale: AppLocale
  t: (zh: string, en: string) => string
}

const LocaleContext = createContext<LocaleCtx>({
  locale: 'zh',
  t: (zh) => zh,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(currentLocale)

  useEffect(() => {
    const onChange = (next: AppLocale) => setLocale(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  return createElement(
    LocaleContext.Provider,
    {
      value: {
        locale,
        t: (zh: string, en: string) => (locale === 'zh' ? zh : en),
      },
    },
    children,
  )
}

export function useLocale(): LocaleCtx {
  return useContext(LocaleContext)
}
