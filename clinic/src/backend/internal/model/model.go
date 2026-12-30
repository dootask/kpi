package model

// Effective role permissions:
// - admin: full operational + clinical + export + config
// - doctor: operational + clinical_read + clinical_write + sign/amend
// - nurse: operational + clinical_read + vitals/triage
// - frontdesk: operational ONLY (appointments, slots, checkins, queue, billing_status_ref); NO clinical_read
// - patient_self: anonymous/self-service restricted view

type Permissions struct {
	OperationalWrite bool `json:"operational_write"`
	ClinicalRead     bool `json:"clinical_read"`
	ClinicalWrite    bool `json:"clinical_write"`
	ClinicalSign     bool `json:"clinical_sign"`
	ClinicalExport   bool `json:"clinical_export"`
	ManageConfig     bool `json:"manage_config"`
	ManageConsents   bool `json:"manage_consents"`
}

type User struct {
	ID             int64       `json:"id"`
	Nickname       string      `json:"nickname"`
	Email          string      `json:"email"`
	Avatar         string      `json:"avatar"`
	Profession     string      `json:"profession"`
	DepartmentIDs  []int       `json:"department_ids"`
	DepartmentName string      `json:"department_name"`
	IsSystemAdmin  bool        `json:"is_system_admin"`
	IsAdmin        bool        `json:"is_admin"`
	Role           string      `json:"role"`
	AssignedRole   string      `json:"assigned_role"`
	Permissions    Permissions `json:"permissions"`
	ProviderID     string      `json:"provider_id,omitempty"`
	Token          string      `json:"-"`
}

type Provider struct {
	ID                 string `json:"id"`
	ProviderCode       string `json:"provider_code"`
	UserID             int64  `json:"user_id"`
	Name               string `json:"name"`
	Title              string `json:"title"`
	Department         string `json:"department"`
	LicenseNo          string `json:"license_no"`
	LicenseValidUntil  string `json:"license_valid_until"`
	Role               string `json:"role"`
	DefaultInitialMin  int    `json:"default_initial_min"`
	DefaultFollowupMin int    `json:"default_followup_min"`
	LateGraceMin       int    `json:"late_grace_min"`
	CancelPolicyHours  int    `json:"cancel_policy_hours"`
	RoomLabel          string `json:"room_label"`
	Status             string `json:"status"`
	Version            int    `json:"version"`
	CreatedAt          string `json:"created_at"`
	UpdatedAt          string `json:"updated_at"`
}

type Slot struct {
	ID           string `json:"id"`
	ProviderID   string `json:"provider_id"`
	ProviderName string `json:"provider_name,omitempty"`
	Department   string `json:"department"`
	RoomLabel    string `json:"room_label,omitempty"`
	SlotDate     string `json:"slot_date"`
	StartTime    string `json:"start_time"`
	EndTime      string `json:"end_time"`
	VisitType    string `json:"visit_type"`
	Capacity     int    `json:"capacity"`
	Booked       int    `json:"booked"`
	Held         int    `json:"held"`
	Available    int    `json:"available"`
	Status       string `json:"status"`
	Version      int    `json:"version"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type Patient struct {
	ID              string   `json:"id"`
	PatientCode     string   `json:"patient_code"`
	FullName        string   `json:"full_name,omitempty"`
	MaskedName      string   `json:"masked_name"`
	Gender          string   `json:"gender"`
	BirthDate       string   `json:"birth_date,omitempty"`
	PhoneLast4      string   `json:"phone_last4"`
	PhoneMasked     string   `json:"phone_masked"`
	IDDocMasked     string   `json:"id_doc_masked,omitempty"`
	AllergySummary  string   `json:"allergy_summary,omitempty"` // clinical-gated
	Tags            []string `json:"tags"`
	ConsentStatus   string   `json:"consent_status"`
	ExternalSource  string   `json:"external_source,omitempty"`
	ExternalID      string   `json:"external_id,omitempty"`
	ExternalVersion string   `json:"external_version,omitempty"`
	Version         int      `json:"version"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`
}

type Consent struct {
	ID           string `json:"id"`
	PatientID    string `json:"patient_id"`
	PatientCode  string `json:"patient_code,omitempty"`
	ConsentType  string `json:"consent_type"`
	Status       string `json:"status"`
	ScopeDesc    string `json:"scope_desc"`
	GrantedAt    string `json:"granted_at"`
	RevokedAt    string `json:"revoked_at,omitempty"`
	RevokeReason string `json:"revoke_reason,omitempty"`
	ActorID      int64  `json:"actor_id"`
	ActorName    string `json:"actor_name"`
	Version      int    `json:"version"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type Appointment struct {
	ID                 string `json:"id"`
	AppointmentNo      string `json:"appointment_no"`
	PatientID          string `json:"patient_id"`
	PatientCode        string `json:"patient_code,omitempty"`
	PatientName        string `json:"patient_name,omitempty"`
	PatientMaskedName  string `json:"patient_masked_name,omitempty"`
	PatientPhoneLast4  string `json:"patient_phone_last4,omitempty"`
	ProviderID         string `json:"provider_id"`
	ProviderName       string `json:"provider_name,omitempty"`
	SlotID             string `json:"slot_id"`
	Department         string `json:"department"`
	RoomLabel          string `json:"room_label,omitempty"`
	VisitType          string `json:"visit_type"`
	ScheduledDate      string `json:"scheduled_date"`
	ScheduledStart     string `json:"scheduled_start"`
	ScheduledEnd       string `json:"scheduled_end"`
	Status             string `json:"status"`
	BillingStatusRef   string `json:"billing_status_ref"`
	BillingExternalRef string `json:"billing_external_ref,omitempty"`
	RescheduledFromID  string `json:"rescheduled_from_id,omitempty"`
	CancelReason       string `json:"cancel_reason,omitempty"`
	PolicyPenaltyFlag  bool   `json:"policy_penalty_flag"`
	NotesOperational   string `json:"notes_operational,omitempty"`
	CheckinID          string `json:"checkin_id,omitempty"`
	QueueTicket        string `json:"queue_ticket,omitempty"`
	EncounterID        string `json:"encounter_id,omitempty"`
	EncounterStatus    string `json:"encounter_status,omitempty"`
	Version            int    `json:"version"`
	CreatedBy          int64  `json:"created_by"`
	CreatedAt          string `json:"created_at"`
	UpdatedAt          string `json:"updated_at"`
}

type Checkin struct {
	ID                    string `json:"id"`
	AppointmentID         string `json:"appointment_id"`
	AppointmentNo         string `json:"appointment_no,omitempty"`
	PatientID             string `json:"patient_id"`
	PatientCode           string `json:"patient_code,omitempty"`
	PatientMaskedName     string `json:"patient_masked_name,omitempty"`
	ProviderID            string `json:"provider_id"`
	ProviderName          string `json:"provider_name,omitempty"`
	Department            string `json:"department"`
	RoomLabel             string `json:"room_label,omitempty"`
	QueueTicket           string `json:"queue_ticket"`
	QueueStatus           string `json:"queue_status"`
	TriageLevel           string `json:"triage_level"`
	TriageNote            string `json:"triage_note,omitempty"`
	CheckedInAt           string `json:"checked_in_at"`
	FirstCalledAt         string `json:"first_called_at,omitempty"`
	LastCalledAt          string `json:"last_called_at,omitempty"`
	ConsultationStartedAt string `json:"consultation_started_at,omitempty"`
	CompletedAt           string `json:"completed_at,omitempty"`
	PassCount             int    `json:"pass_count"`
	RequeueReason         string `json:"requeue_reason,omitempty"`
	WaitMinutes           int    `json:"wait_minutes"`
	EncounterID           string `json:"encounter_id,omitempty"`
	Version               int    `json:"version"`
	CreatedAt             string `json:"created_at"`
	UpdatedAt             string `json:"updated_at"`
}

type QueueCall struct {
	ID                string `json:"id"`
	CheckinID         string `json:"checkin_id"`
	AppointmentID     string `json:"appointment_id"`
	QueueTicket       string `json:"queue_ticket"`
	Action            string `json:"action"`
	RoomLabel         string `json:"room_label"`
	Reason            string `json:"reason"`
	WaitSecondsAtCall int    `json:"wait_seconds_at_event"`
	ActorID           int64  `json:"actor_id"`
	ActorName         string `json:"actor_name"`
	CreatedAt         string `json:"created_at"`
}

// WaitingScreenItem strictly omits patient name, patient code, and clinical condition.
type WaitingScreenItem struct {
	QueueTicket string `json:"queue_ticket"`
	Department  string `json:"department"`
	RoomLabel   string `json:"room_label"`
	QueueStatus string `json:"queue_status"`
	TriageLevel string `json:"triage_level"`
	WaitMinutes int    `json:"wait_minutes"`
	CalledAt    string `json:"called_at,omitempty"`
}

type WaitingScreenPayload struct {
	ClinicName  string              `json:"clinic_name"`
	Department  string              `json:"department"`
	Timezone    string              `json:"timezone"`
	GeneratedAt string              `json:"generated_at"`
	NowServing  []WaitingScreenItem `json:"now_serving"`
	Waiting     []WaitingScreenItem `json:"waiting"`
	Passed      []WaitingScreenItem `json:"passed"`
}

type KioskToken struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Department  string `json:"department"`
	TokenPreview string `json:"token_preview"`
	RawToken    string `json:"raw_token,omitempty"`
	ExpiresAt   string `json:"expires_at"`
	RevokedAt   string `json:"revoked_at,omitempty"`
	CreatedBy   int64  `json:"created_by"`
	CreatedName string `json:"created_by_name"`
	CreatedAt   string `json:"created_at"`
}

type Encounter struct {
	ID                 string         `json:"id"`
	EncounterNo        string         `json:"encounter_no"`
	AppointmentID      string         `json:"appointment_id"`
	AppointmentNo      string         `json:"appointment_no,omitempty"`
	CheckinID          string         `json:"checkin_id,omitempty"`
	QueueTicket        string         `json:"queue_ticket,omitempty"`
	PatientID          string         `json:"patient_id"`
	PatientCode        string         `json:"patient_code,omitempty"`
	PatientName        string         `json:"patient_name,omitempty"`
	PatientMaskedName  string         `json:"patient_masked_name,omitempty"`
	ProviderID         string         `json:"provider_id"`
	ProviderName       string         `json:"provider_name,omitempty"`
	Department         string         `json:"department"`
	Status             string         `json:"status"`
	BillingStatusRef   string         `json:"billing_status_ref"`
	BillingExternalRef string         `json:"billing_external_ref,omitempty"`
	SignedBy           int64          `json:"signed_by,omitempty"`
	SignedByName       string         `json:"signed_by_name,omitempty"`
	SignedAt           string         `json:"signed_at,omitempty"`
	CurrentVersion     int            `json:"current_version"`
	ClinicalRestricted bool           `json:"clinical_restricted,omitempty"`
	LatestNote         *ClinicalNote  `json:"latest_note,omitempty"`
	Notes              []ClinicalNote `json:"notes,omitempty"`
	Vitals             []Vital        `json:"vitals,omitempty"`
	Followups          []Followup     `json:"followups,omitempty"`
	Attachments        []Attachment   `json:"attachments,omitempty"`
	CreatedAt          string         `json:"created_at"`
	UpdatedAt          string         `json:"updated_at"`
}

type ClinicalNote struct {
	ID                   string `json:"id"`
	EncounterID          string `json:"encounter_id"`
	VersionNo            int    `json:"version_no"`
	NoteType             string `json:"note_type"`
	ParentVersionID      string `json:"parent_version_id,omitempty"`
	AmendmentReason      string `json:"amendment_reason,omitempty"`
	ChiefComplaint       string `json:"chief_complaint"`
	HistoryPresentIllness string `json:"history_present_illness"`
	PhysicalExam         string `json:"physical_exam"`
	Diagnosis            string `json:"diagnosis"`
	ProcedureDisposition string `json:"procedure_disposition"`
	FollowupAdvice       string `json:"followup_advice"`
	FollowupDays         int    `json:"followup_days"`
	IsSigned             bool   `json:"is_signed"`
	AuthorID             int64  `json:"author_id"`
	AuthorName           string `json:"author_name"`
	CreatedAt            string `json:"created_at"`
	UpdatedAt            string `json:"updated_at"`
}

type Vital struct {
	ID              string   `json:"id"`
	EncounterID     string   `json:"encounter_id"`
	PatientID       string   `json:"patient_id"`
	TemperatureC    *float64 `json:"temperature_c,omitempty"`
	SystolicBP      *int     `json:"systolic_bp,omitempty"`
	DiastolicBP     *int     `json:"diastolic_bp,omitempty"`
	HeartRate       *int     `json:"heart_rate,omitempty"`
	RespiratoryRate *int     `json:"respiratory_rate,omitempty"`
	SpO2            *int     `json:"spo2,omitempty"`
	WeightKg        *float64 `json:"weight_kg,omitempty"`
	HeightCm        *float64 `json:"height_cm,omitempty"`
	RecordedBy      int64    `json:"recorded_by"`
	RecordedByName  string   `json:"recorded_by_name"`
	RecordedAt      string   `json:"recorded_at"`
}

type Followup struct {
	ID                string `json:"id"`
	EncounterID       string `json:"encounter_id,omitempty"`
	EncounterNo       string `json:"encounter_no,omitempty"`
	PatientID         string `json:"patient_id"`
	PatientCode       string `json:"patient_code,omitempty"`
	PatientMaskedName string `json:"patient_masked_name,omitempty"`
	ProviderID        string `json:"provider_id"`
	ProviderName      string `json:"provider_name,omitempty"`
	Department        string `json:"department,omitempty"`
	DueDate           string `json:"due_date"`
	Channel           string `json:"channel"`
	Status            string `json:"status"`
	ReminderNote      string `json:"reminder_note"`
	OutboxEventID     string `json:"outbox_event_id,omitempty"`
	OutboxStatus      string `json:"outbox_status,omitempty"`
	CreatedBy         int64  `json:"created_by"`
	CreatedAt         string `json:"created_at"`
	UpdatedAt         string `json:"updated_at"`
}

type Attachment struct {
	ID             string `json:"id"`
	FileKey        string `json:"file_key"`
	SHA256         string `json:"sha256"`
	PatientID      string `json:"patient_id"`
	PatientCode    string `json:"patient_code,omitempty"`
	EncounterID    string `json:"encounter_id,omitempty"`
	Filename       string `json:"filename"`
	ContentType    string `json:"content_type"`
	SizeBytes      int64  `json:"size_bytes"`
	Sensitivity    string `json:"sensitivity"`
	UploadedBy     int64  `json:"uploaded_by"`
	UploadedByName string `json:"uploaded_by_name"`
	CreatedAt      string `json:"created_at"`
}

type OutboxEvent struct {
	ID           string `json:"id"`
	EventType    string `json:"event_type"`
	DedupKey     string `json:"dedup_key"`
	Channel      string `json:"channel"`
	RecipientKey string `json:"recipient_key"`
	PayloadJSON  string `json:"payload_json"`
	Status       string `json:"status"`
	Attempts     int    `json:"attempts"`
	LastError    string `json:"last_error,omitempty"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type AuditEvent struct {
	ID         string `json:"id"`
	EntityType string `json:"entity_type"`
	EntityID   string `json:"entity_id"`
	Action     string `json:"action"`
	ActorID    int64  `json:"actor_id"`
	ActorName  string `json:"actor_name"`
	ActorRole  string `json:"actor_role"`
	BeforeJSON string `json:"before_json,omitempty"`
	AfterJSON  string `json:"after_json,omitempty"`
	Reason     string `json:"reason,omitempty"`
	RequestID  string `json:"request_id,omitempty"`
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

type StaffRole struct {
	UserID            int64  `json:"user_id"`
	DisplayName       string `json:"display_name"`
	Role              string `json:"role"`
	CanExportClinical bool   `json:"can_export_clinical"`
	ProviderID        string `json:"provider_id,omitempty"`
	UpdatedBy         int64  `json:"updated_by"`
	UpdatedAt         string `json:"updated_at"`
}

type ProviderWorkload struct {
	ProviderID     string  `json:"provider_id"`
	ProviderName   string  `json:"provider_name"`
	Department     string  `json:"department"`
	TotalSlots     int     `json:"total_slots"`
	BookedSlots    int     `json:"booked_slots"`
	CompletedCount int     `json:"completed_count"`
	NoShowCount    int     `json:"no_show_count"`
	UtilizationPct float64 `json:"utilization_pct"`
}

type OperationsMetrics struct {
	ClinicName             string             `json:"clinic_name"`
	Timezone               string             `json:"timezone"`
	DateFrom               string             `json:"date_from"`
	DateTo                 string             `json:"date_to"`
	DenominatorNote        string             `json:"denominator_note"`
	TotalCapacity          int                `json:"total_capacity"`
	TotalBooked            int                `json:"total_booked"`
	TotalHeld              int                `json:"total_held"`
	TotalAvailable         int                `json:"total_available"`
	SlotUtilizationPct     float64            `json:"slot_utilization_pct"`
	AvgWaitMinutes         float64            `json:"avg_wait_minutes"`
	WaitingNowCount        int                `json:"waiting_now_count"`
	InConsultationCount    int                `json:"in_consultation_count"`
	TotalAppointments      int                `json:"total_appointments"`
	CompletedAppointments  int                `json:"completed_appointments"`
	CancelledAppointments  int                `json:"cancelled_appointments"`
	NoShowAppointments     int                `json:"no_show_appointments"`
	NoShowRatePct          float64            `json:"no_show_rate_pct"`
	TotalFollowups         int                `json:"total_followups"`
	CompletedFollowups     int                `json:"completed_followups"`
	FollowupConversionPct  float64            `json:"followup_conversion_pct"`
	FailedOutboxCount      int                `json:"failed_outbox_count"`
	SignedEncountersCount  int                `json:"signed_encounters_count"`
	AmendedEncountersCount int                `json:"amended_encounters_count"`
	ProviderWorkloads      []ProviderWorkload `json:"provider_workloads"`
}

type CSVPreviewRow struct {
	LineNumber int               `json:"line_number"`
	Valid      bool              `json:"valid"`
	Errors     []string          `json:"errors,omitempty"`
	Fields     map[string]string `json:"fields"`
}

type CSVPreviewResult struct {
	Kind       string          `json:"kind"`
	TotalRows  int             `json:"total_rows"`
	ValidRows  int             `json:"valid_rows"`
	ErrorRows  int             `json:"error_rows"`
	Rows       []CSVPreviewRow `json:"rows"`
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
