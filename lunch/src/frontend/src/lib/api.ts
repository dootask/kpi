import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditLogRecord,
  DepartmentLite,
  MealSlotRecord,
  MePayload,
  MenuItemRecord,
  OrderPreviewResult,
  OrderRecord,
  ReminderPref,
  RoleBinding,
  SettlementSummary,
  SiteRecord,
  SubsidyEntryRecord,
  SubsidyPolicyRecord,
  VendorBatchRecord,
  VendorRecord,
} from '@/lib/types'

const BASE = '/apps/lunch'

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
    publicRoute?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (!options?.publicRoute) {
    const token = await getAppTokenSafe()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }
  if (options?.idempotencyKey) {
    headers['X-Idempotency-Key'] = options.idempotencyKey
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const resp = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  if (resp.status === 401 && !options?.publicRoute) {
    invalidateAppTokenCache()
  }
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = {}
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.code || 'HTTP_ERROR'),
      String(parsed.message || parsed.error || `请求失败 (${resp.status})`),
    )
  }
  return parsed as T
}

export async function downloadCsvWithAuth(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {}
  const token = await getAppTokenSafe()
  if (token) headers['Authorization'] = `Bearer ${token}`
  const resp = await fetch(`${BASE}${path}`, { headers })
  if (!resp.ok) {
    throw new ApiError(resp.status, 'EXPORT_FAILED', '导出失败，请检查权限')
  }
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export const api = {
  getMe: () => request<MePayload>('/api/me'),
  getDepartments: () =>
    request<{ departments: DepartmentLite[] }>('/api/departments'),

  // Menus & Slots
  listMenus: (params?: {
    siteId?: string
    fromDate?: string
    toDate?: string
    mealType?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.siteId) qs.set('siteId', params.siteId)
    if (params?.fromDate) qs.set('fromDate', params.fromDate)
    if (params?.toDate) qs.set('toDate', params.toDate)
    if (params?.mealType) qs.set('mealType', params.mealType)
    const q = qs.toString()
    return request<{
      slots: MealSlotRecord[]
      myOrders: OrderRecord[]
      sites: SiteRecord[]
      vendors: VendorRecord[]
      serverTimeMs: number
    }>(`/api/menus${q ? `?${q}` : ''}`)
  },

  createSlot: (payload: {
    siteId: string
    serviceDate: string
    mealType: string
    title: string
    cutoffTime: string
    pickupStart: string
    pickupEnd: string
    crossDay?: boolean
  }) => request<{ slot: MealSlotRecord }>('/api/slots', { method: 'POST', body: payload }),

  createMenuItem: (slotId: string, payload: Record<string, unknown>) =>
    request<{ item: MenuItemRecord }>(`/api/slots/${encodeURIComponent(slotId)}/items`, {
      method: 'POST',
      body: payload,
    }),

  updateMenuItem: (itemId: string, payload: Record<string, unknown>) =>
    request<{ item: MenuItemRecord }>(`/api/menu-items/${encodeURIComponent(itemId)}`, {
      method: 'PUT',
      body: payload,
    }),

  deleteMenuItem: (itemId: string) =>
    request<{ ok: boolean }>(`/api/menu-items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    }),

  copyWeekMenus: (payload: {
    siteId: string
    sourceStartDate: string
    targetStartDate: string
  }) =>
    request<{ createdSlots: number; createdItems: number }>('/api/menus/copy-week', {
      method: 'POST',
      body: payload,
    }),

  importMenusCsv: (payload: { siteId: string; csv: string; dryRun: boolean }) =>
    request<{
      dryRun: boolean
      validCount: number
      importedCount: number
      errorCount: number
      errors: Array<{ row: number; error: string }>
    }>('/api/menus/import-csv', { method: 'POST', body: payload }),

  // Sites & Vendors
  listSites: () => request<{ sites: SiteRecord[] }>('/api/sites'),
  saveSite: (payload: Record<string, unknown>, id?: string) =>
    request<{ site: SiteRecord }>(
      id ? `/api/sites/${encodeURIComponent(id)}` : '/api/sites',
      { method: id ? 'PUT' : 'POST', body: payload },
    ),
  listVendors: () => request<{ vendors: VendorRecord[] }>('/api/vendors'),
  saveVendor: (payload: Record<string, unknown>, id?: string) =>
    request<{ vendor: VendorRecord }>(
      id ? `/api/vendors/${encodeURIComponent(id)}` : '/api/vendors',
      { method: id ? 'PUT' : 'POST', body: payload },
    ),

  // Orders
  previewOrder: (payload: {
    slotId: string
    ownerUserid?: number
    ownerDeptId?: number
    payerType?: string
    excludeOrderId?: string
    items: Array<{ menuItemId: string; optionSelected: string; qty: number }>
  }) => request<OrderPreviewResult>('/api/orders/preview', { method: 'POST', body: payload }),

  listOrders: (params?: {
    scope?: 'mine' | 'all'
    slotId?: string
    siteId?: string
    fromDate?: string
    toDate?: string
    status?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.scope) qs.set('scope', params.scope)
    if (params?.slotId) qs.set('slotId', params.slotId)
    if (params?.siteId) qs.set('siteId', params.siteId)
    if (params?.fromDate) qs.set('fromDate', params.fromDate)
    if (params?.toDate) qs.set('toDate', params.toDate)
    if (params?.status) qs.set('status', params.status)
    const q = qs.toString()
    return request<{ orders: OrderRecord[] }>(`/api/orders${q ? `?${q}` : ''}`)
  },

  createOrder: (payload: Record<string, unknown>, idempotencyKey?: string) =>
    request<{ order: OrderRecord }>('/api/orders', {
      method: 'POST',
      body: payload,
      idempotencyKey,
    }),

  modifyOrder: (orderId: string, payload: Record<string, unknown>) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      body: payload,
    }),

  cancelOrder: (orderId: string, reason = '', adminOverride = false) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: { reason, adminOverride },
    }),

  delegateOrder: (orderId: string, delegateUserid: number, delegateName: string) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/delegate`, {
      method: 'POST',
      body: { delegateUserid, delegateName },
    }),

  reorder: (orderId: string, targetSlotId: string) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/reorder`, {
      method: 'POST',
      body: { targetSlotId },
    }),

  respondSubstitute: (orderId: string, portionId: string, accept: boolean) =>
    request<{ order: OrderRecord }>(
      `/api/orders/${encodeURIComponent(orderId)}/substitute-consent`,
      { method: 'POST', body: { portionId, accept } },
    ),

  // Slot lifecycle & vendor batches
  lockSlot: (slotId: string) =>
    request<{ batches: VendorBatchRecord[] }>(`/api/slots/${encodeURIComponent(slotId)}/lock`, {
      method: 'POST',
      body: {},
    }),

  haltSlot: (slotId: string, reason: string) =>
    request<{ refundedOrders: number; refundedSubsidyCents: number }>(
      `/api/slots/${encodeURIComponent(slotId)}/halt`,
      { method: 'POST', body: { reason } },
    ),

  markSlotReady: (slotId: string) =>
    request<{ ok: boolean }>(`/api/slots/${encodeURIComponent(slotId)}/mark-ready`, {
      method: 'POST',
      body: {},
    }),

  createSupplement: (slotId: string, payload: Record<string, unknown>) =>
    request<{ batch: VendorBatchRecord }>(
      `/api/slots/${encodeURIComponent(slotId)}/supplement`,
      { method: 'POST', body: payload },
    ),

  sendSlotReminder: (slotId: string, payload: { kind: string; dialogId?: number; message?: string }) =>
    request<{ status: string; message: string }>(
      `/api/slots/${encodeURIComponent(slotId)}/remind`,
      { method: 'POST', body: payload },
    ),

  listBatches: (params?: { slotId?: string; vendorId?: string; fromDate?: string; toDate?: string }) => {
    const qs = new URLSearchParams()
    if (params?.slotId) qs.set('slotId', params.slotId)
    if (params?.vendorId) qs.set('vendorId', params.vendorId)
    if (params?.fromDate) qs.set('fromDate', params.fromDate)
    if (params?.toDate) qs.set('toDate', params.toDate)
    const q = qs.toString()
    return request<{ batches: VendorBatchRecord[] }>(`/api/batches${q ? `?${q}` : ''}`)
  },

  confirmBatch: (batchId: string) =>
    request<{ batch: VendorBatchRecord }>(`/api/batches/${encodeURIComponent(batchId)}/confirm`, {
      method: 'POST',
      body: {},
    }),

  shareBatch: (batchId: string, ttlHours = 24) =>
    request<{ token: string; expiresAt: number; batch: VendorBatchRecord }>(
      `/api/batches/${encodeURIComponent(batchId)}/share`,
      { method: 'POST', body: { ttlHours } },
    ),

  revokeBatchShare: (batchId: string) =>
    request<{ ok: boolean }>(`/api/batches/${encodeURIComponent(batchId)}/revoke-share`, {
      method: 'POST',
      body: {},
    }),

  getPublicVendorBatch: (token: string) =>
    request<{
      batchNo: string
      vendorName: string
      siteName: string
      serviceDate: string
      mealType: string
      batchType: string
      status: string
      totalPortions: number
      totalAmountCents: number
      snapshot: Array<{
        pickupPointName: string
        itemName: string
        optionSelected: string
        qty: number
        amountCents: number
      }>
      confirmedAt: number
      confirmedBy: string
      note: string
      expiresAt: number
    }>(`/api/public/vendor-batch/${encodeURIComponent(token)}`, { publicRoute: true }),

  // Pickup desk
  lookupPickupCode: (code: string) =>
    request<{ order: OrderRecord }>(`/api/pickup/lookup?code=${encodeURIComponent(code)}`),

  verifyPickup: (payload: {
    pickupCode: string
    portionIds?: string[]
    pickedByUserid?: number
    pickedByName?: string
  }) =>
    request<{ order: OrderRecord; verifiedCount: number }>('/api/pickup/verify', {
      method: 'POST',
      body: payload,
    }),

  markSlotUnclaimed: (slotId: string) =>
    request<{ unclaimedPortions: number }>('/api/pickup/mark-unclaimed', {
      method: 'POST',
      body: { slotId },
    }),

  // Subsidy & Settlement & Roles & Audit
  getMySubsidy: (params?: { serviceDate?: string; mealType?: string; siteId?: string; slotId?: string }) => {
    const qs = new URLSearchParams()
    if (params?.serviceDate) qs.set('serviceDate', params.serviceDate)
    if (params?.mealType) qs.set('mealType', params.mealType)
    if (params?.siteId) qs.set('siteId', params.siteId)
    if (params?.slotId) qs.set('slotId', params.slotId)
    const q = qs.toString()
    return request<{
      serviceDate: string
      mealType: string
      policy: SubsidyPolicyRecord | null
      limitCents: number
      usedCents: number
      availableCents: number
      entries: SubsidyEntryRecord[]
    }>(`/api/subsidy/me${q ? `?${q}` : ''}`)
  },

  listSubsidyPolicies: () =>
    request<{ policies: SubsidyPolicyRecord[] }>('/api/subsidy/policies'),

  saveSubsidyPolicy: (payload: Record<string, unknown>, id?: string) =>
    request<{ policy: SubsidyPolicyRecord }>(
      id ? `/api/subsidy/policies/${encodeURIComponent(id)}` : '/api/subsidy/policies',
      { method: id ? 'PUT' : 'POST', body: payload },
    ),

  deleteSubsidyPolicy: (id: string) =>
    request<{ ok: boolean }>(`/api/subsidy/policies/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getSettlementSummary: (params: { siteId?: string; fromDate: string; toDate: string }) => {
    const qs = new URLSearchParams({ fromDate: params.fromDate, toDate: params.toDate })
    if (params.siteId) qs.set('siteId', params.siteId)
    return request<SettlementSummary>(`/api/settlement/summary?${qs.toString()}`)
  },

  listRoles: () => request<{ roles: RoleBinding[] }>('/api/roles'),
  saveRole: (payload: Record<string, unknown>) =>
    request<{ role: RoleBinding }>('/api/roles', { method: 'POST', body: payload }),
  deleteRole: (id: string) =>
    request<{ ok: boolean }>(`/api/roles/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveReminderPref: (pref: Partial<ReminderPref>) =>
    request<{ pref: ReminderPref }>('/api/reminders/prefs', { method: 'PUT', body: pref }),

  listAuditLogs: () => request<{ logs: AuditLogRecord[] }>('/api/audit-logs'),
}
