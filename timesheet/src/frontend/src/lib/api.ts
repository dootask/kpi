import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  ApprovalItem,
  AuthUser,
  CalendarOverrideKind,
  DepartmentLite,
  DooTaskProjectLite,
  DooTaskTaskLite,
  ExportDataResponse,
  ProjectBudgetOverview,
  ProjectsReportResponse,
  ReminderConfig,
  RunningTimer,
  SuggestedTask,
  TimeEntry,
  TimesheetRecord,
  WeeklyTimesheetResponse,
  WorkCalendarOverride,
  WorkloadReportResponse,
} from '@/lib/types'

const BASE = '/apps/timesheet/api'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init?.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let body = init?.body
  if (init?.json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(init.json)
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    body,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    if (res.status === 401) {
      invalidateAppTokenCache()
    }
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `请求失败 (${res.status})`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
    )
  }
  return data as T
}

export interface MeResponse {
  user: AuthUser
  version: string
  weeklyCapacity: number
  isApprover: boolean
  managedDepartments: Array<DepartmentLite>
  pendingApprovalsCount: number
  botReady: boolean
}

export const api = {
  getMe: () => request<MeResponse>('/me'),
  listProjects: () =>
    request<{ items: Array<DooTaskProjectLite> }>('/projects'),
  listProjectTasks: (projectId: number) =>
    request<{ items: Array<DooTaskTaskLite> }>(`/projects/${projectId}/tasks`),

  // Timer
  getTimer: () => request<{ timer: RunningTimer | null }>('/timer'),
  startTimer: (payload: {
    projectId: number
    projectName: string
    taskId: number
    taskName: string
    note?: string
    billable?: boolean
  }) =>
    request<{ timer: RunningTimer }>('/timer/start', {
      method: 'POST',
      json: payload,
    }),
  stopTimer: (payload?: { note?: string; billable?: boolean }) =>
    request<{ timer: RunningTimer; addedHours: number; entry: TimeEntry }>(
      '/timer/stop',
      { method: 'POST', json: payload ?? {} },
    ),
  cancelTimer: () =>
    request<{ cancelled: boolean }>('/timer/cancel', { method: 'POST' }),

  // Weekly timesheet
  getTimesheet: (week?: string) =>
    request<WeeklyTimesheetResponse>(
      week ? `/timesheet?week=${encodeURIComponent(week)}` : '/timesheet',
    ),
  upsertEntry: (payload: {
    weekStart?: string
    projectId: number
    projectName: string
    taskId: number
    taskName: string
    workDate: string
    hours: number
    billable?: boolean
    note?: string
    keepZeroRow?: boolean
  }) =>
    request<{ entry: TimeEntry | null; timesheet: WeeklyTimesheetResponse }>(
      '/timesheet/entries',
      { method: 'PUT', json: payload },
    ),
  deleteRow: (payload: {
    weekStart: string
    projectId: number
    projectName: string
    taskId: number
    taskName: string
  }) =>
    request<{ deleted: number; timesheet: WeeklyTimesheetResponse }>(
      '/timesheet/rows',
      { method: 'DELETE', json: payload },
    ),
  copyPreviousWeek: (weekStart: string) =>
    request<{ copiedCount: number; timesheet: WeeklyTimesheetResponse }>(
      '/timesheet/copy-previous',
      { method: 'POST', json: { weekStart } },
    ),
  submitTimesheet: (weekStart: string) =>
    request<{ timesheet: WeeklyTimesheetResponse }>('/timesheet/submit', {
      method: 'POST',
      json: { weekStart },
    }),
  withdrawTimesheet: (weekStart: string) =>
    request<{ timesheet: WeeklyTimesheetResponse }>('/timesheet/withdraw', {
      method: 'POST',
      json: { weekStart },
    }),
  getSuggestedTasks: (week: string) =>
    request<{
      weekStart: string
      items: Array<SuggestedTask>
      standalone: boolean
      message?: string
    }>(`/timesheet/suggested-tasks?week=${encodeURIComponent(week)}`),
  importTasks: (payload: {
    weekStart: string
    items: Array<{
      projectId: number
      projectName: string
      taskId: number
      taskTitle: string
      billable?: boolean
      defaultDay?: string
      defaultHours?: number
    }>
  }) =>
    request<{
      importedCount: number
      skippedCount: number
      timesheet: WeeklyTimesheetResponse
    }>('/timesheet/import-tasks', { method: 'POST', json: payload }),

  // Budgets
  listBudgets: () =>
    request<{ items: Array<ProjectBudgetOverview>; canManage: boolean }>(
      '/budgets',
    ),
  saveBudget: (
    projectId: string | number,
    payload: {
      projectName: string
      budgetHours: number
      costRate?: number
      billableRate?: number
      alertThresholdPct?: number
      ownerUserId?: number | null
    },
  ) =>
    request<{ budget: ProjectBudgetOverview }>(
      `/budgets/${encodeURIComponent(String(projectId))}`,
      { method: 'PUT', json: payload },
    ),
  deleteBudget: (projectId: string | number) =>
    request<{ deleted: boolean }>(
      `/budgets/${encodeURIComponent(String(projectId))}`,
      { method: 'DELETE' },
    ),

  // Approvals
  listApprovals: (params?: {
    status?: string
    week?: string
    scope?: 'all' | 'mine'
  }) => {
    const qs = new URLSearchParams()
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.week) qs.set('week', params.week)
    if (params?.scope && params.scope !== 'all') qs.set('scope', params.scope)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<{
      items: Array<ApprovalItem>
      pendingCount: number
      canViewAll: boolean
    }>(`/approvals${suffix}`)
  },
  approveTimesheet: (id: string) =>
    request<{ timesheet: TimesheetRecord; pendingCount: number }>(
      `/approvals/${encodeURIComponent(id)}/approve`,
      { method: 'POST' },
    ),
  rejectTimesheet: (id: string, reason: string) =>
    request<{ timesheet: TimesheetRecord; pendingCount: number }>(
      `/approvals/${encodeURIComponent(id)}/reject`,
      { method: 'POST', json: { reason } },
    ),
  unlockTimesheet: (id: string) =>
    request<{ timesheet: TimesheetRecord; pendingCount: number }>(
      `/approvals/${encodeURIComponent(id)}/unlock`,
      { method: 'POST' },
    ),
  batchApprovals: (payload: {
    ids: Array<string>
    action: 'approve' | 'reject'
    reason?: string
  }) =>
    request<{
      succeeded: number
      failed: number
      pendingCount: number
    }>('/approvals/batch', { method: 'POST', json: payload }),

  // Reports
  getWorkloadReport: (week?: string) =>
    request<WorkloadReportResponse>(
      week
        ? `/reports/workload?week=${encodeURIComponent(week)}`
        : '/reports/workload',
    ),
  getProjectsReport: (params: {
    range: 'week' | 'month' | '30d' | 'custom'
    start?: string
    end?: string
  }) => {
    const qs = new URLSearchParams({ range: params.range })
    if (params.start) qs.set('start', params.start)
    if (params.end) qs.set('end', params.end)
    return request<ProjectsReportResponse>(`/reports/projects?${qs.toString()}`)
  },

  // Export data + Frontend SheetJS Base64 upload -> 60s one-time short link
  getExportData: (params: {
    type: 'workload' | 'projects' | 'timesheet'
    week?: string
    range?: string
    start?: string
    end?: string
  }) => {
    const qs = new URLSearchParams({ type: params.type })
    if (params.week) qs.set('week', params.week)
    if (params.range) qs.set('range', params.range)
    if (params.start) qs.set('start', params.start)
    if (params.end) qs.set('end', params.end)
    return request<ExportDataResponse>(`/reports/export-data?${qs.toString()}`)
  },
  createExportShortLink: (payload: {
    filename: string
    contentBase64: string
    mime?: string
  }) =>
    request<{
      url: string
      downloadUrl: string
      token: string
      filename: string
      format: 'xlsx' | 'csv'
      expiresIn: number
    }>('/exports', { method: 'POST', json: payload }),

  // Backward-compatible CSV download sign
  signDownload: (payload: {
    type: 'workload' | 'projects' | 'timesheet'
    format?: 'xlsx' | 'csv'
    week?: string
    range?: string
    start?: string
    end?: string
  }) =>
    request<{
      downloadUrl: string
      filename: string
      format?: 'xlsx' | 'csv'
      expiresIn: number
    }>('/downloads/sign', { method: 'POST', json: payload }),

  // Reminder settings
  getReminderSettings: () =>
    request<{ config: ReminderConfig; botReady: boolean }>('/settings/reminder'),
  saveReminderSettings: (payload: {
    enabled: boolean
    dayOfWeek: number
    time: string
    minHours: number
  }) =>
    request<{ config: ReminderConfig; botReady: boolean }>(
      '/settings/reminder',
      { method: 'PUT', json: payload },
    ),
  sendTestReminder: () =>
    request<{ sent: boolean; botReady: boolean }>('/settings/reminder/test', {
      method: 'POST',
    }),

  // Work calendar overrides (holidays & makeup workdays)
  listCalendar: (year?: number) =>
    request<{
      year: number
      items: Array<WorkCalendarOverride>
      canManage: boolean
    }>(year ? `/calendar?year=${year}` : '/calendar'),
  saveCalendarOverride: (payload: {
    date: string
    kind: CalendarOverrideKind
    name?: string
    hours?: number
  }) =>
    request<{ item: WorkCalendarOverride }>('/calendar', {
      method: 'PUT',
      json: payload,
    }),
  deleteCalendarOverride: (date: string) =>
    request<{ deleted: boolean }>(`/calendar/${encodeURIComponent(date)}`, {
      method: 'DELETE',
    }),
  importPreset2026Calendar: () =>
    request<{
      inserted: number
      total: number
      items: Array<WorkCalendarOverride>
    }>('/calendar/preset', { method: 'POST' }),
}
