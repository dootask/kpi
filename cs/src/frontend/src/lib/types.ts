export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthMe {
  userid: number
  nickname: string
  email: string
  avatar: string
  is_admin: boolean
  is_csm: boolean
  is_reviewer: boolean
  can_view_sensitive: boolean
  can_manage: boolean
  can_operate_cs: boolean
  can_review: boolean
  is_ai: boolean
}

export type HealthBand = 'green' | 'yellow' | 'red' | 'unknown'
export type CustomerSegment = 'enterprise' | 'growth' | 'smb'
export type CustomerStatus =
  | 'draft'
  | 'onboarding'
  | 'adopting'
  | 'live'
  | 'at_risk'
  | 'paused'
  | 'churned'
  | 'merged'

export interface CustomerSummary {
  id: string
  code: string
  source: string
  external_key: string
  name: string
  segment: CustomerSegment
  csm_id: number
  csm_name: string
  backup_csm_id: number
  backup_csm_name: string
  status: CustomerStatus
  merged_into: string
  success_goal: string
  version: number
  primary_service_id: string
  primary_product_name: string
  service_count: number
  next_renewal_on: string
  currency: string
  reference_amount_minor: number | null
  reference_amount_masked: boolean
  health_score: number
  health_coverage: number
  health_estimated: boolean
  health_band: HealthBand
  health_as_of: string
  active_signals: number
  created_at: string
  updated_at: string
}

export interface ServiceInstance {
  id: string
  product_key: string
  product_name: string
  start_on: string
  end_on: string
  contract_ref: string
  currency: string
  reference_amount_minor: number | null
  reference_amount_masked: boolean
  status: string
  version: number
}

export interface ContactItem {
  id: string
  name: string
  role: string
  phone: string
  email: string
  masked: boolean
  is_key: boolean
  visibility: 'restricted' | 'team'
  created_at: string
}

export interface CustomerAlias {
  id: string
  alias_code: string
  alias_name: string
  source_customer_id: string
  created_at: string
}

export interface TouchpointItem {
  id: string
  kind: string
  occurred_at: string
  summary: string
  next_on: string
  author_id: number
  author_name: string
  created_at: string
}

export interface CsActionItem {
  id: string
  milestone_id: string
  title: string
  owner_id: number
  owner_name: string
  due_on: string
  status: string
  created_at: string
}

export interface MilestoneItem {
  id: string
  plan_id: string
  key: string
  title: string
  baseline: string
  target: string
  original_due_on: string
  due_on: string
  status: 'pending' | 'working' | 'submitted' | 'verified'
  internal_owner_id: number
  internal_owner_name: string
  customer_owner_name: string
  evidence_ref: string
  outcome_summary: string
  variance_note: string
  linked_task_id: string
  submitted_by: number
  submitted_by_name: string
  submitted_at: string
  verified_by: number
  verified_by_name: string
  verified_at: string
  extension_count: number
  extension_reason: string
  version: number
}

export interface SuccessPlanItem {
  id: string
  customer_id: string
  customer_name: string
  template_version: string
  goal: string
  owner_id: number
  owner_name: string
  status: 'draft' | 'active' | 'completed' | 'aborted'
  version: number
  created_at: string
  updated_at: string
  milestones: Array<MilestoneItem>
}

export interface HealthDimensionDetail {
  metric_key: 'activity' | 'adoption' | 'support' | 'feedback'
  weight: number
  freshness_days: number
  status: 'fresh' | 'stale' | 'missing'
  score: number
  observed_at: string
  period: string
  source_key: string
  revision_no: number
}

export interface HealthPreviewResult {
  service_id: string
  customer_id: string
  as_of: string
  scorecard_version_id: string
  scorecard_version_no: number
  score_scaled: number
  coverage_scaled: number
  estimated: boolean
  band: HealthBand
  missing_metrics: Array<string>
  stale_metrics: Array<string>
  dimensions: Array<HealthDimensionDetail>
  explanation_summary: string
}

export interface HealthSnapshotItem {
  id: string
  service_id: string
  product_name: string
  as_of: string
  scorecard_version_id: string
  scorecard_version_no: number
  score_scaled: number
  coverage_scaled: number
  estimated: boolean
  band: HealthBand
  explanation: { summary?: string; missing?: Array<string>; stale?: Array<string> } | string
  owner_snapshot_id: number
  owner_snapshot_name: string
  created_at: string
}

export interface PlaybookItem {
  id: string
  title: string
  reason: string
  owner_id: number
  owner_name: string
  next_contact_on: string
  escalation_path: string
  status: string
  created_at: string
}

export interface SignalItem {
  id: string
  service_id: string
  customer_id: string
  customer_name: string
  rule_key: string
  episode_no: number
  state: 'open' | 'acknowledged' | 'resolved'
  is_active_risk: boolean
  severity: string
  title: string
  detail: string
  acknowledged_by: number
  acknowledged_by_name: string
  acknowledged_at: string
  next_action: string
  next_on: string
  opened_at: string
  resolved_at: string
  playbooks: Array<PlaybookItem>
}

export interface RenewalEventItem {
  id: string
  kind: string
  occurred_at: string
  intent: string
  blocker: string
  reason: string
  source_ref: string
  next_on: string
  actor_name: string
}

export interface RenewalCycleItem {
  id: string
  service_id: string
  customer_id: string
  customer_name: string
  product_name: string
  currency: string
  reference_amount_minor: number | null
  reference_amount_masked: boolean
  cycle_key: string
  due_on: string
  owner_id: number
  owner_name: string
  status:
    | 'upcoming'
    | 'engaging'
    | 'pending_confirmation'
    | 'renewed'
    | 'churned'
    | 'deferred'
  intent: string
  blocker: string
  external_contract_ref: string
  confirmation_mode: string
  confirmed_by_name: string
  secondary_confirmer_name: string
  revisit_on: string
  outcome_reason: string
  next_cycle_id: string
  version: number
  updated_at: string
  events: Array<RenewalEventItem>
}

export interface CustomerDetailResponse {
  customer: {
    id: string
    code: string
    source: string
    external_key: string
    name: string
    segment: CustomerSegment
    csm_id: number
    csm_name: string
    backup_csm_id: number
    backup_csm_name: string
    status: CustomerStatus
    merged_into: string
    success_goal: string
    version: number
    created_at: string
    updated_at: string
  }
  service_instances: Array<ServiceInstance>
  contacts: Array<ContactItem>
  aliases: Array<CustomerAlias>
  touchpoints: Array<TouchpointItem>
  actions: Array<CsActionItem>
  plans: Array<SuccessPlanItem>
  health_history: Array<HealthSnapshotItem>
  signals: Array<SignalItem>
  renewals: Array<RenewalCycleItem>
  allowed_actions: Array<string>
}

export interface ScorecardItem {
  id: string
  segment: CustomerSegment
  version_no: number
  title: string
  weights: {
    activity: number
    adoption: number
    support: number
    feedback: number
  }
  green_min: number
  yellow_min: number
  freshness_days: {
    activity: number
    adoption: number
    support: number
    feedback: number
  }
  min_coverage_pct: number
  status: 'draft' | 'published' | 'archived'
  published_by_name: string
  published_at: string
  created_at: string
}

export interface CurrencyRollup {
  currency: string
  total_cycles: number
  renewed_cycles: number
  churned_cycles: number
  pending_cycles: number
  renewal_rate_by_finalized_cycles_pct: number
  total_reference_amount_minor: number | null
  verified_renewed_amount_minor: number | null
  masked: boolean
}

export interface PortfolioMetrics {
  total_customers: number
  health_distribution: {
    green: number
    yellow: number
    red: number
    unknown: number
  }
  active_risk_signals: number
  extended_milestones: number
  pending_renewals: number
  by_currency: Array<CurrencyRollup>
  as_of: string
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

export interface ImportPreviewResult {
  id: string
  kind: 'customers' | 'metrics'
  status: string
  total_rows: number
  valid_rows: number
  error_rows: number
  errors: Array<{ row: number; message: string }>
  preview_items: Array<Record<string, unknown>>
}

export interface HandoffPreviewResult {
  preview: boolean
  customer_id: string
  customer_name: string
  from_csm_id: number
  from_csm_name: string
  to_csm_id: number
  to_csm_name: string
  pending_plans: Array<{ id: string; goal: string; status: string }>
  open_actions: Array<{ id: string; title: string; due_on: string }>
  open_renewals: Array<{ id: string; cycle_key: string; due_on: string; status: string }>
  pending_plan_count: number
  open_action_count: number
  open_renewal_count: number
  historical_snapshots_preserved: boolean
}
