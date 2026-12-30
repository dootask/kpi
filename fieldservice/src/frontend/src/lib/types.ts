export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser {
  userId: number
  nickname: string
  email: string
  avatar: string
  identity: string[]
  isSystemAdmin: boolean
  isAdmin: boolean
}

export type ServiceType = 'install' | 'inspect' | 'repair' | 'followup'
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
export type TaskStatus =
  | 'draft'
  | 'assigned'
  | 'en_route'
  | 'on_site'
  | 'working'
  | 'pending_customer'
  | 'completed'
  | 'cancelled'
  | 'revisit_required'

export interface OrderTask {
  id: string
  orderId: string
  taskNo: string
  title: string
  description: string
  status: TaskStatus
  version: number
  primaryTechId: number
  primaryTechName: string
  scheduledStartAt: string
  scheduledEndAt: string
  departAt: string
  arrivalAt: string
  leaveAt: string
  checkinTrust: 'none' | 'high' | 'low'
  lowTrustReason: string
  fallbackMethod: 'none' | 'photo' | 'customer_otp'
  extraWorkSuggestion: string
  parentTaskId: string
  isRevisit: boolean
  cancelReason?: string
  slaEscalatedAt?: string
  slaMutedUntil?: string
  createdAt: string
  updatedAt: string
}

export interface ServiceOrder {
  id: string
  orderNo: string
  sourceKey?: string
  templateCode?: string
  title: string
  customerName: string
  customerContact: string
  customerPhone: string
  siteName: string
  siteAddress: string
  equipmentCode: string
  equipmentName: string
  serviceType: ServiceType
  priority: Priority
  slaHours: number
  slaDueAt: string
  slaOverdue: boolean
  timezone: string
  requiredSkills: string[]
  safetyPrereqs: string[]
  status: TaskStatus
  version: number
  projectOwnerId: number
  projectOwnerName: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  primaryTask?: OrderTask
  pendingExtraCount: number
}

export interface Assignment {
  id: string
  taskId: string
  orderId: string
  techId: number
  techName: string
  role: 'primary' | 'assistant'
  active: boolean
  assignedBy: number
  assignedByName: string
  reassignReason: string
  assignedAt: string
  endedAt: string
}

export interface ChecklistItem {
  id: string
  taskId: string
  code: string
  label: string
  itemType: 'reading' | 'boolean' | 'fault_code' | 'photo_compare' | 'note'
  unit: string
  required: boolean
  sortOrder: number
  answerId?: string
  valueText: string
  readingValue?: number
  faultCode: string
  passed: boolean
  beforeAttachmentId: string
  afterAttachmentId: string
  notes: string
  answeredByName?: string
  answeredAt?: string
}

export interface TimeLog {
  id: string
  taskId: string
  logType: 'depart' | 'arrive' | 'work_start' | 'work_end' | 'leave'
  loggedAt: string
  isManual: boolean
  manualReason: string
  trustLevel: 'high' | 'low'
  lowTrustReason: string
  fallbackMethod: string
  lat?: number
  lng?: number
  accuracyM?: number
  deviceId?: string
  deviceSeq?: number
  actorId: number
  actorName: string
  createdAt: string
}

export interface MaterialUsage {
  id: string
  taskId: string
  partCode: string
  partName: string
  unit: string
  authorizedQty: number
  approvedExtraQty: number
  pendingExtraQty: number
  usedQty: number
  returnedQty: number
  remainingQty: number
  approvalStatus: 'within_quota' | 'pending_approval' | 'approved' | 'rejected'
  requestedByName?: string
  approvedByName?: string
  notes: string
  version: number
  updatedAt: string
}

export interface CustomerSignoff {
  id: string
  taskId: string
  reportId: string
  reportVersion: number
  decision: 'signed' | 'rejected'
  signerName: string
  signerRole: string
  signerContact: string
  method: 'signature_pad' | 'otp'
  signatureData?: string
  otpCodeMasked?: string
  rejectReason?: string
  snapshotJson: string
  signedAt: string
}

export interface ServiceReport {
  id: string
  taskId: string
  orderId: string
  orderNo?: string
  customerName?: string
  siteName?: string
  equipmentCode?: string
  version: number
  parentReportId?: string
  revisionReason?: string
  status: 'draft' | 'signed' | 'superseded'
  snapshotJson: string
  sha256: string
  generatedBy: number
  generatedByName: string
  generatedAt: string
}

export interface OrderEvent {
  id: string
  orderId: string
  taskId: string
  eventType: string
  actorId: number
  actorName: string
  payloadJson: string
  deviceId?: string
  deviceSeq?: number
  occurredAt: string
  createdAt: string
}

export interface Attachment {
  id: string
  orderId: string
  taskId: string
  category: string
  filename: string
  mimeType: string
  sizeBytes: number
  sha256: string
  uploadedBy: number
  uploadedByName: string
  uploadedAt: string
}

export interface ShareLink {
  token: string
  orderId: string
  taskId: string
  enabled: boolean
  expiresAt: string
  expired: boolean
  createdByName: string
  createdAt: string
}

export interface OrderDetail {
  order: ServiceOrder
  tasks: OrderTask[]
  assignments: Assignment[]
  checklists: ChecklistItem[]
  timeLogs: TimeLog[]
  materials: MaterialUsage[]
  signoffs: CustomerSignoff[]
  reports: ServiceReport[]
  events: OrderEvent[]
  attachments: Attachment[]
  shareLinks: ShareLink[]
}

export interface TemplateSpec {
  code: string
  nameZh: string
  nameEn: string
  serviceType: ServiceType
  defaultSlaHours: number
  requiredSkills: string[]
  safetyPrereqs: string[]
  materials: Array<{
    partCode: string
    partName: string
    unit: string
    authorizedQty: number
  }>
}

export interface DashboardData {
  totalOrders: number
  inProgressOrders: number
  pendingCustomerCount: number
  completedOrders: number
  revisitRequiredCount: number
  overdueSlaCount: number
  pendingExtraMaterialCount: number
  lowTrustCheckins: number
  statusBreakdown: Record<string, number>
  outboxRecent: Array<{
    id: string
    topic: string
    title: string
    body: string
    status: string
    createdAt: string
  }>
}

export interface MeResponse {
  user: AuthUser
  orgName: string
  defaultTimezone: string
  maxUploadMb: number
  version: string
  templates: TemplateSpec[]
  dashboard: DashboardData
}

export interface SLAOverdueRow {
  orderId: string
  orderNo: string
  taskId: string
  title: string
  customerName: string
  siteName: string
  equipmentCode: string
  status: TaskStatus
  primaryTechName: string
  projectOwnerName: string
  slaDueAt: string
  overdueMinutes: number
  escalatedAt: string
  mutedUntil: string
  isMuted: boolean
}

export interface SLAMetrics {
  avgFirstResponseMinutes: number
  avgArrivalMinutes: number
  avgResolutionMinutes: number
  firstTimeFixRate: number
  repeatVisitRate: number
  slaComplianceRate: number
  totalEvaluated: number
  overdueCount: number
  overdueItems: SLAOverdueRow[]
}

export interface OfflineQueuedEvent {
  deviceSeq: number
  taskId: string
  orderNo?: string
  eventType: 'depart' | 'arrive' | 'checklist' | 'material_draft' | 'note'
  occurredAt: string
  payload: Record<string, unknown>
}

export interface OfflineSyncResult {
  deviceId: string
  applied: number
  deduplicated: number
  conflicts: number
  results: Array<{
    deviceSeq: number
    taskId: string
    eventType: string
    status: string
    message?: string
  }>
}

export interface CSVImportResult {
  dryRun: boolean
  totalRows: number
  validRows: number
  duplicateCount: number
  errorCount: number
  importedCount: number
  rows: Array<{
    rowNumber: number
    sourceKey: string
    title: string
    customerName: string
    siteName: string
    equipmentCode: string
    serviceType: string
    slaHours: number
    status: string
    error?: string
    orderNo?: string
  }>
}

export interface PublicShareView {
  orderNo: string
  title: string
  customerName: string
  siteName: string
  equipmentCode: string
  equipmentName: string
  status: TaskStatus
  timezone: string
  technician: string
  departAt?: string
  arrivalAt?: string
  leaveAt?: string
  reports: ServiceReport[]
  signoffs: CustomerSignoff[]
  expiresAt: string
}
