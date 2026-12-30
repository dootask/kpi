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

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type FieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

type APIError struct {
	Status      int          `json:"-"`
	RequestID   string       `json:"request_id"`
	Code        string       `json:"code"`
	Message     string       `json:"message"`
	FieldErrors []FieldError `json:"field_errors,omitempty"`
}

func (e *APIError) Error() string {
	return e.Message
}

type Brand struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	DomainID    string `json:"domain_id"`
	Code        string `json:"code"`
	Title       string `json:"title"`
	Description string `json:"description"`
	OwnerID     int64  `json:"owner_id"`
	OwnerName   string `json:"owner_name"`
	Status      string `json:"status"`
	RowVersion  int    `json:"row_version"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type FileRecord struct {
	ID           string `json:"id"`
	WorkspaceID  string `json:"workspace_id"`
	DomainID     string `json:"domain_id"`
	OriginalName string `json:"original_name"`
	MimeType     string `json:"mime_type"`
	DetectedKind string `json:"detected_kind"`
	ByteSize     int64  `json:"byte_size"`
	SHA256       string `json:"sha256"`
	Width        int    `json:"width"`
	Height       int    `json:"height"`
	StorageKey   string `json:"-"`
	Category     string `json:"category"` // original | preview | rendition | license | export | guideline
	UploadedBy   int64  `json:"uploaded_by"`
	CreatedAt    string `json:"created_at"`
}

type AssetRelation struct {
	ID          string `json:"id"`
	AssetID     string `json:"asset_id"`
	Source      string `json:"source"`
	ExternalKey string `json:"external_key"`
	Relation    string `json:"relation"`
	CreatedAt   string `json:"created_at"`
}

type AssetLicenseLink struct {
	LicenseID             string   `json:"license_id"`
	LicenseCode           string   `json:"license_code"`
	LicenseTitle          string   `json:"license_title"`
	Holder                string   `json:"holder"`
	ValidFrom             string   `json:"valid_from"`
	ValidTo               string   `json:"valid_to"`
	Territory             []string `json:"territory"`
	Media                 []string `json:"media"`
	CommercialAllowed     bool     `json:"commercial_allowed"`
	RedistributionAllowed bool     `json:"redistribution_allowed"`
	EmbeddingAllowed      bool     `json:"embedding_allowed"`
	SeatLimit             int      `json:"seat_limit"`
	Status                string   `json:"status"`
	ScopeNote             string   `json:"scope_note"`
}

type FontSeatAssignment struct {
	ID             string `json:"id"`
	AssetVersionID string `json:"asset_version_id"`
	LicenseID      string `json:"license_id"`
	UserID         int64  `json:"user_id"`
	UserName       string `json:"user_name"`
	AssignedAt     string `json:"assigned_at"`
	RevokedAt      string `json:"revoked_at,omitempty"`
}

type FontPackage struct {
	ID                  string               `json:"id"`
	AssetVersionID      string               `json:"asset_version_id"`
	Family              string               `json:"family"`
	Style               string               `json:"style"`
	LicenseID           string               `json:"license_id"`
	InternalUseAllowed  bool                 `json:"internal_use_allowed"`
	EmbeddingAllowed    bool                 `json:"embedding_allowed"`
	ExternalFileAllowed bool                 `json:"external_file_allowed"`
	SeatLimit           int                  `json:"seat_limit"`
	SeatsUsed           int                  `json:"seats_used"`
	Seats               []FontSeatAssignment `json:"seats,omitempty"`
	RowVersion          int                  `json:"row_version"`
}

type AssetVersion struct {
	ID                   string             `json:"id"`
	AssetID              string             `json:"asset_id"`
	VersionNo            int                `json:"version_no"`
	FileID               string             `json:"file_id"`
	FileName             string             `json:"file_name,omitempty"`
	MimeType             string             `json:"mime_type,omitempty"`
	DetectedKind         string             `json:"detected_kind,omitempty"`
	ByteSize             int64              `json:"byte_size,omitempty"`
	PreviewFileID        string             `json:"preview_file_id,omitempty"`
	AuthorID             int64              `json:"author_id"`
	AuthorName           string             `json:"author_name"`
	ReviewerID           int64              `json:"reviewer_id,omitempty"`
	ReviewerName         string             `json:"reviewer_name,omitempty"`
	Digest               string             `json:"digest"`
	Width                int                `json:"width"`
	Height               int                `json:"height"`
	ColorMode            string             `json:"color_mode"`
	Notes                string             `json:"notes"`
	Status               string             `json:"status"`
	WithdrawnReason      string             `json:"withdrawn_reason,omitempty"`
	ReplacementVersionID string             `json:"replacement_version_id,omitempty"`
	RowVersion           int                `json:"row_version"`
	CreatedAt            string             `json:"created_at"`
	UpdatedAt            string             `json:"updated_at"`
	Licenses             []AssetLicenseLink `json:"licenses,omitempty"`
	FontPolicy           *FontPackage       `json:"font_policy,omitempty"`
	Renditions           []Rendition        `json:"renditions,omitempty"`
	AllowedActions       []string           `json:"allowed_actions,omitempty"`
}

type BrandAsset struct {
	ID                 string          `json:"id"`
	WorkspaceID        string          `json:"workspace_id"`
	DomainID           string          `json:"domain_id"`
	BrandID            string          `json:"brand_id"`
	BrandCode          string          `json:"brand_code,omitempty"`
	BrandTitle         string          `json:"brand_title,omitempty"`
	Code               string          `json:"code"`
	Type               string          `json:"type"`
	Title              string          `json:"title"`
	Series             string          `json:"series"`
	CampaignTag        string          `json:"campaign_tag"`
	Tags               []string        `json:"tags"`
	Locale             string          `json:"locale"`
	ColorMode          string          `json:"color_mode"`
	AuthorName         string          `json:"author_name"`
	SourceOrigin       string          `json:"source_origin"`
	OwnerID            int64           `json:"owner_id"`
	OwnerName          string          `json:"owner_name"`
	Status             string          `json:"status"`
	CurrentVersionID   string          `json:"current_version_id,omitempty"`
	CurrentVersionNo   int             `json:"current_version_no,omitempty"`
	CurrentFileID      string          `json:"current_file_id,omitempty"`
	PreviewFileID      string          `json:"preview_file_id,omitempty"`
	MimeType           string          `json:"mime_type,omitempty"`
	DetectedKind       string          `json:"detected_kind,omitempty"`
	Width              int             `json:"width,omitempty"`
	Height             int             `json:"height,omitempty"`
	ByteSize           int64           `json:"byte_size,omitempty"`
	LicenseStatus      string          `json:"license_status"` // verified | expiring_soon | expired | unverified | revoked | font_internal_only
	LicenseSummary     string          `json:"license_summary"`
	ExternalAllowed    bool            `json:"external_allowed"`
	DuplicateDigest    bool            `json:"duplicate_digest,omitempty"`
	DuplicateAssetCode string          `json:"duplicate_asset_code,omitempty"`
	RowVersion         int             `json:"row_version"`
	CreatedAt          string          `json:"created_at"`
	UpdatedAt          string          `json:"updated_at"`
	AllowedActions     []string        `json:"allowed_actions,omitempty"`
	Versions           []AssetVersion  `json:"versions,omitempty"`
	Relations          []AssetRelation `json:"relations,omitempty"`
}

type GuidelineRules struct {
	Colors         []ColorSwatch `json:"colors"`
	ClearSpace     string        `json:"clear_space"`
	MinSize        string        `json:"min_size"`
	LogoVariants   []string      `json:"logo_variants"`
	DoRules        []string      `json:"do_rules"`
	DontRules      []string      `json:"dont_rules"`
	TypographyNote string        `json:"typography_note"`
}

type ColorSwatch struct {
	Name  string `json:"name"`
	Role  string `json:"role"`
	Hex   string `json:"hex"`
	RGB   string `json:"rgb"`
	CMYK  string `json:"cmyk"`
	Usage string `json:"usage"`
}

type GuidelineVersion struct {
	ID            string         `json:"id"`
	BrandID       string         `json:"brand_id"`
	BrandTitle    string         `json:"brand_title,omitempty"`
	VersionNo     int            `json:"version_no"`
	Title         string         `json:"title"`
	Rules         GuidelineRules `json:"rules"`
	FileID        string         `json:"file_id,omitempty"`
	AuthorID      int64          `json:"author_id"`
	AuthorName    string         `json:"author_name"`
	PublisherID   int64          `json:"publisher_id,omitempty"`
	PublisherName string         `json:"publisher_name,omitempty"`
	Status        string         `json:"status"`
	RowVersion    int            `json:"row_version"`
	CreatedAt     string         `json:"created_at"`
	UpdatedAt     string         `json:"updated_at"`
	AllowedActions []string      `json:"allowed_actions,omitempty"`
}

type License struct {
	ID                    string   `json:"id"`
	Code                  string   `json:"code"`
	Title                 string   `json:"title"`
	Holder                string   `json:"holder"`
	ValidFrom             string   `json:"valid_from"`
	ValidTo               string   `json:"valid_to"`
	Territory             []string `json:"territory"`
	Media                 []string `json:"media"`
	ProjectScope          string   `json:"project_scope"`
	CommercialAllowed     bool     `json:"commercial_allowed"`
	RedistributionAllowed bool     `json:"redistribution_allowed"`
	EmbeddingAllowed      bool     `json:"embedding_allowed"`
	SeatLimit             int      `json:"seat_limit"`
	SeatsUsed             int      `json:"seats_used,omitempty"`
	RenewalOwnerID        int64    `json:"renewal_owner_id"`
	RenewalOwnerName      string   `json:"renewal_owner_name"`
	CreatedBy             int64    `json:"created_by"`
	CreatedByName         string   `json:"created_by_name"`
	VerifiedBy            int64    `json:"verified_by,omitempty"`
	VerifiedByName        string   `json:"verified_by_name,omitempty"`
	RevokedBy             int64    `json:"revoked_by,omitempty"`
	RevokeReason          string   `json:"revoke_reason,omitempty"`
	Status                string   `json:"status"`
	FileIDs               []string `json:"file_ids,omitempty"`
	LinkedAssetCount      int      `json:"linked_asset_count"`
	RowVersion            int      `json:"row_version"`
	CreatedAt             string   `json:"created_at"`
	UpdatedAt             string   `json:"updated_at"`
	AllowedActions        []string `json:"allowed_actions,omitempty"`
}

type RenditionPreset struct {
	ID              string  `json:"id"`
	Code            string  `json:"code"`
	VersionNo       int     `json:"version_no"`
	Title           string  `json:"title"`
	Width           int     `json:"width"`
	Height          int     `json:"height"`
	Fit             string  `json:"fit"` // crop | cover | contain
	FocalX          float64 `json:"focal_x"`
	FocalY          float64 `json:"focal_y"`
	Format          string  `json:"format"` // png | jpeg
	Background      string  `json:"background"`
	Quality         int     `json:"quality"`
	WatermarkPolicy string  `json:"watermark_policy"` // none | subtle_text | corner_tag
	Status          string  `json:"status"`
	RowVersion      int     `json:"row_version"`
	CreatedAt       string  `json:"created_at"`
	UpdatedAt       string  `json:"updated_at"`
}

type Rendition struct {
	ID             string `json:"id"`
	AssetVersionID string `json:"asset_version_id"`
	AssetCode      string `json:"asset_code,omitempty"`
	AssetTitle     string `json:"asset_title,omitempty"`
	VersionNo      int    `json:"version_no,omitempty"`
	PresetID       string `json:"preset_id"`
	PresetCode     string `json:"preset_code,omitempty"`
	PresetTitle    string `json:"preset_title,omitempty"`
	ParamsDigest   string `json:"params_digest"`
	FileID         string `json:"file_id,omitempty"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
	Format         string `json:"format,omitempty"`
	ByteSize       int64  `json:"byte_size"`
	ErrorMessage   string `json:"error_message,omitempty"`
	Status         string `json:"status"`
	RowVersion     int    `json:"row_version"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

type RenditionPreviewResult struct {
	Eligible         bool     `json:"eligible"`
	SourceKind       string   `json:"source_kind"`
	SourceWidth      int      `json:"source_width"`
	SourceHeight     int      `json:"source_height"`
	SourcePixels     int64    `json:"source_pixels"`
	PixelBudget      int64    `json:"pixel_budget"`
	TargetWidth      int      `json:"target_width"`
	TargetHeight     int      `json:"target_height"`
	ParamsDigest     string   `json:"params_digest"`
	ExistingReadyID  string   `json:"existing_ready_id,omitempty"`
	BlockReasons     []string `json:"block_reasons"`
	Warnings         []string `json:"warnings"`
}

type CollectionItem struct {
	ID              string `json:"id"`
	CollectionID    string `json:"collection_id"`
	AssetID         string `json:"asset_id,omitempty"`
	AssetCode       string `json:"asset_code,omitempty"`
	AssetTitle      string `json:"asset_title,omitempty"`
	AssetType       string `json:"asset_type,omitempty"`
	AssetVersionID  string `json:"asset_version_id"`
	VersionNo       int    `json:"version_no,omitempty"`
	VersionStatus   string `json:"version_status,omitempty"`
	PresetID        string `json:"preset_id,omitempty"`
	PresetTitle     string `json:"preset_title,omitempty"`
	IncludeOriginal bool   `json:"include_original"`
	Position        int    `json:"position"`
	PreviewFileID   string `json:"preview_file_id,omitempty"`
	LicenseStatus   string `json:"license_status,omitempty"`
}

type Collection struct {
	ID           string           `json:"id"`
	Code         string           `json:"code"`
	Title        string           `json:"title"`
	Description  string           `json:"description"`
	CampaignName string           `json:"campaign_name"`
	OwnerID      int64            `json:"owner_id"`
	OwnerName    string           `json:"owner_name"`
	Status       string           `json:"status"`
	Items        []CollectionItem `json:"items"`
	ActiveShares int              `json:"active_shares"`
	RowVersion   int              `json:"row_version"`
	CreatedAt    string           `json:"created_at"`
	UpdatedAt    string           `json:"updated_at"`
}

type ShareItemEligibility struct {
	AssetVersionID string   `json:"asset_version_id"`
	AssetCode      string   `json:"asset_code"`
	AssetTitle     string   `json:"asset_title"`
	AssetType      string   `json:"asset_type"`
	VersionNo      int      `json:"version_no"`
	PresetID       string   `json:"preset_id,omitempty"`
	PresetTitle    string   `json:"preset_title,omitempty"`
	Eligible       bool     `json:"eligible"`
	MatchedLicense string   `json:"matched_license,omitempty"`
	BlockReasons   []string `json:"block_reasons"`
}

type SharePreviewResult struct {
	CollectionID    string                 `json:"collection_id"`
	CollectionTitle string                 `json:"collection_title"`
	CanShare        bool                   `json:"can_share"`
	EligibleCount   int                    `json:"eligible_count"`
	BlockedCount    int                    `json:"blocked_count"`
	Items           []ShareItemEligibility `json:"items"`
	Notice          string                 `json:"notice"`
}

type ShareGrant struct {
	ID                 string `json:"id"`
	CollectionID       string `json:"collection_id"`
	CollectionCode     string `json:"collection_code,omitempty"`
	CollectionTitle    string `json:"collection_title,omitempty"`
	Title              string `json:"title"`
	Purpose            string `json:"purpose"`
	Territory          string `json:"territory"`
	MediaChannel       string `json:"media_channel"`
	AllowOriginal      bool   `json:"allow_original"`
	HasPassword        bool   `json:"has_password"`
	ExpiresAt          string `json:"expires_at"`
	MaxDownloads       int    `json:"max_downloads"`
	CompletedDownloads int    `json:"completed_downloads"`
	ReservedDownloads  int    `json:"reserved_downloads"`
	RevokedAt          string `json:"revoked_at,omitempty"`
	Status             string `json:"status"` // active | expired | revoked | exhausted
	CreatedBy          int64  `json:"created_by"`
	CreatedByName      string `json:"created_by_name"`
	CreatedAt          string `json:"created_at"`
	ShareToken         string `json:"share_token,omitempty"` // Only returned at creation or demo hint
	PublicPath         string `json:"public_path,omitempty"`
	OfflineNotice      string `json:"offline_notice"`
}

type PublicPortalItem struct {
	AssetVersionID  string   `json:"asset_version_id"`
	AssetCode       string   `json:"asset_code"`
	AssetTitle      string   `json:"asset_title"`
	AssetType       string   `json:"asset_type"`
	VersionNo       int      `json:"version_no"`
	PresetID        string   `json:"preset_id,omitempty"`
	PresetTitle     string   `json:"preset_title,omitempty"`
	IncludeOriginal bool     `json:"include_original"`
	Width           int      `json:"width,omitempty"`
	Height          int      `json:"height,omitempty"`
	FileFormat      string   `json:"file_format,omitempty"`
	Downloadable    bool     `json:"downloadable"`
	BlockReasons    []string `json:"block_reasons,omitempty"`
	ReplacementHint string   `json:"replacement_hint,omitempty"`
}

type PublicBrandPortal struct {
	GrantID            string             `json:"grant_id"`
	Title              string             `json:"title"`
	CollectionCode     string             `json:"collection_code"`
	CollectionTitle    string             `json:"collection_title"`
	BrandTitle         string             `json:"brand_title"`
	Purpose            string             `json:"purpose"`
	Territory          string             `json:"territory"`
	MediaChannel       string             `json:"media_channel"`
	AllowOriginal      bool               `json:"allow_original"`
	RequiresPassword   bool               `json:"requires_password"`
	Unlocked           bool               `json:"unlocked"`
	SessionToken       string             `json:"session_token,omitempty"`
	ExpiresAt          string             `json:"expires_at"`
	MaxDownloads       int                `json:"max_downloads"`
	RemainingDownloads int                `json:"remaining_downloads"`
	OfflineNotice      string             `json:"offline_notice"`
	Items              []PublicPortalItem `json:"items"`
}

type LicenseAlert struct {
	ID              string `json:"id"`
	Severity        string `json:"severity"` // high | medium | low
	Kind            string `json:"kind"`     // expiring_soon | expired | unverified | revoked_in_use | withdrawn_in_share | font_seats_low | rendition_failed
	Title           string `json:"title"`
	Detail          string `json:"detail"`
	EntityKind      string `json:"entity_kind"`
	EntityID        string `json:"entity_id"`
	EntityCode      string `json:"entity_code,omitempty"`
	ExpiresAt       string `json:"expires_at,omitempty"`
	RenewalOwner    string `json:"renewal_owner,omitempty"`
	RecommendedHint string `json:"recommended_hint,omitempty"`
}

type DownloadGrant struct {
	ID             string `json:"id"`
	AssetID        string `json:"asset_id"`
	AssetCode      string `json:"asset_code,omitempty"`
	AssetTitle     string `json:"asset_title,omitempty"`
	AssetVersionID string `json:"asset_version_id"`
	VersionNo      int    `json:"version_no,omitempty"`
	PresetID       string `json:"preset_id,omitempty"`
	UserID         int64  `json:"user_id"`
	UserName       string `json:"user_name"`
	Purpose        string `json:"purpose"`
	Territory      string `json:"territory"`
	MediaChannel   string `json:"media_channel"`
	LicenseID      string `json:"license_id,omitempty"`
	Granted        bool   `json:"granted"`
	BlockReason    string `json:"block_reason,omitempty"`
	DownloadURL    string `json:"download_url,omitempty"`
	FileID         string `json:"file_id,omitempty"`
	CreatedAt      string `json:"created_at"`
}

type Job struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"` // rendition | export | import
	RefID       string `json:"ref_id"`
	Status      string `json:"status"` // queued | processing | ready | failed
	Attempts    int    `json:"attempts"`
	ErrorMsg    string `json:"error_message,omitempty"`
	PayloadJSON string `json:"payload_json,omitempty"`
	ResultJSON  string `json:"result_json,omitempty"`
	CreatedBy   int64  `json:"created_by"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type AuditEvent struct {
	ID            string `json:"id"`
	ActorID       int64  `json:"actor_id"`
	ActorName     string `json:"actor_name"`
	Action        string `json:"action"`
	EntityKind    string `json:"entity_kind"`
	EntityID      string `json:"entity_id"`
	BeforeVersion int    `json:"before_version"`
	AfterVersion  int    `json:"after_version"`
	Reason        string `json:"reason"`
	Source        string `json:"source"`
	RequestID     string `json:"request_id"`
	DetailJSON    string `json:"detail_json,omitempty"`
	CreatedAt     string `json:"created_at"`
}

type ImportRowResult struct {
	RowNo     int               `json:"row_no"`
	SourceKey string            `json:"source_key"`
	Status    string            `json:"status"` // valid | duplicate | error | committed
	Error     string            `json:"error,omitempty"`
	Data      map[string]string `json:"data"`
}

type ImportRun struct {
	ID           string            `json:"id"`
	Kind         string            `json:"kind"`
	FileName     string            `json:"file_name"`
	Status       string            `json:"status"` // previewed | committed | failed
	TotalRows    int               `json:"total_rows"`
	ValidRows    int               `json:"valid_rows"`
	ErrorRows    int               `json:"error_rows"`
	CreatedRows  int               `json:"created_rows"`
	SkippedRows  int               `json:"skipped_rows"`
	Rows         []ImportRowResult `json:"rows,omitempty"`
	CreatedBy    int64             `json:"created_by"`
	CreatedAt    string            `json:"created_at"`
	UpdatedAt    string            `json:"updated_at"`
}

type ExportRun struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"` // licenses_csv | assets_csv | guideline_bundle
	Status      string `json:"status"`
	FileID      string `json:"file_id,omitempty"`
	FileName    string `json:"file_name,omitempty"`
	ByteSize    int64  `json:"byte_size,omitempty"`
	DownloadURL string `json:"download_url,omitempty"`
	CreatedBy   int64  `json:"created_by"`
	CreatedAt   string `json:"created_at"`
}

type DashboardSummary struct {
	TotalAssets       int            `json:"total_assets"`
	ActiveAssets      int            `json:"active_assets"`
	ReviewingVersions int            `json:"reviewing_versions"`
	VerifiedLicenses  int            `json:"verified_licenses"`
	ExpiringAlerts    int            `json:"expiring_alerts"`
	ActiveShares      int            `json:"active_shares"`
	ReadyRenditions   int            `json:"ready_renditions"`
	FailedRenditions  int            `json:"failed_renditions"`
	OriginalBytes     int64          `json:"original_bytes"`
	RenditionBytes    int64          `json:"rendition_bytes"`
	TotalBytes        int64          `json:"total_bytes"`
	QuotaBytes        int64          `json:"quota_bytes"`
	QuotaPercent      float64        `json:"quota_percent"`
	QuotaWarning      bool           `json:"quota_warning"`
	TopAlerts         []LicenseAlert `json:"top_alerts"`
	AsOf              string         `json:"as_of"`
}

type WorkspaceSettings struct {
	MaxUploadMB         int64  `json:"max_upload_mb"`
	WorkspaceQuotaMB    int64  `json:"workspace_quota_mb"`
	MaxPixels           int64  `json:"max_pixels"`
	ExpiryWarningDays   int    `json:"expiry_warning_days"`
	DefaultWatermark    string `json:"default_watermark"`
	RequirePurposeInput bool   `json:"require_purpose_input"`
	UpdatedAt           string `json:"updated_at"`
}

type Template struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	Title          string `json:"title"`
	Kind           string `json:"kind"`
	CurrentVersion int    `json:"current_version"`
	SchemaJSON     string `json:"schema_json"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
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
	Open     *UnifiedSearchOpen `json:"open,omitempty"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      *string              `json:"cursor"`
}
