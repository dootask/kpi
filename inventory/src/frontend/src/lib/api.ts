import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AlertLog,
  AppSettings,
  DashboardData,
  MeResponse,
  OrderType,
  Partner,
  PartnerType,
  Sku,
  SkuImportResult,
  SkuImportRowInput,
  StockLedgerEntry,
  StockOrder,
  Warehouse,
} from '@/lib/types'

const API_BASE = '/apps/inventory/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiRequest<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    token?: string | null
    query?: Record<string, string | number | undefined>
  },
): Promise<T> {
  const method = options?.method ?? 'GET'
  let url = `${API_BASE}${path}`
  if (options?.query) {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== '') {
        sp.set(k, String(v))
      }
    }
    const qs = sp.toString()
    if (qs) url += `?${qs}`
  }

  const token =
    options?.token !== undefined ? options.token : await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(url, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && options?.token === undefined) {
    invalidateAppTokenCache()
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
    const code = String(parsed.code ?? 'HTTP_ERROR')
    const msg = String(parsed.message ?? parsed.error ?? `HTTP ${res.status}`)
    throw new ApiError(res.status, code, msg)
  }

  return parsed as T
}

export function fetchMe(opts?: { token?: string | null }): Promise<MeResponse> {
  return apiRequest<MeResponse>('/me', { token: opts?.token })
}

export function fetchDashboard(
  days: number,
  opts?: { token?: string | null },
): Promise<DashboardData> {
  return apiRequest<DashboardData>('/dashboard', {
    query: { days },
    token: opts?.token,
  })
}

export function fetchSkus(
  params?: {
    category?: string
    warehouseId?: string
    stockStatus?: string
    keyword?: string
  },
  opts?: { token?: string | null },
): Promise<{ items: Array<Sku>; categories: Array<string>; total: number }> {
  return apiRequest('/skus', {
    query: params,
    token: opts?.token,
  })
}

export function fetchSkuDetail(
  id: string,
): Promise<{ item: Sku; ledger: Array<StockLedgerEntry> }> {
  return apiRequest(`/skus/${encodeURIComponent(id)}`)
}

export function createSkuApi(payload: {
  skuCode: string
  name: string
  spec: string
  category: string
  unit: string
  minStock: number
  maxStock: number
  refPurchasePrice: number
  refSalePrice: number
  barcode: string
  remark: string
}): Promise<{ item: Sku }> {
  return apiRequest('/skus', { method: 'POST', body: payload })
}

export function updateSkuApi(
  id: string,
  payload: {
    skuCode: string
    name: string
    spec: string
    category: string
    unit: string
    minStock: number
    maxStock: number
    refPurchasePrice: number
    refSalePrice: number
    barcode: string
    remark: string
  },
): Promise<{ item: Sku }> {
  return apiRequest(`/skus/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export function deleteSkuApi(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/skus/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function importSkusApi(
  rows: Array<SkuImportRowInput>,
): Promise<SkuImportResult> {
  return apiRequest('/skus/import', { method: 'POST', body: { rows } })
}

export function fetchWarehouses(opts?: {
  token?: string | null
}): Promise<{ items: Array<Warehouse> }> {
  return apiRequest('/warehouses', { token: opts?.token })
}

export function createWarehouseApi(payload: {
  code: string
  name: string
  location: string
  managerId: number
  managerName: string
  remark: string
}): Promise<{ item: Warehouse }> {
  return apiRequest('/warehouses', { method: 'POST', body: payload })
}

export function updateWarehouseApi(
  id: string,
  payload: {
    code: string
    name: string
    location: string
    managerId: number
    managerName: string
    remark: string
  },
): Promise<{ item: Warehouse }> {
  return apiRequest(`/warehouses/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export function deleteWarehouseApi(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/warehouses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchOrders(params?: {
  orderType?: string
  warehouseId?: string
  keyword?: string
  limit?: number
}): Promise<{ items: Array<StockOrder>; total: number }> {
  return apiRequest('/orders', { query: params })
}

export function fetchOrderDetail(id: string): Promise<{ item: StockOrder }> {
  return apiRequest(`/orders/${encodeURIComponent(id)}`)
}

export function createOrderApi(payload: {
  orderType: OrderType
  warehouseId: string
  targetWarehouseId?: string
  partnerId?: string
  recipientId?: number
  recipientName?: string
  bizDate: string
  remark: string
  items: Array<{
    skuId: string
    quantity: number
    actualQty?: number
    unitPrice?: number
    remark?: string
  }>
}): Promise<{ item: StockOrder; lowStockCount: number }> {
  return apiRequest('/orders', { method: 'POST', body: payload })
}

export function fetchLedger(params?: {
  skuId?: string
  warehouseId?: string
  orderType?: string
  keyword?: string
  limit?: number
}): Promise<{ items: Array<StockLedgerEntry>; total: number }> {
  return apiRequest('/ledger', { query: params })
}

export function fetchPartners(params?: {
  partnerType?: string
  keyword?: string
}): Promise<{ items: Array<Partner> }> {
  return apiRequest('/partners', { query: params })
}

export function createPartnerApi(payload: {
  partnerType: PartnerType
  code: string
  name: string
  contactName: string
  phone: string
  email: string
  paymentTerms: string
  address: string
  remark: string
}): Promise<{ item: Partner }> {
  return apiRequest('/partners', { method: 'POST', body: payload })
}

export function updatePartnerApi(
  id: string,
  payload: {
    partnerType: PartnerType
    code: string
    name: string
    contactName: string
    phone: string
    email: string
    paymentTerms: string
    address: string
    remark: string
  },
): Promise<{ item: Partner }> {
  return apiRequest(`/partners/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export function deletePartnerApi(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/partners/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function updateSettingsApi(payload: {
  alertDialogId: number
  alertDialogName: string
}): Promise<AppSettings> {
  return apiRequest('/settings', { method: 'PUT', body: payload })
}

export function triggerLowStockAlertApi(payload?: {
  dialogId?: number
}): Promise<{ log: AlertLog }> {
  return apiRequest('/alerts/low-stock', {
    method: 'POST',
    body: payload ?? {},
  })
}

export function fetchAlertLogs(): Promise<{ items: Array<AlertLog> }> {
  return apiRequest('/alerts/logs')
}

export function createExportApi(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{
  token: string
  url: string
  filename: string
  expiresInSec: number
}> {
  return apiRequest('/exports', { method: 'POST', body: payload })
}
