import { getAuthToken } from './host'
import type {
  ArtifactMap,
  DashboardSummary,
  HourlyBucket,
  IgnoreRule,
  Issue,
  IssueDetail,
  Project,
  QuotaStatus,
  Release,
  ReleaseCompareResult,
  RetentionRun,
  UserProfile,
} from './types'

const API_BASE = '/apps/errors/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const resp = await fetch(`${API_BASE}${path}`, {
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
    const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
    throw new ApiError(
      resp.status,
      String(obj.error || 'request_failed'),
      String(obj.message || resp.statusText || 'Request failed'),
    )
  }
  return data as T
}

export async function fetchMe(): Promise<{
  user: UserProfile
  version: string
  dashboard: DashboardSummary
}> {
  return request('/me')
}

export async function fetchDashboard(projectId?: string): Promise<DashboardSummary> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
  return request(`/dashboard${qs}`)
}

export async function fetchProjects(): Promise<Project[]> {
  const res = await request<{ projects: Project[] }>('/projects')
  return res.projects
}

export async function createProject(body: {
  slug: string
  name: string
  description?: string
  platform?: string
  environments?: string[]
  allowedOrigins?: string[]
  dailyQuota?: number
  sampleRatePerHour?: number
  sampleRetentionDays?: number
  hourlyRetentionDays?: number
  notifyDialogId?: number
  notifyDialogName?: string
}): Promise<{ project: Project; ingestKey: string }> {
  return request('/projects', { method: 'POST', body: JSON.stringify(body) })
}

export async function updateProject(
  id: string,
  body: Record<string, unknown>,
): Promise<{ project: Project }> {
  return request(`/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export async function rotateProjectKey(
  id: string,
): Promise<{ ingestKey: string; ingestKeyPrefix: string }> {
  return request(`/projects/${encodeURIComponent(id)}/rotate-key`, { method: 'POST' })
}

export interface ListIssuesParams {
  projectId?: string
  environment?: string
  status?: string
  priority?: string
  release?: string
  q?: string
  sort?: string
  limit?: number
  offset?: number
}

export async function fetchIssues(
  params: ListIssuesParams,
): Promise<{ issues: Issue[]; total: number }> {
  const sp = new URLSearchParams()
  if (params.projectId && params.projectId !== 'all') sp.set('projectId', params.projectId)
  if (params.environment && params.environment !== 'all') sp.set('environment', params.environment)
  if (params.status && params.status !== 'all') sp.set('status', params.status)
  if (params.priority && params.priority !== 'all') sp.set('priority', params.priority)
  if (params.release && params.release !== 'all') sp.set('release', params.release)
  if (params.q) sp.set('q', params.q)
  if (params.sort) sp.set('sort', params.sort)
  if (params.limit) sp.set('limit', String(params.limit))
  if (params.offset) sp.set('offset', String(params.offset))
  const qs = sp.toString()
  return request(`/issues${qs ? `?${qs}` : ''}`)
}

export async function exportIssuesCsvBlob(params: ListIssuesParams): Promise<Blob> {
  const sp = new URLSearchParams()
  if (params.projectId && params.projectId !== 'all') sp.set('projectId', params.projectId)
  if (params.environment && params.environment !== 'all') sp.set('environment', params.environment)
  if (params.status && params.status !== 'all') sp.set('status', params.status)
  if (params.priority && params.priority !== 'all') sp.set('priority', params.priority)
  if (params.release && params.release !== 'all') sp.set('release', params.release)
  if (params.q) sp.set('q', params.q)
  if (params.sort) sp.set('sort', params.sort)
  const token = await getAuthToken()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const resp = await fetch(`${API_BASE}/issues/export.csv?${sp.toString()}`, { headers })
  if (!resp.ok) throw new Error('CSV export failed')
  return resp.blob()
}

export async function fetchIssueDetail(issueId: string): Promise<IssueDetail> {
  return request(`/issues/${encodeURIComponent(issueId)}`)
}

export async function updateIssue(
  issueId: string,
  body: {
    status?: string
    priority?: string
    assigneeId?: number
    assigneeName?: string
    fixedReleaseVersion?: string
    snoozeHours?: number
    note?: string
  },
): Promise<{ issue: Issue }> {
  return request(`/issues/${encodeURIComponent(issueId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export async function mergeIssues(
  targetIssueId: string,
  sourceIssueIds: string[],
): Promise<{ issue: Issue }> {
  return request('/issues/merge', {
    method: 'POST',
    body: JSON.stringify({ targetIssueId, sourceIssueIds }),
  })
}

export async function splitIssue(issueId: string, fingerprint: string): Promise<{ issue: Issue }> {
  return request(`/issues/${encodeURIComponent(issueId)}/split`, {
    method: 'POST',
    body: JSON.stringify({ fingerprint }),
  })
}

export async function notifyIssueGroup(
  issueId: string,
  dialogId: number,
): Promise<{ sent: boolean; dialogId: number }> {
  return request(`/issues/${encodeURIComponent(issueId)}/notify`, {
    method: 'POST',
    body: JSON.stringify({ dialogId }),
  })
}

export async function fetchProjectTrends(params: {
  projectId: string
  environment?: string
  hours: number
}): Promise<{
  projectId: string
  hours: number
  buckets: HourlyBucket[]
  releases: Release[]
  topIssues: Issue[]
  quota: QuotaStatus | null
}> {
  const sp = new URLSearchParams({
    projectId: params.projectId,
    hours: String(params.hours),
  })
  if (params.environment && params.environment !== 'all') sp.set('environment', params.environment)
  return request(`/trends?${sp.toString()}`)
}

export async function fetchReleases(projectId: string): Promise<Release[]> {
  const res = await request<{ releases: Release[] }>(
    `/releases?projectId=${encodeURIComponent(projectId)}`,
  )
  return res.releases
}

export async function createRelease(body: {
  projectId: string
  version: string
  environment?: string
  artifactId?: string
  commitSha?: string
  notes?: string
}): Promise<{ release: Release }> {
  return request('/releases', { method: 'POST', body: JSON.stringify(body) })
}

export async function compareReleases(
  projectId: string,
  from: string,
  to: string,
): Promise<ReleaseCompareResult> {
  const sp = new URLSearchParams({ projectId, from, to })
  return request(`/releases/compare?${sp.toString()}`)
}

export async function fetchSourceMaps(
  projectId: string,
  releaseVersion?: string,
): Promise<ArtifactMap[]> {
  const sp = new URLSearchParams({ projectId })
  if (releaseVersion && releaseVersion !== 'all') sp.set('releaseVersion', releaseVersion)
  const res = await request<{ sourcemaps: ArtifactMap[] }>(`/sourcemaps?${sp.toString()}`)
  return res.sourcemaps
}

export async function uploadSourceMap(body: {
  projectId: string
  releaseVersion: string
  artifactName?: string
  minifiedFile: string
  sourceMapJson: string
}): Promise<{ sourcemap: ArtifactMap }> {
  return request('/sourcemaps', { method: 'POST', body: JSON.stringify(body) })
}

export async function deleteSourceMap(id: string): Promise<void> {
  await request(`/sourcemaps/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchIgnoreRules(projectId: string): Promise<IgnoreRule[]> {
  const res = await request<{ rules: IgnoreRule[] }>(
    `/ignore-rules?projectId=${encodeURIComponent(projectId)}`,
  )
  return res.rules
}

export async function createIgnoreRule(body: {
  projectId: string
  name: string
  matchField: string
  pattern: string
}): Promise<{ rule: IgnoreRule }> {
  return request('/ignore-rules', { method: 'POST', body: JSON.stringify(body) })
}

export async function toggleIgnoreRule(id: string, enabled: boolean): Promise<void> {
  await request(`/ignore-rules/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  })
}

export async function deleteIgnoreRule(id: string): Promise<void> {
  await request(`/ignore-rules/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchQuotaStatus(projectId: string): Promise<QuotaStatus> {
  return request(`/setup/quota?projectId=${encodeURIComponent(projectId)}`)
}

export async function sendSelfTestEvent(body: {
  projectId: string
  environment?: string
  release?: string
}): Promise<{ status: string; eventId: string; issueId: string; shortCode: string }> {
  return request('/setup/test-event', { method: 'POST', body: JSON.stringify(body) })
}

export async function importEventsBatch(
  projectId: string,
  events: unknown[],
): Promise<{
  total: number
  accepted: number
  deduped: number
  ignored: number
  failed: number
  firstError?: string
}> {
  return request('/setup/import-batch', {
    method: 'POST',
    body: JSON.stringify({ projectId, events }),
  })
}

export async function runRetentionCleanup(body: {
  projectId: string
  purgeAllSamples?: boolean
  sampleRetentionDays?: number
  hourlyRetentionDays?: number
}): Promise<{ run: RetentionRun }> {
  return request('/setup/cleanup', { method: 'POST', body: JSON.stringify(body) })
}
