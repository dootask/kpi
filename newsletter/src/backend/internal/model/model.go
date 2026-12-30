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
	IsSystemAdmin  bool     `json:"is_system_admin"`
	IsAdmin        bool     `json:"is_admin"`
	Roles          []string `json:"roles"`
	IsAI           bool     `json:"is_ai"`
	Token          string   `json:"-"`
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type Subscriber struct {
	ID                string            `json:"id"`
	EmailMasked       string            `json:"email_masked"`
	EmailOriginal     string            `json:"email_original,omitempty"`
	EmailKey          string            `json:"email_key,omitempty"`
	DisplayName       string            `json:"display_name"`
	Locale            string            `json:"locale"`
	Status            string            `json:"status"` // pending | active | unsubscribed | suppressed | quarantined
	ConsentGeneration int               `json:"consent_generation"`
	PolicyVersion     string            `json:"policy_version"`
	Source            string            `json:"source"`
	ProofRef          string            `json:"proof_ref"`
	QuarantineReason  string            `json:"quarantine_reason,omitempty"`
	Preferences       map[string]any    `json:"preferences"`
	Lists             []string          `json:"lists"`
	Tags              []string          `json:"tags"`
	SuppressedReasons []string          `json:"suppressed_reasons"`
	AllowedActions    []string          `json:"allowed_actions"`
	RowVersion        int               `json:"version"`
	CreatedAt         string            `json:"created_at"`
	UpdatedAt         string            `json:"updated_at"`
}

type ConsentEvent struct {
	ID            string `json:"id"`
	SubscriberID  string `json:"subscriber_id"`
	Generation    int    `json:"generation"`
	Kind          string `json:"kind"` // subscribe_requested | confirmed | imported_verified | imported_quarantined | unsubscribed | resubscribe_requested | suppressed_hard_bounce | suppressed_complaint | privacy_deleted
	PolicyVersion string `json:"policy_version"`
	Source        string `json:"source"`
	ProofRef      string `json:"proof_ref"`
	ActorID       int64  `json:"actor_id"`
	OccurredAt    string `json:"occurred_at"`
}

type MailingList struct {
	ID          string `json:"id"`
	Code        string `json:"code"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Status      string `json:"status"`
	MemberCount int    `json:"member_count"`
	RowVersion  int    `json:"version"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type Tag struct {
	ID         string `json:"id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	Color      string `json:"color"`
	RowVersion int    `json:"version"`
	CreatedAt  string `json:"created_at"`
}

type SegmentRule struct {
	ListCodes []string `json:"list_codes,omitempty"`
	TagCodes  []string `json:"tag_codes,omitempty"`
	Locales   []string `json:"locales,omitempty"`
	Sources   []string `json:"sources,omitempty"`
}

type Segment struct {
	ID          string      `json:"id"`
	Code        string      `json:"code"`
	Name        string      `json:"name"`
	Rule        SegmentRule `json:"rule"`
	VersionNo   int         `json:"version_no"`
	Status      string      `json:"status"`
	CreatedBy   int64       `json:"created_by"`
	RowVersion  int         `json:"version"`
	CreatedAt   string      `json:"created_at"`
	UpdatedAt   string      `json:"updated_at"`
}

type SegmentPreview struct {
	TotalMatched       int            `json:"total_matched"`
	EligibleCount      int            `json:"eligible_count"`
	ExcludedCounts     map[string]int `json:"excluded_counts"` // unconfirmed, unsubscribed, suppressed, quarantined, rule_mismatch
	SampleSubscribers  []Subscriber   `json:"sample_subscribers"`
	AsOf               string         `json:"as_of"`
}

type SuppressionEntry struct {
	ID          string `json:"id"`
	EmailMasked string `json:"email_masked"`
	EmailKey    string `json:"email_key,omitempty"`
	EmailDigest string `json:"email_digest"`
	Reason      string `json:"reason"` // unsubscribed | hard_bounce | complaint | manual
	SourceEvent string `json:"source_event"`
	Note        string `json:"note"`
	Active      bool   `json:"active"`
	ReviewedBy  int64  `json:"reviewed_by"`
	RowVersion  int    `json:"version"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type SenderIdentity struct {
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Address            string `json:"address"`
	ReplyTo            string `json:"reply_to"`
	UnsubscribeURL     string `json:"unsubscribe_url"`
	VerificationStatus string `json:"verification_status"` // unverified | verified | warning
	SPFHint            string `json:"spf_hint"`
	DKIMHint           string `json:"dkim_hint"`
	DMARCHint          string `json:"dmarc_hint"`
	RowVersion         int    `json:"version"`
	CreatedAt          string `json:"created_at"`
	UpdatedAt          string `json:"updated_at"`
}

type SMTPChannel struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	Mode             string `json:"mode"` // local_mock | smtp
	Host             string `json:"host"`
	Port             int    `json:"port"`
	TLSMode          string `json:"tls_mode"` // starttls | implicit_tls | none
	Username         string `json:"username"`
	HasCredentials   bool   `json:"has_credentials"`
	CredentialMasked string `json:"credential_masked"`
	RateLimitPerMin  int    `json:"rate_limit_per_min"`
	Status           string `json:"status"` // active | unconfigured | disabled
	LastTestedAt     string `json:"last_tested_at,omitempty"`
	LastTestResult   string `json:"last_test_result,omitempty"`
	RowVersion       int    `json:"version"`
	CreatedAt        string `json:"created_at"`
	UpdatedAt        string `json:"updated_at"`
}

type CampaignVersion struct {
	ID             string            `json:"id"`
	CampaignID     string            `json:"campaign_id"`
	VersionNo      int               `json:"version_no"`
	Subject        string            `json:"subject"`
	PreviewText    string            `json:"preview_text"`
	HTML           string            `json:"html"`
	TextBody       string            `json:"text"`
	VariableSchema map[string]string `json:"variable_schema"`
	Status         string            `json:"status"` // draft | in_review | approved | frozen | superseded
	AuthorID       int64             `json:"author_id"`
	RowVersion     int               `json:"version"`
	CreatedAt      string            `json:"created_at"`
	UpdatedAt      string            `json:"updated_at"`
}

type Campaign struct {
	ID                  string           `json:"id"`
	Code                string           `json:"code"`
	Title               string           `json:"title"`
	SenderIdentityID    string           `json:"sender_identity_id"`
	SenderAddress       string           `json:"sender_address,omitempty"`
	SMTPChannelID       string           `json:"smtp_channel_id"`
	SMTPChannelMode     string           `json:"smtp_channel_mode,omitempty"`
	SegmentID           string           `json:"segment_id"`
	SegmentName         string           `json:"segment_name,omitempty"`
	SegmentVersion      int              `json:"segment_version"`
	CurrentVersionNo    int              `json:"current_version_no"`
	FrozenVersionNo     int              `json:"frozen_version_no"`
	ScheduleAt          string           `json:"schedule_at"`
	Timezone            string           `json:"timezone"`
	RateLimitPerMin     int              `json:"rate_limit_per_min"`
	TrackingEnabled     bool             `json:"tracking_enabled"`
	TrackingDisclosure  string           `json:"tracking_disclosure"`
	Status              string           `json:"status"` // draft | in_review | approved | scheduled | sending | paused | completed | cancelled
	AuthorID            int64            `json:"author_id"`
	AuthorName          string           `json:"author_name"`
	ReviewerID          int64            `json:"reviewer_id"`
	ReviewerName        string           `json:"reviewer_name"`
	ApprovedBy          int64            `json:"approved_by"`
	ApprovedAt          string           `json:"approved_at,omitempty"`
	FrozenEligibleCount int              `json:"frozen_eligible_count"`
	FrozenExcludedCount int              `json:"frozen_excluded_count"`
	CurrentVersion      *CampaignVersion `json:"current_version,omitempty"`
	Versions            []CampaignVersion `json:"versions,omitempty"`
	AllowedActions      []string         `json:"allowed_actions"`
	RowVersion          int              `json:"version"`
	CreatedAt           string           `json:"created_at"`
	UpdatedAt           string           `json:"updated_at"`
}

type Delivery struct {
	ID                string        `json:"id"`
	CampaignID        string        `json:"campaign_id"`
	SubscriberID      string        `json:"subscriber_id"`
	EmailMasked       string        `json:"email_masked"`
	EmailOriginal     string        `json:"email_original,omitempty"`
	DisplayName       string        `json:"display_name"`
	ContentVersion    int           `json:"content_version"`
	ConsentGeneration int           `json:"consent_generation"`
	Status            string        `json:"status"` // queued | leased | submitted_to_relay | delivered | failed | uncertain | suppressed | cancelled
	AttemptCount      int           `json:"attempt_count"`
	MessageID         string        `json:"message_id"`
	LastSMTPCode      int           `json:"last_smtp_code"`
	LastError         string        `json:"last_error,omitempty"`
	UncertainReason   string        `json:"uncertain_reason,omitempty"`
	RetryApprovedBy   int64         `json:"retry_approved_by,omitempty"`
	RetryReason       string        `json:"retry_reason,omitempty"`
	QueuedAt          string        `json:"queued_at"`
	UpdatedAt         string        `json:"updated_at"`
	RowVersion        int           `json:"version"`
	Attempts          []SendAttempt `json:"attempts,omitempty"`
	Events            []DeliveryEvent `json:"events,omitempty"`
}

type SendAttempt struct {
	ID         string `json:"id"`
	DeliveryID string `json:"delivery_id"`
	Phase      string `json:"phase"` // connect | rcpt | data | post_data | runtime_check | retry
	SMTPCode   int    `json:"smtp_code"`
	Result     string `json:"result"` // ok | soft_fail | hard_fail | timeout_uncertain | suppressed
	Detail     string `json:"detail"`
	StartedAt  string `json:"started_at"`
	FinishedAt string `json:"finished_at"`
}

type DeliveryEvent struct {
	ID                string         `json:"id"`
	DeliveryID        string         `json:"delivery_id"`
	SourceEventKey    string         `json:"source_event_key"`
	Kind              string         `json:"kind"` // delivered | hard_bounce | soft_bounce | complaint | unsubscribed_in_flight | open | click
	Detail            map[string]any `json:"detail"`
	IsMachinePrefetch bool           `json:"is_machine_prefetch"`
	OccurredAt        string         `json:"occurred_at"`
}

type CampaignMetrics struct {
	CampaignID              string `json:"campaign_id"`
	CampaignCode            string `json:"campaign_code"`
	CampaignStatus          string `json:"campaign_status"`
	FrozenEligibleBaseline  int    `json:"frozen_eligible_baseline"`
	FrozenExcludedCount     int    `json:"frozen_excluded_count"`
	QueuedCount             int    `json:"queued_count"`
	LeasedCount             int    `json:"leased_count"`
	SubmittedToRelayCount   int    `json:"submitted_to_relay_count"`
	DeliveredCount          int    `json:"delivered_count"`
	FailedCount             int    `json:"failed_count"`
	UncertainCount          int    `json:"uncertain_count"`
	SuppressedCount         int    `json:"suppressed_count"`
	CancelledCount          int    `json:"cancelled_count"`
	HardBounceCount         int    `json:"hard_bounce_count"`
	SoftBounceCount         int    `json:"soft_bounce_count"`
	ComplaintCount          int    `json:"complaint_count"`
	UnsubscribedCount       int    `json:"unsubscribed_count"`
	EMLExportCount          int    `json:"eml_export_count"`
	TrackingEnabled         bool   `json:"tracking_enabled"`
	TrackingDisclosure      string `json:"tracking_disclosure"`
	RawOpenEvents           int    `json:"raw_open_events"`
	MachinePrefetchOpens    int    `json:"machine_prefetch_opens"`
	RawClickEvents          int    `json:"raw_click_events"`
	MachinePrefetchClicks   int    `json:"machine_prefetch_clicks"`
	HonestNotes             []string `json:"honest_notes"`
	AsOf                    string `json:"as_of"`
}

type SimulatedInboxItem struct {
	ID                 string            `json:"id"`
	CampaignID         string            `json:"campaign_id"`
	DeliveryID         string            `json:"delivery_id"`
	RecipientEmail     string            `json:"recipient_email"`
	Subject            string            `json:"subject"`
	HTMLBody           string            `json:"html_body"`
	TextBody           string            `json:"text_body"`
	EMLContent         string            `json:"eml_content,omitempty"`
	MessageID          string            `json:"message_id"`
	ListUnsubscribeURL string            `json:"list_unsubscribe_url"`
	Headers            map[string]string `json:"headers"`
	Kind               string            `json:"kind"` // delivery | test | eml_preview | confirmation
	CreatedAt          string            `json:"created_at"`
}

type ImportPreviewRow struct {
	RowNumber int      `json:"row_number"`
	Email     string   `json:"email"`
	EmailKey  string   `json:"email_key"`
	Name      string   `json:"display_name"`
	Locale    string   `json:"locale"`
	Lists     []string `json:"lists"`
	Source    string   `json:"source"`
	ProofRef  string   `json:"proof_ref"`
	Action    string   `json:"action"` // create_active | quarantine | skip_suppressed | skip_unsubscribed | update_metadata | invalid
	Issues    []string `json:"issues"`
}

type ImportRun struct {
	ID             string             `json:"id"`
	Kind           string             `json:"kind"`
	Status         string             `json:"status"` // previewed | committed | failed
	SourceName     string             `json:"source_name"`
	PolicyVersion  string             `json:"policy_version"`
	TotalRows      int                `json:"total_rows"`
	ValidRows      int                `json:"valid_rows"`
	QuarantineRows int                `json:"quarantine_rows"`
	SkippedRows    int                `json:"skipped_rows"`
	ErrorRows      int                `json:"error_rows"`
	Rows           []ImportPreviewRow `json:"rows,omitempty"`
	CreatedBy      int64              `json:"created_by"`
	CreatedAt      string             `json:"created_at"`
	CommittedAt    string             `json:"committed_at,omitempty"`
}

type AuditEvent struct {
	ID         string         `json:"id"`
	ActorID    int64          `json:"actor_id"`
	ActorName  string         `json:"actor_name"`
	Action     string         `json:"action"`
	TargetKind string         `json:"target_kind"`
	TargetID   string         `json:"target_id"`
	Reason     string         `json:"reason,omitempty"`
	Source     string         `json:"source"`
	RequestID  string         `json:"request_id"`
	Before     map[string]any `json:"before,omitempty"`
	After      map[string]any `json:"after,omitempty"`
	OccurredAt string         `json:"occurred_at"`
}

type Job struct {
	ID          string         `json:"id"`
	Kind        string         `json:"kind"`
	TargetID    string         `json:"target_id"`
	Status      string         `json:"status"`
	Attempts    int            `json:"attempts"`
	LastError   string         `json:"last_error,omitempty"`
	Payload     map[string]any `json:"payload,omitempty"`
	CreatedAt   string         `json:"created_at"`
	UpdatedAt   string         `json:"updated_at"`
}

type Template struct {
	ID          string            `json:"id"`
	Code        string            `json:"code"`
	Name        string            `json:"name"`
	Description string            `json:"description"`
	Versions    []TemplateVersion `json:"versions,omitempty"`
	CreatedAt   string            `json:"created_at"`
}

type TemplateVersion struct {
	ID         string `json:"id"`
	TemplateID string `json:"template_id"`
	VersionNo  int    `json:"version_no"`
	Subject    string `json:"subject"`
	HTML       string `json:"html"`
	TextBody   string `json:"text"`
	CreatedAt  string `json:"created_at"`
}

type DashboardSummary struct {
	PublicationName       string `json:"publication_name"`
	TotalSubscribers      int    `json:"total_subscribers"`
	ActiveSubscribers     int    `json:"active_subscribers"`
	PendingSubscribers    int    `json:"pending_subscribers"`
	QuarantinedSubscribers int   `json:"quarantined_subscribers"`
	SuppressedCount       int    `json:"suppressed_count"`
	TotalCampaigns        int    `json:"total_campaigns"`
	ScheduledCampaigns    int    `json:"scheduled_campaigns"`
	UncertainDeliveries   int    `json:"uncertain_deliveries"`
	SimulatedInboxCount   int    `json:"simulated_inbox_count"`
	HasExternalSMTP       bool   `json:"has_external_smtp"`
	DefaultTimezone       string `json:"default_timezone"`
	AsOf                  string `json:"as_of"`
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
