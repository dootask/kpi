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

export interface DooTaskProjectLite {
  id: number
  name: string
  desc: string
}

export type ItemType = 'status' | 'number' | 'checkbox' | 'text'
export type PointFrequency = 'daily' | 'weekly' | 'monthly'
export type TicketStatus = 'pending' | 'in_progress' | 'pending_review' | 'closed'

export interface TemplateItem {
  id: string
  label: string
  itemType: ItemType
  required: boolean
  minValue: number | null
  maxValue: number | null
  unit: string
  hint: string
}

export interface ChecklistTemplate {
  id: string
  name: string
  category: string
  description: string
  items: Array<TemplateItem>
  requirePhotoOnAbnormal: boolean
  forceCamera: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface InspectionPoint {
  id: string
  code: string
  scanToken: string
  name: string
  area: string
  category: string
  location: string
  ownerId: number
  ownerName: string
  ownerAvatar: string
  templateId: string
  templateName: string
  frequency: PointFrequency
  publicScanEnabled: boolean
  hasVerifyCode: boolean
  verifyCode: string
  cooldownMinutes: number
  alertDialogId: number
  active: boolean
  lastCheckedAt: string | null
  lastStatus: 'normal' | 'abnormal' | 'never'
  lastInspectorName: string
  isOverdue: boolean
  overdueHours: number
  openTicketCount: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface RecordAnswer {
  itemId: string
  label: string
  itemType: ItemType
  status: 'normal' | 'abnormal'
  value: string
  numericValue: number | null
  prevNumericValue: number | null
  delta: number | null
  unit: string
  minValue: number | null
  maxValue: number | null
  note: string
}

export interface InspectionRecord {
  id: string
  pointId: string
  pointCode: string
  pointName: string
  pointArea: string
  templateId: string
  templateName: string
  inspectorId: number
  inspectorName: string
  inspectorAvatar: string
  source: 'internal' | 'public_qr'
  result: 'normal' | 'abnormal'
  abnormalCount: number
  answers: Array<RecordAnswer>
  photos: Array<string>
  remark: string
  checkedAt: string
  checkedAtMs: number
}

export interface AbnormalTicket {
  id: string
  ticketNo: string
  recordId: string
  pointId: string
  pointCode: string
  pointName: string
  pointArea: string
  status: TicketStatus
  severity: 'low' | 'medium' | 'high'
  summary: string
  abnormalItems: Array<RecordAnswer>
  issuePhotos: Array<string>
  assigneeId: number
  assigneeName: string
  assigneeAvatar: string
  reporterId: number
  reporterName: string
  dootaskTaskId: number
  dootaskProjectId: number
  rectifyNote: string
  rectifyPhotos: Array<string>
  rectifiedBy: number
  rectifiedByName: string
  rectifiedAt: string | null
  reviewNote: string
  reviewedBy: number
  reviewedByName: string
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface TrendDay {
  date: string
  total: number
  normal: number
  abnormal: number
}

export interface DashboardSummary {
  totalPoints: number
  activePoints: number
  overduePoints: number
  normalPoints: number
  abnormalPoints: number
  passRate: number
  todayRecords: number
  openTickets: number
  pendingTickets: number
  inProgressTickets: number
  pendingReviewTickets: number
  closedTickets: number
  badgeCount: number
  trend7d: Array<TrendDay>
}

export interface AlertSettings {
  defaultAlertDialogId: number
  defaultAlertDialogName: string
  missedAlertEnabled: boolean
  abnormalAlertEnabled: boolean
  notifyOwnerOnAbnormal: boolean
  notifyGroupOnAbnormal: boolean
  notifyGroupOnMissed: boolean
}

export interface MeResponse {
  user: UserLite & { isAdmin: boolean }
  version: string
  summary: DashboardSummary
  alertSettings: AlertSettings
  botReady: boolean
  botName: string
  configuredAdminIds: Array<number>
}

export interface PublicScanPayload {
  point: {
    pointCode: string
    pointName: string
    area: string
    category: string
    location: string
    frequency: PointFrequency
    publicScanEnabled: boolean
    requireVerifyCode: boolean
    cooldownMinutes: number
    cooldownRemainingSec: number
    lastCheckedAt: string | null
    lastStatus: 'normal' | 'abnormal' | 'never'
  }
  template: {
    id: string
    name: string
    description: string
    items: Array<TemplateItem>
    requirePhotoOnAbnormal: boolean
    forceCamera: boolean
  }
  lastNumericReadings: Record<string, number>
}
