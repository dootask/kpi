import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEvent,
  CallEvent,
  CSVImportResult,
  DaySummary,
  Department,
  PublicKioskInfo,
  PublicScreenSnapshot,
  PublicTicketStatus,
  QueueItem,
  SavedView,
  ScreenGrant,
  Site,
  Ticket,
  UserProfile,
  WindowItem,
  WindowStat,
} from '@/lib/types'

export const API_BASE = '/apps/queue/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { publicMode?: boolean; passcode?: string } = {},
): Promise<T> {
  const headers = new Headers(options.headers || {})
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json')
  }
  if (options.passcode) {
    headers.set('X-Queue-Passcode', options.passcode)
  }
  if (!options.publicMode) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }

  let res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })

  if (res.status === 401 && !options.publicMode) {
    invalidateAppTokenCache()
    const refreshed = await getAppTokenSafe()
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`)
      res = await fetch(`${API_BASE}${path}`, { ...options, headers })
    }
  }

  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      error?: string
      message?: string
    }
    throw new ApiError(
      res.status,
      errObj.error || 'request_failed',
      errObj.message || `HTTP ${res.status}`,
    )
  }
  return data as T
}

export const api = {
  getMe: () => request<{ user: UserProfile; sites: Site[]; version: string }>('/me'),
  getDepartments: () => request<{ departments: Department[] }>('/departments'),

  // Sites
  listSites: () => request<{ sites: Site[] }>('/sites'),
  createSite: (body: Record<string, unknown>) =>
    request<{ site: Site }>('/sites', { method: 'POST', body: JSON.stringify(body) }),
  updateSite: (siteId: string, body: Record<string, unknown>) =>
    request<{ site: Site }>(`/sites/${siteId}`, { method: 'PUT', body: JSON.stringify(body) }),
  cloneSite: (siteId: string, body: { name?: string; code?: string }) =>
    request<{ site: Site }>(`/sites/${siteId}/clone`, { method: 'POST', body: JSON.stringify(body) }),

  // Queues & Windows
  listQueues: (siteId: string) => request<{ queues: QueueItem[] }>(`/sites/${siteId}/queues`),
  createQueue: (siteId: string, body: Record<string, unknown>) =>
    request<{ queue: QueueItem }>(`/sites/${siteId}/queues`, { method: 'POST', body: JSON.stringify(body) }),
  updateQueue: (queueId: string, body: Record<string, unknown>) =>
    request<{ queue: QueueItem }>(`/queues/${queueId}`, { method: 'PUT', body: JSON.stringify(body) }),

  listWindows: (siteId: string) => request<{ windows: WindowItem[] }>(`/sites/${siteId}/windows`),
  createWindow: (siteId: string, body: Record<string, unknown>) =>
    request<{ window: WindowItem }>(`/sites/${siteId}/windows`, { method: 'POST', body: JSON.stringify(body) }),
  updateWindow: (windowId: string, body: Record<string, unknown>) =>
    request<{ window: WindowItem }>(`/windows/${windowId}`, { method: 'PUT', body: JSON.stringify(body) }),
  setWindowStatus: (windowId: string, status: 'open' | 'paused' | 'closed', reason?: string) =>
    request<{ window: WindowItem }>(`/windows/${windowId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, reason: reason || '' }),
    }),

  // Counter calling actions
  callNext: (windowId: string, queueId?: string) =>
    request<{ ticket: Ticket; event: CallEvent }>(`/windows/${windowId}/call-next`, {
      method: 'POST',
      body: JSON.stringify({ queue_id: queueId || '' }),
    }),
  recallTicket: (windowId: string, ticketId: string) =>
    request<{ ticket: Ticket; event: CallEvent }>(`/windows/${windowId}/recall`, {
      method: 'POST',
      body: JSON.stringify({ ticket_id: ticketId }),
    }),
  startServing: (windowId: string, ticketId: string) =>
    request<{ ticket: Ticket }>(`/windows/${windowId}/serve`, {
      method: 'POST',
      body: JSON.stringify({ ticket_id: ticketId }),
    }),
  completeTicket: (windowId: string, ticketId: string) =>
    request<{ ticket: Ticket }>(`/windows/${windowId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ ticket_id: ticketId }),
    }),
  markMissed: (windowId: string, ticketId: string, reason?: string) =>
    request<{ ticket: Ticket }>(`/windows/${windowId}/missed`, {
      method: 'POST',
      body: JSON.stringify({ ticket_id: ticketId, reason: reason || '' }),
    }),
  recallMissed: (windowId: string, ticketId: string) =>
    request<{ ticket: Ticket; event: CallEvent }>(`/windows/${windowId}/recall-missed`, {
      method: 'POST',
      body: JSON.stringify({ ticket_id: ticketId }),
    }),

  // Tickets
  listTickets: (
    siteId: string,
    params: {
      queue_id?: string
      status?: string
      priority?: string
      service_date?: string
      q?: string
      limit?: number
    } = {},
  ) => {
    const sp = new URLSearchParams()
    if (params.queue_id && params.queue_id !== 'all') sp.set('queue_id', params.queue_id)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.priority && params.priority !== 'all') sp.set('priority', params.priority)
    if (params.service_date) sp.set('service_date', params.service_date)
    if (params.q) sp.set('q', params.q)
    if (params.limit) sp.set('limit', String(params.limit))
    const qs = sp.toString()
    return request<{ tickets: Ticket[]; total: number }>(`/sites/${siteId}/tickets${qs ? `?${qs}` : ''}`)
  },
  issueTicket: (
    siteId: string,
    body: {
      queue_id: string
      source?: string
      priority?: string
      priority_reason?: string
      customer_tag?: string
      notes?: string
      device_key?: string
    },
  ) =>
    request<{ ticket: Ticket; deduplicated: boolean }>(`/sites/${siteId}/tickets`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  cancelTicket: (ticketId: string, reason?: string) =>
    request<{ ticket: Ticket }>(`/tickets/${ticketId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || '' }),
    }),
  requeueMissed: (ticketId: string, reason?: string) =>
    request<{ ticket: Ticket }>(`/tickets/${ticketId}/requeue`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || '' }),
    }),
  transferTicket: (
    ticketId: string,
    body: { target_queue_id?: string; target_window_id?: string; reason?: string },
  ) =>
    request<{ ticket: Ticket }>(`/tickets/${ticketId}/transfer`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adjustPriority: (ticketId: string, priority: string, reason: string) =>
    request<{ ticket: Ticket }>(`/tickets/${ticketId}/priority`, {
      method: 'POST',
      body: JSON.stringify({ priority, reason }),
    }),

  // Grants & Views
  listGrants: (siteId: string) => request<{ grants: ScreenGrant[] }>(`/sites/${siteId}/grants`),
  createGrant: (
    siteId: string,
    body: {
      grant_type: 'screen' | 'kiosk'
      name: string
      zone?: string
      passcode?: string
      allowed_origins?: string
      expires_hours?: number
    },
  ) =>
    request<{ grant: ScreenGrant }>(`/sites/${siteId}/grants`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revokeGrant: (grantId: string) =>
    request<{ ok: boolean }>(`/grants/${grantId}/revoke`, { method: 'POST' }),

  listViews: (siteId: string, tab = 'tickets') =>
    request<{ views: SavedView[] }>(`/sites/${siteId}/views?tab=${encodeURIComponent(tab)}`),
  createView: (siteId: string, body: { tab: string; name: string; filter_json: string }) =>
    request<{ view: SavedView }>(`/sites/${siteId}/views`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteView: (viewId: string) => request<{ ok: boolean }>(`/views/${viewId}`, { method: 'DELETE' }),

  // Reports, CSV, Audit, Events
  getDaySummary: (siteId: string, date?: string) =>
    request<DaySummary>(`/sites/${siteId}/summary${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  getWindowStats: (siteId: string) =>
    request<{ site_id: string; service_date: string; windows: WindowStat[] }>(`/sites/${siteId}/windows/stats`),
  handoverDay: (siteId: string, serviceDate: string, note: string) =>
    request<{ service_day: { id: string; status: string } }>(`/sites/${siteId}/handover`, {
      method: 'POST',
      body: JSON.stringify({ service_date: serviceDate, note }),
    }),
  listAudit: (siteId: string) => request<{ events: AuditEvent[] }>(`/sites/${siteId}/audit`),
  listEvents: (siteId: string, sinceSeq = 0) =>
    request<{ events: CallEvent[] }>(`/sites/${siteId}/events?since_seq=${sinceSeq}`),
  importConfigCSV: (siteId: string, csv: string, dryRun: boolean) =>
    request<CSVImportResult>(`/sites/${siteId}/import/config`, {
      method: 'POST',
      body: JSON.stringify({ csv, dry_run: dryRun }),
    }),
  downloadCSV: async (path: string, filename: string) => {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${API_BASE}${path}`, { headers })
    if (!res.ok) throw new ApiError(res.status, 'download_failed', `HTTP ${res.status}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },

  // Public endpoints
  getPublicScreen: (token: string, passcode?: string) =>
    request<PublicScreenSnapshot>(`/public/screen/${encodeURIComponent(token)}`, {
      publicMode: true,
      passcode,
    }),
  getPublicScreenEvents: (token: string, sinceSeq: number, passcode?: string) =>
    request<{
      events: Array<{
        seq: number
        ticket_no: string
        queue_name: string
        window_name: string
        zone: string
        event_type: string
        created_at: string
      }>
    }>(`/public/screen/${encodeURIComponent(token)}/events?since_seq=${sinceSeq}`, {
      publicMode: true,
      passcode,
    }),
  getPublicKiosk: (token: string, passcode?: string) =>
    request<PublicKioskInfo>(`/public/kiosk/${encodeURIComponent(token)}`, {
      publicMode: true,
      passcode,
    }),
  takePublicTicket: (
    token: string,
    body: {
      queue_id: string
      source: 'kiosk' | 'qr'
      device_key: string
      customer_tag?: string
      passcode?: string
    },
    grantPasscode?: string,
  ) =>
    request<{
      ticket_token: string
      deduplicated: boolean
      ticket: PublicTicketStatus
    }>(`/public/kiosk/${encodeURIComponent(token)}/take`, {
      method: 'POST',
      body: JSON.stringify(body),
      publicMode: true,
      passcode: grantPasscode,
    }),
  getPublicTicket: (token: string) =>
    request<PublicTicketStatus>(`/public/ticket/${encodeURIComponent(token)}`, {
      publicMode: true,
    }),
  cancelPublicTicket: (token: string) =>
    request<PublicTicketStatus>(`/public/ticket/${encodeURIComponent(token)}/cancel`, {
      method: 'POST',
      publicMode: true,
    }),
}
