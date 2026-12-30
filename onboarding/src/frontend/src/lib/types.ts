export type ProcessType = 'onboarding' | 'offboarding'
export type ProcessStatus =
  | 'in_progress'
  | 'probation_review'
  | 'completed'
  | 'cancelled'
export type OwnerRole = 'hr' | 'it' | 'manager' | 'mentor' | 'employee'
export type OnboardingStage =
  | 'pre_3d'
  | 'day_1'
  | 'week_1'
  | 'day_30'
  | 'day_60'
  | 'day_90'
export type OffboardingStage =
  | 'work_handover'
  | 'asset_recovery'
  | 'account_revoke'
  | 'payroll_settlement'
export type ProcessStage = OnboardingStage | OffboardingStage
export type ProbationDecision =
  | 'pending'
  | 'regular'
  | 'early'
  | 'extended'
  | 'terminated'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface GroupLite {
  dialogId: number
  name: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
}

export interface MeResponse {
  user: AuthUser
  version: string
  badgeCount: number
  defaultItUsers: Array<UserLite>
  hasMyOnboarding: boolean
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  level: number
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc: string
}

export interface TemplateItem {
  id: string
  templateId?: string
  stage: ProcessStage
  title: string
  description: string
  ownerRole: OwnerRole
  mandatory: boolean
  dueOffsetDays: number
  resourceUrl: string
  resourceLabel: string
  sortOrder: number
}

export interface ProcessTemplate {
  id: string
  name: string
  processType: ProcessType
  departmentName: string
  description: string
  isDefault: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
  items: Array<TemplateItem>
  itemCount: number
}

export interface ProcessItem {
  id: string
  processId: string
  stage: ProcessStage
  title: string
  description: string
  ownerRole: OwnerRole
  assigneeId: number
  assigneeName: string
  assigneeAvatar: string
  mandatory: boolean
  dueDate: string
  resourceUrl: string
  resourceLabel: string
  status: 'pending' | 'completed'
  completedBy: number
  completedByName: string
  completedAt: string
  signoffNote: string
  dootaskTaskId: number
  dootaskProjectId: number
  sortOrder: number
  isOverdue: boolean
}

export interface ProbationReview {
  id: string
  processId: string
  selfSummary: string
  selfAchievements: string
  selfSubmittedAt: string
  mentorComment: string
  mentorSubmittedBy: number
  mentorSubmittedByName: string
  mentorSubmittedAt: string
  managerScorePerformance: number
  managerScoreCollaboration: number
  managerScoreCulture: number
  managerAvgScore: number
  managerComment: string
  decision: ProbationDecision
  extendedToDate: string
  approvedBy: number
  approvedByName: string
  approvedAt: string
  updatedAt: string
}

export interface ProcessAttachment {
  id: string
  processId: string
  itemId: string
  filename: string
  mime: string
  size: number
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface TimelineEvent {
  id: string
  processId: string
  eventType: string
  actorId: number
  actorName: string
  summary: string
  detail: string
  createdAt: string
}

export interface ProcessMetrics {
  totalItems: number
  completedItems: number
  mandatoryTotal: number
  mandatoryCompleted: number
  overdueItems: number
  progressPct: number
  daysUntilProbation: number | null
  probationDueSoon: boolean
}

export interface EmployeeProcess {
  id: string
  processType: ProcessType
  status: ProcessStatus
  employeeUserId: number
  employeeName: string
  employeeAvatar: string
  jobTitle: string
  departmentName: string
  templateId: string
  templateName: string
  startDate: string
  probationEndDate: string
  managerId: number
  managerName: string
  managerAvatar: string
  mentorId: number
  mentorName: string
  mentorAvatar: string
  hrId: number
  hrName: string
  hrAvatar: string
  itId: number
  itName: string
  itAvatar: string
  notifyGroupId: number
  notifyGroupName: string
  leaveReason: string
  dootaskPendingTasks: number
  dootaskProjectId: number
  notes: string
  completedAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
  metrics: ProcessMetrics
  probationDecision: ProbationDecision
}

export interface ProcessDetail {
  process: EmployeeProcess
  items: Array<ProcessItem>
  probation: ProbationReview | null
  attachments: Array<ProcessAttachment>
  timeline: Array<TimelineEvent>
}

export interface DepartmentCompletionStat {
  departmentName: string
  processCount: number
  totalItems: number
  completedItems: number
  onTimeItems: number
  overdueItems: number
  onTimeRatePct: number
}

export interface DashboardSummary {
  activeOnboarding: number
  probationDueSoon: number
  activeOffboarding: number
  overdueItems: number
  completedTotal: number
  myPendingItems: number
  departmentStats: Array<DepartmentCompletionStat>
}

export const ONBOARDING_STAGES: Array<OnboardingStage> = [
  'pre_3d',
  'day_1',
  'week_1',
  'day_30',
  'day_60',
  'day_90',
]

export const OFFBOARDING_STAGES: Array<OffboardingStage> = [
  'work_handover',
  'asset_recovery',
  'account_revoke',
  'payroll_settlement',
]

export const OWNER_ROLES: Array<OwnerRole> = [
  'hr',
  'it',
  'manager',
  'mentor',
  'employee',
]

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function addDaysLocal(baseDate: string, offsetDays: number): string {
  const m = baseDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return baseDate
  const d = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offsetDays),
  )
  const y = d.getUTCFullYear()
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  const da = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${mo}-${da}`
}

export function todayLocalDate(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
