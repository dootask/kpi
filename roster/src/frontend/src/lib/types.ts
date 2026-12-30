export type EmployeeStatus = 'active' | 'probation' | 'resigning' | 'resigned'
export type EmploymentType =
  | 'full_time'
  | 'probation'
  | 'intern'
  | 'part_time'
  | 'outsource'
export type ContractType =
  | 'fixed_term'
  | 'open_ended'
  | 'internship'
  | 'labor_service'
export type ContractAlertTier =
  | 'expired'
  | 'urgent_15'
  | 'soon_30'
  | 'upcoming_60'
  | 'normal'
  | 'none'
export type ProbationAlertTier =
  | 'overdue'
  | 'urgent_7'
  | 'soon_15'
  | 'upcoming_30'
  | 'normal'
  | 'none'
export type CredentialAlertTier =
  | 'expired'
  | 'urgent_15'
  | 'soon_30'
  | 'upcoming_60'
  | 'normal'
  | 'none'
export type CredentialType =
  | 'id_card'
  | 'health_cert'
  | 'special_op'
  | 'qualification'
  | 'passport'
  | 'other'
export type CustomFieldType = 'text' | 'number' | 'date' | 'select'
export type MovementType =
  | 'regularization'
  | 'transfer'
  | 'promotion'
  | 'salary_adjust'
  | 'contract_renew'
  | 'resignation'
  | 'rehire'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DepartmentLite {
  id: number
  name: string
  parentId: number
  level: number
  memberCount: number
}

export interface MeResponse {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  companyName: string
  myEmployeeId: string | null
  contractExpiringCount: number
  probationAlertCount: number
  credentialAlertCount: number
  pendingReviewCount: number
  version: string
}

export interface DashboardData {
  totalEmployees: number
  totalActive: number
  activeRegular: number
  probationCount: number
  resigningCount: number
  resignedCount: number
  contractExpired: number
  contractExpiring15: number
  contractExpiring30: number
  contractExpiring60: number
  probationOverdue: number
  probationExpiring7: number
  probationExpiring15: number
  probationExpiring30: number
  credentialExpired: number
  credentialExpiring30: number
  credentialExpiring60: number
  pendingReviewCount: number
  upcomingBirthdays30: number
  upcomingAnniversaries30: number
  movementsCount: number
  departmentBreakdown: Array<{ name: string; count: number }>
  employmentTypeBreakdown: Array<{ type: string; count: number }>
  tenureBreakdown: Array<{ bucket: string; count: number }>
  educationBreakdown: Array<{ education: string; count: number }>
  avgTenureYears: number
  today: string
}

export interface Employee {
  id: string
  userid: number
  employeeNo: string
  name: string
  englishName: string
  avatar: string
  gender: string
  phone: string
  email: string
  departmentId: number
  departmentName: string
  position: string
  jobLevel: string
  managerId: string
  managerUserid: number
  managerName: string
  employmentType: EmploymentType
  status: EmployeeStatus
  hireDate: string
  probationEndDate: string
  regularDate: string
  resignDate: string
  contractStartDate: string
  contractEndDate: string
  contractType: ContractType
  contractCount: number
  birthday: string
  education: string
  school: string
  major: string
  idCardType: string
  idCardNo: string
  idCardMasked: string
  emergencyContactName: string
  emergencyContactRelation: string
  emergencyContactPhone: string
  workLocation: string
  monthlySalary: number | null
  customFields: Record<string, string>
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
  tenureYears: number
  tenureMonths: number
  tenureDays: number
  tenureLabelZh: string
  tenureLabelEn: string
  contractDaysLeft: number | null
  contractAlertTier: ContractAlertTier
  probationDaysLeft: number | null
  probationAlertTier: ProbationAlertTier
  birthdayDaysLeft: number | null
  anniversaryDaysLeft: number | null
  anniversaryYears: number
}

export interface Attachment {
  id: string
  employeeId: string
  category: string
  filename: string
  mime: string
  sizeBytes: number
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface Movement {
  id: string
  employeeId: string
  employeeNo: string
  employeeName: string
  movementType: MovementType
  effectiveDate: string
  beforeDepartment: string
  afterDepartment: string
  beforePosition: string
  afterPosition: string
  beforeLevel: string
  afterLevel: string
  beforeStatus: string
  afterStatus: string
  beforeSalary: number | null
  afterSalary: number | null
  reason: string
  operatorId: number
  operatorName: string
  createdAt: string
}

export interface EmployeeDetailResponse {
  employee: Employee
  movements: Array<Movement>
  attachments: Array<Attachment>
  certificates: Array<CertificateRecord>
  credentials: Array<EmployeeCredential>
  changeRequests: Array<ProfileChangeRequest>
  customFields: Array<CustomFieldDef>
}

export interface CustomFieldDef {
  id: string
  fieldKey: string
  label: string
  fieldType: CustomFieldType
  options: Array<string>
  required: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface EmployeeCredential {
  id: string
  employeeId: string
  credentialType: CredentialType | string
  credentialName: string
  credentialNo: string
  issuingAuthority: string
  issueDate: string
  expiryDate: string
  notes: string
  daysLeft: number | null
  alertTier: CredentialAlertTier
  createdAt: string
  updatedAt: string
}

export interface ProfileChangeRequest {
  id: string
  employeeId: string
  employeeNo: string
  employeeName: string
  departmentName: string
  submittedBy: number
  submittedByName: string
  changes: Record<string, string>
  before: Record<string, string>
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  reviewerId: number
  reviewerName: string
  reviewNote: string
  reviewedAt: string
  createdAt: string
}

export interface OrgTreeNode {
  id: string
  userid: number
  employeeNo: string
  name: string
  avatar: string
  departmentName: string
  position: string
  jobLevel: string
  status: EmployeeStatus
  employmentType: EmploymentType
  managerId: string
  managerName: string
  directReportsCount: number
  totalSubordinatesCount: number
  children: Array<OrgTreeNode>
}

export interface DepartmentTreeGroup {
  name: string
  count: number
  members: Array<{
    id: string
    userid: number
    employeeNo: string
    name: string
    avatar: string
    departmentName: string
    position: string
    jobLevel: string
    status: EmployeeStatus
    employmentType: EmploymentType
    managerName: string
  }>
}

export interface WorkforceAnalytics {
  totalActive: number
  avgTenureYears: number
  departmentBreakdown: Array<{ name: string; count: number }>
  tenureBreakdown: Array<{ bucket: string; count: number }>
  educationBreakdown: Array<{ education: string; count: number }>
  employmentTypeBreakdown: Array<{ type: string; count: number }>
}

export interface OrgTreeResponse {
  reportingTree: Array<OrgTreeNode>
  departmentTree: Array<DepartmentTreeGroup>
  analytics: WorkforceAnalytics
  today: string
}

export interface ProbationAlertItem {
  employeeId: string
  employeeNo: string
  name: string
  avatar: string
  departmentName: string
  position: string
  hireDate: string
  probationEndDate: string
  daysLeft: number
  tier: ProbationAlertTier
}

export interface ExpiringCredentialItem {
  id: string
  employeeId: string
  employeeNo: string
  employeeName: string
  departmentName: string
  credentialType: string
  credentialName: string
  credentialNo: string
  expiryDate: string
  daysLeft: number
  tier: CredentialAlertTier
}

export interface BatchImportResult {
  total: number
  created: number
  updated: number
  skipped: number
  failed: number
  errors: Array<{
    rowNumber: number
    employeeNo?: string
    name?: string
    reason: string
  }>
  results: Array<{
    rowNumber: number
    status: 'created' | 'updated' | 'skipped' | 'failed'
    employeeId?: string
    employeeNo?: string
    name?: string
    reason?: string
  }>
}

export interface CertificateTemplate {
  id: string
  code: string
  name: string
  title: string
  subtitle: string
  bodyTemplate: string
  footerNote: string
  isBuiltin: boolean
  sortOrder: number
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface CertificateRecord {
  id: string
  certNo: string
  templateId: string
  templateName: string
  employeeId: string
  employeeName: string
  employeeNo: string
  departmentName: string
  purpose: string
  renderedTitle: string
  renderedSubtitle: string
  renderedBody: string
  renderedFooter: string
  companyName: string
  issueDate: string
  issuedBy: number
  issuedByName: string
  createdAt: string
}

export interface CertificatePreviewResult {
  renderedTitle: string
  renderedSubtitle: string
  renderedBody: string
  renderedFooter: string
  companyName: string
  issueDate: string
  purpose: string
}

export interface CelebrationConfig {
  companyName: string
  groupDialogId: number
  groupName: string
  birthdayEnabled: boolean
  birthdayTemplate: string
  anniversaryEnabled: boolean
  anniversaryTemplate: string
  contractAlertEnabled: boolean
  contractAlertDays: Array<number>
  contractAlertRecipients: Array<number>
  sendHour: number
}

export interface UpcomingBirthday {
  employeeId: string
  userid: number
  name: string
  avatar: string
  departmentName: string
  position: string
  birthday: string
  daysLeft: number
}

export interface UpcomingAnniversary {
  employeeId: string
  userid: number
  name: string
  avatar: string
  departmentName: string
  position: string
  hireDate: string
  years: number
  daysLeft: number
}

export interface ExpiringContract {
  employeeId: string
  employeeNo: string
  name: string
  departmentName: string
  position: string
  contractEndDate: string
  contractType: string
  daysLeft: number
  tier: ContractAlertTier
}

export interface ReminderLog {
  id: string
  kind: string
  employeeId: string
  employeeName: string
  targetType: string
  targetId: number
  targetName: string
  message: string
  status: string
  sentAt: string
}

export interface CelebrationsResponse {
  config: CelebrationConfig
  upcomingBirthdays: Array<UpcomingBirthday>
  upcomingAnniversaries: Array<UpcomingAnniversary>
  expiringContracts: Array<ExpiringContract>
  probationAlerts: Array<ProbationAlertItem>
  expiringCredentials: Array<ExpiringCredentialItem>
  logs: Array<ReminderLog>
  today: string
}

export interface OrgSyncResult {
  departments: number
  fetchedUsers: number
  created: number
  updated: number
  skipped: number
}

export interface AlertScanResult {
  scannedEmployees: number
  contractAlerts: number
  probationAlerts: number
  credentialAlerts: number
  birthdayGreetings: number
  anniversaryGreetings: number
}
