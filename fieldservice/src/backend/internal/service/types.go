package service

import "errors"

var (
	ErrNotFound         = errors.New("not found")
	ErrForbidden        = errors.New("forbidden")
	ErrConflict         = errors.New("conflict")
	ErrValidation       = errors.New("validation failed")
	ErrOnlineRequired   = errors.New("online verification required for high-risk action")
)

type ServiceOrder struct {
	ID              string   `json:"id"`
	OrderNo         string   `json:"orderNo"`
	SourceKey       string   `json:"sourceKey,omitempty"`
	TemplateCode    string   `json:"templateCode,omitempty"`
	Title           string   `json:"title"`
	CustomerName    string   `json:"customerName"`
	CustomerContact string   `json:"customerContact"`
	CustomerPhone   string   `json:"customerPhone"`
	SiteName        string   `json:"siteName"`
	SiteAddress     string   `json:"siteAddress"`
	EquipmentCode   string   `json:"equipmentCode"`
	EquipmentName   string   `json:"equipmentName"`
	ServiceType     string   `json:"serviceType"`
	Priority        string   `json:"priority"`
	SLAHours        float64  `json:"slaHours"`
	SLADueAt        string   `json:"slaDueAt"`
	SLAOverdue      bool     `json:"slaOverdue"`
	Timezone        string   `json:"timezone"`
	RequiredSkills  []string `json:"requiredSkills"`
	SafetyPrereqs   []string `json:"safetyPrereqs"`
	Status          string   `json:"status"`
	Version         int      `json:"version"`
	ProjectOwnerID  int64    `json:"projectOwnerId"`
	ProjectOwner    string   `json:"projectOwnerName"`
	CreatedBy       int64    `json:"createdBy"`
	CreatedByName   string   `json:"createdByName"`
	CreatedAt       string   `json:"createdAt"`
	UpdatedAt       string   `json:"updatedAt"`
	PrimaryTask     *OrderTask `json:"primaryTask,omitempty"`
	PendingExtraCnt int      `json:"pendingExtraCount"`
}

type OrderTask struct {
	ID                  string `json:"id"`
	OrderID             string `json:"orderId"`
	TaskNo              string `json:"taskNo"`
	Title               string `json:"title"`
	Description         string `json:"description"`
	Status              string `json:"status"`
	Version             int    `json:"version"`
	PrimaryTechID       int64  `json:"primaryTechId"`
	PrimaryTechName     string `json:"primaryTechName"`
	ScheduledStartAt    string `json:"scheduledStartAt"`
	ScheduledEndAt      string `json:"scheduledEndAt"`
	DepartAt            string `json:"departAt"`
	ArrivalAt           string `json:"arrivalAt"`
	LeaveAt             string `json:"leaveAt"`
	CheckinTrust        string `json:"checkinTrust"`
	LowTrustReason      string `json:"lowTrustReason"`
	FallbackMethod      string `json:"fallbackMethod"`
	ExtraWorkSuggestion string `json:"extraWorkSuggestion"`
	ParentTaskID        string `json:"parentTaskId"`
	IsRevisit           bool   `json:"isRevisit"`
	CancelReason        string `json:"cancelReason,omitempty"`
	SLAEscalatedAt      string `json:"slaEscalatedAt,omitempty"`
	SLAMutedUntil       string `json:"slaMutedUntil,omitempty"`
	CreatedAt           string `json:"createdAt"`
	UpdatedAt           string `json:"updatedAt"`
}

type Assignment struct {
	ID             string `json:"id"`
	TaskID         string `json:"taskId"`
	OrderID        string `json:"orderId"`
	TechID         int64  `json:"techId"`
	TechName       string `json:"techName"`
	Role           string `json:"role"`
	Active         bool   `json:"active"`
	AssignedBy     int64  `json:"assignedBy"`
	AssignedByName string `json:"assignedByName"`
	ReassignReason string `json:"reassignReason"`
	AssignedAt     string `json:"assignedAt"`
	EndedAt        string `json:"endedAt"`
}

type ChecklistItem struct {
	ID                 string   `json:"id"`
	TaskID             string   `json:"taskId"`
	Code               string   `json:"code"`
	Label              string   `json:"label"`
	ItemType           string   `json:"itemType"`
	Unit               string   `json:"unit"`
	Required           bool     `json:"required"`
	SortOrder          int      `json:"sortOrder"`
	AnswerID           string   `json:"answerId,omitempty"`
	ValueText          string   `json:"valueText"`
	ReadingValue       *float64 `json:"readingValue,omitempty"`
	FaultCode          string   `json:"faultCode"`
	Passed             bool     `json:"passed"`
	BeforeAttachmentID string   `json:"beforeAttachmentId"`
	AfterAttachmentID  string   `json:"afterAttachmentId"`
	Notes              string   `json:"notes"`
	AnsweredByName     string   `json:"answeredByName,omitempty"`
	AnsweredAt         string   `json:"answeredAt,omitempty"`
}

type TimeLog struct {
	ID             string   `json:"id"`
	TaskID         string   `json:"taskId"`
	LogType        string   `json:"logType"`
	LoggedAt       string   `json:"loggedAt"`
	IsManual       bool     `json:"isManual"`
	ManualReason   string   `json:"manualReason"`
	TrustLevel     string   `json:"trustLevel"`
	LowTrustReason string   `json:"lowTrustReason"`
	FallbackMethod string   `json:"fallbackMethod"`
	Lat            *float64 `json:"lat,omitempty"`
	Lng            *float64 `json:"lng,omitempty"`
	AccuracyM      *float64 `json:"accuracyM,omitempty"`
	DeviceID       string   `json:"deviceId,omitempty"`
	DeviceSeq      int      `json:"deviceSeq,omitempty"`
	ActorID        int64    `json:"actorId"`
	ActorName      string   `json:"actorName"`
	CreatedAt      string   `json:"createdAt"`
}

type MaterialUsage struct {
	ID               string  `json:"id"`
	TaskID           string  `json:"taskId"`
	PartCode         string  `json:"partCode"`
	PartName         string  `json:"partName"`
	Unit             string  `json:"unit"`
	AuthorizedQty    float64 `json:"authorizedQty"`
	ApprovedExtraQty float64 `json:"approvedExtraQty"`
	PendingExtraQty  float64 `json:"pendingExtraQty"`
	UsedQty          float64 `json:"usedQty"`
	ReturnedQty      float64 `json:"returnedQty"`
	RemainingQty     float64 `json:"remainingQty"`
	ApprovalStatus   string  `json:"approvalStatus"`
	RequestedByName  string  `json:"requestedByName,omitempty"`
	ApprovedByName   string  `json:"approvedByName,omitempty"`
	Notes            string  `json:"notes"`
	Version          int     `json:"version"`
	UpdatedAt        string  `json:"updatedAt"`
}

type CustomerSignoff struct {
	ID            string `json:"id"`
	TaskID        string `json:"taskId"`
	ReportID      string `json:"reportId"`
	ReportVersion int    `json:"reportVersion"`
	Decision      string `json:"decision"`
	SignerName    string `json:"signerName"`
	SignerRole    string `json:"signerRole"`
	SignerContact string `json:"signerContact"`
	Method        string `json:"method"`
	SignatureData string `json:"signatureData,omitempty"`
	OTPCodeMasked string `json:"otpCodeMasked,omitempty"`
	RejectReason  string `json:"rejectReason,omitempty"`
	SnapshotJSON  string `json:"snapshotJson"`
	SignedAt      string `json:"signedAt"`
}

type ServiceReport struct {
	ID              string `json:"id"`
	TaskID          string `json:"taskId"`
	OrderID         string `json:"orderId"`
	OrderNo         string `json:"orderNo,omitempty"`
	CustomerName    string `json:"customerName,omitempty"`
	SiteName        string `json:"siteName,omitempty"`
	EquipmentCode   string `json:"equipmentCode,omitempty"`
	Version         int    `json:"version"`
	ParentReportID  string `json:"parentReportId,omitempty"`
	RevisionReason  string `json:"revisionReason,omitempty"`
	Status          string `json:"status"`
	SnapshotJSON    string `json:"snapshotJson"`
	SHA256          string `json:"sha256"`
	GeneratedBy     int64  `json:"generatedBy"`
	GeneratedByName string `json:"generatedByName"`
	GeneratedAt     string `json:"generatedAt"`
}

type GeoPoint struct {
	ID             string   `json:"id"`
	TaskID         string   `json:"taskId"`
	EventType      string   `json:"eventType"`
	Lat            *float64 `json:"lat,omitempty"`
	Lng            *float64 `json:"lng,omitempty"`
	AccuracyM      *float64 `json:"accuracyM,omitempty"`
	TrustLevel     string   `json:"trustLevel"`
	FallbackMethod string   `json:"fallbackMethod"`
	LowTrustReason string   `json:"lowTrustReason"`
	CapturedAt     string   `json:"capturedAt"`
}

type OrderEvent struct {
	ID          string `json:"id"`
	OrderID     string `json:"orderId"`
	TaskID      string `json:"taskId"`
	EventType   string `json:"eventType"`
	ActorID     int64  `json:"actorId"`
	ActorName   string `json:"actorName"`
	PayloadJSON string `json:"payloadJson"`
	DeviceID    string `json:"deviceId,omitempty"`
	DeviceSeq   int    `json:"deviceSeq,omitempty"`
	OccurredAt  string `json:"occurredAt"`
	CreatedAt   string `json:"createdAt"`
}

type Attachment struct {
	ID             string `json:"id"`
	OrderID        string `json:"orderId"`
	TaskID         string `json:"taskId"`
	Category       string `json:"category"`
	Filename       string `json:"filename"`
	MimeType       string `json:"mimeType"`
	SizeBytes      int64  `json:"sizeBytes"`
	SHA256         string `json:"sha256"`
	UploadedBy     int64  `json:"uploadedBy"`
	UploadedByName string `json:"uploadedByName"`
	UploadedAt     string `json:"uploadedAt"`
}

type ShareLink struct {
	Token         string `json:"token"`
	OrderID       string `json:"orderId"`
	TaskID        string `json:"taskId"`
	Enabled       bool   `json:"enabled"`
	ExpiresAt     string `json:"expiresAt"`
	Expired       bool   `json:"expired"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
}

type OrderDetail struct {
	Order       ServiceOrder      `json:"order"`
	Tasks       []OrderTask       `json:"tasks"`
	Assignments []Assignment      `json:"assignments"`
	Checklists  []ChecklistItem   `json:"checklists"`
	TimeLogs    []TimeLog         `json:"timeLogs"`
	Materials   []MaterialUsage   `json:"materials"`
	Signoffs    []CustomerSignoff `json:"signoffs"`
	Reports     []ServiceReport   `json:"reports"`
	GeoPoints   []GeoPoint        `json:"geoPoints"`
	Events      []OrderEvent      `json:"events"`
	Attachments []Attachment      `json:"attachments"`
	ShareLinks  []ShareLink       `json:"shareLinks"`
}

type OrderFilter struct {
	Customer    string
	Site        string
	Skill       string
	Status      string
	ServiceType string
	TechID      int64
	From        string
	To          string
	Page        int
	PageSize    int
}

type ListOrdersResult struct {
	Items    []ServiceOrder `json:"items"`
	Total    int            `json:"total"`
	Page     int            `json:"page"`
	PageSize int            `json:"pageSize"`
}

type DashboardData struct {
	TotalOrders        int            `json:"totalOrders"`
	InProgressOrders   int            `json:"inProgressOrders"`
	PendingCustomerCnt int            `json:"pendingCustomerCount"`
	CompletedOrders    int            `json:"completedOrders"`
	RevisitRequiredCnt int            `json:"revisitRequiredCount"`
	OverdueSLACount    int            `json:"overdueSlaCount"`
	PendingExtraMatCnt int            `json:"pendingExtraMaterialCount"`
	LowTrustCheckins   int            `json:"lowTrustCheckins"`
	StatusBreakdown    map[string]int `json:"statusBreakdown"`
	OutboxRecent       []OutboxItem   `json:"outboxRecent"`
}

type OutboxItem struct {
	ID        string `json:"id"`
	Topic     string `json:"topic"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Status    string `json:"status"`
	CreatedAt string `json:"createdAt"`
}

type SLAMetrics struct {
	AvgFirstResponseMinutes float64         `json:"avgFirstResponseMinutes"`
	AvgArrivalMinutes       float64         `json:"avgArrivalMinutes"`
	AvgResolutionMinutes    float64         `json:"avgResolutionMinutes"`
	FirstTimeFixRate        float64         `json:"firstTimeFixRate"`
	RepeatVisitRate         float64         `json:"repeatVisitRate"`
	SLAComplianceRate       float64         `json:"slaComplianceRate"`
	TotalEvaluated          int             `json:"totalEvaluated"`
	OverdueCount            int             `json:"overdueCount"`
	OverdueItems            []SLAOverdueRow `json:"overdueItems"`
}

type SLAOverdueRow struct {
	OrderID          string `json:"orderId"`
	OrderNo          string `json:"orderNo"`
	TaskID           string `json:"taskId"`
	Title            string `json:"title"`
	CustomerName     string `json:"customerName"`
	SiteName         string `json:"siteName"`
	EquipmentCode    string `json:"equipmentCode"`
	Status           string `json:"status"`
	PrimaryTechName  string `json:"primaryTechName"`
	ProjectOwnerName string `json:"projectOwnerName"`
	SLADueAt         string `json:"slaDueAt"`
	OverdueMinutes   int    `json:"overdueMinutes"`
	EscalatedAt      string `json:"escalatedAt"`
	MutedUntil       string `json:"mutedUntil"`
	IsMuted          bool   `json:"isMuted"`
}

type TemplateSpec struct {
	Code           string              `json:"code"`
	NameZh         string              `json:"nameZh"`
	NameEn         string              `json:"nameEn"`
	ServiceType    string              `json:"serviceType"`
	DefaultSLA     float64             `json:"defaultSlaHours"`
	RequiredSkills []string            `json:"requiredSkills"`
	SafetyPrereqs  []string            `json:"safetyPrereqs"`
	Checklist      []TemplateChecklist `json:"checklist"`
	Materials      []TemplateMaterial  `json:"materials"`
}

type TemplateChecklist struct {
	Code     string `json:"code"`
	Label    string `json:"label"`
	ItemType string `json:"itemType"`
	Unit     string `json:"unit"`
	Required bool   `json:"required"`
}

type TemplateMaterial struct {
	PartCode      string  `json:"partCode"`
	PartName      string  `json:"partName"`
	Unit          string  `json:"unit"`
	AuthorizedQty float64 `json:"authorizedQty"`
}
