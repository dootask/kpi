import { getAppTokenSafe, invalidateAppTokenCache } from '#/lib/dootask'
import type {
  DateRangePreset,
  DooTaskDialogLite,
  ExportDataResponse,
  MeResponse,
  OverviewResponse,
  RisksResponse,
  SavedViewRecord,
  SyncRunRecord,
  WeeklyReportSchedule,
  WorkloadResponse,
} from '#/lib/types'

const BASE = '/apps/bi-insights/api'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init?.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    init?.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    code?: string
  } & T
  if (!res.ok) {
    if (res.status === 401) {
      invalidateAppTokenCache()
    }
    throw new ApiError(
      data.error || `请求失败 (${res.status})`,
      res.status,
      data.code,
    )
  }
  return data
}

// ---- Lightweight SWR in-memory cache for zero-flicker tab/filter switching ----

const swrCache = new Map<string, unknown>()
const inFlightRequests = new Map<string, Promise<unknown>>()

export function getSwrCached<T>(key: string): T | undefined {
  return swrCache.get(key) as T | undefined
}

export function clearAnalyticsSwrCache(): void {
  swrCache.clear()
}

function dedupSwrFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const running = inFlightRequests.get(key) as Promise<T> | undefined
  if (running) return running
  const p = fetcher()
    .then((res) => {
      swrCache.set(key, res)
      return res
    })
    .finally(() => {
      inFlightRequests.delete(key)
    })
  inFlightRequests.set(key, p)
  return p
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me')
}

export function triggerSyncApi(): Promise<{ run: SyncRunRecord }> {
  return apiFetch('/sync', { method: 'POST' })
}

export function buildOverviewKey(params: {
  projectIds: Array<number>
  range: DateRangePreset
  startDate?: string
  endDate?: string
}): string {
  return `overview:${params.projectIds.join(',')}:${params.range}:${params.startDate ?? ''}:${params.endDate ?? ''}`
}

export function fetchOverview(params: {
  projectIds: Array<number>
  range: DateRangePreset
  startDate?: string
  endDate?: string
}): Promise<OverviewResponse> {
  const q = new URLSearchParams()
  if (params.projectIds.length > 0) {
    q.set('projectIds', params.projectIds.join(','))
  }
  q.set('range', params.range)
  if (params.range === 'custom' && params.startDate && params.endDate) {
    q.set('startDate', params.startDate)
    q.set('endDate', params.endDate)
  }
  const key = buildOverviewKey(params)
  return dedupSwrFetch(key, () =>
    apiFetch<OverviewResponse>(`/analytics/overview?${q.toString()}`),
  )
}

export function buildWorkloadKey(params: {
  projectIds: Array<number>
  onlyOverloaded?: boolean
}): string {
  return `workload:${params.projectIds.join(',')}:${params.onlyOverloaded ? '1' : '0'}`
}

export function fetchWorkload(params: {
  projectIds: Array<number>
  onlyOverloaded?: boolean
  userid?: number
}): Promise<WorkloadResponse> {
  const q = new URLSearchParams()
  if (params.projectIds.length > 0) {
    q.set('projectIds', params.projectIds.join(','))
  }
  if (params.onlyOverloaded) q.set('onlyOverloaded', 'true')
  if (params.userid && params.userid > 0) {
    q.set('userid', String(params.userid))
    return apiFetch<WorkloadResponse>(`/analytics/workload?${q.toString()}`)
  }
  const key = buildWorkloadKey(params)
  return dedupSwrFetch(key, () =>
    apiFetch<WorkloadResponse>(`/analytics/workload?${q.toString()}`),
  )
}

export function buildRisksKey(params: {
  projectIds: Array<number>
  assigneeId?: number | null
  priority?: string
  riskType?: string
  keyword?: string
}): string {
  return `risks:${params.projectIds.join(',')}:${params.assigneeId ?? ''}:${params.priority ?? 'all'}:${params.riskType ?? 'all'}:${params.keyword ?? ''}`
}

export function fetchRisks(params: {
  projectIds: Array<number>
  assigneeId?: number | null
  priority?: string
  riskType?: string
  keyword?: string
}): Promise<RisksResponse> {
  const q = new URLSearchParams()
  if (params.projectIds.length > 0) {
    q.set('projectIds', params.projectIds.join(','))
  }
  if (params.assigneeId && params.assigneeId > 0) {
    q.set('assigneeId', String(params.assigneeId))
  }
  if (params.priority && params.priority !== 'all') {
    q.set('priority', params.priority)
  }
  if (params.riskType && params.riskType !== 'all') {
    q.set('riskType', params.riskType)
  }
  if (params.keyword?.trim()) {
    q.set('keyword', params.keyword.trim())
  }
  const key = buildRisksKey(params)
  return dedupSwrFetch(key, () =>
    apiFetch<RisksResponse>(`/analytics/risks?${q.toString()}`),
  )
}

export function nudgeRiskTaskApi(
  taskId: number,
  note?: string,
): Promise<{ ok: boolean; sentCount: number; errors: Array<string> }> {
  return apiFetch(`/risks/${taskId}/nudge`, {
    method: 'POST',
    body: JSON.stringify({ note: note ?? '' }),
  })
}

export function fetchExportData(params: {
  projectIds: Array<number>
  range: DateRangePreset
  startDate?: string
  endDate?: string
}): Promise<ExportDataResponse> {
  const q = new URLSearchParams()
  if (params.projectIds.length > 0) {
    q.set('projectIds', params.projectIds.join(','))
  }
  q.set('range', params.range)
  if (params.range === 'custom' && params.startDate && params.endDate) {
    q.set('startDate', params.startDate)
    q.set('endDate', params.endDate)
  }
  return apiFetch<ExportDataResponse>(`/analytics/export-data?${q.toString()}`)
}

export function createExportShortLinkApi(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ url: string; token: string; filename: string }> {
  return apiFetch('/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---- Saved Views ----

export function fetchSavedViews(): Promise<{ items: Array<SavedViewRecord> }> {
  return apiFetch('/views')
}

export function createSavedViewApi(payload: {
  name: string
  description?: string
  isShared?: boolean
  projectIds: Array<number>
  dateRangePreset: DateRangePreset
  startDate?: string
  endDate?: string
  groupBy?: string
  riskFilter?: string
}): Promise<{ view: SavedViewRecord }> {
  return apiFetch('/views', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteSavedViewApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/views/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ---- Weekly Report Schedules ----

export function fetchWeeklySchedules(): Promise<{
  items: Array<WeeklyReportSchedule>
}> {
  return apiFetch('/weekly-reports')
}

export function createWeeklyScheduleApi(payload: {
  name: string
  enabled?: boolean
  dayOfWeek: number
  sendTime: string
  targetDialogIds: Array<number>
  targetUserIds?: Array<number>
  projectIds: Array<number>
  includeOverload?: boolean
  includeRisks?: boolean
}): Promise<{ schedule: WeeklyReportSchedule }> {
  return apiFetch('/weekly-reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateWeeklyScheduleApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ schedule: WeeklyReportSchedule }> {
  return apiFetch(`/weekly-reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteWeeklyScheduleApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/weekly-reports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function sendTestWeeklyReportApi(id: string): Promise<{
  ok: boolean
  sentGroups: number
  sentUsers: number
  preview: string
  errors: Array<string>
}> {
  return apiFetch(`/weekly-reports/${encodeURIComponent(id)}/send-test`, {
    method: 'POST',
  })
}

export function fetchDooTaskGroups(
  query?: string,
): Promise<{ items: Array<DooTaskDialogLite> }> {
  const q = new URLSearchParams()
  if (query?.trim()) q.set('q', query.trim())
  const qs = q.toString()
  return apiFetch(`/dootask/groups${qs ? `?${qs}` : ''}`)
}
