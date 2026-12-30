export interface Permissions {
  can_manage_settings: boolean
  can_manage_systems: boolean
  can_import_scans: boolean
  can_triage: boolean
  can_assign: boolean
  can_remediate: boolean
  can_verify_retest: boolean
  can_request_exception: boolean
  can_approve_exception: boolean
  can_approve_extension: boolean
  can_merge_split: boolean
  can_reopen: boolean
  can_export: boolean
  can_view_audit: boolean
  can_read_all_systems: boolean
}

export interface UserProfile {
  id: number
  nickname: string
  email: string
  avatar: string
  role: string
  assigned_role: string
  is_admin: boolean
  scoped_systems: Array<string>
  permissions: Permissions
}

export interface Settings {
  org_name: string
  timezone: string
  sla_days_by_priority: Record<string, number>
  max_upload_mb: number
  workspace_quota_bytes: number
  used_storage_bytes: number
  storage_warn_pct: number
  retention_days: number
  legal_hold_enabled: boolean
}

export interface MeResponse {
  user: UserProfile
  settings: Settings
  as_of: string
}

export interface VulnSystem {
  id: string
  code: string
  name: string
  description: string
  owner_id: number
  owner_name: string
  criticality: 'critical' | 'high' | 'medium' | 'low'
  exposure: 'internet_facing' | 'internal_dmz' | 'internal' | 'isolated'
  status: string
  open_count: number
  overdue_count: number
  asset_count: number
  version: number
  allowed_actions: Array<string>
  created_at: string
  updated_at: string
}

export interface Observation {
  id: string
  scan_id: string
  scan_source: string
  scan_external_key: string
  asset_id: string
  definition_id: string
  location_hash: string
  component_location: string
  source_finding_key: string
  evidence_redacted: string
  fixed_version: string
  raw_severity: string
  observed_at: string
}

export interface InstanceCycle {
  id: string
  cycle_no: number
  opened_at: string
  resolved_at: string
  duration_sec: number
  original_sla_due: string
  effective_sla_due: string
  outcome: string
  reopen_reason: string
}

export interface RetestRecord {
  id: string
  instance_id: string
  cycle_no: number
  scan_run_id: string
  verifier_id: number
  verifier_name: string
  coverage_manifest: string
  result: 'passed' | 'failed'
  notes: string
  verified_at: string
}

export interface ExceptionRecord {
  id: string
  instance_id: string
  instance_code?: string
  instance_title?: string
  system_code?: string
  type: 'false_positive' | 'accepted_risk'
  reason: string
  compensating_control: string
  requester_id: number
  requester_name: string
  approver_id: number
  approver_name: string
  expires_at: string
  previous_status: string
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'revoked'
  review_note: string
  revoke_reason: string
  version: number
  allowed_actions: Array<string>
  created_at: string
  updated_at: string
}

export interface SLAExtension {
  id: string
  cycle_no: number
  original_sla_due: string
  new_sla_due: string
  reason: string
  approver_name: string
  created_at: string
}

export interface IdentityAlias {
  id: string
  source: string
  fingerprint: string
  alias_kind: string
  reason: string
  created_at: string
}

export interface InstanceEvent {
  id: string
  cycle_no: number
  from_state: string
  to_state: string
  action: string
  reason: string
  actor_name: string
  created_at: string
}

export interface TaskLink {
  id: string
  external_task_id: string
  task_title: string
  assignee_name: string
  created_by_name: string
  created_at: string
}

export interface VulnInstance {
  id: string
  instance_code: string
  system_id: string
  system_code: string
  system_name: string
  system_criticality: string
  asset_id: string
  asset_external_key: string
  locator_redacted: string
  definition_id: string
  rule_key: string
  rule_namespace: string
  title: string
  cve: string
  cwe: string
  cvss_version: string
  cvss_vector: string
  cvss_score_scaled: number
  cvss_score_text: string
  kev_flag: boolean
  kev_source_date: string
  patch_available: string
  advisory_summary: string
  location_hash: string
  component_location: string
  first_seen: string
  last_seen: string
  status: string
  priority: string
  original_priority: string
  sla_due: string
  original_sla_due: string
  is_overdue: boolean
  overdue_days: number
  cycle_no: number
  owner_id: number
  owner_name: string
  fix_submitter_id: number
  fix_submitter_name: string
  fix_change_ref: string
  fix_evidence: string
  blocked_reason: string
  last_retest_suggestion: string
  resolved_at: string
  resolved_duration_sec: number
  observation_count: number
  sources: Array<string>
  version: number
  allowed_actions: Array<string>
  created_at: string
  updated_at: string
  observations?: Array<Observation>
  cycles?: Array<InstanceCycle>
  retests?: Array<RetestRecord>
  exceptions?: Array<ExceptionRecord>
  extensions?: Array<SLAExtension>
  aliases?: Array<IdentityAlias>
  events?: Array<InstanceEvent>
  task_links?: Array<TaskLink>
}

export interface ScanRun {
  id: string
  source: string
  format: string
  external_run_key: string
  system_id: string
  system_code: string
  system_name: string
  scope_manifest: string
  is_complete_scope: boolean
  coverage_proof: string
  status: string
  total_rows: number
  imported_rows: number
  merged_count: number
  new_instances: number
  reopened_count: number
  suggested_retest_count: number
  error_rows: number
  uncovered_count: number
  redacted_count: number
  remote_url_blocked: number
  created_by_name: string
  created_at: string
}

export interface ImportPreviewRow {
  row_no: number
  valid: boolean
  error?: string
  system_code: string
  asset_external_key: string
  locator_redacted: string
  rule_key: string
  title: string
  cvss_score_scaled: number
  component_location: string
  evidence_redacted: string
  raw_severity: string
  redacted_secrets: number
  blocked_urls: number
}

export interface ImportRun {
  id: string
  format: string
  source: string
  system_id: string
  external_run_key: string
  scope_manifest: string
  is_complete_scope: boolean
  coverage_proof: string
  status: string
  total_rows: number
  valid_rows: number
  error_rows: number
  redacted_count: number
  remote_url_blocked: number
  warnings: Array<string>
  scan_run_id?: string
  preview_rows?: Array<ImportPreviewRow>
}

export interface RemediationPlan {
  id: string
  plan_code: string
  title: string
  owner_id: number
  owner_name: string
  target_date: string
  change_ref: string
  notes: string
  status: 'draft' | 'active' | 'completed' | 'cancelled'
  instance_ids: Array<string>
  instance_count: number
  resolved_count: number
  version: number
  allowed_actions: Array<string>
  created_at: string
  updated_at: string
}

export interface DashboardSummary {
  as_of: string
  timezone: string
  total_active: number
  new_count: number
  triaged_count: number
  remediating_count: number
  pending_retest_count: number
  resolved_count: number
  reopened_count: number
  accepted_risk_count: number
  false_positive_count: number
  overdue_count: number
  expiring_soon_count: number
  by_priority: Record<string, number>
  system_count: number
  scan_run_count: number
  active_plan_count: number
  pending_exceptions: number
  mttr_hours: number
  on_time_rate_pct: number
}

export interface SystemMetricBucket {
  system_id: string
  system_code: string
  system_name: string
  criticality: string
  active_count: number
  overdue_count: number
  resolved_count: number
  accepted_risk_count: number
  false_positive_count: number
  recurrence_count: number
}

export interface VulnMetrics {
  as_of: string
  timezone: string
  scope_note: string
  mttr_caliber: string
  on_time_caliber: string
  new_count: number
  unresolved_count: number
  overdue_count: number
  recurrence_count: number
  resolved_cycles_count: number
  accepted_risk_count: number
  false_positive_count: number
  expiring_exceptions_14d: number
  mttr_hours: number
  on_time_resolved_count: number
  original_due_total_count: number
  on_time_rate_pct: number
  by_priority: Record<string, number>
  by_status: Record<string, number>
  by_system: Array<SystemMetricBucket>
}

export interface TriagePreview {
  instance_id: string
  suggested_priority: string
  suggested_sla_due: string
  unknown_fields: Array<string>
  rationale: Array<string>
  cvss_score_text: string
  system_criticality: string
  kev_flag: boolean
  patch_available: string
}

export interface MergePreview {
  target_instance_id: string
  source_instance_ids: Array<string>
  system_id: string
  cross_system_blocked: boolean
  blocked_reason?: string
  total_observations: number
  affected_task_links: number
  max_cycle_no: number
  earliest_first_seen: string
  latest_last_seen: string
}

export interface TemplateItem {
  id: string
  code: string
  name: string
  format: string
  latest_version: number
  mapping_json: string
  sample_content: string
  status: string
}

export interface AuditEvent {
  id: string
  entity_type: string
  entity_id: string
  action: string
  actor_name: string
  actor_role: string
  reason: string
  request_id: string
  created_at: string
}
