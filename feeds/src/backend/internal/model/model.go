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

type Channel struct {
	ID              string  `json:"id"`
	Code            string  `json:"code"`
	Name            string  `json:"name"`
	Description     string  `json:"description"`
	Visibility      string  `json:"visibility"` // team | department | personal
	OwnerUserID     int64   `json:"owner_user_id"`
	DepartmentID    int     `json:"department_id"`
	DepartmentName  string  `json:"department_name"`
	EditorIDs       []int64 `json:"editor_ids"`
	TargetGroupID   int64   `json:"target_group_id"`
	TargetGroupName string  `json:"target_group_name"`
	QuietStart      string  `json:"quiet_start"`
	QuietEnd        string  `json:"quiet_end"`
	Timezone        string  `json:"timezone"`
	MaxPushesPerDay int     `json:"max_pushes_per_day"`
	IsTemplate      bool    `json:"is_template"`
	Status          string  `json:"status"`
	Version         int     `json:"version"`
	SourceCount     int     `json:"source_count,omitempty"`
	UnreadCount     int     `json:"unread_count,omitempty"`
	PendingTriage   int     `json:"pending_triage,omitempty"`
	CreatedBy       int64   `json:"created_by"`
	CreatedAt       string  `json:"created_at"`
	UpdatedAt       string  `json:"updated_at"`
}

type Source struct {
	ID                  string   `json:"id"`
	ChannelID           string   `json:"channel_id"`
	ChannelName         string   `json:"channel_name,omitempty"`
	Scope               string   `json:"scope"` // public_team | private_personal
	OwnerUserID         int64    `json:"owner_user_id"`
	Title               string   `json:"title"`
	FeedURL             string   `json:"feed_url"`
	SiteURL             string   `json:"site_url"`
	FeedType            string   `json:"feed_type"` // rss | atom | json
	Language            string   `json:"language"`
	Tags                []string `json:"tags"`
	PollIntervalMin     int      `json:"poll_interval_min"`
	Status              string   `json:"status"` // pending | active | backoff | paused
	Enabled             bool     `json:"enabled"`
	ETag                string   `json:"etag"`
	LastModified        string   `json:"last_modified"`
	ConsecutiveFailures int      `json:"consecutive_failures"`
	BackoffUntil        string   `json:"backoff_until"`
	NextFetchAt         string   `json:"next_fetch_at"`
	LastFetchedAt       string   `json:"last_fetched_at"`
	LastSuccessAt       string   `json:"last_success_at"`
	LastError           string   `json:"last_error"`
	LastHTTPStatus      int      `json:"last_http_status"`
	RecoveryBaselineAt  string   `json:"recovery_baseline_at,omitempty"`
	TotalEntries        int      `json:"total_entries"`
	UnreadCount         int      `json:"unread_count,omitempty"`
	Version             int      `json:"version"`
	CreatedBy           int64    `json:"created_by"`
	CreatedAt           string   `json:"created_at"`
	UpdatedAt           string   `json:"updated_at"`
}

type RevisionDiff struct {
	PreviousTitle   string `json:"previous_title"`
	NewTitle        string `json:"new_title"`
	PreviousSummary string `json:"previous_summary"`
	NewSummary      string `json:"new_summary"`
	ChangedAt       string `json:"changed_at"`
}

type ClusterAttribution struct {
	EntryID     string `json:"entry_id"`
	SourceID    string `json:"source_id"`
	SourceTitle string `json:"source_title"`
	Title       string `json:"title"`
	URL         string `json:"url"`
	PublishedAt string `json:"published_at"`
}

type TriageInfo struct {
	Status            string `json:"status"` // pending | claimed | followed | ignored
	AssigneeID        int64  `json:"assignee_id"`
	AssigneeName      string `json:"assignee_name"`
	AssigneeAvatar    string `json:"assignee_avatar"`
	Priority          string `json:"priority"` // normal | high | urgent
	Note              string `json:"note"`
	LinkedTaskID      int64  `json:"linked_task_id"`
	LinkedTaskName    string `json:"linked_task_name"`
	ApprovedForPublic bool   `json:"approved_for_public"`
	ApprovedTitle     string `json:"approved_title"`
	ApprovedBy        int64  `json:"approved_by"`
	ApprovedByName    string `json:"approved_by_name"`
	ApprovedAt        string `json:"approved_at"`
	Version           int    `json:"version"`
	UpdatedBy         int64  `json:"updated_by"`
	UpdatedByName     string `json:"updated_by_name"`
	UpdatedAt         string `json:"updated_at"`
}

type Entry struct {
	ID                   string               `json:"id"`
	SourceID             string               `json:"source_id"`
	SourceTitle          string               `json:"source_title"`
	SourceScope          string               `json:"source_scope"`
	ChannelID            string               `json:"channel_id"`
	ChannelName          string               `json:"channel_name"`
	ClusterID            string               `json:"cluster_id"`
	ClusterSize          int                  `json:"cluster_size"`
	ClusterSources       []ClusterAttribution `json:"cluster_sources,omitempty"`
	GUID                 string               `json:"guid"`
	CanonicalURL         string               `json:"canonical_url"`
	Title                string               `json:"title"`
	Author               string               `json:"author"`
	SummaryText          string               `json:"summary_text"`
	SanitizedHTML        string               `json:"sanitized_html"`
	Language             string               `json:"language"`
	PublishedAt          string               `json:"published_at"`
	FetchedAt            string               `json:"fetched_at"`
	UpdatedAt            string               `json:"updated_at"`
	RevisionCount        int                  `json:"revision_count"`
	RevisionDiff         *RevisionDiff        `json:"revision_diff,omitempty"`
	IsHistoricalRecovery bool                 `json:"is_historical_recovery"`
	// Personal reading state (strictly per user)
	IsRead       bool   `json:"is_read"`
	IsStarred    bool   `json:"is_starred"`
	PersonalNote string `json:"personal_note"`
	ReadAt       string `json:"read_at,omitempty"`
	StarredAt    string `json:"starred_at,omitempty"`
	// Shared team triage state
	Triage TriageInfo `json:"triage"`
}

type FilterRule struct {
	ID             string   `json:"id"`
	ChannelID      string   `json:"channel_id"`
	ChannelName    string   `json:"channel_name,omitempty"`
	Name           string   `json:"name"`
	Enabled        bool     `json:"enabled"`
	Priority       string   `json:"priority"` // high | normal
	Action         string   `json:"action"`   // push_now | digest | highlight | ignore
	Keywords       []string `json:"keywords"`
	Phrases        []string `json:"phrases"`
	ExcludeWords   []string `json:"exclude_words"`
	Languages      []string `json:"languages"`
	SourceIDs      []string `json:"source_ids"`
	TargetGroupID  int64    `json:"target_group_id"`
	TargetGroup    string   `json:"target_group_name"`
	QuietStart     string   `json:"quiet_start"`
	QuietEnd       string   `json:"quiet_end"`
	MaxDailyPushes int      `json:"max_daily_pushes"`
	Version        int      `json:"version"`
	CreatedBy      int64    `json:"created_by"`
	CreatedAt      string   `json:"created_at"`
	UpdatedAt      string   `json:"updated_at"`
}

type RulePreviewMatch struct {
	EntryID        string   `json:"entry_id"`
	Title          string   `json:"title"`
	SourceTitle    string   `json:"source_title"`
	PublishedAt    string   `json:"published_at"`
	MatchedTerms   []string `json:"matched_terms"`
	PotentialNoise bool     `json:"potential_noise"`
}

type RulePreviewResult struct {
	TotalScanned        int                `json:"total_scanned"`
	MatchedCount        int                `json:"matched_count"`
	HitRatePercent      float64            `json:"hit_rate_percent"`
	FalsePositiveHint   string             `json:"false_positive_hint"`
	Matches             []RulePreviewMatch `json:"matches"`
}

type DigestRun struct {
	ID               string   `json:"id"`
	ChannelID        string   `json:"channel_id"`
	ChannelName      string   `json:"channel_name,omitempty"`
	Title            string   `json:"title"`
	Mode             string   `json:"mode"`   // instant | daily | weekly | manual
	Status           string   `json:"status"` // draft | sent | suppressed | failed
	SummaryMarkdown  string   `json:"summary_markdown"`
	EntryIDs         []string `json:"entry_ids"`
	ClusterIDs       []string `json:"cluster_ids"`
	TargetGroupID    int64    `json:"target_group_id"`
	TargetGroupName  string   `json:"target_group_name"`
	PushedCount      int      `json:"pushed_count"`
	SuppressedReason string   `json:"suppressed_reason"`
	CreatedBy        int64    `json:"created_by"`
	CreatedByName    string   `json:"created_by_name"`
	SentAt           string   `json:"sent_at"`
	CreatedAt        string   `json:"created_at"`
	UpdatedAt        string   `json:"updated_at"`
}

type ShareGrant struct {
	ID             string `json:"id"`
	ChannelID      string `json:"channel_id"`
	ChannelName    string `json:"channel_name,omitempty"`
	Name           string `json:"name"`
	TokenPreview   string `json:"token_preview"`
	RawToken       string `json:"raw_token,omitempty"`
	HasPasscode    bool   `json:"has_passcode"`
	AllowedOrigins string `json:"allowed_origins"`
	MaxUses        int    `json:"max_uses"`
	UseCount       int    `json:"use_count"`
	ApprovedCount  int    `json:"approved_count,omitempty"`
	ExpiresAt      string `json:"expires_at"`
	RevokedAt      string `json:"revoked_at"`
	CreatedBy      int64  `json:"created_by"`
	CreatedByName  string `json:"created_by_name"`
	CreatedAt      string `json:"created_at"`
	LastUsedAt     string `json:"last_used_at"`
}

type PublicCuratedItem struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	SourceTitle string `json:"source_title"`
	URL         string `json:"url"`
	PublishedAt string `json:"published_at"`
	ApprovedAt  string `json:"approved_at"`
}

type PublicSharePayload struct {
	GrantName       string              `json:"grant_name"`
	ChannelName     string              `json:"channel_name"`
	NeedsPasscode   bool                `json:"needs_passcode"`
	AllowedOrigins  string              `json:"allowed_origins"`
	UpdatedAt       string              `json:"updated_at"`
	Items           []PublicCuratedItem `json:"items"`
}

type SourceHealthSummary struct {
	TotalSources    int      `json:"total_sources"`
	ActiveCount     int      `json:"active_count"`
	BackoffCount    int      `json:"backoff_count"`
	PausedCount     int      `json:"paused_count"`
	PendingCount    int      `json:"pending_count"`
	FailureRatePct  float64  `json:"failure_rate_percent"`
	Sources         []Source `json:"sources"`
}

type DashboardSummary struct {
	UnreadCount      int                 `json:"unread_count"`
	StarredCount     int                 `json:"starred_count"`
	PendingTriage    int                 `json:"pending_triage"`
	ClaimedTriage    int                 `json:"claimed_triage"`
	FollowedTriage   int                 `json:"followed_triage"`
	ActiveSources    int                 `json:"active_sources"`
	BackoffSources   int                 `json:"backoff_sources"`
	PausedSources    int                 `json:"paused_sources"`
	TotalChannels    int                 `json:"total_channels"`
	ClusteredStories int                 `json:"clustered_stories"`
	PublicApproved   int                 `json:"public_approved"`
	RetentionDays    int                 `json:"retention_days"`
	Channels         []Channel           `json:"channels"`
}

type ChannelAnalytics struct {
	ChannelID         string  `json:"channel_id"`
	ChannelName       string  `json:"channel_name"`
	TotalEntries      int     `json:"total_entries"`
	PendingTriage     int     `json:"pending_triage"`
	FollowedCount     int     `json:"followed_count"`
	LinkedTaskCount   int     `json:"linked_task_count"`
	TaskRatePercent   float64 `json:"task_rate_percent"`
	RuleHitRatePct    float64 `json:"rule_hit_rate_percent"`
	SourceFailRatePct float64 `json:"source_fail_rate_percent"`
	ActiveSources     int     `json:"active_sources"`
	UnhealthySources  int     `json:"unhealthy_sources"`
}

type AnalyticsResponse struct {
	SampleScope         string             `json:"sample_scope"`
	ExcludedStates      string             `json:"excluded_states"`
	TotalEntries        int                `json:"total_entries"`
	TotalClusters       int                `json:"total_clusters"`
	DedupSavedPushes    int                `json:"dedup_saved_pushes"`
	OverallTaskRatePct  *float64           `json:"overall_task_rate_percent"`
	OverallFailRatePct  *float64           `json:"overall_fail_rate_percent"`
	Channels            []ChannelAnalytics `json:"channels"`
	BacklogLeaderboard  []ChannelAnalytics `json:"backlog_leaderboard"`
}

type AuditEvent struct {
	ID         string `json:"id"`
	ScopeID    string `json:"scope_id"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	Action     string `json:"action"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	BeforeJSON string `json:"before_json"`
	AfterJSON  string `json:"after_json"`
	Reason     string `json:"reason"`
	Source     string `json:"source"`
	RequestID  string `json:"request_id"`
	CreatedAt  string `json:"created_at"`
}

type SavedView struct {
	ID         string `json:"id"`
	UserID     int64  `json:"user_id"`
	Tab        string `json:"tab"`
	Name       string `json:"name"`
	FilterJSON string `json:"filter_json"`
	CreatedAt  string `json:"created_at"`
}

type FetchOutcome struct {
	SourceID         string `json:"source_id"`
	Status           string `json:"status"`
	HTTPStatus       int    `json:"http_status"`
	NotModified      bool   `json:"not_modified"`
	AddedCount       int    `json:"added_count"`
	UpdatedCount     int    `json:"updated_count"`
	ClusteredCount   int    `json:"clustered_count"`
	PushedCount      int    `json:"pushed_count"`
	SuppressedPushes int    `json:"suppressed_pushes"`
	HistoricalMuted  int    `json:"historical_muted"`
	Error            string `json:"error,omitempty"`
}

type PreflightItem struct {
	Title       string `json:"title"`
	URL         string `json:"url"`
	PublishedAt string `json:"published_at"`
	Summary     string `json:"summary"`
}

type PreflightResult struct {
	Valid         bool            `json:"valid"`
	FeedURL       string          `json:"feed_url"`
	SiteURL       string          `json:"site_url"`
	Title         string          `json:"title"`
	FeedType      string          `json:"feed_type"`
	Language      string          `json:"language"`
	ItemCount     int             `json:"item_count"`
	SampleItems   []PreflightItem `json:"sample_items"`
	Error         string          `json:"error,omitempty"`
}

type OPMLPreviewItem struct {
	Title       string `json:"title"`
	FeedURL     string `json:"feed_url"`
	SiteURL     string `json:"site_url"`
	Folder      string `json:"folder"`
	Action      string `json:"action"` // add | duplicate | error
	ErrorReason string `json:"error_reason,omitempty"`
}

type OPMLPreviewResult struct {
	TotalCount     int               `json:"total_count"`
	AddCount       int               `json:"add_count"`
	DuplicateCount int               `json:"duplicate_count"`
	ErrorCount     int               `json:"error_count"`
	Folders        []string          `json:"folders"`
	Items          []OPMLPreviewItem `json:"items"`
}

type CleanupResult struct {
	PrunedEntries     int    `json:"pruned_entries"`
	PreservedStarred  int    `json:"preserved_starred"`
	PrunedOutbox      int    `json:"pruned_outbox"`
	RetentionDays     int    `json:"retention_days"`
	RanAt             string `json:"ran_at"`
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
