export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isQuality: boolean
  isEngineer: boolean
  isOperator: boolean
  roles: string[]
}

export interface Instrument {
  id: string
  scope: string
  code: string
  name: string
  instrumentType: string
  model: string
  serialNo: string
  manufacturer: string
  department: string
  location: string
  ownerUserid: number
  ownerName: string
  criticality: 'critical' | 'major' | 'general'
  status:
    | 'active'
    | 'due_soon'
    | 'sent_out'
    | 'awaiting_review'
    | 'calibrated'
    | 'failed'
    | 'quarantined'
    | 'retired'
  statusReason: string
  paused: boolean
  pauseReason: '' | 'lent_out' | 'inactive' | 'lost' | 'sealed'
  calibrationMode: 'internal' | 'external'
  cycleDays: number
  cycleUsageLimit: number
  usageCountSinceCal: number
  lastCalibratedAt: string
  lastPassedAt: string
  nextDueDate: string
  tempReleaseUntil: string
  tempReleaseScope: string
  tempReleaseApprovedBy: string
  tempReleaseReason: string
  version: number
  sourceKey: string
  rangeDisplay: string
  unit: string
  resolution: string
  accuracyClass: string
  toleranceDisplay: string
  latestCertNo: string
  daysUntilDue: number
  createdAt: string
  updatedAt: string
}

export interface InstrumentSpec {
  id: string
  instrumentId: string
  parameterName: string
  rangeMin: string
  rangeMax: string
  rangeDisplay: string
  unit: string
  resolution: string
  accuracyClass: string
  tolerancePlus: string
  toleranceMinus: string
  roundingMode: 'half_up' | 'half_even'
  conversionUnit: string
  conversionFactor: string
}

export interface CalibrationPlan {
  id: string
  instrumentId: string
  triggerType: 'time' | 'usage' | 'event'
  intervalDays: number
  usageThreshold: number
  remind30d: boolean
  remind7d: boolean
  remind1d: boolean
  status: 'active' | 'paused' | 'completed'
  pauseReason: string
  nextDueDate: string
  lastRemindedStage: string
}

export interface CalibrationPoint {
  id: string
  jobId: string
  pointOrder: number
  label: string
  unit: string
  standardValue: string
  measuredValue: string
  errorValue: string
  toleranceLimit: string
  conversionUnit: string
  conversionFactor: string
  convertedError: string
  roundingMode: string
  inTolerance: boolean
  uncertainty: string
}

export interface CalibrationJob {
  id: string
  jobNo: string
  instrumentId: string
  instrumentCode: string
  instrumentName: string
  planId: string
  mode: 'internal' | 'external'
  status:
    | 'planned'
    | 'sent_out'
    | 'results_entered'
    | 'awaiting_review'
    | 'approved_pass'
    | 'approved_fail'
    | 'cancelled'
  labName: string
  labContact: string
  sentAt: string
  expectedReturnDate: string
  receivedAt: string
  costCents: number
  costNote: string
  conclusion: string
  uncertaintyDisplay: string
  calibrationDate: string
  validUntil: string
  certificateNo: string
  certificateId: string
  hasCertificateFile: boolean
  reviewedBy: number
  reviewedByName: string
  reviewedAt: string
  reviewComment: string
  version: number
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  points: CalibrationPoint[]
}

export interface Certificate {
  id: string
  certNo: string
  instrumentId: string
  jobId: string
  instrumentVersion: number
  labName: string
  calibrationDate: string
  validUntil: string
  conclusion: string
  uncertaintyDisplay: string
  fileName: string
  fileMime: string
  fileSize: number
  hasFile: boolean
  uploadedBy: string
  createdAt: string
}

export interface UsageLog {
  id: string
  instrumentId: string
  operatorUserid: number
  operatorName: string
  workOrderNo: string
  productCode: string
  lotNo: string
  location: string
  checkedAt: string
  checkResult: 'allowed' | 'allowed_temp_release' | 'blocked'
  blockReason: string
  instrumentStatusSnapshot: string
  tempReleaseUsed: boolean
  notes: string
}

export interface ImpactConclusion {
  id: string
  author: string
  conclusion: string
  recheckResult: string
  createdAt: string
}

export interface ImpactAssessment {
  id: string
  assessmentNo: string
  instrumentId: string
  instrumentCode: string
  instrumentName: string
  jobId: string
  windowStart: string
  windowEnd: string
  affectedUsageCount: number
  affectedUsageIds: string[]
  affectedWorkOrders: string[]
  severity: 'high' | 'medium' | 'low'
  status: 'open' | 'in_review' | 'approved' | 'closed'
  recheckTaskSummary: string
  initialFinding: string
  conclusions: ImpactConclusion[]
  approvedBy: number
  approvedByName: string
  approvedAt: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface StatusChange {
  id: string
  instrumentId: string
  fromStatus: string
  toStatus: string
  actionType: string
  reason: string
  operatorUserid: number
  operatorName: string
  relatedJobId: string
  relatedAssessmentId: string
  createdAt: string
}

export interface Reminder {
  id: string
  instrumentId: string
  instrumentCode: string
  instrumentName: string
  ownerName: string
  department: string
  stage: '30d' | '7d' | '1d' | 'overdue'
  dueDate: string
  daysRemaining: number
  message: string
  acknowledged: boolean
  createdAt: string
}

export interface InstrumentDetail {
  instrument: Instrument
  specs: InstrumentSpec[]
  plans: CalibrationPlan[]
  jobs: CalibrationJob[]
  certificates: Certificate[]
  usageLogs: UsageLog[]
  impactAssessments: ImpactAssessment[]
  statusChanges: StatusChange[]
}

export interface DashboardData {
  asOfDate: string
  kpi: {
    totalInstruments: number
    validCount: number
    dueSoonCount: number
    overdueCount: number
    sentOutCount: number
    awaitingReviewCount: number
    quarantinedCount: number
    retiredCount: number
    pausedCount: number
    openImpactAssessments: number
    totalJobs: number
  }
  reminders: Reminder[]
  openAssessments: ImpactAssessment[]
}

export interface OverdueReport {
  asOfDate: string
  year: string
  timezone: string
  scopeNote: string
  totalActiveInstruments: number
  overdueCount: number
  dueSoonCount: number
  reviewedJobsCount: number
  failedJobsCount: number
  ootRatePercent: number
  overdueItems: Array<{
    id: string
    code: string
    name: string
    instrumentType: string
    department: string
    location: string
    ownerName: string
    status: string
    nextDueDate: string
    overdueDays: number
  }>
  dueSoonItems: Array<{
    id: string
    code: string
    name: string
    department: string
    ownerName: string
    nextDueDate: string
    daysRemaining: number
  }>
  byDepartment: Array<{
    department: string
    activeCount: number
    overdueCount: number
    quarantinedCount: number
    reviewedJobs: number
    failedJobs: number
    ootRatePercent: number
  }>
  byType: Array<{
    instrumentType: string
    activeCount: number
    overdueCount: number
    quarantinedCount: number
    reviewedJobs: number
    failedJobs: number
    ootRatePercent: number
  }>
  csvDownloadUrl?: string
}

export interface LabelScanInfo {
  code: string
  name: string
  instrumentType: string
  status: string
  usable: boolean
  nextDueDate: string
  lastCalibratedAt: string
  location: string
  rangeDisplay: string
  tempReleaseUntil: string
  restrictions: string[]
  checkedAsOf: string
}

export interface LabelPrintPayload {
  instrumentId: string
  qrUrl: string
  template: {
    id: string
    name: string
    widthMm: number
    heightMm: number
  }
  label: LabelScanInfo
}

export interface OutboxEvent {
  id: string
  eventType: string
  aggregateType: string
  aggregateId: string
  payloadJson: string
  status: string
  retryCount: number
  lastError: string
  createdAt: string
}

export interface AuditLog {
  id: string
  actorUserid: number
  actorName: string
  action: string
  targetType: string
  targetId: string
  detailJson: string
  createdAt: string
}

export interface CsvImportPreview {
  totalRows: number
  validCount: number
  errorCount: number
  validRows: Array<{
    rowNo: number
    code: string
    name: string
    instrumentType: string
    rangeDisplay: string
    department: string
    ownerName: string
    nextDueDate: string
  }>
  errors: Array<{
    rowNo: number
    code: string
    name: string
    sourceKey: string
    error: string
  }>
  errorCsvUrl?: string
}
