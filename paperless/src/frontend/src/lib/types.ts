export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface UserProfile {
  id: number
  nickname: string
  email?: string
  avatar?: string
  profession?: string
  department_ids: number[]
  department_name?: string
  is_system_admin: boolean
  is_admin: boolean
  roles: string[]
  max_clearance: string
}

export interface Department {
  id: number
  name: string
  parent_id?: number
  level?: number
  member_count?: number
}

export interface Fond {
  id: string
  code: string
  name: string
  legal_entity: string
  department_id: number
  department_name: string
  default_retention_years: number
  description: string
  is_active: boolean
  doc_count?: number
  version: number
  created_at: string
  updated_at: string
}

export interface Template {
  id: string
  code: string
  name: string
  category: string
  default_security_level: SecurityLevel
  default_retention_years: number
  reminder_days: number[]
  required_fields: string[]
  is_active: boolean
  version: number
  created_at: string
  updated_at: string
}

export interface Tag {
  id: string
  name: string
  color: string
  usage_count: number
  created_at: string
}

export type SecurityLevel = 'public' | 'internal' | 'confidential' | 'secret'
export type DocStatus =
  | 'inbox'
  | 'pending_review'
  | 'active'
  | 'superseded'
  | 'expired'
  | 'archived'

export type CustodyStatus =
  | 'in_cabinet'
  | 'checked_out'
  | 'pending_inspect'
  | 'lost'
  | 'destroyed'

export type OCRStatus = 'none' | 'partial' | 'complete'

export interface DocumentItem {
  id: string
  doc_no: string
  fond_id: string
  fond_name?: string
  template_id?: string
  title: string
  category: string
  cert_no: string
  issuer: string
  legal_entity: string
  owner_id: number
  owner_name: string
  owner_avatar?: string
  security_level: SecurityLevel
  status: DocStatus
  issue_date: string
  expiry_date: string
  is_permanent: boolean
  cabinet_code: string
  folder_no: string
  current_revision_id: string
  tags: string[]
  notes: string
  version: number
  created_by: number
  created_at: string
  updated_at: string
  days_until_expiry: number | null
  total_pages: number
  indexed_pages: number
  ocr_status: OCRStatus
  custody_status: CustodyStatus
  active_hold_count: number
  active_loan_id?: string
  active_borrower?: string
  renewal_task_id?: number
  revision_count?: number
}

export interface Revision {
  id: string
  document_id: string
  rev_no: number
  status: string
  cert_no: string
  issue_date: string
  expiry_date: string
  is_permanent: boolean
  issuer: string
  summary: string
  total_pages: number
  indexed_pages: number
  ocr_status: OCRStatus
  supersedes_revision_id?: string
  renewal_task_id?: number
  created_by: number
  created_by_name: string
  created_at: string
}

export interface FileRecord {
  id: string
  revision_id: string
  document_id: string
  security_level: SecurityLevel
  orig_name: string
  mime_type: string
  size_bytes: number
  sha256: string
  page_count: number
  is_original_readonly: boolean
  is_merged_archive: boolean
  page_order?: number[]
  uploaded_by: number
  created_at: string
}

export interface PageText {
  id: string
  revision_id: string
  document_id: string
  page_no: number
  source: 'none' | 'pdf_text' | 'ocr_local' | 'manual'
  text_content: string
  confidence: number
  updated_by: number
  updated_by_name: string
  updated_at: string
}

export interface CustodyRecord {
  id: string
  document_id: string
  revision_id: string
  doc_no?: string
  doc_title?: string
  rev_no?: number
  fond_name?: string
  cabinet_code: string
  folder_no: string
  physical_barcode: string
  status: CustodyStatus
  current_loan_id?: string
  current_borrower_name?: string
  current_due_at?: string
  destroyed_approved_by?: number
  destroyed_at?: string
  notes: string
  version: number
  updated_at: string
}

export interface LoanRecord {
  id: string
  loan_no: string
  custody_id: string
  document_id: string
  revision_id: string
  doc_no?: string
  doc_title?: string
  rev_no?: number
  physical_barcode?: string
  cabinet_code?: string
  folder_no?: string
  borrower_id: number
  borrower_name: string
  approver_id: number
  approver_name: string
  purpose: string
  checkout_at: string
  due_at: string
  returned_at?: string
  status: 'active' | 'overdue' | 'pending_inspect' | 'returned' | 'lost'
  renew_count: number
  inspect_notes: string
  loss_disposition: string
  version: number
  created_at: string
  updated_at: string
}

export interface AccessGrant {
  id: string
  document_id: string
  revision_id: string
  doc_no?: string
  doc_title?: string
  grantee_id: number
  grantee_name: string
  purpose: string
  allow_download: boolean
  watermark_text: string
  expires_at: string
  revoked_at?: string
  revoked_by?: number
  granted_by: number
  granted_by_name: string
  is_active: boolean
  created_at: string
}

export interface ShareGrant {
  id: string
  document_id: string
  revision_id: string
  doc_no?: string
  doc_title?: string
  security_level?: SecurityLevel
  short_code: string
  share_token?: string
  label: string
  allow_embed: boolean
  watermark_text: string
  has_passcode: boolean
  max_uses: number
  used_count: number
  expires_at: string
  revoked_at?: string
  is_active: boolean
  created_by: number
  created_by_name: string
  created_at: string
}

export interface RetentionHold {
  id: string
  document_id: string
  doc_no?: string
  doc_title?: string
  reason: string
  hold_until: string
  status: 'active' | 'released'
  created_by: number
  created_by_name: string
  released_by?: number
  released_at?: string
  created_at: string
}

export interface BundleItem {
  requirement: string
  document_id?: string
  revision_id?: string
  doc_no?: string
  title?: string
  cert_no?: string
  category?: string
  expiry_date?: string
  is_permanent?: boolean
  status: 'ok' | 'expired' | 'missing' | 'unauthorized'
  file_id?: string
  file_name?: string
  sha256?: string
}

export interface BundleRecord {
  id: string
  bundle_no: string
  name: string
  fond_id?: string
  fond_name?: string
  checklist: string[]
  items: BundleItem[]
  file_count: number
  missing_count: number
  expired_count: number
  status: string
  created_by: number
  created_by_name: string
  created_at: string
}

export interface RoleBinding {
  id: string
  user_id: number
  user_name: string
  role: string
  fond_id?: string
  fond_name?: string
  max_security_level: SecurityLevel
  department_id?: number
  created_at: string
}

export interface AuditEvent {
  id: string
  actor_id: number
  actor_name: string
  action: string
  object_type: string
  object_id: string
  object_label: string
  before_state?: string
  after_state?: string
  reason?: string
  source: string
  request_id: string
  created_at: string
}

export interface SavedView {
  id: string
  name: string
  filters: Record<string, string>
  owner_id: number
  created_at: string
}

export interface PageMatch {
  page_no: number
  source: string
  snippet: string
}

export interface SearchHit {
  document: DocumentItem
  match_type: 'metadata' | 'fulltext' | 'both'
  matched_fields: string[]
  page_matches: PageMatch[]
}

export interface StorageStatus {
  used_bytes: number
  quota_bytes: number
  usage_percent: number
  warn_threshold: boolean
  quota_exceeded: boolean
  file_count: number
  last_cleanup_at?: string
  last_orphans_deleted: number
}

export interface DashboardStats {
  total_documents: number
  inbox_count: number
  pending_review_count: number
  active_count: number
  expiring_7_days: number
  expiring_30_days: number
  expiring_60_days: number
  expired_count: number
  checked_out_count: number
  overdue_loans: number
  active_grants: number
  active_holds: number
  total_pages: number
  indexed_pages: number
  ocr_coverage_pct: number
  ocr_queue_count: number
  storage: StorageStatus
}

export interface DocumentDetail {
  document: DocumentItem
  revisions: Revision[]
  files: FileRecord[]
  pages: PageText[]
  custody_list: CustodyRecord[]
  loans: LoanRecord[]
  access_grants: AccessGrant[]
  share_grants: ShareGrant[]
  retention_holds: RetentionHold[]
  audit_events: AuditEvent[]
  can_download: boolean
  can_edit: boolean
  can_share: boolean
  can_destroy: boolean
}

export interface ExpiringGroup {
  expired: DocumentItem[]
  within_7d: DocumentItem[]
  within_30d: DocumentItem[]
  within_60d: DocumentItem[]
  permanent: DocumentItem[]
  sample_note: string
}

export interface OCRQueueItem {
  document_id: string
  revision_id: string
  doc_no: string
  title: string
  fond_name: string
  status: string
  total_pages: number
  indexed_pages: number
  ocr_status: OCRStatus
  missing_pages: number[]
}

export interface DuplicateHint {
  duplicate: boolean
  same_hash_docs: DocumentItem[]
  suspected_cert_docs: DocumentItem[]
}

export interface CSVPreviewRow {
  row_num: number
  action: 'create' | 'update' | 'duplicate' | 'error'
  title: string
  cert_no: string
  fond_code: string
  category: string
  security_level: string
  expiry_date: string
  cabinet_code: string
  folder_no: string
  issuer: string
  error?: string
}

export interface CSVPreviewResult {
  total_rows: number
  create_count: number
  update_count: number
  duplicate_count: number
  error_count: number
  rows: CSVPreviewRow[]
}

export interface PublicShareView {
  needs_passcode: boolean
  label: string
  allow_embed: boolean
  watermark_text: string
  expires_at: string
  document?: {
    doc_no: string
    title: string
    category: string
    cert_no: string
    issuer: string
    legal_entity: string
    issue_date: string
    expiry_date: string
    is_permanent: boolean
    status: string
  }
  pages?: Array<{
    page_no: number
    source: string
    text_content: string
  }>
}
