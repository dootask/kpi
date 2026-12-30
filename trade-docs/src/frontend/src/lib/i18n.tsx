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
    appTitle: '外贸制单',
    appSubtitle: '四单联制与出口单证工作台',
    tabShipments: '出运批次',
    tabWorkbench: '制单台',
    tabMasters: '资料模板',
    tabDispatches: '发放记录',
    tabAnalytics: '统计',

    authRequiredTitle: '请在工作台内打开',
    authRequiredDesc: '当前未检测到有效工作台登录凭证，请从应用中心进入外贸制单。',

    // Common actions
    newShipment: '新建批次',
    copyShipment: '复制批次',
    openWorkbench: '进入制单',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    delete: '删除',
    edit: '编辑',
    refresh: '刷新',
    searchPlaceholder: '搜索批次号、发票号、柜号、收货人或目的国...',
    allStatuses: '全部状态',
    reset: '重置',
    loading: '加载中...',
    empty: '暂无数据',
    createTask: '转待办任务',
    taskCreated: '已创建跟进任务',
    taskUnavailable: '需在工作台环境中创建任务',
    copied: '已复制',

    // Statuses
    status_draft: '草稿',
    status_validation_failed: '校验未通过',
    status_pending_review: '待复核',
    status_issued: '已发放',
    status_revised: '已修订',
    status_voided: '已作废',
    status_superseded: '已被替代',
    status_active: '生效中',
    status_revoked: '已撤销',
    status_expired: '已过期',

    // Shipments
    kpiTotalShipments: '活跃出运批次',
    kpiIssued: '已发放快照',
    kpiValidationFailed: '待纠错批次',
    kpiTotalCBM: '总体积 (CBM)',
    kpiPackages: '总箱数 / 混箱',
    kpiMissingRate: '缺单/未发率',
    colShipmentNo: '批次 / 发票号',
    colParties: '发货抬头 / 收货人',
    colRoute: '起运港 → 目的港',
    colIncoterm: '贸易条款',
    colAmount: '发票金额',
    colPacking: '箱数 / 体积 / 毛重',
    colETD: '截单 / ETD',
    colStatus: '状态',
    colActions: '操作',
    copySuccess: '已复制批次并自动重置单号、日期与签名章',
    confirmDeleteShipment: '确定删除该草稿出运批次吗？删除后无法恢复。',

    // Workbench
    wbEditData: '数据编辑',
    wbPreview: 'A4 预览',
    wbHeaderTerms: '抬头条款',
    wbAllocations: '订单分配',
    wbPacking: '混箱装箱',
    wbValidation: '跨单校验',
    wbVersionDraft: '当前工作草稿 (DRAFT)',
    wbVersionRev: '不可变快照 Rev #',
    wbRunValidate: '运行跨单校验',
    wbIssueSnapshot: '发放不可变快照',
    wbReviseSnapshot: '修订产生新版本',
    wbDiffVersions: '版本对比',
    wbShareForwarder: '货代限时分享',
    wbPrintPDF: '打印 / 存PDF',
    wbExportXLSX: '导出 XLSX',
    wbExportZIP: '打包 ZIP',
    wbSyncOverrides: '一键同步冲突字段',
    wbMixedCartonHint: '混箱按箱头尺寸换算米制计体积，绝不按箱内 SKU 行数重复累加',
    wbAddAllocation: '分配来源订单',
    wbAddPackage: '新增箱头 / 混箱',
    wbGrossNetError: '毛重必须大于或等于净重，否则禁止发放',
    wbSnapshotBanner: '正在预览不可变发放快照：后续修改公司抬头或商品主数据不会改变此版本数据源。',
    wbDraftBanner: '当前为工作草稿，预览与导出均带有 DRAFT 水印；全部跨单校验通过后可由单证主管发放正式快照。',
    wbDirtyAlert: '主数据或条款已变更，受影响草稿单证：',

    // Docs
    doc_CI: '商业发票 (CI)',
    doc_PL: '装箱单 (PL)',
    doc_SI: '托书 (SI)',
    doc_PD: '装箱明细 (PD)',

    // Masters
    masterParties: '抬头与收货方',
    masterGoods: '商品与 HS 编码',
    masterBoxes: '箱规模板',
    masterOrders: '来源订单',
    masterTemplates: '单证模板',
    importCsvXlsx: '导入 CSV / XLSX',
    addParty: '新增抬头/方',
    addGoods: '新增商品',
    addBox: '新增箱规模板',
    addOrder: '新增来源订单',
    addTemplate: '新增模板',

    // Dispatches & Share
    secIssuedVersions: '不可变发放版本台账',
    secShareGrants: '货代限时单证包分享',
    secDispatchLogs: '发放与下载留痕',
    voidVersion: '作废版本',
    revokeShare: '撤销分享',
    confirmRevokeShare: '确定撤销该货代分享链接吗？撤销后外部访问将立即返回中性失效提示。',
    confirmVoidVersion: '确定作废该已发放版本吗？关联的货代分享链接也将同步撤销。',
    shareModalTitle: '货代限时单证包分享',
    shareTabLink: '链接与二维码',
    shareTabEmbed: '嵌入网站',
    shareCopyLink: '复制只读链接',
    shareCopyEmbed: '复制嵌入代码',
    shareHideHeader: '隐藏顶部信息栏 (hideHeader=1)',
    shareTheme: '嵌入主题',
    shareLang: '显示语言',
    shareInternalExcluded: '安全保障：内部成本与内部备注已从不可变快照及对外分享中完全剔除。',
    shareUnavailableTitle: '单证分享已失效',
    shareUnavailableDesc: '该单证分享链接已失效、过期或已被撤销，请联系出口单证负责人获取最新版本。',

    // Analytics
    byCountryCurrency: '按目的国与币种汇总',
    upcomingDeadlines: '截单与预计出运 (ETD) 提醒',
    noDeadlines: '暂无待出运截单提醒',
  },
  en: {
    appTitle: 'Trade Documents',
    appSubtitle: 'Four-Document Export Workbench',
    tabShipments: 'Shipments',
    tabWorkbench: 'Workbench',
    tabMasters: 'Masters & Templates',
    tabDispatches: 'Dispatches',
    tabAnalytics: 'Analytics',

    authRequiredTitle: 'Open Inside Workspace',
    authRequiredDesc: 'Valid workspace credentials were not detected. Please launch Trade Documents from your app center.',

    newShipment: 'New Shipment',
    copyShipment: 'Copy Shipment',
    openWorkbench: 'Workbench',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    edit: 'Edit',
    refresh: 'Refresh',
    searchPlaceholder: 'Search shipment no, invoice no, container, consignee, or country...',
    allStatuses: 'All Statuses',
    reset: 'Reset',
    loading: 'Loading...',
    empty: 'No records found',
    createTask: 'Create Task',
    taskCreated: 'Follow-up task created',
    taskUnavailable: 'Task creation requires workspace host',
    copied: 'Copied',

    status_draft: 'Draft',
    status_validation_failed: 'Validation Failed',
    status_pending_review: 'Pending Review',
    status_issued: 'Issued',
    status_revised: 'Revised',
    status_voided: 'Voided',
    status_superseded: 'Superseded',
    status_active: 'Active',
    status_revoked: 'Revoked',
    status_expired: 'Expired',

    kpiTotalShipments: 'Active Shipments',
    kpiIssued: 'Issued Snapshots',
    kpiValidationFailed: 'Validation Errors',
    kpiTotalCBM: 'Total Volume (CBM)',
    kpiPackages: 'Packages / Mixed',
    kpiMissingRate: 'Unissued Rate',
    colShipmentNo: 'Shipment / Invoice No',
    colParties: 'Shipper / Consignee',
    colRoute: 'POL → POD',
    colIncoterm: 'Incoterms',
    colAmount: 'Invoice Value',
    colPacking: 'Pkgs / CBM / G.W.',
    colETD: 'Cutoff / ETD',
    colStatus: 'Status',
    colActions: 'Actions',
    copySuccess: 'Shipment copied with fresh document numbers, dates, and cleared signature',
    confirmDeleteShipment: 'Delete this draft shipment? This action cannot be undone.',

    wbEditData: 'Edit Data',
    wbPreview: 'A4 Preview',
    wbHeaderTerms: 'Header & Terms',
    wbAllocations: 'Allocations',
    wbPacking: 'Mixed Packing',
    wbValidation: 'Validation',
    wbVersionDraft: 'Working Draft (DRAFT)',
    wbVersionRev: 'Immutable Snapshot Rev #',
    wbRunValidate: 'Validate Set',
    wbIssueSnapshot: 'Issue Snapshot',
    wbReviseSnapshot: 'Issue New Revision',
    wbDiffVersions: 'Compare Diff',
    wbShareForwarder: 'Forwarder Share',
    wbPrintPDF: 'Print / PDF',
    wbExportXLSX: 'Export XLSX',
    wbExportZIP: 'Download ZIP',
    wbSyncOverrides: 'Sync Conflicts',
    wbMixedCartonHint: 'Mixed-carton volume is calculated strictly at the carton header level in meters — never multiplied by SKU count.',
    wbAddAllocation: 'Allocate Order',
    wbAddPackage: 'Add Carton / Mixed',
    wbGrossNetError: 'Gross weight must be >= net weight before issuance',
    wbSnapshotBanner: 'Viewing immutable issued snapshot: edits to master shipper/goods never contaminate this revision.',
    wbDraftBanner: 'Working draft carries a DRAFT watermark. Clear all blocking checks so a supervisor can issue an immutable snapshot.',
    wbDirtyAlert: 'Master data or terms updated; affected draft docs:',

    doc_CI: 'Commercial Invoice (CI)',
    doc_PL: 'Packing List (PL)',
    doc_SI: 'Shipping Instruction (SI)',
    doc_PD: 'Packing Details (PD)',

    masterParties: 'Parties',
    masterGoods: 'Goods & HS Codes',
    masterBoxes: 'Box Templates',
    masterOrders: 'Source Orders',
    masterTemplates: 'Doc Templates',
    importCsvXlsx: 'Import CSV / XLSX',
    addParty: 'Add Party',
    addGoods: 'Add Goods',
    addBox: 'Add Box Template',
    addOrder: 'Add Source Order',
    addTemplate: 'Add Template',

    secIssuedVersions: 'Immutable Issued Versions',
    secShareGrants: 'Forwarder Time-Limited Share Grants',
    secDispatchLogs: 'Dispatch & Export Log',
    voidVersion: 'Void Version',
    revokeShare: 'Revoke Share',
    confirmRevokeShare: 'Revoke this forwarder share link? External visitors will immediately see a neutral unavailable notice.',
    confirmVoidVersion: 'Void this issued revision? Linked share tokens will also be revoked.',
    shareModalTitle: 'Forwarder Document Pack Share',
    shareTabLink: 'Link & QR Code',
    shareTabEmbed: 'Embed Website',
    shareCopyLink: 'Copy Read-Only Link',
    shareCopyEmbed: 'Copy Embed Code',
    shareHideHeader: 'Hide top bar (hideHeader=1)',
    shareTheme: 'Embed Theme',
    shareLang: 'Display Language',
    shareInternalExcluded: 'Security guarantee: internal unit costs and internal notes are stripped from snapshots and external shares.',
    shareUnavailableTitle: 'Share Link Unavailable',
    shareUnavailableDesc: 'This document share link is no longer available, has expired, or was revoked. Please request an updated link.',

    byCountryCurrency: 'Summary by Country & Currency',
    upcomingDeadlines: 'Upcoming Cutoff & ETD Reminders',
    noDeadlines: 'No upcoming shipping deadlines',
  },
} as const

export type I18nKey = keyof typeof dict.zh

function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<(l: Locale) => void>()

export function setAppLocale(raw: string): void {
  const next = normalizeLocale(raw)
  if (next === currentLocale) return
  currentLocale = next
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(next)
}

interface I18nContextValue {
  locale: Locale
  t: (key: I18nKey) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (k) => dict.zh[k],
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const onChange = (l: Locale) => setLocale(l)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  const value: I18nContextValue = {
    locale,
    t: (key: I18nKey) => dict[locale][key] ?? dict.en[key] ?? key,
  }

  return createElement(I18nContext.Provider, { value }, children)
}

export function useI18n() {
  return useContext(I18nContext)
}
