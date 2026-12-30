import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuthMeUser,
  BoardDTO,
  ChangelogDTO,
  CustomerTier,
  DialogLiteDTO,
  FeedbackCommentDTO,
  FeedbackItemDTO,
  KpiSummaryDTO,
  NotificationLogDTO,
  ProjectLiteDTO,
  PublicPortalDTO,
  SimilarFeedbackDTO,
} from '@/lib/types'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const API_BASE = '/apps/roadmap/api'

export function getOrCreateVisitorId(): string {
  if (typeof window === 'undefined') return 'visitor-ssr'
  const key = 'roadmap:visitor_id'
  try {
    let val = window.localStorage.getItem(key)
    if (!val) {
      val = `v_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`
      window.localStorage.setItem(key, val)
    }
    return val
  } catch {
    return 'visitor-anon'
  }
}

export function getSavedGuestEmail(): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem('roadmap:guest_email') || ''
  } catch {
    return ''
  }
}

export function saveGuestEmail(email: string): void {
  if (typeof window === 'undefined') return
  try {
    if (email.trim()) {
      window.localStorage.setItem('roadmap:guest_email', email.trim())
    }
  } catch {
    // ignore storage quota errors
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    auth?: boolean
    visitorId?: string
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = {}
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.visitorId) {
    headers['X-Visitor-Id'] = options.visitorId
  }

  const doFetch = async (retryOn401: boolean): Promise<T> => {
    if (options.auth !== false) {
      const token = await getAppTokenSafe()
      if (token) {
        headers['Authorization'] = `Bearer ${token}`
      }
    }
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
    if (res.status === 401 && retryOn401 && options.auth !== false) {
      invalidateAppTokenCache()
      return doFetch(false)
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new ApiError(
        res.status,
        String(data.code ?? 'API_ERROR'),
        String(data.message ?? data.error ?? `HTTP ${res.status}`),
      )
    }
    return data as T
  }

  return doFetch(true)
}

export function computeRiceScoreClient(
  reach: number,
  impact: number,
  confidence: number,
  effort: number,
): number {
  const r = Math.max(1, Math.min(100000, Math.round(reach || 1)))
  const im = Math.max(1, Math.min(5, Math.round(impact || 3)))
  const c = Math.max(10, Math.min(100, Math.round(confidence || 80))) / 100
  const ef = Math.max(0.5, Math.min(1000, Number(effort) || 0.5))
  return Math.round(((r * im * c) / ef) * 10) / 10
}

export const roadmapApi = {
  getMe() {
    return requestJson<{
      user: AuthMeUser
      board: BoardDTO
      boards: Array<BoardDTO>
      kpi: KpiSummaryDTO
      version: string
    }>('/me')
  },

  listBoards(includeArchived = true) {
    const suffix = includeArchived ? '?includeArchived=true' : ''
    return requestJson<{ boards: Array<BoardDTO> }>(`/boards${suffix}`)
  },

  createBoard(payload: {
    name: string
    slug: string
    description: string
    welcomeMessage: string
    accentColor: string
    isPublic: boolean
    allowPublicSubmit: boolean
    allowPublicVote: boolean
    allowPublicComment: boolean
    notifyDialogId: number
    notifyDialogName: string
  }) {
    return requestJson<{ board: BoardDTO }>('/boards', {
      method: 'POST',
      body: payload,
    })
  },

  updateBoard(id: string, payload: Partial<BoardDTO>) {
    return requestJson<{ board: BoardDTO }>(`/boards/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    })
  },

  archiveBoard(id: string, archived: boolean) {
    return requestJson<{ board: BoardDTO }>(
      `/boards/${encodeURIComponent(id)}/archive`,
      {
        method: 'POST',
        body: { archived },
      },
    )
  },

  listItems(params?: {
    boardId?: string
    status?: string
    category?: string
    priority?: string
    customerTier?: string
    milestone?: string
    q?: string
    sort?: string
  }) {
    const qs = new URLSearchParams()
    if (params?.boardId && params.boardId !== 'all')
      qs.set('boardId', params.boardId)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.category && params.category !== 'all')
      qs.set('category', params.category)
    if (params?.priority && params.priority !== 'all')
      qs.set('priority', params.priority)
    if (params?.customerTier && params.customerTier !== 'all')
      qs.set('customerTier', params.customerTier)
    if (params?.milestone && params.milestone !== 'all')
      qs.set('milestone', params.milestone)
    if (params?.q?.trim()) qs.set('q', params.q.trim())
    if (params?.sort) qs.set('sort', params.sort)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return requestJson<{
      items: Array<FeedbackItemDTO>
      kpi: KpiSummaryDTO
      milestones: Array<string>
    }>(`/items${suffix}`)
  },

  findSimilarItems(boardId: string, q: string, limit = 5) {
    const qs = new URLSearchParams()
    if (boardId && boardId !== 'all') qs.set('boardId', boardId)
    qs.set('q', q)
    qs.set('limit', String(limit))
    return requestJson<{ items: Array<SimilarFeedbackDTO> }>(
      `/items/similar?${qs.toString()}`,
    )
  },

  async exportItemsCsv(params?: {
    boardId?: string
    status?: string
    category?: string
    priority?: string
    customerTier?: string
    milestone?: string
    q?: string
    sort?: string
    lang?: string
  }): Promise<{ blob: Blob; filename: string }> {
    const qs = new URLSearchParams()
    if (params?.boardId && params.boardId !== 'all')
      qs.set('boardId', params.boardId)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.category && params.category !== 'all')
      qs.set('category', params.category)
    if (params?.priority && params.priority !== 'all')
      qs.set('priority', params.priority)
    if (params?.customerTier && params.customerTier !== 'all')
      qs.set('customerTier', params.customerTier)
    if (params?.milestone && params.milestone !== 'all')
      qs.set('milestone', params.milestone)
    if (params?.q?.trim()) qs.set('q', params.q.trim())
    if (params?.sort) qs.set('sort', params.sort)
    if (params?.lang) qs.set('lang', params.lang)
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    const res = await fetch(`${API_BASE}/items/export${suffix}`, { headers })
    if (!res.ok) {
      throw new ApiError(res.status, 'EXPORT_FAILED', `HTTP ${res.status}`)
    }
    const cd = res.headers.get('content-disposition') || ''
    const match = cd.match(/filename="([^"]+)"/)
    const filename =
      match?.[1] ||
      `roadmap-feedback-${new Date().toISOString().slice(0, 10)}.csv`
    const blob = await res.blob()
    return { blob, filename }
  },

  getItem(id: string) {
    return requestJson<{
      item: FeedbackItemDTO
      comments: Array<FeedbackCommentDTO>
      mergedChildren: Array<FeedbackItemDTO>
      notificationLogs: Array<NotificationLogDTO>
    }>(`/items/${encodeURIComponent(id)}`)
  },

  createItem(payload: {
    boardId?: string
    title: string
    description: string
    category: string
    tags: Array<string>
    priority: string
    status?: string
    milestone?: string
    ownerUserid?: number
    ownerName?: string
    ownerAvatar?: string
    pinned?: boolean
    officialResponse?: string
    reach?: number
    impact?: number
    confidence?: number
    effort?: number
    urgency?: number
    customerTier?: CustomerTier
    customerName?: string
  }) {
    return requestJson<{ item: FeedbackItemDTO }>('/items', {
      method: 'POST',
      body: payload,
    })
  },

  updateItem(
    id: string,
    payload: Partial<{
      boardId: string
      title: string
      description: string
      category: string
      tags: Array<string>
      priority: string
      status: string
      milestone: string
      ownerUserid: number
      ownerName: string
      ownerAvatar: string
      pinned: boolean
      officialResponse: string
      linkedTaskId: number
      linkedProjectId: number
      reach: number
      impact: number
      confidence: number
      effort: number
      urgency: number
      customerTier: CustomerTier
      customerName: string
    }>,
  ) {
    return requestJson<{
      item: FeedbackItemDTO
      notified: boolean
      notifiedCount: number
    }>(`/items/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    })
  },

  deleteItem(id: string) {
    return requestJson<{ ok: boolean }>(`/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  toggleVote(id: string) {
    return requestJson<{ itemId: string; voted: boolean; voteCount: number }>(
      `/items/${encodeURIComponent(id)}/vote`,
      { method: 'POST' },
    )
  },

  toggleSubscribe(id: string, action?: 'subscribe' | 'unsubscribe') {
    return requestJson<{
      itemId: string
      subscribed: boolean
      subscriberCount: number
    }>(`/items/${encodeURIComponent(id)}/subscribe`, {
      method: 'POST',
      body: action ? { action } : {},
    })
  },

  addComment(
    id: string,
    payload: { body: string; isOfficial?: boolean; isInternalNote?: boolean },
  ) {
    return requestJson<{ comment: FeedbackCommentDTO }>(
      `/items/${encodeURIComponent(id)}/comments`,
      { method: 'POST', body: payload },
    )
  },

  mergeItem(sourceId: string, targetId: string) {
    return requestJson<{ targetItem: FeedbackItemDTO }>(
      `/items/${encodeURIComponent(sourceId)}/merge`,
      { method: 'POST', body: { targetId } },
    )
  },

  batchItems(payload: {
    ids: Array<string>
    action: 'update' | 'delete'
    status?: string
    milestone?: string
    priority?: string
  }) {
    return requestJson<{ affected: number; notifiedCount: number }>(
      '/items/batch',
      { method: 'POST', body: payload },
    )
  },

  listChangelogs(boardId?: string) {
    const suffix =
      boardId && boardId !== 'all'
        ? `?boardId=${encodeURIComponent(boardId)}`
        : ''
    return requestJson<{ changelogs: Array<ChangelogDTO> }>(
      `/changelogs${suffix}`,
    )
  },

  createChangelog(payload: {
    boardId?: string
    version: string
    title: string
    summary: string
    content: string
    releaseDate: string
    category: string
    published: boolean
    linkedItemIds: Array<string>
  }) {
    return requestJson<{ changelog: ChangelogDTO }>('/changelogs', {
      method: 'POST',
      body: payload,
    })
  },

  updateChangelog(
    id: string,
    payload: {
      boardId?: string
      version: string
      title: string
      summary: string
      content: string
      releaseDate: string
      category: string
      published: boolean
      linkedItemIds: Array<string>
    },
  ) {
    return requestJson<{ changelog: ChangelogDTO }>(
      `/changelogs/${encodeURIComponent(id)}`,
      { method: 'PUT', body: payload },
    )
  },

  deleteChangelog(id: string) {
    return requestJson<{ ok: boolean }>(
      `/changelogs/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },

  listProjects() {
    return requestJson<{ projects: Array<ProjectLiteDTO> }>('/projects')
  },

  listDialogs() {
    return requestJson<{ dialogs: Array<DialogLiteDTO> }>('/dialogs')
  },

  // Public Login-Free Portal APIs
  getPublicPortal(
    slug: string,
    params?: { status?: string; category?: string; q?: string; sort?: string },
  ) {
    const visitorId = getOrCreateVisitorId()
    const savedEmail = getSavedGuestEmail()
    const qs = new URLSearchParams()
    qs.set('visitorId', visitorId)
    if (savedEmail) qs.set('subscriberEmail', savedEmail)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.category && params.category !== 'all')
      qs.set('category', params.category)
    if (params?.q?.trim()) qs.set('q', params.q.trim())
    if (params?.sort) qs.set('sort', params.sort)
    const path = slug
      ? `/public/portal/${encodeURIComponent(slug)}?${qs.toString()}`
      : `/public/portal?${qs.toString()}`
    return requestJson<PublicPortalDTO>(path, { auth: false, visitorId })
  },

  findPublicSimilar(slug: string, q: string, limit = 4) {
    const visitorId = getOrCreateVisitorId()
    const qs = new URLSearchParams()
    qs.set('q', q)
    qs.set('limit', String(limit))
    qs.set('visitorId', visitorId)
    return requestJson<{ items: Array<SimilarFeedbackDTO> }>(
      `/public/boards/${encodeURIComponent(slug || 'public')}/similar?${qs.toString()}`,
      { auth: false, visitorId },
    )
  },

  getPublicItem(id: string) {
    const visitorId = getOrCreateVisitorId()
    const savedEmail = getSavedGuestEmail()
    const qs = new URLSearchParams()
    qs.set('visitorId', visitorId)
    if (savedEmail) qs.set('subscriberEmail', savedEmail)
    return requestJson<{
      item: FeedbackItemDTO
      comments: Array<FeedbackCommentDTO>
    }>(`/public/items/${encodeURIComponent(id)}?${qs.toString()}`, {
      auth: false,
      visitorId,
    })
  },

  createPublicItem(
    slug: string,
    payload: {
      title: string
      description: string
      category: string
      priority: string
      tags: Array<string>
      guestName: string
      guestEmail: string
    },
  ) {
    const visitorId = getOrCreateVisitorId()
    const path = slug
      ? `/public/portal/${encodeURIComponent(slug)}/items`
      : '/public/items'
    return requestJson<{ item: FeedbackItemDTO; groupNotified: boolean }>(path, {
      method: 'POST',
      auth: false,
      visitorId,
      body: { ...payload, visitorId },
    })
  },

  togglePublicVote(id: string, guestName = '') {
    const visitorId = getOrCreateVisitorId()
    return requestJson<{ itemId: string; voted: boolean; voteCount: number }>(
      `/public/items/${encodeURIComponent(id)}/vote`,
      {
        method: 'POST',
        auth: false,
        visitorId,
        body: { visitorId, guestName },
      },
    )
  },

  togglePublicSubscribe(
    id: string,
    payload: { email: string; name?: string; action?: 'subscribe' | 'unsubscribe' },
  ) {
    const visitorId = getOrCreateVisitorId()
    return requestJson<{
      itemId: string
      subscribed: boolean
      subscriberCount: number
    }>(`/public/items/${encodeURIComponent(id)}/subscribe`, {
      method: 'POST',
      auth: false,
      visitorId,
      body: payload,
    })
  },

  addPublicComment(id: string, payload: { body: string; guestName: string }) {
    const visitorId = getOrCreateVisitorId()
    return requestJson<{ comment: FeedbackCommentDTO }>(
      `/public/items/${encodeURIComponent(id)}/comments`,
      {
        method: 'POST',
        auth: false,
        visitorId,
        body: payload,
      },
    )
  },
}
