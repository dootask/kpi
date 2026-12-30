import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEventItem,
  ClaimDetail,
  ClaimSummary,
  CoveragePreviewResponse,
  CurrentUser,
  DeadlineItem,
  IncidentItem,
  InsuranceMetrics,
  PolicyTerm,
  RequirementTemplate,
} from '@/lib/types'

const BASE = '/apps/insurance/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function req<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    retryAuth?: boolean
  },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options?.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

  const resp = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (resp.status === 401 && options?.retryAuth !== false) {
    invalidateAppTokenCache()
    return req<T>(path, { ...options, retryAuth: false })
  }

  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = {}
  }

  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.code ?? 'HTTP_ERROR'),
      String(parsed.message ?? parsed.error ?? `请求失败 (${resp.status})`),
    )
  }
  return parsed as T
}

function idem(): string {
  return `ins_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export const api = {
  getMe: () => req<CurrentUser>('/me'),
  getMetrics: () => req<InsuranceMetrics>('/insurance-metrics'),
  listPolicies: (params?: { status?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return req<{ items: Array<PolicyTerm>; as_of: string }>(`/policies${qs ? `?${qs}` : ''}`)
  },
  getPolicy: (id: string) => req<PolicyTerm>(`/policies/${id}`),
  createPolicy: (body: Record<string, unknown>) =>
    req<PolicyTerm>('/policies', { method: 'POST', body, idempotencyKey: idem() }),
  verifyPolicy: (id: string, body: Record<string, unknown>) =>
    req<PolicyTerm>(`/policies/${id}/verify`, { method: 'POST', body, idempotencyKey: idem() }),
  recordEndorsement: (id: string, body: Record<string, unknown>) =>
    req<PolicyTerm>(`/policies/${id}/endorsements`, { method: 'POST', body, idempotencyKey: idem() }),

  listIncidents: (q?: string) =>
    req<{ items: Array<IncidentItem> }>(`/incidents${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createIncident: (body: Record<string, unknown>) =>
    req<IncidentItem>('/incidents', { method: 'POST', body, idempotencyKey: idem() }),
  previewCoverage: (incidentId: string) =>
    req<CoveragePreviewResponse>(`/incidents/${incidentId}/coverage-preview`, { method: 'POST' }),

  listClaims: (params?: { status?: string; policy_id?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.policy_id && params.policy_id !== 'all') sp.set('policy_id', params.policy_id)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return req<{ items: Array<ClaimSummary>; as_of: string }>(`/claims${qs ? `?${qs}` : ''}`)
  },
  createClaim: (body: Record<string, unknown>) =>
    req<ClaimDetail>('/claims', { method: 'POST', body, idempotencyKey: idem() }),
  getClaim: (id: string) => req<ClaimDetail>(`/claims/${id}`),
  recordReport: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/report`, { method: 'POST', body, idempotencyKey: idem() }),
  addDocument: (claimId: string, body: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/claims/${claimId}/documents`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  checkDocument: (docId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claim-documents/${docId}/check`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  previewSubmission: (claimId: string) =>
    req<Record<string, unknown>>(`/claims/${claimId}/submissions/preview`, { method: 'POST' }),
  recordSubmission: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/submissions`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  recordSupplement: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/supplements`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),

  listDeadlines: (status?: string) =>
    req<{ items: Array<DeadlineItem> }>(
      `/deadlines${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  configureDeadline: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/deadlines`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  extendDeadline: (claimId: string, deadlineId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/deadlines/${deadlineId}/extend`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),

  previewEstimate: (claimId: string, body?: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/claims/${claimId}/estimate`, {
      method: 'POST',
      body: body ?? {},
    }),
  recordSettlement: (claimId: string, body: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/claims/${claimId}/settlements`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  confirmSettlement: (settlementId: string, body?: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/settlements/${settlementId}/confirm`, {
      method: 'POST',
      body: body ?? {},
      idempotencyKey: idem(),
    }),
  adjustSettlement: (settlementId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/settlements/${settlementId}/adjustments`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),

  recordReceipt: (claimId: string, body: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/claims/${claimId}/receipts`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  verifyReceipt: (receiptId: string, body?: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/receipts/${receiptId}/verify`, {
      method: 'POST',
      body: body ?? {},
      idempotencyKey: idem(),
    }),
  reverseReceipt: (receiptId: string, body: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/receipts/${receiptId}/reverse`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),

  openDispute: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/disputes`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  closeClaim: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/close`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),
  reopenClaim: (claimId: string, body: Record<string, unknown>) =>
    req<ClaimDetail>(`/claims/${claimId}/reopen`, {
      method: 'POST',
      body,
      idempotencyKey: idem(),
    }),

  createExport: (kind: 'claims_ledger' | 'policies', includeSensitive = false) =>
    req<{
      job_id: string
      export_id: string
      row_count: number
      csv_content: string
    }>('/exports', {
      method: 'POST',
      body: { kind, include_sensitive: includeSensitive },
    }),

  listTemplates: () => req<{ items: Array<RequirementTemplate> }>('/templates'),
  getSettings: () => req<{ settings: Record<string, unknown>; version: number }>('/settings'),
  updateSettings: (body: Record<string, unknown>) =>
    req<{ settings: Record<string, unknown>; version: number }>('/settings', {
      method: 'PUT',
      body,
    }),
  listAuditEvents: (limit = 50) =>
    req<{ items: Array<AuditEventItem> }>(`/audit-events?limit=${limit}`),
}
