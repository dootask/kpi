export type EventType =
  | 'team_building'
  | 'salon'
  | 'training'
  | 'launch'
  | 'seminar'

export type EventStatus =
  | 'draft'
  | 'published'
  | 'ongoing'
  | 'ended'
  | 'cancelled'

export type EventVisibility = 'internal' | 'public' | 'both'

export type CustomFieldType =
  | 'text'
  | 'single_select'
  | 'multi_select'
  | 'phone'
  | 'email'
  | 'company'
  | 'notes'

export type RegistrationStatus =
  | 'pending'
  | 'approved'
  | 'waitlisted'
  | 'rejected'
  | 'cancelled'

export type LotteryPoolMode = 'checked_in' | 'approved' | 'ticket_type'

export interface CustomFieldDef {
  id: string
  label: string
  type: CustomFieldType
  required: boolean
  placeholder: string
  options: Array<string>
}

export interface TicketTypeRecord {
  id: string
  eventId: string
  name: string
  priceLabel: string
  benefits: string
  color: string
  capacity: number
  isActive: boolean
  sortOrder: number
  approvedCount: number
  waitlistedCount: number
  remainingSpots: number // -1 = unlimited
  createdAt: number
  updatedAt: number
}

export interface TicketTypeInput {
  id?: string
  name: string
  priceLabel: string
  benefits: string
  color: string
  capacity: number
  isActive: boolean
  sortOrder?: number
}

export interface EventSessionRecord {
  id: string
  eventId: string
  title: string
  timeRange: string
  roomOrLink: string
  speaker: string
  description: string
  capacity: number
  sortOrder: number
  registeredCount: number
  remainingSpots: number // -1 = unlimited
  createdAt: number
  updatedAt: number
}

export interface EventSessionInput {
  id?: string
  title: string
  timeRange: string
  roomOrLink: string
  speaker: string
  description: string
  capacity: number
  sortOrder?: number
}

export interface FeedbackSummary {
  count: number
  averageRating: number
  distribution: Array<number> // [1-star, 2-star, 3-star, 4-star, 5-star]
}

export interface FeedbackRecord {
  id: string
  eventId: string
  registrationId: string
  ticketCode: string
  attendeeName: string
  rating: number
  comment: string
  createdAt: number
  updatedAt: number
}

export interface ReminderLogRecord {
  id: string
  eventId: string
  triggerType: 'auto' | 'manual'
  dialogId: number
  dialogName: string
  recipientCount: number
  status: 'sent' | 'degraded' | 'failed'
  messagePreview: string
  errorDetail: string
  triggeredByName: string
  createdAt: number
}

export interface LotteryWinner {
  registrationId: string
  name: string
  company: string
  department: string
  ticketCode: string
  ticketTypeName: string
}

export interface LotteryDrawRecord {
  id: string
  eventId: string
  prizeName: string
  drawCount: number
  poolMode: LotteryPoolMode
  ticketTypeId: string
  excludePrevious: boolean
  winners: Array<LotteryWinner>
  createdBy: number
  createdByName: string
  createdAt: number
}

export interface WallCheckinItem {
  id: string
  name: string
  company: string
  department: string
  ticketCode: string
  ticketTypeName: string
  ticketTypeColor: string
  checkedInAt: number
}

export interface EventStats {
  total: number
  approved: number
  pending: number
  waitlisted: number
  rejected: number
  cancelled: number
  checkedIn: number
  uncheckedIn: number
  remainingSpots: number
  checkinRate: number
}

export interface GlobalKpi {
  totalEvents: number
  activeEvents: number
  totalRegistrations: number
  waitlistedCount: number
  checkedInCount: number
  avgCheckinRate: number
}

export interface RegistrationRecord {
  id: string
  eventId: string
  source: 'internal' | 'public'
  userid: number
  name: string
  email: string
  phone: string
  department: string
  company: string
  notes: string
  answers: Record<string, string>
  ticketTypeId: string
  ticketTypeName: string
  sessionIds: Array<string>
  groupCode: string
  isCompanion: boolean
  registeredByName: string
  status: RegistrationStatus
  waitlistPosition: number
  ticketCode: string
  checkedIn: boolean
  checkedInAt: number
  checkedInBy: number
  checkedInByName: string
  createdAt: number
  updatedAt: number
}

export interface EventRecord {
  id: string
  slug: string
  title: string
  description: string
  eventType: EventType
  status: EventStatus
  startTime: string
  endTime: string
  location: string
  onlineUrl: string
  coverColor: string
  coverImage: string
  organizerUserid: number
  organizerName: string
  organizerAvatar: string
  capacity: number
  enableWaitlist: boolean
  requireApproval: boolean
  visibility: EventVisibility
  customFields: Array<CustomFieldDef>
  reminderHours: number
  reminderDialogId: number
  reminderDialogName: string
  remindedAt: number
  enableFeedback: boolean
  enableCertificate: boolean
  certificateIssuer: string
  createdBy: number
  createdAt: number
  updatedAt: number
  stats?: EventStats
  myRegistration?: RegistrationRecord | null
  ticketTypes?: Array<TicketTypeRecord>
  sessions?: Array<EventSessionRecord>
  feedbackSummary?: FeedbackSummary
  wallKey?: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
}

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

export interface SaveEventPayload {
  slug: string
  title: string
  description: string
  eventType: EventType
  status: EventStatus
  startTime: string
  endTime: string
  location: string
  onlineUrl: string
  coverColor: string
  coverImage: string
  organizerUserid: number
  organizerName: string
  organizerAvatar: string
  capacity: number
  enableWaitlist: boolean
  requireApproval: boolean
  visibility: EventVisibility
  customFields: Array<CustomFieldDef>
  ticketTypes?: Array<TicketTypeInput>
  sessions?: Array<EventSessionInput>
  reminderHours?: number
  reminderDialogId?: number
  reminderDialogName?: string
  enableFeedback?: boolean
  enableCertificate?: boolean
  certificateIssuer?: string
}

export interface CompanionInput {
  name: string
  email?: string
  phone?: string
  department?: string
  company?: string
  notes?: string
  ticketTypeId?: string
  sessionIds?: Array<string>
}

export interface RegisterPayload {
  name?: string
  email?: string
  phone?: string
  department?: string
  company?: string
  notes?: string
  answers?: Record<string, string>
  ticketTypeId?: string
  sessionIds?: Array<string>
  companions?: Array<CompanionInput>
}

export const COVER_COLOR_PRESETS = [
  { hex: '#347D1A', labelZh: '森系绿', labelEn: 'Forest Green' },
  { hex: '#2F7AE5', labelZh: '科技蓝', labelEn: 'Tech Blue' },
  { hex: '#8A63D2', labelZh: '雅致紫', labelEn: 'Violet' },
  { hex: '#23786D', labelZh: '青松翠', labelEn: 'Teal' },
  { hex: '#C98419', labelZh: '琥珀金', labelEn: 'Amber' },
  { hex: '#D12C32', labelZh: '赤焰红', labelEn: 'Crimson' },
] as const
