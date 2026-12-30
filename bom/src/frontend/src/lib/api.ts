import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AttachmentRecord,
  AuthUser,
  BomDetail,
  BomEvent,
  BomSummary,
  CsvPreviewResult,
  DashboardData,
  ExplosionResult,
  ItemRecord,
  OutboxEvent,
  UomConversion,
  UomRecord,
  ValidationReport,
  WhereUsedResult,
} from '@/lib/types'

const API_BASE = '/apps/bom/api'

export class ApiError extends Error {
  status: number
  code: string
  data?: unknown
  constructor(status: number, code: string, message: string, data?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `bom-${prefix}-${rand}`
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    formData?: FormData
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const doReq = async (): Promise<Response> => {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`
    if (options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey
    }
    if (options.formData) {
      return fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: options.formData,
      })
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    return fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  }

  let res = await doReq()
  if (res.status === 401) {
    invalidateAppTokenCache()
    res = await doReq()
  }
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
      String(parsed.code ?? 'API_ERROR'),
      String(parsed.message ?? parsed.error ?? `HTTP ${res.status}`),
      parsed,
    )
  }
  return parsed as T
}

export async function fetchMe(): Promise<{ user: AuthUser; version: string }> {
  return apiFetch('/me')
}

export async function fetchDashboard(): Promise<DashboardData> {
  return apiFetch('/dashboard')
}

export async function fetchUoms(): Promise<{
  uoms: Array<UomRecord>
  conversions: Array<UomConversion>
}> {
  return apiFetch('/uoms')
}

export async function createUomConversion(payload: {
  fromUomCode: string
  toUomCode: string
  factorNum: number
  factorDen: number
  factoryId?: string
}): Promise<{ conversion: UomConversion }> {
  return apiFetch('/uoms/conversions', {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('conv'),
  })
}

export async function fetchItems(params?: {
  q?: string
  itemType?: string
  factoryId?: string
  page?: number
  pageSize?: number
}): Promise<{
  items: Array<ItemRecord>
  total: number
  canViewCost: boolean
}> {
  const sp = new URLSearchParams()
  if (params?.q) sp.set('q', params.q)
  if (params?.itemType && params.itemType !== 'all') sp.set('itemType', params.itemType)
  if (params?.factoryId && params.factoryId !== 'all') sp.set('factoryId', params.factoryId)
  if (params?.page) sp.set('page', String(params.page))
  if (params?.pageSize) sp.set('pageSize', String(params.pageSize))
  const qs = sp.toString()
  return apiFetch(`/items${qs ? `?${qs}` : ''}`)
}

export async function createItem(payload: {
  itemCode: string
  name: string
  spec?: string
  itemType: string
  baseUomCode: string
  unitCostCents?: number
  defaultFactoryId?: string
  sourceKey?: string
  notes?: string
}): Promise<{ item: ItemRecord }> {
  return apiFetch('/items', {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('item'),
  })
}

export async function previewItemsCsv(csvText: string): Promise<CsvPreviewResult> {
  return apiFetch('/items/import-preview', {
    method: 'POST',
    body: { csvText, commit: false },
  })
}

export async function commitItemsCsv(csvText: string): Promise<{
  committed: boolean
  importedCount: number
  skippedCount: number
  errorCount: number
}> {
  return apiFetch('/items/import-commit', {
    method: 'POST',
    body: { csvText },
    idempotencyKey: makeIdempotencyKey('csv'),
  })
}

export async function fetchBoms(params?: {
  q?: string
  productId?: string
  factoryId?: string
  status?: string
  bomType?: string
  page?: number
  pageSize?: number
}): Promise<{
  boms: Array<BomSummary>
  total: number
  canViewCost: boolean
}> {
  const sp = new URLSearchParams()
  if (params?.q) sp.set('q', params.q)
  if (params?.productId && params.productId !== 'all') sp.set('productId', params.productId)
  if (params?.factoryId && params.factoryId !== 'all') sp.set('factoryId', params.factoryId)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.bomType && params.bomType !== 'all') sp.set('bomType', params.bomType)
  if (params?.page) sp.set('page', String(params.page))
  if (params?.pageSize) sp.set('pageSize', String(params.pageSize))
  const qs = sp.toString()
  return apiFetch(`/boms${qs ? `?${qs}` : ''}`)
}

export async function createBom(payload: {
  productId: string
  factoryId: string
  factoryName?: string
  bomType: 'EBOM' | 'MBOM'
  effectiveFrom?: string
  effectiveTo?: string
  changeSummary?: string
}): Promise<BomDetail> {
  return apiFetch('/boms', {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('bom'),
  })
}

export async function fetchBomDetail(id: string): Promise<BomDetail> {
  return apiFetch(`/boms/${encodeURIComponent(id)}`)
}

export async function addBomLine(
  revId: string,
  payload: Record<string, unknown>,
): Promise<BomDetail> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/lines`, {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('line'),
  })
}

export async function updateBomLine(
  revId: string,
  lineId: string,
  payload: Record<string, unknown>,
): Promise<BomDetail> {
  return apiFetch(
    `/boms/${encodeURIComponent(revId)}/lines/${encodeURIComponent(lineId)}`,
    {
      method: 'PUT',
      body: payload,
      idempotencyKey: makeIdempotencyKey('line-upd'),
    },
  )
}

export async function deleteBomLine(
  revId: string,
  lineId: string,
  version: number,
): Promise<BomDetail> {
  return apiFetch(
    `/boms/${encodeURIComponent(revId)}/lines/${encodeURIComponent(lineId)}?version=${version}`,
    { method: 'DELETE' },
  )
}

export async function validateBom(revId: string): Promise<ValidationReport> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/validate`, {
    method: 'POST',
  })
}

export async function submitBom(
  revId: string,
  version: number,
): Promise<{ bom: BomDetail; validation: ValidationReport }> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/submit`, {
    method: 'POST',
    body: { version },
    idempotencyKey: makeIdempotencyKey('submit'),
  })
}

export async function withdrawBom(
  revId: string,
  version: number,
  reason = '',
): Promise<BomDetail> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/withdraw`, {
    method: 'POST',
    body: { version, reason },
    idempotencyKey: makeIdempotencyKey('withdraw'),
  })
}

export async function approveBom(
  revId: string,
  payload: {
    role: 'quality' | 'manufacturing' | 'cost'
    decision: 'approved' | 'rejected'
    comment?: string
    version: number
  },
): Promise<BomDetail> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/approve`, {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('approve'),
  })
}

export async function activateBom(
  revId: string,
  payload: {
    effectiveFrom: string
    effectiveTo?: string
    version: number
    supersedeExisting?: boolean
  },
): Promise<BomDetail> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/effective`, {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('effective'),
  })
}

export async function copyBom(
  revId: string,
  payload: {
    factoryId?: string
    factoryName?: string
    bomType?: 'EBOM' | 'MBOM'
    changeSummary?: string
  },
): Promise<BomDetail> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/copy`, {
    method: 'POST',
    body: payload,
    idempotencyKey: makeIdempotencyKey('copy'),
  })
}

export async function explodeBom(
  revId: string,
  payload: {
    quantity: string | number
    asOfDate?: string
    factoryId?: string
    altStrategy?: 'primary' | 'substitute' | 'lowest_cost'
    selectedFeatures?: Record<string, string>
    includePhantoms?: boolean
  },
): Promise<ExplosionResult> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/explode`, {
    method: 'POST',
    body: payload,
  })
}

export async function fetchWhereUsed(
  targetIdOrCode: string,
  costDeltaPct = 10,
): Promise<WhereUsedResult> {
  return apiFetch(
    `/boms/${encodeURIComponent(targetIdOrCode)}/where-used?itemId=${encodeURIComponent(targetIdOrCode)}&costDeltaPct=${costDeltaPct}`,
  )
}

export async function fetchBomAudit(
  revId: string,
): Promise<{ events: Array<BomEvent> }> {
  return apiFetch(`/boms/${encodeURIComponent(revId)}/audit`)
}

export async function uploadBomAttachment(
  revId: string,
  file: File,
): Promise<{ attachment: AttachmentRecord }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch(`/boms/${encodeURIComponent(revId)}/attachments`, {
    method: 'POST',
    formData: fd,
  })
}

export async function fetchOutbox(): Promise<{ events: Array<OutboxEvent> }> {
  return apiFetch('/outbox')
}

export async function retryOutbox(id: string): Promise<{ event: OutboxEvent }> {
  return apiFetch(`/outbox/${encodeURIComponent(id)}/retry`, {
    method: 'POST',
  })
}

export function formatMoneyCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—'
  return `¥${(cents / 100).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}
