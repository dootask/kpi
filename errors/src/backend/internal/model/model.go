package model

// User represents the authenticated workspace user resolved via Bearer token.
type User struct {
	ID             int64  `json:"id"`
	Nickname       string `json:"nickname"`
	Email          string `json:"email"`
	Avatar         string `json:"avatar"`
	Profession     string `json:"profession"`
	DepartmentIDs  []int  `json:"departmentIds"`
	DepartmentName string `json:"departmentName"`
	IsSystemAdmin  bool   `json:"isSystemAdmin"`
	IsAdmin        bool   `json:"isAdmin"`
	Token          string `json:"-"`
}

type Project struct {
	ID                  string   `json:"id"`
	Slug                string   `json:"slug"`
	Name                string   `json:"name"`
	Description         string   `json:"description"`
	Platform            string   `json:"platform"`
	Environments        []string `json:"environments"`
	IngestKeyPrefix     string   `json:"ingestKeyPrefix"`
	AllowedOrigins      []string `json:"allowedOrigins"`
	DailyQuota          int      `json:"dailyQuota"`
	MaxEventBytes       int      `json:"maxEventBytes"`
	SampleRatePerHour   int      `json:"sampleRatePerHour"`
	SampleRetentionDays int      `json:"sampleRetentionDays"`
	HourlyRetentionDays int      `json:"hourlyRetentionDays"`
	AlertSpikeThreshold int      `json:"alertSpikeThreshold"`
	NotifyDialogID      int      `json:"notifyDialogId"`
	NotifyDialogName    string   `json:"notifyDialogName"`
	DepartmentID        int      `json:"departmentId"`
	OwnerID             int64    `json:"ownerId"`
	OwnerName           string   `json:"ownerName"`
	CreatedBy           int64    `json:"createdBy"`
	CreatedAt           string   `json:"createdAt"`
	UpdatedAt           string   `json:"updatedAt"`
	Role                string   `json:"role,omitempty"`
	OpenIssueCount      int      `json:"openIssueCount,omitempty"`
	RegressedCount      int      `json:"regressedCount,omitempty"`
	Events24h           int64    `json:"events24h,omitempty"`
	LatestRelease       string   `json:"latestRelease,omitempty"`
}

type ProjectMember struct {
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	UserID    int64  `json:"userId"`
	UserName  string `json:"userName"`
	Role      string `json:"role"` // maintainer | developer | auditor
	CreatedAt string `json:"createdAt"`
}

type Release struct {
	ID              string `json:"id"`
	ProjectID       string `json:"projectId"`
	Version         string `json:"version"`
	DeploySeq       int    `json:"deploySeq"`
	Environment     string `json:"environment"`
	ArtifactID      string `json:"artifactId"`
	CommitSHA       string `json:"commitSha"`
	Notes           string `json:"notes"`
	OwnerID         int64  `json:"ownerId"`
	OwnerName       string `json:"ownerName"`
	DeployedAt      string `json:"deployedAt"`
	CreatedAt       string `json:"createdAt"`
	EventCount      int64  `json:"eventCount"`
	NewIssueCount   int    `json:"newIssueCount"`
	RegressedCount  int    `json:"regressedCount"`
	FixedIssueCount int    `json:"fixedIssueCount"`
	SourceMapCount  int    `json:"sourceMapCount"`
}

type ArtifactMap struct {
	ID             string `json:"id"`
	ProjectID      string `json:"projectId"`
	ReleaseVersion string `json:"releaseVersion"`
	ArtifactName   string `json:"artifactName"`
	MinifiedFile   string `json:"minifiedFile"`
	SizeBytes      int    `json:"sizeBytes"`
	UploadedBy     int64  `json:"uploadedBy"`
	UploadedByName string `json:"uploadedByName"`
	CreatedAt      string `json:"createdAt"`
}

type StackFrame struct {
	Filename         string `json:"filename"`
	Function         string `json:"function"`
	Line             int    `json:"line"`
	Column           int    `json:"column"`
	InApp            bool   `json:"inApp"`
	ContextLine      string `json:"contextLine,omitempty"`
	OriginalFilename string `json:"originalFilename,omitempty"`
	OriginalFunction string `json:"originalFunction,omitempty"`
	OriginalLine     int    `json:"originalLine,omitempty"`
	OriginalColumn   int    `json:"originalColumn,omitempty"`
	OriginalContext  string `json:"originalContext,omitempty"`
	SourceMapApplied bool   `json:"sourceMapApplied,omitempty"`
}

type Issue struct {
	ID                   string   `json:"id"`
	ProjectID            string   `json:"projectId"`
	ProjectName          string   `json:"projectName,omitempty"`
	ShortCode            string   `json:"shortCode"`
	Fingerprint          string   `json:"fingerprint"`
	ErrorType            string   `json:"errorType"`
	ErrorCode            string   `json:"errorCode"`
	Title                string   `json:"title"`
	Culprit              string   `json:"culprit"`
	Status               string   `json:"status"` // open | in_progress | resolved | regressed | snoozed
	PreviousStatus       string   `json:"previousStatus"`
	SnoozedUntil         string   `json:"snoozedUntil"`
	Priority             string   `json:"priority"` // p0 | p1 | p2 | p3
	Environment          string   `json:"environment"`
	AssigneeID           int64    `json:"assigneeId"`
	AssigneeName         string   `json:"assigneeName"`
	FixedReleaseID       string   `json:"fixedReleaseId"`
	FixedDeploySeq       int      `json:"fixedDeploySeq"`
	FixedVersion         string   `json:"fixedVersion"`
	EventCount           int64    `json:"eventCount"`
	SampleCount          int64    `json:"sampleCount"`
	AffectedUsers        int64    `json:"affectedUsers"`
	FirstSeenAt          string   `json:"firstSeenAt"`
	LastSeenAt           string   `json:"lastSeenAt"`
	FirstRelease         string   `json:"firstRelease"`
	LastRelease          string   `json:"lastRelease"`
	HasUnversionedEvents bool     `json:"hasUnversionedEvents"`
	MergedFingerprints   []string `json:"mergedFingerprints,omitempty"`
	Version              int      `json:"version"`
	Events24h            int64    `json:"events24h,omitempty"`
}

type SafeContext struct {
	URLPath    string `json:"urlPath,omitempty"`
	HTTPMethod string `json:"httpMethod,omitempty"`
	StatusCode int    `json:"statusCode,omitempty"`
	Runtime    string `json:"runtime,omitempty"`
	OS         string `json:"os,omitempty"`
	Browser    string `json:"browser,omitempty"`
	Device     string `json:"device,omitempty"`
	Locale     string `json:"locale,omitempty"`
}

type EventSample struct {
	ID               string            `json:"id"`
	ProjectID        string            `json:"projectId"`
	IssueID          string            `json:"issueId"`
	EventID          string            `json:"eventId"`
	Environment      string            `json:"environment"`
	ReleaseVersion   string            `json:"releaseVersion"`
	DeploySeq        int               `json:"deploySeq"`
	ArtifactID       string            `json:"artifactId"`
	ErrorType        string            `json:"errorType"`
	ErrorCode        string            `json:"errorCode"`
	Message          string            `json:"message"`
	Frames           []StackFrame      `json:"frames"`
	UserHash         string            `json:"userHash"`
	SafeTags         map[string]string `json:"safeTags"`
	SafeContext      SafeContext       `json:"safeContext"`
	RawRedactedJSON  string            `json:"rawRedactedJson"`
	SourceMapApplied bool              `json:"sourceMapApplied"`
	OccurredAt       string            `json:"occurredAt"`
	IngestedAt       string            `json:"ingestedAt"`
}

type HourlyBucket struct {
	BucketHour     string `json:"bucketHour"`
	EventCount     int64  `json:"eventCount"`
	ReleaseVersion string `json:"releaseVersion,omitempty"`
	DeploySeq      int    `json:"deploySeq,omitempty"`
	Environment    string `json:"environment,omitempty"`
}

type ReleaseBreakdown struct {
	ReleaseVersion string `json:"releaseVersion"`
	DeploySeq      int    `json:"deploySeq"`
	EventCount     int64  `json:"eventCount"`
}

type IssueAction struct {
	ID         string `json:"id"`
	ProjectID  string `json:"projectId"`
	IssueID    string `json:"issueId"`
	Action     string `json:"action"`
	PrevStatus string `json:"prevStatus"`
	NextStatus string `json:"nextStatus"`
	Detail     string `json:"detail"`
	ActorID    int64  `json:"actorId"`
	ActorName  string `json:"actorName"`
	CreatedAt  string `json:"createdAt"`
}

type IgnoreRule struct {
	ID         string `json:"id"`
	ProjectID  string `json:"projectId"`
	Name       string `json:"name"`
	MatchField string `json:"matchField"` // error_type | message | culprit | error_code
	Pattern    string `json:"pattern"`
	Enabled    bool   `json:"enabled"`
	HitCount   int64  `json:"hitCount"`
	CreatedBy  int64  `json:"createdBy"`
	CreatedAt  string `json:"createdAt"`
}

type IngestDailyStats struct {
	ProjectID     string `json:"projectId"`
	DayUTC        string `json:"dayUtc"`
	AcceptedCount int64  `json:"acceptedCount"`
	SampledCount  int64  `json:"sampledCount"`
	DedupedCount  int64  `json:"dedupedCount"`
	RejectedCount int64  `json:"rejectedCount"`
	IgnoredCount  int64  `json:"ignoredCount"`
}

type RetentionRun struct {
	ID             string `json:"id"`
	ProjectID      string `json:"projectId"`
	DeletedSamples int64  `json:"deletedSamples"`
	DeletedHourly  int64  `json:"deletedHourly"`
	DeletedDedup   int64  `json:"deletedDedup"`
	SamplesCutoff  string `json:"samplesCutoff"`
	HourlyCutoff   string `json:"hourlyCutoff"`
	ActorID        int64  `json:"actorId"`
	ActorName      string `json:"actorName"`
	CreatedAt      string `json:"createdAt"`
}

type ReleaseCompareResult struct {
	ProjectID         string   `json:"projectId"`
	FromRelease       *Release `json:"fromRelease"`
	ToRelease         *Release `json:"toRelease"`
	NewIssues         []Issue  `json:"newIssues"`
	RegressedIssues   []Issue  `json:"regressedIssues"`
	ResolvedIssues    []Issue  `json:"resolvedIssues"`
	FromTotalEvents   int64    `json:"fromTotalEvents"`
	ToTotalEvents     int64    `json:"toTotalEvents"`
	EventDelta        int64    `json:"eventDelta"`
	EventDeltaPercent *float64 `json:"eventDeltaPercent"`
}

type DashboardSummary struct {
	TotalProjects   int               `json:"totalProjects"`
	OpenIssues      int               `json:"openIssues"`
	InProgressCount int               `json:"inProgressCount"`
	RegressedIssues int               `json:"regressedIssues"`
	SnoozedIssues   int               `json:"snoozedIssues"`
	ResolvedIssues  int               `json:"resolvedIssues"`
	Events24h       int64             `json:"events24h"`
	SamplesStored   int64             `json:"samplesStored"`
	TotalEventsAll  int64             `json:"totalEventsAll"`
	TodayAccepted   int64             `json:"todayAccepted"`
	TodaySampled    int64             `json:"todaySampled"`
	TodayDeduped    int64             `json:"todayDeduped"`
	TodayRejected   int64             `json:"todayRejected"`
	Projects        []Project         `json:"projects"`
	RecentTrend     []HourlyBucket    `json:"recentTrend"`
	TopIssues       []Issue           `json:"topIssues"`
}

// IncomingEventPayload represents the documented lightweight JSON ingest contract.
// Sensitive fields like headers/cookies/body/query are accepted only to be explicitly
// discarded before storage so clients cannot accidentally persist secrets.
type IncomingEventPayload struct {
	EventID     string                 `json:"event_id"`
	Environment string                 `json:"environment"`
	Release     string                 `json:"release"`
	ArtifactID  string                 `json:"artifact_id"`
	ErrorType   string                 `json:"error_type"`
	ErrorCode   string                 `json:"error_code"`
	Message     string                 `json:"message"`
	OccurredAt  string                 `json:"occurred_at"`
	UserID      string                 `json:"user_id"`
	Frames      []IncomingFrame        `json:"frames"`
	Tags        map[string]any         `json:"tags"`
	Context     map[string]any         `json:"context"`
	// Explicitly ignored / discarded sensitive sections if a caller sends them:
	Request map[string]any `json:"request,omitempty"`
	Headers map[string]any `json:"headers,omitempty"`
	Cookies any            `json:"cookies,omitempty"`
	Body    any            `json:"body,omitempty"`
	Query   any            `json:"query,omitempty"`
}

type IncomingFrame struct {
	Filename    string `json:"filename"`
	Function    string `json:"function"`
	Line        int    `json:"line"`
	Column      int    `json:"column"`
	InApp       *bool  `json:"in_app,omitempty"`
	ContextLine string `json:"context_line,omitempty"`
}

type IngestResult struct {
	Status    string `json:"status"` // accepted | deduped | ignored
	EventID   string `json:"eventId"`
	IssueID   string `json:"issueId,omitempty"`
	ShortCode string `json:"shortCode,omitempty"`
	Sampled   bool   `json:"sampled"`
	Regressed bool   `json:"regressed"`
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
