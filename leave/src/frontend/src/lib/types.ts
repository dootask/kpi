export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DepartmentLite {
  id: number
  name: string
  parent_id: number
  level: number
  member_count: number
}

export interface EmployeeProfile {
  userid: number
  employee_no: string
  name: string
  avatar: string
  department_id: number
  department_name: string
  manager_userid: number
  hire_date: string
  probation_end_date: string
  resign_date: string
  status: string
  shift_code: string
  work_timezone: string
  created_at: string
  updated_at: string
}

export interface MeResponse {
  userid: number
  nickname: string
  email: string
  avatar: string
  roles: string[]
  managed_dept_ids: number[]
  is_admin: boolean
  is_hr: boolean
  is_reviewer: boolean
  is_manager: boolean
  version: string
  timezone: string
  employee: EmployeeProfile | null
  counters: {
    pending_adjustments: number
    reviewable_adjustments: number
    source_exceptions: number
    open_disputes: number
  }
}

export interface BalanceSummary {
  userid: number
  leave_type_code: string
  leave_type_name_zh: string
  leave_type_name_en: string
  color: string
  unit_minutes: number
  original_minutes: number
  used_minutes: number
  held_minutes: number
  expired_minutes: number
  available_minutes: number
  available_hours: number
  available_days: number
  expiring_30d_minutes: number
  next_expiry_date: string
  negative_limit_minutes: number
  active_policy_id: string
  active_policy_name: string
  active_policy_scope: string
}

export interface GrantBucket {
  id: string
  account_id: string
  userid: number
  leave_type_code: string
  period_key: string
  source_type: string
  source_ref: string
  original_minutes: number
  used_minutes: number
  held_minutes: number
  expired_minutes: number
  available_minutes: number
  effective_date: string
  expiry_date: string
  status: string
  policy_version_id: string
  notes: string
  created_by: number
  created_at: string
  updated_at: string
}

export interface HoldRecord {
  id: string
  userid: number
  leave_type_code: string
  source_system: string
  external_id: string
  external_version: string
  start_at: string
  end_at: string
  total_minutes: number
  refunded_minutes: number
  net_minutes: number
  status: string
  reason?: string
  created_by: number
  created_at: string
  updated_at: string
}

export interface LedgerEntry {
  id: string
  account_id: string
  userid: number
  leave_type_code: string
  entry_type: string
  delta_minutes: number
  balance_after_minutes: number
  grant_id: string
  hold_id: string
  source_ref: string
  period_key: string
  reason: string
  operator_userid: number
  reviewer_userid: number
  created_at: string
}

export interface DayExcludedReason {
  code: string
  label_zh: string
  label_en: string
  minutes: number
}

export interface DayBreakdown {
  date: string
  weekday: number
  day_type: string
  day_label: string
  counted_minutes: number
  excluded_minutes: number
  excluded_reasons: DayExcludedReason[]
}

export interface SimulationResult {
  userid: number
  leave_type_code: string
  shift_code: string
  start_at: string
  end_at: string
  total_minutes: number
  rounded_minutes: number
  unit_minutes: number
  hours: number
  days: number
  available_minutes: number
  negative_limit_minutes: number
  sufficient: boolean
  shortfall_minutes: number
  daily_breakdown: DayBreakdown[]
  bucket_plan: Array<{ grant_id: string; expiry_date: string; minutes: number }>
  warnings: string[]
}

export interface AdjustmentRequest {
  id: string
  userid: number
  leave_type_code: string
  delta_minutes: number
  expiry_date: string
  period_key: string
  reason: string
  status: string
  initiator_userid: number
  reviewer_userid: number
  review_note: string
  grant_id: string
  created_at: string
  reviewed_at: string
}

export interface SourceEventRecord {
  id: string
  source_system: string
  external_id: string
  external_version: string
  event_type: string
  userid: number
  employee_no: string
  leave_type_code: string
  start_at: string
  end_at: string
  requested_minutes: number
  status: string
  exception_code: string
  exception_message: string
  hold_id: string
  import_batch_id: string
  created_by: number
  created_at: string
  updated_at: string
}

export interface DisputeRecord {
  id: string
  userid: number
  leave_type_code: string
  ledger_id: string
  title: string
  description: string
  expected_minutes: number
  status: string
  resolution_note: string
  task_id: number
  task_name: string
  handler_userid: number
  created_at: string
  updated_at: string
}

export interface LeaveType {
  code: string
  name_zh: string
  name_en: string
  unit_minutes: number
  min_unit_minutes: number
  is_paid: boolean
  allow_comp_off: boolean
  comp_off_multiplier: number
  remind_days: number[]
  color: string
  sort_order: number
  active: boolean
}

export interface TenureTier {
  min_years: number
  max_years: number
  days: number
}

export interface PolicyRecord {
  id: string
  leave_type_code: string
  version: number
  name: string
  scope_type: string
  scope_target: string
  cycle_type: string
  accrual_mode: string
  tenure_tiers: TenureTier[]
  prorate_hire: boolean
  prorate_resign: boolean
  probation_locked: boolean
  carryover_cap_minutes: number
  carryover_expiry_days: number
  expiry_months: number
  comp_off_multiplier: number
  negative_limit_minutes: number
  effective_from: string
  effective_to: string
  status: string
  notes: string
  created_by: number
  created_at: string
  updated_at: string
}

export interface ShiftDefinition {
  id: string
  shift_code: string
  name: string
  weekday_mask: number[]
  segments: Array<{ start: string; end: string; day_offset: number }>
  break_minutes: number
  daily_minutes: number
  timezone: string
  is_default: boolean
}

export interface CalendarOverride {
  id: string
  calendar_date: string
  day_type: string
  name: string
  shift_code: string
  source: string
  created_at: string
}

export interface CloseRunRecord {
  id: string
  period_key: string
  leave_type_code: string
  mode: string
  status: string
  affected_users: number
  total_carryover_minutes: number
  total_expired_minutes: number
  summary: YearCloseUserItem[]
  operator_userid: number
  created_at: string
  committed_at: string
}

export interface YearCloseUserItem {
  userid: number
  employee_name: string
  department_name: string
  leave_type_code: string
  remaining_minutes: number
  carryover_cap_minutes: number
  carryover_minutes: number
  expire_minutes: number
  next_expiry_date: string
}

export interface TeamCalendarMember {
  userid: number
  name: string
  avatar: string
  department_id: number
  department_name: string
  shift_code: string
  slots: Array<{
    id: string
    leave_type_code: string
    start_at: string
    end_at: string
    status: string
    net_minutes: number
  }>
}

export interface TeamCalendarResponse {
  month: string
  days_in_month: number
  overrides: CalendarOverride[]
  members: TeamCalendarMember[]
}

export interface RoleBinding {
  id: string
  userid: number
  role: string
  dept_id: number
  created_by: number
  created_at: string
}

export interface AuditLogRecord {
  id: string
  action: string
  actor_userid: number
  target_type: string
  target_id: string
  before_json: string
  after_json: string
  reason: string
  request_id: string
  created_at: string
}

export interface DepartmentReportRow {
  userid: number
  employee_no: string
  name: string
  avatar: string
  department_id: number
  department_name: string
  status: string
  balance: BalanceSummary
}
