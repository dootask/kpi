import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AnalyticsReport,
  AuthUser,
  BlacklistLog,
  BlacklistMatchType,
  BlacklistRule,
  CheckinMatchItem,
  CompanionDraft,
  DashboardStats,
  FrequentVisitor,
  ParkingSpot,
  ParkingSummary,
  PublicHostItem,
  PublicVisitPass,
  VisitRecord,
  VisitorSettings,
} from '@/lib/types'

export class ApiError extends Error {
  status: number
  code: string
  extra?: Record<string, unknown>
  constructor(
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

const API_BASE = '/apps/visitors/api'

async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    auth?: boolean
    retryOn401?: boolean
  } = {},
): Promise<T> {
  const { method = 'GET', body, auth = true, retryOn401 = true } = options
  const headers: Record<string, string> = {}
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (auth) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401 && auth && retryOn401) {
    invalidateAppTokenCache()
    return request<T>(path, { method, body, auth, retryOn401: false })
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    parsed = { message: text || `HTTP ${res.status}` }
  }

  if (!res.ok) {
    const msg =
      (typeof parsed.message === 'string' && parsed.message) ||
      (typeof parsed.error === 'string' && parsed.error) ||
      `请求失败 (${res.status})`
    const code =
      (typeof parsed.code === 'string' && parsed.code) || `HTTP_${res.status}`
    throw new ApiError(res.status, code, msg, parsed)
  }

  return parsed as T
}

export const visitorsApi = {
  getMe() {
    return request<{
      user: AuthUser
      settings: VisitorSettings
      stats: DashboardStats
      hosts: Array<PublicHostItem>
      version: string
    }>('/me')
  },

  listVisits(params?: {
    status?: string
    source?: string
    keyword?: string
    dateFrom?: string
    dateTo?: string
    mine?: boolean
    overstay?: boolean
  }) {
    const qs = new URLSearchParams()
    if (params?.status && params.status !== 'all') qs.set('status', params.status)
    if (params?.source && params.source !== 'all') qs.set('source', params.source)
    if (params?.keyword?.trim()) qs.set('keyword', params.keyword.trim())
    if (params?.dateFrom) qs.set('dateFrom', params.dateFrom)
    if (params?.dateTo) qs.set('dateTo', params.dateTo)
    if (params?.mine) qs.set('mine', 'true')
    if (params?.overstay) qs.set('overstay', 'true')
    const str = qs.toString()
    return request<{ visits: Array<VisitRecord>; stats: DashboardStats }>(
      `/visits${str ? `?${str}` : ''}`,
    )
  },

  getVisit(id: string) {
    return request<{
      visit: VisitRecord
      ndaTitle: string
      ndaContent: string
    }>(`/visits/${encodeURIComponent(id)}`)
  },

  createVisit(payload: {
    visitorName: string
    visitorPhone: string
    visitorCompany?: string
    visitorIdNo?: string
    purpose?: string
    expectedAt: string
    expectedEndAt?: string
    companionCount?: number
    companions?: Array<CompanionDraft>
    plateNumber?: string
    parkingSpotId?: string
    belongings?: string
    receptionLocation?: string
    hostUserid?: number
    hostName?: string
    hostDept?: string
    requireNda?: boolean
    notes?: string
    saveAsFrequent?: boolean
  }) {
    return request<{ visit: VisitRecord }>('/visits', {
      method: 'POST',
      body: payload,
    })
  },

  updateVisit(
    id: string,
    payload: {
      visitorName?: string
      visitorPhone?: string
      visitorCompany?: string
      visitorIdNo?: string
      purpose?: string
      expectedAt?: string
      expectedEndAt?: string
      companionCount?: number
      companions?: Array<CompanionDraft>
      plateNumber?: string
      parkingSpotId?: string
      belongings?: string
      receptionLocation?: string
      hostUserid?: number
      hostName?: string
      hostDept?: string
      requireNda?: boolean
      notes?: string
    },
  ) {
    return request<{ visit: VisitRecord }>(`/visits/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    })
  },

  deleteVisit(id: string) {
    return request<{ deleted: boolean }>(`/visits/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },

  approveVisit(id: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(id)}/approve`,
      { method: 'POST', body: {} },
    )
  },

  rejectVisit(id: string, reason?: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(id)}/reject`,
      { method: 'POST', body: { reason: reason ?? '' } },
    )
  },

  cancelVisit(id: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(id)}/cancel`,
      { method: 'POST', body: {} },
    )
  },

  signVisitNda(id: string, signatureData: string, signerName?: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(id)}/sign-nda`,
      { method: 'POST', body: { signatureData, signerName: signerName ?? '' } },
    )
  },

  checkinVisit(
    id: string,
    payload?: {
      signatureData?: string
      signerName?: string
      notes?: string
      skipNdaCheck?: boolean
      plateNumber?: string
      parkingSpotId?: string
      checkInAllCompanions?: boolean
      companionIds?: Array<string>
    },
  ) {
    return request<{ visit: VisitRecord; notified: boolean }>(
      `/visits/${encodeURIComponent(id)}/checkin`,
      { method: 'POST', body: payload ?? {} },
    )
  },

  checkoutVisit(id: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(id)}/checkout`,
      { method: 'POST', body: {} },
    )
  },

  checkinCompanion(visitId: string, companionId: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(visitId)}/companions/${encodeURIComponent(companionId)}/checkin`,
      { method: 'POST', body: {} },
    )
  },

  checkoutCompanion(visitId: string, companionId: string) {
    return request<{ visit: VisitRecord }>(
      `/visits/${encodeURIComponent(visitId)}/companions/${encodeURIComponent(companionId)}/checkout`,
      { method: 'POST', body: {} },
    )
  },

  resendArrivalNotify(id: string) {
    return request<{ visit: VisitRecord; notified: boolean }>(
      `/visits/${encodeURIComponent(id)}/notify`,
      { method: 'POST', body: {} },
    )
  },

  lookupCheckin(q: string) {
    return request<{ matches: Array<CheckinMatchItem> }>(
      `/checkin/lookup?q=${encodeURIComponent(q)}`,
    )
  },

  // Temporary parking spots
  listParking() {
    return request<{ spots: Array<ParkingSpot>; summary: ParkingSummary }>(
      '/parking',
    )
  },

  createParkingSpot(payload: { zone: string; code: string; label?: string }) {
    return request<{ spot: ParkingSpot }>('/parking', {
      method: 'POST',
      body: payload,
    })
  },

  updateParkingSpot(
    id: string,
    payload: { status?: 'available' | 'disabled'; label?: string; action?: 'release' },
  ) {
    return request<{ spot: ParkingSpot }>(
      `/parking/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload },
    )
  },

  deleteParkingSpot(id: string) {
    return request<{ deleted: boolean }>(
      `/parking/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },

  // Overstay management
  listOverstays() {
    return request<{ visits: Array<VisitRecord>; count: number }>('/overstays')
  },

  checkOverstays() {
    return request<{
      overstayCount: number
      alertedCount: number
      skippedCount: number
      visits: Array<VisitRecord>
    }>('/overstays/check', { method: 'POST', body: {} })
  },

  // Analytics
  getAnalytics(days = 14) {
    return request<{ analytics: AnalyticsReport }>(`/analytics?days=${days}`)
  },

  listFrequent() {
    return request<{ frequentVisitors: Array<FrequentVisitor> }>('/frequent')
  },

  createFrequent(payload: {
    fromVisitId?: string
    visitorName?: string
    visitorPhone?: string
    visitorCompany?: string
    visitorIdNo?: string
    plateNumber?: string
    defaultPurpose?: string
    notes?: string
  }) {
    return request<{ frequentVisitor: FrequentVisitor }>('/frequent', {
      method: 'POST',
      body: payload,
    })
  },

  deleteFrequent(id: string) {
    return request<{ deleted: boolean }>(
      `/frequent/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },

  listBlacklist() {
    return request<{ rules: Array<BlacklistRule>; logs: Array<BlacklistLog> }>(
      '/blacklist',
    )
  },

  createBlacklistRule(payload: {
    matchType: BlacklistMatchType
    matchValue: string
    reason: string
  }) {
    return request<{ rule: BlacklistRule }>('/blacklist', {
      method: 'POST',
      body: payload,
    })
  },

  updateBlacklistRule(id: string, payload: { active?: boolean; reason?: string }) {
    return request<{ rule: BlacklistRule }>(
      `/blacklist/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload },
    )
  },

  deleteBlacklistRule(id: string) {
    return request<{ deleted: boolean }>(
      `/blacklist/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
  },

  getSettings() {
    return request<{ settings: VisitorSettings }>('/settings')
  },

  saveSettings(payload: Partial<VisitorSettings>) {
    return request<{ settings: VisitorSettings }>('/settings', {
      method: 'PUT',
      body: payload,
    })
  },

  // Public unauthenticated APIs
  getPublicConfig() {
    return request<{
      publicRegisterEnabled: boolean
      publicRequireApproval: boolean
      kioskEnabled: boolean
      kioskAutoApprove: boolean
      defaultRequireNda: boolean
      defaultLocation: string
      ndaTitle: string
      ndaContent: string
      ndaVersion: string
      hosts: Array<PublicHostItem>
    }>('/public/config', { auth: false })
  },

  submitPublicRegister(payload: {
    visitorName: string
    visitorPhone: string
    visitorCompany?: string
    visitorIdNo?: string
    purpose?: string
    expectedAt: string
    expectedEndAt?: string
    companionCount?: number
    companions?: Array<CompanionDraft>
    plateNumber?: string
    belongings?: string
    hostUserid?: number
    hostName?: string
    hostDept?: string
    notes?: string
  }) {
    return request<{ visit: PublicVisitPass }>('/public/register', {
      method: 'POST',
      body: payload,
      auth: false,
    })
  },

  submitKioskRegister(payload: {
    visitorName: string
    visitorPhone: string
    visitorCompany?: string
    visitorIdNo?: string
    purpose?: string
    companionCount?: number
    companions?: Array<CompanionDraft>
    plateNumber?: string
    belongings?: string
    hostUserid?: number
    hostName?: string
    hostDept?: string
    signatureData?: string
    signerName?: string
    notes?: string
  }) {
    return request<{ visit: PublicVisitPass }>('/public/kiosk/register', {
      method: 'POST',
      body: payload,
      auth: false,
    })
  },

  getPublicPass(token: string) {
    return request<{ visit: PublicVisitPass }>(
      `/public/pass/${encodeURIComponent(token)}`,
      { auth: false },
    )
  },

  signPublicPassNda(token: string, signatureData: string, signerName?: string) {
    return request<{ visit: PublicVisitPass }>(
      `/public/pass/${encodeURIComponent(token)}/sign-nda`,
      {
        method: 'POST',
        body: { signatureData, signerName: signerName ?? '' },
        auth: false,
      },
    )
  },
}
