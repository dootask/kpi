import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

export type AppLocale = 'zh' | 'en'

const ZH: Record<string, string> = {
  appName: '商品资料',
  tabProducts: '商品',
  tabMissing: '待补资料',
  tabPublish: '渠道发布',
  tabSchema: '属性与模板',
  newProduct: '新建商品',
  importCsv: 'CSV 导入',
  exportPkg: '渠道导出',
  refresh: '刷新',
  searchPlaceholder: '搜索编码、款号、条码或名称（按 / 聚焦）',
  allCategories: '全部类目',
  allStatus: '全部状态',
  statusActive: '在售 / 活跃',
  statusDiscontinued: '已停产',
  statusArchived: '已归档',
  onlyMissing: '仅看缺项',
  resetFilter: '重置',
  kpiProducts: '活跃商品',
  kpiSkus: '规格 SKU',
  kpiCompleteness: '平均完整度',
  kpiMissing: '待补资料',
  kpiExports: '就绪导出包',
  kpiShares: '生效公开页',
  colProduct: '商品 / 款号',
  colCategory: '类目',
  colSkus: 'SKU 数',
  colCompleteness: '渠道完整度',
  colRevision: '发布版本',
  colOwner: '负责人',
  colActions: '操作',
  viewDetail: '详情',
  noPublished: '未发布',
  publishedRev: '已发布',
  licenseRisk: '授权异常',
  missingItems: '项阻断',
  readyToPublish: '校验通过',
  detailBasics: '基本资料',
  detailVariants: '规格与变体',
  detailLocales: '多语言',
  detailMedia: '媒体与许可',
  detailRevisions: '版本与分享',
  styleCode: '内部款号',
  productCode: 'SPU 编码',
  brand: '品牌',
  category: '类目',
  owner: '负责人',
  internalCost: '内部参考成本（仅内部可见）',
  procurementNote: '采购备注（公开页与导出自动隐藏）',
  saveDraft: '保存草稿',
  submitReview: '送审',
  approveRev: '独立审核通过',
  returnRev: '退回修改',
  publishRev: '冻结并发布',
  archiveProduct: '归档商品',
  generateVariants: '生成变体矩阵',
  uploadMedia: '上传图片',
  createShare: '创建公开页',
  revokeShare: '撤销外链',
  recordReceipt: '登记平台回执',
  escalateTask: '转任务跟进',
  fallbackTag: '回退预览（不计目标语言完整度）',
  shareTabLink: '链接与二维码',
  shareTabEmbed: '嵌入网站',
  copyLink: '复制链接',
  copyEmbed: '复制代码',
  copied: '已复制',
  openOriginal: '新窗口打开',
  publicShareNotice: '仅展示已发布版本的指定投影字段，内部成本、采购备注与未发布草稿严格隐藏；撤销外链后已打开页面的后续取图请求将立即被拒绝。',
  pendingReceipt: '待录回执（不代表已上架）',
  accepted: '平台已接受',
  partialRejected: '部分拒绝',
  rejected: '平台已拒绝',
  reexportRejected: '重导被拒 SKU',
  newRule: '新建渠道规则',
  publishRule: '冻结发布规则',
  newCategory: '新建类目',
  newAttribute: '新建属性',
  duplicateCandidates: '重复商品候选',
  importTemplates: 'CSV 导入模板',
  emptyProducts: '暂无符合条件的商品资料',
  emptyGaps: '所有活跃商品均已满足当前渠道校验要求',
  emptyExports: '暂无渠道导出记录，可从已发布商品创建导出包',
  emptyShares: '暂无公开商品投影分享',
  authRequired: '请在工作台内打开此应用以完成身份验证。',
  refPriceHint: '参考价仅作为商品资料字段，不构成客户报价、税额或库存依据。',
  cancel: '取消',
  confirm: '确认',
  close: '关闭',
  saving: '保存中...',
}

const EN: Record<string, string> = {
  appName: 'Product Catalog',
  tabProducts: 'Products',
  tabMissing: 'Missing Data',
  tabPublish: 'Channel Publishing',
  tabSchema: 'Attributes & Templates',
  newProduct: 'New Product',
  importCsv: 'CSV Import',
  exportPkg: 'Channel Export',
  refresh: 'Refresh',
  searchPlaceholder: 'Search code, style no., barcode or title (press /)',
  allCategories: 'All Categories',
  allStatus: 'All Statuses',
  statusActive: 'Active',
  statusDiscontinued: 'Discontinued',
  statusArchived: 'Archived',
  onlyMissing: 'Missing Only',
  resetFilter: 'Reset',
  kpiProducts: 'Active Products',
  kpiSkus: 'Total SKUs',
  kpiCompleteness: 'Avg Completeness',
  kpiMissing: 'Missing Data',
  kpiExports: 'Ready Exports',
  kpiShares: 'Active Shares',
  colProduct: 'Product / Style Code',
  colCategory: 'Category',
  colSkus: 'SKUs',
  colCompleteness: 'Channel Completeness',
  colRevision: 'Revision',
  colOwner: 'Owner',
  colActions: 'Actions',
  viewDetail: 'Details',
  noPublished: 'Unpublished',
  publishedRev: 'Published',
  licenseRisk: 'License Issue',
  missingItems: 'blockers',
  readyToPublish: 'Validated',
  detailBasics: 'Basics',
  detailVariants: 'Variants & SKUs',
  detailLocales: 'Locales',
  detailMedia: 'Media & Licenses',
  detailRevisions: 'Revisions & Shares',
  styleCode: 'Style Code',
  productCode: 'SPU Code',
  brand: 'Brand',
  category: 'Category',
  owner: 'Owner',
  internalCost: 'Internal Cost (Internal Only)',
  procurementNote: 'Procurement Note (Hidden from Public & Exports)',
  saveDraft: 'Save Draft',
  submitReview: 'Submit for Review',
  approveRev: 'Approve Independently',
  returnRev: 'Return to Draft',
  publishRev: 'Freeze & Publish',
  archiveProduct: 'Archive Product',
  generateVariants: 'Variant Matrix',
  uploadMedia: 'Upload Image',
  createShare: 'Create Public Share',
  revokeShare: 'Revoke Share',
  recordReceipt: 'Record Receipt',
  escalateTask: 'Create Task',
  fallbackTag: 'Fallback preview (excluded from target completeness)',
  shareTabLink: 'Link & QR Code',
  shareTabEmbed: 'Embed Snippet',
  copyLink: 'Copy Link',
  copyEmbed: 'Copy Code',
  copied: 'Copied',
  openOriginal: 'Open in New Tab',
  publicShareNotice: 'Only published projection fields are shown. Internal costs, procurement notes, and drafts remain hidden. Revoking immediately blocks subsequent page and image loads.',
  pendingReceipt: 'Pending Receipt (Not Listed Yet)',
  accepted: 'Accepted',
  partialRejected: 'Partially Rejected',
  rejected: 'Rejected',
  reexportRejected: 'Re-export Rejected SKUs',
  newRule: 'New Channel Rule',
  publishRule: 'Freeze Rule',
  newCategory: 'New Category',
  newAttribute: 'New Attribute',
  duplicateCandidates: 'Duplicate Candidates',
  importTemplates: 'CSV Import Templates',
  emptyProducts: 'No products match the current filters',
  emptyGaps: 'All active products pass channel validation',
  emptyExports: 'No channel export packages yet',
  emptyShares: 'No public product shares yet',
  authRequired: 'Please open this application inside the workspace to authenticate.',
  refPriceHint: 'Reference prices are informational catalog fields only, not binding quotes or inventory ledgers.',
  cancel: 'Cancel',
  confirm: 'Confirm',
  close: 'Close',
  saving: 'Saving...',
}

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let externalSetter: ((loc: AppLocale) => void) | null = null

export function setAppLocale(loc: AppLocale): void {
  externalSetter?.(loc)
}

interface I18nCtx {
  locale: AppLocale
  setLocale: (loc: AppLocale) => void
  t: (key: string) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: 'zh',
  setLocale: () => {},
  t: (k) => ZH[k] ?? k,
})

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(readInitialLocale)

  useEffect(() => {
    externalSetter = setLocale
    return () => {
      if (externalSetter === setLocale) externalSetter = null
    }
  }, [])

  const value = useMemo<I18nCtx>(
    () => ({
      locale,
      setLocale,
      t: (key: string) => (locale === 'zh' ? ZH[key] : EN[key]) ?? key,
    }),
    [locale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
