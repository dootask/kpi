export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface MeResponse {
  userid: number
  nickname: string
  email: string
  avatar: string
  is_admin: boolean
  is_academic: boolean
  is_teacher: boolean
  is_reviewer: boolean
  can_view_guardian_contact: boolean
  is_guardian: boolean
  is_ai: boolean
  roles: Array<string>
  permissions: Record<string, boolean>
}

export interface CampusItem {
  id: string
  code: string
  name: string
  timezone: string
  city: string
  address: string
  status: string
  version: number
}

export interface RoomItem {
  id: string
  campus_id: string
  campus_name: string
  code: string
  name: string
  capacity: number
  status: string
  version: number
}

export interface TeacherItem {
  id: string
  host_user_id: number
  name: string
  qualifications: Array<string>
  primary_campus_id: string
  status: string
  version: number
}

export interface CourseItem {
  id: string
  code: string
  name: string
  standard_minutes: number
  qualification_rule: string
  status: string
  version: number
}

export interface PolicyItem {
  id: string
  version_no: number
  name: string
  late_rule: string
  leave_rule: string
  absence_rule: string
  rounding: string
  require_guardian_ack: boolean
  status: string
}

export interface ResourcesResponse {
  campuses: Array<CampusItem>
  rooms: Array<RoomItem>
  teachers: Array<TeacherItem>
  courses: Array<CourseItem>
  policies: Array<PolicyItem>
  travel_buffer_minutes: number
  as_of: string
}

export interface EnrollmentItem {
  id: string
  student_id: string
  student_code: string
  student_name: string
  start_on: string
  end_on: string
  status: string
  version: number
}

export interface TeachingClassItem {
  id: string
  code: string
  name: string
  course_id: string
  course_name: string
  standard_minutes: number
  qualification_rule: string
  campus_id: string
  campus_name: string
  default_room_id: string
  default_room_name: string
  default_room_capacity: number
  default_teacher_id: string
  default_teacher_name: string
  capacity: number
  status: string
  version: number
  active_enrollment_count: number
  enrollments: Array<EnrollmentItem>
  allowed_actions: Array<string>
}

export interface GuardianInfo {
  id: string
  host_user_id: number
  guardian_name: string
  contact_ref: string
  contact_masked: boolean
  relationship: string
  verified_scope: string
}

export interface StudentItem {
  id: string
  code: string
  name: string
  status: string
  campus_id: string
  campus_name: string
  note: string
  version: number
  guardians: Array<GuardianInfo>
  available_minutes?: number
  frozen_minutes?: number
  restricted_minutes?: number
  pending_settlement_count?: number
}

export interface SessionItem {
  id: string
  class_id: string
  class_code: string
  class_name: string
  course_id: string
  course_name: string
  standard_minutes: number
  campus_id: string
  campus_name: string
  room_id: string
  room_code: string
  room_name: string
  teacher_id: string
  teacher_name: string
  teacher_snapshot_name: string
  original_teacher_id: string
  original_teacher_name: string
  start_at: string
  end_at: string
  timezone: string
  policy_version: number
  status: string
  replaces_session_id: string
  cancel_reason: string
  version: number
  student_count: number
  settled_count: number
  pending_settlement_count: number
  allowed_actions: Array<string>
}

export interface SessionStudentRow {
  student_id: string
  student_code: string
  student_name: string
  attendance_scope: string
  attendance_id: string
  result: string
  actual_minutes: number
  charged_minutes: number
  attendance_status: string
  acknowledged_by: number
  acknowledged_at: string
  note: string
  attendance_version: number
  leave_status: string
  makeup_charge_policy: string
  available_minutes?: number
}

export interface SessionDetail extends SessionItem {
  policy?: PolicyItem
  students: Array<SessionStudentRow>
}

export interface ScheduleConflict {
  kind: string
  resource_id: string
  conflicting_session_id: string
  message: string
}

export interface SchedulePreviewResponse {
  preview_digest: string
  can_commit: boolean
  travel_buffer_minutes: number
  timezone: string
  slots: Array<{
    start_at: string
    end_at: string
    timezone: string
    ok: boolean
    conflicts: Array<ScheduleConflict>
    suggested_slots: Array<{ start_at: string; end_at: string }>
  }>
  conflicts: Array<ScheduleConflict>
}

export interface ConsumptionPreviewRow {
  student_id: string
  student_name: string
  result: string
  actual_minutes: number
  charge_minutes: number
  free_makeup: boolean
  available_minutes: number
  sufficient: boolean
  projected_status: string
  projected_balance_minutes: number
  projected_display_lessons: string
}

export interface LeaveRequestItem {
  id: string
  student_id: string
  student_name: string
  session_id: string
  class_code: string
  class_name: string
  session_start_at: string
  session_end_at: string
  reason: string
  charge_policy: string
  submitted_at: string
  status: string
  approved_by: number
  review_note: string
  version: number
}

export interface MakeupLinkItem {
  id: string
  original_attendance_id: string
  original_session_id: string
  original_result: string
  original_charged_minutes: number
  student_id: string
  student_name: string
  makeup_session_id: string
  makeup_start_at: string
  makeup_end_at: string
  makeup_class_code: string
  makeup_class_name: string
  charge_policy: string
  status: string
  version: number
}

export interface HourPackageItem {
  id: string
  student_id: string
  student_name: string
  course_scope: string
  course_name: string
  standard_minutes: number
  campus_scope: string
  granted_minutes: number
  available_minutes: number
  display_lessons: string
  frozen_minutes: number
  expired_minutes: number
  restricted_minutes: number
  expires_on: string
  source_ref: string
  approved_by: number
  status: string
  version: number
}

export interface HourAdjustmentItem {
  id: string
  student_id: string
  student_name: string
  package_id: string
  kind: string
  delta_minutes: number
  reason: string
  requested_by: number
  approved_by: number
  review_note: string
  status: string
  created_at: string
  version: number
}

export interface HourLedgerEntry {
  id: string
  package_id: string
  event_key: string
  kind: string
  sub_account: string
  delta_minutes: number
  attendance_id: string
  reverses_id: string
  approved_by: number
  reason: string
  created_at: string
}

export interface StudentHourLedger {
  student_id: string
  student_code: string
  student_name: string
  available_minutes: number
  frozen_minutes: number
  expired_minutes: number
  restricted_minutes: number
  ledger_reconciled: boolean
  packages: Array<HourPackageItem>
  entries: Array<HourLedgerEntry>
  as_of: string
}

export interface TeachingMetrics {
  active_classes: number
  active_students: number
  active_sessions: number
  pending_leaves: number
  pending_adjustments: number
  pending_settlements: number
  attendance_summary: {
    total_records: number
    present_count: number
    excused_leave_count: number
    unexcused_absent_count: number
  }
  consumption_summary: {
    consumed_minutes: number
    available_minutes: number
    frozen_minutes: number
    expired_minutes: number
    restricted_minutes: number
    ledger_balanced: boolean
  }
  low_balance_students: Array<{
    student_id: string
    student_code: string
    student_name: string
    available_minutes: number
    earliest_expires_on: string
  }>
  settlement_pending_items: Array<{
    attendance_id: string
    session_id: string
    student_id: string
    student_name: string
    class_code: string
    class_name: string
    session_start_at: string
    result: string
    actual_minutes: number
    required_minutes: number
    reason: string
  }>
  as_of: string
}

export interface ResourceBlockItem {
  id: string
  resource_type: string
  resource_id: string
  start_at: string
  end_at: string
  source_ref: string
  reason: string
  version: number
}

export type MainTab = 'schedule' | 'classes' | 'attendance' | 'leave' | 'hours'
