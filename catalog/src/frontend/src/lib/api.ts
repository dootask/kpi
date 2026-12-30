import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AttributeDef,
  Category,
  ChannelExport,
  ChannelReceipt,
  ChannelRuleVersion,
  DashboardSummary,
  DuplicateCandidate,
  GapItem,
  ImportRun,
  MeUser,
  Product,
  ProductDetail,
  ProductLocale,
  ProductMedia,
  ProductRevision,
  ProductShare,
  PublicProductView,
  SKU,
  SpecAxis,
  Template,
  ValidationResult,
  VariantPreviewResponse,
} from '@/lib/types'

const BASE = '/apps/catalog'

export class ApiError extends Error {
  status: number
  code: string
  details?: unknown
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    idempotencyKey?: string
    isPublic?: boolean
  } = {},
  retry401 = true,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (!options.isPublic) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey
  }
  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  })
  if (res.status === 401 && retry401 && !options.isPublic) {
    invalidateAppTokenCache()
    return request<T>(path, options, false)
  }
  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { message: text }
    }
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code || 'request_failed'),
      String(parsed.message || `HTTP ${res.status}`),
      parsed.details,
    )
  }
  return parsed as unknown as T
}

export async function fetchAuthorizedBlobUrl(url: string): Promise<string> {
  const token = await getAppTokenSafe()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`)
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}

export const api = {
  getMe: () => request<{ user: MeUser; default_locale: string; version: string }>('/api/me'),
  getDashboard: () => request<DashboardSummary>('/api/dashboard'),
  listCategories: () => request<{ items: Category[] }>('/api/categories'),
  createCategory: (body: { code: string; name: string; name_en: string; parent_id: string }) =>
    request<Category>('/api/categories', { method: 'POST', body }),

  listAttributes: () => request<{ items: AttributeDef[] }>('/api/attributes'),
  createAttribute: (body: {
    code: string
    name: string
    name_en: string
    type: string
    unit: string
    enum_options?: string[]
    scale?: number
    is_localizable?: boolean
    migration_confirm?: boolean
  }) => request<AttributeDef>('/api/attributes', { method: 'POST', body }),

  listProducts: (params?: {
    category_id?: string
    status?: string
    missing_only?: boolean
    q?: string
  }) => {
    const sp = new URLSearchParams()
    if (params?.category_id && params.category_id !== 'all') sp.set('category_id', params.category_id)
    if (params?.status && params.status !== 'all') sp.set('status', params.status)
    if (params?.missing_only) sp.set('missing_only', 'true')
    if (params?.q?.trim()) sp.set('q', params.q.trim())
    const qs = sp.toString()
    return request<{ items: Product[]; as_of: string }>(`/api/products${qs ? `?${qs}` : ''}`)
  },

  getProduct: (id: string, previewLocale?: string) =>
    request<ProductDetail>(
      `/api/products/${encodeURIComponent(id)}${previewLocale ? `?preview_locale=${encodeURIComponent(previewLocale)}` : ''}`,
    ),

  createProductDraft: (body: {
    code: string
    style_code: string
    title: string
    brand: string
    category_id: string
    owner_id?: number
    owner_name?: string
    internal_cost_cents?: number
    procurement_note?: string
  }) => request<Product>('/api/products', { method: 'POST', body }),

  updateProductDraft: (
    id: string,
    body: {
      expected_version?: number
      title?: string
      style_code?: string
      brand?: string
      category_id?: string
      internal_cost_cents?: number
      procurement_note?: string
      values?: Array<{ attr_code: string; locale: string; value: unknown; sku_id?: string }>
    },
  ) => request<ProductDetail>(`/api/products/${encodeURIComponent(id)}`, { method: 'PATCH', body }),

  previewVariants: (
    productId: string,
    body: { axes: SpecAxis[]; sku_code_base?: string; exclude_keys?: string[] },
  ) =>
    request<VariantPreviewResponse>(`/api/products/${encodeURIComponent(productId)}/variants/preview`, {
      method: 'POST',
      body,
    }),

  commitVariants: (
    productId: string,
    body: { axes: SpecAxis[]; sku_code_base?: string; exclude_keys?: string[] },
  ) =>
    request<{ items: SKU[] }>(`/api/products/${encodeURIComponent(productId)}/variants`, {
      method: 'POST',
      body,
    }),

  saveLocaleDraft: (
    productId: string,
    locale: string,
    body: {
      title: string
      subtitle: string
      description_html: string
      translation_status: string
      sku_values?: Array<{ sku_id: string; attr_code: string; value: unknown }>
    },
  ) =>
    request<ProductLocale>(
      `/api/products/${encodeURIComponent(productId)}/locales/${encodeURIComponent(locale)}`,
      { method: 'PUT', body },
    ),

  uploadFile: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<{ id: string; orig_name: string; width: number; height: number; sha256: string }>(
      '/api/files',
      { method: 'POST', body: fd },
    )
  },

  assignMedia: (
    productId: string,
    items: Array<{
      sku_id?: string
      file_id?: string
      external_asset_ref?: string
      asset_version?: string
      usage: string
      locale?: string
      position?: number
      alt_text?: string
      license_status?: string
      license_expires_at?: string
      license_holder?: string
    }>,
    replace = false,
  ) =>
    request<{ items: ProductMedia[] }>(`/api/products/${encodeURIComponent(productId)}/media`, {
      method: 'PUT',
      body: { items, replace },
    }),

  validateProduct: (productId: string, channelCode: string) =>
    request<ValidationResult>(`/api/products/${encodeURIComponent(productId)}/validate`, {
      method: 'POST',
      body: { channel_code: channelCode },
    }),

  submitRevision: (productId: string, note: string) =>
    request<ProductRevision>(`/api/products/${encodeURIComponent(productId)}/submit`, {
      method: 'POST',
      body: { note },
    }),

  reviewRevision: (revId: string, decision: 'approve' | 'return', note: string) =>
    request<ProductRevision>(`/api/product-revisions/${encodeURIComponent(revId)}/review`, {
      method: 'POST',
      body: { decision, note },
    }),

  publishRevision: (revId: string, expectedVersion?: number) =>
    request<ProductRevision>(`/api/product-revisions/${encodeURIComponent(revId)}/publish`, {
      method: 'POST',
      body: { expected_version: expectedVersion ?? 0 },
    }),

  archiveProduct: (productId: string, reason: string) =>
    request<Product>(`/api/products/${encodeURIComponent(productId)}/archive`, {
      method: 'POST',
      body: { reason },
    }),

  linkProductTask: (productId: string, taskId: number, taskName: string) =>
    request(`/api/products/${encodeURIComponent(productId)}/tasks`, {
      method: 'POST',
      body: { task_id: taskId, task_name: taskName },
    }),

  listGaps: (channelCode?: string) =>
    request<{ items: GapItem[] }>(
      `/api/gaps${channelCode && channelCode !== 'all' ? `?channel_code=${encodeURIComponent(channelCode)}` : ''}`,
    ),

  listChannelRules: () => request<{ items: ChannelRuleVersion[] }>('/api/channel-rules'),
  createChannelRuleDraft: (body: {
    channel_code: string
    channel_name: string
    schema: ChannelRuleVersion['schema']
    mappings: Array<{ source_field: string; target_field: string; transform_rule: string }>
  }) => request<ChannelRuleVersion>('/api/channel-rules', { method: 'POST', body }),

  publishChannelRule: (id: string) =>
    request<ChannelRuleVersion>(`/api/channel-rules/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
    }),

  previewChannelExport: (body: {
    product_id: string
    revision_id?: string
    channel_code: string
    format: string
    sku_filter?: string[]
  }) =>
    request<{
      can_export: boolean
      sku_count: number
      revision_id: string
      revision_no: number
      validation: ValidationResult
    }>('/api/channel-exports/preview', { method: 'POST', body }),

  createChannelExport: (body: {
    product_id: string
    revision_id?: string
    channel_code: string
    format: string
    sku_filter?: string[]
  }) => request<ChannelExport>('/api/channel-exports', { method: 'POST', body }),

  listChannelExports: () => request<{ items: ChannelExport[] }>('/api/channel-exports'),

  recordReceipt: (
    exportId: string,
    body: {
      external_batch: string
      status: string
      accepted_skus: string[]
      rejected_skus: string[]
      reason: string
    },
  ) =>
    request<ChannelReceipt>(`/api/channel-exports/${encodeURIComponent(exportId)}/receipts`, {
      method: 'POST',
      body,
    }),

  listShares: () => request<{ items: ProductShare[] }>('/api/product-shares'),
  createShare: (
    revId: string,
    body: {
      title: string
      expires_at?: string
      projection?: Record<string, unknown>
    },
  ) =>
    request<ProductShare>(`/api/product-revisions/${encodeURIComponent(revId)}/shares`, {
      method: 'POST',
      body,
    }),

  revokeShare: (shareId: string) =>
    request<{ revoked: boolean }>(`/api/product-shares/${encodeURIComponent(shareId)}`, {
      method: 'DELETE',
    }),

  previewImport: (body: { filename: string; csv_data: string }) =>
    request<ImportRun>('/api/imports/preview', { method: 'POST', body }),
  commitImport: (id: string) =>
    request<ImportRun>(`/api/imports/${encodeURIComponent(id)}/commit`, { method: 'POST' }),

  listTemplates: () => request<{ items: Template[] }>('/api/templates'),
  listDuplicates: () => request<{ items: DuplicateCandidate[] }>('/api/duplicates'),

  getPublicProduct: (token: string, lang?: string) =>
    request<PublicProductView>(
      `/api/public/products/${encodeURIComponent(token)}${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`,
      { isPublic: true },
    ),
}
