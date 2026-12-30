import { getAuthToken } from './dootask'
import type {
  AuditEventItem,
  CampaignItem,
  DashboardData,
  MeResponse,
  PrincipalItem,
  ReviewItem,
  ReviewMetrics,
  ReviewSystem,
  RevocationTask,
  SnapshotDetail,
  SnapshotSummary,
  TemplateItem,
  WorkspaceSettings,
} from './types'

const BASE = '/apps/access-review'

export class ApiError extends Error {
  status: number
  code: string
  blockingItems?: Array<{ type?: string; id?: string; summary?: string }>
  constructor(
    status: number,
    code: string,
    message: string,
    blockingItems?: Array<{ type?: string; id?: string; summary?: string }>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.blockingItems = blockingItems
  }
}

async function req<T>(
  path: string,
  opts?: {
    method?: string
    body?: unknown
    idempotencyKey?: string
  },
): Promise<T> {
  const token = await getAuthToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts?.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey

  const res = await fetch(`${BASE}${path}`, {
    method: opts?.method || 'GET',
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let data: Record<string, unknown> = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { message: text || `HTTP ${res.status}` }
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code || `HTTP_${res.status}`),
      String(data.message || data.error || `Request failed (${res.status})`),
      Array.isArray(data.blockingItems)
        ? (data.blockingItems as Array<{
            type?: string
            id?: string
            summary?: string
          }>)
        : undefined,
    )
  }
  return data as T
}

function makeIdem(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export const api = {
  getMe: () => req<MeResponse>('/api/me'),
  getDashboard: () => req<DashboardData>('/api/dashboard'),
  getMetrics: (campaignId?: string) =>
    req<ReviewMetrics>(
      campaignId
        ? `/api/review-metrics?campaign_id=${encodeURIComponent(campaignId)}`
        : '/api/review-metrics',
    ),

  // Systems
  listSystems: () => req<{ items: ReviewSystem[] }>('/api/systems'),
  createSystem: (body: {
    code: string
    name: string
    description?: string
    ownerId?: number
    ownerName?: string
    sourcePolicy?: string
  }) =>
    req<ReviewSystem>('/api/systems', {
      method: 'POST',
      body,
      idempotencyKey: makeIdem('sys'),
    }),

  // Snapshots & Principals
  listSnapshots: (systemId?: string) =>
    req<{ items: SnapshotSummary[] }>(
      systemId
        ? `/api/snapshots?system_id=${encodeURIComponent(systemId)}`
        : '/api/snapshots',
    ),
  getSnapshot: (id: string) => req<SnapshotDetail>(`/api/snapshots/${id}`),
  previewSnapshot: (body: Record<string, unknown>) =>
    req<Record<string, unknown>>('/api/snapshots/preview', {
      method: 'POST',
      body,
    }),
  commitSnapshot: (body: Record<string, unknown>) =>
    req<SnapshotSummary>('/api/snapshots', {
      method: 'POST',
      body,
      idempotencyKey: makeIdem('snap'),
    }),
  listPrincipals: (opts?: { systemId?: string; anomalyOnly?: boolean }) => {
    const qs = new URLSearchParams()
    if (opts?.systemId) qs.set('system_id', opts.systemId)
    if (opts?.anomalyOnly) qs.set('anomaly_only', 'true')
    const s = qs.toString()
    return req<{ items: PrincipalItem[] }>(
      `/api/principals${s ? `?${s}` : ''}`,
    )
  },
  assignPrincipalOwner: (
    principalId: string,
    ownerId: number,
    ownerName: string,
  ) =>
    req<Record<string, unknown>>(
      `/api/principals/${principalId}/assign-owner`,
      {
        method: 'POST',
        body: { ownerId, ownerName },
      },
    ),

  // Campaigns
  listCampaigns: (status?: string) =>
    req<{ items: CampaignItem[] }>(
      status && status !== 'all'
        ? `/api/campaigns?status=${encodeURIComponent(status)}`
        : '/api/campaigns',
    ),
  getCampaign: (id: string) => req<CampaignItem>(`/api/campaigns/${id}`),
  createCampaignDraft: (body: Record<string, unknown>) =>
    req<CampaignItem>('/api/campaigns', {
      method: 'POST',
      body,
      idempotencyKey: makeIdem('cmp'),
    }),
  previewCampaign: (id: string, substitutes?: Record<string, number>) =>
    req<Record<string, unknown>>(`/api/campaigns/${id}/preview`, {
      method: 'POST',
      body: { substitutes: substitutes ?? {} },
    }),
  startCampaign: (
    id: string,
    body?: {
      substitutes?: Record<string, number>
      substituteNames?: Record<string, string>
      expectedVersion?: number
    },
  ) =>
    req<CampaignItem>(`/api/campaigns/${id}/start`, {
      method: 'POST',
      body: body ?? {},
      idempotencyKey: makeIdem('start'),
    }),
  createExecutionList: (id: string, note?: string) =>
    req<Record<string, unknown>>(`/api/campaigns/${id}/execution-lists`, {
      method: 'POST',
      body: { note: note || '' },
    }),
  previewDrift: (id: string, newSnapshotId: string) =>
    req<Record<string, unknown>>(`/api/campaigns/${id}/drift-preview`, {
      method: 'POST',
      body: { newSnapshotId },
    }),
  createSupplemental: (id: string, newSnapshotId: string) =>
    req<Record<string, unknown>>(`/api/campaigns/${id}/supplement`, {
      method: 'POST',
      body: { newSnapshotId },
    }),
  closeCampaign: (id: string) =>
    req<CampaignItem>(`/api/campaigns/${id}/close`, { method: 'POST' }),
  abortCampaign: (id: string, reason: string) =>
    req<CampaignItem>(`/api/campaigns/${id}/abort`, {
      method: 'POST',
      body: { reason },
    }),
  deleteDraft: (kind: 'campaign_draft' | 'system_draft', id: string) =>
    req<Record<string, unknown>>(`/api/drafts/${kind}/${id}`, {
      method: 'DELETE',
    }),

  // Review Items
  listReviewItems: (opts?: {
    campaignId?: string
    status?: string
    mine?: boolean
    conflictOnly?: boolean
  }) => {
    const qs = new URLSearchParams()
    if (opts?.campaignId && opts.campaignId !== 'all')
      qs.set('campaign_id', opts.campaignId)
    if (opts?.status && opts.status !== 'all') qs.set('status', opts.status)
    if (opts?.mine) qs.set('mine', 'true')
    if (opts?.conflictOnly) qs.set('conflict_only', 'true')
    const s = qs.toString()
    return req<{ items: ReviewItem[] }>(
      `/api/review-items${s ? `?${s}` : ''}`,
    )
  },
  previewDecision: (id: string, body: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/api/review-items/${id}/decision-preview`, {
      method: 'POST',
      body,
    }),
  decideReview: (id: string, body: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/api/review-items/${id}/decide`, {
      method: 'POST',
      body,
      idempotencyKey: makeIdem('dec'),
    }),
  batchDecide: (body: {
    itemIds: string[]
    decision: string
    reason: string
    validUntil?: string
  }) =>
    req<Record<string, unknown>>('/api/review-items/batch-decide', {
      method: 'POST',
      body,
    }),
  delegateReview: (
    id: string,
    body: { toUserId: number; toUserName: string; reason: string },
  ) =>
    req<Record<string, unknown>>(`/api/review-items/${id}/delegate`, {
      method: 'POST',
      body,
    }),
  resolveConflict: (
    id: string,
    body: {
      finalDecision: string
      reason: string
      targetPermission?: string
      validUntil?: string
    },
  ) =>
    req<Record<string, unknown>>(`/api/review-items/${id}/resolve-conflict`, {
      method: 'POST',
      body,
    }),
  reopenReview: (id: string, reason: string) =>
    req<Record<string, unknown>>(`/api/review-items/${id}/reopen`, {
      method: 'POST',
      body: { reason },
    }),

  // Revocations
  listRevocations: (opts?: { campaignId?: string; status?: string }) => {
    const qs = new URLSearchParams()
    if (opts?.campaignId && opts.campaignId !== 'all')
      qs.set('campaign_id', opts.campaignId)
    if (opts?.status && opts.status !== 'all') qs.set('status', opts.status)
    const s = qs.toString()
    return req<{ items: RevocationTask[] }>(
      `/api/revocations${s ? `?${s}` : ''}`,
    )
  },
  dispatchRevocation: (
    id: string,
    body: { externalTicket?: string; executorId?: number; executorName?: string },
  ) =>
    req<Record<string, unknown>>(`/api/revocations/${id}/dispatch`, {
      method: 'POST',
      body,
    }),
  reportRevocation: (
    id: string,
    body: {
      result: 'reported_done' | 'partial' | 'failed'
      removedPaths: string[]
      externalTicket?: string
      notes?: string
    },
  ) =>
    req<Record<string, unknown>>(`/api/revocations/${id}/report`, {
      method: 'POST',
      body,
    }),
  verifyRevocation: (
    id: string,
    body: {
      snapshotId?: string
      result?: 'verified' | 'failed' | 'unknown'
      reason?: string
    },
  ) =>
    req<Record<string, unknown>>(`/api/revocations/${id}/verify`, {
      method: 'POST',
      body,
    }),

  // Reports, Exports, Audit, Settings, Templates
  createExport: (kind: 'reviews' | 'revocations', campaignId?: string) =>
    req<{
      id: string
      downloadUrl: string
      filename: string
      rowCount: number
      masked: boolean
    }>('/api/exports', {
      method: 'POST',
      body: { kind, campaignId: campaignId || '' },
    }),
  listAuditEvents: (limit = 50) =>
    req<{ items: AuditEventItem[] }>(`/api/audit-events?limit=${limit}`),
  getSettings: () => req<WorkspaceSettings>('/api/settings'),
  updateSettings: (body: Record<string, unknown>) =>
    req<WorkspaceSettings>('/api/settings', { method: 'PUT', body }),
  listTemplates: () => req<{ items: TemplateItem[] }>('/api/templates'),
  sweepExpiredExceptions: (asOf?: string) =>
    req<{ asOf: string; createdSupplementalCount: number }>(
      '/api/maintenance/sweep-exceptions',
      { method: 'POST', body: { asOf: asOf || '' } },
    ),
}
