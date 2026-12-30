export type VehicleType = 'mpv' | 'sedan' | 'suv' | 'van' | 'other'
export type FuelType = 'petrol' | 'ev' | 'hybrid' | 'diesel'
export type VehicleStatus = 'available' | 'in_use' | 'maintenance' | 'retired'
export type TripStatus =
  | 'pending'
  | 'approved'
  | 'in_use'
  | 'returned'
  | 'rejected'
  | 'cancelled'
export type VehicleCondition = 'normal' | 'minor_issue' | 'damaged'
export type CostRecordType =
  | 'fuel'
  | 'charge'
  | 'maintenance'
  | 'violation'
  | 'insurance'
  | 'other'
export type AlertKind =
  | 'inspection'
  | 'compulsory_insurance'
  | 'commercial_insurance'
  | 'maintenance_date'
  | 'maintenance_km'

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

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
}

export interface VehicleAlert {
  vehicleId: string
  plateNo: string
  vehicleLabel: string
  kind: AlertKind
  severity: 'critical' | 'warning'
  dueDate: string
  daysLeft: number | null
  currentKm: number
  thresholdKm: number
  kmLeft: number | null
  message: string
}

export interface Vehicle {
  id: string
  plateNo: string
  brand: string
  model: string
  vehicleType: VehicleType
  fuelType: FuelType
  seats: number
  color: string
  vin: string
  currentOdometer: number
  inspectionDueDate: string
  compulsoryInsuranceDue: string
  commercialInsuranceDue: string
  nextMaintenanceDate: string
  nextMaintenanceKm: number
  status: VehicleStatus
  notes: string
  alerts: Array<VehicleAlert>
  hasAlert: boolean
  createdAt: number
  updatedAt: number
}

export interface TripAttachment {
  id: string
  tripId: string
  stage: 'checkout' | 'return'
  filename: string
  mime: string
  sizeBytes: number
  uploadedBy: number
  createdAt: number
}

export interface TripRequest {
  id: string
  requestNo: string
  vehicleId: string
  plateNo: string
  vehicleBrand: string
  vehicleModel: string
  vehicleType: VehicleType
  vehicleStatus: VehicleStatus
  vehicleCurrentOdometer: number
  applicantId: number
  applicantName: string
  applicantAvatar: string
  department: string
  startAt: number
  endAt: number
  origin: string
  destination: string
  purpose: string
  passengers: number
  needDriver: boolean
  driverName: string
  projectId: number
  projectName: string
  status: TripStatus
  approverId: number
  approverName: string
  approvalNote: string
  approvedAt: number
  checkoutAt: number
  checkoutBy: number
  startOdometer: number
  checkoutNote: string
  returnAt: number
  returnBy: number
  endOdometer: number
  tripDistanceKm: number
  parkingFee: number
  tollFee: number
  fuelFee: number
  totalTripFee: number
  vehicleCondition: VehicleCondition
  returnNote: string
  createdAt: number
  updatedAt: number
  attachments?: Array<TripAttachment>
}

export interface CostRecord {
  id: string
  vehicleId: string
  plateNo: string
  vehicleBrand: string
  vehicleModel: string
  recordType: CostRecordType
  recordDate: string
  amount: number
  odometer: number
  energyQty: number
  vendor: string
  driverId: number
  driverName: string
  violationPoints: number
  tripId: string
  notes: string
  createdBy: number
  createdByName: string
  createdAt: number
  updatedAt: number
}

export interface VehicleMonthlyCost {
  vehicleId: string
  plateNo: string
  vehicleLabel: string
  vehicleType: VehicleType
  fuelType: FuelType
  currentOdometer: number
  month: string
  tripCount: number
  totalDistanceKm: number
  fuelCost: number
  maintenanceCost: number
  violationCost: number
  otherCost: number
  tripFeesCost: number
  totalCost: number
  costPer100Km: number
  violationPoints: number
}

export interface DashboardKpi {
  pendingApprovalCount: number
  inUseCount: number
  todayScheduledCount: number
  availableVehicles: number
  totalVehicles: number
  alertVehicleCount: number
  alertItemCount: number
  monthTotalCost: number
  monthDistanceKm: number
}

export interface FleetSettings {
  alertDialogId: number
  alertDialogName: string
  alertDaysBefore: number
  alertKmBefore: number
  lastAlertDigestDate: string
}

export interface MeResponse {
  user: UserLite & { isAdmin: boolean }
  isAdmin: boolean
  kpi: DashboardKpi
  settings: FleetSettings
  badgeCount: number
  version: string
}

export interface SignedDownload {
  token: string
  url: string
  filename: string
  mime?: string
  expiresInSeconds: number
}
