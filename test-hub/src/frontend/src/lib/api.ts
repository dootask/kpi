import { getAppTokenSafe, invalidateAppTokenCache } from '#/lib/dootask'
import type {
  CasePriority,
  CaseType,
  DooTaskDialogLite,
  DooTaskProjectLite,
  DooTaskTaskLite,
  ExecutionStatus,
  ImportPreviewResult,
  LinkedBug,
  MeResponse,
  PlanStatus,
  QualityReportSummary,
  StepResult,
  TestCase,
  TestModule,
  TestPlan,
  TestPlanItem,
} from '#/lib/types'

const BASE = '/apps/test-hub/api'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAppTokenSafe()
  const headers = new Headers(init?.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (
    init?.body &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    code?: string
  } & T
  if (!res.ok) {
    if (res.status === 401) {
      invalidateAppTokenCache()
    }
    throw new ApiError(
      data.error || `请求失败 (${res.status})`,
      res.status,
      data.code,
    )
  }
  return data
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me')
}

export function fetchDooTaskProjects(): Promise<{
  items: Array<DooTaskProjectLite>
}> {
  return apiFetch('/dootask/projects')
}

export function fetchDooTaskTasks(params: {
  projectId?: number
  taskId?: number
}): Promise<{ items: Array<DooTaskTaskLite> }> {
  const q = new URLSearchParams()
  if (params.projectId) q.set('projectId', String(params.projectId))
  if (params.taskId) q.set('taskId', String(params.taskId))
  return apiFetch(`/dootask/tasks?${q.toString()}`)
}

export function fetchDooTaskGroups(
  query?: string,
): Promise<{ items: Array<DooTaskDialogLite> }> {
  const q = new URLSearchParams()
  if (query?.trim()) q.set('q', query.trim())
  const qs = q.toString()
  return apiFetch(`/dootask/groups${qs ? `?${qs}` : ''}`)
}

// ---- Modules ----

export function createModuleApi(payload: {
  projectId: number
  parentId?: string | null
  name: string
}): Promise<{ module: TestModule }> {
  return apiFetch('/modules', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateModuleApi(
  id: string,
  payload: { name?: string; parentId?: string | null },
): Promise<{ module: TestModule }> {
  return apiFetch(`/modules/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteModuleApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/modules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// ---- Cases ----

export function fetchCases(params: {
  projectId: number
  moduleId?: string
  priority?: CasePriority | 'all'
  caseType?: CaseType | 'all'
  keyword?: string
}): Promise<{
  items: Array<TestCase>
  total: number
  allProjectCasesCount: number
  modules: Array<TestModule>
  projectId: number
}> {
  const q = new URLSearchParams()
  q.set('projectId', String(params.projectId))
  if (params.moduleId && params.moduleId !== 'all') q.set('moduleId', params.moduleId)
  if (params.priority && params.priority !== 'all') q.set('priority', params.priority)
  if (params.caseType && params.caseType !== 'all') q.set('caseType', params.caseType)
  if (params.keyword?.trim()) q.set('keyword', params.keyword.trim())
  return apiFetch(`/cases?${q.toString()}`)
}

export function fetchCaseDetail(id: string): Promise<{ testCase: TestCase }> {
  return apiFetch(`/cases/${encodeURIComponent(id)}`)
}

export function createCaseApi(
  payload: Record<string, unknown>,
): Promise<{ testCase: TestCase }> {
  return apiFetch('/cases', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateCaseApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ testCase: TestCase }> {
  return apiFetch(`/cases/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deleteCaseApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/cases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function duplicateCaseApi(
  id: string,
): Promise<{ testCase: TestCase }> {
  return apiFetch(`/cases/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
  })
}

export function batchCasesApi(payload: {
  projectId: number
  ids: Array<string>
  action: 'update_priority' | 'move_module' | 'delete'
  priority?: CasePriority
  moduleId?: string | null
}): Promise<{ ok: boolean; affected: number }> {
  return apiFetch('/cases/batch', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function createExportShortLinkApi(payload: {
  filename: string
  contentBase64: string
  mime?: string
}): Promise<{
  url: string
  token: string
  filename: string
}> {
  return apiFetch('/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function downloadCaseTemplateApi(): Promise<{
  url: string
  filename: string
}> {
  return apiFetch('/cases/template', { method: 'POST' })
}

export function previewCasesImportApi(
  file: File,
): Promise<{ preview: ImportPreviewResult }> {
  const form = new FormData()
  form.append('file', file)
  return apiFetch('/cases/import-preview', {
    method: 'POST',
    body: form,
  })
}

export function commitCasesImportApi(payload: {
  projectId: number
  defaultModuleId?: string | null
  rows: Array<{
    modulePath?: string
    title: string
    priority: CasePriority
    caseType: CaseType
    preconditions?: string
    steps?: Array<{ action: string; expected: string }>
    tags?: Array<string>
  }>
}): Promise<{ ok: boolean; createdCount: number }> {
  return apiFetch('/cases/import-commit', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function exportCasesExcelApi(payload: {
  projectId: number
  projectName?: string
  moduleId?: string
  priority?: CasePriority | 'all'
  caseType?: CaseType | 'all'
  keyword?: string
}): Promise<{ url: string; filename: string; count: number }> {
  return apiFetch('/cases/export', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---- Plans ----

export function fetchPlans(params?: {
  projectId?: number | 'all'
  status?: PlanStatus | 'all'
  keyword?: string
}): Promise<{ items: Array<TestPlan>; total: number }> {
  const q = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all') {
    q.set('projectId', String(params.projectId))
  }
  if (params?.status && params.status !== 'all') q.set('status', params.status)
  if (params?.keyword?.trim()) q.set('keyword', params.keyword.trim())
  const qs = q.toString()
  return apiFetch(`/plans${qs ? `?${qs}` : ''}`)
}

export function fetchPlanDetail(id: string): Promise<{ plan: TestPlan }> {
  return apiFetch(`/plans/${encodeURIComponent(id)}`)
}

export function createPlanApi(
  payload: Record<string, unknown>,
): Promise<{ plan: TestPlan }> {
  return apiFetch('/plans', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updatePlanApi(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ plan: TestPlan }> {
  return apiFetch(`/plans/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function deletePlanApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/plans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function updatePlanItemApi(
  planId: string,
  itemId: string,
  payload: {
    status?: ExecutionStatus
    actualResult?: string
    stepResults?: Array<StepResult>
    linkedBugs?: Array<LinkedBug>
  },
): Promise<{ item: TestPlanItem; plan: TestPlan }> {
  return apiFetch(
    `/plans/${encodeURIComponent(planId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export function syncPlanBugsApi(
  planId: string,
): Promise<{ plan: TestPlan; syncedCount: number }> {
  return apiFetch(`/plans/${encodeURIComponent(planId)}/sync-bugs`, {
    method: 'POST',
  })
}

export function exportPlanReportApi(
  planId: string,
): Promise<{ url: string; filename: string; count: number }> {
  return apiFetch(`/plans/${encodeURIComponent(planId)}/export`, {
    method: 'POST',
    body: JSON.stringify({ format: 'xlsx' }),
  })
}

export function notifyPlanReportApi(
  planId: string,
  payload: {
    dialogIds: Array<number>
    userIds: Array<number>
    note?: string
  },
): Promise<{
  ok: boolean
  sentGroups: number
  sentUsers: number
  errors: Array<string>
}> {
  return apiFetch(`/plans/${encodeURIComponent(planId)}/notify`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---- Reports ----

export function fetchQualityReportsSummary(params?: {
  projectId?: number | 'all'
  planId?: string | null
}): Promise<QualityReportSummary> {
  const q = new URLSearchParams()
  if (params?.projectId && params.projectId !== 'all') {
    q.set('projectId', String(params.projectId))
  }
  if (params?.planId) q.set('planId', params.planId)
  const qs = q.toString()
  return apiFetch(`/reports/summary${qs ? `?${qs}` : ''}`)
}
