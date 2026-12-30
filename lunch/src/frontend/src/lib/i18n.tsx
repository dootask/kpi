import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type Locale = 'zh' | 'en'

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  return 'en'
}

const listeners = new Set<(loc: Locale) => void>()
let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

export function setAppLocale(loc: Locale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

const I18nContext = createContext<{ locale: Locale; isZh: boolean }>({
  locale: 'zh',
  isZh: true,
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const onChange = (next: Locale) => setLocale(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])
  return (
    <I18nContext.Provider value={{ locale, isZh: locale === 'zh' }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}

export function mealTypeText(mealType: string, isZh: boolean): string {
  switch (mealType) {
    case 'breakfast':
      return isZh ? '早餐' : 'Breakfast'
    case 'lunch':
      return isZh ? '午餐' : 'Lunch'
    case 'dinner':
      return isZh ? '晚餐' : 'Dinner'
    case 'supper':
      return isZh ? '夜宵' : 'Supper'
    default:
      return mealType
  }
}

export function categoryText(cat: string, isZh: boolean): string {
  switch (cat) {
    case 'set_meal':
      return isZh ? '精致套餐' : 'Set Meal'
    case 'light':
      return isZh ? '健康轻食' : 'Light Salad'
    case 'noodle':
      return isZh ? '粉面汤羹' : 'Noodles'
    case 'vegetarian':
      return isZh ? '素食蔬膳' : 'Vegetarian'
    case 'drink':
      return isZh ? '饮品加餐' : 'Drinks'
    default:
      return cat
  }
}

export function slotStatusText(status: string, isZh: boolean): string {
  switch (status) {
    case 'open':
      return isZh ? '订餐开放' : 'Open'
    case 'locked':
      return isZh ? '已锁单备餐' : 'Locked'
    case 'preparing':
      return isZh ? '备餐中' : 'Preparing'
    case 'ready':
      return isZh ? '已送达可取' : 'Ready'
    case 'completed':
      return isZh ? '已结束' : 'Completed'
    case 'halted':
      return isZh ? '临时停餐' : 'Halted'
    default:
      return status
  }
}

export function orderStatusText(status: string, isZh: boolean): string {
  switch (status) {
    case 'active':
      return isZh ? '已预订' : 'Ordered'
    case 'locked':
      return isZh ? '已锁单备餐' : 'Locked'
    case 'ready':
      return isZh ? '可取餐' : 'Ready'
    case 'partial_picked':
      return isZh ? '部分已领' : 'Partial'
    case 'picked':
      return isZh ? '已取餐' : 'Picked Up'
    case 'unclaimed':
      return isZh ? '未取餐' : 'Unclaimed'
    case 'cancelled':
      return isZh ? '已取消' : 'Cancelled'
    case 'halted_refunded':
      return isZh ? '停餐已冲回' : 'Halted & Refunded'
    default:
      return status
  }
}

export function payerTypeText(payerType: string, isZh: boolean): string {
  switch (payerType) {
    case 'employee':
      return isZh ? '个人餐补/自付' : 'Employee'
    case 'department':
      return isZh ? '部门费用归属' : 'Department'
    case 'company_guest':
      return isZh ? '访客招待归属' : 'Guest'
    default:
      return payerType
  }
}
