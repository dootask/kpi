///|
/// Domain types, configuration, JSON helpers, and CSV utilities for Leave Balance.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "假期账户助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
  default_timezone : String
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  roles : Array[String]
  managed_dept_ids : Array[Int32]
  is_admin : Bool
  is_hr : Bool
  is_reviewer : Bool
  is_manager : Bool
  token : String
}

///|
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  level : Int32
  member_count : Int32
}

///|
pub(all) struct RoleBinding {
  id : String
  userid : Int32
  role : String
  dept_id : Int32
  created_by : Int32
  created_at : String
}

///|
pub(all) struct EmployeeProfile {
  userid : Int32
  employee_no : String
  name : String
  avatar : String
  department_id : Int32
  department_name : String
  manager_userid : Int32
  hire_date : String
  probation_end_date : String
  resign_date : String
  status : String
  shift_code : String
  work_timezone : String
  created_at : String
  updated_at : String
}

///|
pub(all) struct LeaveType {
  code : String
  name_zh : String
  name_en : String
  unit_minutes : Int32
  min_unit_minutes : Int32
  is_paid : Bool
  allow_comp_off : Bool
  comp_off_multiplier : Double
  remind_days : Array[Int32]
  color : String
  sort_order : Int32
  active : Bool
  created_at : String
  updated_at : String
}

///|
pub(all) struct TenureTier {
  min_years : Int32
  max_years : Int32
  days : Double
}

///|
pub(all) struct PolicyRecord {
  id : String
  leave_type_code : String
  version : Int32
  name : String
  scope_type : String
  scope_target : String
  cycle_type : String
  accrual_mode : String
  tenure_tiers : Array[TenureTier]
  prorate_hire : Bool
  prorate_resign : Bool
  probation_locked : Bool
  carryover_cap_minutes : Int32
  carryover_expiry_days : Int32
  expiry_months : Int32
  comp_off_multiplier : Double
  negative_limit_minutes : Int32
  effective_from : String
  effective_to : String
  status : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub(all) struct ShiftSegmentDef {
  start : String
  end : String
  day_offset : Int32
}

///|
pub(all) struct ShiftDefinition {
  id : String
  shift_code : String
  name : String
  weekday_mask : Array[Int32]
  segments : Array[ShiftSegmentDef]
  break_minutes : Int32
  daily_minutes : Int32
  timezone : String
  is_default : Bool
  created_at : String
  updated_at : String
}

///|
pub(all) struct CalendarOverride {
  id : String
  calendar_date : String
  day_type : String
  name : String
  shift_code : String
  source : String
  created_at : String
}

///|
pub(all) struct GrantBucket {
  id : String
  account_id : String
  userid : Int32
  leave_type_code : String
  period_key : String
  source_type : String
  source_ref : String
  original_minutes : Int32
  used_minutes : Int32
  held_minutes : Int32
  expired_minutes : Int32
  effective_date : String
  expiry_date : String
  status : String
  policy_version_id : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub(all) struct HoldRecord {
  id : String
  userid : Int32
  leave_type_code : String
  source_system : String
  external_id : String
  external_version : String
  start_at : String
  end_at : String
  total_minutes : Int32
  refunded_minutes : Int32
  status : String
  breakdown_json : String
  reason : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub(all) struct AllocationRecord {
  id : String
  hold_id : String
  grant_id : String
  minutes : Int32
  refunded_minutes : Int32
  status : String
  created_at : String
  updated_at : String
}

///|
pub(all) struct LedgerEntry {
  id : String
  account_id : String
  userid : Int32
  leave_type_code : String
  entry_type : String
  delta_minutes : Int32
  balance_after_minutes : Int32
  grant_id : String
  hold_id : String
  source_ref : String
  period_key : String
  reason : String
  operator_userid : Int32
  reviewer_userid : Int32
  created_at : String
}

///|
pub(all) struct AdjustmentRequest {
  id : String
  userid : Int32
  leave_type_code : String
  delta_minutes : Int32
  expiry_date : String
  period_key : String
  reason : String
  status : String
  initiator_userid : Int32
  reviewer_userid : Int32
  review_note : String
  grant_id : String
  created_at : String
  reviewed_at : String
}

///|
pub(all) struct SourceEventRecord {
  id : String
  source_system : String
  external_id : String
  external_version : String
  event_type : String
  userid : Int32
  employee_no : String
  leave_type_code : String
  start_at : String
  end_at : String
  requested_minutes : Int32
  status : String
  exception_code : String
  exception_message : String
  hold_id : String
  payload_json : String
  import_batch_id : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub(all) struct DisputeRecord {
  id : String
  userid : Int32
  leave_type_code : String
  ledger_id : String
  title : String
  description : String
  expected_minutes : Int32
  status : String
  resolution_note : String
  task_id : Int32
  task_name : String
  handler_userid : Int32
  created_at : String
  updated_at : String
}

///|
pub(all) struct CloseRunRecord {
  id : String
  period_key : String
  leave_type_code : String
  mode : String
  status : String
  affected_users : Int32
  total_carryover_minutes : Int32
  total_expired_minutes : Int32
  summary_json : String
  operator_userid : Int32
  created_at : String
  committed_at : String
}

///|
pub(all) struct AuditLogRecord {
  id : String
  action : String
  actor_userid : Int32
  target_type : String
  target_id : String
  before_json : String
  after_json : String
  reason : String
  request_id : String
  created_at : String
}

///|
pub(all) struct DayExcludedReason {
  code : String
  label_zh : String
  label_en : String
  minutes : Int32
}

///|
pub(all) struct DayBreakdown {
  date : String
  weekday : Int32
  day_type : String
  day_label : String
  counted_minutes : Int32
  excluded_minutes : Int32
  excluded_reasons : Array[DayExcludedReason]
}

///|
pub(all) struct SimulationResult {
  userid : Int32
  leave_type_code : String
  shift_code : String
  start_at : String
  end_at : String
  total_minutes : Int32
  rounded_minutes : Int32
  unit_minutes : Int32
  hours : Double
  days : Double
  available_minutes : Int32
  negative_limit_minutes : Int32
  sufficient : Bool
  shortfall_minutes : Int32
  daily_breakdown : Array[DayBreakdown]
  bucket_plan : Array[(String, String, Int32)]
  warnings : Array[String]
}

///|
pub(all) struct BalanceSummary {
  userid : Int32
  leave_type_code : String
  leave_type_name_zh : String
  leave_type_name_en : String
  color : String
  unit_minutes : Int32
  original_minutes : Int32
  used_minutes : Int32
  held_minutes : Int32
  expired_minutes : Int32
  available_minutes : Int32
  expiring_30d_minutes : Int32
  next_expiry_date : String
  negative_limit_minutes : Int32
  active_policy_id : String
  active_policy_name : String
  active_policy_scope : String
}

///|
pub(all) struct ExpiryScanResult {
  scanned_buckets : Int32
  expired_buckets : Int32
  expired_minutes : Int32
  reminders_sent : Int32
}

///|
pub(all) struct OrgSyncResult {
  departments : Int32
  fetched_users : Int32
  created : Int32
  updated : Int32
  skipped : Int32
}

///|
/// JSON extraction helpers
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, def : Double) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    _ => def
  }
}

///|
pub fn json_int_array(
  m : Map[String, Json],
  key : String,
  def : Array[Int32],
) -> Array[Int32] {
  match m.get(key) {
    Some(Array(items)) => {
      let out : Array[Int32] = []
      for item in items {
        match item {
          Number(n, ..) => out.push(n.to_int())
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            out.push(v)
          }
          _ => ()
        }
      }
      out
    }
    _ => def
  }
}

///|
pub fn parse_int_array_json(raw : String, def : Array[Int32]) -> Array[Int32] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return def
  }
  let parsed = @json.parse(trimmed) catch { _ => return def }
  match parsed {
    Array(items) => {
      let out : Array[Int32] = []
      for item in items {
        match item {
          Number(n, ..) => out.push(n.to_int())
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => continue }
            out.push(v)
          }
          _ => ()
        }
      }
      out
    }
    _ => def
  }
}

///|
pub fn int_array_to_json(arr : Array[Int32]) -> Json {
  Json::array(arr.map(x => Json::number(x.to_double())))
}

///|
pub fn parse_tenure_tiers_json(raw : String) -> Array[TenureTier] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[TenureTier] = []
      for item in items {
        if item is Object(m) {
          out.push({
            min_years: json_int(m, "min_years", 0),
            max_years: json_int(m, "max_years", 99),
            days: json_double(m, "days", 5.0),
          })
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn tenure_tiers_to_json(tiers : Array[TenureTier]) -> Json {
  Json::array(
    tiers.map(t => {
      let o : Map[String, Json] = Map([])
      o["min_years"] = Json::number(t.min_years.to_double())
      o["max_years"] = Json::number(t.max_years.to_double())
      o["days"] = Json::number(t.days)
      Json::object(o)
    }),
  )
}

///|
pub fn parse_shift_segments_json(raw : String) -> Array[ShiftSegmentDef] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[ShiftSegmentDef] = []
      for item in items {
        if item is Object(m) {
          out.push({
            start: json_str(m, "start", "09:00"),
            end: json_str(m, "end", "13:00"),
            day_offset: json_int(m, "day_offset", 0),
          })
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn shift_segments_to_json(segs : Array[ShiftSegmentDef]) -> Json {
  Json::array(
    segs.map(s => {
      let o : Map[String, Json] = Map([])
      o["start"] = Json::string(s.start)
      o["end"] = Json::string(s.end)
      o["day_offset"] = Json::number(s.day_offset.to_double())
      Json::object(o)
    }),
  )
}

///|
/// RFC 4180 compliant CSV parser supporting UTF-8 BOM, quoted fields, and CRLF.
pub fn parse_csv_rows(content : String) -> Array[Array[String]] {
  let mut src = content
  if src.has_prefix("\u{FEFF}") {
    src = src[1:].to_owned()
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let field = StringBuilder()
  let mut in_quotes = false
  let chars = src.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let c = chars[i]
    if in_quotes {
      if c == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          field.write_char('"')
          i += 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        field.write_char(c)
      }
    } else if c == '"' {
      in_quotes = true
    } else if c == ',' {
      row.push(field.to_string().trim().to_owned())
      field.reset()
    } else if c == '\r' {
      if i + 1 < n && chars[i + 1] == '\n' {
        i += 1
      }
      row.push(field.to_string().trim().to_owned())
      field.reset()
      if !(row.length() == 1 && row[0] == "") {
        rows.push(row)
      }
      row = []
    } else if c == '\n' {
      row.push(field.to_string().trim().to_owned())
      field.reset()
      if !(row.length() == 1 && row[0] == "") {
        rows.push(row)
      }
      row = []
    } else {
      field.write_char(c)
    }
    i += 1
  }
  let tail = field.to_string().trim().to_owned()
  if tail != "" || !row.is_empty() {
    row.push(tail)
    if !(row.length() == 1 && row[0] == "") {
      rows.push(row)
    }
  }
  rows
}

///|
/// Safe CSV cell encoding preventing spreadsheet formula injection (=, +, -, @, \t, \r).
pub fn safe_csv_cell(raw : String) -> String {
  let s = if raw.length() > 0 {
    let first = raw[0]
    if first == '=' ||
      first == '+' ||
      first == '-' ||
      first == '@' ||
      first == '\t' ||
      first == '\r' {
      "'" + raw
    } else {
      raw
    }
  } else {
    raw
  }
  @plugin_kit.csv_escape(s)
}

///|
pub fn round_2(v : Double) -> Double {
  (v * 100.0 + 0.5).floor() / 100.0
}

///|
pub fn round_1(v : Double) -> Double {
  (v * 10.0 + 0.5).floor() / 10.0
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let o : Map[String, Json] = Map([])
  o["userid"] = Json::number(self.userid.to_double())
  o["nickname"] = Json::string(self.nickname)
  o["email"] = Json::string(self.email)
  o["avatar"] = Json::string(self.avatar)
  Json::object(o)
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::number(self.id.to_double())
  o["name"] = Json::string(self.name)
  o["parent_id"] = Json::number(self.parent_id.to_double())
  o["level"] = Json::number(self.level.to_double())
  o["member_count"] = Json::number(self.member_count.to_double())
  Json::object(o)
}

///|
pub fn RoleBinding::to_json(self : RoleBinding) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["userid"] = Json::number(self.userid.to_double())
  o["role"] = Json::string(self.role)
  o["dept_id"] = Json::number(self.dept_id.to_double())
  o["created_by"] = Json::number(self.created_by.to_double())
  o["created_at"] = Json::string(self.created_at)
  Json::object(o)
}

///|
pub fn EmployeeProfile::to_json(self : EmployeeProfile) -> Json {
  let o : Map[String, Json] = Map([])
  o["userid"] = Json::number(self.userid.to_double())
  o["employee_no"] = Json::string(self.employee_no)
  o["name"] = Json::string(self.name)
  o["avatar"] = Json::string(self.avatar)
  o["department_id"] = Json::number(self.department_id.to_double())
  o["department_name"] = Json::string(self.department_name)
  o["manager_userid"] = Json::number(self.manager_userid.to_double())
  o["hire_date"] = Json::string(self.hire_date)
  o["probation_end_date"] = Json::string(self.probation_end_date)
  o["resign_date"] = Json::string(self.resign_date)
  o["status"] = Json::string(self.status)
  o["shift_code"] = Json::string(self.shift_code)
  o["work_timezone"] = Json::string(self.work_timezone)
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn LeaveType::to_json(self : LeaveType) -> Json {
  let o : Map[String, Json] = Map([])
  o["code"] = Json::string(self.code)
  o["name_zh"] = Json::string(self.name_zh)
  o["name_en"] = Json::string(self.name_en)
  o["unit_minutes"] = Json::number(self.unit_minutes.to_double())
  o["min_unit_minutes"] = Json::number(self.min_unit_minutes.to_double())
  o["is_paid"] = Json::boolean(self.is_paid)
  o["allow_comp_off"] = Json::boolean(self.allow_comp_off)
  o["comp_off_multiplier"] = Json::number(self.comp_off_multiplier)
  o["remind_days"] = int_array_to_json(self.remind_days)
  o["color"] = Json::string(self.color)
  o["sort_order"] = Json::number(self.sort_order.to_double())
  o["active"] = Json::boolean(self.active)
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn PolicyRecord::to_json(self : PolicyRecord) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["version"] = Json::number(self.version.to_double())
  o["name"] = Json::string(self.name)
  o["scope_type"] = Json::string(self.scope_type)
  o["scope_target"] = Json::string(self.scope_target)
  o["cycle_type"] = Json::string(self.cycle_type)
  o["accrual_mode"] = Json::string(self.accrual_mode)
  o["tenure_tiers"] = tenure_tiers_to_json(self.tenure_tiers)
  o["prorate_hire"] = Json::boolean(self.prorate_hire)
  o["prorate_resign"] = Json::boolean(self.prorate_resign)
  o["probation_locked"] = Json::boolean(self.probation_locked)
  o["carryover_cap_minutes"] = Json::number(
    self.carryover_cap_minutes.to_double(),
  )
  o["carryover_expiry_days"] = Json::number(
    self.carryover_expiry_days.to_double(),
  )
  o["expiry_months"] = Json::number(self.expiry_months.to_double())
  o["comp_off_multiplier"] = Json::number(self.comp_off_multiplier)
  o["negative_limit_minutes"] = Json::number(
    self.negative_limit_minutes.to_double(),
  )
  o["effective_from"] = Json::string(self.effective_from)
  o["effective_to"] = Json::string(self.effective_to)
  o["status"] = Json::string(self.status)
  o["notes"] = Json::string(self.notes)
  o["created_by"] = Json::number(self.created_by.to_double())
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn ShiftDefinition::to_json(self : ShiftDefinition) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["shift_code"] = Json::string(self.shift_code)
  o["name"] = Json::string(self.name)
  o["weekday_mask"] = int_array_to_json(self.weekday_mask)
  o["segments"] = shift_segments_to_json(self.segments)
  o["break_minutes"] = Json::number(self.break_minutes.to_double())
  o["daily_minutes"] = Json::number(self.daily_minutes.to_double())
  o["timezone"] = Json::string(self.timezone)
  o["is_default"] = Json::boolean(self.is_default)
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn CalendarOverride::to_json(self : CalendarOverride) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["calendar_date"] = Json::string(self.calendar_date)
  o["day_type"] = Json::string(self.day_type)
  o["name"] = Json::string(self.name)
  o["shift_code"] = Json::string(self.shift_code)
  o["source"] = Json::string(self.source)
  o["created_at"] = Json::string(self.created_at)
  Json::object(o)
}

///|
pub fn GrantBucket::available_minutes(
  self : GrantBucket,
  as_of : String,
) -> Int32 {
  if self.status == "expired" || self.status == "pending" {
    return 0
  }
  if self.effective_date != "" && as_of != "" && as_of < self.effective_date {
    return 0
  }
  if self.expiry_date != "" && as_of != "" && as_of > self.expiry_date {
    return 0
  }
  let rem = self.original_minutes -
    self.used_minutes -
    self.held_minutes -
    self.expired_minutes
  if rem > 0 { rem } else { 0 }
}

///|
pub fn GrantBucket::to_json(self : GrantBucket, as_of : String) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["account_id"] = Json::string(self.account_id)
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["period_key"] = Json::string(self.period_key)
  o["source_type"] = Json::string(self.source_type)
  o["source_ref"] = Json::string(self.source_ref)
  o["original_minutes"] = Json::number(self.original_minutes.to_double())
  o["used_minutes"] = Json::number(self.used_minutes.to_double())
  o["held_minutes"] = Json::number(self.held_minutes.to_double())
  o["expired_minutes"] = Json::number(self.expired_minutes.to_double())
  o["available_minutes"] = Json::number(
    self.available_minutes(as_of).to_double(),
  )
  o["effective_date"] = Json::string(self.effective_date)
  o["expiry_date"] = Json::string(self.expiry_date)
  o["status"] = Json::string(self.status)
  o["policy_version_id"] = Json::string(self.policy_version_id)
  o["notes"] = Json::string(self.notes)
  o["created_by"] = Json::number(self.created_by.to_double())
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn HoldRecord::to_json(
  self : HoldRecord,
  include_reason~ : Bool = true,
) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["source_system"] = Json::string(self.source_system)
  o["external_id"] = Json::string(self.external_id)
  o["external_version"] = Json::string(self.external_version)
  o["start_at"] = Json::string(self.start_at)
  o["end_at"] = Json::string(self.end_at)
  o["total_minutes"] = Json::number(self.total_minutes.to_double())
  o["refunded_minutes"] = Json::number(self.refunded_minutes.to_double())
  o["net_minutes"] = Json::number(
    (self.total_minutes - self.refunded_minutes).to_double(),
  )
  o["status"] = Json::string(self.status)
  let bd = @json.parse(self.breakdown_json) catch { _ => Json::array([]) }
  o["breakdown"] = bd
  if include_reason {
    o["reason"] = Json::string(self.reason)
  }
  o["created_by"] = Json::number(self.created_by.to_double())
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn LedgerEntry::to_json(self : LedgerEntry) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["account_id"] = Json::string(self.account_id)
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["entry_type"] = Json::string(self.entry_type)
  o["delta_minutes"] = Json::number(self.delta_minutes.to_double())
  o["balance_after_minutes"] = Json::number(
    self.balance_after_minutes.to_double(),
  )
  o["grant_id"] = Json::string(self.grant_id)
  o["hold_id"] = Json::string(self.hold_id)
  o["source_ref"] = Json::string(self.source_ref)
  o["period_key"] = Json::string(self.period_key)
  o["reason"] = Json::string(self.reason)
  o["operator_userid"] = Json::number(self.operator_userid.to_double())
  o["reviewer_userid"] = Json::number(self.reviewer_userid.to_double())
  o["created_at"] = Json::string(self.created_at)
  Json::object(o)
}

///|
pub fn AdjustmentRequest::to_json(self : AdjustmentRequest) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["delta_minutes"] = Json::number(self.delta_minutes.to_double())
  o["expiry_date"] = Json::string(self.expiry_date)
  o["period_key"] = Json::string(self.period_key)
  o["reason"] = Json::string(self.reason)
  o["status"] = Json::string(self.status)
  o["initiator_userid"] = Json::number(self.initiator_userid.to_double())
  o["reviewer_userid"] = Json::number(self.reviewer_userid.to_double())
  o["review_note"] = Json::string(self.review_note)
  o["grant_id"] = Json::string(self.grant_id)
  o["created_at"] = Json::string(self.created_at)
  o["reviewed_at"] = Json::string(self.reviewed_at)
  Json::object(o)
}

///|
pub fn SourceEventRecord::to_json(self : SourceEventRecord) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["source_system"] = Json::string(self.source_system)
  o["external_id"] = Json::string(self.external_id)
  o["external_version"] = Json::string(self.external_version)
  o["event_type"] = Json::string(self.event_type)
  o["userid"] = Json::number(self.userid.to_double())
  o["employee_no"] = Json::string(self.employee_no)
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["start_at"] = Json::string(self.start_at)
  o["end_at"] = Json::string(self.end_at)
  o["requested_minutes"] = Json::number(self.requested_minutes.to_double())
  o["status"] = Json::string(self.status)
  o["exception_code"] = Json::string(self.exception_code)
  o["exception_message"] = Json::string(self.exception_message)
  o["hold_id"] = Json::string(self.hold_id)
  o["import_batch_id"] = Json::string(self.import_batch_id)
  o["created_by"] = Json::number(self.created_by.to_double())
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn DisputeRecord::to_json(self : DisputeRecord) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["ledger_id"] = Json::string(self.ledger_id)
  o["title"] = Json::string(self.title)
  o["description"] = Json::string(self.description)
  o["expected_minutes"] = Json::number(self.expected_minutes.to_double())
  o["status"] = Json::string(self.status)
  o["resolution_note"] = Json::string(self.resolution_note)
  o["task_id"] = Json::number(self.task_id.to_double())
  o["task_name"] = Json::string(self.task_name)
  o["handler_userid"] = Json::number(self.handler_userid.to_double())
  o["created_at"] = Json::string(self.created_at)
  o["updated_at"] = Json::string(self.updated_at)
  Json::object(o)
}

///|
pub fn CloseRunRecord::to_json(self : CloseRunRecord) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["period_key"] = Json::string(self.period_key)
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["mode"] = Json::string(self.mode)
  o["status"] = Json::string(self.status)
  o["affected_users"] = Json::number(self.affected_users.to_double())
  o["total_carryover_minutes"] = Json::number(
    self.total_carryover_minutes.to_double(),
  )
  o["total_expired_minutes"] = Json::number(
    self.total_expired_minutes.to_double(),
  )
  let summary = @json.parse(self.summary_json) catch { _ => Json::array([]) }
  o["summary"] = summary
  o["operator_userid"] = Json::number(self.operator_userid.to_double())
  o["created_at"] = Json::string(self.created_at)
  o["committed_at"] = Json::string(self.committed_at)
  Json::object(o)
}

///|
pub fn AuditLogRecord::to_json(self : AuditLogRecord) -> Json {
  let o : Map[String, Json] = Map([])
  o["id"] = Json::string(self.id)
  o["action"] = Json::string(self.action)
  o["actor_userid"] = Json::number(self.actor_userid.to_double())
  o["target_type"] = Json::string(self.target_type)
  o["target_id"] = Json::string(self.target_id)
  o["before_json"] = Json::string(self.before_json)
  o["after_json"] = Json::string(self.after_json)
  o["reason"] = Json::string(self.reason)
  o["request_id"] = Json::string(self.request_id)
  o["created_at"] = Json::string(self.created_at)
  Json::object(o)
}

///|
pub fn DayBreakdown::to_json(self : DayBreakdown) -> Json {
  let o : Map[String, Json] = Map([])
  o["date"] = Json::string(self.date)
  o["weekday"] = Json::number(self.weekday.to_double())
  o["day_type"] = Json::string(self.day_type)
  o["day_label"] = Json::string(self.day_label)
  o["counted_minutes"] = Json::number(self.counted_minutes.to_double())
  o["excluded_minutes"] = Json::number(self.excluded_minutes.to_double())
  o["excluded_reasons"] = Json::array(
    self.excluded_reasons.map(r => {
      let ro : Map[String, Json] = Map([])
      ro["code"] = Json::string(r.code)
      ro["label_zh"] = Json::string(r.label_zh)
      ro["label_en"] = Json::string(r.label_en)
      ro["minutes"] = Json::number(r.minutes.to_double())
      Json::object(ro)
    }),
  )
  Json::object(o)
}

///|
pub fn SimulationResult::to_json(self : SimulationResult) -> Json {
  let o : Map[String, Json] = Map([])
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["shift_code"] = Json::string(self.shift_code)
  o["start_at"] = Json::string(self.start_at)
  o["end_at"] = Json::string(self.end_at)
  o["total_minutes"] = Json::number(self.total_minutes.to_double())
  o["rounded_minutes"] = Json::number(self.rounded_minutes.to_double())
  o["unit_minutes"] = Json::number(self.unit_minutes.to_double())
  o["hours"] = Json::number(self.hours)
  o["days"] = Json::number(self.days)
  o["available_minutes"] = Json::number(self.available_minutes.to_double())
  o["negative_limit_minutes"] = Json::number(
    self.negative_limit_minutes.to_double(),
  )
  o["sufficient"] = Json::boolean(self.sufficient)
  o["shortfall_minutes"] = Json::number(self.shortfall_minutes.to_double())
  o["daily_breakdown"] = Json::array(self.daily_breakdown.map(d => d.to_json()))
  o["bucket_plan"] = Json::array(
    self.bucket_plan.map(p => {
      let po : Map[String, Json] = Map([])
      po["grant_id"] = Json::string(p.0)
      po["expiry_date"] = Json::string(p.1)
      po["minutes"] = Json::number(p.2.to_double())
      Json::object(po)
    }),
  )
  o["warnings"] = Json::array(self.warnings.map(w => Json::string(w)))
  Json::object(o)
}

///|
pub fn BalanceSummary::to_json(self : BalanceSummary) -> Json {
  let o : Map[String, Json] = Map([])
  o["userid"] = Json::number(self.userid.to_double())
  o["leave_type_code"] = Json::string(self.leave_type_code)
  o["leave_type_name_zh"] = Json::string(self.leave_type_name_zh)
  o["leave_type_name_en"] = Json::string(self.leave_type_name_en)
  o["color"] = Json::string(self.color)
  o["unit_minutes"] = Json::number(self.unit_minutes.to_double())
  o["original_minutes"] = Json::number(self.original_minutes.to_double())
  o["used_minutes"] = Json::number(self.used_minutes.to_double())
  o["held_minutes"] = Json::number(self.held_minutes.to_double())
  o["expired_minutes"] = Json::number(self.expired_minutes.to_double())
  o["available_minutes"] = Json::number(self.available_minutes.to_double())
  o["available_hours"] = Json::number(
    round_2(self.available_minutes.to_double() / 60.0),
  )
  o["available_days"] = Json::number(
    round_2(
      self.available_minutes.to_double() /
      (if self.unit_minutes > 0 { self.unit_minutes.to_double() } else { 480.0 }),
    ),
  )
  o["expiring_30d_minutes"] = Json::number(
    self.expiring_30d_minutes.to_double(),
  )
  o["next_expiry_date"] = Json::string(self.next_expiry_date)
  o["negative_limit_minutes"] = Json::number(
    self.negative_limit_minutes.to_double(),
  )
  o["active_policy_id"] = Json::string(self.active_policy_id)
  o["active_policy_name"] = Json::string(self.active_policy_name)
  o["active_policy_scope"] = Json::string(self.active_policy_scope)
  Json::object(o)
}
