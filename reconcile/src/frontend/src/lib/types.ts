export interface User {
  id: number
  nickname: string
  email: string
  avatar: string
  profession: string
  department_ids: number[]
  department_name: string
  is_system_admin: boolean
  roles: string[]
}

export interface MeResponse {
  user: User
  permissions: {
    can_import: boolean
    can_reconcile: boolean
    can_close: boolean
    can_manage: boolean
  }
  summary: {
    accounts: number
    open_items: number
    unmatched_lines: number
    claiming_lines: number
  }
  version: string
}

export interface DashboardStats {
  total_lines: number
  reconciled_lines: number
  unmatched_lines: number
  claiming_lines: number
  suspected_dup_lines: number
  internal_transfer_lines: number
  unmatched_in_cents: number
  unmatched_out_cents: number
  reconciled_cents: number
  total_adjustments_cents: number
  open_periods: number
  closed_periods: number
}

export interface Account {
  id: string
  entity_name: string
  name: string
  bank_name: string
  account_no_masked: string
  account_type: 'bank' | 'payment' | 'cash'
  currency: string
  minor_unit: number
  opening_balance_cents: number
  status: 'active' | 'archived'
  department_id: number
  version: number
  created_at: string
  updated_at: string
}

export interface MappingTemplate {
  id: string
  name: string
  source_type: 'bank' | 'payment' | 'open_items'
  skip_rows: number
  encoding: string
  amount_mode: 'dual_dc' | 'signed'
  date_format: string
  column_map: Record<string, string>
  clean_patterns: string[]
  is_system: boolean
  version: number
}

export interface StatementRun {
  id: string
  account_id: string
  account_name: string
  source_type: string
  file_name: string
  file_hash: string
  period_key: string
  encoding: string
  opening_balance_cents: number
  closing_balance_cents: number
  net_inflow_cents: number
  balance_check_ok: boolean
  balance_diff_cents: number
  total_rows: number
  inserted_rows: number
  skipped_rows: number
  error_rows: number
  suspected_dup_rows: number
  status: string
  created_by_name: string
  created_at: string
}

export interface BankLine {
  id: string
  account_id: string
  account_name: string
  account_no_masked: string
  statement_run_id: string
  period_key: string
  tx_date: string
  value_date: string
  bank_tx_no: string
  direction: 'in' | 'out'
  amount_cents: number
  currency: string
  counterparty: string
  counterparty_clean: string
  memo: string
  memo_clean: string
  business_ref: string
  status: 'pending' | 'suggested' | 'claiming' | 'partial' | 'reconciled' | 'locked'
  allocated_cents: number
  adjusted_cents: number
  remaining_cents: number
  suspected_duplicate: boolean
  suspected_dup_of: string
  is_internal_transfer: boolean
  transfer_pair_line_id: string
  assignee_id: number
  assignee_name: string
  assignee_avatar: string
  claim_note: string
  claimed_at: string
  claim_due_date: string
  task_id: number
  department_id: number
  carry_over_from_period: string
  aging_days: number
  version: number
  created_at: string
  updated_at: string
}

export interface OpenItem {
  id: string
  entity_name: string
  item_type: 'receivable' | 'payable' | 'refund' | 'expense'
  doc_no: string
  order_no: string
  source_system: string
  external_ref: string
  counterparty: string
  counterparty_clean: string
  tx_date: string
  due_date: string
  direction: 'in' | 'out'
  amount_cents: number
  currency: string
  allocated_cents: number
  remaining_cents: number
  status: 'open' | 'partial' | 'settled' | 'void'
  memo: string
  owner_id: number
  owner_name: string
  version: number
}

export interface Allocation {
  id: string
  bank_line_id: string
  open_item_id: string
  open_item_doc_no: string
  transfer_bank_line_id: string
  allocation_type: 'match' | 'internal_transfer' | 'reversal'
  signed_amount_cents: number
  currency: string
  parent_allocation_id: string
  is_reversed: boolean
  period_key: string
  note: string
  created_by_name: string
  created_at: string
}

export interface Adjustment {
  id: string
  bank_line_id: string
  category: 'bank_fee' | 'refund' | 'rounding' | 'fx_diff' | 'interest' | 'other'
  signed_amount_cents: number
  currency: string
  reason: string
  status: 'confirmed' | 'reversed'
  parent_adjustment_id: string
  period_key: string
  created_by_name: string
  created_at: string
}

export interface ScoreReason {
  factor: string
  points: number
  detail: string
}

export interface MatchCandidate {
  open_item_ids: string[]
  open_items: OpenItem[]
  match_type: string
  score: number
  reasons: ScoreReason[]
  sum_open_items_cents: number
  line_remaining_cents: number
  variance_cents: number
  suggested_adjustment_category?: string
  suggested_adjustment_cents?: number
  same_currency: boolean
}

export interface InternalTransferCandidate {
  pair_line_id: string
  pair_account_id: string
  pair_account_name: string
  pair_tx_date: string
  amount_cents: number
  currency: string
  memo: string
  score: number
}

export interface LineSuggestion {
  bank_line_id: string
  bank_line?: BankLine
  candidates: MatchCandidate[]
  transfer_candidates?: InternalTransferCandidate[]
  auto_confirmable: boolean
  ambiguous: boolean
  non_zero_variance: boolean
  combo_limit_reached: boolean
  block_reason?: string
}

export interface Rule {
  id: string
  name: string
  priority: number
  enabled: boolean
  rule_type: 'alias' | 'fee_extract' | 'ignore_noise' | 'internal_transfer' | 'date_window'
  match_field: 'counterparty' | 'memo' | 'bank_tx_no' | 'account'
  pattern: string
  target_value: string
  date_window_days: number
  fee_max_cents: number
}

export interface AgingBucket {
  label: string
  count: number
  amount_cents: number
}

export interface PeriodVariance {
  period: {
    id: string
    account_id: string
    account_name: string
    account_no_masked: string
    currency: string
    period_key: string
    status: 'open' | 'pending_review' | 'closed'
    opening_balance_cents: number
    expected_opening_cents: number
    statement_closing_cents: number
    book_closing_cents: number
    bank_in_transit_cents: number
    book_in_transit_cents: number
    variance_cents: number
    variance_note: string
    closed_by_name: string
    closed_at: string
    reviewed_by_name: string
    reviewed_at: string
    reopen_reason: string
    version: number
  }
  account: Account
  expected_opening_cents: number
  opening_diff_cents: number
  period_net_inflow_cents: number
  computed_closing_cents: number
  statement_diff_cents: number
  bank_in_transit_cents: number
  book_in_transit_cents: number
  adjusted_bank_cents: number
  adjusted_book_cents: number
  variance_cents: number
  can_close: boolean
  close_blockers: string[]
  unmatched_lines: BankLine[]
  claiming_aging: AgingBucket[]
  total_lines: number
  reconciled_lines: number
}

export interface ImportPreviewResult {
  file_hash: string
  detected_encoding: string
  detected_format: string
  headers: string[]
  resolved_columns: Record<string, string>
  total_rows: number
  valid_rows: number
  duplicate_file: boolean
  duplicate_tx_count: number
  suspected_dup_count: number
  error_rows: Array<{ row_num: number; message: string; raw?: string }>
  opening_balance_cents: number
  net_inflow_cents: number
  computed_closing_cents: number
  declared_closing_cents?: number
  balance_check_ok: boolean
  balance_diff_cents: number
  bank_rows?: Array<{
    row_num: number
    tx_date: string
    period_key: string
    bank_tx_no: string
    direction: 'in' | 'out'
    amount_cents: number
    counterparty: string
    counterparty_clean: string
    memo: string
    business_ref: string
    duplicate_tx_no: boolean
    suspected_duplicate: boolean
  }>
  open_item_rows?: Array<{
    row_num: number
    doc_no: string
    order_no: string
    item_type: string
    direction: 'in' | 'out'
    tx_date: string
    amount_cents: number
    currency: string
    counterparty: string
    duplicate_doc_no: boolean
  }>
  inferred_period_key: string
}

export interface AuditLog {
  id: string
  user_id: number
  user_name: string
  action: string
  entity_type: string
  entity_id: string
  before_json?: string
  after_json?: string
  reason: string
  created_at: string
}
