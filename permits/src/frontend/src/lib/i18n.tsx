import { createContext, useCallback, useContext, useEffect, useState } from 'react'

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
const listeners = new Set<(l: Locale) => void>()

export function setAppLocale(next: Locale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

export function getAppLocale(): Locale {
  return currentLocale
}

const LocaleContext = createContext<{ locale: Locale }>({
  locale: currentLocale,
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
  return (
    <LocaleContext.Provider value={{ locale }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): {
  locale: Locale
  t: (zh: string, en: string) => string
} {
  const { locale } = useContext(LocaleContext)
  const t = useCallback(
    (zh: string, en: string) => (locale === 'zh' ? zh : en),
    [locale],
  )
  return { locale, t }
}

export const STATUS_LABELS: Record<string, { zh: string; en: string }> = {
  draft: { zh: '草稿', en: 'Draft' },
  submitted: { zh: '已提交', en: 'Submitted' },
  risk_review: { zh: '风险审查', en: 'Risk Review' },
  awaiting_signoff: { zh: '待联签', en: 'Awaiting Sign-Off' },
  issued: { zh: '已签发', en: 'Issued' },
  active: { zh: '作业中', en: 'Active' },
  suspended: { zh: '已暂停', en: 'Suspended' },
  closed: { zh: '已关闭', en: 'Closed' },
  expired: { zh: '已过期', en: 'Expired' },
  revoked: { zh: '已作废', en: 'Revoked' },
}

export const ROLE_LABELS: Record<string, { zh: string; en: string }> = {
  applicant: { zh: '申请人', en: 'Applicant' },
  guardian: { zh: '监护人', en: 'Guardian' },
  site_lead: { zh: '施工负责人', en: 'Site Lead' },
  safety_officer: { zh: '安全员', en: 'Safety Officer' },
  area_owner: { zh: '属地负责人', en: 'Area Owner' },
}

export const RISK_LABELS: Record<string, { zh: string; en: string }> = {
  critical: { zh: '特级风险', en: 'Critical' },
  high: { zh: '高风险', en: 'High' },
  medium: { zh: '中风险', en: 'Medium' },
  low: { zh: '低风险', en: 'Low' },
}

export const ENERGY_LABELS: Record<string, { zh: string; en: string }> = {
  electrical: { zh: '电能', en: 'Electrical' },
  mechanical: { zh: '机械能', en: 'Mechanical' },
  pneumatic: { zh: '气压', en: 'Pneumatic' },
  hydraulic: { zh: '液压/水压', en: 'Hydraulic' },
  thermal: { zh: '热能', en: 'Thermal' },
  chemical: { zh: '危化/油气', en: 'Chemical/Fuel' },
}

export const ISO_STATUS_LABELS: Record<string, { zh: string; en: string }> = {
  planned: { zh: '待核验', en: 'Planned' },
  verified: { zh: '已核验', en: 'Verified' },
  failed: { zh: '异常/失败', en: 'Failed' },
  removed: { zh: '已拆除', en: 'Removed' },
}

export function formatUtcToLocal(iso: string, tz = 'Asia/Shanghai'): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return iso.replace('T', ' ').slice(0, 16)
  }
}

export function formatTimeRangeShort(
  startIso: string,
  endIso: string,
  tz = 'Asia/Shanghai',
): string {
  if (!startIso || !endIso) return '—'
  const s = new Date(startIso)
  const e = new Date(endIso)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} ~ ${endIso}`
  }
  try {
    const dFmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      month: '2-digit',
      day: '2-digit',
    })
    const tFmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    const d1 = dFmt.format(s)
    const d2 = dFmt.format(e)
    if (d1 === d2) {
      return `${d1} ${tFmt.format(s)}–${tFmt.format(e)}`
    }
    return `${d1} ${tFmt.format(s)} ~ ${d2} ${tFmt.format(e)}`
  } catch {
    return `${startIso.slice(5, 16)} ~ ${endIso.slice(5, 16)}`
  }
}
