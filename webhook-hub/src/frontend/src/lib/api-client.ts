import { getAppTokenSafe } from '#/lib/dootask'

const API_BASE = '/apps/webhook-hub/api'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  init?: RequestInit & { json?: unknown; token?: string | null },
): Promise<T> {
  const { json, token: explicitToken, ...fetchInit } = init ?? {}
  const token =
    init && 'token' in init ? (explicitToken ?? null) : await getAppTokenSafe()
  const headers = new Headers(fetchInit.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let body = fetchInit.body
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(json)
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...fetchInit,
    headers,
    body,
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string }).error || `请求失败 (${res.status})`,
      res.status,
      (data as { code?: string }).code,
    )
  }
  return data as T
}
