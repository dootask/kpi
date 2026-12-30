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
  supplier_scope?: string
  factory_scope?: string
}

export interface MeResponse {
  user: User
  permissions: {
    can_manage_config: boolean
    can_approve_recall: boolean
    can_transform: boolean
    can_operate_lots: boolean
    is_supplier_only: boolean
  }
  summary: {
    total_lots: number
    alert_lots: number
    active_recalls: number
    conflict_sources: number
  }
  timezone: string
  version: string
}

export interface Lot {
  id: string
  lot_no: string
  scope: string
  lot_type: string
  item_code: string
  item_name: string
  spec: string
  supplier_name: string
  factory_name: string
  mfg_date: string
  expiry_date: string
  uom: string
  precision: number
  opening_qty: number
  received_qty: number
  produced_qty: number
  returned_qty: number
  consumed_qty: number
  shipped_qty: number
  scrapped_qty: number
  closing_qty: number
  status: string
  data_quality: 'complete' | 'incomplete' | 'conflict'
  incomplete_reason: string
  source_system: string
  external_id: string
  source_version: string
  parent_lot_id: string
  quarantine_reason: string
  version: number
  created_by: number
  created_by_name: string
  created_at: string
  updated_at: string
  serial_count?: number
  missing_serials?: number
  conserved: boolean
}

export interface Serial {
  id: string
  serial_no: string
  lot_id: string
  lot_no?: string
  pack_unit_id: string
  pack_no?: string
  shipment_id: string
  shipment_no?: string
  status: string
  missing: boolean
  notes: string
  created_at: string
  updated_at: string
}

export interface PackUnit {
  id: string
  pack_no: string
  pack_type: string
  lot_id: string
  lot_no?: string
  serial_count: number
  expected_count: number
  missing_count: number
  status: string
  created_at: string
  updated_at: string
}

export interface ConsumptionEdge {
  id: string
  transform_id: string
  edge_type: string
  input_lot_id: string
  input_lot_no?: string
  output_lot_id: string
  output_lot_no?: string
  work_order_no: string
  process_step: string
  qty: number
  uom: string
  is_rework: boolean
  cycle_detected?: boolean
  source_system: string
  external_id: string
  source_version: string
  occurred_at: string
  operator_id: number
  operator_name: string
  notes: string
  created_at: string
}

export interface TransformItem {
  lot_id: string
  lot_no: string
  qty: number
  uom: string
}

export interface Transformation {
  id: string
  transform_no: string
  transform_type: string
  vendor_name: string
  work_order_no: string
  inputs: TransformItem[]
  outputs: TransformItem[]
  scrap_qty: number
  uom: string
  is_rework: boolean
  source_system: string
  external_id: string
  source_version: string
  occurred_at: string
  actor_id: number
  actor_name: string
  notes: string
  created_at: string
}

export interface Shipment {
  id: string
  shipment_no: string
  sales_order_no: string
  customer_name: string
  customer_code: string
  destination: string
  carrier_ref: string
  shipped_at: string
  lot_id: string
  lot_no?: string
  item_code?: string
  item_name?: string
  qty: number
  uom: string
  serial_count: number
  serial_sample?: string[]
  status: string
  source_system: string
  external_id: string
  source_version: string
  created_by: number
  created_by_name: string
  created_at: string
}

export interface LotEvent {
  id: string
  event_no: string
  lot_id: string
  lot_no?: string
  event_type: string
  direction: string
  qty_delta: number
  uom: string
  ref_type: string
  ref_id: string
  is_rework: boolean
  actor_id: number
  actor_name: string
  occurred_at: string
  reason: string
  before_json: string
  after_json: string
  request_id: string
  created_at: string
}

export interface TraceNode {
  lot_id: string
  lot_no: string
  lot_type: string
  item_code: string
  item_name: string
  supplier_name: string
  factory_name: string
  status: string
  uom: string
  closing_qty: number
  shipped_qty: number
  produced_qty: number
  received_qty: number
  depth: number
  data_quality: 'complete' | 'incomplete' | 'conflict'
  incomplete_reason: string
  source_system: string
  serial_count: number
  missing_serials: number
}

export interface IncompleteWarning {
  severity: string
  code: string
  lot_id?: string
  lot_no?: string
  message: string
}

export interface TraceResult {
  root_lot: TraceNode
  matched_serial?: string
  direction: 'upstream' | 'downstream'
  as_of: string
  computed_at: string
  max_depth: number
  depth_truncated: boolean
  rework_cycles_found: number
  page: number
  page_size: number
  total_nodes: number
  nodes: TraceNode[]
  edges: ConsumptionEdge[]
  shipments: Shipment[]
  total_shipped_qty: number
  total_shipped_orders: number
  total_wip_qty: number
  total_finished_qty: number
  suppliers: string[]
  customers: string[]
  data_sources: string[]
  incomplete_warnings: IncompleteWarning[]
}

export interface TraceSnapshot {
  id: string
  snapshot_no: string
  root_lot_id: string
  root_lot_no: string
  direction: string
  as_of: string
  max_depth: number
  computed_at: string
  node_count: number
  edge_count: number
  shipped_units: number
  affected_customers: number
  incomplete_warnings: IncompleteWarning[]
  data_sources: string[]
  result?: TraceResult
  sha256: string
  created_by: number
  created_by_name: string
  created_at: string
}

export interface RecallEvidence {
  evidence_type: string
  ref_id: string
  ref_no: string
  lot_id: string
  lot_no: string
  sales_order_no?: string
  customer_name?: string
  qty: number
  uom: string
  occurred_at: string
  path_lot_nos: string[]
  serial_range?: string
  summary: string
}

export interface RecallImpact {
  root_lot_no: string
  as_of: string
  computed_at: string
  affected_lots_count: number
  affected_wip_qty: number
  affected_fg_qty: number
  affected_shipped_qty: number
  affected_serials: number
  affected_customers: number
  affected_lots: TraceNode[]
  affected_shipments: Shipment[]
  evidence_chain: RecallEvidence[]
  data_sources: string[]
  incomplete_warnings: IncompleteWarning[]
  masked: boolean
}

export interface RecallCase {
  id: string
  recall_no: string
  title: string
  reason: string
  severity: 'S1' | 'S2' | 'S3'
  mode: 'sandbox' | 'formal'
  status: 'draft' | 'assessed' | 'approved' | 'executing' | 'closed'
  root_lot_id: string
  root_lot_no: string
  as_of: string
  affected_lots_count: number
  affected_wip_qty: number
  affected_fg_qty: number
  affected_shipped_qty: number
  affected_serials_count: number
  affected_customers_count: number
  notice_draft: string
  incomplete_warnings: IncompleteWarning[]
  created_by: number
  created_by_name: string
  assessed_by: number
  assessed_by_name: string
  assessed_at: string
  approved_by: number
  approved_by_name: string
  approved_at: string
  approval_note: string
  executed_at: string
  closed_at: string
  close_reason: string
  version: number
  created_at: string
  updated_at: string
  impact?: RecallImpact
}

export interface SourceRecord {
  id: string
  source_system: string
  external_id: string
  source_version: string
  priority: number
  entity_type: string
  entity_id: string
  lot_no: string
  payload_hash: string
  payload_json: string
  status: 'applied' | 'duplicate_ignored' | 'conflict' | 'resolved'
  conflict_reason: string
  resolution_note: string
  resolved_by: number
  resolved_by_name: string
  resolved_at: string
  created_at: string
}

export interface Attachment {
  id: string
  entity_type: string
  entity_id: string
  file_name: string
  mime_type: string
  size_bytes: number
  sha256: string
  uploaded_by: number
  uploaded_by_name: string
  created_at: string
}

export interface OutboxEvent {
  id: string
  topic: string
  aggregate_type: string
  aggregate_id: string
  payload_json: string
  status: string
  attempts: number
  last_error: string
  created_at: string
  updated_at: string
}

export interface DashboardResponse {
  kpi: {
    total_lots: number
    active_lots: number
    quarantined_lots: number
    incomplete_lots: number
    conflict_lots: number
    total_serials: number
    missing_serials: number
    shipped_orders: number
    total_shipped_qty: number
    rework_edges: number
    snapshots_count: number
    active_recalls: number
    conflict_sources: number
  }
  by_type: Array<{ lot_type: string; count: number }>
  recent_events: LotEvent[]
  timezone: string
  computed_at: string
}

export interface LotDetailResponse {
  lot: Lot
  serials: Serial[]
  pack_units: PackUnit[]
  upstream_edges: ConsumptionEdge[]
  downstream_edges: ConsumptionEdge[]
  shipments: Shipment[]
  events: LotEvent[]
  sources: SourceRecord[]
  attachments: Attachment[]
}

export interface RoleBinding {
  user_id: number
  user_name: string
  roles: string[]
  supplier_scope: string
  factory_scope: string
  updated_at: string
}

export interface LotImportRow {
  row_num: number
  lot_no: string
  lot_type: string
  item_code: string
  item_name: string
  spec: string
  supplier_name: string
  factory_name: string
  mfg_date: string
  uom: string
  precision: number
  qty: number
  source_system: string
  external_id: string
  source_version: string
  data_quality: string
  incomplete_reason: string
  status: 'valid' | 'duplicate' | 'error'
  error?: string
}

export interface ImportPreviewResult {
  total_rows: number
  valid_count: number
  duplicate_count: number
  error_count: number
  rows: LotImportRow[]
  error_csv_text?: string
}
