import { useSyncExternalStore } from 'react'

export type AppLocale = 'zh' | 'en'

const listeners = new Set<() => void>()

export function normalizeLocale(raw?: string | null): AppLocale {
  const s = (raw || '').toLowerCase()
  return s.startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language || 'zh')
}

let currentLocale: AppLocale = detectInitialLocale()

export function getAppLocale(): AppLocale {
  return currentLocale
}

export function setAppLocale(next: AppLocale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const l of listeners) l()
}

export function useLocale(): AppLocale {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => currentLocale,
    () => 'zh',
  )
}

export function useT(): (zh: string, en: string) => string {
  const locale = useLocale()
  return (zh: string, en: string) => (locale === 'zh' ? zh : en)
}
