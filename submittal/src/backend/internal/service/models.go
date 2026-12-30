package service

import "errors"

var (
	ErrNotFound     = errors.New("not found")
	ErrBadRequest   = errors.New("bad request")
	ErrConflict     = errors.New("conflict")
	ErrForbidden    = errors.New("forbidden")
	ErrGone         = errors.New("gone")
	ErrUnauthorized = errors.New("unauthorized")
)

type APIError struct {
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Status  int            `json:"-"`
	Details map[string]any `json:"details,omitempty"`
}

func (e *APIError) Error() string {
	return e.Message
}

func newAPIError(status int, code, msg string, details ...map[string]any) *APIError {
	var d map[string]any
	if len(details) > 0 {
		d = details[0]
	}
	return &APIError{
		Status:  status,
		Code:    code,
		Message: msg,
		Details: d,
	}
}

type Submittal struct {
	ID                     int64   `json:"id"`
	SubmittalNo            string  `json:"submittalNo"`
	SourceKey              string  `json:"sourceKey,omitempty"`
	Title                  string  `json:"title"`
	ProjectCode            string  `json:"projectCode"`
	ProjectName            string  `json:"projectName"`
	ProjectTimezone        string  `json:"projectTimezone"`
	SubmittalType          string  `json:"submittalType"`
	Discipline             string  `json:"discipline"`
	SpecSection            string  `json:"specSection"`
	Specification          string  `json:"specification"`
	Supplier               string  `json:"supplier"`
	DrawingRef             string  `json:"drawingRef"`
	DrawingStatus          string  `json:"drawingStatus"`
	ApplicableZones        string  `json:"applicableZones"`
	PlannedUseDate         string  `json:"plannedUseDate"`
	DeviationNotes         string  `json:"deviationNotes"`
	CurrentRevisionID      int64   `json:"currentRevisionId"`
	CurrentRevisionNo      int     `json:"currentRevisionNo"`
	CurrentRevisionCode    string  `json:"currentRevisionCode"`
	Status                 string  `json:"status"`
	FormalRoundCount       int     `json:"formalRoundCount"`
	DueDate                string  `json:"dueDate"`
	WorkdayClockDays       float64 `json:"workdayClockDays"`
	ClockStartedAt         string  `json:"clockStartedAt"`
	ClockPausedAt          string  `json:"clockPausedAt"`
	ClockPauseReason       string  `json:"clockPauseReason"`
	ClockPausedDays        float64 `json:"clockPausedDays"`
	SubmitterID            int64   `json:"submitterId"`
	SubmitterName          string  `json:"submitterName"`
	DocumentControllerID   int64   `json:"documentControllerId"`
	DocumentControllerName string  `json:"documentControllerName"`
	ExternalRefSystem      string  `json:"externalRefSystem"`
	ExternalRefNo          string  `json:"externalRefNo"`
	ExternalRefVersion     string  `json:"externalRefVersion"`
	Version                int     `json:"version"`
	OpenConditionCount     int     `json:"openConditionCount"`
	FileCount              int     `json:"fileCount"`
	AckCount               int     `json:"ackCount"`
	IsOverdue              bool    `json:"isOverdue"`
	CreatedAt              string  `json:"createdAt"`
	UpdatedAt              string  `json:"updatedAt"`
}

type SubmittalRevision struct {
	ID                     int64  `json:"id"`
	SubmittalID            int64  `json:"submittalId"`
	RevisionNo             int    `json:"revisionNo"`
	RevisionCode           string `json:"revisionCode"`
	Status                 string `json:"status"`
	Summary                string `json:"summary"`
	DeviationNotes         string `json:"deviationNotes"`
	DrawingRef             string `json:"drawingRef"`
	DrawingStatus          string `json:"drawingStatus"`
	ApplicableZones        string `json:"applicableZones"`
	PackageSHA256          string `json:"packageSha256"`
	PrecheckPassed         bool   `json:"precheckPassed"`
	PrecheckNotes          string `json:"precheckNotes"`
	PrecheckBy             int64  `json:"precheckBy"`
	PrecheckByName         string `json:"precheckByName"`
	PrecheckAt             string `json:"precheckAt"`
	SubmittedAt            string `json:"submittedAt"`
	ApprovedAt             string `json:"approvedAt"`
	DistributedAt          string `json:"distributedAt"`
	SupersededAt           string `json:"supersededAt"`
	SupersededByRevisionID int64  `json:"supersededByRevisionId"`
	CreatedBy              int64  `json:"createdBy"`
	CreatedByName          string `json:"createdByName"`
	CreatedAt              string `json:"createdAt"`
	UpdatedAt              string `json:"updatedAt"`
}

type ReviewRoute struct {
	ID                int64        `json:"id"`
	SubmittalID       int64        `json:"submittalId"`
	RevisionID        int64        `json:"revisionId"`
	Name              string       `json:"name"`
	Mode              string       `json:"mode"`
	ParallelThreshold int          `json:"parallelThreshold"`
	Status            string       `json:"status"`
	StartedAt         string       `json:"startedAt"`
	CompletedAt       string       `json:"completedAt"`
	CreatedAt         string       `json:"createdAt"`
	Steps             []ReviewStep `json:"steps"`
}

type ReviewStep struct {
	ID            int64  `json:"id"`
	RouteID       int64  `json:"routeId"`
	SubmittalID   int64  `json:"submittalId"`
	RevisionID    int64  `json:"revisionId"`
	StepOrder     int    `json:"stepOrder"`
	StepMode      string `json:"stepMode"`
	RoleName      string `json:"roleName"`
	ReviewerID    int64  `json:"reviewerId"`
	ReviewerName  string `json:"reviewerName"`
	Status        string `json:"status"`
	Decision      string `json:"decision"`
	DecisionNotes string `json:"decisionNotes"`
	DecidedAt     string `json:"decidedAt"`
	DueDate       string `json:"dueDate"`
	CreatedAt     string `json:"createdAt"`
}

type DocumentFile struct {
	ID             int64  `json:"id"`
	SubmittalID    int64  `json:"submittalId"`
	RevisionID     int64  `json:"revisionId"`
	RevisionCode   string `json:"revisionCode,omitempty"`
	FileCategory   string `json:"fileCategory"`
	OriginalName   string `json:"originalName"`
	MimeType       string `json:"mimeType"`
	SizeBytes      int64  `json:"sizeBytes"`
	PageCount      int    `json:"pageCount"`
	SHA256         string `json:"sha256"`
	IsSuperseded   bool   `json:"isSuperseded"`
	UploadedBy     int64  `json:"uploadedBy"`
	UploadedByName string `json:"uploadedByName"`
	CreatedAt      string `json:"createdAt"`
}

type Comment struct {
	ID             int64  `json:"id"`
	SubmittalID    int64  `json:"submittalId"`
	RevisionID     int64  `json:"revisionId"`
	ReviewStepID   int64  `json:"reviewStepId"`
	DocumentFileID int64  `json:"documentFileId"`
	DocumentName   string `json:"documentName,omitempty"`
	PageNumber     int    `json:"pageNumber"`
	Category       string `json:"category"`
	Content        string `json:"content"`
	AuthorID       int64  `json:"authorId"`
	AuthorName     string `json:"authorName"`
	Resolved       bool   `json:"resolved"`
	ResolutionNote string `json:"resolutionNote"`
	CreatedAt      string `json:"createdAt"`
}

type Condition struct {
	ID             int64  `json:"id"`
	SubmittalID    int64  `json:"submittalId"`
	RevisionID     int64  `json:"revisionId"`
	ReviewStepID   int64  `json:"reviewStepId"`
	Title          string `json:"title"`
	Description    string `json:"description"`
	OwnerID        int64  `json:"ownerId"`
	OwnerName      string `json:"ownerName"`
	DueDate        string `json:"dueDate"`
	Status         string `json:"status"`
	EvidenceFileID int64  `json:"evidenceFileId"`
	FieldRecordRef string `json:"fieldRecordRef"`
	ClosureNotes   string `json:"closureNotes"`
	ClosedBy       int64  `json:"closedBy"`
	ClosedByName   string `json:"closedByName"`
	ClosedAt       string `json:"closedAt"`
	CreatedAt      string `json:"createdAt"`
}

type Recipient struct {
	UserID int64  `json:"userId"`
	Name   string `json:"name"`
	Org    string `json:"org"`
	Role   string `json:"role"`
}

type DistributionSet struct {
	ID                int64       `json:"id"`
	SubmittalID       int64       `json:"submittalId"`
	RevisionID        int64       `json:"revisionId"`
	RevisionCode      string      `json:"revisionCode"`
	WatermarkText     string      `json:"watermarkText"`
	PackageSHA256     string      `json:"packageSha256"`
	RecipientScope    string      `json:"recipientScope"`
	Recipients        []Recipient `json:"recipients"`
	DistributedBy     int64       `json:"distributedBy"`
	DistributedByName string      `json:"distributedByName"`
	DistributedAt     string      `json:"distributedAt"`
	ExpiresAt         string      `json:"expiresAt"`
	IsActive          bool        `json:"isActive"`
}

type Acknowledgement struct {
	ID                int64  `json:"id"`
	DistributionSetID int64  `json:"distributionSetId"`
	SubmittalID       int64  `json:"submittalId"`
	RevisionID        int64  `json:"revisionId"`
	RecipientID       int64  `json:"recipientId"`
	RecipientName     string `json:"recipientName"`
	RecipientOrg      string `json:"recipientOrg"`
	ProjectCode       string `json:"projectCode"`
	AcknowledgedAt    string `json:"acknowledgedAt"`
	DeviceInfo        string `json:"deviceInfo"`
	Notes             string `json:"notes"`
}

type ReviewEvent struct {
	ID          int64  `json:"id"`
	SubmittalID int64  `json:"submittalId"`
	RevisionID  int64  `json:"revisionId"`
	EventType   string `json:"eventType"`
	ActorID     int64  `json:"actorId"`
	ActorName   string `json:"actorName"`
	Summary     string `json:"summary"`
	PayloadJSON string `json:"payloadJson"`
	CreatedAt   string `json:"createdAt"`
}

type ShareLink struct {
	Token          string `json:"token"`
	SubmittalID    int64  `json:"submittalId"`
	RevisionID     int64  `json:"revisionId"`
	ProjectCode    string `json:"projectCode"`
	RecipientLabel string `json:"recipientLabel"`
	ExpiresAt      string `json:"expiresAt"`
	Revoked        bool   `json:"revoked"`
	CreatedBy      int64  `json:"createdBy"`
	CreatedAt      string `json:"createdAt"`
}

type SubmittalDetail struct {
	Submittal        Submittal           `json:"submittal"`
	Revisions        []SubmittalRevision `json:"revisions"`
	Routes           []ReviewRoute       `json:"routes"`
	Files            []DocumentFile      `json:"files"`
	Comments         []Comment           `json:"comments"`
	Conditions       []Condition         `json:"conditions"`
	DistributionSets []DistributionSet   `json:"distributionSets"`
	Acknowledgements []Acknowledgement   `json:"acknowledgements"`
	Events           []ReviewEvent       `json:"events"`
	ShareLinks       []ShareLink         `json:"shareLinks"`
}

type ListFilter struct {
	Project    string
	Type       string
	Discipline string
	Status     string
	Revision   string
	DateFrom   string
	DateTo     string
	Page       int
	PageSize   int
}

type ListResult struct {
	Items    []Submittal `json:"items"`
	Total    int         `json:"total"`
	Page     int         `json:"page"`
	PageSize int         `json:"pageSize"`
	Projects []string    `json:"projects"`
}

type MetricsSummary struct {
	TotalSubmittals            int            `json:"totalSubmittals"`
	FirstPassRate              float64        `json:"firstPassRate"`
	AverageRounds              float64        `json:"averageRounds"`
	OverdueCount               int            `json:"overdueCount"`
	AvgConditionClosureHours   float64        `json:"avgConditionClosureHours"`
	AvgWorkdayClockDays        float64        `json:"avgWorkdayClockDays"`
	OpenConditionsCount        int            `json:"openConditionsCount"`
	PendingAcknowledgements    int            `json:"pendingAcknowledgements"`
	SupersededRevisionsCount   int            `json:"supersededRevisionsCount"`
	StatusCounts               map[string]int `json:"statusCounts"`
	DisciplineCounts           map[string]int `json:"disciplineCounts"`
	ProjectCounts              map[string]int `json:"projectCounts"`
}

type DashboardData struct {
	Metrics           MetricsSummary `json:"metrics"`
	UrgentSubmittals  []Submittal    `json:"urgentSubmittals"`
	OpenConditions    []Condition    `json:"openConditions"`
	RecentEvents      []ReviewEvent  `json:"recentEvents"`
	Projects          []string       `json:"projects"`
}

// Request payloads

type CreateSubmittalInput struct {
	SubmittalNo        string `json:"submittalNo"`
	SourceKey          string `json:"sourceKey"`
	Title              string `json:"title"`
	ProjectCode        string `json:"projectCode"`
	ProjectName        string `json:"projectName"`
	ProjectTimezone    string `json:"projectTimezone"`
	SubmittalType      string `json:"submittalType"`
	Discipline         string `json:"discipline"`
	SpecSection        string `json:"specSection"`
	Specification      string `json:"specification"`
	Supplier           string `json:"supplier"`
	DrawingRef         string `json:"drawingRef"`
	DrawingStatus      string `json:"drawingStatus"`
	ApplicableZones    string `json:"applicableZones"`
	PlannedUseDate     string `json:"plannedUseDate"`
	DeviationNotes     string `json:"deviationNotes"`
	DueDate            string `json:"dueDate"`
	ExternalRefSystem  string `json:"externalRefSystem"`
	ExternalRefNo      string `json:"externalRefNo"`
	ExternalRefVersion string `json:"externalRefVersion"`
}

type CreateRevisionInput struct {
	Summary         string `json:"summary"`
	DeviationNotes  string `json:"deviationNotes"`
	DrawingRef      string `json:"drawingRef"`
	DrawingStatus   string `json:"drawingStatus"`
	ApplicableZones string `json:"applicableZones"`
	Version         int    `json:"version"`
}

type PrecheckInput struct {
	Passed             bool     `json:"passed"`
	Notes              string   `json:"notes"`
	MissingItems       []string `json:"missingItems"`
	RequireTestReport  bool     `json:"requireTestReport"`
	Version            int      `json:"version"`
}

type ReviewStepSpec struct {
	StepOrder    int    `json:"stepOrder"`
	StepMode     string `json:"stepMode"`
	RoleName     string `json:"roleName"`
	ReviewerID   int64  `json:"reviewerId"`
	ReviewerName string `json:"reviewerName"`
	DueDate      string `json:"dueDate"`
}

type ConfigureReviewRouteInput struct {
	Name              string           `json:"name"`
	Mode              string           `json:"mode"`
	ParallelThreshold int              `json:"parallelThreshold"`
	Steps             []ReviewStepSpec `json:"steps"`
	Version           int              `json:"version"`
}

type SubmitInput struct {
	Route   *ConfigureReviewRouteInput `json:"route,omitempty"`
	DueDate string                     `json:"dueDate"`
	Notes   string                     `json:"notes"`
	Version int                        `json:"version"`
}

type AddCommentInput struct {
	DocumentFileID int64  `json:"documentFileId"`
	PageNumber     int    `json:"pageNumber"`
	Category       string `json:"category"`
	Content        string `json:"content"`
}

type ConditionSpec struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	OwnerID     int64  `json:"ownerId"`
	OwnerName   string `json:"ownerName"`
	DueDate     string `json:"dueDate"`
}

type ReviewDecisionInput struct {
	Decision   string          `json:"decision"` // approved | approved_with_conditions | revise_required
	Notes      string          `json:"notes"`
	Conditions []ConditionSpec `json:"conditions"`
	Version    int             `json:"version"`
}

type CloseConditionInput struct {
	EvidenceFileID int64  `json:"evidenceFileId"`
	FieldRecordRef string `json:"fieldRecordRef"`
	ClosureNotes   string `json:"closureNotes"`
}

type DistributeInput struct {
	WatermarkText string      `json:"watermarkText"`
	Recipients    []Recipient `json:"recipients"`
	ExpiresAt     string      `json:"expiresAt"`
	Version       int         `json:"version"`
}

type AcknowledgeInput struct {
	DistributionSetID int64  `json:"distributionSetId"`
	RecipientName     string `json:"recipientName"`
	RecipientOrg      string `json:"recipientOrg"`
	DeviceInfo        string `json:"deviceInfo"`
	Notes             string `json:"notes"`
}

type ClockControlInput struct {
	Action  string `json:"action"` // pause | resume
	Reason  string `json:"reason"`
	Version int    `json:"version"`
}

type CreateShareLinkInput struct {
	RevisionID     int64  `json:"revisionId"`
	RecipientLabel string `json:"recipientLabel"`
	ExpiresHours   int    `json:"expiresHours"`
}

type CSVPreviewRow struct {
	RowNumber int                  `json:"rowNumber"`
	SourceKey string               `json:"sourceKey"`
	Duplicate bool                 `json:"duplicate"`
	Errors    []string             `json:"errors"`
	Data      CreateSubmittalInput `json:"data"`
}

type CSVPreviewResult struct {
	TotalRows     int             `json:"totalRows"`
	ValidRows     int             `json:"validRows"`
	DuplicateRows int             `json:"duplicateRows"`
	ErrorRows     int             `json:"errorRows"`
	Rows          []CSVPreviewRow `json:"rows"`
}
