import { getAuthToken } from './dootask'
import type {
  AtRiskResponse,
  AuditEvent,
  AuthUser,
  AvailabilityItem,
  Booking,
  DamageCase,
  DashboardReport,
  Depot,
  DepositEntry,
  Handoff,
  MaintenanceBlock,
  Pool,
  PriceQuote,
  RateVersion,
  ShareGrant,
  UnitItem,
} from './types'

const BASE = '/apps/rental/api'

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
  opts: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    publicMode?: boolean
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (!opts.publicMode) {
    const token = await getAuthToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (opts.idempotencyKey) {
    headers['Idempotency-Key'] = opts.idempotencyKey
  }
  const resp = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await resp.text()
  let data: Record<string, unknown> = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { message: text }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(data.code || 'API_ERROR'),
      String(data.message || data.error || `HTTP ${resp.status}`),
    )
  }
  return data as T
}

export const api = {
  getMe: () =>
    req<{ user: AuthUser; pendingBadgeCount: number; version: string }>('/me'),
  getDashboard: () => req<DashboardReport>('/dashboard'),
  getAtRisk: () => req<AtRiskResponse>('/at-risk'),
  getDepots: () => req<{ depots: Depot[] }>('/depots'),
  createDepot: (body: Record<string, unknown>) =>
    req<Depot>('/depots', { method: 'POST', body }),
  getRates: () => req<{ rates: RateVersion[] }>('/rates'),
  createRate: (body: Record<string, unknown>) =>
    req<RateVersion>('/rates', { method: 'POST', body }),
  getPools: (params?: { depotId?: string; category?: string }) => {
    const qs = new URLSearchParams()
    if (params?.depotId) qs.set('depotId', params.depotId)
    if (params?.category) qs.set('category', params.category)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return req<{ pools: Pool[] }>(`/pools${suffix}`)
  },
  createPool: (body: Record<string, unknown>) =>
    req<Pool>('/pools', { method: 'POST', body }),
  getUnits: (params?: { poolId?: string; depotId?: string; status?: string }) => {
    const qs = new URLSearchParams()
    if (params?.poolId) qs.set('poolId', params.poolId)
    if (params?.depotId) qs.set('depotId', params.depotId)
    if (params?.status) qs.set('status', params.status)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return req<{ units: UnitItem[] }>(`/units${suffix}`)
  },
  createUnit: (body: Record<string, unknown>) =>
    req<UnitItem>('/units', { method: 'POST', body }),
  lookupUnit: (code: string) =>
    req<{ unit: UnitItem; currentBooking: Booking | null }>(
      `/units/lookup?code=${encodeURIComponent(code)}`,
    ),
  inspectUnit: (unitId: string, body: Record<string, unknown>) =>
    req<UnitItem>(`/units/${encodeURIComponent(unitId)}/inspect`, {
      method: 'POST',
      body,
    }),
  searchAvailability: (params: {
    startMs: number
    endMs: number
    depotId?: string
    category?: string
    bookingType?: string
  }) => {
    const qs = new URLSearchParams({
      startMs: String(params.startMs),
      endMs: String(params.endMs),
    })
    if (params.depotId) qs.set('depotId', params.depotId)
    if (params.category) qs.set('category', params.category)
    if (params.bookingType) qs.set('bookingType', params.bookingType)
    return req<{
      startMs: number
      endMs: number
      items: AvailabilityItem[]
    }>(`/availability?${qs.toString()}`)
  },
  previewPrice: (body: {
    poolId: string
    bookingType: string
    startMs: number
    endMs: number
    qty: number
    rateVersionId?: string
  }) =>
    req<{
      poolId: string
      poolName: string
      rateVersion: RateVersion
      quote: PriceQuote
      qty: number
    }>('/price-preview', { method: 'POST', body }),
  getBookings: (params?: {
    depotId?: string
    status?: string
    mine?: boolean
    bookingType?: string
    keyword?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.depotId) qs.set('depotId', params.depotId)
    if (params?.status) qs.set('status', params.status)
    if (params?.mine) qs.set('mine', '1')
    if (params?.bookingType) qs.set('bookingType', params.bookingType)
    if (params?.keyword) qs.set('keyword', params.keyword)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return req<{ bookings: Booking[] }>(`/bookings${suffix}`)
  },
  getBookingDetail: (id: string) =>
    req<{
      booking: Booking
      handoffs: Handoff[]
      deposits: DepositEntry[]
      damageCases: DamageCase[]
    }>(`/bookings/${encodeURIComponent(id)}`),
  createBooking: (body: Record<string, unknown>, idempotencyKey?: string) =>
    req<{ booking: Booking; guestToken?: string }>('/bookings', {
      method: 'POST',
      body,
      idempotencyKey,
    }),
  transitionBooking: (id: string, status: string, reason = '') =>
    req<Booking>(`/bookings/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: { status, reason },
    }),
  rescheduleBooking: (
    id: string,
    body: {
      startMs: number
      endMs: number
      swapUnitId?: string
      dryRun?: boolean
    },
  ) =>
    req<{
      ok: boolean
      dryRun: boolean
      conflicts?: string[]
      booking?: Booking
    }>(`/bookings/${encodeURIComponent(id)}/reschedule`, {
      method: 'POST',
      body,
    }),
  checkoutHandoff: (body: Record<string, unknown>) =>
    req<{ handoff: Handoff; booking: Booking }>('/handoffs/checkout', {
      method: 'POST',
      body,
    }),
  returnHandoff: (body: Record<string, unknown>) =>
    req<{ handoff: Handoff; booking: Booking }>('/handoffs/return', {
      method: 'POST',
      body,
    }),
  getDamageCases: (bookingId?: string) =>
    req<{ damageCases: DamageCase[] }>(
      bookingId
        ? `/damage-cases?bookingId=${encodeURIComponent(bookingId)}`
        : '/damage-cases',
    ),
  createDamageCase: (body: Record<string, unknown>) =>
    req<DamageCase>('/damage-cases', { method: 'POST', body }),
  updateDamageCase: (id: string, body: Record<string, unknown>) =>
    req<DamageCase>(`/damage-cases/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    }),
  getDeposits: (bookingId?: string) =>
    req<{
      entries: DepositEntry[]
      collectedCents: number
      refundedCents: number
      deductedCents: number
      pendingDeductionCents: number
      extraReceivableCents: number
      balanceCents: number
    }>(
      bookingId
        ? `/deposits?bookingId=${encodeURIComponent(bookingId)}`
        : '/deposits',
    ),
  createDepositEntry: (body: Record<string, unknown>) =>
    req<{ entry: DepositEntry; balanceCents: number }>('/deposits', {
      method: 'POST',
      body,
    }),
  reviewDepositEntry: (id: string, approve: boolean, reason = '') =>
    req<{ entry: DepositEntry; balanceCents: number }>(
      `/deposits/${encodeURIComponent(id)}/review`,
      { method: 'POST', body: { approve, reason } },
    ),
  getMaintenanceBlocks: () =>
    req<{ blocks: MaintenanceBlock[] }>('/maintenance-blocks'),
  createMaintenanceBlock: (body: Record<string, unknown>) =>
    req<MaintenanceBlock>('/maintenance-blocks', { method: 'POST', body }),
  getShareGrants: () => req<{ grants: ShareGrant[] }>('/share-grants'),
  createShareGrant: (body: Record<string, unknown>) =>
    req<{ grant: ShareGrant; token: string }>('/share-grants', {
      method: 'POST',
      body,
    }),
  revokeShareGrant: (id: string) =>
    req<{ revoked: boolean }>(`/share-grants/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }),
  importUnitsCsv: (csv: string, dryRun: boolean) =>
    req<{
      dryRun: boolean
      totalRows: number
      insertedCount: number
      skippedCount: number
      failedCount: number
      errors: Array<{ row: number; serialNo?: string; error: string }>
      preview: Array<{
        row: number
        poolCode: string
        serialNo: string
        modelName: string
        assetHubRef: string
      }>
    }>('/import/units-csv', { method: 'POST', body: { csv, dryRun } }),
  exportBookingsCsv: () =>
    req<{ downloadUrl: string; filename: string }>('/exports/bookings-csv', {
      method: 'POST',
    }),
  exportDepositsCsv: () =>
    req<{ downloadUrl: string; filename: string }>('/exports/deposits-csv', {
      method: 'POST',
    }),
  getAuditEvents: () => req<{ events: AuditEvent[] }>('/audit'),
  uploadPhoto: async (file: File, entityType: string, entityId: string) => {
    const token = await getAuthToken()
    const fd = new FormData()
    fd.append('file', file)
    fd.append('entityType', entityType)
    fd.append('entityId', entityId)
    const resp = await fetch(`${BASE}/uploads`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    })
    const data = await resp.json()
    if (!resp.ok) {
      throw new ApiError(
        resp.status,
        String(data.code || 'UPLOAD_ERROR'),
        String(data.message || data.error || '上传失败'),
      )
    }
    return data as { id: string; filename: string }
  },
  // Public guest endpoints
  publicAvailability: (params: {
    token: string
    passcode?: string
    startMs: number
    endMs: number
    depotId?: string
  }) => {
    const qs = new URLSearchParams({
      token: params.token,
      startMs: String(params.startMs),
      endMs: String(params.endMs),
    })
    if (params.passcode) qs.set('passcode', params.passcode)
    if (params.depotId) qs.set('depotId', params.depotId)
    return req<{
      startMs: number
      endMs: number
      guestProjection: boolean
      items: AvailabilityItem[]
    }>(`/public/availability?${qs.toString()}`, { publicMode: true })
  },
  publicCreateBooking: (body: Record<string, unknown>) =>
    req<{ booking: Record<string, unknown>; guestToken: string }>(
      '/public/bookings',
      { method: 'POST', body, publicMode: true },
    ),
  publicGetBooking: (token: string, passcode = '') => {
    const qs = new URLSearchParams({ token })
    if (passcode) qs.set('passcode', passcode)
    return req<{ booking: Record<string, unknown>; terms: string }>(
      `/public/booking?${qs.toString()}`,
      { publicMode: true },
    )
  },
}
