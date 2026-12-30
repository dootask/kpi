export type SubmittalType =
  | 'material'
  | 'equipment'
  | 'sample'
  | 'plan'
  | 'shop_drawing'
  | 'method_statement'

export type Discipline =
  | 'architecture'
  | 'structure'
  | 'mep'
  | 'fire'
  | 'facade'
  | 'landscape'
  | 'civil'

export type SubmittalStatus =
  | 'draft'
  | 'precheck'
  | 'under_review'
  | 'revise_required'
  | 'approved_with_conditions'
  | 'approved'
  | 'distributed'
  | 'superseded'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface Submittal {
  id: number
  submittalNo: string
  sourceKey?: string
  title: string
  projectCode: string
  projectName: string
  projectTimezone: string
  submittalType: SubmittalType
  discipline: Discipline
  specSection: string
  specification: string
  supplier: string
  drawingRef: string
  drawingStatus: 'active' | 'superseded'
  applicableZones: string
  plannedUseDate: string
  deviationNotes: string
  currentRevisionId: number
  currentRevisionNo: number
  currentRevisionCode: string
  status: SubmittalStatus
  formalRoundCount: number
  dueDate: string
  workdayClockDays: number
  clockStartedAt: string
  clockPausedAt: string
  clockPauseReason: string
  clockPausedDays: number
  submitterId: number
  submitterName: string
  documentControllerId: number
  documentControllerName: string
  externalRefSystem: string
  externalRefNo: string
  externalRefVersion: string
  version: number
  openConditionCount: number
  fileCount: number
  ackCount: number
  isOverdue: boolean
  createdAt: string
  updatedAt: string
}

export interface SubmittalRevision {
  id: number
  submittalId: number
  revisionNo: number
  revisionCode: string
  status: SubmittalStatus
  summary: string
  deviationNotes: string
  drawingRef: string
  drawingStatus: string
  applicableZones: string
  packageSha256: string
  precheckPassed: boolean
  precheckNotes: string
  precheckBy: number
  precheckByName: string
  precheckAt: string
  submittedAt: string
  approvedAt: string
  distributedAt: string
  supersededAt: string
  supersededByRevisionId: number
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface ReviewStep {
  id: number
  routeId: number
  submittalId: number
  revisionId: number
  stepOrder: number
  stepMode: 'serial' | 'parallel'
  roleName: string
  reviewerId: number
  reviewerName: string
  status:
    | 'pending'
    | 'active'
    | 'approved'
    | 'approved_with_conditions'
    | 'revise_required'
    | 'skipped'
  decision: string
  decisionNotes: string
  decidedAt: string
  dueDate: string
  createdAt: string
}

export interface ReviewRoute {
  id: number
  submittalId: number
  revisionId: number
  name: string
  mode: 'serial' | 'parallel' | 'hybrid'
  parallelThreshold: number
  status: string
  startedAt: string
  completedAt: string
  createdAt: string
  steps: ReviewStep[]
}

export interface DocumentFile {
  id: number
  submittalId: number
  revisionId: number
  revisionCode?: string
  fileCategory:
    | 'submittal_doc'
    | 'test_report'
    | 'drawing'
    | 'condition_evidence'
    | 'package_pdf'
  originalName: string
  mimeType: string
  sizeBytes: number
  pageCount: number
  sha256: string
  isSuperseded: boolean
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface Comment {
  id: number
  submittalId: number
  revisionId: number
  reviewStepId: number
  documentFileId: number
  documentName?: string
  pageNumber: number
  category: string
  content: string
  authorId: number
  authorName: string
  resolved: boolean
  resolutionNote: string
  createdAt: string
}

export interface Condition {
  id: number
  submittalId: number
  revisionId: number
  reviewStepId: number
  title: string
  description: string
  ownerId: number
  ownerName: string
  dueDate: string
  status: 'open' | 'closed'
  evidenceFileId: number
  fieldRecordRef: string
  closureNotes: string
  closedBy: number
  closedByName: string
  closedAt: string
  createdAt: string
}

export interface Recipient {
  userId: number
  name: string
  org: string
  role: string
}

export interface DistributionSet {
  id: number
  submittalId: number
  revisionId: number
  revisionCode: string
  watermarkText: string
  packageSha256: string
  recipientScope: string
  recipients: Recipient[]
  distributedBy: number
  distributedByName: string
  distributedAt: string
  expiresAt: string
  isActive: boolean
}

export interface Acknowledgement {
  id: number
  distributionSetId: number
  submittalId: number
  revisionId: number
  recipientId: number
  recipientName: string
  recipientOrg: string
  projectCode: string
  acknowledgedAt: string
  deviceInfo: string
  notes: string
}

export interface ReviewEvent {
  id: number
  submittalId: number
  revisionId: number
  eventType: string
  actorId: number
  actorName: string
  summary: string
  payloadJson: string
  createdAt: string
}

export interface ShareLink {
  token: string
  submittalId: number
  revisionId: number
  projectCode: string
  recipientLabel: string
  expiresAt: string
  revoked: boolean
  createdBy: number
  createdAt: string
}

export interface SubmittalDetail {
  submittal: Submittal
  revisions: SubmittalRevision[]
  routes: ReviewRoute[]
  files: DocumentFile[]
  comments: Comment[]
  conditions: Condition[]
  distributionSets: DistributionSet[]
  acknowledgements: Acknowledgement[]
  events: ReviewEvent[]
  shareLinks: ShareLink[]
}

export interface ListResult {
  items: Submittal[]
  total: number
  page: number
  pageSize: number
  projects: string[]
}

export interface MetricsSummary {
  totalSubmittals: number
  firstPassRate: number
  averageRounds: number
  overdueCount: number
  avgConditionClosureHours: number
  avgWorkdayClockDays: number
  openConditionsCount: number
  pendingAcknowledgements: number
  supersededRevisionsCount: number
  statusCounts: Record<string, number>
  disciplineCounts: Record<string, number>
  projectCounts: Record<string, number>
}

export interface DashboardData {
  metrics: MetricsSummary
  urgentSubmittals: Submittal[]
  openConditions: Condition[]
  recentEvents: ReviewEvent[]
  projects: string[]
}

export interface MeInfo {
  user: {
    userId: number
    nickname: string
    email: string
    avatar: string
    isAdmin: boolean
  }
  orgName: string
  defaultTimezone: string
  maxUploadMb: number
  version: string
}

export interface AISummary {
  readOnly: boolean
  notice: string
  submittalNo: string
  revisionCode: string
  status: string
  specGaps: string[]
  namingWarnings: string[]
  openConditions: number
  commentCount: number
}

export interface CSVPreviewRow {
  rowNumber: number
  sourceKey: string
  duplicate: boolean
  errors: string[]
  data: {
    submittalNo: string
    title: string
    projectName: string
    submittalType: string
    discipline: string
  }
}

export interface CSVPreviewResult {
  totalRows: number
  validRows: number
  duplicateRows: number
  errorRows: number
  rows: CSVPreviewRow[]
}
