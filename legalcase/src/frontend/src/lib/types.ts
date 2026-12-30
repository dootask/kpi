export interface UserProfile {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isLegalHead: boolean
  isCompliance: boolean
  isAuditor: boolean
  canExportPrivileged: boolean
  canShareExternal: boolean
  roles: string[]
}

export interface MeResponse {
  user: UserProfile
  pendingBadgeCount: number
  version: string
}

export interface CaseItem {
  id: string
  caseNo: string
  externalDocketNo: string
  title: string
  summary: string
  caseType: string
  jurisdiction: string
  forum: string
  disputeAmountCents: number
  currency: string
  stage: string
  status: string
  priority: string
  privilegeLevel: string
  strategyNotes: string
  strategyRedacted: boolean
  ownerUserid: number
  ownerName: string
  urgentDeadline: string
  hearingDate: string
  retentionUntil: string
  feeReference: string
  closingSummary: string
  closingPackage: Record<string, unknown> | null
  externalSourceSystem: string
  externalSourceId: string
  externalSourceVersion: string
  createdBy: number
  createdAt: string
  updatedAt: string
  version: number
}

export interface PartyItem {
  id: string
  caseId: string
  role: string
  name: string
  entityType: string
  identifier: string
  contactInfo: string
  isAdverse: boolean
  notes: string
  createdAt: string
}

export interface ConflictCheckItem {
  id: string
  caseId: string
  status: string
  matchedCaseId: string
  matchedCaseNo: string
  matchedPartyName: string
  matchReason: string
  riskLevel: string
  checkedBy: number
  checkedByName: string
  reviewerUserid: number
  reviewerName: string
  resolutionNotes: string
  resolvedAt: string
  createdAt: string
}

export interface CaseMemberItem {
  id: string
  caseId: string
  userid: number
  userName: string
  role: string
  canViewPrivileged: boolean
  canExport: boolean
  canShare: boolean
  isActive: boolean
  revokedAt: string
  assignedBy: number
  createdAt: string
}

export interface DeadlineItem {
  id: string
  caseId: string
  caseNo: string
  caseTitle: string
  deadlineKey: string
  title: string
  category: string
  calendarCode: string
  baseDate: string
  statutoryDays: number
  dueDate: string
  graceDays: number
  effectiveDueDate: string
  status: string
  pauseReason: string
  pausedAt: string
  versionNo: number
  previousDueDate: string
  changeReason: string
  reminderSentCount: number
  escalatedAt: string
  acknowledgedBy: number
  acknowledgedAt: string
  assignedUserid: number
  assignedName: string
  createdBy: number
  createdAt: string
  updatedAt: string
  version: number
}

export interface EvidenceItem {
  id: string
  caseId: string
  evidenceNo: string
  title: string
  category: string
  source: string
  collectedAt: string
  custodian: string
  preservationStatus: string
  sha256Hash: string
  duplicateOfId: string
  duplicateOfNo: string
  duplicateHashWarning: boolean
  privilegeLevel: string
  fileKey: string
  fileName: string
  fileSize: number
  fileMime: string
  notes: string
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface DocumentRevisionItem {
  id: string
  documentId: string
  caseId: string
  revisionNo: number
  changeSummary: string
  contentText: string
  fileKey: string
  fileName: string
  fileSize: number
  fileMime: string
  sha256Hash: string
  status: string
  isCorrectionOfRev: number
  privilegeLevel: string
  reviewerUserid: number
  reviewerName: string
  reviewComment: string
  reviewedAt: string
  issuedAt: string
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface DocumentItem {
  id: string
  caseId: string
  docNo: string
  title: string
  docType: string
  status: string
  privilegeLevel: string
  currentRevisionNo: number
  isExternalVisible: boolean
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  version: number
  revisions: DocumentRevisionItem[]
}

export interface ExternalGrantItem {
  id: string
  caseId: string
  token: string
  counselName: string
  firmName: string
  counselEmail: string
  scope: string
  allowedDocIds: string[]
  status: string
  expiresAt: string
  revokedAt: string
  revokedBy: number
  accessCount: number
  lastAccessedAt: string
  createdBy: number
  createdAt: string
}

export interface ExternalSubmissionItem {
  id: string
  grantId: string
  caseId: string
  submitterName: string
  submissionType: string
  title: string
  content: string
  fileKey: string
  fileName: string
  fileSize: number
  sha256Hash: string
  createdAt: string
}

export interface CaseEventItem {
  id: string
  caseId: string
  eventType: string
  actorUserid: number
  actorName: string
  actorRole: string
  summary: string
  payloadJson: string
  isPreservationEvent: boolean
  createdAt: string
}

export interface ClosingChecklist {
  canClose: boolean
  items: Array<{
    key: string
    label: string
    passed: boolean
    detail: string
  }>
}

export interface CaseDetailResponse {
  case: CaseItem
  canViewPrivileged: boolean
  parties: PartyItem[]
  conflictChecks: ConflictCheckItem[]
  members: CaseMemberItem[]
  deadlines: DeadlineItem[]
  evidence: EvidenceItem[]
  documents: DocumentItem[]
  externalGrants: ExternalGrantItem[]
  externalSubmissions: ExternalSubmissionItem[]
  events: CaseEventItem[]
  closingChecklist: ClosingChecklist
}

export interface DashboardData {
  totalCases: number
  activeCases: number
  conflictHoldCases: number
  pendingCloseCases: number
  closedCases: number
  stayedCases: number
  totalExposureCnyCents: number
  pendingDeadlines: number
  overdueDeadlines: number
  activeExternalGrants: number
  evidenceTotal: number
  outboxFailed: number
  byJurisdiction: Array<{ jurisdiction: string; count: number }>
  byStage: Array<{ stage: string; count: number }>
  upcomingDeadlines: DeadlineItem[]
  recentEvents: CaseEventItem[]
  timezone: string
  asOf: string
}

export interface SavedViewItem {
  id: string
  userid: number
  name: string
  filters: Record<string, string>
  isShared: boolean
  createdAt: string
}

export interface OutboxItem {
  id: string
  dedupKey: string
  caseId: string
  targetUserid: number
  channel: string
  title: string
  body: string
  status: string
  attempts: number
  lastError: string
  createdAt: string
  sentAt: string
}

export interface HolidayItem {
  calendarCode: string
  holidayDate: string
  name: string
}

export interface RoleBindingItem {
  id: string
  userid: number
  userName: string
  role: string
  canExportPrivileged: boolean
  canShareExternal: boolean
  isActive: boolean
  createdAt: string
}

export interface ExternalPortalData {
  grant: ExternalGrantItem
  case: {
    id: string
    caseNo: string
    externalDocketNo: string
    title: string
    summary: string
    jurisdiction: string
    forum: string
    stage: string
    status: string
    hearingDate: string
    ownerName: string
  }
  parties: PartyItem[]
  deadlines: DeadlineItem[]
  documents: DocumentItem[]
  submissions: ExternalSubmissionItem[]
}
