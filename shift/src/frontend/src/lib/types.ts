export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isManager: boolean
  isSupervisor: boolean
  isAuditor: boolean
  canManage: boolean
  canApproveSwap: boolean
  canConfirmAttendance: boolean
  canAudit: boolean
  storeIds: string[]
  employeeId: string
  employmentStatus: string
}

export interface MeResponse {
  user: AuthUser
  version: string
  pendingBadgeCount: number
}

export interface StoreRecord {
  id: string
  code: string
  name: string
  siteType: string
  timezone: string
  openTime: string
  closeTime: string
  minRestHours: number
  maxConsecutiveHours: number
  maxWeeklyHours: number
  status: string
  createdAt: string
}

export interface EmployeeRecord {
  id: string
  userid: number
  empCode: string
  name: string
  storeId: string
  primaryPosition: string
  department: string
  phoneMasked: string
  employmentStatus: 'active' | 'resigned' | string
  hiredAt: string
  resignedAt: string
  maxWeeklyHours: number
  createdAt: string
}

export interface QualificationRecord {
  id: string
  employeeId: string
  employeeName: string
  storeId: string
  position: string
  certCode: string
  issuedAt: string
  expiresAt: string
  status: 'active' | 'expired' | 'revoked' | string
  notes: string
}

export interface AvailabilityRecord {
  id: string
  employeeId: string
  employeeName: string
  storeId: string
  dayOfWeek: number
  specificDate: string
  startTime: string
  endTime: string
  kind: 'unavailable' | 'preferred' | 'leave_ref' | string
  sourceRef: string
  reason: string
  createdAt: string
}

export interface ShiftTemplateRecord {
  id: string
  storeId: string
  code: string
  name: string
  position: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  breakMinutes: number
  color: string
  isActive: boolean
  createdAt: string
}

export interface CoverageRuleRecord {
  id: string
  storeId: string
  position: string
  shiftTemplateId: string
  shiftTemplateName: string
  dayMask: string
  requiredCount: number
  minRestHours: number
  maxConsecutiveHours: number
  updatedAt: string
}

export interface RosterRecord {
  id: string
  storeId: string
  storeName: string
  weekStart: string
  timezone: string
  version: number
  parentRosterId: string
  status: 'draft' | 'review' | 'published' | 'active' | 'closed' | string
  gapConfirmed: boolean
  gapConfirmReason: string
  publishedBy: number
  publishedAt: string
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface ShiftAssignmentRecord {
  id: string
  rosterId: string
  storeId: string
  employeeId: string
  employeeName: string
  employeeCode: string
  position: string
  shiftTemplateId: string
  templateName: string
  workDate: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  startTsMs: number
  endTsMs: number
  breakMinutes: number
  sameDayHours: number
  nextDayHours: number
  totalHours: number
  isTempCover: boolean
  isOvertime: boolean
  status: string
  notes: string
  createdAt: string
  updatedAt: string
}

export interface CoverageSlotSummary {
  workDate: string
  dayOfWeek: number
  position: string
  shiftTemplateId: string
  shiftTemplateName: string
  required: number
  assigned: number
  approvedTemp: number
  effective: number
  gap: number
}

export interface PublishIssue {
  kind: string
  severity: 'warning' | 'error' | string
  workDate: string
  employeeId: string
  employeeName: string
  position: string
  message: string
}

export interface PublishCheckResult {
  canPublish: boolean
  requiresGapConfirm: boolean
  gapCount: number
  hardBlockerCount: number
  overtimeCount: number
  restWarningCount: number
  expiredQualCount: number
  coverage: CoverageSlotSummary[]
  issues: PublishIssue[]
}

export interface RosterDetailResponse {
  roster: RosterRecord
  assignments: ShiftAssignmentRecord[]
  publishCheck: PublishCheckResult
  versions: RosterRecord[]
}

export interface GenerateSuggestion {
  workDate: string
  position: string
  shiftTemplateId: string
  templateName: string
  startTime: string
  endTime: string
  employeeId: string
  employeeName: string
  employeeCode: string
  reason: string
}

export interface GeneratePreviewResponse {
  rosterId: string
  suggestions: GenerateSuggestion[]
  remainingGaps: CoverageSlotSummary[]
  dryRun: boolean
}

export interface SwapRequestRecord {
  id: string
  rosterId: string
  storeId: string
  requesterEmployeeId: string
  requesterName: string
  requesterAssignmentId: string
  requesterShiftLabel: string
  targetEmployeeId: string
  targetName: string
  targetAssignmentId: string
  targetShiftLabel: string
  kind: 'swap' | 'cover' | 'temp_overtime' | string
  reason: string
  status: 'requested' | 'accepted' | 'approved' | 'applied' | 'rejected' | string
  acceptedBy: number
  acceptedAt: string
  approvedBy: number
  approvedAt: string
  rejectedBy: number
  rejectedReason: string
  appliedAt: string
  createdAt: string
  updatedAt: string
}

export interface AttendanceRecord {
  id: string
  assignmentId: string
  rosterId: string
  storeId: string
  employeeId: string
  employeeName: string
  employeeCode: string
  workDate: string
  position: string
  scheduledRange: string
  status: 'present' | 'late' | 'early_leave' | 'absent' | 'replaced' | string
  checkInAt: string
  checkOutAt: string
  actualMinutes: number
  actualHours: number
  replacementEmployeeId: string
  replacementName: string
  notes: string
  evidenceUploadId: string
  confirmedBy: number
  confirmedAt: string
  createdAt: string
}

export interface ReportSummary {
  storeId: string
  timezone: string
  rosterId: string
  weekStart: string
  coverageRatePct: number
  coverageDenominator: number
  coverageNumerator: number
  gapCount: number
  absenceRatePct: number
  attendanceDenominator: number
  lateOrEarlyCount: number
  tempAdjustRatePct: number
  overtimeAlertCount: number
  overnightShiftCount: number
  totalAssignments: number
  dailyHours: Array<{ date: string; hours: number }>
  employeeHours: Array<{
    employeeId: string
    empCode: string
    employeeName: string
    primaryPosition: string
    shiftCount: number
    scheduledHours: number
    overtimeWarning: boolean
  }>
  coverageSlots: CoverageSlotSummary[]
  scopeNote: string
}

export interface DashboardResponse {
  storeCount: number
  activeEmployeeCount: number
  rosterCount: number
  pendingSwapCount: number
  awaitingSupervisorApproveCount: number
  expiredQualificationCount: number
  outboxFailedCount: number
  reports: ReportSummary
  recentRosters: RosterRecord[]
}

export interface OutboxRecord {
  id: string
  dedupeKey: string
  storeId: string
  targetUserid: number
  title: string
  body: string
  linkQuery: string
  status: 'pending' | 'sent' | 'failed' | string
  attempts: number
  lastError: string
  createdAt: string
  sentAt: string
}

export interface RosterEventRecord {
  id: string
  storeId: string
  entityType: string
  entityId: string
  action: string
  actorUserid: number
  actorName: string
  summary: string
  payloadJson: string
  createdAt: string
}

export interface RoleBindingRecord {
  id: string
  userid: number
  role: string
  storeId: string
  createdAt: string
}

export interface SavedViewRecord {
  id: string
  ownerUserid: number
  name: string
  entityType: string
  filterJson: string
  createdAt: string
}

export interface CsvPreviewRow {
  line: number
  empCode: string
  name: string
  storeId: string
  primaryPosition: string
  certCode: string
  expiresAt: string
  unavailableDay: number
  valid: boolean
  error: string
}

export interface UploadRecord {
  id: string
  storeId: string
  entityType: string
  entityId: string
  filename: string
  ext: string
  mime: string
  sizeBytes: number
  sha256: string
  uploadedBy: number
  createdAt: string
}
