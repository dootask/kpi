import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  CatalogItem,
  CatalogItemInput,
  CompanySettings,
  DashboardKpi,
  DooTaskProjectLite,
  MeResponse,
  PublicQuote,
  PublicQuoteResponse,
  Quote,
  SaveQuoteInput,
} from '@/lib/types'

const API_BASE = '/apps/quotes/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    token?: string | null
    publicRoute?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (!options?.publicRoute) {
    const tok =
      options?.token !== undefined ? options.token : await getAppTokenSafe()
    if (tok) {
      headers.Authorization = `Bearer ${tok}`
    }
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options?.publicRoute) {
    invalidateAppTokenCache()
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = {}
  }

  if (!res.ok) {
    const code = String(parsed.code || 'HTTP_ERROR')
    const message = String(
      parsed.message || parsed.error || `请求失败 (HTTP ${res.status})`,
    )
    throw new ApiError(res.status, code, message)
  }
  return parsed as T
}

export async function fetchMe(opts?: { token?: string | null }): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me', { token: opts?.token })
}

export async function fetchQuotes(
  params?: {
    docType?: string
    status?: string
    currency?: string
    scope?: string
    keyword?: string
    includeAllVersions?: boolean
  },
  opts?: { token?: string | null },
): Promise<{ items: Array<Quote>; kpi: DashboardKpi }> {
  const qs = new URLSearchParams()
  if (params?.docType && params.docType !== 'all') qs.set('docType', params.docType)
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.currency && params.currency !== 'all') qs.set('currency', params.currency)
  if (params?.scope && params.scope !== 'all') qs.set('scope', params.scope)
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  if (params?.includeAllVersions) qs.set('includeAllVersions', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<{ items: Array<Quote>; kpi: DashboardKpi }>(`/quotes${suffix}`, {
    token: opts?.token,
  })
}

export async function fetchQuoteDetail(id: string): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>(`/quotes/${encodeURIComponent(id)}`)
}

export async function createQuoteApi(
  input: SaveQuoteInput,
): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>('/quotes', { method: 'POST', body: input })
}

export async function updateQuoteApi(
  id: string,
  input: SaveQuoteInput,
): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>(`/quotes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: input,
  })
}

export async function deleteQuoteApi(id: string): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/quotes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function sendQuoteApi(
  id: string,
  payload?: {
    sharePasscode?: string
    shareExpiresAt?: number
    notifyUserIds?: Array<number>
    notifyDialogIds?: Array<number>
  },
): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>(`/quotes/${encodeURIComponent(id)}/send`, {
    method: 'POST',
    body: payload ?? {},
  })
}

export async function updateShareSettingsApi(
  id: string,
  payload: {
    sharePasscode: string
    shareExpiresAt: number
    regenerateToken?: boolean
  },
): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>(
    `/quotes/${encodeURIComponent(id)}/share-settings`,
    { method: 'POST', body: payload },
  )
}

export async function reviseQuoteApi(id: string): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>(`/quotes/${encodeURIComponent(id)}/revise`, {
    method: 'POST',
    body: {},
  })
}

export async function voidQuoteApi(
  id: string,
  reason?: string,
): Promise<{ quote: Quote }> {
  return apiFetch<{ quote: Quote }>(`/quotes/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    body: { reason: reason ?? '' },
  })
}

export async function fetchCatalog(params?: {
  category?: string
  keyword?: string
  activeOnly?: boolean
}): Promise<{ items: Array<CatalogItem> }> {
  const qs = new URLSearchParams()
  if (params?.category && params.category !== 'all') qs.set('category', params.category)
  if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
  if (params?.activeOnly) qs.set('activeOnly', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<{ items: Array<CatalogItem> }>(`/catalog${suffix}`)
}

export async function createCatalogItemApi(
  input: CatalogItemInput,
): Promise<{ item: CatalogItem }> {
  return apiFetch<{ item: CatalogItem }>('/catalog', {
    method: 'POST',
    body: input,
  })
}

export async function updateCatalogItemApi(
  id: string,
  input: CatalogItemInput,
): Promise<{ item: CatalogItem }> {
  return apiFetch<{ item: CatalogItem }>(`/catalog/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: input,
  })
}

export async function deleteCatalogItemApi(
  id: string,
): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/catalog/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function importCatalogApi(
  items: Array<CatalogItemInput>,
): Promise<{ imported: number }> {
  return apiFetch<{ imported: number }>('/catalog/import', {
    method: 'POST',
    body: { items },
  })
}

export async function fetchSettingsApi(): Promise<{ settings: CompanySettings }> {
  return apiFetch<{ settings: CompanySettings }>('/settings')
}

export async function updateSettingsApi(
  settings: CompanySettings,
): Promise<{ settings: CompanySettings }> {
  return apiFetch<{ settings: CompanySettings }>('/settings', {
    method: 'PUT',
    body: settings,
  })
}

export async function fetchProjectsApi(): Promise<{
  projects: Array<DooTaskProjectLite>
}> {
  return apiFetch<{ projects: Array<DooTaskProjectLite> }>('/projects')
}

export async function createExportApi(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ token: string; url: string; filename: string; expiresInSec: number }> {
  return apiFetch('/exports', { method: 'POST', body: payload })
}

/* Public Login-Free Customer Portal APIs */
export async function fetchPublicQuote(
  token: string,
  passcode?: string,
): Promise<PublicQuoteResponse> {
  const qs = passcode ? `?passcode=${encodeURIComponent(passcode)}` : ''
  return apiFetch<PublicQuoteResponse>(
    `/public/quotes/${encodeURIComponent(token)}${qs}`,
    { publicRoute: true },
  )
}

export async function confirmPublicQuote(
  token: string,
  payload: {
    passcode?: string
    confirmedByName: string
    confirmedByContact: string
    confirmedRemark: string
    signatureMode: 'handwritten' | 'stamp'
    signatureData: string
  },
): Promise<{ quote: PublicQuote; contentSha256: string }> {
  return apiFetch<{ quote: PublicQuote; contentSha256: string }>(
    `/public/quotes/${encodeURIComponent(token)}/confirm`,
    { method: 'POST', body: payload, publicRoute: true },
  )
}

export async function requestRevisionPublicQuote(
  token: string,
  payload: {
    passcode?: string
    requesterName: string
    comment: string
  },
): Promise<{ quote: PublicQuote }> {
  return apiFetch<{ quote: PublicQuote }>(
    `/public/quotes/${encodeURIComponent(token)}/request-revision`,
    { method: 'POST', body: payload, publicRoute: true },
  )
}
