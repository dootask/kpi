export type VisitStatus =
  | 'pending'
  | 'approved'
  | 'checked_in'
  | 'checked_out'
  | 'rejected'
  | 'cancelled'

export type VisitSource = 'invite' | 'public' | 'kiosk'

export type BlacklistMatchType = 'phone' | 'name' | 'id_no' | 'company'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
  isReception: boolean
}

export interface PublicHostItem {
  userid: number
  nickname: string
  dept: string
}

export interface VisitorSettings {
  publicRegisterEnabled: boolean
  publicRequireApproval: boolean
  defaultRequireNda: boolean
  defaultLocation: string
  ndaTitle: string
  ndaContent: string
  ndaVersion: string
  kioskEnabled: boolean
  kioskAutoApprove: boolean
  overstayEnabled: boolean
  overstayMaxHours: number
  overstayCutoffTime: string
}

export interface DashboardStats {
  inHouseToday: number
  expectedToday: number
  pendingApproval: number
  totalVisits: number
  checkedOutToday: number
  blacklistHits: number
  frequentCount: number
  blacklistRuleCount: number
  overstayCount: number
  parkingTotal: number
  parkingOccupied: number
  parkingAvailable: number
}

export interface VisitCompanion {
  id: string
  visitId?: string
  name: string
  phone: string
  phoneMasked?: string
  idNo?: string
  status: 'expected' | 'checked_in' | 'checked_out'
  checkedInAt: string | null
  checkedOutAt: string | null
  createdAt?: string
}

export interface CompanionDraft {
  name: string
  phone: string
  idNo: string
}

export interface ParkingSpot {
  id: string
  zone: string
  code: string
  label: string
  status: 'available' | 'occupied' | 'disabled'
  currentVisitId: string
  currentPlate: string
  currentVisitorName: string
  assignedAt: string | null
  updatedAt: string
}

export interface ParkingSummary {
  total: number
  occupied: number
  available: number
  disabled: number
}

export interface VisitRecord {
  id: string
  passToken: string
  passCode: string
  source: VisitSource
  status: VisitStatus
  visitorName: string
  visitorPhone: string
  visitorCompany: string
  visitorIdNo: string
  purpose: string
  expectedAt: string
  expectedEndAt: string
  companionCount: number
  companions: Array<VisitCompanion>
  plateNumber: string
  parkingSpotId: string
  parkingSpotCode: string
  belongings: string
  receptionLocation: string
  hostUserid: number
  hostName: string
  hostDept: string
  createdBy: number
  createdByName: string
  approvedBy: number | null
  approvedByName: string
  approvedAt: string | null
  rejectReason: string
  requireNda: boolean
  ndaSigned: boolean
  ndaSignedAt: string | null
  ndaSignerName: string
  ndaSignatureData: string
  hasNdaSignature?: boolean
  ndaVersion: string
  checkedInAt: string | null
  checkedInBy: number | null
  checkedInByName: string
  checkedOutAt: string | null
  checkedOutBy: number | null
  checkedOutByName: string
  arrivalNotified: boolean
  arrivalNotifiedAt: string | null
  arrivalNotifyStatus: string
  isOverstay: boolean
  stayMinutes: number
  overstayReason: string
  overstayAlertedAt: string | null
  overstayAlertCount: number
  notes: string
  createdAt: string
  updatedAt: string
}

export interface PublicVisitPass {
  id: string
  passToken: string
  passCode: string
  status: VisitStatus
  visitorName: string
  visitorPhoneMasked: string
  visitorCompany: string
  purpose: string
  expectedAt: string
  expectedEndAt: string
  companionCount: number
  companions: Array<{
    id: string
    name: string
    phoneMasked: string
    status: string
    checkedInAt: string | null
    checkedOutAt: string | null
  }>
  plateNumber: string
  parkingSpotCode: string
  belongings: string
  receptionLocation: string
  hostName: string
  hostDept: string
  rejectReason: string
  requireNda: boolean
  ndaSigned: boolean
  ndaSignedAt: string | null
  ndaSignerName: string
  ndaSignatureData: string
  ndaTitle: string
  ndaContent: string
  ndaVersion: string
  checkedInAt: string | null
  checkedOutAt: string | null
  createdAt: string
}

export interface FrequentVisitor {
  id: string
  ownerUserid: number
  isShared: boolean
  visitorName: string
  visitorPhone: string
  visitorCompany: string
  visitorIdNo: string
  plateNumber: string
  defaultPurpose: string
  visitCount: number
  lastVisitAt: string | null
  notes: string
  createdAt: string
  updatedAt: string
}

export interface BlacklistRule {
  id: string
  matchType: BlacklistMatchType
  matchValue: string
  reason: string
  active: boolean
  hitCount: number
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface BlacklistLog {
  id: string
  ruleId: string
  matchType: BlacklistMatchType
  matchValue: string
  stage: 'invite' | 'public_register' | 'checkin' | 'kiosk'
  visitorName: string
  visitorPhone: string
  visitorCompany: string
  visitorIdNo: string
  operatorName: string
  reason: string
  createdAt: string
}

export interface CheckinMatchItem {
  visit: VisitRecord
  blacklisted: boolean
  blacklistReason: string
}

export interface DailyTrendPoint {
  date: string
  label: string
  total: number
  guestTotal: number
  inviteCount: number
  publicCount: number
  kioskCount: number
}

export interface TopCompanyItem {
  company: string
  visitCount: number
  guestCount: number
}

export interface AnalyticsReport {
  days: number
  totalVisits: number
  totalGuests: number
  dailyTrend: Array<DailyTrendPoint>
  topCompanies: Array<TopCompanyItem>
  ndaStats: {
    requiredCount: number
    signedCount: number
    rate: number
  }
  stayStats: {
    completedCount: number
    avgStayMinutes: number
    overstayCount: number
    overstayRate: number
  }
  sourceBreakdown: {
    invite: number
    public: number
    kiosk: number
  }
  parkingStats: {
    total: number
    occupied: number
    available: number
    disabled: number
    occupancyRate: number
    spots: Array<ParkingSpot>
  }
}
