import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEventItem,
  CostPeriodItem,
  DishMappingItem,
  IngredientItem,
  KnownUseItem,
  MeResponse,
  MetricsResponse,
  PeriodSnapshotsResponse,
  RecipeItem,
  SalesRowItem,
  SimulationResponse,
  SiteItem,
  VariancePreviewResponse,
} from '@/lib/types'

const API_BASE = '/apps/foodcost/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    retryOn401?: boolean
  },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && options?.retryOn401 !== false) {
    invalidateAppTokenCache()
    return apiFetch<T>(path, { ...options, retryOn401: false })
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = {}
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

export const api = {
  getMe: () => apiFetch<MeResponse>('/me'),
  getMetrics: (params?: { site_id?: string; period_id?: string }) => {
    const qs = new URLSearchParams()
    if (params?.site_id && params.site_id !== 'all') qs.set('site_id', params.site_id)
    if (params?.period_id) qs.set('period_id', params.period_id)
    const s = qs.toString()
    return apiFetch<MetricsResponse>(`/foodcost-metrics${s ? `?${s}` : ''}`)
  },
  listSites: () => apiFetch<{ items: SiteItem[] }>('/sites'),
  listIngredients: (params?: { period_id?: string; q?: string; category?: string }) => {
    const qs = new URLSearchParams()
    if (params?.period_id) qs.set('period_id', params.period_id)
    if (params?.q) qs.set('q', params.q)
    if (params?.category && params.category !== 'all') qs.set('category', params.category)
    const s = qs.toString()
    return apiFetch<{ items: IngredientItem[] }>(`/ingredients${s ? `?${s}` : ''}`)
  },
  createIngredient: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/ingredients', {
      method: 'POST',
      body,
      idempotencyKey: `ing_${Date.now()}`,
    }),
  configureUnitConversion: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/ingredients/${encodeURIComponent(id)}/conversions`, {
      method: 'POST',
      body,
      idempotencyKey: `uc_${id}_${Date.now()}`,
    }),
  recordYield: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/ingredients/${encodeURIComponent(id)}/yields`, {
      method: 'POST',
      body,
      idempotencyKey: `yv_${id}_${Date.now()}`,
    }),
  listRecipes: (params?: {
    site_id?: string
    period_id?: string
    status?: string
    q?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.site_id && params.site_id !== 'all') qs.set('site_id', params.site_id)
    if (params?.period_id) qs.set('period_id', params.period_id)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.q) qs.set('q', params.q)
    const s = qs.toString()
    return apiFetch<{ items: RecipeItem[] }>(`/recipes${s ? `?${s}` : ''}`)
  },
  createRecipeDraft: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/recipes', {
      method: 'POST',
      body,
      idempotencyKey: `rv_${Date.now()}`,
    }),
  createRecipeVersion: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/recipes/${encodeURIComponent(id)}/versions`, {
      method: 'POST',
      body,
      idempotencyKey: `rvv_${id}_${Date.now()}`,
    }),
  validateRecipe: (id: string, period_id?: string) =>
    apiFetch<Record<string, unknown>>(
      `/recipe-versions/${encodeURIComponent(id)}/validate`,
      { method: 'POST', body: period_id ? { period_id } : {} },
    ),
  submitRecipe: (id: string, expected_version: number) =>
    apiFetch<Record<string, unknown>>(
      `/recipe-versions/${encodeURIComponent(id)}/submit`,
      {
        method: 'POST',
        body: { expected_version },
        idempotencyKey: `sub_${id}_${expected_version}`,
      },
    ),
  reviewRecipe: (
    id: string,
    decision: 'approve' | 'return',
    comment: string,
    expected_version: number,
  ) =>
    apiFetch<Record<string, unknown>>(
      `/recipe-versions/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: { decision, comment, expected_version },
        idempotencyKey: `rev_${id}_${decision}_${expected_version}`,
      },
    ),
  activateRecipe: (id: string, effective_from: string, expected_version: number) =>
    apiFetch<Record<string, unknown>>(
      `/recipe-versions/${encodeURIComponent(id)}/activate`,
      {
        method: 'POST',
        body: { effective_from, expected_version },
        idempotencyKey: `act_${id}_${expected_version}`,
      },
    ),
  deleteRecipeDraft: (id: string) =>
    apiFetch<Record<string, unknown>>(`/drafts/recipe_version/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  simulateCost: (body: Record<string, unknown>) =>
    apiFetch<SimulationResponse>('/cost-simulations', { method: 'POST', body }),
  listPeriods: (site_id?: string) => {
    const qs = site_id && site_id !== 'all' ? `?site_id=${encodeURIComponent(site_id)}` : ''
    return apiFetch<{ items: CostPeriodItem[] }>(`/cost-periods${qs}`)
  },
  openPeriod: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/cost-periods', {
      method: 'POST',
      body,
      idempotencyKey: `per_${Date.now()}`,
    }),
  calculatePeriodVariance: (periodId: string, persist = true) =>
    apiFetch<VariancePreviewResponse>(
      `/cost-periods/${encodeURIComponent(periodId)}/calculate`,
      { method: 'POST', body: { persist } },
    ),
  importReceipts: (periodId: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/receipts`,
      { method: 'POST', body, idempotencyKey: `rc_${periodId}_${Date.now()}` },
    ),
  recordFlow: (periodId: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/flows`,
      { method: 'POST', body, idempotencyKey: `fl_${periodId}_${Date.now()}` },
    ),
  recordStockCount: (periodId: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/stock-counts`,
      { method: 'POST', body, idempotencyKey: `sc_${periodId}_${Date.now()}` },
    ),
  recordKnownUse: (periodId: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/known-uses`,
      { method: 'POST', body, idempotencyKey: `ku_${periodId}_${Date.now()}` },
    ),
  listKnownUses: (periodId: string) =>
    apiFetch<{ items: KnownUseItem[] }>(
      `/cost-periods/${encodeURIComponent(periodId)}/known-uses`,
    ),
  reviewVariance: (varianceId: string, reason: string, evidence_id = '') =>
    apiFetch<Record<string, unknown>>(
      `/usage-variances/${encodeURIComponent(varianceId)}/review`,
      {
        method: 'POST',
        body: { reason, evidence_id },
        idempotencyKey: `vr_${varianceId}_${Date.now()}`,
      },
    ),
  submitPeriodReview: (periodId: string, expected_version: number) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/submit-review`,
      {
        method: 'POST',
        body: { expected_version },
        idempotencyKey: `psub_${periodId}_${expected_version}`,
      },
    ),
  closePeriod: (
    periodId: string,
    body: {
      decision?: 'close' | 'return'
      expected_version: number
      disclose_exceptions?: boolean
      exception_note?: string
    },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/close`,
      {
        method: 'POST',
        body,
        idempotencyKey: `pcls_${periodId}_${body.decision ?? 'close'}_${body.expected_version}`,
      },
    ),
  adjustClosedPeriod: (periodId: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/cost-periods/${encodeURIComponent(periodId)}/adjustments`,
      {
        method: 'POST',
        body,
        idempotencyKey: `padj_${periodId}_${Date.now()}`,
      },
    ),
  getPeriodSnapshots: (periodId: string) =>
    apiFetch<PeriodSnapshotsResponse>(
      `/cost-periods/${encodeURIComponent(periodId)}/snapshots`,
    ),
  listSales: (params?: { site_id?: string; period_id?: string; status?: string }) => {
    const qs = new URLSearchParams()
    if (params?.site_id && params.site_id !== 'all') qs.set('site_id', params.site_id)
    if (params?.period_id) qs.set('period_id', params.period_id)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    const s = qs.toString()
    return apiFetch<{ items: SalesRowItem[] }>(`/sales${s ? `?${s}` : ''}`)
  },
  previewSales: (body: Record<string, unknown>) =>
    apiFetch<{
      total_rows: number
      included_rows: number
      blocked_rows: number
      duplicate_rows: number
      rows: Array<Record<string, unknown>>
    }>('/sales/preview', { method: 'POST', body }),
  importSales: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/sales', {
      method: 'POST',
      body,
      idempotencyKey: `sales_${Date.now()}`,
    }),
  listDishMappings: () => apiFetch<{ items: DishMappingItem[] }>('/dish-mappings'),
  configureDishMapping: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/dish-mappings', { method: 'PUT', body }),
  listAuditEvents: (limit = 30) =>
    apiFetch<{ items: AuditEventItem[] }>(`/audit-events?limit=${limit}`),
  createExport: (kind: 'variance_report' | 'cost_cards', period_id: string) =>
    apiFetch<{ id: string; filename: string; csv_content: string }>('/exports', {
      method: 'POST',
      body: { kind, period_id },
    }),
}
