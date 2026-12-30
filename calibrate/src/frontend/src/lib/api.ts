import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditLog,
  AuthUser,
  CalibrationJob,
  Certificate,
  CsvImportPreview,
  DashboardData,
  ImpactAssessment,
  Instrument,
  InstrumentDetail,
  LabelPrintPayload,
  LabelScanInfo,
  OutboxEvent,
  OverdueReport,
  Reminder,
  UsageLog,
} from '@/lib/types'

const API_BASE = '/apps/calibrate/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function newIdempotencyKey(prefix = 'cal'): string {
  const rand = Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now()}-${rand}`
}

async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    formData?: FormData
  } = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }
  let bodyInit: BodyInit | undefined
  if (options.formData) {
    bodyInit = options.formData
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    bodyInit = JSON.stringify(options.body)
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: bodyInit,
  })

  if (res.status === 401 && retry401) {
    invalidateAppTokenCache()
    return request<T>(path, options, false)
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code ?? 'API_ERROR'),
      String(parsed.message ?? parsed.error ?? `HTTP ${res.status}`),
    )
  }
  return parsed as T
}

export const api = {
  getMe: () => request<{ user: AuthUser; version: string }>('/me'),
  getDashboard: (asOfDate?: string) =>
    request<DashboardData>(
      `/dashboard${asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : ''}`,
    ),
  scanReminders: (asOfDate?: string) =>
    request<{ reminders: Reminder[]; count: number }>('/plans/scan-reminders', {
      method: 'POST',
      body: asOfDate ? { asOfDate } : {},
    }),
  listInstruments: (filters: {
    code?: string
    type?: string
    location?: string
    department?: string
    status?: string
    dueBefore?: string
    dueAfter?: string
    page?: number
    pageSize?: number
  }) => {
    const sp = new URLSearchParams()
    if (filters.code) sp.set('code', filters.code)
    if (filters.type && filters.type !== 'all') sp.set('type', filters.type)
    if (filters.location) sp.set('location', filters.location)
    if (filters.department && filters.department !== 'all')
      sp.set('department', filters.department)
    if (filters.status && filters.status !== 'all')
      sp.set('status', filters.status)
    if (filters.dueBefore) sp.set('dueBefore', filters.dueBefore)
    if (filters.dueAfter) sp.set('dueAfter', filters.dueAfter)
    if (filters.page) sp.set('page', String(filters.page))
    if (filters.pageSize) sp.set('pageSize', String(filters.pageSize))
    const qs = sp.toString()
    return request<{ items: Instrument[]; total: number }>(
      `/instruments${qs ? `?${qs}` : ''}`,
    )
  },
  getInstrument: (id: string) =>
    request<InstrumentDetail>(`/instruments/${encodeURIComponent(id)}`),
  createInstrument: (payload: Record<string, unknown>) =>
    request<{ instrument: Instrument }>('/instruments', {
      method: 'POST',
      body: payload,
      idempotencyKey: newIdempotencyKey('inst'),
    }),
  updateInstrument: (id: string, payload: Record<string, unknown>) =>
    request<{ instrument: Instrument }>(
      `/instruments/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: payload,
      },
    ),
  retireInstrument: (
    id: string,
    payload: { action: 'retire' | 'restore'; reason: string; version?: number },
  ) =>
    request<{ instrument: Instrument }>(
      `/instruments/${encodeURIComponent(id)}/retire`,
      {
        method: 'POST',
        body: payload,
      },
    ),
  usageCheck: (
    id: string,
    payload: {
      workOrderNo: string
      productCode: string
      lotNo: string
      location?: string
      notes?: string
    },
  ) =>
    request<{ allowed: boolean; usageLog: UsageLog }>(
      `/instruments/${encodeURIComponent(id)}/usage-check`,
      {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey('use'),
      },
    ),
  grantTempRelease: (
    id: string,
    payload: { tempReleaseUntil: string; scopeLimit: string; reason: string },
  ) =>
    request<{ instrument: Instrument }>(
      `/instruments/${encodeURIComponent(id)}/temp-release`,
      {
        method: 'POST',
        body: payload,
      },
    ),
  previewCsvImport: (csvText: string) =>
    request<CsvImportPreview>('/instruments/import-preview', {
      method: 'POST',
      body: { csvText },
    }),
  commitCsvImport: (csvText: string) =>
    request<{ importedCount: number; importedCodes: string[] }>(
      '/instruments/import-commit',
      {
        method: 'POST',
        body: { csvText },
        idempotencyKey: newIdempotencyKey('imp'),
      },
    ),
  listJobs: (params?: { status?: string; mode?: string; instrumentId?: string }) => {
    const sp = new URLSearchParams()
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.mode && params.mode !== 'all') sp.set('mode', params.mode)
    if (params?.instrumentId) sp.set('instrumentId', params.instrumentId)
    const qs = sp.toString()
    return request<{ jobs: CalibrationJob[] }>(
      `/calibration-jobs${qs ? `?${qs}` : ''}`,
    )
  },
  getJob: (jobId: string) =>
    request<{ job: CalibrationJob }>(
      `/calibration-jobs/${encodeURIComponent(jobId)}`,
    ),
  createJob: (
    instrumentId: string,
    payload: {
      mode: 'internal' | 'external'
      labName: string
      labContact: string
      expectedReturnDate: string
      costCents: number
      costNote: string
    },
  ) =>
    request<{ job: CalibrationJob }>(
      `/instruments/${encodeURIComponent(instrumentId)}/calibration-jobs`,
      {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey('job'),
      },
    ),
  sendJob: (jobId: string, payload: Record<string, unknown>) =>
    request<{ job: CalibrationJob }>(
      `/calibration-jobs/${encodeURIComponent(jobId)}/send`,
      {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey('send'),
      },
    ),
  submitJobResults: (jobId: string, payload: Record<string, unknown>) =>
    request<{ job: CalibrationJob; impactAssessment?: ImpactAssessment }>(
      `/calibration-jobs/${encodeURIComponent(jobId)}/results`,
      {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey('res'),
      },
    ),
  reviewJob: (
    jobId: string,
    payload: {
      decision: 'approve_pass' | 'approve_fail'
      comment: string
      version: number
    },
  ) =>
    request<{ job: CalibrationJob; impactAssessment?: ImpactAssessment }>(
      `/calibration-jobs/${encodeURIComponent(jobId)}/review`,
      {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey('rev'),
      },
    ),
  uploadCertificateFile: (jobId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<{ certificate: Certificate }>(
      `/calibration-jobs/${encodeURIComponent(jobId)}/certificate-file`,
      { method: 'POST', formData: fd },
    )
  },
  certificateDownloadUrl: (certId: string) =>
    `${API_BASE}/certificates/${encodeURIComponent(certId)}/download`,
  listAssessments: (status?: string) =>
    request<{ assessments: ImpactAssessment[] }>(
      `/impact-assessments${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  appendConclusion: (
    assessmentId: string,
    payload: { conclusion: string; recheckResult: string },
  ) =>
    request<{ assessment: ImpactAssessment }>(
      `/impact-assessments/${encodeURIComponent(assessmentId)}/conclusions`,
      { method: 'POST', body: payload },
    ),
  approveAssessment: (assessmentId: string, comment: string) =>
    request<{ assessment: ImpactAssessment }>(
      `/impact-assessments/${encodeURIComponent(assessmentId)}/approve`,
      { method: 'POST', body: { comment } },
    ),
  getOverdueReport: (params?: { year?: string; department?: string; type?: string }) => {
    const sp = new URLSearchParams()
    if (params?.year) sp.set('year', params.year)
    if (params?.department && params.department !== 'all')
      sp.set('department', params.department)
    if (params?.type && params.type !== 'all') sp.set('type', params.type)
    const qs = sp.toString()
    return request<OverdueReport>(`/reports/overdue${qs ? `?${qs}` : ''}`)
  },
  getLabelPrint: (instrumentId: string) =>
    request<LabelPrintPayload>(
      `/labels/${encodeURIComponent(instrumentId)}/print`,
    ),
  getLabelPrintHtmlUrl: (instrumentId: string) =>
    `${API_BASE}/labels/${encodeURIComponent(instrumentId)}/print?format=html`,
  getLabelScan: (code: string) =>
    request<LabelScanInfo>(`/labels/scan/${encodeURIComponent(code)}`),
  listOutbox: () => request<{ events: OutboxEvent[] }>('/outbox'),
  retryOutbox: (id: string) =>
    request<{ event: OutboxEvent }>(
      `/outbox/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    ),
  listAudit: () => request<{ logs: AuditLog[] }>('/audit'),
}
