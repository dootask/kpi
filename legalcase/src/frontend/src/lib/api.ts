import { getAuthToken } from './dootask'
import type {
  CaseDetailResponse,
  CaseItem,
  CaseMemberItem,
  ConflictCheckItem,
  DashboardData,
  DeadlineItem,
  DocumentItem,
  EvidenceItem,
  ExternalGrantItem,
  ExternalPortalData,
  ExternalSubmissionItem,
  HolidayItem,
  MeResponse,
  OutboxItem,
  RoleBindingItem,
  SavedViewItem,
} from './types'

const BASE = '/apps/legalcase/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function req<T>(
  path: string,
  opts: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    skipAuth?: boolean
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (!opts.skipAuth) {
    const token = await getAuthToken()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  if (opts.idempotencyKey) {
    headers['Idempotency-Key'] = opts.idempotencyKey
  }
  let bodyStr: string | undefined
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    bodyStr = JSON.stringify(opts.body)
  }
  const resp = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: bodyStr,
  })
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.code || 'API_ERROR'),
      String(parsed.message || parsed.error || `HTTP ${resp.status}`),
    )
  }
  return parsed as T
}

export const api = {
  getMe: () => req<MeResponse>('/me'),
  getDashboard: () => req<DashboardData>('/dashboard'),
  listCases: (params: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== 'all') {
        sp.set(k, String(v))
      }
    }
    const qs = sp.toString()
    return req<{ items: CaseItem[]; total: number; page: number; pageSize: number }>(
      `/cases${qs ? `?${qs}` : ''}`,
    )
  },
  getCaseDetail: (id: string) =>
    req<CaseDetailResponse>(`/cases/${encodeURIComponent(id)}`),
  createCase: (payload: Record<string, unknown>, idempotencyKey?: string) =>
    req<{ case: CaseItem; conflictCheck: ConflictCheckItem }>('/cases', {
      method: 'POST',
      body: payload,
      idempotencyKey,
    }),
  runOrResolveConflict: (caseId: string, payload: Record<string, unknown>) =>
    req<{ case: CaseItem; conflictCheck: ConflictCheckItem; hit?: boolean }>(
      `/cases/${encodeURIComponent(caseId)}/conflict-check`,
      { method: 'POST', body: payload },
    ),
  openCase: (caseId: string, payload: Record<string, unknown>) =>
    req<CaseItem>(`/cases/${encodeURIComponent(caseId)}/open`, {
      method: 'POST',
      body: payload,
    }),
  stayCase: (caseId: string, payload: { resume?: boolean; reason?: string }) =>
    req<CaseItem>(`/cases/${encodeURIComponent(caseId)}/stay`, {
      method: 'POST',
      body: payload,
    }),
  markPendingClose: (caseId: string, reason: string) =>
    req<CaseItem>(`/cases/${encodeURIComponent(caseId)}/pending-close`, {
      method: 'POST',
      body: { reason },
    }),
  reopenCase: (caseId: string, reason: string) =>
    req<CaseItem>(`/cases/${encodeURIComponent(caseId)}/reopen`, {
      method: 'POST',
      body: { reason },
    }),
  closeCase: (caseId: string, payload: Record<string, unknown>) =>
    req<{ case: CaseItem }>(`/cases/${encodeURIComponent(caseId)}/close`, {
      method: 'POST',
      body: payload,
    }),
  appendPreservationEvent: (
    caseId: string,
    payload: { summary: string; detail: string },
  ) =>
    req(`/cases/${encodeURIComponent(caseId)}/preservation-events`, {
      method: 'POST',
      body: payload,
    }),
  upsertMember: (caseId: string, payload: Record<string, unknown>) =>
    req<CaseMemberItem>(`/cases/${encodeURIComponent(caseId)}/members`, {
      method: 'POST',
      body: payload,
    }),
  listDeadlines: (params: { status?: string; caseId?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.caseId) sp.set('caseId', params.caseId)
    const qs = sp.toString()
    return req<{ items: DeadlineItem[]; total: number }>(
      `/deadlines${qs ? `?${qs}` : ''}`,
    )
  },
  previewDeadline: (payload: {
    baseDate: string
    statutoryDays: number
    graceDays: number
    calendarCode: string
  }) =>
    req<{
      baseDate: string
      calendarCode: string
      rawDate: string
      dueDate: string
      effectiveDueDate: string
      shiftedForHolidayOrWeekend: boolean
    }>('/deadlines/preview', { method: 'POST', body: payload }),
  createDeadline: (caseId: string, payload: Record<string, unknown>) =>
    req<DeadlineItem>(`/cases/${encodeURIComponent(caseId)}/deadlines`, {
      method: 'POST',
      body: payload,
    }),
  updateDeadline: (
    deadlineId: string,
    payload: {
      action: 'modify' | 'acknowledge' | 'pause' | 'resume' | 'complete' | 'waive'
      dueDate?: string
      graceDays?: number
      changeReason?: string
      expectedVersion?: number
    },
  ) =>
    req<DeadlineItem>(`/deadlines/${encodeURIComponent(deadlineId)}/action`, {
      method: 'POST',
      body: payload,
    }),
  createEvidence: (caseId: string, payload: Record<string, unknown>) =>
    req<EvidenceItem>(`/cases/${encodeURIComponent(caseId)}/evidence`, {
      method: 'POST',
      body: payload,
    }),
  createDocument: (caseId: string, payload: Record<string, unknown>) =>
    req<DocumentItem>(`/cases/${encodeURIComponent(caseId)}/documents`, {
      method: 'POST',
      body: payload,
    }),
  reviewDocument: (
    docId: string,
    payload: {
      action: 'submit_review' | 'approve' | 'reject' | 'issue'
      revisionNo?: number
      comment?: string
    },
  ) =>
    req<DocumentItem>(`/documents/${encodeURIComponent(docId)}/review`, {
      method: 'POST',
      body: payload,
    }),
  createExternalGrant: (caseId: string, payload: Record<string, unknown>) =>
    req<ExternalGrantItem>(
      `/cases/${encodeURIComponent(caseId)}/external-grants`,
      { method: 'POST', body: payload },
    ),
  revokeExternalGrant: (caseId: string, grantId: string) =>
    req<ExternalGrantItem>(
      `/cases/${encodeURIComponent(caseId)}/external-grants/${encodeURIComponent(grantId)}/revoke`,
      { method: 'POST' },
    ),
  uploadAttachment: async (
    caseId: string,
    file: File,
    entityType = 'evidence',
  ): Promise<{
    fileKey: string
    sha256Hash: string
    originalName: string
    mimeType: string
    sizeBytes: number
  }> => {
    const token = await getAuthToken()
    const form = new FormData()
    form.append('file', file)
    form.append('entityType', entityType)
    const resp = await fetch(
      `${BASE}/cases/${encodeURIComponent(caseId)}/attachments`,
      {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      },
    )
    const data = await resp.json()
    if (!resp.ok) {
      throw new ApiError(
        resp.status,
        String(data.code || 'UPLOAD_FAILED'),
        String(data.message || data.error || '上传失败'),
      )
    }
    return data
  },
  downloadAttachment: async (fileKey: string, fileName: string) => {
    const token = await getAuthToken()
    const resp = await fetch(`${BASE}/attachments/${encodeURIComponent(fileKey)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}))
      throw new ApiError(
        resp.status,
        String(err.code || 'DOWNLOAD_FAILED'),
        String(err.message || err.error || '下载失败'),
      )
    }
    const blob = await resp.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName || 'attachment'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
  exportCasesCsv: async (
    params: Record<string, string | undefined>,
    includePrivileged: boolean,
  ) => {
    const token = await getAuthToken()
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') sp.set(k, v)
    }
    if (includePrivileged) sp.set('includePrivileged', 'true')
    const resp = await fetch(`${BASE}/cases/export?${sp.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}))
      throw new ApiError(
        resp.status,
        String(err.code || 'EXPORT_FAILED'),
        String(err.message || err.error || '导出失败'),
      )
    }
    const text = await resp.text()
    const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `legalcase_export_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
  previewCsvImport: (csvText: string) =>
    req<{
      validCount: number
      errorCount: number
      validRows: Array<Record<string, string>>
      errors: Array<{ line: number; caseNo: string; title: string; errors: string[] }>
    }>('/cases/import/preview', { method: 'POST', body: { csvText } }),
  commitCsvImport: (csvText: string) =>
    req<{ importedCount: number }>('/cases/import/commit', {
      method: 'POST',
      body: { csvText },
    }),
  listViews: () => req<{ items: SavedViewItem[] }>('/views'),
  createView: (payload: {
    name: string
    filters: Record<string, string>
    isShared?: boolean
  }) => req<SavedViewItem>('/views', { method: 'POST', body: payload }),
  deleteView: (id: string) =>
    req(`/views/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listOutbox: () => req<{ items: OutboxItem[] }>('/outbox'),
  retryOutbox: (id: string) =>
    req<OutboxItem>(`/outbox/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),
  listHolidays: (calendarCode = '') =>
    req<{ items: HolidayItem[] }>(
      `/holidays${calendarCode ? `?calendarCode=${encodeURIComponent(calendarCode)}` : ''}`,
    ),
  listRoleBindings: () => req<{ items: RoleBindingItem[] }>('/role-bindings'),
  upsertRoleBinding: (payload: Record<string, unknown>) =>
    req<RoleBindingItem>('/role-bindings', { method: 'POST', body: payload }),
  getExternalPortal: (token: string) =>
    req<ExternalPortalData>(`/external/${encodeURIComponent(token)}`, {
      skipAuth: true,
    }),
  submitExternalItem: (token: string, payload: Record<string, unknown>) =>
    req<ExternalSubmissionItem>(
      `/external/${encodeURIComponent(token)}/submissions`,
      { method: 'POST', body: payload, skipAuth: true },
    ),
}
