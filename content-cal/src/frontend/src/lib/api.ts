import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AnalyticsData,
  AnalyticsRange,
  AttachmentRecord,
  CampaignRecord,
  CampaignStatus,
  ChannelRecord,
  ComplianceCheckResult,
  ContentPriority,
  ContentRecord,
  ContentStatus,
  ContentTemplateRecord,
  FamilyMetrics,
  KpiSummary,
  ParentContentSummary,
  PlatformType,
  PublicContentItem,
  PublishLinkRecord,
  ReviewLogRecord,
  SensitiveCategory,
  SensitiveSeverity,
  SensitiveWordRecord,
  ShareLinkRecord,
  TagRecord,
  TemplateCategory,
} from '@/lib/types'

const API_BASE = '/apps/content-cal/api'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
  retried = false,
): Promise<T> {
  const { auth = true, headers: extraHeaders, ...rest } = options
  const headers = new Headers(extraHeaders)
  if (auth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (
    rest.body &&
    !(rest.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers,
  })

  if (res.status === 401 && auth && !retried) {
    invalidateAppTokenCache()
    return apiFetch<T>(path, options, true)
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = {}
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.code || 'REQUEST_FAILED'),
      String(parsed.message || parsed.error || `Request failed (${res.status})`),
    )
  }
  return parsed as T
}

export interface MeResponse {
  user: {
    userid: number
    nickname: string
    email: string
    avatar: string
    isAdmin: boolean
  }
  kpis: KpiSummary
  channels: Array<ChannelRecord>
  tags: Array<TagRecord>
  shares: Array<ShareLinkRecord>
  campaigns: Array<CampaignRecord>
  templates: Array<ContentTemplateRecord>
  sensitiveWords: Array<SensitiveWordRecord>
  version: string
  serverTime: number
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/me')
}

export function fetchContents(params?: {
  status?: string
  channelId?: string
  campaignId?: string
  tag?: string
  month?: string
  overdueOnly?: boolean
  q?: string
}): Promise<{ items: Array<ContentRecord>; kpis: KpiSummary; serverTime: number }> {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'all') qs.set('status', params.status)
  if (params?.channelId && params.channelId !== 'all') {
    qs.set('channelId', params.channelId)
  }
  if (params?.campaignId && params.campaignId !== 'all') {
    qs.set('campaignId', params.campaignId)
  }
  if (params?.tag && params.tag !== 'all') qs.set('tag', params.tag)
  if (params?.month) qs.set('month', params.month)
  if (params?.overdueOnly) qs.set('overdueOnly', 'true')
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/contents${suffix}`)
}

export function fetchContentDetail(id: string): Promise<{
  content: ContentRecord
  reviews: Array<ReviewLogRecord>
  attachments: Array<AttachmentRecord>
  children: Array<ContentRecord>
  parent?: ParentContentSummary
  familyMetrics: FamilyMetrics
}> {
  return apiFetch(`/contents/${encodeURIComponent(id)}`)
}

export interface SaveContentPayload {
  title: string
  status: ContentStatus
  priority: ContentPriority
  channelIds: Array<string>
  tags: Array<string>
  plannedAt: string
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
  campaignId?: string
}

export interface DeriveTargetPayload {
  channelId: string
  titlePrefix?: string
  title?: string
  plannedAt?: string
  ownerUserid?: number
  ownerName?: string
  ownerAvatar?: string
}

export function deriveContents(
  id: string,
  payload: {
    targets: Array<DeriveTargetPayload>
    copyAttachments?: boolean
  },
): Promise<{ master: ContentRecord; derived: Array<ContentRecord> }> {
  return apiFetch(`/contents/${encodeURIComponent(id)}/derive`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function rescheduleContent(
  id: string,
  payload: {
    plannedDate?: string
    plannedAt?: string
    deltaDays?: number
  },
): Promise<{ content: ContentRecord }> {
  return apiFetch(`/contents/${encodeURIComponent(id)}/reschedule`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function createContent(
  payload: SaveContentPayload,
): Promise<{ content: ContentRecord }> {
  return apiFetch('/contents', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateContent(
  id: string,
  payload: SaveContentPayload,
): Promise<{ content: ContentRecord }> {
  return apiFetch(`/contents/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function deleteContent(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/contents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function transitionContent(
  id: string,
  payload: {
    action:
      | 'submit_review'
      | 'approve'
      | 'reject'
      | 'publish'
      | 'archive'
      | 'move'
      | 'comment'
    targetStatus?: ContentStatus
    comment?: string
  },
): Promise<{ content: ContentRecord; review: ReviewLogRecord }> {
  return apiFetch(`/contents/${encodeURIComponent(id)}/transition`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function remindContent(
  id: string,
  note?: string,
): Promise<{ delivered: boolean; content: ContentRecord; review: ReviewLogRecord }> {
  return apiFetch(`/contents/${encodeURIComponent(id)}/remind`, {
    method: 'POST',
    body: JSON.stringify({ note: note ?? '' }),
  })
}

export function scanOverdue(): Promise<{
  overdueCount: number
  remindedCount: number
  deliveredCount: number
  remindedIds: Array<string>
}> {
  return apiFetch('/overdue/scan', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function upsertPublishLink(
  contentId: string,
  payload: {
    id?: string
    channelId: string
    url: string
    views: number
    likes: number
    comments: number
    shares: number
    markPublished: boolean
  },
): Promise<{ publishLink: PublishLinkRecord; content: ContentRecord }> {
  return apiFetch(`/contents/${encodeURIComponent(contentId)}/publish-links`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deletePublishLink(
  contentId: string,
  linkId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(
    `/contents/${encodeURIComponent(contentId)}/publish-links/${encodeURIComponent(linkId)}`,
    { method: 'DELETE' },
  )
}

export function uploadAttachment(
  contentId: string,
  file: File,
): Promise<{ attachment: AttachmentRecord }> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiFetch(`/contents/${encodeURIComponent(contentId)}/attachments`, {
    method: 'POST',
    body: form,
  })
}

export function deleteAttachment(
  contentId: string,
  attId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(
    `/contents/${encodeURIComponent(contentId)}/attachments/${encodeURIComponent(attId)}`,
    { method: 'DELETE' },
  )
}

export function createChannel(payload: {
  name: string
  platformType: PlatformType
  color: string
}): Promise<{ channel: ChannelRecord }> {
  return apiFetch('/channels', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteChannel(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/channels/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function createTag(payload: {
  name: string
  color: string
}): Promise<{ tag: TagRecord }> {
  return apiFetch('/tags', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteTag(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/tags/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchTemplates(): Promise<{
  templates: Array<ContentTemplateRecord>
}> {
  return apiFetch('/templates')
}

export function createTemplate(payload: {
  name: string
  category: TemplateCategory
  description: string
  defaultChannelIds: Array<string>
  defaultTags: Array<string>
  titlePattern: string
  summaryTemplate: string
  bodyTemplate: string
}): Promise<{ template: ContentTemplateRecord }> {
  return apiFetch('/templates', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateTemplate(
  id: string,
  payload: {
    name: string
    category: TemplateCategory
    description: string
    defaultChannelIds: Array<string>
    defaultTags: Array<string>
    titlePattern: string
    summaryTemplate: string
    bodyTemplate: string
  },
): Promise<{ template: ContentTemplateRecord }> {
  return apiFetch(`/templates/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function deleteTemplate(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/templates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchSensitiveWords(): Promise<{
  words: Array<SensitiveWordRecord>
}> {
  return apiFetch('/sensitive-words')
}

export function createSensitiveWord(payload: {
  word: string
  severity: SensitiveSeverity
  category: SensitiveCategory
  suggestion: string
}): Promise<{ word: SensitiveWordRecord }> {
  return apiFetch('/sensitive-words', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateSensitiveWord(
  id: string,
  payload: {
    word: string
    severity: SensitiveSeverity
    category: SensitiveCategory
    suggestion: string
  },
): Promise<{ word: SensitiveWordRecord }> {
  return apiFetch(`/sensitive-words/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function deleteSensitiveWord(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/sensitive-words/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function checkCompliance(payload: {
  title: string
  summary: string
  body: string
}): Promise<ComplianceCheckResult> {
  return apiFetch('/compliance/check', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchCampaigns(): Promise<{
  campaigns: Array<CampaignRecord>
}> {
  return apiFetch('/campaigns')
}

export function createCampaign(payload: {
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
}): Promise<{ campaign: CampaignRecord }> {
  return apiFetch('/campaigns', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateCampaign(
  id: string,
  payload: {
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
  },
): Promise<{ campaign: CampaignRecord }> {
  return apiFetch(`/campaigns/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function deleteCampaign(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/campaigns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchAnalytics(params?: {
  months?: number
  month?: string
  range?: AnalyticsRange
}): Promise<AnalyticsData> {
  const qs = new URLSearchParams()
  if (params?.range) qs.set('range', params.range)
  if (params?.months) qs.set('months', String(params.months))
  if (params?.month && params.month !== 'all') qs.set('month', params.month)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`/analytics${suffix}`)
}

export async function downloadAnalyticsCsv(options?: {
  month?: string
  range?: AnalyticsRange
}): Promise<void> {
  const token = await getAppTokenSafe()
  const qs = new URLSearchParams()
  if (options?.month && options.month !== 'all') qs.set('month', options.month)
  if (options?.range) qs.set('range', options.range)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(`${API_BASE}/analytics/export.csv${suffix}`, { headers })
  if (!res.ok) {
    throw new ApiError(res.status, 'EXPORT_FAILED', 'CSV export failed')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download =
    options?.month && options.month !== 'all'
      ? `content-cal-${options.month}.csv`
      : options?.range && options.range !== 'all'
        ? `content-cal-${options.range}.csv`
        : 'content-cal-report.csv'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function fetchShares(): Promise<{ shares: Array<ShareLinkRecord> }> {
  return apiFetch('/shares')
}

export function createShare(payload: {
  title: string
  description: string
  enabled: boolean
  passcode: string
  channelIds: Array<string>
}): Promise<{ share: ShareLinkRecord }> {
  return apiFetch('/shares', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateShare(
  id: string,
  payload: {
    title: string
    description: string
    enabled: boolean
    passcode: string
    channelIds: Array<string>
  },
): Promise<{ share: ShareLinkRecord }> {
  return apiFetch(`/shares/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export interface PublicShareResponse {
  requiresPasscode: boolean
  title?: string
  description?: string
  share?: {
    token: string
    title: string
    description: string
    channelIds: Array<string>
  }
  channels?: Array<ChannelRecord>
  items?: Array<PublicContentItem>
  serverTime?: number
}

export function fetchPublicShare(
  token: string,
  options?: { passcode?: string; month?: string; channelId?: string },
): Promise<PublicShareResponse> {
  const qs = new URLSearchParams()
  if (options?.month) qs.set('month', options.month)
  if (options?.channelId && options.channelId !== 'all') {
    qs.set('channelId', options.channelId)
  }
  const headers: Record<string, string> = {}
  if (options?.passcode) {
    headers['X-Share-Passcode'] = options.passcode
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<PublicShareResponse>(
    `/public/shares/${encodeURIComponent(token)}${suffix}`,
    { auth: false, headers },
  )
}
