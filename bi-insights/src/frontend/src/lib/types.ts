export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
}

export interface SyncRunRecord {
  id: string
  triggerType: string
  triggeredBy: number
  status: 'success' | 'partial' | 'failed' | 'skipped' | string
  projectsSynced: number
  tasksSynced: number
  errorMessage: string
  startedAt: string
  finishedAt: string
}

export interface MeResponse {
  user: AuthUser
  version: string
  thresholds: {
    overloadThreshold: number
    staleDays: number
    syncIntervalMinutes: number
  }
  counts: {
    accessibleProjects: number
    redProjects: number
    overdueTasks: number
    staleTasks: number
    overloadedMembers: number
  }
  lastSync: SyncRunRecord | null
}

export interface ProjectRecord {
  projectId: number
  name: string
  description: string
  ownerUserid: number
  personal: boolean
  archived: boolean
  dialogId: number
  memberIds: Array<number>
  taskNum: number
  taskComplete: number
  syncedAt: string
}

export type HealthStatus = 'green' | 'yellow' | 'red'

export interface ProjectHealthItem {
  projectId: number
  projectName: string
  ownerUserid: number
  memberCount: number
  totalTasks: number
  completedTasks: number
  inProgressTasks: number
  overdueTasks: number
  staleTasks: number
  recent7dActive: number
  completionRate: number
  overdueRate: number
  onTimeRate: number
  healthScore: number
  healthStatus: HealthStatus
  syncedAt: string
}

export interface TrendPoint {
  date: string
  createdCount: number
  completedCount: number
  remainingCount: number
  overdueCount: number
}

export interface PriorityBucket {
  level: number
  label: string
  color: string
  total: number
  inProgress: number
  completed: number
  overdue: number
}

export interface DeliveryTrendSummary {
  startDate: string
  endDate: string
  days: number
  totalCreated: number
  totalCompleted: number
  onTimeCompleted: number
  completedWithDue: number
  onTimeRate: number
  avgCycleDays: number
  points: Array<TrendPoint>
  priorityBreakdown: Array<PriorityBucket>
}

export interface PortfolioKpi {
  activeProjects: number
  inProgressTasks: number
  completedTasks: number
  totalTasks: number
  onTimeRate: number
  overdueTasks: number
  staleTasks: number
  redProjects: number
  yellowProjects: number
  greenProjects: number
  overloadedMembers: number
}

export interface OverviewResponse {
  kpi: PortfolioKpi
  projects: Array<ProjectHealthItem>
  availableProjects: Array<ProjectRecord>
  trend: DeliveryTrendSummary
  workloadCount: number
  riskCount: number
  overloadThreshold: number
  staleDays: number
  lastSync: SyncRunRecord | null
}

export interface MemberWorkloadItem {
  userid: number
  inProgressCount: number
  overdueCount: number
  highPriorityCount: number
  completedLast7dCount: number
  staleCount: number
  projectCount: number
  projectIds: Array<number>
  loadRatio: number
  isOverloaded: boolean
}

export interface MemberTaskDetail {
  taskId: number
  projectId: number
  projectName: string
  name: string
  columnName: string
  pLevel: number
  pName: string
  pColor: string
  endAt: string
  updatedAt: string
  isOverdue: boolean
  isStale: boolean
}

export interface WorkloadResponse {
  members: Array<MemberWorkloadItem>
  overloadThreshold: number
  totalMembers: number
  memberTasks?: Array<MemberTaskDetail>
}

export type RiskType = 'both' | 'overdue' | 'stale'

export interface RiskTaskItem {
  taskId: number
  projectId: number
  projectName: string
  name: string
  columnName: string
  flowItemName: string
  pLevel: number
  pName: string
  pColor: string
  ownerUserid: number
  assigneeIds: Array<number>
  endAt: string
  updatedAt: string
  isOverdue: boolean
  isStale: boolean
  riskType: RiskType
  overdueDays: number
  staleDays: number
}

export interface RisksResponse {
  items: Array<RiskTaskItem>
  total: number
  overdueTotal: number
  staleTotal: number
  staleDaysThreshold: number
}

export type DateRangePreset = '7d' | '14d' | '30d' | 'custom'

export interface SavedViewRecord {
  id: string
  ownerUserid: number
  isShared: boolean
  name: string
  description: string
  projectIds: Array<number>
  dateRangePreset: DateRangePreset
  startDate: string
  endDate: string
  groupBy: string
  riskFilter: string
  createdAt: string
  updatedAt: string
}

export interface WeeklyReportSchedule {
  id: string
  name: string
  enabled: boolean
  dayOfWeek: number
  sendTime: string
  targetDialogIds: Array<number>
  targetUserIds: Array<number>
  projectIds: Array<number>
  includeOverload: boolean
  includeRisks: boolean
  lastSentWeek: string
  lastSentAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface ExportDataResponse {
  kpi: PortfolioKpi
  projects: Array<ProjectHealthItem>
  workload: Array<MemberWorkloadItem>
  risks: Array<RiskTaskItem>
  trend: DeliveryTrendSummary
  generatedDate: string
}

export interface DooTaskDialogLite {
  id: number
  name: string
  type: string
  peopleCount: number
}

export interface GlobalFilterState {
  projectIds: Array<number>
  range: DateRangePreset
  startDate: string
  endDate: string
  groupBy: 'project' | 'member' | 'priority'
}
