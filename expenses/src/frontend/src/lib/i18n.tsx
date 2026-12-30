import { createContext, useContext, useEffect, useState } from 'react'

export type AppLocale = 'zh' | 'en'

const ZH: Record<string, string> = {
  appTitle: '费用报销',
  newClaim: '新建报销',
  newClaimShort: '报销',
  tabClaims: '报销台账',
  tabLoans: '预支借款',
  tabBudgets: '预算池',
  tabPayouts: '打款中心',
  tabSettings: '费用标准',

  kpiPendingApprove: '待我审批',
  kpiPendingApproveSub: '含超标单据 {n} 笔',
  kpiPendingPayout: '已批准待打款',
  kpiPendingPayoutSub: '待打款 {n} 笔',
  kpiMonthTotal: '本月报销总额',
  kpiMonthTotalSub: '累计可见 {n} 笔单据',
  kpiDeductibleTax: '本月可抵扣进项税',
  kpiDeductibleTaxSub: '未核销借款 ¥{v}',

  scopeAll: '全部单据',
  scopeMine: '我发起的',
  scopeToApprove: '待我审批',
  status_all: '全部状态',
  status_draft: '草稿',
  status_pending: '待审批',
  status_approved: '已批准待打款',
  status_paid: '已打款',
  status_rejected: '已驳回',
  status_over_limit: '仅超标单据',

  cat_all: '全部科目',
  cat_travel: '差旅交通',
  cat_hotel: '酒店住宿',
  cat_meal: '业务餐饮',
  cat_office: '办公用品',
  cat_software: '软件云服务',
  cat_procurement: '采购外包',
  cat_other: '其他费用',

  inv_vat_special: '增值税专票',
  inv_vat_normal: '增值税普票',
  inv_none: '无票/收据',

  loan_pending: '待审批',
  loan_approved: '待放款',
  loan_disbursed: '已放款未结清',
  loan_settled: '已冲抵结清',
  loan_rejected: '已驳回',

  searchPlaceholder: '搜索单号、事由、报销人、发票号或回单号...',
  exportExcel: '导出 Excel',
  exporting: '导出中...',
  resetFilters: '重置',
  emptyClaims: '暂无符合条件的报销单',
  emptyClaimsHint: '点击右上角「新建报销」创建第一张费用报销单',

  overLimitBadge: '超标 ¥{v}',
  companyPays: '公司应补付',
  employeeRefunds: '员工应退回',
  exactOffset: '借款刚好冲平',
  loanOffsetTag: '冲抵借款',
  deductibleTaxLabel: '可抵扣税额',
  exclTaxLabel: '不含税金额',
  totalAmountLabel: '报销总额',
  netPayoutLabel: '实际净额',

  actionApprove: '同意批准',
  actionReject: '驳回',
  actionTransfer: '转交审批',
  actionEdit: '编辑',
  actionSubmit: '提交审批',
  actionDelete: '删除',
  actionPrintCover: 'A4 打印封面',
  actionCreateTask: '发起跟进任务',
  actionSaveDraft: '存为草稿',
  actionSubmitNow: '提交审批',
  actionCancel: '取消',
  actionConfirm: '确认',
  actionSave: '保存',

  claimFormNewTitle: '新建费用报销单',
  claimFormEditTitle: '编辑费用报销单',
  fieldTitle: '报销事由',
  fieldDepartment: '归属部门',
  fieldBudget: '关联预算池',
  fieldBudgetNone: '不关联预算池',
  fieldLoan: '冲抵预支借款',
  fieldLoanNone: '不冲抵借款',
  fieldLoanOffsetAmt: '本次冲抵金额',
  fieldRemark: '备注说明',
  fieldOverLimitReason: '超标原因说明（必填）',
  fieldItems: '费用明细与价税计算',
  addItemRow: '添加明细行',
  fieldApprovers: '多级串行审批人',
  pickApprovers: '选择审批人',
  fieldBankTitle: '收款账户信息（自动记忆）',
  fieldBankAccountName: '收款户名',
  fieldBankName: '开户银行及支行',
  fieldBankAccountNo: '银行卡号',
  fieldAttachments: '发票与票据附件（JPG / PNG / WebP / PDF）',
  uploadInvoice: '上传发票附件',

  budgetsTitle: '部门与项目预算池',
  newBudget: '新建预算池',
  budgetTotal: '预算总额',
  budgetFrozen: '审批中冻结',
  budgetSpent: '已核销支出',
  budgetAvailable: '剩余可用',
  budgetUsage: '使用率',
  budgetWarnBadge: '预警',
  budgetExceededBadge: '已超预算',

  loansTitle: '预支借款台账',
  newLoan: '申请预支借款',
  loanDisburse: '确认放款',
  loanRemaining: '未核销余额',
  loanOffsetDone: '已冲抵金额',

  payoutsTitle: '财务批次打款中心',
  payoutSelectTip: '勾选「已批准待打款」报销单，合并录入银行回单号批量核销打款',
  createPayoutBatch: '合并打款核销',
  payoutHistory: '历史打款批次',
  bankReceiptNo: '银行回单号',

  settingsTitle: '费用标准红线配置',
  settingsHint: '配置各科目单笔或每日费用限额，提报超标时软拦截高亮提示并要求填写超标原因。',
  limitPerItem: '单笔限额',
  limitDaily: '每日限额',
  adminOnlyHint: '仅管理员可修改费用标准与预算池配置',
}

const EN: Record<string, string> = {
  appTitle: 'Expenses',
  newClaim: 'New Claim',
  newClaimShort: 'New',
  tabClaims: 'Claims',
  tabLoans: 'Loans',
  tabBudgets: 'Budgets',
  tabPayouts: 'Payouts',
  tabSettings: 'Policies',

  kpiPendingApprove: 'Pending My Approval',
  kpiPendingApproveSub: '{n} over-limit claims',
  kpiPendingPayout: 'Approved Awaiting Payout',
  kpiPendingPayoutSub: '{n} claims ready',
  kpiMonthTotal: 'Monthly Claims Total',
  kpiMonthTotalSub: '{n} visible claims',
  kpiDeductibleTax: 'Monthly Deductible VAT',
  kpiDeductibleTaxSub: 'Open Loans ¥{v}',

  scopeAll: 'All Claims',
  scopeMine: 'Submitted by Me',
  scopeToApprove: 'To Approve',
  status_all: 'All Statuses',
  status_draft: 'Draft',
  status_pending: 'Pending',
  status_approved: 'Approved',
  status_paid: 'Paid',
  status_rejected: 'Rejected',
  status_over_limit: 'Over-Limit Only',

  cat_all: 'All Categories',
  cat_travel: 'Travel',
  cat_hotel: 'Hotel',
  cat_meal: 'Meals',
  cat_office: 'Office Supplies',
  cat_software: 'Cloud & SaaS',
  cat_procurement: 'Procurement',
  cat_other: 'Other',

  inv_vat_special: 'VAT Special',
  inv_vat_normal: 'VAT Normal',
  inv_none: 'No Invoice',

  loan_pending: 'Pending',
  loan_approved: 'Approved',
  loan_disbursed: 'Disbursed',
  loan_settled: 'Settled',
  loan_rejected: 'Rejected',

  searchPlaceholder: 'Search claim no, title, applicant, invoice no or receipt...',
  exportExcel: 'Export Excel',
  exporting: 'Exporting...',
  resetFilters: 'Reset',
  emptyClaims: 'No matching expense claims',
  emptyClaimsHint: 'Click "New Claim" in the top right to create your first reimbursement.',

  overLimitBadge: 'Over ¥{v}',
  companyPays: 'Company Pays',
  employeeRefunds: 'Employee Refunds',
  exactOffset: 'Fully Offset',
  loanOffsetTag: 'Loan Offset',
  deductibleTaxLabel: 'Deductible VAT',
  exclTaxLabel: 'Excl. Tax',
  totalAmountLabel: 'Total Amount',
  netPayoutLabel: 'Net Settlement',

  actionApprove: 'Approve',
  actionReject: 'Reject',
  actionTransfer: 'Transfer',
  actionEdit: 'Edit',
  actionSubmit: 'Submit',
  actionDelete: 'Delete',
  actionPrintCover: 'A4 Print Cover',
  actionCreateTask: 'Create Follow-up Task',
  actionSaveDraft: 'Save Draft',
  actionSubmitNow: 'Submit for Approval',
  actionCancel: 'Cancel',
  actionConfirm: 'Confirm',
  actionSave: 'Save',

  claimFormNewTitle: 'New Expense Claim',
  claimFormEditTitle: 'Edit Expense Claim',
  fieldTitle: 'Claim Title',
  fieldDepartment: 'Department',
  fieldBudget: 'Budget Pool',
  fieldBudgetNone: 'No Budget Pool',
  fieldLoan: 'Offset Advance Loan',
  fieldLoanNone: 'No Loan Offset',
  fieldLoanOffsetAmt: 'Offset Amount',
  fieldRemark: 'Remark',
  fieldOverLimitReason: 'Over-Limit Explanation (Required)',
  fieldItems: 'Expense Items & VAT Separation',
  addItemRow: 'Add Item Row',
  fieldApprovers: 'Serial Approvers',
  pickApprovers: 'Select Approvers',
  fieldBankTitle: 'Payment Bank Account (Auto-remembered)',
  fieldBankAccountName: 'Account Holder',
  fieldBankName: 'Bank & Branch',
  fieldBankAccountNo: 'Account Number',
  fieldAttachments: 'Invoice Attachments (JPG / PNG / WebP / PDF)',
  uploadInvoice: 'Upload Invoice',

  budgetsTitle: 'Department & Project Budget Pools',
  newBudget: 'New Budget Pool',
  budgetTotal: 'Total Budget',
  budgetFrozen: 'Frozen in Approval',
  budgetSpent: 'Paid & Settled',
  budgetAvailable: 'Available',
  budgetUsage: 'Usage',
  budgetWarnBadge: 'Warning',
  budgetExceededBadge: 'Exceeded',

  loansTitle: 'Advance Loans Ledger',
  newLoan: 'New Advance Loan',
  loanDisburse: 'Disburse Loan',
  loanRemaining: 'Remaining Balance',
  loanOffsetDone: 'Offset Amount',

  payoutsTitle: 'Finance Batch Payout Center',
  payoutSelectTip: 'Select approved claims to create a bank payout batch with receipt number.',
  createPayoutBatch: 'Create Payout Batch',
  payoutHistory: 'Payout Batch History',
  bankReceiptNo: 'Bank Receipt No.',

  settingsTitle: 'Expense Policy Limits',
  settingsHint: 'Configure per-item or daily category limits. Exceeding items trigger a soft warning and require an explanation.',
  limitPerItem: 'Per Item',
  limitDaily: 'Daily Limit',
  adminOnlyHint: 'Only administrators can modify policy limits and budget pools.',
}

const DICTS: Record<AppLocale, Record<string, string>> = { zh: ZH, en: EN }

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let globalSetLocale: ((l: AppLocale) => void) | null = null

export function setAppLocale(locale: AppLocale): void {
  globalSetLocale?.(locale)
}

interface LocaleContextValue {
  locale: AppLocale
  setLocale: (l: AppLocale) => void
  t: (key: string, params?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  setLocale: () => {},
  t: (k) => k,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(detectInitialLocale)

  useEffect(() => {
    globalSetLocale = setLocale
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
    return () => {
      if (globalSetLocale === setLocale) globalSetLocale = null
    }
  }, [locale])

  function t(key: string, params?: Record<string, string | number>): string {
    let text = DICTS[locale][key] ?? DICTS.zh[key] ?? key
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replaceAll(`{${k}}`, String(v))
      }
    }
    return text
  }

  return (
    <LocaleContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
