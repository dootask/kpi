export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface GroupLite {
  dialogId: number
  name: string
}

export interface DepartmentLite {
  id: number
  name: string
  parent_id?: number
}

export interface RoleBinding {
  id: string
  userid: number
  userName: string
  role: 'admin' | 'site_admin' | 'vendor' | 'pickup_staff' | 'dept_agent' | 'finance' | 'employee'
  scopeType: 'global' | 'site' | 'vendor' | 'department'
  scopeId: string
  scopeName: string
  createdAt: number
}

export interface PickupPoint {
  id: string
  name: string
  location: string
}

export interface CalendarException {
  date: string
  kind: 'holiday' | 'workday' | 'vendor_rest'
  vendorId?: string
  note: string
}

export interface SiteRecord {
  id: string
  name: string
  timezone: string
  tzOffsetMinutes: number
  pickupPoints: PickupPoint[]
  calendarExceptions: CalendarException[]
  defaultGroupDialogId: number
  defaultGroupName: string
  active: boolean
}

export interface VendorRecord {
  id: string
  name: string
  contactName: string
  contactPhone: string
  contactUserid: number
  restDays: number[]
  active: boolean
}

export interface MenuItemRecord {
  id: string
  slotId: string
  vendorId: string
  vendorName: string
  name: string
  category: 'set_meal' | 'light' | 'noodle' | 'vegetarian' | 'drink' | string
  description: string
  priceCents: number
  imageUrl: string
  allergens: string[]
  options: string[]
  stockLimit: number
  reservedQty: number
  remainingQty: number // -1 means unlimited
  sharedQuotaGroup: string
  sharedQuotaLimit: number
  substituteItemId: string
  soldOutStatus: 'available' | 'sold_out' | 'substituted' | string
  active: boolean
  sortOrder: number
}

export interface MealSlotRecord {
  id: string
  siteId: string
  siteName: string
  serviceDate: string
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'supper' | string
  title: string
  cutoffAt: number
  cutoffIso: string
  pickupStart: string
  pickupEnd: string
  crossDay: boolean
  status: 'open' | 'locked' | 'preparing' | 'ready' | 'completed' | 'halted' | string
  haltedReason: string
  lockedAt: number
  version: number
  items: MenuItemRecord[]
}

export interface PortionRecord {
  id: string
  orderId: string
  slotId: string
  menuItemId: string
  vendorId: string
  itemName: string
  vendorName: string
  optionSelected: string
  unitPriceCents: number
  subsidyCents: number
  selfPayCents: number
  status: 'ordered' | 'locked' | 'ready' | 'picked' | 'unclaimed' | 'cancelled' | 'refunded' | string
  substituteConsent: 'none' | 'pending' | 'accepted' | 'rejected' | string
  pickedAt: number
  pickedByUserid: number
  pickedByName: string
  verifierUserid: number
  verifierName: string
}

export interface OrderRecord {
  id: string
  orderNo: string
  slotId: string
  siteId: string
  siteName: string
  serviceDate: string
  mealType: string
  slotTitle: string
  slotStatus: string
  cutoffAt: number
  pickupPointId: string
  pickupPointName: string
  orderedByUserid: number
  orderedByName: string
  ownerUserid: number
  ownerName: string
  ownerDeptId: number
  ownerDeptName: string
  payerType: 'employee' | 'department' | 'company_guest' | string
  isProxy: boolean
  guestName: string
  totalPriceCents: number
  subsidyCents: number
  selfPayCents: number
  status: 'active' | 'locked' | 'ready' | 'partial_picked' | 'picked' | 'unclaimed' | 'cancelled' | 'halted_refunded' | string
  pickupCode: string
  delegateUserid: number
  delegateName: string
  note: string
  version: number
  createdAt: number
  updatedAt: number
  portions: PortionRecord[]
}

export interface OrderPreviewResult {
  slotId: string
  totalPriceCents: number
  subsidyPolicyName: string
  policyLimitCents: number
  usedSubsidyCents: number
  availableSubsidyCents: number
  subsidyCents: number
  selfPayCents: number
  remainingAfterCents: number
  cutoffPassed: boolean
  canSubmit: boolean
  warning: string
}

export interface SubsidyPolicyRecord {
  id: string
  name: string
  scopeType: 'user' | 'department' | 'site' | 'global' | string
  scopeId: string
  scopeName: string
  periodType: 'daily' | 'per_meal' | string
  mealTypes: string[]
  amountCents: number
  effectiveFrom: string
  effectiveTo: string
  active: boolean
}

export interface SubsidyEntryRecord {
  id: string
  userid: number
  userName: string
  deptId: number
  serviceDate: string
  slotId: string
  orderId: string
  entryType: 'reserve' | 'settle' | 'refund' | 'adjust' | string
  amountCents: number
  reason: string
  operatorUserid: number
  createdAt: number
}

export interface BatchSnapshotRow {
  pickupPointName: string
  itemName: string
  optionSelected: string
  qty: number
  amountCents: number
}

export interface VendorBatchRecord {
  id: string
  batchNo: string
  slotId: string
  siteId: string
  siteName: string
  serviceDate: string
  mealType: string
  vendorId: string
  vendorName: string
  batchType: 'initial' | 'supplement' | 'reduction' | string
  status: 'snapshot' | 'confirmed' | 'ready' | 'completed' | 'halted' | string
  totalPortions: number
  totalAmountCents: number
  snapshot: BatchSnapshotRow[]
  confirmedAt: number
  confirmedBy: string
  shareExpiresAt: number
  shareRevoked: boolean
  hasActiveShare: boolean
  note: string
  createdAt: number
  updatedAt: number
}

export interface ReminderPref {
  userid: number
  dndEnabled: boolean
  dndStart: string
  dndEnd: string
  notifyOpen: boolean
  notifyCutoff: boolean
  notifyReady: boolean
}

export interface MePayload {
  user: UserLite & { isAdmin: boolean }
  roles: RoleBinding[]
  capabilities: {
    isAdmin: boolean
    canManageCatering: boolean
    canVerifyPickup: boolean
    canViewSettlement: boolean
    canProxyOrder: boolean
    vendorIds: string[]
  }
  sites: SiteRecord[]
  reminderPref: ReminderPref
  today: string
  serverTimeMs: number
}

export interface SettlementVendorRow {
  vendorId: string
  vendorName: string
  orderedQty: number
  pickedQty: number
  unclaimedQty: number
  wasteRatePct: number
  totalCents: number
  subsidyCents: number
  selfPayCents: number
}

export interface SettlementEmployeeRow {
  userid: number
  name: string
  deptName: string
  payerType: string
  orderedQty: number
  pickedQty: number
  unclaimedQty: number
  wasteRatePct: number
  totalCents: number
  subsidyCents: number
  selfPayCents: number
}

export interface SettlementSummary {
  fromDate: string
  toDate: string
  excludedStatuses: string[]
  kpi: {
    orderedQty: number
    pickedQty: number
    unclaimedQty: number
    wasteRatePct: number
    totalCents: number
    subsidyCents: number
    selfPayCents: number
  }
  byVendor: SettlementVendorRow[]
  byEmployee: SettlementEmployeeRow[]
}

export interface AuditLogRecord {
  id: string
  actorUserid: number
  actorName: string
  action: string
  entityType: string
  entityId: string
  reason: string
  createdAt: number
}
