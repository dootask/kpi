import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AccessGrant,
  AuditEvent,
  BundleRecord,
  CSVPreviewResult,
  CustodyRecord,
  DashboardStats,
  Department,
  DocumentDetail,
  DocumentItem,
  DuplicateHint,
  ExpiringGroup,
  FileRecord,
  Fond,
  LoanRecord,
  OCRQueueItem,
  PageText,
  PublicShareView,
  RetentionHold,
  Revision,
  RoleBinding,
  SavedView,
  SearchHit,
  ShareGrant,
  StorageStatus,
  Tag,
  Template,
  UserProfile,
} from '@/lib/types'

export const API_BASE = '/apps/paperless/api'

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
  options?: {
    method?: string
    body?: unknown
    rawBody?: BodyInit
    headers?: Record<string, string>
    skipAuth?: boolean
    idempotencyKey?: string
  },
): Promise<T> {
  const headers = options?.skipAuth
    ? new Headers(options.headers)
    : await authHeaders(options?.headers)

  if (options?.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey)
  }

  let body: BodyInit | undefined = options?.rawBody
  if (options?.body !== undefined && body === undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body,
  })

  if (res.status === 401 && !options?.skipAuth) {
    invalidateAppTokenCache()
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
      String(parsed.error ?? 'request_failed'),
      String(parsed.message ?? `HTTP ${res.status}`),
      parsed.data,
    )
  }
  return parsed as T
}

export async function downloadBlob(path: string, fallbackName: string): Promise<void> {
  const headers = await authHeaders()
  const res = await fetch(`${API_BASE}${path}`, { headers })
  if (!res.ok) {
    const text = await res.text()
    let msg = `Download failed (${res.status})`
    try {
      const j = JSON.parse(text) as { message?: string }
      if (j.message) msg = j.message
    } catch {
      // ignore
    }
    throw new ApiError(res.status, 'download_failed', msg)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export async function fetchFilePreviewBlobUrl(fileId: string): Promise<string> {
  const headers = await authHeaders()
  const res = await fetch(`${API_BASE}/files/${fileId}/preview`, { headers })
  if (!res.ok) {
    throw new ApiError(res.status, 'preview_failed', `Preview failed (${res.status})`)
  }
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}

function buildQS(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== 'all') {
      sp.set(k, String(v))
    }
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const api = {
  getMe: () =>
    request<{
      user: UserProfile
      fonds: Fond[]
      templates: Template[]
      storage: StorageStatus
      version: string
    }>('/me'),

  getDashboard: () => request<DashboardStats>('/dashboard'),

  getDepartments: () =>
    request<{ departments: Department[] }>('/departments'),

  listDocuments: (params: Record<string, string | number | undefined>) =>
    request<{ documents: DocumentItem[]; total: number; page: number }>(
      `/documents${buildQS(params)}`,
    ),

  searchDocs: (params: Record<string, string | number | undefined>) =>
    request<{ query: string; hits: SearchHit[]; total: number }>(
      `/search${buildQS(params)}`,
    ),

  getDocument: (id: string) => request<DocumentDetail>(`/documents/${id}`),

  createDocument: (body: Record<string, unknown>, idempotencyKey?: string) =>
    request<{ document: DocumentItem }>('/documents', {
      method: 'POST',
      body,
      idempotencyKey,
    }),

  updateDocument: (id: string, body: Record<string, unknown>) =>
    request<{ document: DocumentItem }>(`/documents/${id}`, {
      method: 'PATCH',
      body,
    }),

  createRevision: (docId: string, body: Record<string, unknown>) =>
    request<{ revision: Revision }>(`/documents/${docId}/revisions`, {
      method: 'POST',
      body,
    }),

  transferOwner: (
    docId: string,
    body: { owner_id: number; owner_name: string; reason: string },
  ) =>
    request<{ document: DocumentItem }>(`/documents/${docId}/transfer-owner`, {
      method: 'POST',
      body,
    }),

  linkRenewalTask: (docId: string, taskId: number) =>
    request<{ ok: boolean }>(`/documents/${docId}/renewal-task`, {
      method: 'POST',
      body: { task_id: taskId },
    }),

  listPages: (revId: string) =>
    request<{ pages: PageText[]; total_pages: number; indexed_pages: number }>(
      `/revisions/${revId}/pages`,
    ),

  savePageText: (
    revId: string,
    pageNo: number,
    body: { source: string; text_content: string; confidence?: number },
  ) =>
    request<{
      page: PageText
      total_pages: number
      indexed_pages: number
      ocr_status: string
    }>(`/revisions/${revId}/pages/${pageNo}`, {
      method: 'PUT',
      body,
    }),

  reindexRevision: (revId: string) =>
    request<{ total_pages: number; indexed_pages: number; ocr_status: string }>(
      `/revisions/${revId}/reindex`,
      { method: 'POST' },
    ),

  getOCRQueue: () =>
    request<{
      items: OCRQueueItem[]
      ocr_coverage_pct: number
      indexed_pages: number
      total_pages: number
    }>('/ocr/queue'),

  uploadInboxFile: (file: File, fondId?: string, documentId?: string) => {
    const fd = new FormData()
    fd.append('file', file)
    if (fondId) fd.append('fond_id', fondId)
    if (documentId) fd.append('document_id', documentId)
    return request<{
      document: DocumentItem
      files: FileRecord[]
      duplicate: DuplicateHint
    }>('/inbox/upload', {
      method: 'POST',
      rawBody: fd,
    })
  },

  mergeArchiveCopy: (body: {
    document_id: string
    page_order: number[]
    label?: string
  }) =>
    request<{ file: FileRecord }>('/inbox/merge', {
      method: 'POST',
      body,
    }),

  checkDuplicate: (body: { sha256?: string; cert_no?: string }) =>
    request<DuplicateHint>('/inbox/check-duplicate', {
      method: 'POST',
      body,
    }),

  getExpiring: (fondId?: string) =>
    request<ExpiringGroup>(`/expiring${buildQS({ fond_id: fondId })}`),

  getCustody: (q?: string) =>
    request<{ custody: CustodyRecord[]; loans: LoanRecord[] }>(
      `/custody${buildQS({ q })}`,
    ),

  checkoutPhysical: (body: Record<string, unknown>) =>
    request<{ loan: LoanRecord }>('/custody/checkout', {
      method: 'POST',
      body,
    }),

  renewLoan: (loanId: string, extraDays: number, reason: string) =>
    request<{ loan: LoanRecord }>(`/loans/${loanId}/renew`, {
      method: 'POST',
      body: { extra_days: extraDays, reason },
    }),

  returnLoan: (
    loanId: string,
    stage: 'pending_inspect' | 'returned',
    inspectNotes: string,
  ) =>
    request<{ loan: LoanRecord }>(`/loans/${loanId}/return`, {
      method: 'POST',
      body: { stage, inspect_notes: inspectNotes },
    }),

  reportLoanLoss: (loanId: string, disposition: string) =>
    request<{ loan: LoanRecord }>(`/loans/${loanId}/loss`, {
      method: 'POST',
      body: { disposition },
    }),

  listAccessGrants: () =>
    request<{ grants: AccessGrant[] }>('/access-grants'),

  createAccessGrant: (body: Record<string, unknown>) =>
    request<{ grant: AccessGrant }>('/access-grants', {
      method: 'POST',
      body,
    }),

  revokeAccessGrant: (id: string, reason?: string) =>
    request<{ ok: boolean }>(`/access-grants/${id}/revoke`, {
      method: 'POST',
      body: { reason: reason ?? '' },
    }),

  createShare: (body: Record<string, unknown>) =>
    request<{ share: ShareGrant }>('/shares', {
      method: 'POST',
      body,
    }),

  revokeShare: (id: string) =>
    request<{ ok: boolean }>(`/shares/${id}/revoke`, { method: 'POST' }),

  getPublicShare: (token: string, embed?: boolean) =>
    request<PublicShareView>(
      `/public/shares/${encodeURIComponent(token)}${embed ? '?embed=1' : ''}`,
      { skipAuth: true },
    ),

  verifyPublicShare: (token: string, passcode: string, embed?: boolean) =>
    request<PublicShareView>(
      `/public/shares/${encodeURIComponent(token)}/verify`,
      {
        method: 'POST',
        body: { passcode, embed: Boolean(embed) },
        skipAuth: true,
      },
    ),

  listHolds: () => request<{ holds: RetentionHold[] }>('/holds'),

  createHold: (docId: string, reason: string, holdUntil: string) =>
    request<{ hold: RetentionHold }>(`/documents/${docId}/holds`, {
      method: 'POST',
      body: { reason, hold_until: holdUntil },
    }),

  releaseHold: (holdId: string, reason: string) =>
    request<{ ok: boolean }>(`/holds/${holdId}/release`, {
      method: 'POST',
      body: { reason },
    }),

  destroyDocument: (
    docId: string,
    body: { approver_id: number; approver_name: string; reason: string },
  ) =>
    request<{ ok: boolean }>(`/documents/${docId}/destroy`, {
      method: 'POST',
      body,
    }),

  previewBundle: (body: Record<string, unknown>) =>
    request<{ bundle: BundleRecord }>('/bundles/preview', {
      method: 'POST',
      body,
    }),

  listBundles: () => request<{ bundles: BundleRecord[] }>('/bundles'),

  createBundle: (body: Record<string, unknown>) =>
    request<{ bundle: BundleRecord }>('/bundles', {
      method: 'POST',
      body,
    }),

  listFonds: () => request<{ fonds: Fond[] }>('/fonds'),
  createFond: (body: Record<string, unknown>) =>
    request<{ fond: Fond }>('/fonds', { method: 'POST', body }),

  listTemplates: () => request<{ templates: Template[] }>('/templates'),
  createTemplate: (body: Record<string, unknown>) =>
    request<{ template: Template }>('/templates', { method: 'POST', body }),

  listTags: () => request<{ tags: Tag[] }>('/tags'),

  listRoleBindings: () =>
    request<{ role_bindings: RoleBinding[] }>('/role-bindings'),
  upsertRoleBinding: (body: Record<string, unknown>) =>
    request<{ role_binding: RoleBinding }>('/role-bindings', {
      method: 'POST',
      body,
    }),
  deleteRoleBinding: (id: string) =>
    request<{ ok: boolean }>(`/role-bindings/${id}`, { method: 'DELETE' }),

  listSavedViews: () => request<{ views: SavedView[] }>('/saved-views'),
  createSavedView: (name: string, filters: Record<string, string>) =>
    request<{ view: SavedView }>('/saved-views', {
      method: 'POST',
      body: { name, filters },
    }),
  deleteSavedView: (id: string) =>
    request<{ ok: boolean }>(`/saved-views/${id}`, { method: 'DELETE' }),

  listAudit: (limit = 60) =>
    request<{ events: AuditEvent[] }>(`/audit?limit=${limit}`),

  previewCSV: (csvText: string) =>
    request<CSVPreviewResult>('/imports/csv/preview', {
      method: 'POST',
      rawBody: csvText,
      headers: { 'Content-Type': 'text/csv; charset=utf-8' },
    }),

  commitCSV: (filename: string, csvText: string) =>
    request<CSVPreviewResult>(
      `/imports/csv/commit?filename=${encodeURIComponent(filename)}`,
      {
        method: 'POST',
        rawBody: csvText,
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
      },
    ),

  runStorageCleanup: () =>
    request<{ orphans_deleted: number; storage: StorageStatus }>(
      '/storage/cleanup',
      { method: 'POST' },
    ),
}
