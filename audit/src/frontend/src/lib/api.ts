import { getAuthToken } from './dootask'
import type {
  AuditEvent,
  AuditFinding,
  AuditPlan,
  AuditProject,
  AuditTemplate,
  BackupManifest,
  DashboardSummary,
  EvidenceItem,
  EvidenceRequest,
  FindingResponse,
  ImportRun,
  MeResponse,
  Population,
  ProjectDetailResponse,
  ProjectMetrics,
  RemediationAction,
  ReportVersion,
  RoleBinding,
  SampleItem,
  SampleSet,
  Workpaper,
} from './types'

const BASE = '/apps/audit/api'

export class ApiError extends Error {
  status: number
  code: string
  blockingItems: Array<{ type?: string; code?: string; message?: string }>

  constructor(
    status: number,
    code: string,
    message: string,
    blockingItems: Array<{ type?: string; code?: string; message?: string }> = [],
  ) {
    super(message)
    this.status = status
    this.code = code
    this.blockingItems = blockingItems
  }
}

function makeIdemKey(): string {
  return `au-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function request<T>(
  path: string,
  options: RequestInit & { idempotent?: boolean } = {},
): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(options.headers || {})
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }
  if (options.idempotent && !headers.has('Idempotency-Key')) {
    headers.set('Idempotency-Key', makeIdemKey())
  }
  const resp = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
  })
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = { message: text }
    }
  }
  if (!resp.ok) {
    const msg =
      String(parsed.message || parsed.error || '') || `HTTP ${resp.status}`
    const code = String(parsed.code || `HTTP_${resp.status}`)
    const blockers = Array.isArray(parsed.blockingItems)
      ? (parsed.blockingItems as Array<{
          type?: string
          code?: string
          message?: string
        }>)
      : []
    throw new ApiError(resp.status, code, msg, blockers)
  }
  return parsed as unknown as T
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: () => request<DashboardSummary>('/dashboard'),
  listPlans: () => request<{ items: AuditPlan[] }>('/plans'),
  createPlan: (payload: {
    year: number
    title: string
    budgetHours: number
    endDate: string
  }) =>
    request<AuditPlan>('/plans', {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  listProjects: (params?: { status?: string; keyword?: string; year?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.keyword) sp.set('keyword', params.keyword)
    if (params?.year && params.year !== 'all') sp.set('year', params.year)
    const qs = sp.toString()
    return request<{ items: AuditProject[]; as_of: string }>(
      `/projects${qs ? `?${qs}` : ''}`,
    )
  },
  getProject: (id: string) => request<ProjectDetailResponse>(`/projects/${id}`),
  createProject: (payload: Record<string, unknown>) =>
    request<AuditProject>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  updateProject: (id: string, payload: Record<string, unknown>) =>
    request<AuditProject>(`/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  approveProject: (
    id: string,
    payload: { reviewerId: number; reviewerName: string; expectedVersion?: number },
  ) =>
    request<AuditProject>(`/projects/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  startFieldwork: (
    id: string,
    payload: { programTitle?: string; criteria?: string[] },
  ) =>
    request<{ project: AuditProject }>(`/projects/${id}/start`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  closeProject: (id: string) =>
    request<AuditProject>(`/projects/${id}/close`, {
      method: 'POST',
      body: '{}',
      idempotent: true,
    }),
  abortProject: (id: string, reason: string) =>
    request<AuditProject>(`/projects/${id}/abort`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
      idempotent: true,
    }),
  handoverProject: (
    id: string,
    payload: {
      newLeadId: number
      newLeadName: string
      reason: string
      deactivatePrevious: boolean
    },
  ) =>
    request<AuditProject>(`/projects/${id}/handover`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getMetrics: (projectId: string, asOf?: string) =>
    request<ProjectMetrics>(
      `/projects/${projectId}/metrics${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}`,
    ),

  // Population & Sampling
  previewImport: (projectId: string, csv: string) =>
    request<ImportRun>('/imports/preview', {
      method: 'POST',
      body: JSON.stringify({ projectId, csv }),
    }),
  commitImport: (
    runId: string,
    payload: { name?: string; appendFromPopulationId?: string },
  ) =>
    request<Population>(`/imports/${runId}/commit`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  previewSample: (
    populationId: string,
    payload: {
      method: string
      seed: number
      sampleSize: number
      manualKeys?: string[]
      justification?: string
    },
  ) =>
    request<{
      populationId: string
      populationVersionNo: number
      method: string
      seed: number
      algorithmVersion: string
      selectedCount: number
      items: SampleItem[]
    }>(`/populations/${populationId}/sample-preview`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  freezeSample: (
    populationId: string,
    payload: {
      method: string
      seed: number
      sampleSize: number
      manualKeys?: string[]
      justification?: string
    },
  ) =>
    request<SampleSet>(`/populations/${populationId}/sample-sets`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),

  // Evidence Requests & Files
  listEvidenceRequests: (projectId?: string) =>
    request<{ items: EvidenceRequest[] }>(
      `/evidence-requests${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`,
    ),
  createEvidenceRequest: (projectId: string, payload: Record<string, unknown>) =>
    request<EvidenceRequest>(`/projects/${projectId}/evidence-requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  submitEvidenceResponse: (
    requestId: string,
    payload: {
      fileId?: string
      filename: string
      note?: string
      classification?: string
    },
  ) =>
    request<EvidenceItem>(`/evidence-requests/${requestId}/responses`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  reviewEvidenceRequest: (
    requestId: string,
    decision: 'accept' | 'return',
    reason: string,
  ) =>
    request<{ ok: boolean }>(`/evidence-requests/${requestId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),
  uploadFile: async (
    file: File,
    classification = 'restricted',
  ): Promise<{ id: string; filename: string; sha256: string; sizeBytes: number }> => {
    const token = await getAuthToken()
    const fd = new FormData()
    fd.append('classification', classification)
    fd.append('file', file)
    const headers = new Headers()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const resp = await fetch(`${BASE}/files`, {
      method: 'POST',
      headers,
      body: fd,
    })
    const data = (await resp.json()) as Record<string, unknown>
    if (!resp.ok) {
      throw new ApiError(
        resp.status,
        String(data.code || 'UPLOAD_FAILED'),
        String(data.message || data.error || 'Upload failed'),
      )
    }
    return data as { id: string; filename: string; sha256: string; sizeBytes: number }
  },

  // Workpapers
  createWorkpaper: (projectId: string, payload: Record<string, unknown>) =>
    request<Workpaper>(`/projects/${projectId}/workpapers`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  submitWorkpaper: (
    id: string,
    payload: { conclusion: string; executionNotes?: string },
  ) =>
    request<Workpaper>(`/workpapers/${id}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  reviewWorkpaper: (
    id: string,
    payload: { decision: 'accept' | 'return'; reason: string },
  ) =>
    request<Workpaper>(`/workpapers/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),

  // Findings & Remediation Actions
  listFindings: (params?: {
    projectId?: string
    severity?: string
    status?: string
    overdue?: boolean
    keyword?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.projectId) sp.set('projectId', params.projectId)
    if (params?.severity && params.severity !== 'all')
      sp.set('severity', params.severity)
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.overdue) sp.set('overdue', 'true')
    if (params?.keyword) sp.set('keyword', params.keyword)
    const qs = sp.toString()
    return request<{ items: AuditFinding[]; as_of: string }>(
      `/findings${qs ? `?${qs}` : ''}`,
    )
  },
  createFinding: (projectId: string, payload: Record<string, unknown>) =>
    request<AuditFinding>(`/projects/${projectId}/findings`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  respondFinding: (
    findingId: string,
    payload: { kind: 'confirm' | 'objection' | 'supplement'; text: string },
  ) =>
    request<FindingResponse>(`/findings/${findingId}/responses`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  issueFinding: (
    findingId: string,
    payload: { auditeeId?: number; auditeeName?: string },
  ) =>
    request<AuditFinding>(`/findings/${findingId}/issue`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  assignAction: (findingId: string, payload: Record<string, unknown>) =>
    request<RemediationAction>(`/findings/${findingId}/actions`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  approveExtension: (
    actionId: string,
    payload: { newDue: string; reason: string },
  ) =>
    request<RemediationAction>(`/actions/${actionId}/extensions`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  submitAction: (
    actionId: string,
    payload: { completionNote: string; evidenceFileId?: string },
  ) =>
    request<RemediationAction>(`/actions/${actionId}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  verifyAction: (
    actionId: string,
    payload: { result: 'passed' | 'failed'; note: string },
  ) =>
    request<{ action: RemediationAction; findingClosed: boolean }>(
      `/actions/${actionId}/verify`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idempotent: true,
      },
    ),
  acceptFindingRisk: (
    findingId: string,
    payload: { reason: string; expiresOn: string },
  ) =>
    request<{ finding: AuditFinding }>(`/findings/${findingId}/risk-acceptances`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  reopenFinding: (findingId: string, payload: { reason: string }) =>
    request<{ finding: AuditFinding }>(`/findings/${findingId}/reopen`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),

  // Reports, Exports, Settings, Templates, Audit Events, Backup
  previewReport: (projectId: string, payload: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/projects/${projectId}/reports/preview`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  releaseReport: (projectId: string, payload: Record<string, unknown>) =>
    request<ReportVersion>(`/projects/${projectId}/reports`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotent: true,
    }),
  createExport: (kind: string, projectId = '') =>
    request<{ jobId: string; filename: string; downloadUrl: string }>('/exports', {
      method: 'POST',
      body: JSON.stringify({ kind, projectId }),
    }),
  listAuditEvents: (limit = 60) =>
    request<{ items: AuditEvent[] }>(`/audit-events?limit=${limit}`),
  getSettings: () =>
    request<{
      settings: Record<string, unknown>
      roles: RoleBinding[]
      storageUsedBytes: number
      storageQuotaBytes: number
    }>('/settings'),
  updateSettings: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  upsertRole: (payload: {
    userid: number
    nickname: string
    role: string
    domainId: string
    active: boolean
  }) =>
    request<RoleBinding>('/roles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteRole: (id: string) =>
    request<{ deleted: boolean }>(`/roles/${id}`, { method: 'DELETE' }),
  listTemplates: () => request<{ items: AuditTemplate[] }>('/templates'),
  createTemplate: (payload: {
    code: string
    name: string
    kind: string
    content: Record<string, unknown>
  }) =>
    request<AuditTemplate>('/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getBackupManifest: () => request<BackupManifest>('/backup/manifest'),
  deleteDraft: (kind: 'project' | 'workpaper' | 'finding', id: string) =>
    request<{ deleted: boolean }>(`/drafts/${kind}/${id}`, { method: 'DELETE' }),
  recordTaskLink: (payload: {
    entityType: string
    entityId: string
    hostTaskId: number
    title: string
  }) =>
    request<Record<string, unknown>>('/task-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
}
