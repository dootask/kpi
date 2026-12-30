package model

import "slices"

const (
	RoleAdmin           = "admin"
	RoleQuality         = "quality"
	RoleEngineer        = "engineer"
	RoleOperator        = "operator"
	RoleSupplierContact = "supplier_contact"
)

const (
	StatusNew           = "new"
	StatusTriaged       = "triaged"
	StatusContained     = "contained"
	StatusInvestigating = "investigating"
	StatusActioning     = "actioning"
	StatusVerifying     = "verifying"
	StatusClosed        = "closed"
	StatusRejected      = "rejected"
	StatusReopened      = "reopened"
)

const (
	SeverityS1 = "S1"
	SeverityS2 = "S2"
	SeverityS3 = "S3"
	SeverityS4 = "S4"
)

const (
	SourceInspect   = "inspect"
	SourceComplaint = "complaint"
	SourceAudit     = "audit"
	SourceSupplier  = "supplier"
	SourceManual    = "manual"
)

const (
	CAPACorrective = "corrective"
	CAPAPreventive = "preventive"
	CAPADocChange  = "doc_change"
	CAPATraining   = "training"
)

const (
	CAPAStatusOpen       = "open"
	CAPAStatusInProgress = "in_progress"
	CAPAStatusCompleted  = "completed"
	CAPAStatusCancelled  = "cancelled"
)

const (
	ContainmentFreezeLot     = "freeze_lot"
	ContainmentHoldRelease   = "hold_release"
	ContainmentQuarantineWIP = "quarantine_wip"
	ContainmentSortInspect   = "sort_inspect"
)

const (
	VerifyPlanned = "planned"
	VerifyPassed  = "passed"
	VerifyFailed  = "failed"
)

func SeverityRank(sev string) int {
	switch sev {
	case SeverityS1:
		return 1
	case SeverityS2:
		return 2
	case SeverityS3:
		return 3
	case SeverityS4:
		return 4
	default:
		return 99
	}
}

func ValidSeverity(sev string) bool {
	return SeverityRank(sev) <= 4
}

func ValidSourceType(src string) bool {
	switch src {
	case SourceInspect, SourceComplaint, SourceAudit, SourceSupplier, SourceManual:
		return true
	default:
		return false
	}
}

func ValidCAPAType(t string) bool {
	switch t {
	case CAPACorrective, CAPAPreventive, CAPADocChange, CAPATraining:
		return true
	default:
		return false
	}
}

func ValidContainmentType(t string) bool {
	switch t {
	case ContainmentFreezeLot, ContainmentHoldRelease, ContainmentQuarantineWIP, ContainmentSortInspect:
		return true
	default:
		return false
	}
}

type User struct {
	ID             int64    `json:"id"`
	Nickname       string   `json:"nickname"`
	Email          string   `json:"email"`
	Avatar         string   `json:"avatar"`
	Profession     string   `json:"profession"`
	DepartmentIDs  []int    `json:"department_ids"`
	DepartmentName string   `json:"department_name"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	Roles          []string `json:"roles"`
	SupplierScope  string   `json:"supplier_scope,omitempty"`
	Token          string   `json:"-"`
}

func (u *User) HasRole(role string) bool {
	if u == nil {
		return false
	}
	return slices.Contains(u.Roles, role)
}

func (u *User) HasAnyRole(roles ...string) bool {
	if u == nil {
		return false
	}
	for _, r := range roles {
		if slices.Contains(u.Roles, r) {
			return true
		}
	}
	return false
}

func (u *User) CanManageConfig() bool {
	return u.HasRole(RoleAdmin)
}

func (u *User) CanTriageAndVerify() bool {
	return u.HasAnyRole(RoleAdmin, RoleQuality)
}

func (u *User) CanWorkCAPA() bool {
	return u.HasAnyRole(RoleAdmin, RoleQuality, RoleEngineer)
}

func (u *User) CanCreateOrContain() bool {
	return u.HasAnyRole(RoleAdmin, RoleQuality, RoleEngineer, RoleOperator)
}

func (u *User) IsSupplierOnly() bool {
	if u == nil {
		return false
	}
	return u.HasRole(RoleSupplierContact) && !u.HasAnyRole(RoleAdmin, RoleQuality, RoleEngineer, RoleOperator)
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type QCase struct {
	ID                   string `json:"id"`
	CaseNo               string `json:"case_no"`
	Title                string `json:"title"`
	Description          string `json:"description"`
	Status               string `json:"status"`
	Severity             string `json:"severity"`
	InitialSeverity      string `json:"initial_severity"`
	SourceType           string `json:"source_type"`
	ProductCode          string `json:"product_code"`
	ProductName          string `json:"product_name"`
	LotNo                string `json:"lot_no"`
	FactoryName          string `json:"factory_name"`
	LocationFound        string `json:"location_found"`
	SupplierName         string `json:"supplier_name"`
	CustomerName         string `json:"customer_name"`
	DefectQty            int    `json:"defect_qty"`
	Unit                 string `json:"unit"`
	ContainmentScope     string `json:"containment_scope"`
	ReporterID           int64  `json:"reporter_id"`
	ReporterName         string `json:"reporter_name"`
	OwnerID              int64  `json:"owner_id"`
	OwnerName            string `json:"owner_name"`
	OwnerAvatar          string `json:"owner_avatar"`
	ReviewerID           int64  `json:"reviewer_id"`
	ReviewerName         string `json:"reviewer_name"`
	DepartmentID         int    `json:"department_id"`
	DepartmentName       string `json:"department_name"`
	DueDate              string `json:"due_date"`
	SLAContainmentDueAt  string `json:"sla_containment_due_at"`
	SLACapaDueAt         string `json:"sla_capa_due_at"`
	SLAEscalated         bool   `json:"sla_escalated"`
	SLAEscalationLevel   int    `json:"sla_escalation_level"`
	UrgentFastTrack      bool   `json:"urgent_fast_track"`
	CloseReason          string `json:"close_reason"`
	ClosedBy             int64  `json:"closed_by"`
	ClosedByName         string `json:"closed_by_name"`
	ClosedAt             string `json:"closed_at"`
	ReopenCount          int    `json:"reopen_count"`
	ReopenReason         string `json:"reopen_reason"`
	RejectReason         string `json:"reject_reason"`
	ExternalSourceKey    string `json:"external_source_key,omitempty"`
	Version              int    `json:"version"`
	CreatedAt            string `json:"created_at"`
	UpdatedAt            string `json:"updated_at"`
	QuarantinedRemaining int    `json:"quarantined_remaining,omitempty"`
	OpenCAPACount        int    `json:"open_capa_count,omitempty"`
	TotalCAPACount       int    `json:"total_capa_count,omitempty"`
	OpenAgeDays          int    `json:"open_age_days,omitempty"`
}

type CaseSource struct {
	ID              string `json:"id"`
	CaseID          string `json:"case_id"`
	SourceSystem    string `json:"source_system"`
	ExternalID      string `json:"external_id"`
	ExternalVersion string `json:"external_version"`
	Summary         string `json:"summary"`
	PayloadJSON     string `json:"payload_json"`
	CreatedAt       string `json:"created_at"`
}

type Containment struct {
	ID             string `json:"id"`
	CaseID         string `json:"case_id"`
	CaseNo         string `json:"case_no,omitempty"`
	CaseTitle      string `json:"case_title,omitempty"`
	ActionType     string `json:"action_type"`
	ScopeObject    string `json:"scope_object"`
	ScopeDetail    string `json:"scope_detail"`
	QuarantinedQty int    `json:"quarantined_qty"`
	ReleasedQty    int    `json:"released_qty"`
	ScrappedQty    int    `json:"scrapped_qty"`
	RemainingQty   int    `json:"remaining_qty"`
	Unit           string `json:"unit"`
	OwnerID        int64  `json:"owner_id"`
	OwnerName      string `json:"owner_name"`
	Status         string `json:"status"`
	EvidenceNote   string `json:"evidence_note"`
	DueAt          string `json:"due_at"`
	Version        int    `json:"version"`
	CreatedBy      int64  `json:"created_by"`
	CreatedByName  string `json:"created_by_name"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

type ContainmentRelease struct {
	ID            string `json:"id"`
	ContainmentID string `json:"containment_id"`
	CaseID        string `json:"case_id"`
	ReleaseQty    int    `json:"release_qty"`
	ScrapQty      int    `json:"scrap_qty"`
	Reason        string `json:"reason"`
	ActorID       int64  `json:"actor_id"`
	ActorName     string `json:"actor_name"`
	CreatedAt     string `json:"created_at"`
}

type RootCauseFinding struct {
	ID           string   `json:"id"`
	CaseID       string   `json:"case_id"`
	Method       string   `json:"method"`
	Category     string   `json:"category"`
	Summary      string   `json:"summary"`
	Whys         []string `json:"whys"`
	Measurements []string `json:"measurements"`
	Interviews   []string `json:"interviews"`
	EvidenceRefs []string `json:"evidence_refs"`
	Revision     int      `json:"revision"`
	IsConfirmed  bool     `json:"is_confirmed"`
	CreatedBy    int64    `json:"created_by"`
	CreatedByName string  `json:"created_by_name"`
	CreatedAt    string   `json:"created_at"`
	UpdatedAt    string   `json:"updated_at"`
}

type CAPAAction struct {
	ID              string   `json:"id"`
	CaseID          string   `json:"case_id"`
	CaseNo          string   `json:"case_no,omitempty"`
	CaseTitle       string   `json:"case_title,omitempty"`
	ActionNo        string   `json:"action_no"`
	ActionType      string   `json:"action_type"`
	Title           string   `json:"title"`
	Description     string   `json:"description"`
	DependsOnIDs    []string `json:"depends_on_ids"`
	OwnerID         int64    `json:"owner_id"`
	OwnerName       string   `json:"owner_name"`
	DueDate         string   `json:"due_date"`
	Status          string   `json:"status"`
	CompletionNote  string   `json:"completion_note"`
	EvidenceNote    string   `json:"evidence_note"`
	CompletedBy     int64    `json:"completed_by"`
	CompletedByName string   `json:"completed_by_name"`
	CompletedAt     string   `json:"completed_at"`
	Version         int      `json:"version"`
	CreatedBy       int64    `json:"created_by"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`
}

type Verification struct {
	ID                    string  `json:"id"`
	CaseID                string  `json:"case_id"`
	RoundNo               int     `json:"round_no"`
	PlanSampleSize        int     `json:"plan_sample_size"`
	ObservationWindowDays int     `json:"observation_window_days"`
	PassThresholdBps      int     `json:"pass_threshold_bps"`
	PassThresholdPct      float64 `json:"pass_threshold_pct"`
	SamplingMethod        string  `json:"sampling_method"`
	CriteriaNote          string  `json:"criteria_note"`
	Status                string  `json:"status"`
	ObservedQty           int     `json:"observed_qty"`
	PassQty               int     `json:"pass_qty"`
	FailQty               int     `json:"fail_qty"`
	InvalidQty            int     `json:"invalid_qty"`
	PassRateBps           int     `json:"pass_rate_bps"`
	PassRatePct           float64 `json:"pass_rate_pct"`
	ResultNote            string  `json:"result_note"`
	VerifierID            int64   `json:"verifier_id"`
	VerifierName          string  `json:"verifier_name"`
	PlannedBy             int64   `json:"planned_by"`
	PlannedAt             string  `json:"planned_at"`
	VerifiedAt            string  `json:"verified_at"`
}

type CaseLink struct {
	ID            string `json:"id"`
	CaseID        string `json:"case_id"`
	LinkedCaseID  string `json:"linked_case_id"`
	LinkedCaseNo  string `json:"linked_case_no,omitempty"`
	LinkedTitle   string `json:"linked_title,omitempty"`
	LinkedStatus  string `json:"linked_status,omitempty"`
	LinkType      string `json:"link_type"`
	Reason        string `json:"reason"`
	Confirmed     bool   `json:"confirmed"`
	CreatedBy     int64  `json:"created_by"`
	CreatedByName string `json:"created_by_name"`
	CreatedAt     string `json:"created_at"`
}

type CaseComment struct {
	ID           string `json:"id"`
	CaseID       string `json:"case_id"`
	Content      string `json:"content"`
	AuthorID     int64  `json:"author_id"`
	AuthorName   string `json:"author_name"`
	AuthorAvatar string `json:"author_avatar"`
	CreatedAt    string `json:"created_at"`
}

type CaseEvent struct {
	ID         string `json:"id"`
	CaseID     string `json:"case_id"`
	EventType  string `json:"event_type"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	BeforeJSON string `json:"before_json,omitempty"`
	AfterJSON  string `json:"after_json,omitempty"`
	Reason     string `json:"reason"`
	RequestID  string `json:"request_id"`
	CreatedAt  string `json:"created_at"`
}

type SLAPolicy struct {
	ID                  string `json:"id"`
	Severity            string `json:"severity"`
	ContainmentHours    int    `json:"containment_hours"`
	RootCauseHours      int    `json:"root_cause_hours"`
	CAPADays            int    `json:"capa_days"`
	VerificationDays    int    `json:"verification_days"`
	EscalationRole      string `json:"escalation_role"`
	AutoContainmentTask bool   `json:"auto_containment_task"`
	Description         string `json:"description"`
	Version             int    `json:"version"`
	UpdatedAt           string `json:"updated_at"`
}

type Attachment struct {
	ID             string `json:"id"`
	CaseID         string `json:"case_id"`
	EntityType     string `json:"entity_type"`
	EntityID       string `json:"entity_id"`
	FileName       string `json:"file_name"`
	MimeType       string `json:"mime_type"`
	SizeBytes      int64  `json:"size_bytes"`
	SHA256         string `json:"sha256"`
	UploadedBy     int64  `json:"uploaded_by"`
	UploadedByName string `json:"uploaded_by_name"`
	CreatedAt      string `json:"created_at"`
}

type OutboxEvent struct {
	ID          string `json:"id"`
	Topic       string `json:"topic"`
	EntityType  string `json:"entity_type"`
	EntityID    string `json:"entity_id"`
	PayloadJSON string `json:"payload_json"`
	Status      string `json:"status"`
	Attempts    int    `json:"attempts"`
	LastError   string `json:"last_error"`
	NextRetryAt string `json:"next_retry_at"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type RoleBinding struct {
	UserID        int64    `json:"user_id"`
	UserName      string   `json:"user_name"`
	Roles         []string `json:"roles"`
	SupplierScope string   `json:"supplier_scope"`
	UpdatedAt     string   `json:"updated_at"`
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
	Desc     string             `json:"desc,omitempty"`
	Activity string             `json:"activity,omitempty"`
	Icon     string             `json:"icon,omitempty"`
	Tags     []UnifiedSearchTag `json:"tags,omitempty"`
	Open     *UnifiedSearchOpen `json:"open,omitempty"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}
