import {
  getAppTokenSafe,
  invalidateAppTokenCache,
} from '@/lib/dootask'
import type {
  ActionFilterCounts,
  ActionItem,
  ActionItemWithContext,
  AgendaItem,
  AgendaTemplate,
  DashboardKpi,
  GrowthCategory,
  GrowthRecord,
  MeResponse,
  PairCadence,
  PairDetailResponse,
  PairRole,
  PairStatus,
  PairSummary,
  PrivateNote,
  PulseCheckin,
  ReviewReportResponse,
  SearchResultResponse,
  SearchScope,
  SessionCheckin,
  SessionDetailResponse,
  SessionRecord,
  SessionStatus,
  TeamHealthResponse,
  WorkloadLevel,
} from '@/lib/types'

const BASE_PATH = '/apps/one-on-one'

function apiUrl(path: string): string {
  const base = window.location.pathname.startsWith(BASE_PATH) ? BASE_PATH : ''
  return `${base}${path}`
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    retryAuth?: boolean
  } = {},
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const resp = await fetch(apiUrl(path), {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  if (resp.status === 401 && options.retryAuth !== false) {
    invalidateAppTokenCache()
    return requestJson<T>(path, { ...options, retryAuth: false })
  }
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
  if (!resp.ok) {
    const msg =
      (typeof data.message === 'string' && data.message) ||
      (typeof data.error === 'string' && data.error) ||
      `请求失败 (${resp.status})`
    throw new Error(msg)
  }
  return data as T
}

export async function fetchMeApi(): Promise<MeResponse> {
  return requestJson<MeResponse>('/api/me')
}

export async function fetchPairsApi(params?: {
  status?: string
  role?: string
  keyword?: string
}): Promise<{ pairs: Array<PairSummary>; kpi: DashboardKpi }> {
  const sp = new URLSearchParams()
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.role && params.role !== 'all') sp.set('role', params.role)
  if (params?.keyword?.trim()) sp.set('keyword', params.keyword.trim())
  const qs = sp.toString()
  return requestJson(`/api/pairs${qs ? `?${qs}` : ''}`)
}

export async function createPairApi(payload: {
  partnerId: number
  partnerName: string
  myRole: PairRole
  cadence: PairCadence
  preferredWeekday: number
  preferredTime: string
  defaultTemplateId: string
  nextSessionDate?: string
  notes?: string
}): Promise<{ pair: PairSummary }> {
  return requestJson('/api/pairs', { method: 'POST', body: payload })
}

export async function updatePairApi(
  pairId: string,
  payload: Partial<{
    cadence: PairCadence
    preferredWeekday: number
    preferredTime: string
    defaultTemplateId: string
    status: PairStatus
    nextSessionDate: string
    notes: string
  }>,
): Promise<{ pair: PairSummary }> {
  return requestJson(`/api/pairs/${encodeURIComponent(pairId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deletePairApi(pairId: string): Promise<void> {
  await requestJson(`/api/pairs/${encodeURIComponent(pairId)}`, {
    method: 'DELETE',
  })
}

export async function fetchPairDetailApi(
  pairId: string,
): Promise<PairDetailResponse> {
  return requestJson(`/api/pairs/${encodeURIComponent(pairId)}`)
}

export async function createSessionApi(
  pairId: string,
  payload: {
    sessionDate: string
    title: string
    templateId: string
    status?: SessionStatus
  },
): Promise<{ session: SessionRecord; rolledCount: number }> {
  return requestJson(`/api/pairs/${encodeURIComponent(pairId)}/sessions`, {
    method: 'POST',
    body: payload,
  })
}

export async function fetchSessionDetailApi(
  sessionId: string,
): Promise<SessionDetailResponse> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}`)
}

export async function updateSessionApi(
  sessionId: string,
  payload: Partial<{
    sessionDate: string
    title: string
    status: SessionStatus
    summary: string
  }>,
): Promise<{ session: SessionRecord }> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteSessionApi(sessionId: string): Promise<void> {
  await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  })
}

export async function sendSessionReminderApi(sessionId: string): Promise<{
  session: SessionRecord
  delivered: boolean
  recipientName: string
}> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/remind`, {
    method: 'POST',
  })
}

export async function createAgendaApi(
  sessionId: string,
  payload: { title: string; notes?: string },
): Promise<{ agenda: AgendaItem }> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/agendas`, {
    method: 'POST',
    body: payload,
  })
}

export async function updateAgendaApi(
  agendaId: string,
  payload: Partial<{ title: string; notes: string; discussed: boolean }>,
): Promise<{ agenda: AgendaItem }> {
  return requestJson(`/api/agendas/${encodeURIComponent(agendaId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteAgendaApi(agendaId: string): Promise<void> {
  await requestJson(`/api/agendas/${encodeURIComponent(agendaId)}`, {
    method: 'DELETE',
  })
}

export async function fetchActionsApi(params?: {
  status?: string
  scope?: string
  keyword?: string
}): Promise<{
  actions: Array<ActionItemWithContext>
  counts?: ActionFilterCounts
}> {
  const sp = new URLSearchParams()
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.scope && params.scope !== 'all') sp.set('scope', params.scope)
  if (params?.keyword?.trim()) sp.set('keyword', params.keyword.trim())
  const qs = sp.toString()
  return requestJson(`/api/actions${qs ? `?${qs}` : ''}`)
}

export async function createActionApi(
  sessionId: string,
  payload: { title: string; ownerId: number; dueDate?: string },
): Promise<{ action: ActionItem }> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/actions`, {
    method: 'POST',
    body: payload,
  })
}

export async function updateActionApi(
  actionId: string,
  payload: Partial<{
    title: string
    ownerId: number
    dueDate: string
    status: 'open' | 'done'
  }>,
): Promise<{ action: ActionItem }> {
  return requestJson(`/api/actions/${encodeURIComponent(actionId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteActionApi(actionId: string): Promise<void> {
  await requestJson(`/api/actions/${encodeURIComponent(actionId)}`, {
    method: 'DELETE',
  })
}

export async function markActionTaskConvertedApi(
  actionId: string,
  taskTitle: string,
): Promise<{ action: ActionItem }> {
  return requestJson(`/api/actions/${encodeURIComponent(actionId)}/task`, {
    method: 'POST',
    body: { taskTitle },
  })
}

export async function savePrivateNoteApi(
  sessionId: string,
  content: string,
): Promise<{ privateNote: PrivateNote }> {
  return requestJson(
    `/api/sessions/${encodeURIComponent(sessionId)}/private-note`,
    {
      method: 'PUT',
      body: { content },
    },
  )
}

export async function savePulseCheckinApi(
  sessionId: string,
  payload: {
    moodScore: number
    workloadLevel: WorkloadLevel
    comment?: string
  },
): Promise<{ pulse: PulseCheckin }> {
  return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/pulse`, {
    method: 'PUT',
    body: payload,
  })
}

export async function createGrowthRecordApi(
  pairId: string,
  payload: {
    recordDate: string
    category: GrowthCategory
    title: string
    description: string
    sessionId?: string
  },
): Promise<{ growthRecord: GrowthRecord }> {
  return requestJson(`/api/pairs/${encodeURIComponent(pairId)}/growth`, {
    method: 'POST',
    body: payload,
  })
}

export async function updateGrowthRecordApi(
  recordId: string,
  payload: Partial<{
    recordDate: string
    category: GrowthCategory
    title: string
    description: string
  }>,
): Promise<{ growthRecord: GrowthRecord }> {
  return requestJson(`/api/growth/${encodeURIComponent(recordId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteGrowthRecordApi(recordId: string): Promise<void> {
  await requestJson(`/api/growth/${encodeURIComponent(recordId)}`, {
    method: 'DELETE',
  })
}

export async function fetchTemplatesApi(): Promise<{
  templates: Array<AgendaTemplate>
}> {
  return requestJson('/api/templates')
}

export async function createTemplateApi(payload: {
  name: string
  description: string
  category?: string
  items: Array<string>
}): Promise<{ template: AgendaTemplate }> {
  return requestJson('/api/templates', { method: 'POST', body: payload })
}

export async function updateTemplateApi(
  templateId: string,
  payload: Partial<{
    name: string
    description: string
    category: string
    items: Array<string>
  }>,
): Promise<{ template: AgendaTemplate }> {
  return requestJson(`/api/templates/${encodeURIComponent(templateId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteTemplateApi(templateId: string): Promise<void> {
  await requestJson(`/api/templates/${encodeURIComponent(templateId)}`, {
    method: 'DELETE',
  })
}

export async function searchWorkspaceApi(
  q: string,
  scope: SearchScope = 'all',
): Promise<SearchResultResponse> {
  const sp = new URLSearchParams()
  sp.set('q', q)
  if (scope !== 'all') sp.set('scope', scope)
  return requestJson<SearchResultResponse>(`/api/search?${sp.toString()}`)
}

export async function fetchTeamHealthApi(): Promise<TeamHealthResponse> {
  return requestJson<TeamHealthResponse>('/api/team-health')
}

export async function sendCareReminderApi(pairId: string): Promise<{
  delivered: boolean
  recipientName: string
  sentAt: string
}> {
  return requestJson(`/api/pairs/${encodeURIComponent(pairId)}/care-remind`, {
    method: 'POST',
  })
}

export async function fetchReviewReportApi(
  pairId: string,
  params?: { from?: string; to?: string },
): Promise<ReviewReportResponse> {
  const sp = new URLSearchParams()
  if (params?.from) sp.set('from', params.from)
  if (params?.to) sp.set('to', params.to)
  const qs = sp.toString()
  return requestJson<ReviewReportResponse>(
    `/api/pairs/${encodeURIComponent(pairId)}/review-report${qs ? `?${qs}` : ''}`,
  )
}

export async function exportSessionMarkdownApi(
  sessionId: string,
): Promise<{ markdown: string }> {
  return requestJson(
    `/api/sessions/${encodeURIComponent(sessionId)}/export-markdown`,
  )
}

export async function updateCheckinQuestionsApi(
  sessionId: string,
  questions: Array<string>,
): Promise<{ checkin: SessionCheckin }> {
  return requestJson(
    `/api/sessions/${encodeURIComponent(sessionId)}/checkin/questions`,
    {
      method: 'PUT',
      body: { questions },
    },
  )
}

export async function submitSessionCheckinApi(
  sessionId: string,
  payload: { answers: Array<string>; questions?: Array<string> },
): Promise<{
  checkin: SessionCheckin
  syncedAgendaCount: number
  agendas: Array<AgendaItem>
  session: SessionRecord
}> {
  return requestJson(
    `/api/sessions/${encodeURIComponent(sessionId)}/checkin`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export async function sendCheckinReminderApi(sessionId: string): Promise<{
  checkin: SessionCheckin
  delivered: boolean
  recipientName: string
}> {
  return requestJson(
    `/api/sessions/${encodeURIComponent(sessionId)}/checkin/remind`,
    {
      method: 'POST',
    },
  )
}
