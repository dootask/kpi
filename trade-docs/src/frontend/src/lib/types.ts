export type DocType = 'CI' | 'PL' | 'SI' | 'PD'

export interface UserProfile {
  id: number
  nickname: string
  email?: string
  avatar?: string
  profession?: string
  department_ids: number[]
  department_name?: string
  is_system_admin: boolean
  roles: string[]
}

export interface MeResponse {
  user: UserProfile
  permissions: {
    can_manage_masters: boolean
    can_draft_shipment: boolean
    can_issue_or_share: boolean
    can_void: boolean
  }
  counters: {
    draft_shipments: number
    validation_failed: number
    issued_shipments: number
    active_share_grants: number
  }
}

export interface Department {
  id: number
  name: string
  parent_id: number
  level: number
  member_count: number
}

export interface Party {
  id: string
  party_type: 'shipper' | 'consignee' | 'notify' | 'forwarder'
  code: string
  name_en: string
  name_zh: string
  address_en: string
  address_zh: string
  country_code: string
  country_name: string
  contact_name: string
  phone: string
  email: string
  tax_id: string
  bank_info: string
  department_id: number
  is_active: boolean
  version: number
  created_at: string
  updated_at: string
}

export interface Goods {
  id: string
  sku: string
  name_en: string
  name_zh: string
  description_en: string
  hs_code: string
  origin_country: string
  unit: string
  default_currency: string
  default_unit_price: string
  internal_cost: string
  unit_net_weight_kg: string
  unit_gross_weight_kg: string
  carton_length_cm: string
  carton_width_cm: string
  carton_height_cm: string
  pcs_per_carton: number
  is_active: boolean
  version: number
}

export interface BoxTemplate {
  id: string
  code: string
  name: string
  length_cm: string
  width_cm: string
  height_cm: string
  tare_weight_kg: string
  max_gross_weight_kg: string
  package_type: string
  is_active: boolean
}

export interface SourceOrderLine {
  id: string
  order_id: string
  order_no?: string
  line_no: number
  goods_id: string
  sku: string
  name_en: string
  name_zh: string
  hs_code: string
  origin_country: string
  unit: string
  ordered_qty: string
  allocated_qty?: string
  remaining_qty?: string
  unit_price: string
  internal_cost: string
}

export interface SourceOrder {
  id: string
  order_no: string
  customer_name: string
  currency: string
  total_amount: string
  order_date: string
  internal_notes: string
  status: string
  lines: SourceOrderLine[]
}

export interface DocTemplate {
  id: string
  code: string
  name: string
  doc_type: string
  lang: string
  header_title: string
  footer_note: string
  show_logo: boolean
  columns: string[]
  custom_labels: Record<string, string>
  is_default: boolean
  is_active: boolean
  version: number
}

export interface ShipmentTotals {
  currency: string
  rounding_decimals: number
  total_amount: string
  amount_in_words: string
  total_invoiced_qty: string
  total_packed_qty: string
  total_packages: number
  mixed_carton_count: number
  total_net_weight_kg: string
  total_gross_weight_kg: string
  total_cbm: string
  total_cbm_4dp: string
  order_count: number
  sku_count: number
}

export interface DocOverrides {
  ci_currency?: string
  ci_incoterm?: string
  ci_consignee_name?: string
  pl_consignee_name?: string
  si_consignee_name?: string
  si_incoterm?: string
}

export interface Shipment {
  id: string
  shipment_no: string
  invoice_no: string
  packing_list_no: string
  si_no: string
  status: string
  shipper_id: string
  consignee_id: string
  notify_party_id: string
  department_id: number
  incoterm: string
  incoterm_version: string
  incoterm_place: string
  port_of_loading: string
  port_of_discharge: string
  final_destination: string
  destination_country: string
  transport_mode: string
  vessel_voyage: string
  container_no: string
  seal_no: string
  currency: string
  rounding_decimals: number
  payment_terms: string
  shipping_marks: string
  etd: string
  eta: string
  cutoff_date: string
  invoice_date: string
  reviewer_user_id: number
  owner_user_id: number
  internal_notes: string
  signature_label: string
  dirty_docs: string[]
  doc_overrides: DocOverrides
  current_revision: number
  template_id: string
  version: number
  created_at: string
  updated_at: string
  shipper_name?: string
  consignee_name?: string
  totals?: ShipmentTotals
  validation_error_count?: number
}

export interface SourceAllocation {
  id: string
  shipment_id: string
  order_id: string
  order_line_id: string
  order_no: string
  goods_id: string
  sku: string
  name_en: string
  name_zh: string
  hs_code: string
  origin_country: string
  unit: string
  allocated_qty: string
  unit_price: string
  line_amount?: string
  currency: string
  internal_cost?: string
  sort_order: number
}

export interface PackageLine {
  id?: string
  package_id?: string
  shipment_id?: string
  allocation_id: string
  sku: string
  name_en: string
  name_zh?: string
  hs_code: string
  qty: string
  unit: string
  net_weight_kg: string
}

export interface Package {
  id: string
  shipment_id: string
  carton_no_from: number
  carton_no_to: number
  package_count: number
  package_type: string
  pallet_no: string
  container_no: string
  seal_no: string
  length_cm: string
  width_cm: string
  height_cm: string
  tare_weight_kg: string
  net_weight_kg: string
  gross_weight_kg: string
  cbm?: string
  is_mixed?: boolean
  shipping_marks: string
  remarks: string
  lines: PackageLine[]
}

export interface ValidationIssue {
  code: string
  severity: 'error' | 'warning'
  field: string
  affected_docs: string[]
  message_en: string
  message_zh: string
  expected?: string
  actual?: string
  target_id?: string
}

export interface ValidationReport {
  valid: boolean
  error_count: number
  warning_count: number
  issues: ValidationIssue[]
  affected_docs: string[]
  checked_at: string
}

export interface DocVersionMeta {
  id: string
  shipment_id: string
  shipment_no?: string
  invoice_no?: string
  revision_no: number
  status: string
  reason: string
  issued_by: number
  issued_by_name: string
  issued_at: string
  voided_at?: string
  void_reason?: string
  snapshot_hash: string
  total_amount?: string
  currency?: string
  total_cbm?: string
}

export interface SnapshotParty {
  id: string
  code: string
  name_en: string
  name_zh: string
  address_en: string
  address_zh: string
  country_code: string
  country_name: string
  contact_name: string
  phone: string
  email: string
  tax_id: string
  bank_info: string
}

export interface SnapshotLine {
  order_no: string
  sku: string
  name_en: string
  name_zh: string
  hs_code: string
  origin_country: string
  unit: string
  qty: string
  unit_price: string
  line_amount: string
  currency: string
}

export interface SnapshotPackageLine {
  sku: string
  name_en: string
  name_zh: string
  hs_code: string
  qty: string
  unit: string
  net_weight_kg: string
}

export interface SnapshotPackage {
  carton_no_from: number
  carton_no_to: number
  package_count: number
  package_type: string
  pallet_no: string
  container_no: string
  seal_no: string
  length_cm: string
  width_cm: string
  height_cm: string
  tare_weight_kg: string
  net_weight_kg: string
  gross_weight_kg: string
  cbm: string
  is_mixed: boolean
  shipping_marks: string
  remarks: string
  lines: SnapshotPackageLine[]
}

export interface DocSnapshot {
  shipment_id: string
  shipment_no: string
  invoice_no: string
  packing_list_no: string
  si_no: string
  revision_no: number
  is_draft: boolean
  issued_at?: string
  issued_by_name?: string
  invoice_date: string
  etd: string
  eta: string
  cutoff_date: string
  incoterm: string
  incoterm_version: string
  incoterm_place: string
  port_of_loading: string
  port_of_discharge: string
  final_destination: string
  destination_country: string
  transport_mode: string
  vessel_voyage: string
  container_no: string
  seal_no: string
  currency: string
  rounding_decimals: number
  payment_terms: string
  shipping_marks: string
  signature_label: string
  shipper?: SnapshotParty | null
  consignee?: SnapshotParty | null
  notify_party?: SnapshotParty | null
  template_name: string
  template_lang: string
  template_header: string
  template_footer: string
  lines: SnapshotLine[]
  packages: SnapshotPackage[]
  totals: ShipmentTotals
  snapshot_hash?: string
}

export interface DocVersion extends DocVersionMeta {
  snapshot: DocSnapshot
}

export interface ShipmentDetail {
  shipment: Shipment
  shipper?: Party | null
  consignee?: Party | null
  notify_party?: Party | null
  template?: DocTemplate | null
  allocations: SourceAllocation[]
  packages: Package[]
  totals: ShipmentTotals
  validation: ValidationReport
  versions: DocVersionMeta[]
}

export interface DiffEntry {
  section: string
  field: string
  before: string
  after: string
}

export interface RevisionDiff {
  shipment_id: string
  from_label: string
  to_label: string
  from_rev: number
  to_rev: number
  changed: boolean
  changes: DiffEntry[]
}

export interface ShareGrant {
  id: string
  shipment_id: string
  shipment_no?: string
  doc_version_id: string
  revision_no: number
  token_prefix: string
  raw_token?: string
  label: string
  doc_types: DocType[]
  lang: string
  expires_at: string
  max_views: number
  view_count: number
  revoked_at?: string
  is_active: boolean
  created_by: number
  created_by_name: string
  created_at: string
}

export interface DispatchRecord {
  id: string
  shipment_id: string
  shipment_no?: string
  doc_version_id: string
  revision_no: number
  channel: string
  recipient_name: string
  recipient_email: string
  doc_types: string[]
  notes: string
  dispatched_by: number
  dispatched_by_name: string
  dispatched_at: string
}

export interface DashboardResponse {
  scope: {
    excluded_statuses: string[]
    currency_filter: string
    country_filter: string
  }
  kpis: {
    total_shipments: number
    issued_shipments: number
    draft_shipments: number
    validation_failed: number
    missing_doc_rate: string
    total_packages: number
    mixed_cartons: number
    total_cbm: string
    total_value_by_currency: Record<string, string>
    total_versions: number
    active_share_grants: number
  }
  by_country_currency: Array<{
    country: string
    currency: string
    shipment_count: number
    total_amount: string
    total_packages: number
    total_cbm: string
    issued_count: number
    error_count: number
  }>
  upcoming_deadlines: Array<{
    shipment_id: string
    shipment_no: string
    consignee_name: string
    destination_country: string
    status: string
    cutoff_date: string
    etd: string
    validation_errors: number
    total_amount: string
    currency: string
  }>
}

export interface ImportPreviewResult {
  target_type: string
  filename: string
  headers: string[]
  total_rows: number
  valid_rows: number
  error_rows: number
  formula_fixed: number
  rows: Array<{
    row_no: number
    action: 'create' | 'update' | 'error'
    key: string
    fields: Record<string, string>
    error?: string
  }>
}

export interface PublicSharePayload {
  label: string
  doc_types: DocType[]
  lang: string
  expires_at: string
  revision_no: number
  snapshot: DocSnapshot
}
