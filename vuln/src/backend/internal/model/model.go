package model

import "fmt"

const (
	DefaultWorkspaceID = "default"
	DefaultDomainID    = "ecommerce-core"
)

type FieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

type APIError struct {
	Status      int          `json:"-"`
	RequestID   string       `json:"request_id,omitempty"`
	Code        string       `json:"code"`
	Message     string       `json:"message"`
	FieldErrors []FieldError `json:"field_errors,omitempty"`
}

func (e *APIError) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func NewError(status int, code, message string, fields ...FieldError) *APIError {
	return &APIError{
		Status:      status,
		Code:        code,
		Message:     message,
		FieldErrors: fields,
	}
}

type Permissions struct {
	CanManageSettings   bool `json:"can_manage_settings"`
	CanManageSystems    bool `json:"can_manage_systems"`
	CanImportScans      bool `json:"can_import_scans"`
	CanTriage           bool `json:"can_triage"`
	CanAssign           bool `json:"can_assign"`
	CanRemediate        bool `json:"can_remediate"`
	CanVerifyRetest     bool `json:"can_verify_retest"`
	CanRequestException bool `json:"can_request_exception"`
	CanApproveException bool `json:"can_approve_exception"`
	CanApproveExtension bool `json:"can_approve_extension"`
	CanMergeSplit       bool `json:"can_merge_split"`
	CanReopen           bool `json:"can_reopen"`
	CanExport           bool `json:"can_export"`
	CanViewAudit        bool `json:"can_view_audit"`
	CanReadAllSystems   bool `json:"can_read_all_systems"`
}

type User struct {
	ID             int64       `json:"id"`
	Nickname       string      `json:"nickname"`
	Email          string      `json:"email"`
	Avatar         string      `json:"avatar"`
	Profession     string      `json:"profession"`
	DepartmentIDs  []int       `json:"department_ids"`
	DepartmentName string      `json:"department_name"`
	IsSystemAdmin  bool        `json:"is_system_admin"`
	IsAdmin        bool        `json:"is_admin"`
	AssignedRole   string      `json:"assigned_role"`
	Role           string      `json:"role"`
	ScopedSystems  []string    `json:"scoped_systems"`
	Permissions    Permissions `json:"permissions"`
	Token          string      `json:"-"`
}

type RoleBinding struct {
	ID            string   `json:"id"`
	WorkspaceID   string   `json:"workspace_id"`
	DomainID      string   `json:"domain_id"`
	UserID        int64    `json:"user_id"`
	DisplayName   string   `json:"display_name"`
	Role          string   `json:"role"`
	SystemIDs     []string `json:"system_ids"`
	Status        string   `json:"status"`
	UpdatedBy     int64    `json:"updated_by"`
	CreatedAt     string   `json:"created_at"`
	UpdatedAt     string   `json:"updated_at"`
}

type System struct {
	ID            string   `json:"id"`
	WorkspaceID   string   `json:"workspace_id"`
	DomainID      string   `json:"domain_id"`
	Code          string   `json:"code"`
	Name          string   `json:"name"`
	Description   string   `json:"description"`
	OwnerID       int64    `json:"owner_id"`
	OwnerName     string   `json:"owner_name"`
	Criticality   string   `json:"criticality"`
	Exposure      string   `json:"exposure"`
	Status        string   `json:"status"`
	OpenCount     int      `json:"open_count"`
	OverdueCount  int      `json:"overdue_count"`
	AssetCount    int      `json:"asset_count"`
	RowVersion    int      `json:"version"`
	AllowedAction []string `json:"allowed_actions"`
	CreatedAt     string   `json:"created_at"`
	UpdatedAt     string   `json:"updated_at"`
}

type AssetRef struct {
	ID              string `json:"id"`
	SystemID        string `json:"system_id"`
	SystemCode      string `json:"system_code,omitempty"`
	Source          string `json:"source"`
	ExternalKey     string `json:"external_key"`
	LocatorRedacted string `json:"locator_redacted"`
	ComponentName   string `json:"component_name"`
	Environment     string `json:"environment"`
	RowVersion      int    `json:"version"`
	CreatedAt       string `json:"created_at"`
	UpdatedAt       string `json:"updated_at"`
}

type VulnerabilityDef struct {
	ID              string `json:"id"`
	Namespace       string `json:"namespace"`
	RuleKey         string `json:"rule_key"`
	Title           string `json:"title"`
	Description     string `json:"description"`
	CVE             string `json:"cve"`
	CWE             string `json:"cwe"`
	CVSSVersion     string `json:"cvss_version"`
	CVSSVector      string `json:"cvss_vector"`
	CVSSScoreScaled int    `json:"cvss_score_scaled"` // e.g., 81 => 8.1; -1 => unknown
	CVSSScoreText   string `json:"cvss_score_text"`
	KEVFlag         bool   `json:"kev_flag"`
	KEVSourceDate   string `json:"kev_source_date"`
	AdvisorySummary string `json:"advisory_summary"`
	PatchAvailable  string `json:"patch_available"` // yes, no, unknown
	RowVersion      int    `json:"version"`
	CreatedAt       string `json:"created_at"`
	UpdatedAt       string `json:"updated_at"`
}

type ScanRun struct {
	ID              string   `json:"id"`
	WorkspaceID     string   `json:"workspace_id"`
	DomainID        string   `json:"domain_id"`
	Source          string   `json:"source"`
	Format          string   `json:"format"`
	ExternalRunKey  string   `json:"external_run_key"`
	FileID          string   `json:"file_id"`
	SystemID        string   `json:"system_id"`
	SystemCode      string   `json:"system_code,omitempty"`
	SystemName      string   `json:"system_name,omitempty"`
	StartedAt       string   `json:"started_at"`
	CompletedAt     string   `json:"completed_at"`
	ScopeManifest   string   `json:"scope_manifest"`
	IsCompleteScope bool     `json:"is_complete_scope"`
	CoverageProof   string   `json:"coverage_proof"`
	Status          string   `json:"status"`
	TotalRows       int      `json:"total_rows"`
	ImportedRows    int      `json:"imported_rows"`
	MergedCount     int      `json:"merged_count"`
	NewInstances    int      `json:"new_instances"`
	ReopenedCount   int      `json:"reopened_count"`
	SuggestedRetest int      `json:"suggested_retest_count"`
	ErrorRows       int      `json:"error_rows"`
	UncoveredCount  int      `json:"uncovered_count"`
	RedactedCount   int      `json:"redacted_count"`
	RemoteURLBlocked int     `json:"remote_url_blocked"`
	CreatedBy       int64    `json:"created_by"`
	CreatedByName   string   `json:"created_by_name"`
	RowVersion      int      `json:"version"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`
}

type Observation struct {
	ID                string `json:"id"`
	ScanID            string `json:"scan_id"`
	ScanSource        string `json:"scan_source,omitempty"`
	ScanExternalKey   string `json:"scan_external_key,omitempty"`
	AssetID           string `json:"asset_id"`
	DefinitionID      string `json:"definition_id"`
	LocationHash      string `json:"location_hash"`
	ComponentLocation string `json:"component_location"`
	SourceFindingKey  string `json:"source_finding_key"`
	EvidenceRedacted  string `json:"evidence_redacted"`
	FixedVersion      string `json:"fixed_version"`
	RawSeverity       string `json:"raw_severity"`
	ObservedAt        string `json:"observed_at"`
	CreatedAt         string `json:"created_at"`
}

type InstanceCycle struct {
	ID              string `json:"id"`
	InstanceID      string `json:"instance_id"`
	CycleNo         int    `json:"cycle_no"`
	OpenedAt        string `json:"opened_at"`
	ResolvedAt      string `json:"resolved_at"`
	DurationSec     int64  `json:"duration_sec"`
	OriginalSLADue  string `json:"original_sla_due"`
	EffectiveSLADue string `json:"effective_sla_due"`
	Outcome         string `json:"outcome"`
	ReopenReason    string `json:"reopen_reason"`
	CreatedAt       string `json:"created_at"`
}

type IdentityAlias struct {
	ID          string `json:"id"`
	InstanceID  string `json:"instance_id"`
	Source      string `json:"source"`
	Fingerprint string `json:"fingerprint"`
	AliasKind   string `json:"alias_kind"`
	Reason      string `json:"reason"`
	ActorID     int64  `json:"actor_id"`
	CreatedAt   string `json:"created_at"`
}

type Retest struct {
	ID               string `json:"id"`
	InstanceID       string `json:"instance_id"`
	CycleNo          int    `json:"cycle_no"`
	ScanRunID        string `json:"scan_run_id"`
	VerifierID       int64  `json:"verifier_id"`
	VerifierName     string `json:"verifier_name"`
	CoverageManifest string `json:"coverage_manifest"`
	Result           string `json:"result"` // passed, failed
	Notes            string `json:"notes"`
	EvidenceFileID   string `json:"evidence_file_id"`
	VerifiedAt       string `json:"verified_at"`
	CreatedAt        string `json:"created_at"`
}

type ExceptionRecord struct {
	ID                  string   `json:"id"`
	InstanceID          string   `json:"instance_id"`
	InstanceCode        string   `json:"instance_code,omitempty"`
	InstanceTitle       string   `json:"instance_title,omitempty"`
	SystemCode          string   `json:"system_code,omitempty"`
	Type                string   `json:"type"` // false_positive, accepted_risk
	Reason              string   `json:"reason"`
	CompensatingControl string   `json:"compensating_control"`
	EvidenceFileID      string   `json:"evidence_file_id"`
	RequesterID         int64    `json:"requester_id"`
	RequesterName       string   `json:"requester_name"`
	ApproverID          int64    `json:"approver_id"`
	ApproverName        string   `json:"approver_name"`
	ExpiresAt           string   `json:"expires_at"`
	PreviousStatus      string   `json:"previous_status"`
	Status              string   `json:"status"` // pending, approved, rejected, expired, revoked
	ReviewNote          string   `json:"review_note"`
	RevokeReason        string   `json:"revoke_reason"`
	RowVersion          int      `json:"version"`
	AllowedActions      []string `json:"allowed_actions"`
	CreatedAt           string   `json:"created_at"`
	UpdatedAt           string   `json:"updated_at"`
}

type SLAExtension struct {
	ID             string `json:"id"`
	InstanceID     string `json:"instance_id"`
	CycleNo        int    `json:"cycle_no"`
	OriginalSLADue string `json:"original_sla_due"`
	NewSLADue      string `json:"new_sla_due"`
	Reason         string `json:"reason"`
	ApproverID     int64  `json:"approver_id"`
	ApproverName   string `json:"approver_name"`
	CreatedAt      string `json:"created_at"`
}

type InstanceEvent struct {
	ID         string `json:"id"`
	InstanceID string `json:"instance_id"`
	CycleNo    int    `json:"cycle_no"`
	FromState  string `json:"from_state"`
	ToState    string `json:"to_state"`
	Action     string `json:"action"`
	Reason     string `json:"reason"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	CreatedAt  string `json:"created_at"`
}

type TaskLink struct {
	ID              string `json:"id"`
	EntityType      string `json:"entity_type"`
	EntityID        string `json:"entity_id"`
	ExternalTaskID  string `json:"external_task_id"`
	TaskTitle       string `json:"task_title"`
	ProjectID       string `json:"project_id"`
	AssigneeName    string `json:"assignee_name"`
	CreatedBy       int64  `json:"created_by"`
	CreatedByName   string `json:"created_by_name"`
	CreatedAt       string `json:"created_at"`
}

type Instance struct {
	ID                   string            `json:"id"`
	WorkspaceID          string            `json:"workspace_id"`
	DomainID             string            `json:"domain_id"`
	InstanceCode         string            `json:"instance_code"`
	SystemID             string            `json:"system_id"`
	SystemCode           string            `json:"system_code"`
	SystemName           string            `json:"system_name"`
	SystemCriticality    string            `json:"system_criticality"`
	AssetID              string            `json:"asset_id"`
	AssetExternalKey     string            `json:"asset_external_key"`
	LocatorRedacted      string            `json:"locator_redacted"`
	DefinitionID         string            `json:"definition_id"`
	RuleKey              string            `json:"rule_key"`
	RuleNamespace        string            `json:"rule_namespace"`
	Title                string            `json:"title"`
	CVE                  string            `json:"cve"`
	CWE                  string            `json:"cwe"`
	CVSSVersion          string            `json:"cvss_version"`
	CVSSVector           string            `json:"cvss_vector"`
	CVSSScoreScaled      int               `json:"cvss_score_scaled"`
	CVSSScoreText        string            `json:"cvss_score_text"`
	KEVFlag              bool              `json:"kev_flag"`
	KEVSourceDate        string            `json:"kev_source_date"`
	PatchAvailable       string            `json:"patch_available"`
	AdvisorySummary      string            `json:"advisory_summary"`
	LocationHash         string            `json:"location_hash"`
	ComponentLocation    string            `json:"component_location"`
	FirstSeen            string            `json:"first_seen"`
	LastSeen             string            `json:"last_seen"`
	Status               string            `json:"status"`
	Priority             string            `json:"priority"`          // critical, high, medium, low, unknown
	OriginalPriority     string            `json:"original_priority"`
	SLADue               string            `json:"sla_due"`           // YYYY-MM-DD
	OriginalSLADue       string            `json:"original_sla_due"`  // immutable baseline for cycle
	IsOverdue            bool              `json:"is_overdue"`
	OverdueDays          int               `json:"overdue_days"`
	CycleNo              int               `json:"cycle_no"`
	OwnerID              int64             `json:"owner_id"`
	OwnerName            string            `json:"owner_name"`
	FixSubmitterID       int64             `json:"fix_submitter_id"`
	FixSubmitterName     string            `json:"fix_submitter_name"`
	FixChangeRef         string            `json:"fix_change_ref"`
	FixEvidence          string            `json:"fix_evidence"`
	BlockedReason        string            `json:"blocked_reason"`
	LastRetestSuggestion string            `json:"last_retest_suggestion"`
	ResolvedAt           string            `json:"resolved_at"`
	ResolvedDurationSec  int64             `json:"resolved_duration_sec"`
	ObservationCount     int               `json:"observation_count"`
	Sources              []string          `json:"sources"`
	RowVersion           int               `json:"version"`
	AllowedActions       []string          `json:"allowed_actions"`
	CreatedAt            string            `json:"created_at"`
	UpdatedAt            string            `json:"updated_at"`

	// Expanded detail fields (populated in GetInstance)
	Observations   []Observation     `json:"observations,omitempty"`
	Cycles         []InstanceCycle   `json:"cycles,omitempty"`
	Retests        []Retest          `json:"retests,omitempty"`
	Exceptions     []ExceptionRecord `json:"exceptions,omitempty"`
	Extensions     []SLAExtension    `json:"extensions,omitempty"`
	Aliases        []IdentityAlias   `json:"aliases,omitempty"`
	Events         []InstanceEvent   `json:"events,omitempty"`
	TaskLinks      []TaskLink        `json:"task_links,omitempty"`
	PlanIDs        []string          `json:"plan_ids,omitempty"`
}

type RemediationPlan struct {
	ID            string     `json:"id"`
	WorkspaceID   string     `json:"workspace_id"`
	DomainID      string     `json:"domain_id"`
	PlanCode      string     `json:"plan_code"`
	Title         string     `json:"title"`
	OwnerID       int64      `json:"owner_id"`
	OwnerName     string     `json:"owner_name"`
	TargetDate    string     `json:"target_date"`
	ChangeRef     string     `json:"change_ref"`
	Notes         string     `json:"notes"`
	Status        string     `json:"status"` // draft, active, completed, cancelled
	InstanceIDs   []string   `json:"instance_ids"`
	InstanceCount int        `json:"instance_count"`
	ResolvedCount int        `json:"resolved_count"`
	RowVersion    int        `json:"version"`
	AllowedAction []string   `json:"allowed_actions"`
	CreatedAt     string     `json:"created_at"`
	UpdatedAt     string     `json:"updated_at"`
}

type AuditEvent struct {
	ID         string `json:"id"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	Action     string `json:"action"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	ActorRole  string `json:"actor_role"`
	BeforeJSON string `json:"before_json"`
	AfterJSON  string `json:"after_json"`
	Reason     string `json:"reason"`
	Source     string `json:"source"`
	RequestID  string `json:"request_id"`
	CreatedAt  string `json:"created_at"`
}

type StoredFile struct {
	ID             string `json:"id"`
	FileKey        string `json:"file_key"`
	SHA256         string `json:"sha256"`
	Filename       string `json:"filename"`
	ContentType    string `json:"content_type"`
	SizeBytes      int64  `json:"size_bytes"`
	EntityType     string `json:"entity_type"`
	EntityID       string `json:"entity_id"`
	UploadedBy     int64  `json:"uploaded_by"`
	UploadedByName string `json:"uploaded_by_name"`
	CreatedAt      string `json:"created_at"`
}

type JobRecord struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	DedupKey    string `json:"dedup_key"`
	Status      string `json:"status"`
	PayloadJSON string `json:"payload_json"`
	ResultJSON  string `json:"result_json"`
	Attempts    int    `json:"attempts"`
	LastError   string `json:"last_error"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type ExportRun struct {
	ID             string `json:"id"`
	Kind           string `json:"kind"`
	FilterSnapshot string `json:"filter_snapshot"`
	Timezone       string `json:"timezone"`
	RowCount       int    `json:"row_count"`
	Status         string `json:"status"`
	FilePath       string `json:"-"`
	ExpiresAt      string `json:"expires_at"`
	CreatedBy      int64  `json:"created_by"`
	CreatedByName  string `json:"created_by_name"`
	CreatedAt      string `json:"created_at"`
}

type ImportPreviewRow struct {
	RowNo             int    `json:"row_no"`
	Valid             bool   `json:"valid"`
	Error             string `json:"error,omitempty"`
	SystemCode        string `json:"system_code"`
	AssetExternalKey  string `json:"asset_external_key"`
	LocatorRedacted   string `json:"locator_redacted"`
	RuleNamespace     string `json:"rule_namespace"`
	RuleKey           string `json:"rule_key"`
	Title             string `json:"title"`
	CVE               string `json:"cve"`
	CWE               string `json:"cwe"`
	CVSSVersion       string `json:"cvss_version"`
	CVSSVector        string `json:"cvss_vector"`
	CVSSScoreScaled   int    `json:"cvss_score_scaled"`
	ComponentLocation string `json:"component_location"`
	LocationHash      string `json:"location_hash"`
	SourceFindingKey  string `json:"source_finding_key"`
	EvidenceRedacted  string `json:"evidence_redacted"`
	FixedVersion      string `json:"fixed_version"`
	RawSeverity       string `json:"raw_severity"`
	RedactedSecrets   int    `json:"redacted_secrets"`
	BlockedURLs       int    `json:"blocked_urls"`
}

type ImportRun struct {
	ID               string             `json:"id"`
	Kind             string             `json:"kind"` // scan_import
	Format           string             `json:"format"`
	Source           string             `json:"source"`
	SystemID         string             `json:"system_id"`
	ExternalRunKey   string             `json:"external_run_key"`
	ScopeManifest    string             `json:"scope_manifest"`
	IsCompleteScope  bool               `json:"is_complete_scope"`
	CoverageProof    string             `json:"coverage_proof"`
	FileID           string             `json:"file_id"`
	Status           string             `json:"status"` // previewed, committed, failed
	TotalRows        int                `json:"total_rows"`
	ValidRows        int                `json:"valid_rows"`
	ErrorRows        int                `json:"error_rows"`
	RedactedCount    int                `json:"redacted_count"`
	RemoteURLBlocked int                `json:"remote_url_blocked"`
	Warnings         []string           `json:"warnings"`
	ScanRunID        string             `json:"scan_run_id,omitempty"`
	PreviewRows      []ImportPreviewRow `json:"preview_rows,omitempty"`
	CreatedBy        int64              `json:"created_by"`
	CreatedAt        string             `json:"created_at"`
	UpdatedAt        string             `json:"updated_at"`
}

type TemplateItem struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Name           string `json:"name"`
	Format         string `json:"format"`
	LatestVersion  int    `json:"latest_version"`
	MappingJSON    string `json:"mapping_json"`
	SampleContent  string `json:"sample_content"`
	Status         string `json:"status"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

type SavedView struct {
	ID         string `json:"id"`
	UserID     int64  `json:"user_id"`
	Tab        string `json:"tab"`
	Name       string `json:"name"`
	FilterJSON string `json:"filter_json"`
	CreatedAt  string `json:"created_at"`
}

type Settings struct {
	OrgName             string         `json:"org_name"`
	Timezone            string         `json:"timezone"`
	SLADaysByPriority   map[string]int `json:"sla_days_by_priority"`
	MaxUploadMB         int64          `json:"max_upload_mb"`
	WorkspaceQuotaBytes int64          `json:"workspace_quota_bytes"`
	UsedStorageBytes    int64          `json:"used_storage_bytes"`
	StorageWarnPct      int            `json:"storage_warn_pct"`
	RetentionDays       int            `json:"retention_days"`
	LegalHoldEnabled    bool           `json:"legal_hold_enabled"`
}

type DashboardSummary struct {
	AsOf               string         `json:"as_of"`
	Timezone           string         `json:"timezone"`
	TotalActive        int            `json:"total_active"`
	NewCount           int            `json:"new_count"`
	TriagedCount       int            `json:"triaged_count"`
	RemediatingCount   int            `json:"remediating_count"`
	PendingRetestCount int            `json:"pending_retest_count"`
	ResolvedCount      int            `json:"resolved_count"`
	ReopenedCount      int            `json:"reopened_count"`
	AcceptedRiskCount  int            `json:"accepted_risk_count"`
	FalsePositiveCount int            `json:"false_positive_count"`
	OverdueCount       int            `json:"overdue_count"`
	ExpiringSoonCount  int            `json:"expiring_soon_count"`
	ByPriority         map[string]int `json:"by_priority"`
	SystemCount        int            `json:"system_count"`
	ScanRunCount       int            `json:"scan_run_count"`
	ActivePlanCount    int            `json:"active_plan_count"`
	PendingExceptions  int            `json:"pending_exceptions"`
	MTTRHours          float64        `json:"mttr_hours"`
	OnTimeRatePct      float64        `json:"on_time_rate_pct"`
}

type SystemMetricBucket struct {
	SystemID           string `json:"system_id"`
	SystemCode         string `json:"system_code"`
	SystemName         string `json:"system_name"`
	Criticality        string `json:"criticality"`
	ActiveCount        int    `json:"active_count"`
	OverdueCount       int    `json:"overdue_count"`
	ResolvedCount      int    `json:"resolved_count"`
	AcceptedRiskCount  int    `json:"accepted_risk_count"`
	FalsePositiveCount int    `json:"false_positive_count"`
	RecurrenceCount    int    `json:"recurrence_count"`
}

type VulnMetrics struct {
	AsOf                  string               `json:"as_of"`
	Timezone              string               `json:"timezone"`
	ScopeNote             string               `json:"scope_note"`
	MTTRCaliber           string               `json:"mttr_caliber"`
	OnTimeCaliber         string               `json:"on_time_caliber"`
	NewCount              int                  `json:"new_count"`
	UnresolvedCount       int                  `json:"unresolved_count"`
	OverdueCount          int                  `json:"overdue_count"`
	RecurrenceCount       int                  `json:"recurrence_count"`
	ResolvedCyclesCount   int                  `json:"resolved_cycles_count"`
	AcceptedRiskCount     int                  `json:"accepted_risk_count"`
	FalsePositiveCount    int                  `json:"false_positive_count"`
	ExpiringExceptions14d int                  `json:"expiring_exceptions_14d"`
	MTTRHours             float64              `json:"mttr_hours"`
	OnTimeResolvedCount   int                  `json:"on_time_resolved_count"`
	OriginalDueTotalCount int                  `json:"original_due_total_count"`
	OnTimeRatePct         float64              `json:"on_time_rate_pct"`
	ByPriority            map[string]int       `json:"by_priority"`
	ByStatus              map[string]int       `json:"by_status"`
	BySystem              []SystemMetricBucket `json:"by_system"`
}

type TriagePreview struct {
	InstanceID        string   `json:"instance_id"`
	SuggestedPriority string   `json:"suggested_priority"`
	SuggestedSLADue   string   `json:"suggested_sla_due"`
	UnknownFields     []string `json:"unknown_fields"`
	Rationale         []string `json:"rationale"`
	CVSSScoreText     string   `json:"cvss_score_text"`
	SystemCriticality string   `json:"system_criticality"`
	KEVFlag           bool     `json:"kev_flag"`
	PatchAvailable    string   `json:"patch_available"`
}

type MergePreview struct {
	TargetInstanceID   string   `json:"target_instance_id"`
	SourceInstanceIDs  []string `json:"source_instance_ids"`
	SystemID           string   `json:"system_id"`
	CrossSystemBlocked bool     `json:"cross_system_blocked"`
	BlockedReason      string   `json:"blocked_reason,omitempty"`
	TotalObservations  int      `json:"total_observations"`
	AffectedTaskLinks  int      `json:"affected_task_links"`
	MaxCycleNo         int      `json:"max_cycle_no"`
	EarliestFirstSeen  string   `json:"earliest_first_seen"`
	LatestLastSeen     string   `json:"latest_last_seen"`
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
