export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  workspaceId: string
  domainId: string
  isAdmin: boolean
  isHead: boolean
  isLead: boolean
  isAuditor: boolean
  isReviewer: boolean
  isRiskAcceptor: boolean
  isAuditee: boolean
  active: boolean
  auditeeOnly: boolean
  roles: string[]
}

export interface MeResponse {
  user: AuthUser
  version: string
  storageUsedBytes: number
  storageQuotaBytes: number
}

export interface DashboardSummary {
  asOf: string
  projectCount: number
  activeProjectCount: number
  findingCount: number
  openFindingCount: number
  highSeverityOpenCount: number
  riskAcceptedCount: number
  pendingEvidenceRequestCount: number
  onTimeVerifiedActions: number
  dueEffectiveActions: number
  lateVerifiedActions: number
  extendedActions: number
  onTimeRateBp: number
}

export interface AuditPlan {
  id: string
  year: number
  title: string
  ownerId: number
  ownerName: string
  status: string
  budgetHours: number
  originalEndDate: string
  currentEndDate: string
  adjustmentReason: string
  version: number
}

export interface AuditProject {
  id: string
  domainId: string
  planId: string
  code: string
  name: string
  theme: string
  department: string
  riskLevel: 'low' | 'medium' | 'high' | 'critical'
  scope: Record<string, unknown>
  conflictUserIds: number[]
  budgetHours: number
  leadId: number
  leadName: string
  reviewerId: number
  reviewerName: string
  originalDueDate: string
  dueDate: string
  status:
    | 'draft'
    | 'approved'
    | 'fieldwork'
    | 'review'
    | 'reported'
    | 'followup'
    | 'closed'
    | 'aborted'
  abortReason: string
  version: number
  allowedActions: string[]
  createdAt: string
  updatedAt: string
}

export interface ProgramVersion {
  id: string
  projectId: string
  versionNo: number
  title: string
  criteria: string[]
  frozenAt: string
  frozenBy: number
}

export interface Population {
  id: string
  projectId: string
  versionNo: number
  name: string
  rowCount: number
  totalsByCurrency: Record<string, number>
  totalMinor: number
  currency: string
  digest: string
  createdAt: string
}

export interface SampleItem {
  id?: string
  rowId: string
  sourceKey: string
  amountMinor: number
  currency: string
  stratum: string
  selectionReason: string
  payload: Record<string, unknown>
}

export interface SampleSet {
  id: string
  projectId: string
  populationId: string
  populationVersionNo: number
  method: string
  seed: number
  algorithmVersion: string
  selectedCount: number
  justification: string
  frozenAt: string
  items: SampleItem[]
}

export interface EvidenceItem {
  id: string
  requestId: string
  revisionNo: number
  fileId: string
  filename: string
  sizeBytes: number
  sha256: string
  classification: string
  note: string
  submittedBy: number
  submittedByName: string
  createdAt: string
}

export interface EvidenceRequest {
  id: string
  projectId: string
  projectCode: string
  projectName: string
  sampleId: string
  sampleSourceKey: string
  title: string
  description: string
  assigneeId: number
  assigneeName: string
  dueDate: string
  status: 'open' | 'submitted' | 'returned' | 'accepted'
  returnReason: string
  version: number
  items: EvidenceItem[]
  createdAt: string
}

export interface Workpaper {
  id: string
  projectId: string
  programVersionId: string
  sampleId: string
  sampleSourceKey: string
  refCode: string
  title: string
  procedureText: string
  expectedResult: string
  executionNotes: string
  conclusion: string
  status: 'draft' | 'submitted' | 'accepted'
  revisionNo: number
  performerId: number
  performerName: string
  reviewerId: number
  reviewerName: string
  reviewNote: string
  lockedEvidence: Array<{
    evidenceId: string
    revisionNo: number
    sha256: string
    pageRef: string
  }>
  version: number
  allowedActions: string[]
  updatedAt: string
}

export interface FindingResponse {
  id: string
  findingId: string
  authorId: number
  authorName: string
  kind: 'confirm' | 'objection' | 'supplement'
  text: string
  revisionNo: number
  createdAt: string
}

export interface ActionExtension {
  id: string
  actionId: string
  previousDue: string
  newDue: string
  reason: string
  approvedBy: number
  approvedByName: string
  createdAt: string
}

export interface VerificationRecord {
  id: string
  actionId: string
  verifierId: number
  verifierName: string
  result: 'passed' | 'failed'
  note: string
  evidenceId: string
  createdAt: string
}

export interface RemediationAction {
  id: string
  findingId: string
  projectId: string
  title: string
  actionType: 'interim' | 'long_term'
  ownerId: number
  ownerName: string
  originalDue: string
  currentDue: string
  extended: boolean
  status: 'open' | 'submitted' | 'verified' | 'cancelled'
  completionNote: string
  evidenceFileId: string
  submittedAt: string
  verifiedAt: string
  verifiedBy: number
  version: number
  extensions: ActionExtension[]
  verifications: VerificationRecord[]
}

export interface RiskAcceptance {
  id: string
  findingId: string
  approverId: number
  approverName: string
  reason: string
  expiresOn: string
  status: string
  createdAt: string
}

export interface FindingReopen {
  id: string
  findingId: string
  reason: string
  evidenceId: string
  actorId: number
  actorName: string
  priorConclusion: string
  createdAt: string
}

export interface AuditFinding {
  id: string
  projectId: string
  projectCode: string
  projectName: string
  workpaperId: string
  sampleId: string
  sampleSourceKey: string
  code: string
  title: string
  facts: string
  criteria: string
  impact: string
  recommendation: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  factStatus: 'pending' | 'confirmed' | 'disputed'
  status:
    | 'draft'
    | 'fact_check'
    | 'issued'
    | 'remediating'
    | 'verification'
    | 'closed'
    | 'reopened'
  auditeeId: number
  auditeeName: string
  riskAccepted: boolean
  riskAcceptanceId: string
  closedAt: string
  reopenCount: number
  version: number
  responses: FindingResponse[]
  actions: RemediationAction[]
  reopens: FindingReopen[]
  riskAcceptance: RiskAcceptance | null
  allowedActions: string[]
  createdAt: string
  updatedAt: string
}

export interface ReportVersion {
  id: string
  projectId: string
  versionNo: number
  title: string
  scopeLimitations: string
  managementResponse: string
  manifest: Record<string, unknown>
  status: 'draft' | 'released'
  releasedBy: number
  releasedByName: string
  releasedAt: string
}

export interface ProjectMetrics {
  projectId: string
  projectCode: string
  asOfDate: string
  timezone: string
  methodology: string
  scopeLimitations: string
  totalFindings: number
  closedFindings: number
  remediatedClosedFindings: number
  riskAcceptedFindings: number
  reopenedFindings: number
  totalActions: number
  dueEffectiveActions: number
  onTimeVerifiedActions: number
  lateVerifiedActions: number
  extendedActions: number
  overdueOpenActions: number
  onTimeRemediationRate: {
    numerator: number
    denominator: number
    basisPoints: number
  }
  riskAcceptanceRate: {
    numerator: number
    denominator: number
    basisPoints: number
  }
}

export interface ProjectDetailResponse {
  project: AuditProject
  programVersions: ProgramVersion[]
  populations: Population[]
  sampleSets: SampleSet[]
  evidenceRequests: EvidenceRequest[]
  workpapers: Workpaper[]
  findings: AuditFinding[]
  reports: ReportVersion[]
  metrics: ProjectMetrics
}

export interface AuditEvent {
  id: string
  entityType: string
  entityId: string
  actorId: number
  actorName: string
  action: string
  reason: string
  createdAt: string
}

export interface RoleBinding {
  id: string
  domainId: string
  userid: number
  nickname: string
  role: string
  active: boolean
  createdAt: string
}

export interface AuditTemplate {
  id: string
  code: string
  name: string
  kind: string
  latestVersionNo: number
  content: Record<string, unknown>
}

export interface ImportRun {
  id: string
  projectId: string
  status: string
  totalRows: number
  validRows: number
  errorRows: number
  committedEntityId: string
  errors: Array<{ rowNo: number; sourceKey: string; error: string }>
}

export interface BackupManifest {
  generatedAt: string
  dbIntegrity: string
  totalFiles: number
  verifiedFiles: number
  missingOrCorruptFiles: number
  files: Array<{
    fileId: string
    filename: string
    sha256: string
    present: boolean
    shaMatch: boolean
  }>
}
