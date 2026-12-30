import { getAuthToken } from '@/lib/dootask'
import type {
  APIRequest,
  AuditEvent,
  Collection,
  CollectionTree,
  DashboardKPI,
  EnvSchema,
  ExecutionResponse,
  Folder,
  HistoryEntry,
  ImportPreviewResult,
  KeyValue,
  MePayload,
  MockCoverageReport,
  MockRoute,
  MockScenario,
  RequestRevision,
  ResponseExample,
} from '@/lib/types'

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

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
): Promise<T> {
  const token = await getAuthToken()
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const resp = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  })
  const text = await resp.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = { message: text }
    }
  }
  if (!resp.ok) {
    throw new ApiError(
      resp.status,
      String(parsed.error ?? 'api_error'),
      String(parsed.message ?? `HTTP ${resp.status}`),
    )
  }
  return parsed as T
}

export const api = {
  baseUrl: BASE,

  getMe: () => request<MePayload>('/api/me'),
  getDashboard: () => request<DashboardKPI>('/api/dashboard'),

  // Collections & Folders
  listCollections: (status = 'all', q = '') =>
    request<{ items: Collection[] }>(
      `/api/collections?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`,
    ),
  getCollectionTree: (id: string) =>
    request<CollectionTree>(`/api/collections/${encodeURIComponent(id)}`),
  createCollection: (payload: {
    name: string
    description?: string
    status?: string
    sharedUserIds?: number[]
  }) =>
    request<Collection>('/api/collections', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCollection: (
    id: string,
    payload: {
      name?: string
      description?: string
      sharedUserIds?: number[]
    },
  ) =>
    request<Collection>(`/api/collections/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  transitionCollectionStatus: (id: string, status: string) =>
    request<Collection>(`/api/collections/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
  deleteCollection: (id: string) =>
    request<{ deleted: boolean }>(`/api/collections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  exportCollection: (id: string) =>
    request<Record<string, unknown>>(
      `/api/collections/${encodeURIComponent(id)}/export`,
    ),
  batchMove: (id: string, requestIds: string[], targetFolderId: string) =>
    request<{ moved: number }>(
      `/api/collections/${encodeURIComponent(id)}/batch-move`,
      {
        method: 'POST',
        body: JSON.stringify({ requestIds, targetFolderId }),
      },
    ),
  batchRenameVar: (id: string, oldName: string, newName: string) =>
    request<{ updated: number }>(
      `/api/collections/${encodeURIComponent(id)}/batch-rename-var`,
      {
        method: 'POST',
        body: JSON.stringify({ oldName, newName }),
      },
    ),
  createFolder: (collectionId: string, name: string) =>
    request<Folder>(
      `/api/collections/${encodeURIComponent(collectionId)}/folders`,
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      },
    ),
  deleteFolder: (folderId: string) =>
    request<{ deleted: boolean }>(
      `/api/folders/${encodeURIComponent(folderId)}`,
      { method: 'DELETE' },
    ),

  // Requests, Revisions, Examples
  getRequest: (id: string) =>
    request<{ request: APIRequest; examples: ResponseExample[] }>(
      `/api/requests/${encodeURIComponent(id)}`,
    ),
  createRequest: (payload: Partial<APIRequest> & { summary?: string }) =>
    request<{ request: APIRequest; redactedFields: string[] }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRequest: (
    id: string,
    payload: Partial<APIRequest> & { summary?: string },
  ) =>
    request<{ request: APIRequest; redactedFields: string[] }>(
      `/api/requests/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),
  deleteRequest: (id: string) =>
    request<{ deleted: boolean }>(`/api/requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  duplicateRequest: (id: string) =>
    request<APIRequest>(`/api/requests/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    }),
  toggleFavorite: (id: string, isFavorite: boolean) =>
    request<APIRequest>(`/api/requests/${encodeURIComponent(id)}/favorite`, {
      method: 'POST',
      body: JSON.stringify({ isFavorite }),
    }),
  listRevisions: (id: string) =>
    request<{ items: RequestRevision[] }>(
      `/api/requests/${encodeURIComponent(id)}/revisions`,
    ),
  restoreRevision: (id: string, revId: string) =>
    request<APIRequest>(
      `/api/requests/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revId)}/restore`,
      { method: 'POST' },
    ),
  createExample: (
    requestId: string,
    payload: {
      name: string
      statusCode: number
      contentType: string
      headers: KeyValue[]
      body: string
      isDefault?: boolean
    },
  ) =>
    request<ResponseExample>(
      `/api/requests/${encodeURIComponent(requestId)}/examples`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  deleteExample: (id: string) =>
    request<{ deleted: boolean }>(`/api/examples/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  previewRedaction: (payload: { headers: KeyValue[]; body: string }) =>
    request<{ headers: KeyValue[]; body: string; redactedFields: string[] }>(
      '/api/redact/preview',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  // Import
  previewImport: (payload: {
    collectionId?: string
    format: 'openapi' | 'postman'
    content: string
  }) =>
    request<ImportPreviewResult>('/api/import/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  applyImport: (payload: {
    collectionId?: string
    newCollectionName?: string
    filename?: string
    format: 'openapi' | 'postman'
    content: string
  }) =>
    request<{ collection: Collection; preview: ImportPreviewResult }>(
      '/api/import/apply',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  // Environments & Whitelist Forwarder
  listEnvironments: () =>
    request<{ items: EnvSchema[] }>('/api/environments'),
  saveEnvironment: (env: Partial<EnvSchema>) =>
    request<{ environment: EnvSchema; strippedFields: string[] }>(
      env.id ? `/api/environments/${encodeURIComponent(env.id)}` : '/api/environments',
      {
        method: env.id ? 'PUT' : 'POST',
        body: JSON.stringify(env),
      },
    ),
  deleteEnvironment: (id: string) =>
    request<{ deleted: boolean }>(`/api/environments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  forwardRequest: (
    payload: {
      envId: string
      targetBaseUrl?: string
      requestId?: string
      pathTemplate?: string
      method: string
      path: string
      query: KeyValue[]
      headers: KeyValue[]
      body: string
      timeoutMs: number
    },
    signal?: AbortSignal,
  ) =>
    request<ExecutionResponse>('/api/forward', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }),

  // Static Mock Management
  listMocks: (namespace = '', status = 'all') =>
    request<{ items: MockRoute[] }>(
      `/api/mocks?namespace=${encodeURIComponent(namespace)}&status=${encodeURIComponent(status)}`,
    ),
  getMockCoverage: (collectionId = '') =>
    request<MockCoverageReport>(
      `/api/mocks/coverage?collectionId=${encodeURIComponent(collectionId)}`,
    ),
  checkMockConflict: (payload: {
    excludeId?: string
    namespace: string
    method: string
    pathTemplate: string
  }) =>
    request<{
      hasExactConflict: boolean
      conflictRouteId?: string
      warnings: string[]
      matchPriority: 'exact_static' | 'parameterized'
    }>('/api/mocks/check-conflict', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createMock: (payload: Record<string, unknown>) =>
    request<{ route: MockRoute; generatedAccessKey?: string }>('/api/mocks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createMockFromExample: (payload: {
    exampleId: string
    namespace: string
    pathTemplate?: string
    activate?: boolean
    delayMs?: number
    expiresAt?: string
    generateKey?: boolean
  }) =>
    request<{ route: MockRoute; generatedAccessKey?: string }>(
      '/api/mocks/from-example',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  updateMock: (id: string, payload: Record<string, unknown>) =>
    request<{ route: MockRoute; generatedAccessKey?: string }>(
      `/api/mocks/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),
  transitionMockStatus: (id: string, status: string) =>
    request<MockRoute>(`/api/mocks/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
  deleteMock: (id: string) =>
    request<{ deleted: boolean }>(`/api/mocks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  saveScenario: (routeId: string, scenario: Partial<MockScenario>) =>
    request<MockScenario>(
      scenario.id
        ? `/api/mocks/${encodeURIComponent(routeId)}/scenarios/${encodeURIComponent(scenario.id)}`
        : `/api/mocks/${encodeURIComponent(routeId)}/scenarios`,
      {
        method: scenario.id ? 'PUT' : 'POST',
        body: JSON.stringify(scenario),
      },
    ),
  deleteScenario: (scenarioId: string) =>
    request<{ deleted: boolean }>(
      `/api/mocks/scenarios/${encodeURIComponent(scenarioId)}`,
      { method: 'DELETE' },
    ),

  // History & Audit
  listHistory: () => request<{ items: HistoryEntry[] }>('/api/history'),
  recordHistory: (entry: Partial<HistoryEntry>) =>
    request<HistoryEntry>('/api/history', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),
  clearHistory: () =>
    request<{ deleted: number }>('/api/history', { method: 'DELETE' }),
  listAudit: (limit = 100) =>
    request<{ items: AuditEvent[] }>(`/api/audit?limit=${limit}`),
}
