export type TimesheetStatus = 'draft' | 'submitted' | 'approved' | 'rejected'

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
  personal?: number
}

export interface DooTaskTaskLite {
  id: number
  projectId: number
  name: string
  projectName?: string
  completeAt?: string | null
}

export interface RunningTimer {
  userid: number
  projectId: number
  projectName: string
  taskId: number
  taskName: string
  note: string
  billable: boolean
  startedAt: string
  updatedAt: string
}

export interface TimeEntry {
  id: string
  timesheetId: string
  userid: number
  projectId: number
  projectName: string
  taskId: number
  taskName: string
  workDate: string
  hours: number
  billable: boolean
  note: string
  createdAt: string
  updatedAt: string
}

export interface TimesheetRecord {
  id: string
  userid: number
  userName: string
  userAvatar: string
  weekStart: string
  status: TimesheetStatus
  submittedAt: string | null
  reviewedBy: number | null
  reviewerName: string | null
  reviewedAt: string | null
  rejectReason: string
  approverUserId: number | null
  departmentName: string
  createdAt: string
  updatedAt: string
}

export type CalendarOverrideKind = 'holiday' | 'workday'

export interface WorkCalendarOverride {
  date: string
  kind: CalendarOverrideKind
  name: string
  hours: number
  createdBy: number | null
  updatedAt: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  ownerUserId: number
}

export interface TimesheetRow {
  rowKey: string
  projectId: number
  projectName: string
  taskId: number
  taskName: string
  billable: boolean
  days: Record<string, { id?: string; hours: number; note: string; billable: boolean }>
  totalHours: number
}

export interface WeeklyTimesheetResponse {
  timesheet: TimesheetRecord
  weekStart: string
  weekEnd: string
  weekDays: Array<string>
  entries: Array<TimeEntry>
  rows: Array<TimesheetRow>
  dailyTotals: Record<string, number>
  totalHours: number
  billableHours: number
  weeklyCapacity: number
  baseWeeklyCapacity: number
  holidayCount: number
  makeupWorkdayCount: number
  calendarOverrides: Array<WorkCalendarOverride>
  locked: boolean
}

export interface ApprovalItem {
  timesheet: TimesheetRecord
  totalHours: number
  billableHours: number
  weeklyCapacity: number
  dailyTotals: Record<string, number>
  projectBreakdown: Array<{
    projectId: number
    projectName: string
    hours: number
    billableHours: number
  }>
  entries: Array<TimeEntry>
}

export type WorkloadStatus = 'low' | 'normal' | 'saturated' | 'overloaded'

export interface MemberWorkload {
  userid: number
  userName: string
  userAvatar: string
  weekStart: string
  status: TimesheetStatus
  totalHours: number
  billableHours: number
  capacity: number
  utilizationPct: number
  workloadStatus: WorkloadStatus
  projects: Array<{
    projectId: number
    projectName: string
    hours: number
  }>
}

export interface WorkloadReportResponse {
  weekStart: string
  weekEnd: string
  capacity: number
  baseCapacity: number
  holidayCount: number
  makeupWorkdayCount: number
  scope: 'team' | 'self'
  members: Array<MemberWorkload>
  summary: {
    memberCount: number
    totalHours: number
    avgUtilizationPct: number
    overloadedCount: number
    saturatedCount: number
    lowCount: number
  }
}

export type BudgetStatus = 'none' | 'normal' | 'warning' | 'exceeded'

export interface ProjectBudget {
  projectId: string
  projectName: string
  budgetHours: number
  budgetPersonDays: number
  costRate: number
  billableRate: number
  alertThresholdPct: number
  ownerUserId: number | null
  alertWarnSentAt: string | null
  alertExceedSentAt: string | null
  updatedBy: number | null
  updatedAt: string
}

export interface ProjectBudgetOverview extends ProjectBudget {
  allTimeHours: number
  burnPct: number
  remainingHours: number
  budgetStatus: BudgetStatus
  estimatedCost: number
  estimatedRevenue: number
}

export type SuggestedTaskReason =
  | 'updated_this_week'
  | 'in_progress'
  | 'due_this_week'
  | 'assigned_to_me'

export interface SuggestedTask {
  taskId: number
  taskTitle: string
  projectId: number
  projectName: string
  completeAt: string | null
  updatedAt: string | null
  startAt: string | null
  endAt: string | null
  assignedToMe: boolean
  alreadyInWeek: boolean
  reasonTags: Array<SuggestedTaskReason>
}

export interface ProjectReportItem {
  projectId: number
  projectName: string
  totalHours: number
  manDays: number
  billableHours: number
  nonBillableHours: number
  billablePct: number
  memberCount: number
  budgetHours: number | null
  budgetPersonDays: number | null
  allTimeHours: number
  burnPct: number | null
  remainingHours: number | null
  budgetStatus: BudgetStatus
  costRate: number
  billableRate: number
  estimatedCost: number
  estimatedRevenue: number
  alertThresholdPct: number | null
  ownerUserId: number | null
  members: Array<{
    userid: number
    userName: string
    userAvatar: string
    hours: number
    billableHours: number
  }>
}

export interface ProjectsReportResponse {
  startDate: string
  endDate: string
  scope: 'team' | 'self'
  totalHours: number
  totalManDays: number
  billableHours: number
  billablePct: number
  budgetSummary: {
    budgetedProjectCount: number
    alertProjectCount: number
    totalEstimatedCost: number
    totalEstimatedRevenue: number
    hasRates: boolean
  }
  projects: Array<ProjectReportItem>
}

export interface ExportDetailRow {
  workDate: string
  userid: number
  userName: string
  departmentName: string
  projectId: number
  projectName: string
  taskId: number
  taskName: string
  hours: number
  billable: boolean
  costRate: number
  billableRate: number
  estimatedCost: number
  estimatedRevenue: number
  note: string
  status: TimesheetStatus
}

export interface ExportDataResponse {
  fromDate: string
  toDate: string
  detailRows: Array<ExportDetailRow>
  projectReport: ProjectsReportResponse
}

export interface ReminderConfig {
  enabled: boolean
  dayOfWeek: number
  time: string
  minHours: number
  lastSentWeek: string | null
  lastSentAt: string | null
}
