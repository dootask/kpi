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
  isPlanner: boolean
  isLead: boolean
  isOperator: boolean
  isQa: boolean
  roles: Array<string>
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  memberCount: number
}

export interface RouteStep {
  id: string
  routeId: string
  stepSeq: number
  stepCode: string
  stepName: string
  stationCode: string
  stationName: string
  teamDeptId: number
  teamName: string
  stdMinutesPerUnit: number
  requireQa: boolean
  allowSkip: boolean
  authorizedOperatorIds: Array<number>
}

export interface RouteTemplate {
  id: string
  routeCode: string
  productCode: string
  productName: string
  version: number
  unit: string
  qtyPrecision: number
  status: 'active' | 'inactive'
  isFrozen: boolean
  description: string
  createdAt: string
  updatedAt: string
  steps: Array<RouteStep>
}

export interface ShiftTemplate {
  id: string
  shiftCode: string
  shiftName: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  timezone: string
  teamDeptId: number
  teamName: string
  active: boolean
}

export interface Operation {
  id: string
  lotId: string
  lotNo: string
  lotType: 'main' | 'split' | 'rework'
  woId: string
  woNo: string
  productCode: string
  productName: string
  unit: string
  stepSeq: number
  stepCode: string
  stepName: string
  stationCode: string
  stationName: string
  teamDeptId: number
  teamName: string
  isTerminal: boolean
  requireQa: boolean
  status:
    | 'waiting'
    | 'claimed'
    | 'in_progress'
    | 'paused'
    | 'partial_handoff'
    | 'cleared'
  receivedQty: number
  reworkInQty: number
  materialIssuedQty: number
  wipQty: number
  goodRetainedQty: number
  goodTransferredQty: number
  holdQty: number
  scrapQty: number
  reworkOutQty: number
  firstPassInspected: number
  firstPassGood: number
  claimedBy: number
  claimedByName: string
  assignedOperatorIds: Array<number>
  pauseReason: string
  startedAt: string
  lastReportAt: string
  version: number
  updatedAt: string
  balanced: boolean
}

export interface Lot {
  id: string
  lotNo: string
  woId: string
  woNo: string
  parentLotId: string
  lotType: 'main' | 'split' | 'rework'
  lotQty: number
  currentStepSeq: number
  status: string
  shiftDate: string
  teamDeptId: number
  teamName: string
  qrCode: string
  version: number
  notes: string
  createdAt: string
  updatedAt: string
  operations: Array<Operation>
}

export interface LotLink {
  id: string
  parentLotId: string
  parentLotNo: string
  childLotId: string
  childLotNo: string
  linkType: 'split' | 'rework'
  sourceOpId: string
  targetStepSeq: number
  qty: number
  reason: string
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface ConservationSummary {
  releasedQty: number
  terminalNetGoodQty: number
  totalWipQty: number
  totalHoldQty: number
  totalScrapQty: number
  totalInTransitQty: number
  totalReworkQty: number
  firstPassInspected: number
  firstPassGood: number
  fpyRate: number | null
  balanced: boolean
  canClose: boolean
  blockers: Array<string>
}

export interface WorkOrder {
  id: string
  woNo: string
  productCode: string
  productName: string
  routeId: string
  routeCode: string
  routeVersion: number
  unit: string
  plannedQty: number
  releasedQty: number
  status:
    | 'planned'
    | 'released'
    | 'in_progress'
    | 'paused'
    | 'pending_final_qa'
    | 'completed'
    | 'closed'
  priority: 'urgent' | 'high' | 'normal' | 'low'
  teamDeptId: number
  teamName: string
  shiftId: string
  shiftName: string
  shiftDate: string
  dueDate: string
  customerRef: string
  pauseReason: string
  version: number
  notes: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  closedAt: string
  lots: Array<Lot>
  links: Array<LotLink>
  conservation: ConservationSummary
}

export interface ReportRecord {
  id: string
  reportNo: string
  opId: string
  lotId: string
  lotNo: string
  woId: string
  woNo: string
  stepSeq: number
  stepName: string
  stationCode: string
  operatorId: number
  operatorName: string
  shiftId: string
  shiftDate: string
  isRework: boolean
  goodQty: number
  holdQty: number
  scrapQty: number
  materialQty: number
  defectCode: string
  defectReason: string
  photoIds: Array<string>
  notes: string
  deviceEventId: string
  opVersionSnapshot: number
  source: string
  isReversed: boolean
  reversedById: string
  createdAt: string
}

export interface TransferRecord {
  id: string
  transferNo: string
  lotId: string
  lotNo: string
  woId: string
  woNo: string
  fromOpId: string
  toOpId: string
  fromStepSeq: number
  toStepSeq: number
  fromStepName: string
  toStepName: string
  qty: number
  status: 'in_transit' | 'received' | 'cancelled'
  scanToken: string
  handedBy: number
  handedByName: string
  receivedBy: number
  receivedByName: string
  handedAt: string
  receivedAt: string
  deviceEventId: string
}

export interface QualityDisposition {
  id: string
  dispNo: string
  opId: string
  lotId: string
  lotNo: string
  woId: string
  woNo: string
  stepSeq: number
  stepName: string
  qty: number
  decision: 'release' | 'scrap' | 'rework'
  targetStepSeq: number
  reworkLotId: string
  reworkLotNo: string
  defectCode: string
  defectReason: string
  photoIds: Array<string>
  inspectorId: number
  inspectorName: string
  notes: string
  createdAt: string
}

export interface ReversalRecord {
  id: string
  reversalNo: string
  originalReportId: string
  originalReportNo: string
  opId: string
  lotId: string
  lotNo: string
  woId: string
  woNo: string
  reversedGoodQty: number
  reversedHoldQty: number
  reversedScrapQty: number
  reason: string
  requestedBy: number
  requestedByName: string
  approvedBy: number
  approvedByName: string
  status: string
  createdAt: string
}

export interface DowntimeEvent {
  id: string
  opId: string
  lotId: string
  lotNo: string
  woId: string
  woNo: string
  stationCode: string
  stepName: string
  category: 'shortage' | 'equipment' | 'quality' | 'changeover' | 'other'
  reason: string
  startedAt: string
  resumedAt: string
  durationMinutes: number
  reportedBy: number
  reportedByName: string
}

export interface ScreenGrant {
  id: string
  tokenPrefix: string
  siteName: string
  teamDeptId: number
  teamName: string
  stationCode: string
  expiresAt: string
  revokedAt: string
  hasPasscode: boolean
  active: boolean
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface OfflineConflict {
  id: string
  operatorId: number
  operatorName: string
  deviceEventId: string
  opId: string
  lotId: string
  lotNo: string
  payloadJson: string
  conflictReason: string
  status: 'isolated' | 'dismissed'
  createdAt: string
}

export interface AuditEvent {
  id: string
  actorId: number
  actorName: string
  action: string
  entityType: string
  entityId: string
  beforeState: string
  afterState: string
  reason: string
  source: string
  createdAt: string
}

export interface DashboardData {
  totalWorkOrders: number
  activeWorkOrders: number
  pausedWorkOrders: number
  completedWorkOrders: number
  totalWipQty: number
  totalHoldQty: number
  terminalNetGoodQty: number
  totalScrapQty: number
  totalInTransitQty: number
  overallFpyRate: number | null
  firstPassInspected: number
  firstPassGood: number
  storageFiles: number
  storageBytes: number
  storageLimitBytes: number
}

export interface WipStation {
  stationCode: string
  stationName: string
  teamName: string
  wipQty: number
  holdQty: number
  goodRetainedQty: number
  pausedCount: number
  isBottleneck: boolean
  operations: Array<Operation>
}

export interface WipBoardData {
  bottleneckStation: string
  bottleneckWipQty: number
  inTransitTransfers: Array<TransferRecord>
  stations: Array<WipStation>
}

export interface ShiftYieldData {
  shiftDate: string
  sampleScope: string
  excludedStatuses: Array<string>
  workOrderCount: number
  terminalNetGoodQty: number
  totalScrapQty: number
  reworkSubLotCount: number
  firstPassInspected: number
  firstPassGood: number
  fpyRate: number | null
  reportCount: number
  downtimeByCategory: Array<{ category: string; events: number; minutes: number }>
  recentReports: Array<ReportRecord>
}

export interface ReportSubmitPayload {
  opId: string
  goodQty: number
  holdQty: number
  scrapQty: number
  materialQty: number
  defectCode: string
  defectReason: string
  photoIds: Array<string>
  notes: string
  deviceEventId: string
  opVersionSnapshot: number
  offlineSync?: boolean
  originalOperatorId?: number
  shiftId?: string
  shiftDate?: string
}

export interface PublicBoardItem {
  stationCode: string
  stationName: string
  stepCode: string
  stepName: string
  shortWoNo: string
  productCode: string
  lotType: string
  unit: string
  status: string
  wipQty: number
  goodQty: number
  holdQty: number
  scrapQty: number
}

export interface PublicBoardData {
  siteName: string
  teamName: string
  stationCode: string
  updatedAt: string
  totalWipQty: number
  totalHoldQty: number
  pausedStations: number
  items: Array<PublicBoardItem>
}
