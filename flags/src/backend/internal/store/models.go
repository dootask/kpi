package store

import "dootask-flags/internal/eval"

type Environment struct {
	Key           string `json:"key"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	RequireReview bool   `json:"requireReview"`
	SortOrder     int    `json:"sortOrder"`
	CreatedAt     string `json:"createdAt"`
}

type FlagEnvState struct {
	FlagKey          string              `json:"flagKey"`
	EnvKey           string              `json:"envKey"`
	Status           string              `json:"status"` // draft|pending_review|scheduled|active|paused|killed|superseded|archived
	Enabled          bool                `json:"enabled"`
	KillSwitch       bool                `json:"killSwitch"`
	DefaultVariant   string              `json:"defaultVariant"`
	OffVariant       string              `json:"offVariant"`
	Prerequisites    []eval.Prerequisite `json:"prerequisites"`
	ExcludedSubjects []string            `json:"excludedSubjects"`
	Rules            []eval.Rule         `json:"rules"`
	CurrentRevision  int                 `json:"currentRevision"`
	UpdatedBy        int                 `json:"updatedBy"`
	UpdatedAt        string              `json:"updatedAt"`
}

type FlagRecord struct {
	ID             string         `json:"id"`
	Key            string         `json:"key"`
	Name           string         `json:"name"`
	Description    string         `json:"description"`
	Type           string         `json:"type"` // boolean|multivariate
	Variants       []eval.Variant `json:"variants"`
	DefaultVariant string         `json:"defaultVariant"`
	OffVariant     string         `json:"offVariant"`
	OwnerUserID    int            `json:"ownerUserid"`
	OwnerName      string         `json:"ownerName"`
	Purpose        string         `json:"purpose"`
	CleanupDate    string         `json:"cleanupDate"`
	Tags           []string       `json:"tags"`
	Archived       bool           `json:"archived"`
	CreatedBy      int            `json:"createdBy"`
	CreatedAt      string         `json:"createdAt"`
	UpdatedAt      string         `json:"updatedAt"`
	EnvState       *FlagEnvState  `json:"envState,omitempty"`
	PendingRevID   string         `json:"pendingRevId,omitempty"`
	ActiveSteps    int            `json:"activeSteps"`
	TotalHits7d    int64          `json:"totalHits7d"`
	LastHitAt      string         `json:"lastHitAt,omitempty"`
}

type SegmentRecord struct {
	Key              string           `json:"key"`
	EnvKey           string           `json:"envKey"`
	Name             string           `json:"name"`
	Description      string           `json:"description"`
	MatchMode        string           `json:"matchMode"`
	Conditions       []eval.Condition `json:"conditions"`
	IncludedSubjects []string         `json:"includedSubjects"`
	ExcludedSubjects []string         `json:"excludedSubjects"`
	Version          int              `json:"version"`
	UpdatedBy        int              `json:"updatedBy"`
	UpdatedAt        string           `json:"updatedAt"`
}

type ImpactSample struct {
	SubjectKey    string `json:"subjectKey"`
	BeforeVariant string `json:"beforeVariant"`
	AfterVariant  string `json:"afterVariant"`
	Changed       bool   `json:"changed"`
}

type RevisionRecord struct {
	ID             string         `json:"id"`
	EnvKey         string         `json:"envKey"`
	FlagKey        string         `json:"flagKey"`
	Revision       int            `json:"revision"`
	Status         string         `json:"status"` // pending_review|active|superseded|rejected|killed|rolled_back
	ChangeType     string         `json:"changeType"`
	Summary        string         `json:"summary"`
	Snapshot       FlagEnvState   `json:"snapshot"`
	Diff           []DiffEntry    `json:"diff"`
	ImpactPreview  []ImpactSample `json:"impactPreview"`
	CreatedBy      int            `json:"createdBy"`
	CreatedByName  string         `json:"createdByName"`
	ReviewedBy     int            `json:"reviewedBy"`
	ReviewedByName string         `json:"reviewedByName"`
	ReviewComment  string         `json:"reviewComment"`
	CreatedAt      string         `json:"createdAt"`
	ReviewedAt     string         `json:"reviewedAt,omitempty"`
	PublishedAt    string         `json:"publishedAt,omitempty"`
}

type DiffEntry struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

type RolloutStep struct {
	ID               string  `json:"id"`
	EnvKey           string  `json:"envKey"`
	FlagKey          string  `json:"flagKey"`
	TargetRevision   int     `json:"targetRevision"`
	RuleID           string  `json:"ruleId"`
	TargetPercentage float64 `json:"targetPercentage"`
	ScheduledAt      string  `json:"scheduledAt"`
	WindowEndAt      string  `json:"windowEndAt"`
	Status           string  `json:"status"` // pending|executed|cancelled|skipped
	CancelReason     string  `json:"cancelReason,omitempty"`
	CreatedBy        int     `json:"createdBy"`
	ExecutedAt       string  `json:"executedAt,omitempty"`
	CreatedAt        string  `json:"createdAt"`
}

type ClientToken struct {
	ID           string   `json:"id"`
	EnvKey       string   `json:"envKey"`
	Name         string   `json:"name"`
	TokenPrefix  string   `json:"tokenPrefix"`
	Scope        string   `json:"scope"` // server_snapshot|client_eval
	AllowedFlags []string `json:"allowedFlags"`
	LastUsedAt   string   `json:"lastUsedAt,omitempty"`
	LastETag     string   `json:"lastEtag,omitempty"`
	RevokedAt    string   `json:"revokedAt,omitempty"`
	CreatedBy    int      `json:"createdBy"`
	CreatedAt    string   `json:"createdAt"`
	PlainToken   string   `json:"plainToken,omitempty"` // Only returned once at creation
}

type ClientFreshness struct {
	TokenID        string `json:"tokenId"`
	EnvKey         string `json:"envKey"`
	Name           string `json:"name"`
	Scope          string `json:"scope"`
	LastPulledAt   string `json:"lastPulledAt,omitempty"`
	LastETag       string `json:"lastEtag,omitempty"`
	TotalPulls24h  int    `json:"totalPulls24h"`
	NotModified24h int    `json:"notModified24h"`
	AgeSeconds     int64  `json:"ageSeconds"`
	Health         string `json:"health"` // healthy|stale|offline|never
}

type FlagHitStat struct {
	FlagKey    string           `json:"flagKey"`
	FlagName   string           `json:"flagName"`
	TotalHits  int64            `json:"totalHits"`
	LastHitAt  string           `json:"lastHitAt,omitempty"`
	Variants   map[string]int64 `json:"variants"`
	StaleAlert bool             `json:"staleAlert"`
}

type AuditEvent struct {
	ID          string `json:"id"`
	EnvKey      string `json:"envKey"`
	EntityType  string `json:"entityType"`
	EntityKey   string `json:"entityKey"`
	Action      string `json:"action"`
	ActorUserID int    `json:"actorUserid"`
	ActorName   string `json:"actorName"`
	BeforeJSON  string `json:"beforeJson,omitempty"`
	AfterJSON   string `json:"afterJson,omitempty"`
	Reason      string `json:"reason,omitempty"`
	RequestID   string `json:"requestId,omitempty"`
	CreatedAt   string `json:"createdAt"`
}

type FlagTemplate struct {
	ID             string         `json:"id"`
	Name           string         `json:"name"`
	Description    string         `json:"description"`
	Type           string         `json:"type"`
	Variants       []eval.Variant `json:"variants"`
	DefaultVariant string         `json:"defaultVariant"`
	OffVariant     string         `json:"offVariant"`
	Rules          []eval.Rule    `json:"rules"`
	Tags           []string       `json:"tags"`
	CreatedBy      int            `json:"createdBy"`
	CreatedAt      string         `json:"createdAt"`
}

type DashboardSummary struct {
	EnvKey            string `json:"envKey"`
	TotalFlags        int    `json:"totalFlags"`
	ActiveFlags       int    `json:"activeFlags"`
	KilledFlags       int    `json:"killedFlags"`
	PendingReviews    int    `json:"pendingReviews"`
	ScheduledRollouts int    `json:"scheduledRollouts"`
	CleanupDueCount   int    `json:"cleanupDueCount"`
	StaleFlagsCount   int    `json:"staleFlagsCount"`
	SegmentsCount     int    `json:"segmentsCount"`
	HealthyClients    int    `json:"healthyClients"`
	TotalClients      int    `json:"totalClients"`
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
	Open     *UnifiedSearchOpen `json:"open"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}
