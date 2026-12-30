import { downloadDooTaskFile, getAppTokenSafe } from '@/lib/dootask'
import type {
  AnalyticsSummary,
  AuthUser,
  CannedResponse,
  DooTaskProjectLite,
  DooTaskTaskLite,
  EnrichedTicketTaskLink,
  FaqArticle,
  MergedTicketRef,
  PortalSettings,
  PublicTicketView,
  QueueAssignMode,
  QueueItem,
  SlaPolicy,
  Ticket,
  TicketComment,
  TicketPriority,
  TicketStatus,
  TicketView,
  UploadedFileRef,
  UserLite,
} from '@/lib/types'

const BASE = '/apps/helpdesk/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, message: string, code = 'ERROR') {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    formData?: FormData
    public?: boolean
    token?: string | null
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (!options?.public) {
    const token =
      options?.token !== undefined ? options.token : await getAppTokenSafe()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  if (options?.body !== undefined && !options.formData) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.formData
      ? options.formData
      : options?.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  })

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data.error === 'string' ? data.error : `请求失败 (${res.status})`,
      typeof data.code === 'string' ? data.code : 'ERROR',
    )
  }
  return data as T
}

export interface MeResponse {
  user: AuthUser
  version: string
  queues: Array<QueueItem>
  slaPolicies: Array<SlaPolicy>
  cannedResponses: Array<CannedResponse>
  faqs: Array<FaqArticle>
  portalSettings: PortalSettings
  botReady: boolean
}

export function fetchMe(token?: string | null): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', token !== undefined ? { token } : undefined)
}

export function fetchTickets(
  params: {
    view?: TicketView
    status?: TicketStatus | 'all'
    priority?: TicketPriority | 'all'
    queueId?: string
    keyword?: string
  },
  token?: string | null,
): Promise<{
  items: Array<Ticket>
  total: number
  counts: {
    all: number
    mine: number
    unassigned: number
    slaRisk: number
    submitted: number
  }
}> {
  const qs = new URLSearchParams()
  if (params.view) qs.set('view', params.view)
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.priority && params.priority !== 'all')
    qs.set('priority', params.priority)
  if (params.queueId && params.queueId !== 'all')
    qs.set('queueId', params.queueId)
  if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const q = qs.toString()
  return apiFetch(
    `/tickets${q ? `?${q}` : ''}`,
    token !== undefined ? { token } : undefined,
  )
}

export function createInternalTicket(body: {
  title: string
  description: string
  priority: TicketPriority
  queueId: string
  attachments?: Array<UploadedFileRef>
}): Promise<{ ticket: Ticket }> {
  return apiFetch('/tickets', { method: 'POST', body })
}

export function fetchTicketDetail(id: string): Promise<{
  ticket: Ticket
  comments: Array<TicketComment>
  mergedFrom: Array<MergedTicketRef>
}> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}`)
}

export function mergeTicketApi(
  id: string,
  body: { targetTicketId: string; publicNote?: string },
): Promise<{
  ticket: Ticket
  targetTicket: {
    id: string
    ticketNo: string
    title: string
    status: TicketStatus
  }
}> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}/merge`, {
    method: 'POST',
    body,
  })
}

export function updateTicketApi(
  id: string,
  patch: {
    status?: TicketStatus
    priority?: TicketPriority
    queueId?: string
    assigneeId?: number | null
    assigneeName?: string
    assigneeAvatar?: string
  },
): Promise<{ ticket: Ticket }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteTicketApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function postTicketComment(
  id: string,
  body: {
    content: string
    visibility: 'public' | 'internal'
    attachments?: Array<UploadedFileRef>
  },
): Promise<{ comment: TicketComment; ticket: Ticket }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}/comments`, {
    method: 'POST',
    body,
  })
}

export function postTicketCsat(
  id: string,
  body: { score: number; comment: string },
): Promise<{ ticket: Ticket }> {
  return apiFetch(`/tickets/${encodeURIComponent(id)}/csat`, {
    method: 'POST',
    body,
  })
}

export function fetchAnalytics(): Promise<{ analytics: AnalyticsSummary }> {
  return apiFetch('/analytics')
}

export async function exportTicketsXlsx(params: {
  view?: TicketView
  status?: TicketStatus | 'all'
  priority?: TicketPriority | 'all'
  queueId?: string
  keyword?: string
}): Promise<{ count: number }> {
  const [{ items }, { buildTicketsXlsxBase64 }] = await Promise.all([
    fetchTickets(params),
    import('@/lib/export'),
  ])
  const contentBase64 = await buildTicketsXlsxBase64(items)
  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `helpdesk-tickets-${dateStr}.xlsx`
  const res = await apiFetch<{ url: string; filename: string }>('/exports', {
    method: 'POST',
    body: {
      filename,
      contentBase64,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  })
  await downloadDooTaskFile(res.url, res.filename)
  return { count: items.length }
}

export async function exportTicketsCsv(params: {
  view?: TicketView
  status?: TicketStatus | 'all'
  priority?: TicketPriority | 'all'
  queueId?: string
  keyword?: string
}): Promise<{ count: number }> {
  const qs = new URLSearchParams()
  if (params.view) qs.set('view', params.view)
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.priority && params.priority !== 'all')
    qs.set('priority', params.priority)
  if (params.queueId && params.queueId !== 'all')
    qs.set('queueId', params.queueId)
  if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  const q = qs.toString()
  const res = await apiFetch<{ url: string; filename: string; count: number }>(
    `/tickets/export${q ? `?${q}` : ''}`,
  )
  await downloadDooTaskFile(res.url, res.filename)
  return { count: res.count }
}

export function uploadAttachment(
  file: File,
  options?: { ticketId?: string; isPublic?: boolean },
): Promise<{ file: UploadedFileRef }> {
  const fd = new FormData()
  fd.append('file', file)
  if (options?.ticketId) fd.append('ticketId', options.ticketId)
  return apiFetch(options?.isPublic ? '/public/portal/upload' : '/uploads', {
    method: 'POST',
    formData: fd,
    public: options?.isPublic,
  })
}

export async function downloadAttachmentShortLink(
  file: UploadedFileRef,
): Promise<void> {
  const res = await apiFetch<{ url: string; filename: string }>(
    '/downloads/sign',
    { method: 'POST', body: { fileId: file.id }, public: true },
  )
  await downloadDooTaskFile(res.url, res.filename)
}

// ---- Settings APIs ----

export function saveSlaPoliciesApi(
  policies: Array<SlaPolicy>,
): Promise<{ slaPolicies: Array<SlaPolicy> }> {
  return apiFetch('/settings/sla', { method: 'PUT', body: { policies } })
}

export function savePortalSettingsApi(
  patch: Partial<PortalSettings>,
): Promise<{ portalSettings: PortalSettings }> {
  return apiFetch('/settings/portal', { method: 'PUT', body: patch })
}

export function uploadPortalLogoApi(
  file: File,
): Promise<{ logoUrl: string; file: UploadedFileRef }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch('/settings/portal-logo', { method: 'POST', formData: fd })
}

export function createQueueApi(body: {
  name: string
  description: string
  color: string
  assignMode?: QueueAssignMode
  agentUserIds?: Array<number>
}): Promise<{ queue: QueueItem; queues: Array<QueueItem> }> {
  return apiFetch('/queues', { method: 'POST', body })
}

export function updateQueueApi(
  id: string,
  patch: {
    name?: string
    description?: string
    color?: string
    assignMode?: QueueAssignMode
    agentUserIds?: Array<number>
  },
): Promise<{ queue: QueueItem; queues: Array<QueueItem> }> {
  return apiFetch(`/queues/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function resolveUsersApi(
  userIds: Array<number>,
): Promise<{ users: Record<number, UserLite> }> {
  return apiFetch('/users/resolve', { method: 'POST', body: { userIds } })
}

// ---- DooTask Task Linking APIs ----

export function fetchDooTaskProjects(): Promise<{
  projects: Array<DooTaskProjectLite>
}> {
  return apiFetch('/dootask/projects')
}

export function fetchDooTaskTasks(params?: {
  projectId?: number
  keyword?: string
}): Promise<{ tasks: Array<DooTaskTaskLite> }> {
  const qs = new URLSearchParams()
  if (params?.projectId && params.projectId > 0) {
    qs.set('project_id', String(params.projectId))
  }
  if (params?.keyword?.trim()) {
    qs.set('keyword', params.keyword.trim())
  }
  const q = qs.toString()
  return apiFetch(`/dootask/tasks${q ? `?${q}` : ''}`)
}

export function fetchTicketTasks(
  ticketId: string,
): Promise<{ tasks: Array<EnrichedTicketTaskLink> }> {
  return apiFetch(`/tickets/${encodeURIComponent(ticketId)}/tasks`)
}

export function linkTicketTaskApi(
  ticketId: string,
  taskId: number,
): Promise<{ task: EnrichedTicketTaskLink; alreadyLinked?: boolean }> {
  return apiFetch(`/tickets/${encodeURIComponent(ticketId)}/tasks`, {
    method: 'POST',
    body: { taskId },
  })
}

export function unlinkTicketTaskApi(
  ticketId: string,
  taskId: number,
): Promise<{ deleted: boolean }> {
  return apiFetch(
    `/tickets/${encodeURIComponent(ticketId)}/tasks/${encodeURIComponent(String(taskId))}`,
    { method: 'DELETE' },
  )
}

export function deleteQueueApi(
  id: string,
): Promise<{ deleted: boolean; queues: Array<QueueItem> }> {
  return apiFetch(`/queues/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function createCannedApi(body: {
  title: string
  content: string
  category: string
}): Promise<{ item: CannedResponse; cannedResponses: Array<CannedResponse> }> {
  return apiFetch('/canned', { method: 'POST', body })
}

export function deleteCannedApi(
  id: string,
): Promise<{ deleted: boolean; cannedResponses: Array<CannedResponse> }> {
  return apiFetch(`/canned/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function sendTestBotNotifyApi(): Promise<{
  sent: boolean
  botReady: boolean
}> {
  return apiFetch('/settings/test-notify', { method: 'POST' })
}

// ---- Public Portal APIs (/api/public/*) ----

export function fetchPortalInfo(): Promise<{
  portal: PortalSettings
  queues: Array<QueueItem>
}> {
  return apiFetch('/public/portal', { public: true })
}

export function submitPortalTicket(body: {
  title: string
  description: string
  queueId: string
  priority: TicketPriority
  requesterName: string
  requesterEmail: string
  attachments?: Array<UploadedFileRef>
}): Promise<{ ticketNo: string; trackToken: string; trackUrl: string }> {
  return apiFetch('/public/portal', { method: 'POST', body, public: true })
}

export function lookupPortalTicket(body: {
  ticketNo?: string
  trackToken: string
}): Promise<{ ticket: PublicTicketView }> {
  return apiFetch('/public/portal/lookup', {
    method: 'POST',
    body,
    public: true,
  })
}

export function fetchPublicTicket(
  token: string,
): Promise<{ ticket: PublicTicketView }> {
  return apiFetch(`/public/track/${encodeURIComponent(token)}`, {
    public: true,
  })
}

export function postPublicReply(
  token: string,
  body: {
    content: string
    authorName?: string
    attachments?: Array<UploadedFileRef>
  },
): Promise<{ ticket: PublicTicketView }> {
  return apiFetch(`/public/track/${encodeURIComponent(token)}/reply`, {
    method: 'POST',
    body,
    public: true,
  })
}

export function postPublicCsat(
  token: string,
  body: { score: number; comment: string },
): Promise<{ ticket: PublicTicketView }> {
  return apiFetch(`/public/track/${encodeURIComponent(token)}/csat`, {
    method: 'POST',
    body,
    public: true,
  })
}

// ---- FAQ APIs ----

export function fetchFaqsApi(): Promise<{ faqs: Array<FaqArticle> }> {
  return apiFetch('/faqs')
}

export function createFaqApi(body: {
  title: string
  content: string
  keywords: string
  queueId: string | null
  published: boolean
}): Promise<{ faq: FaqArticle; faqs: Array<FaqArticle> }> {
  return apiFetch('/faqs', { method: 'POST', body })
}

export function updateFaqApi(
  id: string,
  patch: {
    title?: string
    content?: string
    keywords?: string
    queueId?: string | null
    published?: boolean
  },
): Promise<{ faq: FaqArticle; faqs: Array<FaqArticle> }> {
  return apiFetch(`/faqs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteFaqApi(
  id: string,
): Promise<{ deleted: boolean; faqs: Array<FaqArticle> }> {
  return apiFetch(`/faqs/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function useFaqApi(id: string): Promise<{ faq: FaqArticle }> {
  return apiFetch(`/faqs/${encodeURIComponent(id)}/use`, { method: 'POST' })
}

export interface PortalFaqSuggestion {
  id: string
  title: string
  content: string
  queueId: string | null
  helpfulCount: number
}

export function suggestPortalFaqsApi(
  q: string,
  queueId?: string | null,
): Promise<{ items: Array<PortalFaqSuggestion> }> {
  const qs = new URLSearchParams()
  qs.set('q', q)
  if (queueId) qs.set('queueId', queueId)
  return apiFetch(`/public/portal/faq-suggest?${qs.toString()}`, {
    public: true,
  })
}

export function markPortalFaqHelpfulApi(
  id: string,
): Promise<{ ok: boolean; helpfulCount: number }> {
  return apiFetch(`/public/portal/faq-helpful/${encodeURIComponent(id)}`, {
    method: 'POST',
    public: true,
  })
}
