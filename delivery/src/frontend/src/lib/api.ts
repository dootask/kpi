import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import { getAppLocale } from '@/lib/i18n'
import type {
  AddressTemplate,
  AnalyticsData,
  AuditLog,
  AuthUser,
  DashboardData,
  DeliveryRoute,
  DeliveryStop,
  DepartmentLite,
  DispatchReassignment,
  PodFile,
  PodSubmitPayload,
  ReturnHandoff,
  ShareGrant,
  SingleStopPod,
  UnclearedExceptionItem,
} from '@/lib/types'

const BASE = '/apps/delivery'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function req<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    auth?: boolean
    retried?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options?.auth !== false) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }
  let body: BodyInit | undefined
  if (options?.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body,
  })

  if (res.status === 401 && options?.auth !== false && !options?.retried) {
    invalidateAppTokenCache()
    return req<T>(path, { ...options, retried: true })
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const code = String(data.code ?? 'HTTP_ERROR')
    const fallback =
      getAppLocale() === 'en'
        ? `Request failed (${res.status})`
        : `请求失败 (${res.status})`
    const msg = String(data.message ?? data.error ?? fallback)
    throw new ApiError(res.status, code, msg)
  }
  return data as T
}

export const api = {
  getMe: () =>
    req<{ user: AuthUser; pendingBadgeCount: number; version: string }>('/api/me'),

  getDashboard: (date = '') =>
    req<DashboardData>(
      `/api/dashboard${date ? `?date=${encodeURIComponent(date)}` : ''}`,
    ),

  listRoutes: (params?: { date?: string; status?: string }) => {
    const qs = new URLSearchParams()
    if (params?.date) qs.set('date', params.date)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    const s = qs.toString()
    return req<{ routes: Array<DeliveryRoute> }>(`/api/routes${s ? `?${s}` : ''}`)
  },

  getRoute: (id: string) =>
    req<{ route: DeliveryRoute }>(`/api/routes/${encodeURIComponent(id)}`),

  createRoute: (payload: {
    title: string
    routeDate: string
    depotDepartmentId?: number
    depotName: string
    zone: string
    driverUserId: number
    driverName: string
    vehicleNo: string
    notes: string
    status?: string
    isTemplate?: boolean
    templateName?: string
  }) => req<{ route: DeliveryRoute }>('/api/routes', { method: 'POST', body: payload }),

  dispatchRoute: (
    routeId: string,
    payload: { driverUserId: number; driverName: string; vehicleNo: string },
  ) =>
    req<{ route: DeliveryRoute }>(
      `/api/routes/${encodeURIComponent(routeId)}/dispatch`,
      { method: 'POST', body: payload },
    ),

  reassignRoute: (
    routeId: string,
    payload: {
      driverUserId: number
      driverName: string
      vehicleNo?: string
      reason: string
    },
  ) =>
    req<{ route: DeliveryRoute; reassignment: DispatchReassignment }>(
      `/api/routes/${encodeURIComponent(routeId)}/reassign`,
      { method: 'POST', body: payload },
    ),

  reorderRouteStops: (routeId: string, stopIds: Array<string>) =>
    req<{ route: DeliveryRoute }>(
      `/api/routes/${encodeURIComponent(routeId)}/reorder`,
      { method: 'POST', body: { stopIds } },
    ),

  cloneRoute: (routeId: string, payload: { routeDate: string; title?: string }) =>
    req<{ route: DeliveryRoute }>(
      `/api/routes/${encodeURIComponent(routeId)}/clone`,
      { method: 'POST', body: payload },
    ),

  closeRoute: (routeId: string) =>
    req<{ route: DeliveryRoute }>(
      `/api/routes/${encodeURIComponent(routeId)}/close`,
      { method: 'POST' },
    ),

  addStop: (
    routeId: string,
    payload: {
      customerName: string
      contactName: string
      contactPhone: string
      address: string
      zone: string
      timeWindowStart: string
      timeWindowEnd: string
      orderNo: string
      amountCents: number
      splitSeq: number
      notes: string
      lines: Array<{
        sku: string
        itemName: string
        unit: string
        unitPriceCents: number
        dispatchedQty: number
      }>
    },
  ) =>
    req<{ stop: DeliveryStop }>(
      `/api/routes/${encodeURIComponent(routeId)}/stops`,
      { method: 'POST', body: payload },
    ),

  getStop: (stopId: string) =>
    req<{ stop: DeliveryStop; files: Array<PodFile> }>(
      `/api/stops/${encodeURIComponent(stopId)}`,
    ),

  getStopPod: (stopId: string) =>
    req<{ pod: SingleStopPod }>(`/api/stops/${encodeURIComponent(stopId)}/pod`),

  reassignStop: (
    stopId: string,
    payload: { driverUserId: number; driverName: string; reason: string },
  ) =>
    req<{ stop: DeliveryStop; reassignment: DispatchReassignment }>(
      `/api/stops/${encodeURIComponent(stopId)}/reassign`,
      { method: 'POST', body: payload },
    ),

  loadScanStop: (stopId: string, scanCode: string) =>
    req<{ stop: DeliveryStop }>(
      `/api/stops/${encodeURIComponent(stopId)}/load-scan`,
      { method: 'POST', body: { scanCode } },
    ),

  arriveStop: (stopId: string) =>
    req<{ stop: DeliveryStop }>(
      `/api/stops/${encodeURIComponent(stopId)}/arrive`,
      { method: 'POST' },
    ),

  submitPod: (stopId: string, payload: PodSubmitPayload) =>
    req<{ stop: DeliveryStop; idempotent: boolean }>(
      `/api/stops/${encodeURIComponent(stopId)}/pod`,
      { method: 'POST', body: payload },
    ),

  scheduleRedelivery: (stopId: string, targetRouteId: string) =>
    req<{ stop: DeliveryStop }>(
      `/api/stops/${encodeURIComponent(stopId)}/redeliver`,
      { method: 'POST', body: { targetRouteId } },
    ),

  appendAmendment: (
    stopId: string,
    payload: {
      reason: string
      lines: PodSubmitPayload['lines']
    },
  ) =>
    req<{ stop: DeliveryStop }>(
      `/api/stops/${encodeURIComponent(stopId)}/amendment`,
      { method: 'POST', body: payload },
    ),

  listUnclearedExceptions: () =>
    req<{ items: Array<UnclearedExceptionItem> }>('/api/returns/uncleared'),

  listReturnHandoffs: () =>
    req<{ handoffs: Array<ReturnHandoff> }>('/api/returns/handoffs'),

  recordReturnHandoff: (payload: {
    lineId: string
    qty: number
    condition: string
    scanCode: string
    reason: string
  }) =>
    req<{ handoff: ReturnHandoff; stop: DeliveryStop }>('/api/returns/handoff', {
      method: 'POST',
      body: payload,
    }),

  exportReturnsCsv: () =>
    req<{ filename: string; count: number; downloadUrl: string; csv: string }>(
      '/api/returns/export',
      { method: 'POST' },
    ),

  resolveLineLoss: (
    lineId: string,
    payload: { qty: number; resolution: string; note: string },
  ) =>
    req<{ stop: DeliveryStop }>(
      `/api/lines/${encodeURIComponent(lineId)}/resolve-loss`,
      { method: 'POST', body: payload },
    ),

  importCsv: (payload: { routeId: string; csvText: string; commit: boolean }) =>
    req<{
      committed: boolean
      totalRows: number
      validCount: number
      errorCount: number
      createdStops: number
      errors: Array<{ row: number; reason: string }>
      preview: Array<{
        customerName: string
        orderNo: string
        sku: string
        itemName: string
        qty: number
        address: string
      }>
    }>('/api/import/csv', { method: 'POST', body: payload }),

  listPods: () => req<{ pods: Array<SingleStopPod> }>('/api/pods'),

  listShares: (stopId: string) =>
    req<{ shares: Array<ShareGrant> }>(
      `/api/stops/${encodeURIComponent(stopId)}/shares`,
    ),

  createShare: (
    stopId: string,
    payload: { ttlHours: number; maxUses: number; verifyCode?: string },
  ) =>
    req<{ share: ShareGrant; token: string }>(
      `/api/stops/${encodeURIComponent(stopId)}/share`,
      { method: 'POST', body: payload },
    ),

  revokeShare: (shareId: string) =>
    req<{ revoked: boolean }>(
      `/api/shares/${encodeURIComponent(shareId)}/revoke`,
      { method: 'POST' },
    ),

  listTemplates: () =>
    req<{ templates: Array<AddressTemplate> }>('/api/templates'),

  listReassignments: () =>
    req<{ reassignments: Array<DispatchReassignment> }>('/api/reassignments'),

  linkReassignmentTask: (
    reassignmentId: string,
    taskId: number,
    taskTitle: string,
  ) =>
    req<{ linked: boolean }>(
      `/api/reassignments/${encodeURIComponent(reassignmentId)}/task`,
      { method: 'POST', body: { taskId, taskTitle } },
    ),

  getAnalytics: () => req<AnalyticsData>('/api/analytics'),
  listAuditLogs: () => req<{ logs: Array<AuditLog> }>('/api/audit-logs'),
  getDepartments: () =>
    req<{ departments: Array<DepartmentLite> }>('/api/departments'),

  uploadPhoto: (file: File, stopId: string, routeId: string) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('stopId', stopId)
    fd.append('routeId', routeId)
    fd.append('fileKind', 'photo')
    return req<{ file: PodFile }>('/api/uploads', { method: 'POST', body: fd })
  },

  // Public unauthenticated endpoints for customer POD portal
  getPublicPod: (token: string) =>
    req<{
      pod: SingleStopPod
      expiresAt: string
      canSign: boolean
      requiresVerifyCode: boolean
    }>(`/api/public/pod/${encodeURIComponent(token)}`, { auth: false }),

  submitPublicPod: (
    token: string,
    payload: PodSubmitPayload & { verifyCode: string },
  ) =>
    req<{ pod: SingleStopPod; idempotent: boolean }>(
      `/api/public/pod/${encodeURIComponent(token)}/sign`,
      { method: 'POST', body: payload, auth: false },
    ),
}
