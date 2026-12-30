import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  ActorMe,
  AuditEvent,
  CashAdjustment,
  CashCount,
  CashDifference,
  CashEntry,
  CashLocation,
  CashMetrics,
  CashReversal,
  CashSettings,
  CashShift,
  CashTransfer,
  Denomination,
} from '@/lib/types'

const BASE = '/apps/cashbook'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    retryAuth?: boolean
  },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && options?.retryAuth !== false) {
    invalidateAppTokenCache()
    return request<T>(path, { ...options, retryAuth: false })
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text || res.statusText }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code ?? 'HTTP_ERROR'),
      String(parsed.message ?? parsed.error ?? res.statusText),
    )
  }
  return parsed as T
}

function makeIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export const api = {
  getMe: () => request<ActorMe>('/api/me'),
  getMetrics: () => request<CashMetrics>('/api/cash-metrics'),
  listLocations: (params?: { currency?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.currency) sp.set('currency', params.currency)
    if (params?.status) sp.set('status', params.status)
    const q = sp.toString() ? `?${sp.toString()}` : ''
    return request<{ items: Array<CashLocation>; as_of: string }>(
      `/api/cash-locations${q}`,
    )
  },
  createLocation: (body: {
    code: string
    name: string
    site_id?: string
    site_name?: string
    location_type: 'till' | 'safe' | 'treasury'
    currency: string
    custodian_id?: number
    custodian_name?: string
    initial_balance_minor?: number
  }) =>
    request<CashLocation>('/api/cash-locations', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('loc'),
    }),
  rebuildBalance: (locationId: string) =>
    request<{
      location_id: string
      rebuilt_minor: number
      cached_minor: number
      consistent: boolean
    }>(`/api/cash-locations/${encodeURIComponent(locationId)}/rebuild-balance`, {
      method: 'POST',
    }),
  listDenominations: (params?: { currency?: string; business_date?: string }) => {
    const sp = new URLSearchParams()
    if (params?.currency) sp.set('currency', params.currency)
    if (params?.business_date) sp.set('business_date', params.business_date)
    const q = sp.toString() ? `?${sp.toString()}` : ''
    return request<{ items: Array<Denomination> }>(`/api/denominations${q}`)
  },
  listShifts: (params?: { location_id?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.location_id) sp.set('location_id', params.location_id)
    if (params?.status) sp.set('status', params.status)
    const q = sp.toString() ? `?${sp.toString()}` : ''
    return request<{ items: Array<CashShift>; as_of: string }>(`/api/shifts${q}`)
  },
  getShift: (id: string) =>
    request<CashShift>(`/api/shifts/${encodeURIComponent(id)}`),
  previewShiftOpening: (locationId: string) =>
    request<{
      location_id: string
      location_code: string
      location_name: string
      currency: string
      can_open: boolean
      blocking_active_shift_id: string | null
      opening_source: string
      expected_opening_minor: number
      expected_opening_formatted: string
      unresolved_differences_count: number
      in_transit_transfers_count: number
    }>('/api/shifts/open-preview', {
      method: 'POST',
      body: { location_id: locationId },
    }),
  openShift: (body: {
    location_id: string
    business_date: string
    shift_name?: string
    opening_minor?: number
    confirm_physical_received: boolean
  }) =>
    request<CashShift>('/api/shifts', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('shift'),
    }),
  closeShift: (shiftId: string) =>
    request<CashShift>(`/api/shifts/${encodeURIComponent(shiftId)}/close`, {
      method: 'POST',
      body: {},
      idempotencyKey: makeIdemKey('close'),
    }),
  amendClosedShift: (
    shiftId: string,
    body: { amount_minor: number; reason: string; voucher_no?: string },
  ) =>
    request<{ id: string; entry_id: string }>(
      `/api/shifts/${encodeURIComponent(shiftId)}/amendments`,
      {
        method: 'POST',
        body,
        idempotencyKey: makeIdemKey('amend'),
      },
    ),
  listEntries: (shiftId: string) =>
    request<{
      items: Array<CashEntry>
      opening_minor: number
      book_balance_minor: number
      book_balance_formatted: string
    }>(`/api/shifts/${encodeURIComponent(shiftId)}/entries`),
  postEntry: (body: {
    shift_id: string
    kind: 'receipt' | 'refund' | 'cash_payout' | 'float_in' | 'safe_drop'
    amount_minor: number
    currency?: string
    payment_method?: string
    source_system?: string
    source_key?: string
    reason?: string
    voucher_no?: string
  }) =>
    request<CashEntry>('/api/entries', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('entry'),
    }),
  requestReversal: (
    entryId: string,
    body: { amount_minor?: number; reason: string },
  ) =>
    request<CashReversal>(
      `/api/entries/${encodeURIComponent(entryId)}/reverse`,
      {
        method: 'POST',
        body,
        idempotencyKey: makeIdemKey('rev'),
      },
    ),
  listReversals: (status?: string) =>
    request<{ items: Array<CashReversal> }>(
      `/api/cash-reversals${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  reviewReversal: (
    id: string,
    body: { decision: 'approve' | 'reject'; note?: string },
  ) =>
    request<CashReversal>(
      `/api/cash-reversals/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body,
        idempotencyKey: makeIdemKey('revrev'),
      },
    ),
  startCount: (
    shiftId: string,
    body: { count_type: 'closing' | 'spot_check'; bag_seal_no?: string },
  ) =>
    request<CashCount>(`/api/shifts/${encodeURIComponent(shiftId)}/counts`, {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('cnt'),
    }),
  saveCountLines: (
    countId: string,
    body: {
      bag_seal_no?: string
      lines: Array<{ denomination_minor: number; quantity: number }>
    },
  ) =>
    request<CashCount>(`/api/counts/${encodeURIComponent(countId)}/lines`, {
      method: 'PUT',
      body,
    }),
  sealCount: (countId: string, body?: { reason?: string }) =>
    request<CashCount>(`/api/counts/${encodeURIComponent(countId)}/seal`, {
      method: 'POST',
      body: body ?? {},
      idempotencyKey: makeIdemKey('seal'),
    }),
  requestRecount: (countId: string, reason: string) =>
    request<{ new_count_id: string; round_no: number }>(
      `/api/counts/${encodeURIComponent(countId)}/recount`,
      {
        method: 'POST',
        body: { reason },
      },
    ),
  signHandoff: (
    countId: string,
    body: { kind: 'handover' | 'receiver'; note?: string },
  ) =>
    request<{ id: string; dual_signed: boolean }>(
      `/api/counts/${encodeURIComponent(countId)}/sign`,
      {
        method: 'POST',
        body,
      },
    ),
  listDifferences: (status?: string) =>
    request<{ items: Array<CashDifference> }>(
      `/api/differences${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  requestAdjustment: (
    diffId: string,
    body: { amount_minor?: number; reason: string },
  ) =>
    request<CashAdjustment>(
      `/api/differences/${encodeURIComponent(diffId)}/adjustments`,
      {
        method: 'POST',
        body,
        idempotencyKey: makeIdemKey('adj'),
      },
    ),
  listAdjustments: (status?: string) =>
    request<{ items: Array<CashAdjustment> }>(
      `/api/adjustments${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  reviewAdjustment: (
    id: string,
    body: { decision: 'approve' | 'reject'; note?: string },
  ) =>
    request<CashAdjustment>(
      `/api/adjustments/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body,
        idempotencyKey: makeIdemKey('adjrev'),
      },
    ),
  listTransfers: (params?: { status?: string; currency?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status) sp.set('status', params.status)
    if (params?.currency) sp.set('currency', params.currency)
    const q = sp.toString() ? `?${sp.toString()}` : ''
    return request<{ items: Array<CashTransfer> }>(`/api/transfers${q}`)
  },
  createTransfer: (body: {
    source_location_id: string
    dest_location_id: string
    sent_minor: number
    bag_seal_no?: string
    note?: string
  }) =>
    request<CashTransfer>('/api/transfers', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('trf'),
    }),
  sendTransfer: (id: string) =>
    request<CashTransfer>(`/api/transfers/${encodeURIComponent(id)}/send`, {
      method: 'POST',
      idempotencyKey: makeIdemKey('trfsend'),
    }),
  receiveTransfer: (
    id: string,
    body: {
      amount_minor: number
      expected_version?: number
      note?: string
      evidence_ref?: string
    },
  ) =>
    request<CashTransfer>(`/api/transfers/${encodeURIComponent(id)}/receive`, {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('trfrecv'),
    }),
  returnTransfer: (
    id: string,
    body?: { amount_minor?: number; expected_version?: number; note?: string },
  ) =>
    request<CashTransfer>(`/api/transfers/${encodeURIComponent(id)}/return`, {
      method: 'POST',
      body: body ?? {},
      idempotencyKey: makeIdemKey('trfret'),
    }),
  reviewTransferLoss: (
    id: string,
    body: {
      decision: 'approve' | 'reject'
      amount_minor?: number
      note?: string
    },
  ) =>
    request<CashTransfer>(
      `/api/transfers/${encodeURIComponent(id)}/loss-review`,
      {
        method: 'POST',
        body,
        idempotencyKey: makeIdemKey('trfloss'),
      },
    ),
  previewImport: (body: { shift_id: string; csv: string }) =>
    request<{
      id: string
      total_rows: number
      valid_rows: number
      skipped_rows: number
      error_rows: number
      rows: Array<{
        row_no: number
        status: string
        error_code: string
        error_message: string
      }>
    }>('/api/imports/preview', { method: 'POST', body }),
  commitImport: (id: string) =>
    request<{ id: string; status: string }>(
      `/api/imports/${encodeURIComponent(id)}/commit`,
      { method: 'POST', body: { allow_partial: true } },
    ),
  createExport: (body: { kind: 'daily_report' | 'entries'; shift_id?: string }) =>
    request<{ id: string; csv: string }>('/api/exports', {
      method: 'POST',
      body,
    }),
  listAuditEvents: (limit = 40) =>
    request<{ items: Array<AuditEvent> }>(`/api/audit-events?limit=${limit}`),
  getSettings: () => request<CashSettings>('/api/settings'),
  updateSettings: (body: CashSettings['general']) =>
    request<CashSettings>('/api/settings', { method: 'PUT', body }),
}

export function formatMinorDisplay(
  minor: number | null | undefined,
  currency = 'CNY',
): string {
  if (minor === null || minor === undefined) return '••••••'
  const neg = minor < 0
  const abs = Math.abs(Math.trunc(minor))
  const major = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const majorStr = major.toLocaleString('en-US')
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '¥'
  return `${neg ? '-' : ''}${sym}${majorStr}.${frac}`
}

export function parseDecimalInputToMinor(raw: string): number | null {
  const s = raw.trim().replaceAll(',', '')
  if (!s) return null
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(s)) return null
  const neg = s.startsWith('-')
  const body = s.replace(/^[+-]/, '')
  const [majStr, fracStr = ''] = body.split('.')
  const maj = Number(majStr || '0')
  const frac = Number(fracStr.padEnd(2, '0'))
  if (!Number.isFinite(maj) || !Number.isFinite(frac)) return null
  const total = maj * 100 + frac
  return neg ? -total : total
}
