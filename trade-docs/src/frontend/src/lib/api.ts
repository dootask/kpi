import { getAuthToken } from '@/lib/dootask'
import type {
  BoxTemplate,
  DashboardResponse,
  Department,
  DispatchRecord,
  DocTemplate,
  DocType,
  DocVersion,
  DocVersionMeta,
  Goods,
  ImportPreviewResult,
  MeResponse,
  PackageLine,
  Party,
  PublicSharePayload,
  RevisionDiff,
  ShareGrant,
  Shipment,
  ShipmentDetail,
  SourceOrder,
} from '@/lib/types'

const BASE = '/apps/trade-docs'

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

async function request<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    auth?: boolean
    rawBody?: BodyInit
    headers?: Record<string, string>
  },
): Promise<T> {
  const headers: Record<string, string> = { ...(options?.headers ?? {}) }
  if (options?.auth !== false) {
    const token = await getAuthToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }
  let body: BodyInit | undefined = options?.rawBody
  if (!body && options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body,
  })
  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }
  if (!res.ok) {
    const errObj = (parsed as { error?: { code?: string; message?: string } } | null)?.error
    throw new ApiError(
      res.status,
      errObj?.code ?? `http_${res.status}`,
      errObj?.message ?? `Request failed (${res.status})`,
      parsed,
    )
  }
  return parsed as T
}

export async function downloadFile(
  path: string,
  fallbackName: string,
  requireAuth = true,
): Promise<void> {
  const headers: Record<string, string> = {}
  if (requireAuth) {
    const token = await getAuthToken()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  const res = await fetch(`${BASE}${path}`, { headers })
  if (!res.ok) {
    const text = await res.text()
    let msg = `Download failed (${res.status})`
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } }
      if (parsed.error?.message) msg = parsed.error.message
    } catch {
      // ignore
    }
    throw new Error(msg)
  }
  const blob = await res.blob()
  const cd = res.headers.get('Content-Disposition') || ''
  const match = cd.match(/filename="([^"]+)"/i)
  const filename = match?.[1] || fallbackName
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
  getMe: () => request<MeResponse>('/api/me'),
  getDashboard: (params?: { currency?: string; country?: string }) => {
    const sp = new URLSearchParams()
    if (params?.currency) sp.set('currency', params.currency)
    if (params?.country) sp.set('country', params.country)
    const qs = sp.toString()
    return request<DashboardResponse>(`/api/dashboard${qs ? '?' + qs : ''}`)
  },
  getDepartments: () => request<{ departments: Department[] }>('/api/departments'),

  // Parties
  listParties: (partyType?: string) =>
    request<{ items: Party[] }>(
      `/api/parties${partyType ? `?party_type=${encodeURIComponent(partyType)}` : ''}`,
    ),
  createParty: (data: Partial<Party>) =>
    request<Party>('/api/parties', { method: 'POST', body: data }),
  updateParty: (id: string, data: Partial<Party>) =>
    request<Party>(`/api/parties/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: data,
    }),
  deleteParty: (id: string) =>
    request<{ ok: boolean }>(`/api/parties/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Goods
  listGoods: () => request<{ items: Goods[] }>('/api/goods'),
  createGoods: (data: Partial<Goods>) =>
    request<Goods>('/api/goods', { method: 'POST', body: data }),
  updateGoods: (id: string, data: Partial<Goods>) =>
    request<{ ok: boolean }>(`/api/goods/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: data,
    }),
  deleteGoods: (id: string) =>
    request<{ ok: boolean }>(`/api/goods/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Box templates
  listBoxes: () => request<{ items: BoxTemplate[] }>('/api/box-templates'),
  createBox: (data: Partial<BoxTemplate>) =>
    request<BoxTemplate>('/api/box-templates', { method: 'POST', body: data }),
  deleteBox: (id: string) =>
    request<{ ok: boolean }>(`/api/box-templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Orders
  listOrders: () => request<{ items: SourceOrder[] }>('/api/orders'),
  createOrder: (data: Partial<SourceOrder>) =>
    request<SourceOrder>('/api/orders', { method: 'POST', body: data }),

  // Templates
  listTemplates: () =>
    request<{ items: DocTemplate[]; variable_whitelist: string[] }>('/api/templates'),
  createTemplate: (data: Partial<DocTemplate>) =>
    request<DocTemplate>('/api/templates', { method: 'POST', body: data }),
  updateTemplate: (id: string, data: Partial<DocTemplate>) =>
    request<{ ok: boolean }>(`/api/templates/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: data,
    }),

  // Import
  previewImportFile: (targetType: string, file: File) => {
    const fd = new FormData()
    fd.append('target_type', targetType)
    fd.append('file', file)
    return request<ImportPreviewResult>('/api/import/preview', {
      method: 'POST',
      rawBody: fd,
    })
  },
  commitImportFile: (targetType: string, file: File) => {
    const fd = new FormData()
    fd.append('target_type', targetType)
    fd.append('file', file)
    return request<{
      run_id: string
      total_rows: number
      created_rows: number
      updated_rows: number
      error_rows: number
      formula_fixed: number
    }>('/api/import/commit', {
      method: 'POST',
      rawBody: fd,
    })
  },

  // Shipments
  listShipments: (params?: { status?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return request<{ items: Shipment[]; total: number }>(
      `/api/shipments${qs ? '?' + qs : ''}`,
    )
  },
  getShipment: (id: string) =>
    request<ShipmentDetail>(`/api/shipments/${encodeURIComponent(id)}`),
  createShipment: (data: Record<string, unknown>) =>
    request<ShipmentDetail>('/api/shipments', { method: 'POST', body: data }),
  updateShipment: (id: string, data: Partial<Shipment>) =>
    request<ShipmentDetail>(`/api/shipments/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: data,
    }),
  deleteShipment: (id: string) =>
    request<{ ok: boolean }>(`/api/shipments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  copyShipment: (id: string) =>
    request<ShipmentDetail>(`/api/shipments/${encodeURIComponent(id)}/copy`, {
      method: 'POST',
    }),
  syncOverrides: (id: string) =>
    request<ShipmentDetail>(
      `/api/shipments/${encodeURIComponent(id)}/sync-overrides`,
      { method: 'POST' },
    ),

  // Allocations
  addAllocation: (shipmentId: string, data: Record<string, unknown>) =>
    request<ShipmentDetail>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/allocations`,
      { method: 'POST', body: data },
    ),
  deleteAllocation: (shipmentId: string, allocId: string) =>
    request<ShipmentDetail>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/allocations/${encodeURIComponent(allocId)}`,
      { method: 'DELETE' },
    ),

  // Packages
  addPackage: (
    shipmentId: string,
    data: {
      carton_no_from: number
      carton_no_to: number
      package_type: string
      pallet_no?: string
      container_no?: string
      seal_no?: string
      length_cm: string
      width_cm: string
      height_cm: string
      tare_weight_kg?: string
      net_weight_kg: string
      gross_weight_kg: string
      shipping_marks?: string
      remarks?: string
      lines: PackageLine[]
    },
  ) =>
    request<ShipmentDetail>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/packages`,
      { method: 'POST', body: data },
    ),
  updatePackage: (
    shipmentId: string,
    pkgId: string,
    data: Record<string, unknown>,
  ) =>
    request<ShipmentDetail>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/packages/${encodeURIComponent(pkgId)}`,
      { method: 'PUT', body: data },
    ),
  deletePackage: (shipmentId: string, pkgId: string) =>
    request<ShipmentDetail>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/packages/${encodeURIComponent(pkgId)}`,
      { method: 'DELETE' },
    ),

  // Validation, Issuance, Versions, Diff
  validateShipment: (id: string) =>
    request<{ shipment_id: string; validation: ShipmentDetail['validation'] }>(
      `/api/shipments/${encodeURIComponent(id)}/validate`,
    ),
  issueVersion: (
    id: string,
    data: { reason?: string; signature_label?: string },
  ) =>
    request<{ version: DocVersion; shipment: ShipmentDetail }>(
      `/api/shipments/${encodeURIComponent(id)}/issue`,
      { method: 'POST', body: data },
    ),
  getVersion: (shipmentId: string, rev: number) =>
    request<DocVersion>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/versions/${rev}`,
    ),
  voidVersion: (shipmentId: string, rev: number, reason: string) =>
    request<{ ok: boolean }>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/versions/${rev}/void`,
      { method: 'POST', body: { reason } },
    ),
  diffRevisions: (shipmentId: string, fromRev?: number, toRev?: number) => {
    const sp = new URLSearchParams()
    if (fromRev !== undefined && fromRev > 0) sp.set('from_rev', String(fromRev))
    if (toRev !== undefined) sp.set('to_rev', String(toRev))
    const qs = sp.toString()
    return request<RevisionDiff>(
      `/api/shipments/${encodeURIComponent(shipmentId)}/diff${qs ? '?' + qs : ''}`,
    )
  },

  // Ledger & Shares
  listVersions: (shipmentId?: string) =>
    request<{ items: DocVersionMeta[] }>(
      `/api/versions${shipmentId ? `?shipment_id=${encodeURIComponent(shipmentId)}` : ''}`,
    ),
  listDispatches: (shipmentId?: string) =>
    request<{ items: DispatchRecord[] }>(
      `/api/dispatches${shipmentId ? `?shipment_id=${encodeURIComponent(shipmentId)}` : ''}`,
    ),
  listShares: (shipmentId?: string) =>
    request<{ items: ShareGrant[] }>(
      `/api/shares${shipmentId ? `?shipment_id=${encodeURIComponent(shipmentId)}` : ''}`,
    ),
  createShare: (data: {
    shipment_id: string
    revision_no?: number
    label?: string
    doc_types?: DocType[]
    lang?: 'zh' | 'en'
    expires_hours?: number
    max_views?: number
  }) => request<ShareGrant>('/api/shares', { method: 'POST', body: data }),
  revokeShare: (id: string) =>
    request<{ ok: boolean }>(`/api/shares/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }),

  // Public Forwarder Share (NO auth)
  getPublicShare: (token: string) =>
    request<PublicSharePayload>(
      `/api/public/share/${encodeURIComponent(token)}`,
      { auth: false },
    ),
}
