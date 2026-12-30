import { getAuthToken } from './host'
import type {
  AlertEvaluation,
  AlertRule,
  CohortResult,
  ErasureJob,
  EventRecord,
  EventSpec,
  FunnelRunResult,
  FunnelSpec,
  ImportRun,
  IngestHealthSummary,
  IngestResult,
  ReportGrant,
  SavedView,
  Site,
  SiteMember,
  SiteSummary,
  User,
} from './types'

const BASE = '/apps/analytics'

async function req<T>(
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (auth) {
    const token = await getAuthToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  const resp = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  })
  const text = await resp.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!resp.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${resp.status}`
    const err = new Error(msg) as Error & { status?: number; payload?: unknown }
    err.status = resp.status
    err.payload = data
    throw err
  }
  return data as T
}

export const api = {
  getMe: () => req<{ user: User; version: string; siteCount: number }>('/api/me'),

  listSites: () => req<{ sites: Site[] }>('/api/sites'),
  createSite: (payload: Partial<Site>) =>
    req<Site>('/api/sites', { method: 'POST', body: JSON.stringify(payload) }),
  updateSite: (siteId: string, payload: Partial<Site>) =>
    req<Site>(`/api/sites/${encodeURIComponent(siteId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteSite: (siteId: string) =>
    req<{ deleted: boolean }>(`/api/sites/${encodeURIComponent(siteId)}`, {
      method: 'DELETE',
    }),
  replaceMembers: (siteId: string, members: SiteMember[]) =>
    req<{ members: SiteMember[] }>(
      `/api/sites/${encodeURIComponent(siteId)}/members`,
      { method: 'PUT', body: JSON.stringify({ members }) },
    ),

  getSummary: (siteId: string, from: string, to: string, suppress: boolean) =>
    req<SiteSummary>(
      `/api/sites/${encodeURIComponent(siteId)}/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&suppress=${suppress ? 'true' : 'false'}`,
    ),

  getEvents: (siteId: string, from: string, to: string, eventName = '') =>
    req<{ specs: EventSpec[]; recent: EventRecord[] }>(
      `/api/sites/${encodeURIComponent(siteId)}/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&eventName=${encodeURIComponent(eventName)}&limit=80`,
    ),
  createEventSpec: (siteId: string, spec: Partial<EventSpec>) =>
    req<EventSpec>(`/api/sites/${encodeURIComponent(siteId)}/event-specs`, {
      method: 'POST',
      body: JSON.stringify(spec),
    }),
  updateEventSpec: (siteId: string, specId: string, spec: Partial<EventSpec>) =>
    req<EventSpec>(
      `/api/sites/${encodeURIComponent(siteId)}/event-specs/${encodeURIComponent(specId)}`,
      { method: 'PATCH', body: JSON.stringify(spec) },
    ),
  deleteEventSpec: (siteId: string, specId: string) =>
    req<{ deleted: boolean }>(
      `/api/sites/${encodeURIComponent(siteId)}/event-specs/${encodeURIComponent(specId)}`,
      { method: 'DELETE' },
    ),

  getIngestHealth: (siteId: string, from: string, to: string) =>
    req<IngestHealthSummary>(
      `/api/sites/${encodeURIComponent(siteId)}/ingest-health?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  sendDebugEvent: (
    siteId: string,
    body: {
      payload: Record<string, unknown>
      userAgent?: string
      originHost?: string
    },
  ) =>
    req<IngestResult>(
      `/api/sites/${encodeURIComponent(siteId)}/debug/send-event`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  listFunnels: (siteId: string) =>
    req<{ funnels: FunnelSpec[] }>(`/api/sites/${encodeURIComponent(siteId)}/funnels`),
  createFunnel: (siteId: string, funnel: Partial<FunnelSpec>) =>
    req<FunnelSpec>(`/api/sites/${encodeURIComponent(siteId)}/funnels`, {
      method: 'POST',
      body: JSON.stringify(funnel),
    }),
  updateFunnel: (siteId: string, funnelId: string, funnel: Partial<FunnelSpec>) =>
    req<FunnelSpec>(
      `/api/sites/${encodeURIComponent(siteId)}/funnels/${encodeURIComponent(funnelId)}`,
      { method: 'PATCH', body: JSON.stringify(funnel) },
    ),
  deleteFunnel: (siteId: string, funnelId: string) =>
    req<{ deleted: boolean }>(
      `/api/sites/${encodeURIComponent(siteId)}/funnels/${encodeURIComponent(funnelId)}`,
      { method: 'DELETE' },
    ),
  runFunnel: (
    siteId: string,
    funnelId: string,
    from: string,
    to: string,
    suppress: boolean,
  ) =>
    req<FunnelRunResult>(
      `/api/sites/${encodeURIComponent(siteId)}/funnels/${encodeURIComponent(funnelId)}/run?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&suppress=${suppress ? 'true' : 'false'}`,
    ),

  getCohorts: (siteId: string, from: string, to: string, suppress: boolean) =>
    req<CohortResult>(
      `/api/sites/${encodeURIComponent(siteId)}/cohorts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&suppress=${suppress ? 'true' : 'false'}`,
    ),

  listShares: (siteId: string) =>
    req<{ shares: ReportGrant[] }>(`/api/sites/${encodeURIComponent(siteId)}/shares`),
  createShare: (
    siteId: string,
    body: {
      title: string
      dateFrom: string
      dateTo: string
      funnelId?: string
      includeCohort?: boolean
      expiresInDays?: number
      passcode?: string
      maxViews?: number
    },
  ) =>
    req<ReportGrant>(`/api/sites/${encodeURIComponent(siteId)}/shares`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revokeShare: (siteId: string, grantId: string) =>
    req<{ revoked: boolean }>(
      `/api/sites/${encodeURIComponent(siteId)}/shares/${encodeURIComponent(grantId)}/revoke`,
      { method: 'POST' },
    ),

  listAlerts: (siteId: string) =>
    req<{ alerts: AlertRule[] }>(`/api/sites/${encodeURIComponent(siteId)}/alerts`),
  createAlert: (siteId: string, rule: Partial<AlertRule>) =>
    req<AlertRule>(`/api/sites/${encodeURIComponent(siteId)}/alerts`, {
      method: 'POST',
      body: JSON.stringify(rule),
    }),
  updateAlert: (siteId: string, alertId: string, rule: Partial<AlertRule>) =>
    req<AlertRule>(
      `/api/sites/${encodeURIComponent(siteId)}/alerts/${encodeURIComponent(alertId)}`,
      { method: 'PATCH', body: JSON.stringify(rule) },
    ),
  deleteAlert: (siteId: string, alertId: string) =>
    req<{ deleted: boolean }>(
      `/api/sites/${encodeURIComponent(siteId)}/alerts/${encodeURIComponent(alertId)}`,
      { method: 'DELETE' },
    ),
  evaluateAlert: (siteId: string, alertId: string) =>
    req<AlertEvaluation>(
      `/api/sites/${encodeURIComponent(siteId)}/alerts/${encodeURIComponent(alertId)}/evaluate`,
      { method: 'POST' },
    ),

  listImports: (siteId: string) =>
    req<{ runs: ImportRun[] }>(
      `/api/sites/${encodeURIComponent(siteId)}/historical-imports`,
    ),
  importHistoricalCSV: (
    siteId: string,
    body: { filename: string; csv: string; dryRun: boolean },
  ) =>
    req<ImportRun>(
      `/api/sites/${encodeURIComponent(siteId)}/historical-imports`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  listErasures: (siteId: string) =>
    req<{ jobs: ErasureJob[] }>(`/api/sites/${encodeURIComponent(siteId)}/erasure`),
  eraseVisitor: (siteId: string, visitorId: string) =>
    req<ErasureJob>(`/api/sites/${encodeURIComponent(siteId)}/erasure`, {
      method: 'POST',
      body: JSON.stringify({ visitorId }),
    }),

  listViews: (siteId: string) =>
    req<{ views: SavedView[] }>(`/api/sites/${encodeURIComponent(siteId)}/views`),
  createView: (siteId: string, view: Partial<SavedView>) =>
    req<SavedView>(`/api/sites/${encodeURIComponent(siteId)}/views`, {
      method: 'POST',
      body: JSON.stringify(view),
    }),
  deleteView: (siteId: string, viewId: string) =>
    req<{ deleted: boolean }>(
      `/api/sites/${encodeURIComponent(siteId)}/views/${encodeURIComponent(viewId)}`,
      { method: 'DELETE' },
    ),

  sendWeeklyDigest: (
    siteId: string,
    body: { dialogId: number; dateFrom: string; dateTo: string },
  ) =>
    req<{ sent: boolean; dialogId: number; markdown: string }>(
      `/api/sites/${encodeURIComponent(siteId)}/notify/weekly-digest`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  downloadChannelsCSV: async (
    siteId: string,
    from: string,
    to: string,
    suppress: boolean,
  ) => {
    const token = await getAuthToken()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const resp = await fetch(
      `${BASE}/api/sites/${encodeURIComponent(siteId)}/export/channels.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&suppress=${suppress ? 'true' : 'false'}`,
      { headers },
    )
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const blob = await resp.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `analytics-channels-${to}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },

  // Public share API (no auth token)
  getPublicShare: (token: string, passcode = '') =>
    req<ReportGrant>(
      `/api/public/shares/${encodeURIComponent(token)}`,
      passcode ? { headers: { 'X-Share-Passcode': passcode } } : {},
      false,
    ),
  publicShareCSVUrl: (token: string, passcode = '') =>
    `${BASE}/api/public/shares/${encodeURIComponent(token)}/export.csv${passcode ? `?passcode=${encodeURIComponent(passcode)}` : ''}`,
}
