export type ExpenseCategory =
  | 'travel'
  | 'hotel'
  | 'meal'
  | 'office'
  | 'software'
  | 'procurement'
  | 'other'

export type InvoiceType = 'vat_special' | 'vat_normal' | 'none'

export type ClaimStatus = 'draft' | 'pending' | 'approved' | 'paid' | 'rejected'

export type LoanStatus =
  | 'pending'
  | 'approved'
  | 'disbursed'
  | 'settled'
  | 'rejected'

export type BudgetScopeType = 'project' | 'department' | 'custom'
export type BudgetPeriodType = 'monthly' | 'quarterly' | 'yearly'
export type PolicyLimitType = 'per_item' | 'daily'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface ApproverStep {
  userid: number
  nickname: string
  avatar: string
}

export interface BankAccount {
  userid: number
  accountName: string
  bankName: string
  accountNo: string
  accountNoMasked: string
  updatedAt: number
}

export interface MeResponse {
  user: UserLite
  isAdmin: boolean
  isFinance: boolean
  canPayout: boolean
  badgeCount: number
  bankAccount: BankAccount | null
  botConfigured: boolean
  version: string
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc: string
}

export interface ExpensePolicy {
  id: string
  category: ExpenseCategory
  limitType: PolicyLimitType
  maxAmount: number
  enabled: boolean
  note: string
  updatedBy: number
  updatedAt: number
}

export interface BudgetPool {
  id: string
  name: string
  scopeType: BudgetScopeType
  projectId: number | null
  projectName: string
  departmentName: string
  periodType: BudgetPeriodType
  periodLabel: string
  totalAmount: number
  warnPercent: number
  ownerUserid: number
  ownerName: string
  active: boolean
  frozenAmount: number
  spentAmount: number
  availableAmount: number
  usagePercent: number
  isWarning: boolean
  isExceeded: boolean
  createdAt: number
  updatedAt: number
}

export interface AdvanceLoan {
  id: string
  loanNo: string
  title: string
  applicantId: number
  applicantName: string
  department: string
  budgetId: string | null
  budgetName: string
  amount: number
  offsetAmount: number
  remainingAmount: number
  purpose: string
  expectedRepayDate: string
  approverId: number
  approverName: string
  bankAccountName: string
  bankName: string
  bankAccountNo: string
  bankAccountNoMasked: string
  status: LoanStatus
  rejectReason: string
  receiptNo: string
  disbursedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface ExpenseItem {
  id: string
  claimId: string
  sortOrder: number
  category: ExpenseCategory
  expenseDate: string
  description: string
  amount: number
  invoiceType: InvoiceType
  taxRate: number
  amountExclTax: number
  taxAmount: number
  deductibleTax: number
  invoiceNo: string
  isOverLimit: boolean
  overLimitDelta: number
  policyLimit: number
  createdAt: number
}

export interface ApprovalRecord {
  id: string
  claimId: string
  stepIndex: number
  actorId: number
  actorName: string
  action: 'submit' | 'approve' | 'reject' | 'transfer' | 'resubmit' | 'pay'
  comment: string
  targetUserid: number | null
  targetName: string
  createdAt: number
}

export interface UploadedFileRecord {
  id: string
  claimId: string
  filename: string
  mime: string
  size: number
  isImage: boolean
  uploadedBy: number
  createdAt: number
}

export interface ExpenseClaim {
  id: string
  claimNo: string
  title: string
  applicantId: number
  applicantName: string
  department: string
  budgetId: string | null
  budgetName: string
  projectId: number | null
  projectName: string
  currency: string
  totalAmount: number
  netExclTax: number
  deductibleTax: number
  loanId: string | null
  loanNo: string
  loanOffsetAmount: number
  netPayoutAmount: number
  hasOverLimit: boolean
  overLimitAmount: number
  overLimitReason: string
  bankAccountName: string
  bankName: string
  bankAccountNo: string
  bankAccountNoMasked: string
  status: ClaimStatus
  approvers: Array<ApproverStep>
  currentStep: number
  currentApproverId: number
  payoutBatchId: string | null
  payoutBatchNo: string
  bankReceiptNo: string
  paidAt: number | null
  paidBy: number | null
  remark: string
  submittedAt: number | null
  createdAt: number
  updatedAt: number
  items: Array<ExpenseItem>
  approvals: Array<ApprovalRecord>
  attachments: Array<UploadedFileRecord>
}

export interface PayoutBatch {
  id: string
  batchNo: string
  title: string
  bankReceiptNo: string
  totalAmount: number
  claimCount: number
  payerId: number
  payerName: string
  note: string
  paidAt: number
  createdAt: number
  claimNos: Array<string>
}

export interface DashboardKpi {
  pendingMyApprovalCount: number
  pendingPayoutCount: number
  pendingPayoutAmount: number
  monthTotalAmount: number
  monthDeductibleTax: number
  overLimitCount: number
  totalClaims: number
  unsettledLoanAmount: number
}

export interface ExpenseItemFormRow {
  localId: string
  category: ExpenseCategory
  expenseDate: string
  description: string
  amount: string
  invoiceType: InvoiceType
  taxRate: string
  invoiceNo: string
}
