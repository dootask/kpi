export type ContractDirection = 'receivable' | 'payable' | 'framework'

export type ContractCategory =
  | 'sales'
  | 'maintenance'
  | 'cloud_saas'
  | 'procurement'
  | 'lease_admin'
  | 'nda'

export type ContractStatus = 'draft' | 'active' | 'completed' | 'terminated'

export type ContractFilterStatus =
  | 'all'
  | 'active'
  | 'expiring_soon'
  | 'overdue'
  | 'draft'
  | 'completed'
  | 'terminated'

export type CurrencyCode = 'CNY' | 'USD' | 'HKD' | 'EUR' | 'JPY'

export type PaymentPlanStatus = 'pending' | 'paid'
export type PaymentPlanEffectiveStatus = 'pending' | 'paid' | 'overdue'
export type InvoiceStatus = 'unbilled' | 'billed' | 'not_required'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
}

export interface UploadedFileRef {
  id: string
  name: string
  size: number
  mimeType: string
  url: string
  kind: 'image' | 'file'
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
}

export interface PaymentPlan {
  id: string
  contractId: string
  stageName: string
  plannedAmount: number
  plannedDate: string
  status: PaymentPlanStatus
  effectiveStatus: PaymentPlanEffectiveStatus
  daysOverdue: number
  actualDate: string | null
  actualAmount: number | null
  invoiceStatus: InvoiceStatus
  invoiceNo: string
  voucherAttachments: Array<UploadedFileRef>
  notes: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface PaymentPlanWithContract extends PaymentPlan {
  contractNo: string
  contractTitle: string
  direction: ContractDirection
  counterpartyName: string
  currency: CurrencyCode
  ownerId: number
  ownerName: string
}

export interface ContractSummaryMetrics {
  daysUntilExpiry: number | null
  isExpiringSoon: boolean
  isExpired: boolean
  hasOverduePlan: boolean
  overduePlanCount: number
  overdueAmount: number
  plannedTotal: number
  paidAmount: number
  unpaidAmount: number
  progressPercent: number
  planCount: number
  paidPlanCount: number
}

export interface Contract {
  id: string
  contractNo: string
  title: string
  direction: ContractDirection
  category: ContractCategory
  status: ContractStatus
  counterpartyName: string
  counterpartyContact: string
  ourEntity: string
  currency: CurrencyCode
  totalAmount: number
  signDate: string
  startDate: string
  endDate: string | null
  autoRenew: boolean
  remindDaysBefore: number
  ownerId: number
  ownerName: string
  ownerAvatar: string
  ccUserIds: Array<number>
  ccUsers: Array<UserLite>
  projectId: number | null
  projectName: string
  notes: string
  attachments: Array<UploadedFileRef>
  renewedFromId: string | null
  renewedFromNo: string | null
  createdBy: number
  createdAt: string
  updatedAt: string
  metrics: ContractSummaryMetrics
  plans?: Array<PaymentPlan>
}

export interface DashboardKpi {
  receivableTotal: number
  receivablePaid: number
  receivablePending: number
  payableTotal: number
  payablePaid: number
  payablePending: number
  overduePlanCount: number
  overdueAmount: number
  expiring30Count: number
  totalContracts: number
  activeContracts: number
}

export interface AlertSettings {
  enabled: boolean
  expiryAlertsEnabled: boolean
  overdueAlertsEnabled: boolean
  defaultRemindDays: number
  tiers: Array<number>
}

export interface MeResponse {
  user: AuthUser
  version: string
  alertSettings: AlertSettings
  botReady: boolean
  botName: string
  configuredAdminIds: Array<number>
}
