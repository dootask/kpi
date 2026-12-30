export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isMockPublisher: boolean
  identity: string[]
}

export interface KeyValue {
  key: string
  value: string
  enabled: boolean
  description?: string
}

export interface EnvVarDef {
  key: string
  publicValue: string
  isSecret: boolean
  description?: string
}

export interface EnvSchema {
  id: string
  envKey: 'dev' | 'staging' | 'prod' | 'custom' | string
  name: string
  baseUrl: string
  isProduction: boolean
  serverForwardEnabled: boolean
  forwardTimeoutMs: number
  variables: EnvVarDef[]
  description: string
  version: number
  updatedBy: number
  updatedByName: string
  createdAt: string
  updatedAt: string
}

export interface Collection {
  id: string
  name: string
  description: string
  status: 'draft' | 'shared' | 'archived'
  ownerId: number
  ownerName: string
  sharedUserIds: number[]
  sharedDeptIds: string[]
  sortOrder: number
  version: number
  folderCount: number
  requestCount: number
  createdAt: string
  updatedAt: string
}

export interface Folder {
  id: string
  collectionId: string
  parentId: string
  name: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface APIRequest {
  id: string
  collectionId: string
  folderId: string
  name: string
  description: string
  method: string
  path: string
  query: KeyValue[]
  headers: KeyValue[]
  bodyType: 'none' | 'json' | 'form' | 'text' | string
  bodyContent: string
  authType: 'none' | 'bearer' | 'api_key' | 'basic' | string
  authConfig: Record<string, string>
  timeoutMs: number
  isFavorite: boolean
  sortOrder: number
  version: number
  exampleCount: number
  mockCount: number
  updatedBy: number
  updatedByName: string
  createdAt: string
  updatedAt: string
}

export interface RequestRevision {
  id: string
  requestId: string
  version: number
  snapshot: APIRequest
  summary: string
  actorId: number
  actorName: string
  createdAt: string
}

export interface ResponseExample {
  id: string
  requestId: string
  name: string
  statusCode: number
  contentType: string
  headers: KeyValue[]
  body: string
  redactedFields: string[]
  isDefault: boolean
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface MockScenario {
  id: string
  routeId: string
  name: string
  scenarioKey: string
  statusCode: number
  contentType: string
  headers: KeyValue[]
  body: string
  delayMs: number
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface MockRoute {
  id: string
  namespace: string
  requestId: string
  name: string
  method: string
  pathTemplate: string
  matchPriority: 'exact_static' | 'parameterized'
  status: 'draft' | 'active' | 'paused' | 'expired'
  defaultScenarioId: string
  hasAccessKey: boolean
  rateLimitPerMin: number
  maxBodyBytes: number
  quotaDaily: number
  expiresAt: string
  todayHits: number
  totalHits: number
  quotaAlert: boolean
  ownerId: number
  ownerName: string
  version: number
  scenarios: MockScenario[]
  createdAt: string
  updatedAt: string
}

export interface HistoryEntry {
  id: string
  userId: number
  requestId: string
  envId: string
  envName: string
  method: string
  pathTemplate: string
  executionMode: 'browser_direct' | 'server_forward' | string
  statusCode: number
  outcome: 'success' | 'failed' | 'cancelled' | 'unknown' | string
  durationMs: number
  responseSize: number
  redactedSummary: string
  createdAt: string
}

export interface AuditEvent {
  id: string
  actorId: number
  actorName: string
  action: string
  resourceType: string
  resourceId: string
  diffSummary: string
  source: string
  createdAt: string
}

export interface DashboardKPI {
  collectionCount: number
  requestCount: number
  exampleCount: number
  activeMockCount: number
  totalMockCount: number
  totalMockHits: number
  mockCoverageRatio: number
  uncoveredExamples: number
  forwardEnabledEnv: number
}

export interface MePayload {
  user: AuthUser
  environments: EnvSchema[]
  dashboard: DashboardKPI
  version: string
}

export interface CollectionTree {
  collection: Collection
  folders: Folder[]
  requests: APIRequest[]
}

export interface ImportPreviewResult {
  format: string
  specVersion: string
  title: string
  description: string
  requests: Array<{
    folderName: string
    name: string
    method: string
    path: string
    authType: string
  }>
  skippedScripts: Array<{
    itemName: string
    event: string
    lineCount: number
    reason: string
  }>
  unsupportedItems: Array<{
    location: string
    feature: string
    description: string
    rawPreserved?: string
  }>
  redactedFields: string[]
  conflicts: Array<{
    method: string
    path: string
    action: 'create' | 'update'
    existingRequestId?: string
    existingName?: string
    incomingName: string
    changedFields: string[]
  }>
  createCount: number
  updateCount: number
}

export interface ExecutionResponse {
  statusCode: number
  statusText: string
  durationMs: number
  sizeBytes: number
  truncated: boolean
  isBinary: boolean
  contentType: string
  headers: KeyValue[]
  body: string
  mode: 'browser_direct' | 'server_forward'
  outcome: 'success' | 'failed' | 'cancelled' | 'unknown'
  errorMessage?: string
  isCorsBlocked?: boolean
}

export interface MockCoverageReport {
  totalRequests: number
  coveredByExample: number
  coveredByActiveMock: number
  mockCoverageRatio: number
  routes: MockRoute[]
  uncoveredRequests: APIRequest[]
}
