import { getAuthToken } from '@/lib/dootask'
import type {
  DashboardResponse,
  ImportPreviewResult,
  Lot,
  LotDetailResponse,
  LotImportRow,
  MeResponse,
  OutboxEvent,
  RecallCase,
  RecallImpact,
  RoleBinding,
  Serial,
  Shipment,
  SourceRecord,
  TraceResult,
  TraceSnapshot,
  Transformation,
} from '@/lib/types'

const API_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api`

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
  init: RequestInit = {},
  idempotencyKey?: string,
): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers })
  const text = await res.text()
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const errObj = (parsed?.error ?? {}) as { code?: string; message?: string }
    throw new ApiError(
      res.status,
      errObj.code || `http_${res.status}`,
      errObj.message || text || `Request failed (${res.status})`,
    )
  }
  return (parsed ?? {}) as T
}

export async function downloadWithAuth(path: string, filename: string): Promise<void> {
  const token = await getAuthToken()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(`${API_BASE}${path}`, { headers })
  if (!res.ok) {
    throw new ApiError(res.status, 'download_failed', `Download failed (${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getDashboard: () => request<DashboardResponse>('/dashboard'),

  listLots: (params: Record<string, string>) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v && v !== 'all') qs.set(k, v)
    })
    const q = qs.toString()
    return request<{ lots: Lot[]; total: number; page: number; page_size: number }>(
      `/lots${q ? `?${q}` : ''}`,
    )
  },
  getLot: (id: string) => request<LotDetailResponse>(`/lots/${encodeURIComponent(id)}`),
  createLot: (payload: Record<string, unknown>, idemKey?: string) =>
    request<{ lot: Lot; deduplicated: boolean }>(
      '/lots',
      { method: 'POST', body: JSON.stringify(payload) },
      idemKey,
    ),
  splitLot: (id: string, payload: Record<string, unknown>, idemKey?: string) =>
    request<{ parent_lot: Lot; child_lot: Lot; transform_no: string }>(
      `/lots/${encodeURIComponent(id)}/split`,
      { method: 'POST', body: JSON.stringify(payload) },
      idemKey,
    ),
  mergePreview: (payload: Record<string, unknown>) =>
    request<{
      valid: boolean
      target_lot_no: string
      item_code: string
      item_name: string
      uom: string
      merged_qty: number
      inputs: Array<{ lot_id: string; lot_no: string; qty: number; current_closing: number; projected_closing: number; uom: string }>
      warnings: string[]
    }>('/lots/merge-preview', { method: 'POST', body: JSON.stringify(payload) }),
  quarantineLot: (id: string, version: number, reason: string) =>
    request<{ lot: Lot }>(`/lots/${encodeURIComponent(id)}/quarantine`, {
      method: 'POST',
      body: JSON.stringify({ version, reason }),
    }),
  releaseLot: (id: string, version: number, reason: string) =>
    request<{ lot: Lot }>(`/lots/${encodeURIComponent(id)}/release`, {
      method: 'POST',
      body: JSON.stringify({ version, reason }),
    }),
  scrapLot: (id: string, version: number, qty: number, reason: string) =>
    request<{ lot: Lot }>(`/lots/${encodeURIComponent(id)}/scrap`, {
      method: 'POST',
      body: JSON.stringify({ version, qty, reason }),
    }),
  importPreview: (csv: string) =>
    request<ImportPreviewResult>('/lots/import-preview', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),
  importCommit: (rows: LotImportRow[]) =>
    request<{ created: number; skipped: number }>('/lots/import-commit', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),
  uploadLotAttachment: (lotId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<{ attachment: unknown }>(`/lots/${encodeURIComponent(lotId)}/attachments`, {
      method: 'POST',
      body: fd,
    })
  },

  listTransformations: () =>
    request<{ transformations: Transformation[] }>('/transformations'),
  createTransformation: (payload: Record<string, unknown>, idemKey?: string) =>
    request<{ transform_no: string; output_lot: Lot; serials_created: number }>(
      '/transformations',
      { method: 'POST', body: JSON.stringify(payload) },
      idemKey,
    ),
  createConsumption: (payload: Record<string, unknown>, idemKey?: string) =>
    request<{ consumption: unknown }>(
      '/consumptions',
      { method: 'POST', body: JSON.stringify(payload) },
      idemKey,
    ),

  listSerials: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v && v !== 'all') qs.set(k, v)
    })
    const q = qs.toString()
    return request<{ serials: Serial[]; total: number }>(`/serials${q ? `?${q}` : ''}`)
  },
  listShipments: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v)
    })
    const q = qs.toString()
    return request<{ shipments: Shipment[] }>(`/shipments${q ? `?${q}` : ''}`)
  },
  linkShipment: (payload: Record<string, unknown>, idemKey?: string) =>
    request<{ shipment: Shipment; lot: Lot }>(
      '/shipments/link',
      { method: 'POST', body: JSON.stringify(payload) },
      idemKey,
    ),

  traceUpstream: (lotId: string, asOf?: string, maxDepth = 10) => {
    const qs = new URLSearchParams({ max_depth: String(maxDepth) })
    if (asOf) qs.set('as_of', asOf)
    return request<TraceResult>(`/trace/${encodeURIComponent(lotId)}/upstream?${qs.toString()}`)
  },
  traceDownstream: (lotId: string, asOf?: string, maxDepth = 10) => {
    const qs = new URLSearchParams({ max_depth: String(maxDepth) })
    if (asOf) qs.set('as_of', asOf)
    return request<TraceResult>(`/trace/${encodeURIComponent(lotId)}/downstream?${qs.toString()}`)
  },
  listSnapshots: () => request<{ snapshots: TraceSnapshot[] }>('/trace/snapshots'),
  getSnapshot: (id: string) => request<{ snapshot: TraceSnapshot }>(`/trace/snapshots/${encodeURIComponent(id)}`),
  createSnapshot: (payload: Record<string, unknown>) =>
    request<{ snapshot: TraceSnapshot }>('/trace/snapshots', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listRecalls: () => request<{ recalls: RecallCase[] }>('/recalls'),
  getRecall: (id: string) => request<{ recall: RecallCase }>(`/recalls/${encodeURIComponent(id)}`),
  createRecall: (payload: Record<string, unknown>, idemKey?: string) =>
    request<{ recall: RecallCase }>(
      '/recalls',
      { method: 'POST', body: JSON.stringify(payload) },
      idemKey,
    ),
  assessRecall: (id: string, payload: Record<string, unknown> = {}) =>
    request<{ recall: RecallCase; impact: RecallImpact }>(`/recalls/${encodeURIComponent(id)}/assess`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getRecallImpact: (id: string, masked = false) =>
    request<{ recall_no: string; mode: string; status: string; notice_draft: string; impact: RecallImpact }>(
      `/recalls/${encodeURIComponent(id)}/impact${masked ? '?masked=1' : ''}`,
    ),
  approveRecall: (id: string, version: number, approvalNote: string, quarantineOpenLots: boolean) =>
    request<{ recall: RecallCase; quarantined_lots: number }>(`/recalls/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ version, approval_note: approvalNote, quarantine_open_lots: quarantineOpenLots }),
    }),
  executeRecall: (id: string) =>
    request<{ recall: RecallCase }>(`/recalls/${encodeURIComponent(id)}/execute`, { method: 'POST' }),
  closeRecall: (id: string, closeReason: string) =>
    request<{ recall: RecallCase }>(`/recalls/${encodeURIComponent(id)}/close`, {
      method: 'POST',
      body: JSON.stringify({ close_reason: closeReason }),
    }),

  listSources: (status = 'all') =>
    request<{ sources: SourceRecord[] }>(`/sources${status !== 'all' ? `?status=${status}` : ''}`),
  resolveSource: (id: string, resolutionNote: string, clearLotAlert: boolean) =>
    request<{ id: string; status: string }>(`/sources/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution_note: resolutionNote, clear_lot_alert: clearLotAlert }),
    }),

  listOutbox: () => request<{ events: OutboxEvent[] }>('/outbox'),
  retryOutbox: (id: string) => request<{ id: string; status: string }>(`/outbox/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  listRoles: () => request<{ roles: RoleBinding[] }>('/roles'),
  upsertRole: (userId: number, payload: { user_name: string; roles: string[]; supplier_scope: string; factory_scope: string }) =>
    request<RoleBinding>(`/roles/${userId}`, { method: 'PUT', body: JSON.stringify(payload) }),
}
