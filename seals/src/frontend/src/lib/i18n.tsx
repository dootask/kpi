import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const dict: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '印章管理',
    tabRequests: '用印台账',
    tabOutings: '外带追踪',
    tabSeals: '印章档案',
    tabAudit: '审计与设置',
    newRequest: '发起用印',
    newRequestShort: '用印',
    exportExcel: '导出台账',
    exporting: '导出中...',
    resetFilters: '重置',
    searchPlaceholder: '搜索用印编号、文件名称、对方单位或申请人...',

    // KPIs
    kpiPendingApprove: '待我审批',
    kpiPendingApproveSub: '共 {n} 条用印申请',
    kpiPendingStamp: '待盖章 / 待领用',
    kpiPendingStampSub: '待补传留底 {n} 笔',
    kpiOutingActive: '外带借出中',
    kpiOutingOverdueSub: '超期未还 {n} 枚',
    kpiOutingOkSub: '全部在归还期限内',
    kpiMonthArchived: '本月合规归档',
    kpiMonthArchivedSub: '在库印章 {a}/{b} 枚',

    // Scopes & Filters
    scopeAll: '全部范围',
    scopeMine: '我发起的',
    scopeToApprove: '待我审批',
    scopeToExecute: '待盖章/领用',
    status_all: '全部状态',
    status_pending: '待审批',
    status_approved: '已批准待盖章',
    status_stamped: '已盖章待留底',
    status_checked_out: '已外带借出',
    status_archived: '已用印归档',
    status_rejected: '已驳回',
    status_overdue: '外带超期',
    mode_all: '全部模式',
    mode_onsite: '现场用印',
    mode_outing: '外带借出',
    doc_all: '全部文件类型',
    doc_contract: '合同协议',
    doc_bidding: '投标文件',
    doc_bank_tax: '银行财税',
    doc_business_license: '工商执照',
    doc_hr_cert: '人事证明',
    doc_other: '其他文件',
    method_single: '单页盖章',
    method_perforation: '骑缝章',
    method_double_sided: '双面盖章',
    method_both: '单页+骑缝章',

    // Seal types & statuses
    sealType_company_seal: '公章',
    sealType_contract_seal: '合同专用章',
    sealType_finance_seal: '财务专用章',
    sealType_invoice_seal: '发票专用章',
    sealType_legal_rep_seal: '法人章',
    sealType_hr_seal: '人事章',
    sealType_other: '其他印章',
    sealStatus_in_stock: '在库可用',
    sealStatus_checked_out: '已外带借出',
    sealStatus_disabled: '已停用/挂失',
    medium_physical: '实体印章',
    medium_electronic: '电子印章',
    allowOutingYes: '允许外带',
    allowOutingNo: '禁止外带',
    requireProofYes: '强制留底',
    requireProofNo: '留底可选',

    // Empty & states
    emptyRequests: '暂无符合条件的用印申请',
    emptyRequestsHint: '点击右上角「发起用印」提交现场盖章或外带借出申请',
    emptyOutings: '当前无外带借出中的印章',
    emptyOutingsHint: '所有允许外带的实体印章均安全在库',
    emptySeals: '尚未登记企业印章档案',
    emptyAudit: '暂无合规审计流水',
    overdueTag: '超期 {h}',
    borrowedDuration: '已借出 {d}',
    proofDone: '已上传留底',
    proofPending: '待传留底扫描件',
    copiesUnit: '{n} 份',

    // Actions
    addSeal: '登记新印章',
    editSeal: '编辑档案',
    disableSeal: '挂失/停用',
    enableSeal: '恢复启用',
    applyWithSeal: '申请用印',
    scanOverdue: '扫描超期告警',
    scanning: '扫描中...',
    remindReturn: '催还提醒',
    confirmReturn: '验章归还',
    viewDetail: '查看详情',
    approve: '同意审批',
    reject: '驳回申请',
    confirmStamp: '确认盖章并生成编号',
    confirmCheckout: '确认外带借出并生成编号',
    uploadProof: '上传盖章留底扫描件',
    markArchived: '标记已用印归档',
    printReceipt: '打印 A4 留证单',
    createTask: '发起待办任务',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    submit: '提交申请',
    submitting: '提交中...',
    uploadDraft: '上传待盖章文件',
    uploadHint: '仅支持 JPG / PNG / WebP / PDF，单文件不超过 20MB',

    // Outing return condition
    cond_intact: '印章完好无损',
    cond_damaged: '章体/印面有损',
    cond_abnormal: '其他异常情况',

    // Audit & Settings
    auditLogTab: '合规审计日志',
    settingsTab: '告警与内控配置',
    action_all: '全部操作类型',
    action_seal_created: '登记印章',
    action_seal_updated: '编辑印章',
    action_seal_disabled: '停用/挂失',
    action_seal_enabled: '恢复启用',
    action_request_created: '发起用印',
    action_request_approved: '审批通过',
    action_request_rejected: '审批驳回',
    action_stamped: '确认盖章',
    action_checked_out: '外带借出',
    action_returned: '验章归还',
    action_proof_uploaded: '上传留底',
    action_archived: '留底归档',
    action_overdue_alert: '超期告警',
  },
  en: {
    appTitle: 'Seals',
    tabRequests: 'Ledger',
    tabOutings: 'Outings',
    tabSeals: 'Seals',
    tabAudit: 'Audit & Settings',
    newRequest: 'New Request',
    newRequestShort: 'Apply',
    exportExcel: 'Export .xlsx',
    exporting: 'Exporting...',
    resetFilters: 'Reset',
    searchPlaceholder: 'Search serial no, document title, counterparty, or applicant...',

    kpiPendingApprove: 'My Approvals',
    kpiPendingApproveSub: '{n} total requests',
    kpiPendingStamp: 'Ready to Stamp',
    kpiPendingStampSub: '{n} awaiting proof scan',
    kpiOutingActive: 'Checked Out',
    kpiOutingOverdueSub: '{n} overdue',
    kpiOutingOkSub: 'All within return deadline',
    kpiMonthArchived: 'Archived This Month',
    kpiMonthArchivedSub: '{a}/{b} seals in stock',

    scopeAll: 'All Scope',
    scopeMine: 'My Requests',
    scopeToApprove: 'Pending My Approval',
    scopeToExecute: 'Ready to Stamp',
    status_all: 'All Statuses',
    status_pending: 'Pending Approval',
    status_approved: 'Approved (To Stamp)',
    status_stamped: 'Stamped (Proof Needed)',
    status_checked_out: 'Checked Out',
    status_archived: 'Archived',
    status_rejected: 'Rejected',
    status_overdue: 'Overdue Outing',
    mode_all: 'All Modes',
    mode_onsite: 'On-site',
    mode_outing: 'Outing Loan',
    doc_all: 'All Document Types',
    doc_contract: 'Contract',
    doc_bidding: 'Bidding',
    doc_bank_tax: 'Bank & Tax',
    doc_business_license: 'Business License',
    doc_hr_cert: 'HR Certificate',
    doc_other: 'Other',
    method_single: 'Single Page',
    method_perforation: 'Cross-Page',
    method_double_sided: 'Double-Sided',
    method_both: 'Single + Cross-Page',

    sealType_company_seal: 'Company Seal',
    sealType_contract_seal: 'Contract Seal',
    sealType_finance_seal: 'Finance Seal',
    sealType_invoice_seal: 'Invoice Seal',
    sealType_legal_rep_seal: 'Legal Rep Seal',
    sealType_hr_seal: 'HR Seal',
    sealType_other: 'Other Seal',
    sealStatus_in_stock: 'In Stock',
    sealStatus_checked_out: 'Checked Out',
    sealStatus_disabled: 'Disabled / Lost',
    medium_physical: 'Physical',
    medium_electronic: 'Electronic',
    allowOutingYes: 'Outing Allowed',
    allowOutingNo: 'On-site Only',
    requireProofYes: 'Proof Mandatory',
    requireProofNo: 'Proof Optional',

    emptyRequests: 'No stamping requests match your filters',
    emptyRequestsHint: 'Click "New Request" to submit an on-site or outing seal request',
    emptyOutings: 'No seals are currently checked out',
    emptyOutingsHint: 'All outing-enabled physical seals are safely in stock',
    emptySeals: 'No seals registered yet',
    emptyAudit: 'No audit log records yet',
    overdueTag: 'Overdue {h}',
    borrowedDuration: 'Out {d}',
    proofDone: 'Proof Attached',
    proofPending: 'Proof Required',
    copiesUnit: '{n} copies',

    addSeal: 'Add Seal',
    editSeal: 'Edit',
    disableSeal: 'Disable / Report Lost',
    enableSeal: 'Re-enable',
    applyWithSeal: 'Use Seal',
    scanOverdue: 'Scan Overdue',
    scanning: 'Scanning...',
    remindReturn: 'Remind Return',
    confirmReturn: 'Inspect & Return',
    viewDetail: 'Details',
    approve: 'Approve',
    reject: 'Reject',
    confirmStamp: 'Confirm Stamping & Issue Serial',
    confirmCheckout: 'Confirm Checkout & Issue Serial',
    uploadProof: 'Upload Stamped Proof Scan',
    markArchived: 'Mark as Archived',
    printReceipt: 'Print A4 Receipt',
    createTask: 'Create Follow-up Task',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    submit: 'Submit Request',
    submitting: 'Submitting...',
    uploadDraft: 'Upload Document Preview',
    uploadHint: 'JPG / PNG / WebP / PDF only, up to 20MB',

    cond_intact: 'Seal Intact',
    cond_damaged: 'Seal Damaged',
    cond_abnormal: 'Abnormal Condition',

    auditLogTab: 'Compliance Audit Log',
    settingsTab: 'Alerts & Controls',
    action_all: 'All Actions',
    action_seal_created: 'Seal Created',
    action_seal_updated: 'Seal Updated',
    action_seal_disabled: 'Seal Disabled',
    action_seal_enabled: 'Seal Enabled',
    action_request_created: 'Request Created',
    action_request_approved: 'Approved',
    action_request_rejected: 'Rejected',
    action_stamped: 'Stamped',
    action_checked_out: 'Checked Out',
    action_returned: 'Returned',
    action_proof_uploaded: 'Proof Uploaded',
    action_archived: 'Archived',
    action_overdue_alert: 'Overdue Alert',
  },
}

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
const localeListeners = new Set<(loc: Locale) => void>()

export function setAppLocale(loc: Locale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  for (const fn of localeListeners) fn(loc)
}

interface I18nContextValue {
  locale: Locale
  t: (key: string, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (k) => k,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const listener = (next: Locale) => setLocale(next)
    localeListeners.add(listener)
    return () => {
      localeListeners.delete(listener)
    }
  }, [])

  const t = (key: string, vars?: Record<string, string | number>): string => {
    let template = dict[locale]?.[key] ?? dict.zh[key] ?? key
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        template = template.replaceAll(`{${k}}`, String(v))
      }
    }
    return template
  }

  return createElement(I18nContext.Provider, { value: { locale, t } }, children)
}

export function useLocale(): I18nContextValue {
  return useContext(I18nContext)
}
