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
  isDispatcher: boolean
  isDriver: boolean
  isClerk: boolean
  canDispatch: boolean
  canReview: boolean
  canViewAll: boolean
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  memberCount: number
}

export interface ConservationSummary {
  dispatchedQty: number
  signedQty: number
  returnedQty: number
  pendingReturnQty: number
  redeliveryQty: number
  inTransitQty: number
  pendingLossQty: number
  settledLossQty: number
  balanced: boolean
  canClose: boolean
  blockers: Array<string>
}

export interface DeliveryLine {
  id: string
  consignmentId: string
  stopId: string
  routeId: string
  orderNo: string
  sku: string
  itemName: string
  unit: string
  unitPriceCents: number
  dispatchedQty: number
  loadedQty: number
  signedQty: number
  rejectedQty: number
  returnedQty: number
  pendingReturnQty: number
  shortageQty: number
  damagedQty: number
  redeliveryQty: number
  redeliveryDispatched: boolean
  settledLossQty: number
  pendingLossQty: number
  lossResolution: string
  lossResolutionNote: string
  exceptionReason: string
  parentLineId: string
  createdAt: string
  updatedAt: string
}

export interface Consignment {
  id: string
  stopId: string
  routeId: string
  consignmentNo: string
  orderNo: string
  sourceSystem: string
  splitSeq: number
  parentConsignmentId: string
  amountCents: number
  currency: string
  status: string
  notes: string
  createdAt: string
  lines: Array<DeliveryLine>
}

export interface DeliveryAttempt {
  id: string
  stopId: string
  routeId: string
  attemptNo: number
  attemptType: string
  actorUserId: number
  actorName: string
  signerName: string
  signerRelation: string
  isProxySign: boolean
  proxyReason: string
  dispatchVersion: number
  deviceEventId: string
  podHash: string
  reason: string
  payloadJson: string
  createdAt: string
}

export interface PodFile {
  id: string
  stopId: string
  routeId: string
  fileKind: string
  filename: string
  ext: string
  mime: string
  size: number
  sha256: string
  uploadedBy: number
  createdAt: string
}

export interface DeliveryStop {
  id: string
  routeId: string
  routeNo: string
  routeDate: string
  stopNo: string
  seqNo: number
  customerName: string
  contactName: string
  contactPhone: string
  address: string
  zone: string
  timeWindowStart: string
  timeWindowEnd: string
  driverUserId: number
  driverName: string
  dispatchVersion: number
  status: string
  loadedAt: string
  arrivedAt: string
  completedAt: string
  podNo: string
  podHash: string
  signerName: string
  signerRelation: string
  isProxySign: boolean
  proxyReason: string
  signatureData: string
  photoIds: Array<string>
  notes: string
  createdAt: string
  updatedAt: string
  consignments: Array<Consignment>
  attempts: Array<DeliveryAttempt>
  conservation: ConservationSummary
}

export interface DeliveryRoute {
  id: string
  routeNo: string
  routeDate: string
  title: string
  depotDepartmentId: number
  depotName: string
  zone: string
  driverUserId: number
  driverName: string
  vehicleNo: string
  dispatchVersion: number
  status: string
  templateName: string
  isTemplate: boolean
  notes: string
  closedAt: string
  closedBy: number
  createdBy: number
  createdAt: string
  updatedAt: string
  stops: Array<DeliveryStop>
  conservation: ConservationSummary
}

export interface SingleStopPod {
  stopId: string
  stopNo: string
  routeNo: string
  routeDate: string
  podNo: string
  podHash: string
  status: string
  customerName: string
  contactName: string
  contactPhone: string
  address: string
  timeWindowStart: string
  timeWindowEnd: string
  arrivedAt: string
  completedAt: string
  signerName: string
  signerRelation: string
  isProxySign: boolean
  proxyReason: string
  signatureData: string
  driverName?: string
  notes?: string
  consignments: Array<{
    id: string
    consignmentNo: string
    orderNo: string
    splitSeq: number
    amountCents: number
    currency: string
    lines: Array<{
      id: string
      orderNo: string
      sku: string
      itemName: string
      unit: string
      unitPriceCents: number
      dispatchedQty: number
      signedQty: number
      rejectedQty: number
      shortageQty: number
      damagedQty: number
      redeliveryQty: number
      returnedQty: number
      exceptionReason: string
    }>
  }>
  records: Array<{
    id: string
    attemptNo: number
    attemptType: string
    signerName: string
    signerRelation: string
    isProxySign: boolean
    proxyReason: string
    podHash: string
    reason: string
    createdAt: string
  }>
  files?: Array<PodFile>
  conservation: ConservationSummary
}

export interface UnclearedExceptionItem {
  lineId: string
  routeId: string
  routeNo: string
  routeTitle: string
  routeStatus: string
  stopId: string
  stopNo: string
  customerName: string
  driverName: string
  orderNo: string
  sku: string
  itemName: string
  unit: string
  dispatchedQty: number
  signedQty: number
  rejectedQty: number
  returnedQty: number
  pendingReturnQty: number
  shortageQty: number
  damagedQty: number
  settledLossQty: number
  pendingLossQty: number
  redeliveryQty: number
  lossResolution: string
  lossResolutionNote: string
  exceptionReason: string
  isCleared: boolean
}

export interface ReturnHandoff {
  id: string
  handoffNo: string
  routeId: string
  routeNo: string
  stopId: string
  stopNo: string
  customerName: string
  lineId: string
  orderNo: string
  sku: string
  itemName: string
  qty: number
  condition: string
  reason: string
  scanCode: string
  receivedBy: number
  receivedByName: string
  exportedToReturns: boolean
  createdAt: string
}

export interface ShareGrant {
  id: string
  stopId: string
  routeId: string
  tokenPreview: string
  verifyCode: string
  expiresAt: string
  maxUses: number
  usedCount: number
  revokedAt: string
  isRevoked: boolean
  createdBy: number
  createdAt: string
}

export interface DispatchReassignment {
  id: string
  routeId: string
  stopId: string
  oldDriverId: number
  oldDriverName: string
  newDriverId: number
  newDriverName: string
  oldDispatchVersion: number
  newDispatchVersion: number
  reason: string
  taskId: number
  taskTitle: string
  operatorId: number
  operatorName: string
  createdAt: string
}

export interface AddressTemplate {
  id: string
  name: string
  customerName: string
  contactName: string
  contactPhone: string
  address: string
  zone: string
  defaultWindowStart: string
  defaultWindowEnd: string
  createdAt: string
}

export interface DashboardData {
  totalRoutes: number
  openRoutes: number
  totalStops: number
  completedStops: number
  pendingStops: number
  dispatchedQty: number
  signedQty: number
  returnedQty: number
  pendingReturnQty: number
  pendingLossQty: number
  settledLossQty: number
  completionRatePct: number
  unclearedCount: number
}

export interface AnalyticsData {
  byDriver: Array<{
    driverName: string
    stops: number
    firstPassRatePct: number
    missingPodCount: number
    dispatchedQty: number
    signedQty: number
    rejectedQty: number
  }>
  byRoute: Array<{
    routeId: string
    routeNo: string
    routeDate: string
    title: string
    driverName: string
    status: string
    stops: number
    firstPassCount: number
    missingPodCount: number
    dispatchedQty: number
    signedQty: number
    rejectedQty: number
    pendingLossQty: number
    pendingReturnQty: number
  }>
  scopeNote: string
}

export interface AuditLog {
  id: string
  entityType: string
  entityId: string
  action: string
  actorId: number
  actorName: string
  beforeState: string
  afterState: string
  reason: string
  createdAt: string
}

export interface PodLineSubmitPayload {
  lineId: string
  signedQty: number
  rejectedQty: number
  shortageQty: number
  damagedQty: number
  redeliveryQty: number
  exceptionReason: string
}

export interface PodSubmitPayload {
  dispatchVersion: number
  deviceEventId: string
  signerName: string
  signerRelation: string
  isProxySign: boolean
  proxyReason: string
  signatureData: string
  photoIds: Array<string>
  notes: string
  lines: Array<PodLineSubmitPayload>
}

export function formatCents(cents: number): string {
  const val = (cents / 100).toFixed(2)
  return `¥${val}`
}
