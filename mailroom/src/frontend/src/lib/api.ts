import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'

const API_BASE = '/apps/mailroom/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { idempotencyKey?: string; skipAuth?: boolean } = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (!init.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (init.idempotencyKey) {
    headers.set('Idempotency-Key', init.idempotencyKey)
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let res = await fetch(`${API_BASE}${path}`, { ...init, headers })

  if (res.status === 401 && !init.skipAuth) {
    invalidateAppTokenCache()
    const fresh = await getAppTokenSafe()
    if (fresh) {
      headers.set('Authorization', `Bearer ${fresh}`)
      res = await fetch(`${API_BASE}${path}`, { ...init, headers })
    }
  }

  if (!res.ok) {
    let code = 'ERROR'
    let msg = `请求失败 (${res.status})`
    try {
      const data = (await res.json()) as {
        code?: string
        message?: string
        error?: string
      }
      if (data.code) code = data.code
      if (data.message || data.error) msg = data.message || data.error || msg
    } catch {
      // ignore
    }
    throw new ApiError(res.status, code, msg)
  }

  const ct = res.headers.get('Content-Type') || ''
  if (ct.includes('application/json')) {
    return (await res.json()) as T
  }
  return (await res.text()) as unknown as T
}

export async function downloadAuthenticatedCsv(
  path: string,
  filename: string,
): Promise<void> {
  const token = await getAppTokenSafe()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(`${API_BASE}${path}`, { headers })
  if (!res.ok) {
    throw new ApiError(res.status, 'EXPORT_FAILED', `导出失败 (${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function fetchPhotoBlobUrl(photoId: string): Promise<string | null> {
  const token = await getAppTokenSafe()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(`${API_BASE}/photos/${encodeURIComponent(photoId)}`, {
    headers,
  })
  if (!res.ok) return null
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}
