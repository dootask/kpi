export type FeedbackStatus =
  | 'under_review'
  | 'planned'
  | 'in_progress'
  | 'shipped'
  | 'declined'

export type FeedbackCategory =
  | 'feature'
  | 'improvement'
  | 'bug'
  | 'integration'
  | 'ux'

export type FeedbackPriority = 'low' | 'medium' | 'high' | 'urgent'

export type CustomerTier = 'standard' | 'core' | 'strategic'

export type ChangelogCategory = 'feature' | 'improvement' | 'fix'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DialogLiteDTO {
  id: number
  name: string
  type: string
}

export interface AuthMeUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
}

export interface BoardDTO {
  id: string
  slug: string
  name: string
  description: string
  welcomeMessage: string
  accentColor: string
  isPublic: boolean
  allowPublicSubmit: boolean
  allowPublicVote: boolean
  allowPublicComment: boolean
  notifyDialogId?: number
  notifyDialogName?: string
  archived?: boolean
  sortOrder?: number
  itemCount: number
  changelogCount: number
  createdAt: number
  updatedAt: number
}

export interface FeedbackItemDTO {
  id: string
  boardId: string
  boardName: string
  boardSlug: string
  boardColor: string
  code: string
  title: string
  description: string
  category: FeedbackCategory
  tags: Array<string>
  priority: FeedbackPriority
  status: FeedbackStatus
  milestone: string
  ownerUserid: number
  ownerName: string
  ownerAvatar: string
  reporterType: 'internal' | 'guest'
  reporterUserid?: number
  reporterName: string
  reporterEmail?: string
  reporterAvatar: string
  voteCount: number
  commentCount: number
  subscriberCount: number
  mergedIntoId?: string
  linkedTaskId?: number
  linkedProjectId?: number
  pinned: boolean
  officialResponse: string
  reach?: number
  impact?: number
  confidence?: number
  effort?: number
  urgency?: number
  riceScore?: number
  customerTier?: CustomerTier
  customerName?: string
  shippedAt: number
  createdAt: number
  updatedAt: number
  votedByMe: boolean
  subscribedByMe: boolean
}

export interface SimilarFeedbackDTO {
  id: string
  boardId: string
  boardName?: string
  code: string
  title: string
  status: FeedbackStatus
  category: FeedbackCategory
  voteCount: number
  votedByMe: boolean
  similarityScore: number
}

export interface FeedbackCommentDTO {
  id: string
  itemId: string
  authorType: 'official' | 'member' | 'guest'
  authorUserid?: number
  authorName: string
  authorAvatar: string
  body: string
  isInternalNote?: boolean
  createdAt: number
}

export interface NotificationLogDTO {
  id: string
  boardId: string
  itemId: string
  eventType: 'status_changed' | 'new_public_feedback' | 'shipped' | string
  channel: 'host_bot' | 'host_group' | 'email_queue' | string
  recipientType: 'internal' | 'guest' | 'group' | string
  recipientLabel: string
  recipientTarget: string
  status: 'sent' | 'queued' | 'degraded' | 'failed' | string
  summary: string
  createdAt: number
}

export interface ChangelogDTO {
  id: string
  boardId: string
  boardName: string
  boardColor: string
  version: string
  title: string
  summary: string
  content: string
  releaseDate: string
  category: ChangelogCategory
  published: boolean
  linkedItemIds: Array<string>
  linkedItems: Array<FeedbackItemDTO>
  authorUserid?: number
  authorName: string
  createdAt: number
  updatedAt: number
}

export interface KpiSummaryDTO {
  total: number
  underReview: number
  planned: number
  inProgress: number
  shipped: number
  declined: number
  totalVotes: number
  changelogCount: number
}

export interface ProjectLiteDTO {
  id: number
  name: string
  desc: string
}

export interface PublicPortalDTO {
  board: BoardDTO
  items: Array<FeedbackItemDTO>
  roadmap: {
    planned: Array<FeedbackItemDTO>
    in_progress: Array<FeedbackItemDTO>
    shipped: Array<FeedbackItemDTO>
  }
  changelogs: Array<ChangelogDTO>
  kpi: KpiSummaryDTO
}
