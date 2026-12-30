export type PairCadence = 'weekly' | 'biweekly' | 'monthly'
export type PairStatus = 'active' | 'paused' | 'archived'
export type PairRole = 'manager' | 'member'
export type SessionStatus = 'scheduled' | 'in_progress' | 'completed'
export type ActionStatus = 'open' | 'done'
export type WorkloadLevel = 'light' | 'balanced' | 'heavy' | 'overloaded'
export type GrowthCategory = 'milestone' | 'recognition' | 'skill' | 'career' | 'review'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DashboardKpi {
  activePairCount: number
  asManagerCount: number
  asMemberCount: number
  openActionCount: number
  myOpenActionCount: number
  rolledActionCount: number
  upcomingSessionCount: number
  avgMoodScore: number | null
  totalGrowthCount: number
}

export interface MeResponse {
  user: UserLite
  version: string
  kpi: DashboardKpi
}

export interface PairSummary {
  id: string
  managerId: number
  managerName: string
  memberId: number
  memberName: string
  cadence: PairCadence
  preferredWeekday: number
  preferredTime: string
  defaultTemplateId: string
  status: PairStatus
  nextSessionDate: string
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
  myRole: PairRole
  partnerId: number
  partnerName: string
  sessionCount: number
  openActionCount: number
  rolledActionCount: number
  lastSessionDate: string
  latestSessionId: string
  latestMoodScore: number | null
  latestWorkloadLevel: WorkloadLevel | ''
  growthCount: number
}

export interface SessionRecord {
  id: string
  pairId: string
  sessionDate: string
  title: string
  status: SessionStatus
  templateId: string
  summary: string
  checkinSummary: string
  remindedAt: string
  completedAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface SessionListItem extends SessionRecord {
  agendaCount: number
  discussedCount: number
  openActionCount: number
  doneActionCount: number
  rolledActionCount: number
  myMoodScore: number | null
  myWorkloadLevel: WorkloadLevel | ''
  partnerMoodScore: number | null
  partnerWorkloadLevel: WorkloadLevel | ''
  hasMyPrivateNote: boolean
}

export interface AgendaItem {
  id: string
  sessionId: string
  pairId: string
  title: string
  notes: string
  discussed: boolean
  authorId: number
  authorName: string
  authorRole: PairRole
  sortOrder: number
  sourceKey: string
  createdAt: string
  updatedAt: string
}

export interface ActionItem {
  id: string
  sessionId: string
  pairId: string
  title: string
  ownerId: number
  ownerName: string
  dueDate: string
  status: ActionStatus
  rolledFromSessionId: string
  rolledFromDate: string
  rolloverCount: number
  rolledToSessionId: string
  taskConverted: boolean
  taskTitle: string
  taskConvertedAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface ActionItemWithContext extends ActionItem {
  partnerId: number
  partnerName: string
  myRole: PairRole
  sessionDate: string
  sessionTitle: string
}

export interface PrivateNote {
  id: string
  sessionId: string
  pairId: string
  authorId: number
  content: string
  updatedAt: string
}

export interface PulseCheckin {
  id: string
  sessionId: string
  pairId: string
  userId: number
  userName: string
  userRole: PairRole
  moodScore: number
  workloadLevel: WorkloadLevel
  comment: string
  updatedAt: string
}

export interface PulseTrendPoint {
  sessionId: string
  sessionDate: string
  sessionTitle: string
  myMoodScore: number | null
  myWorkloadLevel: WorkloadLevel | ''
  partnerMoodScore: number | null
  partnerWorkloadLevel: WorkloadLevel | ''
  avgMoodScore: number | null
}

export interface GrowthRecord {
  id: string
  pairId: string
  sessionId: string
  recordDate: string
  category: GrowthCategory
  title: string
  description: string
  authorId: number
  authorName: string
  createdAt: string
  updatedAt: string
}

export interface AgendaTemplate {
  id: string
  ownerId: number
  isBuiltin: boolean
  name: string
  nameEn: string
  description: string
  descriptionEn: string
  category: string
  items: Array<string>
  createdAt: string
  updatedAt: string
}

export interface PairDetailResponse {
  pair: PairSummary
  sessions: Array<SessionListItem>
  pulseTrend: Array<PulseTrendPoint>
  growthRecords: Array<GrowthRecord>
}

export interface SessionCheckin {
  id: string
  sessionId: string
  pairId: string
  questions: Array<string>
  answers: Array<string>
  responderId: number
  responderName: string
  submittedAt: string
  syncedAgendaIds: Array<string>
  remindedAt: string
  updatedAt: string
}

export type SearchScope = 'all' | 'agenda' | 'action' | 'growth' | 'private'

export interface SearchHit {
  id: string
  scope: Exclude<SearchScope, 'all'>
  subType: string
  pairId: string
  partnerId: number
  partnerName: string
  myRole: PairRole
  sessionId: string
  sessionDate: string
  sessionTitle: string
  title: string
  snippet: string
  badge: string
  isPrivate: boolean
}

export interface SearchCounts {
  all: number
  agenda: number
  action: number
  growth: number
  private: number
}

export interface SearchResultResponse {
  query: string
  scope: SearchScope
  total: number
  counts: SearchCounts
  results: Array<SearchHit>
}

export interface TeamMemberPulsePoint {
  sessionId: string
  sessionDate: string
  moodScore: number
  workloadLevel: WorkloadLevel
}

export interface TeamMemberHealth {
  pairId: string
  memberId: number
  memberName: string
  cadence: PairCadence
  preferredWeekday: number
  preferredTime: string
  nextSessionDate: string
  lastSessionDate: string
  latestSessionId: string
  daysSinceLastSession: number | null
  sessionCount: number
  openActionCount: number
  rolledActionCount: number
  latestMoodScore: number | null
  latestWorkloadLevel: WorkloadLevel | ''
  overdue21d: boolean
  consecutiveOverload: boolean
  lowMoodRisk: boolean
  riskLevel: 'high' | 'warning' | 'healthy'
  riskReasons: Array<string>
  recentPulses: Array<TeamMemberPulsePoint>
}

export interface TeamHealthSummary {
  directReportCount: number
  atRiskCount: number
  overdueCount: number
  overloadCount: number
  lowMoodCount: number
  totalRolledActions: number
  avgTeamMood: number | null
}

export interface TeamHealthResponse {
  summary: TeamHealthSummary
  members: Array<TeamMemberHealth>
}

export interface ReviewSessionHighlight {
  sessionId: string
  sessionDate: string
  title: string
  status: SessionStatus
  summary: string
  agendaCount: number
  discussedCount: number
  completedActionCount: number
  openActionCount: number
}

export interface WorkloadDistribution {
  light: number
  balanced: number
  heavy: number
  overloaded: number
}

export interface ReviewReportResponse {
  pair: PairSummary
  fromDate: string
  toDate: string
  generatedAt: string
  sessionCount: number
  completedSessionCount: number
  totalActionCount: number
  completedActionCount: number
  openActionCount: number
  completionRate: number
  avgMoodScore: number | null
  workloadDistribution: WorkloadDistribution
  pulseTrend: Array<PulseTrendPoint>
  growthRecords: Array<GrowthRecord>
  sessionHighlights: Array<ReviewSessionHighlight>
  markdown: string
}

export interface ActionFilterCounts {
  all: number
  mine: number
  partner: number
  rolled: number
  overdue: number
}

export interface SessionDetailResponse {
  pair: PairSummary
  session: SessionRecord
  agendas: Array<AgendaItem>
  actions: Array<ActionItem>
  pulses: Array<PulseCheckin>
  checkin: SessionCheckin
  myPrivateNote: PrivateNote | null
}
