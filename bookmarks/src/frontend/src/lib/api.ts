import { getAuthToken } from '@/lib/dootask'
import type {
  BatchActionResult,
  BatchActionType,
  Bookmark,
  BookmarkPayload,
  BookmarkStats,
  Collection,
  CollectionPayload,
  Department,
  DuplicateGroup,
  ExportFormat,
  FetchedMeta,
  Folder,
  FolderPayload,
  HealthCheckStatus,
  ImportCommitResult,
  ImportPreviewResult,
  PublicCollectionView,
  Tag,
  UserProfile,
  VisibilityScope,
} from '@/lib/types'

const BASE = '/apps/bookmarks/api'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  skipAuth = false,
): Promise<T> {
  const headers = new Headers(init.headers)
  if (!skipAuth) {
    const token = await getAuthToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  })
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text }
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' &&
      data !== null &&
      'error' in data &&
      typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `HTTP ${res.status}`
    throw new ApiError(res.status, msg)
  }
  return data as T
}

export const api = {
  getMe() {
    return request<{ user: UserProfile; stats: BookmarkStats }>('/me')
  },
  listDepartments() {
    return request<{ departments: Department[] }>('/departments')
  },
  listFolders() {
    return request<{ folders: Folder[] }>('/folders')
  },
  createFolder(payload: FolderPayload) {
    return request<{ folder: Folder }>('/folders', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateFolder(id: string, payload: FolderPayload) {
    return request<{ folder: Folder }>(`/folders/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  deleteFolder(id: string) {
    return request<{ deleted: boolean }>(`/folders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
  listTags() {
    return request<{ tags: Tag[] }>('/tags')
  },
  createTag(name: string, color?: string) {
    return request<{ tag: Tag }>('/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    })
  },
  listBookmarks(params: {
    q?: string
    folder_id?: string
    tag?: string
    visibility?: string
    health?: string
    pinned?: string
    archived?: string
    sort?: string
  }) {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v) sp.set(k, v)
    }
    const qs = sp.toString()
    return request<{ bookmarks: Bookmark[]; stats: BookmarkStats }>(
      `/bookmarks${qs ? `?${qs}` : ''}`,
    )
  },
  getBookmark(id: string) {
    return request<{ bookmark: Bookmark }>(
      `/bookmarks/${encodeURIComponent(id)}`,
    )
  },
  createBookmark(payload: BookmarkPayload) {
    return request<{ bookmark: Bookmark }>('/bookmarks', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateBookmark(id: string, payload: BookmarkPayload) {
    return request<{ bookmark: Bookmark }>(
      `/bookmarks/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },
  deleteBookmark(id: string) {
    return request<{ deleted: boolean }>(
      `/bookmarks/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },
  recordClick(id: string) {
    return request<{ click_count: number }>(
      `/bookmarks/${encodeURIComponent(id)}/click`,
      { method: 'POST' },
    )
  },
  togglePin(id: string) {
    return request<{ bookmark: Bookmark }>(
      `/bookmarks/${encodeURIComponent(id)}/pin`,
      { method: 'POST' },
    )
  },
  toggleArchive(id: string) {
    return request<{ bookmark: Bookmark }>(
      `/bookmarks/${encodeURIComponent(id)}/archive`,
      { method: 'POST' },
    )
  },
  checkBookmarkHealth(id: string) {
    return request<{ bookmark: Bookmark }>(
      `/bookmarks/${encodeURIComponent(id)}/check`,
      { method: 'POST' },
    )
  },
  fetchMeta(url: string) {
    return request<{ meta: FetchedMeta }>('/meta/fetch', {
      method: 'POST',
      body: JSON.stringify({ url }),
    })
  },
  getHealthCheckStatus() {
    return request<HealthCheckStatus>('/health-check/status')
  },
  triggerHealthCheck() {
    return request<{
      started: boolean
      run_id: string
      status: HealthCheckStatus
    }>('/health-check/run', { method: 'POST' })
  },

  // Import & Export
  previewImport(format: string, content: string) {
    return request<ImportPreviewResult>('/bookmarks/import/preview', {
      method: 'POST',
      body: JSON.stringify({ format, content }),
    })
  },
  commitImport(payload: {
    format: string
    content: string
    visibility: VisibilityScope
    department_ids: number[]
    target_folder_id: string
    preserve_folders: boolean
    skip_duplicates: boolean
  }) {
    return request<ImportCommitResult>('/bookmarks/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  async downloadExport(
    format: ExportFormat,
    filters?: Record<string, string | undefined>,
  ): Promise<void> {
    const token = await getAuthToken()
    const sp = new URLSearchParams()
    sp.set('format', format)
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v) sp.set(k, v)
      }
    }
    const headers = new Headers()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const res = await fetch(`${BASE}/bookmarks/export?${sp.toString()}`, {
      headers,
    })
    if (!res.ok) {
      throw new ApiError(res.status, `Export failed (HTTP ${res.status})`)
    }
    const blob = await res.blob()
    const ext = format === 'netscape' ? 'html' : format
    const filename = `bookmarks-export-${new Date().toISOString().slice(0, 10)}.${ext}`
    const blobUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000)
  },

  // Batch & Broken cleanup
  batchOperate(payload: {
    ids: string[]
    action: BatchActionType
    folder_id?: string
    tags?: string[]
    visibility?: VisibilityScope
    department_ids?: number[]
  }) {
    return request<BatchActionResult>('/bookmarks/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  cleanupBroken(mode: 'archive' | 'delete') {
    return request<BatchActionResult>('/bookmarks/broken/cleanup', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    })
  },

  // Duplicates
  checkDuplicateURL(url: string, excludeId?: string) {
    const sp = new URLSearchParams()
    sp.set('url', url)
    if (excludeId) sp.set('exclude_id', excludeId)
    return request<{ duplicates: Bookmark[] }>(
      `/bookmarks/duplicates/check?${sp.toString()}`,
    )
  },
  listDuplicates() {
    return request<{ groups: DuplicateGroup[] }>('/bookmarks/duplicates')
  },
  mergeDuplicates(keepId: string, removeIds: string[]) {
    return request<{ bookmark: Bookmark; removed: number }>(
      '/bookmarks/duplicates/merge',
      {
        method: 'POST',
        body: JSON.stringify({ keep_id: keepId, remove_ids: removeIds }),
      },
    )
  },

  // Collections & Public share
  listCollections() {
    return request<{ collections: Collection[] }>('/collections')
  },
  createCollection(payload: CollectionPayload) {
    return request<{ collection: Collection }>('/collections', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateCollection(id: string, payload: CollectionPayload) {
    return request<{ collection: Collection }>(
      `/collections/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },
  deleteCollection(id: string) {
    return request<{ deleted: boolean }>(
      `/collections/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },
  shareCollection(id: string, isPublic: boolean, regenerate = false) {
    return request<{ collection: Collection }>(
      `/collections/${encodeURIComponent(id)}/share`,
      {
        method: 'POST',
        body: JSON.stringify({ is_public: isPublic, regenerate }),
      },
    )
  },
  getPublicCollection(token: string) {
    return request<{ collection: PublicCollectionView }>(
      `/public/collections/${encodeURIComponent(token)}`,
      {},
      true,
    )
  },
  recordPublicCollectionClick(token: string, bookmarkId: string) {
    return request<{ click_count: number }>(
      `/public/collections/${encodeURIComponent(token)}/click/${encodeURIComponent(bookmarkId)}`,
      { method: 'POST' },
      true,
    )
  },
}
