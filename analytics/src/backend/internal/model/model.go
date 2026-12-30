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

type PathRule struct {
	Pattern  string `json:"pattern"`
	Template string `json:"template"`
}

type Site struct {
	ID                    string     `json:"id"`
	Slug                  string     `json:"slug"`
	Name                  string     `json:"name"`
	Description           string     `json:"description"`
	SiteKey               string     `json:"siteKey"`
	Timezone              string     `json:"timezone"`
	ConsentMode           string     `json:"consentMode"` // consent_required | anonymous_pv
	DomainAllowlist       []string   `json:"domainAllowlist"`
	PathRules             []PathRule `json:"pathRules"`
	UTMAllowlist          []string   `json:"utmAllowlist"`
	PropAllowlist         []string   `json:"propAllowlist"`
	MaxProps              int        `json:"maxProps"`
	MaxPropCardinality    int        `json:"maxPropCardinality"`
	ExcludeInternalTokens []string   `json:"excludeInternalTokens"`
	BotFilterEnabled      bool       `json:"botFilterEnabled"`
	RawRetentionDays      int        `json:"rawRetentionDays"`
	RollupRetentionMonths int        `json:"rollupRetentionMonths"`
	DailyEventQuota       int        `json:"dailyEventQuota"`
	NotifyDialogID        int        `json:"notifyDialogId"`
	Role                  string     `json:"role,omitempty"`
	Members               []SiteMember `json:"members"`
	TodayEvents           int        `json:"todayEvents"`
	CreatedBy             int64      `json:"createdBy"`
	CreatedAt             string     `json:"createdAt"`
	UpdatedAt             string     `json:"updatedAt"`
}

type SiteMember struct {
	ID        string `json:"id"`
	SiteID    string `json:"siteId"`
	UserID    int64  `json:"userId"`
	UserName  string `json:"userName"`
	Role      string `json:"role"` // admin | analyst | operator
	CreatedAt string `json:"createdAt"`
}

type PropSchemaItem struct {
	Name        string `json:"name"`
	Type        string `json:"type"` // string | number | boolean
	Description string `json:"description"`
	Allowed     bool   `json:"allowed"`
}

type EventSpec struct {
	ID          string           `json:"id"`
	SiteID      string           `json:"siteId"`
	EventName   string           `json:"eventName"`
	DisplayName string           `json:"displayName"`
	Category    string           `json:"category"` // navigation | engagement | conversion | system
	Description string           `json:"description"`
	PropSchema  []PropSchemaItem `json:"propSchema"`
	IsGoal      bool             `json:"isGoal"`
	EventCount  int              `json:"eventCount"`
	CreatedAt   string           `json:"createdAt"`
	UpdatedAt   string           `json:"updatedAt"`
}

type EventRecord struct {
	ID           string            `json:"id"`
	SiteID       string            `json:"siteId"`
	EventID      string            `json:"eventId"`
	EventName    string            `json:"eventName"`
	VisitorID    string            `json:"visitorId"`
	SessionID    string            `json:"sessionId"`
	Consent      bool              `json:"consent"`
	PathTemplate string            `json:"pathTemplate"`
	ReferrerHost string            `json:"referrerHost"`
	UTMSource    string            `json:"utmSource"`
	UTMMedium    string            `json:"utmMedium"`
	UTMCampaign  string            `json:"utmCampaign"`
	DeviceType   string            `json:"deviceType"`
	Browser      string            `json:"browser"`
	OS           string            `json:"os"`
	Props        map[string]string `json:"props"`
	OccurredAt   string            `json:"occurredAt"`
	OccurredDay  string            `json:"occurredDay"`
	ReceivedAt   string            `json:"receivedAt"`
	LateIsolated bool              `json:"lateIsolated"`
}

type SessionRecord struct {
	ID            string `json:"id"`
	SiteID        string `json:"siteId"`
	VisitorID     string `json:"visitorId"`
	StartedAt     string `json:"startedAt"`
	EndedAt       string `json:"endedAt"`
	StartedDay    string `json:"startedDay"`
	EntryPath     string `json:"entryPath"`
	ExitPath      string `json:"exitPath"`
	ReferrerHost  string `json:"referrerHost"`
	UTMSource     string `json:"utmSource"`
	UTMMedium     string `json:"utmMedium"`
	UTMCampaign   string `json:"utmCampaign"`
	DeviceType    string `json:"deviceType"`
	PageviewCount int    `json:"pageviewCount"`
	EventCount    int    `json:"eventCount"`
	HasGoal       bool   `json:"hasGoal"`
	DurationSec   int    `json:"durationSec"`
}

type IngestPayload struct {
	SiteKey       string            `json:"siteKey"`
	EventID       string            `json:"eventId"`
	EventName     string            `json:"eventName"`
	VisitorToken  string            `json:"visitorToken"`
	Consent       bool              `json:"consent"`
	URL           string            `json:"url"`
	Path          string            `json:"path"`
	Referrer      string            `json:"referrer"`
	UTMSource     string            `json:"utmSource"`
	UTMMedium     string            `json:"utmMedium"`
	UTMCampaign   string            `json:"utmCampaign"`
	Props         map[string]any    `json:"props"`
	InternalToken string            `json:"internalToken"`
	OccurredAt    string            `json:"occurredAt"`
	// Deliberately ignored/stripped privacy fields if a faulty client sends them:
	RawIP      string            `json:"ip,omitempty"`
	Query      string            `json:"query,omitempty"`
	FormValues map[string]string `json:"formValues,omitempty"`
}

type IngestResult struct {
	Accepted         bool              `json:"accepted"`
	Stored           bool              `json:"stored"`
	Deduplicated     bool              `json:"deduplicated"`
	Filtered         bool              `json:"filtered"`
	FilterReason     string            `json:"filterReason,omitempty"`
	ConsentApplied   string            `json:"consentApplied"`
	EventID          string            `json:"eventId"`
	SessionID        string            `json:"sessionId,omitempty"`
	PathTemplate     string            `json:"pathTemplate,omitempty"`
	ReferrerHost     string            `json:"referrerHost,omitempty"`
	SanitizedProps   map[string]string `json:"sanitizedProps"`
	DroppedProps     []string          `json:"droppedProps"`
	StrippedPrivacy  []string          `json:"strippedPrivacy"`
	LateRecomputed   bool              `json:"lateRecomputed"`
	LateIsolated     bool              `json:"lateIsolated"`
}

type IngestFilterStat struct {
	Day                   string `json:"day"`
	ReceivedCount         int    `json:"receivedCount"`
	AcceptedCount         int    `json:"acceptedCount"`
	DedupCount            int    `json:"dedupCount"`
	BotFilteredCount      int    `json:"botFilteredCount"`
	InternalFilteredCount int    `json:"internalFilteredCount"`
	DomainRejectedCount   int    `json:"domainRejectedCount"`
	ConsentDroppedCount   int    `json:"consentDroppedCount"`
	ConsentAnonPVCount    int    `json:"consentAnonPvCount"`
	LateRecomputedCount   int    `json:"lateRecomputedCount"`
	LateIsolatedCount     int    `json:"lateIsolatedCount"`
	QuotaRejectedCount    int    `json:"quotaRejectedCount"`
}

type IngestHealthSummary struct {
	SiteID                string             `json:"siteId"`
	SiteName              string             `json:"siteName"`
	ConsentMode           string             `json:"consentMode"`
	DailyQuota            int                `json:"dailyQuota"`
	TodayAccepted         int                `json:"todayAccepted"`
	QuotaUtilizationPct   float64            `json:"quotaUtilizationPct"`
	TotalReceived         int                `json:"totalReceived"`
	TotalAccepted         int                `json:"totalAccepted"`
	TotalDedup            int                `json:"totalDedup"`
	TotalBotFiltered      int                `json:"totalBotFiltered"`
	TotalInternalFiltered int                `json:"totalInternalFiltered"`
	TotalDomainRejected   int                `json:"totalDomainRejected"`
	TotalConsentDropped   int                `json:"totalConsentDropped"`
	TotalAnonPV           int                `json:"totalAnonPv"`
	TotalLateRecomputed   int                `json:"totalLateRecomputed"`
	TotalLateIsolated     int                `json:"totalLateIsolated"`
	TotalQuotaRejected    int                `json:"totalQuotaRejected"`
	Daily                 []IngestFilterStat `json:"daily"`
}

type MetricDelta struct {
	Current  float64  `json:"current"`
	Previous float64  `json:"previous"`
	DeltaPct *float64 `json:"deltaPct"` // nil when denominator is 0 ("—")
}

type DailyPoint struct {
	Day              string `json:"day"`
	Pageviews        int    `json:"pageviews"`
	Sessions         int    `json:"sessions"`
	Visitors         int    `json:"visitors"`
	AnonPageviews    int    `json:"anonPageviews"`
	GoalConversions  int    `json:"goalConversions"`
	HistoricalPV     int    `json:"historicalPv"`
	HistoricalSess   int    `json:"historicalSessions"`
}

type DimensionRow struct {
	Key             string   `json:"key"`
	Label           string   `json:"label"`
	Pageviews       *int     `json:"pageviews"`
	Sessions        *int     `json:"sessions"`
	Visitors        *int     `json:"visitors"`
	GoalConversions *int     `json:"goalConversions"`
	ConversionRate  *float64 `json:"conversionRate"`
	Suppressed      bool     `json:"suppressed"`
	Source          string   `json:"source,omitempty"`
}

type SiteSummary struct {
	SiteID              string         `json:"siteId"`
	SiteName            string         `json:"siteName"`
	Timezone            string         `json:"timezone"`
	ConsentMode         string         `json:"consentMode"`
	DateFrom            string         `json:"dateFrom"`
	DateTo              string         `json:"dateTo"`
	CompareFrom         string         `json:"compareFrom"`
	CompareTo           string         `json:"compareTo"`
	SuppressedThreshold int            `json:"suppressedThreshold"`
	KAnonymityApplied   bool           `json:"kAnonymityApplied"`
	LiveActiveSessions  int            `json:"liveActiveSessions"`
	Pageviews           MetricDelta    `json:"pageviews"`
	Sessions            MetricDelta    `json:"sessions"`
	Visitors            MetricDelta    `json:"visitors"`
	GoalConversions     MetricDelta    `json:"goalConversions"`
	AnonPageviews       int            `json:"anonPageviews"`
	BounceRate          *float64       `json:"bounceRate"`
	AvgDurationSec      float64        `json:"avgDurationSec"`
	ConsentCoveragePct  *float64       `json:"consentCoveragePct"`
	Trend               []DailyPoint   `json:"trend"`
	Channels            []DimensionRow `json:"channels"`
	LandingPages        []DimensionRow `json:"landingPages"`
	ExitPages           []DimensionRow `json:"exitPages"`
	Devices             []DimensionRow `json:"devices"`
	HistoricalSummary   HistoricalBand `json:"historicalSummary"`
	FilterTotals        IngestHealthSummary `json:"filterTotals"`
}

type HistoricalBand struct {
	Available       bool    `json:"available"`
	Rows            int     `json:"rows"`
	TotalPageviews  int     `json:"totalPageviews"`
	TotalSessions   int     `json:"totalSessions"`
	DateFrom        string  `json:"dateFrom"`
	DateTo          string  `json:"dateTo"`
	IsolationNotice string  `json:"isolationNotice"`
}

type FunnelStepSpec struct {
	EventName string `json:"eventName"`
	Label     string `json:"label"`
	PathMatch string `json:"pathMatch,omitempty"`
}

type FunnelSpec struct {
	ID            string           `json:"id"`
	SiteID        string           `json:"siteId"`
	Name          string           `json:"name"`
	Description   string           `json:"description"`
	Steps         []FunnelStepSpec `json:"steps"`
	WindowMinutes int              `json:"windowMinutes"`
	CreatedBy     int64            `json:"createdBy"`
	CreatedAt     string           `json:"createdAt"`
	UpdatedAt     string           `json:"updatedAt"`
}

type FunnelStepResult struct {
	StepIndex         int      `json:"stepIndex"`
	EventName         string   `json:"eventName"`
	Label             string   `json:"label"`
	PathMatch         string   `json:"pathMatch,omitempty"`
	Sessions          *int     `json:"sessions"`
	ConversionFromTop *float64 `json:"conversionFromTop"`
	StepConversionPct *float64 `json:"stepConversionPct"`
	DropoffCount      *int     `json:"dropoffCount"`
	DropoffRate       *float64 `json:"dropoffRate"`
	MedianSecFromPrev *int     `json:"medianSecFromPrev"`
	Suppressed        bool     `json:"suppressed"`
}

type FunnelRunResult struct {
	FunnelID            string             `json:"funnelId"`
	FunnelName          string             `json:"funnelName"`
	SiteID              string             `json:"siteId"`
	DateFrom            string             `json:"dateFrom"`
	DateTo              string             `json:"dateTo"`
	SessionIdleMinutes  int                `json:"sessionIdleMinutes"`
	OrderMode           string             `json:"orderMode"` // ordered_non_consecutive_in_session
	EnteredSessions     *int               `json:"enteredSessions"`
	CompletedSessions   *int               `json:"completedSessions"`
	OverallConversion   *float64           `json:"overallConversion"`
	PreviousConversion  *float64           `json:"previousConversion"`
	ConversionDeltaPct  *float64           `json:"conversionDeltaPct"`
	Suppressed          bool               `json:"suppressed"`
	KAnonymityApplied   bool               `json:"kAnonymityApplied"`
	SuppressedThreshold int                `json:"suppressedThreshold"`
	ExcludesHistorical  bool               `json:"excludesHistorical"`
	Steps               []FunnelStepResult `json:"steps"`
}

// CohortCellState distinguishes the 4 required states:
// "empty" (no cohort users), "unobserved" (window not yet reached),
// "suppressed" (< 10 privacy k-anonymity), "value" (valid numeric %, including 0).
type CohortCell struct {
	DayOffset  int      `json:"dayOffset"`
	State      string   `json:"state"` // empty | unobserved | suppressed | value
	Retained   *int     `json:"retained"`
	Rate       *float64 `json:"rate"`
	TargetDate string   `json:"targetDate"`
}

type CohortRow struct {
	CohortDay  string       `json:"cohortDay"`
	CohortSize *int         `json:"cohortSize"`
	Suppressed bool         `json:"suppressed"`
	Empty      bool         `json:"empty"`
	Cells      []CohortCell `json:"cells"`
}

type CohortResult struct {
	SiteID              string      `json:"siteId"`
	SiteName            string      `json:"siteName"`
	ConsentMode         string      `json:"consentMode"`
	DateFrom            string      `json:"dateFrom"`
	DateTo              string      `json:"dateTo"`
	ReferenceDate       string      `json:"referenceDate"`
	RetentionAvailable  bool        `json:"retentionAvailable"`
	UnavailableReason   string      `json:"unavailableReason,omitempty"`
	ConsentCoveragePct  *float64    `json:"consentCoveragePct"`
	ConsentedVisitors   int         `json:"consentedVisitors"`
	AnonPageviews       int         `json:"anonPageviews"`
	ExcludesHistorical  bool        `json:"excludesHistorical"`
	KAnonymityApplied   bool        `json:"kAnonymityApplied"`
	SuppressedThreshold int         `json:"suppressedThreshold"`
	Day1AvgRate         *float64    `json:"day1AvgRate"`
	Day7AvgRate         *float64    `json:"day7AvgRate"`
	Day1ObservedCohorts int         `json:"day1ObservedCohorts"`
	Day7ObservedCohorts int         `json:"day7ObservedCohorts"`
	Rows                []CohortRow `json:"rows"`
}

type AlertRule struct {
	ID              string `json:"id"`
	SiteID          string `json:"siteId"`
	Name            string `json:"name"`
	Metric          string `json:"metric"` // sessions | pageviews | goal_conversions | funnel_rate
	MinVisitors     int    `json:"minVisitors"`
	DropPercent     float64 `json:"dropPercent"`
	CompareDays     int    `json:"compareDays"`
	FunnelID        string `json:"funnelId"`
	NotifyDialogID  int    `json:"notifyDialogId"`
	Enabled         bool   `json:"enabled"`
	LastCheckedAt   string `json:"lastCheckedAt"`
	LastTriggeredAt string `json:"lastTriggeredAt"`
	LastStatus      string `json:"lastStatus"` // ok | triggered | below_threshold | idle
	LastSummary     string `json:"lastSummary"`
	CreatedAt       string `json:"createdAt"`
	UpdatedAt       string `json:"updatedAt"`
}

type AlertEvaluation struct {
	RuleID           string   `json:"ruleId"`
	Triggered        bool     `json:"triggered"`
	Status           string   `json:"status"`
	CurrentVolume    int      `json:"currentVolume"`
	PreviousVolume   int      `json:"previousVolume"`
	CurrentValue     float64  `json:"currentValue"`
	PreviousValue    float64  `json:"previousValue"`
	DropPct          *float64 `json:"dropPct"`
	ThresholdMet     bool     `json:"thresholdMet"`
	DropMet          bool     `json:"dropMet"`
	Summary          string   `json:"summary"`
	CheckedAt        string   `json:"checkedAt"`
}

type FrozenSnapshot struct {
	GeneratedAt         string           `json:"generatedAt"`
	SiteName            string           `json:"siteName"`
	Timezone            string           `json:"timezone"`
	DateFrom            string           `json:"dateFrom"`
	DateTo              string           `json:"dateTo"`
	SuppressedThreshold int              `json:"suppressedThreshold"`
	KAnonymityNotice    string           `json:"kAnonymityNotice"`
	Pageviews           int              `json:"pageviews"`
	Sessions            int              `json:"sessions"`
	Visitors            int              `json:"visitors"`
	GoalConversions     int              `json:"goalConversions"`
	Trend               []DailyPoint     `json:"trend"`
	Channels            []DimensionRow   `json:"channels"`
	LandingPages        []DimensionRow   `json:"landingPages"`
	Devices             []DimensionRow   `json:"devices"`
	Funnel              *FunnelRunResult `json:"funnel,omitempty"`
	Cohort              *CohortResult    `json:"cohort,omitempty"`
}

type ReportGrant struct {
	ID             string          `json:"id"`
	SiteID         string          `json:"siteId"`
	Title          string          `json:"title"`
	DateFrom       string          `json:"dateFrom"`
	DateTo         string          `json:"dateTo"`
	HasPasscode    bool            `json:"hasPasscode"`
	ExpiresAt      string          `json:"expiresAt"`
	RevokedAt      string          `json:"revokedAt"`
	MaxViews       int             `json:"maxViews"`
	ViewCount      int             `json:"viewCount"`
	AllowedOrigins []string        `json:"allowedOrigins"`
	ShareToken     string          `json:"shareToken,omitempty"` // Only returned at creation or owner preview
	Status         string          `json:"status"`               // active | expired | revoked | exhausted
	CreatedBy      int64           `json:"createdBy"`
	CreatedByName  string          `json:"createdByName"`
	CreatedAt      string          `json:"createdAt"`
	Snapshot       *FrozenSnapshot `json:"snapshot,omitempty"`
}

type ErasureJob struct {
	ID              string `json:"id"`
	SiteID          string `json:"siteId"`
	VisitorIDHash   string `json:"visitorIdHash"`
	DeletedEvents   int    `json:"deletedEvents"`
	DeletedSessions int    `json:"deletedSessions"`
	Status          string `json:"status"`
	ActorID         int64  `json:"actorId"`
	ActorName       string `json:"actorName"`
	CreatedAt       string `json:"createdAt"`
	CompletedAt     string `json:"completedAt"`
}

type ImportErrorRow struct {
	Row    int    `json:"row"`
	Reason string `json:"reason"`
}

type ImportRun struct {
	ID           string           `json:"id"`
	SiteID       string           `json:"siteId"`
	Filename     string           `json:"filename"`
	RowsTotal    int              `json:"rowsTotal"`
	RowsImported int              `json:"rowsImported"`
	RowsSkipped  int              `json:"rowsSkipped"`
	RowsFailed   int              `json:"rowsFailed"`
	Errors       []ImportErrorRow `json:"errors"`
	ActorID      int64            `json:"actorId"`
	ActorName    string           `json:"actorName"`
	CreatedAt    string           `json:"createdAt"`
}

type SavedView struct {
	ID        string            `json:"id"`
	SiteID    string            `json:"siteId"`
	Name      string            `json:"name"`
	Tab       string            `json:"tab"`
	Filters   map[string]string `json:"filters"`
	CreatedBy int64             `json:"createdBy"`
	CreatedAt string            `json:"createdAt"`
}

type DashboardOverview struct {
	User                User   `json:"user"`
	SiteCount           int    `json:"siteCount"`
	TotalPageviews7d    int    `json:"totalPageviews7d"`
	TotalSessions7d     int    `json:"totalSessions7d"`
	TotalConversions7d  int    `json:"totalConversions7d"`
	ActiveShareCount    int    `json:"activeShareCount"`
	ActiveAlertCount    int    `json:"activeAlertCount"`
	BotFiltered7d       int    `json:"botFiltered7d"`
	Sites               []Site `json:"sites"`
}
