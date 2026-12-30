import {
  getAppTokenSafe,
  invalidateAppTokenCache,
} from '@/lib/dootask'
import type {
  CorrectiveAction,
  DashboardResponse,
  Evidence,
  Incident,
  IncidentAddendum,
  IncidentDetailResponse,
  IncidentPerson,
  MeProfile,
  MetricsResponse,
  OfflineQueuedEvent,
  PeopleAclEntry,
  Project,
  RegulatoryPacket,
  SceneControl,
  Verification,
  WorkhourRecord,
} from '@/lib/types'

const API_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api`
const OFFLINE_QUEUE_KEY = 'safety_offline_queue_v1'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function newIdempotencyKey(prefix = 'sf'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  options?: { idempotent?: boolean },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }
  if (options?.idempotent && !headers.has('Idempotency-Key')) {
    headers.set('Idempotency-Key', newIdempotencyKey())
  }

  let res = await fetch(`${API_BASE}${path}`, { ...init, headers })
  if (res.status === 401 && token) {
    invalidateAppTokenCache()
    const fresh = await getAppTokenSafe()
    if (fresh && fresh !== token) {
      headers.set('Authorization', `Bearer ${fresh}`)
      res = await fetch(`${API_BASE}${path}`, { ...init, headers })
    }
  }

  const text = await res.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = { message: text }
    }
  }
  if (!res.ok) {
    const code = String(data.code || `HTTP_${res.status}`)
    const msg = String(data.message || data.error || `请求失败 (${res.status})`)
    throw new ApiError(res.status, code, msg)
  }
  return data as T
}

export function fetchMe(): Promise<MeProfile> {
  return apiFetch<MeProfile>('/me')
}

export function fetchDashboard(params?: {
  projectId?: string
  dateFrom?: string
  dateTo?: string
}): Promise<DashboardResponse> {
  const sp = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all')
    sp.set('projectId', params.projectId)
  if (params?.dateFrom) sp.set('dateFrom', params.dateFrom)
  if (params?.dateTo) sp.set('dateTo', params.dateTo)
  const q = sp.toString()
  return apiFetch<DashboardResponse>(`/dashboard${q ? `?${q}` : ''}`)
}

export function fetchMetrics(params?: {
  projectId?: string
  crewName?: string
  dateFrom?: string
  dateTo?: string
}): Promise<MetricsResponse> {
  const sp = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all')
    sp.set('projectId', params.projectId)
  if (params?.crewName && params.crewName !== 'all')
    sp.set('crewName', params.crewName)
  if (params?.dateFrom) sp.set('dateFrom', params.dateFrom)
  if (params?.dateTo) sp.set('dateTo', params.dateTo)
  const q = sp.toString()
  return apiFetch<MetricsResponse>(`/metrics${q ? `?${q}` : ''}`)
}

export async function fetchProjects(): Promise<Array<Project>> {
  const res = await apiFetch<{ projects: Array<Project> }>('/projects')
  return res.projects ?? []
}

export async function createProjectApi(
  payload: Record<string, unknown>,
): Promise<Project> {
  const res = await apiFetch<{ project: Project }>(
    '/projects',
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
  return res.project
}

export async function fetchWorkhours(
  projectId?: string,
): Promise<Array<WorkhourRecord>> {
  const q =
    projectId && projectId !== 'all'
      ? `?projectId=${encodeURIComponent(projectId)}`
      : ''
  const res = await apiFetch<{ records: Array<WorkhourRecord> }>(
    `/workhours${q}`,
  )
  return res.records ?? []
}

export async function createWorkhourApi(
  payload: Record<string, unknown>,
): Promise<WorkhourRecord> {
  const res = await apiFetch<{ record: WorkhourRecord }>(
    '/workhours',
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
  return res.record
}

export function fetchIncidents(params?: {
  projectId?: string
  severity?: string
  incidentType?: string
  status?: string
  dateFrom?: string
  dateTo?: string
  crewName?: string
  page?: number
  pageSize?: number
}): Promise<{
  incidents: Array<Incident>
  total: number
  page: number
  pageSize: number
}> {
  const sp = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all')
    sp.set('projectId', params.projectId)
  if (params?.severity && params.severity !== 'all')
    sp.set('severity', params.severity)
  if (params?.incidentType && params.incidentType !== 'all')
    sp.set('incidentType', params.incidentType)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.dateFrom) sp.set('dateFrom', params.dateFrom)
  if (params?.dateTo) sp.set('dateTo', params.dateTo)
  if (params?.crewName && params.crewName !== 'all')
    sp.set('crewName', params.crewName)
  if (params?.page) sp.set('page', String(params.page))
  if (params?.pageSize) sp.set('pageSize', String(params.pageSize))
  const q = sp.toString()
  return apiFetch(`/incidents${q ? `?${q}` : ''}`)
}

export function fetchIncidentDetail(id: string): Promise<IncidentDetailResponse> {
  return apiFetch<IncidentDetailResponse>(`/incidents/${encodeURIComponent(id)}`)
}

export function createIncidentApi(payload: Record<string, unknown>): Promise<{
  incident: Incident
  deduplicated: boolean
  autoIsolationControl: SceneControl | null
}> {
  return apiFetch(
    '/incidents',
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
}

export function triageIncidentApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{
  incident: Incident
  autoIsolationControl: SceneControl | null
}> {
  return apiFetch(
    `/incidents/${encodeURIComponent(id)}/triage`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
}

export async function addSceneControlApi(
  incidentId: string,
  payload: Record<string, unknown>,
): Promise<SceneControl> {
  const res = await apiFetch<{ control: SceneControl }>(
    `/incidents/${encodeURIComponent(incidentId)}/controls`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
  return res.control
}

export async function updateSceneControlApi(
  controlId: string,
  payload: Record<string, unknown>,
): Promise<SceneControl> {
  const res = await apiFetch<{ control: SceneControl }>(
    `/controls/${encodeURIComponent(controlId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  )
  return res.control
}

export async function addIncidentPersonApi(
  incidentId: string,
  payload: Record<string, unknown>,
): Promise<IncidentPerson> {
  const res = await apiFetch<{ person: IncidentPerson }>(
    `/incidents/${encodeURIComponent(incidentId)}/people`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
  return res.person
}

export async function grantPeopleAclApi(
  incidentId: string,
  payload: Record<string, unknown>,
): Promise<PeopleAclEntry> {
  const res = await apiFetch<{ acl: PeopleAclEntry }>(
    `/incidents/${encodeURIComponent(incidentId)}/people-acl`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
  return res.acl
}

export async function uploadEvidenceApi(
  incidentId: string,
  form: FormData,
): Promise<{ evidence: Evidence; deduplicated: boolean }> {
  return apiFetch(`/incidents/${encodeURIComponent(incidentId)}/evidence`, {
    method: 'POST',
    body: form,
  })
}

export async function getEvidenceShortLinkApi(
  evidenceId: string,
): Promise<{ token: string; url: string }> {
  return apiFetch(`/evidence/${encodeURIComponent(evidenceId)}/short-link`, {
    method: 'POST',
  })
}

export function saveInvestigationApi(
  incidentId: string,
  payload: Record<string, unknown>,
) {
  return apiFetch(
    `/incidents/${encodeURIComponent(incidentId)}/investigation`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
}

export async function addCorrectiveActionApi(
  incidentId: string,
  payload: Record<string, unknown>,
): Promise<CorrectiveAction> {
  const res = await apiFetch<{ action: CorrectiveAction }>(
    `/incidents/${encodeURIComponent(incidentId)}/actions`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
  return res.action
}

export async function fetchAllActions(params?: {
  projectId?: string
  status?: string
  hierarchyType?: string
}): Promise<Array<CorrectiveAction>> {
  const sp = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all')
    sp.set('projectId', params.projectId)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.hierarchyType && params.hierarchyType !== 'all')
    sp.set('hierarchyType', params.hierarchyType)
  const q = sp.toString()
  const res = await apiFetch<{ actions: Array<CorrectiveAction> }>(
    `/actions${q ? `?${q}` : ''}`,
  )
  return res.actions ?? []
}

export function verifyActionApi(
  actionId: string,
  payload: { result: 'pass' | 'fail' | 'waived'; reason: string; evidenceRef?: string },
): Promise<{
  action: CorrectiveAction
  verification: Verification
  incident: Incident
}> {
  return apiFetch(
    `/actions/${encodeURIComponent(actionId)}/verify`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
}

export async function closeIncidentApi(
  incidentId: string,
  payload: { closeNote: string; expectedVersion?: number },
): Promise<Incident> {
  const res = await apiFetch<{ incident: Incident }>(
    `/incidents/${encodeURIComponent(incidentId)}/close`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
  return res.incident
}

export async function reopenIncidentApi(
  incidentId: string,
  payload: { reason: string },
): Promise<Incident> {
  const res = await apiFetch<{ incident: Incident }>(
    `/incidents/${encodeURIComponent(incidentId)}/reopen`,
    { method: 'POST', body: JSON.stringify(payload) },
    { idempotent: true },
  )
  return res.incident
}

export async function addIncidentAddendumApi(
  incidentId: string,
  payload: { reason: string; content: string },
): Promise<IncidentAddendum> {
  const res = await apiFetch<{ addendum: IncidentAddendum }>(
    `/incidents/${encodeURIComponent(incidentId)}/addenda`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
  return res.addendum
}

export async function createRegulatoryPacketApi(
  incidentId: string,
  payload: Record<string, unknown>,
): Promise<RegulatoryPacket> {
  const res = await apiFetch<{ packet: RegulatoryPacket }>(
    `/incidents/${encodeURIComponent(incidentId)}/regulatory-packets`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
  return res.packet
}

export async function fetchRegulatoryPackets(
  incidentId?: string,
): Promise<Array<RegulatoryPacket>> {
  const q = incidentId ? `?incidentId=${encodeURIComponent(incidentId)}` : ''
  const res = await apiFetch<{ packets: Array<RegulatoryPacket> }>(
    `/regulatory-packets${q}`,
  )
  return res.packets ?? []
}

export async function downloadAnonymizedCsv(params?: {
  projectId?: string
  severity?: string
  incidentType?: string
  status?: string
}): Promise<void> {
  const token = await getAppTokenSafe()
  const sp = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all')
    sp.set('projectId', params.projectId)
  if (params?.severity && params.severity !== 'all')
    sp.set('severity', params.severity)
  if (params?.incidentType && params.incidentType !== 'all')
    sp.set('incidentType', params.incidentType)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  const q = sp.toString()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(
    `${API_BASE}/export/incidents.csv${q ? `?${q}` : ''}`,
    { headers },
  )
  if (!res.ok) throw new Error('导出失败')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'safety-incidents-anonymized.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function previewCsvImportApi(payload: {
  csv: string
  projectId?: string
}) {
  return apiFetch<{
    committed: boolean
    validCount: number
    duplicateCount: number
    createdCount: number
    errorCount: number
    rows: Array<{
      row: number
      sourceKey: string
      title: string
      incidentType: string
      severity: string
      location: string
      crewName: string
      duplicate: boolean
    }>
    errors: Array<{ row: number; sourceKey: string; error: string }>
  }>('/import/preview', { method: 'POST', body: JSON.stringify(payload) })
}

export function commitCsvImportApi(payload: {
  csv: string
  projectId?: string
}) {
  return apiFetch<{
    committed: boolean
    validCount: number
    duplicateCount: number
    createdCount: number
    errorCount: number
  }>('/import/commit', { method: 'POST', body: JSON.stringify(payload) })
}

export function getOfflineQueue(): Array<OfflineQueuedEvent> {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Array<OfflineQueuedEvent>) : []
  } catch {
    return []
  }
}

export function enqueueOfflineEvent(ev: OfflineQueuedEvent): Array<OfflineQueuedEvent> {
  const list = [...getOfflineQueue(), ev]
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list))
  } catch {
    // ignore storage quota
  }
  return list
}

export function clearOfflineQueue(): void {
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY)
  } catch {
    // ignore
  }
}

export async function syncOfflineQueueApi(
  events: Array<OfflineQueuedEvent>,
): Promise<{
  accepted: number
  deduplicated: number
  rejected: number
}> {
  return apiFetch('/offline/sync', {
    method: 'POST',
    body: JSON.stringify({ events }),
  })
}
