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
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<(loc: Locale) => void>()

export function setAppLocale(loc: Locale): void {
  if (loc === currentLocale) return
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

const ZH: Record<string, string> = {
  appTitle: '外协协同',
  tabOrders: '外协任务',
  tabShipments: '送货与收货',
  tabQuality: '质量反馈',
  tabScorecards: '供应商绩效',
  newOrder: '新建任务',
  newVendor: '新增外协厂',
  exportCsv: '导出 CSV',
  refresh: '刷新',
  filterAll: '全部状态',
  filterActive: '进行中',
  allVendors: '全部外协厂',
  searchOrderPlaceholder: '按订单号 / 图纸号过滤 (按 / 聚焦)',
  searchLotPlaceholder: '按箱号 / 批号过滤',
  resetFilters: '重置',
  kpiActiveOrders: '进行中外协任务',
  kpiPendingReconfirm: '待图纸重确认',
  kpiInTransit: '在途待收货件数',
  kpiExceptions: '异常与质量待处置',
  colOrderNo: '任务单号',
  colVendor: '外协厂 / 工厂',
  colDrawing: '受控图纸',
  colProgress: '发运与核收进度',
  colDueDate: '承诺交期',
  colStatus: '状态',
  colActions: '操作',
  statusDraft: '草稿',
  statusInvited: '已邀约',
  statusConfirmed: '已确认',
  statusInProgress: '加工发运中',
  statusPartiallyReceived: '部分核收',
  statusReceived: '已收货待结',
  statusClosed: '已关闭',
  statusOnHold: '异常挂起',
  statusCancelled: '已取消',
  statusDispatched: '在途已发',
  statusException: '收货异常',
  statusExceptionOpen: '异常待处',
  statusExceptionResolved: '异常已解',
  statusOpen: '待整改',
  statusInRectification: '整改中',
  statusVerified: '已验证',
  statusActive: '有效',
  statusRevoked: '已撤销',
  statusExpired: '已过期',
  pendingReconfirmBadge: '待重确认图纸',
  watermarkTag: '水印受控',
  ordered: '委外',
  shipped: '已发',
  remaining: '余量',
  ok: '合格',
  ng: '不良',
  short: '短装',
  pending: '在途',
  overage: '超收',
  bookReceipt: '逐箱收货',
  dispatchBox: '分箱发货',
  issueChange: '图纸变更',
  confirmOrder: '确认接单',
  reconfirmDrawing: '重确认图纸',
  inviteVendor: '发出邀约',
  shareLink: '协同短链',
  closeOrder: '结单归档',
  holdOrder: '异常挂起',
  resumeOrder: '恢复执行',
  cancelOrder: '取消任务',
  logQuality: '登记质量处置',
  revokedNotice: '对象不存在或访问链接已失效',
  portalTitle: '外协协同受限工作台',
  portalSubtitle: '仅限当前授权任务，严禁外传受控水印图纸',
  denominatorBanner: '统计口径说明：绩效指标分母严格限定为「已关闭 (closed)」任务，进行中与未结单不稀释指标。',
  closedOrdersDenom: '已关闭单数 (分母)',
  activeOrdersInfo: '进行中单数',
  onTimeRate: '准时交付率',
  passRate: '来料合格率',
  shortageRate: '短装率',
  avgResponse: '平均响应',
  compositeScore: '综合评分',
  dispRework: '返工',
  dispReship: '补发',
  dispConcession: '让步接收',
  dispReturn: '退回',
  excShortage: '短装',
  excOverage: '超收',
  excMixedLot: '混批',
  excDamaged: '包装破损',
  sevMinor: '轻微',
  sevMajor: '严重',
  sevCritical: '致命',
  noData: '暂无匹配记录',
  loading: '加载中…',
  save: '保存',
  submit: '提交',
  cancel: '取消',
  close: '关闭',
  copyLink: '复制链接',
  revoke: '撤销',
  retry: '重试',
  downloadDrawing: '查看水印图纸',
  uploadAttachment: '上传受控附件',
  outboxTitle: '事件发件箱',
  auditTitle: '追加审计日志',
  revisionsTitle: '外协报价与承诺版本',
  boxScanHint: '支持移动端扫码枪或手输箱号，同箱号重复提交自动幂等防重入账',
}

const EN: Record<string, string> = {
  appTitle: 'Subcontract Collaboration',
  tabOrders: 'Orders',
  tabShipments: 'Shipments & Receipts',
  tabQuality: 'Quality Feedback',
  tabScorecards: 'Scorecards',
  newOrder: 'New Order',
  newVendor: 'Add Vendor',
  exportCsv: 'Export CSV',
  refresh: 'Refresh',
  filterAll: 'All Statuses',
  filterActive: 'Active Only',
  allVendors: 'All Vendors',
  searchOrderPlaceholder: 'Filter by order or drawing no. (/ to focus)',
  searchLotPlaceholder: 'Filter by box or lot no.',
  resetFilters: 'Reset',
  kpiActiveOrders: 'Active Sub-Orders',
  kpiPendingReconfirm: 'Pending Drawing Reconfirm',
  kpiInTransit: 'In-Transit Units',
  kpiExceptions: 'Open Exceptions & Quality',
  colOrderNo: 'Order No.',
  colVendor: 'Vendor / Plant',
  colDrawing: 'Controlled Drawing',
  colProgress: 'Ship & Receive Progress',
  colDueDate: 'Promised Date',
  colStatus: 'Status',
  colActions: 'Actions',
  statusDraft: 'Draft',
  statusInvited: 'Invited',
  statusConfirmed: 'Confirmed',
  statusInProgress: 'In Progress',
  statusPartiallyReceived: 'Partially Received',
  statusReceived: 'Received',
  statusClosed: 'Closed',
  statusOnHold: 'On Hold',
  statusCancelled: 'Cancelled',
  statusDispatched: 'Dispatched',
  statusException: 'Exception',
  statusExceptionOpen: 'Open Exception',
  statusExceptionResolved: 'Resolved',
  statusOpen: 'Open',
  statusInRectification: 'In Rectification',
  statusVerified: 'Verified',
  statusActive: 'Active',
  statusRevoked: 'Revoked',
  statusExpired: 'Expired',
  pendingReconfirmBadge: 'Reconfirm Required',
  watermarkTag: 'Watermarked',
  ordered: 'Ordered',
  shipped: 'Shipped',
  remaining: 'Rem',
  ok: 'OK',
  ng: 'NG',
  short: 'Short',
  pending: 'Pending',
  overage: 'Over',
  bookReceipt: 'Book Receipt',
  dispatchBox: 'Ship Carton',
  issueChange: 'Change Request',
  confirmOrder: 'Confirm Order',
  reconfirmDrawing: 'Reconfirm Drawing',
  inviteVendor: 'Send Invite',
  shareLink: 'Share Grant',
  closeOrder: 'Close Order',
  holdOrder: 'Hold',
  resumeOrder: 'Resume',
  cancelOrder: 'Cancel Order',
  logQuality: 'Log Quality Action',
  revokedNotice: 'Object not found or access link has expired',
  portalTitle: 'Restricted Vendor Portal',
  portalSubtitle: 'Scoped strictly to this authorized order. Watermarked drawings are confidential.',
  denominatorBanner: 'Metric Policy: Scorecard denominator is fixed to CLOSED orders only. Open orders never dilute supplier KPIs.',
  closedOrdersDenom: 'Closed Orders (Denom)',
  activeOrdersInfo: 'Active Orders',
  onTimeRate: 'On-Time Rate',
  passRate: 'Pass Rate',
  shortageRate: 'Shortage Rate',
  avgResponse: 'Avg Response',
  compositeScore: 'Score',
  dispRework: 'Rework',
  dispReship: 'Reship',
  dispConcession: 'Concession',
  dispReturn: 'Return',
  excShortage: 'Shortage',
  excOverage: 'Overage',
  excMixedLot: 'Mixed Lot',
  excDamaged: 'Damaged Packaging',
  sevMinor: 'Minor',
  sevMajor: 'Major',
  sevCritical: 'Critical',
  noData: 'No matching records',
  loading: 'Loading...',
  save: 'Save',
  submit: 'Submit',
  cancel: 'Cancel',
  close: 'Close',
  copyLink: 'Copy Link',
  revoke: 'Revoke',
  retry: 'Retry',
  downloadDrawing: 'View Watermarked Drawing',
  uploadAttachment: 'Upload Attachment',
  outboxTitle: 'Local Outbox',
  auditTitle: 'Append-Only Audit Log',
  revisionsTitle: 'Vendor Commitment Revisions',
  boxScanHint: 'Supports mobile barcode scanner or manual box entry. Duplicate box submission is idempotent.',
}

interface I18nCtx {
  locale: Locale
  t: (key: string) => string
}

const I18nContext = createContext<I18nCtx>({
  locale: 'zh',
  t: (k) => ZH[k] ?? k,
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const fn = (next: Locale) => setLocale(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  const dict = locale === 'en' ? EN : ZH
  const t = (key: string) => dict[key] ?? ZH[key] ?? key
  return (
    <I18nContext.Provider value={{ locale, t }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
