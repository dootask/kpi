import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/host'
import type {
  DisplayIssue,
  DisplayItem,
  FileUploadResult,
  Fixture,
  MePayload,
  OfflineCheckDraft,
  PlanPlacement,
  PlanValidationResult,
  PlanVersion,
  PlanogramMetrics,
  Store,
  Visit,
  VisitExemption,
} from '@/lib/types'

const BASE = '/apps/planogram'

export class ApiError extends Error {
  status: number
  code: string
  requestId?: string
  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message)
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

async function requestJSON<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    retried?: boolean
  } = {},
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers['Authorization'] = `Bearer ${token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

  const resp = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (resp.status === 401 && !options.retried) {
    invalidateAppTokenCache()
    return requestJSON<T>(path, { ...options, retried: true })
  }

  const text = await resp.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  if (!resp.ok) {
    const errObj = (parsed ?? {}) as {
      code?: string
      message?: string
      request_id?: string
    }
    throw new ApiError(
      resp.status,
      errObj.code || `http_${resp.status}`,
      errObj.message || resp.statusText || 'Request failed',
      errObj.request_id,
    )
  }
  return parsed as T
}

export async function uploadEvidencePhoto(params: {
  file: File
  storeId?: string
  regionId?: string
  capturedAt?: string
  capturedSource?: string
}): Promise<FileUploadResult> {
  const token = await getAppTokenSafe()
  const fd = new FormData()
  fd.append('file', params.file)
  if (params.storeId) fd.append('store_id', params.storeId)
  if (params.regionId) fd.append('region_id', params.regionId)
  if (params.capturedAt) fd.append('captured_at', params.capturedAt)
  fd.append('captured_source', params.capturedSource || 'device_clock')

  const headers: Record<string, string> = {}
  if (token) headers['Authorization'] = `Bearer ${token}`

  const resp = await fetch(`${BASE}/api/files`, {
    method: 'POST',
    headers,
    body: fd,
  })
  const parsed = (await resp.json().catch(() => ({}))) as FileUploadResult & {
    code?: string
    message?: string
    request_id?: string
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      parsed.code || `http_${resp.status}`,
      parsed.message || 'Upload failed',
      parsed.request_id,
    )
  }
  return parsed
}

export async function fetchAuthedBlobUrl(url: string): Promise<string | null> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers['Authorization'] = `Bearer ${token}`
  const resp = await fetch(url, { headers })
  if (!resp.ok) return null
  const blob = await resp.blob()
  return URL.createObjectURL(blob)
}

export const api = {
  getMe: () => requestJSON<MePayload>('/api/me'),
  getMetrics: (regionId?: string) =>
    requestJSON<PlanogramMetrics>(
      `/api/planogram-metrics${regionId ? `?region_id=${encodeURIComponent(regionId)}` : ''}`,
    ),
  listStores: (params?: { regionId?: string; storeType?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.regionId) sp.set('region_id', params.regionId)
    if (params?.storeType) sp.set('store_type', params.storeType)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return requestJSON<{ items: Store[] }>(`/api/stores${qs ? `?${qs}` : ''}`)
  },
  createStore: (payload: {
    code: string
    name: string
    store_type: string
    region_id: string
    region_name: string
    timezone: string
    address?: string
  }) => requestJSON<Store>('/api/stores', { method: 'POST', body: payload }),
  configureFixtures: (storeId: string, fixtures: Partial<Fixture>[]) =>
    requestJSON<{ fixtures: Fixture[] }>(`/api/stores/${storeId}/fixtures`, {
      method: 'PUT',
      body: { fixtures },
    }),
  listItems: (q?: string) =>
    requestJSON<{ items: DisplayItem[] }>(
      `/api/items${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  createItem: (payload: {
    external_key: string
    name: string
    brand?: string
    category?: string
    width_mm: number
    height_mm: number
    depth_mm: number
    color?: string
  }) => requestJSON<DisplayItem>('/api/items', { method: 'POST', body: payload }),
  listPlans: (params?: { storeType?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.storeType) sp.set('store_type', params.storeType)
    if (params?.status) sp.set('status', params.status)
    const qs = sp.toString()
    return requestJSON<{ items: PlanVersion[] }>(`/api/plans${qs ? `?${qs}` : ''}`)
  },
  createPlan: (payload: {
    code: string
    name: string
    store_type: string
    fixture_template_id: string
    base_version_id?: string
    effective_from?: string
    effective_to?: string
  }) => requestJSON<PlanVersion>('/api/plans', { method: 'POST', body: payload }),
  getPlanVersion: (id: string) =>
    requestJSON<PlanVersion>(`/api/plan-versions/${id}`),
  savePlacements: (
    id: string,
    expectedVersion: number,
    placements: PlanPlacement[],
  ) =>
    requestJSON<PlanVersion>(`/api/plan-versions/${id}/placements`, {
      method: 'PUT',
      body: { expected_version: expectedVersion, placements },
    }),
  validatePlan: (id: string) =>
    requestJSON<PlanValidationResult>(`/api/plan-versions/${id}/validate`, {
      method: 'POST',
    }),
  submitPlan: (id: string, expectedVersion: number) =>
    requestJSON<PlanVersion>(`/api/plan-versions/${id}/submit`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
    }),
  reviewPlan: (
    id: string,
    decision: 'approve' | 'return',
    expectedVersion: number,
    note?: string,
  ) =>
    requestJSON<PlanVersion>(`/api/plan-versions/${id}/review`, {
      method: 'POST',
      body: { decision, expected_version: expectedVersion, note },
    }),
  publishPlan: (id: string, expectedVersion: number) =>
    requestJSON<PlanVersion>(`/api/plan-versions/${id}/publish`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
    }),
  withdrawPlan: (id: string, expectedVersion: number, reason: string) =>
    requestJSON<{ plan_version: PlanVersion; paused_visits: number }>(
      `/api/plan-versions/${id}/withdraw`,
      {
        method: 'POST',
        body: { expected_version: expectedVersion, reason },
      },
    ),
  previewAssignments: (payload: {
    plan_version_id: string
    from_at: string
    to_at: string
    targets: Array<{ store_id: string; fixture_id: string; exception_ref?: string }>
  }) =>
    requestJSON<{
      can_assign: boolean
      conflict_count: number
      items: Array<{
        store_id: string
        store_name: string
        fixture_id: string
        fixture_code: string
        ok: boolean
        conflict?: string
        warning?: string
      }>
    }>('/api/plan-assignments/preview', { method: 'POST', body: payload }),
  assignStores: (payload: {
    plan_version_id: string
    from_at: string
    to_at: string
    create_visits: boolean
    due_at?: string
    targets: Array<{ store_id: string; fixture_id: string; exception_ref?: string }>
  }) =>
    requestJSON<{ visit_ids: string[] }>('/api/plan-assignments', {
      method: 'POST',
      body: payload,
    }),
  listVisits: (params?: { regionId?: string; storeId?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.regionId) sp.set('region_id', params.regionId)
    if (params?.storeId) sp.set('store_id', params.storeId)
    if (params?.status) sp.set('status', params.status)
    const qs = sp.toString()
    return requestJSON<{ items: Visit[] }>(`/api/visits${qs ? `?${qs}` : ''}`)
  },
  getVisit: (id: string) => requestJSON<Visit>(`/api/visits/${id}`),
  startVisit: (id: string, expectedVersion: number) =>
    requestJSON<Visit>(`/api/visits/${id}/start`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
    }),
  saveChecks: (
    id: string,
    payload: {
      expected_version: number
      plan_version_id: string
      checks: OfflineCheckDraft['checks']
    },
  ) =>
    requestJSON<Visit>(`/api/visits/${id}/checks`, {
      method: 'PUT',
      body: payload,
    }),
  submitVisit: (id: string, expectedVersion: number, note?: string) =>
    requestJSON<Visit>(`/api/visits/${id}/submit`, {
      method: 'POST',
      body: { expected_version: expectedVersion, note },
    }),
  reviewVisit: (
    id: string,
    decision: 'approve' | 'return',
    expectedVersion: number,
    note?: string,
  ) =>
    requestJSON<Visit>(`/api/visits/${id}/review`, {
      method: 'POST',
      body: { decision, expected_version: expectedVersion, note },
    }),
  reassignVisit: (
    id: string,
    payload: {
      reason: string
      target_plan_version_id: string
      expected_version: number
    },
  ) =>
    requestJSON<{ terminated_visit: Visit; new_visit: Visit }>(
      `/api/visits/${id}/reassign`,
      { method: 'POST', body: payload },
    ),
  listIssues: (params?: { regionId?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.regionId) sp.set('region_id', params.regionId)
    if (params?.status) sp.set('status', params.status)
    const qs = sp.toString()
    return requestJSON<{ items: DisplayIssue[] }>(
      `/api/display-issues${qs ? `?${qs}` : ''}`,
    )
  },
  submitFix: (
    issueId: string,
    payload: {
      evidence_file_id: string
      note: string
      replenishment_ref?: string
      expected_version: number
    },
  ) =>
    requestJSON<DisplayIssue>(`/api/display-issues/${issueId}/submit-fix`, {
      method: 'POST',
      body: payload,
    }),
  verifyFix: (
    issueId: string,
    payload: {
      result: 'pass' | 'reject'
      note?: string
      expected_version: number
    },
  ) =>
    requestJSON<DisplayIssue>(`/api/display-issues/${issueId}/verify`, {
      method: 'POST',
      body: payload,
    }),
  listExemptions: (status?: string) =>
    requestJSON<{ items: VisitExemption[] }>(
      `/api/display-exemptions${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  requestExemption: (checkId: string, reason: string) =>
    requestJSON<VisitExemption>(`/api/visit-checks/${checkId}/exemptions`, {
      method: 'POST',
      body: { reason },
    }),
  reviewExemption: (
    exemptionId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ) =>
    requestJSON<VisitExemption>(`/api/display-exemptions/${exemptionId}/review`, {
      method: 'POST',
      body: { decision, note },
    }),
  createExport: (payload: {
    kind: 'planogram_book' | 'visit_report_zip' | 'issue_list_csv'
    plan_version_id?: string
    visit_id?: string
    region_id?: string
  }) =>
    requestJSON<{ id: string; status: string }>('/api/exports', {
      method: 'POST',
      body: payload,
    }),
  getJob: (jobId: string) =>
    requestJSON<{
      id: string
      status: string
      file_id?: string
      download_url?: string
      last_error?: string
    }>(`/api/jobs/${jobId}`),
  previewImport: (kind: 'stores' | 'items', filename: string, csvText: string) =>
    requestJSON<{
      id: string
      total_rows: number
      valid_rows: number
      error_rows: number
      rows: Array<{ row_num: number; source_key: string; status: string; error_message: string }>
    }>('/api/imports/preview', {
      method: 'POST',
      body: { kind, filename, csv_text: csvText },
    }),
  commitImport: (id: string) =>
    requestJSON<{ created_count: number; skipped_count: number }>(
      `/api/imports/${id}/commit`,
      { method: 'POST' },
    ),
}

// Account-isolated offline queue helpers (PL-05: isolate by userId, cap 100 MB, clear synced items)
const OFFLINE_PREFIX = 'planogram_offline_v1_user_'
const OFFLINE_LIMIT_BYTES = 100 * 1024 * 1024

function storageKey(userId: number): string {
  return `${OFFLINE_PREFIX}${userId}`
}

export function loadOfflineDrafts(userId: number): Record<string, OfflineCheckDraft> {
  if (typeof window === 'undefined' || userId <= 0) return {}
  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, OfflineCheckDraft>
  } catch {
    return {}
  }
}

export function saveOfflineDraft(
  userId: number,
  draft: OfflineCheckDraft,
): { ok: boolean; usedBytes: number; limitBytes: number } {
  if (typeof window === 'undefined' || userId <= 0) {
    return { ok: false, usedBytes: 0, limitBytes: OFFLINE_LIMIT_BYTES }
  }
  const all = loadOfflineDrafts(userId)
  const serializedDraft = JSON.stringify(draft)
  draft.bytes_estimate = new Blob([serializedDraft]).size
  all[draft.visit_id] = draft
  const totalBytes = Object.values(all).reduce((acc, d) => acc + (d.bytes_estimate || 0), 0)
  if (totalBytes > OFFLINE_LIMIT_BYTES) {
    return { ok: false, usedBytes: totalBytes, limitBytes: OFFLINE_LIMIT_BYTES }
  }
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(all))
    return { ok: true, usedBytes: totalBytes, limitBytes: OFFLINE_LIMIT_BYTES }
  } catch {
    return { ok: false, usedBytes: totalBytes, limitBytes: OFFLINE_LIMIT_BYTES }
  }
}

export function clearSyncedOfflineDrafts(userId: number): void {
  if (typeof window === 'undefined' || userId <= 0) return
  const all = loadOfflineDrafts(userId)
  const remaining: Record<string, OfflineCheckDraft> = {}
  for (const [k, v] of Object.entries(all)) {
    if (!v.synced) remaining[k] = v
  }
  window.localStorage.setItem(storageKey(userId), JSON.stringify(remaining))
}
