package model

// Security levels ranked strictly from lowest (1) to highest (4).
const (
	SecurityPublic       = "public"
	SecurityInternal     = "internal"
	SecurityConfidential = "confidential"
	SecuritySecret       = "secret"
)

func SecurityRank(level string) int {
	switch level {
	case SecurityPublic:
		return 1
	case SecurityInternal:
		return 2
	case SecurityConfidential:
		return 3
	case SecuritySecret:
		return 4
	default:
		return 2
	}
}

func IsValidSecurityLevel(level string) bool {
	switch level {
	case SecurityPublic, SecurityInternal, SecurityConfidential, SecuritySecret:
		return true
	default:
		return false
	}
}

// Document lifecycle statuses
const (
	DocStatusInbox         = "inbox"
	DocStatusPendingReview = "pending_review"
	DocStatusActive        = "active"
	DocStatusSuperseded    = "superseded"
	DocStatusExpired       = "expired"
	DocStatusArchived      = "archived"
)

func IsValidDocStatus(s string) bool {
	switch s {
	case DocStatusInbox, DocStatusPendingReview, DocStatusActive, DocStatusSuperseded, DocStatusExpired, DocStatusArchived:
		return true
	default:
		return false
	}
}

func CanTransitionDocStatus(from, to string) bool {
	if from == to {
		return true
	}
	switch from {
	case DocStatusInbox:
		return to == DocStatusPendingReview || to == DocStatusActive || to == DocStatusArchived
	case DocStatusPendingReview:
		return to == DocStatusInbox || to == DocStatusActive || to == DocStatusArchived
	case DocStatusActive:
		return to == DocStatusSuperseded || to == DocStatusExpired || to == DocStatusArchived
	case DocStatusSuperseded:
		return to == DocStatusArchived
	case DocStatusExpired:
		return to == DocStatusSuperseded || to == DocStatusActive || to == DocStatusArchived
	case DocStatusArchived:
		return false
	default:
		return false
	}
}

// Custody statuses
const (
	CustodyInCabinet      = "in_cabinet"
	CustodyCheckedOut     = "checked_out"
	CustodyPendingInspect = "pending_inspect"
	CustodyLost           = "lost"
	CustodyDestroyed      = "destroyed"
)

// Loan statuses
const (
	LoanStatusActive         = "active"
	LoanStatusOverdue        = "overdue"
	LoanStatusPendingInspect = "pending_inspect"
	LoanStatusReturned       = "returned"
	LoanStatusLost           = "lost"
)

// Page text sources
const (
	PageSourceNone     = "none"
	PageSourcePDFText  = "pdf_text"
	PageSourceOCRLocal = "ocr_local"
	PageSourceManual   = "manual"
)

// Roles
const (
	RoleAdmin     = "admin"
	RoleArchivist = "archivist"
	RoleOwner     = "owner"
	RoleViewer    = "viewer"
	RoleExporter  = "exporter"
	RoleAuditor   = "auditor"
)

type User struct {
	ID             int64    `json:"id"`
	Nickname       string   `json:"nickname"`
	Email          string   `json:"email,omitempty"`
	Avatar         string   `json:"avatar,omitempty"`
	Profession     string   `json:"profession,omitempty"`
	DepartmentIDs  []int    `json:"department_ids"`
	DepartmentName string   `json:"department_name,omitempty"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	IsAdmin        bool     `json:"is_admin"`
	Roles          []string `json:"roles"`
	MaxClearance   string   `json:"max_clearance"`
	Token          string   `json:"-"`
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id,omitempty"`
	Level       int    `json:"level,omitempty"`
	MemberCount int    `json:"member_count,omitempty"`
}

type Fond struct {
	ID                    string `json:"id"`
	Code                  string `json:"code"`
	Name                  string `json:"name"`
	LegalEntity           string `json:"legal_entity"`
	DepartmentID          int    `json:"department_id"`
	DepartmentName        string `json:"department_name"`
	DefaultRetentionYears int    `json:"default_retention_years"`
	Description           string `json:"description"`
	IsActive              bool   `json:"is_active"`
	DocCount              int    `json:"doc_count,omitempty"`
	Version               int    `json:"version"`
	CreatedAt             string `json:"created_at"`
	UpdatedAt             string `json:"updated_at"`
}

type Template struct {
	ID                    string   `json:"id"`
	Code                  string   `json:"code"`
	Name                  string   `json:"name"`
	Category              string   `json:"category"`
	DefaultSecurityLevel  string   `json:"default_security_level"`
	DefaultRetentionYears int      `json:"default_retention_years"`
	ReminderDays          []int    `json:"reminder_days"`
	RequiredFields        []string `json:"required_fields"`
	IsActive              bool     `json:"is_active"`
	Version               int      `json:"version"`
	CreatedAt             string   `json:"created_at"`
	UpdatedAt             string   `json:"updated_at"`
}

type Tag struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Color      string `json:"color"`
	UsageCount int    `json:"usage_count"`
	CreatedAt  string `json:"created_at"`
}

type Document struct {
	ID                string   `json:"id"`
	DocNo             string   `json:"doc_no"`
	FondID            string   `json:"fond_id"`
	FondName          string   `json:"fond_name,omitempty"`
	TemplateID        string   `json:"template_id,omitempty"`
	Title             string   `json:"title"`
	Category          string   `json:"category"`
	CertNo            string   `json:"cert_no"`
	Issuer            string   `json:"issuer"`
	LegalEntity       string   `json:"legal_entity"`
	OwnerID           int64    `json:"owner_id"`
	OwnerName         string   `json:"owner_name"`
	OwnerAvatar       string   `json:"owner_avatar,omitempty"`
	SecurityLevel     string   `json:"security_level"`
	Status            string   `json:"status"`
	IssueDate         string   `json:"issue_date"`
	ExpiryDate        string   `json:"expiry_date"`
	IsPermanent       bool     `json:"is_permanent"`
	CabinetCode       string   `json:"cabinet_code"`
	FolderNo          string   `json:"folder_no"`
	CurrentRevisionID string   `json:"current_revision_id"`
	Tags              []string `json:"tags"`
	Notes             string   `json:"notes"`
	Version           int      `json:"version"`
	CreatedBy         int64    `json:"created_by"`
	CreatedAt         string   `json:"created_at"`
	UpdatedAt         string   `json:"updated_at"`

	// Computed projections
	DaysUntilExpiry *int   `json:"days_until_expiry"`
	TotalPages      int    `json:"total_pages"`
	IndexedPages    int    `json:"indexed_pages"`
	OCRStatus       string `json:"ocr_status"`
	CustodyStatus   string `json:"custody_status"`
	ActiveHoldCount int    `json:"active_hold_count"`
	ActiveLoanID    string `json:"active_loan_id,omitempty"`
	ActiveBorrower  string `json:"active_borrower,omitempty"`
	RenewalTaskID   int64  `json:"renewal_task_id,omitempty"`
	RevisionCount   int    `json:"revision_count,omitempty"`
}

type Revision struct {
	ID                   string `json:"id"`
	DocumentID           string `json:"document_id"`
	RevNo                int    `json:"rev_no"`
	Status               string `json:"status"`
	CertNo               string `json:"cert_no"`
	IssueDate            string `json:"issue_date"`
	ExpiryDate           string `json:"expiry_date"`
	IsPermanent          bool   `json:"is_permanent"`
	Issuer               string `json:"issuer"`
	Summary              string `json:"summary"`
	TotalPages           int    `json:"total_pages"`
	IndexedPages         int    `json:"indexed_pages"`
	OCRStatus            string `json:"ocr_status"`
	SupersedesRevisionID string `json:"supersedes_revision_id,omitempty"`
	RenewalTaskID        int64  `json:"renewal_task_id,omitempty"`
	CreatedBy            int64  `json:"created_by"`
	CreatedByName        string `json:"created_by_name"`
	CreatedAt            string `json:"created_at"`
}

type FileRecord struct {
	ID                 string `json:"id"`
	RevisionID         string `json:"revision_id"`
	DocumentID         string `json:"document_id"`
	SecurityLevel      string `json:"security_level"`
	StorageKey         string `json:"-"`
	OrigName           string `json:"orig_name"`
	MimeType           string `json:"mime_type"`
	SizeBytes          int64  `json:"size_bytes"`
	SHA256             string `json:"sha256"`
	PageCount          int    `json:"page_count"`
	IsOriginalReadonly bool   `json:"is_original_readonly"`
	IsMergedArchive    bool   `json:"is_merged_archive"`
	PageOrder          []int  `json:"page_order,omitempty"`
	UploadedBy         int64  `json:"uploaded_by"`
	CreatedAt          string `json:"created_at"`
}

type PageText struct {
	ID            string  `json:"id"`
	RevisionID    string  `json:"revision_id"`
	DocumentID    string  `json:"document_id"`
	PageNo        int     `json:"page_no"`
	Source        string  `json:"source"`
	TextContent   string  `json:"text_content"`
	Confidence    float64 `json:"confidence"`
	UpdatedBy     int64   `json:"updated_by"`
	UpdatedByName string  `json:"updated_by_name"`
	UpdatedAt     string  `json:"updated_at"`
}

type Custody struct {
	ID                  string `json:"id"`
	DocumentID          string `json:"document_id"`
	RevisionID          string `json:"revision_id"`
	DocNo               string `json:"doc_no,omitempty"`
	DocTitle            string `json:"doc_title,omitempty"`
	RevNo               int    `json:"rev_no,omitempty"`
	FondName            string `json:"fond_name,omitempty"`
	CabinetCode         string `json:"cabinet_code"`
	FolderNo            string `json:"folder_no"`
	PhysicalBarcode     string `json:"physical_barcode"`
	Status              string `json:"status"`
	CurrentLoanID       string `json:"current_loan_id,omitempty"`
	CurrentBorrowerName string `json:"current_borrower_name,omitempty"`
	CurrentDueAt        string `json:"current_due_at,omitempty"`
	DestroyedApprovedBy int64  `json:"destroyed_approved_by,omitempty"`
	DestroyedAt         string `json:"destroyed_at,omitempty"`
	Notes               string `json:"notes"`
	Version             int    `json:"version"`
	UpdatedAt           string `json:"updated_at"`
}

type Loan struct {
	ID              string `json:"id"`
	LoanNo          string `json:"loan_no"`
	CustodyID       string `json:"custody_id"`
	DocumentID      string `json:"document_id"`
	RevisionID      string `json:"revision_id"`
	DocNo           string `json:"doc_no,omitempty"`
	DocTitle        string `json:"doc_title,omitempty"`
	RevNo           int    `json:"rev_no,omitempty"`
	PhysicalBarcode string `json:"physical_barcode,omitempty"`
	CabinetCode     string `json:"cabinet_code,omitempty"`
	FolderNo        string `json:"folder_no,omitempty"`
	BorrowerID      int64  `json:"borrower_id"`
	BorrowerName    string `json:"borrower_name"`
	ApproverID      int64  `json:"approver_id"`
	ApproverName    string `json:"approver_name"`
	Purpose         string `json:"purpose"`
	CheckoutAt      string `json:"checkout_at"`
	DueAt           string `json:"due_at"`
	ReturnedAt      string `json:"returned_at,omitempty"`
	Status          string `json:"status"`
	RenewCount      int    `json:"renew_count"`
	InspectNotes    string `json:"inspect_notes"`
	LossDisposition string `json:"loss_disposition"`
	Version         int    `json:"version"`
	CreatedAt       string `json:"created_at"`
	UpdatedAt       string `json:"updated_at"`
}

type AccessGrant struct {
	ID            string `json:"id"`
	DocumentID    string `json:"document_id"`
	RevisionID    string `json:"revision_id"`
	DocNo         string `json:"doc_no,omitempty"`
	DocTitle      string `json:"doc_title,omitempty"`
	GranteeID     int64  `json:"grantee_id"`
	GranteeName   string `json:"grantee_name"`
	Purpose       string `json:"purpose"`
	AllowDownload bool   `json:"allow_download"`
	WatermarkText string `json:"watermark_text"`
	ExpiresAt     string `json:"expires_at"`
	RevokedAt     string `json:"revoked_at,omitempty"`
	RevokedBy     int64  `json:"revoked_by,omitempty"`
	GrantedBy     int64  `json:"granted_by"`
	GrantedByName string `json:"granted_by_name"`
	IsActive      bool   `json:"is_active"`
	CreatedAt     string `json:"created_at"`
}

type ShareGrant struct {
	ID            string `json:"id"`
	DocumentID    string `json:"document_id"`
	RevisionID    string `json:"revision_id"`
	DocNo         string `json:"doc_no,omitempty"`
	DocTitle      string `json:"doc_title,omitempty"`
	SecurityLevel string `json:"security_level,omitempty"`
	ShortCode     string `json:"short_code"`
	ShareToken    string `json:"share_token,omitempty"` // Only returned at creation time
	Label         string `json:"label"`
	AllowEmbed    bool   `json:"allow_embed"`
	WatermarkText string `json:"watermark_text"`
	HasPasscode   bool   `json:"has_passcode"`
	MaxUses       int    `json:"max_uses"`
	UsedCount     int    `json:"used_count"`
	ExpiresAt     string `json:"expires_at"`
	RevokedAt     string `json:"revoked_at,omitempty"`
	IsActive      bool   `json:"is_active"`
	CreatedBy     int64  `json:"created_by"`
	CreatedByName string `json:"created_by_name"`
	CreatedAt     string `json:"created_at"`
}

type RetentionHold struct {
	ID            string `json:"id"`
	DocumentID    string `json:"document_id"`
	DocNo         string `json:"doc_no,omitempty"`
	DocTitle      string `json:"doc_title,omitempty"`
	Reason        string `json:"reason"`
	HoldUntil     string `json:"hold_until"`
	Status        string `json:"status"`
	CreatedBy     int64  `json:"created_by"`
	CreatedByName string `json:"created_by_name"`
	ReleasedBy    int64  `json:"released_by,omitempty"`
	ReleasedAt    string `json:"released_at,omitempty"`
	CreatedAt     string `json:"created_at"`
}

type Bundle struct {
	ID            string       `json:"id"`
	BundleNo      string       `json:"bundle_no"`
	Name          string       `json:"name"`
	FondID        string       `json:"fond_id,omitempty"`
	FondName      string       `json:"fond_name,omitempty"`
	Checklist     []string     `json:"checklist"`
	Items         []BundleItem `json:"items"`
	FileCount     int          `json:"file_count"`
	MissingCount  int          `json:"missing_count"`
	ExpiredCount  int          `json:"expired_count"`
	Status        string       `json:"status"`
	CreatedBy     int64        `json:"created_by"`
	CreatedByName string       `json:"created_by_name"`
	CreatedAt     string       `json:"created_at"`
}

type BundleItem struct {
	Requirement string `json:"requirement"`
	DocumentID  string `json:"document_id,omitempty"`
	RevisionID  string `json:"revision_id,omitempty"`
	DocNo       string `json:"doc_no,omitempty"`
	Title       string `json:"title,omitempty"`
	CertNo      string `json:"cert_no,omitempty"`
	Category    string `json:"category,omitempty"`
	ExpiryDate  string `json:"expiry_date,omitempty"`
	IsPermanent bool   `json:"is_permanent,omitempty"`
	Status      string `json:"status"` // ok, expired, missing, unauthorized
	FileID      string `json:"file_id,omitempty"`
	FileName    string `json:"file_name,omitempty"`
	SHA256      string `json:"sha256,omitempty"`
}

type RoleBinding struct {
	ID               string `json:"id"`
	UserID           int64  `json:"user_id"`
	UserName         string `json:"user_name"`
	Role             string `json:"role"`
	FondID           string `json:"fond_id,omitempty"`
	FondName         string `json:"fond_name,omitempty"`
	MaxSecurityLevel string `json:"max_security_level"`
	DepartmentID     int    `json:"department_id,omitempty"`
	CreatedAt        string `json:"created_at"`
}

type AuditEvent struct {
	ID          string `json:"id"`
	ActorID     int64  `json:"actor_id"`
	ActorName   string `json:"actor_name"`
	Action      string `json:"action"`
	ObjectType  string `json:"object_type"`
	ObjectID    string `json:"object_id"`
	ObjectLabel string `json:"object_label"`
	BeforeState string `json:"before_state,omitempty"`
	AfterState  string `json:"after_state,omitempty"`
	Reason      string `json:"reason,omitempty"`
	Source      string `json:"source"`
	RequestID   string `json:"request_id"`
	CreatedAt   string `json:"created_at"`
}

type SavedView struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Filters   map[string]string `json:"filters"`
	OwnerID   int64             `json:"owner_id"`
	CreatedAt string            `json:"created_at"`
}

type SearchHit struct {
	Document       Document    `json:"document"`
	MatchType      string      `json:"match_type"` // metadata, fulltext, both
	MatchedFields  []string    `json:"matched_fields"`
	PageMatches    []PageMatch `json:"page_matches"`
}

type PageMatch struct {
	PageNo  int    `json:"page_no"`
	Source  string `json:"source"`
	Snippet string `json:"snippet"`
}

type StorageStatus struct {
	UsedBytes      int64   `json:"used_bytes"`
	QuotaBytes     int64   `json:"quota_bytes"`
	UsagePercent   float64 `json:"usage_percent"`
	WarnThreshold  bool    `json:"warn_threshold"`
	QuotaExceeded  bool    `json:"quota_exceeded"`
	FileCount      int     `json:"file_count"`
	LastCleanupAt  string  `json:"last_cleanup_at,omitempty"`
	LastOrphansDel int     `json:"last_orphans_deleted"`
}

type DashboardStats struct {
	TotalDocuments   int           `json:"total_documents"`
	InboxCount       int           `json:"inbox_count"`
	PendingReview    int           `json:"pending_review_count"`
	ActiveCount      int           `json:"active_count"`
	Expiring7Days    int           `json:"expiring_7_days"`
	Expiring30Days   int           `json:"expiring_30_days"`
	Expiring60Days   int           `json:"expiring_60_days"`
	ExpiredCount     int           `json:"expired_count"`
	CheckedOutCount  int           `json:"checked_out_count"`
	OverdueLoans     int           `json:"overdue_loans"`
	ActiveGrants     int           `json:"active_grants"`
	ActiveHolds      int           `json:"active_holds"`
	TotalPages       int           `json:"total_pages"`
	IndexedPages     int           `json:"indexed_pages"`
	OCRCoveragePct   float64       `json:"ocr_coverage_pct"`
	OCRQueueCount    int           `json:"ocr_queue_count"`
	Storage          StorageStatus `json:"storage"`
}

type DocumentDetail struct {
	Document       Document        `json:"document"`
	Revisions      []Revision      `json:"revisions"`
	Files          []FileRecord    `json:"files"`
	Pages          []PageText      `json:"pages"`
	CustodyList    []Custody       `json:"custody_list"`
	Loans          []Loan          `json:"loans"`
	AccessGrants   []AccessGrant   `json:"access_grants"`
	ShareGrants    []ShareGrant    `json:"share_grants"`
	RetentionHolds []RetentionHold `json:"retention_holds"`
	AuditEvents    []AuditEvent    `json:"audit_events"`
	CanDownload    bool            `json:"can_download"`
	CanEdit        bool            `json:"can_edit"`
	CanShare       bool            `json:"can_share"`
	CanDestroy     bool            `json:"can_destroy"`
}

type UnifiedSearchTag struct {
	Name string `json:"name"`
	Tone string `json:"tone"`
}

type UnifiedSearchOpen struct {
	Key   string         `json:"key"`
	Query map[string]any `json:"query,omitempty"`
}

type UnifiedSearchEntry struct {
	ID       string             `json:"id"`
	Title    string             `json:"title"`
	Desc     string             `json:"desc"`
	Activity string             `json:"activity"`
	Icon     string             `json:"icon"`
	Tags     []UnifiedSearchTag `json:"tags"`
	Open     *UnifiedSearchOpen `json:"open"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      *string              `json:"cursor"`
}
