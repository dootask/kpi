export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'pending_customer'
  | 'resolved'
  | 'closed'

export type TicketPriority = 'urgent' | 'high' | 'normal' | 'low'

export type TicketSource = 'internal' | 'portal'

export type TicketView = 'all' | 'mine' | 'unassigned' | 'sla_risk' | 'submitted'

export type SlaState = 'ok' | 'warning' | 'breached' | 'met'

export type QueueAssignMode = 'manual' | 'round_robin' | 'least_loaded'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
}

export interface DooTaskTaskLite {
  id: number
  name: string
  projectId: number | null
  projectName: string
  columnName: string
  completed: boolean
  completeAt: string | null
  flowItemName: string
  assignees: Array<UserLite>
  updatedAt: string | null
}

export interface TicketTaskLink {
  id: string
  ticketId: string
  taskId: number
  taskTitle: string
  projectId: number | null
  projectName: string
  linkedBy: number | null
  createdAt: string
}

export interface EnrichedTicketTaskLink extends TicketTaskLink {
  accessible: boolean
  completed: boolean
  completeAt: string | null
  flowItemName: string
  columnName: string
  assignees: Array<UserLite>
  updatedAt: string | null
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAgent: boolean
  isAdmin: boolean
}

export interface UploadedFileRef {
  id: string
  name: string
  size: number
  mimeType: string
  url: string
  kind: 'image' | 'file'
}

export interface QueueItem {
  id: string
  name: string
  description: string
  color: string
  sortOrder: number
  assignMode: QueueAssignMode
  agentUserIds: Array<number>
  lastAssignedUserId: number | null
  createdAt: string
}

export interface SlaPolicy {
  priority: TicketPriority
  firstResponseMinutes: number
  resolutionMinutes: number
}

export interface CannedResponse {
  id: string
  title: string
  content: string
  category: string
  createdAt: string
}

export interface FaqArticle {
  id: string
  title: string
  content: string
  keywords: string
  queueId: string | null
  published: boolean
  helpfulCount: number
  usageCount: number
  updatedBy: number | null
  createdAt: string
  updatedAt: string
}

export interface MergedTicketRef {
  id: string
  code: string
  title: string
  createdAt: string
}

export interface PortalSettings {
  enabled: boolean
  title: string
  subtitle: string
  defaultQueueId: string
  logoUrl: string
}

export interface TicketSlaStatus {
  firstResponse: SlaState
  resolution: SlaState
  overall: SlaState
  nextDueAt: string | null
  remainingMs: number | null
  activeMetric: 'first_response' | 'resolution' | null
}

export interface Ticket {
  id: string
  ticketNo: string
  trackToken: string
  title: string
  description: string
  status: TicketStatus
  priority: TicketPriority
  queueId: string
  queueName: string
  queueColor: string
  source: TicketSource
  requesterType: 'internal' | 'external'
  requesterId: number | null
  requesterName: string
  requesterEmail: string
  requesterAvatar?: string
  assigneeId: number | null
  assigneeName: string
  assigneeAvatar?: string
  attachments: Array<UploadedFileRef>
  firstResponseDueAt: string
  firstRespondedAt: string | null
  resolutionDueAt: string
  resolvedAt: string | null
  closedAt: string | null
  csatScore: number | null
  csatComment: string
  csatSubmittedAt: string | null
  mergedIntoId: string | null
  mergedIntoCode: string | null
  slaStatus: TicketSlaStatus
  commentCount: number
  createdAt: string
  updatedAt: string
}

export interface TicketComment {
  id: string
  ticketId: string
  visibility: 'public' | 'internal'
  authorType: 'agent' | 'requester' | 'guest' | 'system'
  authorId: number | null
  authorName: string
  authorAvatar?: string
  content: string
  attachments: Array<UploadedFileRef>
  createdAt: string
}

export interface PublicTicketView {
  ticketNo: string
  trackToken: string
  title: string
  description: string
  status: TicketStatus
  priority: TicketPriority
  queueName: string
  queueColor: string
  requesterName: string
  requesterEmail: string
  assigneeName: string
  attachments: Array<UploadedFileRef>
  firstResponseDueAt: string
  firstRespondedAt: string | null
  resolutionDueAt: string
  resolvedAt: string | null
  closedAt: string | null
  csatScore: number | null
  csatComment: string
  csatSubmittedAt: string | null
  mergedIntoCode: string | null
  slaStatus: TicketSlaStatus
  comments: Array<TicketComment>
  createdAt: string
  updatedAt: string
}

export interface AnalyticsSummary {
  totalTickets: number
  pendingTickets: number
  openTickets: number
  inProgressTickets: number
  pendingCustomerTickets: number
  resolvedTickets: number
  closedTickets: number
  slaRiskCount: number
  firstResponseSlaRate: number
  resolutionSlaRate: number
  avgResolutionMinutes: number
  avgCsatScore: number | null
  csatCount: number
  byQueue: Array<{
    queueId: string
    queueName: string
    color: string
    count: number
  }>
  byPriority: Array<{ priority: TicketPriority; count: number }>
  trend7d: Array<{ date: string; created: number; resolved: number }>
  agentWorkload: Array<{
    userid: number
    nickname: string
    avatar?: string
    activeCount: number
    resolvedCount: number
    totalCount: number
  }>
}
