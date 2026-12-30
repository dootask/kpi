import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'

const API_BASE = '/apps/leave/api'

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
  init: RequestInit = {},
  retryAuth = true,
): Promise<T> {
  const token = await getAppTokenSafe()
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
  if (resp.status === 401 && retryAuth) {
    invalidateAppTokenCache()
    return request<T>(path, init, false)
  }
  const text = await resp.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { message: text }
  }
  if (!resp.ok) {
    const obj = (parsed ?? {}) as { code?: string; message?: string; error?: string }
    throw new ApiError(
      resp.status,
      obj.code || 'API_ERROR',
      obj.message || obj.error || `HTTP ${resp.status}`,
    )
  }
  return parsed as T
}

export async function apiGet<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET' })
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: body !== undefined ? JSON.stringify(body) : '{}',
  })
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PATCH',
    body: body !== undefined ? JSON.stringify(body) : '{}',
  })
}

export async function apiDelete<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' })
}

export async function downloadCsvAuth(path: string, filename: string): Promise<void> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const resp = await fetch(`${API_BASE}${path}`, { headers })
  if (!resp.ok) throw new Error(`Export failed (${resp.status})`)
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
