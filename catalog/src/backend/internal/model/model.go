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
	Roles          []string `json:"roles"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	IsAdmin        bool     `json:"is_admin"`
	IsAI           bool     `json:"is_ai,omitempty"`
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

func (u *User) CanViewUnpublished() bool {
	if u == nil {
		return false
	}
	if u.IsAdmin {
		return true
	}
	for _, r := range u.Roles {
		switch r {
		case "admin", "editor", "translator", "reviewer", "exporter":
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

type Category struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	DomainID    string `json:"domain_id"`
	Code        string `json:"code"`
	Name        string `json:"name"`
	NameEN      string `json:"name_en"`
	ParentID    string `json:"parent_id"`
	Status      string `json:"status"`
	RowVersion  int    `json:"version"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type AttributeDef struct {
	ID                string   `json:"id"`
	WorkspaceID       string   `json:"workspace_id"`
	DomainID          string   `json:"domain_id"`
	Code              string   `json:"code"`
	Name              string   `json:"name"`
	NameEN            string   `json:"name_en"`
	Type              string   `json:"type"`
	Unit              string   `json:"unit"`
	EnumOptions       []string `json:"enum_options"`
	Scale             int      `json:"scale"`
	IsLocalizable     bool     `json:"is_localizable"`
	IsInternal        bool     `json:"is_internal"`
	ConstraintVersion int      `json:"constraint_version"`
	Status            string   `json:"status"`
	RowVersion        int      `json:"version"`
	CreatedAt         string   `json:"created_at"`
	UpdatedAt         string   `json:"updated_at"`
}

type CategoryAttribute struct {
	ID           string         `json:"id"`
	CategoryID   string         `json:"category_id"`
	AttributeID  string         `json:"attribute_id"`
	AttrCode     string         `json:"attr_code,omitempty"`
	AttrName     string         `json:"attr_name,omitempty"`
	AttrNameEN   string         `json:"attr_name_en,omitempty"`
	AttrType     string         `json:"attr_type,omitempty"`
	Unit         string         `json:"unit,omitempty"`
	RequiredRule map[string]any `json:"required_rule"`
	AppliesTo    string         `json:"applies_to"`
	SortOrder    int            `json:"sort_order"`
}

type SpecAxis struct {
	Code   string   `json:"code"`
	Name   string   `json:"name"`
	Values []string `json:"values"`
}

type Product struct {
	ID                 string         `json:"id"`
	WorkspaceID        string         `json:"workspace_id"`
	DomainID           string         `json:"domain_id"`
	Code               string         `json:"code"`
	StyleCode          string         `json:"style_code"`
	Title              string         `json:"title"`
	Brand              string         `json:"brand"`
	CategoryID         string         `json:"category_id"`
	CategoryName       string         `json:"category_name,omitempty"`
	CategoryNameEN     string         `json:"category_name_en,omitempty"`
	OwnerID            int64          `json:"owner_id"`
	OwnerName          string         `json:"owner_name"`
	Status             string         `json:"status"`
	CurrentRevisionID  string         `json:"current_revision_id"`
	CurrentRevisionNo  int            `json:"current_revision_no"`
	LatestRevisionStatus string       `json:"latest_revision_status,omitempty"`
	InternalCostCents  int64          `json:"internal_cost_cents,omitempty"`
	ProcurementNote    string         `json:"procurement_note,omitempty"`
	SpecAxes           []SpecAxis     `json:"spec_axes"`
	SKUCount           int            `json:"sku_count"`
	ActiveSKUCount     int            `json:"active_sku_count"`
	MediaCount         int            `json:"media_count"`
	MissingCount       int            `json:"missing_count"`
	CompletenessScaled int            `json:"completeness_scaled"`
	CompletenessPct    float64        `json:"completeness_pct"`
	LicenseIssues      int            `json:"license_issues"`
	RowVersion         int            `json:"version"`
	AllowedActions     []string       `json:"allowed_actions"`
	CreatedBy          int64          `json:"created_by"`
	CreatedAt          string         `json:"created_at"`
	UpdatedAt          string         `json:"updated_at"`
}

type SKU struct {
	ID            string            `json:"id"`
	ProductID     string            `json:"product_id"`
	SKUCode       string            `json:"sku_code"`
	VariantKey    string            `json:"variant_key"`
	VariantAttrs  map[string]string `json:"variant_attrs"`
	Barcode       string            `json:"barcode"`
	Status        string            `json:"status"`
	RefPriceCents int64             `json:"ref_price_cents"`
	Currency      string            `json:"currency"`
	Values        []AttributeValue  `json:"values,omitempty"`
	PrimaryMedia  *ProductMedia     `json:"primary_media,omitempty"`
	RowVersion    int               `json:"version"`
	CreatedAt     string            `json:"created_at"`
	UpdatedAt     string            `json:"updated_at"`
}

type AttributeValue struct {
	ID                string `json:"id,omitempty"`
	AttributeID       string `json:"attribute_id"`
	AttrCode          string `json:"attr_code"`
	AttrName          string `json:"attr_name,omitempty"`
	AttrType          string `json:"attr_type,omitempty"`
	Locale            string `json:"locale"`
	Value             any    `json:"value"`
	TranslationStatus string `json:"translation_status"`
	SourceVersion     int    `json:"source_version"`
	IsFallback        bool   `json:"is_fallback,omitempty"`
	FallbackLocale    string `json:"fallback_locale,omitempty"`
}

type ProductLocale struct {
	ID                string `json:"id"`
	ProductID         string `json:"product_id"`
	Locale            string `json:"locale"`
	Title             string `json:"title"`
	Subtitle          string `json:"subtitle"`
	DescriptionHTML   string `json:"description_html"`
	DescriptionText   string `json:"description_text"`
	TranslationStatus string `json:"translation_status"`
	SourceRevision    int    `json:"source_revision"`
	IsFallback        bool   `json:"is_fallback,omitempty"`
	FallbackLocale    string `json:"fallback_locale,omitempty"`
	UpdatedBy         int64  `json:"updated_by"`
	UpdatedByName     string `json:"updated_by_name"`
	RowVersion        int    `json:"version"`
	UpdatedAt         string `json:"updated_at"`
}

type ProductMedia struct {
	ID               string `json:"id"`
	ProductID        string `json:"product_id"`
	SKUID            string `json:"sku_id"`
	SKUCode          string `json:"sku_code,omitempty"`
	FileID           string `json:"file_id"`
	ExternalAssetRef string `json:"external_asset_ref"`
	AssetVersion     string `json:"asset_version"`
	Usage            string `json:"usage"`
	Locale           string `json:"locale"`
	Position         int    `json:"position"`
	AltText          string `json:"alt_text"`
	LicenseStatus    string `json:"license_status"`
	LicenseExpiresAt string `json:"license_expires_at"`
	LicenseHolder    string `json:"license_holder"`
	Width            int    `json:"width"`
	Height           int    `json:"height"`
	SHA256           string `json:"sha256"`
	DownloadURL      string `json:"download_url,omitempty"`
	CreatedAt        string `json:"created_at"`
	UpdatedAt        string `json:"updated_at"`
}

type ProductDetail struct {
	Product       Product                `json:"product"`
	SKUs          []SKU                  `json:"skus"`
	Values        []AttributeValue       `json:"values"`
	Locales       []ProductLocale        `json:"locales"`
	Media         []ProductMedia         `json:"media"`
	Revisions     []ProductRevision      `json:"revisions"`
	Validations   []ValidationResult     `json:"validations"`
	Shares        []ProductShare         `json:"shares"`
	TaskLinks     []TaskLink             `json:"task_links"`
}

type ProductRevision struct {
	ID            string         `json:"id"`
	ProductID     string         `json:"product_id"`
	RevisionNo    int            `json:"revision_no"`
	Content       map[string]any `json:"content,omitempty"`
	MediaManifest []MediaManifestItem `json:"media_manifest"`
	Status        string         `json:"status"`
	AuthorID      int64          `json:"author_id"`
	AuthorName    string         `json:"author_name"`
	ReviewerID    int64          `json:"reviewer_id"`
	ReviewerName  string         `json:"reviewer_name"`
	ReviewNote    string         `json:"review_note"`
	SubmittedAt   string         `json:"submitted_at"`
	ReviewedAt    string         `json:"reviewed_at"`
	PublishedAt   string         `json:"published_at"`
	RowVersion    int            `json:"version"`
	AllowedActions []string      `json:"allowed_actions"`
	CreatedAt     string         `json:"created_at"`
	UpdatedAt     string         `json:"updated_at"`
}

type MediaManifestItem struct {
	MediaID          string `json:"media_id"`
	SKUID            string `json:"sku_id,omitempty"`
	SKUCode          string `json:"sku_code,omitempty"`
	FileID           string `json:"file_id,omitempty"`
	ExternalAssetRef string `json:"external_asset_ref,omitempty"`
	AssetVersion     string `json:"asset_version,omitempty"`
	Usage            string `json:"usage"`
	Locale           string `json:"locale"`
	Position         int    `json:"position"`
	AltText          string `json:"alt_text"`
	Width            int    `json:"width"`
	Height           int    `json:"height"`
	SHA256           string `json:"sha256"`
	LicenseStatus    string `json:"license_status"`
	LicenseExpiresAt string `json:"license_expires_at,omitempty"`
}

type ChannelMapping struct {
	ID            string `json:"id"`
	RuleVersionID string `json:"rule_version_id"`
	SourceField   string `json:"source_field"`
	TargetField   string `json:"target_field"`
	TransformRule string `json:"transform_rule"`
	SortOrder     int    `json:"sort_order"`
}

type ChannelRuleSchema struct {
	RequiredLocales      []string `json:"required_locales"`
	RequiredSKUFields    []string `json:"required_sku_fields"`
	RequiredSPUFields    []string `json:"required_spu_fields"`
	RequirePrimaryImage  bool     `json:"require_primary_image"`
	MinImageWidth        int      `json:"min_image_width"`
	MinImageHeight       int      `json:"min_image_height"`
	MaxTitleLength       int      `json:"max_title_length"`
	RequireValidBarcode  bool     `json:"require_valid_barcode"`
	RequireValidLicense  bool     `json:"require_valid_license"`
	ForbiddenFields      []string `json:"forbidden_fields"`
}

type ChannelRuleVersion struct {
	ID          string            `json:"id"`
	WorkspaceID string            `json:"workspace_id"`
	DomainID    string            `json:"domain_id"`
	ChannelCode string            `json:"channel_code"`
	ChannelName string            `json:"channel_name"`
	VersionNo   int               `json:"version_no"`
	Schema      ChannelRuleSchema `json:"schema"`
	Mappings    []ChannelMapping  `json:"mappings"`
	Status      string            `json:"status"`
	PublishedBy int64             `json:"published_by"`
	PublishedAt string            `json:"published_at"`
	RowVersion  int               `json:"version"`
	CreatedAt   string            `json:"created_at"`
	UpdatedAt   string            `json:"updated_at"`
}

type ValidationIssue struct {
	Severity string `json:"severity"` // "blocking" | "warning"
	Code     string `json:"code"`
	Target   string `json:"target"` // "spu" | "sku" | "media" | "locale"
	SKUCode  string `json:"sku_code,omitempty"`
	Locale   string `json:"locale,omitempty"`
	Field    string `json:"field,omitempty"`
	MediaID  string `json:"media_id,omitempty"`
	AssetRef string `json:"asset_ref,omitempty"`
	Message  string `json:"message"`
}

type ValidationResult struct {
	ID                 string            `json:"id"`
	ProductID          string            `json:"product_id"`
	RevisionID         string            `json:"revision_id"`
	RuleVersionID      string            `json:"rule_version_id"`
	ChannelCode        string            `json:"channel_code"`
	ChannelName        string            `json:"channel_name"`
	RuleVersionNo      int               `json:"rule_version_no"`
	SatisfiedCount     int               `json:"satisfied_count"`
	TotalCount         int               `json:"total_count"`
	CompletenessScaled int               `json:"completeness_scaled"`
	CompletenessPct    float64           `json:"completeness_pct"`
	BlockingCount      int               `json:"blocking_count"`
	Pass               bool              `json:"pass"`
	Issues             []ValidationIssue `json:"issues"`
	CreatedAt          string            `json:"created_at"`
}

type ChannelExport struct {
	ID             string            `json:"id"`
	ProductID      string            `json:"product_id"`
	ProductCode    string            `json:"product_code,omitempty"`
	ProductTitle   string            `json:"product_title,omitempty"`
	RevisionID     string            `json:"revision_id"`
	RevisionNo     int               `json:"revision_no,omitempty"`
	ChannelCode    string            `json:"channel_code"`
	ChannelName    string            `json:"channel_name,omitempty"`
	RuleVersionID  string            `json:"rule_version_id"`
	RuleVersionNo  int               `json:"rule_version_no,omitempty"`
	Format         string            `json:"format"`
	SKUFilter      []string          `json:"sku_filter"`
	Manifest       map[string]any    `json:"manifest"`
	Status         string            `json:"status"`
	PlatformStatus string            `json:"platform_status"`
	RiskFlag       string            `json:"risk_flag,omitempty"`
	FileID         string            `json:"file_id"`
	DownloadURL    string            `json:"download_url,omitempty"`
	ErrorMessage   string            `json:"error_message,omitempty"`
	JobID          string            `json:"job_id,omitempty"`
	Receipts       []ChannelReceipt  `json:"receipts"`
	CreatedBy      int64             `json:"created_by"`
	CreatedByName  string            `json:"created_by_name"`
	RowVersion     int               `json:"version"`
	CreatedAt      string            `json:"created_at"`
	UpdatedAt      string            `json:"updated_at"`
}

type ChannelReceipt struct {
	ID             string   `json:"id"`
	ExportID       string   `json:"export_id"`
	ExternalBatch  string   `json:"external_batch"`
	Status         string   `json:"status"`
	AcceptedSKUs   []string `json:"accepted_skus"`
	RejectedSKUs   []string `json:"rejected_skus"`
	Reason         string   `json:"reason"`
	RecordedBy     int64    `json:"recorded_by"`
	RecordedByName string   `json:"recorded_by_name"`
	CreatedAt      string   `json:"created_at"`
}

type ProductShare struct {
	ID            string         `json:"id"`
	ProductID     string         `json:"product_id"`
	ProductCode   string         `json:"product_code,omitempty"`
	ProductTitle  string         `json:"product_title,omitempty"`
	RevisionID    string         `json:"revision_id"`
	RevisionNo    int            `json:"revision_no,omitempty"`
	Title         string         `json:"title"`
	Projection    map[string]any `json:"projection"`
	TokenPreview  string         `json:"token_preview"`
	RawToken      string         `json:"raw_token,omitempty"`
	HasPasscode   bool           `json:"has_passcode"`
	ExpiresAt     string         `json:"expires_at"`
	RevokedAt     string         `json:"revoked_at"`
	ViewCount     int            `json:"view_count"`
	Active        bool           `json:"active"`
	CreatedBy     int64          `json:"created_by"`
	CreatedByName string         `json:"created_by_name"`
	CreatedAt     string         `json:"created_at"`
}

type PublicProductView struct {
	ShareTitle    string                `json:"share_title"`
	ProductCode   string                `json:"product_code"`
	StyleCode     string                `json:"style_code,omitempty"`
	Brand         string                `json:"brand"`
	RevisionNo    int                   `json:"revision_no"`
	PublishedAt   string                `json:"published_at"`
	Locale        string                `json:"locale"`
	Title         string                `json:"title"`
	Subtitle      string                `json:"subtitle,omitempty"`
	Description   string                `json:"description_html,omitempty"`
	Attributes    []map[string]any      `json:"attributes"`
	SKUs          []map[string]any      `json:"skus"`
	Media         []PublicMediaItem     `json:"media"`
	AvailableLocales []string           `json:"available_locales"`
	Notice        string                `json:"notice"`
}

type PublicMediaItem struct {
	ID       string `json:"id"`
	SKUCode  string `json:"sku_code,omitempty"`
	Usage    string `json:"usage"`
	Locale   string `json:"locale"`
	Position int    `json:"position"`
	AltText  string `json:"alt_text"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
	URL      string `json:"url"`
}

type FileMeta struct {
	ID             string `json:"id"`
	OrigName       string `json:"orig_name"`
	MimeType       string `json:"mime_type"`
	SizeBytes      int64  `json:"size_bytes"`
	SHA256         string `json:"sha256"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
	UploadedBy     int64  `json:"uploaded_by"`
	UploadedByName string `json:"uploaded_by_name"`
	CreatedAt      string `json:"created_at"`
}

type Job struct {
	ID         string         `json:"id"`
	Kind       string         `json:"kind"`
	DedupKey   string         `json:"dedup_key"`
	Status     string         `json:"status"`
	Attempts   int            `json:"attempts"`
	MaxAttempts int           `json:"max_attempts"`
	Checkpoint map[string]any `json:"checkpoint"`
	Result     map[string]any `json:"result"`
	LastError  string         `json:"last_error,omitempty"`
	CreatedAt  string         `json:"created_at"`
	UpdatedAt  string         `json:"updated_at"`
}

type ImportRowPreview struct {
	RowNum       int               `json:"row_num"`
	SourceKey    string            `json:"source_key"`
	Raw          map[string]string `json:"raw"`
	Normalized   map[string]any    `json:"normalized"`
	Status       string            `json:"status"` // valid | error | duplicate
	ErrorMessage string            `json:"error_message,omitempty"`
	ActionTaken  string            `json:"action_taken,omitempty"`
}

type ImportRun struct {
	ID            string             `json:"id"`
	Kind          string             `json:"kind"`
	Filename      string             `json:"filename"`
	Status        string             `json:"status"`
	TotalRows     int                `json:"total_rows"`
	ValidRows     int                `json:"valid_rows"`
	ErrorRows     int                `json:"error_rows"`
	CreatedCount  int                `json:"created_count"`
	UpdatedCount  int                `json:"updated_count"`
	SkippedCount  int                `json:"skipped_count"`
	Rows          []ImportRowPreview `json:"rows,omitempty"`
	CreatedBy     int64              `json:"created_by"`
	CreatedByName string             `json:"created_by_name"`
	CreatedAt     string             `json:"created_at"`
	UpdatedAt     string             `json:"updated_at"`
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
	Reason     string `json:"reason,omitempty"`
	Source     string `json:"source"`
	RequestID  string `json:"request_id"`
	CreatedAt  string `json:"created_at"`
}

type TaskLink struct {
	ID         string `json:"id"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	TaskID     int64  `json:"task_id"`
	TaskName   string `json:"task_name"`
	CreatedBy  int64  `json:"created_by"`
	CreatedAt  string `json:"created_at"`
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
	ID         string         `json:"id"`
	TemplateID string         `json:"template_id"`
	VersionNo  int            `json:"version_no"`
	Schema     map[string]any `json:"schema"`
	CreatedBy  int64          `json:"created_by"`
	CreatedAt  string         `json:"created_at"`
}

type DashboardSummary struct {
	TotalProducts       int     `json:"total_products"`
	ActiveProducts      int     `json:"active_products"`
	PublishedProducts   int     `json:"published_products"`
	ArchivedProducts    int     `json:"archived_products"`
	TotalSKUs           int     `json:"total_skus"`
	MissingDataProducts int     `json:"missing_data_products"`
	PendingReviews      int     `json:"pending_reviews"`
	LicenseIssueCount   int     `json:"license_issue_count"`
	ChannelRulesCount   int     `json:"channel_rules_count"`
	ExportsReady        int     `json:"exports_ready"`
	ExportsAccepted     int     `json:"exports_accepted"`
	ActiveShares        int     `json:"active_shares"`
	AvgCompletenessPct  float64 `json:"avg_completeness_pct"`
	StorageUsedBytes    int64   `json:"storage_used_bytes"`
	StorageQuotaBytes   int64   `json:"storage_quota_bytes"`
}

type VariantPreviewItem struct {
	SKUCode       string            `json:"sku_code"`
	VariantKey    string            `json:"variant_key"`
	VariantAttrs  map[string]string `json:"variant_attrs"`
	Barcode       string            `json:"barcode,omitempty"`
	Status        string            `json:"status"` // new | existing | excluded | conflict
	ConflictReason string           `json:"conflict_reason,omitempty"`
}

type VariantPreviewResponse struct {
	ProductID     string               `json:"product_id"`
	TotalCombos   int                  `json:"total_combos"`
	NewCount      int                  `json:"new_count"`
	ExistingCount int                  `json:"existing_count"`
	ExcludedCount int                  `json:"excluded_count"`
	ConflictCount int                  `json:"conflict_count"`
	Items         []VariantPreviewItem `json:"items"`
}

type GapItem struct {
	ProductID          string            `json:"product_id"`
	ProductCode        string            `json:"product_code"`
	StyleCode          string            `json:"style_code"`
	ProductTitle       string            `json:"product_title"`
	OwnerName          string            `json:"owner_name"`
	ChannelCode        string            `json:"channel_code"`
	ChannelName        string            `json:"channel_name"`
	SatisfiedCount     int               `json:"satisfied_count"`
	TotalCount         int               `json:"total_count"`
	CompletenessScaled int               `json:"completeness_scaled"`
	CompletenessPct    float64           `json:"completeness_pct"`
	BlockingCount      int               `json:"blocking_count"`
	Issues             []ValidationIssue `json:"issues"`
}

type DuplicateCandidate struct {
	ProductAID string `json:"product_a_id"`
	ProductACode string `json:"product_a_code"`
	ProductATitle string `json:"product_a_title"`
	ProductBID string `json:"product_b_id"`
	ProductBCode string `json:"product_b_code"`
	ProductBTitle string `json:"product_b_title"`
	Reason     string `json:"reason"`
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
