export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  workspaceId: string
  domainId: string
  isAdmin: boolean
  isOwner: boolean
  isExecutor: boolean
  isReviewer: boolean
  isAcceptor: boolean
  active: boolean
  roles: string[]
}

export interface MeResponse {
  user: AuthUser
  version: string
  storageUsedBytes: number
  storageQuotaBytes: number
}

export interface ControlMetrics {
  denominatorRule: string
  totalRuns: number
  passedRuns: number
  submittedRuns: number
  missingEvidenceCount: number
  failedTestCount: number
  completionRateBp: number
  missingRateBp: number
}

export interface DashboardData {
  as_of: string
  orgName: string
  timezone: string
  domainId: string
  activeRiskCount: number
  highCriticalCount: number
  acceptedRiskCount: number
  unassessedRiskCount: number
  activeAlertCount: number
  openResponseCount: number
  overdueResponseCount: number
  pendingReviewCount: number
  controlMetrics: ControlMetrics
}

export interface AppetiteRule {
  id: string
  matrixVersionId: string
  category: string
  maximumBand: 'low' | 'medium' | 'high' | 'critical'
}

export interface MatrixVersion {
  id: string
  workspaceId: string
  domainId: string
  code: string
  name: string
  versionNo: number
  axesJson: string
  bandsJson: string
  lowMax: number
  mediumMax: number
  highMax: number
  aggregation: string
  effectiveDate: string
  status: 'draft' | 'published' | 'superseded'
  version: number
  createdAt: string
  updatedAt: string
  appetiteRules: AppetiteRule[]
  allowedActions: string[]
}

export interface AssessmentItem {
  id: string
  riskId: string
  domainId: string
  period: string
  revisionNo: number
  matrixVersionId: string
  matrixCode: string
  matrixVersionNo: number
  inherentL: number
  inherentI: number
  inherentScore: number
  inherentBand: string
  impactFinance: number
  impactCompliance: number
  impactOperations: number
  residualL: number
  residualI: number
  residualScore: number
  residualBand: string
  score: number
  band: string
  residualImpactFinance: number
  residualImpactCompliance: number
  residualImpactOperations: number
  controlIds: string[]
  evidenceIds: string[]
  rationale: string
  assessorId: number
  assessorName: string
  reviewerId: number
  reviewerName: string
  reviewComment: string
  status: 'draft' | 'submitted' | 'approved' | 'returned'
  version: number
  createdAt: string
  updatedAt: string
  allowedActions: string[]
}

export interface AcceptanceItem {
  id: string
  domainId: string
  riskId: string
  riskCode: string
  riskTitle: string
  assessmentId: string
  assessmentScore: number
  assessmentBand: string
  requestedBy: number
  requestedByName: string
  approverId: number
  approverName: string
  expiresOn: string
  reviewFrequency: string
  rationale: string
  decisionReason: string
  status: 'proposed' | 'approved' | 'rejected' | 'expired' | 'revoked'
  version: number
  createdAt: string
  updatedAt: string
  allowedActions: string[]
}

export interface RiskItem {
  id: string
  workspaceId: string
  domainId: string
  code: string
  title: string
  objective: string
  eventDesc: string
  cause: string
  consequence: string
  category: string
  entityName: string
  sourceRef: string
  applicablePeriod: string
  ownerId: number
  ownerName: string
  status: 'draft' | 'active' | 'monitoring' | 'closed' | 'merged'
  mergedInto: string
  version: number
  createdAt: string
  updatedAt: string
  aliases: string[]
  latestAssessment: AssessmentItem | null
  activeAcceptance: AcceptanceItem | null
  activeAlertCount: number
  openResponseCount: number
  linkedControlCount: number
  allowedActions: string[]
}

export interface ControlItem {
  id: string
  domainId: string
  code: string
  title: string
  controlType: 'preventive' | 'detective'
  frequency: string
  ownerId: number
  ownerName: string
  description: string
  effectiveness: 'untested' | 'effective' | 'ineffective'
  status: string
  version: number
  linkedRiskIds: string[]
  linkedRiskCodes: string[]
}

export interface ControlRunItem {
  id: string
  domainId: string
  controlId: string
  controlCode: string
  controlTitle: string
  controlType: string
  ownerId: number
  ownerName: string
  period: string
  dueDate: string
  evidenceManifest: string[]
  notes: string
  submittedBy: number
  submittedByName: string
  submittedAt: string
  result: string
  status: 'pending' | 'submitted' | 'passed' | 'failed'
  overdue: boolean
  missingEvidence: boolean
  testFailed: boolean
  testerId: number
  testerName: string
  testReason: string
  testedAt: string
  version: number
  linkedRiskCodes: string[]
  allowedActions: string[]
}

export interface ObservationItem {
  id: string
  indicatorId: string
  period: string
  revisionNo: number
  valueScaled: number | null
  quality: 'verified' | 'estimated' | 'missing' | 'unknown'
  sourceKey: string
  observedAt: string
  note: string
  recordedBy: number
  recordedByName: string
  createdAt: string
}

export interface AlertItem {
  id: string
  domainId: string
  indicatorId: string
  indicatorCode: string
  indicatorName: string
  unit: string
  episodeNo: number
  thresholdVersion: number
  openedPeriod: string
  openedAt: string
  closedPeriod: string
  closedAt: string
  acknowledgedBy: number
  acknowledgedByName: string
  acknowledgedAt: string
  ackNote: string
  state: 'open' | 'acknowledged' | 'closed'
  latestQuality: string
  latestValueScaled: number | null
  dataMissing: boolean
  version: number
  allowedActions: string[]
}

export interface IndicatorItem {
  id: string
  domainId: string
  code: string
  name: string
  unit: string
  direction: 'above' | 'below' | 'range'
  upperLimitScaled: number
  lowerLimitScaled: number
  recoveryLimitScaled: number
  consecutivePeriods: number
  thresholdVersion: number
  freshnessDays: number
  missingPolicy: string
  status: string
  version: number
  linkedRiskIds: string[]
  linkedRiskCodes: string[]
  latestObservation: ObservationItem | null
  activeAlert: AlertItem | null
}

export interface ResponseItem {
  id: string
  domainId: string
  riskId: string
  riskCode: string
  riskTitle: string
  type: 'avoid' | 'reduce' | 'transfer' | 'accept'
  title: string
  description: string
  ownerId: number
  ownerName: string
  dueDate: string
  proofNote: string
  proofFileIds: string[]
  verifierId: number
  verifierName: string
  verifyNote: string
  status: 'open' | 'submitted' | 'verified' | 'returned'
  version: number
  createdAt: string
  updatedAt: string
  allowedActions: string[]
}

export interface ReviewTodoItem {
  id: string
  domainId: string
  riskId: string
  riskCode: string
  riskTitle: string
  triggerKey: string
  dueDate: string
  outcome: string
  status: 'pending' | 'completed'
  createdAt: string
}

export interface HeatmapRiskEntry {
  id: string
  code: string
  title: string
  score: number
  band: string
  period: string
  matrixVersionId: string
  matrixVersionNo: number
  methodologyChanged: boolean
  accepted: boolean
  acceptanceExpiresOn: string
}

export interface HeatmapCell {
  likelihood: number
  impact: number
  score: number
  band: string
  count: number
  risks: HeatmapRiskEntry[]
}

export interface HeatmapResponse {
  as_of: string
  domainId: string
  matrix: MatrixVersion | null
  methodologyChanged: boolean
  inherentCells: HeatmapCell[]
  residualCells: HeatmapCell[]
  unassessedRisks: Array<{
    id: string
    code: string
    title: string
    ownerName: string
    status: string
  }>
  totalAssessed: number
}

export interface RiskDetailResponse {
  risk: RiskItem
  assessments: AssessmentItem[]
  controls: ControlItem[]
  indicators: IndicatorItem[]
  responses: ResponseItem[]
  acceptances: AcceptanceItem[]
}

export interface AssessmentPreviewResult {
  riskId: string
  matrixVersionId: string
  matrixCode: string
  matrixVersionNo: number
  aggregation: string
  inherentL: number
  inherentI: number
  inherentScore: number
  inherentBand: string
  residualL: number
  residualI: number
  residualScore: number
  residualBand: string
  hasPassedControlEvidence: boolean
  passedControlIds: string[]
  appetiteMaxBand: string
  appetiteExceeded: boolean
  canSubmit: boolean
  missingEvidenceWarnings: string[]
}

export interface AuditEventItem {
  id: string
  domainId: string
  entityType: string
  entityId: string
  actorId: number
  actorName: string
  action: string
  reason: string
  source: string
  requestId: string
  createdAt: string
}

export interface ImportPreviewResponse {
  id: string
  kind: 'risks' | 'observations'
  targetId: string
  fileName: string
  totalRows: number
  validRows: number
  errorRows: number
  status: string
  rows: Array<{
    rowNo: number
    sourceKey: string
    valid: boolean
    error: string
  }>
}
