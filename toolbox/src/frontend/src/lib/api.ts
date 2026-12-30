import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuthUser,
  PresetRecord,
  SnippetDetail,
  SnippetSummary,
  ToolUsageStat,
  UserPreferences,
} from '@/lib/types'

const BASE_API = `${import.meta.env.BASE_URL.replace(/\/+$/, '')}/api`

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiRequest<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    requireAuth?: boolean
    retried?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options?.requireAuth !== false) {
    const token = await getAppTokenSafe()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }
  const res = await fetch(`${BASE_API}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  if (res.status === 401 && !options?.retried && options?.requireAuth !== false) {
    invalidateAppTokenCache()
    const fresh = await getAppTokenSafe()
    if (fresh) {
      return apiRequest<T>(path, { ...options, retried: true })
    }
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data?.code === 'string' ? data.code : 'REQUEST_FAILED',
      typeof data?.message === 'string'
        ? data.message
        : typeof data?.error === 'string'
          ? data.error
          : `HTTP ${res.status}`,
    )
  }
  return data as T
}

export async function fetchMe(): Promise<{
  user: AuthUser
  preferences: UserPreferences
  version: string
}> {
  return apiRequest('/me')
}

export async function updatePreferences(payload: {
  favorites?: Array<string>
  pinned?: Array<string>
  recent?: Array<string>
}): Promise<{ preferences: UserPreferences }> {
  return apiRequest('/preferences', { method: 'PUT', body: payload })
}

export async function recordRecentTool(
  toolId: string,
): Promise<{ preferences: UserPreferences }> {
  return apiRequest('/preferences/recent', {
    method: 'POST',
    body: { toolId },
  })
}

export async function listPresets(params?: {
  toolId?: string
  scope?: 'all' | 'mine' | 'team'
  q?: string
}): Promise<{ items: Array<PresetRecord> }> {
  const qs = new URLSearchParams()
  if (params?.toolId) qs.set('toolId', params.toolId)
  if (params?.scope && params.scope !== 'all') qs.set('scope', params.scope)
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest(`/presets${suffix}`)
}

export async function createPreset(payload: {
  toolId: string
  name: string
  description: string
  visibility: 'private' | 'team'
  tags: Array<string>
  payload: Record<string, unknown>
}): Promise<{ preset: PresetRecord }> {
  return apiRequest('/presets', { method: 'POST', body: payload })
}

export async function updatePreset(
  id: string,
  payload: {
    name?: string
    description?: string
    visibility?: 'private' | 'team'
    tags?: Array<string>
    payload?: Record<string, unknown>
  },
): Promise<{ preset: PresetRecord }> {
  return apiRequest(`/presets/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  })
}

export async function deletePreset(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/presets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function listSnippets(params?: {
  scope?: 'all' | 'mine' | 'team' | 'public'
  q?: string
}): Promise<{ items: Array<SnippetSummary> }> {
  const qs = new URLSearchParams()
  if (params?.scope && params.scope !== 'all') qs.set('scope', params.scope)
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest(`/snippets${suffix}`)
}

export async function createSnippet(payload: {
  title: string
  content: string
  language: string
  toolId?: string
  visibility: 'team' | 'public'
  expiresIn: '1h' | '24h' | '7d' | '30d'
  burnAfterRead: boolean
}): Promise<{ snippet: SnippetDetail }> {
  return apiRequest('/snippets', { method: 'POST', body: payload })
}

export async function getSnippet(id: string): Promise<{ snippet: SnippetDetail }> {
  return apiRequest(`/snippets/${encodeURIComponent(id)}`)
}

export async function revealSnippet(
  id: string,
): Promise<{ snippet: SnippetDetail; burned: boolean }> {
  return apiRequest(`/snippets/${encodeURIComponent(id)}/reveal`, {
    method: 'POST',
  })
}

export async function deleteSnippet(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/snippets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function getPublicSnippet(
  token: string,
): Promise<{ snippet: SnippetDetail }> {
  return apiRequest(`/public/snippets/${encodeURIComponent(token)}`, {
    requireAuth: false,
  })
}

export async function revealPublicSnippet(
  token: string,
): Promise<{ snippet: SnippetDetail; burned: boolean }> {
  return apiRequest(`/public/snippets/${encodeURIComponent(token)}/reveal`, {
    method: 'POST',
    requireAuth: false,
  })
}

export async function recordToolUsage(
  toolId: string,
): Promise<{ stat: ToolUsageStat }> {
  return apiRequest(`/stats/tools/${encodeURIComponent(toolId)}/use`, {
    method: 'POST',
  })
}

export async function fetchPopularTools(
  limit = 8,
): Promise<{ items: Array<ToolUsageStat> }> {
  return apiRequest(`/stats/popular?limit=${encodeURIComponent(String(limit))}`)
}
