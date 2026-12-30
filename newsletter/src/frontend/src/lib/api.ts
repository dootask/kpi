import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type {
  AuditEvent,
  Campaign,
  CampaignMetrics,
  CampaignPreview,
  ConsentEvent,
  DashboardSummary,
  Delivery,
  ImportRun,
  MailingList,
  SMTPChannel,
  Segment,
  SegmentPreview,
  SegmentRule,
  SenderIdentity,
  SimulatedInboxItem,
  Subscriber,
  SuppressionEntry,
  Tag,
  Template,
  UserInfo,
} from '@/lib/types'

const BASE = '/apps/newsletter'

function randomKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function req<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    publicRoute?: boolean
    idempotent?: boolean
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (!options.publicRoute) {
    const token = await getAppTokenSafe()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.idempotent) {
    headers['Idempotency-Key'] = randomKey()
  }

  const res = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (res.status === 401 && !options.publicRoute) {
    invalidateAppTokenCache()
  }

  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { message: text }
    }
  }

  if (!res.ok) {
    const errObj = parsed as { message?: string; code?: string } | null
    throw new Error(errObj?.message || `HTTP ${res.status}`)
  }
  return parsed as T
}

export const api = {
  getMe: () => req<{ user: UserInfo; version: string }>('/api/me'),
  getDashboard: () => req<DashboardSummary>('/api/dashboard'),

  listSubscribers: (params: {
    status?: string
    list?: string
    tag?: string
    q?: string
    reveal?: boolean
  }) => {
    const sp = new URLSearchParams()
    if (params.status && params.status !== 'all') sp.set('status', params.status)
    if (params.list && params.list !== 'all') sp.set('list', params.list)
    if (params.tag && params.tag !== 'all') sp.set('tag', params.tag)
    if (params.q) sp.set('q', params.q)
    if (params.reveal) sp.set('reveal', '1')
    const qs = sp.toString()
    return req<{ items: Subscriber[]; as_of: string }>(
      `/api/subscribers${qs ? `?${qs}` : ''}`,
    )
  },
  listConsentEvents: (subId: string) =>
    req<{ items: ConsentEvent[] }>(`/api/subscribers/${subId}/consent-events`),
  privacyDeleteSubscriber: (subId: string, reason: string) =>
    req(`/api/subscribers/${subId}/privacy-delete`, {
      method: 'POST',
      body: { reason },
    }),
  previewSubscriberImport: (body: {
    csv_content: string
    source_name: string
    policy_version: string
    default_list: string
  }) => req<ImportRun>('/api/subscribers/import-preview', { method: 'POST', body }),
  commitSubscriberImport: (importId: string, confirmSourceProof: boolean) =>
    req<ImportRun>('/api/subscribers/import', {
      method: 'POST',
      body: { import_id: importId, confirm_source_proof: confirmSourceProof },
      idempotent: true,
    }),

  listLists: () => req<{ items: MailingList[] }>('/api/lists'),
  listTags: () => req<{ items: Tag[] }>('/api/tags'),
  listSegments: () => req<{ items: Segment[] }>('/api/segments'),
  listTemplates: () => req<{ items: Template[] }>('/api/templates'),
  previewSegment: (body: { segment_id?: string; rule?: SegmentRule }) =>
    req<SegmentPreview>('/api/segments/preview', { method: 'POST', body }),
  saveSegment: (body: { code: string; name: string; rule: SegmentRule }) =>
    req<Segment>('/api/segments', { method: 'POST', body, idempotent: true }),

  listSuppressions: (reason?: string) => {
    const qs = reason && reason !== 'all' ? `?reason=${encodeURIComponent(reason)}` : ''
    return req<{ items: SuppressionEntry[] }>(`/api/suppressions${qs}`)
  },
  addSuppression: (body: { email: string; reason: string; note: string }) =>
    req<SuppressionEntry>('/api/suppressions', { method: 'POST', body }),
  importBounces: (
    items: Array<{
      message_id: string
      bounce_type: string
      dsn_code: string
      diagnostic: string
      source: string
    }>,
  ) =>
    req<{ processed: number; suppressed_added: number; unmatched: string[] }>(
      '/api/bounces/import',
      { method: 'POST', body: { items } },
    ),

  listCampaigns: (status?: string) => {
    const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''
    return req<{ items: Campaign[] }>(`/api/campaigns${qs}`)
  },
  getCampaign: (id: string) => req<Campaign>(`/api/campaigns/${id}`),
  createCampaign: (body: {
    code?: string
    title: string
    sender_identity_id?: string
    smtp_channel_id?: string
    segment_id?: string
    timezone?: string
    rate_limit_per_min?: number
    tracking_enabled?: boolean
    tracking_disclosure?: string
    subject: string
    preview_text?: string
    html: string
    text: string
  }) => req<Campaign>('/api/campaigns', { method: 'POST', body, idempotent: true }),
  updateCampaign: (
    id: string,
    body: {
      expected_version?: number
      create_new_version?: boolean
      title?: string
      segment_id?: string
      subject?: string
      preview_text?: string
      html?: string
      text?: string
      tracking_enabled?: boolean
      tracking_disclosure?: string
    },
  ) => req<Campaign>(`/api/campaigns/${id}`, { method: 'PATCH', body }),
  previewCampaign: (id: string, sampleName: string) =>
    req<CampaignPreview>(`/api/campaigns/${id}/preview`, {
      method: 'POST',
      body: { sample_name: sampleName },
    }),
  exportCampaignEML: (id: string, sampleName: string) =>
    req<{ filename: string; eml: string; counted_as_relay_submission: boolean }>(
      `/api/campaigns/${id}/eml?format=json&sample_name=${encodeURIComponent(sampleName)}`,
    ),
  sendCampaignTest: (id: string, recipientEmail: string, sampleName: string) =>
    req<SimulatedInboxItem>(`/api/campaigns/${id}/test`, {
      method: 'POST',
      body: { recipient_email: recipientEmail, sample_name: sampleName },
    }),
  submitCampaign: (id: string, expectedVersion: number) =>
    req<Campaign>(`/api/campaigns/${id}/submit`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
    }),
  reviewCampaign: (
    id: string,
    decision: 'approve' | 'return',
    note: string,
    expectedVersion: number,
  ) =>
    req<Campaign>(`/api/campaigns/${id}/review`, {
      method: 'POST',
      body: { decision, note, expected_version: expectedVersion },
    }),
  scheduleCampaign: (
    id: string,
    body: {
      schedule_at: string
      timezone: string
      rate_limit_per_min: number
      expected_version: number
      confirm_irreversible: boolean
    },
  ) => req<Campaign>(`/api/campaigns/${id}/schedule`, { method: 'POST', body }),
  dispatchCampaign: (id: string, maxBatch = 100) =>
    req<{
      campaign_id: string
      processed_count: number
      submitted_to_relay_count: number
      suppressed_count: number
      uncertain_count: number
      failed_count: number
      remaining_queued: number
      campaign_status: string
    }>(`/api/campaigns/${id}/dispatch`, {
      method: 'POST',
      body: { max_batch: maxBatch },
    }),
  pauseCampaign: (id: string) =>
    req<Campaign>(`/api/campaigns/${id}/pause`, { method: 'POST', body: {} }),
  resumeCampaign: (id: string) =>
    req<Campaign>(`/api/campaigns/${id}/resume`, { method: 'POST', body: {} }),
  cancelCampaign: (id: string, reason: string) =>
    req<Campaign>(`/api/campaigns/${id}/cancel`, {
      method: 'POST',
      body: { reason },
    }),
  listDeliveries: (campaignId: string, status?: string) => {
    const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''
    return req<{ items: Delivery[] }>(`/api/campaigns/${campaignId}/deliveries${qs}`)
  },
  getCampaignMetrics: (campaignId: string) =>
    req<CampaignMetrics>(`/api/campaigns/${campaignId}/metrics`),
  retryUncertain: (
    deliveryId: string,
    acknowledgeDuplicateRisk: boolean,
    reason: string,
  ) =>
    req<Delivery>(`/api/deliveries/${deliveryId}/retry-uncertain`, {
      method: 'POST',
      body: { acknowledge_duplicate_risk: acknowledgeDuplicateRisk, reason },
    }),

  listSenderIdentities: () => req<{ items: SenderIdentity[] }>('/api/sender-identities'),
  listSMTPChannels: () => req<{ items: SMTPChannel[] }>('/api/smtp-channels'),
  configureSMTP: (body: {
    id?: string
    name: string
    mode: 'local_mock' | 'smtp'
    host: string
    port: number
    tls_mode: 'starttls' | 'implicit_tls' | 'none'
    username: string
    password?: string
    callback_secret?: string
    rate_limit_per_min: number
  }) => req<SMTPChannel>('/api/smtp-channels', { method: 'POST', body }),
  testSMTP: (id: string, testRecipient: string) =>
    req<{ ok: boolean; smtp_code: number; message: string }>(
      `/api/smtp-channels/${id}/test`,
      { method: 'POST', body: { test_recipient: testRecipient } },
    ),
  listSimulatedInbox: () => req<{ items: SimulatedInboxItem[] }>('/api/simulated-inbox'),
  listAuditEvents: (limit = 40) =>
    req<{ items: AuditEvent[] }>(`/api/audit-events?limit=${limit}`),
  exportCSV: (kind: 'consent_proofs_csv' | 'campaign_metrics_csv', campaignId?: string) =>
    req<{ filename: string; csv: string }>('/api/exports', {
      method: 'POST',
      body: { kind, campaign_id: campaignId },
    }),

  // Public routes
  publicInfo: () =>
    req<{
      publication_name: string
      privacy_policy_version: string
      privacy_policy_summary: string
    }>('/public/info', { publicRoute: true }),
  publicSubscribe: (body: {
    email: string
    display_name: string
    locale: string
    policy_version: string
    consent_agreed: boolean
  }) =>
    req<{
      status: string
      message: string
      policy_version: string
      consent_generation: number
      confirm_token?: string
    }>('/public/subscribe', { method: 'POST', body, publicRoute: true }),
  publicConfirmPreview: (token: string) =>
    req<{
      valid: boolean
      already_confirmed: boolean
      expired: boolean
      stale_generation: boolean
      publication_name: string
      email_masked?: string
      policy_version?: string
      consent_generation?: number
      message: string
    }>(`/public/confirm?format=json&token=${encodeURIComponent(token)}`, {
      publicRoute: true,
    }),
  publicConfirmExecute: (token: string) =>
    req<{
      activated: boolean
      already_confirmed: boolean
      status: string
      message: string
    }>('/public/confirm', { method: 'POST', body: { token }, publicRoute: true }),
  publicUnsubscribeInfo: (token: string) =>
    req<{
      valid: boolean
      publication_name: string
      already_unsubscribed: boolean
      message: string
    }>(`/public/unsubscribe?format=json&token=${encodeURIComponent(token)}`, {
      publicRoute: true,
    }),
  publicUnsubscribeExecute: (token: string) =>
    req<{
      unsubscribed: boolean
      already_processed: boolean
      in_flight_race: boolean
      message: string
    }>('/public/unsubscribe', {
      method: 'POST',
      body: { token },
      publicRoute: true,
    }),
}
