export interface User {
  id: number
  nickname: string
  email: string
  avatar: string
  profession: string
  departmentIds: number[]
  departmentName: string
  isSystemAdmin: boolean
  isAdmin: boolean
}

export interface PathRule {
  pattern: string
  template: string
}

export interface SiteMember {
  id?: string
  siteId?: string
  userId: number
  userName: string
  role: 'admin' | 'analyst' | 'operator'
  createdAt?: string
}

export interface Site {
  id: string
  slug: string
  name: string
  description: string
  siteKey: string
  timezone: string
  consentMode: 'consent_required' | 'anonymous_pv'
  domainAllowlist: string[]
  pathRules: PathRule[]
  utmAllowlist: string[]
  propAllowlist: string[]
  maxProps: number
  maxPropCardinality: number
  excludeInternalTokens: string[]
  botFilterEnabled: boolean
  rawRetentionDays: number
  rollupRetentionMonths: number
  dailyEventQuota: number
  notifyDialogId: number
  role?: 'admin' | 'analyst' | 'operator'
  members: SiteMember[]
  todayEvents: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface PropSchemaItem {
  name: string
  type: 'string' | 'number' | 'boolean'
  description: string
  allowed: boolean
}

export interface EventSpec {
  id: string
  siteId: string
  eventName: string
  displayName: string
  category: 'navigation' | 'engagement' | 'conversion' | 'system'
  description: string
  propSchema: PropSchemaItem[]
  isGoal: boolean
  eventCount: number
  createdAt: string
  updatedAt: string
}

export interface EventRecord {
  id: string
  siteId: string
  eventId: string
  eventName: string
  visitorId: string
  sessionId: string
  consent: boolean
  pathTemplate: string
  referrerHost: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  deviceType: string
  browser: string
  os: string
  props: Record<string, string>
  occurredAt: string
  occurredDay: string
  receivedAt: string
  lateIsolated: boolean
}

export interface IngestResult {
  accepted: boolean
  stored: boolean
  deduplicated: boolean
  filtered: boolean
  filterReason?: string
  consentApplied: string
  eventId: string
  sessionId?: string
  pathTemplate?: string
  referrerHost?: string
  sanitizedProps: Record<string, string>
  droppedProps: string[]
  strippedPrivacy: string[]
  lateRecomputed: boolean
  lateIsolated: boolean
}

export interface IngestFilterStat {
  day: string
  receivedCount: number
  acceptedCount: number
  dedupCount: number
  botFilteredCount: number
  internalFilteredCount: number
  domainRejectedCount: number
  consentDroppedCount: number
  consentAnonPvCount: number
  lateRecomputedCount: number
  lateIsolatedCount: number
  quotaRejectedCount: number
}

export interface IngestHealthSummary {
  siteId: string
  siteName: string
  consentMode: string
  dailyQuota: number
  todayAccepted: number
  quotaUtilizationPct: number
  totalReceived: number
  totalAccepted: number
  totalDedup: number
  totalBotFiltered: number
  totalInternalFiltered: number
  totalDomainRejected: number
  totalConsentDropped: number
  totalAnonPv: number
  totalLateRecomputed: number
  totalLateIsolated: number
  totalQuotaRejected: number
  daily: IngestFilterStat[]
}

export interface MetricDelta {
  current: number
  previous: number
  deltaPct: number | null
}

export interface DailyPoint {
  day: string
  pageviews: number
  sessions: number
  visitors: number
  anonPageviews: number
  goalConversions: number
  historicalPv: number
  historicalSessions: number
}

export interface DimensionRow {
  key: string
  label: string
  pageviews: number | null
  sessions: number | null
  visitors: number | null
  goalConversions: number | null
  conversionRate: number | null
  suppressed: boolean
  source?: string
}

export interface HistoricalBand {
  available: boolean
  rows: number
  totalPageviews: number
  totalSessions: number
  dateFrom: string
  dateTo: string
  isolationNotice: string
}

export interface SiteSummary {
  siteId: string
  siteName: string
  timezone: string
  consentMode: 'consent_required' | 'anonymous_pv'
  dateFrom: string
  dateTo: string
  compareFrom: string
  compareTo: string
  suppressedThreshold: number
  kAnonymityApplied: boolean
  liveActiveSessions: number
  pageviews: MetricDelta
  sessions: MetricDelta
  visitors: MetricDelta
  goalConversions: MetricDelta
  anonPageviews: number
  bounceRate: number | null
  avgDurationSec: number
  consentCoveragePct: number | null
  trend: DailyPoint[]
  channels: DimensionRow[]
  landingPages: DimensionRow[]
  exitPages: DimensionRow[]
  devices: DimensionRow[]
  historicalSummary: HistoricalBand
  filterTotals: IngestHealthSummary
}

export interface FunnelStepSpec {
  eventName: string
  label: string
  pathMatch?: string
}

export interface FunnelSpec {
  id: string
  siteId: string
  name: string
  description: string
  steps: FunnelStepSpec[]
  windowMinutes: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface FunnelStepResult {
  stepIndex: number
  eventName: string
  label: string
  pathMatch?: string
  sessions: number | null
  conversionFromTop: number | null
  stepConversionPct: number | null
  dropoffCount: number | null
  dropoffRate: number | null
  medianSecFromPrev: number | null
  suppressed: boolean
}

export interface FunnelRunResult {
  funnelId: string
  funnelName: string
  siteId: string
  dateFrom: string
  dateTo: string
  sessionIdleMinutes: number
  orderMode: string
  enteredSessions: number | null
  completedSessions: number | null
  overallConversion: number | null
  previousConversion: number | null
  conversionDeltaPct: number | null
  suppressed: boolean
  kAnonymityApplied: boolean
  suppressedThreshold: number
  excludesHistorical: boolean
  steps: FunnelStepResult[]
}

export interface CohortCell {
  dayOffset: number
  state: 'empty' | 'unobserved' | 'suppressed' | 'value'
  retained: number | null
  rate: number | null
  targetDate: string
}

export interface CohortRow {
  cohortDay: string
  cohortSize: number | null
  suppressed: boolean
  empty: boolean
  cells: CohortCell[]
}

export interface CohortResult {
  siteId: string
  siteName: string
  consentMode: string
  dateFrom: string
  dateTo: string
  referenceDate: string
  retentionAvailable: boolean
  unavailableReason?: string
  consentCoveragePct: number | null
  consentedVisitors: number
  anonPageviews: number
  excludesHistorical: boolean
  kAnonymityApplied: boolean
  suppressedThreshold: number
  day1AvgRate: number | null
  day7AvgRate: number | null
  day1ObservedCohorts: number
  day7ObservedCohorts: number
  rows: CohortRow[]
}

export interface AlertRule {
  id: string
  siteId: string
  name: string
  metric: 'sessions' | 'pageviews' | 'goal_conversions' | 'funnel_rate'
  minVisitors: number
  dropPercent: number
  compareDays: number
  funnelId: string
  notifyDialogId: number
  enabled: boolean
  lastCheckedAt: string
  lastTriggeredAt: string
  lastStatus: string
  lastSummary: string
  createdAt: string
  updatedAt: string
}

export interface AlertEvaluation {
  ruleId: string
  triggered: boolean
  status: string
  currentVolume: number
  previousVolume: number
  currentValue: number
  previousValue: number
  dropPct: number | null
  thresholdMet: boolean
  dropMet: boolean
  summary: string
  checkedAt: string
}

export interface FrozenSnapshot {
  generatedAt: string
  siteName: string
  timezone: string
  dateFrom: string
  dateTo: string
  suppressedThreshold: number
  kAnonymityNotice: string
  pageviews: number
  sessions: number
  visitors: number
  goalConversions: number
  trend: DailyPoint[]
  channels: DimensionRow[]
  landingPages: DimensionRow[]
  devices: DimensionRow[]
  funnel?: FunnelRunResult
  cohort?: CohortResult
}

export interface ReportGrant {
  id: string
  siteId: string
  title: string
  dateFrom: string
  dateTo: string
  hasPasscode: boolean
  expiresAt: string
  revokedAt: string
  maxViews: number
  viewCount: number
  allowedOrigins: string[]
  shareToken?: string
  status: 'active' | 'expired' | 'revoked' | 'exhausted'
  createdBy: number
  createdByName: string
  createdAt: string
  snapshot?: FrozenSnapshot
}

export interface ErasureJob {
  id: string
  siteId: string
  visitorIdHash: string
  deletedEvents: number
  deletedSessions: number
  status: string
  actorId: number
  actorName: string
  createdAt: string
  completedAt: string
}

export interface ImportErrorRow {
  row: number
  reason: string
}

export interface ImportRun {
  id: string
  siteId: string
  filename: string
  rowsTotal: number
  rowsImported: number
  rowsSkipped: number
  rowsFailed: number
  errors: ImportErrorRow[]
  actorId: number
  actorName: string
  createdAt: string
}

export interface SavedView {
  id: string
  siteId: string
  name: string
  tab: string
  filters: Record<string, string>
  createdBy: number
  createdAt: string
}
