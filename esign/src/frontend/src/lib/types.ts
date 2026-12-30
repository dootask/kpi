export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface UserContext {
  userId: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  roles: string[]
}

export interface DashboardStats {
  pendingMySign: number
  pendingSealGrants: number
  sentInProgress: number
  completedTotal: number
  declinedOrVoided: number
  templatesActive: number
  completionRatePct: number
}

export interface MeResponse {
  user: UserContext
  stats: DashboardStats
  orgName: string
  maxUploadMb: number
  activeKeyId: string
  signingEnabled: boolean
}

export interface PageMeta {
  page: number
  mediaBox: { llx: number; lly: number; urx: number; ury: number }
  cropBox: { llx: number; lly: number; urx: number; ury: number }
  rotation: number
  visualWidth: number
  visualHeight: number
}

export type FieldType = 'signature' | 'name' | 'date' | 'text' | 'checkbox' | 'seal'

export interface TemplateRole {
  roleKey: string
  roleLabel: string
  roleType: 'signer' | 'cc'
  stepOrder: number
  color: string
}

export interface TemplateVariable {
  key: string
  label: string
  defaultValue: string
}

export interface TemplateField {
  id: string
  templateId?: string
  roleKey: string
  roleLabel: string
  roleColor: string
  fieldType: FieldType
  label: string
  page: number
  x: number
  y: number
  w: number
  h: number
  required: boolean
  maxLength: number
  prefillVar: string
  defaultValue: string
  sortOrder: number
}

export interface Template {
  id: string
  code: string
  name: string
  description: string
  version: number
  parentId?: string
  status: 'active' | 'disabled'
  pdfSha256: string
  pageCount: number
  pages: PageMeta[]
  variables: TemplateVariable[]
  roles: TemplateRole[]
  fields: TemplateField[]
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface ValidationIssue {
  severity: 'error' | 'warning'
  code: string
  fieldId?: string
  page?: number
  message: string
}

export interface TemplateValidationResult {
  valid: boolean
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
}

export interface Recipient {
  id: string
  envelopeId: string
  roleKey: string
  roleLabel: string
  roleType: 'signer' | 'cc'
  stepOrder: number
  authLevel: 'internal_host' | 'external_passcode' | 'external_otp'
  userId: number
  name: string
  email: string
  phone: string
  status: 'waiting' | 'pending' | 'signed' | 'declined' | 'expired' | 'voided'
  inviteTokenHint?: string
  inviteToken?: string
  hasPasscode: boolean
  consentAcceptedAt?: string
  signedAt?: string
  declinedAt?: string
  declineReason?: string
  remindedAt?: string
  lastIp?: string
  createdAt: string
  updatedAt: string
}

export interface EnvelopeField {
  id: string
  envelopeId: string
  recipientId: string
  roleKey: string
  fieldType: FieldType
  label: string
  page: number
  x: number
  y: number
  w: number
  h: number
  required: boolean
  maxLength: number
  prefillValue: string
  sortOrder: number
  valueText?: string
  valueBool?: boolean
  hasImage?: boolean
  imageDataUrl?: string
  sealId?: string
  sealGrantId?: string
}

export interface Seal {
  id: string
  name: string
  departmentId: string
  custodianUserId: number
  custodianName: string
  imageSha256: string
  active: boolean
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface SealGrant {
  id: string
  envelopeId: string
  envelopeNo?: string
  envelopeTitle?: string
  sealId: string
  sealName?: string
  sourceSha256: string
  recipientId: string
  recipientName?: string
  custodianUserId: number
  custodianName: string
  status: 'pending' | 'approved' | 'rejected' | 'revoked'
  note: string
  decidedAt?: string
  createdAt: string
}

export interface AuditEvent {
  seq: number
  id: string
  envelopeId: string
  actorType: string
  actorId: string
  actorName: string
  action: string
  prevState: string
  nextState: string
  detailJson: string
  ip: string
  prevHash: string
  entryHash: string
  createdAt: string
}

export interface TrustSummary {
  digestMatch: boolean
  orgSignatureValid: boolean
  auditChainValid: boolean
  caTrustStatus: string
  signingKeyId?: string
  publicKeyFingerprint?: string
}

export interface Envelope {
  id: string
  envelopeNo: string
  title: string
  message: string
  templateId?: string
  templateVersion?: number
  sourceSha256: string
  pageCount: number
  pages: PageMeta[]
  status: 'draft' | 'sent' | 'in_progress' | 'synthesizing' | 'completed' | 'declined' | 'expired' | 'voided'
  revision: number
  expiresAt?: string
  senderUserId: number
  senderName: string
  batchId?: string
  voidReason?: string
  declineReason?: string
  verifyCode: string
  finalSha256?: string
  certSha256?: string
  signatureB64?: string
  signingKeyId?: string
  completedAt?: string
  createdAt: string
  updatedAt: string
  recipients?: Recipient[]
  fields?: EnvelopeField[]
  sealGrants?: SealGrant[]
  auditEvents?: AuditEvent[]
  trustSummary?: TrustSummary
}

export interface SigningKeyInfo {
  id: string
  keyId: string
  algorithm: string
  publicKeyB64: string
  publicKeyPem: string
  fingerprint: string
  enabled: boolean
  status: 'active' | 'rotated' | 'disabled'
  createdAt: string
  rotatedAt?: string
}

export interface VerificationResult {
  valid: boolean
  digestMatch: boolean
  orgSignatureValid: boolean
  auditChainValid: boolean
  caTrustStatus: string
  status?: string
  envelopeNo?: string
  title?: string
  verifyCode?: string
  uploadedSha256?: string
  expectedSha256?: string
  signingKeyId?: string
  publicKeyFingerprint?: string
  completedAt?: string
  signerCount?: number
  reason: string
}

export interface CSVBatchRow {
  rowNumber: number
  title: string
  recipients: Array<{
    roleKey: string
    roleLabel: string
    roleType: 'signer' | 'cc'
    stepOrder: number
    authLevel: 'internal_host' | 'external_passcode' | 'external_otp'
    name: string
    email: string
    passcode?: string
  }>
  variables: Record<string, string>
  valid: boolean
  errors?: string[]
  status: 'pending' | 'success' | 'failed'
  envelopeId?: string
  envelopeNo?: string
  errorDetail?: string
}

export interface CSVBatch {
  id: string
  templateId: string
  templateName: string
  senderUserId: number
  senderName: string
  totalRows: number
  successCount: number
  failedCount: number
  rows: CSVBatchRow[]
  createdAt: string
  updatedAt: string
}
