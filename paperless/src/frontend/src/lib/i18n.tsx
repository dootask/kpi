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
    appName: '票证归档',
    tabInbox: '收件箱',
    tabVault: '档案库',
    tabRenewals: '到期续证',
    tabLoans: '借阅',
    tabInsights: '统计设置',

    // Common actions
    newDoc: '登记档案',
    uploadFiles: '上传文件 / ZIP',
    csvImport: 'CSV 导入',
    exportCsv: '导出 CSV',
    bundleBuilder: '资质打包',
    printBtn: '打印',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    confirm: '确认',
    reset: '重置',
    searchPlaceholder: '搜索证照名称、编号、发证机关或正文内容（按 / 聚焦）',
    allFonds: '全部卷宗',
    allCategories: '全部类别',
    allSecurity: '全部密级',
    allStatuses: '全部状态',
    allOcr: '全部识别态',
    filters: '筛选',
    loading: '加载中…',
    empty: '暂无符合条件的档案记录',
    refresh: '刷新',
    copy: '复制',
    copied: '已复制到剪贴板',
    download: '下载',
    preview: '预览',
    revoke: '撤权',
    edit: '编辑',
    catalog: '编目归档',
    detail: '查看详情',

    // Security levels
    sec_public: '公开',
    sec_internal: '内部',
    sec_confidential: '机密',
    sec_secret: '绝密',

    // Doc statuses
    status_inbox: '待整理',
    status_pending_review: '待复核',
    status_active: '有效',
    status_superseded: '被替代',
    status_expired: '已过期',
    status_archived: '已封存',

    // Custody statuses
    cust_in_cabinet: '原件在柜',
    cust_checked_out: '原件借出',
    cust_pending_inspect: '归还待验',
    cust_lost: '已遗失',
    cust_destroyed: '已销毁',

    // Categories
    cat_business_license: '营业执照',
    cat_iso_cert: '体系认证',
    cat_industry_license: '行业资质许可',
    cat_ip_secret: '知识产权 / 批件',
    cat_other: '其他票证',

    // OCR
    ocr_none: '未识别',
    ocr_partial: '部分索引',
    ocr_complete: '全文就绪',
    ocrSource_none: '无文本',
    ocrSource_pdf_text: 'PDF 原文层',
    ocrSource_ocr_local: '本地 OCR',
    ocrSource_manual: '人工补录',

    // KPIs
    kpiActive: '有效票证',
    kpiExpiring30: '30 天内到期',
    kpiExpired: '已过期',
    kpiCheckedOut: '原件借出',
    kpiOcrCoverage: '页级索引覆盖',
    kpiInbox: '待整理收件',
    kpiHolds: '保留冻结中',
    kpiStorage: '存储占用',

    // Inbox
    inboxDropTitle: '拖入 PDF、扫描图片或 ZIP 归档包',
    inboxDropHint: '支持魔数安全校验、权限域内 SHA-256 重复提示；原件保持只读不覆盖',
    inboxMergeBtn: '排序合并归档副本',
    inboxDuplicateWarn: '当前权限域内检测到相同摘要或疑似同证档案',
    inboxEmpty: '收件箱已清空，所有扫描件均已编目入库',

    // Vault & Search
    matchMetadata: '元数据命中',
    matchFulltext: '正文命中',
    matchBoth: '元数据 + 正文',
    tagAnd: '标签交集 (AND)',
    tagOr: '标签并集 (OR)',
    saveView: '保存视图',
    savedViews: '已存视图',
    permanent: '长期有效',
    daysLeft: '天后到期',
    daysOverdue: '已过期',
    daysUnit: '天',
    pageJumpHint: '命中第 {page} 页',
    noTextScanHint: '存在未识别页（{indexed}/{total}），点击补录正文后可全文检索',

    // Detail drawer
    tabOverview: '档案概览',
    tabPages: '页文与识别',
    tabHistory: '版本与保管',
    tabGovernance: '冻结与审计',
    savePageText: '保存本页正文并重建索引',
    reindexAll: '页级重建索引',
    importPageTxt: '导入本地 TXT',
    extractLocalPdf: '提取 PDF 文本层',
    renewRevision: '登记新证替代',
    checkoutPhysical: '借出纸质原件',
    grantElectronic: '电子临时授权',
    externalShare: '外部分享与嵌入',
    addRetentionHold: '新增保留冻结',
    releaseHold: '解除冻结',
    destroyArchive: '销毁审批',
    transferOwner: '转交责任人',
    createRenewalTask: '发起续证任务',
    confidentialNoShare: '机密与绝密档案严禁外部分享或嵌入',
    holdBlocksDestroy: '当前存在生效中的保留冻结，禁止执行销毁操作',

    // Renewals
    bucketExpired: '已过期（急需换证）',
    bucket7d: '7 天内到期',
    bucket30d: '30 天内到期',
    bucket60d: '60 天内到期',
    bucketPermanent: '长期有效底本',
    printExpiryList: '打印到期清单',
    taskLinked: '已关联任务',

    // Loans & Grants
    subTabPhysical: '实物原件借还',
    subTabElectronic: '电子临时授权',
    subTabCabinet: '柜位原件台账',
    loanCheckout: '登记出柜',
    loanRenew: '续借',
    loanReturnInspect: '归还待验',
    loanReturnComplete: '验收归柜',
    loanLoss: '遗失处置',
    printLoanSlip: '打印借阅单',
    printCabinetLabel: '打印柜标',
    downloadAllowed: '允许下载',
    viewOnly: '仅在线水印阅览',
    grantActive: '授权生效中',
    grantRevoked: '已撤权 / 过期',

    // Bundles & Settings
    bundlesTitle: '资质清单批量打包',
    downloadZip: '实时复核下载 ZIP',
    ocrQueueTitle: '待补录 / 未识别扫描队列',
    fondsTitle: '法人卷宗配置',
    templatesTitle: '类别模板与提醒周期',
    rolesTitle: '密级与角色授权',
    auditTitle: '审计日志',
    storageCleanup: '清理孤儿文件',
    newFond: '新建卷宗',
    newTemplate: '新建模板',
    addRole: '新增授权',

    // Public share
    publicPasscodeTitle: '请输入查验口令',
    publicPasscodePlaceholder: '输入口令后查看水印副本',
    publicVerifyBtn: '验证查看',
    publicUnavailable: '该分享链接无效、已过期或已被撤销',
    publicWatermarkNote: '本副本仅限授权查验，水印信息已记录；水印提示不替代合规保密义务',

    // Errors / standalone
    standaloneBanner: '当前为独立访问模式：需在工作台内打开以获取身份令牌。',
  },
  en: {
    appName: 'Document Vault',
    tabInbox: 'Inbox',
    tabVault: 'Vault',
    tabRenewals: 'Renewals',
    tabLoans: 'Loans & Grants',
    tabInsights: 'Insights & Settings',

    newDoc: 'Register Document',
    uploadFiles: 'Upload File / ZIP',
    csvImport: 'CSV Import',
    exportCsv: 'Export CSV',
    bundleBuilder: 'Bundle Builder',
    printBtn: 'Print',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    confirm: 'Confirm',
    reset: 'Reset',
    searchPlaceholder: 'Search title, cert no, issuer, or full-text (press /)',
    allFonds: 'All Fonds',
    allCategories: 'All Categories',
    allSecurity: 'All Clearance',
    allStatuses: 'All Statuses',
    allOcr: 'All OCR States',
    filters: 'Filters',
    loading: 'Loading…',
    empty: 'No matching archive documents found',
    refresh: 'Refresh',
    copy: 'Copy',
    copied: 'Copied to clipboard',
    download: 'Download',
    preview: 'Preview',
    revoke: 'Revoke',
    edit: 'Edit',
    catalog: 'Catalog',
    detail: 'Details',

    sec_public: 'Public',
    sec_internal: 'Internal',
    sec_confidential: 'Confidential',
    sec_secret: 'Secret',

    status_inbox: 'Inbox',
    status_pending_review: 'Pending Review',
    status_active: 'Active',
    status_superseded: 'Superseded',
    status_expired: 'Expired',
    status_archived: 'Archived',

    cust_in_cabinet: 'In Cabinet',
    cust_checked_out: 'Checked Out',
    cust_pending_inspect: 'Pending Inspect',
    cust_lost: 'Lost',
    cust_destroyed: 'Destroyed',

    cat_business_license: 'Business License',
    cat_iso_cert: 'ISO Certification',
    cat_industry_license: 'Industry License',
    cat_ip_secret: 'IP & Permits',
    cat_other: 'Other Certificate',

    ocr_none: 'Unindexed',
    ocr_partial: 'Partial OCR',
    ocr_complete: 'Full-Text Ready',
    ocrSource_none: 'No Text',
    ocrSource_pdf_text: 'PDF Text Layer',
    ocrSource_ocr_local: 'Local OCR',
    ocrSource_manual: 'Manual Entry',

    kpiActive: 'Active Docs',
    kpiExpiring30: 'Expiring ≤30d',
    kpiExpired: 'Expired',
    kpiCheckedOut: 'Originals Out',
    kpiOcrCoverage: 'Page Index Coverage',
    kpiInbox: 'Inbox Pending',
    kpiHolds: 'Active Holds',
    kpiStorage: 'Storage Used',

    inboxDropTitle: 'Drop PDF, scanned images, or ZIP package',
    inboxDropHint: 'Magic-byte verified; scope-isolated SHA-256 duplicate hints; originals stay read-only',
    inboxMergeBtn: 'Merge Ordered Archive Copy',
    inboxDuplicateWarn: 'Matching digest or suspected duplicate certificate found in your authorized scope',
    inboxEmpty: 'Inbox is clear — all scanned items have been cataloged',

    matchMetadata: 'Metadata Hit',
    matchFulltext: 'Full-Text Hit',
    matchBoth: 'Metadata + Full-Text',
    tagAnd: 'Tags AND',
    tagOr: 'Tags OR',
    saveView: 'Save View',
    savedViews: 'Saved Views',
    permanent: 'Permanent',
    daysLeft: 'd left',
    daysOverdue: 'Overdue',
    daysUnit: 'd',
    pageJumpHint: 'Matched page {page}',
    noTextScanHint: 'Pages missing text ({indexed}/{total}) — open to transcribe & reindex',

    tabOverview: 'Overview',
    tabPages: 'Pages & OCR',
    tabHistory: 'Revisions & Custody',
    tabGovernance: 'Holds & Audit',
    savePageText: 'Save Page Text & Rebuild Index',
    reindexAll: 'Rebuild Revision Index',
    importPageTxt: 'Import Local TXT',
    extractLocalPdf: 'Extract PDF Text',
    renewRevision: 'Register New Revision',
    checkoutPhysical: 'Check Out Original',
    grantElectronic: 'Electronic Grant',
    externalShare: 'External Share & Embed',
    addRetentionHold: 'Place Retention Hold',
    releaseHold: 'Release Hold',
    destroyArchive: 'Destroy Original',
    transferOwner: 'Transfer Owner',
    createRenewalTask: 'Create Renewal Task',
    confidentialNoShare: 'Confidential and secret documents cannot be shared externally',
    holdBlocksDestroy: 'Active retention hold prevents destruction of this record',

    bucketExpired: 'Expired (Action Required)',
    bucket7d: 'Expiring within 7 Days',
    bucket30d: 'Expiring within 30 Days',
    bucket60d: 'Expiring within 60 Days',
    bucketPermanent: 'Permanent Certificates',
    printExpiryList: 'Print Expiry Schedule',
    taskLinked: 'Task Linked',

    subTabPhysical: 'Physical Loans',
    subTabElectronic: 'Electronic Grants',
    subTabCabinet: 'Cabinet Custody',
    loanCheckout: 'Check Out',
    loanRenew: 'Renew',
    loanReturnInspect: 'Return (Inspect)',
    loanReturnComplete: 'Inspect & Shelve',
    loanLoss: 'Report Loss',
    printLoanSlip: 'Print Loan Slip',
    printCabinetLabel: 'Print Cabinet Label',
    downloadAllowed: 'Download Allowed',
    viewOnly: 'Watermarked View Only',
    grantActive: 'Active',
    grantRevoked: 'Revoked / Expired',

    bundlesTitle: 'Qualification ZIP Bundles',
    downloadZip: 'Live-Auth Download ZIP',
    ocrQueueTitle: 'Unindexed Scan Queue',
    fondsTitle: 'Legal Entity Fonds',
    templatesTitle: 'Category Templates',
    rolesTitle: 'Roles & Security Clearance',
    auditTitle: 'Audit Trail',
    storageCleanup: 'Cleanup Orphans',
    newFond: 'New Fond',
    newTemplate: 'New Template',
    addRole: 'Add Role Binding',

    publicPasscodeTitle: 'Enter Verification Passcode',
    publicPasscodePlaceholder: 'Passcode required to view watermarked copy',
    publicVerifyBtn: 'Verify & View',
    publicUnavailable: 'This share link is invalid, expired, or has been revoked',
    publicWatermarkNote: 'Authorized verification copy only. Dynamic watermark does not prevent physical photography.',

    standaloneBanner: 'Standalone mode: open inside the workspace host to authenticate automatically.',
  },
} as const

export type I18nKey = keyof typeof dict.zh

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
  if (currentLocale === loc) return
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

interface I18nContextValue {
  locale: Locale
  t: (key: I18nKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (k) => dict.zh[k],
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

  const t = (key: I18nKey, vars?: Record<string, string | number>): string => {
    let s: string = dict[locale][key] ?? dict.zh[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        s = s.replace(`{${k}}`, String(v))
      }
    }
    return s
  }

  return createElement(I18nContext.Provider, { value: { locale, t } }, children)
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext)
}
