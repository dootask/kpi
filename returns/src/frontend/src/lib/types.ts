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
  isSupport: boolean
  isWarehouse: boolean
  isFinance: boolean
  isQc: boolean
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  memberCount: number
}

export interface ReturnPolicy {
  id: string
  name: string
  version: number
  isActive: boolean
  channel: string
  skuPattern: string
  category: string
  returnWindowDays: number
  exchangeWindowDays: number
  nonReturnable: boolean
  requireGiftReturn: boolean
  bundleRule: 'all_or_nothing' | 'partial_allowed' | string
  requireSerial: boolean
  requirePhotoEvidence: boolean
  shippingPayer: 'merchant' | 'customer' | 'quality_merchant' | string
  maxShippingRefundCents: number
  photoRetentionDays: number
  notes: string
  createdAt: string
  updatedAt: string
}

export interface OrderRecord {
  id: string
  orderNo: string
  channel: string
  customerName: string
  customerContact?: string
  verifyCodeHint?: string
  inviteToken?: string
  inviteExpiresAt?: string
  inviteRevoked?: boolean
  shippingPaidCents: number
  shippingRefundedCents: number
  currency: string
  deliveredAt: string
  status: string
  warehouseDeptId?: number
  warehouseDeptName?: string
  notes?: string
  createdAt: string
}

export interface OrderLineRecord {
  id: string
  orderId: string
  orderNo: string
  lineNo: number
  sku: string
  itemName: string
  variant: string
  category: string
  isGift: boolean
  bundleGroup: string
  serialRequired: boolean
  serialNumbers: string
  fulfilledQty: number
  grossCents: number
  discountCents: number
  netPaidCents: number
  settledQty: number
  inFlightQty: number
  eligibleQty: number
  refundedCents: number
  remainingRefundCapCents: number
  createdAt: string
}

export interface OrderWithLines {
  order: OrderRecord
  lines: Array<OrderLineRecord>
}

export type RmaStatus =
  | 'pending_review'
  | 'awaiting_return'
  | 'partially_received'
  | 'received'
  | 'inspecting'
  | 'pending_refund'
  | 'pending_replacement'
  | 'disputed'
  | 'completed'
  | 'rejected'
  | 'cancelled'

export interface RmaRecord {
  id: string
  rmaNo: string
  orderId: string
  orderNo: string
  status: RmaStatus | string
  requestType: 'return_refund' | 'exchange' | string
  reasonCode: string
  reasonDetail: string
  exceptionOverride?: boolean
  exceptionReason?: string
  returnAddress: string
  carrier: string
  trackingNo: string
  expectedParcelCount: number
  receivedParcelCount: number
  assignedToId?: number
  assignedToName?: string
  warehouseDeptId?: number
  warehouseDeptName?: string
  internalNotes?: string
  customerName: string
  customerContact?: string
  source: string
  reopenCount?: number
  reopenReason?: string
  evidenceFiles: Array<string>
  linkedTaskId?: number
  linkedTaskTitle?: string
  totalRequestedQty: number
  totalReceivedQty: number
  totalInspectedQty: number
  totalPassedQty: number
  totalRefundCapCents: number
  totalRefundedCents: number
  createdBy?: number
  createdAt: string
  updatedAt: string
  version?: number
}

export interface RmaLineRecord {
  id: string
  rmaId: string
  orderLineId: string
  sku: string
  itemName: string
  variant: string
  requestedQty: number
  receivedQty: number
  inspectedQty: number
  passedQty: number
  discrepancyQty: number
  remedyType: 'refund' | 'exchange' | string
  exchangeSku: string
  exchangeVariant: string
  exchangePriceDiffCents: number
  allocatedRefundCapCents: number
  refundedCents: number
  disposition: string
  remedyLockedMode: 'none' | 'refund' | 'exchange' | string
  serialNo: string
  lineStatus: string
  createdAt: string
  updatedAt: string
}

export interface ParcelRecord {
  id: string
  rmaId: string
  rmaNo: string
  parcelNo: string
  carrier: string
  trackingNo: string
  isUnauthorized: boolean
  stagingStatus: string
  expectedQty: number
  receivedQty: number
  scannedBy: number
  scannedByName: string
  receivedAt: string
  notes: string
  createdAt: string
}

export interface InspectionRecord {
  id: string
  rmaId: string
  rmaNo: string
  rmaLineId: string
  sku: string
  itemName: string
  parcelId: string
  inspectorId: number
  inspectorName: string
  expectedQty: number
  actualQty: number
  passedQty: number
  missingQty: number
  wrongItemQty: number
  damagedQty: number
  quarantineBin: string
  conditionGrade: string
  disposition: string
  rejectProofNote: string
  rejectProofFiles: Array<string>
  qcStatus: string
  qcDecisionNote: string
  qcBy: number
  qcByName: string
  qcAt: string
  notes: string
  createdAt: string
}

export interface RefundReceiptRecord {
  id: string
  rmaId: string
  rmaNo: string
  rmaLineId: string
  remedyId: string
  receiptNo: string
  channel: string
  itemAmountCents: number
  shippingAmountCents: number
  totalAmountCents: number
  currency: string
  paidAt: string
  operatorId: number
  operatorName: string
  note: string
  createdAt: string
}

export interface ReplacementShipmentRecord {
  id: string
  rmaId: string
  rmaNo: string
  rmaLineId: string
  remedyId: string
  replacementSku: string
  replacementVariant: string
  qty: number
  carrier: string
  trackingNo: string
  deliveryRef: string
  status: string
  shippedAt: string
  deliveredAt: string
  operatorId: number
  operatorName: string
  note: string
  createdAt: string
}

export interface AuditEventRecord {
  id: string
  entityType: string
  entityId: string
  action: string
  actorId?: number
  actorName?: string
  beforeState: string
  afterState: string
  reason?: string
  createdAt: string
}

export interface RefundPreviewLine {
  rmaLineId: string
  orderLineId: string
  sku: string
  itemName: string
  requestedQty: number
  inspectedQty: number
  passedQty: number
  remedyType: string
  remedyLockedMode: string
  allocatedCapCents: number
  inspectedEligibleCapCents: number
  alreadyRefundedCents: number
  refundableNowCents: number
  blockedReason: string
}

export interface RefundPreviewResult {
  rmaId: string
  rmaNo: string
  orderNo: string
  scope: string
  canFullRefund: boolean
  fullRefundBlockReason: string
  expectedParcelCount: number
  receivedParcelCount: number
  itemRefundCents: number
  shippingRefundCapCents: number
  shippingRefundCents: number
  totalRefundCents: number
  alreadyRefundedCents: number
  orderRemainingNetCents: number
  lines: Array<RefundPreviewLine>
}

export interface RmaDetailPayload {
  rma: RmaRecord
  order: OrderRecord | null
  lines: Array<RmaLineRecord>
  parcels: Array<ParcelRecord>
  inspections: Array<InspectionRecord>
  refundReceipts: Array<RefundReceiptRecord>
  replacements: Array<ReplacementShipmentRecord>
  refundPreview: RefundPreviewResult
  timeline: Array<AuditEventRecord>
}

export interface DashboardSummary {
  totalRmas: number
  pendingReview: number
  awaitingReturn: number
  warehousePending: number
  settlementPending: number
  disputed: number
  completed: number
  unauthorizedStaging: number
  totalRefundedCents: number
}

export interface AnalyticsSummary {
  byReason: Array<{ reasonCode: string; count: number }>
  bySku: Array<{
    sku: string
    itemName: string
    fulfilledQty: number
    returnedQty: number
    returnRateBps: number
    refundedCents: number
  }>
  byDisposition: Array<{ disposition: string; qty: number }>
  completedCount: number
  avgTurnaroundHours: number
  sampleScopeNote: string
}

export interface PortalPayload {
  sessionToken?: string
  order: OrderRecord
  lines: Array<OrderLineRecord>
  rmas: Array<{
    rma: RmaRecord
    lines: Array<RmaLineRecord>
    parcels: Array<ParcelRecord>
    timeline: Array<AuditEventRecord>
  }>
}

export function formatCents(cents: number, symbol = '¥'): string {
  const n = Number.isFinite(cents) ? cents : 0
  const neg = n < 0
  const abs = Math.abs(Math.round(n))
  const yuan = Math.floor(abs / 100)
  const rem = abs % 100
  const formatted = `${yuan.toLocaleString('en-US')}.${rem < 10 ? `0${rem}` : rem}`
  return `${neg ? '-' : ''}${symbol}${formatted}`
}

export function formatRateBps(bps: number): string {
  if (!Number.isFinite(bps)) return '—'
  return `${(bps / 100).toFixed(1)}%`
}

export function formatShortTime(iso: string): string {
  if (!iso) return '—'
  return iso.replace('T', ' ').slice(0, 16)
}
