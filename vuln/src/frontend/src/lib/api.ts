import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEvent,
  DashboardSummary,
  ExceptionRecord,
  ImportRun,
  MeResponse,
  MergePreview,
  RemediationPlan,
  ScanRun,
  Settings,
  TemplateItem,
  TriagePreview,
  VulnInstance,
  VulnMetrics,
  VulnSystem,
} from '@/lib/types'

const BASE = '/apps/vuln/api'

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

let rolePreviewHeader = ''

export function setRolePreview(role: string): void {
  rolePreviewHeader = role
}

function makeIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function request<T>(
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
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (rolePreviewHeader) {
    headers['X-Vuln-Role-Preview'] = rolePreviewHeader
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const method = options.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    headers['Idempotency-Key'] = options.idempotencyKey ?? makeIdemKey(method)
  }

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options.retried) {
    invalidateAppTokenCache()
    return request<T>(path, { ...options, retried: true })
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
    throw new ApiError(
      res.status,
      String(parsed.code ?? 'request_failed'),
      String(parsed.message ?? `HTTP ${res.status}`),
      parsed.request_id ? String(parsed.request_id) : undefined,
    )
  }
  return parsed as unknown as T
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: () => request<DashboardSummary>('/dashboard'),
  getMetrics: () => request<VulnMetrics>('/vuln-metrics'),
  getSettings: () => request<Settings>('/settings'),
  updateSettings: (payload: Partial<Settings>) =>
    request<Settings>('/settings', { method: 'PUT', body: payload }),

  listSystems: () => request<{ items: Array<VulnSystem> }>('/systems'),
  createSystem: (payload: {
    code: string
    name: string
    description?: string
    criticality: string
    exposure: string
    owner_id?: number
    owner_name?: string
  }) => request<VulnSystem>('/systems', { method: 'POST', body: payload }),

  listTemplates: () => request<{ items: Array<TemplateItem> }>('/templates'),
  listScanRuns: () => request<{ items: Array<ScanRun> }>('/scan-runs'),
  previewScanImport: (payload: {
    format: string
    source: string
    system_id?: string
    system_code?: string
    external_run_key?: string
    scope_manifest?: string
    is_complete_scope?: boolean
    coverage_proof?: string
    content: string
  }) => request<ImportRun>('/scan-runs/preview', { method: 'POST', body: payload }),
  commitScanRun: (payload: {
    import_id: string
    external_run_key?: string
    scope_manifest?: string
    is_complete_scope?: boolean
    coverage_proof?: string
  }) => request<ScanRun>('/scan-runs', { method: 'POST', body: payload }),

  listInstances: (params: Record<string, string>) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') qs.set(k, v)
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<{ items: Array<VulnInstance>; next_cursor: string; as_of: string }>(
      `/instances${suffix}`,
    )
  },
  getInstance: (id: string) => request<VulnInstance>(`/instances/${id}`),
  previewTriage: (id: string) =>
    request<TriagePreview>(`/instances/${id}/triage-preview`, { method: 'POST', body: {} }),
  triageInstance: (
    id: string,
    payload: { priority: string; sla_due?: string; reason: string; expected_version: number },
  ) => request<VulnInstance>(`/instances/${id}/triage`, { method: 'POST', body: payload }),
  assignOwner: (
    id: string,
    payload: { owner_id: number; owner_name: string; reason?: string; expected_version: number },
  ) => request<VulnInstance>(`/instances/${id}/assign`, { method: 'POST', body: payload }),
  startRemediation: (
    id: string,
    payload: { blocked_reason?: string; note?: string; expected_version: number },
  ) => request<VulnInstance>(`/instances/${id}/start`, { method: 'POST', body: payload }),
  submitFix: (
    id: string,
    payload: { change_ref: string; fix_evidence: string; expected_version: number },
  ) => request<VulnInstance>(`/instances/${id}/submit-fix`, { method: 'POST', body: payload }),
  approveExtension: (
    id: string,
    payload: { new_sla_due: string; reason: string; expected_version: number },
  ) => request<VulnInstance>(`/instances/${id}/extensions`, { method: 'POST', body: payload }),
  verifyRetest: (
    id: string,
    payload: {
      scan_run_id?: string
      coverage_manifest: string
      result: 'passed' | 'failed'
      notes?: string
      expected_version: number
    },
  ) => request<VulnInstance>(`/instances/${id}/retests`, { method: 'POST', body: payload }),
  requestException: (
    id: string,
    payload: {
      type: 'false_positive' | 'accepted_risk'
      reason: string
      compensating_control?: string
      expires_at?: string
      expected_version: number
    },
  ) => request<ExceptionRecord>(`/instances/${id}/exceptions`, { method: 'POST', body: payload }),
  reopenInstance: (
    id: string,
    payload: { reason: string; expected_version: number },
  ) => request<VulnInstance>(`/instances/${id}/reopen`, { method: 'POST', body: payload }),
  previewMerge: (payload: { target_instance_id: string; source_instance_ids: Array<string> }) =>
    request<MergePreview>('/instances/merge-preview', { method: 'POST', body: payload }),
  mergeInstances: (payload: {
    target_instance_id: string
    source_instance_ids: Array<string>
    reason: string
  }) => request<VulnInstance>('/instances/merge', { method: 'POST', body: payload }),
  splitInstance: (
    id: string,
    payload: { observation_ids: Array<string>; component_location?: string; reason: string },
  ) => request<VulnInstance>(`/instances/${id}/split`, { method: 'POST', body: payload }),

  listPlans: () => request<{ items: Array<RemediationPlan> }>('/remediation-plans'),
  createPlan: (payload: {
    title: string
    owner_id?: number
    owner_name?: string
    target_date?: string
    change_ref?: string
    notes?: string
    instance_ids: Array<string>
  }) => request<RemediationPlan>('/remediation-plans', { method: 'POST', body: payload }),
  activatePlan: (id: string, expectedVersion: number) =>
    request<RemediationPlan>(`/remediation-plans/${id}/activate`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
    }),
  deleteDraft: (kind: 'remediation_plan' | 'template', id: string) =>
    request<{ deleted: boolean }>(`/drafts/${kind}/${id}`, { method: 'DELETE' }),

  listExceptions: (status?: string) =>
    request<{ items: Array<ExceptionRecord> }>(
      `/exceptions${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  reviewException: (
    id: string,
    payload: { decision: 'approve' | 'reject'; review_note?: string; expected_version: number },
  ) => request<ExceptionRecord>(`/exceptions/${id}/review`, { method: 'POST', body: payload }),
  revokeException: (
    id: string,
    payload: { reason: string; expected_version: number },
  ) => request<ExceptionRecord>(`/exceptions/${id}/revoke`, { method: 'POST', body: payload }),

  linkTask: (payload: {
    entity_type: string
    entity_id: string
    external_task_id: string
    task_title: string
    assignee_name?: string
  }) => request('/task-links', { method: 'POST', body: payload }),

  listAuditEvents: (limit = 40) =>
    request<{ items: Array<AuditEvent> }>(`/audit-events?limit=${limit}`),

  createExport: (payload: {
    system_id?: string
    status?: string
    priority?: string
    overdue?: string
  }) => request<{ id: string; row_count: number }>('/exports', { method: 'POST', body: payload }),

  async downloadExportCsv(exportId: string): Promise<void> {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    if (rolePreviewHeader) headers['X-Vuln-Role-Preview'] = rolePreviewHeader
    const res = await fetch(`${BASE}/exports/${exportId}/download`, { headers })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `vuln-report-${exportId.slice(0, 8)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },
}
