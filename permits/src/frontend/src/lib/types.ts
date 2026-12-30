export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface MeInfo {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isSafetyOfficer: boolean
  version: string
}

export interface PermitType {
  id: string
  code: string
  name: string
  nameEn: string
  riskLevel: 'critical' | 'high' | 'medium' | string
  maxDurationHours: number
  maxExtensionHours: number
  requireGasTest: boolean
  requireIsolation: boolean
  suspendReconfirmMinutes: number
  exclusiveGroup: string
  requiredRoles: Array<string>
  defaultHazards: Array<string>
  defaultControls: Array<string>
  sortOrder: number
  createdAt: string
}

export interface ProjectArea {
  projectId: string
  projectName: string
  areaId: string
  areaName: string
  timezone: string
}

export type PermitStatus =
  | 'draft'
  | 'submitted'
  | 'risk_review'
  | 'awaiting_signoff'
  | 'issued'
  | 'active'
  | 'suspended'
  | 'closed'
  | 'expired'
  | 'revoked'

export interface Permit {
  id: string
  permitNo: string
  permitGroupId: string
  version: number
  isLatest: boolean
  parentPermitId: string
  supersedeReason: string
  projectId: string
  projectName: string
  areaId: string
  areaName: string
  equipmentName: string
  workTeam: string
  permitTypeCode: string
  permitTypeName: string
  permitTypeNameEn: string
  riskLevel: string
  title: string
  description: string
  applicantId: number
  applicantName: string
  guardianId: number
  guardianName: string
  siteLeadId: number
  siteLeadName: string
  safetyOfficerId: number
  safetyOfficerName: string
  emergencyContact: string
  emergencyPhone: string
  qualificationNo: string
  qualificationValidUntil: string
  plannedStartAt: string
  plannedEndAt: string
  actualStartAt: string
  actualEndAt: string
  maxValidUntil: string
  status: PermitStatus
  conflictWaived: boolean
  conflictWaiverReason: string
  conflictWaivedBy: number
  conflictWaivedByName: string
  suspendedAt: string
  suspendReason: string
  reconfirmRequired: boolean
  reconfirmedAt: string
  reconfirmedBy: number
  reconfirmedByName: string
  ppeChecked: boolean
  weatherOk: boolean
  preStartCheckedAt: string
  closePeopleCleared: boolean
  closeToolsCleared: boolean
  closeResidualRiskNote: string
  closedBy: number
  closedByName: string
  closedAt: string
  revokedBy: number
  revokedByName: string
  revokedAt: string
  revokeReason: string
  verifyCode: string
  timezone: string
  sourceKey: string
  revisionLock: number
  isolationTotal: number
  isolationVerified: number
  isolationRemoved: number
  gasTestCount: number
  gasTestPassed: boolean
  signedRoleCount: number
  requiredRoleCount: number
  controlCompletedCount: number
  controlRequiredCount: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface Hazard {
  id: string
  permitId: string
  code: string
  category: string
  description: string
  severity: string
  identifiedBy: string
  createdAt: string
}

export interface ControlItem {
  id: string
  permitId: string
  hazardId: string
  title: string
  measureType: string
  required: boolean
  completed: boolean
  verifiedBy: number
  verifiedByName: string
  verifiedAt: string
  note: string
  createdAt: string
}

export interface IsolationPoint {
  id: string
  permitId: string
  pointNo: string
  equipmentTag: string
  energyType: string
  isolationMethod: string
  lockTagNo: string
  energyState: string
  status: 'planned' | 'verified' | 'failed' | 'removed'
  photoId: string
  photoUrl: string
  verifiedBy: number
  verifiedByName: string
  verifiedAt: string
  removedBy: number
  removedByName: string
  removedAt: string
  residualRiskRecorded: boolean
  residualRiskNote: string
  createdAt: string
}

export interface IsolationConservation {
  planned: number
  pending: number
  verified: number
  failed: number
  removed: number
  residualRiskCount: number
  conserved: boolean
}

export interface GasTest {
  id: string
  permitId: string
  testedAt: string
  validUntil: string
  oxygenPct: number
  lelPct: number
  h2sPpm: number
  coPpm: number
  detectorNo: string
  testerId: number
  testerName: string
  result: 'pass' | 'fail'
  note: string
  createdAt: string
}

export interface Signature {
  id: string
  permitId: string
  role: string
  signerId: number
  signerName: string
  decision: 'approved' | 'rejected'
  signedAt: string
  onSiteVerified: boolean
  comment: string
  signatureHash: string
}

export interface PermitExtension {
  id: string
  permitId: string
  newPermitId: string
  oldEndAt: string
  newEndAt: string
  extendedHours: number
  reason: string
  requestedBy: number
  requestedByName: string
  approvedBy: number
  approvedByName: string
  status: string
  createdAt: string
}

export interface HandoverLog {
  id: string
  permitId: string
  handoverType: string
  fromUserId: number
  fromUserName: string
  toUserId: number
  toUserName: string
  roleChanged: string
  newPermitId: string
  summary: string
  openItems: string
  createdAt: string
}

export interface PermitEvent {
  id: string
  permitId: string
  eventType: string
  actorId: number
  actorName: string
  fromStatus: string
  toStatus: string
  detailJson: string
  idempotencyKey: string
  createdAt: string
}

export interface PermitAttachment {
  id: string
  permitId: string
  category: string
  filename: string
  mimeType: string
  sizeBytes: number
  sha256: string
  uploadedBy: number
  uploadedByName: string
  downloadUrl: string
  createdAt: string
}

export interface PermitVersionLite {
  id: string
  permitNo: string
  version: number
  isLatest: boolean
  status: PermitStatus
  supersedeReason: string
  plannedStartAt: string
  plannedEndAt: string
  createdAt: string
}

export interface PermitDetail {
  permit: Permit
  permitType: PermitType
  hazards: Array<Hazard>
  controls: Array<ControlItem>
  isolations: Array<IsolationPoint>
  isolationConservation: IsolationConservation
  gasTests: Array<GasTest>
  signatures: Array<Signature>
  missingRoles: Array<string>
  extensions: Array<PermitExtension>
  handovers: Array<HandoverLog>
  events: Array<PermitEvent>
  attachments: Array<PermitAttachment>
  versions: Array<PermitVersionLite>
  conflicts: Array<Permit>
}

export interface DashboardMetrics {
  totalPermits: number
  activeCount: number
  awaitingSignoffCount: number
  suspendedCount: number
  expiringSoonCount: number
  overdueUnclosedCount: number
  highRiskActiveCount: number
  conflictAreaCount: number
  conflictAreas: Array<string>
  statusCounts: Record<string, number>
}

export interface VerifyResult {
  verdict:
    | 'VALID'
    | 'SUSPENDED'
    | 'EXPIRED'
    | 'REVOKED'
    | 'CLOSED'
    | 'NOT_ISSUED'
    | 'SUPERSEDED'
  verifiedAt: string
  permit: Permit
}

export interface OfflineQueueItem {
  deviceSeq: string
  action: 'update_draft' | 'risk_review' | 'add_isolation' | 'shift_handover'
  permitId: string
  label: string
  payload: Record<string, unknown>
  createdAt: string
}
