package model

type User struct {
	ID             int64  `json:"id"`
	Nickname       string `json:"nickname"`
	Email          string `json:"email"`
	Avatar         string `json:"avatar"`
	Profession     string `json:"profession"`
	DepartmentIDs  []int  `json:"department_ids"`
	DepartmentName string `json:"department_name"`
	IsSystemAdmin  bool   `json:"is_system_admin"`
	IsAdmin        bool   `json:"is_admin"`
	Token          string `json:"-"`
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

const (
	RoleAdmin            = "admin"
	RoleProjectLead      = "project_lead"
	RoleInternalReviewer = "internal_reviewer"
	RoleDesigner         = "designer"
	RoleExternalGuest    = "external_guest"
)

const (
	MediaImage = "image"
	MediaPDF   = "pdf"
	MediaVideo = "video"
)

const (
	StatusUploading        = "uploading"
	StatusReady            = "ready"
	StatusUnsupported      = "unsupported"
	StatusInReview         = "in_review"
	StatusChangesRequested = "changes_requested"
	StatusApproved         = "approved"
	StatusLocked           = "locked"
	StatusArchived         = "archived"
)

const (
	VisibilityInternal = "internal"
	VisibilityExternal = "external"
)

const (
	ShapePoint    = "point"
	ShapeRect     = "rect"
	ShapeArrow    = "arrow"
	ShapeFreehand = "freehand"
)

const (
	DownloadInternalOnly  = "internal_only"
	DownloadAllReviewers  = "all_reviewers"
	DownloadDisabled      = "disabled"
)

type Project struct {
	ID               string          `json:"id"`
	Code             string          `json:"code"`
	Name             string          `json:"name"`
	Description      string          `json:"description"`
	OwnerID          int64           `json:"owner_id"`
	OwnerName        string          `json:"owner_name"`
	DepartmentIDs    []int           `json:"department_ids"`
	WatermarkEnabled bool            `json:"watermark_enabled"`
	WatermarkText    string          `json:"watermark_text"`
	DownloadPolicy   string          `json:"download_policy"`
	StorageQuotaMB   int64           `json:"storage_quota_mb"`
	Status           string          `json:"status"`
	AssetCount       int             `json:"asset_count"`
	OpenRoundCount   int             `json:"open_round_count"`
	UsedBytes        int64           `json:"used_bytes"`
	Members          []ProjectMember `json:"members,omitempty"`
	CreatedAt        string          `json:"created_at"`
	UpdatedAt        string          `json:"updated_at"`
}

type ProjectMember struct {
	ProjectID string `json:"project_id"`
	UserID    int64  `json:"user_id"`
	Role      string `json:"role"`
	Nickname  string `json:"nickname"`
	Avatar    string `json:"avatar"`
	CreatedAt string `json:"created_at"`
}

type Folder struct {
	ID        string `json:"id"`
	ProjectID string `json:"project_id"`
	ParentID  string `json:"parent_id"`
	Name      string `json:"name"`
	SortOrder int    `json:"sort_order"`
	CreatedAt string `json:"created_at"`
}

type PDFPageMeta struct {
	Page     int        `json:"page"`
	Width    float64    `json:"width"`
	Height   float64    `json:"height"`
	Rotation int        `json:"rotation"`
	CropBox  [4]float64 `json:"crop_box"`
}

type Asset struct {
	ID               string    `json:"id"`
	Code             string    `json:"code"`
	ProjectID        string    `json:"project_id"`
	ProjectName      string    `json:"project_name,omitempty"`
	FolderID         string    `json:"folder_id"`
	Name             string    `json:"name"`
	MediaKind        string    `json:"media_kind"`
	LatestVersionNum int       `json:"latest_version_num"`
	LatestVersionID  string    `json:"latest_version_id,omitempty"`
	Status           string    `json:"status"`
	OpenAnnotations  int       `json:"open_annotations"`
	CreatedBy        int64     `json:"created_by"`
	CreatedByName    string    `json:"created_by_name,omitempty"`
	CreatedAt        string    `json:"created_at"`
	UpdatedAt        string    `json:"updated_at"`
	Versions         []Version `json:"versions,omitempty"`
}

type Version struct {
	ID               string        `json:"id"`
	AssetID          string        `json:"asset_id"`
	VersionNum       int           `json:"version_num"`
	UploadSessionID  string        `json:"upload_session_id,omitempty"`
	FileKey          string        `json:"-"`
	OriginalFilename string        `json:"original_filename"`
	MimeType         string        `json:"mime_type"`
	MediaKind        string        `json:"media_kind"`
	SizeBytes        int64         `json:"size_bytes"`
	SHA256           string        `json:"sha256"`
	Width            int           `json:"width"`
	Height           int           `json:"height"`
	DurationMS       int64         `json:"duration_ms"`
	PageCount        int           `json:"page_count"`
	PDFMeta          []PDFPageMeta `json:"pdf_meta,omitempty"`
	Status           string        `json:"status"`
	UploadedBy       int64         `json:"uploaded_by"`
	UploadedByName   string        `json:"uploaded_by_name"`
	Notes            string        `json:"notes"`
	MediaURL         string        `json:"media_url,omitempty"`
	OpenAnnotations  int           `json:"open_annotations"`
	BlockingCount    int           `json:"blocking_count"`
	CreatedAt        string        `json:"created_at"`
}

type UploadSession struct {
	ID                 string `json:"id"`
	ProjectID          string `json:"project_id"`
	FolderID           string `json:"folder_id"`
	AssetID            string `json:"asset_id"`
	SuggestedAssetID   string `json:"suggested_asset_id,omitempty"`
	SuggestedAssetName string `json:"suggested_asset_name,omitempty"`
	SuggestedNextVer   int    `json:"suggested_next_version,omitempty"`
	Filename           string `json:"filename"`
	MimeType           string `json:"mime_type"`
	MediaKind          string `json:"media_kind"`
	TotalSize          int64  `json:"total_size"`
	ChunkSize          int64  `json:"chunk_size"`
	TotalChunks        int    `json:"total_chunks"`
	ReceivedChunks     []int  `json:"received_chunks"`
	ExpectedSHA256     string `json:"expected_sha256,omitempty"`
	TempPath           string `json:"-"`
	Status             string `json:"status"`
	CompletedVersionID string `json:"completed_version_id,omitempty"`
	CreatedBy          int64  `json:"created_by"`
	CreatedAt          string `json:"created_at"`
	ExpiresAt          string `json:"expires_at"`
}

type RoundStageTemplate struct {
	Name      string `json:"name"`
	Stage     string `json:"stage"`
	DueHours  int    `json:"due_hours"`
	RequireAll bool  `json:"require_all"`
}

type RoundTemplate struct {
	ID          string               `json:"id"`
	Name        string               `json:"name"`
	Description string               `json:"description"`
	Stages      []RoundStageTemplate `json:"stages"`
	IsActive    bool                 `json:"is_active"`
	Version     int                  `json:"version"`
	CreatedBy   int64                `json:"created_by"`
	CreatedAt   string               `json:"created_at"`
}

type ReviewRound struct {
	ID              string     `json:"id"`
	Code            string     `json:"code"`
	ProjectID       string     `json:"project_id"`
	ProjectName     string     `json:"project_name,omitempty"`
	AssetID         string     `json:"asset_id"`
	AssetName       string     `json:"asset_name,omitempty"`
	AssetCode       string     `json:"asset_code,omitempty"`
	MediaKind       string     `json:"media_kind,omitempty"`
	VersionID       string     `json:"version_id"`
	VersionNum      int        `json:"version_num"`
	Name            string     `json:"name"`
	Stage           string     `json:"stage"`
	StageOrder      int        `json:"stage_order"`
	DueAt           string     `json:"due_at"`
	Status          string     `json:"status"`
	ExternalSummary string     `json:"external_summary"`
	OpenCount       int        `json:"open_count"`
	BlockingCount   int        `json:"blocking_count"`
	RequiredTotal   int        `json:"required_total"`
	RequiredApproved int       `json:"required_approved"`
	CanLock         bool       `json:"can_lock"`
	Reviewers       []Reviewer `json:"reviewers,omitempty"`
	CreatedBy       int64      `json:"created_by"`
	CreatedAt       string     `json:"created_at"`
	UpdatedAt       string     `json:"updated_at"`
}

type Reviewer struct {
	ID               string `json:"id"`
	RoundID          string `json:"round_id"`
	UserID           int64  `json:"user_id"`
	Nickname         string `json:"nickname"`
	Avatar           string `json:"avatar"`
	GuestName        string `json:"guest_name,omitempty"`
	GuestEmail       string `json:"guest_email,omitempty"`
	Role             string `json:"role"`
	IsRequired       bool   `json:"is_required"`
	Decision         string `json:"decision"`
	DecisionNote     string `json:"decision_note"`
	DecidedAt        string `json:"decided_at,omitempty"`
	VersionIDDecided string `json:"version_id_decided,omitempty"`
	CreatedAt        string `json:"created_at"`
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type Annotation struct {
	ID                      string            `json:"id"`
	AssetID                 string            `json:"asset_id"`
	VersionID               string            `json:"version_id"`
	RoundID                 string            `json:"round_id,omitempty"`
	Number                  int               `json:"number"`
	AuthorID                int64             `json:"author_id"`
	AuthorName              string            `json:"author_name"`
	AuthorAvatar            string            `json:"author_avatar"`
	IsGuestAuthor           bool              `json:"is_guest_author"`
	Visibility              string            `json:"visibility"`
	ShapeType               string            `json:"shape_type"`
	PageNum                 int               `json:"page_num"`
	X                       float64           `json:"x"`
	Y                       float64           `json:"y"`
	W                       float64           `json:"w"`
	H                       float64           `json:"h"`
	Points                  []Point           `json:"points,omitempty"`
	PDFRotation             int               `json:"pdf_rotation"`
	PDFCropBox              []float64         `json:"pdf_crop_box,omitempty"`
	TimeStartMS             *int64            `json:"time_start_ms,omitempty"`
	TimeEndMS               *int64            `json:"time_end_ms,omitempty"`
	Body                    string            `json:"body"`
	Status                  string            `json:"status"`
	IsBlocking              bool              `json:"is_blocking"`
	AssigneeID              int64             `json:"assignee_id,omitempty"`
	AssigneeName            string            `json:"assignee_name,omitempty"`
	LinkedTaskID            int64             `json:"linked_task_id,omitempty"`
	CarriedFromAnnotationID string            `json:"carried_from_annotation_id,omitempty"`
	NeedsReposition         bool              `json:"needs_reposition"`
	RepositionReason        string            `json:"reposition_reason,omitempty"`
	AttachmentName          string            `json:"attachment_name,omitempty"`
	Replies                 []AnnotationReply `json:"replies"`
	CreatedAt               string            `json:"created_at"`
	UpdatedAt               string            `json:"updated_at"`
}

type AnnotationReply struct {
	ID            string   `json:"id"`
	AnnotationID  string   `json:"annotation_id"`
	AuthorID      int64    `json:"author_id"`
	AuthorName    string   `json:"author_name"`
	AuthorAvatar  string   `json:"author_avatar"`
	IsGuestAuthor bool     `json:"is_guest_author"`
	Body          string   `json:"body"`
	Mentions      []int64  `json:"mentions,omitempty"`
	CreatedAt     string   `json:"created_at"`
}

type DecisionLog struct {
	ID         string `json:"id"`
	RoundID    string `json:"round_id"`
	VersionID  string `json:"version_id"`
	ReviewerID string `json:"reviewer_id"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	Action     string `json:"action"`
	Note       string `json:"note"`
	CreatedAt  string `json:"created_at"`
}

type ShareLink struct {
	ID             string `json:"id"`
	ProjectID      string `json:"project_id"`
	RoundID        string `json:"round_id"`
	VersionID      string `json:"version_id"`
	TokenHash      string `json:"-"`
	TokenPrefix    string `json:"token_prefix"`
	RawToken       string `json:"token,omitempty"`
	SharePath      string `json:"share_path,omitempty"`
	Label          string `json:"label"`
	AllowComment   bool   `json:"allow_comment"`
	AllowDownload  bool   `json:"allow_download"`
	SingleUse      bool   `json:"single_use"`
	UseCount       int    `json:"use_count"`
	HasPasscode    bool   `json:"has_passcode"`
	PasscodeHash   string `json:"-"`
	ExpiresAt      string `json:"expires_at,omitempty"`
	RevokedAt      string `json:"revoked_at,omitempty"`
	RevokedBy      int64  `json:"revoked_by,omitempty"`
	AllowedOrigins string `json:"allowed_origins,omitempty"`
	CreatedBy      int64  `json:"created_by"`
	CreatedAt      string `json:"created_at"`
}

type AuditLog struct {
	ID         string `json:"id"`
	ProjectID  string `json:"project_id"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	ActorType  string `json:"actor_type"`
	Action     string `json:"action"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	BeforeJSON string `json:"before_json,omitempty"`
	AfterJSON  string `json:"after_json,omitempty"`
	Reason     string `json:"reason,omitempty"`
	RequestID  string `json:"request_id,omitempty"`
	CreatedAt  string `json:"created_at"`
}

type StorageStatus struct {
	UsedBytes      int64   `json:"used_bytes"`
	QuotaBytes     int64   `json:"quota_bytes"`
	UsagePercent   float64 `json:"usage_percent"`
	Warning80      bool    `json:"warning_80"`
	QuotaExceeded  bool    `json:"quota_exceeded"`
	MaxFileBytes   int64   `json:"max_file_bytes"`
	MaxVideoBytes  int64   `json:"max_video_bytes"`
	LastCleanupAt  string  `json:"last_cleanup_at,omitempty"`
	LastCleanupMsg string  `json:"last_cleanup_msg,omitempty"`
}

type DashboardStats struct {
	PendingMyReviews  int            `json:"pending_my_reviews"`
	ActiveProjects    int            `json:"active_projects"`
	ActiveRounds      int            `json:"active_rounds"`
	OpenAnnotations   int            `json:"open_annotations"`
	LockedVersions    int            `json:"locked_versions"`
	AvgTurnaroundHrs  float64        `json:"avg_turnaround_hours"`
	Storage           StorageStatus  `json:"storage"`
	VersionMetrics    []VersionStat  `json:"version_metrics"`
}

type VersionStat struct {
	ProjectName    string  `json:"project_name"`
	AssetID        string  `json:"asset_id"`
	AssetCode      string  `json:"asset_code"`
	AssetName      string  `json:"asset_name"`
	VersionNum     int     `json:"version_num"`
	Status         string  `json:"status"`
	OpenCount      int     `json:"open_count"`
	ResolvedCount  int     `json:"resolved_count"`
	TurnaroundHrs  float64 `json:"turnaround_hours"`
	CreatedAt      string  `json:"created_at"`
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
