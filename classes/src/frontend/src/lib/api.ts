import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  ConsumptionPreviewRow,
  HourAdjustmentItem,
  HourPackageItem,
  LeaveRequestItem,
  MakeupLinkItem,
  MeResponse,
  ResourceBlockItem,
  ResourcesResponse,
  SchedulePreviewResponse,
  SessionDetail,
  SessionItem,
  StudentHourLedger,
  StudentItem,
  TeachingClassItem,
  TeachingMetrics,
} from '@/lib/types'

const API_BASE = '/apps/classes/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function makeIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    retried?: boolean
  } = {},
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options.retried) {
    invalidateAppTokenCache()
    return request<T>(path, { ...options, retried: true })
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
      String(parsed.message ?? parsed.error ?? `HTTP ${res.status}`),
    )
  }
  return parsed as T
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  getMetrics: (campusId?: string) =>
    request<TeachingMetrics>(
      `/classes-metrics${campusId ? `?campus_id=${encodeURIComponent(campusId)}` : ''}`,
    ),
  getResources: () => request<ResourcesResponse>('/resources'),
  listClasses: (params?: { campus_id?: string; q?: string }) => {
    const sp = new URLSearchParams()
    if (params?.campus_id) sp.set('campus_id', params.campus_id)
    if (params?.q) sp.set('q', params.q)
    const qs = sp.toString()
    return request<{ items: Array<TeachingClassItem> }>(
      `/classes${qs ? `?${qs}` : ''}`,
    )
  },
  createClass: (body: Record<string, unknown>) =>
    request<TeachingClassItem>('/classes', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('cls'),
    }),
  listStudents: (q?: string) =>
    request<{ items: Array<StudentItem> }>(
      `/students${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  createStudent: (body: Record<string, unknown>) =>
    request<StudentItem>('/students', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('stu'),
    }),
  enrollStudent: (classId: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(
      `/classes/${encodeURIComponent(classId)}/enrollments`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('enr') },
    ),
  transferEnrollment: (enrollmentId: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(
      `/enrollments/${encodeURIComponent(enrollmentId)}/transfer`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('trf') },
    ),
  listResourceBlocks: () =>
    request<{ items: Array<ResourceBlockItem> }>('/resource-blocks'),
  createResourceBlock: (body: Record<string, unknown>) =>
    request<ResourceBlockItem>('/resource-blocks', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('blk'),
    }),
  previewSchedule: (body: Record<string, unknown>) =>
    request<SchedulePreviewResponse>('/schedules/preview', {
      method: 'POST',
      body,
    }),
  commitSchedule: (body: Record<string, unknown>) =>
    request<{ created_count: number; sessions: Array<SessionItem> }>(
      '/schedules',
      { method: 'POST', body, idempotencyKey: makeIdemKey('sch') },
    ),
  listSessions: (params?: { campus_id?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.campus_id) sp.set('campus_id', params.campus_id)
    if (params?.status) sp.set('status', params.status)
    const qs = sp.toString()
    return request<{ items: Array<SessionItem> }>(
      `/sessions${qs ? `?${qs}` : ''}`,
    )
  },
  getSession: (id: string) =>
    request<SessionDetail>(`/sessions/${encodeURIComponent(id)}`),
  publishSession: (id: string, expectedVersion: number) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(id)}/publish`,
      {
        method: 'POST',
        body: { expected_version: expectedVersion },
        idempotencyKey: makeIdemKey('pub'),
      },
    ),
  startSession: (id: string) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(id)}/start`,
      { method: 'POST', body: {}, idempotencyKey: makeIdemKey('start') },
    ),
  rescheduleSession: (id: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(id)}/reschedule`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('resch') },
    ),
  substituteTeacher: (id: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(id)}/substitute`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('sub') },
    ),
  cancelSession: (id: string, reason: string, expectedVersion: number) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(id)}/cancel`,
      {
        method: 'POST',
        body: { reason, expected_version: expectedVersion },
        idempotencyKey: makeIdemKey('can'),
      },
    ),
  previewConsumption: (
    sessionId: string,
    records?: Array<{ student_id: string; result: string; actual_minutes: number }>,
  ) =>
    request<{
      session_id: string
      standard_minutes: number
      items: Array<ConsumptionPreviewRow>
    }>(`/sessions/${encodeURIComponent(sessionId)}/attendance-preview`, {
      method: 'POST',
      body: records ? { records } : {},
    }),
  saveAttendance: (
    sessionId: string,
    records: Array<{
      student_id: string
      result: string
      actual_minutes: number
      note?: string
    }>,
  ) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(sessionId)}/attendance`,
      { method: 'PUT', body: { records }, idempotencyKey: makeIdemKey('att') },
    ),
  confirmAttendance: (sessionId: string) =>
    request<Record<string, unknown>>(
      `/sessions/${encodeURIComponent(sessionId)}/attendance/confirm`,
      { method: 'POST', body: {}, idempotencyKey: makeIdemKey('cfm') },
    ),
  acknowledgeAttendance: (attendanceId: string) =>
    request<Record<string, unknown>>(
      `/attendance/${encodeURIComponent(attendanceId)}/acknowledge`,
      { method: 'POST', body: {}, idempotencyKey: makeIdemKey('ack') },
    ),
  correctAttendance: (attendanceId: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(
      `/attendance/${encodeURIComponent(attendanceId)}/correct`,
      { method: 'POST', body, idempotencyKey: makeIdemKey('cor') },
    ),
  retrySettlement: (attendanceId: string) =>
    request<Record<string, unknown>>(
      `/attendance/${encodeURIComponent(attendanceId)}/settle`,
      { method: 'POST', body: {}, idempotencyKey: makeIdemKey('stl') },
    ),
  listLeaveRequests: () =>
    request<{ items: Array<LeaveRequestItem> }>('/leave-requests'),
  requestLeave: (body: Record<string, unknown>) =>
    request<LeaveRequestItem>('/leave-requests', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('lv'),
    }),
  reviewLeave: (
    leaveId: string,
    decision: 'approved' | 'rejected',
    chargePolicy: 'no_charge' | 'charge_standard',
    note: string,
    expectedVersion: number,
  ) =>
    request<Record<string, unknown>>(
      `/leave-requests/${encodeURIComponent(leaveId)}/review`,
      {
        method: 'POST',
        body: {
          decision,
          charge_policy: chargePolicy,
          note,
          expected_version: expectedVersion,
        },
        idempotencyKey: makeIdemKey('lvr'),
      },
    ),
  listMakeupLinks: () =>
    request<{ items: Array<MakeupLinkItem> }>('/makeup-sessions'),
  arrangeMakeup: (body: Record<string, unknown>) =>
    request<MakeupLinkItem>('/makeup-sessions', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('mkp'),
    }),
  listHourPackages: (studentId?: string) =>
    request<{ items: Array<HourPackageItem> }>(
      `/hour-packages${studentId ? `?student_id=${encodeURIComponent(studentId)}` : ''}`,
    ),
  createHourPackage: (body: Record<string, unknown>) =>
    request<HourPackageItem>('/hour-packages', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('pkg'),
    }),
  listHourAdjustments: () =>
    request<{ items: Array<HourAdjustmentItem> }>('/hour-adjustments'),
  requestHourAdjustment: (body: Record<string, unknown>) =>
    request<HourAdjustmentItem>('/hour-adjustments', {
      method: 'POST',
      body,
      idempotencyKey: makeIdemKey('adj'),
    }),
  reviewHourAdjustment: (
    id: string,
    decision: 'approved' | 'rejected',
    note: string,
    expectedVersion: number,
  ) =>
    request<Record<string, unknown>>(
      `/hour-adjustments/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: { decision, note, expected_version: expectedVersion },
        idempotencyKey: makeIdemKey('adjr'),
      },
    ),
  getStudentHourLedger: (studentId: string) =>
    request<StudentHourLedger>(
      `/students/${encodeURIComponent(studentId)}/hour-ledger`,
    ),
  createExport: (kind: 'roster' | 'ledger') =>
    request<{ id: string; filename: string; csv: string }>('/exports', {
      method: 'POST',
      body: { kind },
    }),
  previewImport: (kind: 'students' | 'hour_packages', csv: string) =>
    request<{
      id: string
      total_rows: number
      valid_rows: number
      error_rows: number
      skipped_rows: number
      rows: Array<{ row_no: number; source_key: string; status: string; error: string }>
    }>('/imports/preview', { method: 'POST', body: { kind, csv } }),
  commitImport: (id: string) =>
    request<{ id: string; status: string; committed_rows: number }>(
      `/imports/${encodeURIComponent(id)}/commit`,
      { method: 'POST', body: {} },
    ),
}
