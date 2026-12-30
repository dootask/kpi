export type Severity = 'S1' | 'S2' | 'S3' | 'S4'

export type CaseStatus =
  | 'new'
  | 'triaged'
  | 'contained'
  | 'investigating'
  | 'actioning'
  | 'verifying'
  | 'closed'
  | 'rejected'
  | 'reopened'

export type SourceType = 'inspect' | 'complaint' | 'audit' | 'supplier' | 'manual'

export type CAPAType = 'corrective' | 'preventive' | 'doc_change' | 'training'
export type CAPAStatus = 'open' | 'in_progress' | 'completed' | 'cancelled'

export interface UserProfile {
  id: number
  nickname: string
  email: string
  avatar: string
  department_name: string
  roles: string[]
  is_system_admin: boolean
}

export interface MeResponse {
  user: UserProfile
  permissions: {
    can_manage_config: boolean
    can_triage_verify: boolean
    can_work_capa: boolean
    can_create_contain: boolean
    is_supplier_only: boolean
  }
  summary: {
    open_cases: number
    high_risk: number
    overdue_sla: number
  }
  timezone: string
  version: string
}

export interface QCase {
  id: string
  case_no: string
  title: string
  description: string
  status: CaseStatus
  severity: Severity
  initial_severity: Severity
  source_type: SourceType
  product_code: string
  product_name: string
  lot_no: string
  factory_name: string
  location_found: string
  supplier_name: string
  customer_name: string
  defect_qty: number
  unit: string
  containment_scope: string
  reporter_id: number
  reporter_name: string
  owner_id: number
  owner_name: string
  owner_avatar: string
  reviewer_id: number
  reviewer_name: string
  department_id: number
  department_name: string
  due_date: string
  sla_containment_due_at: string
  sla_capa_due_at: string
  sla_escalated: boolean
  sla_escalation_level: number
  urgent_fast_track: boolean
  close_reason: string
  closed_by: number
  closed_by_name: string
  closed_at: string
  reopen_count: number
  reopen_reason: string
  reject_reason: string
  version: number
  created_at: string
  updated_at: string
  quarantined_remaining?: number
  open_capa_count?: number
  total_capa_count?: number
  open_age_days?: number
}

export interface CaseSource {
  id: string
  case_id: string
  source_system: string
  external_id: string
  external_version: string
  summary: string
  created_at: string
}

export interface Containment {
  id: string
  case_id: string
  case_no?: string
  case_title?: string
  action_type: string
  scope_object: string
  scope_detail: string
  quarantined_qty: number
  released_qty: number
  scrapped_qty: number
  remaining_qty: number
  unit: string
  owner_id: number
  owner_name: string
  status: 'active' | 'partially_released' | 'released'
  evidence_note: string
  due_at: string
  version: number
  created_by_name: string
  created_at: string
  updated_at: string
}

export interface RootCauseFinding {
  id: string
  case_id: string
  method: string
  category: string
  summary: string
  whys: string[]
  measurements: string[]
  interviews: string[]
  evidence_refs: string[]
  revision: number
  is_confirmed: boolean
  created_by_name: string
  created_at: string
}

export interface CAPAAction {
  id: string
  case_id: string
  case_no?: string
  case_title?: string
  action_no: string
  action_type: CAPAType
  title: string
  description: string
  depends_on_ids: string[]
  owner_id: number
  owner_name: string
  due_date: string
  status: CAPAStatus
  completion_note: string
  evidence_note: string
  completed_by_name: string
  completed_at: string
  version: number
  created_at: string
}

export interface Verification {
  id: string
  case_id: string
  round_no: number
  plan_sample_size: number
  observation_window_days: number
  pass_threshold_bps: number
  pass_threshold_pct: number
  sampling_method: string
  criteria_note: string
  status: 'planned' | 'passed' | 'failed'
  observed_qty: number
  pass_qty: number
  fail_qty: number
  invalid_qty: number
  pass_rate_bps: number
  pass_rate_pct: number
  result_note: string
  verifier_name: string
  planned_at: string
  verified_at: string
}

export interface CaseLink {
  id: string
  case_id: string
  linked_case_id: string
  linked_case_no?: string
  linked_title?: string
  linked_status?: string
  link_type: string
  reason: string
  confirmed: boolean
  created_by_name: string
  created_at: string
}

export interface CaseComment {
  id: string
  case_id: string
  content: string
  author_id: number
  author_name: string
  author_avatar: string
  created_at: string
}

export interface CaseEvent {
  id: string
  case_id: string
  event_type: string
  actor_id: number
  actor_name: string
  before_json?: string
  after_json?: string
  reason: string
  created_at: string
}

export interface Attachment {
  id: string
  case_id: string
  entity_type: string
  entity_id: string
  file_name: string
  mime_type: string
  size_bytes: number
  sha256: string
  uploaded_by_name: string
  created_at: string
}

export interface CaseDetailResponse {
  case: QCase
  sources: CaseSource[]
  containments: Containment[]
  root_causes: RootCauseFinding[]
  actions: CAPAAction[]
  verifications: Verification[]
  links: CaseLink[]
  comments: CaseComment[]
  events: CaseEvent[]
  attachments: Attachment[]
}

export interface DashboardResponse {
  kpi: {
    total_cases: number
    open_cases: number
    closed_cases: number
    high_risk_open: number
    sla_escalated: number
    quarantined_units: number
    open_capa_actions: number
    reopened_cases: number
  }
  by_severity: Record<Severity, number>
  by_status: Record<string, number>
  timezone: string
}

export interface DimBucket {
  key: string
  total: number
  open: number
  avg_age_days: number
}

export interface MetricsResponse {
  rates: {
    on_time_close_rate_pct: number
    repeat_rate_pct: number
    verification_fail_rate_pct: number
    closed_cases: number
    on_time_closed_cases: number
    total_verified_rounds: number
    failed_verified_rounds: number
  }
  aging_buckets: {
    '0_3d': number
    '4_7d': number
    '8_15d': number
    gt_15d: number
  }
  by_severity: DimBucket[]
  by_source: DimBucket[]
  by_department: DimBucket[]
  by_supplier: DimBucket[]
  timezone: string
  caliber: string
}

export interface SLAPolicy {
  id: string
  severity: Severity
  containment_hours: number
  root_cause_hours: number
  capa_days: number
  verification_days: number
  escalation_role: string
  auto_containment_task: boolean
  description: string
  version: number
  updated_at: string
}

export interface OutboxEvent {
  id: string
  topic: string
  entity_type: string
  entity_id: string
  payload_json: string
  status: string
  attempts: number
  last_error: string
  next_retry_at: string
  created_at: string
  updated_at: string
}

export interface ImportRow {
  row_no: number
  external_source_key: string
  title: string
  severity: Severity
  source_type: SourceType
  product_code: string
  product_name: string
  lot_no: string
  factory_name: string
  location_found: string
  supplier_name: string
  defect_qty: number
  unit: string
  owner_name: string
  due_date: string
  description: string
}

export interface ImportPreviewResponse {
  total_rows: number
  valid_rows: ImportRow[]
  error_rows: Array<{ row_no: number; reason: string; raw_cols: string[] }>
  duplicate_keys: string[]
  error_csv_base64?: string
}
