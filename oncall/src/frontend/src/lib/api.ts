import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuthUser,
  AutoGeneratePreviewItem,
  CurrentOncallEntry,
  DutyAssignment,
  HandoverItem,
  HandoverRecord,
  HandoverStatus,
  ReminderConfig,
  ReminderMode,
  RotationType,
  ScheduleGroup,
  SwapRequestRecord,
  SwapRequestType,
  SwapRole,
} from '@/lib/types'

const BASE = '/apps/oncall/api'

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
  pendingSwapCount: number
  botReady: boolean
}

export const api = {
  getMe: () => request<MeResponse>('/me'),

  getCurrentOncall: (schedule?: string) =>
    request<{ timestamp: string; items: Array<CurrentOncallEntry> }>(
      schedule
        ? `/current-oncall?schedule=${encodeURIComponent(schedule)}`
        : '/current-oncall',
    ),

  // Schedules
  listSchedules: (includeInactive = false) =>
    request<{ items: Array<ScheduleGroup> }>(
      includeInactive ? '/schedules?includeInactive=1' : '/schedules',
    ),
  createSchedule: (payload: {
    slug?: string
    name: string
    description?: string
    color?: string
    rotationType: RotationType
    hasBackup: boolean
    skipWeekends: boolean
    shifts: Array<{ name: string; startTime: string; endTime: string }>
    members: Array<{ userid: number; userName: string; userAvatar?: string }>
  }) =>
    request<{ schedule: ScheduleGroup }>('/schedules', {
      method: 'POST',
      json: payload,
    }),
  updateSchedule: (
    id: string,
    payload: {
      slug?: string
      name: string
      description?: string
      color?: string
      rotationType: RotationType
      hasBackup: boolean
      skipWeekends: boolean
      active?: boolean
      shifts: Array<{
        id?: string
        name: string
        startTime: string
        endTime: string
      }>
      members: Array<{ userid: number; userName: string; userAvatar?: string }>
    },
  ) =>
    request<{ schedule: ScheduleGroup }>(
      `/schedules/${encodeURIComponent(id)}`,
      { method: 'PUT', json: payload },
    ),
  deleteSchedule: (id: string) =>
    request<{ deleted: boolean }>(`/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  autoGenerateSchedule: (
    id: string,
    payload: {
      startDate: string
      endDate: string
      startMemberIndex: number
      mode: 'fill_empty' | 'overwrite'
      preview: boolean
    },
  ) =>
    request<{
      items: Array<AutoGeneratePreviewItem>
      created: number
      overwritten: number
      skipped: number
    }>(`/schedules/${encodeURIComponent(id)}/auto-generate`, {
      method: 'POST',
      json: payload,
    }),

  // Assignments
  listAssignments: (params: {
    start: string
    end: string
    scheduleId?: string
  }) => {
    const qs = new URLSearchParams({ start: params.start, end: params.end })
    if (params.scheduleId) qs.set('scheduleId', params.scheduleId)
    return request<{
      start: string
      end: string
      items: Array<DutyAssignment>
    }>(`/assignments?${qs.toString()}`)
  },
  upsertAssignment: (payload: {
    scheduleId: string
    shiftId: string
    dutyDate: string
    primaryUserId: number
    primaryName: string
    primaryAvatar?: string
    backupUserId?: number | null
    backupName?: string
    backupAvatar?: string
    note?: string
  }) =>
    request<{ assignment: DutyAssignment }>('/assignments', {
      method: 'PUT',
      json: payload,
    }),
  deleteAssignment: (id: string) =>
    request<{ deleted: boolean }>(`/assignments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Swaps
  listSwaps: (status = 'all') =>
    request<{ items: Array<SwapRequestRecord>; pendingForMe: number }>(
      `/swaps?status=${encodeURIComponent(status)}`,
    ),
  createSwap: (payload: {
    type: SwapRequestType
    sourceAssignmentId: string
    targetAssignmentId?: string | null
    targetUserId: number
    targetName: string
    targetAvatar?: string
    role: SwapRole
    reason?: string
  }) =>
    request<{ swap: SwapRequestRecord }>('/swaps', {
      method: 'POST',
      json: payload,
    }),
  approveSwap: (id: string) =>
    request<{ swap: SwapRequestRecord; pendingForMe: number }>(
      `/swaps/${encodeURIComponent(id)}/approve`,
      { method: 'POST' },
    ),
  rejectSwap: (id: string, reason?: string) =>
    request<{ swap: SwapRequestRecord; pendingForMe: number }>(
      `/swaps/${encodeURIComponent(id)}/reject`,
      { method: 'POST', json: { reason: reason ?? '' } },
    ),
  cancelSwap: (id: string) =>
    request<{ swap: SwapRequestRecord; pendingForMe: number }>(
      `/swaps/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' },
    ),

  // Handovers
  listHandovers: (scheduleId?: string) =>
    request<{ items: Array<HandoverRecord> }>(
      scheduleId
        ? `/handovers?scheduleId=${encodeURIComponent(scheduleId)}`
        : '/handovers',
    ),
  createHandover: (payload: {
    scheduleId: string
    assignmentId?: string | null
    dutyDate: string
    shiftName?: string
    status: HandoverStatus
    summary: string
    items?: Array<{ id?: string; title: string; detail?: string; done?: boolean }>
  }) =>
    request<{ handover: HandoverRecord }>('/handovers', {
      method: 'POST',
      json: payload,
    }),
  updateHandover: (
    id: string,
    payload: {
      status?: HandoverStatus
      summary?: string
      items?: Array<HandoverItem>
    },
  ) =>
    request<{ handover: HandoverRecord }>(
      `/handovers/${encodeURIComponent(id)}`,
      { method: 'PUT', json: payload },
    ),
  deleteHandover: (id: string) =>
    request<{ deleted: boolean }>(`/handovers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // SheetJS Base64 Excel (.xlsx) Export -> 60s one-time download short link
  exportFile: (payload: {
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

  // Backwards-compatible CSV Export short link
  signDownload: (payload: {
    start: string
    end: string
    scheduleId?: string
    format?: 'xlsx' | 'csv'
  }) =>
    request<{
      url: string
      downloadUrl: string
      filename: string
      format: 'xlsx' | 'csv'
      expiresIn: number
    }>('/downloads/sign', { method: 'POST', json: payload }),

  // Reminder Settings
  getReminderSettings: () =>
    request<{ config: ReminderConfig; botReady: boolean }>('/settings/reminder'),
  saveReminderSettings: (payload: {
    enabled: boolean
    mode: ReminderMode
    dailyTime: string
    minutesBefore: number
  }) =>
    request<{ config: ReminderConfig; botReady: boolean }>(
      '/settings/reminder',
      { method: 'PUT', json: payload },
    ),
  sendTestReminder: () =>
    request<{ sent: boolean; botReady: boolean }>('/settings/reminder/test', {
      method: 'POST',
    }),
}
