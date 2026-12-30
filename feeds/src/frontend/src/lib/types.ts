export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface MeUser {
  id: number
  nickname: string
  email: string
  avatar: string
  profession: string
  department_ids: number[]
  department_name: string
  is_system_admin: boolean
  is_admin: boolean
}

export interface MeResponse {
  user: MeUser
  version: string
  retention_days: number
  default_poll_min: number
}

export interface Department {
  id: number
  name: string
  parent_id: number
  level: number
  member_count: number
}

export interface Channel {
  id: string
  code: string
  name: string
  description: string
  visibility: 'team' | 'department' | 'personal'
  owner_user_id: number
  department_id: number
  department_name: string
  editor_ids: number[]
  target_group_id: number
  target_group_name: string
  quiet_start: string
  quiet_end: string
  timezone: string
  max_pushes_per_day: number
  is_template: boolean
  status: string
  version: number
  source_count: number
  unread_count: number
  pending_triage: number
  created_by: number
  created_at: string
  updated_at: string
}

export interface Source {
  id: string
  channel_id: string
  channel_name: string
  scope: 'public_team' | 'private_personal'
  owner_user_id: number
  title: string
  feed_url: string
  site_url: string
  feed_type: 'rss' | 'atom' | 'json'
  language: string
  tags: string[]
  poll_interval_min: number
  status: 'pending' | 'active' | 'backoff' | 'paused'
  enabled: boolean
  etag: string
  last_modified: string
  consecutive_failures: number
  backoff_until: string
  next_fetch_at: string
  last_fetched_at: string
  last_success_at: string
  last_error: string
  last_http_status: number
  total_entries: number
  unread_count: number
  version: number
  created_by: number
  created_at: string
  updated_at: string
}

export interface RevisionDiff {
  previous_title: string
  new_title: string
  previous_summary: string
  new_summary: string
  changed_at: string
}

export interface ClusterAttribution {
  entry_id: string
  source_id: string
  source_title: string
  title: string
  url: string
  published_at: string
}

export interface TriageInfo {
  status: 'pending' | 'claimed' | 'followed' | 'ignored'
  assignee_id: number
  assignee_name: string
  assignee_avatar: string
  priority: 'normal' | 'high' | 'urgent'
  note: string
  linked_task_id: number
  linked_task_name: string
  approved_for_public: boolean
  approved_title: string
  approved_by: number
  approved_by_name: string
  approved_at: string
  version: number
  updated_by: number
  updated_by_name: string
  updated_at: string
}

export interface Entry {
  id: string
  source_id: string
  source_title: string
  source_scope: 'public_team' | 'private_personal'
  channel_id: string
  channel_name: string
  cluster_id: string
  cluster_size: number
  cluster_sources?: ClusterAttribution[]
  guid: string
  canonical_url: string
  title: string
  author: string
  summary_text: string
  sanitized_html: string
  language: string
  published_at: string
  fetched_at: string
  updated_at: string
  revision_count: number
  revision_diff?: RevisionDiff | null
  is_historical_recovery: boolean
  is_read: boolean
  is_starred: boolean
  personal_note: string
  read_at?: string
  starred_at?: string
  triage: TriageInfo
}

export interface EntryListResponse {
  items: Entry[]
  total: number
  unread: number
  limit: number
  offset: number
}

export interface FilterRule {
  id: string
  channel_id: string
  channel_name: string
  name: string
  enabled: boolean
  priority: 'high' | 'normal'
  action: 'push_now' | 'digest' | 'highlight' | 'ignore'
  keywords: string[]
  phrases: string[]
  exclude_words: string[]
  languages: string[]
  source_ids: string[]
  target_group_id: number
  target_group_name: string
  quiet_start: string
  quiet_end: string
  max_daily_pushes: number
  version: number
  created_by: number
  created_at: string
  updated_at: string
}

export interface RulePreviewMatch {
  entry_id: string
  title: string
  source_title: string
  published_at: string
  matched_terms: string[]
  potential_noise: boolean
}

export interface RulePreviewResult {
  total_scanned: number
  matched_count: number
  hit_rate_percent: number
  false_positive_hint: string
  matches: RulePreviewMatch[]
}

export interface DigestRun {
  id: string
  channel_id: string
  channel_name: string
  title: string
  mode: 'instant' | 'daily' | 'weekly' | 'manual'
  status: 'draft' | 'sent' | 'suppressed' | 'failed'
  summary_markdown: string
  entry_ids: string[]
  cluster_ids: string[]
  target_group_id: number
  target_group_name: string
  pushed_count: number
  suppressed_reason: string
  created_by: number
  created_by_name: string
  sent_at: string
  created_at: string
  updated_at: string
}

export interface ShareGrant {
  id: string
  channel_id: string
  channel_name: string
  name: string
  token_preview: string
  raw_token?: string
  has_passcode: boolean
  allowed_origins: string
  max_uses: number
  use_count: number
  approved_count: number
  expires_at: string
  revoked_at: string
  created_by: number
  created_by_name: string
  created_at: string
  last_used_at: string
}

export interface PublicCuratedItem {
  id: string
  title: string
  source_title: string
  url: string
  published_at: string
  approved_at: string
}

export interface PublicSharePayload {
  grant_name: string
  channel_name: string
  needs_passcode: boolean
  allowed_origins: string
  updated_at: string
  items: PublicCuratedItem[]
}

export interface DashboardSummary {
  unread_count: number
  starred_count: number
  pending_triage: number
  claimed_triage: number
  followed_triage: number
  active_sources: number
  backoff_sources: number
  paused_sources: number
  total_channels: number
  clustered_stories: number
  public_approved: number
  retention_days: number
  channels: Channel[]
}

export interface ChannelAnalytics {
  channel_id: string
  channel_name: string
  total_entries: number
  pending_triage: number
  followed_count: number
  linked_task_count: number
  task_rate_percent: number
  rule_hit_rate_percent: number
  source_fail_rate_percent: number
  active_sources: number
  unhealthy_sources: number
}

export interface AnalyticsResponse {
  sample_scope: string
  excluded_states: string
  total_entries: number
  total_clusters: number
  dedup_saved_pushes: number
  overall_task_rate_percent: number | null
  overall_fail_rate_percent: number | null
  channels: ChannelAnalytics[]
  backlog_leaderboard: ChannelAnalytics[]
}

export interface PreflightResult {
  valid: boolean
  feed_url: string
  site_url: string
  title: string
  feed_type: string
  language: string
  item_count: number
  sample_items: Array<{
    title: string
    url: string
    published_at: string
    summary: string
  }>
  error?: string
}

export interface OPMLPreviewResult {
  total_count: number
  add_count: number
  duplicate_count: number
  error_count: number
  folders: string[]
  items: Array<{
    title: string
    feed_url: string
    site_url: string
    folder: string
    action: 'add' | 'duplicate' | 'error'
    error_reason?: string
  }>
}

export interface FetchOutcome {
  source_id: string
  status: string
  http_status: number
  not_modified: boolean
  added_count: number
  updated_count: number
  clustered_count: number
  pushed_count: number
  suppressed_pushes: number
  historical_muted: number
  error?: string
}
