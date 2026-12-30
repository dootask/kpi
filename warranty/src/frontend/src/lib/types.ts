export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isManager: boolean
  isTechnician: boolean
  isAuditor: boolean
  canManagePolicies: boolean
  canAuthorize: boolean
  canOperateClaims: boolean
  canAudit: boolean
  canExport: boolean
  canViewSensitive: boolean
  isRevoked: boolean
  regions: string[]
}

export interface PolicyRecord {
  id: string
  code: string
  version: number
  parentPolicyId: string
  name: string
  productCategory: string
  productModel: string
  region: string
  channel: string
  durationMonths: number
  usageConditions: string
  exclusions: string[]
  maxAuthAmountCents: number
  maxVisits: number
  repeatWindowDays: number
  effectiveFrom: string
  effectiveTo: string
  status: string
  isFrozen: boolean
  notes: string
  createdBy: number
  createdAt: string
}

export interface CoveredAssetRecord {
  id: string
  serialNo: string
  batchNo: string
  productName: string
  productModel: string
  productCategory: string
  supplier: string
  region: string
  channel: string
  customerName: string
  customerContact: string
  customerContactMasked: string
  purchaseDate: string
  salesProofRef: string
  policyId: string
  policyVersion: number
  warrantyExpiresAt: string
  status: string
  replacedByAssetId: string
  replacesAssetId: string
  externalSourceSystem: string
  externalSourceId: string
  externalSourceVersion: string
  createdAt: string
  updatedAt: string
}

export interface ClaimRecord {
  id: string
  claimNo: string
  assetId: string
  serialNo: string
  batchNo: string
  productName: string
  productModel: string
  supplier: string
  region: string
  channel: string
  customerName: string
  customerContact: string
  customerContactMasked: string
  purchaseDate: string
  faultCode: string
  faultSymptom: string
  serviceMode: string
  status: string
  eligibilityResult: string
  eligibilityPolicyId: string
  eligibilityPolicyVersion: number
  isRepeatFault: boolean
  repeatOfClaimId: string
  repeatOfClaimNo: string
  repeatWindowDays: number
  escalated: boolean
  assigneeUserid: number
  assigneeName: string
  externalSourceSystem: string
  externalSourceId: string
  externalSourceVersion: string
  version: number
  receivedAt: string
  closedAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface EligibilityCheckRecord {
  id: string
  claimId: string
  policyId: string
  policyVersion: number
  policySnapshot: Record<string, unknown>
  serialNo: string
  purchaseDate: string
  warrantyExpiresAt: string
  proofStatus: string
  proofRef: string
  exclusionTriggered: boolean
  exclusionDetail: string
  repeatClaimId: string
  verdict: string
  reason: string
  checkedBy: number
  checkedByName: string
  checkedAt: string
}

export interface AuthorizationRecord {
  id: string
  claimId: string
  authNo: string
  serviceMode: string
  authType: string
  itemName: string
  partCode: string
  approvedQty: number
  usedQty: number
  cancelledQty: number
  remainingQty: number
  approvedAmountCents: number
  usedAmountCents: number
  cancelledAmountCents: number
  remainingAmountCents: number
  customerConsent: boolean
  customerConsentAt: string
  requiresReapproval: boolean
  status: string
  supersededById: string
  approvedBy: number
  approvedByName: string
  notes: string
  createdAt: string
  updatedAt: string
}

export interface RepairActionRecord {
  id: string
  claimId: string
  authorizationId: string
  revisionNo: number
  parentActionId: string
  faultCode: string
  actionType: string
  actionDetail: string
  partName: string
  partSerialNo: string
  oldPartRecovered: boolean
  oldPartSerialNo: string
  consumeQty: number
  laborAmountCents: number
  partsAmountCents: number
  testResult: string
  testNotes: string
  waiverReason: string
  technicianUserid: number
  technicianName: string
  performedAt: string
  createdAt: string
}

export interface ReplacementAssetRecord {
  id: string
  claimId: string
  authorizationId: string
  oldAssetId: string
  oldSerialNo: string
  newAssetId: string
  newSerialNo: string
  oldUnitReturnStatus: string
  notes: string
  replacedBy: number
  replacedByName: string
  replacedAt: string
}

export interface CustomerConfirmationRecord {
  id: string
  claimId: string
  confirmedByName: string
  contactChannel: string
  confirmed: boolean
  satisfactionScore: number
  feedback: string
  proofAttachmentId: string
  recordedBy: number
  recordedByName: string
  confirmedAt: string
}

export interface ClaimEventRecord {
  id: string
  claimId: string
  entityType: string
  entityId: string
  eventType: string
  actorUserid: number
  actorName: string
  summary: string
  payloadJson: string
  createdAt: string
}

export interface AttachmentRecord {
  id: string
  fileKey: string
  claimId: string
  entityType: string
  entityId: string
  filename: string
  mimeType: string
  sizeBytes: number
  sha256: string
  uploadedBy: number
  uploadedByName: string
  scopeRegion: string
  createdAt: string
}

export interface ClaimDetailResponse {
  claim: ClaimRecord
  asset: CoveredAssetRecord | null
  eligibilityChecks: EligibilityCheckRecord[]
  authorizations: AuthorizationRecord[]
  repairActions: RepairActionRecord[]
  replacements: ReplacementAssetRecord[]
  confirmations: CustomerConfirmationRecord[]
  attachments: AttachmentRecord[]
  events: ClaimEventRecord[]
}

export interface MetricsResponse {
  denominator: string
  denominatorCount: number
  timezone: string
  methodology: string
  totalAssets: number
  totalClaims: number
  activeClaims: number
  closedClaims: number
  repeatClaimsTotal: number
  repeatClaimsClosed: number
  claimRatePct: number
  firstTimeFixRatePct: number
  avgResolutionHours: number
  repeatFaultRatePct: number
  closedPolicyCostCents: number
  totalAuthorizedCents: number
  policyCosts: Array<{
    policyKey: string
    closedClaims: number
    costCents: number
  }>
  supplierTrends: Array<{
    supplier: string
    totalClaims: number
    closedClaims: number
    repeatClaims: number
    costCents: number
  }>
  batchTrends: Array<{
    batchNo: string
    totalClaims: number
    closedClaims: number
    repeatClaims: number
  }>
}

export interface DashboardResponse {
  metrics: MetricsResponse
  recentClaims: ClaimRecord[]
  totalClaims: number
  failedOutboxCount: number
  timezone: string
}

export interface OutboxRecord {
  id: string
  dedupeKey: string
  targetUserid: number
  eventType: string
  title: string
  body: string
  linkQuery: string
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
  scope: string
  filters: Record<string, unknown>
  isShared: boolean
  createdAt: string
}

export interface RoleBindingRecord {
  id: string
  userid: number
  role: string
  regionScope: string
  canExport: boolean
  canViewSensitive: boolean
  revokedAt: string
  grantedBy: number
  createdAt: string
}

export interface AiBriefResponse {
  readOnly: boolean
  aiGuardrail: string
  claimId: string
  claimNo: string
  eligibilityCount: number
  checklist: string[]
  customerDraft: string
  repeatFaultAlert: boolean
  repeatOfClaimNo: string
}
