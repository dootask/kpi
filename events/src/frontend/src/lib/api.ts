import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuthUser,
  EventRecord,
  EventStats,
  FeedbackRecord,
  FeedbackSummary,
  GlobalKpi,
  LotteryDrawRecord,
  LotteryPoolMode,
  LotteryWinner,
  RegisterPayload,
  RegistrationRecord,
  ReminderLogRecord,
  SaveEventPayload,
  WallCheckinItem,
} from '@/lib/types'

export class ApiError extends Error {
  status: number
  code: string
  data?: Record<string, unknown>

  constructor(
    status: number,
    code: string,
    message: string,
    data?: Record<string, unknown>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

const API_BASE = '/apps/events/api'

async function apiRequest<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    auth?: boolean
    retryOn401?: boolean
  } = {},
): Promise<T> {
  const { method = 'GET', body, auth = true, retryOn401 = true } = options
  const headers: Record<string, string> = {}
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (auth) {
    const tok = await getAppTokenSafe()
    if (tok) {
      headers['Authorization'] = `Bearer ${tok}`
    }
  }
  const resp = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (resp.status === 401 && auth && retryOn401) {
    invalidateAppTokenCache()
    return apiRequest<T>(path, { method, body, auth, retryOn401: false })
  }
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = {}
  }
  if (!resp.ok) {
    const msg =
      String(parsed.message || parsed.error || '') ||
      `请求失败 (${resp.status})`
    const code = String(parsed.code || 'HTTP_ERROR')
    throw new ApiError(resp.status, code, msg, parsed)
  }
  return parsed as T
}

export async function fetchMe(): Promise<{ user: AuthUser; kpi: GlobalKpi }> {
  return apiRequest('/me')
}

export async function fetchEvents(params?: {
  status?: string
  type?: string
  visibility?: string
  q?: string
}): Promise<{ events: Array<EventRecord>; kpi: GlobalKpi }> {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.type && params.type !== 'all') qs.set('type', params.type)
  if (params?.visibility && params.visibility !== 'all') {
    qs.set('visibility', params.visibility)
  }
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest(`/events${suffix}`)
}

export async function fetchEventDetail(id: string): Promise<{
  event: EventRecord
  stats: EventStats
  registrations: Array<RegistrationRecord>
  feedbackSummary: FeedbackSummary
  feedbacks: Array<FeedbackRecord>
  reminderLogs: Array<ReminderLogRecord>
  lotteryDraws: Array<LotteryDrawRecord>
  canManage: boolean
}> {
  return apiRequest(`/events/${encodeURIComponent(id)}`)
}

export async function createEvent(
  payload: SaveEventPayload,
): Promise<{ event: EventRecord }> {
  return apiRequest('/events', { method: 'POST', body: payload })
}

export async function updateEvent(
  id: string,
  payload: SaveEventPayload,
): Promise<{
  event: EventRecord
  promotedCount: number
  promoted: Array<RegistrationRecord>
}> {
  return apiRequest(`/events/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export async function deleteEvent(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/events/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function registerInternal(
  eventId: string,
  payload: RegisterPayload = {},
): Promise<{
  registration: RegistrationRecord
  registrations: Array<RegistrationRecord>
  groupCode: string
  event: EventRecord
}> {
  return apiRequest(`/events/${encodeURIComponent(eventId)}/register`, {
    method: 'POST',
    body: payload,
  })
}

export async function cancelMyRegistration(eventId: string): Promise<{
  registration: RegistrationRecord
  promotedCount: number
  promoted: Array<RegistrationRecord>
}> {
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/cancel-my-registration`,
    { method: 'POST' },
  )
}

export async function fetchMyRegistrations(): Promise<{
  items: Array<{ registration: RegistrationRecord; event: EventRecord }>
}> {
  return apiRequest('/my-registrations')
}

export async function fetchEventRegistrations(
  eventId: string,
  params?: {
    status?: string
    checkedIn?: string
    ticketTypeId?: string
    q?: string
  },
): Promise<{
  registrations: Array<RegistrationRecord>
  stats: EventStats
  feedbackSummary: FeedbackSummary
  lotteryDraws: Array<LotteryDrawRecord>
}> {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.checkedIn && params.checkedIn !== 'all') {
    qs.set('checkedIn', params.checkedIn)
  }
  if (params?.ticketTypeId && params.ticketTypeId !== 'all') {
    qs.set('ticketTypeId', params.ticketTypeId)
  }
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/registrations${suffix}`,
  )
}

export async function approveRegistration(
  eventId: string,
  regId: string,
): Promise<{ registration: RegistrationRecord }> {
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/registrations/${encodeURIComponent(regId)}/approve`,
    { method: 'POST' },
  )
}

export async function rejectRegistration(
  eventId: string,
  regId: string,
): Promise<{
  registration: RegistrationRecord
  promotedCount: number
  promoted: Array<RegistrationRecord>
}> {
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/registrations/${encodeURIComponent(regId)}/reject`,
    { method: 'POST' },
  )
}

export async function cancelRegistration(
  eventId: string,
  regId: string,
): Promise<{
  registration: RegistrationRecord
  promotedCount: number
  promoted: Array<RegistrationRecord>
}> {
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/registrations/${encodeURIComponent(regId)}/cancel`,
    { method: 'POST' },
  )
}

export async function checkinTicket(payload: {
  eventId?: string
  ticketCode?: string
  registrationId?: string
}): Promise<{
  ok: boolean
  registration: RegistrationRecord
  event: EventRecord
  stats: EventStats
}> {
  const path = payload.eventId
    ? `/events/${encodeURIComponent(payload.eventId)}/checkin`
    : '/checkin'
  return apiRequest(path, {
    method: 'POST',
    body: {
      ticketCode: payload.ticketCode ?? '',
      registrationId: payload.registrationId ?? '',
      eventId: payload.eventId ?? '',
    },
  })
}

export async function undoCheckin(
  eventId: string,
  regId: string,
): Promise<{ registration: RegistrationRecord }> {
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/registrations/${encodeURIComponent(regId)}/undo-checkin`,
    { method: 'POST' },
  )
}

export async function sendEventReminder(
  eventId: string,
  customNote?: string,
): Promise<{ log: ReminderLogRecord; logs: Array<ReminderLogRecord> }> {
  return apiRequest(`/events/${encodeURIComponent(eventId)}/send-reminder`, {
    method: 'POST',
    body: { customNote: customNote ?? '' },
  })
}

export async function fetchEventReminders(
  eventId: string,
): Promise<{ logs: Array<ReminderLogRecord> }> {
  return apiRequest(`/events/${encodeURIComponent(eventId)}/reminders`)
}

export async function fetchEventFeedbacks(
  eventId: string,
): Promise<{
  summary: FeedbackSummary
  feedbacks: Array<FeedbackRecord>
}> {
  return apiRequest(`/events/${encodeURIComponent(eventId)}/feedbacks`)
}

export async function fetchEventLottery(eventId: string): Promise<{
  draws: Array<LotteryDrawRecord>
  eligible: { checkedIn: number; approved: number }
  candidates: Array<LotteryWinner>
}> {
  return apiRequest(`/events/${encodeURIComponent(eventId)}/lottery`)
}

export async function executeLotteryDraw(
  eventId: string,
  payload: {
    prizeName: string
    drawCount: number
    poolMode: LotteryPoolMode
    ticketTypeId?: string
    excludePrevious: boolean
  },
): Promise<{
  draw: LotteryDrawRecord
  draws: Array<LotteryDrawRecord>
  candidates: Array<LotteryWinner>
}> {
  return apiRequest(`/events/${encodeURIComponent(eventId)}/lottery/draw`, {
    method: 'POST',
    body: payload,
  })
}

export async function deleteLotteryDraw(
  eventId: string,
  drawId: string,
): Promise<{ ok: boolean; draws: Array<LotteryDrawRecord> }> {
  return apiRequest(
    `/events/${encodeURIComponent(eventId)}/lottery/${encodeURIComponent(drawId)}`,
    { method: 'DELETE' },
  )
}

async function downloadAuthedFile(path: string, filename: string): Promise<void> {
  const tok = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (tok) headers['Authorization'] = `Bearer ${tok}`
  const resp = await fetch(`${API_BASE}${path}`, { headers })
  if (!resp.ok) {
    throw new ApiError(resp.status, 'EXPORT_FAILED', '导出失败')
  }
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function downloadEventCsv(
  eventId: string,
  filename: string,
): Promise<void> {
  return downloadAuthedFile(
    `/events/${encodeURIComponent(eventId)}/export.csv`,
    filename,
  )
}

export async function downloadEventXls(
  eventId: string,
  filename: string,
): Promise<void> {
  return downloadAuthedFile(
    `/events/${encodeURIComponent(eventId)}/export.xls`,
    filename,
  )
}

export async function downloadLotteryCsv(
  eventId: string,
  filename: string,
): Promise<void> {
  return downloadAuthedFile(
    `/events/${encodeURIComponent(eventId)}/lottery/export.csv`,
    filename,
  )
}

// Public Login-Free APIs
export async function fetchPublicEvent(
  slug: string,
): Promise<{ event: EventRecord }> {
  return apiRequest(`/public/events/${encodeURIComponent(slug)}`, {
    auth: false,
  })
}

export async function registerPublicEvent(
  slug: string,
  payload: RegisterPayload,
): Promise<{
  registration: RegistrationRecord
  registrations: Array<RegistrationRecord>
  groupCode: string
  event: EventRecord
}> {
  return apiRequest(`/public/events/${encodeURIComponent(slug)}/register`, {
    method: 'POST',
    body: payload,
    auth: false,
  })
}

export async function lookupPublicTickets(
  slug: string,
  contact: string,
): Promise<{ registrations: Array<RegistrationRecord> }> {
  return apiRequest(`/public/events/${encodeURIComponent(slug)}/lookup`, {
    method: 'POST',
    body: { contact },
    auth: false,
  })
}

export async function selfCancelPublicRegistration(
  slug: string,
  registrationId: string,
  contact: string,
): Promise<{
  registration: RegistrationRecord
  promotedCount: number
  promoted: Array<RegistrationRecord>
  event: EventRecord
}> {
  return apiRequest(`/public/events/${encodeURIComponent(slug)}/self-cancel`, {
    method: 'POST',
    body: { registrationId, contact },
    auth: false,
  })
}

export async function fetchPublicTicket(code: string): Promise<{
  registration: RegistrationRecord
  event: EventRecord
  groupRegistrations: Array<RegistrationRecord>
  certificateEligible: boolean
  feedback: FeedbackRecord | null
}> {
  return apiRequest(`/public/tickets/${encodeURIComponent(code)}`, {
    auth: false,
  })
}

export async function cancelPublicTicket(code: string): Promise<{
  registration: RegistrationRecord
  promotedCount: number
  promoted: Array<RegistrationRecord>
}> {
  return apiRequest(`/public/tickets/${encodeURIComponent(code)}/cancel`, {
    method: 'POST',
    auth: false,
  })
}

export async function submitPublicFeedback(
  ticketCode: string,
  rating: number,
  comment: string,
): Promise<{ feedback: FeedbackRecord; summary: FeedbackSummary }> {
  return apiRequest(
    `/public/tickets/${encodeURIComponent(ticketCode)}/feedback`,
    {
      method: 'POST',
      body: { rating, comment },
      auth: false,
    },
  )
}

export async function fetchPublicCertificate(code: string): Promise<{
  certificateNumber: string
  issuer: string
  registration: RegistrationRecord
  event: EventRecord
  feedback: FeedbackRecord | null
}> {
  return apiRequest(`/public/certificates/${encodeURIComponent(code)}`, {
    auth: false,
  })
}

export async function fetchWallData(
  slug: string,
  options?: { since?: number; wallKey?: string },
): Promise<{
  event: EventRecord
  stats: EventStats
  recentCheckins: Array<WallCheckinItem>
  latestCheckedInAt: number
  draws: Array<LotteryDrawRecord>
  canDraw: boolean
  serverTime: number
}> {
  const qs = new URLSearchParams()
  if (options?.since && options.since > 0) qs.set('since', String(options.since))
  if (options?.wallKey) qs.set('key', options.wallKey)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest(
    `/public/events/${encodeURIComponent(slug)}/wall${suffix}`,
    { auth: false },
  )
}

export async function executeWallLotteryDraw(
  slug: string,
  payload: {
    wallKey?: string
    prizeName: string
    drawCount: number
    poolMode: LotteryPoolMode
    ticketTypeId?: string
    excludePrevious: boolean
  },
): Promise<{
  draw: LotteryDrawRecord
  draws: Array<LotteryDrawRecord>
  candidates: Array<LotteryWinner>
}> {
  return apiRequest(
    `/public/events/${encodeURIComponent(slug)}/lottery/draw`,
    {
      method: 'POST',
      body: payload,
      auth: false,
    },
  )
}
