import {
  getAppTokenSafe,
  invalidateAppTokenCache,
} from '@/lib/dootask'
import type {
  Area,
  CrewEntry,
  CsvImportResult,
  DailyLog,
  DailyLogDetail,
  DashboardKpi,
  EquipmentEntry,
  LogPhoto,
  LogReview,
  LogStatusCounts,
  MaterialDelivery,
  MeResponse,
  Observation,
  Obstacle,
  OfflineQueuedEvent,
  ProgressEntry,
  Project,
  WeeklyReport,
} from '@/lib/types'

const API_BASE = '/apps/site-log/api'
const OFFLINE_QUEUE_KEY = 'site_log_offline_queue_v1'
const DEVICE_ID_KEY = 'site_log_device_id_v1'
const DEVICE_SEQ_KEY = 'site_log_device_seq_v1'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function getOrCreateDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY)
    if (!id) {
      id = `DEV-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
      localStorage.setItem(DEVICE_ID_KEY, id)
    }
    return id
  } catch {
    return 'DEV-WEB'
  }
}

export function nextDeviceSeq(): number {
  try {
    const cur = Number(localStorage.getItem(DEVICE_SEQ_KEY) || '0') + 1
    localStorage.setItem(DEVICE_SEQ_KEY, String(cur))
    return cur
  } catch {
    return Date.now()
  }
}

export function loadOfflineQueue(): Array<OfflineQueuedEvent> {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveOfflineQueue(events: Array<OfflineQueuedEvent>): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(events))
  } catch {
    // ignore storage quota errors
  }
}

export function enqueueOfflineEvent(
  action: string,
  logId: string,
  label: string,
  payload: Record<string, unknown>,
): OfflineQueuedEvent {
  const ev: OfflineQueuedEvent = {
    deviceSeq: nextDeviceSeq(),
    action,
    logId,
    label,
    payload,
    queuedAt: new Date().toISOString(),
  }
  const list = loadOfflineQueue()
  list.push(ev)
  saveOfflineQueue(list)
  return ev
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  })

  if (resp.status === 401 && retry401) {
    invalidateAppTokenCache()
    return apiRequest<T>(path, init, false)
  }

  const text = await resp.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!resp.ok) {
    const errObj =
      data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
    throw new ApiError(
      resp.status,
      String(errObj.code ?? 'HTTP_ERROR'),
      String(errObj.message ?? errObj.error ?? `HTTP ${resp.status}`),
    )
  }
  return data as T
}

export async function fetchMeApi(): Promise<MeResponse> {
  return apiRequest<MeResponse>('/me')
}

export async function fetchDashboardApi(params?: {
  projectId?: string
  dateFrom?: string
  dateTo?: string
}): Promise<{ kpi: DashboardKpi }> {
  const sp = new URLSearchParams()
  if (params?.projectId) sp.set('projectId', params.projectId)
  if (params?.dateFrom) sp.set('dateFrom', params.dateFrom)
  if (params?.dateTo) sp.set('dateTo', params.dateTo)
  const qs = sp.toString()
  return apiRequest<{ kpi: DashboardKpi }>(`/dashboard${qs ? `?${qs}` : ''}`)
}

export async function fetchProjectsApi(): Promise<{ projects: Array<Project> }> {
  return apiRequest<{ projects: Array<Project> }>('/projects')
}

export async function createProjectApi(
  payload: Record<string, unknown>,
): Promise<{ project: Project }> {
  return apiRequest<{ project: Project }>('/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addProjectAreaApi(
  projectId: string,
  payload: { name: string; code?: string; areaType?: string },
): Promise<{ area: Area }> {
  return apiRequest<{ area: Area }>(`/projects/${projectId}/areas`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchDailyLogsApi(params: {
  projectId?: string
  areaId?: string
  dateFrom?: string
  dateTo?: string
  status?: string
  page?: number
  pageSize?: number
}): Promise<{
  logs: Array<DailyLog>
  total: number
  page: number
  pageSize: number
  counts: LogStatusCounts
}> {
  const sp = new URLSearchParams()
  if (params.projectId) sp.set('projectId', params.projectId)
  if (params.areaId) sp.set('areaId', params.areaId)
  if (params.dateFrom) sp.set('dateFrom', params.dateFrom)
  if (params.dateTo) sp.set('dateTo', params.dateTo)
  if (params.status) sp.set('status', params.status)
  if (params.page) sp.set('page', String(params.page))
  if (params.pageSize) sp.set('pageSize', String(params.pageSize))
  const qs = sp.toString()
  return apiRequest(`/daily-logs${qs ? `?${qs}` : ''}`)
}

export async function createDailyLogApi(
  payload: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<{ log: DailyLog; merged: boolean }> {
  return apiRequest('/daily-logs', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify(payload),
  })
}

export async function fetchDailyLogDetailApi(
  logId: string,
): Promise<DailyLogDetail> {
  return apiRequest<DailyLogDetail>(`/daily-logs/${logId}`)
}

export async function updateDailyLogApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ log: DailyLog }> {
  return apiRequest(`/daily-logs/${logId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function addCrewApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ entry: CrewEntry }> {
  return apiRequest(`/daily-logs/${logId}/crew`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addEquipmentApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ entry: EquipmentEntry }> {
  return apiRequest(`/daily-logs/${logId}/equipment`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addMaterialApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ entry: MaterialDelivery }> {
  return apiRequest(`/daily-logs/${logId}/materials`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addProgressApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ entry: ProgressEntry }> {
  return apiRequest(`/daily-logs/${logId}/progress`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addObservationApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ entry: Observation }> {
  return apiRequest(`/daily-logs/${logId}/observations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addObstacleApi(
  logId: string,
  payload: Record<string, unknown>,
): Promise<{ obstacle: Obstacle }> {
  return apiRequest(`/daily-logs/${logId}/obstacles`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchObstaclesApi(params?: {
  projectId?: string
  status?: string
  severity?: string
}): Promise<{ obstacles: Array<Obstacle> }> {
  const sp = new URLSearchParams()
  if (params?.projectId) sp.set('projectId', params.projectId)
  if (params?.status) sp.set('status', params.status)
  if (params?.severity) sp.set('severity', params.severity)
  const qs = sp.toString()
  return apiRequest(`/obstacles${qs ? `?${qs}` : ''}`)
}

export async function updateObstacleApi(
  obstacleId: string,
  payload: Record<string, unknown>,
): Promise<{ obstacle: Obstacle }> {
  return apiRequest(`/obstacles/${obstacleId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function uploadLogPhotoApi(
  logId: string,
  formData: FormData,
): Promise<{ photo: LogPhoto; deduplicated: boolean }> {
  return apiRequest(`/daily-logs/${logId}/photos`, {
    method: 'POST',
    body: formData,
  })
}

export async function reorderLogPhotosApi(
  logId: string,
  photoIds: Array<string>,
): Promise<{ ok: boolean }> {
  return apiRequest(`/daily-logs/${logId}/photos/reorder`, {
    method: 'PATCH',
    body: JSON.stringify({ photoIds }),
  })
}

export async function createPhotoShortLinkApi(
  photoId: string,
): Promise<{ token: string; url: string }> {
  return apiRequest(`/photos/${photoId}/short-link`, {
    method: 'POST',
  })
}

export async function fetchPhotoBlobUrlApi(photoId: string): Promise<string> {
  const token = await getAppTokenSafe()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const resp = await fetch(`${API_BASE}/photos/${photoId}/file`, { headers })
  if (!resp.ok) throw new Error(`Photo HTTP ${resp.status}`)
  const blob = await resp.blob()
  return URL.createObjectURL(blob)
}

export async function authorizeWeatherStopApi(
  logId: string,
  payload: {
    weatherCondition: string
    stoppageMinutes: number
    stoppageReason: string
  },
): Promise<{ log: DailyLog }> {
  return apiRequest(`/daily-logs/${logId}/weather-stop`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function submitDailyLogApi(
  logId: string,
  comment = '',
): Promise<{ log: DailyLog }> {
  return apiRequest(`/daily-logs/${logId}/submit`, {
    method: 'POST',
    body: JSON.stringify({ comment }),
  })
}

export async function reviewDailyLogApi(
  logId: string,
  decision: 'approve' | 'return',
  comment = '',
): Promise<{ log: DailyLog }> {
  return apiRequest(`/daily-logs/${logId}/review`, {
    method: 'POST',
    body: JSON.stringify({ decision, comment }),
  })
}

export async function lockDailyLogApi(
  logId: string,
  comment = '',
): Promise<{ log: DailyLog }> {
  return apiRequest(`/daily-logs/${logId}/lock`, {
    method: 'POST',
    body: JSON.stringify({ comment }),
  })
}

export async function amendDailyLogApi(
  logId: string,
  payload: {
    amendDate: string
    fieldName: string
    oldValue: string
    newValue: string
    reason: string
    approverId?: number
    approverName?: string
  },
): Promise<{ amendment: LogReview }> {
  return apiRequest(`/daily-logs/${logId}/amend`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchWeeklyReportApi(params: {
  projectId?: string
  weekStart?: string
  weekEnd?: string
}): Promise<WeeklyReport> {
  const sp = new URLSearchParams()
  if (params.projectId) sp.set('projectId', params.projectId)
  if (params.weekStart) sp.set('weekStart', params.weekStart)
  if (params.weekEnd) sp.set('weekEnd', params.weekEnd)
  const qs = sp.toString()
  return apiRequest(`/weekly-reports${qs ? `?${qs}` : ''}`)
}

export async function syncOfflineQueueApi(
  deviceId: string,
  events: Array<OfflineQueuedEvent>,
): Promise<{
  deviceId: string
  applied: number
  deduplicated: number
  rejected: number
  results: Array<{
    deviceSeq: number
    action: string
    status: string
    code?: string
    message?: string
  }>
}> {
  return apiRequest('/offline/sync', {
    method: 'POST',
    body: JSON.stringify({
      deviceId,
      events: events.map((e) => ({
        deviceSeq: e.deviceSeq,
        action: e.action,
        logId: e.logId,
        payload: e.payload,
      })),
    }),
  })
}

export async function importCsvLogsApi(payload: {
  projectId: string
  csv: string
  preview: boolean
}): Promise<CsvImportResult> {
  return apiRequest('/daily-logs/import-csv', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function downloadExportCsvApi(params: {
  projectId?: string
  dateFrom?: string
  dateTo?: string
  status?: string
  desensitize?: boolean
}): Promise<void> {
  const sp = new URLSearchParams()
  if (params.projectId) sp.set('projectId', params.projectId)
  if (params.dateFrom) sp.set('dateFrom', params.dateFrom)
  if (params.dateTo) sp.set('dateTo', params.dateTo)
  if (params.status) sp.set('status', params.status)
  if (params.desensitize) sp.set('desensitize', '1')
  const qs = sp.toString()
  const token = await getAppTokenSafe()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const resp = await fetch(`${API_BASE}/daily-logs/export${qs ? `?${qs}` : ''}`, {
    headers,
  })
  if (!resp.ok) throw new Error(`Export failed (${resp.status})`)
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = params.desensitize ? 'site-logs-desensitized.csv' : 'site-logs.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
