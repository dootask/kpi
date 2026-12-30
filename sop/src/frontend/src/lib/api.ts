import { getAuthToken } from './dootask'
import type {
  AckRequirement,
  AuditEventItem,
  BlockingItem,
  DagValidation,
  DashboardResponse,
  DeviationItem,
  HandoffItem,
  MeResponse,
  ProcedureItem,
  ProcedureVersionDetail,
  ProcedureVersionSummary,
  RoleAssignment,
  RunAmendment,
  RunDetail,
  RunItem,
  RunSchedule,
  SettingsResponse,
  SopMetrics,
  StepRunItem,
} from './types'

export class ApiError extends Error {
  status: number
  code: string
  blockingItems: BlockingItem[]

  constructor(
    status: number,
    code: string,
    message: string,
    blockingItems: BlockingItem[] = [],
  ) {
    super(message)
    this.status = status
    this.code = code
    this.blockingItems = blockingItems
  }
}

function apiBase(): string {
  const base = import.meta.env.BASE_URL || '/apps/sop/'
  return base.endsWith('/') ? base.slice(0, -1) : base
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  idemKey?: string,
): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(init.headers || {})
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (idemKey) {
    headers.set('Idempotency-Key', idemKey)
  }
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }
  const url = `${apiBase()}${path}`
  const res = await fetch(url, { ...init, headers })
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
      String(parsed.code || `HTTP_${res.status}`),
      String(parsed.message || parsed.error || `Request failed (${res.status})`),
      Array.isArray(parsed.blockingItems)
        ? (parsed.blockingItems as BlockingItem[])
        : [],
    )
  }
  return parsed as unknown as T
}

export function newIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export const api = {
  getMe: () => request<MeResponse>('/api/me'),
  getDashboard: () => request<DashboardResponse>('/api/dashboard'),
  getMetrics: (params?: { siteId?: string; procedureId?: string }) => {
    const qs = new URLSearchParams()
    if (params?.siteId) qs.set('siteId', params.siteId)
    if (params?.procedureId) qs.set('procedureId', params.procedureId)
    const s = qs.toString()
    return request<SopMetrics>(`/api/sop-metrics${s ? `?${s}` : ''}`)
  },
  listProcedures: (params?: { status?: string; q?: string }) => {
    const qs = new URLSearchParams()
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.q) qs.set('q', params.q)
    const s = qs.toString()
    return request<{ items: ProcedureItem[] }>(`/api/procedures${s ? `?${s}` : ''}`)
  },
  createProcedure: (payload: {
    code: string
    title: string
    category: string
    description: string
    wikiRef: string
  }) =>
    request<{ procedure: ProcedureItem; initialVersion: ProcedureVersionSummary }>(
      '/api/procedures',
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('proc'),
    ),
  createVersionDraft: (
    procedureId: string,
    payload: { changeLevel: string; changeSummary: string },
  ) =>
    request<ProcedureVersionSummary>(
      `/api/procedures/${procedureId}/versions`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('ver'),
    ),
  getProcedureVersion: (versionId: string) =>
    request<ProcedureVersionDetail>(`/api/procedure-versions/${versionId}`),
  saveProcedureSteps: (
    versionId: string,
    payload: {
      expectedVersion: number
      steps: Array<Record<string, unknown>>
      edges: Array<Record<string, unknown>>
    },
  ) =>
    request<{ version: ProcedureVersionSummary; validation: DagValidation }>(
      `/api/procedure-versions/${versionId}/steps`,
      { method: 'PUT', body: JSON.stringify(payload) },
      newIdemKey('steps'),
    ),
  validateProcedure: (versionId: string) =>
    request<DagValidation>(`/api/procedure-versions/${versionId}/validate`, {
      method: 'POST',
      body: '{}',
    }),
  submitVersion: (
    versionId: string,
    payload: { changeLevel: string; changeSummary: string; expectedVersion: number },
  ) =>
    request<ProcedureVersionSummary>(
      `/api/procedure-versions/${versionId}/submit`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('submit-ver'),
    ),
  reviewVersion: (
    versionId: string,
    payload: { decision: 'approve' | 'return'; note: string; expectedVersion: number },
  ) =>
    request<ProcedureVersionSummary>(
      `/api/procedure-versions/${versionId}/review`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('rev-ver'),
    ),
  publishVersion: (
    versionId: string,
    payload: {
      effectiveAt?: string
      requiresReack: boolean
      siteIds: string[]
      expectedVersion: number
    },
  ) =>
    request<{ version: ProcedureVersionSummary; createdAckRequirements: number }>(
      `/api/procedure-versions/${versionId}/publish`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('pub-ver'),
    ),
  withdrawVersion: (
    versionId: string,
    payload: { previewOnly: boolean; reason: string; replacementNote: string },
  ) =>
    request<{
      version: ProcedureVersionSummary
      previewOnly: boolean
      impactedRunIds: string[]
      pausedRunCount: number
    }>(
      `/api/procedure-versions/${versionId}/withdraw`,
      { method: 'POST', body: JSON.stringify(payload) },
      payload.previewOnly ? undefined : newIdemKey('withdraw-ver'),
    ),
  listRoleAssignments: (siteId?: string) =>
    request<{ items: RoleAssignment[] }>(
      `/api/role-assignments${siteId ? `?siteId=${encodeURIComponent(siteId)}` : ''}`,
    ),
  updateRoleAssignments: (items: Array<Record<string, unknown>>) =>
    request<{ items: RoleAssignment[] }>(
      '/api/role-assignments',
      { method: 'PUT', body: JSON.stringify({ items }) },
      newIdemKey('ra'),
    ),
  listAcks: (params?: { scope?: 'mine' | 'all'; status?: string }) => {
    const qs = new URLSearchParams()
    if (params?.scope) qs.set('scope', params.scope)
    if (params?.status) qs.set('status', params.status)
    const s = qs.toString()
    return request<{ items: AckRequirement[] }>(
      `/api/acknowledgements/pending${s ? `?${s}` : ''}`,
    )
  },
  acknowledgeRequirement: (reqId: string, contentDigest: string) =>
    request<AckRequirement>(
      `/api/ack-requirements/${reqId}/acknowledge`,
      { method: 'POST', body: JSON.stringify({ contentDigest }) },
      newIdemKey('ack'),
    ),
  listSchedules: () => request<{ items: RunSchedule[] }>('/api/run-schedules'),
  createSchedule: (payload: {
    procedureId: string
    siteId: string
    timezone: string
    recurrence: string
    triggerTime: string
  }) =>
    request<RunSchedule>(
      '/api/run-schedules',
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('sched'),
    ),
  listRuns: (params?: { status?: string; siteId?: string }) => {
    const qs = new URLSearchParams()
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.siteId && params.siteId !== 'all') qs.set('siteId', params.siteId)
    const s = qs.toString()
    return request<{ items: RunItem[] }>(`/api/runs${s ? `?${s}` : ''}`)
  },
  createRun: (payload: {
    versionId: string
    siteId: string
    businessDate: string
    timezone: string
  }) =>
    request<{ run: RunItem; startBlockers: BlockingItem[] }>(
      '/api/runs',
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('run'),
    ),
  getRun: (runId: string) => request<RunDetail>(`/api/runs/${runId}`),
  startRun: (runId: string) =>
    request<RunItem>(
      `/api/runs/${runId}/start`,
      { method: 'POST', body: '{}' },
      newIdemKey('start-run'),
    ),
  startStep: (stepRunId: string) =>
    request<StepRunItem>(
      `/api/step-runs/${stepRunId}/start`,
      { method: 'POST', body: '{}' },
      newIdemKey('start-step'),
    ),
  submitStep: (
    stepRunId: string,
    payload: {
      values: Record<string, unknown>
      evidenceFileIds?: string[]
      note?: string
      expectedVersion?: number
    },
  ) =>
    request<{ stepRun: StepRunItem; run: RunItem }>(
      `/api/step-runs/${stepRunId}/submit`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('submit-step'),
    ),
  reviewStep: (
    stepRunId: string,
    payload: { decision: 'verified' | 'return'; note: string; expectedVersion?: number },
  ) =>
    request<{ stepRun: StepRunItem; run: RunItem }>(
      `/api/step-runs/${stepRunId}/review`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('rev-step'),
    ),
  skipStep: (stepRunId: string, reason: string) =>
    request<{ stepRun: StepRunItem; run: RunItem }>(
      `/api/step-runs/${stepRunId}/skip`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      newIdemKey('skip-step'),
    ),
  pauseRun: (runId: string, reason: string) =>
    request<RunItem>(
      `/api/runs/${runId}/pause`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      newIdemKey('pause-run'),
    ),
  resumeRun: (runId: string, note: string) =>
    request<RunItem>(
      `/api/runs/${runId}/resume`,
      { method: 'POST', body: JSON.stringify({ note }) },
      newIdemKey('resume-run'),
    ),
  listDeviations: () => request<{ items: DeviationItem[] }>('/api/deviations'),
  requestDeviation: (
    runId: string,
    payload: { stepKey: string; reason: string; scopeNote: string },
  ) =>
    request<DeviationItem>(
      `/api/runs/${runId}/deviations`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('dev'),
    ),
  reviewDeviation: (
    devId: string,
    payload: { decision: 'approve' | 'reject'; note: string },
  ) =>
    request<DeviationItem>(
      `/api/deviations/${devId}/review`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('rev-dev'),
    ),
  listHandoffs: () => request<{ items: HandoffItem[] }>('/api/handoffs'),
  createHandoff: (
    runId: string,
    payload: { roleKey: string; toUser: number; toUserName: string; note: string },
  ) =>
    request<HandoffItem>(
      `/api/runs/${runId}/handoffs`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('ho'),
    ),
  acceptHandoff: (handoffId: string) =>
    request<HandoffItem>(
      `/api/handoffs/${handoffId}/accept`,
      { method: 'POST', body: '{}' },
      newIdemKey('acc-ho'),
    ),
  completeRun: (runId: string, note: string) =>
    request<RunItem>(
      `/api/runs/${runId}/complete`,
      { method: 'POST', body: JSON.stringify({ note }) },
      newIdemKey('comp-run'),
    ),
  terminateRun: (runId: string, reason: string) =>
    request<RunItem>(
      `/api/runs/${runId}/terminate`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      newIdemKey('term-run'),
    ),
  amendRun: (
    runId: string,
    payload: {
      reason: string
      approverName: string
      delta: Record<string, unknown>
    },
  ) =>
    request<RunAmendment>(
      `/api/runs/${runId}/amendments`,
      { method: 'POST', body: JSON.stringify(payload) },
      newIdemKey('amd'),
    ),
  exportCsv: (payload: { kind: string; runId?: string }) =>
    request<{ downloadUrl: string }>('/api/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadFile: async (file: File): Promise<{ id: string; originalName: string }> => {
    const fd = new FormData()
    fd.append('file', file)
    return request<{ id: string; originalName: string }>('/api/files', {
      method: 'POST',
      body: fd,
    })
  },
  getSettings: () => request<SettingsResponse>('/api/settings'),
  listAuditEvents: (limit = 50) =>
    request<{ items: AuditEventItem[] }>(`/api/audit-events?limit=${limit}`),
  deleteDraft: (kind: 'procedure' | 'procedure_version', id: string) =>
    request<{ deleted: boolean }>(`/api/drafts/${kind}/${id}`, {
      method: 'DELETE',
    }),
  downloadUrl: (rel: string) => `${apiBase()}/${rel.replace(/^\/+/, '')}`,
}
