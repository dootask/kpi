import { clearAppTokenCache, getAppTokenSafe } from '@/lib/dootask'
import type {
  BadgeColorKey,
  CultureSettings,
  KudosComment,
  KudosPost,
  LeaderboardPeriod,
  LeaderboardResponse,
  LedgerEntry,
  MeResponse,
  ReactionType,
  RedemptionRecord,
  RedemptionStatus,
  RewardCategory,
  RewardItem,
  UserLite,
  UserWalletSummary,
  ValueBadge,
} from '@/lib/types'

const BASE = '/apps/kudos'

export class ApiError extends Error {
  status: number
  code: string
  data: Record<string, unknown>

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    data: Record<string, unknown> = {},
  ) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    formData?: FormData
  } = {},
): Promise<T> {
  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = {}
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    let body: BodyInit | undefined
    if (options.formData) {
      body = options.formData
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }

    return fetch(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
    })
  }

  let res = await send()
  if (res.status === 401) {
    clearAppTokenCache()
    res = await send()
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(
      String(data.error || data.message || `请求失败 (HTTP ${res.status})`),
      res.status,
      String(data.code || 'API_ERROR'),
      data,
    )
  }
  return data as T
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/me')
}

export function markKudosSeenApi(): Promise<{
  ok: boolean
  wallet: UserWalletSummary
}> {
  return apiFetch('/api/me/mark-seen', { method: 'POST' })
}

export function fetchBadges(
  includeInactive = false,
): Promise<{ items: Array<ValueBadge>; total: number }> {
  const qs = includeInactive ? '?includeInactive=true' : ''
  return apiFetch(`/api/badges${qs}`)
}

export function createBadgeApi(payload: {
  name: string
  nameEn: string
  description: string
  icon: string
  color: BadgeColorKey
  sortOrder?: number
}): Promise<{ badge: ValueBadge }> {
  return apiFetch('/api/badges', { method: 'POST', body: payload })
}

export function updateBadgeApi(
  id: string,
  payload: Partial<{
    name: string
    nameEn: string
    description: string
    icon: string
    color: BadgeColorKey
    sortOrder: number
    isActive: boolean
  }>,
): Promise<{ badge: ValueBadge }> {
  return apiFetch(`/api/badges/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteBadgeApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/badges/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchKudosPosts(params?: {
  badgeId?: string
  keyword?: string
  mineOnly?: boolean
  limit?: number
}): Promise<{ items: Array<KudosPost>; total: number }> {
  const sp = new URLSearchParams()
  if (params?.badgeId && params.badgeId !== 'all') {
    sp.set('badgeId', params.badgeId)
  }
  if (params?.keyword && params.keyword.trim() !== '') {
    sp.set('keyword', params.keyword.trim())
  }
  if (params?.mineOnly) sp.set('mineOnly', 'true')
  if (params?.limit) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return apiFetch(`/api/kudos${qs ? `?${qs}` : ''}`)
}

export function createKudosApi(payload: {
  recipients: Array<UserLite>
  badgeId: string
  pointsEach: number
  message: string
  syncToWall: boolean
}): Promise<{ post: KudosPost; wallet: UserWalletSummary }> {
  return apiFetch('/api/kudos', { method: 'POST', body: payload })
}

export function reactKudosApi(
  postId: string,
  payload: { reactionType: ReactionType; addBonus?: boolean },
): Promise<{
  post: KudosPost
  active: boolean
  awardedBonus: number
  wallet: UserWalletSummary
}> {
  return apiFetch(`/api/kudos/${encodeURIComponent(postId)}/reactions`, {
    method: 'POST',
    body: payload,
  })
}

export function commentKudosApi(
  postId: string,
  content: string,
): Promise<{ comment: KudosComment; post?: KudosPost }> {
  return apiFetch(`/api/kudos/${encodeURIComponent(postId)}/comments`, {
    method: 'POST',
    body: { content },
  })
}

export function fetchLeaderboard(params?: {
  period?: LeaderboardPeriod
  badgeId?: string
}): Promise<LeaderboardResponse> {
  const sp = new URLSearchParams()
  if (params?.period) sp.set('period', params.period)
  if (params?.badgeId && params.badgeId !== 'all') {
    sp.set('badgeId', params.badgeId)
  }
  const qs = sp.toString()
  return apiFetch(`/api/leaderboard${qs ? `?${qs}` : ''}`)
}

export function fetchRewards(
  includeInactive = false,
): Promise<{ items: Array<RewardItem>; total: number }> {
  const qs = includeInactive ? '?includeInactive=true' : ''
  return apiFetch(`/api/rewards${qs}`)
}

export function createRewardApi(payload: {
  title: string
  description: string
  category: RewardCategory
  icon: string
  pointsCost: number
  stock: number
  sortOrder?: number
}): Promise<{ reward: RewardItem }> {
  return apiFetch('/api/rewards', { method: 'POST', body: payload })
}

export function updateRewardApi(
  id: string,
  payload: Partial<{
    title: string
    description: string
    category: RewardCategory
    icon: string
    pointsCost: number
    stock: number
    isActive: boolean
    sortOrder: number
  }>,
): Promise<{ reward: RewardItem }> {
  return apiFetch(`/api/rewards/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteRewardApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/rewards/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function uploadRewardImageApi(
  id: string,
  file: File,
): Promise<{ reward: RewardItem; imageUrl: string }> {
  const fd = new FormData()
  fd.append('file', file)
  return apiFetch(`/api/rewards/${encodeURIComponent(id)}/image`, {
    method: 'POST',
    formData: fd,
  })
}

export function fetchRewardImageUrlApi(
  id: string,
): Promise<{ url: string; expiresInSeconds: number }> {
  return apiFetch(`/api/rewards/${encodeURIComponent(id)}/image-url`)
}

export function redeemRewardApi(
  rewardId: string,
  payload: { quantity: number; note: string },
): Promise<{ redemption: RedemptionRecord; wallet: UserWalletSummary }> {
  return apiFetch(`/api/rewards/${encodeURIComponent(rewardId)}/redeem`, {
    method: 'POST',
    body: payload,
  })
}

export function fetchRedemptions(params?: {
  scope?: 'mine' | 'all'
  status?: RedemptionStatus | 'all'
}): Promise<{ items: Array<RedemptionRecord>; total: number }> {
  const sp = new URLSearchParams()
  if (params?.scope) sp.set('scope', params.scope)
  if (params?.status && params.status !== 'all') {
    sp.set('status', params.status)
  }
  const qs = sp.toString()
  return apiFetch(`/api/redemptions${qs ? `?${qs}` : ''}`)
}

export function fulfillRedemptionApi(
  id: string,
  payload: { voucherCode: string; adminNote: string },
): Promise<{ redemption: RedemptionRecord }> {
  return apiFetch(`/api/redemptions/${encodeURIComponent(id)}/fulfill`, {
    method: 'POST',
    body: payload,
  })
}

export function cancelRedemptionApi(
  id: string,
  reason: string,
): Promise<{ redemption: RedemptionRecord; wallet: UserWalletSummary }> {
  return apiFetch(`/api/redemptions/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: { reason },
  })
}

export function fetchLedger(
  scope: 'mine' | 'all' = 'mine',
): Promise<{ items: Array<LedgerEntry>; total: number }> {
  return apiFetch(`/api/ledger?scope=${scope}`)
}

export function updateSettingsApi(
  payload: Partial<CultureSettings>,
): Promise<{ settings: CultureSettings }> {
  return apiFetch('/api/settings', { method: 'PATCH', body: payload })
}

export function createExportShortLinkApi(payload: {
  filename: string
  contentBase64: string
}): Promise<{ url: string; filename: string; expiresInSeconds: number }> {
  return apiFetch('/api/exports', { method: 'POST', body: payload })
}

/**
 * Dual-sheet Excel export (lazy-loaded SheetJS):
 * - Sheet 1: 赞赏记录与价值观分布 (Kudos & Value Distribution)
 * - Sheet 2: 积分兑换与行政核销台账 (Redemptions & HR Fulfillment)
 */
export async function buildDualSheetExcelBase64(
  posts: Array<KudosPost>,
  redemptions: Array<RedemptionRecord>,
  locale: 'zh' | 'en',
): Promise<{ filename: string; contentBase64: string }> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const isZh = locale === 'zh'

  const statusZh: Record<string, string> = {
    pending: '待核销发放',
    fulfilled: '已核销发放',
    cancelled: '已取消退分',
  }

  const sheet1Rows = posts.map((p) => {
    const recNames = p.recipients.map((r) => r.nickname).join('、')
    return isZh
      ? {
          赞赏ID: p.id,
          发送时间: p.createdAt.slice(0, 19).replace('T', ' '),
          发起人: p.senderName,
          被赞赏同事: recNames,
          人数: p.recipientCount,
          价值观徽章: p.badgeName,
          单人积分: p.pointsEach,
          基础总积分: p.totalPoints,
          加赞奖励积分: p.bonusPointsTotal,
          互动点赞数: p.reactions.length,
          祝福留言数: p.comments.length,
          赞赏事迹: p.message,
        }
      : {
          'Kudos ID': p.id,
          'Sent At': p.createdAt.slice(0, 19).replace('T', ' '),
          Sender: p.senderName,
          Recipients: recNames,
          Count: p.recipientCount,
          'Value Badge': p.badgeNameEn || p.badgeName,
          'Points Each': p.pointsEach,
          'Total Points': p.totalPoints,
          'Bonus Points': p.bonusPointsTotal,
          Reactions: p.reactions.length,
          Comments: p.comments.length,
          Message: p.message,
        }
  })

  const sheet2Rows = redemptions.map((r) =>
    isZh
      ? {
          兑换单号: r.id,
          申请时间: r.createdAt.slice(0, 19).replace('T', ' '),
          员工姓名: r.userName,
          福利奖品: r.rewardTitle,
          数量: r.quantity,
          消耗积分: r.pointsSpent,
          状态: statusZh[r.status] || r.status,
          员工备注: r.userNote || '-',
          核销发券码: r.voucherCode || '-',
          行政备注: r.adminNote || '-',
          核销人: r.handledByName || '-',
          核销时间: r.handledAt ? r.handledAt.slice(0, 19).replace('T', ' ') : '-',
        }
      : {
          'Order ID': r.id,
          'Created At': r.createdAt.slice(0, 19).replace('T', ' '),
          Employee: r.userName,
          Reward: r.rewardTitle,
          Qty: r.quantity,
          'Points Spent': r.pointsSpent,
          Status: r.status,
          'Employee Note': r.userNote || '-',
          'Voucher Code': r.voucherCode || '-',
          'Admin Note': r.adminNote || '-',
          'Handled By': r.handledByName || '-',
          'Handled At': r.handledAt
            ? r.handledAt.slice(0, 19).replace('T', ' ')
            : '-',
        },
  )

  const ws1 = XLSX.utils.json_to_sheet(
    sheet1Rows.length > 0 ? sheet1Rows : [{ [isZh ? '说明' : 'Note']: '-' }],
  )
  const ws2 = XLSX.utils.json_to_sheet(
    sheet2Rows.length > 0 ? sheet2Rows : [{ [isZh ? '说明' : 'Note']: '-' }],
  )

  XLSX.utils.book_append_sheet(
    wb,
    ws1,
    isZh ? '赞赏记录与价值观分布' : 'Kudos & Values',
  )
  XLSX.utils.book_append_sheet(
    wb,
    ws2,
    isZh ? '积分兑换与行政核销台账' : 'Redemptions Ledger',
  )

  const b64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }) as string
  const today = new Date().toISOString().slice(0, 10)
  return {
    filename: `kudos-culture-ledger-${today}.xlsx`,
    contentBase64: b64,
  }
}
