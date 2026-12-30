import { getAuthToken } from './host'
import type {
  ComponentItem,
  ConflictDiff,
  DashboardStats,
  FormatType,
  GlossaryTerm,
  ImportDiff,
  Project,
  ProjectMember,
  QAIssue,
  QAResult,
  QARuleConfig,
  Release,
  ReleaseBlocker,
  ReleaseCoverageReport,
  Role,
  TMEntry,
  TMSuggestion,
  Translation,
  TranslationHistory,
  Unit,
  UnitComment,
  User,
} from './types'

const API_BASE = '/apps/l10n/api'

export class ApiError extends Error {
  status: number
  code: string
  conflict?: ConflictDiff
  issues?: QAIssue[]
  blockers?: ReleaseBlocker[]

  constructor(
    status: number,
    code: string,
    message: string,
    extra?: { conflict?: ConflictDiff; issues?: QAIssue[]; blockers?: ReleaseBlocker[] },
  ) {
    super(message)
    this.status = status
    this.code = code
    this.conflict = extra?.conflict
    this.issues = extra?.issues
    this.blockers = extra?.blockers
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(init?.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers })
  const text = await resp.text()
  let data: Record<string, unknown> = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { message: text }
    }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(data.error || 'error'),
      String(data.message || resp.statusText),
      {
        conflict: data.conflict as ConflictDiff | undefined,
        issues: data.issues as QAIssue[] | undefined,
        blockers: data.blockers as ReleaseBlocker[] | undefined,
      },
    )
  }
  return data as T
}

export async function downloadAuthorizedFile(path: string, fallbackName: string): Promise<void> {
  const token = await getAuthToken()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const resp = await fetch(`${API_BASE}${path}`, { headers })
  if (!resp.ok) {
    let msg = resp.statusText
    try {
      const errJson = (await resp.json()) as { message?: string }
      if (errJson.message) msg = errJson.message
    } catch {
      // ignore
    }
    throw new ApiError(resp.status, 'download_failed', msg)
  }
  const blob = await resp.blob()
  const cd = resp.headers.get('Content-Disposition') || ''
  const match = cd.match(/filename="?([^"]+)"?/i)
  const filename = match?.[1] || fallbackName
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  getMe: () => request<{ user: User; dashboard: DashboardStats; version: string }>('/me'),

  getDashboard: () => request<{ stats: DashboardStats; projects: Project[] }>('/dashboard'),

  listProjects: () => request<{ projects: Project[] }>('/projects'),

  getProject: (projectId: string) =>
    request<{
      project: Project
      components: ComponentItem[]
      members: ProjectMember[]
      coverage: ReleaseCoverageReport
    }>(`/projects/${encodeURIComponent(projectId)}`),

  createProject: (payload: {
    slug?: string
    name: string
    description?: string
    branch?: string
    sourceLocale: string
    targetLocales: string[]
    fallbackPolicy: 'block' | 'source'
    notifyDialogId?: number
    dueDate?: string
    qaRules?: QARuleConfig
  }) => request<{ project: Project }>('/projects', { method: 'POST', body: JSON.stringify(payload) }),

  updateProject: (
    projectId: string,
    payload: {
      name: string
      description?: string
      branch?: string
      targetLocales: string[]
      fallbackPolicy: 'block' | 'source'
      notifyDialogId?: number
      dueDate?: string
      qaRules?: QARuleConfig
    },
  ) =>
    request<{ project: Project }>(`/projects/${encodeURIComponent(projectId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  listMembers: (projectId: string) =>
    request<{ members: ProjectMember[] }>(`/projects/${encodeURIComponent(projectId)}/members`),

  upsertMember: (
    projectId: string,
    payload: { userId: number; userName: string; role: Role; allowedLocales: string[] },
  ) =>
    request<{ member: ProjectMember }>(`/projects/${encodeURIComponent(projectId)}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteMember: (projectId: string, userId: number) =>
    request<{ ok: boolean }>(`/projects/${encodeURIComponent(projectId)}/members/${userId}`, {
      method: 'DELETE',
    }),

  listComponents: (projectId: string) =>
    request<{ components: ComponentItem[] }>(`/projects/${encodeURIComponent(projectId)}/components`),

  createComponent: (
    projectId: string,
    payload: { name: string; slug?: string; format: FormatType; fileTemplate?: string },
  ) =>
    request<{ component: ComponentItem }>(`/projects/${encodeURIComponent(projectId)}/components`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  previewImport: (
    componentId: string,
    payload: { filename: string; format?: string; content: string },
  ) =>
    request<{ diff: ImportDiff }>(
      `/components/${encodeURIComponent(componentId)}/import/preview`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  confirmImport: (
    componentId: string,
    payload: {
      filename: string
      format?: string
      content: string
      renameMap?: Record<string, string>
    },
  ) =>
    request<{ revisionId: string; revNumber: number; diff: ImportDiff }>(
      `/components/${encodeURIComponent(componentId)}/import/confirm`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  listUnits: (
    projectId: string,
    params: { componentId?: string; locale?: string; status?: string; q?: string; limit?: number },
  ) => {
    const sp = new URLSearchParams()
    if (params.componentId && params.componentId !== 'all') sp.set('componentId', params.componentId)
    if (params.locale) sp.set('locale', params.locale)
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.q) sp.set('q', params.q)
    if (params.limit) sp.set('limit', String(params.limit))
    return request<{ units: Unit[]; total: number; locale: string }>(
      `/projects/${encodeURIComponent(projectId)}/units?${sp.toString()}`,
    )
  },

  updateUnitMeta: (
    unitId: string,
    payload: { context?: string; maxLength?: number; screenshotUrl?: string; status?: 'active' | 'deprecated' },
  ) =>
    request<{ unit: Unit }>(`/units/${encodeURIComponent(unitId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  saveTranslation: (
    unitId: string,
    locale: string,
    payload: {
      text: string
      pluralForms?: Record<string, string>
      action: 'save_draft' | 'submit_review' | 'approve' | 'reject'
      expectedVersion?: number
      expectedSourceRev?: number
      waiverReason?: string
      reviewComment?: string
    },
  ) =>
    request<{ translation: Translation }>(
      `/units/${encodeURIComponent(unitId)}/translations/${encodeURIComponent(locale)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  listHistory: (unitId: string, locale: string) =>
    request<{ history: TranslationHistory[] }>(
      `/units/${encodeURIComponent(unitId)}/history?locale=${encodeURIComponent(locale)}`,
    ),

  listComments: (unitId: string) =>
    request<{ comments: UnitComment[] }>(`/units/${encodeURIComponent(unitId)}/comments`),

  addComment: (unitId: string, payload: { locale: string; body: string }) =>
    request<{ comment: UnitComment }>(`/units/${encodeURIComponent(unitId)}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  batchClaim: (
    projectId: string,
    payload: { locale: string; unitIds: string[]; assigneeId: number; assigneeName: string },
  ) =>
    request<{ claimed: number }>(`/projects/${encodeURIComponent(projectId)}/batch-claim`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkQA: (payload: {
    projectId: string
    source: string
    pluralSource?: string
    target: string
    pluralTargets?: Record<string, string>
    locale: string
    maxLength?: number
  }) => request<QAResult>('/qa/check', { method: 'POST', body: JSON.stringify(payload) }),

  listGlossary: (projectId: string, locale?: string, q?: string) => {
    const sp = new URLSearchParams()
    if (locale && locale !== 'all') sp.set('locale', locale)
    if (q) sp.set('q', q)
    return request<{ terms: GlossaryTerm[] }>(
      `/projects/${encodeURIComponent(projectId)}/glossary?${sp.toString()}`,
    )
  },

  createGlossary: (
    projectId: string,
    payload: {
      term: string
      targetLocale: string
      translation: string
      description: string
      doNotTranslate: boolean
      forbidden: boolean
    },
  ) =>
    request<{ term: GlossaryTerm }>(`/projects/${encodeURIComponent(projectId)}/glossary`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateGlossary: (
    projectId: string,
    termId: string,
    payload: {
      term: string
      targetLocale: string
      translation: string
      description: string
      doNotTranslate: boolean
      forbidden: boolean
    },
  ) =>
    request<{ term: GlossaryTerm }>(
      `/projects/${encodeURIComponent(projectId)}/glossary/${encodeURIComponent(termId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  deleteGlossary: (projectId: string, termId: string) =>
    request<{ ok: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/glossary/${encodeURIComponent(termId)}`,
      { method: 'DELETE' },
    ),

  listMemory: (projectId: string, locale?: string, q?: string) => {
    const sp = new URLSearchParams()
    if (locale && locale !== 'all') sp.set('locale', locale)
    if (q) sp.set('q', q)
    return request<{ entries: TMEntry[] }>(
      `/projects/${encodeURIComponent(projectId)}/memory?${sp.toString()}`,
    )
  },

  suggestMemory: (projectId: string, payload: { locale: string; sourceText: string; limit?: number }) =>
    request<{ suggestions: TMSuggestion[] }>(
      `/projects/${encodeURIComponent(projectId)}/memory/suggest`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  getCoverage: (projectId: string) =>
    request<ReleaseCoverageReport>(`/projects/${encodeURIComponent(projectId)}/coverage`),

  listReleases: (projectId: string) =>
    request<{ releases: Release[] }>(`/projects/${encodeURIComponent(projectId)}/releases`),

  createRelease: (
    projectId: string,
    payload: { versionTag: string; notes: string; fallbackPolicy: 'block' | 'source' },
  ) =>
    request<{ release: Release }>(`/projects/${encodeURIComponent(projectId)}/releases`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  notifyBlockers: (projectId: string, dialogId?: number) =>
    request<{ sent: boolean; dialogId: number; message: string }>(
      `/projects/${encodeURIComponent(projectId)}/notify-blockers`,
      { method: 'POST', body: JSON.stringify({ dialogId: dialogId || 0 }) },
    ),
}
