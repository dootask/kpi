import { getAuthToken } from './dootask'
import type {
  AdjustmentRecord,
  BenefitRecord,
  CouponRecord,
  DashboardPayload,
  EarnPreviewResult,
  ExpiryRunResult,
  FraudFlagRecord,
  LoyaltyEventRecord,
  MePayload,
  MemberDetailPayload,
  MemberRecord,
  OutboxRecord,
  PointRuleRecord,
  RedemptionPreviewResult,
  RedemptionRecord,
  ReportPayload,
  SavedViewRecord,
  TierRuleRecord,
} from './types'

const BASE = '/apps/loyalty/api'

async function req<T>(
  path: string,
  opts: {
    method?: 'GET' | 'POST' | 'DELETE'
    body?: unknown
    idempotencyKey?: string
  } = {},
): Promise<T> {
  const token = await getAuthToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey

  const resp = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await resp.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = { message: text }
    }
  }
  if (!resp.ok) {
    const msg =
      String(data.message || data.error || '') || `HTTP ${resp.status}`
    throw new Error(msg)
  }
  return data as unknown as T
}

export function genIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export const api = {
  me: () => req<MePayload>('/me'),
  dashboard: () => req<DashboardPayload>('/dashboard'),
  reports: (params?: { asOfDate?: string; store?: string }) => {
    const qs = new URLSearchParams()
    if (params?.asOfDate) qs.set('asOfDate', params.asOfDate)
    if (params?.store) qs.set('store', params.store)
    const s = qs.toString()
    return req<ReportPayload>(`/reports${s ? `?${s}` : ''}`)
  },
  listMembers: (params: {
    memberNo?: string
    phoneLast4?: string
    tier?: string
    status?: string
    store?: string
    dateFrom?: string
    dateTo?: string
  }) => {
    const qs = new URLSearchParams()
    if (params.memberNo) qs.set('memberNo', params.memberNo)
    if (params.phoneLast4) qs.set('phoneLast4', params.phoneLast4)
    if (params.tier && params.tier !== 'all') qs.set('tier', params.tier)
    if (params.status && params.status !== 'all')
      qs.set('status', params.status)
    if (params.store && params.store !== 'all') qs.set('store', params.store)
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom)
    if (params.dateTo) qs.set('dateTo', params.dateTo)
    const s = qs.toString()
    return req<{ items: MemberRecord[]; total: number }>(
      `/members${s ? `?${s}` : ''}`,
    )
  },
  getMember: (id: string) =>
    req<MemberDetailPayload>(`/members/${encodeURIComponent(id)}`),
  createMember: (payload: Record<string, unknown>) =>
    req<MemberRecord>('/members', {
      method: 'POST',
      body: payload,
      idempotencyKey: genIdemKey('mem'),
    }),
  updateConsent: (
    memberId: string,
    payload: {
      consentType: string
      status: 'granted' | 'withdrawn'
      channel?: string
      sourceNote?: string
    },
  ) =>
    req<{ member: MemberRecord }>(
      `/members/${encodeURIComponent(memberId)}/consents`,
      { method: 'POST', body: payload },
    ),
  recomputeTier: (memberId: string) =>
    req<MemberRecord>(
      `/members/${encodeURIComponent(memberId)}/tier-recompute`,
      { method: 'POST', body: {} },
    ),
  earnPreview: (payload: Record<string, unknown>) =>
    req<EarnPreviewResult>('/events/earn-preview', {
      method: 'POST',
      body: payload,
    }),
  postEarn: (payload: Record<string, unknown>, idempotencyKey?: string) =>
    req<{ ledger: unknown; balance: unknown; replayed: boolean }>(
      '/events/earn',
      {
        method: 'POST',
        body: payload,
        idempotencyKey: idempotencyKey || genIdemKey('earn'),
      },
    ),
  postReverse: (payload: Record<string, unknown>, idempotencyKey?: string) =>
    req<{ ledger: unknown; balance: unknown; replayed: boolean }>(
      '/events/reverse',
      {
        method: 'POST',
        body: payload,
        idempotencyKey: idempotencyKey || genIdemKey('rev'),
      },
    ),
  listCoupons: (status?: string) =>
    req<{ items: CouponRecord[] }>(
      `/coupons${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  createCoupon: (payload: Record<string, unknown>) =>
    req<CouponRecord>('/coupons', { method: 'POST', body: payload }),
  revokeCoupon: (
    couponId: string,
    payload: { reason: string; approverName?: string; redemptionId?: string },
  ) =>
    req<CouponRecord>(`/coupons/${encodeURIComponent(couponId)}/revoke`, {
      method: 'POST',
      body: payload,
    }),
  listRedemptions: () => req<{ items: RedemptionRecord[] }>('/redemptions'),
  previewRedemption: (payload: {
    memberId: string
    couponId: string
    quantity: number
  }) =>
    req<RedemptionPreviewResult>('/redemptions/preview', {
      method: 'POST',
      body: payload,
    }),
  createRedemption: (
    payload: { memberId: string; couponId: string; quantity: number },
    idempotencyKey?: string,
  ) =>
    req<{ redemption: RedemptionRecord }>('/redemptions', {
      method: 'POST',
      body: payload,
      idempotencyKey: idempotencyKey || genIdemKey('red'),
    }),
  listRules: () =>
    req<{
      tierRules: TierRuleRecord[]
      pointRules: PointRuleRecord[]
      benefits: BenefitRecord[]
    }>('/rules'),
  createPointRule: (payload: Record<string, unknown>) =>
    req<PointRuleRecord>('/point-rules', { method: 'POST', body: payload }),
  publishPointRule: (id: string) =>
    req<PointRuleRecord>(`/point-rules/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: {},
    }),
  publishTierRule: (id: string) =>
    req<TierRuleRecord>(`/tier-rules/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: {},
    }),
  runExpiryJob: (payload: { cutoffDate?: string; runKey?: string }) =>
    req<ExpiryRunResult>('/jobs/expire-points', {
      method: 'POST',
      body: payload,
    }),
  listAdjustments: (status?: string) =>
    req<{ items: AdjustmentRecord[] }>(
      `/adjustments${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  createAdjustment: (payload: Record<string, unknown>) =>
    req<AdjustmentRecord>('/adjustments', { method: 'POST', body: payload }),
  approveAdjustment: (id: string, reviewNote: string) =>
    req<{ adjustment: AdjustmentRecord }>(
      `/adjustments/${encodeURIComponent(id)}/approve`,
      { method: 'POST', body: { reviewNote } },
    ),
  rejectAdjustment: (id: string, reviewNote: string) =>
    req<AdjustmentRecord>(`/adjustments/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: { reviewNote },
    }),
  listFraudFlags: (status?: string) =>
    req<{ items: FraudFlagRecord[] }>(
      `/fraud-flags${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  createFraudFlag: (payload: Record<string, unknown>) =>
    req<{ fraudFlag: FraudFlagRecord; member: MemberRecord }>('/fraud-flags', {
      method: 'POST',
      body: payload,
    }),
  resolveFraudFlag: (
    id: string,
    payload: {
      resolution: 'cleared' | 'confirmed_fraud'
      reviewNote: string
      unfreezeMember: boolean
    },
  ) =>
    req<{ fraudFlag: FraudFlagRecord; member: MemberRecord }>(
      `/fraud-flags/${encodeURIComponent(id)}/resolve`,
      { method: 'POST', body: payload },
    ),
  listOutbox: () => req<{ items: OutboxRecord[] }>('/outbox'),
  retryOutbox: (id: string) =>
    req<OutboxRecord>(`/outbox/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: {},
    }),
  listEvents: () => req<{ items: LoyaltyEventRecord[] }>('/events'),
  listViews: () => req<{ items: SavedViewRecord[] }>('/views'),
  createView: (name: string, filters: Record<string, string>) =>
    req<SavedViewRecord>('/views', {
      method: 'POST',
      body: { name, filters },
    }),
  deleteView: (id: string) =>
    req<{ deleted: boolean }>(`/views/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  previewImportCsv: (csv: string) =>
    req<{
      rows: Array<{
        rowNumber: number
        memberNo: string
        displayName: string
        phone: string
        tierCode: string
        storeScope: string
        openingPoints: number
        valid: boolean
        error: string
      }>
      validCount: number
      errorCount: number
    }>('/import/members-preview', { method: 'POST', body: { csv } }),
  commitImportCsv: (csv: string) =>
    req<{ imported: number; skipped: number }>('/import/members', {
      method: 'POST',
      body: { csv },
    }),
  async downloadCsv(endpoint: '/export/members.csv' | '/export/ledger.csv', qs = ''): Promise<void> {
    const token = await getAuthToken()
    const resp = await fetch(`${BASE}${endpoint}${qs ? `?${qs}` : ''}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!resp.ok) throw new Error(`Export failed (${resp.status})`)
    const blob = await resp.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download =
      endpoint === '/export/members.csv'
        ? 'loyalty-members.csv'
        : 'loyalty-ledger.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },
}
