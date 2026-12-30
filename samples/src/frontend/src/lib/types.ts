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
  is_sales: boolean
  is_engineer: boolean
  is_custodian: boolean
  is_approver: boolean
  can_view_address: boolean
  is_ai: boolean
  capabilities: {
    manage_requests: boolean
    approve_specs: boolean
    manage_builds: boolean
    manage_shipments: boolean
    manage_loans: boolean
    manage_golden: boolean
    approve_governance: boolean
    view_customer_address: boolean
    manage_settings: boolean
  }
}

export interface SampleLocation {
  id: string
  code: string
  cabinet: string
  shelf: string
  zone_type: 'general' | 'golden' | 'quarantine'
  capacity: number
  occupied: number
  note: string
  version: number
}

export interface SampleRequestSummary {
  id: string
  code: string
  title: string
  customer_ref: string
  customer_name: string
  product_ref: string
  product_name: string
  purpose: string
  owner_id: number
  owner_name: string
  requested_on: string
  target_on: string
  target_qty: number
  internal_cost_minor?: number
  currency: string
  status: string
  notes: string
  version: number
  revision_count: number
  latest_spec_id: string
  latest_rev_label: string
  latest_rev_status: string
  latest_color: string
  latest_dimensions: string
  unit_count: number
  updated_at: string
  allowed_actions: string[]
}

export interface SampleReceipt {
  id: string
  received_qty: number
  accepted_qty: number
  rejected_qty: number
  rejected_note: string
  evidence_ref: string
  inspected_by: number
  inspected_by_name: string
  inspected_at: string
}

export interface SampleBuild {
  id: string
  spec_version_id: string
  round_no: number
  source_type: 'in_house' | 'external_factory'
  source_ref: string
  factory_name: string
  planned_qty: number
  expected_on: string
  cost_estimate_minor?: number
  currency: string
  progress_pct: number
  delay_reason: string
  status: string
  version: number
  receipts: SampleReceipt[]
}

export interface CustomerConfirmation {
  id: string
  spec_version_id: string
  shipment_id: string
  grant_id: string
  result: 'accepted' | 'accepted_with_conditions' | 'rejected'
  conditions: string
  comments: string
  evidence_ref: string
  spec_digest: string
  confirmed_by: string
  confirmed_at: string
  source: 'manual' | 'public_link'
}

export interface ConfirmationGrantMeta {
  id: string
  shipment_id: string
  expires_at: string
  used_at: string
  revoked_at: string
  use_count: number
  max_uses: number
  status: 'active' | 'used' | 'revoked'
  created_at: string
}

export interface SampleSpecVersion {
  id: string
  request_id: string
  revision_no: number
  rev_label: string
  dimensions: string
  material: string
  color: string
  tolerance: string
  diff_summary: string
  change_reason: string
  digest_sha256: string
  status: 'draft' | 'frozen' | 'superseded'
  approved_by: number
  approved_by_name: string
  approved_at: string
  version: number
  builds: SampleBuild[]
  confirmations: CustomerConfirmation[]
  has_unconditional_confirmation: boolean
  confirmation_grants: ConfirmationGrantMeta[]
  units: Array<{
    id: string
    unit_code: string
    custody_status: string
    location_id: string
    location_code: string
    current_holder_name: string
    condition: string
    sealed: boolean
    notes: string
    version: number
  }>
  allowed_actions: string[]
}

export interface SampleRequestDetail extends SampleRequestSummary {
  spec_versions: SampleSpecVersion[]
}

export interface SampleUnit {
  id: string
  unit_code: string
  spec_version_id: string
  receipt_id: string
  custody_status: string
  location_id: string
  location_code: string
  location_label: string
  current_holder_id: number
  current_holder_name: string
  condition: string
  sealed: boolean
  notes: string
  version: number
  rev_label: string
  color: string
  dimensions: string
  spec_status: string
  request_id: string
  request_code: string
  request_title: string
  customer_name: string
  active_claim_type: string
  active_claim_id: string
  allowed_actions: string[]
}

export interface SampleShipment {
  id: string
  code: string
  request_id: string
  spec_version_id: string
  customer_ref: string
  customer_name: string
  address_ref: string
  recipient_name: string
  recipient_phone_masked: string
  shipping_address: string
  address_redacted: boolean
  carrier: string
  tracking_no: string
  freight_cost_minor?: number
  currency: string
  dispatched_at: string
  delivered_at: string
  physical_received_at: string
  status: string
  notes: string
  version: number
  request_code: string
  request_title: string
  rev_label: string
  spec_digest: string
  units: Array<{ id: string; unit_code: string; custody_status: string }>
  tracking_events: Array<{
    id: string
    source_key: string
    occurred_at: string
    location: string
    status: string
    note: string
  }>
  allowed_actions: string[]
}

export interface GoldenSample {
  id: string
  unit_id: string
  spec_version_id: string
  confirmation_id: string
  seal_no: string
  seal_photo: string
  custodian_id: number
  custodian_name: string
  usable_scope: string
  retain_until: string
  status: 'sealed' | 'unseal_requested' | 'unsealed' | 'replaced'
  replaces_id: string
  unseal_requested_by: number
  unseal_requested_by_name: string
  unseal_purpose: string
  unseal_target_state: string
  unseal_reviewed_by_name: string
  unseal_decision: string
  unseal_note: string
  unit_code: string
  unit_custody_status: string
  location_code: string
  rev_label: string
  request_code: string
  request_title: string
  customer_name: string
  confirmation_result: string
}

export interface SampleLoan {
  id: string
  code: string
  borrower_id: number
  borrower_name: string
  custodian_id: number
  custodian_name: string
  due_on: string
  purpose: string
  status: 'active' | 'partially_returned' | 'returned' | 'overdue'
  version: number
  units: Array<{
    unit_id: string
    unit_code: string
    custody_status: string
    returned_at: string
    condition_after: string
    return_notes: string
    request_code: string
    request_title: string
    rev_label: string
  }>
}

export interface SampleDisposition {
  id: string
  unit_id: string
  type: 'scrap' | 'customer_retain' | 'loss' | 'repair_release' | 'loss_recovery'
  reason: string
  evidence_ref: string
  requested_by: number
  requested_by_name: string
  approver_name: string
  decision: string
  decision_note: string
  status: 'pending' | 'approved' | 'rejected'
  unit_code: string
  unit_custody_status: string
  request_code: string
  request_title: string
  rev_label: string
  updated_at: string
}

export interface SampleInventoryCount {
  id: string
  code: string
  location_id: string
  location_code: string
  cutoff_at: string
  expected_units: string[]
  counted_units: string[]
  missing_units: string[]
  surplus_units: string[]
  status: 'balanced' | 'discrepancy_pending' | 'reconciled'
  notes: string
  counted_by_name: string
  created_at: string
}

export interface SampleMetrics {
  custody_conservation: {
    accepted_total: number
    rejected_not_cataloged: number
    unit_total: number
    bucket_sum: number
    conservation_balanced: boolean
    in_room_total: number
    external_active_total: number
    terminal_total: number
    buckets: {
      available: number
      reserved: number
      quarantine: number
      sealed: number
      on_loan: number
      in_transit: number
      at_customer: number
      customer_retained: number
      scrapped: number
      lost: number
    }
  }
  version_pipeline: {
    total_requests: number
    confirmed_requests: number
    frozen_specs: number
    active_shipments: number
    active_loans: number
    overdue_loans: number
    pending_dispositions: number
    pending_unseals: number
    active_public_grants: number
  }
  as_of: string
}

export interface PublicConfirmationData {
  grant_id: string
  request_code: string
  request_title: string
  customer_name: string
  product_name: string
  purpose: string
  spec_version_id: string
  revision_no: number
  rev_label: string
  dimensions: string
  material: string
  color: string
  tolerance: string
  diff_summary: string
  reference_manifest: Array<{ name?: string; sha256?: string }>
  spec_digest: string
  consent_text: string
  shipment_unit_codes: string[]
  expires_at: string
  already_submitted: boolean
  submitted_confirmation: {
    id: string
    result: string
    conditions: string
    comments: string
    confirmed_by: string
    confirmed_at: string
  } | null
}
