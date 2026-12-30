export type ContentStatus =
  | 'idea'
  | 'drafting'
  | 'review'
  | 'scheduled'
  | 'published'
  | 'archived'

export type ContentPriority = 'low' | 'medium' | 'high' | 'urgent'

export type PlatformType =
  | 'wechat_mp'
  | 'xiaohongshu'
  | 'douyin'
  | 'video_account'
  | 'bilibili'
  | 'blog'
  | 'global_social'
  | 'custom'

export type CampaignStatus = 'planning' | 'active' | 'completed'

export type SensitiveSeverity = 'high' | 'medium'

export type SensitiveCategory = 'advertising' | 'platform' | 'brand'

export type TemplateCategory =
  | 'wechat'
  | 'xiaohongshu'
  | 'video'
  | 'release'
  | 'case'
  | 'general'

export type AnalyticsRange = '30d' | '90d' | '180d' | 'all'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface ChannelRecord {
  id: string
  name: string
  platformType: PlatformType
  color: string
  sortOrder: number
  isDefault: boolean
  createdAt: number
  updatedAt: number
}

export interface TagRecord {
  id: string
  name: string
  color: string
  createdAt: number
}

export interface PublishLinkRecord {
  id: string
  contentId: string
  channelId: string
  url: string
  views: number
  likes: number
  comments: number
  shares: number
  snapshotAt: string
  createdAt: number
  updatedAt: number
}

export interface AttachmentRecord {
  id: string
  contentId: string
  filename: string
  contentType: string
  size: number
  isImage: boolean
  uploadedBy: number
  uploadedByName: string
  createdAt: number
  previewUrl?: string
  downloadUrl?: string
}

export interface ReviewLogRecord {
  id: string
  contentId: string
  action: string
  fromStatus: string
  toStatus: string
  comment: string
  operatorUserid: number
  operatorName: string
  operatorAvatar: string
  createdAt: number
}

export interface ContentRecord {
  id: string
  code: string
  title: string
  status: ContentStatus
  priority: ContentPriority
  channelIds: Array<string>
  tags: Array<string>
  plannedAt: string
  plannedTs: number
  publishedAt: string
  publishedTs: number
  summary: string
  body: string
  writerUserid: number
  writerName: string
  writerAvatar: string
  reviewerUserid: number
  reviewerName: string
  reviewerAvatar: string
  ownerUserid: number
  ownerName: string
  ownerAvatar: string
  overdue: boolean
  overdueRemindedAt: number
  remindCount: number
  createdBy: number
  createdAt: number
  updatedAt: number
  parentId: string
  isMaster: boolean
  campaignId: string
  childCount: number
  publishLinks: Array<PublishLinkRecord>
  attachmentCount: number
  reviewCount: number
}

export interface ParentContentSummary {
  id: string
  code: string
  title: string
  status: ContentStatus
}

export interface FamilyMetrics {
  totalChildren: number
  publishedChildren: number
  totalViews: number
  totalLikes: number
  totalComments: number
  totalShares: number
}

export interface ContentTemplateRecord {
  id: string
  name: string
  category: TemplateCategory
  description: string
  defaultChannelIds: Array<string>
  defaultTags: Array<string>
  titlePattern: string
  summaryTemplate: string
  bodyTemplate: string
  isBuiltin: boolean
  createdBy: number
  createdAt: number
  updatedAt: number
}

export interface SensitiveWordRecord {
  id: string
  word: string
  severity: SensitiveSeverity
  category: SensitiveCategory
  suggestion: string
  isBuiltin: boolean
  createdBy: number
  createdAt: number
  updatedAt: number
}

export interface ComplianceMatch {
  wordId: string
  word: string
  severity: SensitiveSeverity
  category: SensitiveCategory
  suggestion: string
  count: number
  fields: Array<'title' | 'summary' | 'body'>
}

export interface ComplianceCheckResult {
  passed: boolean
  highCount: number
  mediumCount: number
  matches: Array<ComplianceMatch>
}

export interface CampaignRecord {
  id: string
  name: string
  description: string
  startDate: string
  endDate: string
  targetCount: number
  targetViews: number
  color: string
  ownerUserid: number
  ownerName: string
  ownerAvatar: string
  status: CampaignStatus
  createdBy: number
  createdAt: number
  updatedAt: number
}

export interface PublicContentItem {
  id: string
  code: string
  title: string
  status: ContentStatus
  priority: ContentPriority
  channelIds: Array<string>
  tags: Array<string>
  plannedAt: string
  plannedTs: number
  publishedAt: string
  summary: string
  ownerName: string
  parentId?: string
  isMaster?: boolean
  campaignId?: string
  overdue: boolean
  publishLinks: Array<PublishLinkRecord>
}

export interface ShareLinkRecord {
  id: string
  token: string
  title: string
  description: string
  enabled: boolean
  hasPasscode: boolean
  passcode: string
  channelIds: Array<string>
  statuses: Array<string>
  createdBy: number
  createdAt: number
  updatedAt: number
}

export interface KpiSummary {
  total: number
  idea: number
  drafting: number
  review: number
  scheduled: number
  published: number
  archived: number
  overdue: number
  thisMonthTotal: number
  thisMonthPublished: number
  onTimeRate: number
}

export interface CampaignChannelBreakdown {
  channelId: string
  name: string
  color: string
  count: number
  views: number
  sharePct: number
}

export interface CampaignRetrospectiveItem {
  campaignId: string
  name: string
  description: string
  color: string
  status: CampaignStatus
  startDate: string
  endDate: string
  ownerUserid: number
  ownerName: string
  targetCount: number
  targetViews: number
  actualCount: number
  publishedCount: number
  countProgress: number
  views: number
  viewsProgress: number
  likes: number
  comments: number
  shares: number
  channelBreakdown: Array<CampaignChannelBreakdown>
}

export interface AnalyticsData {
  range: AnalyticsRange
  rangeTotals: {
    total: number
    published: number
    views: number
    likes: number
    comments: number
    shares: number
  }
  kpis: KpiSummary
  overdueRate: number
  monthly: Array<{
    month: string
    planned: number
    published: number
    overdue: number
    views: number
  }>
  channels: Array<{
    channelId: string
    name: string
    color: string
    platformType: string
    total: number
    published: number
    onTime: number
    onTimeRate: number
    overdue: number
    views: number
    viewsShare: number
    likes: number
    comments: number
    shares: number
  }>
  campaigns: Array<CampaignRetrospectiveItem>
  members: Array<{
    userid: number
    name: string
    avatar: string
    total: number
    published: number
    onTime: number
    onTimeRate: number
    overdue: number
    views: number
  }>
}
