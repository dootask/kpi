export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isCustodian: boolean
  isDispatcher: boolean
  isFinance: boolean
  isAuditor: boolean
  custodianDepotIds: string[]
  roles: string[]
}

export interface Depot {
  id: string
  code: string
  name: string
  timezone: string
  address: string
  groupDialogId: number
  allowedDeptIds: number[]
  allowedUserIds: number[]
  isActive: boolean
}

export interface RateVersion {
  id: string
  code: string
  name: string
  rentalType: 'internal_free' | 'external_paid' | string
  billingMode: 'local_day' | 'rolling_24h' | 'hourly' | string
  currency: string
  hourlyRateCents: number
  dailyRateCents: number
  tier3DayRateCents: number
  tier7DayRateCents: number
  graceMinutes: number
  depositCents: number
  freeDepositExempt: boolean
  versionNo: number
  isActive: boolean
}

export interface BundlePart {
  id: string
  bundlePoolId: string
  componentPoolId: string
  componentPoolName: string
  componentUnitId: string
  componentUnitSerial: string
  requiredQty: number
  isMandatory: boolean
  label: string
}

export interface Pool {
  id: string
  depotId: string
  depotName: string
  code: string
  name: string
  category: string
  poolType: 'serialized' | 'quantity' | 'bundle' | string
  totalQty: number
  bufferBeforeMin: number
  bufferAfterMin: number
  transferBufferMin: number
  rateVersionId: string
  checklistTemplate: string[]
  replacementPoolId: string
  allowExternal: boolean
  requireApproval: boolean
  whitelistUserIds: number[]
  status: string
  description: string
  parts: BundlePart[]
}

export interface UnitItem {
  id: string
  poolId: string
  poolName: string
  depotId: string
  serialNo: string
  qrCode: string
  assetHubRef: string
  exclusivePoolLock: boolean
  modelName: string
  conditionGrade: string
  status:
    | 'available'
    | 'out'
    | 'pending_inspect'
    | 'maintenance'
    | 'in_transit'
    | 'lost'
    | string
  maintenanceReason: string
  maintenanceUntilMs: number
  currentBookingId: string
  accessories: string[]
  notes: string
}

export interface Reservation {
  id: string
  bookingId: string
  poolId: string
  poolName: string
  unitId: string
  unitSerial: string
  qty: number
  role: string
  startMs: number
  endMs: number
  effectiveStartMs: number
  effectiveEndMs: number
  startIso: string
  endIso: string
  effectiveEndIso: string
  status: string
  checkedOutQty: number
  returnedQty: number
  accessoriesTotal: string[]
  accessoriesReturned: string[]
  accessoriesMissing: string[]
}

export interface Booking {
  id: string
  bookingNo: string
  depotId: string
  depotName: string
  bookingType: 'internal' | 'external' | string
  status: string
  borrowerUserid: number
  borrowerName: string
  externalGuestName: string
  externalGuestContact: string
  externalGuestOrg: string
  purpose: string
  startMs: number
  endMs: number
  startIso: string
  endIso: string
  holdExpiresMs: number
  rateVersionId: string
  estimatedFeeCents: number
  finalFeeCents: number
  depositRequiredCents: number
  depositCollectedCents: number
  depositRefundedCents: number
  depositDeductedCents: number
  depositBalanceCents: number
  extraReceivableCents: number
  currency: string
  isWaitlist: boolean
  isOverdue: boolean
  conflictRiskNote: string
  createdAt: string
  reservations: Reservation[]
}

export interface PriceQuote {
  rentalType: string
  billingMode: string
  currency: string
  billableUnits: number
  unitLabel: string
  unitRateCents: number
  feeCents: number
  depositCents: number
  graceMinutes: number
  tierApplied: string
}

export interface AvailabilityItem {
  poolId: string
  code: string
  name: string
  category: string
  poolType: string
  depotId: string
  depotName: string
  totalQty: number
  availableQty: number
  isAvailable: boolean
  bufferBeforeMin: number
  bufferAfterMin: number
  earliestAvailableMs: number
  earliestAvailableIso: string
  allowExternal: boolean
  requireApproval: boolean
  description: string
  quote: PriceQuote | null
  freeUnitIds?: string[]
  conflictReason?: string
  parts?: BundlePart[]
}

export interface CheckItem {
  id: string
  handoffId: string
  bookingId: string
  unitId: string
  itemName: string
  expectedQty: number
  actualQty: number
  isAccessory: boolean
  status: string
  notes: string
}

export interface Handoff {
  id: string
  bookingId: string
  handoffType: string
  unitId: string
  unitSerial: string
  depotId: string
  returnDepotId: string
  conditionGrade: string
  notes: string
  photoIds: string[]
  borrowerSignature: string
  custodianSignature: string
  sealedHash: string
  isSealed: boolean
  performedBy: number
  performedByName: string
  createdAt: string
  checkItems: CheckItem[]
}

export interface DamageCase {
  id: string
  caseNo: string
  bookingId: string
  bookingNo: string
  unitId: string
  unitSerial: string
  handoffId: string
  caseType: string
  severity: string
  description: string
  photoIds: string[]
  claimCents: number
  approvedCents: number
  status: string
  linkedTaskId: number
  createdAt: string
}

export interface DepositEntry {
  id: string
  entryNo: string
  bookingId: string
  bookingNo: string
  entryType: 'collect' | 'refund' | 'deduction' | 'extra_receivable' | string
  amountCents: number
  currency: string
  status: 'pending_approval' | 'posted' | 'rejected' | string
  damageCaseId: string
  reason: string
  createdBy: number
  approvedBy: number
  createdAt: string
  approvedAt: string
}

export interface MaintenanceBlock {
  id: string
  unitId: string
  unitSerial: string
  poolId: string
  poolName: string
  blockType: string
  reason: string
  startMs: number
  endMs: number
  startIso: string
  endIso: string
  status: string
}

export interface ShareGrant {
  id: string
  grantType: string
  depotId: string
  bookingId: string
  label: string
  hasPasscode: boolean
  maxUses: number
  usedCount: number
  expiresAtIso: string
  revoked: boolean
  createdAt: string
}

export interface AuditEvent {
  id: string
  scopeDepotId: string
  entityType: string
  entityId: string
  action: string
  actorUserid: number
  actorName: string
  beforeState: string
  afterState: string
  reason: string
  source: string
  createdAt: string
}

export interface UtilizationRow {
  poolId: string
  code: string
  name: string
  poolType: string
  totalQty: number
  bookingCount: number
  rentedHours: number
  utilizationPct: number
  isIdle: boolean
}

export interface DashboardReport {
  poolCount: number
  unitCount: number
  availableUnitCount: number
  pendingInspectCount: number
  maintenanceUnitCount: number
  activeOutCount: number
  overdueCount: number
  pendingApprovalCount: number
  partialReturnCount: number
  rentalRevenueCents: number
  depositHeldCents: number
  depositCollectedCents: number
  depositRefundedCents: number
  depositDeductedCents: number
  extraReceivableCents: number
  damageLossCents: number
  storageUsedBytes: number
  storageQuotaBytes: number
  utilization: UtilizationRow[]
  sampleScope: string
}

export interface ImpactedBookingAlert {
  booking: Booking
  blockedUnitSerial: string
  blockerBookingNo: string
  suggestedReplacements: Array<{
    unitId: string
    serialNo: string
    poolName: string
    conditionGrade: string
  }>
  startsInMinutes: number
  autoBump: boolean
}

export interface AtRiskResponse {
  overdueCount: number
  impactedCount: number
  overdueBookings: Booking[]
  impactedBookings: ImpactedBookingAlert[]
}
