import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const listeners = new Set<(loc: Locale) => void>()
let currentLocale: Locale = readInitialLocale()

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

export function setAppLocale(loc: Locale): void {
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en-US'
  }
  for (const fn of listeners) fn(loc)
}

const zhDict = {
  appTitle: '品牌素材库',
  navAssets: '素材库',
  navGuidelines: '品牌规范',
  navRights: '授权与字体',
  navCollections: '分发精选集',
  navJobs: '处理任务',
  newAsset: '新建素材',
  importCsv: 'CSV 导入',
  newGuideline: '新建规范版',
  newLicense: '新建许可',
  newCollection: '新建精选集',
  newPreset: '新建预设',
  searchPlaceholder: '搜索编码、标题、系列或标签 (按 / 聚焦)',
  allTypes: '全部类型',
  allLicenses: '全部授权',
  allBrands: '全部品牌',
  resetFilters: '重置',
  gridView: '网格',
  tableView: '表格',
  typeLogo: 'Logo 标识',
  typePhoto: '产品/场景图',
  typePoster: '海报源文件',
  typeFont: '字体包',
  typeGuideline: 'VI 规范',
  typeVector: '矢量原件',
  typeSource: '源文件',
  typeOther: '其他',
  licVerified: '已核验',
  licExpiring: '即将到期',
  licExpired: '已过期',
  licUnverified: '待复核',
  licRevoked: '已撤销',
  licFontInternal: '仅内部席位',
  download: '下载',
  viewDetail: '详情',
  close: '关闭',
  cancel: '取消',
  save: '保存',
  submit: '提交',
  confirm: '确认',
  loading: '加载中…',
  emptyTitle: '暂无匹配记录',
  emptyDesc: '调整筛选条件或新建条目开始管理品牌资产。',
  retry: '重试',
  standaloneHint: '当前处于独立预览模式，请从工作台打开以完成身份授权。',
  externalAllowed: '可外发',
  internalOnly: '禁外发',
  offlineNoticeTitle: '离线副本说明',
  offlineNoticeBody:
    '撤销外链、版本撤回或版权到期仅阻止后续新请求，已离线下载的副本无法远程收回。',
  kpiAssets: '生效素材',
  kpiLicenses: '有效许可',
  kpiAlerts: '风险告警',
  kpiShares: '活跃外链',
  kpiRenditions: '就绪衍生',
  kpiStorage: '容量占用',
  previewShare: '外发资格预检',
  createShare: '创建安全外链',
  openPortal: '打开外链门户',
  revokeShare: '撤销外链',
  copyLink: '复制链接',
  linkAndQr: '链接与二维码',
  embedSite: '嵌入网站',
  publish: '发布生效',
  verify: '独立复核通过',
  revoke: '撤销许可',
  submitReview: '送审',
  approve: '审核通过',
  returnDraft: '退回修订',
  activate: '激活为推荐版',
  withdraw: '撤回版本',
  renderPreset: '生成衍生图',
  exportLicenses: '导出授权清单 CSV',
  exportAssets: '导出素材台账 CSV',
  exportBundle: '导出规范与授权包 ZIP',
} as const

const enDict: Record<keyof typeof zhDict, string> = {
  appTitle: 'Brand Assets',
  navAssets: 'Assets',
  navGuidelines: 'Guidelines',
  navRights: 'Rights & Fonts',
  navCollections: 'Collections',
  navJobs: 'Tasks',
  newAsset: 'New Asset',
  importCsv: 'Import CSV',
  newGuideline: 'New Guideline',
  newLicense: 'New License',
  newCollection: 'New Collection',
  newPreset: 'New Preset',
  searchPlaceholder: 'Search code, title, series, or tags (press /)',
  allTypes: 'All Types',
  allLicenses: 'All Rights',
  allBrands: 'All Brands',
  resetFilters: 'Reset',
  gridView: 'Grid',
  tableView: 'Table',
  typeLogo: 'Logo',
  typePhoto: 'Photo',
  typePoster: 'Poster Source',
  typeFont: 'Font Pack',
  typeGuideline: 'VI Guideline',
  typeVector: 'Vector',
  typeSource: 'Source File',
  typeOther: 'Other',
  licVerified: 'Verified',
  licExpiring: 'Expiring Soon',
  licExpired: 'Expired',
  licUnverified: 'Unverified',
  licRevoked: 'Revoked',
  licFontInternal: 'Internal Seats Only',
  download: 'Download',
  viewDetail: 'Details',
  close: 'Close',
  cancel: 'Cancel',
  save: 'Save',
  submit: 'Submit',
  confirm: 'Confirm',
  loading: 'Loading...',
  emptyTitle: 'No matching items',
  emptyDesc: 'Adjust filters or create a new item to manage brand assets.',
  retry: 'Retry',
  standaloneHint: 'Running in standalone mode. Open from workspace for authenticated access.',
  externalAllowed: 'Shareable',
  internalOnly: 'No External',
  offlineNoticeTitle: 'Offline Copies Notice',
  offlineNoticeBody:
    'Revocation, withdrawal, or license expiry blocks future requests only. Offline copies cannot be remotely recalled.',
  kpiAssets: 'Active Assets',
  kpiLicenses: 'Valid Licenses',
  kpiAlerts: 'Risk Alerts',
  kpiShares: 'Active Portals',
  kpiRenditions: 'Ready Renditions',
  kpiStorage: 'Storage Used',
  previewShare: 'Check Eligibility',
  createShare: 'Create Share Portal',
  openPortal: 'Open Portal',
  revokeShare: 'Revoke Share',
  copyLink: 'Copy Link',
  linkAndQr: 'Link & QR Code',
  embedSite: 'Embed in Website',
  publish: 'Publish',
  verify: 'Verify License',
  revoke: 'Revoke',
  submitReview: 'Submit Review',
  approve: 'Approve',
  returnDraft: 'Return',
  activate: 'Activate',
  withdraw: 'Withdraw',
  renderPreset: 'Render Preset',
  exportLicenses: 'Export Licenses CSV',
  exportAssets: 'Export Assets CSV',
  exportBundle: 'Export Compliance ZIP',
}

export type DictKey = keyof typeof zhDict

interface I18nCtx {
  locale: Locale
  t: (k: DictKey) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: 'zh',
  t: (k) => zhDict[k],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const t = (k: DictKey) => (locale === 'zh' ? zhDict[k] : enDict[k])
  return createElement(I18nContext.Provider, { value: { locale, t } }, children)
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
