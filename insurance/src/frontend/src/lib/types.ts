export interface CurrentUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  is_admin: boolean
  is_handler: boolean
  is_reviewer: boolean
  is_finance: boolean
  has_privacy_access: boolean
  is_ai: boolean
  roles: Array<string>
}

export interface CoverageItem {
  id: string
  policy_term_id: string
  coverage_type: string
  coverage_name: string
  per_event_limit_minor: number
  aggregate_limit_minor: number
  aggregate_used_minor: number
  aggregate_remaining_minor: number
  sublimit_json: Record<string, number>
  deductible_json: Record<string, unknown>
  deductible_mode: string
  fixed_deductible_minor: number
  deductible_ratio_scaled: number
  payout_ratio_scaled: number
  wording_ref: string
  version: number
}

export interface EndorsementItem {
  id: string
  coverage_id: string
  version_no: number
  endorsement_no: string
  effective_at: string
  delta_json: Record<string, unknown>
  reason: string
  evidence_file_id: string
  approved_by: number
  approved_by_name: string
  created_at: string
}

export interface PolicyTerm {
  id: string
  policy_code: string
  term_no: number
  policy_name: string
  insurer: string
  broker: string
  insured_ref: string
  subject_summary: string
  beneficiary_info: string
  beneficiary_redacted: boolean
  start_at: string
  end_at: string
  timezone: string
  currency: string
  report_window_hours: number
  report_channel_notes: string
  status: 'draft' | 'verified' | 'active' | 'expired' | 'cancelled'
  created_by: number
  created_by_name: string
  verified_by: number
  verified_by_name: string
  verified_at: string
  created_at: string
  updated_at: string
  version: number
  coverages: Array<CoverageItem>
  endorsements: Array<EndorsementItem>
  allowed_actions: Array<string>
}

export interface IncidentItem {
  id: string
  code: string
  title: string
  occurred_at: string
  reported_at: string
  timezone: string
  location_redacted: string
  subject_ref: string
  cause_summary: string
  initial_loss_minor: number
  currency: string
  has_injury?: boolean
  injury_summary?: string
  injury_redacted: boolean
  status: string
  created_by: number
  created_by_name: string
  created_at: string
  updated_at: string
  version: number
}

export interface CoverageCandidate {
  policy_term_id: string
  policy_code: string
  term_no: number
  policy_name: string
  insurer: string
  policy_status: string
  start_at: string
  end_at: string
  currency: string
  coverage_id: string
  coverage_type: string
  coverage_name: string
  per_event_limit_minor: number
  aggregate_limit_minor: number
  aggregate_remaining_minor: number
  in_coverage_window: boolean
  match_status: string
  auto_denied: boolean
  manual_review_required: boolean
  warnings: Array<string>
}

export interface CoveragePreviewResponse {
  incident_id: string
  incident_code: string
  incident_title: string
  occurred_at: string
  currency: string
  in_window_candidate_count: number
  multi_policy_note: string
  candidates: Array<CoverageCandidate>
}

export interface ClaimFinancials {
  confirmed_settlement_minor: number
  confirmed_settlement_display: string
  confirmed_fee_minor: number
  verified_payout_net_minor: number
  verified_payout_net_display: string
  verified_fee_net_minor: number
  waiver_minor: number
  receivable_minor: number
  receivable_display: string
  unallocated_excess_minor: number
  has_open_dispute: boolean
  has_retention_hold: boolean
  has_pending_limit_exception: boolean
  has_pending_allocation_exception: boolean
}

export interface ClaimSummary {
  id: string
  claim_code: string
  incident_id: string
  incident_code: string
  incident_title: string
  occurred_at: string
  coverage_id: string
  coverage_type: string
  coverage_name: string
  policy_term_id: string
  policy_code: string
  term_no: number
  currency: string
  insurer: string
  external_case_no: string
  coverage_check_status: string
  coverage_check_notes: string
  owner_id: number
  owner_name: string
  status: string
  closure_type: '' | 'settled' | 'denied' | 'withdrawn'
  closure_reason: string
  claimed_minor: number
  eligible_minor: number
  financials: ClaimFinancials
  updated_at: string
  version: number
}

export interface LossItem {
  id: string
  category: string
  description: string
  claimed_minor: number
  eligible_minor: number
  evidence_ref: string
}

export interface ClaimDocument {
  id: string
  requirement_key: string
  title: string
  revision_no: number
  copy_type: 'original' | 'copy' | 'electronic'
  file_id: string
  file_name: string
  file_sha256: string
  classification: string
  status: 'draft' | 'checked' | 'submitted' | 'accepted' | 'rejected'
  uploaded_by: number
  uploaded_by_name: string
  checked_by: number
  checked_by_name: string
  checked_at: string
  check_notes: string
  created_at: string
  version: number
}

export interface SubmissionItem {
  id: string
  submitted_at: string
  channel: string
  external_receipt: string
  manifest: Array<{
    document_id: string
    requirement_key: string
    title?: string
    revision_no: number
    file_name: string
  }>
  notes: string
  submitted_by_name: string
}

export interface SupplementItem {
  id: string
  external_key: string
  received_at: string
  due_at: string
  timezone: string
  insurer_message: string
  requested_items: Array<string>
  status: string
}

export interface DeadlineItem {
  id: string
  claim_id: string
  claim_code?: string
  incident_title?: string
  kind: string
  title: string
  original_due_at: string
  due_at: string
  timezone: string
  holiday_rule: string
  rule_basis: string
  verified_by_name: string
  last_verified_on: string
  status: 'due' | 'fulfilled' | 'extended' | 'overdue'
  extension_history: Array<{
    from_due_at: string
    to_due_at: string
    reason: string
    approved_by: string
    extended_at: string
  }>
  version: number
}

export interface EstimateResultObj {
  manual_assessment_required: boolean
  manual_reason?: string
  estimated_minor: number | null
  estimated_display: string
  deductible_applied_minor?: number
  after_deductible_minor?: number
  before_cap_minor?: number
  effective_cap_minor?: number
  binding_cap_reason?: string
  formula_display: string
  rounding_rule?: string
  disclaimer: string
}

export interface EstimateRecord {
  id: string
  calc_version: string
  terms_snapshot: Record<string, unknown>
  result: EstimateResultObj
  manual_required: boolean
  created_by_name: string
  created_at: string
}

export interface SettlementRecord {
  id: string
  revision_no: number
  approved_minor: number
  fee_minor: number
  currency: string
  insurer_document_id: string
  deductions: Array<Record<string, unknown>>
  reason: string
  drafted_by: number
  drafted_by_name: string
  confirmed_by: number
  confirmed_by_name: string
  confirmed_at: string
  exception_reason: string
  status: 'draft' | 'internally_reviewed' | 'confirmed' | 'pending_limit_exception' | 'adjusted'
  created_at: string
  version: number
}

export interface ReceiptRecord {
  id: string
  settlement_id: string
  source_key: string
  bank_reference: string
  received_on: string
  currency: string
  amount_minor: number
  kind: 'payout' | 'fee' | 'recovery' | 'reversal'
  reverses_receipt_id: string
  evidence_ref: string
  reason: string
  recorded_by: number
  recorded_by_name: string
  confirmed_by: number
  confirmed_by_name: string
  confirmed_at: string
  status: 'recorded' | 'verified' | 'pending_allocation_exception' | 'reversed'
  version: number
}

export interface DisputeRecord {
  id: string
  dispute_type: string
  reason: string
  external_case_ref: string
  next_deadline_at: string
  status: string
  opened_by_name: string
  created_at: string
}

export interface ReopenRecord {
  id: string
  previous_closure_type: string
  previous_closure_reason: string
  new_evidence_ref: string
  reason: string
  approved_by_name: string
  created_at: string
}

export interface ClaimDetail extends ClaimSummary {
  reported_at: string
  location_redacted: string
  subject_ref: string
  cause_summary: string
  has_injury?: boolean
  injury_summary?: string
  beneficiary_info?: string
  privacy_redacted: boolean
  per_event_limit_minor: number
  aggregate_limit_minor: number
  coverage_aggregate_used_minor: number
  coverage_aggregate_remaining_minor: number
  deductible_json: Record<string, unknown>
  payout_ratio_scaled: number
  policy_name: string
  policy_status: string
  report_channel: string
  report_evidence_ref: string
  allocation_notes: string
  closed_at: string
  closed_by_name: string
  created_at: string
  loss_items: Array<LossItem>
  documents: Array<ClaimDocument>
  submissions: Array<SubmissionItem>
  supplements: Array<SupplementItem>
  deadlines: Array<DeadlineItem>
  estimates: Array<EstimateRecord>
  settlements: Array<SettlementRecord>
  receipts: Array<ReceiptRecord>
  disputes: Array<DisputeRecord>
  reopens: Array<ReopenRecord>
  allowed_actions: Array<string>
}

export interface CurrencyMetric {
  currency: string
  active_aggregate_limit_minor: number
  active_aggregate_used_minor: number
  active_aggregate_remaining_minor: number
  confirmed_settlement_minor: number
  confirmed_fee_minor: number
  verified_payout_net_minor: number
  verified_fee_net_minor: number
  receivable_minor: number
}

export interface InsuranceMetrics {
  active_policies: number
  total_policies: number
  open_claims: number
  settled_closed_claims: number
  denied_closed_claims: number
  withdrawn_closed_claims: number
  disputed_claims: number
  due_deadlines: number
  overdue_deadlines: number
  active_retention_holds: number
  pending_limit_exceptions: number
  storage_used_bytes: number
  storage_quota_bytes: number
  by_currency: Array<CurrencyMetric>
  as_of: string
}

export interface RequirementTemplate {
  id: string
  coverage_type: string
  template_name: string
  version_no: number
  checklist: Array<{
    key: string
    title: string
    required: boolean
    copy_type: string
    classification: string
  }>
  created_at: string
}

export interface AuditEventItem {
  id: string
  actor_id: number
  actor_name: string
  action: string
  entity_type: string
  entity_id: string
  before_version: number
  after_version: number
  reason: string
  source: string
  request_id: string
  created_at: string
}
