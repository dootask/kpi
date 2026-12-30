import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  Annotation,
  AnnotationReply,
  Asset,
  DashboardStats,
  DecisionLog,
  Department,
  Folder,
  PDFPageMeta,
  Point,
  Project,
  PublicSharePayload,
  ReviewRound,
  RoundTemplate,
  ShareLink,
  StorageStatus,
  UploadSession,
  User,
  Version,
} from '@/lib/types'

const API_BASE = '/apps/proof/api'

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
  init: RequestInit = {},
  retry401 = true,
): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (init.body && !(init.body instanceof Blob) && !(init.body instanceof ArrayBuffer) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers })
  if (res.status === 401 && retry401) {
    invalidateAppTokenCache()
    return apiFetch<T>(path, init, false)
  }
  if (!res.ok) {
    let code = 'request_failed'
    let msg = `HTTP ${res.status}`
    try {
      const data = (await res.json()) as { error?: string; message?: string }
      code = data.error || code
      msg = data.message || msg
    } catch {
      // ignore
    }
    throw new ApiError(res.status, code, msg)
  }
  return (await res.json()) as T
}

export async function sha256Hex(file: File): Promise<string> {
  if (!window.crypto?.subtle) return ''
  const buf = await file.arrayBuffer()
  const hash = await window.crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export const api = {
  getMe: () =>
    apiFetch<{ user: User; storage: StorageStatus; version: string }>('/me'),
  getDepartments: () =>
    apiFetch<{ departments: Department[] }>('/departments'),
  getDashboard: () => apiFetch<DashboardStats>('/dashboard'),
  getStorage: () => apiFetch<StorageStatus>('/storage'),
  cleanupStorage: () =>
    apiFetch<{
      expired_sessions_removed: number
      orphan_blobs_removed: number
      storage: StorageStatus
    }>('/storage/cleanup', { method: 'POST' }),
  getRoundTemplates: () =>
    apiFetch<{ templates: RoundTemplate[] }>('/round-templates'),

  listProjects: (status = 'active') =>
    apiFetch<{ projects: Project[] }>(
      `/projects?status=${encodeURIComponent(status)}`,
    ),
  createProject: (payload: {
    name: string
    description?: string
    department_ids?: number[]
    watermark_enabled?: boolean
    watermark_text?: string
    download_policy?: string
    storage_quota_mb?: number
  }) =>
    apiFetch<{ project: Project }>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProject: (
    id: string,
    payload: Partial<{
      name: string
      description: string
      department_ids: number[]
      watermark_enabled: boolean
      watermark_text: string
      download_policy: string
      storage_quota_mb: number
      status: string
    }>,
  ) =>
    apiFetch<{ project: Project }>(`/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listFolders: (projectId: string) =>
    apiFetch<{ folders: Folder[] }>(
      `/projects/${encodeURIComponent(projectId)}/folders`,
    ),
  createFolder: (projectId: string, name: string, parentId = '') =>
    apiFetch<{ folder: Folder }>(
      `/projects/${encodeURIComponent(projectId)}/folders`,
      {
        method: 'POST',
        body: JSON.stringify({ name, parent_id: parentId }),
      },
    ),

  listAssets: (params: {
    project_id?: string
    folder_id?: string
    media_kind?: string
    status?: string
    q?: string
  }) => {
    const sp = new URLSearchParams()
    if (params.project_id) sp.set('project_id', params.project_id)
    if (params.folder_id) sp.set('folder_id', params.folder_id)
    if (params.media_kind) sp.set('media_kind', params.media_kind)
    if (params.status) sp.set('status', params.status)
    if (params.q) sp.set('q', params.q)
    return apiFetch<{ assets: Asset[] }>(`/assets?${sp.toString()}`)
  },
  getAsset: (id: string) =>
    apiFetch<{ asset: Asset; project: Project; rounds: ReviewRound[] }>(
      `/assets/${encodeURIComponent(id)}`,
    ),
  batchArchiveAssets: (assetIds: string[]) =>
    apiFetch<{ archived: number }>('/assets/batch-archive', {
      method: 'POST',
      body: JSON.stringify({ asset_ids: assetIds }),
    }),

  initUpload: (payload: {
    project_id: string
    folder_id?: string
    asset_id?: string
    filename: string
    mime_type: string
    total_size: number
    chunk_size?: number
    expected_sha256?: string
  }) =>
    apiFetch<{ session: UploadSession }>('/uploads/init', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getUploadSession: (id: string) =>
    apiFetch<{ session: UploadSession }>(`/uploads/${encodeURIComponent(id)}`),
  uploadChunk: (sessionId: string, index: number, chunk: Blob) =>
    apiFetch<{ session: UploadSession }>(
      `/uploads/${encodeURIComponent(sessionId)}/chunks/${index}`,
      {
        method: 'PUT',
        body: chunk,
        headers: { 'Content-Type': 'application/octet-stream' },
      },
    ),
  completeUpload: (
    sessionId: string,
    payload: {
      attach_asset_id?: string
      asset_name?: string
      folder_id?: string
      notes?: string
      duration_ms?: number
      width?: number
      height?: number
      pdf_meta?: PDFPageMeta[]
      carry_over_open?: boolean
    },
  ) =>
    apiFetch<{ asset: Asset; version: Version }>(
      `/uploads/${encodeURIComponent(sessionId)}/complete`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  listAnnotations: (
    versionId: string,
    filters?: { status?: string; visibility?: string; assignee_id?: number },
  ) => {
    const sp = new URLSearchParams()
    if (filters?.status) sp.set('status', filters.status)
    if (filters?.visibility) sp.set('visibility', filters.visibility)
    if (filters?.assignee_id) sp.set('assignee_id', String(filters.assignee_id))
    return apiFetch<{ annotations: Annotation[]; total: number }>(
      `/versions/${encodeURIComponent(versionId)}/annotations?${sp.toString()}`,
    )
  },
  createAnnotation: (
    versionId: string,
    payload: {
      round_id?: string
      visibility: 'internal' | 'external'
      shape_type: 'point' | 'rect' | 'arrow' | 'freehand'
      page_num: number
      x: number
      y: number
      w?: number
      h?: number
      points?: Point[]
      pdf_rotation?: number
      pdf_crop_box?: number[]
      time_start_ms?: number | null
      time_end_ms?: number | null
      body: string
      is_blocking?: boolean
      assignee_id?: number
      assignee_name?: string
    },
  ) =>
    apiFetch<{ annotation: Annotation }>(
      `/versions/${encodeURIComponent(versionId)}/annotations`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  updateAnnotation: (
    id: string,
    payload: Partial<{
      body: string
      status: 'open' | 'resolved'
      visibility: 'internal' | 'external'
      is_blocking: boolean
      assignee_id: number
      assignee_name: string
      linked_task_id: number
      x: number
      y: number
      w: number
      h: number
      needs_reposition: boolean
    }>,
  ) =>
    apiFetch<{ annotation: Annotation }>(
      `/annotations/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  batchAssignAnnotations: (
    annotationIds: string[],
    assigneeId: number,
    assigneeName: string,
  ) =>
    apiFetch<{ updated: number }>('/annotations/batch-assign', {
      method: 'POST',
      body: JSON.stringify({
        annotation_ids: annotationIds,
        assignee_id: assigneeId,
        assignee_name: assigneeName,
      }),
    }),
  addReply: (annotationId: string, body: string, mentions: number[] = []) =>
    apiFetch<{ reply: AnnotationReply }>(
      `/annotations/${encodeURIComponent(annotationId)}/replies`,
      {
        method: 'POST',
        body: JSON.stringify({ body, mentions }),
      },
    ),
  carryOverAnnotations: (targetVersionId: string, sourceVersionId: string) =>
    apiFetch<{ annotations: Annotation[] }>(
      `/versions/${encodeURIComponent(targetVersionId)}/carry-over`,
      {
        method: 'POST',
        body: JSON.stringify({ source_version_id: sourceVersionId }),
      },
    ),
  getVersionDecisions: (versionId: string) =>
    apiFetch<{
      version: Version
      decisions: DecisionLog[]
      rounds: ReviewRound[]
    }>(`/versions/${encodeURIComponent(versionId)}/decisions`),

  listRounds: (params?: {
    project_id?: string
    asset_id?: string
    status?: string
    stage?: string
    mine?: boolean
  }) => {
    const sp = new URLSearchParams()
    if (params?.project_id) sp.set('project_id', params.project_id)
    if (params?.asset_id) sp.set('asset_id', params.asset_id)
    if (params?.status) sp.set('status', params.status)
    if (params?.stage) sp.set('stage', params.stage)
    if (params?.mine) sp.set('mine', '1')
    return apiFetch<{ rounds: ReviewRound[] }>(`/rounds?${sp.toString()}`)
  },
  createRound: (payload: {
    version_id: string
    name: string
    stage: 'internal' | 'external'
    due_at?: string
    external_summary?: string
    reviewers: Array<{
      user_id: number
      nickname: string
      avatar?: string
      role?: string
      is_required: boolean
    }>
  }) =>
    apiFetch<{ round: ReviewRound }>('/rounds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  submitDecision: (
    roundId: string,
    payload: {
      version_id: string
      action: 'approved' | 'changes_requested' | 'revoked'
      note?: string
    },
  ) =>
    apiFetch<{ round: ReviewRound }>(
      `/rounds/${encodeURIComponent(roundId)}/decision`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  lockRound: (roundId: string, note = '') =>
    apiFetch<{ round: ReviewRound }>(
      `/rounds/${encodeURIComponent(roundId)}/lock`,
      {
        method: 'POST',
        body: JSON.stringify({ note }),
      },
    ),

  listShareLinks: (projectId?: string, roundId?: string) => {
    const sp = new URLSearchParams()
    if (projectId) sp.set('project_id', projectId)
    if (roundId) sp.set('round_id', roundId)
    return apiFetch<{ share_links: ShareLink[] }>(
      `/share-links?${sp.toString()}`,
    )
  },
  createShareLink: (payload: {
    round_id: string
    label: string
    allow_comment: boolean
    allow_download: boolean
    single_use: boolean
    passcode?: string
    expires_in_hours: number
    allowed_origins?: string
  }) =>
    apiFetch<{ share_link: ShareLink }>('/share-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeShareLink: (id: string) =>
    apiFetch<{ revoked: boolean }>(
      `/share-links/${encodeURIComponent(id)}/revoke`,
      { method: 'POST' },
    ),

  async downloadWithAuth(path: string, filename: string): Promise<void> {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${API_BASE}${path}`, { headers })
    if (!res.ok) throw new ApiError(res.status, 'download_failed', `HTTP ${res.status}`)
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  },

  // Public External Share API (no app Bearer token)
  async getPublicShare(token: string, passcode = ''): Promise<PublicSharePayload> {
    const headers: Record<string, string> = {}
    if (passcode) headers['X-Share-Passcode'] = passcode
    const res = await fetch(
      `${API_BASE}/public/share/${encodeURIComponent(token)}`,
      { headers },
    )
    if (!res.ok) {
      let code = 'share_unavailable'
      let msg = `HTTP ${res.status}`
      try {
        const d = (await res.json()) as { error?: string; message?: string }
        code = d.error || code
        msg = d.message || msg
      } catch {
        // ignore
      }
      throw new ApiError(res.status, code, msg)
    }
    return (await res.json()) as PublicSharePayload
  },
  async createPublicAnnotation(
    token: string,
    passcode: string,
    payload: {
      guest_name: string
      shape_type: 'point' | 'rect' | 'arrow' | 'freehand'
      page_num: number
      x: number
      y: number
      w?: number
      h?: number
      points?: Point[]
      pdf_rotation?: number
      pdf_crop_box?: number[]
      time_start_ms?: number | null
      time_end_ms?: number | null
      body: string
    },
  ): Promise<{ annotation: Annotation }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (passcode) headers['X-Share-Passcode'] = passcode
    const res = await fetch(
      `${API_BASE}/public/share/${encodeURIComponent(token)}/annotations`,
      { method: 'POST', headers, body: JSON.stringify(payload) },
    )
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      throw new ApiError(res.status, d.error || 'failed', d.message || `HTTP ${res.status}`)
    }
    return (await res.json()) as { annotation: Annotation }
  },
  async addPublicReply(
    token: string,
    passcode: string,
    annId: string,
    guestName: string,
    body: string,
  ): Promise<{ reply: AnnotationReply }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (passcode) headers['X-Share-Passcode'] = passcode
    const res = await fetch(
      `${API_BASE}/public/share/${encodeURIComponent(token)}/annotations/${encodeURIComponent(annId)}/replies`,
      { method: 'POST', headers, body: JSON.stringify({ guest_name: guestName, body }) },
    )
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      throw new ApiError(res.status, d.error || 'failed', d.message || `HTTP ${res.status}`)
    }
    return (await res.json()) as { reply: AnnotationReply }
  },
}
