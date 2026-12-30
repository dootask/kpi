import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AccountPayable,
  ApPayment,
  ApprovalTier,
  CatalogItem,
  CatalogSummary,
  DashboardKpi,
  DepartmentLite,
  GoodsReceipt,
  InvoiceSummary,
  MeResponse,
  PayableDetail,
  PayableSummary,
  ProcurementAnalytics,
  PurchaseInvoice,
  PurchaseOrder,
  PurchaseOrderDetail,
  PurchaseRequest,
  PurchaseRequestDetail,
  RequestApprovalStep,
  RmaRecord,
  Supplier,
  SupplierQuote,
  SupplierSummary,
  ThreeWayMatchSummary,
  UploadedFileRecord,
} from '@/lib/types'

const API_BASE = '/apps/procurement/api'

async function apiFetch<T>(
  path: string,
  options?: RequestInit & { token?: string | null },
  retryAuth = true,
): Promise<T> {
  const token =
    options?.token !== undefined ? options.token : await getAppTokenSafe()
  const headers = new Headers(options?.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    options?.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })

  if (res.status === 401 && retryAuth) {
    invalidateAppTokenCache()
    const freshToken = await getAppTokenSafe()
    if (freshToken && freshToken !== token) {
      return apiFetch<T>(path, { ...options, token: freshToken }, false)
    }
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const msg =
      (typeof data.message === 'string' && data.message) ||
      (typeof data.error === 'string' && data.error) ||
      `请求失败 (${res.status})`
    throw new Error(msg)
  }
  return data as T
}

export function fetchMe(opts?: { token?: string | null }) {
  return apiFetch<MeResponse>('/me', opts)
}

export function fetchDepartmentsApi() {
  return apiFetch<{ departments: Array<DepartmentLite> }>('/departments')
}

export function fetchRequestsApi(
  params?: {
    status?: string
    urgency?: string
    department?: string
    keyword?: string
  },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.urgency && params.urgency !== 'all')
    q.set('urgency', params.urgency)
  if (params?.department && params.department !== 'all')
    q.set('department', params.department)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<PurchaseRequest>
    counts: Record<string, number>
    departments: Array<string>
    kpi: DashboardKpi
  }>(`/requests${qs ? `?${qs}` : ''}`, opts)
}

export function fetchRequestDetailApi(id: string) {
  return apiFetch<PurchaseRequestDetail>(`/requests/${encodeURIComponent(id)}`)
}

export function createRequestApi(payload: Record<string, unknown>) {
  return apiFetch<{ request: PurchaseRequest }>('/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateRequestApi(id: string, payload: Record<string, unknown>) {
  return apiFetch<{ request: PurchaseRequest }>(
    `/requests/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function deleteRequestApi(id: string) {
  return apiFetch<{ deleted: boolean }>(`/requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function requestActionApi(
  id: string,
  action: 'submit' | 'approve' | 'reject' | 'reopen',
  comment?: string,
) {
  return apiFetch<{
    request: PurchaseRequest
    approvalSteps: Array<RequestApprovalStep>
  }>(`/requests/${encodeURIComponent(id)}/action`, {
    method: 'POST',
    body: JSON.stringify({
      action,
      reason: comment ?? '',
      comment: comment ?? '',
    }),
  })
}

export function addQuoteApi(prId: string, payload: Record<string, unknown>) {
  return apiFetch<{ quote: SupplierQuote }>(
    `/requests/${encodeURIComponent(prId)}/quotes`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function deleteQuoteApi(prId: string, quoteId: string) {
  return apiFetch<{ deleted: boolean }>(
    `/requests/${encodeURIComponent(prId)}/quotes/${encodeURIComponent(quoteId)}`,
    { method: 'DELETE' },
  )
}

export function selectWinningQuoteApi(prId: string, quoteId: string) {
  return apiFetch<PurchaseRequestDetail>(
    `/requests/${encodeURIComponent(prId)}/quotes/${encodeURIComponent(quoteId)}/select`,
    { method: 'POST' },
  )
}

export function convertRequestToPoApi(
  prId: string,
  payload?: Record<string, unknown>,
) {
  return apiFetch<{ order: PurchaseOrder }>(
    `/requests/${encodeURIComponent(prId)}/convert-po`,
    {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    },
  )
}

export function fetchOrdersApi(
  params?: { status?: string; supplierId?: string; keyword?: string },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.supplierId && params.supplierId !== 'all')
    q.set('supplierId', params.supplierId)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<PurchaseOrder>
    counts: Record<string, number>
  }>(`/orders${qs ? `?${qs}` : ''}`, opts)
}

export function fetchOrderDetailApi(id: string) {
  return apiFetch<PurchaseOrderDetail>(`/orders/${encodeURIComponent(id)}`)
}

export function changeOrderStatusApi(id: string, action: 'confirm' | 'cancel') {
  return apiFetch<{ order: PurchaseOrder }>(
    `/orders/${encodeURIComponent(id)}/status`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    },
  )
}

export function createReceiptApi(
  poId: string,
  payload: Record<string, unknown>,
) {
  return apiFetch<{ receipt: GoodsReceipt; order?: PurchaseOrder }>(
    `/orders/${encodeURIComponent(poId)}/receipts`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function markReceiptTaskConvertedApi(
  receiptId: string,
  taskTitle: string,
) {
  return apiFetch<{ receipt: GoodsReceipt }>(
    `/receipts/${encodeURIComponent(receiptId)}/mark-task`,
    {
      method: 'POST',
      body: JSON.stringify({ taskTitle }),
    },
  )
}

export function fetchSuppliersApi(
  params?: {
    status?: string
    tier?: string
    category?: string
    keyword?: string
  },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.tier && params.tier !== 'all') q.set('tier', params.tier)
  if (params?.category && params.category !== 'all')
    q.set('category', params.category)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<Supplier>
    summary: SupplierSummary
  }>(`/suppliers${qs ? `?${qs}` : ''}`, opts)
}

export function createSupplierApi(payload: Record<string, unknown>) {
  return apiFetch<{ supplier: Supplier }>('/suppliers', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateSupplierApi(id: string, payload: Record<string, unknown>) {
  return apiFetch<{ supplier: Supplier }>(
    `/suppliers/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function deleteSupplierApi(id: string) {
  return apiFetch<{ deleted: boolean }>(
    `/suppliers/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
}

export function fetchPayablesApi(
  params?: { status?: string; supplierId?: string; keyword?: string },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.supplierId && params.supplierId !== 'all')
    q.set('supplierId', params.supplierId)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<AccountPayable>
    summary: PayableSummary
  }>(`/payables${qs ? `?${qs}` : ''}`, opts)
}

export function fetchPayableDetailApi(id: string) {
  return apiFetch<PayableDetail>(`/payables/${encodeURIComponent(id)}`)
}

export function createPayableInvoiceApi(
  apId: string,
  payload: Record<string, unknown>,
) {
  return apiFetch<{
    invoice: PurchaseInvoice
    threeWayMatch: ThreeWayMatchSummary
    payable?: AccountPayable
  }>(`/payables/${encodeURIComponent(apId)}/invoices`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchAnalyticsApi(opts?: { token?: string | null }) {
  return apiFetch<{ analytics: ProcurementAnalytics }>('/analytics', opts)
}

export function fetchCatalogApi(
  params?: {
    category?: string
    status?: string
    supplierId?: string
    keyword?: string
  },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.category && params.category !== 'all')
    q.set('category', params.category)
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.supplierId && params.supplierId !== 'all')
    q.set('supplierId', params.supplierId)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<CatalogItem>
    summary: CatalogSummary
  }>(`/catalog${qs ? `?${qs}` : ''}`, opts)
}

export function createCatalogItemApi(payload: Record<string, unknown>) {
  return apiFetch<{ item: CatalogItem }>('/catalog', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateCatalogItemApi(
  id: string,
  payload: Record<string, unknown>,
) {
  return apiFetch<{ item: CatalogItem }>(`/catalog/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function deleteCatalogItemApi(id: string) {
  return apiFetch<{ deleted: boolean }>(`/catalog/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchApprovalTiersApi(opts?: { token?: string | null }) {
  return apiFetch<{ tiers: Array<ApprovalTier> }>('/approval-tiers', opts)
}

export function saveApprovalTiersApi(tiers: Array<Record<string, unknown>>) {
  return apiFetch<{ tiers: Array<ApprovalTier> }>('/approval-tiers', {
    method: 'PUT',
    body: JSON.stringify({ tiers }),
  })
}

export function fetchRmaListApi(
  params?: { poId?: string; status?: string; rmaType?: string; keyword?: string },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.poId) q.set('poId', params.poId)
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.rmaType && params.rmaType !== 'all')
    q.set('rmaType', params.rmaType)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<RmaRecord>
    summary: {
      totalCount: number
      openCount: number
      confirmedCount: number
      completedCount: number
      totalDeductionAmount: number
    }
  }>(`/rma${qs ? `?${qs}` : ''}`, opts)
}

export function createOrderRmaApi(
  poId: string,
  payload: Record<string, unknown>,
) {
  return apiFetch<{ rma: RmaRecord; payable: AccountPayable | null }>(
    `/orders/${encodeURIComponent(poId)}/rma`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function rmaActionApi(id: string, action: 'confirm' | 'complete') {
  return apiFetch<{ rma: RmaRecord; payable: AccountPayable | null }>(
    `/rma/${encodeURIComponent(id)}/action`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    },
  )
}

export function fetchInvoicesApi(
  params?: {
    poId?: string
    supplierId?: string
    invoiceType?: string
    keyword?: string
  },
  opts?: { token?: string | null },
) {
  const q = new URLSearchParams()
  if (params?.poId) q.set('poId', params.poId)
  if (params?.supplierId && params.supplierId !== 'all')
    q.set('supplierId', params.supplierId)
  if (params?.invoiceType && params.invoiceType !== 'all')
    q.set('invoiceType', params.invoiceType)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch<{
    items: Array<PurchaseInvoice>
    summary: InvoiceSummary
  }>(`/invoices${qs ? `?${qs}` : ''}`, opts)
}

export function createOrderInvoiceApi(
  poId: string,
  payload: Record<string, unknown>,
) {
  return apiFetch<{
    invoice: PurchaseInvoice
    threeWayMatch: ThreeWayMatchSummary
  }>(`/orders/${encodeURIComponent(poId)}/invoices`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteInvoiceApi(id: string) {
  return apiFetch<{ deleted: boolean }>(`/invoices/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function recordPayablePaymentApi(
  id: string,
  payload: Record<string, unknown>,
) {
  return apiFetch<{
    payable: AccountPayable
    payment: ApPayment
  }>(`/payables/${encodeURIComponent(id)}/payments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function uploadEvidenceApi(file: File): Promise<UploadedFileRecord> {
  const form = new FormData()
  form.append('file', file)
  const res = await apiFetch<{ file: UploadedFileRecord }>('/uploads', {
    method: 'POST',
    body: form,
  })
  return res.file
}

export function createUploadShortLinkApi(id: string) {
  return apiFetch<{ token: string; url: string }>(
    `/uploads/${encodeURIComponent(id)}/short-link`,
    { method: 'POST' },
  )
}
