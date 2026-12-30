import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  Acknowledgement,
  AISummary,
  Comment,
  Condition,
  CSVPreviewResult,
  DashboardData,
  DocumentFile,
  ListResult,
  MeInfo,
  MetricsSummary,
  Recipient,
  ReviewRoute,
  ShareLink,
  SubmittalDetail,
} from '@/lib/types'

const API_BASE = '/apps/submittal/api'

export class ApiClientError extends Error {
  status: number
  code: string
  details?: Record<string, unknown>

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

async function authHeaders(extra?: Record<string, string>): Promise<Headers> {
  const headers = new Headers(extra)
  const token = await getAppTokenSafe()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return headers
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  retry401 = true,
): Promise<T> {
  const headers = await authHeaders(
    init.body && !(init.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : undefined,
  )
  if (init.headers) {
    const incoming = new Headers(init.headers)
    incoming.forEach((v, k) => headers.set(k, v))
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  })

  if (resp.status === 401 && retry401) {
    invalidateAppTokenCache()
    return request<T>(path, init, false)
  }

  if (!resp.ok) {
    let code = 'request_failed'
    let message = `HTTP ${resp.status}`
    let details: Record<string, unknown> | undefined
    try {
      const errBody = await resp.json()
      if (errBody?.error) {
        code = errBody.error.code || code
        message = errBody.error.message || message
        details = errBody.error.details
      }
    } catch {
      // ignore non-json
    }
    throw new ApiClientError(resp.status, code, message, details)
  }

  return (await resp.json()) as T
}

export async function fetchMe(): Promise<MeInfo> {
  return request<MeInfo>('/me')
}

export async function fetchDashboard(): Promise<DashboardData> {
  return request<DashboardData>('/dashboard')
}

export async function fetchMetrics(): Promise<MetricsSummary> {
  return request<MetricsSummary>('/metrics')
}

export interface SubmittalFilters {
  project?: string
  type?: string
  discipline?: string
  status?: string
  revision?: string
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

function buildFilterQuery(f: SubmittalFilters): string {
  const sp = new URLSearchParams()
  if (f.project && f.project !== 'all') sp.set('project', f.project)
  if (f.type && f.type !== 'all') sp.set('type', f.type)
  if (f.discipline && f.discipline !== 'all') sp.set('discipline', f.discipline)
  if (f.status && f.status !== 'all') sp.set('status', f.status)
  if (f.revision && f.revision !== 'all') sp.set('revision', f.revision)
  if (f.dateFrom) sp.set('date_from', f.dateFrom)
  if (f.dateTo) sp.set('date_to', f.dateTo)
  if (f.page) sp.set('page', String(f.page))
  if (f.pageSize) sp.set('page_size', String(f.pageSize))
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

export async function fetchSubmittals(
  filters: SubmittalFilters,
): Promise<ListResult> {
  return request<ListResult>(`/submittals${buildFilterQuery(filters)}`)
}

export async function fetchSubmittalDetail(
  id: number,
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/submittals/${id}`)
}

export async function createSubmittal(
  payload: Record<string, unknown>,
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>('/submittals', {
    method: 'POST',
    headers: { 'Idempotency-Key': `create-${Date.now()}-${Math.random()}` },
    body: JSON.stringify(payload),
  })
}

export async function deleteSubmittal(id: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/submittals/${id}`, {
    method: 'DELETE',
  })
}

export async function createRevision(
  id: number,
  payload: {
    summary: string
    deviationNotes?: string
    drawingRef?: string
    drawingStatus?: string
    applicableZones?: string
    version?: number
  },
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/submittals/${id}/revisions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function uploadSubmittalFile(
  submittalId: number,
  file: File,
  options: { revisionId?: number; fileCategory: string; pageCount?: number },
): Promise<DocumentFile> {
  const form = new FormData()
  form.append('file', file)
  form.append('fileCategory', options.fileCategory)
  if (options.revisionId) form.append('revisionId', String(options.revisionId))
  if (options.pageCount) form.append('pageCount', String(options.pageCount))
  return request<DocumentFile>(`/submittals/${submittalId}/files`, {
    method: 'POST',
    body: form,
  })
}

export async function runPrecheck(
  id: number,
  payload: {
    passed: boolean
    notes: string
    requireTestReport?: boolean
    missingItems?: string[]
    version?: number
  },
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/submittals/${id}/precheck`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function submitForReview(
  id: number,
  payload: {
    dueDate?: string
    notes?: string
    version?: number
    route?: {
      name: string
      mode: 'serial' | 'parallel' | 'hybrid'
      parallelThreshold?: number
      steps: Array<{
        stepOrder: number
        stepMode: 'serial' | 'parallel'
        roleName: string
        reviewerId?: number
        reviewerName: string
      }>
    }
  },
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/submittals/${id}/submit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function configureReviewRoute(
  id: number,
  payload: {
    name: string
    mode: 'serial' | 'parallel' | 'hybrid'
    parallelThreshold?: number
    steps: Array<{
      stepOrder: number
      stepMode: 'serial' | 'parallel'
      roleName: string
      reviewerId?: number
      reviewerName: string
    }>
    version?: number
  },
): Promise<ReviewRoute> {
  return request<ReviewRoute>(`/submittals/${id}/reviews`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function addReviewComment(
  stepId: number,
  payload: {
    documentFileId?: number
    pageNumber: number
    category: string
    content: string
  },
): Promise<Comment> {
  return request<Comment>(`/reviews/${stepId}/comment`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function submitReviewDecision(
  stepId: number,
  payload: {
    decision: 'approved' | 'approved_with_conditions' | 'revise_required'
    notes: string
    conditions?: Array<{
      title: string
      description?: string
      ownerId?: number
      ownerName?: string
      dueDate?: string
    }>
    version?: number
  },
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/reviews/${stepId}/decision`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function closeCondition(
  conditionId: number,
  payload: {
    evidenceFileId?: number
    fieldRecordRef?: string
    closureNotes?: string
  },
): Promise<Condition> {
  return request<Condition>(`/conditions/${conditionId}/close`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function distributeSubmittal(
  id: number,
  payload: {
    watermarkText?: string
    recipients?: Recipient[]
    expiresAt?: string
    version?: number
  },
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/submittals/${id}/distribute`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function acknowledgeDistribution(payload: {
  distributionSetId: number
  recipientName?: string
  recipientOrg?: string
  notes?: string
}): Promise<Acknowledgement> {
  return request<Acknowledgement>('/acknowledgements', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function controlWorkdayClock(
  id: number,
  payload: { action: 'pause' | 'resume'; reason?: string; version?: number },
): Promise<SubmittalDetail> {
  return request<SubmittalDetail>(`/submittals/${id}/clock`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function createShareLink(
  id: number,
  payload: { revisionId?: number; recipientLabel?: string; expiresHours?: number },
): Promise<ShareLink> {
  return request<ShareLink>(`/submittals/${id}/share`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchPublicShare(
  token: string,
): Promise<Record<string, unknown>> {
  const resp = await fetch(
    `${API_BASE}/public/share/${encodeURIComponent(token)}`,
  )
  if (!resp.ok) {
    let code = 'share_error'
    let msg = `HTTP ${resp.status}`
    try {
      const body = await resp.json()
      code = body?.error?.code || code
      msg = body?.error?.message || msg
    } catch {
      // ignore
    }
    throw new ApiClientError(resp.status, code, msg)
  }
  return (await resp.json()) as Record<string, unknown>
}

export async function fetchAISummary(id: number): Promise<AISummary> {
  return request<AISummary>(`/submittals/${id}/ai-summary`)
}

export async function downloadPackagePDF(
  id: number,
  revisionId?: number,
): Promise<{ blob: Blob; filename: string; sha256: string }> {
  const qs = revisionId ? `?revisionId=${revisionId}` : ''
  const headers = await authHeaders()
  const resp = await fetch(`${API_BASE}/submittals/${id}/package${qs}`, {
    headers,
  })
  if (!resp.ok) {
    let code = 'download_failed'
    let msg = `HTTP ${resp.status}`
    let details: Record<string, unknown> | undefined
    try {
      const body = await resp.json()
      code = body?.error?.code || code
      msg = body?.error?.message || msg
      details = body?.error?.details
    } catch {
      // ignore
    }
    throw new ApiClientError(resp.status, code, msg, details)
  }
  const blob = await resp.blob()
  const disp = resp.headers.get('Content-Disposition') || ''
  const match = disp.match(/filename="([^"]+)"/)
  const filename = match?.[1] || `submittal_${id}_package.pdf`
  const sha256 = resp.headers.get('X-Package-SHA256') || ''
  return { blob, filename, sha256 }
}

export async function downloadDocumentFile(
  fileId: number,
  fallbackName: string,
): Promise<{ blob: Blob; filename: string }> {
  const headers = await authHeaders()
  const resp = await fetch(`${API_BASE}/files/${fileId}/download`, { headers })
  if (!resp.ok) {
    let code = 'download_failed'
    let msg = `HTTP ${resp.status}`
    let details: Record<string, unknown> | undefined
    try {
      const body = await resp.json()
      code = body?.error?.code || code
      msg = body?.error?.message || msg
      details = body?.error?.details
    } catch {
      // ignore
    }
    throw new ApiClientError(resp.status, code, msg, details)
  }
  const blob = await resp.blob()
  return { blob, filename: fallbackName }
}

export async function exportSubmittalsCSV(
  filters: SubmittalFilters,
): Promise<Blob> {
  const headers = await authHeaders()
  const resp = await fetch(
    `${API_BASE}/submittals/export.csv${buildFilterQuery(filters)}`,
    { headers },
  )
  if (!resp.ok) {
    throw new ApiClientError(resp.status, 'export_failed', `HTTP ${resp.status}`)
  }
  return await resp.blob()
}

export async function previewCSVImport(csv: string): Promise<CSVPreviewResult> {
  return request<CSVPreviewResult>('/submittals/import/preview', {
    method: 'POST',
    body: JSON.stringify({ csv }),
  })
}

export async function commitCSVImport(csv: string): Promise<{
  totalRows: number
  created: number
  skipped: number
  failed: number
  createdNos: string[]
}> {
  return request('/submittals/import/commit', {
    method: 'POST',
    body: JSON.stringify({ csv }),
  })
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
