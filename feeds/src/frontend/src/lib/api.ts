import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AnalyticsResponse,
  Channel,
  ClusterAttribution,
  DashboardSummary,
  Department,
  DigestRun,
  Entry,
  EntryListResponse,
  FetchOutcome,
  FilterRule,
  MeResponse,
  OPMLPreviewResult,
  PreflightResult,
  PublicSharePayload,
  RulePreviewResult,
  ShareGrant,
  Source,
} from '@/lib/types'

const BASE_PREFIX = '/apps/feeds'

export function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`
  return `${BASE_PREFIX}${clean}`
}

async function request<T>(
  path: string,
  options: RequestInit & { public?: boolean } = {},
  retry401 = true,
): Promise<T> {
  const headers = new Headers(options.headers || {})
  if (!options.public) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const resp = await fetch(apiUrl(path), {
    ...options,
    headers,
  })

  if (resp.status === 401 && retry401 && !options.public) {
    invalidateAppTokenCache()
    return request<T>(path, options, false)
  }

  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`
    try {
      const data = (await resp.json()) as { message?: string; error?: string }
      msg = data.message || data.error || msg
    } catch {
      // ignore
    }
    throw new Error(msg)
  }

  const ct = resp.headers.get('content-type') || ''
  if (ct.includes('application/json')) {
    return (await resp.json()) as T
  }
  return (await resp.text()) as unknown as T
}

export const api = {
  getMe: () => request<MeResponse>('/api/me'),
  getDepartments: () =>
    request<{ departments: Department[] }>('/api/departments').then(
      (r) => r.departments,
    ),
  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  // Channels
  listChannels: () =>
    request<{ channels: Channel[] }>('/api/channels').then((r) => r.channels),
  createChannel: (body: Record<string, unknown>) =>
    request<Channel>('/api/channels', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateChannel: (id: string, body: Record<string, unknown>) =>
    request<Channel>(`/api/channels/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  cloneChannel: (id: string, name: string) =>
    request<Channel>(`/api/channels/${id}/clone`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteChannel: (id: string) =>
    request<{ deleted: boolean }>(`/api/channels/${id}`, { method: 'DELETE' }),

  // Sources
  listSources: (params?: { channel_id?: string; status?: string }) => {
    const sp = new URLSearchParams()
    if (params?.channel_id) sp.set('channel_id', params.channel_id)
    if (params?.status) sp.set('status', params.status)
    const qs = sp.toString() ? `?${sp.toString()}` : ''
    return request<{ sources: Source[] }>(`/api/sources${qs}`).then(
      (r) => r.sources,
    )
  },
  createSource: (body: Record<string, unknown>) =>
    request<Source>('/api/sources', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSource: (id: string, body: Record<string, unknown>) =>
    request<Source>(`/api/sources/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteSource: (id: string) =>
    request<{ deleted: boolean }>(`/api/sources/${id}`, { method: 'DELETE' }),
  preflightSource: (feed_url: string) =>
    request<PreflightResult>('/api/sources/preflight', {
      method: 'POST',
      body: JSON.stringify({ feed_url }),
    }),
  fetchSource: (id: string) =>
    request<FetchOutcome>(`/api/sources/${id}/fetch`, { method: 'POST' }),
  retestSource: (id: string) =>
    request<FetchOutcome>(`/api/sources/${id}/retest`, { method: 'POST' }),
  batchSources: (body: {
    source_ids: string[]
    action: 'enable' | 'pause' | 'move' | 'delete'
    target_channel_id?: string
  }) =>
    request<{ succeeded: string[]; failed: Record<string, string> }>(
      '/api/sources/batch',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  // OPML
  previewOPML: (channel_id: string, opml: string) =>
    request<OPMLPreviewResult>('/api/opml/preview', {
      method: 'POST',
      body: JSON.stringify({ channel_id, opml }),
    }),
  importOPML: (channel_id: string, scope: string, opml: string) =>
    request<{
      added: number
      skipped: number
      errors: number
      error_list: string[]
    }>('/api/opml/import', {
      method: 'POST',
      body: JSON.stringify({ channel_id, scope, opml }),
    }),
  exportOPMLBlob: async (channel_id?: string, includePrivate = false) => {
    const sp = new URLSearchParams()
    if (channel_id && channel_id !== 'all') sp.set('channel_id', channel_id)
    if (includePrivate) sp.set('include_private', '1')
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const resp = await fetch(
      apiUrl(`/api/opml/export${sp.toString() ? `?${sp.toString()}` : ''}`),
      { headers },
    )
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return resp.blob()
  },

  // Entries & Triage
  listEntries: (params: Record<string, string | number | boolean | undefined>) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== false && v !== 'all') {
        sp.set(k, String(v))
      }
    }
    const qs = sp.toString() ? `?${sp.toString()}` : ''
    return request<EntryListResponse>(`/api/entries${qs}`)
  },
  getEntry: (id: string) => request<Entry>(`/api/entries/${id}`),
  getClusterSources: (clusterId: string) =>
    request<{ sources: ClusterAttribution[] }>(`/api/clusters/${clusterId}`).then(
      (r) => r.sources,
    ),
  setRead: (id: string, is_read: boolean) =>
    request<Entry>(`/api/entries/${id}/read`, {
      method: 'POST',
      body: JSON.stringify({ is_read }),
    }),
  setStar: (id: string, is_starred: boolean) =>
    request<Entry>(`/api/entries/${id}/star`, {
      method: 'POST',
      body: JSON.stringify({ is_starred }),
    }),
  setNote: (id: string, note: string) =>
    request<Entry>(`/api/entries/${id}/note`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  markAllRead: (body: {
    channel_id?: string
    source_id?: string
    before_date?: string
  }) =>
    request<{ marked_count: number }>('/api/entries/mark-all-read', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateTriage: (id: string, body: Record<string, unknown>) =>
    request<Entry>(`/api/entries/${id}/triage`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  linkTask: (id: string, task_id: number, task_name: string) =>
    request<Entry>(`/api/entries/${id}/link-task`, {
      method: 'POST',
      body: JSON.stringify({ task_id, task_name }),
    }),
  setPublicApproval: (
    id: string,
    approved: boolean,
    approved_title: string,
  ) =>
    request<Entry>(`/api/entries/${id}/public-approve`, {
      method: 'POST',
      body: JSON.stringify({ approved, approved_title }),
    }),
  exportCSVBlob: async (params: Record<string, string | undefined>) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') sp.set(k, v)
    }
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const resp = await fetch(
      apiUrl(`/api/entries/export.csv${sp.toString() ? `?${sp.toString()}` : ''}`),
      { headers },
    )
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return resp.blob()
  },

  // Rules
  listRules: (channel_id?: string) =>
    request<{ rules: FilterRule[] }>(
      `/api/rules${channel_id && channel_id !== 'all' ? `?channel_id=${channel_id}` : ''}`,
    ).then((r) => r.rules),
  createRule: (body: Record<string, unknown>) =>
    request<FilterRule>('/api/rules', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateRule: (id: string, body: Record<string, unknown>) =>
    request<FilterRule>(`/api/rules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteRule: (id: string) =>
    request<{ deleted: boolean }>(`/api/rules/${id}`, { method: 'DELETE' }),
  previewRule: (body: Record<string, unknown>) =>
    request<RulePreviewResult>('/api/rules/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Digests
  listDigests: (channel_id?: string) =>
    request<{ digests: DigestRun[] }>(
      `/api/digests${channel_id && channel_id !== 'all' ? `?channel_id=${channel_id}` : ''}`,
    ).then((r) => r.digests),
  draftDigest: (body: Record<string, unknown>) =>
    request<DigestRun>('/api/digests/draft', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateDigest: (id: string, body: Record<string, unknown>) =>
    request<DigestRun>(`/api/digests/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  sendDigest: (id: string, force = false) =>
    request<DigestRun>(`/api/digests/${id}/send`, {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),
  deleteDigest: (id: string) =>
    request<{ deleted: boolean }>(`/api/digests/${id}`, { method: 'DELETE' }),

  // Shares
  listShares: (channel_id?: string) =>
    request<{ shares: ShareGrant[] }>(
      `/api/shares${channel_id && channel_id !== 'all' ? `?channel_id=${channel_id}` : ''}`,
    ).then((r) => r.shares),
  createShare: (body: Record<string, unknown>) =>
    request<ShareGrant>('/api/shares', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revokeShare: (id: string) =>
    request<{ revoked: boolean }>(`/api/shares/${id}/revoke`, {
      method: 'POST',
    }),
  getPublicShare: (token: string) =>
    request<PublicSharePayload>(`/api/public/share/${encodeURIComponent(token)}`, {
      public: true,
    }),
  verifyPublicShare: (token: string, passcode: string) =>
    request<PublicSharePayload>(
      `/api/public/share/${encodeURIComponent(token)}/verify`,
      {
        public: true,
        method: 'POST',
        body: JSON.stringify({ passcode }),
      },
    ),

  // Analytics & Maintenance
  getAnalytics: () => request<AnalyticsResponse>('/api/analytics'),
  runCleanup: () =>
    request<{
      pruned_entries: number
      preserved_starred: number
      pruned_outbox: number
      retention_days: number
      ran_at: string
    }>('/api/maintenance/cleanup', { method: 'POST' }),
}
