import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEvent,
  AuthUser,
  ClientFreshness,
  ClientToken,
  DashboardSummary,
  DiffEntry,
  EnvKey,
  EnvironmentInfo,
  EvaluationResult,
  FlagEnvState,
  FlagHitStat,
  FlagRecord,
  FlagTemplate,
  RevisionRecord,
  RolloutStep,
  SegmentRecord,
} from '@/lib/types'

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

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
  options: RequestInit = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(options.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
  })

  if (res.status === 401 && retry401) {
    invalidateAppTokenCache()
    return request<T>(path, options, false)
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
      errObj.error || 'http_error',
      errObj.message || `Request failed (${res.status})`,
    )
  }
  return data as T
}

export const api = {
  getMe(env: EnvKey) {
    return request<{
      user: AuthUser
      environments: EnvironmentInfo[]
      dashboard: DashboardSummary
      version: string
    }>(`/api/me?env=${encodeURIComponent(env)}`)
  },

  getDashboard(env: EnvKey) {
    return request<DashboardSummary>(`/api/dashboard?env=${encodeURIComponent(env)}`)
  },

  listFlags(params: {
    env: EnvKey
    q?: string
    status?: string
    type?: string
    cleanupSoon?: boolean
  }) {
    const sp = new URLSearchParams({ env: params.env })
    if (params.q) sp.set('q', params.q)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.type && params.type !== 'all') sp.set('type', params.type)
    if (params.cleanupSoon) sp.set('cleanupSoon', 'true')
    return request<{ envKey: EnvKey; total: number; flags: FlagRecord[] }>(
      `/api/flags?${sp.toString()}`,
    )
  },

  getFlag(key: string, env: EnvKey) {
    return request<{
      flag: FlagRecord
      revisions: RevisionRecord[]
      rollouts: RolloutStep[]
    }>(`/api/flags/${encodeURIComponent(key)}?env=${encodeURIComponent(env)}`)
  },

  createFlag(payload: Record<string, unknown>) {
    return request<{ flag: FlagRecord }>('/api/flags', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateFlagMeta(key: string, payload: Record<string, unknown>) {
    return request<{ flag: FlagRecord }>(
      `/api/flags/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },

  saveDraft(key: string, payload: Record<string, unknown>) {
    return request<{ published: boolean; revision?: RevisionRecord; flag: FlagRecord }>(
      `/api/flags/${encodeURIComponent(key)}/draft`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  submitFlagChange(key: string, payload: Record<string, unknown>) {
    return request<{ published: boolean; revision: RevisionRecord; flag: FlagRecord }>(
      `/api/flags/${encodeURIComponent(key)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  triggerKillSwitch(key: string, envKey: EnvKey, reason: string) {
    return request<{
      revision: RevisionRecord
      cancelledSteps: number
      flag: FlagRecord
    }>(`/api/flags/${encodeURIComponent(key)}/kill-switch`, {
      method: 'POST',
      body: JSON.stringify({ envKey, reason }),
    })
  },

  pauseFlag(key: string, envKey: EnvKey, reason: string) {
    return request<{ flag: FlagRecord }>(
      `/api/flags/${encodeURIComponent(key)}/pause`,
      {
        method: 'POST',
        body: JSON.stringify({ envKey, reason }),
      },
    )
  },

  rollbackFlag(key: string, envKey: EnvKey, targetRevision: number, reason: string) {
    return request<{ revision: RevisionRecord; flag: FlagRecord }>(
      `/api/flags/${encodeURIComponent(key)}/rollback`,
      {
        method: 'POST',
        body: JSON.stringify({ envKey, targetRevision, reason }),
      },
    )
  },

  archiveFlag(key: string) {
    return request<{ archived: boolean }>(
      `/api/flags/${encodeURIComponent(key)}/archive`,
      { method: 'POST' },
    )
  },

  copyEnv(key: string, sourceEnv: EnvKey, targetEnv: EnvKey) {
    return request<{ published: boolean; revision: RevisionRecord }>(
      `/api/flags/${encodeURIComponent(key)}/copy-env`,
      {
        method: 'POST',
        body: JSON.stringify({ sourceEnv, targetEnv }),
      },
    )
  },

  scheduleRollouts(
    key: string,
    envKey: EnvKey,
    steps: Array<{
      ruleId: string
      targetPercentage: number
      scheduledAt: string
      windowEndAt: string
    }>,
  ) {
    return request<{ rollouts: RolloutStep[] }>(
      `/api/flags/${encodeURIComponent(key)}/rollouts`,
      {
        method: 'POST',
        body: JSON.stringify({ envKey, steps }),
      },
    )
  },

  cancelRollout(id: string) {
    return request<{ cancelled: boolean }>(
      `/api/rollouts/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },

  simulateEvaluation(payload: {
    envKey: EnvKey
    flagKey: string
    subjectKey: string
    attributes?: Record<string, unknown>
    at?: string
    draft?: Partial<FlagEnvState>
  }) {
    return request<{ result: EvaluationResult; evalTime: string }>(
      '/api/evaluate/simulate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  listRevisions(env: EnvKey, flagKey = '', status = 'all') {
    const sp = new URLSearchParams({ env })
    if (flagKey) sp.set('flagKey', flagKey)
    if (status && status !== 'all') sp.set('status', status)
    return request<{ revisions: RevisionRecord[] }>(
      `/api/revisions?${sp.toString()}`,
    )
  },

  diffRevisions(env: EnvKey, flagKey: string, fromRev: number, toRev: number) {
    const sp = new URLSearchParams({
      env,
      flagKey,
      fromRev: String(fromRev),
      toRev: String(toRev),
    })
    return request<{
      fromRev: RevisionRecord
      toRev: RevisionRecord
      diff: DiffEntry[]
    }>(`/api/revisions/diff?${sp.toString()}`)
  },

  approveRevision(id: string, comment: string) {
    return request<{ revision: RevisionRecord }>(
      `/api/revisions/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ comment }),
      },
    )
  },

  rejectRevision(id: string, comment: string) {
    return request<{ revision: RevisionRecord }>(
      `/api/revisions/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify({ comment }),
      },
    )
  },

  listSegments(env: EnvKey) {
    return request<{ segments: SegmentRecord[] }>(
      `/api/segments?env=${encodeURIComponent(env)}`,
    )
  },

  saveSegment(seg: Partial<SegmentRecord> & { envKey: EnvKey; key: string; name: string }) {
    return request<{ segment: SegmentRecord }>('/api/segments', {
      method: 'POST',
      body: JSON.stringify(seg),
    })
  },

  deleteSegment(env: EnvKey, key: string) {
    return request<{ deleted: boolean }>(
      `/api/segments/${encodeURIComponent(key)}?env=${encodeURIComponent(env)}`,
      { method: 'DELETE' },
    )
  },

  listTemplates() {
    return request<{ templates: FlagTemplate[] }>('/api/templates')
  },

  listClientTokens(env: EnvKey) {
    return request<{ tokens: ClientToken[] }>(
      `/api/sdk/tokens?env=${encodeURIComponent(env)}`,
    )
  },

  createClientToken(payload: {
    envKey: EnvKey
    name: string
    scope: 'server_snapshot' | 'client_eval'
    allowedFlags?: string[]
  }) {
    return request<{ token: ClientToken }>('/api/sdk/tokens', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  revokeClientToken(id: string) {
    return request<{ revoked: boolean }>(
      `/api/sdk/tokens/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },

  getClientFreshness(env: EnvKey) {
    return request<{
      envKey: EnvKey
      clients: ClientFreshness[]
      hitStats: FlagHitStat[]
      cleanupFlags: FlagRecord[]
    }>(`/api/health/freshness?env=${encodeURIComponent(env)}`)
  },

  listAudit(env: EnvKey) {
    return request<{ events: AuditEvent[] }>(
      `/api/audit?env=${encodeURIComponent(env)}`,
    )
  },

  async downloadExport(kind: 'csv' | 'json', env: EnvKey): Promise<void> {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(
      `${BASE}/api/export/${kind}?env=${encodeURIComponent(env)}`,
      { headers },
    )
    if (!res.ok) throw new Error(`Export failed (${res.status})`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download =
      kind === 'csv' ? `flags-${env}.csv` : `flags-${env}-sanitized.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  },

  previewImport(payload: unknown) {
    return request<{
      envKey: string
      createCount: number
      updateCount: number
      segmentsCount: number
      errors: string[]
      valid: boolean
    }>('/api/import/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  applyImport(payload: unknown) {
    return request<{ created: number; updated: number; failed: string[] }>(
      '/api/import/apply',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },
}
