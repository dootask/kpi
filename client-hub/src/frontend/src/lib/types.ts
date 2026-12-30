export type ProjectStatus =
  | 'preparing'
  | 'delivering'
  | 'accepting'
  | 'completed'
  | 'archived'

export type MilestoneStatus =
  | 'not_started'
  | 'in_progress'
  | 'pending_acceptance'
  | 'approved'
  | 'changes_requested'

export type UpdateVisibility = 'client' | 'internal'
export type UpdateKind = 'progress' | 'acceptance' | 'delivery' | 'system'
export type CommentRole = 'team' | 'client'
export type DeliverableKind = 'file' | 'link'
export type ClientRequestKind = 'file_upload' | 'confirm_only'
export type ClientRequestStatus =
  | 'pending'
  | 'submitted'
  | 'approved'
  | 'revision_requested'
export type TemplateCategory =
  | 'software'
  | 'brand'
  | 'consulting'
  | 'event'
  | 'custom'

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
  userimg: string
  isAdmin: boolean
}

export interface ProjectRecord {
  id: string
  name: string
  clientName: string
  contactName: string
  contactEmail: string
  description: string
  welcomeMessage: string
  accentColor: string
  status: ProjectStatus
  ownerId: number
  ownerName: string
  shareToken: string
  portalEnabled: boolean
  hasPasscode: boolean
  expiresAt: string
  portalVisits: number
  lastClientVisitAt: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  milestoneTotal: number
  milestoneApproved: number
  milestonePendingAcceptance: number
  deliverableCount: number
  downloadCount: number
  unreadClientComments: number
  pendingRequestReview: number
  requestTotal: number
  requestApproved: number
}

export interface PublicProject {
  id: string
  name: string
  clientName: string
  contactName: string
  description: string
  welcomeMessage: string
  accentColor: string
  status: ProjectStatus
  ownerName: string
  expiresAt: string
  updatedAt: string
}

export interface MilestoneRecord {
  id: string
  projectId: string
  title: string
  description: string
  dueDate: string
  ownerId: number
  ownerName: string
  status: MilestoneStatus
  sortOrder: number
  acceptedBy: string
  acceptanceNote: string
  signatureType: 'drawn' | 'typed' | ''
  signatureData: string
  acceptedAt: string
  createdAt: string
  updatedAt: string
}

export interface DeliverableRecord {
  id: string
  projectId: string
  milestoneId: string
  packageName: string
  title: string
  version: string
  description: string
  kind: DeliverableKind
  fileName: string
  mimeType: string
  fileSize: number
  externalUrl: string
  downloadCount: number
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface DownloadLogRecord {
  id: string
  projectId: string
  deliverableId: string
  deliverableTitle: string
  fileName: string
  actorType: 'client' | 'team'
  actorName: string
  visitorIp: string
  userAgent: string
  downloadedAt: string
}

export interface ProjectUpdateRecord {
  id: string
  projectId: string
  title: string
  content: string
  visibility: UpdateVisibility
  kind: UpdateKind
  authorId: number
  authorName: string
  createdAt: string
}

export interface CommentRecord {
  id: string
  projectId: string
  milestoneId: string
  authorRole: CommentRole
  authorId: number
  authorName: string
  content: string
  isReadByTeam: boolean
  createdAt: string
}

export interface KpiSummary {
  activeProjects: number
  pendingAcceptances: number
  deliveredPackages: number
  unreadClientComments: number
  pendingRequestReviews: number
  totalProjects: number
  totalDownloads: number
}

export interface TemplateMilestoneItem {
  title: string
  description: string
  offsetDays: number
}

export interface TemplateRequestItem {
  title: string
  description: string
  kind: ClientRequestKind
  required: boolean
  offsetDays: number
}

export interface ProjectTemplateRecord {
  id: string
  name: string
  category: TemplateCategory
  description: string
  accentColor: string
  welcomeMessage: string
  milestones: TemplateMilestoneItem[]
  requests: TemplateRequestItem[]
  isBuiltin: boolean
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface ClientRequestRecord {
  id: string
  projectId: string
  title: string
  description: string
  kind: ClientRequestKind
  required: boolean
  dueDate: string
  status: ClientRequestStatus
  sortOrder: number
  submittedBy: string
  submittedNote: string
  fileName: string
  mimeType: string
  fileSize: number
  submittedAt: string
  reviewNote: string
  reviewedById: number
  reviewedByName: string
  reviewedAt: string
  createdAt: string
  updatedAt: string
}

export interface PortalVisitRecord {
  id: string
  projectId: string
  visitorName: string
  visitorIp: string
  userAgent: string
  visitedAt: string
}

export interface ProjectListResponse {
  projects: ProjectRecord[]
  kpi: KpiSummary
}

export interface ProjectDetailResponse {
  project: ProjectRecord
  milestones: MilestoneRecord[]
  deliverables: DeliverableRecord[]
  downloadLogs: DownloadLogRecord[]
  clientRequests: ClientRequestRecord[]
  portalVisits: PortalVisitRecord[]
  updates: ProjectUpdateRecord[]
  comments: CommentRecord[]
}

export interface PublicPortalResponse {
  status: 'ok' | 'locked' | 'disabled' | 'expired'
  project: PublicProject
  hasPasscode: boolean
  milestones?: MilestoneRecord[]
  deliverables?: DeliverableRecord[]
  clientRequests?: ClientRequestRecord[]
  updates?: ProjectUpdateRecord[]
  comments?: CommentRecord[]
}
