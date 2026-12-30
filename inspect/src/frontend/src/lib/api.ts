import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AbnormalTicket,
  AlertSettings,
  ChecklistTemplate,
  DashboardSummary,
  DooTaskProjectLite,
  InspectionPoint,
  InspectionRecord,
  MeResponse,
  PublicScanPayload,
  TemplateItem,
} from '@/lib/types'

const API_BASE = '/apps/inspect/api'

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    tokenOverride?: string | null
    skipAuth?: boolean
    retried?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (!options?.skipAuth) {
    const token =
      options?.tokenOverride !== undefined
        ? options.tokenOverride
        : await getAppTokenSafe()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options?.skipAuth && !options?.retried) {
    invalidateAppTokenCache()
    const fresh = await getAppTokenSafe()
    if (fresh) {
      return apiFetch<T>(path, {
        ...options,
        tokenOverride: fresh,
        retried: true,
      })
    }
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
    throw new ApiError(
      res.status,
      String(parsed.code ?? 'HTTP_ERROR'),
      String(parsed.message ?? parsed.error ?? `Request failed (${res.status})`),
    )
  }

  return parsed as T
}

export function fetchMe(tokenOverride?: string | null): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', { tokenOverride })
}

export function fetchPoints(
  params?: {
    area?: string
    status?: string
    frequency?: string
    keyword?: string
  },
  tokenOverride?: string | null,
): Promise<{
  items: Array<InspectionPoint>
  areas: Array<string>
  summary: DashboardSummary
}> {
  const sp = new URLSearchParams()
  if (params?.area && params.area !== 'all') sp.set('area', params.area)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.frequency && params.frequency !== 'all')
    sp.set('frequency', params.frequency)
  if (params?.keyword?.trim()) sp.set('keyword', params.keyword.trim())
  const q = sp.toString()
  return apiFetch(`/points${q ? `?${q}` : ''}`, { tokenOverride })
}

export function fetchPointDetail(id: string): Promise<{
  point: InspectionPoint
  template: ChecklistTemplate | null
  records: Array<InspectionRecord>
  tickets: Array<AbnormalTicket>
}> {
  return apiFetch(`/points/${encodeURIComponent(id)}`)
}

export function createPointApi(payload: {
  code: string
  name: string
  area: string
  category: string
  location: string
  ownerId: number
  ownerName: string
  ownerAvatar?: string
  templateId: string
  frequency: string
  publicScanEnabled: boolean
  verifyCode?: string
  generateVerifyCode?: boolean
  cooldownMinutes: number
  alertDialogId?: number
  active?: boolean
}): Promise<{ point: InspectionPoint }> {
  return apiFetch('/points', { method: 'POST', body: payload })
}

export function updatePointApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ point: InspectionPoint }> {
  return apiFetch(`/points/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deletePointApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/points/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function regeneratePointCodeApi(
  id: string,
  options: { regenerateToken?: boolean; regenerateVerifyCode?: boolean },
): Promise<{ point: InspectionPoint }> {
  return apiFetch(`/points/${encodeURIComponent(id)}/regenerate-code`, {
    method: 'POST',
    body: options,
  })
}

export function fetchTemplates(
  tokenOverride?: string | null,
): Promise<{ items: Array<ChecklistTemplate> }> {
  return apiFetch('/templates', { tokenOverride })
}

export function createTemplateApi(payload: {
  name: string
  category: string
  description: string
  items: Array<TemplateItem>
  requirePhotoOnAbnormal: boolean
  forceCamera: boolean
}): Promise<{ template: ChecklistTemplate }> {
  return apiFetch('/templates', { method: 'POST', body: payload })
}

export function updateTemplateApi(
  id: string,
  payload: {
    name: string
    category: string
    description: string
    items: Array<TemplateItem>
    requirePhotoOnAbnormal: boolean
    forceCamera: boolean
  },
): Promise<{ template: ChecklistTemplate }> {
  return apiFetch(`/templates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteTemplateApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/templates/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function fetchRecords(params?: {
  pointId?: string
  result?: string
  keyword?: string
}): Promise<{ items: Array<InspectionRecord> }> {
  const sp = new URLSearchParams()
  if (params?.pointId) sp.set('pointId', params.pointId)
  if (params?.result && params.result !== 'all') sp.set('result', params.result)
  if (params?.keyword?.trim()) sp.set('keyword', params.keyword.trim())
  const q = sp.toString()
  return apiFetch(`/records${q ? `?${q}` : ''}`)
}

export function fetchTickets(params?: {
  status?: string
  pointId?: string
  keyword?: string
}): Promise<{ items: Array<AbnormalTicket> }> {
  const sp = new URLSearchParams()
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.pointId) sp.set('pointId', params.pointId)
  if (params?.keyword?.trim()) sp.set('keyword', params.keyword.trim())
  const q = sp.toString()
  return apiFetch(`/tickets${q ? `?${q}` : ''}`)
}

export function fetchTicketDetail(
  id: string,
): Promise<{ ticket: AbnormalTicket }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}`)
}

export function updateTicketApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ ticket: AbnormalTicket }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function createTicketTaskApi(
  id: string,
  projectId: number,
): Promise<{ task: { id: number; name: string; projectId: number }; ticket: AbnormalTicket }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}/create-task`, {
    method: 'POST',
    body: { projectId },
  })
}

export function fetchDooTaskProjects(): Promise<{
  items: Array<DooTaskProjectLite>
}> {
  return apiFetch('/dootask/projects')
}

export function signFileLinksApi(
  fileIds: Array<string>,
  inline = true,
): Promise<{ url: string; filename: string; links: Record<string, string> }> {
  return apiFetch('/files/sign', {
    method: 'POST',
    body: { fileIds, inline },
  })
}

export async function uploadAuthPhotoApi(
  file: File,
  purpose: 'inspection' | 'rectify',
  pointId = '',
): Promise<{
  fileId: string
  filename: string
  mimeType: string
  size: number
  previewUrl: string
}> {
  const token = await getAppTokenSafe()
  const fd = new FormData()
  fd.append('file', file, file.name)
  const sp = new URLSearchParams({ purpose })
  if (pointId) sp.set('pointId', pointId)
  const res = await fetch(`${API_BASE}/uploads?${sp.toString()}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: fd,
  })
  const data = (await res.json()) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code ?? 'UPLOAD_FAILED'),
      String(data.message ?? data.error ?? '上传照片失败'),
    )
  }
  return data as {
    fileId: string
    filename: string
    mimeType: string
    size: number
    previewUrl: string
  }
}

export function createExportLinkApi(
  filename: string,
  contentBase64: string,
): Promise<{ url: string; token: string; filename: string }> {
  return apiFetch('/exports', {
    method: 'POST',
    body: {
      filename,
      contentBase64,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  })
}

export function updateAlertSettingsApi(
  patch: Partial<AlertSettings>,
): Promise<{ alertSettings: AlertSettings }> {
  return apiFetch('/settings', { method: 'PATCH', body: patch })
}

export function triggerOverdueScanApi(): Promise<{
  result: { scannedPoints: number; overduePoints: number; alertsSent: number }
}> {
  return apiFetch('/settings/scan-overdue', { method: 'POST', body: {} })
}

export function sendTestAlertApi(): Promise<{ sent: boolean; message: string }> {
  return apiFetch('/settings/test-alert', { method: 'POST', body: {} })
}

// ---- Public QR Scan APIs (works with or without DooTask Bearer token) ----

export async function fetchPublicScanPoint(
  code: string,
): Promise<PublicScanPayload> {
  const token = await getAppTokenSafe()
  return apiFetch(`/public/scan/${encodeURIComponent(code)}`, {
    tokenOverride: token,
    skipAuth: !token,
  })
}

export async function uploadPublicScanPhoto(
  code: string,
  file: File,
  verifyCode = '',
): Promise<{
  fileId: string
  filename: string
  mimeType: string
  size: number
  previewUrl: string
}> {
  const token = await getAppTokenSafe()
  const fd = new FormData()
  if (verifyCode.trim()) {
    fd.append('verifyCode', verifyCode.trim())
  }
  fd.append('file', file, file.name)
  const res = await fetch(
    `${API_BASE}/public/scan/${encodeURIComponent(code)}/upload`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: fd,
    },
  )
  const data = (await res.json()) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code ?? 'UPLOAD_FAILED'),
      String(data.message ?? data.error ?? '上传照片失败'),
    )
  }
  return data as {
    fileId: string
    filename: string
    mimeType: string
    size: number
    previewUrl: string
  }
}

export async function submitPublicScanApi(
  code: string,
  payload: {
    verifyCode?: string
    inspectorName?: string
    answers: Array<{
      itemId: string
      value: string
      status?: 'normal' | 'abnormal'
      note?: string
    }>
    photos: Array<string>
    remark: string
  },
): Promise<{
  recordId: string
  result: 'normal' | 'abnormal'
  abnormalCount: number
  checkedAt: string
  ticketCreated: boolean
  ticketNo?: string
}> {
  const token = await getAppTokenSafe()
  return apiFetch(`/public/scan/${encodeURIComponent(code)}/submit`, {
    method: 'POST',
    body: payload,
    tokenOverride: token,
    skipAuth: !token,
  })
}

export function buildPublicScanUrl(scanToken: string): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/apps/inspect/scan/${encodeURIComponent(scanToken)}`
}

export function buildPrintLabelsUrl(pointIds: Array<string>): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  const sp = new URLSearchParams()
  if (pointIds.length > 0) {
    sp.set('ids', pointIds.join(','))
  }
  return `${origin}/apps/inspect/print?${sp.toString()}`
}
