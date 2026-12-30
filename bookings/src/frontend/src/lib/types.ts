export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export type MeetingType = 'online' | 'phone' | 'in_person'
export type AssignmentMode = 'individual' | 'round_robin'
export type BookingStatus = 'confirmed' | 'completed' | 'cancelled'
export type QuestionType = 'text' | 'textarea' | 'select'

export interface CustomQuestion {
  id: string
  label: string
  type: QuestionType
  required: boolean
  placeholder?: string
  options?: Array<string>
}

export interface TimeRange {
  start: string // "HH:mm"
  end: string // "HH:mm"
}

/** 0=周日, 1=周一 ... 6=周六 */
export type WeeklyHours = Record<string, Array<TimeRange>>

export interface AvailabilitySchedule {
  userId: number
  userName: string
  timezone: string
  weeklyHours: WeeklyHours
  updatedAt: string
}

export interface AvailabilityException {
  id: string
  userId: number
  date: string // "YYYY-MM-DD"
  isUnavailable: boolean
  slots: Array<TimeRange>
  reason: string
  createdAt: string
}

export interface EventType {
  id: string
  slug: string
  title: string
  description: string
  durationMinutes: number
  bufferBeforeMinutes: number
  bufferAfterMinutes: number
  dailyLimit: number
  minNoticeHours: number
  maxAdvanceDays: number
  meetingType: MeetingType
  meetingLocation: string
  assignmentMode: AssignmentMode
  ownerId: number
  ownerName: string
  ownerAvatar: string
  hostUsers: Array<UserLite>
  customQuestions: Array<CustomQuestion>
  color: string
  isActive: boolean
  timezone: string
  createdBy: number
  createdAt: string
  updatedAt: string
  upcomingCount?: number
}

/** 对外脱敏后的预约类型（严禁包含内部成员 ID / createdBy 等敏感字段） */
export interface PublicEventType {
  slug: string
  title: string
  description: string
  durationMinutes: number
  meetingType: MeetingType
  meetingLocationHint: string
  assignmentMode: AssignmentMode
  hostDisplayName: string
  customQuestions: Array<CustomQuestion>
  color: string
  timezone: string
  maxAdvanceDays: number
  minNoticeHours: number
}

export interface TimeSlot {
  startTime: string // ISO UTC
  endTime: string // ISO UTC
  label: string // e.g. "09:30"
  endLabel: string // e.g. "10:00"
}

export interface Booking {
  id: string
  bookingCode: string
  manageToken: string
  eventTypeId: string
  eventTitle: string
  eventSlug: string
  durationMinutes: number
  bufferBeforeMinutes: number
  bufferAfterMinutes: number
  meetingType: MeetingType
  meetingLocation: string
  hostUserId: number
  hostUserName: string
  hostUserAvatar: string
  guestName: string
  guestContact: string
  guestEmail: string
  guestPhone: string
  guestNotes: string
  answers: Record<string, string>
  hostNotes: string
  startTime: string
  endTime: string
  timezone: string
  status: BookingStatus
  cancelReason: string
  cancelledBy: '' | 'guest' | 'host'
  reminderSentAt: string | null
  createdAt: string
  updatedAt: string
}

/** 对外脱敏后的访客预约详情（严禁返回 hostNotes / hostUserId） */
export interface PublicBookingDetail {
  bookingCode: string
  manageToken: string
  eventSlug: string
  eventTitle: string
  durationMinutes: number
  meetingType: MeetingType
  meetingLocation: string
  hostDisplayName: string
  guestName: string
  guestContact: string
  guestNotes: string
  answers: Record<string, string>
  startTime: string
  endTime: string
  timezone: string
  status: BookingStatus
  cancelReason: string
  icsUrl: string
  createdAt: string
}

export interface BookingsKpi {
  todayPending: number
  next7Days: number
  thisMonthTotal: number
  cancelRate: number // 0 - 100
  cancelledCount: number
  totalCount: number
}

export interface BookingTabCounts {
  upcoming: number
  completed: number
  cancelled: number
  all: number
}
