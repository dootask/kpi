import { getAppTokenSafe } from '#/lib/dootask'
import type {
  AlertSettings,
  Incident,
  IncidentKind,
  IncidentSeverity,
  IncidentStatus,
  MeResponse,
  Monitor,
  MonitorDetail,
  MonitorKpi,
  MonitorType,
  PublicStatusPagePayload,
  SlaSummaryRow,
  StatusPageConfig,
} from '#/lib/types'

const BASE = '/apps/uptime/api'

async function apiFetch<T>(
  path: string,
  init: RequestInit & { skipAuth?: boolean; token?: string | null } = {},
): Promise<T> {
  const { skipAuth, token: providedToken, ...fetchInit } = init
  const headers = new Headers(fetchInit.headers)
  if (!skipAuth) {
    const token =
      providedToken !== undefined ? providedToken : await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    fetchInit.body &&
    !(fetchInit.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, {
    ...fetchInit,
    headers,
  })

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `请求失败 (${res.status})`,
    )
  }
  return data as T
}

export function fetchMe(token?: string | null): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', { token })
}

export function fetchMonitors(
  params?: {
    status?: string
    type?: string
    group?: string
    keyword?: string
  },
  token?: string | null,
): Promise<{
  items: Array<Monitor>
  kpi: MonitorKpi
  groups: Array<string>
}> {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.type && params.type !== 'all') qs.set('type', params.type)
  if (params?.group && params.group !== 'all') qs.set('group', params.group)
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/monitors${suffix}`, { token })
}

export function fetchMonitorDetail(
  id: string,
): Promise<{ monitor: MonitorDetail }> {
  return apiFetch(`/monitors/${encodeURIComponent(id)}`)
}

export function createMonitorApi(payload: {
  name: string
  groupName: string
  type: MonitorType
  target: string
  method?: 'GET' | 'HEAD' | 'POST'
  expectedStatus?: number
  keyword?: string
  headers?: Record<string, string>
  dnsRecordType?: 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX'
  dnsExpected?: string
  intervalSec: number
  timeoutMs: number
  retryThreshold: number
}): Promise<{ monitor: Monitor }> {
  return apiFetch('/monitors', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateMonitorApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ monitor: Monitor }> {
  return apiFetch(`/monitors/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteMonitorApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/monitors/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function probeMonitorNowApi(id: string): Promise<{
  monitor: MonitorDetail
  flippedToDown: boolean
  flippedToUp: boolean
  incident: Incident | null
}> {
  return apiFetch(`/monitors/${encodeURIComponent(id)}/probe`, {
    method: 'POST',
  })
}

export function fetchIncidents(params?: {
  kind?: string
  status?: string
}): Promise<{ items: Array<Incident>; unresolvedCount: number }> {
  const qs = new URLSearchParams()
  if (params?.kind && params.kind !== 'all') qs.set('kind', params.kind)
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/incidents${suffix}`)
}

export function createIncidentApi(payload: {
  kind: IncidentKind
  title: string
  severity: IncidentSeverity
  status?: IncidentStatus
  monitorId?: string | null
  summary: string
  scheduledStart?: string | null
  scheduledEnd?: string | null
}): Promise<{ incident: Incident; unresolvedCount: number }> {
  return apiFetch('/incidents', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function addIncidentUpdateApi(
  id: string,
  payload: { status: IncidentStatus; message: string },
): Promise<{ incident: Incident; unresolvedCount: number }> {
  return apiFetch(`/incidents/${encodeURIComponent(id)}/updates`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteIncidentApi(
  id: string,
): Promise<{ deleted: boolean; unresolvedCount: number }> {
  return apiFetch(`/incidents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchStatusPages(): Promise<{ items: Array<StatusPageConfig> }> {
  return apiFetch('/status-pages')
}

export function createStatusPageApi(payload: {
  slug: string
  title: string
  subtitle: string
  logoFileId?: string | null
  logoUrl?: string
  groups: Array<string>
  showIncidents: boolean
  published: boolean
}): Promise<{ statusPage: StatusPageConfig }> {
  return apiFetch('/status-pages', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateStatusPageApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ statusPage: StatusPageConfig }> {
  return apiFetch(`/status-pages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteStatusPageApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/status-pages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function uploadLogoApi(
  file: File,
): Promise<{ logo: { id: string; url: string; mimeType: string; size: number } }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch('/logos', {
    method: 'POST',
    body: fd,
  })
}

export function fetchSettings(): Promise<{
  settings: AlertSettings
  botReady: boolean
  allowPrivateNet: boolean
}> {
  return apiFetch('/settings')
}

export function updateSettingsApi(
  payload: Partial<AlertSettings>,
): Promise<{ settings: AlertSettings }> {
  return apiFetch('/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function sendTestAlertApi(): Promise<{ sent: boolean; message: string }> {
  return apiFetch('/settings/test-alert', {
    method: 'POST',
  })
}

export function fetchSlaExportData(params: {
  startDate: string
  endDate: string
}): Promise<{
  startDate: string
  endDate: string
  summary: Array<SlaSummaryRow>
  incidents: Array<Incident>
}> {
  const qs = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
  })
  return apiFetch(`/exports/sla-data?${qs.toString()}`)
}

export function uploadExportBase64Api(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{
  url: string
  downloadUrl: string
  token: string
  filename: string
  format: 'xlsx' | 'csv'
  expiresIn: number
}> {
  return apiFetch('/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function exportSlaReportApi(payload: {
  startDate: string
  endDate: string
  format?: 'xlsx' | 'csv'
}): Promise<{
  downloadUrl: string
  filename: string
  format: 'xlsx' | 'csv'
  expiresIn: number
}> {
  return apiFetch('/exports/sla', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchPublicStatusPage(
  slug: string,
): Promise<PublicStatusPagePayload> {
  return apiFetch<PublicStatusPagePayload>(
    `/public/status/${encodeURIComponent(slug)}`,
    { skipAuth: true },
  )
}
