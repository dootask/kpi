import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

const dict = {
  zh: {
    app: {
      title: '批次追溯',
      subtitle: 'Batch Traceability',
      refresh: '刷新',
      newLot: '新建批次',
      newLotShort: '建批',
      loading: '正在加载批次谱系数据…',
      authHint: '请在工作台应用入口内打开以验证应用令牌，或检查当前账号权限。',
    },
    tabs: {
      lots: '批次台账',
      genealogy: '谱系追踪',
      operations: '转换与出货',
      recalls: '召回演练',
      sources: '来源与审计',
    },
    common: {
      cancel: '取消',
      confirm: '确认',
      save: '保存',
      close: '关闭',
      reset: '重置',
      filter: '筛选',
      searchPlaceholder: '输入批次号 / 物料 / 序列号（按 / 聚焦）',
      exportCsv: '导出 CSV',
      importCsv: 'CSV 导入',
      empty: '暂无符合条件的数据',
      all: '全部',
      loading: '加载中…',
      submitting: '提交中…',
      viewDetail: '查看详情',
      traceForward: '前向影响',
      traceBackward: '后向溯源',
      maskedMode: '客户脱敏',
    },
    lotStatus: {
      open: '在库可用',
      partially_consumed: '部分消耗',
      consumed: '已耗尽',
      quarantined: '已隔离',
      released: '已放行',
      scrapped: '已报废',
    },
    lotType: {
      incoming: '来料批',
      subcontract: '外协批',
      wip: '在制批',
      finished: '成品批',
      rework: '返工批',
      split: '拆分批',
      merged: '合并批',
    },
    quality: {
      complete: '完整',
      incomplete: '不完整',
      conflict: '来源冲突',
    },
    recallStatus: {
      draft: '草稿',
      assessed: '已评估',
      approved: '已批准',
      executing: '执行中',
      closed: '已关闭',
    },
    kpi: {
      totalLots: '受控批次',
      shippedUnits: '已出货台数',
      serials: '追踪序列号',
      alerts: '不完整 / 冲突预警',
      activeRecalls: '进行中召回',
      snapshots: '可重现快照',
    },
  },
  en: {
    app: {
      title: 'Batch Traceability',
      subtitle: 'Lot & Serial Genealogy',
      refresh: 'Refresh',
      newLot: 'New Lot',
      newLotShort: 'New',
      loading: 'Loading batch genealogy…',
      authHint: 'Please open from the workspace application menu to authenticate with your app token.',
    },
    tabs: {
      lots: 'Lot Ledger',
      genealogy: 'Genealogy',
      operations: 'Operations',
      recalls: 'Recall Drills',
      sources: 'Sources & Audit',
    },
    common: {
      cancel: 'Cancel',
      confirm: 'Confirm',
      save: 'Save',
      close: 'Close',
      reset: 'Reset',
      filter: 'Filter',
      searchPlaceholder: 'Filter by lot / item / serial (press /)',
      exportCsv: 'Export CSV',
      importCsv: 'Import CSV',
      empty: 'No matching records found',
      all: 'All',
      loading: 'Loading…',
      submitting: 'Submitting…',
      viewDetail: 'Inspect',
      traceForward: 'Downstream',
      traceBackward: 'Upstream',
      maskedMode: 'Mask Customers',
    },
    lotStatus: {
      open: 'Open',
      partially_consumed: 'Partially Consumed',
      consumed: 'Consumed',
      quarantined: 'Quarantined',
      released: 'Released',
      scrapped: 'Scrapped',
    },
    lotType: {
      incoming: 'Incoming',
      subcontract: 'Subcontract',
      wip: 'WIP',
      finished: 'Finished',
      rework: 'Rework',
      split: 'Split',
      merged: 'Merged',
    },
    quality: {
      complete: 'Complete',
      incomplete: 'Incomplete',
      conflict: 'Conflict',
    },
    recallStatus: {
      draft: 'Draft',
      assessed: 'Assessed',
      approved: 'Approved',
      executing: 'Executing',
      closed: 'Closed',
    },
    kpi: {
      totalLots: 'Tracked Lots',
      shippedUnits: 'Shipped Units',
      serials: 'Tracked Serials',
      alerts: 'Data / Conflict Alerts',
      activeRecalls: 'Active Recalls',
      snapshots: 'Frozen Snapshots',
    },
  },
} as const

export type Translations = (typeof dict)['zh'] | (typeof dict)['en']

function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let externalSetter: ((loc: Locale) => void) | null = null

export function setAppLocale(raw: string): void {
  const next = normalizeLocale(raw)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  externalSetter?.(next)
}

interface I18nCtx {
  locale: Locale
  t: Translations
}

const I18nContext = createContext<I18nCtx>({ locale: 'zh', t: dict.zh })

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(() => {
    if (typeof window === 'undefined') return 'zh'
    const qp = new URLSearchParams(window.location.search).get('lang')
    if (qp) return normalizeLocale(qp)
    return normalizeLocale(navigator.language)
  })

  useEffect(() => {
    externalSetter = setLocale
    return () => {
      if (externalSetter === setLocale) externalSetter = null
    }
  }, [])

  return createElement(
    I18nContext.Provider,
    { value: { locale, t: dict[locale] } },
    children,
  )
}

export function useI18n() {
  return useContext(I18nContext)
}
