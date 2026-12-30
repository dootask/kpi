export interface Permissions {
  operational_write: boolean
  clinical_read: boolean
  clinical_write: boolean
  clinical_sign: boolean
  clinical_export: boolean
  manage_config: boolean
  manage_consents: boolean
}

export interface CurrentUser {
  id: number
  nickname: string
  email: string
  avatar: string
  profession: string
  department_ids: number[]
  department_name: string
  is_system_admin: boolean
  is_admin: boolean
  role: string
  assigned_role: string
  permissions: Permissions
  provider_id?: string
}

export interface ClinicConfig {
  clinic_name: string
  timezone: string
  max_upload_mb: number
  today: string
  version: string
}

export interface MeResponse {
  user: CurrentUser
  config: ClinicConfig
}

export interface Provider {
  id: string
  provider_code: string
  user_id: number
  name: string
  title: string
  department: string
  license_no: string
  license_valid_until: string
  role: string
  default_initial_min: number
  default_followup_min: number
  late_grace_min: number
  cancel_policy_hours: number
  room_label: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export interface Slot {
  id: string
  provider_id: string
  provider_name?: string
  department: string
  room_label?: string
  slot_date: string
  start_time: string
  end_time: string
  visit_type: string
  capacity: number
  booked: number
  held: number
  available: number
  status: string
  version: number
  created_at: string
  updated_at: string
}

export interface Patient {
  id: string
  patient_code: string
  full_name?: string
  masked_name: string
  gender: string
  birth_date?: string
  phone_last4: string
  phone_masked: string
  id_doc_masked?: string
  allergy_summary?: string
  tags: string[]
  consent_status: string
  external_source?: string
  external_id?: string
  external_version?: string
  version: number
  created_at: string
  updated_at: string
}

export interface Consent {
  id: string
  patient_id: string
  patient_code?: string
  consent_type: string
  status: string
  scope_desc: string
  granted_at: string
  revoked_at?: string
  revoke_reason?: string
  actor_id: number
  actor_name: string
  version: number
  created_at: string
  updated_at: string
}

export interface Appointment {
  id: string
  appointment_no: string
  patient_id: string
  patient_code?: string
  patient_name?: string
  patient_masked_name?: string
  patient_phone_last4?: string
  provider_id: string
  provider_name?: string
  slot_id: string
  department: string
  room_label?: string
  visit_type: string
  scheduled_date: string
  scheduled_start: string
  scheduled_end: string
  status: string
  billing_status_ref: string
  billing_external_ref?: string
  rescheduled_from_id?: string
  cancel_reason?: string
  policy_penalty_flag: boolean
  notes_operational?: string
  checkin_id?: string
  queue_ticket?: string
  encounter_id?: string
  encounter_status?: string
  version: number
  created_by: number
  created_at: string
  updated_at: string
}

export interface Checkin {
  id: string
  appointment_id: string
  appointment_no?: string
  patient_id: string
  patient_code?: string
  patient_masked_name?: string
  provider_id: string
  provider_name?: string
  department: string
  room_label?: string
  queue_ticket: string
  queue_status: string
  triage_level: string
  triage_note?: string
  checked_in_at: string
  first_called_at?: string
  last_called_at?: string
  consultation_started_at?: string
  completed_at?: string
  pass_count: number
  requeue_reason?: string
  wait_minutes: number
  encounter_id?: string
  version: number
  created_at: string
  updated_at: string
}

export interface WaitingScreenItem {
  queue_ticket: string
  department: string
  room_label: string
  queue_status: string
  triage_level: string
  wait_minutes: number
  called_at?: string
}

export interface WaitingScreenPayload {
  clinic_name: string
  department: string
  timezone: string
  generated_at: string
  now_serving: WaitingScreenItem[]
  waiting: WaitingScreenItem[]
  passed: WaitingScreenItem[]
}

export interface KioskToken {
  id: string
  name: string
  department: string
  token_preview: string
  raw_token?: string
  expires_at: string
  revoked_at?: string
  created_by: number
  created_by_name: string
  created_at: string
}

export interface ClinicalNote {
  id: string
  encounter_id: string
  version_no: number
  note_type: string
  parent_version_id?: string
  amendment_reason?: string
  chief_complaint: string
  history_present_illness: string
  physical_exam: string
  diagnosis: string
  procedure_disposition: string
  followup_advice: string
  followup_days: number
  is_signed: boolean
  author_id: number
  author_name: string
  created_at: string
  updated_at: string
}

export interface Vital {
  id: string
  encounter_id: string
  patient_id: string
  temperature_c?: number | null
  systolic_bp?: number | null
  diastolic_bp?: number | null
  heart_rate?: number | null
  respiratory_rate?: number | null
  spo2?: number | null
  weight_kg?: number | null
  height_cm?: number | null
  recorded_by: number
  recorded_by_name: string
  recorded_at: string
}

export interface Followup {
  id: string
  encounter_id?: string
  encounter_no?: string
  patient_id: string
  patient_code?: string
  patient_masked_name?: string
  provider_id: string
  provider_name?: string
  department?: string
  due_date: string
  channel: string
  status: string
  reminder_note: string
  outbox_event_id?: string
  outbox_status?: string
  created_by: number
  created_at: string
  updated_at: string
}

export interface Attachment {
  id: string
  file_key: string
  sha256: string
  patient_id: string
  patient_code?: string
  encounter_id?: string
  filename: string
  content_type: string
  size_bytes: number
  sensitivity: string
  uploaded_by: number
  uploaded_by_name: string
  created_at: string
}

export interface Encounter {
  id: string
  encounter_no: string
  appointment_id: string
  appointment_no?: string
  checkin_id?: string
  queue_ticket?: string
  patient_id: string
  patient_code?: string
  patient_name?: string
  patient_masked_name?: string
  provider_id: string
  provider_name?: string
  department: string
  status: string
  billing_status_ref: string
  billing_external_ref?: string
  signed_by?: number
  signed_by_name?: string
  signed_at?: string
  current_version: number
  clinical_restricted?: boolean
  latest_note?: ClinicalNote | null
  notes?: ClinicalNote[]
  vitals?: Vital[]
  followups?: Followup[]
  attachments?: Attachment[]
  created_at: string
  updated_at: string
}

export interface OutboxEvent {
  id: string
  event_type: string
  dedup_key: string
  channel: string
  recipient_key: string
  payload_json: string
  status: string
  attempts: number
  last_error?: string
  created_at: string
  updated_at: string
}

export interface AuditEvent {
  id: string
  entity_type: string
  entity_id: string
  action: string
  actor_id: number
  actor_name: string
  actor_role: string
  before_json?: string
  after_json?: string
  reason?: string
  request_id?: string
  created_at: string
}

export interface SavedView {
  id: string
  user_id: number
  tab: string
  name: string
  filter_json: string
  created_at: string
}

export interface ProviderWorkload {
  provider_id: string
  provider_name: string
  department: string
  total_slots: number
  booked_slots: number
  completed_count: number
  no_show_count: number
  utilization_pct: number
}

export interface OperationsMetrics {
  clinic_name: string
  timezone: string
  date_from: string
  date_to: string
  denominator_note: string
  total_capacity: number
  total_booked: number
  total_held: number
  total_available: number
  slot_utilization_pct: number
  avg_wait_minutes: number
  waiting_now_count: number
  in_consultation_count: number
  total_appointments: number
  completed_appointments: number
  cancelled_appointments: number
  no_show_appointments: number
  no_show_rate_pct: number
  total_followups: number
  completed_followups: number
  followup_conversion_pct: number
  failed_outbox_count: number
  signed_encounters_count: number
  amended_encounters_count: number
  provider_workloads: ProviderWorkload[]
}

export interface CSVPreviewRow {
  line_number: number
  valid: boolean
  errors?: string[]
  fields: Record<string, string>
}

export interface CSVPreviewResult {
  kind: string
  total_rows: number
  valid_rows: number
  error_rows: number
  rows: CSVPreviewRow[]
}
