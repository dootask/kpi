export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface UserProfile {
  id: number
  nickname: string
  email: string
  avatar: string
  workspace_id: string
  domain_id: string
  is_system_admin: boolean
  is_admin: boolean
  roles: string[]
  region_ids: string[]
  store_ids: string[]
}

export interface MePayload {
  user: UserProfile
  version: string
  max_upload_mb: number
  workspace_quota_mb: number
  offline_queue_mb: number
}

export interface Slot {
  id: string
  shelf_id: string
  slot_key: string
  x_mm: number
  width_mm: number
  height_mm: number
}

export interface Shelf {
  id: string
  fixture_id: string
  level: number
  usable_width_mm: number
  clear_height_mm: number
  slots: Slot[]
}

export interface Fixture {
  id: string
  store_id: string
  code: string
  name: string
  width_mm: number
  height_mm: number
  depth_mm: number
  schematic_file_id: string
  shelves: Shelf[]
  version: number
}

export interface Store {
  id: string
  code: string
  name: string
  store_type: string
  region_id: string
  region_name: string
  timezone: string
  manager_id: number
  manager_name: string
  address: string
  status: string
  fixtures?: Fixture[]
  fixture_count: number
  version: number
}

export interface DisplayItem {
  id: string
  source: string
  external_key: string
  name: string
  brand: string
  category: string
  width_mm: number
  height_mm: number
  depth_mm: number
  dimension_status: 'verified' | 'unverified'
  tags: string[]
  color: string
  version: number
}

export interface PlanPlacement {
  id?: string
  version_id?: string
  slot_key: string
  shelf_level: number
  item_id: string
  item?: DisplayItem
  orientation: 'front' | 'side' | 'rotated'
  facings: number
  gap_mm: number
  target_quantity: number
  required: boolean
  forbidden_adjacent_tags: string[]
  oriented_width_mm?: number
  oriented_height_mm?: number
  oriented_depth_mm?: number
  total_width_mm?: number
}

export interface ValidationIssue {
  severity: 'error' | 'warning'
  code: string
  slot_key?: string
  level?: number
  message: string
}

export interface ShelfUtilization {
  level: number
  usable_width_mm: number
  used_width_mm: number
  clear_height_mm: number
  utilization_pct: number
  overflow: boolean
}

export interface PlanValidationResult {
  valid: boolean
  dimension_verified: boolean
  blocking_count: number
  warning_count: number
  shelf_summary: ShelfUtilization[]
  issues: ValidationIssue[]
}

export interface PlanVersion {
  id: string
  code: string
  name: string
  version_no: number
  store_type: string
  fixture_template_id: string
  fixture?: Fixture
  effective_from: string
  effective_to: string
  status: 'draft' | 'in_review' | 'approved' | 'active' | 'superseded' | 'withdrawn'
  dimension_verified: boolean
  author_id: number
  author_name: string
  reviewer_id: number
  reviewer_name: string
  review_note: string
  withdraw_reason: string
  placements?: PlanPlacement[]
  placement_count: number
  required_count: number
  validation?: PlanValidationResult
  allowed_actions: string[]
  version: number
  created_at: string
  updated_at: string
}

export interface PhotoAnnotation {
  x: number
  y: number
  w: number
  h: number
  label: string
}

export interface PhotoEvidence {
  id?: string
  check_id?: string
  file_id: string
  kind: 'overview' | 'detail' | 'fix'
  captured_at: string
  captured_source: string
  uploaded_at?: string
  exif_policy?: string
  annotations: PhotoAnnotation[]
  download_url?: string
  original_url?: string
}

export interface VisitExemption {
  id: string
  check_id: string
  visit_id: string
  slot_key: string
  store_name?: string
  requester_id: number
  requester_name: string
  approver_id: number
  approver_name: string
  reason: string
  review_note: string
  evidence_file_id: string
  status: 'pending' | 'approved' | 'rejected'
  version: number
  created_at: string
  updated_at: string
}

export interface DisplayVerification {
  id: string
  issue_id: string
  verifier_id: number
  verifier_name: string
  result: 'pass' | 'reject'
  note: string
  evidence_file_id: string
  download_url?: string
  created_at: string
}

export interface DisplayIssue {
  id: string
  check_id: string
  visit_id: string
  store_id: string
  store_name: string
  region_id: string
  fixture_code: string
  slot_key: string
  item_name: string
  owner_id: number
  owner_name: string
  due_at: string
  reason: 'out_of_stock' | 'misplaced' | 'insufficient_facings' | 'damaged_material' | 'missing_photo' | 'other'
  detail_note: string
  status: 'open' | 'fixing' | 'pending_verify' | 'verified'
  fix_submitter_id: number
  fix_submitter_name: string
  fix_note: string
  fix_evidence_file_id: string
  fix_download_url?: string
  original_photo_url?: string
  replenishment_ref: string
  verifications?: DisplayVerification[]
  allowed_actions: string[]
  version: number
  created_at: string
  updated_at: string
}

export interface VisitCheck {
  id: string
  visit_id: string
  slot_key: string
  item_id: string
  item_name: string
  target_facings: number
  required: boolean
  result: 'pending' | 'pass' | 'fail' | 'not_applicable' | 'unverified'
  actual_facings: number
  reason: string
  status: 'draft' | 'submitted' | 'verified'
  photos: PhotoEvidence[]
  exemption?: VisitExemption
  issue?: DisplayIssue
  version: number
  updated_at: string
}

export interface Visit {
  id: string
  assignment_id: string
  plan_version_id: string
  plan_code: string
  plan_name: string
  plan_version_no: number
  plan_status: string
  store_id: string
  store_code: string
  store_name: string
  region_id: string
  region_name: string
  fixture_id: string
  fixture_code: string
  fixture_name: string
  occurrence: string
  executor_id: number
  executor_name: string
  reviewer_id: number
  reviewer_name: string
  due_at: string
  status: 'assigned' | 'in_progress' | 'submitted' | 'reviewing' | 'completed' | 'paused' | 'cancelled' | 'reassigned'
  pause_reason: string
  termination_reason: string
  replaced_by_visit_id: string
  submitted_at: string
  reviewed_at: string
  review_note: string
  raw_applicable_slots: number
  raw_passed_slots: number
  raw_unverified_slots: number
  raw_compliance_pct: number
  pre_exemption_applicable_slots: number
  pre_exemption_compliance_pct: number
  post_fix_passed_slots: number
  post_fix_compliance_pct: number
  open_issue_count: number
  fixture?: Fixture
  plan_version?: PlanVersion
  checks?: VisitCheck[]
  allowed_actions: string[]
  version: number
  created_at: string
  updated_at: string
}

export interface StoreComplianceRow {
  store_id: string
  store_code: string
  store_name: string
  region_id: string
  region_name: string
  submitted_visits: number
  incomplete_visits: number
  paused_visits: number
  applicable_slots: number
  raw_passed_slots: number
  post_fix_passed_slots: number
  unverified_slots: number
  missing_must_have_slots: number
  open_issues: number
  raw_compliance_pct: number
  post_fix_compliance_pct: number
}

export interface PlanogramMetrics {
  as_of: string
  region_filter: string
  total_stores: number
  active_plan_versions: number
  submitted_visits: number
  incomplete_visits: number
  paused_visits: number
  applicable_slots: number
  raw_passed_slots: number
  post_fix_passed_slots: number
  unverified_slots: number
  missing_must_have_slots: number
  open_issues: number
  pending_exemptions: number
  raw_compliance_pct: number
  post_fix_compliance_pct: number
  stores: StoreComplianceRow[]
}

export interface FileUploadResult {
  id: string
  orig_name: string
  mime_type: string
  size_bytes: number
  derivative_size_bytes: number
  width: number
  height: number
  exif_policy: string
  had_gps_exif: boolean
  captured_at: string
  captured_source: string
  download_url: string
  original_url: string
  quota_warning: boolean
  quota_usage_pct: number
}

export interface OfflineCheckDraft {
  visit_id: string
  plan_version_id: string
  saved_at: string
  synced: boolean
  conflict_message?: string
  bytes_estimate: number
  checks: Array<{
    slot_key: string
    result: VisitCheck['result']
    actual_facings: number
    reason: string
    photos: PhotoEvidence[]
  }>
}
