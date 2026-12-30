import { getAuthToken } from './dootask'
import type {
  AttendanceRecord,
  AvailabilityRecord,
  CoverageRuleRecord,
  CsvPreviewRow,
  DashboardResponse,
  EmployeeRecord,
  GeneratePreviewResponse,
  MeResponse,
  OutboxRecord,
  PublishCheckResult,
  QualificationRecord,
  ReportSummary,
  RoleBindingRecord,
  RosterDetailResponse,
  RosterEventRecord,
  RosterRecord,
  SavedViewRecord,
  ShiftAssignmentRecord,
  ShiftTemplateRecord,
  StoreRecord,
  SwapRequestRecord,
  UploadRecord,
} from './types'

const BASE = '/apps/shift/api'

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
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
  } = {},
): Promise<T> {
  const token = await getAuthToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }
  const res = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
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
      String(parsed.code || 'ERROR'),
      String(parsed.message || parsed.error || `HTTP ${res.status}`),
    )
  }
  return parsed as T
}

function qs(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v && v !== 'all') sp.set(k, v)
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const api = {
  me: () => req<MeResponse>('/me'),
  dashboard: (storeId?: string) =>
    req<DashboardResponse>(`/dashboard${qs({ storeId })}`),

  // Stores
  listStores: () => req<{ stores: StoreRecord[] }>('/stores'),
  createStore: (body: Record<string, unknown>, idempotencyKey?: string) =>
    req<StoreRecord>('/stores', { method: 'POST', body, idempotencyKey }),

  // Employees & CSV import
  listEmployees: (params?: {
    storeId?: string
    position?: string
    status?: string
  }) => req<{ employees: EmployeeRecord[] }>(`/employees${qs(params ?? {})}`),
  createEmployee: (body: Record<string, unknown>, idempotencyKey?: string) =>
    req<EmployeeRecord>('/employees', { method: 'POST', body, idempotencyKey }),
  resignEmployee: (id: string) =>
    req<EmployeeRecord>(`/employees/${encodeURIComponent(id)}/resign`, {
      method: 'POST',
    }),
  previewEmployeesCsv: (csv: string) =>
    req<{ rows: CsvPreviewRow[]; validCount: number; errorCount: number }>(
      '/employees/import-preview',
      { method: 'POST', body: { csv } },
    ),
  importEmployeesCsv: (csv: string) =>
    req<{
      importedCount: number
      skippedCount: number
      rows: CsvPreviewRow[]
    }>('/employees/import', { method: 'POST', body: { csv } }),

  // Qualifications & Availability
  listQualifications: (params?: {
    storeId?: string
    employeeId?: string
    position?: string
    status?: string
  }) =>
    req<{ qualifications: QualificationRecord[] }>(
      `/qualifications${qs(params ?? {})}`,
    ),
  createQualification: (body: Record<string, unknown>) =>
    req<QualificationRecord>('/qualifications', { method: 'POST', body }),

  listAvailability: (params?: { storeId?: string; employeeId?: string }) =>
    req<{ availability: AvailabilityRecord[] }>(
      `/availability${qs(params ?? {})}`,
    ),
  createAvailability: (body: Record<string, unknown>) =>
    req<AvailabilityRecord>('/availability', { method: 'POST', body }),

  // Templates & Coverage Rules
  listTemplates: (storeId?: string) =>
    req<{ templates: ShiftTemplateRecord[] }>(
      `/shift-templates${qs({ storeId })}`,
    ),
  createTemplate: (body: Record<string, unknown>) =>
    req<ShiftTemplateRecord>('/shift-templates', { method: 'POST', body }),

  getCoverage: (params?: { storeId?: string; rosterId?: string }) =>
    req<{
      rules: CoverageRuleRecord[]
      rosterId?: string
      publishCheck?: PublishCheckResult
    }>(`/coverage${qs(params ?? {})}`),
  createCoverageRule: (body: Record<string, unknown>) =>
    req<CoverageRuleRecord>('/coverage-rules', { method: 'POST', body }),

  // Rosters & Assignments
  listRosters: (params?: {
    storeId?: string
    weekStart?: string
    status?: string
  }) => req<{ rosters: RosterRecord[] }>(`/rosters${qs(params ?? {})}`),
  createRoster: (body: Record<string, unknown>, idempotencyKey?: string) =>
    req<RosterRecord>('/rosters', { method: 'POST', body, idempotencyKey }),
  getRosterDetail: (
    id: string,
    params?: { position?: string; date?: string; employeeId?: string },
  ) =>
    req<RosterDetailResponse>(
      `/rosters/${encodeURIComponent(id)}${qs(params ?? {})}`,
    ),
  generatePreview: (id: string) =>
    req<GeneratePreviewResponse>(
      `/rosters/${encodeURIComponent(id)}/generate-preview`,
      { method: 'POST' },
    ),
  addAssignment: (
    rosterId: string,
    body: Record<string, unknown>,
    idempotencyKey?: string,
  ) =>
    req<ShiftAssignmentRecord>(
      `/rosters/${encodeURIComponent(rosterId)}/assignments`,
      { method: 'POST', body, idempotencyKey },
    ),
  deleteAssignment: (rosterId: string, assignmentId: string) =>
    req<{ deleted: boolean }>(
      `/rosters/${encodeURIComponent(rosterId)}/assignments/${encodeURIComponent(assignmentId)}`,
      { method: 'DELETE' },
    ),
  submitRosterReview: (id: string) =>
    req<RosterRecord>(`/rosters/${encodeURIComponent(id)}/submit-review`, {
      method: 'POST',
    }),
  publishRoster: (
    id: string,
    body: { confirmGaps: boolean; confirmReason?: string },
    idempotencyKey?: string,
  ) =>
    req<{
      roster: RosterRecord
      publishCheck: PublishCheckResult
      notifiedCount: number
    }>(`/rosters/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body,
      idempotencyKey,
    }),
  activateRoster: (id: string) =>
    req<RosterRecord>(`/rosters/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    }),
  closeRoster: (id: string) =>
    req<RosterRecord>(`/rosters/${encodeURIComponent(id)}/close`, {
      method: 'POST',
    }),
  createRosterNewVersion: (id: string) =>
    req<RosterRecord>(`/rosters/${encodeURIComponent(id)}/new-version`, {
      method: 'POST',
    }),

  // Swap requests
  listSwaps: (params?: { storeId?: string; status?: string }) =>
    req<{ swapRequests: SwapRequestRecord[] }>(
      `/swap-requests${qs(params ?? {})}`,
    ),
  createSwap: (body: Record<string, unknown>, idempotencyKey?: string) =>
    req<SwapRequestRecord>('/swap-requests', {
      method: 'POST',
      body,
      idempotencyKey,
    }),
  acceptSwap: (id: string) =>
    req<SwapRequestRecord>(
      `/swap-requests/${encodeURIComponent(id)}/accept`,
      { method: 'POST' },
    ),
  approveSwap: (id: string) =>
    req<SwapRequestRecord>(
      `/swap-requests/${encodeURIComponent(id)}/approve`,
      { method: 'POST' },
    ),
  rejectSwap: (id: string, reason: string) =>
    req<SwapRequestRecord>(
      `/swap-requests/${encodeURIComponent(id)}/reject`,
      { method: 'POST', body: { reason } },
    ),

  // Attendance
  listAttendance: (params?: {
    storeId?: string
    date?: string
    status?: string
  }) =>
    req<{ attendance: AttendanceRecord[] }>(`/attendance${qs(params ?? {})}`),
  recordAttendance: (body: Record<string, unknown>, idempotencyKey?: string) =>
    req<AttendanceRecord>('/attendance', {
      method: 'POST',
      body,
      idempotencyKey,
    }),

  // Reports & Export
  getReports: (params?: { storeId?: string; rosterId?: string }) =>
    req<ReportSummary>(`/reports${qs(params ?? {})}`),
  getExportShortlink: (params?: { storeId?: string; rosterId?: string }) =>
    req<{ url: string }>(
      `/reports/export${qs({ ...params, mode: 'shortlink' })}`,
    ),

  // Outbox, Audit, Roles, Views
  listOutbox: (status?: string) =>
    req<{ outbox: OutboxRecord[] }>(`/outbox${qs({ status })}`),
  retryOutbox: (id: string) =>
    req<{ delivered: boolean; record: OutboxRecord }>(
      `/outbox/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    ),
  listAudit: (storeId?: string) =>
    req<{ events: RosterEventRecord[] }>(`/audit${qs({ storeId })}`),
  listRoles: () => req<{ bindings: RoleBindingRecord[] }>('/roles'),
  upsertRole: (body: { userid: number; role: string; storeId: string }) =>
    req<RoleBindingRecord>('/roles', { method: 'POST', body }),
  deleteRole: (id: string) =>
    req<{ deleted: boolean }>(`/roles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listViews: () => req<{ views: SavedViewRecord[] }>('/views'),
  createView: (body: {
    name: string
    entityType: string
    filterJson: string
  }) => req<SavedViewRecord>('/views', { method: 'POST', body }),
  deleteView: (id: string) =>
    req<{ deleted: boolean }>(`/views/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Upload evidence (20MB max, sha256 dedupe)
  uploadEvidence: async (
    file: File,
    meta: { storeId: string; entityType: string; entityId?: string },
  ): Promise<UploadRecord> => {
    const token = await getAuthToken()
    const fd = new FormData()
    fd.append('file', file)
    fd.append('storeId', meta.storeId)
    fd.append('entityType', meta.entityType)
    if (meta.entityId) fd.append('entityId', meta.entityId)
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${BASE}/uploads`, {
      method: 'POST',
      headers,
      body: fd,
    })
    const parsed = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new ApiError(
        res.status,
        String(parsed.code || 'UPLOAD_ERROR'),
        String(parsed.message || parsed.error || '上传失败'),
      )
    }
    return parsed as UploadRecord
  },
}
