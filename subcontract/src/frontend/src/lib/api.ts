import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AttachmentRecord,
  ChangeRequestRecord,
  DashboardData,
  OutboxEventRecord,
  PortalPayload,
  QualityFeedbackRecord,
  ReceiptRecord,
  ShipmentRecord,
  SubOrderDetail,
  SubOrderRecord,
  VendorGrantRecord,
  VendorRecord,
  VendorScorecard,
  AuthUser,
} from '@/lib/types'

const API_BASE = '/apps/subcontract/api'

function genIdemKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${rand}`
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    skipAuth?: boolean
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = {}

  if (!options.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers['Idempotency-Key'] = options.idempotencyKey ?? genIdemKey('sc')
  }

  let res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options.skipAuth) {
    invalidateAppTokenCache()
    const refreshed = await getAppTokenSafe()
    if (refreshed) {
      headers['Authorization'] = `Bearer ${refreshed}`
      res = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body:
          options.body !== undefined ? JSON.stringify(options.body) : undefined,
      })
    }
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = { message: text }
    }
  }

  if (!res.ok) {
    const msg =
      (parsed.message as string) ||
      (parsed.error as string) ||
      `HTTP ${res.status}`
    throw new Error(msg)
  }
  return parsed as T
}

export const api = {
  getMe: () => apiRequest<{ user: AuthUser; version: string }>('/me'),
  getDashboard: () => apiRequest<DashboardData>('/dashboard'),

  listVendors: (status?: string) => {
    const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''
    return apiRequest<{ items: Array<VendorRecord> }>(`/vendors${qs}`)
  },
  createVendor: (payload: Record<string, unknown>) =>
    apiRequest<{ vendor: VendorRecord }>('/vendors', {
      method: 'POST',
      body: payload,
    }),

  listSubOrders: (params: {
    orderNo?: string
    lotNo?: string
    status?: string
    vendorId?: string
  }) => {
    const sp = new URLSearchParams()
    if (params.orderNo) sp.set('orderNo', params.orderNo)
    if (params.lotNo) sp.set('lotNo', params.lotNo)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.vendorId && params.vendorId !== 'all')
      sp.set('vendorId', params.vendorId)
    const q = sp.toString()
    return apiRequest<{ items: Array<SubOrderRecord>; total: number }>(
      `/sub-orders${q ? `?${q}` : ''}`,
    )
  },
  getSubOrder: (id: string) =>
    apiRequest<SubOrderDetail>(`/sub-orders/${encodeURIComponent(id)}`),
  createSubOrder: (payload: Record<string, unknown>) =>
    apiRequest<{ order: SubOrderRecord }>('/sub-orders', {
      method: 'POST',
      body: payload,
    }),
  inviteSubOrder: (id: string, version: number, note: string) =>
    apiRequest<{ order: SubOrderRecord }>(
      `/sub-orders/${encodeURIComponent(id)}/invite`,
      { method: 'POST', body: { version, note } },
    ),
  confirmSubOrder: (id: string, payload: Record<string, unknown>) =>
    apiRequest<{ order: SubOrderRecord }>(
      `/sub-orders/${encodeURIComponent(id)}/confirm`,
      { method: 'POST', body: payload },
    ),
  createChangeRequest: (id: string, payload: Record<string, unknown>) =>
    apiRequest<{ changeRequest: ChangeRequestRecord }>(
      `/sub-orders/${encodeURIComponent(id)}/change-requests`,
      { method: 'POST', body: payload },
    ),
  transitionSubOrder: (
    id: string,
    action: 'hold' | 'resume' | 'cancel' | 'close',
    payload: { version: number; reason?: string },
  ) =>
    apiRequest<{ order: SubOrderRecord }>(
      `/sub-orders/${encodeURIComponent(id)}/${action}`,
      { method: 'POST', body: payload },
    ),

  listShipments: (params: {
    subOrderId?: string
    lotNo?: string
    status?: string
  }) => {
    const sp = new URLSearchParams()
    if (params.subOrderId) sp.set('subOrderId', params.subOrderId)
    if (params.lotNo) sp.set('lotNo', params.lotNo)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    const q = sp.toString()
    return apiRequest<{ items: Array<ShipmentRecord> }>(
      `/shipments${q ? `?${q}` : ''}`,
    )
  },
  createShipment: (payload: Record<string, unknown>) =>
    apiRequest<{ shipment: ShipmentRecord }>('/shipments', {
      method: 'POST',
      body: payload,
    }),
  dispatchShipment: (id: string, trackingNo: string, carrier: string) =>
    apiRequest<{ shipment: ShipmentRecord }>(
      `/shipments/${encodeURIComponent(id)}/dispatch`,
      { method: 'POST', body: { trackingNo, carrier } },
    ),

  listReceipts: (params: { subOrderId?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params.subOrderId) sp.set('subOrderId', params.subOrderId)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    const q = sp.toString()
    return apiRequest<{ items: Array<ReceiptRecord> }>(
      `/receipts${q ? `?${q}` : ''}`,
    )
  },
  createReceipt: (payload: Record<string, unknown>) =>
    apiRequest<{ receipt: ReceiptRecord; idempotentReplay: boolean }>(
      '/receipts',
      { method: 'POST', body: payload },
    ),
  updateReceiptException: (
    id: string,
    payload: { exceptionType?: string; exceptionNote?: string; resolve: boolean },
  ) =>
    apiRequest<{ receipt: ReceiptRecord }>(
      `/receipts/${encodeURIComponent(id)}/exception`,
      { method: 'POST', body: payload },
    ),

  listQualityFeedback: (params: { subOrderId?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params.subOrderId) sp.set('subOrderId', params.subOrderId)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    const q = sp.toString()
    return apiRequest<{ items: Array<QualityFeedbackRecord> }>(
      `/quality-feedback${q ? `?${q}` : ''}`,
    )
  },
  createQualityFeedback: (payload: Record<string, unknown>) =>
    apiRequest<{ feedback: QualityFeedbackRecord }>('/quality-feedback', {
      method: 'POST',
      body: payload,
    }),
  respondQualityFeedback: (
    id: string,
    payload: { vendorResponse: string; status: string },
  ) =>
    apiRequest<{ feedback: QualityFeedbackRecord }>(
      `/quality-feedback/${encodeURIComponent(id)}/respond`,
      { method: 'POST', body: payload },
    ),

  getScorecards: (vendorId?: string) => {
    const qs =
      vendorId && vendorId !== 'all'
        ? `?vendorId=${encodeURIComponent(vendorId)}`
        : ''
    return apiRequest<{
      items: Array<VendorScorecard>
      denominatorPolicy: string
    }>(`/vendor-scorecards${qs}`)
  },

  listShareGrants: (subOrderId?: string) => {
    const qs = subOrderId ? `?subOrderId=${encodeURIComponent(subOrderId)}` : ''
    return apiRequest<{ items: Array<VendorGrantRecord> }>(`/share-grants${qs}`)
  },
  createShareGrant: (payload: {
    subOrderId: string
    scopeLevel: string
    expiresInHours: number
    watermarkText?: string
  }) =>
    apiRequest<{
      grant: VendorGrantRecord
      token: string
      portalPath: string
    }>('/share-grants', { method: 'POST', body: payload }),
  revokeShareGrant: (id: string) =>
    apiRequest<{ grant: VendorGrantRecord }>(
      `/share-grants/${encodeURIComponent(id)}/revoke`,
      { method: 'POST', body: {} },
    ),

  uploadAttachment: (
    subOrderId: string,
    payload: {
      filename: string
      mimeType: string
      contentBase64: string
      entityType?: string
      watermarkRequired?: boolean
    },
  ) =>
    apiRequest<{ attachment: AttachmentRecord }>(
      `/sub-orders/${encodeURIComponent(subOrderId)}/attachments`,
      { method: 'POST', body: payload },
    ),
  fetchAttachmentBlobUrl: async (attachmentId: string): Promise<string> => {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`
    const res = await fetch(
      `${API_BASE}/attachments/${encodeURIComponent(attachmentId)}/download`,
      { headers },
    )
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  },

  exportOrdersCsvLink: (params: { status?: string; vendorId?: string }) => {
    const sp = new URLSearchParams({ mode: 'link' })
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.vendorId && params.vendorId !== 'all')
      sp.set('vendorId', params.vendorId)
    return apiRequest<{ downloadUrl: string; filename: string }>(
      `/exports/sub-orders?${sp.toString()}`,
    )
  },
  exportScorecardsCsvLink: () =>
    apiRequest<{ downloadUrl: string; filename: string }>(
      '/exports/scorecards?mode=link',
    ),

  listOutbox: () => apiRequest<{ items: Array<OutboxEventRecord> }>('/outbox'),
  retryOutbox: (id: string) =>
    apiRequest<{ event: OutboxEventRecord }>(
      `/outbox/${encodeURIComponent(id)}/retry`,
      { method: 'POST', body: {} },
    ),

  // Restricted external vendor portal (token-only, no Bearer required)
  getPortal: (token: string) =>
    apiRequest<PortalPayload>(`/portal/${encodeURIComponent(token)}`, {
      skipAuth: true,
    }),
  portalConfirm: (token: string, payload: Record<string, unknown>) =>
    apiRequest<{ order: SubOrderRecord }>(
      `/portal/${encodeURIComponent(token)}/confirm`,
      { method: 'POST', body: payload, skipAuth: true },
    ),
  portalShip: (token: string, payload: Record<string, unknown>) =>
    apiRequest<{ shipment: ShipmentRecord }>(
      `/portal/${encodeURIComponent(token)}/shipments`,
      { method: 'POST', body: payload, skipAuth: true },
    ),
}
