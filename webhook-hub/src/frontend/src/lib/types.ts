export type ProviderType =
  | 'github'
  | 'gitlab'
  | 'gitea'
  | 'sentry'
  | 'prometheus'
  | 'jenkins'
  | 'yunxiao'
  | 'aliyun_cms'
  | 'tencent_monitor'
  | 'generic'

export type DeliveryStatus =
  | 'success'
  | 'partial'
  | 'failed'
  | 'skipped'
  | 'rejected'
  | 'aggregated'
  | 'suppressed'

export type ConditionOperator = 'equals' | 'not_equals' | 'contains' | 'regex'

export interface FieldCondition {
  path: string
  operator: ConditionOperator
  value: string
}

export interface RuleConditions {
  eventTypes: Array<string>
  fieldConditions: Array<FieldCondition>
}

export interface DooTaskMessageAction {
  type: 'dootask_message'
  enabled: boolean
  targetType: 'user' | 'group'
  targetUserIds: Array<number>
  targetDialogId: number | null
  targetDialogName?: string
  titleTemplate: string
  bodyTemplate: string
}

export interface DooTaskTaskAction {
  type: 'dootask_task'
  enabled: boolean
  projectId: number | null
  projectName?: string
  titleTemplate: string
  contentTemplate: string
}

export interface OutboundWebhookHeader {
  key: string
  value: string
}

export interface OutboundWebhookAction {
  type: 'outbound_webhook'
  enabled: boolean
  url: string
  method: 'POST' | 'PUT'
  headers: Array<OutboundWebhookHeader>
  bodyTemplate: string
  timeoutMs: number
  maxRetries: number
}

export type RuleAction =
  | DooTaskMessageAction
  | DooTaskTaskAction
  | OutboundWebhookAction

export interface GenericFieldMapping {
  eventPath?: string
  titlePath?: string
  summaryPath?: string
  actorPath?: string
  repoPath?: string
  branchPath?: string
  severityPath?: string
  urlPath?: string
}

export interface ConnectorRecord {
  id: string
  name: string
  slug: string
  provider: ProviderType
  description: string
  enabled: boolean
  secret: string
  fieldMapping: GenericFieldMapping
  ownerUserId: number
  ownerName: string
  allowedUserIds: Array<number>
  createdAt: string
  updatedAt: string
}

/** Connector returned to API clients (secret is masked unless explicitly revealed by admin) */
export interface ConnectorDto {
  id: string
  name: string
  slug: string
  provider: ProviderType
  description: string
  enabled: boolean
  hasSecret: boolean
  secretMasked: string
  secret?: string
  fieldMapping: GenericFieldMapping
  ownerUserId: number
  ownerName: string
  allowedUserIds: Array<number>
  ruleCount: number
  lastDeliveryAt: string | null
  lastDeliveryStatus: DeliveryStatus | null
  deliveries24h: number
  failed24h: number
  createdAt: string
  updatedAt: string
}

export interface RoutingRuleRecord {
  id: string
  connectorId: string
  name: string
  enabled: boolean
  priority: number
  conditions: RuleConditions
  actions: Array<RuleAction>
  dedupWindowSec: number
  dedupKeyTemplate: string
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  quietBypassCritical: boolean
  createdAt: string
  updatedAt: string
}

export interface NormalizedEvent {
  provider: ProviderType
  event: string
  action?: string
  title: string
  summary: string
  actor: string
  repo: string
  branch: string
  severity: string
  status: string
  url: string
  timestamp: string
  extra: Record<string, unknown>
}

export interface ActionExecutionResult {
  ruleId: string
  ruleName: string
  actionType:
    | 'dootask_message'
    | 'dootask_task'
    | 'outbound_webhook'
    | 'suppression'
    | 'dedup'
  targetLabel: string
  ok: boolean
  message: string
  detail?: Record<string, unknown>
  durationMs: number
}

export interface DeliveryRecord {
  id: string
  connectorId: string
  connectorName: string
  connectorSlug: string
  provider: ProviderType
  status: DeliveryStatus
  httpStatus: number
  eventType: string
  signatureValid: boolean
  requestHeaders: Record<string, string>
  rawPayload: string
  normalized: NormalizedEvent | null
  matchedRuleIds: Array<string>
  matchedRuleNames: Array<string>
  actionResults: Array<ActionExecutionResult>
  errorMessage: string | null
  durationMs: number
  isTest: boolean
  replayedFromId: string | null
  createdAt: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DooTaskDialogLite {
  id: number
  name: string
  type: 'group' | 'user'
  avatar?: string
  people?: number
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
}

export interface AlertSettings {
  failureAlertEnabled: boolean
  alertAdminUserIds: Array<number>
  debounceMinutes: number
  botConfigured: boolean
  botName: string
  botUserId: number | null
}

export interface OverviewStats {
  activeConnectors: number
  totalConnectors: number
  deliveries24h: number
  successRate24h: number
  failed24h: number
  avgDurationMs24h: number
  trend7d: Array<{
    date: string
    total: number
    success: number
    failed: number
  }>
  providerBreakdown: Array<{
    provider: ProviderType
    total: number
    failed: number
  }>
}
