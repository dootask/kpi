export type ZoomScale = 'day' | 'week' | 'month' | 'quarter'
export type ViewTab = 'gantt' | 'members'
export type DepType = 'FS' | 'SS' | 'FF'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
}

export interface ProjectItem {
  projectId: number
  name: string
  description: string
  ownerUserid?: number
  memberIds?: Array<number>
  personal: boolean
  archived: boolean
  taskNum: number
  taskComplete: number
  updatedAtMs: number
  syncedAtMs: number
}

export interface ColumnItem {
  columnId: number
  projectId: number
  name: string
  color: string
  sort: number
}

export interface BaselineDiff {
  taskId: number
  baselineStartAtMs: number
  baselineEndAtMs: number
  baselineStartDate: string
  baselineEndDate: string
  startDeltaDays: number
  endDeltaDays: number
}

export interface TaskItem {
  taskId: number
  projectId: number
  parentId: number
  columnId: number
  columnName: string
  name: string
  pLevel: number
  pName: string
  pColor: string
  flowItemName: string
  ownerUserid: number
  assigneeIds: Array<number>
  startAtMs: number
  endAtMs: number
  startDate: string
  endDate: string
  completeAtMs: number
  completed: boolean
  scheduled: boolean
  overdue: boolean
  durationDays: number
  sort: number
  isCritical: boolean
  slackDays: number | null
  baseline: BaselineDiff | null
}

export interface DependencyItem {
  id: string
  projectId: number
  predecessorTaskId: number
  successorTaskId: number
  depType: DepType
  lagDays: number
  isCritical: boolean
  createdBy: number
  createdAtMs: number
}

export interface MilestoneItem {
  id: string
  projectId: number
  title: string
  targetDateMs: number
  targetDate: string
  status: 'upcoming' | 'achieved' | 'delayed'
  color: string
  note: string
  createdBy: number
  createdAtMs: number
  updatedAtMs: number
}

export interface BaselineRecord {
  id: string
  name: string
  note: string
  projectIds: Array<number>
  taskCount: number
  createdBy: number
  createdByName: string
  createdAtMs: number
  createdDate: string
}

export interface BaselineSummary {
  baselineId: string
  baselineName: string
  comparedCount: number
  delayedCount: number
  aheadCount: number
  onTrackCount: number
  maxDelayDays: number
}

export interface MemberTaskPlacement {
  taskId: number
  projectId: number
  laneIndex: number
  startAtMs: number
  endAtMs: number
  hasConflict: boolean
}

export interface ConflictSegment {
  startAtMs: number
  endAtMs: number
  startDate: string
  endDate: string
  parallelCount: number
  taskIds: Array<number>
}

export interface MemberSwimlane {
  userid: number
  laneCount: number
  totalTasks: number
  activeTasks: number
  overdueTasks: number
  maxParallel: number
  conflictDays: number
  hasConflict: boolean
  scheduledDays: number
  saturationPct: number
  placements: Array<MemberTaskPlacement>
  conflicts: Array<ConflictSegment>
}

export interface CriticalPathData {
  criticalTaskIds: Array<number>
  criticalDependencyIds: Array<string>
  projectSpanDays: number
}

export interface GanttSummary {
  projectCount: number
  totalTasks: number
  scheduledTasks: number
  unscheduledTasks: number
  completedTasks: number
  overdueTasks: number
  conflictMembers: number
  milestoneCount: number
  dependencyCount: number
}

export interface GanttDataPayload {
  nowMs: number
  projects: Array<ProjectItem>
  columns: Array<ColumnItem>
  tasks: Array<TaskItem>
  unscheduledTasks: Array<TaskItem>
  memberSchedules: Array<MemberSwimlane>
  dependencies: Array<DependencyItem>
  criticalPath: CriticalPathData
  milestones: Array<MilestoneItem>
  baselines: Array<BaselineRecord>
  baselineSummary: BaselineSummary | null
  summary: GanttSummary
  upstreamError?: string
}

export interface BootstrapPayload {
  user: AuthUser
  defaultScale: ZoomScale
  viewMode: ViewTab
  selectedProjectIds: Array<number>
  projects: Array<ProjectItem>
  nowMs: number
  upstreamError?: string
}

export interface PendingScheduleEdit {
  taskId: number
  projectId: number
  taskName: string
  oldStartAtMs: number
  oldEndAtMs: number
  newStartAtMs: number
  newEndAtMs: number
  wasUnscheduled: boolean
}

export interface CascadeShiftItem {
  taskId: number
  projectId: number
  taskName: string
  oldStartAtMs: number
  oldEndAtMs: number
  newStartAtMs: number
  newEndAtMs: number
  oldStartDate: string
  oldEndDate: string
  newStartDate: string
  newEndDate: string
  deltaDays: number
}

export interface ShareLinkItem {
  id: string
  token: string
  title: string
  projectIds: Array<number>
  baselineId: string
  allowMemberView: boolean
  hasPassword: boolean
  expiresAtMs: number
  expiresDate: string
  expired: boolean
  revoked: boolean
  createdBy: number
  createdByName: string
  createdAtMs: number
  sharePath: string
  embedPath: string
}

export interface PublicSharePayload {
  share: {
    title: string
    allowMemberView: boolean
    expiresAtMs: number
    expiresDate: string
    createdAtMs: number
  }
  data: GanttDataPayload
}
