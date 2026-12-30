export interface UserProfile {
  userid: number
  nickname: string
  email: string
  avatar: string
  workspaceId: string
  domainId: string
  isAdmin: boolean
  isOwner: boolean
  isPublisher: boolean
  isReviewer: boolean
  isExecutor: boolean
  active: boolean
  roles: string[]
}

export interface SiteInfo {
  id: string
  code: string
  name: string
  timezone: string
  status: string
}

export interface RoleAssignment {
  id: string
  siteId: string
  siteName: string
  roleKey: string
  roleLabel: string
  userId: number
  userName: string
  validFrom: string
  validTo: string
  active: boolean
  isDelegate: boolean
  createdAt: string
}

export interface ProcedureVersionSummary {
  id: string
  procedureId: string
  procedureCode: string
  procedureTitle: string
  versionNo: number
  revisionNo: number
  authorId: number
  authorName: string
  reviewerId: number
  reviewerName: string
  reviewNote: string
  changeLevel: 'initial' | 'minor' | 'major' | string
  changeSummary: string
  requiresReack: boolean
  effectiveAt: string
  withdrawnAt: string
  withdrawReason: string
  replacementNote: string
  status: string
  contentDigest: string
  version: number
  createdAt: string
  updatedAt: string
  allowedActions: string[]
}

export interface ProcedureItem {
  id: string
  code: string
  title: string
  category: string
  description: string
  wikiRef: string
  ownerId: number
  ownerName: string
  status: string
  currentVersionId: string
  currentVersionNo: number
  latestVersionId: string
  latestVersionNo: number
  latestVersionStatus: string
  version: number
  createdAt: string
  updatedAt: string
  allowedActions: string[]
  versions?: ProcedureVersionSummary[]
}

export interface StepFormField {
  key: string
  label: string
  type: 'text' | 'number' | 'boolean'
  unit?: string
  min?: number
  max?: number
  required?: boolean
}

export interface StepItem {
  id: string
  versionId: string
  stepKey: string
  position: number
  title: string
  roleKey: string
  reviewerRoleKey: string
  instructions: string
  wikiRef: string
  imageUrl: string
  critical: boolean
  formSchema: { fields?: StepFormField[] }
  formSchemaRaw?: string
  signoffMode: 'single' | 'dual' | string
  expectedMinutes: number
}

export interface StepEdgeItem {
  id: string
  versionId: string
  fromKey: string
  toKey: string
  condition: Record<string, unknown>
  conditionJson?: string
  label: string
}

export interface ValidationErrorItem {
  code: string
  message: string
  stepKey: string
  cyclePath: string[]
}

export interface DagValidation {
  valid: boolean
  errors: ValidationErrorItem[]
  entrySteps: string[]
  reachableCount: number
  topologicalOrder: string[]
}

export interface VersionDiffItem {
  stepKey: string
  changeType: 'added' | 'modified' | 'removed' | string
  title: string
  summary: string
  beforeTitle?: string
  beforeInstructions?: string
  afterInstructions?: string
}

export interface AckRequirement {
  id: string
  versionId: string
  procedureId: string
  procedureCode: string
  procedureTitle: string
  versionNo: number
  changeLevel: string
  changeSummary: string
  contentDigest: string
  siteId: string
  siteName: string
  userId: number
  userName: string
  roleKey: string
  dueAt: string
  status: string
  exemptReason: string
  ackAt: string
  ackActorId: number
  version: number
  allowedActions: string[]
}

export interface ProcedureVersionDetail {
  version: ProcedureVersionSummary
  steps: StepItem[]
  edges: StepEdgeItem[]
  validation: DagValidation
  diffFromVersionNo: number
  diff: VersionDiffItem[]
  ackRequirements: AckRequirement[]
}

export interface RunSchedule {
  id: string
  procedureId: string
  procedureCode: string
  procedureTitle: string
  siteId: string
  siteName: string
  timezone: string
  recurrence: string
  triggerTime: string
  ownerId: number
  ownerName: string
  nextAt: string
  status: string
  version: number
}

export interface RunItem {
  id: string
  runCode: string
  procedureId: string
  procedureCode: string
  procedureTitle: string
  versionId: string
  versionNo: number
  versionStatus: string
  siteId: string
  siteName: string
  timezone: string
  businessDate: string
  scheduleId: string
  scheduleOccurrence: string
  ownerId: number
  ownerName: string
  finalReviewerId: number
  finalReviewerName: string
  status: string
  pauseReason: string
  pauseOwnerId: number
  pauseSource: string
  terminateReason: string
  startedAt: string
  completedAt: string
  dueAt: string
  version: number
  createdAt: string
  updatedAt: string
  allowedActions: string[]
}

export interface StepRunItem {
  id: string
  runId: string
  stepKey: string
  position: number
  title: string
  roleKey: string
  reviewerRoleKey: string
  instructions: string
  critical: boolean
  signoffMode: 'single' | 'dual' | string
  formSchema: { fields?: StepFormField[] }
  expectedMinutes: number
  status: string
  startedAt: string
  completedAt: string
  executorId: number
  executorName: string
  values: Record<string, unknown>
  valuesHistory: Array<{
    values: Record<string, unknown>
    actorId?: number
    actorName?: string
    note?: string
    at?: string
  }>
  conditionEvidence: string
  skipReason: string
  skipApproverId: number
  version: number
  allowedActions: string[]
}

export interface RunAssignee {
  id: string
  runId: string
  roleKey: string
  userId: number
  userName: string
  assignmentSnapshot: string
  acked: boolean
}

export interface StepSignoff {
  id: string
  stepRunId: string
  userId: number
  userName: string
  kind: string
  result: string
  note: string
  signedAt: string
}

export interface StepEvidence {
  id: string
  stepRunId: string
  fileId: string
  filename: string
  note: string
  uploadedBy: number
  createdAt: string
}

export interface DeviationItem {
  id: string
  runId: string
  runCode: string
  stepKey: string
  reason: string
  scopeNote: string
  requesterId: number
  requesterName: string
  approverId: number
  approverName: string
  reviewNote: string
  status: string
  expiresAt: string
  version: number
  createdAt: string
}

export interface HandoffItem {
  id: string
  runId: string
  runCode: string
  roleKey: string
  fromUser: number
  fromUserName: string
  toUser: number
  toUserName: string
  pendingManifest: Array<{ stepKey: string; title: string; status: string }>
  note: string
  status: string
  acceptedAt: string
  version: number
  createdAt: string
}

export interface RunAmendment {
  id: string
  runId: string
  reason: string
  approverId: number
  approverName: string
  authorId: number
  authorName: string
  delta: Record<string, unknown>
  createdAt: string
}

export interface BlockingItem {
  code: string
  message: string
  roleKey?: string
  roleLabel?: string
  userId?: number
  userName?: string
  versionId?: string
}

export interface RunDetail {
  run: RunItem
  steps: StepRunItem[]
  edges: StepEdgeItem[]
  assignees: RunAssignee[]
  signoffs: StepSignoff[]
  evidence: StepEvidence[]
  deviations: DeviationItem[]
  handoffs: HandoffItem[]
  amendments: RunAmendment[]
  startBlockers: BlockingItem[]
}

export interface SopMetrics {
  asOf: string
  execution: {
    dueNonCancelled: number
    completed: number
    running: number
    paused: number
    awaitingReview: number
    plannedOrReady: number
    aborted: number
    cancelledSeparate: number
    completionRateBps: number
    completionRatePct: number
    denominatorNote: string
  }
  effectiveAckCoverageBps: number
  effectiveAckCoveragePct: number
  effectiveAckRequired: number
  effectiveAckSigned: number
  versionAckCoverage: Array<{
    versionId: string
    procedureCode: string
    procedureTitle: string
    versionNo: number
    status: string
    changeLevel: string
    requiredCount: number
    acknowledgedCount: number
    exemptedCount: number
    coverageBps: number
    coveragePct: number
  }>
  pendingHandoffs: number
  openDeviations: number
  exceptionPauseCount: number
}

export interface DashboardResponse {
  asOf: string
  procedureCount: number
  activeProcedureCount: number
  runCount: number
  runningRunCount: number
  pendingAckTotal: number
  myPendingAckCount: number
  metrics: SopMetrics
  sites: SiteInfo[]
}

export interface MeResponse {
  user: UserProfile
  version: string
  pendingAckCount: number
  roleAssignments: RoleAssignment[]
  sites: SiteInfo[]
}

export interface AuditEventItem {
  id: string
  actorId: number
  actorName: string
  action: string
  entityType: string
  entityId: string
  beforeState: string
  afterState: string
  reason: string
  source: string
  requestId: string
  createdAt: string
}

export interface SettingsResponse {
  workspaceId: string
  storageUsedBytes: number
  storageQuotaBytes: number
  storageWarning: boolean
  roleBindings: Array<{
    id: string
    domainId: string
    userid: number
    nickname: string
    role: string
    active: boolean
    createdAt: string
  }>
  roleAssignments: RoleAssignment[]
  sites: SiteInfo[]
}
