export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  ownerUserId: number
  level: number
  memberCount: number
  totalCount: number
}

export interface Category {
  id: string
  name: string
  color: string
  sortOrder: number
  isDefault: boolean
  createdAt: string
}

export interface AttachmentRef {
  id: string
  name: string
  size: number
  mimeType: string
  url: string
}

export type AnnouncementStatus =
  | 'draft'
  | 'scheduled'
  | 'published'
  | 'revoked'
  | 'expired'
  | 'archived'

export type ScopeType = 'all' | 'departments' | 'users'

export interface ReceiptRecord {
  announcementId: string
  userId: number
  userName: string
  userAvatar?: string
  firstReadAt: string
  ackedAt: string | null
}

export interface Announcement {
  id: string
  title: string
  summary: string
  contentMd: string
  categoryId: string
  categoryName?: string
  categoryColor?: string
  status: AnnouncementStatus
  isPinned: boolean
  requireAck: boolean
  watermarkEnabled: boolean
  commentsEnabled: boolean
  scopeType: ScopeType
  scopeDepartmentIds: Array<number>
  scopeDepartmentNames: Array<string>
  includeSubDepartments: boolean
  scopeUserIds: Array<number>
  scopeUsers: Array<UserLite>
  targetUserIds: Array<number>
  targetUsers: Array<UserLite>
  scheduledAt: string | null
  publishedAt: string | null
  expiresAt: string | null
  revokedAt: string | null
  publicEnabled: boolean
  publicToken: string | null
  attachments: Array<AttachmentRef>
  authorId: number
  authorName: string
  authorAvatar?: string
  viewCount: number
  lastNudgeAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AnnouncementListItem extends Announcement {
  myReceipt: {
    firstReadAt: string | null
    ackedAt: string | null
  }
  stats: {
    targetCount: number
    readCount: number
    ackedCount: number
    commentCount: number
  }
  canManage: boolean
}

export interface CommentItem {
  id: string
  announcementId: string
  userId: number
  userName: string
  userAvatar?: string
  content: string
  createdAt: string
}

export interface ReceiptStats {
  announcementId: string
  requireAck: boolean
  targetCount: number
  readCount: number
  ackedCount: number
  unreadCount: number
  completionRate: number
  ackedUsers: Array<{
    userid: number
    nickname: string
    avatar?: string
    firstReadAt: string
    ackedAt: string
  }>
  readOnlyUsers: Array<{
    userid: number
    nickname: string
    avatar?: string
    firstReadAt: string
  }>
  unreadUsers: Array<UserLite>
  lastNudgeAt: string | null
  cooldownMinutes: number
  cooldownRemainingSeconds: number
}

export interface PublicAnnouncement {
  id: string
  title: string
  summary: string
  contentMd: string
  categoryName: string
  categoryColor: string
  isPinned: boolean
  publishedAt: string | null
  expiresAt: string | null
  authorName: string
  attachments: Array<{
    id: string
    name: string
    size: number
    mimeType: string
    downloadUrl: string
  }>
}

export interface PluginSettings {
  nudgeCooldownMinutes: number
  defaultWatermark: boolean
  defaultCommentsEnabled: boolean
}
