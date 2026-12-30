package model

type Asset struct {
	ID                 string  `json:"id"`
	AssetNo            *string `json:"assetNo,omitempty"`
	Name               string  `json:"name"`
	SpecModel          *string `json:"specModel,omitempty"`
	Category           string  `json:"category"`
	Status             string  `json:"status"`
	CompanyCode        *string `json:"companyCode,omitempty"`
	Owner              string  `json:"owner"`
	Location           string  `json:"location"`
	PurchaseDate       string  `json:"purchaseDate"`
	ExpiresAt          *string `json:"expiresAt,omitempty"`
	Note               *string `json:"note,omitempty"`
	PurchasePriceCents *int64  `json:"purchasePriceCents,omitempty"`
	PurchaseCurrency   *string `json:"purchaseCurrency,omitempty"`
	DeletedAt          *string `json:"deletedAt,omitempty"`
	DeletedBy          *string `json:"deletedBy,omitempty"`
	DeleteReason       *string `json:"deleteReason,omitempty"`
	RestoredAt         *string `json:"restoredAt,omitempty"`
	RestoredBy         *string `json:"restoredBy,omitempty"`
}

type AssetCategory struct {
	ID            string  `json:"id"`
	Code          string  `json:"code"`
	LabelZh       string  `json:"labelZh"`
	LabelEn       string  `json:"labelEn"`
	AssetNoPrefix *string `json:"assetNoPrefix"`
	Description   *string `json:"description"`
	Color         *string `json:"color"`
	CreatedAt     string  `json:"createdAt"`
	UpdatedAt     string  `json:"updatedAt"`
}

type AssetOperation struct {
	ID          string         `json:"id"`
	AssetID     string         `json:"assetId"`
	Type        string         `json:"type"`
	Description string         `json:"description"`
	Actor       string         `json:"actor"`
	Status      string         `json:"status"`
	Metadata    map[string]any `json:"metadata"`
	CreatedAt   string         `json:"createdAt"`
}

type OperationStats struct {
	Type    string `json:"type"`
	Total   int    `json:"total"`
	Pending int    `json:"pending"`
}

type ApprovalRequest struct {
	ID                    string         `json:"id"`
	AssetID               *string        `json:"assetId"`
	ConsumableID          *string        `json:"consumableId"`
	OperationID           *string        `json:"operationId"`
	ConsumableOperationID *string        `json:"consumableOperationId"`
	Type                  string         `json:"type"`
	Status                string         `json:"status"`
	Title                 string         `json:"title"`
	Reason                *string        `json:"reason"`
	ApplicantID           string         `json:"applicantId"`
	ApplicantName         *string        `json:"applicantName"`
	ApproverID            *string        `json:"approverId"`
	ApproverName          *string        `json:"approverName"`
	Result                *string        `json:"result"`
	ExternalTodoID        *string        `json:"externalTodoId"`
	Metadata              map[string]any `json:"metadata"`
	CreatedAt             string         `json:"createdAt"`
	UpdatedAt             string         `json:"updatedAt"`
	CompletedAt           *string        `json:"completedAt"`
}

type ApprovalCcRecipient struct {
	UserID    string  `json:"userId"`
	UserName  *string `json:"userName"`
	CreatedAt string  `json:"createdAt"`
}

type ActionConfig struct {
	ID                  string         `json:"id"`
	LabelZh             string         `json:"labelZh"`
	LabelEn             string         `json:"labelEn"`
	RequiresApproval    bool           `json:"requiresApproval"`
	DefaultApproverType string         `json:"defaultApproverType"`
	DefaultApproverRefs []string       `json:"defaultApproverRefs"`
	AllowOverride       bool           `json:"allowOverride"`
	Metadata            map[string]any `json:"metadata"`
	CreatedAt           string         `json:"createdAt,omitempty"`
	UpdatedAt           string         `json:"updatedAt,omitempty"`
}

type OperationTemplate struct {
	ID                string         `json:"id"`
	Type              string         `json:"type"`
	LabelZh           string         `json:"labelZh"`
	LabelEn           string         `json:"labelEn"`
	DescriptionZh     *string        `json:"descriptionZh"`
	DescriptionEn     *string        `json:"descriptionEn"`
	RequireAttachment bool           `json:"requireAttachment"`
	Metadata          map[string]any `json:"metadata"`
	CreatedAt         string         `json:"createdAt"`
	UpdatedAt         string         `json:"updatedAt"`
}

type BorrowRecord struct {
	ID                  string  `json:"id"`
	AssetID             string  `json:"assetId"`
	BorrowOperationID   string  `json:"borrowOperationId"`
	Borrower            *string `json:"borrower"`
	NotifyUserID        *string `json:"notifyUserId"`
	NotifyLocale        *string `json:"notifyLocale"`
	PlannedReturnDate   *string `json:"plannedReturnDate"`
	Status              string  `json:"status"`
	ReturnOperationID   *string `json:"returnOperationId"`
	ReturnOperationDate *string `json:"returnOperationDate"`
	OverdueNotifiedAt   *string `json:"overdueNotifiedAt"`
	ExternalTodoID      *string `json:"externalTodoId"`
	CreatedAt           string  `json:"createdAt"`
	UpdatedAt           string  `json:"updatedAt"`
}

type OverdueBorrowRecord struct {
	BorrowRecord
	AssetName  string `json:"assetName"`
	AssetOwner string `json:"assetOwner"`
}

type Company struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Code        string  `json:"code"`
	Description *string `json:"description,omitempty"`
	CreatedAt   string  `json:"createdAt"`
}

type Role struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Scope       string   `json:"scope"`
	Description *string  `json:"description,omitempty"`
	CreatedAt   string   `json:"createdAt"`
	Members     []string `json:"members"`
}

type SystemVersionInfo struct {
	Version      string            `json:"version"`
	ReleaseDate  *string           `json:"releaseDate"`
	Edition      string            `json:"edition"`
	Plan         string            `json:"plan"`
	ChangelogURL *string           `json:"changelogUrl"`
	License      SystemLicenseInfo `json:"license"`
}

type SystemLicenseInfo struct {
	MaxUsers  *int    `json:"maxUsers"`
	ExpiresAt *string `json:"expiresAt"`
}

type AlertSettings struct {
	AlertsEnabled bool `json:"alertsEnabled"`
	PushEnabled   bool `json:"pushEnabled"`
}

type BackupRecord struct {
	ID        string  `json:"id"`
	Filename  string  `json:"filename"`
	Size      int64   `json:"size"`
	CreatedAt string  `json:"createdAt"`
	Note      *string `json:"note,omitempty"`
	CreatedBy *string `json:"createdBy,omitempty"`
}

type ReportView struct {
	ID         string         `json:"id"`
	Name       string         `json:"name"`
	DataSource string         `json:"dataSource"`
	Fields     []string       `json:"fields"`
	Filters    map[string]any `json:"filters,omitempty"`
	CreatedAt  string         `json:"createdAt"`
}

type ReportExecutionResult struct {
	Columns []string         `json:"columns"`
	Rows    []map[string]any `json:"rows"`
}

type InventoryTask struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Scope       *string        `json:"scope,omitempty"`
	Filters     map[string]any `json:"filters,omitempty"`
	Owner       *string        `json:"owner,omitempty"`
	Status      string         `json:"status"`
	Description *string        `json:"description,omitempty"`
	CreatedAt   string         `json:"createdAt"`
}

type Consumable struct {
	ID                 string         `json:"id"`
	ConsumableNo       *string        `json:"consumableNo,omitempty"`
	Name               string         `json:"name"`
	SpecModel          *string        `json:"specModel,omitempty"`
	Category           string         `json:"category"`
	Status             string         `json:"status"`
	CompanyCode        *string        `json:"companyCode,omitempty"`
	Quantity           int            `json:"quantity"`
	ReservedQuantity   int            `json:"reservedQuantity"`
	Unit               string         `json:"unit"`
	Keeper             string         `json:"keeper"`
	Location           string         `json:"location"`
	SafetyStock        int            `json:"safetyStock"`
	PurchasePriceCents *int64         `json:"purchasePriceCents,omitempty"`
	PurchaseCurrency   *string        `json:"purchaseCurrency,omitempty"`
	Description        *string        `json:"description,omitempty"`
	Metadata           map[string]any `json:"metadata"`
	DeletedAt          *string        `json:"deletedAt,omitempty"`
	DeletedBy          *string        `json:"deletedBy,omitempty"`
	DeleteReason       *string        `json:"deleteReason,omitempty"`
	RestoredAt         *string        `json:"restoredAt,omitempty"`
	RestoredBy         *string        `json:"restoredBy,omitempty"`
}

type ConsumableCategory struct {
	ID                 string  `json:"id"`
	Code               string  `json:"code"`
	LabelZh            string  `json:"labelZh"`
	LabelEn            string  `json:"labelEn"`
	ConsumableNoPrefix *string `json:"consumableNoPrefix"`
	Description        *string `json:"description"`
	Unit               *string `json:"unit"`
}

type ConsumableOperation struct {
	ID            string         `json:"id"`
	ConsumableID  string         `json:"consumableId"`
	Type          string         `json:"type"`
	Description   string         `json:"description"`
	Actor         string         `json:"actor"`
	Status        string         `json:"status"`
	QuantityDelta int            `json:"quantityDelta"`
	ReservedDelta int            `json:"reservedDelta"`
	Metadata      map[string]any `json:"metadata"`
	CreatedAt     string         `json:"createdAt"`
}

type ConsumableOperationAuditEntry struct {
	ConsumableOperation
	ConsumableName     string  `json:"consumableName"`
	ConsumableCategory string  `json:"consumableCategory"`
	ConsumableStatus   string  `json:"consumableStatus"`
	Keeper             *string `json:"keeper"`
	Location           *string `json:"location"`
}

type ConsumableOperationAuditSummary struct {
	TotalOperations   int `json:"totalOperations"`
	PendingOperations int `json:"pendingOperations"`
	InboundQuantity   int `json:"inboundQuantity"`
	OutboundQuantity  int `json:"outboundQuantity"`
	NetQuantity       int `json:"netQuantity"`
}

type ConsumableAlert struct {
	ID               string  `json:"id"`
	ConsumableID     string  `json:"consumableId"`
	ConsumableName   string  `json:"consumableName"`
	Keeper           *string `json:"keeper"`
	Level            string  `json:"level"`
	Status           string  `json:"status"`
	Message          *string `json:"message"`
	Quantity         int     `json:"quantity"`
	ReservedQuantity int     `json:"reservedQuantity"`
	ExternalTodoID   *string `json:"externalTodoId"`
	CreatedAt        string  `json:"createdAt"`
	UpdatedAt        string  `json:"updatedAt"`
	ResolvedAt       *string `json:"resolvedAt"`
}

type ConsumableInventoryStats struct {
	TotalEntries    int `json:"totalEntries"`
	RecordedEntries int `json:"recordedEntries"`
	VarianceEntries int `json:"varianceEntries"`
}

type ConsumableInventoryTask struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Scope       *string        `json:"scope,omitempty"`
	Filters     map[string]any `json:"filters,omitempty"`
	Owner       *string        `json:"owner,omitempty"`
	Status      string         `json:"status"`
	Description *string        `json:"description,omitempty"`
	CreatedAt   string         `json:"createdAt"`
	UpdatedAt   string         `json:"updatedAt"`
}

type ConsumableInventoryEntry struct {
	ID               string  `json:"id"`
	TaskID           string  `json:"taskId"`
	ConsumableID     string  `json:"consumableId"`
	ConsumableName   string  `json:"consumableName"`
	Category         *string `json:"category,omitempty"`
	Keeper           *string `json:"keeper,omitempty"`
	ExpectedQuantity int     `json:"expectedQuantity"`
	ExpectedReserved int     `json:"expectedReserved"`
	ActualQuantity   *int    `json:"actualQuantity,omitempty"`
	ActualReserved   *int    `json:"actualReserved,omitempty"`
	VarianceQuantity *int    `json:"varianceQuantity,omitempty"`
	VarianceReserved *int    `json:"varianceReserved,omitempty"`
	Note             *string `json:"note,omitempty"`
	Status           string  `json:"status"`
	CreatedAt        string  `json:"createdAt"`
	UpdatedAt        string  `json:"updatedAt"`
}

type ConsumableInventoryTaskSummary struct {
	ConsumableInventoryTask
	Stats ConsumableInventoryStats `json:"stats"`
}

type ConsumableInventoryTaskDetail struct {
	ConsumableInventoryTask
	Entries []ConsumableInventoryEntry `json:"entries"`
	Stats   ConsumableInventoryStats   `json:"stats"`
}

type DistributionItem struct {
	Label string `json:"label"`
	Count int    `json:"count"`
}

type TrendItem struct {
	Date  string `json:"date"`
	Count int    `json:"count"`
}

type AssetStats struct {
	Total            int `json:"total"`
	InUse            int `json:"inUse"`
	Idle             int `json:"idle"`
	Maintenance      int `json:"maintenance"`
	Retired          int `json:"retired"`
	PendingApprovals int `json:"pendingApprovals"`
}

type DashboardOverview struct {
	Stats             AssetStats         `json:"stats"`
	AssetsByStatus    []DistributionItem `json:"assetsByStatus"`
	AssetsByCategory  []DistributionItem `json:"assetsByCategory"`
	ApprovalsByStatus []DistributionItem `json:"approvalsByStatus"`
	ApprovalsTrend    []TrendItem        `json:"approvalsTrend"`
	OperationsByType  []DistributionItem `json:"operationsByType"`
	OperationsTrend   []TrendItem        `json:"operationsTrend"`
	PendingApprovals  int                `json:"pendingApprovals"`
}

type ConsumableStockStats struct {
	Total      int `json:"total"`
	InStock    int `json:"inStock"`
	LowStock   int `json:"lowStock"`
	OutOfStock int `json:"outOfStock"`
	Reserved   int `json:"reserved"`
	Archived   int `json:"archived"`
}

type UploadedFile struct {
	ID        string `json:"id"`
	URL       string `json:"url"`
	Name      string `json:"name"`
	Size      int64  `json:"size"`
	MimeType  string `json:"mimeType"`
	CreatedAt string `json:"createdAt"`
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
	Cursor      string               `json:"cursor"`
}
