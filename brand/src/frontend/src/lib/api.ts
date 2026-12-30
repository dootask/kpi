import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AssetVersion,
  AuditEvent,
  Brand,
  BrandAsset,
  Collection,
  DashboardSummary,
  DownloadGrant,
  ExportRun,
  FileRecord,
  FontPackage,
  GuidelineRules,
  GuidelineVersion,
  ImportRun,
  Job,
  License,
  LicenseAlert,
  PublicBrandPortal,
  Rendition,
  RenditionPreset,
  RenditionPreviewResult,
  ShareGrant,
  SharePreviewResult,
  User,
} from '@/lib/types'

const BASE = '/apps/brand'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function apiUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  if (path.startsWith(BASE + '/')) return path
  return BASE + (path.startsWith('/') ? path : '/' + path)
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const resp = await fetch(apiUrl(path), { ...init, headers })
  if (resp.status === 401 && retry401) {
    invalidateAppTokenCache()
    return request<T>(path, init, false)
  }

  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      // plain text error
    }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.code || 'HTTP_ERROR'),
      String(parsed.message || text || `HTTP ${resp.status}`),
    )
  }
  return parsed as T
}

export async function fetchAuthorizedBlob(path: string): Promise<{
  blob: Blob
  fileName: string
}> {
  const token = await getAppTokenSafe()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const resp = await fetch(apiUrl(path), { headers })
  if (!resp.ok) {
    const txt = await resp.text()
    throw new ApiError(resp.status, 'DOWNLOAD_ERROR', txt || `HTTP ${resp.status}`)
  }
  const cd = resp.headers.get('Content-Disposition') || ''
  const match = cd.match(/filename="([^"]+)"/)
  const fileName = match ? match[1] : 'download.bin'
  return { blob: await resp.blob(), fileName }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  getMe: () => request<{ user: User; version: string }>('/api/me'),
  getDashboard: () => request<DashboardSummary>('/api/dashboard'),
  listBrands: () => request<{ items: Brand[] }>('/api/brands'),
  createBrand: (body: { code: string; title: string; description?: string }) =>
    request<Brand>('/api/brands', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listAssets: (params: Record<string, string>) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') sp.set(k, v)
    }
    const qs = sp.toString()
    return request<{ items: BrandAsset[] }>(`/api/assets${qs ? '?' + qs : ''}`)
  },
  getAsset: (id: string) => request<BrandAsset>(`/api/assets/${id}`),
  createAssetDraft: (body: Record<string, unknown>) =>
    request<BrandAsset>('/api/assets', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createAssetVersion: (assetId: string, body: Record<string, unknown>) =>
    request<AssetVersion>(`/api/assets/${assetId}/versions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitVersion: (versionId: string, expectedVersion: number) =>
    request<AssetVersion>(`/api/asset-versions/${versionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ expected_version: expectedVersion }),
    }),
  reviewVersion: (
    versionId: string,
    decision: 'approve' | 'return',
    reason: string,
    expectedVersion: number,
  ) =>
    request<AssetVersion>(`/api/asset-versions/${versionId}/review`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        reason,
        expected_version: expectedVersion,
      }),
    }),
  activateVersion: (versionId: string, expectedVersion: number) =>
    request<AssetVersion>(`/api/asset-versions/${versionId}/activate`, {
      method: 'POST',
      body: JSON.stringify({ expected_version: expectedVersion }),
    }),
  withdrawVersion: (
    versionId: string,
    reason: string,
    replacementVersionId?: string,
  ) =>
    request<{
      version: AssetVersion
      affected_shares: string[]
      affected_collections: string[]
      offline_notice: string
    }>(`/api/asset-versions/${versionId}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({
        reason,
        replacement_version_id: replacementVersionId || '',
      }),
    }),
  assignVersionLicenses: (
    versionId: string,
    licenses: Array<{ license_id: string; scope_note: string }>,
  ) =>
    request<AssetVersion>(`/api/asset-versions/${versionId}/licenses`, {
      method: 'PUT',
      body: JSON.stringify({ licenses }),
    }),
  configureFontPolicy: (
    versionId: string,
    body: {
      family: string
      style: string
      license_id: string
      internal_use_allowed: boolean
      embedding_allowed: boolean
      external_file_allowed: boolean
    },
  ) =>
    request<FontPackage>(`/api/asset-versions/${versionId}/font-policy`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  requestDownloadGrant: (
    assetId: string,
    body: {
      asset_version_id?: string
      preset_id?: string
      purpose: string
      territory?: string
      media_channel?: string
    },
  ) =>
    request<DownloadGrant>(`/api/assets/${assetId}/download-grants`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listDownloadHistory: (assetId?: string) =>
    request<{ items: DownloadGrant[] }>(
      `/api/download-grants${assetId ? '?asset_id=' + encodeURIComponent(assetId) : ''}`,
    ),

  uploadFile: async (file: File, category = 'original') => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('category', category)
    return request<{
      file: FileRecord
      duplicate_digest: boolean
      duplicate_asset_code: string
    }>('/api/files', {
      method: 'POST',
      body: fd,
    })
  },

  listGuidelines: (brandId?: string) =>
    request<{ items: GuidelineVersion[] }>(
      `/api/guidelines${brandId ? '?brand_id=' + encodeURIComponent(brandId) : ''}`,
    ),
  createGuidelineDraft: (body: {
    brand_id?: string
    title: string
    rules: GuidelineRules
    file_id?: string
  }) =>
    request<GuidelineVersion>('/api/guidelines', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  publishGuideline: (id: string) =>
    request<GuidelineVersion>(`/api/guidelines/${id}/publish`, {
      method: 'POST',
    }),

  listLicenses: (status?: string) =>
    request<{ items: License[] }>(
      `/api/licenses${status && status !== 'all' ? '?status=' + encodeURIComponent(status) : ''}`,
    ),
  createLicenseDraft: (body: Record<string, unknown>) =>
    request<License>('/api/licenses', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  verifyLicense: (id: string, reason: string) =>
    request<License>(`/api/licenses/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  revokeLicense: (id: string, reason: string) =>
    request<{ license: License; affected_assets: string[]; offline_notice: string }>(
      `/api/licenses/${id}/revoke`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    ),
  listLicenseAlerts: () => request<{ items: LicenseAlert[] }>('/api/license-alerts'),

  listPresets: () => request<{ items: RenditionPreset[] }>('/api/rendition-presets'),
  createPreset: (body: Record<string, unknown>) =>
    request<RenditionPreset>('/api/rendition-presets', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listRenditions: () => request<{ items: Rendition[] }>('/api/renditions'),
  previewRendition: (versionId: string, presetId: string) =>
    request<RenditionPreviewResult>(
      `/api/asset-versions/${versionId}/renditions/preview`,
      {
        method: 'POST',
        body: JSON.stringify({ preset_id: presetId }),
      },
    ),
  createRendition: (versionId: string, presetId: string) =>
    request<{ rendition: Rendition; job?: Job; deduplicated: boolean }>(
      `/api/asset-versions/${versionId}/renditions`,
      {
        method: 'POST',
        body: JSON.stringify({ preset_id: presetId }),
      },
    ),

  listCollections: () => request<{ items: Collection[] }>('/api/collections'),
  createCollection: (body: Record<string, unknown>) =>
    request<Collection>('/api/collections', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  previewShare: (
    collectionId: string,
    body: {
      purpose: string
      territory: string
      media_channel: string
      allow_original: boolean
    },
  ) =>
    request<SharePreviewResult>(`/api/collections/${collectionId}/shares/preview`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createShare: (collectionId: string, body: Record<string, unknown>) =>
    request<ShareGrant>(`/api/collections/${collectionId}/shares`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listShares: () => request<{ items: ShareGrant[] }>('/api/shares'),
  revokeShare: (shareId: string, reason = '') =>
    request<{ revoked: boolean; offline_notice: string }>(
      `/api/shares/${shareId}${reason ? '?reason=' + encodeURIComponent(reason) : ''}`,
      { method: 'DELETE' },
    ),

  listJobs: () => request<{ items: Job[] }>('/api/jobs'),
  listExports: () => request<{ items: ExportRun[] }>('/api/exports'),
  createExport: (kind: 'licenses_csv' | 'assets_csv' | 'guideline_bundle') =>
    request<ExportRun>('/api/exports', {
      method: 'POST',
      body: JSON.stringify({ kind }),
    }),
  previewImport: (fileName: string, csvContent: string) =>
    request<ImportRun>('/api/imports/preview', {
      method: 'POST',
      body: JSON.stringify({ file_name: fileName, csv_content: csvContent }),
    }),
  commitImport: (id: string) =>
    request<ImportRun>(`/api/imports/${id}/commit`, { method: 'POST' }),
  listAuditEvents: () => request<{ items: AuditEvent[] }>('/api/audit-events'),

  // Public portal (no auth header)
  getPublicPortal: async (token: string, sessionToken?: string) => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (sessionToken) headers['X-Brand-Share-Session'] = sessionToken
    const resp = await fetch(
      apiUrl(`/public/brand/${encodeURIComponent(token)}?format=json`),
      { headers },
    )
    const data = await resp.json().catch(() => ({}))
    if (!resp.ok) {
      throw new ApiError(
        resp.status,
        String(data.code || 'SHARE_UNAVAILABLE'),
        String(data.message || '该品牌外链无效、已过期或已被撤销'),
      )
    }
    return data as PublicBrandPortal
  },
  publicUnlockOrDownload: async (
    token: string,
    body: {
      password?: string
      session_token?: string
      request_key?: string
      asset_version_id?: string
      preset_id?: string
      purpose?: string
    },
  ) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (body.session_token) {
      headers['X-Brand-Share-Session'] = body.session_token
    }
    const resp = await fetch(
      apiUrl(`/public/brand/${encodeURIComponent(token)}/download`),
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      },
    )
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}))
      throw new ApiError(
        resp.status,
        String(data.code || 'DOWNLOAD_BLOCKED'),
        String(data.message || `HTTP ${resp.status}`),
      )
    }
    const ct = resp.headers.get('Content-Type') || ''
    if (ct.includes('application/json')) {
      return {
        kind: 'json' as const,
        data: (await resp.json()) as { unlocked: boolean; session_token: string },
      }
    }
    const cd = resp.headers.get('Content-Disposition') || ''
    const match = cd.match(/filename="([^"]+)"/)
    return {
      kind: 'file' as const,
      blob: await resp.blob(),
      fileName: match ? match[1] : 'brand-asset.bin',
      remaining: Number(resp.headers.get('X-Download-Remaining') ?? -1),
      reused: resp.headers.get('X-Download-Reused') === 'true',
      sessionToken: resp.headers.get('X-Brand-Share-Session') || body.session_token || '',
    }
  },
}
