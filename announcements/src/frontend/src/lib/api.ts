import { getAppTokenSafe } from '@/lib/dootask'
import type {
  Announcement,
  AnnouncementListItem,
  AttachmentRef,
  AuthUser,
  Category,
  CommentItem,
  DepartmentLite,
  PluginSettings,
  PublicAnnouncement,
  ReceiptRecord,
  ReceiptStats,
  ScopeType,
  UserLite,
} from '@/lib/types'

const API_BASE = '/apps/announcements/api'

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { skipAuth?: boolean },
): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!init?.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    init?.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const err = new Error(
      typeof data.error === 'string' ? data.error : `请求失败 (${res.status})`,
    ) as Error & { status?: number; code?: string }
    err.status = res.status
    err.code = typeof data.code === 'string' ? data.code : undefined
    throw err
  }
  return data as T
}

export interface AnnouncementSavePayload {
  title: string
  summary?: string
  contentMd: string
  categoryId: string
  status: 'draft' | 'scheduled' | 'published'
  isPinned?: boolean
  requireAck?: boolean
  watermarkEnabled?: boolean
  commentsEnabled?: boolean
  scopeType: ScopeType
  scopeDepartmentIds?: Array<number>
  scopeDepartmentNames?: Array<string>
  includeSubDepartments?: boolean
  scopeUserIds?: Array<number>
  scopeUsers?: Array<UserLite>
  scheduledAt?: string | null
  expiresAt?: string | null
  publicEnabled?: boolean
  attachments?: Array<AttachmentRef>
}

export const announcementsApi = {
  getMe: () =>
    apiFetch<{
      user: AuthUser
      unreadRequiredCount: number
      version: string
      settings: PluginSettings
    }>('/me'),

  listDepartments: () =>
    apiFetch<{ departments: Array<DepartmentLite> }>('/org/departments'),

  listCategories: () =>
    apiFetch<{ categories: Array<Category> }>('/categories'),

  createCategory: (body: { name: string; color?: string }) =>
    apiFetch<{ category: Category }>('/categories', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCategory: (id: string, body: { name?: string; color?: string }) =>
    apiFetch<{ category: Category }>(`/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteCategory: (id: string) =>
    apiFetch<{ ok: boolean }>(`/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getSettings: () => apiFetch<{ settings: PluginSettings }>('/settings'),

  updateSettings: (patch: Partial<PluginSettings>) =>
    apiFetch<{ settings: PluginSettings }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  listAnnouncements: (params?: {
    tab?: 'board' | 'mine'
    status?: string
    categoryId?: string
    keyword?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.tab) qs.set('tab', params.tab)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.categoryId && params.categoryId !== 'all') {
      qs.set('categoryId', params.categoryId)
    }
    if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiFetch<{
      items: Array<AnnouncementListItem>
      unreadRequiredCount: number
    }>(`/announcements${suffix}`)
  },

  getAnnouncement: (id: string) =>
    apiFetch<{
      announcement: Announcement
      myReceipt: { firstReadAt: string | null; ackedAt: string | null }
      comments: Array<CommentItem>
      receiptStats: ReceiptStats | null
      canManage: boolean
    }>(`/announcements/${encodeURIComponent(id)}`),

  createAnnouncement: (payload: AnnouncementSavePayload) =>
    apiFetch<{ announcement: Announcement }>('/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAnnouncement: (id: string, payload: Partial<AnnouncementSavePayload>) =>
    apiFetch<{ announcement: Announcement }>(
      `/announcements/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  deleteAnnouncement: (id: string) =>
    apiFetch<{ ok: boolean }>(`/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  changeStatus: (id: string, action: 'publish' | 'revoke' | 'archive') =>
    apiFetch<{ announcement: Announcement }>(
      `/announcements/${encodeURIComponent(id)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    ),

  ackAnnouncement: (id: string) =>
    apiFetch<{ receipt: ReceiptRecord; unreadRequiredCount: number }>(
      `/announcements/${encodeURIComponent(id)}/ack`,
      { method: 'POST' },
    ),

  getReceipts: (id: string) =>
    apiFetch<{ stats: ReceiptStats }>(
      `/announcements/${encodeURIComponent(id)}/receipts`,
    ),

  nudgeUnread: (id: string) =>
    apiFetch<{
      ok: boolean
      targetCount: number
      sentCount: number
      stats: ReceiptStats
    }>(`/announcements/${encodeURIComponent(id)}/nudge`, {
      method: 'POST',
    }),

  createComment: (id: string, content: string) =>
    apiFetch<{ comment: CommentItem }>(
      `/announcements/${encodeURIComponent(id)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ content }),
      },
    ),

  deleteComment: (id: string, commentId: string) =>
    apiFetch<{ ok: boolean }>(
      `/announcements/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    ),

  uploadAttachment: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiFetch<{ attachment: AttachmentRef }>('/uploads', {
      method: 'POST',
      body: fd,
    })
  },

  signDownload: (fileId: string) =>
    apiFetch<{ url: string; filename: string }>('/downloads/sign', {
      method: 'POST',
      body: JSON.stringify({ fileId }),
    }),

  createExport: (payload: {
    filename: string
    contentBase64: string
    mime?: string
  }) =>
    apiFetch<{ url: string; token: string; filename: string }>('/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPublicAnnouncement: (token: string) =>
    apiFetch<{ announcement: PublicAnnouncement }>(
      `/public/${encodeURIComponent(token)}`,
      { skipAuth: true },
    ),
}
