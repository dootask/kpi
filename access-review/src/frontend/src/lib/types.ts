export type Lang = 'zh' | 'en'

export type MainTab = 'campaigns' | 'reviews' | 'revocations' | 'accounts' | 'reports'

export interface UserProfile {
  userid: number
  nickname: string
  email: string
  avatar: string
  workspaceId: string
  domainId: string
  isAdmin: boolean
  isCampaignOwner: boolean
  isManager: boolean
  isResourceOwner: boolean
  isExecutor: boolean
  isVerifier: boolean
  isAuditor: boolean
  roles: string[]
  active: boolean
}

export interface MeResponse {
  user: UserProfile
  version: string
  orgName: string
  timezone: string
}

export interface ReviewMetrics {
  asOf: string
  campaignId: string
  activeCampaignCount: number
  supplementalCampaignCount: number
  reviewDenominator: number
  reviewDecided: number
  reviewCoverageRate: number
  revocationDenominator: number
  revocationVerified: number
  revocationCompletionRate: number
  driftDenominator: number
  driftDecided: number
  conflictCount: number
  terminatedAnomalyCount: number
  ownerlessAnomalyCount: number
  expiringAnomalyCount: number
  methodologyNote: string
}

export interface DashboardData {
  asOf: string
  orgName: string
  timezone: string
  metrics: ReviewMetrics
  systemCount: number
  campaignCount: number
  pendingReviewCount: number
  conflictCount: number
  openRevocationCount: number
  anomalyCount: number
}

export interface ReviewSystem {
  id: string
  domainId: string
  code: string
  name: string
  description: string
  ownerId: number
  ownerName: string
  sourcePolicy: string
  status: string
  latestSnapshotAt: string
  snapshotCount: number
  principalCount: number
  version: number
}

export interface SnapshotSummary {
  id: string
  domainId: string
  systemId: string
  systemCode: string
  systemName: string
  externalKey: string
  capturedAt: string
  coverageManifest: string
  coveredDepartments: string[]
  isComplete: boolean
  status: string
  grantCount: number
  missingFieldCount: number
  orphanCount: number
  terminatedCount: number
  expiringCount: number
  fileDigest: string
  createdAt: string
  version: number
}

export interface SnapshotGrantDetail {
  id: string
  effectiveKey: string
  grantPath: string
  grantFingerprint: string
  sourceKey: string
  lastActiveAt: string
  validUntil: string
  missingFields: string[]
  externalAccountId: string
  displayName: string
  principalType: string
  ownerId: number
  ownerName: string
  department: string
  employmentStatus: string
  accountExpiresAt: string
  resourceKey: string
  permissionKey: string
  entitlementTitle: string
  riskLevel: string
}

export interface SnapshotDetail extends SnapshotSummary {
  grants: SnapshotGrantDetail[]
  redacted: boolean
}

export interface PrincipalItem {
  id: string
  domainId: string
  systemId: string
  systemCode: string
  externalAccountId: string
  displayName: string
  principalType: string
  hostUserId: number
  ownerId: number
  ownerName: string
  department: string
  employmentStatus: string
  accountExpiresAt: string
  lastActiveAt: string
  grantCount: number
  anomalyTags: string[]
  hasAnomaly: boolean
}

export interface CampaignItem {
  id: string
  domainId: string
  code: string
  title: string
  periodLabel: string
  systemId: string
  systemCode: string
  systemName: string
  baselineSnapshotId: string
  baselineSnapshotKey: string
  twoStage: boolean
  ownerId: number
  ownerName: string
  defaultManagerId: number
  defaultManagerName: string
  defaultResourceOwnerId: number
  defaultResourceOwnerName: string
  cutoffAt: string
  dueAt: string
  status: string
  frozenGrantCount: number
  parentCampaignId: string
  isSupplemental: boolean
  abortReason: string
  closedAt: string
  createdAt: string
  updatedAt: string
  version: number
  reviewDenominator: number
  decidedCount: number
  reviewCoverageRate: number
  revocationTotal: number
  revocationVerified: number
  revocationCompletionRate: number
  conflictCount: number
  routingExceptionCount: number
  allowedActions: string[]
}

export interface ReviewItem {
  id: string
  domainId: string
  campaignId: string
  campaignCode: string
  campaignTitle: string
  twoStage: boolean
  grantId: string
  effectiveKey: string
  grantPaths: string[]
  principalId: string
  externalAccountId: string
  displayName: string
  principalType: string
  hostUserId: number
  ownerId: number
  ownerName: string
  department: string
  employmentStatus: string
  accountExpiresAt: string
  entitlementId: string
  resourceKey: string
  permissionKey: string
  entitlementTitle: string
  riskLevel: string
  systemCode: string
  stage: string
  reviewerId: number
  reviewerName: string
  substituteReviewerId: number
  substituteReviewerName: string
  routingStatus: string
  status: string
  finalDecision: string
  targetPermission: string
  validUntil: string
  exceptionStatus: string
  stage1Decision: string
  stage1DeciderName: string
  stage1Reason: string
  stage2Decision: string
  stage2DeciderName: string
  stage2Reason: string
  isHighRisk: boolean
  updatedAt: string
  version: number
  selfReviewBlockedForActor: boolean
  allowedActions: string[]
}

export interface ExecutionAttempt {
  id: string
  executorId: number
  executorName: string
  removedPaths: string[]
  result: string
  externalTicket: string
  evidenceFileId: string
  notes: string
  executedAt: string
}

export interface VerificationResultItem {
  id: string
  snapshotId: string
  verifierId: number
  verifierName: string
  remainingPaths: string[]
  result: string
  reason: string
  evidenceFileId: string
  verifiedAt: string
}

export interface RevocationTask {
  id: string
  domainId: string
  campaignId: string
  campaignCode: string
  systemId: string
  systemCode: string
  itemId: string
  decisionId: string
  principalId: string
  externalAccountId: string
  displayName: string
  department: string
  employmentStatus: string
  entitlementId: string
  resourceKey: string
  permissionKey: string
  entitlementTitle: string
  riskLevel: string
  effectiveKey: string
  actionType: string
  targetPermission: string
  requiredPaths: string[]
  removedPaths: string[]
  executorId: number
  executorName: string
  externalTicket: string
  executionListId: string
  status: string
  latestVerificationResult: string
  createdAt: string
  updatedAt: string
  version: number
  allowedActions: string[]
  attempts: ExecutionAttempt[]
  verifications: VerificationResultItem[]
}

export interface AuditEventItem {
  id: string
  domainId: string
  entityType: string
  entityId: string
  actorId: number
  actorName: string
  action: string
  beforeJson: string
  afterJson: string
  reason: string
  source: string
  requestId: string
  createdAt: string
}

export interface RoleBindingItem {
  id: string
  workspaceId: string
  domainId: string
  userid: number
  nickname: string
  role: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface WorkspaceSettings {
  orgName: string
  timezone: string
  expiringWindowDays: number
  requireTwoStageHighRisk: boolean
  requireEvidenceHighRisk: boolean
  maskPiiForAuditor: boolean
  storageUsedBytes: number
  storageQuotaBytes: number
  storageWarning: boolean
  roleBindings: RoleBindingItem[]
}

export interface TemplateItem {
  id: string
  code: string
  name: string
  kind: string
  latestVersion: number
  createdAt: string
  updatedAt: string
}
