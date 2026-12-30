export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isSupervisor: boolean
  isOps: boolean
  isPayroll: boolean
  isFinance: boolean
  canManagePlans: boolean
  canManageSales: boolean
  canApproveStatements: boolean
  canLockStatements: boolean
  canViewTeam: boolean
  roles: Array<string>
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  memberCount: number
}

export interface PlanTier {
  id?: string
  planId?: string
  sortOrder?: number
  minCents: number
  maxCents: number // -1 = infinity
  rateBps: number
  fixedCents?: number
}

export interface PlanAssignment {
  id?: string
  planId?: string
  targetType: 'user' | 'department' | 'category'
  targetId: string
  targetName: string
  isProbation: boolean
  effectiveFrom: string
  effectiveTo: string
}

export interface CommissionPlan {
  id: string
  code: string
  name: string
  version: number
  parentPlanId: string
  status: 'draft' | 'active' | 'archived'
  scopeType: 'all' | 'department' | 'user' | 'category'
  scopeValue: string
  effectiveFrom: string
  effectiveTo: string
  basis: 'deal' | 'invoice' | 'receipt'
  calcMode: 'progressive' | 'cliff'
  splitMode: 'personal_cumulative' | 'deal_pool'
  deductTax: boolean
  deductCost: boolean
  minMarginBps: number
  fixedBonusCents: number
  capCents: number
  floorCents: number
  probationBps: number
  carryNegative: boolean
  currency: string
  description: string
  createdBy: number
  createdAt: string
  updatedAt: string
  tiers: Array<PlanTier>
  assignments: Array<PlanAssignment>
}

export interface SalesSplit {
  id?: string
  salesLineId?: string
  userId: number
  userName: string
  bps: number
  sortOrder?: number
  isTeamBonus?: boolean
}

export interface ReceiptRecord {
  id: string
  sourceNo: string
  salesLineId: string
  orderNo: string
  entryType: 'receipt' | 'refund'
  amountCents: number
  feeCents: number
  occurredDate: string
  period: string
  remark: string
  createdBy: number
  createdAt: string
}

export interface SalesLine {
  id: string
  sourceNo: string
  orderNo: string
  customerName: string
  productCategory: string
  department: string
  dealDate: string
  invoiceDate: string
  period: string
  grossAmountCents: number
  taxRateBps: number
  taxAmountCents: number
  costCents: number
  hasCost: boolean
  invoicedAmountCents: number
  collectedAmountCents: number
  refundedAmountCents: number
  currency: string
  ownerFrozenAt: string
  status: 'normal' | 'exception'
  exceptionReason: string
  remark: string
  createdBy: number
  createdAt: string
  updatedAt: string
  splits: Array<SalesSplit>
  receipts: Array<ReceiptRecord>
}

export interface EarningEntry {
  id: string
  period: string
  userId: number
  userName: string
  salesLineId: string
  orderNo: string
  customerName: string
  productCategory: string
  department: string
  receiptId: string
  planId: string
  planCode: string
  planName: string
  planVersion: number
  calcMode: string
  entryKind: 'commission' | 'clawback' | 'carry_forward' | 'adjustment' | 'team_bonus'
  stage: 'estimated' | 'payable' | 'frozen'
  statementId: string
  baseCents: number
  cumBeforeCents: number
  cumAfterCents: number
  splitBps: number
  rateBps: number
  commissionCents: number
  triggeredTierLabel: string
  formulaText: string
  formulaDetail: Record<string, unknown> | null
  isLocked: boolean
  createdAt: string
}

export interface SettlementStatement {
  id: string
  statementNo: string
  period: string
  userId: number
  userName: string
  department: string
  status:
    | 'draft'
    | 'pending_confirm'
    | 'disputed'
    | 'confirmed'
    | 'approved'
    | 'locked'
    | 'exported'
    | 'paid'
  estimatedCents: number
  grossPayableCents: number
  clawbackCents: number
  carryInCents: number
  adjustmentCents: number
  disputedHeldCents: number
  netPayableCents: number
  carryOutCents: number
  entryCount: number
  disputedCount: number
  confirmedAt: string
  approvedBy: number
  approvedByName: string
  approvedAt: string
  lockedBy: number
  lockedByName: string
  lockedAt: string
  exportedAt: string
  payoutRef: string
  paidBy: number
  paidByName: string
  paidAt: string
  createdAt: string
  updatedAt: string
}

export interface AppealRecord {
  id: string
  appealNo: string
  statementId: string
  earningEntryId: string
  salesLineId: string
  orderNo: string
  period: string
  userId: number
  userName: string
  category: string
  reason: string
  expectedDeltaCents: number
  evidenceNote: string
  evidenceFiles: Array<{ id: string; filename: string; url: string }>
  status: 'open' | 'in_review' | 'resolved_adjusted' | 'rejected'
  resolutionNote: string
  resolvedDeltaCents: number
  resolvedBy: number
  resolvedByName: string
  resolvedAt: string
  taskConverted: boolean
  taskId: number
  taskTitle: string
  createdAt: string
  updatedAt: string
}

export interface AuditLog {
  id: string
  actorId: number
  actorName: string
  action: string
  entityType: string
  entityId: string
  beforeState: string
  afterState: string
  reason: string
  createdAt: string
}

export interface DashboardData {
  period: string
  myEstimatedCents: number
  myPayableCents: number
  myClawbackCents: number
  myBaseCents: number
  myStatementStatus: string
  teamNetPayableCents?: number
  teamEstimatedCents?: number
  teamClawbackCents?: number
  statementCount?: number
  lockedStatementCount?: number
  openAppealCount?: number
  exceptionLineCount?: number
}

export interface SimulationRow {
  userId: number
  userName: string
  baseACents: number
  baseBCents: number
  planACommissionCents: number
  planBCommissionCents: number
  deltaCents: number
}

export interface SimulationResult {
  period: string
  planA: CommissionPlan
  planB: CommissionPlan
  totalPlanACents: number
  totalPlanBCents: number
  deltaCents: number
  rows: Array<SimulationRow>
}

export interface AnalyticsBucket {
  category?: string
  department?: string
  baseCents: number
  commissionCents: number
  clawbackCents: number
  netCommissionCents: number
  effectiveRateBps: number
}

export interface AnalyticsData {
  period: string
  scope: 'organization' | 'personal'
  sampleNote: string
  totalBaseCents: number
  totalCommissionCents: number
  totalClawbackCents: number
  effectiveRateBps: number
  totalPendingCarryOutCents: number
  byCategory: Array<AnalyticsBucket>
  byDepartment: Array<AnalyticsBucket>
  pendingClawbacks: Array<{
    period: string
    userId: number
    userName: string
    carryOutCents: number
  }>
}

export function formatCents(cents: number, signed = false): string {
  const n = Math.round(Number(cents) || 0)
  const neg = n < 0
  const abs = Math.abs(n)
  const yuan = Math.floor(abs / 100)
  const frac = abs % 100
  const formattedYuan = yuan.toLocaleString('en-US')
  const fracStr = frac < 10 ? `0${frac}` : String(frac)
  if (neg) return `-¥${formattedYuan}.${fracStr}`
  if (signed && n > 0) return `+¥${formattedYuan}.${fracStr}`
  return `¥${formattedYuan}.${fracStr}`
}

export function formatBps(bps: number): string {
  const n = Math.round(Number(bps) || 0)
  const pct = n / 100
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(2).replace(/0$/, '')}%`
}

export function yuanInputToCents(val: string): number {
  const clean = val.replace(/[,¥￥\s]/g, '')
  if (!clean) return 0
  const num = Number(clean)
  if (!Number.isFinite(num)) return 0
  return Math.round(num * 100)
}

export function centsToYuanInput(cents: number): string {
  return ((Number(cents) || 0) / 100).toFixed(2)
}
