export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  roles: string[]
  depot_ids: number[]
  supervisor_depot_ids: number[]
  is_admin: boolean
  is_supervisor: boolean
  is_clerk: boolean
  is_finance: boolean
  is_staff: boolean
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DirectoryUser {
  userid: number
  nickname: string
  avatar: string
  department_id: number
  department_name: string
  phone_tail: string
  status: string
  updated_at: string
}

export interface DepartmentLite {
  id: number
  name: string
  parent_id: number
  level: number
  member_count: number
}

export interface Depot {
  id: number
  code: string
  name: string
  campus: string
  timezone: string
  photo_retention_days: number
  remind_hours: string
  max_code_failures: number
  cooldown_seconds: number
  group_dialog_id: number
  status: string
  created_at: string
  updated_at: string
}

export interface Shelf {
  id: number
  depot_id: number
  depot_name: string
  code: string
  zone: string
  rack_type: 'standard' | 'cold' | 'valuable' | 'quarantine'
  capacity: number
  occupied: number
  status: string
}

export interface RoleBinding {
  id: number
  userid: number
  nickname: string
  role: 'admin' | 'supervisor' | 'clerk' | 'finance'
  depot_id: number
  depot_name: string
  created_at: string
}

export interface PackageUnit {
  id: string
  parcel_id: string
  unit_index: number
  unit_code: string
  shelf_id: number
  shelf_code: string
  status: 'stored' | 'picked' | 'quarantined' | 'returned' | 'disputed' | 'voided'
  picked_by: number
  picked_by_name: string
  picked_at: string
  signature_note: string
}

export interface Parcel {
  id: string
  parcel_no: string
  depot_id: number
  depot_name: string
  carrier: string
  tracking_no: string
  tracking_no_masked: string
  unit_count: number
  picked_unit_count: number
  remaining_unit_count: number
  recipient_userid: number
  recipient_name: string
  recipient_dept: string
  recipient_tail: string
  shelf_id: number
  shelf_code: string
  status:
    | 'unclaimed'
    | 'ready'
    | 'partial_picked'
    | 'picked'
    | 'quarantined'
    | 'returned'
    | 'disputed'
    | 'voided'
  is_cold: boolean
  is_valuable: boolean
  is_damaged: boolean
  damage_confirmed: boolean
  dispute_frozen: boolean
  batch_no: string
  pickup_code: string | null
  pickup_code_version: number
  code_expires_at: string
  notes: string
  arrived_at: string
  notified_at: string
  returned_receipt_no: string
  created_by: number
  version: number
  created_at: string
  updated_at: string
}

export interface CustodyEvent {
  id: string
  parcel_id: string
  unit_id: string
  depot_id: number
  event_type: string
  actor_userid: number
  actor_name: string
  from_status: string
  to_status: string
  detail: string
  created_at: string
}

export interface PickupGrant {
  id: string
  parcel_id: string
  parcel_no: string
  depot_id: number
  depot_name: string
  grantor_userid: number
  grantor_name: string
  delegate_userid: number
  delegate_name: string
  share_token: string
  short_code: string
  status: 'active' | 'used' | 'revoked' | 'expired'
  expires_at: string
  used_at: string
  revoked_at: string
  revoke_reason: string
  created_at: string
}

export interface ParcelPhoto {
  id: string
  parcel_id: string
  depot_id: number
  kind: string
  filename: string
  mime: string
  size_bytes: number
  retain_until: string
  uploaded_by: number
  created_at: string
}

export interface ParcelDetail {
  parcel: Parcel
  units: PackageUnit[]
  events: CustodyEvent[]
  grants: PickupGrant[]
  photos: ParcelPhoto[]
}

export interface Dispute {
  id: string
  parcel_id: string
  parcel_no: string
  depot_id: number
  depot_name: string
  opened_by: number
  opened_by_name: string
  reason: string
  status: 'open' | 'witnessed_return' | 'resolved'
  witness_userid: number
  witness_name: string
  resolution_note: string
  reissued_code: string
  task_id: number
  created_at: string
  resolved_at: string
}

export interface OutboundShipment {
  id: string
  shipment_no: string
  depot_id: number
  depot_name: string
  sender_userid: number
  sender_name: string
  department_id: number
  department_name: string
  recipient_name: string
  recipient_phone_tail: string
  destination: string
  carrier: string
  tracking_no: string
  weight_kg: number
  fee_cents: number
  currency: string
  cost_center: string
  status:
    | 'requested'
    | 'received_at_desk'
    | 'handed_to_carrier'
    | 'completed'
    | 'cancelled'
  notes: string
  handed_at: string
  created_at: string
  updated_at: string
}

export interface CostAllocationRow {
  department_name: string
  cost_center: string
  shipment_count: number
  total_fee_cents: number
  total_weight_kg: number
}

export interface InventoryCount {
  id: string
  count_no: string
  depot_id: number
  depot_name: string
  shift_name: string
  shelf_id: number
  shelf_code: string
  status: 'in_progress' | 'completed'
  started_by: number
  started_by_name: string
  handover_to: number
  handover_to_name: string
  handover_note: string
  expected_total: number
  scanned_total: number
  auto_reconciled_total: number
  missing_total: number
  extra_total: number
  started_at: string
  completed_at: string
}

export interface InventoryCountItem {
  id: string
  count_id: string
  parcel_id: string
  parcel_no: string
  tracking_no: string
  unit_id: string
  unit_code: string
  expected_shelf_code: string
  scanned_shelf_code: string
  result: 'pending' | 'matched' | 'auto_reconciled' | 'missing' | 'misplaced' | 'extra'
  note: string
  scanned_at: string
}

export interface DashboardStats {
  my_pending_count: number
  ready_count: number
  partial_count: number
  unclaimed_count: number
  quarantined_count: number
  cold_active_count: number
  overdue_24h_count: number
  overdue_72h_count: number
  open_disputes_count: number
  outbound_pending_count: number
  outbound_total_fee_cents: number
}

export interface AuditLog {
  id: string
  depot_id: number
  actor_userid: number
  actor_name: string
  action: string
  target_type: string
  target_id: string
  before_state: string
  after_state: string
  reason: string
  created_at: string
}

export interface PublicGrantVoucher {
  valid: boolean
  status: string
  depot_name?: string
  campus?: string
  parcel_no_masked?: string
  tracking_no_masked?: string
  carrier?: string
  remaining_units?: number
  is_cold?: boolean
  expires_at?: string
  short_code?: string | null
  message?: string
}
