export interface UserInfo {
  id: number
  nickname: string
  email: string
  avatar: string
  is_admin: boolean
  roles: string[]
}

export interface DashboardSummary {
  publication_name: string
  total_subscribers: number
  active_subscribers: number
  pending_subscribers: number
  quarantined_subscribers: number
  suppressed_count: number
  total_campaigns: number
  scheduled_campaigns: number
  uncertain_deliveries: number
  simulated_inbox_count: number
  has_external_smtp: boolean
  default_timezone: string
  as_of: string
}

export interface Subscriber {
  id: string
  email_masked: string
  email_original?: string
  email_key?: string
  display_name: string
  locale: string
  status: 'pending' | 'active' | 'unsubscribed' | 'suppressed' | 'quarantined'
  consent_generation: number
  policy_version: string
  source: string
  proof_ref: string
  quarantine_reason?: string
  lists: string[]
  tags: string[]
  suppressed_reasons: string[]
  allowed_actions: string[]
  version: number
  created_at: string
  updated_at: string
}

export interface ConsentEvent {
  id: string
  subscriber_id: string
  generation: number
  kind: string
  policy_version: string
  source: string
  proof_ref: string
  actor_id: number
  occurred_at: string
}

export interface MailingList {
  id: string
  code: string
  title: string
  description: string
  status: string
  member_count: number
}

export interface Tag {
  id: string
  code: string
  name: string
  color: string
}

export interface SegmentRule {
  list_codes?: string[]
  tag_codes?: string[]
  locales?: string[]
  sources?: string[]
}

export interface Segment {
  id: string
  code: string
  name: string
  rule: SegmentRule
  version_no: number
  status: string
  created_at: string
}

export interface SegmentPreview {
  total_matched: number
  eligible_count: number
  excluded_counts: Record<string, number>
  sample_subscribers: Subscriber[]
  as_of: string
}

export interface SuppressionEntry {
  id: string
  email_masked: string
  email_key?: string
  email_digest: string
  reason: 'unsubscribed' | 'hard_bounce' | 'complaint' | 'manual'
  source_event: string
  note: string
  active: boolean
  reviewed_by: number
  created_at: string
}

export interface SenderIdentity {
  id: string
  name: string
  address: string
  reply_to: string
  unsubscribe_url: string
  verification_status: string
  spf_hint: string
  dkim_hint: string
  dmarc_hint: string
}

export interface SMTPChannel {
  id: string
  name: string
  mode: 'local_mock' | 'smtp'
  host: string
  port: number
  tls_mode: 'starttls' | 'implicit_tls' | 'none'
  username: string
  has_credentials: boolean
  credential_masked: string
  rate_limit_per_min: number
  status: string
  last_tested_at?: string
  last_test_result?: string
}

export interface CampaignVersion {
  id: string
  campaign_id: string
  version_no: number
  subject: string
  preview_text: string
  html: string
  text: string
  variable_schema: Record<string, string>
  status: string
  author_id: number
  created_at: string
}

export interface Campaign {
  id: string
  code: string
  title: string
  sender_identity_id: string
  sender_address?: string
  smtp_channel_id: string
  smtp_channel_mode?: string
  segment_id: string
  segment_name?: string
  segment_version: number
  current_version_no: number
  frozen_version_no: number
  schedule_at: string
  timezone: string
  rate_limit_per_min: number
  tracking_enabled: boolean
  tracking_disclosure: string
  status:
    | 'draft'
    | 'in_review'
    | 'approved'
    | 'scheduled'
    | 'sending'
    | 'paused'
    | 'completed'
    | 'cancelled'
  author_id: number
  author_name: string
  reviewer_id: number
  reviewer_name: string
  approved_by: number
  approved_at?: string
  frozen_eligible_count: number
  frozen_excluded_count: number
  current_version?: CampaignVersion
  versions?: CampaignVersion[]
  allowed_actions: string[]
  version: number
  created_at: string
  updated_at: string
}

export interface ReadinessItem {
  key: string
  label: string
  ok: boolean
  message: string
}

export interface CampaignPreview {
  campaign_id: string
  version_no: number
  rendered_subject: string
  rendered_html: string
  rendered_text: string
  sanitize_warnings: string[]
  unknown_variables: string[]
  fallbacks_used: string[]
  readiness_checks: ReadinessItem[]
  segment_estimate?: SegmentPreview
}

export interface SendAttempt {
  id: string
  phase: string
  smtp_code: number
  result: string
  detail: string
  started_at: string
  finished_at: string
}

export interface DeliveryEvent {
  id: string
  source_event_key: string
  kind: string
  detail: Record<string, unknown>
  is_machine_prefetch: boolean
  occurred_at: string
}

export interface Delivery {
  id: string
  campaign_id: string
  subscriber_id: string
  email_masked: string
  email_original?: string
  display_name: string
  content_version: number
  consent_generation: number
  status:
    | 'queued'
    | 'leased'
    | 'submitted_to_relay'
    | 'delivered'
    | 'failed'
    | 'uncertain'
    | 'suppressed'
    | 'cancelled'
  attempt_count: number
  message_id: string
  last_smtp_code: number
  last_error?: string
  uncertain_reason?: string
  retry_approved_by?: number
  retry_reason?: string
  queued_at: string
  updated_at: string
  attempts?: SendAttempt[]
  events?: DeliveryEvent[]
}

export interface CampaignMetrics {
  campaign_id: string
  campaign_code: string
  campaign_status: string
  frozen_eligible_baseline: number
  frozen_excluded_count: number
  queued_count: number
  leased_count: number
  submitted_to_relay_count: number
  delivered_count: number
  failed_count: number
  uncertain_count: number
  suppressed_count: number
  cancelled_count: number
  hard_bounce_count: number
  soft_bounce_count: number
  complaint_count: number
  unsubscribed_count: number
  eml_export_count: number
  tracking_enabled: boolean
  tracking_disclosure: string
  raw_open_events: number
  machine_prefetch_opens: number
  raw_click_events: number
  machine_prefetch_clicks: number
  honest_notes: string[]
  as_of: string
}

export interface SimulatedInboxItem {
  id: string
  campaign_id: string
  delivery_id: string
  recipient_email: string
  subject: string
  html_body: string
  text_body: string
  eml_content?: string
  message_id: string
  list_unsubscribe_url: string
  headers: Record<string, string>
  kind: 'delivery' | 'test' | 'eml_preview' | 'confirmation'
  created_at: string
}

export interface ImportPreviewRow {
  row_number: number
  email: string
  email_key: string
  display_name: string
  locale: string
  lists: string[]
  source: string
  proof_ref: string
  action: string
  issues: string[]
}

export interface ImportRun {
  id: string
  kind: string
  status: string
  source_name: string
  policy_version: string
  total_rows: number
  valid_rows: number
  quarantine_rows: number
  skipped_rows: number
  error_rows: number
  rows: ImportPreviewRow[]
  created_at: string
}

export interface AuditEvent {
  id: string
  actor_id: number
  actor_name: string
  action: string
  target_kind: string
  target_id: string
  reason?: string
  source: string
  request_id: string
  occurred_at: string
}

export interface TemplateVersion {
  id: string
  template_id: string
  version_no: number
  subject: string
  html: string
  text: string
  created_at: string
}

export interface Template {
  id: string
  code: string
  name: string
  description: string
  versions?: TemplateVersion[]
  created_at: string
}
