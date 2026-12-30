export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface Department {
  id: number
  name: string
  parent_id?: number
  level?: number
  member_count?: number
}

export interface UserProfile {
  id: number
  nickname: string
  email?: string
  avatar?: string
  profession?: string
  department_ids: number[]
  department_name?: string
  is_system_admin: boolean
  is_admin: boolean
}

export interface Site {
  id: string
  code: string
  name: string
  department_id: number
  department_name: string
  timezone: string
  open_time: string
  close_time: string
  lunch_start: string
  lunch_end: string
  holidays: string[]
  allow_remote_take: boolean
  max_waiting_total: number
  priority_ratio_normal: number
  priority_ratio_vip: number
  max_priority_per_day: number
  long_wait_boost_min: number
  missed_grace_min: number
  take_rate_limit_per_min: number
  take_daily_limit: number
  dynamic_passcode_enabled: boolean
  dynamic_passcode?: string
  support_group_id: number
  support_group_name: string
  manager_ids: number[]
  lobby_manager_ids: number[]
  is_template: boolean
  status: 'active' | 'paused' | 'archived'
  version: number
  created_at: string
  updated_at: string
  service_date?: string
  waiting_count?: number
  open_windows?: number
  total_windows?: number
  my_role?: 'admin' | 'site_manager' | 'lobby_manager' | 'clerk' | 'viewer' | 'none'
}

export interface QueueItem {
  id: string
  site_id: string
  code: string
  name: string
  prefix: string
  description: string
  stop_issue_time: string
  max_waiting: number
  priority_enabled: boolean
  priority_ratio_normal: number
  priority_ratio_vip: number
  max_priority_daily: number
  avg_service_sec_default: number
  is_active: boolean
  sort_order: number
  version: number
  waiting_count?: number
  priority_waiting_count?: number
  serving_count?: number
  called_count?: number
  open_windows?: number
  paused_windows?: number
  estimate_status?: 'ok' | 'paused' | 'unknown'
  estimated_min_minutes: number | null
  estimated_max_minutes: number | null
  median_service_sec: number | null
  sample_count?: number
}

export type TicketStatus =
  | 'waiting'
  | 'called'
  | 'serving'
  | 'completed'
  | 'missed'
  | 'cancelled'
  | 'transferred'
  | 'expired'

export type TicketPriority = 'normal' | 'priority' | 'vip'

export interface Ticket {
  id: string
  site_id: string
  service_day_id: string
  service_date: string
  queue_id: string
  queue_name?: string
  queue_prefix?: string
  ticket_no: string
  seq_num: number
  source: 'qr' | 'kiosk' | 'desk' | 'transfer'
  priority: TicketPriority
  priority_reason?: string
  status: TicketStatus
  device_key?: string
  customer_tag?: string
  notes?: string
  called_window_id?: string
  called_window_name?: string
  called_by?: number
  call_count: number
  parent_ticket_id?: string
  parent_ticket_no?: string
  public_token?: string
  created_at: string
  called_at?: string
  serving_at?: string
  completed_at?: string
  missed_at?: string
  cancelled_at?: string
  updated_at: string
  version: number
  ahead_count?: number
  wait_seconds?: number
  service_seconds?: number
}

export interface WindowItem {
  id: string
  site_id: string
  code: string
  name: string
  zone: string
  skill_queue_ids: string[]
  clerk_user_id: number
  clerk_name: string
  clerk_avatar?: string
  status: 'open' | 'paused' | 'closed'
  pause_reason?: string
  current_ticket_id?: string
  current_ticket_no?: string
  current_ticket?: Ticket | null
  version: number
}

export interface CallEvent {
  seq: number
  site_id: string
  service_day_id: string
  ticket_id: string
  ticket_no: string
  queue_id: string
  queue_name: string
  window_id: string
  window_name: string
  zone: string
  event_type: string
  actor_id?: number
  actor_name?: string
  reason?: string
  created_at: string
}

export interface ScreenGrant {
  id: string
  site_id: string
  grant_type: 'screen' | 'kiosk'
  name: string
  zone: string
  token_preview: string
  raw_token?: string
  has_passcode: boolean
  allowed_origins: string
  expires_at?: string
  revoked_at?: string
  is_active: boolean
  created_by: number
  created_by_name?: string
  created_at: string
  last_used_at?: string
}

export interface QueueSummaryBreakdown {
  queue_id: string
  queue_name: string
  prefix: string
  total_issued: number
  completed_count: number
  waiting_count: number
  missed_count: number
  cancelled_count: number
  median_wait_sec: number | null
  p90_wait_sec: number | null
  median_service_sec: number | null
  no_show_rate: number | null
}

export interface HourlyBucket {
  hour: string
  issued: number
  completed: number
  missed: number
}

export interface DaySummary {
  site_id: string
  site_name: string
  service_date: string
  timezone: string
  day_status: string
  handover_note?: string
  handover_by?: string
  total_issued: number
  completed_count: number
  waiting_count: number
  called_count: number
  serving_count: number
  missed_count: number
  cancelled_count: number
  transferred_count: number
  expired_count: number
  unresolved_count: number
  median_wait_sec: number | null
  p90_wait_sec: number | null
  median_service_sec: number | null
  no_show_rate: number | null
  sample_scope: string
  by_queue: QueueSummaryBreakdown[]
  by_hour: HourlyBucket[]
}

export interface WindowStat {
  window_id: string
  code: string
  name: string
  zone: string
  status: 'open' | 'paused' | 'closed'
  pause_reason?: string
  clerk_user_id: number
  clerk_name: string
  clerk_avatar?: string
  current_ticket_no: string
  completed_today: number
  missed_today: number
  avg_service_sec: number | null
}

export interface AuditEvent {
  id: string
  site_id: string
  entity_type: string
  entity_id: string
  action: string
  actor_id: number
  actor_name: string
  before_json?: string
  after_json?: string
  reason?: string
  source: string
  created_at: string
}

export interface SavedView {
  id: string
  user_id: number
  site_id: string
  tab: string
  name: string
  filter_json: string
  created_at: string
}

export interface PublicCallCard {
  event_seq: number
  ticket_no: string
  queue_name: string
  window_name: string
  zone: string
  status: string
  event_type: string
  called_at: string
}

export interface PublicQueueStatus {
  queue_id: string
  name: string
  prefix: string
  waiting_count: number
  open_windows: number
  estimate_status: 'ok' | 'paused' | 'unknown'
  estimated_min_minutes: number | null
  estimated_max_minutes: number | null
  next_ticket_nos: string[]
}

export interface PublicScreenSnapshot {
  site_name: string
  zone: string
  service_date: string
  timezone: string
  last_event_seq: number
  synced_at: string
  active_calls: PublicCallCard[]
  recent_calls: PublicCallCard[]
  queue_summaries: PublicQueueStatus[]
}

export interface PublicKioskInfo {
  site_name: string
  service_date: string
  timezone: string
  open_time: string
  close_time: string
  lunch_start: string
  lunch_end: string
  allow_remote_take: boolean
  dynamic_passcode_enabled: boolean
  is_open_now: boolean
  closed_reason?: string
  queues: PublicQueueStatus[]
  synced_at: string
}

export interface PublicTicketStatus {
  ticket_no: string
  site_name: string
  queue_name: string
  service_date: string
  priority: TicketPriority
  status: TicketStatus
  called_window_name?: string
  ahead_count: number
  open_windows: number
  estimate_status: 'ok' | 'paused' | 'unknown'
  estimated_min_minutes: number | null
  estimated_max_minutes: number | null
  can_cancel: boolean
  created_at: string
  called_at?: string
  synced_at: string
  last_event_seq: number
}

export interface CSVImportResult {
  dry_run: boolean
  total_rows: number
  insert_count: number
  update_count: number
  skip_count: number
  error_count: number
  rows: Array<{
    row: number
    kind: string
    code: string
    name: string
    action: 'insert' | 'update' | 'duplicate' | 'error'
    error?: string
  }>
}
