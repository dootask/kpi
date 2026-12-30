import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEvent,
  AuthUser,
  DashboardData,
  DepartmentLite,
  DowntimeEvent,
  Lot,
  OfflineConflict,
  Operation,
  PublicBoardData,
  QualityDisposition,
  ReportRecord,
  ReportSubmitPayload,
  ReversalRecord,
  RouteTemplate,
  ScreenGrant,
  ShiftTemplate,
  ShiftYieldData,
  TransferRecord,
  WipBoardData,
  WorkOrder,
} from '@/lib/types'

const BASE = '/apps/shopfloor'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  options?: RequestInit & { skipAuth?: boolean },
): Promise<T> {
  const headers = new Headers(options?.headers)
  if (!options?.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    options?.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  let res = await fetch(`${BASE}${path}`, { ...options, headers })
  if (res.status === 401 && !options?.skipAuth) {
    invalidateAppTokenCache()
    const refreshed = await getAppTokenSafe()
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`)
      res = await fetch(`${BASE}${path}`, { ...options, headers })
    }
  }

  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { message: text }
  }
  if (!res.ok) {
    const obj = (parsed ?? {}) as Record<string, string>
    throw new ApiError(
      res.status,
      obj.code || `HTTP_${res.status}`,
      obj.message || obj.error || `Request failed (${res.status})`,
    )
  }
  return parsed as T
}

export async function fetchMe(): Promise<{
  user: AuthUser
  pendingBadge: number
  version: string
}> {
  return apiFetch('/api/me')
}

export async function fetchDashboard(): Promise<DashboardData> {
  return apiFetch('/api/dashboard')
}

export async function fetchDepartments(): Promise<Array<DepartmentLite>> {
  const res = await apiFetch<{ departments: Array<DepartmentLite> }>(
    '/api/departments',
  )
  return res.departments ?? []
}

export async function fetchRoutes(): Promise<Array<RouteTemplate>> {
  const res = await apiFetch<{ routes: Array<RouteTemplate> }>('/api/routes')
  return res.routes ?? []
}

export async function createRouteApi(payload: {
  routeCode: string
  productCode: string
  productName: string
  unit: string
  description: string
  steps: Array<{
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
  }>
}): Promise<RouteTemplate> {
  return apiFetch('/api/routes', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function toggleRouteStatusApi(
  routeId: string,
  status: 'active' | 'inactive',
): Promise<RouteTemplate> {
  return apiFetch(`/api/routes/${encodeURIComponent(routeId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  })
}

export async function fetchShifts(): Promise<Array<ShiftTemplate>> {
  const res = await apiFetch<{ shifts: Array<ShiftTemplate> }>('/api/shifts')
  return res.shifts ?? []
}

export async function createShiftApi(payload: {
  shiftCode: string
  shiftName: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  timezone: string
  teamDeptId: number
  teamName: string
}): Promise<ShiftTemplate> {
  return apiFetch('/api/shifts', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchWorkOrders(params?: {
  status?: string
  teamDeptId?: number
  q?: string
}): Promise<Array<WorkOrder>> {
  const sp = new URLSearchParams()
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.teamDeptId) sp.set('teamDeptId', String(params.teamDeptId))
  if (params?.q) sp.set('q', params.q)
  const qs = sp.toString() ? `?${sp.toString()}` : ''
  const res = await apiFetch<{ workOrders: Array<WorkOrder> }>(
    `/api/work-orders${qs}`,
  )
  return res.workOrders ?? []
}

export async function fetchWorkOrderDetail(id: string): Promise<{
  workOrder: WorkOrder
  reports: Array<ReportRecord>
  transfers: Array<TransferRecord>
  dispositions: Array<QualityDisposition>
  reversals: Array<ReversalRecord>
  downtimes: Array<DowntimeEvent>
}> {
  return apiFetch(`/api/work-orders/${encodeURIComponent(id)}`)
}

export async function createWorkOrderApi(payload: {
  woNo?: string
  routeId: string
  plannedQty: number
  priority: string
  teamDeptId?: number
  teamName?: string
  shiftId?: string
  shiftName?: string
  shiftDate?: string
  dueDate?: string
  customerRef?: string
  notes?: string
  autoRelease?: boolean
}): Promise<WorkOrder> {
  return apiFetch('/api/work-orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function releaseWorkOrderApi(id: string): Promise<WorkOrder> {
  return apiFetch(`/api/work-orders/${encodeURIComponent(id)}/release`, {
    method: 'POST',
  })
}

export async function closeWorkOrderApi(id: string): Promise<WorkOrder> {
  return apiFetch(`/api/work-orders/${encodeURIComponent(id)}/close`, {
    method: 'POST',
  })
}

export async function deleteWorkOrderApi(id: string): Promise<void> {
  await apiFetch(`/api/work-orders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function importWorkOrdersCsvApi(
  csvText: string,
  commit: boolean,
): Promise<{
  committed: boolean
  totalRows: number
  createdRows: number
  skippedRows: number
  failedRows: number
  rows: Array<{
    row: number
    woNo: string
    routeCode: string
    plannedQty: number
    status: string
    message: string
  }>
}> {
  return apiFetch('/api/work-orders/import', {
    method: 'POST',
    body: JSON.stringify({ csvText, commit }),
  })
}

export async function splitLotApi(
  lotId: string,
  splitQty: number,
  reason: string,
): Promise<Lot> {
  return apiFetch(`/api/lots/${encodeURIComponent(lotId)}/split`, {
    method: 'POST',
    body: JSON.stringify({ splitQty, reason }),
  })
}

export async function scanLookupApi(code: string): Promise<{
  kind: 'lot' | 'transfer' | 'work_order'
  lot?: Lot
  transfer?: TransferRecord
  workOrder?: WorkOrder
  pendingTransfers?: Array<TransferRecord>
}> {
  return apiFetch(`/api/scan?code=${encodeURIComponent(code)}`)
}

export async function fetchOperations(params?: {
  teamDeptId?: number
  stationCode?: string
}): Promise<Array<Operation>> {
  const sp = new URLSearchParams()
  if (params?.teamDeptId) sp.set('teamDeptId', String(params.teamDeptId))
  if (params?.stationCode) sp.set('stationCode', params.stationCode)
  const qs = sp.toString() ? `?${sp.toString()}` : ''
  const res = await apiFetch<{ operations: Array<Operation> }>(
    `/api/operations${qs}`,
  )
  return res.operations ?? []
}

export async function startOperationApi(
  opId: string,
  payload?: { materialAddQty?: number; assignOperatorIds?: Array<number> },
): Promise<Operation> {
  return apiFetch(`/api/operations/${encodeURIComponent(opId)}/start`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  })
}

export async function pauseOperationApi(
  opId: string,
  category: string,
  reason: string,
): Promise<Operation> {
  return apiFetch(`/api/operations/${encodeURIComponent(opId)}/pause`, {
    method: 'POST',
    body: JSON.stringify({ category, reason }),
  })
}

export async function handoffOperationApi(
  opId: string,
  qty: number,
  autoReceive: boolean,
  deviceEventId: string,
): Promise<TransferRecord> {
  return apiFetch(`/api/operations/${encodeURIComponent(opId)}/handoff`, {
    method: 'POST',
    headers: { 'Idempotency-Key': deviceEventId },
    body: JSON.stringify({ qty, autoReceive, deviceEventId }),
  })
}

export async function fetchTransfers(
  status?: string,
): Promise<Array<TransferRecord>> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : ''
  const res = await apiFetch<{ transfers: Array<TransferRecord> }>(
    `/api/transfers${qs}`,
  )
  return res.transfers ?? []
}

export async function receiveTransferApi(idOrToken: string): Promise<{
  transfer: TransferRecord
  alreadyReceived: boolean
}> {
  return apiFetch(`/api/transfers/${encodeURIComponent(idOrToken)}/receive`, {
    method: 'POST',
  })
}

export async function submitReportApi(
  payload: ReportSubmitPayload,
): Promise<{ report: ReportRecord; operation: Operation }> {
  return apiFetch('/api/reports', {
    method: 'POST',
    headers: { 'Idempotency-Key': payload.deviceEventId },
    body: JSON.stringify(payload),
  })
}

export async function reverseReportApi(
  reportId: string,
  reason: string,
): Promise<ReversalRecord> {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/reverse`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export async function fetchQualityQueue(): Promise<{
  holdOperations: Array<Operation>
  dispositions: Array<QualityDisposition>
}> {
  return apiFetch('/api/quality/queue')
}

export async function submitDispositionApi(payload: {
  opId: string
  qty: number
  decision: 'release' | 'scrap' | 'rework'
  targetStepSeq: number
  defectCode: string
  defectReason: string
  photoIds: Array<string>
  notes: string
}): Promise<{ disposition: QualityDisposition; reworkLot: Lot | null }> {
  return apiFetch('/api/quality/dispositions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchReversals(): Promise<Array<ReversalRecord>> {
  const res = await apiFetch<{ reversals: Array<ReversalRecord> }>(
    '/api/reversals',
  )
  return res.reversals ?? []
}

export async function fetchReports(params?: {
  woId?: string
  shiftDate?: string
}): Promise<Array<ReportRecord>> {
  const sp = new URLSearchParams()
  if (params?.woId) sp.set('woId', params.woId)
  if (params?.shiftDate) sp.set('shiftDate', params.shiftDate)
  const qs = sp.toString() ? `?${sp.toString()}` : ''
  const res = await apiFetch<{ reports: Array<ReportRecord> }>(
    `/api/reports${qs}`,
  )
  return res.reports ?? []
}

export async function fetchWipBoard(teamDeptId?: number): Promise<WipBoardData> {
  const qs = teamDeptId ? `?teamDeptId=${teamDeptId}` : ''
  return apiFetch(`/api/wip${qs}`)
}

export async function fetchShiftYield(
  shiftDate?: string,
): Promise<ShiftYieldData> {
  const qs = shiftDate ? `?shiftDate=${encodeURIComponent(shiftDate)}` : ''
  return apiFetch(`/api/reports/shift-yield${qs}`)
}

export async function fetchOfflineConflicts(): Promise<Array<OfflineConflict>> {
  const res = await apiFetch<{ conflicts: Array<OfflineConflict> }>(
    '/api/offline-conflicts',
  )
  return res.conflicts ?? []
}

export async function dismissOfflineConflictApi(id: string): Promise<void> {
  await apiFetch(`/api/offline-conflicts/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
  })
}

export async function fetchScreenGrants(): Promise<Array<ScreenGrant>> {
  const res = await apiFetch<{ grants: Array<ScreenGrant> }>(
    '/api/screen-grants',
  )
  return res.grants ?? []
}

export async function createScreenGrantApi(payload: {
  siteName: string
  teamDeptId: number
  teamName: string
  stationCode: string
  expiresAt: string
  passcode: string
}): Promise<{ grant: ScreenGrant; token: string }> {
  return apiFetch('/api/screen-grants', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function revokeScreenGrantApi(id: string): Promise<void> {
  await apiFetch(`/api/screen-grants/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
  })
}

export async function fetchPublicBoard(
  token: string,
  passcode?: string,
): Promise<PublicBoardData> {
  const qs = passcode ? `?passcode=${encodeURIComponent(passcode)}` : ''
  return apiFetch(`/api/public/board/${encodeURIComponent(token)}${qs}`, {
    skipAuth: true,
  })
}

export async function uploadDefectPhotoApi(
  file: File,
  refType: string,
  refId: string,
): Promise<{ id: string; filename: string }> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('refType', refType)
  fd.append('refId', refId)
  return apiFetch('/api/uploads', {
    method: 'POST',
    body: fd,
  })
}

export async function fetchAuditEvents(): Promise<Array<AuditEvent>> {
  const res = await apiFetch<{ events: Array<AuditEvent> }>('/api/audit')
  return res.events ?? []
}

export async function downloadAuthedCsv(
  path: string,
  filename: string,
): Promise<void> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${BASE}${path}`, { headers })
  if (!res.ok) throw new Error(`Export failed (${res.status})`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
