export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface MeResponse {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isSupervisor: boolean
  canWeatherStop: boolean
  version: string
  badgeCount: number
}

export interface Area {
  id: string
  projectId: string
  code: string
  name: string
  areaType: string
  sortOrder: number
  createdAt: string
}

export interface Project {
  id: string
  code: string
  name: string
  sectionName: string
  timezone: string
  weatherSource: string
  managerId: number
  managerName: string
  supervisorId: number
  supervisorName: string
  status: string
  memberIds: Array<number>
  areas: Array<Area>
  logCount: number
  openObstacleCount: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export type LogStatus = 'draft' | 'submitted' | 'reviewed' | 'locked' | 'returned'

export type WeatherCondition =
  | 'sunny'
  | 'cloudy'
  | 'rain'
  | 'heavy_rain'
  | 'storm'
  | 'typhoon'
  | 'snow'
  | 'high_temp'

export interface DailyLog {
  id: string
  logNo: string
  projectId: string
  projectName: string
  projectTimezone: string
  sectionName: string
  logDate: string
  status: LogStatus
  version: number
  weatherCondition: WeatherCondition
  tempMinC: number
  tempMaxC: number
  windLevel: string
  workStartTime: string
  workEndTime: string
  stoppageMinutes: number
  stoppageReason: string
  weatherStopAuthorizedBy: number
  weatherStopAuthorizedName: string
  weatherStopAuthorizedAt: string
  summary: string
  safetyNotes: string
  authorId: number
  authorName: string
  collaborators: Array<string>
  submittedBy: number
  submittedName: string
  submittedAt: string
  reviewedBy: number
  reviewedName: string
  reviewedAt: string
  lockedBy: number
  lockedName: string
  lockedAt: string
  pdfSnapshotHash: string
  sourceKey: string
  createdAt: string
  updatedAt: string
  totalHeadcount: number
  totalCrewHours: number
  totalEquipmentHours: number
  progressCount: number
  progressSummary: string
  obstacleCount: number
  openObstacleCount: number
  photoCount: number
  amendmentCount: number
}

export interface LogStatusCounts {
  all: number
  draft: number
  submitted: number
  reviewed: number
  locked: number
  returned: number
}

export interface CrewEntry {
  id: string
  logId: string
  areaId: string
  areaName: string
  teamName: string
  trade: string
  headcount: number
  workHours: number
  overtimeHours: number
  leaderName: string
  notes: string
  createdBy: number
  createdAt: string
}

export interface EquipmentEntry {
  id: string
  logId: string
  areaId: string
  areaName: string
  equipmentName: string
  modelSpec: string
  quantity: number
  runHours: number
  idleHours: number
  operatorName: string
  fuelOrPower: string
  notes: string
  createdBy: number
  createdAt: string
}

export interface MaterialDelivery {
  id: string
  logId: string
  areaId: string
  areaName: string
  materialName: string
  spec: string
  quantity: number
  unit: string
  baseUnit: string
  conversionFactor: number
  baseQuantity: number
  supplierName: string
  batchNo: string
  inspectedStatus: 'pending' | 'passed' | 'rejected'
  notes: string
  createdBy: number
  createdAt: string
}

export interface ProgressEntry {
  id: string
  logId: string
  areaId: string
  areaName: string
  workItem: string
  quantity: number
  unit: string
  plannedQuantity: number
  sourceRef: string
  locationDetail: string
  completionPct: number
  notes: string
  createdBy: number
  createdAt: string
}

export interface Observation {
  id: string
  logId: string
  areaId: string
  areaName: string
  obsType:
    | 'side_station'
    | 'witness_sampling'
    | 'concealed_acceptance'
    | 'verbal_directive'
  title: string
  content: string
  inspectorId: number
  inspectorName: string
  conclusion: 'normal' | 'follow_up' | 'rectify'
  directiveRef: string
  createdBy: number
  createdAt: string
}

export type ObstacleSeverity = 'low' | 'medium' | 'high' | 'critical'
export type ObstacleStatus = 'open' | 'in_progress' | 'resolved' | 'escalated'

export interface Obstacle {
  id: string
  obstacleNo: string
  logId: string
  logDate: string
  projectId: string
  projectName: string
  areaId: string
  areaName: string
  category: string
  severity: ObstacleSeverity
  title: string
  description: string
  ownerId: number
  ownerName: string
  dueDate: string
  escalationRule: string
  status: ObstacleStatus
  impactHours: number
  resolutionNotes: string
  resolvedAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface LogPhoto {
  id: string
  logId: string
  areaId: string
  areaName: string
  filename: string
  mimeType: string
  fileSize: number
  sha256Digest: string
  deviceId: string
  deviceSeq: string
  capturedAt: string
  geoLat: number
  geoLng: number
  geoAccuracyM: number
  caption: string
  category: string
  sortOrder: number
  uploadedBy: number
  uploadedName: string
  createdAt: string
  fileUrl: string
}

export interface LogReview {
  id: string
  logId: string
  action: string
  fromStatus: string
  toStatus: string
  logVersion: number
  actorId: number
  actorName: string
  actorRole: string
  comment: string
  amendDate: string
  originalLogDate: string
  fieldName: string
  oldValue: string
  newValue: string
  reason: string
  approverId: number
  approverName: string
  createdAt: string
}

export interface AuditEvent {
  id: string
  entityType: string
  entityId: string
  action: string
  actorId: number
  actorName: string
  detail: string
  createdAt: string
}

export interface DailyLogDetail {
  log: DailyLog
  crew: Array<CrewEntry>
  equipment: Array<EquipmentEntry>
  materials: Array<MaterialDelivery>
  progress: Array<ProgressEntry>
  observations: Array<Observation>
  obstacles: Array<Obstacle>
  photos: Array<LogPhoto>
  reviews: Array<LogReview>
  audits: Array<AuditEvent>
}

export interface DashboardKpi {
  projectCount: number
  totalLogs: number
  draftLogs: number
  submittedLogs: number
  reviewedLogs: number
  lockedLogs: number
  returnedLogs: number
  openObstacles: number
  highSeverityObstacles: number
  totalHeadcount: number
  totalEquipmentHours: number
  totalStoppageMinutes: number
  totalPhotos: number
  photoGapDays: number
}

export interface WeeklyReport {
  weekStart: string
  weekEnd: string
  projectId: string
  denominatorDays: number
  recordedLogDays: number
  logCoveragePct: number
  lockedCount: number
  totalHeadcount: number
  totalCrewHours: number
  totalEquipmentHours: number
  totalStoppageMinutes: number
  totalPhotos: number
  photoGapCount: number
  photoGaps: Array<{
    logId: string
    logNo: string
    logDate: string
    projectName: string
    photoCount: number
    requiredMin: number
    shortfall: number
  }>
  openObstacleCount: number
  openObstacles: Array<Obstacle>
  progressVariances: Array<{
    logId: string
    logDate: string
    projectName: string
    areaName: string
    workItem: string
    actualQty: number
    plannedQty: number
    varianceQty: number
    unit: string
    sourceRef: string
  }>
  logs: Array<DailyLog>
}

export interface OfflineQueuedEvent {
  deviceSeq: number
  action: string
  logId: string
  label: string
  payload: Record<string, unknown>
  queuedAt: string
}

export interface CsvImportResult {
  preview: boolean
  projectId: string
  validCount: number
  duplicateCount: number
  errorCount: number
  importedCount: number
  rows: Array<{
    line: number
    sourceKey: string
    logDate: string
    weatherCondition?: string
    summary?: string
    status: string
  }>
  errors: Array<{
    line: number
    sourceKey?: string
    reason: string
  }>
}
