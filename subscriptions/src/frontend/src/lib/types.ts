export type SubscriptionCategory =
  | 'domain'
  | 'ssl'
  | 'cloud'
  | 'saas'
  | 'ai_api'
  | 'broadband_rent'
  | 'other'

export type BillingCycle =
  | 'monthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'custom'

export type SubscriptionStatus = 'active' | 'paused' | 'archived'
export type EffectiveStatus = 'active' | 'expiring' | 'paused' | 'archived'
export type CurrencyCode = 'CNY' | 'USD' | 'EUR' | 'HKD' | 'GBP' | 'JPY'
export type SeatStatus = 'active' | 'idle' | 'reclaimed'

export interface CostAllocation {
  department: string
  percent: number
}

export interface SubscriptionSeat {
  id: string
  subscriptionId: string
  userid: number
  userName: string
  userAvatar: string
  accountEmail: string
  assignedDate: string
  lastActiveDate: string
  status: SeatStatus
  note: string
  createdAt: string
  updatedAt: string
}

export interface SeatSummary {
  totalSeats: number
  assignedCount: number
  activeCount: number
  idleCount: number
  reclaimedCount: number
  unassignedCount: number
  utilizationPercent: number
  unitMonthlyCny: number
  wastedMonthlyCny: number
  reclaimableAnnualCny: number
}

export interface SaveSeatPayload {
  userid: number
  userName: string
  userAvatar: string
  accountEmail: string
  assignedDate: string
  lastActiveDate: string
  status: SeatStatus
  note: string
}

export interface PriceHistoryPoint {
  id: string
  subscriptionId: string
  recordedDate: string
  amount: number
  currency: CurrencyCode
  exchangeRate: number
  amountCny: number
  source: string
  note: string
  createdAt: string
}

export interface PriceTrendItem {
  subscriptionId: string
  subNo: string
  name: string
  vendor: string
  department: string
  category: SubscriptionCategory
  billingCycle: BillingCycle
  currency: CurrencyCode
  previousAmount: number
  currentAmount: number
  previousAmountCny: number
  currentAmountCny: number
  changePercent: number
  annualDeltaCny: number
  lastChangedDate: string
}

export interface DepartmentBudget {
  department: string
  annualLimitCny: number
  warningThresholdPct: number
  note: string
  updatedBy: number
  updatedAt: string
}

export interface DepartmentBudgetStatus {
  department: string
  annualLimitCny: number
  warningThresholdPct: number
  annualSpendCny: number
  monthlySpendCny: number
  remainingCny: number
  usagePercent: number
  status: 'over_budget' | 'warning' | 'healthy' | 'unconfigured'
  subscriptionCount: number
  note: string
}

export interface BatchImportRowIssue {
  rowIndex: number
  name: string
  reason: string
}

export interface BatchImportResult {
  totalRows: number
  importedCount: number
  skippedCount: number
  failedCount: number
  createdIds: Array<string>
  skipped: Array<BatchImportRowIssue>
  errors: Array<BatchImportRowIssue>
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface GroupLite {
  dialogId: number
  name: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
}

export interface MeResponse {
  user: UserLite
  isAdmin: boolean
  expiringBadgeCount: number
  zombieWarningDays: number
  version: string
}

export interface UploadedFileRecord {
  id: string
  filename: string
  ext: string
  mime: string
  size: number
  isImage: boolean
  uploadedBy: number
  createdAt: string
}

export interface RenewalRecord {
  id: string
  subscriptionId: string
  paidDate: string
  amount: number
  currency: CurrencyCode
  exchangeRate: number
  amountCny: number
  previousDueDate: string
  nextDueDate: string
  invoiceNo: string
  note: string
  recordedBy: number
  recordedByName: string
  attachments: Array<UploadedFileRecord>
  createdAt: string
}

export interface SubscriptionItem {
  id: string
  subNo: string
  name: string
  vendor: string
  category: SubscriptionCategory
  department: string
  billingCycle: BillingCycle
  customCycleDays: number
  amount: number
  currency: CurrencyCode
  exchangeRate: number
  amountCny: number
  monthlyCostCny: number
  annualCostCny: number
  autoRenew: boolean
  startDate: string
  nextBillingDate: string
  daysUntilDue: number
  status: SubscriptionStatus
  effectiveStatus: EffectiveStatus
  isOverdue: boolean
  isZombieRisk: boolean
  ownerId: number
  ownerName: string
  ownerAvatar: string
  notifyDialogId: number
  notifyDialogName: string
  accountInfo: string
  notes: string
  seatManaged: boolean
  seatTotal: number
  seatUnitPrice: number
  seatSummary: SeatSummary
  allocations: Array<CostAllocation>
  previousAmountCny: number
  priceChangePercent: number | null
  lastRenewedAt: string | null
  renewalCount: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface DashboardKpi {
  activeCount: number
  expiringCount: number
  overdueCount: number
  pausedCount: number
  archivedCount: number
  autoRenewCount: number
  zombieRiskCount: number
  monthlyFixedCostCny: number
  annualFixedCostCny: number
  upcoming30dAmountCny: number
  upcoming7dAmountCny: number
  totalCount: number
  seatManagedCount: number
  totalSeats: number
  occupiedSeats: number
  idleSeats: number
  wastedMonthlyCny: number
  overBudgetDeptCount: number
  warningBudgetDeptCount: number
  priceHikeCount: number
}

export interface CostBreakdownItem {
  key: string
  label: string
  monthlyCostCny: number
  annualCostCny: number
  count: number
  sharePercent: number
}

export interface DashboardSummary {
  kpi: DashboardKpi
  byDepartment: Array<CostBreakdownItem>
  byCategory: Array<CostBreakdownItem>
  upcomingItems: Array<SubscriptionItem>
  zombieRiskItems: Array<SubscriptionItem>
  departmentBudgets: Array<DepartmentBudgetStatus>
  priceTrends: Array<PriceTrendItem>
}

export interface CalendarEvent {
  date: string
  subscriptionId: string
  subNo: string
  name: string
  vendor: string
  category: SubscriptionCategory
  department: string
  billingCycle: BillingCycle
  amount: number
  currency: CurrencyCode
  amountCny: number
  autoRenew: boolean
  effectiveStatus: EffectiveStatus
  daysUntilDue: number
  isProjected: boolean
}

export interface CalendarResponse {
  month: string
  year: number
  monthNumber: number
  daysInMonth: number
  firstWeekday: number
  monthTotalCny: number
  autoRenewTotalCny: number
  eventCount: number
  events: Array<CalendarEvent>
}

export interface AlertSettings {
  enabled: boolean
  tiers: Array<number>
  notifyOwnerDm: boolean
  notifyGroup: boolean
  defaultDialogId: number
  defaultDialogName: string
  zombieWarningDays: number
  updatedAt: string
}

export interface AlertLog {
  id: string
  dedupKey: string
  subscriptionId: string
  subscriptionName: string
  dueDate: string
  tier: string
  channel: string
  targetDesc: string
  delivered: boolean
  messageSummary: string
  sentAt: string
}

export interface AlertScanResult {
  scannedCount: number
  alertsTriggered: number
  deliveredCount: number
  skippedDuplicateCount: number
}

export interface SaveSubscriptionPayload {
  name: string
  vendor: string
  category: SubscriptionCategory
  department: string
  billingCycle: BillingCycle
  customCycleDays: number
  amount: number
  currency: CurrencyCode
  exchangeRate: number
  autoRenew: boolean
  startDate: string
  nextBillingDate: string
  ownerId: number
  ownerName: string
  ownerAvatar: string
  notifyDialogId: number
  notifyDialogName: string
  accountInfo: string
  notes: string
  seatManaged?: boolean
  seatTotal?: number
  seatUnitPrice?: number
  allocations?: Array<CostAllocation>
}

export interface RecordRenewalPayload {
  paidDate: string
  amount: number
  currency: CurrencyCode
  exchangeRate: number
  nextBillingDate: string
  invoiceNo: string
  note: string
  attachmentIds: Array<string>
}
