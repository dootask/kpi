import { getAppTokenSafe, invalidateAppTokenCache } from '#/lib/dootask'
import type {
  BaselineRecord,
  BootstrapPayload,
  CascadeShiftItem,
  DepType,
  DependencyItem,
  GanttDataPayload,
  MilestoneItem,
  PublicSharePayload,
  ShareLinkItem,
  ViewTab,
  ZoomScale,
} from '#/lib/types'

const API_BASE = '/apps/gantt/api'

export class ApiError extends Error {
  status: number
  code: string
  data: Record<string, unknown>

  constructor(
    status: number,
    code: string,
    message: string,
    data: Record<string, unknown> = {},
  ) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    auth?: boolean
    headers?: Record<string, string>
  } = {},
): Promise<T> {
  const { method = 'GET', body, auth = true, headers = {} } = options

  async function doFetch(retried: boolean): Promise<T> {
    const reqHeaders: Record<string, string> = { ...headers }
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json'
    }
    if (auth) {
      const token = await getAppTokenSafe()
      if (token) {
        reqHeaders.Authorization = `Bearer ${token}`
      }
    }

    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })

    if (res.status === 401 && auth && !retried) {
      invalidateAppTokenCache()
      return doFetch(true)
    }

    const text = await res.text()
    let parsed: Record<string, unknown> = {}
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>
      } catch {
        parsed = { message: text }
      }
    }

    if (!res.ok) {
      const code = String(parsed.code || `HTTP_${res.status}`)
      const msg = String(
        parsed.message || parsed.error || `Request failed (${res.status})`,
      )
      throw new ApiError(res.status, code, msg, parsed)
    }
    return parsed as unknown as T
  }

  return doFetch(false)
}

export async function fetchBootstrap(): Promise<BootstrapPayload> {
  return requestJson<BootstrapPayload>('/bootstrap')
}

export async function saveProjectPreferences(params: {
  projectIds: Array<number>
  scale?: ZoomScale
  viewMode?: ViewTab
}): Promise<{ ok: boolean; selectedProjectIds: Array<number> }> {
  return requestJson('/preferences/projects', {
    method: 'PUT',
    body: params,
  })
}

export async function fetchGanttData(params: {
  projectIds: Array<number>
  baselineId?: string
  showCompleted?: boolean
  refresh?: boolean
}): Promise<GanttDataPayload> {
  const sp = new URLSearchParams()
  if (params.projectIds.length > 0) {
    sp.set('project_ids', params.projectIds.join(','))
  }
  if (params.baselineId) {
    sp.set('baseline_id', params.baselineId)
  }
  if (params.showCompleted) {
    sp.set('show_completed', '1')
  }
  if (params.refresh === false) {
    sp.set('refresh', '0')
  }
  const qs = sp.toString()
  return requestJson<GanttDataPayload>(`/gantt/data${qs ? `?${qs}` : ''}`)
}

export async function batchScheduleTasks(
  updates: Array<{
    taskId: number
    startAtMs: number
    endAtMs: number
    startStr: string
    endStr: string
  }>,
): Promise<{
  updatedCount: number
  failedCount: number
  results: Array<{
    taskId: number
    ok: boolean
    startAtMs: number
    endAtMs: number
    error: string
  }>
}> {
  return requestJson('/gantt/tasks/batch-schedule', {
    method: 'POST',
    body: { updates },
  })
}

export async function createDependency(params: {
  projectId: number
  predecessorTaskId: number
  successorTaskId: number
  depType: DepType
  lagDays?: number
}): Promise<{ dependency: DependencyItem }> {
  return requestJson('/dependencies', {
    method: 'POST',
    body: params,
  })
}

export async function deleteDependency(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/dependencies/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function computeCascadeShift(params: {
  projectIds: Array<number>
  anchorTaskId: number
  newStartAtMs: number
  newEndAtMs: number
  pendingOverrides?: Array<{
    taskId: number
    startAtMs: number
    endAtMs: number
  }>
}): Promise<{ shifts: Array<CascadeShiftItem>; count: number }> {
  return requestJson('/dependencies/cascade', {
    method: 'POST',
    body: params,
  })
}

export async function createMilestone(params: {
  projectId: number
  title: string
  targetDate: string
  status?: 'upcoming' | 'achieved' | 'delayed'
  color?: string
  note?: string
}): Promise<{ milestone: MilestoneItem }> {
  return requestJson('/milestones', {
    method: 'POST',
    body: params,
  })
}

export async function updateMilestone(
  id: string,
  params: {
    title?: string
    targetDate?: string
    status?: 'upcoming' | 'achieved' | 'delayed'
    color?: string
    note?: string
  },
): Promise<{ milestone: MilestoneItem }> {
  return requestJson(`/milestones/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: params,
  })
}

export async function deleteMilestone(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/milestones/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function createBaseline(params: {
  name: string
  note?: string
  projectIds: Array<number>
}): Promise<{ baseline: BaselineRecord }> {
  return requestJson('/baselines', {
    method: 'POST',
    body: params,
  })
}

export async function deleteBaseline(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/baselines/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function fetchShares(): Promise<{ shares: Array<ShareLinkItem> }> {
  return requestJson('/shares')
}

export async function createShare(params: {
  title: string
  projectIds: Array<number>
  baselineId?: string
  allowMemberView?: boolean
  expiresInDays?: number
  password?: string
}): Promise<{ share: ShareLinkItem }> {
  return requestJson('/shares', {
    method: 'POST',
    body: params,
  })
}

export async function deleteShare(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/shares/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function fetchPublicShare(
  token: string,
): Promise<PublicSharePayload> {
  return requestJson<PublicSharePayload>(
    `/public/shares/${encodeURIComponent(token)}`,
    { auth: false },
  )
}

export async function unlockPublicShare(
  token: string,
  password: string,
): Promise<PublicSharePayload> {
  return requestJson<PublicSharePayload>(
    `/public/shares/${encodeURIComponent(token)}/unlock`,
    {
      method: 'POST',
      auth: false,
      body: { password },
    },
  )
}

export async function createExportLink(params: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ token: string; downloadUrl: string; expiresInSec: number }> {
  return requestJson('/exports', {
    method: 'POST',
    body: params,
  })
}
