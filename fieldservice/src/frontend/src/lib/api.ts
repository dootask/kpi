import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  Attachment,
  CSVImportResult,
  DashboardData,
  MeResponse,
  OfflineQueuedEvent,
  OfflineSyncResult,
  OrderDetail,
  PublicShareView,
  ServiceOrder,
  ServiceReport,
  ShareLink,
  SLAMetrics,
} from '@/lib/types'

const BASE = '/apps/fieldservice/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { publicRoute?: boolean } = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  if (!options.publicRoute) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  let res = await fetch(`${BASE}${path}`, { ...options, headers })
  if (res.status === 401 && !options.publicRoute) {
    invalidateAppTokenCache()
    const freshToken = await getAppTokenSafe()
    if (freshToken) {
      headers.set('Authorization', `Bearer ${freshToken}`)
      res = await fetch(`${BASE}${path}`, { ...options, headers })
    }
  }

  if (!res.ok) {
    let code = 'http_error'
    let msg = `HTTP ${res.status}`
    try {
      const data = await res.json()
      if (data?.error) {
        code = data.error.code || code
        msg = data.error.message || msg
      }
    } catch {
      // keep default
    }
    throw new ApiError(res.status, code, msg)
  }
  return (await res.json()) as T
}

export function fetchMe(): Promise<MeResponse> {
  return request<MeResponse>('/me')
}

export function fetchDashboard(): Promise<DashboardData> {
  return request<DashboardData>('/dashboard')
}

export interface OrderQueryParams {
  customer?: string
  site?: string
  skill?: string
  status?: string
  serviceType?: string
  techId?: number
  from?: string
  to?: string
  page?: number
  pageSize?: number
}

export function fetchOrders(
  params: OrderQueryParams = {},
): Promise<{ items: ServiceOrder[]; total: number; page: number; pageSize: number }> {
  const sp = new URLSearchParams()
  if (params.customer) sp.set('customer', params.customer)
  if (params.site) sp.set('site', params.site)
  if (params.skill) sp.set('skill', params.skill)
  if (params.status && params.status !== 'all') sp.set('status', params.status)
  if (params.serviceType && params.serviceType !== 'all') {
    sp.set('serviceType', params.serviceType)
  }
  if (params.techId) sp.set('techId', String(params.techId))
  if (params.from) sp.set('from', params.from)
  if (params.to) sp.set('to', params.to)
  if (params.page) sp.set('page', String(params.page))
  if (params.pageSize) sp.set('pageSize', String(params.pageSize))
  const qs = sp.toString()
  return request(`/service-orders${qs ? `?${qs}` : ''}`)
}

export function fetchOrderDetail(id: string): Promise<OrderDetail> {
  return request<OrderDetail>(`/service-orders/${encodeURIComponent(id)}`)
}

export function createServiceOrder(
  payload: Record<string, unknown>,
  idemKey?: string,
): Promise<OrderDetail> {
  return request<OrderDetail>('/service-orders', {
    method: 'POST',
    headers: idemKey ? { 'Idempotency-Key': idemKey } : undefined,
    body: JSON.stringify(payload),
  })
}

export function assignServiceOrder(
  orderId: string,
  payload: {
    taskId?: string
    techId: number
    techName: string
    reassignReason?: string
    scheduledStartAt?: string
    scheduledEndAt?: string
    expectedVersion?: number
  },
): Promise<OrderDetail> {
  return request<OrderDetail>(
    `/service-orders/${encodeURIComponent(orderId)}/assign`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function departTask(
  taskId: string,
  payload: Record<string, unknown>,
): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/depart`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function arriveTask(
  taskId: string,
  payload: Record<string, unknown>,
): Promise<{ deduplicated: boolean; detail: OrderDetail }> {
  return request(`/tasks/${encodeURIComponent(taskId)}/arrive`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function submitChecklist(
  taskId: string,
  payload: Record<string, unknown>,
): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/checklist`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function recordMaterials(
  taskId: string,
  items: Array<Record<string, unknown>>,
): Promise<{ detail: OrderDetail; pendingApprovals: string[] }> {
  return request(`/tasks/${encodeURIComponent(taskId)}/materials`, {
    method: 'POST',
    body: JSON.stringify({ items }),
  })
}

export function approveExtraMaterial(
  taskId: string,
  materialId: string,
  approve: boolean,
  notes: string,
): Promise<OrderDetail> {
  return request<OrderDetail>(
    `/tasks/${encodeURIComponent(taskId)}/materials/${encodeURIComponent(materialId)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({ approve, notes }),
    },
  )
}

export function signoffTask(
  taskId: string,
  payload: Record<string, unknown>,
): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/signoff`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function completeTask(
  taskId: string,
  payload: Record<string, unknown>,
): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/complete`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function createRevisitTask(
  taskId: string,
  payload: { reason: string; techId?: number; techName?: string },
): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/revisit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function cancelTask(taskId: string, reason: string): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export function muteTaskSla(taskId: string, hours = 4): Promise<OrderDetail> {
  return request<OrderDetail>(`/tasks/${encodeURIComponent(taskId)}/mute-sla`, {
    method: 'POST',
    body: JSON.stringify({ hours }),
  })
}

export function uploadTaskAttachment(
  taskId: string,
  file: File,
  category: string,
): Promise<Attachment> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('category', category)
  return request<Attachment>(`/tasks/${encodeURIComponent(taskId)}/attachments`, {
    method: 'POST',
    body: fd,
  })
}

export function createShareLink(
  taskId: string,
  enabled: boolean,
  expireHours = 72,
): Promise<ShareLink> {
  return request<ShareLink>(`/tasks/${encodeURIComponent(taskId)}/share-links`, {
    method: 'POST',
    body: JSON.stringify({ enabled, expireHours }),
  })
}

export function toggleShareLink(token: string, enabled: boolean): Promise<ShareLink> {
  return request<ShareLink>(`/share-links/${encodeURIComponent(token)}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  })
}

export function fetchPublicShare(token: string): Promise<PublicShareView> {
  return request<PublicShareView>(`/public/share/${encodeURIComponent(token)}`, {
    publicRoute: true,
  })
}

export function fetchReports(): Promise<{ items: ServiceReport[] }> {
  return request('/reports')
}

export function reviseReport(
  reportId: string,
  revisionReason: string,
  summary: string,
): Promise<ServiceReport> {
  return request<ServiceReport>(
    `/reports/${encodeURIComponent(reportId)}/revise`,
    {
      method: 'POST',
      body: JSON.stringify({ revisionReason, summary }),
    },
  )
}

export async function downloadReportPdf(reportId: string, filename: string): Promise<void> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${BASE}/reports/${encodeURIComponent(reportId)}/pdf`, {
    headers,
  })
  if (!res.ok) throw new Error(`PDF download failed (${res.status})`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function downloadOrdersCsv(params: OrderQueryParams = {}): Promise<void> {
  const sp = new URLSearchParams()
  if (params.customer) sp.set('customer', params.customer)
  if (params.site) sp.set('site', params.site)
  if (params.skill) sp.set('skill', params.skill)
  if (params.status && params.status !== 'all') sp.set('status', params.status)
  if (params.serviceType && params.serviceType !== 'all') {
    sp.set('serviceType', params.serviceType)
  }
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const qs = sp.toString()
  const res = await fetch(`${BASE}/service-orders/export${qs ? `?${qs}` : ''}`, {
    headers,
  })
  if (!res.ok) throw new Error(`Export failed (${res.status})`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'fieldservice-orders.csv'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function importOrdersCsv(csv: string, dryRun: boolean): Promise<CSVImportResult> {
  return request<CSVImportResult>('/service-orders/import', {
    method: 'POST',
    body: JSON.stringify({ csv, dryRun }),
  })
}

export function fetchSlaMetrics(
  params: { customer?: string; site?: string } = {},
): Promise<SLAMetrics> {
  const sp = new URLSearchParams()
  if (params.customer) sp.set('customer', params.customer)
  if (params.site) sp.set('site', params.site)
  const qs = sp.toString()
  return request<SLAMetrics>(`/sla-metrics${qs ? `?${qs}` : ''}`)
}

export function syncOfflineQueue(
  deviceId: string,
  events: OfflineQueuedEvent[],
): Promise<OfflineSyncResult> {
  return request<OfflineSyncResult>('/offline/sync', {
    method: 'POST',
    body: JSON.stringify({ deviceId, events }),
  })
}

export function aiDraftChecklist(
  equipmentCode: string,
  serviceType: string,
): Promise<{
  mode: string
  historicalFaults: string[]
  suggestedItems: Array<{ code: string; label: string; itemType: string; unit: string }>
  policyNotice: string
}> {
  return request('/ai/checklist-draft', {
    method: 'POST',
    body: JSON.stringify({ equipmentCode, serviceType }),
  })
}

// Local weak-network offline queue storage
const OFFLINE_KEY = 'fs_offline_queue_v1'
const DEVICE_KEY = 'fs_device_id_v1'

export function getLocalDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = `field-dev-${Math.random().toString(36).slice(2, 8)}`
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'field-dev-web'
  }
}

export function loadOfflineQueue(): OfflineQueuedEvent[] {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveOfflineQueue(events: OfflineQueuedEvent[]): void {
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(events))
  } catch {
    // ignore storage quota
  }
}

export function enqueueOfflineEvent(
  ev: Omit<OfflineQueuedEvent, 'deviceSeq'>,
): OfflineQueuedEvent[] {
  const list = loadOfflineQueue()
  const maxSeq = list.reduce((m, x) => Math.max(m, x.deviceSeq), 0)
  const next: OfflineQueuedEvent[] = [...list, { ...ev, deviceSeq: maxSeq + 1 }]
  saveOfflineQueue(next)
  return next
}
