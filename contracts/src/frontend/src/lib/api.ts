import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AlertSettings,
  Contract,
  ContractCategory,
  ContractDirection,
  ContractFilterStatus,
  DashboardKpi,
  DooTaskProjectLite,
  MeResponse,
  PaymentPlan,
  PaymentPlanEffectiveStatus,
  PaymentPlanWithContract,
  UploadedFileRef,
} from '@/lib/types'

const BASE = '/apps/contracts/api'

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { token?: string | null },
): Promise<T> {
  const token =
    init && 'token' in init ? init.token : await getAppTokenSafe()
  const headers = new Headers(init?.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    init?.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  if (res.status === 401) {
    invalidateAppTokenCache()
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    message?: string
  } & T
  if (!res.ok) {
    throw new Error(data.error || data.message || `请求失败 (${res.status})`)
  }
  return data
}

export function fetchMe(opts?: { token?: string | null }): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', opts)
}

export function fetchContracts(
  params?: {
    direction?: ContractDirection | 'all'
    status?: ContractFilterStatus
    category?: ContractCategory | 'all'
    keyword?: string
    includePlans?: boolean
  },
  opts?: { token?: string | null },
): Promise<{ items: Array<Contract>; kpi: DashboardKpi; total: number }> {
  const q = new URLSearchParams()
  if (params?.direction && params.direction !== 'all')
    q.set('direction', params.direction)
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.category && params.category !== 'all')
    q.set('category', params.category)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  if (params?.includePlans) q.set('includePlans', 'true')
  const qs = q.toString()
  return apiFetch(`/contracts${qs ? `?${qs}` : ''}`, opts)
}

export function fetchContractDetail(id: string): Promise<{ contract: Contract }> {
  return apiFetch(`/contracts/${encodeURIComponent(id)}`)
}

export function createContractApi(
  payload: Record<string, unknown>,
): Promise<{ contract: Contract }> {
  return apiFetch('/contracts', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateContractApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ contract: Contract }> {
  return apiFetch(`/contracts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteContractApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/contracts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function renewContractApi(
  id: string,
  payload?: { startDate?: string; endDate?: string; totalAmount?: number },
): Promise<{ contract: Contract }> {
  return apiFetch(`/contracts/${encodeURIComponent(id)}/renew`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  })
}

export function createExportApi(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ url: string; token: string; filename: string }> {
  return apiFetch('/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function exportContractsCsvApi(params?: {
  direction?: ContractDirection | 'all'
  status?: ContractFilterStatus
  category?: ContractCategory | 'all'
  keyword?: string
  format?: 'csv' | 'xlsx'
}): Promise<{ url: string; filename: string; count: number; format: string }> {
  return apiFetch('/contracts/export', {
    method: 'POST',
    body: JSON.stringify(params ?? { format: 'csv' }),
  })
}

export function fetchPlans(params?: {
  direction?: ContractDirection | 'all'
  status?: PaymentPlanEffectiveStatus | 'all'
  keyword?: string
}): Promise<{ items: Array<PaymentPlanWithContract>; total: number }> {
  const q = new URLSearchParams()
  if (params?.direction && params.direction !== 'all')
    q.set('direction', params.direction)
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch(`/plans${qs ? `?${qs}` : ''}`)
}

export function createPlanApi(
  contractId: string,
  payload: Record<string, unknown>,
): Promise<{ plan: PaymentPlan; contract: Contract }> {
  return apiFetch(`/contracts/${encodeURIComponent(contractId)}/plans`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updatePlanApi(
  planId: string,
  payload: Record<string, unknown>,
): Promise<{ plan: PaymentPlan; contract: Contract }> {
  return apiFetch(`/plans/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deletePlanApi(
  planId: string,
): Promise<{ ok: boolean; contract: Contract }> {
  return apiFetch(`/plans/${encodeURIComponent(planId)}`, {
    method: 'DELETE',
  })
}

export function fetchDooTaskProjects(): Promise<{
  items: Array<DooTaskProjectLite>
}> {
  return apiFetch('/dootask/projects')
}

export async function uploadContractFile(
  file: File,
  contractId?: string | null,
): Promise<UploadedFileRef> {
  const form = new FormData()
  form.append('file', file)
  if (contractId) form.append('contractId', contractId)
  const res = await apiFetch<{ file: UploadedFileRef }>('/uploads', {
    method: 'POST',
    body: form,
  })
  return res.file
}

export function signFileDownload(
  fileId: string,
): Promise<{ url: string; filename: string }> {
  return apiFetch('/downloads/sign', {
    method: 'POST',
    body: JSON.stringify({ fileId }),
  })
}

export function updateSettingsApi(
  payload: Partial<AlertSettings>,
): Promise<{ alertSettings: AlertSettings }> {
  return apiFetch('/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function sendTestAlertApi(): Promise<{ sent: boolean; message: string }> {
  return apiFetch('/settings/test-alert', { method: 'POST' })
}

export function scanAlertsNowApi(): Promise<{
  result: {
    scannedContracts: number
    expiryAlerts: number
    overdueAlerts: number
  }
}> {
  return apiFetch('/settings/scan-now', { method: 'POST' })
}
