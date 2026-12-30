export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isOps: boolean
  isApprover: boolean
  isAuditor: boolean
  canExportUnmasked: boolean
  roles: string[]
}

export interface MePayload {
  user: AuthUser
  version: string
  timezone: string
  currency: string
  pendingActions: number
}

export interface BalanceRecord {
  memberId: string
  currency: string
  openingPoints: number
  earnedPoints: number
  reversedInPoints: number
  spentPoints: number
  expiredPoints: number
  reversedOutPoints: number
  closingPoints: number
  expiring30dPoints: number
  conserved: boolean
  version: number
  updatedAt: string
}

export interface MemberRecord {
  id: string
  memberNo: string
  displayName: string
  phone: string
  phoneMasked: string
  phoneLast4: string
  email: string
  tierCode: string
  tierName: string
  tierCycleStart: string
  tierCycleEnd: string
  tierSnapshotPoints: number
  tierRuleVersion: number
  storeScope: string
  channelScope: string
  status: string
  freezeReason: string
  consentLoyalty: boolean
  consentMarketing: boolean
  consentAnalytics: boolean
  externalSourceSystem: string
  externalSourceId: string
  externalSourceVersion: string
  closingPoints: number
  expiring30dPoints: number
  openFraudCount: number
  createdAt: string
  updatedAt: string
}

export interface LedgerRecord {
  id: string
  memberId: string
  memberNo: string
  currency: string
  entryType: string
  pointsDelta: number
  balanceAfter: number
  ruleId: string
  ruleVersion: number
  sourceSystem: string
  sourceId: string
  sourceVersion: string
  relatedLedgerId: string
  orderAmountCents: number
  expiresAt: string
  expiredAmount: number
  storeScope: string
  channelScope: string
  reason: string
  status: string
  approverUserid: number
  approverName: string
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface TierRuleRecord {
  id: string
  tierCode: string
  tierName: string
  minCyclePoints: number
  earnMultiplierBps: number
  cycleMonths: number
  graceDays: number
  version: number
  status: string
  effectiveFrom: string
  frozenAt: string
  benefitsSummary: string
  createdBy: string
  createdAt: string
}

export interface PointRuleRecord {
  id: string
  ruleCode: string
  name: string
  ruleType: string
  channelScope: string
  storeScope: string
  earnRateBps: number
  roundingMode: string
  dailyCapPoints: number
  orderCapPoints: number
  expiryDays: number
  stackPriority: number
  allowStack: boolean
  version: number
  status: string
  effectiveFrom: string
  effectiveTo: string
  frozenAt: string
  createdBy: string
  createdAt: string
}

export interface BenefitRecord {
  id: string
  code: string
  name: string
  tierCode: string
  benefitType: string
  description: string
  quotaPerCycle: number
  status: string
  createdAt: string
}

export interface CouponRecord {
  id: string
  couponCode: string
  title: string
  description: string
  pointsCost: number
  discountValueCents: number
  minSpendCents: number
  totalStock: number
  reservedStock: number
  redeemedStock: number
  remainingStock: number
  perMemberLimit: number
  validFrom: string
  expiresAt: string
  channelScope: string
  storeScope: string
  status: string
  revokeReason: string
  revokedBy: string
  revokedAt: string
  createdAt: string
}

export interface RedemptionRecord {
  id: string
  redemptionNo: string
  memberId: string
  memberNo: string
  memberName: string
  couponId: string
  couponCode: string
  couponTitle: string
  quantity: number
  pointsSpent: number
  voucherCode: string
  status: string
  couponInstanceStatus: string
  expiresAt: string
  ledgerId: string
  revokeReason: string
  createdBy: string
  createdAt: string
}

export interface ConsentRecord {
  id: string
  memberId: string
  consentType: string
  status: string
  channel: string
  sourceNote: string
  updatedBy: string
  createdAt: string
}

export interface AdjustmentRecord {
  id: string
  adjustmentNo: string
  memberId: string
  memberNo: string
  memberName: string
  pointsDelta: number
  reason: string
  sourceRef: string
  approverUserid: number
  approverName: string
  status: string
  ledgerId: string
  createdBy: number
  createdByName: string
  reviewedBy: number
  reviewedByName: string
  reviewNote: string
  createdAt: string
  updatedAt: string
}

export interface FraudFlagRecord {
  id: string
  memberId: string
  memberNo: string
  memberName: string
  flagCode: string
  severity: string
  ruleTriggered: string
  description: string
  status: string
  autoFrozeAccount: boolean
  reviewedBy: number
  reviewedByName: string
  reviewNote: string
  createdAt: string
  updatedAt: string
}

export interface LoyaltyEventRecord {
  id: string
  entityType: string
  entityId: string
  memberId: string
  eventType: string
  summary: string
  payloadJson: string
  actorUserid: number
  actorName: string
  createdAt: string
}

export interface OutboxRecord {
  id: string
  dedupKey: string
  memberId: string
  targetUserid: number
  channel: string
  title: string
  body: string
  status: string
  attempts: number
  lastError: string
  createdAt: string
  updatedAt: string
}

export interface SavedViewRecord {
  id: string
  ownerUserid: number
  name: string
  filtersJson: string
  createdAt: string
}

export interface ReportPayload {
  asOfDate: string
  timezone: string
  denominatorSpec: string
  storeScope: string
  totalMembers: number
  activeMembers: number
  frozenMembers: number
  consentWithdrawnCount: number
  totalClosingPoints: number
  totalExpiring30dPoints: number
  liabilityEstimateCents: number
  totalIssuedPoints: number
  totalSpentPoints: number
  totalExpiredPoints: number
  totalReversedPoints: number
  redemptionRatePct: number
  expiryRatePct: number
  campaignLiftPct: number
  pendingAdjustments: number
  openFraudFlags: number
  activeCoupons: number
  totalRedemptions: number
  tierDistribution: Array<{
    tierCode: string
    tierName: string
    count: number
  }>
}

export interface DashboardPayload {
  reports: ReportPayload
  recentEvents: LoyaltyEventRecord[]
  pendingAdjustments: AdjustmentRecord[]
  openFraudFlags: FraudFlagRecord[]
}

export interface MemberDetailPayload {
  member: MemberRecord
  balance: BalanceRecord
  ledger: LedgerRecord[]
  ledgerTotal: number
  redemptions: RedemptionRecord[]
  consents: ConsentRecord[]
  fraudFlags: FraudFlagRecord[]
  events: LoyaltyEventRecord[]
}

export interface EarnPreviewResult {
  memberId: string
  memberNo: string
  tierCode: string
  tierName: string
  tierMultiplierBps: number
  ruleId: string
  ruleCode: string
  ruleName: string
  ruleVersion: number
  roundingMode: string
  orderAmountCents: number
  estimatedPoints: number
  currentBalance: number
  projectedBalance: number
  expiresAt: string
  eligible: boolean
  blockedReason: string
}

export interface RedemptionPreviewResult {
  eligible: boolean
  blockedReason: string
  memberId: string
  memberNo: string
  currentBalance: number
  couponId: string
  couponCode: string
  couponTitle: string
  quantity: number
  pointsRequired: number
  projectedBalance: number
  remainingStock: number
  perMemberLimit: number
  memberAlreadyRedeemed: number
  expiresAt: string
}

export interface ExpiryRunResult {
  id: string
  runKey: string
  cutoffDate: string
  affectedMembers: number
  affectedLots: number
  totalExpiredPoints: number
  replayed: boolean
  createdAt: string
}
