import type {
  Condition,
  EvaluationResult,
  Prerequisite,
  Rule,
  Variant,
  VariantWeight,
} from '@/lib/evaluator'

export type { Condition, EvaluationResult, Prerequisite, Rule, Variant, VariantWeight }

export type EnvKey = 'dev' | 'staging' | 'prod'
export type TabKey = 'flags' | 'segments' | 'releases' | 'health'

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
  isReviewer: boolean
  identity?: string[]
}

export interface EnvironmentInfo {
  key: EnvKey
  name: string
  description: string
  requireReview: boolean
  sortOrder: number
}

export interface FlagEnvState {
  flagKey: string
  envKey: EnvKey
  status:
    | 'draft'
    | 'pending_review'
    | 'scheduled'
    | 'active'
    | 'paused'
    | 'killed'
    | 'superseded'
    | 'archived'
  enabled: boolean
  killSwitch: boolean
  defaultVariant: string
  offVariant: string
  prerequisites: Prerequisite[]
  excludedSubjects: string[]
  rules: Rule[]
  currentRevision: number
  updatedBy: number
  updatedAt: string
}

export interface FlagRecord {
  id: string
  key: string
  name: string
  description: string
  type: 'boolean' | 'multivariate'
  variants: Variant[]
  defaultVariant: string
  offVariant: string
  ownerUserid: number
  ownerName: string
  purpose: string
  cleanupDate: string
  tags: string[]
  archived: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
  envState: FlagEnvState
  pendingRevId?: string
  activeSteps: number
  totalHits7d: number
  lastHitAt?: string
}

export interface SegmentRecord {
  key: string
  envKey: EnvKey
  name: string
  description: string
  matchMode: 'all' | 'any'
  conditions: Condition[]
  includedSubjects: string[]
  excludedSubjects: string[]
  version: number
  updatedBy: number
  updatedAt: string
}

export interface DiffEntry {
  field: string
  before: unknown
  after: unknown
}

export interface ImpactSample {
  subjectKey: string
  beforeVariant: string
  afterVariant: string
  changed: boolean
}

export interface RevisionRecord {
  id: string
  envKey: EnvKey
  flagKey: string
  revision: number
  status:
    | 'pending_review'
    | 'active'
    | 'superseded'
    | 'rejected'
    | 'killed'
    | 'rolled_back'
  changeType: string
  summary: string
  snapshot: FlagEnvState
  diff: DiffEntry[]
  impactPreview: ImpactSample[]
  createdBy: number
  createdByName: string
  reviewedBy: number
  reviewedByName: string
  reviewComment: string
  createdAt: string
  reviewedAt?: string
  publishedAt?: string
}

export interface RolloutStep {
  id: string
  envKey: EnvKey
  flagKey: string
  targetRevision: number
  ruleId: string
  targetPercentage: number
  scheduledAt: string
  windowEndAt: string
  status: 'pending' | 'executed' | 'cancelled' | 'skipped'
  cancelReason?: string
  createdBy: number
  executedAt?: string
  createdAt: string
}

export interface ClientToken {
  id: string
  envKey: EnvKey
  name: string
  tokenPrefix: string
  scope: 'server_snapshot' | 'client_eval'
  allowedFlags: string[]
  lastUsedAt?: string
  lastEtag?: string
  revokedAt?: string
  createdBy: number
  createdAt: string
  plainToken?: string
}

export interface ClientFreshness {
  tokenId: string
  envKey: EnvKey
  name: string
  scope: string
  lastPulledAt?: string
  lastEtag?: string
  totalPulls24h: number
  notModified24h: number
  ageSeconds: number
  health: 'healthy' | 'stale' | 'offline' | 'never'
}

export interface FlagHitStat {
  flagKey: string
  flagName: string
  totalHits: number
  lastHitAt?: string
  variants: Record<string, number>
  staleAlert: boolean
}

export interface AuditEvent {
  id: string
  envKey: string
  entityType: string
  entityKey: string
  action: string
  actorUserid: number
  actorName: string
  beforeJson?: string
  afterJson?: string
  reason?: string
  requestId?: string
  createdAt: string
}

export interface FlagTemplate {
  id: string
  name: string
  description: string
  type: 'boolean' | 'multivariate'
  variants: Variant[]
  defaultVariant: string
  offVariant: string
  rules: Rule[]
  tags: string[]
}

export interface DashboardSummary {
  envKey: EnvKey
  totalFlags: number
  activeFlags: number
  killedFlags: number
  pendingReviews: number
  scheduledRollouts: number
  cleanupDueCount: number
  staleFlagsCount: number
  segmentsCount: number
  healthyClients: number
  totalClients: number
}
