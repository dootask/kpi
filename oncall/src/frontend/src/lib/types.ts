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

export type RotationType = 'daily' | 'weekly'
export type AssignmentSource = 'auto' | 'manual' | 'swap'
export type SwapRequestType = 'swap' | 'cover'
export type SwapRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type SwapRole = 'primary' | 'backup'
export type HandoverStatus = 'normal' | 'warning' | 'followup'
export type ReminderMode = 'daily' | 'before_shift'

export interface ShiftTemplate {
  id: string
  scheduleId: string
  name: string
  startTime: string // HH:MM (00:00 .. 23:59)
  endTime: string // HH:MM (00:00 .. 24:00)
  sortOrder: number
}

export interface RotationMember {
  id: string
  scheduleId: string
  userid: number
  userName: string
  userAvatar: string
  sortOrder: number
}

export interface ScheduleGroup {
  id: string
  slug: string
  name: string
  description: string
  color: string
  rotationType: RotationType
  hasBackup: boolean
  skipWeekends: boolean
  active: boolean
  createdBy: number | null
  createdAt: string
  updatedAt: string
  shifts: Array<ShiftTemplate>
  members: Array<RotationMember>
}

export interface DutyAssignment {
  id: string
  scheduleId: string
  scheduleName?: string
  scheduleSlug?: string
  scheduleColor?: string
  shiftId: string
  shiftName?: string
  startTime?: string
  endTime?: string
  dutyDate: string // YYYY-MM-DD
  primaryUserId: number
  primaryName: string
  primaryAvatar: string
  backupUserId: number | null
  backupName: string
  backupAvatar: string
  note: string
  source: AssignmentSource
  createdAt: string
  updatedAt: string
}

export interface CurrentOncallEntry {
  scheduleId: string
  scheduleSlug: string
  scheduleName: string
  scheduleColor: string
  dutyDate: string
  shiftId: string
  shiftName: string
  startTime: string
  endTime: string
  assignmentId: string | null
  primary: {
    userid: number
    name: string
    avatar: string
  } | null
  backup: {
    userid: number
    name: string
    avatar: string
  } | null
  note: string
}

export interface AutoGeneratePreviewItem {
  scheduleId: string
  shiftId: string
  shiftName: string
  startTime: string
  endTime: string
  dutyDate: string
  primaryUserId: number
  primaryName: string
  primaryAvatar: string
  backupUserId: number | null
  backupName: string
  backupAvatar: string
  action: 'create' | 'overwrite' | 'skip'
  existingPrimaryName?: string
}

export interface SwapRequestRecord {
  id: string
  type: SwapRequestType
  scheduleId: string
  scheduleName: string
  sourceAssignmentId: string
  sourceDutyDate: string
  sourceShiftName: string
  sourceStartTime: string
  sourceEndTime: string
  targetAssignmentId: string | null
  targetDutyDate: string | null
  targetShiftName: string | null
  requesterUserId: number
  requesterName: string
  requesterAvatar: string
  targetUserId: number
  targetName: string
  targetAvatar: string
  role: SwapRole
  reason: string
  status: SwapRequestStatus
  decisionNote: string
  decidedBy: number | null
  decidedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface HandoverItem {
  id: string
  title: string
  detail: string
  done: boolean
  taskCreated?: boolean
}

export interface HandoverRecord {
  id: string
  scheduleId: string
  scheduleName: string
  scheduleColor: string
  assignmentId: string | null
  dutyDate: string
  shiftName: string
  authorUserId: number
  authorName: string
  authorAvatar: string
  status: HandoverStatus
  summary: string
  items: Array<HandoverItem>
  createdAt: string
  updatedAt: string
}

export interface ReminderConfig {
  enabled: boolean
  mode: ReminderMode
  dailyTime: string // HH:MM e.g. "08:30"
  minutesBefore: number // e.g. 30
  lastSentAt: string | null
}
