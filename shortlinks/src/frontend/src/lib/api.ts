import { getAuthToken } from './dootask'
import type {
  AnalyticsData,
  AuthUser,
  BatchImportItem,
  BatchImportResult,
  LinkSavePayload,
  LinksListResponse,
  PublicLinkView,
  ShortLinkItem,
  TargetHistoryItem,
} from './types'

const BASE = '/apps/shortlinks/api'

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
  options: {
    method?: string
    body?: unknown
    auth?: boolean
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.auth !== false) {
    const token = await getAuthToken()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }
  let body: BodyInit | undefined
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  const res = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    json = {}
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(json.code ?? json.error ?? 'API_ERROR'),
      String(json.message ?? json.error ?? `HTTP ${res.status}`),
    )
  }
  return json as T
}

export const api = {
  me: () => request<{ user: AuthUser; version: string }>('/me'),

  listLinks: (params?: {
    search?: string
    mode?: string
    status?: string
    group?: string
    tag?: string
    risk?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.search) qs.set('search', params.search)
    if (params?.mode && params.mode !== 'all') qs.set('mode', params.mode)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.group && params.group !== 'all') qs.set('group', params.group)
    if (params?.tag && params.tag !== 'all') qs.set('tag', params.tag)
    if (params?.risk && params.risk !== 'all') qs.set('risk', params.risk)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<LinksListResponse>(`/links${suffix}`)
  },

  batchCreateLinks: (payload: { items?: BatchImportItem[]; csv?: string }) =>
    request<BatchImportResult>('/links/batch', {
      method: 'POST',
      body: payload,
    }),

  checkLinkHealth: (id: string) =>
    request<{ link: ShortLinkItem }>(
      `/links/${encodeURIComponent(id)}/check-health`,
      { method: 'POST', body: {} },
    ),

  checkAllHealth: () =>
    request<{
      checked: number
      ok: number
      broken: number
      links: ShortLinkItem[]
    }>('/links/check-health', { method: 'POST', body: {} }),

  createLink: (payload: LinkSavePayload) =>
    request<{ link: ShortLinkItem }>('/links', {
      method: 'POST',
      body: payload,
    }),

  getLink: (id: string) =>
    request<{ link: ShortLinkItem; history: TargetHistoryItem[] }>(
      `/links/${encodeURIComponent(id)}`,
    ),

  updateLink: (id: string, payload: LinkSavePayload) =>
    request<{ link: ShortLinkItem; history: TargetHistoryItem[] }>(
      `/links/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: payload,
      },
    ),

  deleteLink: (id: string) =>
    request<{ ok: boolean }>(`/links/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  toggleLink: (id: string, enabled: boolean) =>
    request<{ link: ShortLinkItem }>(
      `/links/${encodeURIComponent(id)}/toggle`,
      {
        method: 'POST',
        body: { enabled },
      },
    ),

  getLinkAnalytics: (id: string, days = 14, excludeBots = false) =>
    request<AnalyticsData>(
      `/links/${encodeURIComponent(id)}/analytics?days=${days}${excludeBots ? '&excludeBots=1' : ''}`,
    ),

  getAnalyticsOverview: (days = 14, excludeBots = false) =>
    request<AnalyticsData>(
      `/analytics/overview?days=${days}${excludeBots ? '&excludeBots=1' : ''}`,
    ),

  uploadImage: async (file: File): Promise<{ url: string; filename: string }> => {
    const token = await getAuthToken()
    const formData = new FormData()
    formData.append('file', file)
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`
    const res = await fetch(`${BASE}/uploads`, {
      method: 'POST',
      headers,
      body: formData,
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      throw new ApiError(
        res.status,
        String(json.code ?? 'UPLOAD_FAILED'),
        String(json.message ?? 'Upload failed'),
      )
    }
    return {
      url: String(json.url ?? ''),
      filename: String(json.filename ?? file.name),
    }
  },

  downloadCsv: async (linkId?: string, excludeBots = false): Promise<void> => {
    const token = await getAuthToken()
    const qs = excludeBots ? '?excludeBots=1' : ''
    const path = linkId
      ? `${BASE}/links/${encodeURIComponent(linkId)}/export.csv${qs}`
      : `${BASE}/analytics/export.csv${qs}`
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`
    const res = await fetch(path, { headers })
    if (!res.ok) {
      throw new ApiError(res.status, 'EXPORT_FAILED', `HTTP ${res.status}`)
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = linkId
      ? `shortlinks-${linkId}-clicks.csv`
      : 'shortlinks-analytics.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },

  getPublicLink: (code: string, search = '') => {
    const qs = new URLSearchParams(search)
    const forward = new URLSearchParams()
    for (const k of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'preview',
    ]) {
      const v = qs.get(k)
      if (v) forward.set(k, v)
    }
    const suffix = forward.toString() ? `?${forward.toString()}` : ''
    return request<PublicLinkView>(
      `/public/links/${encodeURIComponent(code)}${suffix}`,
      { auth: false },
    )
  },

  verifyPublicPasscode: (code: string, passcode: string, search = '') => {
    const qs = new URLSearchParams(search)
    const forward = new URLSearchParams()
    for (const k of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
    ]) {
      const v = qs.get(k)
      if (v) forward.set(k, v)
    }
    const suffix = forward.toString() ? `?${forward.toString()}` : ''
    return request<PublicLinkView>(
      `/public/links/${encodeURIComponent(code)}/verify${suffix}`,
      {
        method: 'POST',
        body: { passcode },
        auth: false,
      },
    )
  },
}
