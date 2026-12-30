import { clearAppTokenCache, getAppTokenSafe } from '@/lib/dootask'
import type {
  AssignmentMode,
  AuthUser,
  AvailabilityException,
  AvailabilitySchedule,
  Booking,
  BookingTabCounts,
  BookingsKpi,
  CustomQuestion,
  EventType,
  MeetingType,
  PublicBookingDetail,
  PublicEventType,
  TimeRange,
  TimeSlot,
  UserLite,
  WeeklyHours,
} from '@/lib/types'

const BASE = '/apps/bookings/api'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function authFetch<T>(
  path: string,
  init?: RequestInit,
  tokenOverride?: string | null,
): Promise<T> {
  const token =
    tokenOverride !== undefined ? tokenOverride : await getAppTokenSafe()
  const headers = new Headers(init?.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    message?: string
    code?: string
  } & T
  if (!res.ok) {
    if (res.status === 401) {
      clearAppTokenCache()
    }
    throw new ApiError(
      data.message || data.error || `请求失败 (${res.status})`,
      res.status,
      data.code,
    )
  }
  return data
}

async function publicFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    message?: string
    code?: string
  } & T
  if (!res.ok) {
    throw new ApiError(
      data.message || data.error || `请求失败 (${res.status})`,
      res.status,
      data.code,
    )
  }
  return data
}

export const bookingsApi = {
  // ---- Internal ----
  getMe: (token?: string | null) =>
    authFetch<{
      user: AuthUser
      kpi: BookingsKpi
      counts: BookingTabCounts
      defaultTimezone: string
      botReady: boolean
    }>('/me', undefined, token),

  listBookings: (
    params: {
      tab?: string
      scope?: string
      eventTypeId?: string
      kpiFilter?: string
      keyword?: string
    },
    token?: string | null,
  ) => {
    const qs = new URLSearchParams()
    if (params.tab) qs.set('tab', params.tab)
    if (params.scope) qs.set('scope', params.scope)
    if (params.eventTypeId && params.eventTypeId !== 'all') {
      qs.set('eventTypeId', params.eventTypeId)
    }
    if (params.kpiFilter && params.kpiFilter !== 'all') {
      qs.set('kpiFilter', params.kpiFilter)
    }
    if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim())
    return authFetch<{
      items: Array<Booking>
      kpi: BookingsKpi
      counts: BookingTabCounts
    }>(`/bookings?${qs.toString()}`, undefined, token)
  },

  getBooking: (id: string) =>
    authFetch<{ booking: Booking; eventType: EventType | null }>(
      `/bookings/${encodeURIComponent(id)}`,
    ),

  patchBooking: (
    id: string,
    payload: {
      action: 'complete' | 'cancel' | 'reschedule' | 'notes'
      startTime?: string
      cancelReason?: string
      hostNotes?: string
    },
  ) =>
    authFetch<{ booking: Booking }>(`/bookings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createExport: (payload: {
    filename: string
    contentBase64: string
    mime?: string
  }) =>
    authFetch<{
      url: string
      token: string
      filename: string
    }>('/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportBookings: (params: {
    tab?: string
    scope?: string
    eventTypeId?: string
    kpiFilter?: string
    keyword?: string
    format?: 'xlsx' | 'csv'
  }) =>
    authFetch<{
      url: string
      filename: string
      count: number
      format: string
    }>('/bookings/export', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  listEventTypes: (token?: string | null) =>
    authFetch<{ items: Array<EventType> }>('/event-types', undefined, token),

  createEventType: (payload: {
    slug: string
    title: string
    description?: string
    durationMinutes: number
    bufferBeforeMinutes?: number
    bufferAfterMinutes?: number
    dailyLimit?: number
    minNoticeHours?: number
    maxAdvanceDays?: number
    meetingType: MeetingType
    meetingLocation?: string
    assignmentMode: AssignmentMode
    hostUsers?: Array<UserLite>
    customQuestions?: Array<CustomQuestion>
    color?: string
    isActive?: boolean
    timezone?: string
  }) =>
    authFetch<{ eventType: EventType }>('/event-types', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEventType: (
    id: string,
    payload: Partial<{
      slug: string
      title: string
      description: string
      durationMinutes: number
      bufferBeforeMinutes: number
      bufferAfterMinutes: number
      dailyLimit: number
      minNoticeHours: number
      maxAdvanceDays: number
      meetingType: MeetingType
      meetingLocation: string
      assignmentMode: AssignmentMode
      hostUsers: Array<UserLite>
      customQuestions: Array<CustomQuestion>
      color: string
      isActive: boolean
      timezone: string
    }>,
  ) =>
    authFetch<{ eventType: EventType }>(
      `/event-types/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  deleteEventType: (id: string) =>
    authFetch<{ ok: boolean }>(`/event-types/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getAvailability: () =>
    authFetch<{
      schedule: AvailabilitySchedule
      exceptions: Array<AvailabilityException>
    }>('/availability'),

  saveAvailability: (payload: {
    timezone: string
    weeklyHours: WeeklyHours
  }) =>
    authFetch<{ schedule: AvailabilitySchedule }>('/availability', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  addException: (payload: {
    date: string
    isUnavailable?: boolean
    slots?: Array<TimeRange>
    reason?: string
  }) =>
    authFetch<{ exception: AvailabilityException }>(
      '/availability/exceptions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deleteException: (id: string) =>
    authFetch<{ ok: boolean }>(
      `/availability/exceptions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  // ---- Public (Guest, No Login) ----
  getPublicEventType: (slug: string) =>
    publicFetch<{ eventType: PublicEventType }>(
      `/public/event-types/${encodeURIComponent(slug)}`,
    ),

  getPublicSlots: (slug: string, date: string, manageToken?: string) => {
    const qs = new URLSearchParams({ date })
    if (manageToken) qs.set('manageToken', manageToken)
    return publicFetch<{
      date: string
      timezone: string
      slots: Array<TimeSlot>
    }>(`/public/event-types/${encodeURIComponent(slug)}/slots?${qs.toString()}`)
  },

  createPublicBooking: (payload: {
    slug: string
    startTime: string
    guestName: string
    guestContact: string
    guestNotes?: string
    answers?: Record<string, string>
  }) =>
    publicFetch<{ booking: PublicBookingDetail }>('/public/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPublicManage: (token: string) =>
    publicFetch<{
      booking: PublicBookingDetail
      eventType: PublicEventType | null
    }>(`/public/manage/${encodeURIComponent(token)}`),

  patchPublicManage: (
    token: string,
    payload: {
      action: 'reschedule' | 'cancel'
      startTime?: string
      cancelReason?: string
    },
  ) =>
    publicFetch<{ booking: PublicBookingDetail }>(
      `/public/manage/${encodeURIComponent(token)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
}
