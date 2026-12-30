export type SealType =
  | 'company_seal'
  | 'contract_seal'
  | 'finance_seal'
  | 'invoice_seal'
  | 'legal_rep_seal'
  | 'hr_seal'
  | 'other'

export type SealMedium = 'physical' | 'electronic'
export type SealStatus = 'in_stock' | 'checked_out' | 'disabled'
export type RequestMode = 'onsite' | 'outing'
export type RequestStatus =
  | 'pending'
  | 'approved'
  | 'stamped'
  | 'checked_out'
  | 'archived'
  | 'rejected'

export type DocType =
  | 'contract'
  | 'bidding'
  | 'bank_tax'
  | 'business_license'
  | 'hr_cert'
  | 'other'

export type StampMethod = 'single' | 'perforation' | 'double_sided' | 'both'
export type ReturnCondition = 'intact' | 'damaged' | 'abnormal'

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

export interface SealRecord {
  id: string
  sealCode: string
  name: string
  sealType: SealType
  medium: SealMedium
  entityName: string
  keeperId: number
  keeperName: string
  keeperAvatar: string
  status: SealStatus
  allowOuting: boolean
  requireProof: boolean
  location: string
  currentRequestId: string
  currentBorrowerId: number
  currentBorrowerName: string
  currentBorrowerAvatar: string
  checkedOutAt: string
  expectedReturnAt: string
  disabledReason: string
  remark: string
  usageCount: number
  outingCount: number
  isOverdue: boolean
  overdueHours: number
  createdAt: string
  updatedAt: string
}

export interface SealSnapshot {
  id: string
  sealCode: string
  name: string
  sealType: SealType
  medium: SealMedium
  keeperId: number
  keeperName: string
  requireProof: boolean
}

export interface ApprovalStep {
  step: number
  roleLabel: string
  approverId: number
  approverName: string
  approverAvatar: string
  status: 'pending' | 'approved' | 'rejected'
  comment: string
  actedAt: string
}

export interface UploadedFileRecord {
  id: string
  requestId: string
  kind: 'draft' | 'proof'
  originalName: string
  mime: string
  sizeBytes: number
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface AuditLogRecord {
  id: string
  requestId: string
  usageNo: string
  sealId: string
  sealName: string
  action: string
  actorId: number
  actorName: string
  actorAvatar: string
  detail: string
  createdAt: string
}

export interface SealRequestRecord {
  id: string
  requestNo: string
  usageNo: string
  mode: RequestMode
  status: RequestStatus
  sealIds: Array<string>
  seals: Array<SealSnapshot>
  docTitle: string
  docType: DocType
  counterparty: string
  amount: number
  copies: number
  stampMethod: StampMethod
  projectId: number | null
  projectName: string
  reason: string
  expectedReturnAt: string
  outingLocation: string
  companionId: number
  companionName: string
  companionAvatar: string
  applicantId: number
  applicantName: string
  applicantAvatar: string
  department: string
  approvalSteps: Array<ApprovalStep>
  currentStepIndex: number
  currentApproverId: number
  currentApproverName: string
  draftFileIds: Array<string>
  proofFileIds: Array<string>
  draftFiles: Array<UploadedFileRecord>
  proofFiles: Array<UploadedFileRecord>
  requireProof: boolean
  stampedById: number
  stampedByName: string
  stampedAt: string
  returnedAt: string
  returnCondition: ReturnCondition | ''
  returnNote: string
  archivedAt: string
  rejectReason: string
  isOverdue: boolean
  overdueHours: number
  borrowedHours: number
  createdAt: string
  updatedAt: string
}

export interface DashboardKpi {
  pendingMyApprovalCount: number
  pendingStampCount: number
  checkedOutCount: number
  overdueOutingCount: number
  pendingProofCount: number
  monthArchivedCount: number
  totalRequests: number
  totalSeals: number
  inStockSeals: number
  disabledSeals: number
  badgeCount: number
}

export interface AlertSettings {
  defaultAlertDialogId: number
  defaultAlertDialogName: string
  overdueAlertEnabled: boolean
  notifyKeeperOnOverdue: boolean
  notifyBorrowerOnOverdue: boolean
  notifyGroupOnOverdue: boolean
  defaultLegalApproverId: number
  defaultLegalApproverName: string
  defaultLegalApproverAvatar: string
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc: string
}

export interface MeResponse {
  user: UserLite & { isAdmin: boolean }
  isAdmin: boolean
  isKeeper: boolean
  kpi: DashboardKpi
  settings: AlertSettings
  version: string
}
