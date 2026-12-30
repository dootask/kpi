package model

type User struct {
	ID             int64  `json:"id"`
	Nickname       string `json:"nickname"`
	Email          string `json:"email,omitempty"`
	Avatar         string `json:"avatar,omitempty"`
	Profession     string `json:"profession,omitempty"`
	DepartmentIDs  []int  `json:"department_ids"`
	DepartmentName string `json:"department_name,omitempty"`
	IsSystemAdmin  bool   `json:"is_system_admin"`
	IsAdmin        bool   `json:"is_admin"`
	Token          string `json:"-"`
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id,omitempty"`
	Level       int    `json:"level,omitempty"`
	MemberCount int    `json:"member_count,omitempty"`
}

type Site struct {
	ID                     string   `json:"id"`
	Code                   string   `json:"code"`
	Name                   string   `json:"name"`
	DepartmentID           int      `json:"department_id"`
	DepartmentName         string   `json:"department_name"`
	Timezone               string   `json:"timezone"`
	OpenTime               string   `json:"open_time"`
	CloseTime              string   `json:"close_time"`
	LunchStart             string   `json:"lunch_start"`
	LunchEnd               string   `json:"lunch_end"`
	Holidays               []string `json:"holidays"`
	AllowRemoteTake        bool     `json:"allow_remote_take"`
	MaxWaitingTotal        int      `json:"max_waiting_total"`
	PriorityRatioNormal    int      `json:"priority_ratio_normal"`
	PriorityRatioVIP       int      `json:"priority_ratio_vip"`
	MaxPriorityPerDay      int      `json:"max_priority_per_day"`
	LongWaitBoostMin       int      `json:"long_wait_boost_min"`
	MissedGraceMin         int      `json:"missed_grace_min"`
	TakeRateLimitPerMin    int      `json:"take_rate_limit_per_min"`
	TakeDailyLimit         int      `json:"take_daily_limit"`
	DynamicPasscodeEnabled bool     `json:"dynamic_passcode_enabled"`
	DynamicPasscode        string   `json:"dynamic_passcode,omitempty"`
	SupportGroupID         int64    `json:"support_group_id"`
	SupportGroupName       string   `json:"support_group_name"`
	ManagerIDs             []int64  `json:"manager_ids"`
	LobbyManagerIDs        []int64  `json:"lobby_manager_ids"`
	IsTemplate             bool     `json:"is_template"`
	Status                 string   `json:"status"` // active | paused | archived
	Version                int      `json:"version"`
	CreatedAt              string   `json:"created_at"`
	UpdatedAt              string   `json:"updated_at"`

	// Computed fields on list/get
	ServiceDate  string `json:"service_date,omitempty"`
	WaitingCount int    `json:"waiting_count,omitempty"`
	OpenWindows  int    `json:"open_windows,omitempty"`
	TotalWindows int    `json:"total_windows,omitempty"`
	MyRole       string `json:"my_role,omitempty"` // admin | site_manager | lobby_manager | clerk | viewer
}

type ServiceDay struct {
	ID           string `json:"id"`
	SiteID       string `json:"site_id"`
	ServiceDate  string `json:"service_date"`
	Status       string `json:"status"` // open | closed
	OpenedAt     string `json:"opened_at"`
	ClosedAt     string `json:"closed_at,omitempty"`
	HandoverNote string `json:"handover_note,omitempty"`
	HandoverBy   string `json:"handover_by,omitempty"`
	Version      int    `json:"version"`
}

type Queue struct {
	ID                    string `json:"id"`
	SiteID                string `json:"site_id"`
	Code                  string `json:"code"`
	Name                  string `json:"name"`
	Prefix                string `json:"prefix"`
	Description           string `json:"description"`
	StopIssueTime         string `json:"stop_issue_time"`
	MaxWaiting            int    `json:"max_waiting"`
	PriorityEnabled       bool   `json:"priority_enabled"`
	PriorityRatioNormal   int    `json:"priority_ratio_normal"`
	PriorityRatioVIP      int    `json:"priority_ratio_vip"`
	MaxPriorityDaily      int    `json:"max_priority_daily"`
	AvgServiceSecDefault  int    `json:"avg_service_sec_default"`
	IsActive              bool   `json:"is_active"`
	SortOrder             int    `json:"sort_order"`
	Version               int    `json:"version"`
	CreatedAt             string `json:"created_at"`
	UpdatedAt             string `json:"updated_at"`

	// Live computed
	WaitingCount        int     `json:"waiting_count,omitempty"`
	PriorityWaiting     int     `json:"priority_waiting_count,omitempty"`
	ServingCount        int     `json:"serving_count,omitempty"`
	CalledCount         int     `json:"called_count,omitempty"`
	OpenWindows         int     `json:"open_windows,omitempty"`
	PausedWindows       int     `json:"paused_windows,omitempty"`
	EstimateStatus      string  `json:"estimate_status,omitempty"` // ok | paused | unknown
	EstimatedMinMinutes *int    `json:"estimated_min_minutes"`
	EstimatedMaxMinutes *int    `json:"estimated_max_minutes"`
	MedianServiceSec    *int    `json:"median_service_sec"`
	SampleCount         int     `json:"sample_count,omitempty"`
}

type Window struct {
	ID              string   `json:"id"`
	SiteID          string   `json:"site_id"`
	Code            string   `json:"code"`
	Name            string   `json:"name"`
	Zone            string   `json:"zone"`
	SkillQueueIDs   []string `json:"skill_queue_ids"`
	ClerkUserID     int64    `json:"clerk_user_id"`
	ClerkName       string   `json:"clerk_name"`
	ClerkAvatar     string   `json:"clerk_avatar,omitempty"`
	Status          string   `json:"status"` // open | paused | closed
	PauseReason     string   `json:"pause_reason,omitempty"`
	CurrentTicketID string   `json:"current_ticket_id,omitempty"`
	CurrentTicketNo string   `json:"current_ticket_no,omitempty"`
	Version         int      `json:"version"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`

	// Live computed
	CurrentTicket *Ticket `json:"current_ticket,omitempty"`
}

const (
	TicketStatusWaiting     = "waiting"
	TicketStatusCalled      = "called"
	TicketStatusServing     = "serving"
	TicketStatusCompleted   = "completed"
	TicketStatusMissed      = "missed"
	TicketStatusCancelled   = "cancelled"
	TicketStatusTransferred = "transferred"
	TicketStatusExpired     = "expired"
)

const (
	PriorityNormal   = "normal"
	PriorityPriority = "priority"
	PriorityVIP      = "vip"
)

type Ticket struct {
	ID              string `json:"id"`
	SiteID          string `json:"site_id"`
	ServiceDayID    string `json:"service_day_id"`
	ServiceDate     string `json:"service_date"`
	QueueID         string `json:"queue_id"`
	QueueName       string `json:"queue_name,omitempty"`
	QueuePrefix     string `json:"queue_prefix,omitempty"`
	TicketNo        string `json:"ticket_no"`
	SeqNum          int    `json:"seq_num"`
	Source          string `json:"source"` // qr | kiosk | desk | transfer
	Priority        string `json:"priority"` // normal | priority | vip
	PriorityReason  string `json:"priority_reason,omitempty"`
	Status          string `json:"status"`
	DeviceKey       string `json:"device_key,omitempty"`
	CustomerTag     string `json:"customer_tag,omitempty"`
	Notes           string `json:"notes,omitempty"`
	CalledWindowID  string `json:"called_window_id,omitempty"`
	CalledWindow    string `json:"called_window_name,omitempty"`
	CalledBy        int64  `json:"called_by,omitempty"`
	CallCount       int    `json:"call_count"`
	ParentTicketID  string `json:"parent_ticket_id,omitempty"`
	ParentTicketNo  string `json:"parent_ticket_no,omitempty"`
	PublicToken     string `json:"public_token,omitempty"`
	CreatedAt       string `json:"created_at"`
	CalledAt        string `json:"called_at,omitempty"`
	ServingAt       string `json:"serving_at,omitempty"`
	CompletedAt     string `json:"completed_at,omitempty"`
	MissedAt        string `json:"missed_at,omitempty"`
	CancelledAt     string `json:"cancelled_at,omitempty"`
	UpdatedAt       string `json:"updated_at"`
	Version         int    `json:"version"`
	AheadCount      int    `json:"ahead_count,omitempty"`
	WaitSeconds     int    `json:"wait_seconds,omitempty"`
	ServiceSeconds  int    `json:"service_seconds,omitempty"`
}

type CallEvent struct {
	Seq          int64  `json:"seq"`
	SiteID       string `json:"site_id"`
	ServiceDayID string `json:"service_day_id"`
	TicketID     string `json:"ticket_id"`
	TicketNo     string `json:"ticket_no"`
	QueueID      string `json:"queue_id"`
	QueueName    string `json:"queue_name"`
	WindowID     string `json:"window_id"`
	WindowName   string `json:"window_name"`
	Zone         string `json:"zone"`
	EventType    string `json:"event_type"`
	ActorID      int64  `json:"actor_id,omitempty"`
	ActorName    string `json:"actor_name,omitempty"`
	Reason       string `json:"reason,omitempty"`
	CreatedAt    string `json:"created_at"`
}

type ScreenGrant struct {
	ID             string `json:"id"`
	SiteID         string `json:"site_id"`
	GrantType      string `json:"grant_type"` // screen | kiosk
	Name           string `json:"name"`
	Zone           string `json:"zone"`
	TokenPreview   string `json:"token_preview"`
	RawToken       string `json:"raw_token,omitempty"` // Only returned at creation or for authorized managers when stored encrypted/previewed
	HasPasscode    bool   `json:"has_passcode"`
	AllowedOrigins string `json:"allowed_origins"`
	ExpiresAt      string `json:"expires_at,omitempty"`
	RevokedAt      string `json:"revoked_at,omitempty"`
	IsActive       bool   `json:"is_active"`
	CreatedBy      int64  `json:"created_by"`
	CreatedByName  string `json:"created_by_name,omitempty"`
	CreatedAt      string `json:"created_at"`
	LastUsedAt     string `json:"last_used_at,omitempty"`
}

type WaitEstimate struct {
	QueueID             string `json:"queue_id"`
	QueueName           string `json:"queue_name"`
	AheadCount          int    `json:"ahead_count"`
	OpenWindows         int    `json:"open_windows"`
	EstimateStatus      string `json:"estimate_status"` // ok | paused | unknown
	EstimatedMinMinutes *int   `json:"estimated_min_minutes"`
	EstimatedMaxMinutes *int   `json:"estimated_max_minutes"`
	MedianServiceSec    *int   `json:"median_service_sec"`
	SampleCount         int    `json:"sample_count"`
	Note                string `json:"note"`
}

type WindowStat struct {
	WindowID        string `json:"window_id"`
	Code            string `json:"code"`
	Name            string `json:"name"`
	Zone            string `json:"zone"`
	Status          string `json:"status"`
	PauseReason     string `json:"pause_reason,omitempty"`
	ClerkUserID     int64  `json:"clerk_user_id"`
	ClerkName       string `json:"clerk_name"`
	ClerkAvatar     string `json:"clerk_avatar,omitempty"`
	CurrentTicketNo string `json:"current_ticket_no"`
	CompletedToday  int    `json:"completed_today"`
	MissedToday     int    `json:"missed_today"`
	AvgServiceSec   *int   `json:"avg_service_sec"`
}

type QueueSummaryBreakdown struct {
	QueueID          string   `json:"queue_id"`
	QueueName        string   `json:"queue_name"`
	Prefix           string   `json:"prefix"`
	TotalIssued      int      `json:"total_issued"`
	CompletedCount   int      `json:"completed_count"`
	WaitingCount     int      `json:"waiting_count"`
	MissedCount      int      `json:"missed_count"`
	CancelledCount   int      `json:"cancelled_count"`
	MedianWaitSec    *int     `json:"median_wait_sec"`
	P90WaitSec       *int     `json:"p90_wait_sec"`
	MedianServiceSec *int     `json:"median_service_sec"`
	NoShowRate       *float64 `json:"no_show_rate"`
}

type HourlyBucket struct {
	Hour      string `json:"hour"` // "09:00"
	Issued    int    `json:"issued"`
	Completed int    `json:"completed"`
	Missed    int    `json:"missed"`
}

type DaySummary struct {
	SiteID           string                  `json:"site_id"`
	SiteName         string                  `json:"site_name"`
	ServiceDate      string                  `json:"service_date"`
	Timezone         string                  `json:"timezone"`
	DayStatus        string                  `json:"day_status"`
	HandoverNote     string                  `json:"handover_note,omitempty"`
	HandoverBy       string                  `json:"handover_by,omitempty"`
	TotalIssued      int                     `json:"total_issued"`
	CompletedCount   int                     `json:"completed_count"`
	WaitingCount     int                     `json:"waiting_count"`
	CalledCount      int                     `json:"called_count"`
	ServingCount     int                     `json:"serving_count"`
	MissedCount      int                     `json:"missed_count"`
	CancelledCount   int                     `json:"cancelled_count"`
	TransferredCount int                     `json:"transferred_count"`
	ExpiredCount     int                     `json:"expired_count"`
	UnresolvedCount  int                     `json:"unresolved_count"`
	MedianWaitSec    *int                    `json:"median_wait_sec"`
	P90WaitSec       *int                    `json:"p90_wait_sec"`
	MedianServiceSec *int                    `json:"median_service_sec"`
	NoShowRate       *float64                `json:"no_show_rate"`
	SampleScope      string                  `json:"sample_scope"`
	ByQueue          []QueueSummaryBreakdown `json:"by_queue"`
	ByHour           []HourlyBucket          `json:"by_hour"`
}

type AuditEvent struct {
	ID         string `json:"id"`
	SiteID     string `json:"site_id"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	Action     string `json:"action"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	BeforeJSON string `json:"before_json,omitempty"`
	AfterJSON  string `json:"after_json,omitempty"`
	Reason     string `json:"reason,omitempty"`
	Source     string `json:"source"`
	RequestID  string `json:"request_id,omitempty"`
	CreatedAt  string `json:"created_at"`
}

type SavedView struct {
	ID         string `json:"id"`
	UserID     int64  `json:"user_id"`
	SiteID     string `json:"site_id"`
	Tab        string `json:"tab"`
	Name       string `json:"name"`
	FilterJSON string `json:"filter_json"`
	CreatedAt  string `json:"created_at"`
}

// Public projections (strictly stripped of internal notes, customer contacts, other tickets)

type PublicScreenSnapshot struct {
	SiteName       string              `json:"site_name"`
	Zone           string              `json:"zone"`
	ServiceDate    string              `json:"service_date"`
	Timezone       string              `json:"timezone"`
	LastEventSeq   int64               `json:"last_event_seq"`
	SyncedAt       string              `json:"synced_at"`
	ActiveCalls    []PublicCallCard    `json:"active_calls"`
	RecentCalls    []PublicCallCard    `json:"recent_calls"`
	QueueSummaries []PublicQueueStatus `json:"queue_summaries"`
}

type PublicCallCard struct {
	EventSeq   int64  `json:"event_seq"`
	TicketNo   string `json:"ticket_no"`
	QueueName  string `json:"queue_name"`
	WindowName string `json:"window_name"`
	Zone       string `json:"zone"`
	Status     string `json:"status"`
	EventType  string `json:"event_type"`
	CalledAt   string `json:"called_at"`
}

type PublicQueueStatus struct {
	QueueID             string `json:"queue_id"`
	Name                string `json:"name"`
	Prefix              string `json:"prefix"`
	WaitingCount        int    `json:"waiting_count"`
	OpenWindows         int    `json:"open_windows"`
	EstimateStatus      string `json:"estimate_status"`
	EstimatedMinMinutes *int   `json:"estimated_min_minutes"`
	EstimatedMaxMinutes *int   `json:"estimated_max_minutes"`
	NextTicketNos       []string `json:"next_ticket_nos"`
}

type PublicKioskInfo struct {
	SiteName               string              `json:"site_name"`
	ServiceDate            string              `json:"service_date"`
	Timezone               string              `json:"timezone"`
	OpenTime               string              `json:"open_time"`
	CloseTime              string              `json:"close_time"`
	LunchStart             string              `json:"lunch_start"`
	LunchEnd               string              `json:"lunch_end"`
	AllowRemoteTake        bool                `json:"allow_remote_take"`
	DynamicPasscodeEnabled bool                `json:"dynamic_passcode_enabled"`
	IsOpenNow              bool                `json:"is_open_now"`
	ClosedReason           string              `json:"closed_reason,omitempty"`
	Queues                 []PublicQueueStatus `json:"queues"`
	SyncedAt               string              `json:"synced_at"`
}

type PublicTicketStatus struct {
	TicketNo            string `json:"ticket_no"`
	SiteName            string `json:"site_name"`
	QueueName           string `json:"queue_name"`
	ServiceDate         string `json:"service_date"`
	Priority            string `json:"priority"`
	Status              string `json:"status"`
	CalledWindowName    string `json:"called_window_name,omitempty"`
	AheadCount          int    `json:"ahead_count"`
	OpenWindows         int    `json:"open_windows"`
	EstimateStatus      string `json:"estimate_status"`
	EstimatedMinMinutes *int   `json:"estimated_min_minutes"`
	EstimatedMaxMinutes *int   `json:"estimated_max_minutes"`
	CanCancel           bool   `json:"can_cancel"`
	CreatedAt           string `json:"created_at"`
	CalledAt            string `json:"called_at,omitempty"`
	SyncedAt            string `json:"synced_at"`
	LastEventSeq        int64  `json:"last_event_seq"`
}

type CSVImportRowResult struct {
	Row    int    `json:"row"`
	Kind   string `json:"kind"`
	Code   string `json:"code"`
	Name   string `json:"name"`
	Action string `json:"action"` // insert | update | duplicate | error
	Error  string `json:"error,omitempty"`
}

type CSVImportResult struct {
	DryRun      bool                 `json:"dry_run"`
	TotalRows   int                  `json:"total_rows"`
	InsertCount int                  `json:"insert_count"`
	UpdateCount int                  `json:"update_count"`
	SkipCount   int                  `json:"skip_count"`
	ErrorCount  int                  `json:"error_count"`
	Rows        []CSVImportRowResult `json:"rows"`
}
