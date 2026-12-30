import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuthMe,
  GoldenSample,
  PublicConfirmationData,
  SampleDisposition,
  SampleInventoryCount,
  SampleLoan,
  SampleLocation,
  SampleMetrics,
  SampleRequestDetail,
  SampleRequestSummary,
  SampleShipment,
  SampleUnit,
} from '@/lib/types'

const BASE_PREFIX = import.meta.env.BASE_URL.replace(/\/$/, '')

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
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

async function apiFetch<T>(
  path: string,
  init: RequestInit & { idemKey?: string } = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (init.idemKey) {
    headers.set('Idempotency-Key', init.idemKey)
  }
  const url = `${BASE_PREFIX}${path.startsWith('/') ? path : `/${path}`}`
  const resp = await fetch(url, { ...init, headers })
  if (resp.status === 401 && retry401) {
    invalidateAppTokenCache()
    return apiFetch<T>(path, init, false)
  }
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.code ?? 'API_ERROR'),
      String(parsed.message ?? parsed.error ?? `HTTP ${resp.status}`),
    )
  }
  return parsed as T
}

export async function publicFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const url = `${BASE_PREFIX}${path.startsWith('/') ? path : `/${path}`}`
  const resp = await fetch(url, {
    ...init,
    headers,
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  })
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.code ?? 'PUBLIC_ERROR'),
      String(parsed.message ?? parsed.error ?? `HTTP ${resp.status}`),
    )
  }
  return parsed as T
}

export const samplesApi = {
  getMe: () => apiFetch<AuthMe>('/api/me'),
  getMetrics: (specVersionId = '') =>
    apiFetch<SampleMetrics>(
      `/api/sample-metrics${specVersionId ? `?spec_version_id=${encodeURIComponent(specVersionId)}` : ''}`,
    ),
  listLocations: () =>
    apiFetch<{ items: SampleLocation[] }>('/api/locations'),
  createLocation: (payload: Record<string, unknown>) =>
    apiFetch<SampleLocation>('/api/locations', {
      method: 'POST',
      body: JSON.stringify(payload),
      idemKey: makeIdemKey('loc'),
    }),

  listRequests: (params?: { status?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return apiFetch<{ items: SampleRequestSummary[] }>(
      `/api/sample-requests${qs ? `?${qs}` : ''}`,
    )
  },
  getRequest: (id: string) =>
    apiFetch<SampleRequestDetail>(`/api/sample-requests/${encodeURIComponent(id)}`),
  createRequest: (payload: Record<string, unknown>) =>
    apiFetch<SampleRequestDetail>('/api/sample-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
      idemKey: makeIdemKey('req'),
    }),
  createRevision: (reqId: string, payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-requests/${encodeURIComponent(reqId)}/revisions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idemKey: makeIdemKey('rev'),
      },
    ),
  approveSpec: (specId: string, expectedVersion: number) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-specs/${encodeURIComponent(specId)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ expected_version: expectedVersion }),
        idemKey: makeIdemKey('app'),
      },
    ),
  createBuild: (specId: string, payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-specs/${encodeURIComponent(specId)}/builds`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idemKey: makeIdemKey('bld'),
      },
    ),
  receiveBuild: (buildId: string, payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-builds/${encodeURIComponent(buildId)}/receive`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idemKey: makeIdemKey('rcpt'),
      },
    ),

  listUnits: (params?: { custody_status?: string; q?: string; unit_code?: string }) => {
    const sp = new URLSearchParams()
    if (params?.custody_status && params.custody_status !== 'all')
      sp.set('custody_status', params.custody_status)
    if (params?.q) sp.set('q', params.q)
    if (params?.unit_code) sp.set('unit_code', params.unit_code)
    const qs = sp.toString()
    return apiFetch<{ items: SampleUnit[] }>(
      `/api/sample-units${qs ? `?${qs}` : ''}`,
    )
  },

  listShipments: (params?: { status?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return apiFetch<{ items: SampleShipment[] }>(
      `/api/sample-shipments${qs ? `?${qs}` : ''}`,
    )
  },
  previewShipment: (unitIds: string[]) =>
    apiFetch<Record<string, unknown>>('/api/sample-shipments/preview', {
      method: 'POST',
      body: JSON.stringify({ unit_ids: unitIds }),
    }),
  createShipment: (payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/api/sample-shipments', {
      method: 'POST',
      body: JSON.stringify(payload),
      idemKey: makeIdemKey('shp'),
    }),
  dispatchShipment: (shId: string, carrier: string, trackingNo: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-shipments/${encodeURIComponent(shId)}/dispatch`,
      {
        method: 'POST',
        body: JSON.stringify({ carrier, tracking_no: trackingNo }),
        idemKey: makeIdemKey('dsp'),
      },
    ),
  recordTracking: (shId: string, payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-shipments/${encodeURIComponent(shId)}/tracking-events`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idemKey: makeIdemKey('trk'),
      },
    ),
  confirmPhysicalReceipt: (shId: string, note: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-shipments/${encodeURIComponent(shId)}/receipt`,
      {
        method: 'POST',
        body: JSON.stringify({ note }),
        idemKey: makeIdemKey('phy'),
      },
    ),

  recordFeedback: (specId: string, payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-specs/${encodeURIComponent(specId)}/confirmations`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idemKey: makeIdemKey('fb'),
      },
    ),
  createConfirmationGrant: (specId: string, payload: Record<string, unknown>) =>
    apiFetch<{
      id: string
      token: string
      spec_digest: string
      expires_at: string
      public_page_path: string
      public_api_path: string
    }>(`/api/sample-specs/${encodeURIComponent(specId)}/confirmation-grants`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeConfirmationGrant: (grantId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/confirmation-grants/${encodeURIComponent(grantId)}`,
      { method: 'DELETE' },
    ),

  listGoldenSamples: () =>
    apiFetch<{ items: GoldenSample[] }>('/api/golden-samples'),
  sealGoldenSample: (payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/api/golden-samples', {
      method: 'POST',
      body: JSON.stringify(payload),
      idemKey: makeIdemKey('gs'),
    }),
  requestGoldenUnseal: (gsId: string, purpose: string, targetState: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/golden-samples/${encodeURIComponent(gsId)}/unseal-request`,
      {
        method: 'POST',
        body: JSON.stringify({ purpose, target_state: targetState }),
        idemKey: makeIdemKey('unreq'),
      },
    ),
  reviewGoldenUnseal: (gsId: string, decision: 'approve' | 'reject', note: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/golden-samples/${encodeURIComponent(gsId)}/unseal-review`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
        idemKey: makeIdemKey('unrev'),
      },
    ),

  listLoans: () => apiFetch<{ items: SampleLoan[] }>('/api/sample-loans'),
  borrowUnits: (payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/api/sample-loans', {
      method: 'POST',
      body: JSON.stringify(payload),
      idemKey: makeIdemKey('loan'),
    }),
  extendLoan: (loanId: string, dueOn: string, reason: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-loans/${encodeURIComponent(loanId)}/extend`,
      {
        method: 'POST',
        body: JSON.stringify({ due_on: dueOn, reason }),
        idemKey: makeIdemKey('ext'),
      },
    ),
  returnLoanUnits: (
    loanId: string,
    items: Array<{ unit_id: string; condition_after: string; notes: string }>,
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-loans/${encodeURIComponent(loanId)}/returns`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
        idemKey: makeIdemKey('ret'),
      },
    ),
  customerReturnUnit: (unitId: string, stage: string, condition: string, note: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-units/${encodeURIComponent(unitId)}/customer-return`,
      {
        method: 'POST',
        body: JSON.stringify({ stage, condition, note }),
        idemKey: makeIdemKey('cret'),
      },
    ),

  listDispositions: () =>
    apiFetch<{ items: SampleDisposition[] }>('/api/sample-dispositions'),
  requestDisposition: (unitId: string, payload: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-units/${encodeURIComponent(unitId)}/dispositions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
        idemKey: makeIdemKey('dreq'),
      },
    ),
  reviewDisposition: (dispId: string, decision: 'approve' | 'reject', note: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/sample-dispositions/${encodeURIComponent(dispId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
        idemKey: makeIdemKey('drev'),
      },
    ),

  listCounts: () =>
    apiFetch<{ items: SampleInventoryCount[] }>('/api/sample-counts'),
  createCount: (payload: Record<string, unknown>) =>
    apiFetch<SampleInventoryCount>('/api/sample-counts', {
      method: 'POST',
      body: JSON.stringify(payload),
      idemKey: makeIdemKey('cnt'),
    }),

  createExport: (kind: 'sample_units' | 'golden_manifest') =>
    apiFetch<{ id: string; row_count: number; csv_content: string }>(
      '/api/exports',
      {
        method: 'POST',
        body: JSON.stringify({ kind }),
      },
    ),

  getPublicConfirmation: (token: string) =>
    publicFetch<PublicConfirmationData>(
      `/public/sample-confirmations/${encodeURIComponent(token)}`,
    ),
  submitPublicConfirmation: (
    token: string,
    payload: {
      result: 'accepted' | 'accepted_with_conditions' | 'rejected'
      conditions: string
      comments: string
      confirmed_by: string
      spec_digest: string
      consent_accepted: boolean
    },
  ) =>
    publicFetch<Record<string, unknown>>(
      `/public/sample-confirmations/${encodeURIComponent(token)}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
}
