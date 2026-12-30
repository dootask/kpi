import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  CostRecord,
  DashboardKpi,
  DooTaskProjectLite,
  FleetSettings,
  MeResponse,
  SignedDownload,
  TripAttachment,
  TripRequest,
  Vehicle,
  VehicleAlert,
  VehicleMonthlyCost,
} from '@/lib/types'

const BASE = '/apps/fleet/api'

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
    token?: string | null
  },
): Promise<T> {
  const doFetch = async (tok: string | null) => {
    const headers: Record<string, string> = {}
    if (tok) headers.Authorization = `Bearer ${tok}`
    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    return fetch(`${BASE}${path}`, {
      method: options?.method ?? 'GET',
      headers,
      body:
        options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  }

  let tok = options?.token !== undefined ? options.token : await getAppTokenSafe()
  let res = await doFetch(tok)

  if (res.status === 401 && options?.token === undefined) {
    invalidateAppTokenCache()
    tok = await getAppTokenSafe()
    if (tok) {
      res = await doFetch(tok)
    }
  }

  const text = await res.text()
  let data: Record<string, unknown> = {}
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    data = { message: text }
  }

  if (!res.ok) {
    const msg =
      String(data.message || data.error || `请求失败 (${res.status})`)
    const code = String(data.code || 'API_ERROR')
    throw new ApiError(res.status, code, msg)
  }

  return data as T
}

export async function fetchMe(opts?: { token?: string | null }): Promise<MeResponse> {
  return request<MeResponse>('/me', { token: opts?.token })
}

export async function fetchProjects(): Promise<Array<DooTaskProjectLite>> {
  const res = await request<{ items: Array<DooTaskProjectLite> }>('/projects')
  return res.items ?? []
}

export async function fetchVehicles(
  status = 'all',
  opts?: { token?: string | null },
): Promise<Array<Vehicle>> {
  const q = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''
  const res = await request<{ items: Array<Vehicle> }>(`/vehicles${q}`, {
    token: opts?.token,
  })
  return res.items ?? []
}

export async function createVehicleApi(
  payload: Record<string, unknown>,
): Promise<Vehicle> {
  const res = await request<{ vehicle: Vehicle }>('/vehicles', {
    method: 'POST',
    body: payload,
  })
  return res.vehicle
}

export async function updateVehicleApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<Vehicle> {
  const res = await request<{ vehicle: Vehicle }>(`/vehicles/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
  return res.vehicle
}

export async function deleteVehicleApi(id: string): Promise<void> {
  await request<{ ok: boolean }>(`/vehicles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function fetchTrips(
  params?: {
    scope?: string
    status?: string
    vehicleId?: string
    from?: number
    to?: number
    keyword?: string
  },
  opts?: { token?: string | null },
): Promise<{ items: Array<TripRequest>; kpi: DashboardKpi }> {
  const sp = new URLSearchParams()
  if (params?.scope && params.scope !== 'all') sp.set('scope', params.scope)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.vehicleId && params.vehicleId !== 'all') sp.set('vehicleId', params.vehicleId)
  if (params?.from) sp.set('from', String(params.from))
  if (params?.to) sp.set('to', String(params.to))
  if (params?.keyword?.trim()) sp.set('keyword', params.keyword.trim())
  const qs = sp.toString()
  return request<{ items: Array<TripRequest>; kpi: DashboardKpi }>(
    `/trips${qs ? `?${qs}` : ''}`,
    { token: opts?.token },
  )
}

export async function fetchTripDetail(id: string): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>(`/trips/${encodeURIComponent(id)}`)
  return res.trip
}

export async function createTripApi(
  payload: Record<string, unknown>,
): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>('/trips', {
    method: 'POST',
    body: payload,
  })
  return res.trip
}

export async function approveTripApi(
  id: string,
  payload: { vehicleId?: string; driverName?: string; approvalNote?: string },
): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>(
    `/trips/${encodeURIComponent(id)}/approve`,
    { method: 'POST', body: payload },
  )
  return res.trip
}

export async function rejectTripApi(
  id: string,
  approvalNote: string,
): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>(
    `/trips/${encodeURIComponent(id)}/reject`,
    { method: 'POST', body: { approvalNote } },
  )
  return res.trip
}

export async function cancelTripApi(id: string): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>(
    `/trips/${encodeURIComponent(id)}/cancel`,
    { method: 'POST', body: {} },
  )
  return res.trip
}

export async function checkoutTripApi(
  id: string,
  payload: { startOdometer?: number; checkoutNote?: string },
): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>(
    `/trips/${encodeURIComponent(id)}/checkout`,
    { method: 'POST', body: payload },
  )
  return res.trip
}

export async function returnTripApi(
  id: string,
  payload: {
    endOdometer: number
    parkingFee: number
    tollFee: number
    fuelFee: number
    vehicleCondition: string
    returnNote: string
  },
): Promise<TripRequest> {
  const res = await request<{ trip: TripRequest }>(
    `/trips/${encodeURIComponent(id)}/return`,
    { method: 'POST', body: payload },
  )
  return res.trip
}

export async function uploadTripAttachmentApi(
  tripId: string,
  payload: {
    filename: string
    mime: string
    stage: 'checkout' | 'return'
    contentBase64: string
  },
): Promise<TripAttachment> {
  const res = await request<{ attachment: TripAttachment }>(
    `/trips/${encodeURIComponent(tripId)}/attachments`,
    { method: 'POST', body: payload },
  )
  return res.attachment
}

export async function signAttachmentApi(
  attachmentId: string,
  inline = true,
): Promise<SignedDownload> {
  return request<SignedDownload>(
    `/attachments/${encodeURIComponent(attachmentId)}/sign`,
    { method: 'POST', body: { inline } },
  )
}

export async function deleteAttachmentApi(attachmentId: string): Promise<void> {
  await request<{ ok: boolean }>(`/attachments/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
  })
}

export async function fetchCostsApi(params?: {
  month?: string
  vehicleId?: string
  recordType?: string
}): Promise<{
  month: string
  items: Array<CostRecord>
  summary: Array<VehicleMonthlyCost>
}> {
  const sp = new URLSearchParams()
  if (params?.month) sp.set('month', params.month)
  if (params?.vehicleId && params.vehicleId !== 'all') sp.set('vehicleId', params.vehicleId)
  if (params?.recordType && params.recordType !== 'all') sp.set('recordType', params.recordType)
  const qs = sp.toString()
  return request(`/costs${qs ? `?${qs}` : ''}`)
}

export async function createCostApi(
  payload: Record<string, unknown>,
): Promise<CostRecord> {
  const res = await request<{ record: CostRecord }>('/costs', {
    method: 'POST',
    body: payload,
  })
  return res.record
}

export async function updateCostApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<CostRecord> {
  const res = await request<{ record: CostRecord }>(`/costs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
  return res.record
}

export async function deleteCostApi(id: string): Promise<void> {
  await request<{ ok: boolean }>(`/costs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function fetchAlertsApi(): Promise<{
  items: Array<VehicleAlert>
  vehicleCount: number
}> {
  return request('/alerts')
}

export async function pushAlertsApi(): Promise<{
  alertCount: number
  pushed: boolean
}> {
  return request('/alerts/push', { method: 'POST', body: {} })
}

export async function fetchSettingsApi(): Promise<FleetSettings> {
  const res = await request<{ settings: FleetSettings }>('/settings')
  return res.settings
}

export async function updateSettingsApi(
  payload: Partial<FleetSettings>,
): Promise<FleetSettings> {
  const res = await request<{ settings: FleetSettings }>('/settings', {
    method: 'PUT',
    body: payload,
  })
  return res.settings
}

export async function createExportApi(payload: {
  filename: string
  contentBase64: string
  mime: string
}): Promise<SignedDownload> {
  return request<SignedDownload>('/exports', {
    method: 'POST',
    body: payload,
  })
}
