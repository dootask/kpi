import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AlertLog,
  AlertScanResult,
  AlertSettings,
  BatchImportResult,
  CalendarResponse,
  DashboardKpi,
  DashboardSummary,
  DepartmentBudget,
  DepartmentBudgetStatus,
  DepartmentLite,
  MeResponse,
  PriceHistoryPoint,
  RecordRenewalPayload,
  RenewalRecord,
  SaveSeatPayload,
  SaveSubscriptionPayload,
  SeatSummary,
  SubscriptionItem,
  SubscriptionSeat,
  UploadedFileRecord,
} from '@/lib/types'

const BASE_API = '/apps/subscriptions/api'

interface RequestOpts {
  method?: string
  body?: unknown
  token?: string | null
  isFormData?: boolean
}

async function apiFetch<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  const makeRequest = async (token: string | null) => {
    const headers: Record<string, string> = {}
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
    let bodyInit: BodyInit | undefined
    if (opts.body !== undefined) {
      if (opts.isFormData && opts.body instanceof FormData) {
        bodyInit = opts.body
      } else {
        headers['Content-Type'] = 'application/json'
        bodyInit = JSON.stringify(opts.body)
      }
    }
    return fetch(`${BASE_API}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: bodyInit,
    })
  }

  let token = opts.token !== undefined ? opts.token : await getAppTokenSafe()
  let res = await makeRequest(token)
  if (res.status === 401 && opts.token === undefined) {
    invalidateAppTokenCache()
    token = await getAppTokenSafe()
    if (token) {
      res = await makeRequest(token)
    }
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg =
      (data as { error?: string; message?: string }).error ||
      (data as { message?: string }).message ||
      `请求失败 (${res.status})`
    throw new Error(msg)
  }
  return data as T
}

export function fetchMe(opts?: { token?: string | null }): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', { token: opts?.token })
}

export function fetchDashboard(opts?: {
  token?: string | null
}): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>('/dashboard', { token: opts?.token })
}

export function fetchSubscriptions(
  params: {
    status?: string
    category?: string
    department?: string
    cycle?: string
    autoRenew?: string
    keyword?: string
  },
  opts?: { token?: string | null },
): Promise<{
  items: Array<SubscriptionItem>
  kpi: DashboardKpi
  departments: Array<string>
}> {
  const qs = new URLSearchParams()
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.category && params.category !== 'all')
    qs.set('category', params.category)
  if (params.department && params.department !== 'all')
    qs.set('department', params.department)
  if (params.cycle && params.cycle !== 'all') qs.set('cycle', params.cycle)
  if (params.autoRenew && params.autoRenew !== 'all')
    qs.set('autoRenew', params.autoRenew)
  if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/subscriptions${suffix}`, { token: opts?.token })
}

export function fetchSubscriptionDetail(id: string): Promise<{
  subscription: SubscriptionItem
  renewals: Array<RenewalRecord>
  alertLogs: Array<AlertLog>
  seats: Array<SubscriptionSeat>
  priceHistory: Array<PriceHistoryPoint>
  canManage: boolean
}> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}`)
}

export function importSubscriptionsApi(payload: {
  skipDuplicates: boolean
  items: Array<SaveSubscriptionPayload>
}): Promise<BatchImportResult> {
  return apiFetch('/subscriptions/import', { method: 'POST', body: payload })
}

export function fetchSeatsApi(id: string): Promise<{
  seats: Array<SubscriptionSeat>
  seatSummary: SeatSummary
}> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}/seats`)
}

export function createSeatApi(
  id: string,
  payload: SaveSeatPayload,
): Promise<{ seat: SubscriptionSeat; subscription: SubscriptionItem }> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}/seats`, {
    method: 'POST',
    body: payload,
  })
}

export function updateSeatApi(
  id: string,
  seatId: string,
  payload: Partial<SaveSeatPayload>,
): Promise<{ seat: SubscriptionSeat; subscription: SubscriptionItem }> {
  return apiFetch(
    `/subscriptions/${encodeURIComponent(id)}/seats/${encodeURIComponent(seatId)}`,
    {
      method: 'PUT',
      body: payload,
    },
  )
}

export function reclaimSeatApi(
  id: string,
  seatId: string,
  note = '',
): Promise<{ seat: SubscriptionSeat; subscription: SubscriptionItem }> {
  return apiFetch(
    `/subscriptions/${encodeURIComponent(id)}/seats/${encodeURIComponent(seatId)}/reclaim`,
    {
      method: 'POST',
      body: { note },
    },
  )
}

export function deleteSeatApi(
  id: string,
  seatId: string,
): Promise<{ ok: boolean; subscription: SubscriptionItem }> {
  return apiFetch(
    `/subscriptions/${encodeURIComponent(id)}/seats/${encodeURIComponent(seatId)}`,
    {
      method: 'DELETE',
    },
  )
}

export function fetchBudgetsApi(): Promise<{
  items: Array<DepartmentBudgetStatus>
  rawBudgets: Array<DepartmentBudget>
}> {
  return apiFetch('/budgets')
}

export function upsertBudgetApi(payload: {
  department: string
  annualLimitCny: number
  warningThresholdPct: number
  note?: string
}): Promise<{ budget: DepartmentBudget }> {
  return apiFetch('/budgets', { method: 'PUT', body: payload })
}

export function deleteBudgetApi(department: string): Promise<{ ok: boolean }> {
  return apiFetch('/budgets/delete', {
    method: 'POST',
    body: { department },
  })
}

export function createSubscriptionApi(
  payload: SaveSubscriptionPayload,
): Promise<{ subscription: SubscriptionItem }> {
  return apiFetch('/subscriptions', { method: 'POST', body: payload })
}

export function updateSubscriptionApi(
  id: string,
  payload: SaveSubscriptionPayload,
): Promise<{ subscription: SubscriptionItem }> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export function recordRenewalApi(
  id: string,
  payload: RecordRenewalPayload,
): Promise<{ subscription: SubscriptionItem; renewal: RenewalRecord }> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}/renew`, {
    method: 'POST',
    body: payload,
  })
}

export function changeSubscriptionStatusApi(
  id: string,
  action: 'pause' | 'resume' | 'archive',
  reason = '',
): Promise<{ subscription: SubscriptionItem }> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: { action, reason },
  })
}

export function deleteSubscriptionApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/subscriptions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchCalendar(month: string): Promise<CalendarResponse> {
  return apiFetch(`/calendar?month=${encodeURIComponent(month)}`)
}

export function fetchAlertSettings(): Promise<{
  settings: AlertSettings
  logs: Array<AlertLog>
}> {
  return apiFetch('/settings/alerts')
}

export function updateAlertSettingsApi(
  payload: Partial<AlertSettings>,
): Promise<{ settings: AlertSettings }> {
  return apiFetch('/settings/alerts', { method: 'PUT', body: payload })
}

export function runAlertScanApi(): Promise<{
  result: AlertScanResult
  logs: Array<AlertLog>
}> {
  return apiFetch('/alerts/scan', { method: 'POST', body: {} })
}

export function sendTestAlertApi(): Promise<{
  delivered: boolean
  message: string
  logs: Array<AlertLog>
}> {
  return apiFetch('/alerts/test', { method: 'POST', body: {} })
}

export function fetchDepartmentsApi(): Promise<{
  departments: Array<DepartmentLite>
  existingNames: Array<string>
}> {
  return apiFetch('/departments')
}

export function uploadReceiptApi(
  file: File,
): Promise<{ file: UploadedFileRecord }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch('/uploads', { method: 'POST', body: fd, isFormData: true })
}

export function createUploadShortLinkApi(
  id: string,
  inline = true,
): Promise<{ token: string; url: string; expiresInSeconds: number }> {
  return apiFetch(`/uploads/${encodeURIComponent(id)}/link`, {
    method: 'POST',
    body: { inline },
  })
}

export function createExportApi(payload: {
  filename: string
  mime: string
  base64: string
}): Promise<{ token: string; url: string; expiresInSeconds: number }> {
  return apiFetch('/exports', { method: 'POST', body: payload })
}
