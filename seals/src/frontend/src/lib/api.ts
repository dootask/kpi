import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AlertSettings,
  AuditLogRecord,
  DashboardKpi,
  DocType,
  DooTaskProjectLite,
  MeResponse,
  RequestMode,
  ReturnCondition,
  SealMedium,
  SealRecord,
  SealRequestRecord,
  SealType,
  StampMethod,
  UploadedFileRecord,
} from '@/lib/types'

const API_BASE = '/apps/seals/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message)
    this.status = status
    this.code = code
  }
}

async function requestJson<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    token?: string | null
    isFormData?: boolean
  },
): Promise<T> {
  const token =
    options?.token !== undefined ? options.token : await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  let fetchBody: BodyInit | undefined
  if (options?.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      fetchBody = options.body
    } else {
      headers['Content-Type'] = 'application/json'
      fetchBody = JSON.stringify(options.body)
    }
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: fetchBody,
  })
  if (resp.status === 401) {
    invalidateAppTokenCache()
  }
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new ApiError(
      data.message || data.error || `HTTP ${resp.status}`,
      resp.status,
      data.code || 'API_ERROR',
    )
  }
  return data as T
}

export async function fetchMe(opts?: {
  token?: string | null
}): Promise<MeResponse> {
  return requestJson<MeResponse>('/me', { token: opts?.token })
}

export async function fetchSeals(opts?: {
  token?: string | null
}): Promise<{ items: Array<SealRecord> }> {
  return requestJson('/seals', { token: opts?.token })
}

export interface SaveSealPayload {
  sealCode: string
  name: string
  sealType: SealType
  medium: SealMedium
  entityName: string
  keeperId: number
  keeperName: string
  keeperAvatar?: string
  allowOuting: boolean
  requireProof: boolean
  location: string
  remark: string
}

export async function createSealApi(
  payload: SaveSealPayload,
): Promise<{ seal: SealRecord }> {
  return requestJson('/seals', { method: 'POST', body: payload })
}

export async function updateSealApi(
  id: string,
  payload: SaveSealPayload,
): Promise<{ seal: SealRecord }> {
  return requestJson(`/seals/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export async function setSealStatusApi(
  id: string,
  status: 'in_stock' | 'disabled',
  reason = '',
): Promise<{ seal: SealRecord }> {
  return requestJson(`/seals/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: { status, reason },
  })
}

export async function fetchRequests(
  params?: {
    scope?: string
    status?: string
    mode?: string
    docType?: string
    keyword?: string
  },
  opts?: { token?: string | null },
): Promise<{ items: Array<SealRequestRecord>; kpi: DashboardKpi }> {
  const q = new URLSearchParams()
  if (params?.scope && params.scope !== 'all') q.set('scope', params.scope)
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.mode && params.mode !== 'all') q.set('mode', params.mode)
  if (params?.docType && params.docType !== 'all')
    q.set('docType', params.docType)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return requestJson(`/requests${qs ? `?${qs}` : ''}`, { token: opts?.token })
}

export async function fetchRequestDetail(
  id: string,
): Promise<{ request: SealRequestRecord; auditLogs: Array<AuditLogRecord> }> {
  return requestJson(`/requests/${encodeURIComponent(id)}`)
}

export interface CreateRequestPayload {
  mode: RequestMode
  sealIds: Array<string>
  docTitle: string
  docType: DocType
  counterparty: string
  amount: number
  copies: number
  stampMethod: StampMethod
  projectId?: number | null
  projectName?: string
  department: string
  reason: string
  expectedReturnAt?: string
  outingLocation?: string
  companionId?: number
  companionName?: string
  companionAvatar?: string
  draftFileIds: Array<string>
  approvalSteps: Array<{
    roleLabel: string
    approverId: number
    approverName: string
    approverAvatar?: string
  }>
}

export async function createRequestApi(
  payload: CreateRequestPayload,
): Promise<{ request: SealRequestRecord }> {
  return requestJson('/requests', { method: 'POST', body: payload })
}

export async function approveRequestApi(
  id: string,
  comment = '',
): Promise<{ request: SealRequestRecord }> {
  return requestJson(`/requests/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: { comment },
  })
}

export async function rejectRequestApi(
  id: string,
  reason: string,
): Promise<{ request: SealRequestRecord }> {
  return requestJson(`/requests/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: { reason },
  })
}

export async function executeRequestApi(
  id: string,
): Promise<{ request: SealRequestRecord }> {
  return requestJson(`/requests/${encodeURIComponent(id)}/execute`, {
    method: 'POST',
    body: {},
  })
}

export async function attachProofFilesApi(
  id: string,
  proofFileIds: Array<string>,
): Promise<{ request: SealRequestRecord }> {
  return requestJson(`/requests/${encodeURIComponent(id)}/proof`, {
    method: 'POST',
    body: { proofFileIds },
  })
}

export async function returnOutingApi(
  id: string,
  payload: {
    returnCondition: ReturnCondition
    returnNote: string
    proofFileIds?: Array<string>
  },
): Promise<{ request: SealRequestRecord }> {
  return requestJson(`/requests/${encodeURIComponent(id)}/return`, {
    method: 'POST',
    body: payload,
  })
}

export async function archiveRequestApi(
  id: string,
  proofFileIds?: Array<string>,
): Promise<{ request: SealRequestRecord }> {
  return requestJson(`/requests/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
    body: { proofFileIds: proofFileIds ?? [] },
  })
}

export async function fetchOutings(): Promise<{
  active: Array<SealRequestRecord>
  history: Array<SealRequestRecord>
  overdueCount: number
}> {
  return requestJson('/outings')
}

export async function fetchAuditLogs(params?: {
  requestId?: string
  action?: string
  keyword?: string
}): Promise<{ items: Array<AuditLogRecord> }> {
  const q = new URLSearchParams()
  if (params?.requestId) q.set('requestId', params.requestId)
  if (params?.action && params.action !== 'all') q.set('action', params.action)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return requestJson(`/audit-logs${qs ? `?${qs}` : ''}`)
}

export async function uploadAttachmentApi(
  file: File,
  kind: 'draft' | 'proof',
  requestId?: string,
): Promise<{ file: UploadedFileRecord }> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('kind', kind)
  if (requestId) fd.append('requestId', requestId)
  return requestJson('/uploads', { method: 'POST', body: fd, isFormData: true })
}

export async function createUploadShortLinkApi(
  fileId: string,
  inline = true,
): Promise<{
  token: string
  url: string
  filename: string
  mime: string
  inline: boolean
  expiresInSec: number
}> {
  return requestJson(`/uploads/${encodeURIComponent(fileId)}/link`, {
    method: 'POST',
    body: { inline },
  })
}

export async function createExportApi(payload: {
  filename: string
  contentBase64: string
  mime: string
}): Promise<{
  token: string
  url: string
  filename: string
  expiresInSec: number
}> {
  return requestJson('/exports', { method: 'POST', body: payload })
}

export async function fetchSettings(): Promise<{ settings: AlertSettings }> {
  return requestJson('/settings')
}

export async function updateSettingsApi(
  payload: Partial<AlertSettings>,
): Promise<{ settings: AlertSettings }> {
  return requestJson('/settings', { method: 'PUT', body: payload })
}

export async function scanOverdueApi(): Promise<{
  result: { scannedOutings: number; overdueOutings: number; alertsSent: number }
}> {
  return requestJson('/settings/scan-overdue', { method: 'POST', body: {} })
}

export async function testAlertApi(): Promise<{
  sent: boolean
  message: string
}> {
  return requestJson('/settings/test-alert', { method: 'POST', body: {} })
}

export async function sendRemindApi(
  requestId: string,
): Promise<{ sent: boolean; message: string }> {
  return requestJson(`/settings/remind/${encodeURIComponent(requestId)}`, {
    method: 'POST',
    body: {},
  })
}

export async function fetchDooTaskProjects(): Promise<{
  items: Array<DooTaskProjectLite>
}> {
  return requestJson('/projects')
}
