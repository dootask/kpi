import { getAuthToken } from './dootask'
import type {
  AcceptanceItem,
  AlertItem,
  AssessmentItem,
  AssessmentPreviewResult,
  AuditEventItem,
  ControlItem,
  ControlMetrics,
  ControlRunItem,
  DashboardData,
  HeatmapResponse,
  ImportPreviewResponse,
  IndicatorItem,
  MatrixVersion,
  MeResponse,
  ObservationItem,
  ResponseItem,
  ReviewTodoItem,
  RiskDetailResponse,
  RiskItem,
} from './types'

const BASE = '/apps/risk/api'

export class ApiError extends Error {
  status: number
  code: string
  blockingItems?: Array<Record<string, unknown>>

  constructor(
    status: number,
    code: string,
    message: string,
    blockingItems?: Array<Record<string, unknown>>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.blockingItems = blockingItems
  }
}

function genIdemKey(): string {
  return `rk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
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
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.idempotent) headers['Idempotency-Key'] = genIdemKey()

  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let data: Record<string, unknown> = {}
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    data = {}
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code || 'HTTP_ERROR'),
      String(data.message || data.error || `Request failed (${res.status})`),
      Array.isArray(data.blockingItems)
        ? (data.blockingItems as Array<Record<string, unknown>>)
        : undefined,
    )
  }
  return data as unknown as T
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: () => request<DashboardData>('/dashboard'),
  getHeatmap: (params?: { matrixVersionId?: string; asOf?: string }) => {
    const sp = new URLSearchParams()
    if (params?.matrixVersionId) sp.set('matrix_version_id', params.matrixVersionId)
    if (params?.asOf) sp.set('as_of', params.asOf)
    const qs = sp.toString()
    return request<HeatmapResponse>(`/heatmap${qs ? `?${qs}` : ''}`)
  },

  listRisks: (params?: {
    status?: string
    category?: string
    band?: string
    q?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.category && params.category !== 'all') sp.set('category', params.category)
    if (params?.band && params.band !== 'all') sp.set('band', params.band)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return request<{ items: RiskItem[]; as_of: string }>(
      `/risks${qs ? `?${qs}` : ''}`,
    )
  },
  getRisk: (id: string) => request<RiskDetailResponse>(`/risks/${encodeURIComponent(id)}`),
  createRisk: (body: Record<string, unknown>) =>
    request<RiskItem>('/risks', { method: 'POST', body, idempotent: true }),
  updateRisk: (id: string, body: Record<string, unknown>) =>
    request<RiskItem>(`/risks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      idempotent: true,
    }),
  activateRisk: (id: string, expectedVersion: number) =>
    request<RiskItem>(`/risks/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
      body: { expectedVersion },
      idempotent: true,
    }),
  mergeRisks: (
    sourceId: string,
    targetRiskId: string,
    reason: string,
    expectedVersion: number,
  ) =>
    request<{ source: RiskItem; target: RiskItem }>(
      `/risks/${encodeURIComponent(sourceId)}/merge`,
      {
        method: 'POST',
        body: { targetRiskId, reason, expectedVersion },
        idempotent: true,
      },
    ),
  closeRisk: (id: string, reason: string, expectedVersion: number) =>
    request<RiskItem>(`/risks/${encodeURIComponent(id)}/close`, {
      method: 'POST',
      body: { reason, expectedVersion },
      idempotent: true,
    }),
  reopenRisk: (id: string, reason: string, expectedVersion: number) =>
    request<RiskItem>(`/risks/${encodeURIComponent(id)}/reopen`, {
      method: 'POST',
      body: { reason, expectedVersion },
      idempotent: true,
    }),
  deleteDraft: (kind: 'risk' | 'matrix' | 'assessment', id: string) =>
    request<{ deleted: boolean }>(
      `/drafts/${kind}/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  listMatrices: () => request<{ items: MatrixVersion[] }>('/matrices'),
  createMatrixDraft: (body: Record<string, unknown>) =>
    request<MatrixVersion>('/matrices', {
      method: 'POST',
      body,
      idempotent: true,
    }),
  publishMatrix: (id: string, expectedVersion: number) =>
    request<MatrixVersion>(`/matrices/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: { expectedVersion },
      idempotent: true,
    }),

  previewAssessment: (riskId: string, body: Record<string, unknown>) =>
    request<AssessmentPreviewResult>(
      `/risks/${encodeURIComponent(riskId)}/assessments/preview`,
      { method: 'POST', body },
    ),
  saveAssessmentDraft: (riskId: string, body: Record<string, unknown>) =>
    request<AssessmentItem>(`/risks/${encodeURIComponent(riskId)}/assessments`, {
      method: 'POST',
      body,
      idempotent: true,
    }),
  submitAssessment: (id: string, expectedVersion: number) =>
    request<AssessmentItem>(`/assessments/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: { expectedVersion },
      idempotent: true,
    }),
  reviewAssessment: (
    id: string,
    decision: 'approve' | 'return',
    comment: string,
    expectedVersion: number,
  ) =>
    request<AssessmentItem>(`/assessments/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: { decision, comment, expectedVersion },
      idempotent: true,
    }),

  listControls: () => request<{ items: ControlItem[] }>('/controls'),
  createControl: (body: Record<string, unknown>) =>
    request<{ control: ControlItem; initialRun: ControlRunItem | null }>(
      '/controls',
      { method: 'POST', body, idempotent: true },
    ),
  listControlRuns: (params?: { period?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.period && params.period !== 'all') sp.set('period', params.period)
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    const qs = sp.toString()
    return request<{ items: ControlRunItem[]; metrics: ControlMetrics }>(
      `/control-runs${qs ? `?${qs}` : ''}`,
    )
  },
  submitControlEvidence: (
    runId: string,
    evidenceIds: string[],
    notes: string,
    expectedVersion: number,
  ) =>
    request<ControlRunItem>(
      `/control-runs/${encodeURIComponent(runId)}/submit`,
      {
        method: 'POST',
        body: { evidenceIds, notes, expectedVersion },
        idempotent: true,
      },
    ),
  testControlRun: (
    runId: string,
    result: 'passed' | 'failed',
    reason: string,
    expectedVersion: number,
  ) =>
    request<ControlRunItem>(`/control-runs/${encodeURIComponent(runId)}/test`, {
      method: 'POST',
      body: { result, reason, expectedVersion },
      idempotent: true,
    }),

  listIndicators: () => request<{ items: IndicatorItem[] }>('/indicators'),
  configureIndicator: (body: Record<string, unknown>) =>
    request<IndicatorItem>('/indicators', {
      method: 'POST',
      body,
      idempotent: true,
    }),
  listObservations: (indicatorId: string) =>
    request<{ indicator: IndicatorItem; items: ObservationItem[] }>(
      `/indicators/${encodeURIComponent(indicatorId)}/observations`,
    ),
  recordObservation: (indicatorId: string, body: Record<string, unknown>) =>
    request<{
      observation: ObservationItem
      activeAlert: AlertItem | null
      deduplicated: boolean
    }>(`/indicators/${encodeURIComponent(indicatorId)}/observations`, {
      method: 'POST',
      body,
      idempotent: true,
    }),

  listAlerts: (state?: string) => {
    const qs = state && state !== 'all' ? `?state=${encodeURIComponent(state)}` : ''
    return request<{ items: AlertItem[] }>(`/alerts${qs}`)
  },
  acknowledgeAlert: (id: string, note: string) =>
    request<AlertItem>(`/alerts/${encodeURIComponent(id)}/acknowledge`, {
      method: 'POST',
      body: { note },
      idempotent: true,
    }),

  listResponses: (riskId?: string) => {
    const qs = riskId ? `?risk_id=${encodeURIComponent(riskId)}` : ''
    return request<{ items: ResponseItem[] }>(`/responses${qs}`)
  },
  createResponse: (riskId: string, body: Record<string, unknown>) =>
    request<ResponseItem>(`/risks/${encodeURIComponent(riskId)}/responses`, {
      method: 'POST',
      body,
      idempotent: true,
    }),
  submitResponse: (
    id: string,
    proofNote: string,
    fileIds: string[],
    expectedVersion: number,
  ) =>
    request<ResponseItem>(`/responses/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: { proofNote, fileIds, expectedVersion },
      idempotent: true,
    }),
  verifyResponse: (
    id: string,
    result: 'verified' | 'returned',
    note: string,
    expectedVersion: number,
  ) =>
    request<ResponseItem>(`/responses/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: { result, note, expectedVersion },
      idempotent: true,
    }),

  listAcceptances: (riskId?: string) => {
    const qs = riskId ? `?risk_id=${encodeURIComponent(riskId)}` : ''
    return request<{ items: AcceptanceItem[] }>(`/acceptances${qs}`)
  },
  requestAcceptance: (riskId: string, body: Record<string, unknown>) =>
    request<AcceptanceItem>(
      `/risks/${encodeURIComponent(riskId)}/acceptances`,
      { method: 'POST', body, idempotent: true },
    ),
  reviewAcceptance: (
    id: string,
    decision: 'approve' | 'reject' | 'revoke',
    reason: string,
    expectedVersion: number,
  ) =>
    request<AcceptanceItem>(`/acceptances/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: { decision, reason, expectedVersion },
      idempotent: true,
    }),

  listReviews: () => request<{ items: ReviewTodoItem[] }>('/reviews'),
  sweepExpiredAcceptances: (asOfDate?: string) =>
    request<{ expiredCount: number; asOfDate: string }>('/reviews/sweep', {
      method: 'POST',
      body: asOfDate ? { asOfDate } : {},
    }),

  previewImport: (body: Record<string, unknown>) =>
    request<ImportPreviewResponse>('/imports/preview', { method: 'POST', body }),
  commitImport: (id: string) =>
    request<{ id: string; committedCount: number; skippedCount: number }>(
      `/imports/${encodeURIComponent(id)}/commit`,
      { method: 'POST', body: {}, idempotent: true },
    ),

  createExport: (kind = 'risk_register') =>
    request<{
      job_id: string
      downloadUrl: string
      filename: string
      rowCount: number
    }>('/exports', { method: 'POST', body: { kind }, idempotent: true }),

  listAuditEvents: (limit = 40) =>
    request<{ items: AuditEventItem[] }>(`/audit-events?limit=${limit}`),

  linkHostTask: (
    entityType: string,
    entityId: string,
    hostTaskId: number,
    title: string,
  ) =>
    request<{ id: string }>('/task-links', {
      method: 'POST',
      body: { entityType, entityId, hostTaskId, title },
    }),

  uploadFile: async (file: File): Promise<{ id: string; fileName: string }> => {
    const token = await getAuthToken()
    const fd = new FormData()
    fd.append('file', file)
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${BASE}/files`, {
      method: 'POST',
      headers,
      body: fd,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new ApiError(
        res.status,
        String(data.code || 'UPLOAD_ERROR'),
        String(data.message || data.error || '上传失败'),
      )
    }
    return data as { id: string; fileName: string }
  },
}
