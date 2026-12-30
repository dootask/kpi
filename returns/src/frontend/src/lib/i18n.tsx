import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

const listeners = new Set<(loc: Locale) => void>()
let currentLocale: Locale = readInitialLocale()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

const LocaleContext = createContext<{
  locale: Locale
  setLocale: (loc: Locale) => void
  t: (zh: string, en: string) => string
}>({
  locale: 'zh',
  setLocale: () => {},
  t: (zh) => zh,
})

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => currentLocale)

  useEffect(() => {
    const fn = (loc: Locale) => setLocaleState(loc)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const t = (zh: string, en: string) => (locale === 'zh' ? zh : en)

  return (
    <LocaleContext.Provider
      value={{
        locale,
        setLocale: setAppLocale,
        t,
      }}
    >
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale() {
  return useContext(LocaleContext)
}

export function statusLabel(status: string, locale: Locale): string {
  const map: Record<string, [string, string]> = {
    pending_review: ['待审核', 'Pending Review'],
    awaiting_return: ['待寄回', 'Awaiting Return'],
    partially_received: ['部分收货', 'Partially Received'],
    received: ['已收货', 'Received'],
    inspecting: ['验货中', 'Inspecting'],
    pending_refund: ['待退款', 'Pending Refund'],
    pending_replacement: ['待换发', 'Pending Exchange'],
    disputed: ['差异待裁决', 'Disputed'],
    completed: ['已完成', 'Completed'],
    rejected: ['已驳回', 'Rejected'],
    cancelled: ['已撤销', 'Cancelled'],
  }
  const pair = map[status]
  if (!pair) return status
  return locale === 'zh' ? pair[0] : pair[1]
}

export function statusTone(
  status: string,
): 'primary' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'completed':
      return 'primary'
    case 'pending_review':
    case 'partially_received':
    case 'pending_refund':
    case 'pending_replacement':
      return 'warning'
    case 'disputed':
    case 'rejected':
      return 'danger'
    case 'awaiting_return':
    case 'received':
    case 'inspecting':
      return 'info'
    default:
      return 'neutral'
  }
}

export function reasonLabel(code: string, locale: Locale): string {
  const map: Record<string, [string, string]> = {
    quality_defect: ['质量缺陷', 'Quality Defect'],
    damaged_in_transit: ['物流破损', 'Damaged in Transit'],
    wrong_item: ['发错商品', 'Wrong Item'],
    size_mismatch: ['尺码/规格不符', 'Size / Spec Mismatch'],
    not_as_described: ['与描述不符', 'Not as Described'],
    no_longer_needed: ['七天无理由/不需要', 'No Longer Needed'],
    other: ['其他原因', 'Other'],
  }
  const pair = map[code]
  if (!pair) return code
  return locale === 'zh' ? pair[0] : pair[1]
}

export function dispositionLabel(code: string, locale: Locale): string {
  const map: Record<string, [string, string]> = {
    pending: ['待判定', 'Pending'],
    restock: ['可售入库', 'Restock'],
    refurbish: ['翻新整备', 'Refurbish'],
    scrap: ['报废隔离', 'Scrap'],
    reject_return: ['拒收退回', 'Reject & Return'],
  }
  const pair = map[code]
  if (!pair) return code
  return locale === 'zh' ? pair[0] : pair[1]
}
