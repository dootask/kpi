import { getAuthToken } from './dootask'
import type {
  AiBriefResponse,
  AttachmentRecord,
  AuthUser,
  AuthorizationRecord,
  ClaimDetailResponse,
  ClaimEventRecord,
  ClaimRecord,
  CoveredAssetRecord,
  CustomerConfirmationRecord,
  DashboardResponse,
  EligibilityCheckRecord,
  MetricsResponse,
  OutboxRecord,
  PolicyRecord,
  RepairActionRecord,
  ReplacementAssetRecord,
  RoleBindingRecord,
  SavedViewRecord,
} from './types'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const API_BASE = '/apps/warranty/api'

function randomIdemKey(): string {
  return `wr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotent?: boolean
    isFormData?: boolean
  } = {},
): Promise<T> {
  const token = await getAuthToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.idempotent) {
    headers['Idempotency-Key'] = randomIdemKey()
  }
  let body: BodyInit | undefined
  if (options.body !== undefined) {
    if (options.isFormData) {
      body = options.body as FormData
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body,
  })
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
      String(parsed.code || 'ERROR'),
      String(parsed.message || parsed.error || `HTTP ${res.status}`),
    )
  }
  return parsed as T
}

export const api = {
  getMe: () =>
    request<{ user: AuthUser; version: string; timezone: string }>('/me'),

  getDashboard: (region = '') => {
    const q = region && region !== 'all' ? `?region=${encodeURIComponent(region)}` : ''
    return request<DashboardResponse>(`/dashboard${q}`)
  },

  getMetrics: (params: {
    region?: string
    supplier?: string
    dateFrom?: string
    dateTo?: string
  } = {}) => {
    const sp = new URLSearchParams()
    if (params.region && params.region !== 'all') sp.set('region', params.region)
    if (params.supplier && params.supplier !== 'all') sp.set('supplier', params.supplier)
    if (params.dateFrom) sp.set('date_from', params.dateFrom)
    if (params.dateTo) sp.set('date_to', params.dateTo)
    const qs = sp.toString()
    return request<MetricsResponse>(`/metrics${qs ? `?${qs}` : ''}`)
  },

  listPolicies: (params: { status?: string; region?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.region && params.region !== 'all') sp.set('region', params.region)
    const qs = sp.toString()
    return request<{ items: PolicyRecord[]; total: number }>(
      `/policies${qs ? `?${qs}` : ''}`,
    )
  },

  createPolicy: (payload: Record<string, unknown>) =>
    request<{ policy: PolicyRecord }>('/policies', {
      method: 'POST',
      body: payload,
      idempotent: true,
    }),

  createPolicyVersion: (policyId: string, payload: Record<string, unknown>) =>
    request<{ policy: PolicyRecord }>(`/policies/${encodeURIComponent(policyId)}/versions`, {
      method: 'POST',
      body: payload,
      idempotent: true,
    }),

  listAssets: (params: { serialNo?: string; batchNo?: string; region?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.serialNo) sp.set('serial_no', params.serialNo)
    if (params.batchNo) sp.set('batch_no', params.batchNo)
    if (params.region && params.region !== 'all') sp.set('region', params.region)
    const qs = sp.toString()
    return request<{ items: CoveredAssetRecord[]; total: number }>(
      `/assets${qs ? `?${qs}` : ''}`,
    )
  },

  createAsset: (payload: Record<string, unknown>) =>
    request<{ asset: CoveredAssetRecord }>('/assets', {
      method: 'POST',
      body: payload,
      idempotent: true,
    }),

  previewAssetsCsv: (csv: string) =>
    request<{
      validCount: number
      errorCount: number
      validRows: Array<Record<string, unknown>>
      errorRows: Array<{ row: number; serialNo: string; error: string }>
    }>('/assets/import-preview', { method: 'POST', body: { csv } }),

  commitAssetsCsv: (csv: string) =>
    request<{
      importedCount: number
      errorCount: number
      errorRows: Array<{ serialNo?: string; error: string }>
    }>('/assets/import-commit', { method: 'POST', body: { csv } }),

  listClaims: (params: {
    serialNo?: string
    claimNo?: string
    policyId?: string
    status?: string
    region?: string
    dateFrom?: string
    dateTo?: string
    repeatOnly?: boolean
    page?: number
    pageSize?: number
  } = {}) => {
    const sp = new URLSearchParams()
    if (params.serialNo) sp.set('serial_no', params.serialNo)
    if (params.claimNo) sp.set('claim_no', params.claimNo)
    if (params.policyId && params.policyId !== 'all') sp.set('policy_id', params.policyId)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.region && params.region !== 'all') sp.set('region', params.region)
    if (params.dateFrom) sp.set('date_from', params.dateFrom)
    if (params.dateTo) sp.set('date_to', params.dateTo)
    if (params.repeatOnly) sp.set('repeat_only', 'true')
    if (params.page) sp.set('page', String(params.page))
    if (params.pageSize) sp.set('page_size', String(params.pageSize))
    const qs = sp.toString()
    return request<{
      items: ClaimRecord[]
      total: number
      page: number
      pageSize: number
    }>(`/claims${qs ? `?${qs}` : ''}`)
  },

  getClaim: (id: string) =>
    request<ClaimDetailResponse>(`/claims/${encodeURIComponent(id)}`),

  createClaim: (payload: Record<string, unknown>) =>
    request<ClaimDetailResponse>('/claims', {
      method: 'POST',
      body: payload,
      idempotent: true,
    }),

  checkEligibility: (claimId: string, payload: Record<string, unknown>) =>
    request<{ claim: ClaimRecord; eligibilityCheck: EligibilityCheckRecord }>(
      `/claims/${encodeURIComponent(claimId)}/eligibility`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  authorizeClaim: (claimId: string, payload: Record<string, unknown>) =>
    request<{ claim: ClaimRecord; authorization: AuthorizationRecord }>(
      `/claims/${encodeURIComponent(claimId)}/authorize`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  cancelAuthorization: (claimId: string, authId: string, reason: string) =>
    request<{ authorization: AuthorizationRecord }>(
      `/claims/${encodeURIComponent(claimId)}/authorizations/${encodeURIComponent(authId)}/cancel`,
      { method: 'POST', body: { reason } },
    ),

  recordRepairAction: (claimId: string, payload: Record<string, unknown>) =>
    request<{ claim: ClaimRecord; repairAction: RepairActionRecord }>(
      `/claims/${encodeURIComponent(claimId)}/repair-actions`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  bindReplacement: (claimId: string, payload: Record<string, unknown>) =>
    request<{ claim: ClaimRecord; replacement: ReplacementAssetRecord }>(
      `/claims/${encodeURIComponent(claimId)}/replacement`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  confirmCustomer: (claimId: string, payload: Record<string, unknown>) =>
    request<{ claim: ClaimRecord; confirmation: CustomerConfirmationRecord }>(
      `/claims/${encodeURIComponent(claimId)}/customer-confirmation`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  holdClaim: (claimId: string, reason: string) =>
    request<{ claim: ClaimRecord }>(
      `/claims/${encodeURIComponent(claimId)}/hold`,
      { method: 'POST', body: { reason }, idempotent: true },
    ),

  closeClaim: (claimId: string, payload: Record<string, unknown> = {}) =>
    request<{ claim: ClaimRecord }>(
      `/claims/${encodeURIComponent(claimId)}/close`,
      { method: 'POST', body: payload, idempotent: true },
    ),

  reopenClaim: (claimId: string, reason: string) =>
    request<{ claim: ClaimRecord }>(
      `/claims/${encodeURIComponent(claimId)}/reopen`,
      { method: 'POST', body: { reason }, idempotent: true },
    ),

  getAiBrief: (claimId: string) =>
    request<AiBriefResponse>(
      `/claims/${encodeURIComponent(claimId)}/ai-brief`,
    ),

  uploadAttachment: (claimId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<{ attachment: AttachmentRecord }>(
      `/claims/${encodeURIComponent(claimId)}/attachments`,
      { method: 'POST', body: fd, isFormData: true },
    )
  },

  getAttachmentShortLink: (fileKey: string) =>
    request<{ url: string; expiresInSec: number }>(
      `/attachments/${encodeURIComponent(fileKey)}/short-link`,
      { method: 'POST' },
    ),

  listViews: () => request<{ items: SavedViewRecord[] }>('/views'),

  createView: (payload: {
    name: string
    scope?: string
    filters: Record<string, unknown>
    isShared?: boolean
  }) => request<{ view: SavedViewRecord }>('/views', { method: 'POST', body: payload }),

  deleteView: (id: string) =>
    request<{ deleted: boolean }>(`/views/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listOutbox: () => request<{ items: OutboxRecord[] }>('/outbox'),

  retryOutbox: (id: string) =>
    request<{ delivered: boolean; item: OutboxRecord }>(
      `/outbox/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    ),

  listAuditEvents: (limit = 100) =>
    request<{ items: ClaimEventRecord[] }>(`/audit-events?limit=${limit}`),

  listRoles: () => request<{ items: RoleBindingRecord[] }>('/roles'),

  grantRole: (payload: Record<string, unknown>) =>
    request<{ role: RoleBindingRecord }>('/roles', { method: 'POST', body: payload }),

  revokeRole: (id: string) =>
    request<{ revoked: boolean }>(`/roles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  downloadCsv: async (endpoint: 'claims.csv' | 'metrics.csv', query = '') => {
    const token = await getAuthToken()
    const res = await fetch(`${API_BASE}/export/${endpoint}${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) {
      const txt = await res.text()
      let msg = `HTTP ${res.status}`
      try {
        const j = JSON.parse(txt) as { message?: string; error?: string }
        msg = j.message || j.error || msg
      } catch {
        // ignore
      }
      throw new ApiError(res.status, 'EXPORT_ERROR', msg)
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `warranty-${endpoint}`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },
}
