import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const listeners = new Set<(loc: Locale) => void>()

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

export function getAppLocale(): Locale {
  return currentLocale
}

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(next)
}

const I18nContext = createContext<Locale>(currentLocale)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  return <I18nContext.Provider value={locale}>{children}</I18nContext.Provider>
}

export function useLocale(): Locale {
  return useContext(I18nContext)
}

export function useT() {
  const locale = useLocale()
  return (zh: string, en: string) => (locale === 'en' ? en : zh)
}

export function formatFpy(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return '—'
  return `${(rate * 100).toFixed(1)}%`
}

export function formatShortTime(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

export function statusLabel(status: string, locale: Locale): string {
  const isEn = locale === 'en'
  const map: Record<string, [string, string]> = {
    planned: ['计划中', 'Planned'],
    released: ['已下达', 'Released'],
    in_progress: ['加工中', 'In Progress'],
    paused: ['已暂停', 'Paused'],
    pending_final_qa: ['待尾检', 'Pending QA'],
    pending_qa: ['待质检', 'Pending QA'],
    completed: ['已完工', 'Completed'],
    closed: ['已关闭', 'Closed'],
    waiting: ['待领工', 'Waiting'],
    claimed: ['已认领', 'Claimed'],
    partial_handoff: ['部分交接', 'Partial Handoff'],
    cleared: ['已清结', 'Cleared'],
    in_transit: ['在途待收', 'In Transit'],
    received: ['已接收', 'Received'],
    release: ['复检放行', 'Released'],
    scrap: ['判废', 'Scrap'],
    rework: ['判返工', 'Rework'],
    main: ['主批次', 'Main Lot'],
    split: ['拆分批', 'Split Lot'],
    urgent: ['加急', 'Urgent'],
    high: ['高优', 'High'],
    normal: ['普通', 'Normal'],
    low: ['低优', 'Low'],
    shortage: ['缺料待补', 'Material Shortage'],
    equipment: ['设备故障', 'Equipment'],
    quality: ['品质异常', 'Quality Hold'],
    changeover: ['换模调机', 'Changeover'],
    other: ['其他停机', 'Other'],
  }
  const pair = map[status]
  if (!pair) return status
  return isEn ? pair[1] : pair[0]
}
