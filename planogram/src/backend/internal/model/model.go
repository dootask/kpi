package model

type User struct {
	ID             int64    `json:"id"`
	Nickname       string   `json:"nickname"`
	Email          string   `json:"email"`
	Avatar         string   `json:"avatar"`
	Profession     string   `json:"profession"`
	DepartmentIDs  []int    `json:"department_ids"`
	DepartmentName string   `json:"department_name"`
	WorkspaceID    string   `json:"workspace_id"`
	DomainID       string   `json:"domain_id"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	IsAdmin        bool     `json:"is_admin"`
	Roles          []string `json:"roles"`
	RegionIDs      []string `json:"region_ids"`
	StoreIDs       []string `json:"store_ids"`
	Token          string   `json:"-"`
}

func (u *User) HasRole(role string) bool {
	if u == nil {
		return false
	}
	if u.IsAdmin {
		return true
	}
	for _, r := range u.Roles {
		if r == role || r == "admin" {
			return true
		}
	}
	return false
}

func (u *User) CanAccessRegion(regionID string) bool {
	if u == nil {
		return false
	}
	if u.IsAdmin {
		return true
	}
	for _, r := range u.RegionIDs {
		if r == "*" || r == regionID {
			return true
		}
	}
	return false
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type RoleBinding struct {
	ID        string   `json:"id"`
	UserID    int64    `json:"user_id"`
	UserName  string   `json:"user_name"`
	Role      string   `json:"role"`
	RegionIDs []string `json:"region_ids"`
	StoreIDs  []string `json:"store_ids"`
	CreatedAt string   `json:"created_at"`
	UpdatedAt string   `json:"updated_at"`
}

type Store struct {
	ID          string    `json:"id"`
	Code        string    `json:"code"`
	Name        string    `json:"name"`
	StoreType   string    `json:"store_type"`
	RegionID    string    `json:"region_id"`
	RegionName  string    `json:"region_name"`
	Timezone    string    `json:"timezone"`
	ManagerID   int64     `json:"manager_id"`
	ManagerName string    `json:"manager_name"`
	Address     string    `json:"address"`
	Status      string    `json:"status"`
	Fixtures    []Fixture `json:"fixtures,omitempty"`
	FixtureCnt  int       `json:"fixture_count"`
	RowVersion  int       `json:"version"`
	CreatedAt   string    `json:"created_at"`
	UpdatedAt   string    `json:"updated_at"`
}

type Fixture struct {
	ID              string  `json:"id"`
	StoreID         string  `json:"store_id"`
	Code            string  `json:"code"`
	Name            string  `json:"name"`
	WidthMM         int     `json:"width_mm"`
	HeightMM        int     `json:"height_mm"`
	DepthMM         int     `json:"depth_mm"`
	SchematicFileID string  `json:"schematic_file_id"`
	Shelves         []Shelf `json:"shelves"`
	RowVersion      int     `json:"version"`
	CreatedAt       string  `json:"created_at"`
	UpdatedAt       string  `json:"updated_at"`
}

type Shelf struct {
	ID            string `json:"id"`
	FixtureID     string `json:"fixture_id"`
	Level         int    `json:"level"`
	UsableWidthMM int    `json:"usable_width_mm"`
	ClearHeightMM int    `json:"clear_height_mm"`
	Slots         []Slot `json:"slots"`
}

type Slot struct {
	ID       string `json:"id"`
	ShelfID  string `json:"shelf_id"`
	SlotKey  string `json:"slot_key"`
	XMM      int    `json:"x_mm"`
	WidthMM  int    `json:"width_mm"`
	HeightMM int    `json:"height_mm"`
}

type DisplayItem struct {
	ID              string   `json:"id"`
	Source          string   `json:"source"`
	ExternalKey     string   `json:"external_key"`
	Name            string   `json:"name"`
	Brand           string   `json:"brand"`
	Category        string   `json:"category"`
	WidthMM         int      `json:"width_mm"`
	HeightMM        int      `json:"height_mm"`
	DepthMM         int      `json:"depth_mm"`
	DimensionStatus string   `json:"dimension_status"`
	Tags            []string `json:"tags"`
	Color           string   `json:"color"`
	RowVersion      int      `json:"version"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`
}

type PlanVersion struct {
	ID                string                `json:"id"`
	Code              string                `json:"code"`
	Name              string                `json:"name"`
	VersionNo         int                   `json:"version_no"`
	StoreType         string                `json:"store_type"`
	FixtureTemplateID string                `json:"fixture_template_id"`
	Fixture           *Fixture              `json:"fixture,omitempty"`
	EffectiveFrom     string                `json:"effective_from"`
	EffectiveTo       string                `json:"effective_to"`
	Status            string                `json:"status"`
	DimensionVerified bool                  `json:"dimension_verified"`
	AuthorID          int64                 `json:"author_id"`
	AuthorName        string                `json:"author_name"`
	ReviewerID        int64                 `json:"reviewer_id"`
	ReviewerName      string                `json:"reviewer_name"`
	ReviewNote        string                `json:"review_note"`
	WithdrawReason    string                `json:"withdraw_reason"`
	Placements        []PlanPlacement       `json:"placements,omitempty"`
	PlacementCount    int                   `json:"placement_count"`
	RequiredCount     int                   `json:"required_count"`
	Validation        *PlanValidationResult `json:"validation,omitempty"`
	AllowedActions    []string              `json:"allowed_actions"`
	RowVersion        int                   `json:"version"`
	CreatedAt         string                `json:"created_at"`
	UpdatedAt         string                `json:"updated_at"`
}

type PlanPlacement struct {
	ID                    string       `json:"id"`
	VersionID             string       `json:"version_id"`
	SlotKey               string       `json:"slot_key"`
	ShelfLevel            int          `json:"shelf_level"`
	ItemID                string       `json:"item_id"`
	Item                  *DisplayItem `json:"item,omitempty"`
	Orientation           string       `json:"orientation"`
	Facings               int          `json:"facings"`
	GapMM                 int          `json:"gap_mm"`
	TargetQuantity        int          `json:"target_quantity"`
	Required              bool         `json:"required"`
	ForbiddenAdjacentTags []string     `json:"forbidden_adjacent_tags"`
	OrientedWidthMM       int          `json:"oriented_width_mm"`
	OrientedHeightMM      int          `json:"oriented_height_mm"`
	OrientedDepthMM       int          `json:"oriented_depth_mm"`
	TotalWidthMM          int          `json:"total_width_mm"`
}

type ValidationIssue struct {
	Severity string `json:"severity"` // error | warning
	Code     string `json:"code"`
	SlotKey  string `json:"slot_key,omitempty"`
	Level    int    `json:"level,omitempty"`
	Message  string `json:"message"`
}

type ShelfUtilization struct {
	Level         int     `json:"level"`
	UsableWidthMM int     `json:"usable_width_mm"`
	UsedWidthMM   int     `json:"used_width_mm"`
	ClearHeightMM int     `json:"clear_height_mm"`
	Utilization   float64 `json:"utilization_pct"`
	Overflow      bool    `json:"overflow"`
}

type PlanValidationResult struct {
	Valid             bool               `json:"valid"`
	DimensionVerified bool               `json:"dimension_verified"`
	BlockingCount     int                `json:"blocking_count"`
	WarningCount      int                `json:"warning_count"`
	ShelfSummary      []ShelfUtilization `json:"shelf_summary"`
	Issues            []ValidationIssue  `json:"issues"`
}

type PlanAssignment struct {
	ID              string `json:"id"`
	VersionID       string `json:"version_id"`
	PlanCode        string `json:"plan_code"`
	PlanName        string `json:"plan_name"`
	PlanVersionNo   int    `json:"plan_version_no"`
	PlanStatus      string `json:"plan_status"`
	StoreID         string `json:"store_id"`
	StoreCode       string `json:"store_code"`
	StoreName       string `json:"store_name"`
	RegionID        string `json:"region_id"`
	FixtureID       string `json:"fixture_id"`
	FixtureCode     string `json:"fixture_code"`
	FixtureName     string `json:"fixture_name"`
	FromAt          string `json:"from_at"`
	ToAt            string `json:"to_at"`
	ExceptionRef    string `json:"exception_ref"`
	Status          string `json:"status"`
	RowVersion      int    `json:"version"`
	CreatedAt       string `json:"created_at"`
	UpdatedAt       string `json:"updated_at"`
}

type AssignmentPreviewItem struct {
	StoreID     string `json:"store_id"`
	StoreName   string `json:"store_name"`
	FixtureID   string `json:"fixture_id"`
	FixtureCode string `json:"fixture_code"`
	OK          bool   `json:"ok"`
	Conflict    string `json:"conflict,omitempty"`
	ConflictID  string `json:"conflict_assignment_id,omitempty"`
	Warning     string `json:"warning,omitempty"`
}

type AssignmentPreviewResult struct {
	CanAssign     bool                    `json:"can_assign"`
	ConflictCount int                     `json:"conflict_count"`
	Items         []AssignmentPreviewItem `json:"items"`
}

type VisitSchedule struct {
	ID         string `json:"id"`
	StoreID    string `json:"store_id"`
	StoreName  string `json:"store_name"`
	Recurrence string `json:"recurrence"`
	Timezone   string `json:"timezone"`
	NextAt     string `json:"next_at"`
	ExecutorID int64  `json:"executor_id"`
	ReviewerID int64  `json:"reviewer_id"`
	Status     string `json:"status"`
	RowVersion int    `json:"version"`
	CreatedAt  string `json:"created_at"`
	UpdatedAt  string `json:"updated_at"`
}

type PhotoAnnotation struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	W     float64 `json:"w"`
	H     float64 `json:"h"`
	Label string  `json:"label"`
}

type PhotoEvidence struct {
	ID             string            `json:"id"`
	CheckID        string            `json:"check_id"`
	FileID         string            `json:"file_id"`
	Kind           string            `json:"kind"` // overview | detail | fix
	CapturedAt     string            `json:"captured_at"`
	CapturedSource string            `json:"captured_source"`
	UploadedAt     string            `json:"uploaded_at"`
	ExifPolicy     string            `json:"exif_policy"`
	Annotations    []PhotoAnnotation `json:"annotations"`
	DownloadURL    string            `json:"download_url"`
	OriginalURL    string            `json:"original_url"`
}

type VisitExemption struct {
	ID             string `json:"id"`
	CheckID        string `json:"check_id"`
	VisitID        string `json:"visit_id"`
	SlotKey        string `json:"slot_key"`
	StoreName      string `json:"store_name,omitempty"`
	RequesterID    int64  `json:"requester_id"`
	RequesterName  string `json:"requester_name"`
	ApproverID     int64  `json:"approver_id"`
	ApproverName   string `json:"approver_name"`
	Reason         string `json:"reason"`
	ReviewNote     string `json:"review_note"`
	EvidenceFileID string `json:"evidence_file_id"`
	Status         string `json:"status"` // pending | approved | rejected
	RowVersion     int    `json:"version"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

type DisplayVerification struct {
	ID             string `json:"id"`
	IssueID        string `json:"issue_id"`
	VerifierID     int64  `json:"verifier_id"`
	VerifierName   string `json:"verifier_name"`
	Result         string `json:"result"` // pass | reject
	Note           string `json:"note"`
	EvidenceFileID string `json:"evidence_file_id"`
	DownloadURL    string `json:"download_url,omitempty"`
	CreatedAt      string `json:"created_at"`
}

type DisplayIssue struct {
	ID               string                `json:"id"`
	CheckID          string                `json:"check_id"`
	VisitID          string                `json:"visit_id"`
	StoreID          string                `json:"store_id"`
	StoreName        string                `json:"store_name"`
	RegionID         string                `json:"region_id"`
	FixtureCode      string                `json:"fixture_code"`
	SlotKey          string                `json:"slot_key"`
	ItemName         string                `json:"item_name"`
	OwnerID          int64                 `json:"owner_id"`
	OwnerName        string                `json:"owner_name"`
	DueAt            string                `json:"due_at"`
	Reason           string                `json:"reason"` // out_of_stock | misplaced | insufficient_facings | damaged_material | missing_photo
	DetailNote       string                `json:"detail_note"`
	Status           string                `json:"status"` // open | fixing | pending_verify | verified
	FixSubmitterID   int64                 `json:"fix_submitter_id"`
	FixSubmitterName string                `json:"fix_submitter_name"`
	FixNote          string                `json:"fix_note"`
	FixEvidenceID    string                `json:"fix_evidence_file_id"`
	FixDownloadURL   string                `json:"fix_download_url,omitempty"`
	OriginalPhotoURL string                `json:"original_photo_url,omitempty"`
	ReplenishmentRef string                `json:"replenishment_ref"`
	Verifications    []DisplayVerification `json:"verifications,omitempty"`
	AllowedActions   []string              `json:"allowed_actions"`
	RowVersion       int                   `json:"version"`
	CreatedAt        string                `json:"created_at"`
	UpdatedAt        string                `json:"updated_at"`
}

type VisitCheck struct {
	ID             string          `json:"id"`
	VisitID        string          `json:"visit_id"`
	SlotKey        string          `json:"slot_key"`
	ItemID         string          `json:"item_id"`
	ItemName       string          `json:"item_name"`
	TargetFacings  int             `json:"target_facings"`
	Required       bool            `json:"required"`
	Result         string          `json:"result"` // pass | fail | not_applicable | unverified | pending
	ActualFacings  int             `json:"actual_facings"`
	Reason         string          `json:"reason"`
	Status         string          `json:"status"` // draft | submitted | verified
	Photos         []PhotoEvidence `json:"photos"`
	Exemption      *VisitExemption `json:"exemption,omitempty"`
	Issue          *DisplayIssue   `json:"issue,omitempty"`
	RowVersion     int             `json:"version"`
	UpdatedAt      string          `json:"updated_at"`
}

type Visit struct {
	ID                        string       `json:"id"`
	AssignmentID              string       `json:"assignment_id"`
	PlanVersionID             string       `json:"plan_version_id"`
	PlanCode                  string       `json:"plan_code"`
	PlanName                  string       `json:"plan_name"`
	PlanVersionNo             int          `json:"plan_version_no"`
	PlanStatus                string       `json:"plan_status"`
	StoreID                   string       `json:"store_id"`
	StoreCode                 string       `json:"store_code"`
	StoreName                 string       `json:"store_name"`
	RegionID                  string       `json:"region_id"`
	RegionName                string       `json:"region_name"`
	FixtureID                 string       `json:"fixture_id"`
	FixtureCode               string       `json:"fixture_code"`
	FixtureName               string       `json:"fixture_name"`
	Occurrence                string       `json:"occurrence"`
	ExecutorID                int64        `json:"executor_id"`
	ExecutorName              string       `json:"executor_name"`
	ReviewerID                int64        `json:"reviewer_id"`
	ReviewerName              string       `json:"reviewer_name"`
	DueAt                     string       `json:"due_at"`
	Status                    string       `json:"status"`
	PauseReason               string       `json:"pause_reason"`
	TerminationReason         string       `json:"termination_reason"`
	ReplacedByVisitID         string       `json:"replaced_by_visit_id"`
	SubmittedAt               string       `json:"submitted_at"`
	ReviewedAt                string       `json:"reviewed_at"`
	ReviewNote                string       `json:"review_note"`
	RawApplicableSlots        int          `json:"raw_applicable_slots"`
	RawPassedSlots            int          `json:"raw_passed_slots"`
	RawUnverifiedSlots        int          `json:"raw_unverified_slots"`
	RawCompliancePct          float64      `json:"raw_compliance_pct"`
	PreExemptionApplicable    int          `json:"pre_exemption_applicable_slots"`
	PreExemptionCompliancePct float64      `json:"pre_exemption_compliance_pct"`
	PostFixPassedSlots        int          `json:"post_fix_passed_slots"`
	PostFixCompliancePct      float64      `json:"post_fix_compliance_pct"`
	OpenIssueCount            int          `json:"open_issue_count"`
	Fixture                   *Fixture     `json:"fixture,omitempty"`
	PlanVersion               *PlanVersion `json:"plan_version,omitempty"`
	Checks                    []VisitCheck `json:"checks,omitempty"`
	AllowedActions            []string     `json:"allowed_actions"`
	RowVersion                int          `json:"version"`
	CreatedAt                 string       `json:"created_at"`
	UpdatedAt                 string       `json:"updated_at"`
}

type FileRecord struct {
	ID                   string `json:"id"`
	StorageKey           string `json:"-"`
	DerivativeStorageKey string `json:"-"`
	OrigName             string `json:"orig_name"`
	MimeType             string `json:"mime_type"`
	SizeBytes            int64  `json:"size_bytes"`
	DerivativeSizeBytes  int64  `json:"derivative_size_bytes"`
	SHA256               string `json:"sha256"`
	Width                int    `json:"width"`
	Height               int    `json:"height"`
	RegionID             string `json:"region_id"`
	StoreID              string `json:"store_id"`
	ExifPolicy           string `json:"exif_policy"`
	HadGPSExif           bool   `json:"had_gps_exif"`
	CapturedAt           string `json:"captured_at"`
	CapturedSource       string `json:"captured_source"`
	UploadedBy           int64  `json:"uploaded_by"`
	UploadedByName       string `json:"uploaded_by_name"`
	DownloadURL          string `json:"download_url"`
	OriginalURL          string `json:"original_url"`
	QuotaWarning         bool   `json:"quota_warning"`
	QuotaUsagePct        float64 `json:"quota_usage_pct"`
	CreatedAt            string `json:"created_at"`
}

type StoreComplianceRow struct {
	StoreID              string  `json:"store_id"`
	StoreCode            string  `json:"store_code"`
	StoreName            string  `json:"store_name"`
	RegionID             string  `json:"region_id"`
	RegionName           string  `json:"region_name"`
	SubmittedVisits      int     `json:"submitted_visits"`
	IncompleteVisits     int     `json:"incomplete_visits"`
	PausedVisits         int     `json:"paused_visits"`
	ApplicableSlots      int     `json:"applicable_slots"`
	RawPassedSlots       int     `json:"raw_passed_slots"`
	PostFixPassedSlots   int     `json:"post_fix_passed_slots"`
	UnverifiedSlots      int     `json:"unverified_slots"`
	MissingMustHaveSlots int     `json:"missing_must_have_slots"`
	OpenIssues           int     `json:"open_issues"`
	RawCompliancePct     float64 `json:"raw_compliance_pct"`
	PostFixCompliancePct float64 `json:"post_fix_compliance_pct"`
}

type PlanogramMetrics struct {
	AsOf                 string               `json:"as_of"`
	RegionFilter         string               `json:"region_filter"`
	TotalStores          int                  `json:"total_stores"`
	ActivePlanVersions   int                  `json:"active_plan_versions"`
	SubmittedVisits      int                  `json:"submitted_visits"`
	IncompleteVisits     int                  `json:"incomplete_visits"`
	PausedVisits         int                  `json:"paused_visits"`
	ApplicableSlots      int                  `json:"applicable_slots"`
	RawPassedSlots       int                  `json:"raw_passed_slots"`
	PostFixPassedSlots   int                  `json:"post_fix_passed_slots"`
	UnverifiedSlots      int                  `json:"unverified_slots"`
	MissingMustHaveSlots int                  `json:"missing_must_have_slots"`
	OpenIssues           int                  `json:"open_issues"`
	PendingExemptions    int                  `json:"pending_exemptions"`
	RawCompliancePct     float64              `json:"raw_compliance_pct"`
	PostFixCompliancePct float64              `json:"post_fix_compliance_pct"`
	Stores               []StoreComplianceRow `json:"stores"`
}

type AuditEvent struct {
	ID         string `json:"id"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	Action     string `json:"action"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	BeforeJSON string `json:"before_json,omitempty"`
	AfterJSON  string `json:"after_json,omitempty"`
	Reason     string `json:"reason"`
	Source     string `json:"source"`
	RequestID  string `json:"request_id"`
	CreatedAt  string `json:"created_at"`
}

type JobRecord struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Status      string `json:"status"`
	Attempts    int    `json:"attempts"`
	ResultJSON  string `json:"result_json"`
	FileID      string `json:"file_id,omitempty"`
	DownloadURL string `json:"download_url,omitempty"`
	LastError   string `json:"last_error,omitempty"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type ImportRow struct {
	ID             string `json:"id"`
	RowNum         int    `json:"row_num"`
	SourceKey      string `json:"source_key"`
	RawJSON        string `json:"raw_json"`
	NormalizedJSON string `json:"normalized_json"`
	Status         string `json:"status"`
	ErrorMessage   string `json:"error_message"`
	ActionTaken    string `json:"action_taken"`
}

type ImportRun struct {
	ID           string      `json:"id"`
	Kind         string      `json:"kind"`
	Filename     string      `json:"filename"`
	Status       string      `json:"status"`
	TotalRows    int         `json:"total_rows"`
	ValidRows    int         `json:"valid_rows"`
	ErrorRows    int         `json:"error_rows"`
	CreatedCount int         `json:"created_count"`
	UpdatedCount int         `json:"updated_count"`
	SkippedCount int         `json:"skipped_count"`
	Rows         []ImportRow `json:"rows,omitempty"`
	CreatedAt    string      `json:"created_at"`
	UpdatedAt    string      `json:"updated_at"`
}

type Template struct {
	ID             string            `json:"id"`
	Code           string            `json:"code"`
	Name           string            `json:"name"`
	Kind           string            `json:"kind"`
	CurrentVersion int               `json:"current_version"`
	Versions       []TemplateVersion `json:"versions,omitempty"`
	CreatedAt      string            `json:"created_at"`
	UpdatedAt      string            `json:"updated_at"`
}

type TemplateVersion struct {
	ID         string `json:"id"`
	TemplateID string `json:"template_id"`
	VersionNo  int    `json:"version_no"`
	SchemaJSON string `json:"schema_json"`
	CreatedBy  int64  `json:"created_by"`
	CreatedAt  string `json:"created_at"`
}
