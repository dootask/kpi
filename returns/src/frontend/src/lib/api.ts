import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AnalyticsSummary,
  AuthUser,
  DashboardSummary,
  DepartmentLite,
  InspectionRecord,
  OrderRecord,
  OrderWithLines,
  ParcelRecord,
  PortalPayload,
  RefundPreviewResult,
  RefundReceiptRecord,
  ReplacementShipmentRecord,
  ReturnPolicy,
  RmaDetailPayload,
  RmaLineRecord,
  RmaRecord,
} from '@/lib/types'

const BASE = '/apps/returns'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function requestJson<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    portalSession?: string
    retried?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options?.portalSession) {
    headers['X-Portal-Session'] = options.portalSession
  } else {
    const tok = await getAppTokenSafe()
    if (tok) {
      headers['Authorization'] = `Bearer ${tok}`
    }
  }
  let bodyPayload: BodyInit | undefined
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    bodyPayload = JSON.stringify(options.body)
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: bodyPayload,
  })

  if (res.status === 401 && !options?.portalSession && !options?.retried) {
    invalidateAppTokenCache()
    return requestJson<T>(path, { ...options, retried: true })
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code ?? 'HTTP_ERROR'),
      String(parsed.message ?? parsed.error ?? `HTTP ${res.status}`),
    )
  }
  return parsed as T
}

export async function uploadFileApi(
  file: File,
  options?: { rmaId?: string; portalSession?: string },
): Promise<{ id: string; filename: string; mime: string; size: number; url: string }> {
  const form = new FormData()
  form.append('file', file, file.name)
  const headers: Record<string, string> = {}
  const endpoint = options?.portalSession
    ? '/api/portal/uploads'
    : `/api/uploads${options?.rmaId ? `?rmaId=${encodeURIComponent(options.rmaId)}` : ''}`

  if (options?.portalSession) {
    headers['X-Portal-Session'] = options.portalSession
  } else {
    const tok = await getAppTokenSafe()
    if (tok) headers['Authorization'] = `Bearer ${tok}`
  }
  const res = await fetch(`${BASE}${endpoint}`, {
    method: 'POST',
    headers,
    body: form,
  })
  const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code ?? 'UPLOAD_FAILED'),
      String(parsed.message ?? parsed.error ?? '上传失败'),
    )
  }
  return parsed as { id: string; filename: string; mime: string; size: number; url: string }
}

// ==================== Staff Workspace APIs ====================

export function fetchMeApi() {
  return requestJson<{
    user: AuthUser
    pendingBadgeCount: number
    version: string
  }>('/api/me')
}

export function fetchDashboardApi() {
  return requestJson<DashboardSummary>('/api/dashboard')
}

export function fetchDepartmentsApi() {
  return requestJson<{ departments: Array<DepartmentLite> }>('/api/departments')
}

export function fetchPoliciesApi() {
  return requestJson<{ policies: Array<ReturnPolicy> }>('/api/policies')
}

export function savePolicyApi(
  id: string | null,
  body: Partial<ReturnPolicy>,
) {
  return requestJson<ReturnPolicy>(
    id ? `/api/policies/${encodeURIComponent(id)}` : '/api/policies',
    { method: id ? 'PUT' : 'POST', body },
  )
}

export function fetchOrdersApi(q = '') {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''
  return requestJson<{ orders: Array<OrderWithLines> }>(`/api/orders${qs}`)
}

export function fetchOrderTemplateCsvApi() {
  return requestJson<{ downloadUrl: string; csv: string }>(
    '/api/orders/template-csv',
  )
}

export function importOrdersCsvApi(csv: string) {
  return requestJson<{
    importedOrders: number
    importedLines: number
    skippedOrders: number
    errors: Array<{ row: number; error: string }>
  }>('/api/orders/import-csv', { method: 'POST', body: { csv } })
}

export function issueOrderInviteApi(orderId: string, expiresAt?: string) {
  return requestJson<OrderRecord>(
    `/api/orders/${encodeURIComponent(orderId)}/invite`,
    { method: 'POST', body: { expiresAt: expiresAt || '2027-06-30' } },
  )
}

export function revokeOrderInviteApi(orderId: string) {
  return requestJson<OrderRecord>(
    `/api/orders/${encodeURIComponent(orderId)}/revoke-invite`,
    { method: 'POST' },
  )
}

export function fetchRmasApi(params?: { status?: string; q?: string }) {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const s = qs.toString()
  return requestJson<{ rmas: Array<RmaRecord> }>(`/api/rmas${s ? `?${s}` : ''}`)
}

export function fetchRmaDetailApi(rmaId: string) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}`,
  )
}

export function createRmaApi(body: Record<string, unknown>) {
  return requestJson<{ rma: RmaRecord; lines: Array<RmaLineRecord> }>(
    '/api/rmas',
    { method: 'POST', body },
  )
}

export function reviewRmaApi(
  rmaId: string,
  body: {
    decision: 'approve' | 'reject'
    reason: string
    returnAddress?: string
    expectedParcelCount?: number
  },
) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}/review`,
    { method: 'POST', body },
  )
}

export function cancelRmaApi(rmaId: string, reason: string) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}/cancel`,
    { method: 'POST', body: { reason } },
  )
}

export function reopenRmaApi(rmaId: string, reason: string) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}/reopen`,
    { method: 'POST', body: { reason } },
  )
}

export function updateRmaLogisticsApi(
  rmaId: string,
  body: { carrier: string; trackingNo: string; expectedParcelCount?: number },
) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}/logistics`,
    { method: 'POST', body },
  )
}

export function assignRmaApi(
  rmaId: string,
  body: {
    assignedToId: number
    assignedToName: string
    warehouseDeptId: number
    warehouseDeptName: string
    internalNotes: string
  },
) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}/assign`,
    { method: 'POST', body },
  )
}

export function linkRmaTaskApi(
  rmaId: string,
  taskId: number,
  taskTitle: string,
) {
  return requestJson<RmaDetailPayload>(
    `/api/rmas/${encodeURIComponent(rmaId)}/link-task`,
    { method: 'POST', body: { taskId, taskTitle } },
  )
}

export function fetchParcelsApi(params?: { rmaId?: string; unauthorized?: boolean }) {
  const qs = new URLSearchParams()
  if (params?.rmaId) qs.set('rmaId', params.rmaId)
  if (params?.unauthorized) qs.set('unauthorized', '1')
  const s = qs.toString()
  return requestJson<{ parcels: Array<ParcelRecord> }>(
    `/api/parcels${s ? `?${s}` : ''}`,
  )
}

export function registerParcelApi(body: {
  rmaId: string
  carrier: string
  trackingNo: string
  expectedQty: number
  notes?: string
}) {
  return requestJson<ParcelRecord>('/api/parcels', { method: 'POST', body })
}

export function receiveParcelApi(
  parcelIdOrTracking: string,
  body?: { receivedQty?: number; notes?: string },
) {
  return requestJson<ParcelRecord>(
    `/api/parcels/${encodeURIComponent(parcelIdOrTracking)}/receive`,
    { method: 'POST', body: body ?? {} },
  )
}

export function createUnauthorizedParcelApi(body: {
  carrier: string
  trackingNo: string
  receivedQty: number
  notes: string
}) {
  return requestJson<ParcelRecord>('/api/parcels/unauthorized', {
    method: 'POST',
    body,
  })
}

export function matchUnauthorizedParcelApi(parcelId: string, rmaId: string) {
  return requestJson<ParcelRecord>(
    `/api/parcels/${encodeURIComponent(parcelId)}/match`,
    { method: 'POST', body: { rmaId } },
  )
}

export function fetchInspectionsApi(rmaId = '') {
  const qs = rmaId ? `?rmaId=${encodeURIComponent(rmaId)}` : ''
  return requestJson<{ inspections: Array<InspectionRecord> }>(
    `/api/inspections${qs}`,
  )
}

export function recordInspectionApi(body: Record<string, unknown>) {
  return requestJson<InspectionRecord>('/api/inspections', {
    method: 'POST',
    body,
  })
}

export function adjudicateInspectionApi(
  inspectionId: string,
  body: { approvedPassedQty: number; disposition: string; decisionNote: string },
) {
  return requestJson<InspectionRecord>(
    `/api/inspections/${encodeURIComponent(inspectionId)}/adjudicate`,
    { method: 'POST', body },
  )
}

export function previewRefundApi(body: {
  rmaId: string
  scope?: 'inspected_only' | 'full'
  includeShipping?: boolean
}) {
  return requestJson<RefundPreviewResult>('/api/refunds/preview', {
    method: 'POST',
    body,
  })
}

export function fetchRefundReceiptsApi() {
  return requestJson<{ receipts: Array<RefundReceiptRecord> }>(
    '/api/refunds/receipts',
  )
}

export function recordRefundReceiptApi(body: {
  rmaId: string
  rmaLineId?: string
  scope: 'inspected_only' | 'full'
  receiptNo: string
  channel: string
  itemAmountCents: number
  shippingAmountCents: number
  paidAt?: string
  note?: string
}) {
  return requestJson<RefundReceiptRecord>('/api/refunds/receipts', {
    method: 'POST',
    body,
  })
}

export function fetchReplacementsApi() {
  return requestJson<{ replacements: Array<ReplacementShipmentRecord> }>(
    '/api/replacements',
  )
}

export function shipReplacementApi(body: {
  rmaLineId: string
  carrier: string
  trackingNo: string
  deliveryRef?: string
  replacementSku?: string
  replacementVariant?: string
  note?: string
}) {
  return requestJson<ReplacementShipmentRecord>('/api/replacements', {
    method: 'POST',
    body,
  })
}

export function deliverReplacementApi(replacementId: string) {
  return requestJson<ReplacementShipmentRecord>(
    `/api/replacements/${encodeURIComponent(replacementId)}/deliver`,
    { method: 'POST' },
  )
}

export function convertExchangeToRefundApi(rmaLineId: string, reason: string) {
  return requestJson<{ rmaLine: RmaLineRecord }>(
    `/api/rma-lines/${encodeURIComponent(rmaLineId)}/convert-to-refund`,
    { method: 'POST', body: { reason } },
  )
}

export function fetchAnalyticsApi() {
  return requestJson<AnalyticsSummary>('/api/analytics')
}

export function exportInspectionsCsvApi() {
  return requestJson<{ downloadUrl: string }>('/api/exports/inspections')
}

export function exportInventoryMovesCsvApi() {
  return requestJson<{ downloadUrl: string }>('/api/exports/inventory-moves')
}

// ==================== Public Portal APIs ====================

export function portalLookupApi(orderNo: string, verifyCode: string) {
  return requestJson<PortalPayload>('/api/portal/lookup', {
    method: 'POST',
    body: { orderNo, verifyCode },
    portalSession: 'anonymous',
  })
}

export function portalExchangeInviteApi(token: string) {
  return requestJson<PortalPayload>(
    `/api/portal/invite/${encodeURIComponent(token)}`,
    {
      method: 'POST',
      portalSession: 'anonymous',
    },
  )
}

export function portalFetchSessionApi(sessionToken: string) {
  return requestJson<PortalPayload>('/api/portal/session', {
    portalSession: sessionToken,
  })
}

export function portalCreateRmaApi(
  sessionToken: string,
  body: Record<string, unknown>,
) {
  return requestJson<{ rma: RmaRecord; lines: Array<RmaLineRecord> }>(
    '/api/portal/rmas',
    {
      method: 'POST',
      body,
      portalSession: sessionToken,
    },
  )
}

export function portalUpdateLogisticsApi(
  sessionToken: string,
  rmaId: string,
  body: { carrier: string; trackingNo: string; expectedParcelCount?: number },
) {
  return requestJson<RmaRecord>(
    `/api/portal/rmas/${encodeURIComponent(rmaId)}/logistics`,
    {
      method: 'POST',
      body,
      portalSession: sessionToken,
    },
  )
}
