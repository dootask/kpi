import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  DashboardMetrics,
  MeInfo,
  OfflineQueueItem,
  Permit,
  PermitAttachment,
  PermitDetail,
  PermitType,
  ProjectArea,
  VerifyResult,
} from '@/lib/types'

const API_BASE = '/apps/permits/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function authHeaders(extra?: Record<string, string>): Promise<HeadersInit> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {
    ...(extra ?? {}),
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

async function apiRequest<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    skipAuth?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }
  if (!options?.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }
  const doFetch = async () =>
    fetch(`${API_BASE}${path}`, {
      method: options?.method ?? 'GET',
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    })

  let res = await doFetch()
  if (res.status === 401 && !options?.skipAuth) {
    invalidateAppTokenCache()
    const fresh = await getAppTokenSafe()
    if (fresh) {
      headers.Authorization = `Bearer ${fresh}`
      res = await doFetch()
    }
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
      String(parsed.code ?? 'API_ERROR'),
      String(parsed.message ?? parsed.error ?? `HTTP ${res.status}`),
    )
  }
  return parsed as T
}

export function fetchMe(): Promise<MeInfo> {
  return apiRequest<MeInfo>('/me')
}

export function fetchPermitTypes(): Promise<{ items: Array<PermitType> }> {
  return apiRequest<{ items: Array<PermitType> }>('/permit-types')
}

export function fetchProjectAreas(): Promise<{ items: Array<ProjectArea> }> {
  return apiRequest<{ items: Array<ProjectArea> }>('/projects')
}

export function fetchDashboard(params?: {
  project?: string
  area?: string
}): Promise<DashboardMetrics> {
  const sp = new URLSearchParams()
  if (params?.project && params.project !== 'all') sp.set('project', params.project)
  if (params?.area && params.area !== 'all') sp.set('area', params.area)
  const qs = sp.toString()
  return apiRequest<DashboardMetrics>(`/dashboard${qs ? `?${qs}` : ''}`)
}

export function fetchPermits(params?: {
  project?: string
  area?: string
  type?: string
  status?: string
  from?: string
  to?: string
  includeHistory?: boolean
  page?: number
  pageSize?: number
}): Promise<{
  items: Array<Permit>
  total: number
  page: number
  pageSize: number
}> {
  const sp = new URLSearchParams()
  if (params?.project && params.project !== 'all') sp.set('project', params.project)
  if (params?.area && params.area !== 'all') sp.set('area', params.area)
  if (params?.type && params.type !== 'all') sp.set('type', params.type)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.from) sp.set('from', params.from)
  if (params?.to) sp.set('to', params.to)
  if (params?.includeHistory) sp.set('includeHistory', 'true')
  if (params?.page) sp.set('page', String(params.page))
  if (params?.pageSize) sp.set('pageSize', String(params.pageSize))
  const qs = sp.toString()
  return apiRequest(`/permits${qs ? `?${qs}` : ''}`)
}

export function fetchPermitDetail(id: string): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}`)
}

export function createPermit(
  payload: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>('/permits', {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export function submitPermit(id: string): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/submit`, {
    method: 'POST',
    body: {},
  })
}

export function riskReviewPermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/permits/${encodeURIComponent(id)}/risk-review`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function upsertIsolation(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/permits/${encodeURIComponent(id)}/isolations`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function recordGasTest(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/permits/${encodeURIComponent(id)}/gas-tests`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function signPermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/sign`, {
    method: 'POST',
    body: payload,
  })
}

export function issuePermit(
  id: string,
  payload: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/issue`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export function activatePermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/permits/${encodeURIComponent(id)}/activate`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function suspendPermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/permits/${encodeURIComponent(id)}/suspend`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function resumePermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    body: payload,
  })
}

export function extendPermit(
  id: string,
  payload: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/extend`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export function handoverPermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/permits/${encodeURIComponent(id)}/handover`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function closePermit(
  id: string,
  payload: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/close`, {
    method: 'POST',
    body: payload,
    idempotencyKey,
  })
}

export function revokePermit(
  id: string,
  payload: Record<string, unknown>,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/permits/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    body: payload,
  })
}

export function verifyPermitCode(code: string): Promise<VerifyResult> {
  return apiRequest<VerifyResult>(`/verify/${encodeURIComponent(code)}`, {
    skipAuth: true,
  })
}

export async function uploadPermitAttachment(
  permitId: string,
  file: File,
  category = 'isolation_photo',
): Promise<PermitAttachment> {
  const form = new FormData()
  form.append('category', category)
  form.append('file', file)
  const headers = await authHeaders()
  const res = await fetch(
    `${API_BASE}/permits/${encodeURIComponent(permitId)}/attachments`,
    {
      method: 'POST',
      headers,
      body: form,
    },
  )
  const data = (await res.json()) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code ?? 'UPLOAD_ERROR'),
      String(data.message ?? data.error ?? '上传失败'),
    )
  }
  return data as unknown as PermitAttachment
}

export async function exportPermitsCsv(params?: {
  project?: string
  area?: string
  type?: string
  status?: string
  from?: string
  to?: string
}): Promise<string> {
  const sp = new URLSearchParams()
  if (params?.project && params.project !== 'all') sp.set('project', params.project)
  if (params?.area && params.area !== 'all') sp.set('area', params.area)
  if (params?.type && params.type !== 'all') sp.set('type', params.type)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.from) sp.set('from', params.from)
  if (params?.to) sp.set('to', params.to)
  const qs = sp.toString()
  const headers = await authHeaders()
  const res = await fetch(`${API_BASE}/permits/export${qs ? `?${qs}` : ''}`, {
    headers,
  })
  if (!res.ok) {
    throw new ApiError(res.status, 'EXPORT_ERROR', `Export HTTP ${res.status}`)
  }
  return res.text()
}

export function fetchAuditPack(id: string): Promise<Record<string, unknown>> {
  return apiRequest(`/permits/${encodeURIComponent(id)}/audit-pack`)
}

export function importPermitsCsv(
  csv: string,
  dryRun: boolean,
): Promise<{
  dryRun: boolean
  validCount: number
  importedCount: number
  skippedDuplicateCount: number
  errorCount: number
  preview: Array<Record<string, unknown>>
  errors: Array<{ row: number; error: string }>
}> {
  return apiRequest('/permits/import-csv', {
    method: 'POST',
    body: { csv, dryRun },
  })
}

export function syncOfflineQueue(
  items: Array<OfflineQueueItem>,
): Promise<{ results: Array<Record<string, unknown>> }> {
  return apiRequest('/offline/sync', {
    method: 'POST',
    body: { items },
  })
}

const OFFLINE_QUEUE_KEY = 'ptw_offline_queue_v1'

export function readOfflineQueue(): Array<OfflineQueueItem> {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Array<OfflineQueueItem>) : []
  } catch {
    return []
  }
}

export function saveOfflineQueue(items: Array<OfflineQueueItem>): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items))
  } catch {
    // ignore storage quota errors
  }
}
