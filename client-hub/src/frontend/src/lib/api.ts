import { getAuthToken } from './dootask'
import type {
  AuthUser,
  ClientRequestKind,
  ClientRequestRecord,
  CommentRecord,
  DeliverableRecord,
  DownloadLogRecord,
  MilestoneRecord,
  PortalVisitRecord,
  ProjectDetailResponse,
  ProjectListResponse,
  ProjectRecord,
  ProjectTemplateRecord,
  ProjectUpdateRecord,
  PublicPortalResponse,
  TemplateCategory,
  TemplateMilestoneItem,
  TemplateRequestItem,
} from './types'

const BASE = '/apps/client-hub/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  options: { auth?: boolean; passcode?: string } = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (options.auth !== false) {
    const token = await getAuthToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (options.passcode) {
    headers.set('X-Portal-Passcode', options.passcode)
  }
  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  })

  if (!res.ok) {
    let code = 'REQUEST_FAILED'
    let message = `HTTP ${res.status}`
    try {
      const data = await res.json()
      if (data && typeof data === 'object') {
        code = String(data.code || data.error || code)
        message = String(data.message || message)
      }
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(res.status, code, message)
  }
  return (await res.json()) as T
}

export const clientHubApi = {
  getMe() {
    return request<{ user: AuthUser; version: string }>('/me')
  },

  // =========================================================================
  // Project Templates
  // =========================================================================
  listTemplates() {
    return request<{ templates: ProjectTemplateRecord[] }>('/templates')
  },

  createTemplate(payload: {
    name: string
    category?: TemplateCategory
    description?: string
    accentColor?: string
    welcomeMessage?: string
    milestones: TemplateMilestoneItem[]
    requests: TemplateRequestItem[]
  }) {
    return request<{ template: ProjectTemplateRecord }>('/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateTemplate(
    templateId: string,
    payload: {
      name: string
      category?: TemplateCategory
      description?: string
      accentColor?: string
      welcomeMessage?: string
      milestones: TemplateMilestoneItem[]
      requests: TemplateRequestItem[]
    },
  ) {
    return request<{ template: ProjectTemplateRecord }>(
      `/templates/${encodeURIComponent(templateId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },

  deleteTemplate(templateId: string) {
    return request<{ ok: boolean }>(
      `/templates/${encodeURIComponent(templateId)}`,
      { method: 'DELETE' },
    )
  },

  saveProjectAsTemplate(
    projectId: string,
    payload: { name?: string; description?: string; category?: TemplateCategory },
  ) {
    return request<{ template: ProjectTemplateRecord }>(
      `/projects/${encodeURIComponent(projectId)}/save-as-template`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  listProjects(params?: { search?: string; status?: string }) {
    const qs = new URLSearchParams()
    if (params?.search) qs.set('search', params.search)
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<ProjectListResponse>(`/projects${suffix}`)
  },

  getProjectDetail(id: string, markRead = false) {
    const q = markRead ? '?markRead=1' : ''
    return request<ProjectDetailResponse>(
      `/projects/${encodeURIComponent(id)}${q}`,
    )
  },

  createProject(payload: {
    name: string
    clientName: string
    contactName?: string
    contactEmail?: string
    description?: string
    welcomeMessage?: string
    accentColor?: string
    status?: string
    ownerId?: number
    ownerName?: string
    portalEnabled?: boolean
    passcode?: string
    expiresAt?: string
    templateId?: string
  }) {
    return request<{ project: ProjectRecord }>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateProject(
    id: string,
    payload: {
      name: string
      clientName: string
      contactName?: string
      contactEmail?: string
      description?: string
      welcomeMessage?: string
      accentColor?: string
      status?: string
      ownerId?: number
      ownerName?: string
      portalEnabled?: boolean
      passcode?: string
      clearPasscode?: boolean
      expiresAt?: string
    },
  ) {
    return request<{ project: ProjectRecord }>(
      `/projects/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },

  deleteProject(id: string) {
    return request<{ ok: boolean }>(`/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  resetProjectToken(id: string) {
    return request<{ project: ProjectRecord }>(
      `/projects/${encodeURIComponent(id)}/reset-token`,
      { method: 'POST' },
    )
  },

  createMilestone(
    projectId: string,
    payload: {
      title: string
      description?: string
      dueDate?: string
      ownerId?: number
      ownerName?: string
      status?: string
      sortOrder?: number
    },
  ) {
    return request<{ milestone: MilestoneRecord }>(
      `/projects/${encodeURIComponent(projectId)}/milestones`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  updateMilestone(
    projectId: string,
    milestoneId: string,
    payload: {
      title: string
      description?: string
      dueDate?: string
      ownerId?: number
      ownerName?: string
      status?: string
      sortOrder?: number
    },
  ) {
    return request<{ milestone: MilestoneRecord }>(
      `/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },

  deleteMilestone(projectId: string, milestoneId: string) {
    return request<{ ok: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
      { method: 'DELETE' },
    )
  },

  uploadDeliverableFile(
    projectId: string,
    formData: FormData,
  ) {
    return request<{ deliverable: DeliverableRecord }>(
      `/projects/${encodeURIComponent(projectId)}/deliverables`,
      {
        method: 'POST',
        body: formData,
      },
    )
  },

  createDeliverableLink(
    projectId: string,
    payload: {
      title: string
      packageName: string
      version: string
      description?: string
      milestoneId?: string
      externalUrl: string
    },
  ) {
    return request<{ deliverable: DeliverableRecord }>(
      `/projects/${encodeURIComponent(projectId)}/deliverables`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, kind: 'link' }),
      },
    )
  },

  deleteDeliverable(projectId: string, deliverableId: string) {
    return request<{ ok: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/deliverables/${encodeURIComponent(deliverableId)}`,
      { method: 'DELETE' },
    )
  },

  async downloadInternalDeliverable(
    projectId: string,
    deliverable: DeliverableRecord,
  ): Promise<void> {
    if (deliverable.kind === 'link') {
      window.open(deliverable.externalUrl, '_blank', 'noopener,noreferrer')
      return
    }
    const token = await getAuthToken()
    const res = await fetch(
      `${BASE}/projects/${encodeURIComponent(projectId)}/deliverables/${encodeURIComponent(deliverable.id)}/download`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      },
    )
    if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD_FAILED', '下载失败')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = deliverable.fileName || deliverable.title
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },

  listDownloadLogs(projectId: string) {
    return request<{ downloadLogs: DownloadLogRecord[] }>(
      `/projects/${encodeURIComponent(projectId)}/downloads`,
    )
  },

  listPortalVisits(projectId: string) {
    return request<{ portalVisits: PortalVisitRecord[] }>(
      `/projects/${encodeURIComponent(projectId)}/visits`,
    )
  },

  // =========================================================================
  // Client Requests (Internal Management & Review)
  // =========================================================================
  createClientRequest(
    projectId: string,
    payload: {
      title: string
      description?: string
      kind: ClientRequestKind
      required?: boolean
      dueDate?: string
      sortOrder?: number
    },
  ) {
    return request<{ clientRequest: ClientRequestRecord }>(
      `/projects/${encodeURIComponent(projectId)}/requests`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  updateClientRequest(
    projectId: string,
    requestId: string,
    payload: {
      title: string
      description?: string
      kind: ClientRequestKind
      required?: boolean
      dueDate?: string
      sortOrder?: number
    },
  ) {
    return request<{ clientRequest: ClientRequestRecord }>(
      `/projects/${encodeURIComponent(projectId)}/requests/${encodeURIComponent(requestId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    )
  },

  deleteClientRequest(projectId: string, requestId: string) {
    return request<{ ok: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/requests/${encodeURIComponent(requestId)}`,
      { method: 'DELETE' },
    )
  },

  reviewClientRequest(
    projectId: string,
    requestId: string,
    payload: { action: 'approve' | 'request_revision'; reviewNote?: string },
  ) {
    return request<{ clientRequest: ClientRequestRecord }>(
      `/projects/${encodeURIComponent(projectId)}/requests/${encodeURIComponent(requestId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  async downloadInternalClientRequest(
    projectId: string,
    reqItem: ClientRequestRecord,
  ): Promise<void> {
    const token = await getAuthToken()
    const res = await fetch(
      `${BASE}/projects/${encodeURIComponent(projectId)}/requests/${encodeURIComponent(reqItem.id)}/download`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      },
    )
    if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD_FAILED', '下载失败')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = reqItem.fileName || reqItem.title
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },

  createUpdate(
    projectId: string,
    payload: {
      title: string
      content: string
      visibility: 'client' | 'internal'
      kind?: string
    },
  ) {
    return request<{ update: ProjectUpdateRecord }>(
      `/projects/${encodeURIComponent(projectId)}/updates`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  deleteUpdate(projectId: string, updateId: string) {
    return request<{ ok: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/updates/${encodeURIComponent(updateId)}`,
      { method: 'DELETE' },
    )
  },

  createTeamComment(
    projectId: string,
    payload: { content: string; milestoneId?: string },
  ) {
    return request<{ comment: CommentRecord }>(
      `/projects/${encodeURIComponent(projectId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  deleteComment(projectId: string, commentId: string) {
    return request<{ ok: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    )
  },

  // =========================================================================
  // Public Client Portal API (login-free, passcode header)
  // =========================================================================
  getPublicPortal(
    token: string,
    passcode?: string,
    options?: { silent?: boolean; visitor?: string },
  ) {
    const qs = new URLSearchParams()
    if (options?.silent) qs.set('silent', '1')
    if (options?.visitor) qs.set('visitor', options.visitor)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<PublicPortalResponse>(
      `/public/portal/${encodeURIComponent(token)}${suffix}`,
      {},
      { auth: false, passcode },
    )
  },

  submitPublicClientRequestFile(
    token: string,
    requestId: string,
    formData: FormData,
    passcode?: string,
  ) {
    return request<{ clientRequest: ClientRequestRecord }>(
      `/public/portal/${encodeURIComponent(token)}/requests/${encodeURIComponent(requestId)}/submit`,
      {
        method: 'POST',
        body: formData,
      },
      { auth: false, passcode },
    )
  },

  submitPublicClientRequestConfirm(
    token: string,
    requestId: string,
    payload: { submittedBy: string; note?: string },
    passcode?: string,
  ) {
    return request<{ clientRequest: ClientRequestRecord }>(
      `/public/portal/${encodeURIComponent(token)}/requests/${encodeURIComponent(requestId)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { auth: false, passcode },
    )
  },

  buildPublicRequestDownloadUrl(
    token: string,
    requestId: string,
    options?: { passcode?: string; inline?: boolean },
  ): string {
    const qs = new URLSearchParams()
    if (options?.passcode) qs.set('passcode', options.passcode)
    if (options?.inline) qs.set('inline', '1')
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return `${BASE}/public/portal/${encodeURIComponent(token)}/requests/${encodeURIComponent(requestId)}/download${suffix}`
  },

  verifyPublicPasscode(token: string, passcode: string) {
    return request<{ ok: boolean }>(
      `/public/portal/${encodeURIComponent(token)}/verify`,
      {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      },
      { auth: false },
    )
  },

  submitPublicAcceptance(
    token: string,
    milestoneId: string,
    payload: {
      action: 'approve' | 'request_changes'
      signerName: string
      note?: string
      signatureType?: 'drawn' | 'typed'
      signatureData?: string
    },
    passcode?: string,
  ) {
    return request<{ milestone: MilestoneRecord }>(
      `/public/portal/${encodeURIComponent(token)}/milestones/${encodeURIComponent(milestoneId)}/accept`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { auth: false, passcode },
    )
  },

  postPublicComment(
    token: string,
    payload: { authorName: string; content: string; milestoneId?: string },
    passcode?: string,
  ) {
    return request<{ comment: CommentRecord }>(
      `/public/portal/${encodeURIComponent(token)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { auth: false, passcode },
    )
  },

  buildPublicDownloadUrl(
    token: string,
    deliverableId: string,
    options?: { passcode?: string; visitor?: string; inline?: boolean },
  ): string {
    const qs = new URLSearchParams()
    if (options?.passcode) qs.set('passcode', options.passcode)
    if (options?.visitor) qs.set('visitor', options.visitor)
    if (options?.inline) qs.set('inline', '1')
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return `${BASE}/public/portal/${encodeURIComponent(token)}/deliverables/${encodeURIComponent(deliverableId)}/download${suffix}`
  },
}
