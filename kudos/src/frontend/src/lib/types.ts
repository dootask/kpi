export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface GroupLite {
  dialogId: number
  name: string
}

export interface AuthUser {
  userid: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
}

export interface CultureSettings {
  monthlyAllowance: number
  wallDialogId: number
  wallDialogName: string
  wallSyncEnabled: boolean
}

export interface UserWalletSummary {
  yearMonth: string
  monthlyLimit: number
  monthlyUsed: number
  monthlyRemaining: number
  earnedBalance: number
  totalEarned: number
  totalSpent: number
  unseenKudos: number
  pendingRedemptions: number
  badgeCount: number
  teamMonthKudos: number
  teamMonthPoints: number
}

export interface MeResponse {
  user: AuthUser
  wallet: UserWalletSummary
  settings: CultureSettings
  version: string
}

export type BadgeColorKey =
  | 'emerald'
  | 'blue'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'teal'
  | 'indigo'
  | 'orange'

export interface ValueBadge {
  id: string
  name: string
  nameEn: string
  description: string
  icon: string
  color: BadgeColorKey
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface KudosRecipient {
  userid: number
  nickname: string
  avatar: string
  points: number
}

export type ReactionType = 'applause' | 'salute' | 'cheer'

export interface KudosReactionItem {
  id: string
  postId: string
  userid: number
  nickname: string
  avatar: string
  reactionType: ReactionType
  bonusPoints: number
  createdAt: string
}

export interface KudosComment {
  id: string
  postId: string
  userid: number
  nickname: string
  avatar: string
  content: string
  createdAt: string
}

export interface KudosPost {
  id: string
  senderId: number
  senderName: string
  senderAvatar: string
  badgeId: string
  badgeName: string
  badgeNameEn: string
  badgeIcon: string
  badgeColor: BadgeColorKey
  pointsEach: number
  totalPoints: number
  bonusPointsTotal: number
  recipientCount: number
  message: string
  syncToWall: boolean
  yearMonth: string
  createdAt: string
  createdAtMs: number
  recipients: Array<KudosRecipient>
  reactions: Array<KudosReactionItem>
  comments: Array<KudosComment>
}

export type LeaderboardPeriod = 'month' | 'quarter' | 'year'

export interface LeaderboardEntry {
  userid: number
  nickname: string
  avatar: string
  points: number
  kudosCount: number
  topBadgeName: string
  topBadgeIcon: string
  topBadgeColor: BadgeColorKey
}

export interface ValueDistributionItem {
  badgeId: string
  badgeName: string
  badgeNameEn: string
  badgeIcon: string
  badgeColor: BadgeColorKey
  postCount: number
  totalPoints: number
  sharePct: number
}

export interface LeaderboardResponse {
  period: LeaderboardPeriod
  badgeId: string
  totalPosts: number
  totalPoints: number
  topRecipients: Array<LeaderboardEntry>
  topGivers: Array<LeaderboardEntry>
  valueDistribution: Array<ValueDistributionItem>
}

export type RewardCategory =
  | 'leave'
  | 'lifestyle'
  | 'gear'
  | 'experience'
  | 'swag'
  | 'learning'

export interface RewardItem {
  id: string
  title: string
  description: string
  category: RewardCategory
  icon: string
  hasImage: boolean
  imageMime: string
  pointsCost: number
  stock: number
  redeemedCount: number
  isActive: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type RedemptionStatus = 'pending' | 'fulfilled' | 'cancelled'

export interface RedemptionRecord {
  id: string
  rewardId: string
  rewardTitle: string
  rewardIcon: string
  userid: number
  userName: string
  userAvatar: string
  pointsSpent: number
  quantity: number
  status: RedemptionStatus
  userNote: string
  voucherCode: string
  adminNote: string
  handledBy: number
  handledByName: string
  handledAt: string
  createdAt: string
  updatedAt: string
}

export type LedgerKind =
  | 'kudos_received'
  | 'reaction_bonus_received'
  | 'reward_redeemed'
  | 'redemption_refunded'

export interface LedgerEntry {
  id: string
  userid: number
  userName: string
  delta: number
  balanceAfter: number
  kind: LedgerKind
  refId: string
  note: string
  createdAt: string
  createdAtMs: number
}
