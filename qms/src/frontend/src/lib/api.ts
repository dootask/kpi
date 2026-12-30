import { getAuthToken } from '@/lib/dootask'
import type {
  Attachment,
  CAPAAction,
  CaseDetailResponse,
  Containment,
  DashboardResponse,
  ImportPreviewResponse,
  ImportRow,
  MeResponse,
  MetricsResponse,
  OutboxEvent,
  QCase,
  SLAPolicy,
} from '@/lib/types'

const BASE = '/apps/qms/api'

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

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
  opts: {
    method?: string
    body?: unknown
    idempotent?: boolean
  } = {},
): Promise<T> {
  const token = await getAuthToken()
  const headers: Record<string, string> = {}
  if (token) headers['Authorization'] = `Bearer ${token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.idempotent) headers['Idempotency-Key'] = makeIdempotencyKey()

  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })

  if (!res.ok) {
    let code = 'request_failed'
    let message = `HTTP ${res.status}`
    try {
      const errJson = (await res.json()) as { error?: string; message?: string }
      if (errJson.error) code = errJson.error
      if (errJson.message) message = errJson.message
    } catch {
      // ignore
    }
    throw new ApiError(res.status, code, message)
  }
  return (await res.json()) as T
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: () => request<DashboardResponse>('/dashboard'),
  getMetrics: () => request<MetricsResponse>('/metrics'),

  listCases: (params: Record<string, string>) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') sp.set(k, v)
    }
    const qs = sp.toString()
    return request<{ cases: QCase[]; total: number }>(`/cases${qs ? `?${qs}` : ''}`)
  },

  getCase: (id: string) => request<CaseDetailResponse>(`/cases/${encodeURIComponent(id)}`),

  createCase: (payload: Record<string, unknown>) =>
    request<{
      case: QCase
      auto_containment: Containment | null
      duplicate_suggestions: Array<{ linked_case_no?: string; reason: string }>
    }>('/cases', { method: 'POST', body: payload, idempotent: true }),

  triageCase: (id: string, payload: Record<string, unknown>) =>
    request<{ id: string; status: string; severity: string; version: number }>(
      `/cases/${encodeURIComponent(id)}/triage`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  listContainments: (status = 'all') =>
    request<{ containments: Containment[] }>(
      `/containments${status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  createContainment: (caseId: string, payload: Record<string, unknown>) =>
    request<{ containment: Containment }>(
      `/cases/${encodeURIComponent(caseId)}/containments`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  releaseContainment: (id: string, payload: Record<string, unknown>) =>
    request<{ containment: Containment }>(
      `/containments/${encodeURIComponent(id)}/release`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  createRootCause: (caseId: string, payload: Record<string, unknown>) =>
    request<{ root_cause: unknown }>(
      `/cases/${encodeURIComponent(caseId)}/root-causes`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  listActions: (status = 'all') =>
    request<{ actions: CAPAAction[] }>(
      `/actions${status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  createAction: (caseId: string, payload: Record<string, unknown>) =>
    request<{ action: CAPAAction }>(
      `/cases/${encodeURIComponent(caseId)}/actions`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  completeAction: (id: string, payload: Record<string, unknown>) =>
    request<{ action: CAPAAction }>(
      `/actions/${encodeURIComponent(id)}/complete`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  createVerificationPlan: (caseId: string, payload: Record<string, unknown>) =>
    request<{ verification: unknown; case_status: string }>(
      `/cases/${encodeURIComponent(caseId)}/verification-plan`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  verifyCase: (caseId: string, payload: Record<string, unknown>) =>
    request<{ verification: unknown; case_status: string; passed: boolean }>(
      `/cases/${encodeURIComponent(caseId)}/verify`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  closeCase: (caseId: string, payload: Record<string, unknown>) =>
    request<{ id: string; status: string }>(
      `/cases/${encodeURIComponent(caseId)}/close`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  reopenCase: (caseId: string, payload: Record<string, unknown>) =>
    request<{ id: string; status: string }>(
      `/cases/${encodeURIComponent(caseId)}/reopen`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  rejectCase: (caseId: string, payload: Record<string, unknown>) =>
    request<{ id: string; status: string }>(
      `/cases/${encodeURIComponent(caseId)}/reject`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  addComment: (caseId: string, content: string) =>
    request<{ comment: unknown }>(
      `/cases/${encodeURIComponent(caseId)}/comments`,
      { method: 'POST', body: { content } },
    ),

  uploadAttachment: async (caseId: string, file: File, entityType = 'case') => {
    const token = await getAuthToken()
    const fd = new FormData()
    fd.append('file', file)
    fd.append('entity_type', entityType)
    const res = await fetch(`${BASE}/cases/${encodeURIComponent(caseId)}/attachments`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    })
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      throw new ApiError(res.status, errJson.error || 'upload_failed', errJson.message || `HTTP ${res.status}`)
    }
    return (await res.json()) as { attachment: Attachment }
  },

  downloadAttachment: async (id: string, fileName: string) => {
    const token = await getAuthToken()
    const res = await fetch(`${BASE}/attachments/${encodeURIComponent(id)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new ApiError(res.status, 'download_failed', `HTTP ${res.status}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },

  downloadExport: async (endpoint: 'capa' | 'audit-pack', params: Record<string, string> = {}) => {
    const token = await getAuthToken()
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') sp.set(k, v)
    }
    const qs = sp.toString()
    const res = await fetch(`${BASE}/exports/${endpoint}${qs ? `?${qs}` : ''}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new ApiError(res.status, 'export_failed', `HTTP ${res.status}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `qms-${endpoint}-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },

  listSLAPolicies: () => request<{ policies: SLAPolicy[] }>('/sla-policies'),
  updateSLAPolicy: (id: string, payload: Partial<SLAPolicy>) =>
    request<{ updated: boolean }>(`/sla-policies/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  checkSLA: () =>
    request<{ escalated_count: number; escalated_cases: string[] }>('/sla/check', {
      method: 'POST',
    }),

  listOutbox: () => request<{ events: OutboxEvent[] }>('/outbox'),
  retryOutbox: (id: string) =>
    request<{ id: string; status: string }>(`/outbox/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),

  importPreview: (csvText: string) =>
    request<ImportPreviewResponse>('/cases/import-preview', {
      method: 'POST',
      body: { csv_text: csvText },
    }),

  importCommit: (rows: ImportRow[]) =>
    request<{ inserted_count: number; skipped_count: number; created_cases: string[] }>(
      '/cases/import-commit',
      { method: 'POST', body: { rows }, idempotent: true },
    ),
}
