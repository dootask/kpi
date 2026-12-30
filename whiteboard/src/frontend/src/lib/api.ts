import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AccessMode,
  BoardDetailDTO,
  BoardSummaryDTO,
  BoardTemplate,
  CommentDTO,
  PublicBoardDTO,
  ShareMode,
  SnapshotDTO,
  SpaceDTO,
  TemplateItemDTO,
  UserProfile,
} from '@/lib/types'

const BASE_PATH = '/apps/whiteboard'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`
  return `${BASE_PATH}${clean}`
}

async function request<T>(
  path: string,
  init?: RequestInit & { skipAuth?: boolean },
  retried = false,
): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (!init?.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }

  const res = await fetch(apiUrl(path), {
    ...init,
    headers,
  })

  if (res.status === 401 && !init?.skipAuth && !retried) {
    invalidateAppTokenCache()
    return request<T>(path, init, true)
  }

  const text = await res.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      // non-json
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data.error === 'string' ? data.error : `HTTP ${res.status}`,
    )
  }
  return data as T
}

function guestHeaders(ticket?: string): Record<string, string> {
  return ticket ? { 'X-Share-Ticket': ticket } : {}
}

export const whiteboardApi = {
  async me(): Promise<UserProfile> {
    const res = await request<{ user: UserProfile }>('/api/me')
    return res.user
  },

  async listSpaces(): Promise<{ spaces: SpaceDTO[]; trashCount: number }> {
    const res = await request<{ spaces: SpaceDTO[]; trashCount?: number }>(
      '/api/spaces',
    )
    return {
      spaces: res.spaces ?? [],
      trashCount: res.trashCount ?? 0,
    }
  },

  async createSpace(body: {
    name: string
    description?: string
    color?: string
  }): Promise<SpaceDTO> {
    const res = await request<{ space: SpaceDTO }>('/api/spaces', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    return res.space
  },

  async updateSpace(
    id: string,
    body: { name?: string; description?: string; color?: string },
  ): Promise<SpaceDTO> {
    const res = await request<{ space: SpaceDTO }>(
      `/api/spaces/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    )
    return res.space
  },

  async deleteSpace(id: string): Promise<void> {
    await request(`/api/spaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  async listTemplates(): Promise<{
    templates: TemplateItemDTO[]
    builtIn: TemplateItemDTO[]
    custom: TemplateItemDTO[]
  }> {
    const res = await request<{
      templates: TemplateItemDTO[]
      builtIn: TemplateItemDTO[]
      custom: TemplateItemDTO[]
    }>('/api/templates')
    return {
      templates: res.templates ?? [],
      builtIn: res.builtIn ?? [],
      custom: res.custom ?? [],
    }
  },

  async createTemplate(body: {
    name: string
    description?: string
    category?: string
    scope?: 'team' | 'personal'
    sourceBoardId?: string
    elements?: readonly unknown[]
  }): Promise<TemplateItemDTO> {
    const res = await request<{ template: TemplateItemDTO }>('/api/templates', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    return res.template
  },

  async deleteTemplate(id: string): Promise<void> {
    await request(`/api/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  async listBoards(params?: {
    spaceId?: string
    search?: string
    starred?: boolean
    trash?: boolean
  }): Promise<{ boards: BoardSummaryDTO[]; trashCount: number }> {
    const qs = new URLSearchParams()
    if (params?.spaceId) qs.set('spaceId', params.spaceId)
    if (params?.search) qs.set('search', params.search)
    if (params?.starred) qs.set('starred', 'true')
    if (params?.trash) qs.set('trash', 'true')
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    const res = await request<{
      boards: BoardSummaryDTO[]
      trashCount?: number
    }>(`/api/boards${suffix}`)
    return {
      boards: res.boards ?? [],
      trashCount: res.trashCount ?? 0,
    }
  },

  async createBoard(body: {
    title: string
    description?: string
    spaceId?: string
    template?: BoardTemplate
    customTemplateId?: string
    accessMode?: AccessMode
    editorIds?: number[]
  }): Promise<BoardDetailDTO> {
    const res = await request<{ board: BoardDetailDTO }>('/api/boards', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    return res.board
  },

  async getBoard(id: string): Promise<BoardDetailDTO> {
    const res = await request<{ board: BoardDetailDTO }>(
      `/api/boards/${encodeURIComponent(id)}`,
    )
    return res.board
  },

  async updateBoard(
    id: string,
    body: {
      title?: string
      description?: string
      spaceId?: string
      starred?: boolean
      accessMode?: AccessMode
      editorIds?: number[]
    },
  ): Promise<BoardDetailDTO> {
    const res = await request<{ board: BoardDetailDTO }>(
      `/api/boards/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    )
    return res.board
  },

  async duplicateBoard(id: string, title?: string): Promise<BoardDetailDTO> {
    const res = await request<{ board: BoardDetailDTO }>(
      `/api/boards/${encodeURIComponent(id)}/duplicate`,
      {
        method: 'POST',
        body: JSON.stringify({ title: title ?? '' }),
      },
    )
    return res.board
  },

  async saveScene(
    id: string,
    body: {
      elements: readonly unknown[]
      appState?: Record<string, unknown>
      files?: Record<string, unknown>
    },
  ): Promise<{ id: string; version: number; elementCount: number; updatedAt: string }> {
    const res = await request<{
      board: { id: string; version: number; elementCount: number; updatedAt: string }
    }>(`/api/boards/${encodeURIComponent(id)}/scene`, {
      method: 'PUT',
      body: JSON.stringify(body),
    })
    return res.board
  },

  async updateShare(
    id: string,
    body: {
      enabled?: boolean
      mode?: ShareMode
      password?: string
      resetToken?: boolean
    },
  ): Promise<{
    shareEnabled: boolean
    shareToken: string
    shareMode: ShareMode
    shareHasPassword: boolean
    updatedAt: string
  }> {
    return request(
      `/api/boards/${encodeURIComponent(id)}/share`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    )
  },

  async deleteBoard(id: string): Promise<void> {
    await request(`/api/boards/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  async restoreBoard(id: string): Promise<BoardDetailDTO> {
    const res = await request<{ board: BoardDetailDTO }>(
      `/api/boards/${encodeURIComponent(id)}/restore`,
      { method: 'POST' },
    )
    return res.board
  },

  async permanentDeleteBoard(id: string): Promise<void> {
    await request(`/api/boards/${encodeURIComponent(id)}/permanent`, {
      method: 'DELETE',
    })
  },

  async listSnapshots(boardId: string): Promise<SnapshotDTO[]> {
    const res = await request<{ snapshots: SnapshotDTO[] }>(
      `/api/boards/${encodeURIComponent(boardId)}/snapshots`,
    )
    return res.snapshots ?? []
  },

  async createSnapshot(boardId: string, label?: string): Promise<SnapshotDTO> {
    const res = await request<{ snapshot: SnapshotDTO }>(
      `/api/boards/${encodeURIComponent(boardId)}/snapshots`,
      {
        method: 'POST',
        body: JSON.stringify({ label: label ?? '' }),
      },
    )
    return res.snapshot
  },

  async restoreSnapshot(
    boardId: string,
    snapshotId: string,
  ): Promise<BoardDetailDTO> {
    const res = await request<{ board: BoardDetailDTO }>(
      `/api/boards/${encodeURIComponent(boardId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      { method: 'POST' },
    )
    return res.board
  },

  async listComments(boardId: string): Promise<CommentDTO[]> {
    const res = await request<{ comments: CommentDTO[] }>(
      `/api/boards/${encodeURIComponent(boardId)}/comments`,
    )
    return res.comments ?? []
  },

  async createComment(boardId: string, content: string): Promise<CommentDTO> {
    const res = await request<{ comment: CommentDTO }>(
      `/api/boards/${encodeURIComponent(boardId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ content }),
      },
    )
    return res.comment
  },

  async deleteComment(boardId: string, commentId: string): Promise<void> {
    await request(
      `/api/boards/${encodeURIComponent(boardId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    )
  },

  // ---- External Guest Public Endpoints ----

  async getPublicBoard(token: string, ticket?: string): Promise<PublicBoardDTO> {
    const res = await request<{ board: PublicBoardDTO }>(
      `/api/public/boards/${encodeURIComponent(token)}`,
      {
        skipAuth: true,
        headers: guestHeaders(ticket),
      },
    )
    return res.board
  },

  async verifyPublicPasscode(
    token: string,
    password: string,
  ): Promise<{ verified: boolean; ticket: string }> {
    return request<{ verified: boolean; ticket: string }>(
      `/api/public/boards/${encodeURIComponent(token)}/verify`,
      {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ password }),
      },
    )
  },

  async listPublicComments(
    token: string,
    ticket?: string,
  ): Promise<CommentDTO[]> {
    const res = await request<{ comments: CommentDTO[] }>(
      `/api/public/boards/${encodeURIComponent(token)}/comments`,
      {
        skipAuth: true,
        headers: guestHeaders(ticket),
      },
    )
    return res.comments ?? []
  },

  async createPublicComment(
    token: string,
    body: { guestName: string; content: string },
    ticket?: string,
  ): Promise<CommentDTO> {
    const res = await request<{ comment: CommentDTO }>(
      `/api/public/boards/${encodeURIComponent(token)}/comments`,
      {
        method: 'POST',
        skipAuth: true,
        headers: guestHeaders(ticket),
        body: JSON.stringify(body),
      },
    )
    return res.comment
  },

  async savePublicScene(
    token: string,
    body: {
      guestName?: string
      elements: readonly unknown[]
      appState?: Record<string, unknown>
      files?: Record<string, unknown>
    },
    ticket?: string,
  ): Promise<{ id: string; version: number; elementCount: number; updatedAt: string }> {
    const res = await request<{
      board: { id: string; version: number; elementCount: number; updatedAt: string }
    }>(`/api/public/boards/${encodeURIComponent(token)}/scene`, {
      method: 'PUT',
      skipAuth: true,
      headers: guestHeaders(ticket),
      body: JSON.stringify(body),
    })
    return res.board
  },
}
