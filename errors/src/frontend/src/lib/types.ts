export type IssueStatus = 'open' | 'in_progress' | 'resolved' | 'regressed' | 'snoozed'
export type IssuePriority = 'p0' | 'p1' | 'p2' | 'p3'

export interface UserProfile {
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

export interface Project {
  id: string
  slug: string
  name: string
  description: string
  platform: string
  environments: string[]
  ingestKeyPrefix: string
  allowedOrigins: string[]
  dailyQuota: number
  maxEventBytes: number
  sampleRatePerHour: number
  sampleRetentionDays: number
  hourlyRetentionDays: number
  alertSpikeThreshold: number
  notifyDialogId: number
  notifyDialogName: string
  departmentId: number
  ownerId: number
  ownerName: string
  createdBy: number
  createdAt: string
  updatedAt: string
  role?: string
  openIssueCount?: number
  regressedCount?: number
  events24h?: number
  latestRelease?: string
}

export interface Release {
  id: string
  projectId: string
  version: string
  deploySeq: number
  environment: string
  artifactId: string
  commitSha: string
  notes: string
  ownerId: number
  ownerName: string
  deployedAt: string
  createdAt: string
  eventCount: number
  newIssueCount: number
  regressedCount: number
  fixedIssueCount: number
  sourceMapCount: number
}

export interface ArtifactMap {
  id: string
  projectId: string
  releaseVersion: string
  artifactName: string
  minifiedFile: string
  sizeBytes: number
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface StackFrame {
  filename: string
  function: string
  line: number
  column: number
  inApp: boolean
  contextLine?: string
  originalFilename?: string
  originalFunction?: string
  originalLine?: number
  originalColumn?: number
  originalContext?: string
  sourceMapApplied?: boolean
}

export interface SafeContext {
  urlPath?: string
  httpMethod?: string
  statusCode?: number
  runtime?: string
  os?: string
  browser?: string
  device?: string
  locale?: string
}

export interface EventSample {
  id: string
  projectId: string
  issueId: string
  eventId: string
  environment: string
  releaseVersion: string
  deploySeq: number
  artifactId: string
  errorType: string
  errorCode: string
  message: string
  frames: StackFrame[]
  userHash: string
  safeTags: Record<string, string>
  safeContext: SafeContext
  rawRedactedJson: string
  sourceMapApplied: boolean
  occurredAt: string
  ingestedAt: string
}

export interface Issue {
  id: string
  projectId: string
  projectName?: string
  shortCode: string
  fingerprint: string
  errorType: string
  errorCode: string
  title: string
  culprit: string
  status: IssueStatus
  previousStatus: string
  snoozedUntil: string
  priority: IssuePriority
  environment: string
  assigneeId: number
  assigneeName: string
  fixedReleaseId: string
  fixedDeploySeq: number
  fixedVersion: string
  eventCount: number
  sampleCount: number
  affectedUsers: number
  firstSeenAt: string
  lastSeenAt: string
  firstRelease: string
  lastRelease: string
  hasUnversionedEvents: boolean
  mergedFingerprints?: string[]
  version: number
  events24h?: number
}

export interface HourlyBucket {
  bucketHour: string
  eventCount: number
  releaseVersion?: string
  deploySeq?: number
  environment?: string
}

export interface ReleaseBreakdown {
  releaseVersion: string
  deploySeq: number
  eventCount: number
}

export interface IssueAction {
  id: string
  projectId: string
  issueId: string
  action: string
  prevStatus: string
  nextStatus: string
  detail: string
  actorId: number
  actorName: string
  createdAt: string
}

export interface IssueDetail {
  issue: Issue
  samples: EventSample[]
  releaseBreakdown: ReleaseBreakdown[]
  hourlyTrend: HourlyBucket[]
  actions: IssueAction[]
}

export interface IgnoreRule {
  id: string
  projectId: string
  name: string
  matchField: 'error_type' | 'message' | 'culprit' | 'error_code'
  pattern: string
  enabled: boolean
  hitCount: number
  createdBy: number
  createdAt: string
}

export interface IngestDailyStats {
  projectId: string
  dayUtc: string
  acceptedCount: number
  sampledCount: number
  dedupedCount: number
  rejectedCount: number
  ignoredCount: number
}

export interface RetentionRun {
  id: string
  projectId: string
  deletedSamples: number
  deletedHourly: number
  deletedDedup: number
  samplesCutoff: string
  hourlyCutoff: string
  actorId: number
  actorName: string
  createdAt: string
}

export interface QuotaStatus {
  project: Project
  today: IngestDailyStats
  recentDays: IngestDailyStats[]
  storedSamples: number
  storedHourlyRows: number
  storedDedupRows: number
  recentCleanups: RetentionRun[]
}

export interface ReleaseCompareResult {
  projectId: string
  fromRelease: Release
  toRelease: Release
  newIssues: Issue[]
  regressedIssues: Issue[]
  resolvedIssues: Issue[]
  fromTotalEvents: number
  toTotalEvents: number
  eventDelta: number
  eventDeltaPercent: number | null
}

export interface DashboardSummary {
  totalProjects: number
  openIssues: number
  inProgressCount: number
  regressedIssues: number
  snoozedIssues: number
  resolvedIssues: number
  events24h: number
  samplesStored: number
  totalEventsAll: number
  todayAccepted: number
  todaySampled: number
  todayDeduped: number
  todayRejected: number
  projects: Project[]
  recentTrend: HourlyBucket[]
  topIssues: Issue[]
}
