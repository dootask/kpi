export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
  departmentIds: Array<number>
}

export interface MeOverview {
  spaceCount: number
  docCount: number
  staleCount: number
  publicSpaceCount: number
  searchEngine: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  level: number
  memberCount: number
}

export type AccessScope = 'all_write' | 'all_read' | 'restricted'
export type DocStatus = 'draft' | 'published' | 'needs_review'

export interface WikiSpace {
  id: string
  slug: string
  name: string
  description: string
  icon: string
  accessScope: AccessScope
  allowedUserIds: Array<number>
  allowedDeptIds: Array<number>
  isPublic: boolean
  publicTitle: string
  publicSubtitle: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  docCount: number
  publishedCount: number
  staleCount: number
  canWrite: boolean
  canManage: boolean
}

export interface WikiDocSummary {
  id: string
  spaceId: string
  parentId: string | null
  slug: string
  title: string
  summary: string
  status: DocStatus
  isStale: boolean
  sortOrder: number
  isPinned: boolean
  requireAck: boolean
  reviewCycleDays: number
  reviewDueAt: string
  ownerUserId: number
  ownerName: string
  updatedBy: number
  updatedByName: string
  versionNum: number
  viewCount: number
  publishedAt: string
  createdAt: string
  updatedAt: string
}

export interface WikiDocDetail extends WikiDocSummary {
  contentMd: string
}

export interface DocVersion {
  id: string
  docId: string
  versionNum: number
  title: string
  summary: string
  contentMd: string
  changeNote: string
  status: DocStatus
  authorId: number
  authorName: string
  createdAt: string
}

export interface DocAck {
  docId: string
  userId: number
  userName: string
  userAvatar: string
  ackedVersion: number
  ackedAt: string
}

export interface DocComment {
  id: string
  docId: string
  userId: number
  userName: string
  userAvatar: string
  content: string
  createdAt: string
}

export interface DocFeedback {
  id: string
  spaceId: string
  docId: string
  docTitle: string
  docSlug: string
  helpful: boolean
  reason: string
  resolved: boolean
  createdAt: string
}

export interface SearchHit {
  docId: string
  spaceId?: string
  spaceName?: string
  spaceSlug: string
  docSlug: string
  title: string
  snippet: string
  status?: DocStatus
  score: number
  updatedAt: string
}

export interface SpaceHealthSummary {
  totalDocs: number
  publishedDocs: number
  draftDocs: number
  staleDocs: number
  ackRequiredDocs: number
  totalViews: number
  helpfulYes: number
  helpfulNo: number
  unresolvedNegative: number
  helpfulRate: number
}

export interface SpaceDocStat {
  id: string
  title: string
  slug: string
  status: DocStatus
  isStale: boolean
  ownerName: string
  reviewDueAt: string
  versionNum: number
  viewCount: number
  requireAck: boolean
  ackCount: number
  helpfulYes: number
  helpfulNo: number
  updatedAt: string
}

export interface SpaceHealthResp {
  space: WikiSpace
  summary: SpaceHealthSummary
  staleDocs: Array<WikiDocSummary>
  feedbacks: Array<DocFeedback>
  docStats: Array<SpaceDocStat>
}

export interface PublicSpace {
  slug: string
  name: string
  description: string
  icon: string
  updatedAt: string
}

export interface PublicDocNav {
  id: string
  parentId: string | null
  slug: string
  title: string
  summary: string
  sortOrder: number
  updatedAt: string
}

export interface PublicDocDetail {
  id: string
  parentId: string | null
  slug: string
  title: string
  summary: string
  contentMd: string
  updatedAt: string
  publishedAt: string
  helpfulYes: number
  helpfulNo: number
}
