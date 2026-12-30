export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface ActorMe {
  userid: number
  nickname: string
  email: string
  avatar: string
  is_admin: boolean
  is_supervisor: boolean
  is_cashier: boolean
  is_reviewer: boolean
  can_supervise: boolean
  can_operate_cash: boolean
  can_review: boolean
  can_view_book_during_blind: boolean
  is_ai: boolean
}

export interface CashLocation {
  id: string
  code: string
  name: string
  site_id: string
  site_name: string
  location_type: 'till' | 'safe' | 'treasury'
  currency: string
  custodian_id: number
  custodian_name: string
  status: 'active' | 'inactive'
  active_shift_id: string
  blind_hidden: boolean
  balance_minor: number | null
  balance_formatted: string | null
  last_seq: number
  version: number
  updated_at: string
}

export interface Denomination {
  id: string
  currency: string
  value_minor: number
  value_formatted: string
  label: string
  kind: 'note' | 'coin'
  valid_from: string
  valid_to: string
  sort_order: number
}

export interface CountLine {
  id?: string
  denomination_minor: number
  denomination_formatted?: string
  quantity: number
  subtotal_minor?: number
  subtotal_formatted?: string
}

export interface HandoffSignature {
  id: string
  signer_id: number
  signer_name: string
  kind: 'handover' | 'receiver'
  note: string
  signed_at: string
}

export interface CashCount {
  id: string
  shift_id: string
  count_type: 'closing' | 'spot_check'
  round_no: number
  cutoff_seq: number
  bag_seal_no: string
  status: 'draft' | 'submitted' | 'recount' | 'accepted'
  counted_by: number
  counted_by_name: string
  actual_minor: number
  actual_formatted: string
  expected_minor: number | null
  expected_formatted: string | null
  difference_minor: number | null
  difference_formatted: string | null
  sealed_at: string
  recount_reason: string
  recount_by_name: string
  lines: Array<CountLine>
  signatures: Array<HandoffSignature>
  version: number
  created_at: string
}

export interface ShiftAmendment {
  id: string
  current_shift_id: string
  amount_minor: number
  amount_formatted: string
  reason: string
  entry_id: string
  created_by_name: string
  created_at: string
}

export interface CashShift {
  id: string
  location_id: string
  location_code: string
  location_name: string
  site_name?: string
  currency: string
  business_date: string
  sequence: number
  shift_name: string
  opened_by: number
  opened_by_name: string
  prev_shift_id: string
  opening_minor: number
  opening_formatted: string
  opening_source: 'prev_handoff' | 'initial_float'
  cutoff_seq: number
  entries_count: number
  status: 'planned' | 'open' | 'counting' | 'awaiting_review' | 'closed' | 'cancelled'
  blind_hidden: boolean
  book_balance_minor?: number | null
  book_balance_formatted?: string | null
  closed_minor?: number | null
  closed_formatted?: string | null
  closed_at: string
  closed_by_name: string
  counts?: Array<CashCount>
  amendments?: Array<ShiftAmendment>
  version: number
  created_at: string
}

export interface CashEntry {
  id: string
  shift_id: string
  seq: number
  kind:
    | 'receipt'
    | 'refund'
    | 'cash_payout'
    | 'float_in'
    | 'safe_drop'
    | 'transfer_out'
    | 'transfer_in'
    | 'reversal'
    | 'adjustment'
    | 'amendment'
  amount_minor: number
  amount_formatted: string
  running_balance_minor: number
  running_balance_formatted: string
  currency: string
  source_system: string
  source_key: string
  reason: string
  voucher_no: string
  reverses_id: string
  approval_id: string
  posted_by: number
  posted_by_name: string
  posted_at: string
  business_date: string
}

export interface CashReversal {
  id: string
  original_entry_id: string
  shift_id: string
  location_id: string
  location_code: string
  amount_minor: number
  amount_formatted: string
  currency: string
  reason: string
  requester_id: number
  requester_name: string
  reviewer_id: number
  reviewer_name: string
  review_note: string
  status: 'pending' | 'approved' | 'rejected'
  reversal_entry_id: string
  version: number
  created_at: string
}

export interface CashDifference {
  id: string
  count_id: string
  shift_id: string
  location_id: string
  location_code: string
  location_name: string
  currency: string
  expected_minor: number
  expected_formatted: string
  actual_minor: number
  actual_formatted: string
  difference_minor: number
  difference_formatted: string
  reason: string
  evidence_note: string
  status:
    | 'open'
    | 'investigating'
    | 'approved_adjustment'
    | 'explained_no_adjustment'
    | 'resolved'
  version: number
  created_at: string
}

export interface CashAdjustment {
  id: string
  difference_id: string
  shift_id: string
  location_id: string
  location_code: string
  location_name: string
  currency: string
  amount_minor: number
  amount_formatted: string
  reason: string
  requester_id: number
  requester_name: string
  reviewer_id: number
  reviewer_name: string
  review_note: string
  status: 'pending' | 'approved' | 'rejected'
  entry_id: string
  version: number
  created_at: string
}

export interface TransferEvent {
  id: string
  kind: string
  amount_minor: number
  amount_formatted: string
  actor_id: number
  actor_name: string
  note: string
  evidence_ref: string
  created_at: string
}

export interface CashTransfer {
  id: string
  code: string
  source_location_id: string
  source_location_code: string
  source_location_name: string
  dest_location_id: string
  dest_location_code: string
  dest_location_name: string
  currency: string
  bag_seal_no: string
  sent_minor: number
  sent_formatted: string
  received_minor: number
  received_formatted: string
  returned_minor: number
  returned_formatted: string
  loss_minor: number
  loss_formatted: string
  outstanding_minor: number
  outstanding_formatted: string
  conserved: boolean
  status:
    | 'draft'
    | 'sent'
    | 'partially_received'
    | 'received'
    | 'returning'
    | 'returned'
    | 'disposition_pending'
    | 'closed'
  sender_id: number
  sender_name: string
  receiver_id: number
  receiver_name: string
  note: string
  events: Array<TransferEvent>
  version: number
  created_at: string
  updated_at: string
}

export interface CurrencyMetric {
  currency: string
  locations_count: number
  blind_hidden_locations: number
  on_hand_minor: number | null
  on_hand_formatted: string | null
  total_physical_minor: number | null
  total_physical_formatted: string | null
  in_transit_minor: number
  in_transit_formatted: string
  in_transit_count: number
  open_difference_minor: number
  open_difference_formatted: string
  open_difference_count: number
}

export interface CashMetrics {
  by_currency: Array<CurrencyMetric>
  cross_currency_netting: boolean
  active_shifts_count: number
  pending_adjustments_count: number
  pending_reversals_count: number
  in_transit_transfers_count: number
  as_of: string
}

export interface AuditEvent {
  id: string
  actor_id: number
  actor_name: string
  action: string
  target_type: string
  target_id: string
  reason: string
  source: string
  created_at: string
}

export interface CashSettings {
  general: {
    site_name?: string
    site_id?: string
    timezone?: string
    default_currency?: string
    allow_negative_balance?: boolean
    max_backdate_days?: number
    require_dual_sign?: boolean
    blind_count_enforced?: boolean
  }
  updated_at: string
}
