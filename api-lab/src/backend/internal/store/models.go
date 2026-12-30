package store

import (
	"errors"
	"time"

	"dootask-api-lab/internal/importer"
	"dootask-api-lab/internal/redact"
)

var (
	ErrNotFound      = errors.New("resource not found")
	ErrAlreadyExists = errors.New("resource already exists")
	ErrInvalidState  = errors.New("invalid state transition")
	ErrValidation    = errors.New("validation error")
	ErrConflict      = errors.New("conflict")
)

func NowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

type Collection struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Description   string   `json:"description"`
	Status        string   `json:"status"` // draft | shared | archived
	OwnerID       int      `json:"ownerId"`
	OwnerName     string   `json:"ownerName"`
	SharedUserIDs []int    `json:"sharedUserIds"`
	SharedDeptIDs []string `json:"sharedDeptIds"`
	SortOrder     int      `json:"sortOrder"`
	Version       int      `json:"version"`
	FolderCount   int      `json:"folderCount"`
	RequestCount  int      `json:"requestCount"`
	CreatedAt     string   `json:"createdAt"`
	UpdatedAt     string   `json:"updatedAt"`
}

type Folder struct {
	ID           string `json:"id"`
	CollectionID string `json:"collectionId"`
	ParentID     string `json:"parentId"`
	Name         string `json:"name"`
	SortOrder    int    `json:"sortOrder"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}

type APIRequest struct {
	ID            string            `json:"id"`
	CollectionID  string            `json:"collectionId"`
	FolderID      string            `json:"folderId"`
	Name          string            `json:"name"`
	Description   string            `json:"description"`
	Method        string            `json:"method"`
	Path          string            `json:"path"`
	Query         []redact.KeyValue `json:"query"`
	Headers       []redact.KeyValue `json:"headers"`
	BodyType      string            `json:"bodyType"` // none | json | form | text
	BodyContent   string            `json:"bodyContent"`
	AuthType      string            `json:"authType"` // none | bearer | api_key | basic
	AuthConfig    map[string]string `json:"authConfig"`
	TimeoutMS     int               `json:"timeoutMs"`
	IsFavorite    bool              `json:"isFavorite"`
	SortOrder     int               `json:"sortOrder"`
	Version       int               `json:"version"`
	ExampleCount  int               `json:"exampleCount"`
	MockCount     int               `json:"mockCount"`
	UpdatedBy     int               `json:"updatedBy"`
	UpdatedByName string            `json:"updatedByName"`
	CreatedAt     string            `json:"createdAt"`
	UpdatedAt     string            `json:"updatedAt"`
}

type RequestRevision struct {
	ID        string     `json:"id"`
	RequestID string     `json:"requestId"`
	Version   int        `json:"version"`
	Snapshot  APIRequest `json:"snapshot"`
	Summary   string     `json:"summary"`
	ActorID   int        `json:"actorId"`
	ActorName string     `json:"actorName"`
	CreatedAt string     `json:"createdAt"`
}

type ResponseExample struct {
	ID             string            `json:"id"`
	RequestID      string            `json:"requestId"`
	Name           string            `json:"name"`
	StatusCode     int               `json:"statusCode"`
	ContentType    string            `json:"contentType"`
	Headers        []redact.KeyValue `json:"headers"`
	Body           string            `json:"body"`
	RedactedFields []string          `json:"redactedFields"`
	IsDefault      bool              `json:"isDefault"`
	CreatedBy      int               `json:"createdBy"`
	CreatedByName  string            `json:"createdByName"`
	CreatedAt      string            `json:"createdAt"`
	UpdatedAt      string            `json:"updatedAt"`
}

type EnvSchema struct {
	ID                   string             `json:"id"`
	EnvKey               string             `json:"envKey"` // dev | staging | prod | custom
	Name                 string             `json:"name"`
	BaseURL              string             `json:"baseUrl"`
	IsProduction         bool               `json:"isProduction"`
	ServerForwardEnabled bool               `json:"serverForwardEnabled"`
	ForwardTimeoutMS     int                `json:"forwardTimeoutMs"`
	Variables            []redact.EnvVarDef `json:"variables"`
	Description          string             `json:"description"`
	Version              int                `json:"version"`
	UpdatedBy            int                `json:"updatedBy"`
	UpdatedByName        string             `json:"updatedByName"`
	CreatedAt            string             `json:"createdAt"`
	UpdatedAt            string             `json:"updatedAt"`
}

type MockScenario struct {
	ID          string            `json:"id"`
	RouteID     string            `json:"routeId"`
	Name        string            `json:"name"`
	ScenarioKey string            `json:"scenarioKey"`
	StatusCode  int               `json:"statusCode"`
	ContentType string            `json:"contentType"`
	Headers     []redact.KeyValue `json:"headers"`
	Body        string            `json:"body"`
	DelayMS     int               `json:"delayMs"`
	IsDefault   bool              `json:"isDefault"`
	CreatedAt   string            `json:"createdAt"`
	UpdatedAt   string            `json:"updatedAt"`
}

type MockRoute struct {
	ID                string         `json:"id"`
	Namespace         string         `json:"namespace"`
	RequestID         string         `json:"requestId"`
	Name              string         `json:"name"`
	Method            string         `json:"method"`
	PathTemplate      string         `json:"pathTemplate"`
	MatchPriority     string         `json:"matchPriority"` // exact_static | parameterized
	Status            string         `json:"status"`        // draft | active | paused | expired
	DefaultScenarioID string         `json:"defaultScenarioId"`
	HasAccessKey      bool           `json:"hasAccessKey"`
	AccessKeyHash     string         `json:"-"` // NEVER serialized to JSON
	RateLimitPerMin   int            `json:"rateLimitPerMin"`
	MaxBodyBytes      int            `json:"maxBodyBytes"`
	QuotaDaily        int            `json:"quotaDaily"`
	ExpiresAt         string         `json:"expiresAt"`
	TodayHits         int            `json:"todayHits"`
	TotalHits         int            `json:"totalHits"`
	QuotaAlert        bool           `json:"quotaAlert"`
	OwnerID           int            `json:"ownerId"`
	OwnerName         string         `json:"ownerName"`
	Version           int            `json:"version"`
	Scenarios         []MockScenario `json:"scenarios"`
	CreatedAt         string         `json:"createdAt"`
	UpdatedAt         string         `json:"updatedAt"`
}

type HistoryEntry struct {
	ID              string `json:"id"`
	UserID          int    `json:"userId"`
	RequestID       string `json:"requestId"`
	EnvID           string `json:"envId"`
	EnvName         string `json:"envName"`
	Method          string `json:"method"`
	PathTemplate    string `json:"pathTemplate"`
	ExecutionMode   string `json:"executionMode"` // browser_direct | server_forward
	StatusCode      int    `json:"statusCode"`
	Outcome         string `json:"outcome"` // success | failed | cancelled | unknown
	DurationMS      int64  `json:"durationMs"`
	ResponseSize    int    `json:"responseSize"`
	RedactedSummary string `json:"redactedSummary"`
	CreatedAt       string `json:"createdAt"`
}

type AuditEvent struct {
	ID           string `json:"id"`
	ActorID      int    `json:"actorId"`
	ActorName    string `json:"actorName"`
	Action       string `json:"action"`
	ResourceType string `json:"resourceType"`
	ResourceID   string `json:"resourceId"`
	DiffSummary  string `json:"diffSummary"`
	Source       string `json:"source"`
	CreatedAt    string `json:"createdAt"`
}

type ImportRun struct {
	ID               string                     `json:"id"`
	CollectionID     string                     `json:"collectionId"`
	SourceFormat     string                     `json:"sourceFormat"`
	Filename         string                     `json:"filename"`
	CreatedCount     int                        `json:"createdCount"`
	UpdatedCount     int                        `json:"updatedCount"`
	SkippedScripts   []importer.SkippedScript   `json:"skippedScripts"`
	UnsupportedItems []importer.UnsupportedItem `json:"unsupportedItems"`
	ActorID          int                        `json:"actorId"`
	ActorName        string                     `json:"actorName"`
	CreatedAt        string                     `json:"createdAt"`
}

type DashboardKPI struct {
	CollectionCount   int     `json:"collectionCount"`
	RequestCount      int     `json:"requestCount"`
	ExampleCount      int     `json:"exampleCount"`
	ActiveMockCount   int     `json:"activeMockCount"`
	TotalMockCount    int     `json:"totalMockCount"`
	TotalMockHits     int     `json:"totalMockHits"`
	MockCoverageRatio float64 `json:"mockCoverageRatio"`
	UncoveredExamples int     `json:"uncoveredExamples"`
	ForwardEnabledEnv int     `json:"forwardEnabledEnv"`
}

type CollectionTree struct {
	Collection Collection   `json:"collection"`
	Folders    []Folder     `json:"folders"`
	Requests   []APIRequest `json:"requests"`
}

type ExportBundle struct {
	FormatVersion  string            `json:"formatVersion"`
	ExportedAt     string            `json:"exportedAt"`
	RedactedNotice string            `json:"redactedNotice"`
	Collection     Collection        `json:"collection"`
	Folders        []Folder          `json:"folders"`
	Requests       []ExportedRequest `json:"requests"`
}

type ExportedRequest struct {
	Request  APIRequest        `json:"request"`
	Examples []ResponseExample `json:"examples"`
}

type MockCoverageReport struct {
	TotalRequests       int          `json:"totalRequests"`
	CoveredByExample    int          `json:"coveredByExample"`
	CoveredByActiveMock int          `json:"coveredByActiveMock"`
	MockCoverageRatio   float64      `json:"mockCoverageRatio"`
	Routes              []MockRoute  `json:"routes"`
	UncoveredRequests   []APIRequest `json:"uncoveredRequests"`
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
