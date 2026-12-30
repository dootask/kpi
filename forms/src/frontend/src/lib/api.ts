import { getAppTokenSafe } from '@/lib/dootask'
import type {
  AuthUser,
  DooTaskDialogLite,
  DooTaskProjectLite,
  FormDTO,
  FormField,
  FormResponseDTO,
  FormSettings,
  FormStatsDTO,
  FormStatus,
  FormTemplate,
  PublicFormDTO,
  UploadedFileRef,
  UserLite,
} from '@/lib/types'

const BASE = '/apps/forms/api'

export class ApiError extends Error {
  status: number
  code?: string
  details?: unknown
  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { skipAuth?: boolean },
): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has('Content-Type') && init?.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json')
  }
  if (!init?.skipAuth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      String(data.error || data.message || `Request failed (${res.status})`),
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
      data.details,
    )
  }
  return data as T
}

export const formsApi = {
  getMe: () =>
    apiFetch<{
      user: AuthUser
      version: string
      botReady: boolean
      botName: string
    }>('/me'),

  resolveUsers: (userIds: Array<number>) =>
    apiFetch<{ users: Record<number, UserLite> }>('/users/resolve', {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    }),

  listTemplates: () => apiFetch<{ items: Array<FormTemplate> }>('/templates'),

  listProjects: () => apiFetch<{ items: Array<DooTaskProjectLite> }>('/projects'),

  listDialogs: () => apiFetch<{ items: Array<DooTaskDialogLite> }>('/dialogs'),

  listForms: (params?: { status?: string; keyword?: string }) => {
    const qs = new URLSearchParams()
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiFetch<{ items: Array<FormDTO>; total: number }>(`/forms${suffix}`)
  },

  getForm: (id: string) => apiFetch<{ form: FormDTO }>(`/forms/${id}`),

  createForm: (body: {
    templateKey?: string
    title?: string
    description?: string
    status?: FormStatus
    fields?: Array<FormField>
    settings?: Partial<FormSettings>
  }) =>
    apiFetch<{ form: FormDTO }>('/forms', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateForm: (
    id: string,
    body: {
      title?: string
      description?: string
      status?: FormStatus
      fields?: Array<FormField>
      settings?: Partial<FormSettings>
    },
  ) =>
    apiFetch<{ form: FormDTO; automationNotices?: Array<string> }>(`/forms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateStatus: (id: string, status: FormStatus) =>
    apiFetch<{ form: FormDTO }>(`/forms/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  toggleSubscription: (id: string, subscribed?: boolean) =>
    apiFetch<{
      subscribed: boolean
      notifyUserIds: Array<number>
      form: FormDTO
    }>(`/forms/${id}/subscription`, {
      method: 'POST',
      body: JSON.stringify(subscribed === undefined ? {} : { subscribed }),
    }),

  sendTestNotification: (id: string) =>
    apiFetch<{ ok: boolean; botReady: boolean; error?: string }>(
      `/forms/${id}/test-notify`,
      { method: 'POST' },
    ),

  duplicateForm: (id: string) =>
    apiFetch<{ form: FormDTO }>(`/forms/${id}/duplicate`, {
      method: 'POST',
    }),

  deleteForm: (id: string) =>
    apiFetch<{ ok: boolean }>(`/forms/${id}`, {
      method: 'DELETE',
    }),

  listResponses: (
    formId: string,
    params?: { keyword?: string; page?: number; pageSize?: number },
  ) => {
    const qs = new URLSearchParams()
    if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
    if (params?.page) qs.set('page', String(params.page))
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiFetch<{
      items: Array<FormResponseDTO>
      total: number
      page: number
      pageSize: number
    }>(`/forms/${formId}/responses${suffix}`)
  },

  deleteResponse: (formId: string, responseId: string) =>
    apiFetch<{ ok: boolean }>(`/forms/${formId}/responses/${responseId}`, {
      method: 'DELETE',
    }),

  getResponse: (formId: string, responseId: string) =>
    apiFetch<{ response: FormResponseDTO }>(
      `/forms/${formId}/responses/${responseId}`,
    ),

  convertResponseToTask: (
    formId: string,
    responseId: string,
    body: { projectId: number; title?: string; ownerIds?: Array<number> },
  ) =>
    apiFetch<{
      taskId: number
      taskTitle: string
      response: FormResponseDTO
    }>(`/forms/${formId}/responses/${responseId}/task`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getStats: (formId: string, days: 7 | 14 = 7) =>
    apiFetch<{ stats: FormStatsDTO }>(`/forms/${formId}/stats?days=${days}`),

  createExportShortLink: (body: {
    filename: string
    contentBase64: string
    mime?: string
  }) =>
    apiFetch<{
      url: string
      downloadUrl: string
      token: string
      filename: string
      expiresIn: number
    }>('/exports', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  exportCsv: async (formId: string, filenameFallback = 'responses.csv') => {
    const token = await getAppTokenSafe()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${BASE}/forms/${formId}/export`, { headers })
    if (!res.ok) throw new Error('导出 CSV 失败')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filenameFallback
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },

  getPublicForm: (shareToken: string, password?: string) =>
    apiFetch<{ form: PublicFormDTO }>(`/public/${encodeURIComponent(shareToken)}`, {
      skipAuth: true,
      headers: password !== undefined ? { 'X-Form-Password': password } : undefined,
    }),

  submitPublicForm: async (
    shareToken: string,
    body: {
      answers: Record<string, unknown>
      password?: string
      submitterName?: string
      clientFingerprint?: string
    },
    attachAuthIfHosted = false,
  ) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (attachAuthIfHosted) {
      const token = await getAppTokenSafe()
      if (token) headers.Authorization = `Bearer ${token}`
    }
    const res = await fetch(
      `${BASE}/public/${encodeURIComponent(shareToken)}/submit`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      },
    )
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      throw new ApiError(
        String(data.error || data.message || `Submit failed (${res.status})`),
        res.status,
        typeof data.code === 'string' ? data.code : undefined,
        data.details,
      )
    }
    return data as {
      response: FormResponseDTO
      receiptCode?: string | null
      linkedTaskId?: number | null
      successMessage: string
    }
  },

  uploadAuthFile: async (
    file: File,
    kind: 'image' | 'file',
    meta?: { formId?: string; fieldId?: string; maxSizeMb?: number },
  ): Promise<UploadedFileRef> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('kind', kind)
    if (meta?.formId) fd.append('formId', meta.formId)
    if (meta?.fieldId) fd.append('fieldId', meta.fieldId)
    if (meta?.maxSizeMb) fd.append('maxSizeMb', String(meta.maxSizeMb))
    const headers: Record<string, string> = {}
    const token = await getAppTokenSafe()
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`${BASE}/uploads`, {
      method: 'POST',
      headers,
      body: fd,
    })
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      throw new ApiError(
        String(data.error || data.message || `Upload failed (${res.status})`),
        res.status,
      )
    }
    return data.file as UploadedFileRef
  },

  uploadPublicFile: async (
    shareToken: string,
    file: File,
    fieldId: string,
    options?: { password?: string; attachAuthIfHosted?: boolean },
  ): Promise<UploadedFileRef> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('fieldId', fieldId)
    const headers: Record<string, string> = {}
    if (options?.password) headers['X-Form-Password'] = options.password
    if (options?.attachAuthIfHosted) {
      const token = await getAppTokenSafe()
      if (token) headers.Authorization = `Bearer ${token}`
    }
    const res = await fetch(
      `${BASE}/public/${encodeURIComponent(shareToken)}/upload`,
      {
        method: 'POST',
        headers,
        body: fd,
      },
    )
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      throw new ApiError(
        String(data.error || data.message || `Upload failed (${res.status})`),
        res.status,
      )
    }
    return data.file as UploadedFileRef
  },

  signDownload: (fileId: string) =>
    apiFetch<{ downloadUrl: string; filename: string; expiresIn: number }>(
      '/downloads/sign',
      {
        method: 'POST',
        body: JSON.stringify({ fileId }),
      },
    ),

  signExportDownload: (exportFormId: string, format: 'xlsx' | 'csv') =>
    apiFetch<{ downloadUrl: string; filename: string; expiresIn: number }>(
      '/downloads/sign',
      {
        method: 'POST',
        body: JSON.stringify({ exportFormId, format }),
      },
    ),
}
