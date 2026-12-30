import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const dict = {
  zh: {
    appTitle: '配送签收',
    tabToday: '今日线路',
    tabDispatch: '调度',
    tabExceptions: '异常返仓',
    tabPods: '回单',
    tabAnalytics: '分析',
    refresh: '刷新',
    loading: '加载中…',
    noData: '暂无数据',
    searchPlaceholder: '搜索单号、客户、地址或 SKU…',
    filterAll: '全部',
    save: '保存',
    cancel: '取消',
    confirm: '确认',
    submit: '提交',
    close: '关闭',
    back: '返回',
    printA4: '打印 A4 回单',
    printThermal: '80mm 热敏打印',
    printManifest: '装车清单',
    shareCustomer: '客户二维码',
    // KPIs
    kpiPendingStops: '待送停靠点',
    kpiCompletedStops: '已签收站点',
    kpiUncleared: '待核清异常件',
    kpiCompletionRate: '签收完成率',
    // Statuses
    st_draft: '草稿',
    st_dispatched: '已派单',
    st_loaded: '已装车',
    st_in_transit: '配送中',
    st_pending_clearance: '待核清',
    st_closed: '已核清关闭',
    st_pending: '待装车',
    st_arrived: '已到站',
    st_delivered: '已签收',
    st_partial: '部分签收',
    st_failed: '配送失败',
    st_redelivery: '待重投',
    st_cleared: '已核清',
    // Conservation labels
    consvTitle: '数量守恒',
    consvDispatched: '发运',
    consvSigned: '净签',
    consvReturned: '已返仓',
    consvPendingReturn: '待返仓',
    consvInTransit: '在途/重投',
    consvPendingLoss: '待裁损失',
    consvSettledLoss: '已裁损',
    // Actions
    newRoute: '新建线路',
    importCsv: '导入 CSV',
    cloneRoute: '复用线路',
    reassignDriver: '改派司机',
    addStop: '加单/停靠点',
    closeRoute: '核清关单',
    openDriverStop: '进入单站作业',
    loadScan: '装车扫码核货',
    arriveNow: '打卡到站',
    submitPod: '确认签收',
    syncPending: '待同步',
    syncNow: '立即同步',
    returnHandoff: '返仓扫码销账',
    resolveLoss: '少损裁决核清',
    scheduleRedelivery: '安排重投',
    exportReturnsCsv: '导出退回 CSV',
    amendDispute: '争议追加更正',
    createTask: '转协同任务',
    // Signer relations
    rel_self: '本人当面签收',
    rel_colleague: '同事代收',
    rel_frontdesk: '前台/收发室代收',
    rel_security: '门卫/物业代收',
    rel_driver_proxy: '司机设备代签（显式留痕）',
    // Return conditions
    cond_intact: '外箱完好可再售',
    cond_opened: '已拆封待检',
    cond_damaged: '受潮/破损隔离',
    // Loss resolutions
    res_warehouse_short: '出库少装（仓配责任）',
    res_carrier_claim: '在途破损/丢失（承运理赔）',
    res_waived: '内部核销豁免',
  },
  en: {
    appTitle: 'Proof of Delivery',
    tabToday: 'Today',
    tabDispatch: 'Dispatch',
    tabExceptions: 'Exceptions',
    tabPods: 'PODs',
    tabAnalytics: 'Analytics',
    refresh: 'Refresh',
    loading: 'Loading…',
    noData: 'No data',
    searchPlaceholder: 'Search order, customer, address or SKU…',
    filterAll: 'All',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
    submit: 'Submit',
    close: 'Close',
    back: 'Back',
    printA4: 'Print A4 POD',
    printThermal: '80mm Thermal',
    printManifest: 'Manifest',
    shareCustomer: 'Customer QR',
    kpiPendingStops: 'Pending Stops',
    kpiCompletedStops: 'Completed Stops',
    kpiUncleared: 'Uncleared Qty',
    kpiCompletionRate: 'Completion Rate',
    st_draft: 'Draft',
    st_dispatched: 'Dispatched',
    st_loaded: 'Loaded',
    st_in_transit: 'In Transit',
    st_pending_clearance: 'Pending Clearance',
    st_closed: 'Closed',
    st_pending: 'Pending Load',
    st_arrived: 'Arrived',
    st_delivered: 'Delivered',
    st_partial: 'Partial POD',
    st_failed: 'Failed',
    st_redelivery: 'Redelivery',
    st_cleared: 'Cleared',
    consvTitle: 'Conservation',
    consvDispatched: 'Dispatched',
    consvSigned: 'Signed',
    consvReturned: 'Returned',
    consvPendingReturn: 'Pending Return',
    consvInTransit: 'In Transit',
    consvPendingLoss: 'Pending Loss',
    consvSettledLoss: 'Settled Loss',
    newRoute: 'New Route',
    importCsv: 'Import CSV',
    cloneRoute: 'Clone Route',
    reassignDriver: 'Reassign',
    addStop: 'Add Stop',
    closeRoute: 'Close Route',
    openDriverStop: 'Driver Stop View',
    loadScan: 'Load Scan',
    arriveNow: 'Mark Arrived',
    submitPod: 'Submit POD',
    syncPending: 'Pending Sync',
    syncNow: 'Sync Now',
    returnHandoff: 'Return Scan',
    resolveLoss: 'Resolve Loss',
    scheduleRedelivery: 'Schedule Redelivery',
    exportReturnsCsv: 'Export Returns CSV',
    amendDispute: 'Add Amendment',
    createTask: 'Create Task',
    rel_self: 'Recipient Self',
    rel_colleague: 'Colleague Proxy',
    rel_frontdesk: 'Front Desk Proxy',
    rel_security: 'Security Proxy',
    rel_driver_proxy: 'Driver Proxy Sign (Reason Required)',
    cond_intact: 'Intact (Resaleable)',
    cond_opened: 'Opened (Inspect)',
    cond_damaged: 'Damaged / Quarantine',
    res_warehouse_short: 'Warehouse Short-Ship',
    res_carrier_claim: 'Carrier Claim',
    res_waived: 'Internal Write-off',
  },
} as const

export type TranslationKey = keyof (typeof dict)['zh']

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: Locale = readInitialLocale()
let externalSetter: ((loc: Locale) => void) | null = null

export function getAppLocale(): Locale {
  return currentLocale
}

export function setAppLocale(loc: Locale): void {
  currentLocale = loc
  externalSetter?.(loc)
}

export function translateStatus(status: string, locale: Locale): string {
  const key = `st_${status}` as TranslationKey
  return dict[locale][key] ?? status
}

export function translateRelation(rel: string, locale: Locale): string {
  const key = `rel_${rel}` as TranslationKey
  return dict[locale][key] ?? rel
}

export function translateCondition(cond: string, locale: Locale): string {
  const key = `cond_${cond}` as TranslationKey
  return dict[locale][key] ?? cond
}

export function translateResolution(res: string, locale: Locale): string {
  const key = `res_${res}` as TranslationKey
  return dict[locale][key] ?? res
}

const LocaleContext = createContext<{
  locale: Locale
  isEn: boolean
  t: (key: TranslationKey) => string
  L: (zh: string, en: string) => string
}>({
  locale: 'zh',
  isEn: false,
  t: (k) => dict.zh[k],
  L: (zh) => zh,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(readInitialLocale)

  useEffect(() => {
    currentLocale = locale
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
      document.title =
        locale === 'en' ? 'Proof of Delivery' : '配送签收 · Proof of Delivery'
    }
  }, [locale])

  useEffect(() => {
    externalSetter = setLocale
    return () => {
      if (externalSetter === setLocale) externalSetter = null
    }
  }, [])

  const isEn = locale === 'en'
  const t = (key: TranslationKey): string => dict[locale][key] ?? dict.zh[key]
  const L = (zh: string, en: string): string => (isEn ? en : zh)
  return createElement(
    LocaleContext.Provider,
    { value: { locale, isEn, t, L } },
    children,
  )
}

export function useLocale() {
  return useContext(LocaleContext)
}
