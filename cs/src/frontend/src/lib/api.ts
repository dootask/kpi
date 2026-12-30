import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEventItem,
  AuthMe,
  CustomerDetailResponse,
  CustomerSummary,
  HandoffPreviewResult,
  HealthPreviewResult,
  ImportPreviewResult,
  PortfolioMetrics,
  RenewalCycleItem,
  ScorecardItem,
  SignalItem,
  SuccessPlanItem,
} from '@/lib/types'

const API_BASE = '/apps/cs/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function makeIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function request<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    retried?: boolean
  },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options?.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

  const res = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options?.retried) {
    invalidateAppTokenCache()
    return request<T>(path, { ...options, retried: true })
  }

  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { message: text }
  }

  if (!res.ok) {
    const obj = (parsed ?? {}) as Record<string, unknown>
    throw new ApiError(
      res.status,
      String(obj.code ?? 'HTTP_ERROR'),
      String(obj.message ?? obj.error ?? `请求失败 (${res.status})`),
    )
  }
  return parsed as T
}

export const csApi = {
  getMe: () => request<AuthMe>('/me'),
  getDashboard: () => request<PortfolioMetrics>('/dashboard'),
  getPortfolioMetrics: () => request<PortfolioMetrics>('/cs-metrics'),

  listCustomers: (params?: {
    segment?: string
    status?: string
    health_band?: string
    q?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.segment && params.segment !== 'all') sp.set('segment', params.segment)
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.health_band && params.health_band !== 'all') {
      sp.set('health_band', params.health_band)
    }
    if (params?.q?.trim()) sp.set('q', params.q.trim())
    const qs = sp.toString()
    return request<{ items: Array<CustomerSummary>; as_of: string }>(
      `/customers${qs ? `?${qs}` : ''}`,
    )
  },

  getCustomer: (id: string) =>
    request<CustomerDetailResponse>(`/customers/${encodeURIComponent(id)}`),

  createCustomerDraft: (body: Record<string, unknown>) =>
    request<CustomerDetailResponse>('/customers', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('cust'),
    }),

  activateCustomer: (id: string, body: Record<string, unknown> = {}) =>
    request<CustomerDetailResponse>(
      `/customers/${encodeURIComponent(id)}/activate`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('act') },
    ),

  handoffCustomer: (id: string, body: Record<string, unknown>) =>
    request<HandoffPreviewResult>(
      `/customers/${encodeURIComponent(id)}/handoff`,
      { method: 'POST', body, idempotencyKey: body.preview ? undefined : makeIdemKey('ho') },
    ),

  mergeCustomer: (id: string, body: Record<string, unknown>) =>
    request<CustomerDetailResponse>(
      `/customers/${encodeURIComponent(id)}/merge`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('mrg') },
    ),

  createContact: (id: string, body: Record<string, unknown>) =>
    request(`/customers/${encodeURIComponent(id)}/contacts`, {
      method: 'POST',
      body,
    }),

  recordTouchpoint: (id: string, body: Record<string, unknown>) =>
    request(`/customers/${encodeURIComponent(id)}/touchpoints`, {
      method: 'POST',
      body,
    }),

  listSuccessPlans: (params?: { customer_id?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.customer_id) sp.set('customer_id', params.customer_id)
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    const qs = sp.toString()
    return request<Array<SuccessPlanItem>>(`/success-plans${qs ? `?${qs}` : ''}`)
  },

  createSuccessPlanDraft: (customerId: string, body: Record<string, unknown>) =>
    request(`/customers/${encodeURIComponent(customerId)}/plans`, {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('plan'),
    }),

  activateSuccessPlan: (planId: string) =>
    request(`/success-plans/${encodeURIComponent(planId)}/activate`, {
      method: 'POST',
    }),

  submitMilestone: (milestoneId: string, body: Record<string, unknown>) =>
    request(`/milestones/${encodeURIComponent(milestoneId)}/submit`, {
      method: 'POST',
      body,
    }),

  verifyMilestone: (milestoneId: string, body: Record<string, unknown>) =>
    request(`/milestones/${encodeURIComponent(milestoneId)}/verify`, {
      method: 'POST',
      body,
    }),

  extendMilestone: (milestoneId: string, body: Record<string, unknown>) =>
    request(`/milestones/${encodeURIComponent(milestoneId)}/extensions`, {
      method: 'POST',
      body,
    }),

  listScorecards: () => request<Array<ScorecardItem>>('/scorecards'),

  createScorecardDraft: (body: Record<string, unknown>) =>
    request('/scorecards', { method: 'POST', body }),

  publishScorecard: (id: string) =>
    request(`/scorecards/${encodeURIComponent(id)}/publish`, { method: 'POST' }),

  recordMetricObservation: (body: Record<string, unknown>) =>
    request<{ id: string; revision_no: number; health_preview: HealthPreviewResult }>(
      '/metric-observations',
      { method: 'POST', body },
    ),

  previewHealth: (serviceId: string, body: Record<string, unknown> = {}) =>
    request<HealthPreviewResult>(
      `/service-instances/${encodeURIComponent(serviceId)}/health-preview`,
      { method: 'POST', body },
    ),

  listSignals: (state?: string) => {
    const qs = state && state !== 'all' ? `?state=${encodeURIComponent(state)}` : ''
    return request<Array<SignalItem>>(`/signals${qs}`)
  },

  acknowledgeSignal: (id: string, body: Record<string, unknown>) =>
    request(`/signals/${encodeURIComponent(id)}/acknowledge`, {
      method: 'POST',
      body,
    }),

  startPlaybook: (signalId: string, body: Record<string, unknown>) =>
    request(`/signals/${encodeURIComponent(signalId)}/playbooks`, {
      method: 'POST',
      body,
    }),

  listRenewals: (status?: string) => {
    const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''
    return request<Array<RenewalCycleItem>>(`/renewals${qs}`)
  },

  createRenewalCycle: (body: Record<string, unknown>) =>
    request('/renewals', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('ren'),
    }),

  recordRenewalFollowup: (cycleId: string, body: Record<string, unknown>) =>
    request(`/renewals/${encodeURIComponent(cycleId)}/followups`, {
      method: 'POST',
      body,
    }),

  confirmRenewalOutcome: (cycleId: string, body: Record<string, unknown>) =>
    request(`/renewals/${encodeURIComponent(cycleId)}/outcome`, {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('out'),
    }),

  previewImport: (kind: 'customers' | 'metrics', csv_text: string) =>
    request<ImportPreviewResult>('/imports/preview', {
      method: 'POST',
      body: { kind, csv_text },
    }),

  commitImport: (id: string) =>
    request<{ id: string; status: string; committed_rows: number; skipped_rows: number }>(
      `/imports/${encodeURIComponent(id)}/commit`,
      { method: 'POST' },
    ),

  listAuditEvents: () => request<Array<AuditEventItem>>('/audit-events'),

  getSettings: () => request<Record<string, unknown>>('/settings'),

  updateSettings: (body: Record<string, unknown>) =>
    request<Record<string, unknown>>('/settings', { method: 'PUT', body }),

  deleteDraft: (kind: 'customer' | 'plan' | 'scorecard', id: string) =>
    request(`/drafts/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}
