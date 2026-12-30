import { getAppTokenSafe } from '@/lib/dootask'
import type {
  AccessScope,
  AuthUser,
  DepartmentLite,
  DocAck,
  DocComment,
  DocStatus,
  DocVersion,
  MeOverview,
  PublicDocDetail,
  PublicDocNav,
  PublicSpace,
  SearchHit,
  SpaceHealthResp,
  WikiDocDetail,
  WikiDocSummary,
  WikiSpace,
} from '@/lib/types'

const BASE_API = '/apps/wiki/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function requestJson<T>(
  path: string,
  options?: {
    method?: string
    body?: unknown
    auth?: boolean
  },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options?.auth !== false) {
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
  const text = await res.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = {}
    }
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code || 'API_ERROR'),
      String(data.message || data.error || `HTTP ${res.status}`),
    )
  }
  return data as T
}

// ---- Authenticated internal APIs ----

export function fetchMe(): Promise<{ user: AuthUser; overview: MeOverview }> {
  return requestJson('/me')
}

export function fetchDepartments(): Promise<{
  departments: Array<DepartmentLite>
}> {
  return requestJson('/departments')
}

export function fetchSpaces(): Promise<{ spaces: Array<WikiSpace> }> {
  return requestJson('/spaces')
}

export function createSpace(payload: {
  name: string
  slug: string
  description: string
  icon: string
  accessScope: AccessScope
  allowedUserIds: Array<number>
  allowedDeptIds: Array<number>
  isPublic: boolean
  publicTitle: string
  publicSubtitle: string
}): Promise<{ space: WikiSpace }> {
  return requestJson('/spaces', { method: 'POST', body: payload })
}

export function updateSpace(
  spaceId: string,
  payload: Partial<{
    name: string
    slug: string
    description: string
    icon: string
    accessScope: AccessScope
    allowedUserIds: Array<number>
    allowedDeptIds: Array<number>
    isPublic: boolean
    publicTitle: string
    publicSubtitle: string
  }>,
): Promise<{ space: WikiSpace }> {
  return requestJson(`/spaces/${encodeURIComponent(spaceId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteSpace(spaceId: string): Promise<{ ok: boolean }> {
  return requestJson(`/spaces/${encodeURIComponent(spaceId)}`, {
    method: 'DELETE',
  })
}

export function fetchSpaceDocs(
  spaceId: string,
): Promise<{ space: WikiSpace; docs: Array<WikiDocSummary> }> {
  return requestJson(`/spaces/${encodeURIComponent(spaceId)}/docs`)
}

export function createDoc(
  spaceId: string,
  payload: {
    title: string
    slug?: string
    parentId?: string | null
    summary?: string
    contentMd?: string
    status?: DocStatus
    requireAck?: boolean
    reviewCycleDays?: number
    reviewDueAt?: string
    ownerUserId?: number
    ownerName?: string
    changeNote?: string
  },
): Promise<{ doc: WikiDocDetail }> {
  return requestJson(`/spaces/${encodeURIComponent(spaceId)}/docs`, {
    method: 'POST',
    body: payload,
  })
}

export function fetchDocDetail(docId: string): Promise<{
  doc: WikiDocDetail
  space: WikiSpace
  acks: Array<DocAck>
  userAcked: boolean
  comments: Array<DocComment>
  versionCount: number
  helpfulYes: number
  helpfulNo: number
}> {
  return requestJson(`/docs/${encodeURIComponent(docId)}`)
}

export function updateDoc(
  docId: string,
  payload: Partial<{
    title: string
    slug: string
    parentId: string | null
    summary: string
    contentMd: string
    status: DocStatus
    requireAck: boolean
    reviewCycleDays: number
    reviewDueAt: string
    ownerUserId: number
    ownerName: string
    changeNote: string
    createVersion: boolean
  }>,
): Promise<{ doc: WikiDocDetail }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteDoc(docId: string): Promise<{ ok: boolean }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
  })
}

export function moveDoc(
  docId: string,
  payload: { direction?: 'up' | 'down'; parentId?: string | null },
): Promise<{ ok: boolean; docs: Array<WikiDocSummary> }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}/move`, {
    method: 'POST',
    body: payload,
  })
}

export function confirmDocReview(
  docId: string,
): Promise<{ doc: WikiDocDetail }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}/review-confirm`, {
    method: 'POST',
    body: {},
  })
}

export function fetchDocVersions(
  docId: string,
): Promise<{ versions: Array<DocVersion> }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}/versions`)
}

export function rollbackDocVersion(
  docId: string,
  versionId: string,
): Promise<{ doc: WikiDocDetail }> {
  return requestJson(
    `/docs/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}/rollback`,
    { method: 'POST', body: {} },
  )
}

export function ackDoc(
  docId: string,
): Promise<{ ack: DocAck; acks: Array<DocAck> }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}/ack`, {
    method: 'POST',
    body: {},
  })
}

export function postDocComment(
  docId: string,
  content: string,
): Promise<{ comment: DocComment }> {
  return requestJson(`/docs/${encodeURIComponent(docId)}/comments`, {
    method: 'POST',
    body: { content },
  })
}

export function deleteDocComment(
  docId: string,
  commentId: string,
): Promise<{ ok: boolean }> {
  return requestJson(
    `/docs/${encodeURIComponent(docId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' },
  )
}

export function fetchSpaceHealth(spaceId: string): Promise<SpaceHealthResp> {
  return requestJson(`/spaces/${encodeURIComponent(spaceId)}/health`)
}

export function toggleFeedbackResolved(
  feedbackId: string,
  resolved: boolean,
): Promise<{ ok: boolean; resolved: boolean }> {
  return requestJson(`/feedback/${encodeURIComponent(feedbackId)}`, {
    method: 'PATCH',
    body: { resolved },
  })
}

export function searchWiki(
  q: string,
  spaceId?: string,
): Promise<{
  query: string
  engine: string
  fts5Enabled: boolean
  results: Array<SearchHit>
}> {
  const params = new URLSearchParams({ q })
  if (spaceId) params.set('spaceId', spaceId)
  return requestJson(`/search?${params.toString()}`)
}

export async function uploadWikiImage(
  file: File,
  options?: { spaceId?: string; docId?: string },
): Promise<{ id: string; filename: string; mime: string; size: number; url: string }> {
  const token = await getAppTokenSafe()
  const form = new FormData()
  if (options?.spaceId) form.append('spaceId', options.spaceId)
  if (options?.docId) form.append('docId', options.docId)
  form.append('file', file, file.name || 'screenshot.png')
  const headers: Record<string, string> = {}
  if (token) headers['Authorization'] = `Bearer ${token}`
  const res = await fetch(`${BASE_API}/uploads/image`, {
    method: 'POST',
    headers,
    body: form,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code || 'UPLOAD_FAILED'),
      String(data.message || data.error || '图片上传失败'),
    )
  }
  return data as {
    id: string
    filename: string
    mime: string
    size: number
    url: string
  }
}

export function createExportShortLink(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{ token: string; filename: string; downloadUrl: string }> {
  return requestJson('/exports', { method: 'POST', body: payload })
}

// ---- Public Help Center APIs (No auth) ----

export function fetchPublicSpace(
  spaceSlug: string,
): Promise<{ space: PublicSpace; docs: Array<PublicDocNav> }> {
  return requestJson(`/public/spaces/${encodeURIComponent(spaceSlug)}`, {
    auth: false,
  })
}

export function fetchPublicDoc(
  spaceSlug: string,
  docSlug: string,
): Promise<{
  space: PublicSpace
  doc: PublicDocDetail
  prev: PublicDocNav | null
  next: PublicDocNav | null
}> {
  return requestJson(
    `/public/spaces/${encodeURIComponent(spaceSlug)}/docs/${encodeURIComponent(docSlug)}`,
    { auth: false },
  )
}

export function searchPublicSpace(
  spaceSlug: string,
  q: string,
): Promise<{ query: string; engine: string; results: Array<SearchHit> }> {
  const params = new URLSearchParams({ q })
  return requestJson(
    `/public/spaces/${encodeURIComponent(spaceSlug)}/search?${params.toString()}`,
    { auth: false },
  )
}

export function submitPublicFeedback(
  spaceSlug: string,
  docSlug: string,
  payload: { helpful: boolean; reason?: string; visitorId?: string },
): Promise<{ id: string; helpfulYes: number; helpfulNo: number }> {
  return requestJson(
    `/public/spaces/${encodeURIComponent(spaceSlug)}/docs/${encodeURIComponent(docSlug)}/feedback`,
    { method: 'POST', body: payload, auth: false },
  )
}
