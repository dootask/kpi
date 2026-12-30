export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isPlanner: boolean
  isReceiver: boolean
  isQuality: boolean
  isVendorContact: boolean
  isInternal: boolean
  scopedVendorId: string
  canManageOrders: boolean
  canReceive: boolean
  canManageQuality: boolean
  roles: Array<string>
}

export interface VendorRecord {
  id: string
  vendorCode: string
  name: string
  factoryCode: string
  factoryName: string
  contactName: string
  contactPhone: string
  contactEmail: string
  linkedUserIds: string
  status: string
  capabilities: string
  ratingGrade: string
  notes: string
  createdAt: string
  updatedAt: string
}

export interface SubOrderLine {
  id: string
  subOrderId: string
  lineNo: number
  partCode: string
  partName: string
  spec: string
  uomCode: string
  qtyPrecision: number
  orderedQty: number
  shippedQty: number
  remainingQty: number
  receivedOk: number
  receivedNg: number
  shortQty: number
  pendingQty: number
  drawingVersion: string
  requiresReconfirm: boolean
  notes: string
}

export interface SubOrderRecord {
  id: string
  orderNo: string
  scope: string
  vendorId: string
  vendorName: string
  vendorCode: string
  factoryId: string
  factoryName: string
  title: string
  processType: string
  drawingCode: string
  drawingVersion: string
  watermarkEnabled: boolean
  qualityThreshold: string
  packagingSpec: string
  promisedDate: string
  dueDate: string
  status: string
  holdReason: string
  cancelReason: string
  version: number
  frozenVersionNo: number
  pendingReconfirm: boolean
  vendorConfirmedQty: number
  vendorPromisedDate: string
  vendorPriceNote: string
  vendorProcessCommitment: string
  vendorConfirmedAt: string
  firstResponseHours: number
  orderedTotal: number
  shippedTotal: number
  remainingTotal: number
  receivedOkTotal: number
  receivedNgTotal: number
  shortTotal: number
  pendingTotal: number
  createdBy: number
  createdAt: string
  updatedAt: string
  closedAt: string
}

export interface VendorRevisionRecord {
  id: string
  subOrderId: string
  vendorId: string
  vendorName: string
  revisionNo: number
  offeredQty: number
  promisedDate: string
  priceNote: string
  processCommitment: string
  drawingVersion: string
  status: string
  submittedBy: string
  createdAt: string
}

export interface ShipmentRecord {
  id: string
  shipmentNo: string
  subOrderId: string
  orderNo: string
  vendorId: string
  vendorName: string
  subOrderLineId: string
  partCode: string
  partName: string
  boxNo: string
  lotNo: string
  prodDate: string
  trackingNo: string
  carrier: string
  status: string
  shippedQty: number
  receivedOk: number
  receivedNg: number
  shortQty: number
  pendingQty: number
  overQty: number
  dispatchedAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface ReceiptRecord {
  id: string
  receiptNo: string
  subOrderId: string
  orderNo: string
  vendorId: string
  vendorName: string
  shipmentId: string
  shipmentNo: string
  subOrderLineId: string
  boxNo: string
  lotNo: string
  shippedQty: number
  receivedOk: number
  receivedNg: number
  shortQty: number
  overQty: number
  hasException: boolean
  exceptionType: string
  exceptionNote: string
  status: string
  receivedBy: number
  receivedByName: string
  receivedAt: string
  createdAt: string
}

export interface QualityFeedbackRecord {
  id: string
  feedbackNo: string
  subOrderId: string
  orderNo: string
  vendorId: string
  vendorName: string
  receiptId: string
  boxNo: string
  lotNo: string
  defectQty: number
  defectDesc: string
  severity: string
  disposition: string
  rectificationDueDate: string
  vendorResponse: string
  status: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface ChangeRequestRecord {
  id: string
  crNo: string
  subOrderId: string
  orderNo: string
  vendorId: string
  changeType: string
  oldDrawingVersion: string
  newDrawingVersion: string
  affectedLineIdsJson: string
  summary: string
  reason: string
  status: string
  requestedBy: number
  requestedByName: string
  reconfirmedBy: string
  reconfirmedAt: string
  createdAt: string
  updatedAt: string
}

export interface VendorGrantRecord {
  id: string
  subOrderId: string
  orderNo: string
  vendorId: string
  vendorName: string
  tokenPrefix: string
  scopeLevel: string
  watermarkText: string
  expiresAt: string
  revokedAt: string
  lastAccessedAt: string
  accessCount: number
  createdBy: number
  createdAt: string
  status: string
}

export interface VendorScorecard {
  vendorId: string
  vendorCode: string
  vendorName: string
  factoryName: string
  ratingGrade: string
  closedOrdersCount: number
  activeOrdersCount: number
  onTimeOrdersCount: number
  onTimeRatePct: number
  totalOrderedQty: number
  totalReceivedOk: number
  totalReceivedNg: number
  totalShortQty: number
  passRatePct: number
  shortageRatePct: number
  avgResponseHours: number
  compositeScore: number
  denominatorNote: string
  computedAt: string
}

export interface AttachmentRecord {
  id: string
  entityType: string
  entityId: string
  subOrderId: string
  vendorId: string
  drawingVersion: string
  filename: string
  mimeType: string
  sizeBytes: number
  sha256Hex: string
  watermarkRequired: boolean
  watermarkText: string
  uploadedBy: number
  createdAt: string
}

export interface AuditEventRecord {
  id: string
  entityType: string
  entityId: string
  subOrderId: string
  action: string
  actorId: number
  actorName: string
  actorRole: string
  payloadJson: string
  createdAt: string
}

export interface OutboxEventRecord {
  id: string
  topic: string
  aggregateId: string
  payloadJson: string
  status: string
  attempts: number
  lastError: string
  createdAt: string
  updatedAt: string
}

export interface SubOrderDetail {
  order: SubOrderRecord
  lines: Array<SubOrderLine>
  vendorRevisions: Array<VendorRevisionRecord>
  shipments: Array<ShipmentRecord>
  receipts: Array<ReceiptRecord>
  qualityFeedback: Array<QualityFeedbackRecord>
  changeRequests: Array<ChangeRequestRecord>
  attachments: Array<AttachmentRecord>
  shareGrants: Array<VendorGrantRecord>
  auditEvents: Array<AuditEventRecord>
}

export interface DashboardData {
  activeOrders: number
  closedOrders: number
  pendingReconfirm: number
  inTransitQty: number
  openReceiptExceptions: number
  openQualityIssues: number
  activeShortQty: number
  vendorCount: number
  scorecards: Array<VendorScorecard>
  computedAt: string
}

export interface PortalPayload {
  grantId: string
  scopeLevel: string
  watermarkText: string
  order: SubOrderRecord
  lines: Array<SubOrderLine>
  shipments: Array<ShipmentRecord>
  qualityFeedback: Array<QualityFeedbackRecord>
  changeRequests: Array<ChangeRequestRecord>
  attachments: Array<AttachmentRecord>
}
