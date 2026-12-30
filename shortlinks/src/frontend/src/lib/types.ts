export type LinkMode = 'redirect' | 'live_qr'
export type RoutingMode = 'direct' | 'device' | 'ab_split'
export type HealthStatus = 'unknown' | 'ok' | 'broken'
export type RiskFlag = 'broken' | 'expiring' | 'quota_high' | 'low_cards'
export type LinkStatus =
  | 'active'
  | 'disabled'
  | 'scheduled'
  | 'expired'
  | 'limit_reached'
export type RotationMode = 'manual' | 'round_robin'
export type QrDotStyle = 'square' | 'rounded' | 'dots'
export type QrEcLevel = 'L' | 'M' | 'Q' | 'H'

export interface QrStyle {
  foreground: string
  background: string
  dotStyle: QrDotStyle
  ecLevel: QrEcLevel
  labelText: string
}

export interface DeviceRules {
  ios: string
  android: string
  desktop: string
}

export interface AbVariant {
  id: string
  label: string
  targetUrl: string
  weight: number
}

export interface LiveItem {
  id: string
  linkId: string
  sortOrder: number
  label: string
  subtitle: string
  qrImageUrl: string
  targetUrl: string
  ctaText: string
  enabled: boolean
  isActive: boolean
  scanCount: number
  maxScans: number
  isFull: boolean
  createdAt: string
}

export interface LiveItemDraft {
  id: string
  label: string
  subtitle: string
  qrImageUrl: string
  targetUrl: string
  ctaText: string
  enabled: boolean
  isActive: boolean
  maxScans: number
  scanCount?: number
}

export interface ShortLinkItem {
  id: string
  code: string
  shortPath: string
  publicPath: string
  title: string
  mode: LinkMode
  routingMode: RoutingMode
  targetUrl: string
  deviceRules: DeviceRules
  abVariants: AbVariant[]
  groupName: string
  tags: string[]
  enabled: boolean
  status: LinkStatus
  risks: RiskFlag[]
  hasPasscode: boolean
  startsAt: string
  expiresAt: string
  maxClicks: number
  clickCount: number
  todayClicks: number
  rotationMode: RotationMode
  rotationCursor: number
  availableCards: number
  announcement: string
  qrStyle: QrStyle
  note: string
  healthStatus: HealthStatus
  lastHttpCode: number
  lastCheckedAt: string
  healthError: string
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
  liveItems: LiveItem[]
}

export interface TargetHistoryItem {
  id: string
  linkId: string
  action: string
  previousSummary: string
  nextSummary: string
  changedBy: number
  changedByName: string
  changedAt: string
}

export interface LinkKpi {
  totalLinks: number
  activeLinks: number
  totalClicks: number
  todayClicks: number
  activeLiveQr: number
}

export interface RiskAlertSummary {
  total: number
  brokenCount: number
  expiringCount: number
  quotaHighCount: number
  lowCardsCount: number
}

export interface LinksListResponse {
  links: ShortLinkItem[]
  kpi: LinkKpi
  alerts: RiskAlertSummary
  groups: string[]
  tags: string[]
}

export interface NameCount {
  name: string
  count: number
}

export interface DailyPoint {
  date: string
  clicks: number
}

export interface VariantStat {
  variantId: string
  label: string
  weight: number
  clicks: number
  percentage: number
}

export interface TopLinkStat {
  id: string
  code: string
  title: string
  mode: LinkMode
  clicks: number
}

export interface AnalyticsData {
  totalClicks: number
  periodClicks: number
  todayClicks: number
  botClicks: number
  excludeBots: boolean
  daily: DailyPoint[]
  hourly: number[]
  devices: NameCount[]
  oses: NameCount[]
  browsers: NameCount[]
  referers: NameCount[]
  utmSources: NameCount[]
  utmCampaigns: NameCount[]
  variants: VariantStat[]
  topLinks: TopLinkStat[]
}

export interface PublicLinkView {
  status:
    | 'active'
    | 'passcode_required'
    | 'disabled'
    | 'scheduled'
    | 'expired'
    | 'limit_reached'
    | 'not_found'
  code: string
  title?: string
  mode?: LinkMode
  routingMode?: RoutingMode
  announcement?: string
  rotationMode?: RotationMode
  startsAt?: string
  expiresAt?: string
  maxClicks?: number
  clickCount?: number
  allCardsFull?: boolean
  targetUrl?: string
  activeItem?: {
    id: string
    label: string
    subtitle: string
    qrImageUrl: string
    targetUrl: string
    ctaText: string
    scanCount?: number
    maxScans?: number
    isFull?: boolean
  }
}

export interface LinkSavePayload {
  title: string
  code?: string
  mode: LinkMode
  routingMode: RoutingMode
  targetUrl: string
  deviceRules: DeviceRules
  abVariants: AbVariant[]
  groupName: string
  tags: string[]
  enabled: boolean
  passcode?: string
  clearPasscode?: boolean
  startsAt: string
  expiresAt: string
  maxClicks: number
  rotationMode: RotationMode
  announcement: string
  qrStyle: QrStyle
  note: string
  liveItems: LiveItemDraft[]
}

export interface BatchImportItem {
  row: number
  title: string
  code: string
  targetUrl: string
  groupName: string
  tags: string[]
  utmSource: string
  utmMedium: string
  utmCampaign: string
}

export interface BatchImportFailure {
  row: number
  title: string
  code: string
  targetUrl: string
  errorCode: string
  message: string
}

export interface BatchImportResult {
  total: number
  createdCount: number
  failedCount: number
  created: ShortLinkItem[]
  failed: BatchImportFailure[]
}

export interface AuthUser {
  userid: number
  nickname: string
  email: string
  userimg: string
  isAdmin: boolean
}
