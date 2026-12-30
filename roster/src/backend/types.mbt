///|
/// Core types, constants, and JSON serialization for the Roster backend.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "花名册助手"

///|
pub const MAX_ATTACHMENT_BYTES : Int32 = 10_485_760

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_company_name : String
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
  is_admin : Bool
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
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  Json::object(obj)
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
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["level"] = Json::number(self.level.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct TenureInfo {
  years : Int32
  months : Int32
  total_days : Int32
  label_zh : String
  label_en : String
}

///|
pub(all) struct EmployeeRecord {
  id : String
  userid : Int32
  employee_no : String
  name : String
  english_name : String
  avatar : String
  gender : String
  phone : String
  email : String
  department_id : Int32
  department_name : String
  position : String
  job_level : String
  manager_id : String
  manager_userid : Int32
  manager_name : String
  employment_type : String
  status : String
  hire_date : String
  probation_end_date : String
  regular_date : String
  resign_date : String
  contract_start_date : String
  contract_end_date : String
  contract_type : String
  contract_count : Int32
  birthday : String
  education : String
  school : String
  major : String
  id_card_type : String
  id_card_no : String
  emergency_contact_name : String
  emergency_contact_relation : String
  emergency_contact_phone : String
  work_location : String
  monthly_salary : Double
  custom_fields_json : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn EmployeeRecord::to_json(
  self : EmployeeRecord,
  today~ : String = "",
  mask_sensitive~ : Bool = false,
) -> Json {
  let t = if today == "" { today_iso_date() } else { today }
  let tenure = calc_tenure(self.hire_date, self.resign_date, self.status, t)
  let (days_left, tier) = calc_contract_alert(
    self.contract_end_date,
    self.contract_type,
    self.status,
    t,
  )
  let (prob_days, prob_tier) = calc_probation_alert(
    self.probation_end_date,
    self.regular_date,
    self.status,
    t,
  )
  let bday_days = days_until_month_day(self.birthday, t)
  let (anniv_days, anniv_years) = calc_next_anniversary(
    self.hire_date,
    self.status,
    t,
  )

  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["userid"] = Json::number(self.userid.to_double())
  obj["employeeNo"] = Json::string(self.employee_no)
  obj["name"] = Json::string(self.name)
  obj["englishName"] = Json::string(self.english_name)
  obj["avatar"] = Json::string(self.avatar)
  obj["gender"] = Json::string(self.gender)
  obj["phone"] = Json::string(
    if mask_sensitive { mask_phone(self.phone) } else { self.phone },
  )
  obj["email"] = Json::string(self.email)
  obj["departmentId"] = Json::number(self.department_id.to_double())
  obj["departmentName"] = Json::string(self.department_name)
  obj["position"] = Json::string(self.position)
  obj["jobLevel"] = Json::string(self.job_level)
  obj["managerId"] = Json::string(self.manager_id)
  obj["managerUserid"] = Json::number(self.manager_userid.to_double())
  obj["managerName"] = Json::string(self.manager_name)
  obj["employmentType"] = Json::string(self.employment_type)
  obj["status"] = Json::string(self.status)
  obj["hireDate"] = Json::string(self.hire_date)
  obj["probationEndDate"] = Json::string(self.probation_end_date)
  obj["regularDate"] = Json::string(self.regular_date)
  obj["resignDate"] = Json::string(self.resign_date)
  obj["contractStartDate"] = Json::string(self.contract_start_date)
  obj["contractEndDate"] = Json::string(self.contract_end_date)
  obj["contractType"] = Json::string(self.contract_type)
  obj["contractCount"] = Json::number(self.contract_count.to_double())
  obj["birthday"] = Json::string(self.birthday)
  obj["education"] = Json::string(self.education)
  obj["school"] = Json::string(self.school)
  obj["major"] = Json::string(self.major)
  obj["idCardType"] = Json::string(self.id_card_type)
  obj["idCardNo"] = Json::string(
    if mask_sensitive { mask_id_card(self.id_card_no) } else { self.id_card_no },
  )
  obj["idCardMasked"] = Json::string(mask_id_card(self.id_card_no))
  obj["emergencyContactName"] = Json::string(self.emergency_contact_name)
  obj["emergencyContactRelation"] = Json::string(
    self.emergency_contact_relation,
  )
  obj["emergencyContactPhone"] = Json::string(
    if mask_sensitive {
      mask_phone(self.emergency_contact_phone)
    } else {
      self.emergency_contact_phone
    },
  )
  obj["workLocation"] = Json::string(self.work_location)
  obj["monthlySalary"] = if mask_sensitive {
    Json::null()
  } else {
    Json::number(self.monthly_salary)
  }
  obj["customFields"] = str_map_to_json(
    parse_json_str_map(self.custom_fields_json),
  )
  obj["notes"] = Json::string(if mask_sensitive { "" } else { self.notes })
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)

  // Derived HR metrics
  obj["tenureYears"] = Json::number(tenure.years.to_double())
  obj["tenureMonths"] = Json::number(tenure.months.to_double())
  obj["tenureDays"] = Json::number(tenure.total_days.to_double())
  obj["tenureLabelZh"] = Json::string(tenure.label_zh)
  obj["tenureLabelEn"] = Json::string(tenure.label_en)
  obj["contractDaysLeft"] = match days_left {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["contractAlertTier"] = Json::string(tier)
  obj["probationDaysLeft"] = match prob_days {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["probationAlertTier"] = Json::string(prob_tier)
  obj["birthdayDaysLeft"] = match bday_days {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["anniversaryDaysLeft"] = match anniv_days {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["anniversaryYears"] = Json::number(anniv_years.to_double())
  Json::object(obj)
}

///|
pub(all) struct AttachmentRecord {
  id : String
  employee_id : String
  category : String
  filename : String
  stored_name : String
  mime : String
  size_bytes : Int32
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn AttachmentRecord::to_json(self : AttachmentRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["employeeId"] = Json::string(self.employee_id)
  obj["category"] = Json::string(self.category)
  obj["filename"] = Json::string(self.filename)
  obj["mime"] = Json::string(self.mime)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct MovementRecord {
  id : String
  employee_id : String
  employee_no : String
  employee_name : String
  movement_type : String
  effective_date : String
  before_department : String
  after_department : String
  before_position : String
  after_position : String
  before_level : String
  after_level : String
  before_status : String
  after_status : String
  before_salary : Double?
  after_salary : Double?
  reason : String
  operator_id : Int32
  operator_name : String
  created_at : String
}

///|
pub fn MovementRecord::to_json(
  self : MovementRecord,
  mask_sensitive~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["employeeId"] = Json::string(self.employee_id)
  obj["employeeNo"] = Json::string(self.employee_no)
  obj["employeeName"] = Json::string(self.employee_name)
  obj["movementType"] = Json::string(self.movement_type)
  obj["effectiveDate"] = Json::string(self.effective_date)
  obj["beforeDepartment"] = Json::string(self.before_department)
  obj["afterDepartment"] = Json::string(self.after_department)
  obj["beforePosition"] = Json::string(self.before_position)
  obj["afterPosition"] = Json::string(self.after_position)
  obj["beforeLevel"] = Json::string(self.before_level)
  obj["afterLevel"] = Json::string(self.after_level)
  obj["beforeStatus"] = Json::string(self.before_status)
  obj["afterStatus"] = Json::string(self.after_status)
  obj["beforeSalary"] = if mask_sensitive {
    Json::null()
  } else {
    match self.before_salary {
      Some(s) => Json::number(s)
      None => Json::null()
    }
  }
  obj["afterSalary"] = if mask_sensitive {
    Json::null()
  } else {
    match self.after_salary {
      Some(s) => Json::number(s)
      None => Json::null()
    }
  }
  obj["reason"] = Json::string(self.reason)
  obj["operatorId"] = Json::number(self.operator_id.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct CertificateTemplate {
  id : String
  code : String
  name : String
  title : String
  subtitle : String
  body_template : String
  footer_note : String
  is_builtin : Bool
  sort_order : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn CertificateTemplate::to_json(self : CertificateTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["title"] = Json::string(self.title)
  obj["subtitle"] = Json::string(self.subtitle)
  obj["bodyTemplate"] = Json::string(self.body_template)
  obj["footerNote"] = Json::string(self.footer_note)
  obj["isBuiltin"] = Json::boolean(self.is_builtin)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct CertificateRecord {
  id : String
  cert_no : String
  template_id : String
  template_name : String
  employee_id : String
  employee_name : String
  employee_no : String
  department_name : String
  purpose : String
  rendered_title : String
  rendered_subtitle : String
  rendered_body : String
  rendered_footer : String
  company_name : String
  issue_date : String
  issued_by : Int32
  issued_by_name : String
  created_at : String
}

///|
pub fn CertificateRecord::to_json(self : CertificateRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["certNo"] = Json::string(self.cert_no)
  obj["templateId"] = Json::string(self.template_id)
  obj["templateName"] = Json::string(self.template_name)
  obj["employeeId"] = Json::string(self.employee_id)
  obj["employeeName"] = Json::string(self.employee_name)
  obj["employeeNo"] = Json::string(self.employee_no)
  obj["departmentName"] = Json::string(self.department_name)
  obj["purpose"] = Json::string(self.purpose)
  obj["renderedTitle"] = Json::string(self.rendered_title)
  obj["renderedSubtitle"] = Json::string(self.rendered_subtitle)
  obj["renderedBody"] = Json::string(self.rendered_body)
  obj["renderedFooter"] = Json::string(self.rendered_footer)
  obj["companyName"] = Json::string(self.company_name)
  obj["issueDate"] = Json::string(self.issue_date)
  obj["issuedBy"] = Json::number(self.issued_by.to_double())
  obj["issuedByName"] = Json::string(self.issued_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct CelebrationConfig {
  company_name : String
  group_dialog_id : Int32
  group_name : String
  birthday_enabled : Bool
  birthday_template : String
  anniversary_enabled : Bool
  anniversary_template : String
  contract_alert_enabled : Bool
  contract_alert_days : Array[Int32]
  contract_alert_recipients : Array[Int32]
  send_hour : Int32
}

///|
pub fn CelebrationConfig::to_json(self : CelebrationConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["companyName"] = Json::string(self.company_name)
  obj["groupDialogId"] = Json::number(self.group_dialog_id.to_double())
  obj["groupName"] = Json::string(self.group_name)
  obj["birthdayEnabled"] = Json::boolean(self.birthday_enabled)
  obj["birthdayTemplate"] = Json::string(self.birthday_template)
  obj["anniversaryEnabled"] = Json::boolean(self.anniversary_enabled)
  obj["anniversaryTemplate"] = Json::string(self.anniversary_template)
  obj["contractAlertEnabled"] = Json::boolean(self.contract_alert_enabled)
  obj["contractAlertDays"] = Json::array(
    self.contract_alert_days.map(d => Json::number(d.to_double())),
  )
  obj["contractAlertRecipients"] = Json::array(
    self.contract_alert_recipients.map(u => Json::number(u.to_double())),
  )
  obj["sendHour"] = Json::number(self.send_hour.to_double())
  Json::object(obj)
}

///|
pub(all) struct ReminderLog {
  id : String
  dedup_key : String
  kind : String
  employee_id : String
  employee_name : String
  target_type : String
  target_id : Int32
  target_name : String
  message : String
  status : String
  sent_at : String
}

///|
pub fn ReminderLog::to_json(self : ReminderLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["kind"] = Json::string(self.kind)
  obj["employeeId"] = Json::string(self.employee_id)
  obj["employeeName"] = Json::string(self.employee_name)
  obj["targetType"] = Json::string(self.target_type)
  obj["targetId"] = Json::number(self.target_id.to_double())
  obj["targetName"] = Json::string(self.target_name)
  obj["message"] = Json::string(self.message)
  obj["status"] = Json::string(self.status)
  obj["sentAt"] = Json::string(self.sent_at)
  Json::object(obj)
}

///|
pub(all) struct ProfileChangeRequest {
  id : String
  employee_id : String
  employee_no : String
  employee_name : String
  department_name : String
  submitted_by : Int32
  submitted_by_name : String
  changes_json : String
  before_json : String
  reason : String
  status : String
  reviewer_id : Int32
  reviewer_name : String
  review_note : String
  reviewed_at : String
  created_at : String
}

///|
pub fn ProfileChangeRequest::to_json(self : ProfileChangeRequest) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["employeeId"] = Json::string(self.employee_id)
  obj["employeeNo"] = Json::string(self.employee_no)
  obj["employeeName"] = Json::string(self.employee_name)
  obj["departmentName"] = Json::string(self.department_name)
  obj["submittedBy"] = Json::number(self.submitted_by.to_double())
  obj["submittedByName"] = Json::string(self.submitted_by_name)
  obj["changes"] = str_map_to_json(parse_json_str_map(self.changes_json))
  obj["before"] = str_map_to_json(parse_json_str_map(self.before_json))
  obj["reason"] = Json::string(self.reason)
  obj["status"] = Json::string(self.status)
  obj["reviewerId"] = Json::number(self.reviewer_id.to_double())
  obj["reviewerName"] = Json::string(self.reviewer_name)
  obj["reviewNote"] = Json::string(self.review_note)
  obj["reviewedAt"] = Json::string(self.reviewed_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct EmployeeCredential {
  id : String
  employee_id : String
  credential_type : String
  credential_name : String
  credential_no : String
  issuing_authority : String
  issue_date : String
  expiry_date : String
  notes : String
  created_at : String
  updated_at : String
}

///|
pub fn EmployeeCredential::to_json(
  self : EmployeeCredential,
  today~ : String = "",
) -> Json {
  let t = if today == "" { today_iso_date() } else { today }
  let (days_left, tier) = calc_credential_alert(self.expiry_date, t)
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["employeeId"] = Json::string(self.employee_id)
  obj["credentialType"] = Json::string(self.credential_type)
  obj["credentialName"] = Json::string(self.credential_name)
  obj["credentialNo"] = Json::string(self.credential_no)
  obj["issuingAuthority"] = Json::string(self.issuing_authority)
  obj["issueDate"] = Json::string(self.issue_date)
  obj["expiryDate"] = Json::string(self.expiry_date)
  obj["notes"] = Json::string(self.notes)
  obj["daysLeft"] = match days_left {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["alertTier"] = Json::string(tier)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct CustomFieldDef {
  id : String
  field_key : String
  label : String
  field_type : String
  options_json : String
  required : Bool
  sort_order : Int32
  created_at : String
  updated_at : String
}

///|
pub fn CustomFieldDef::to_json(self : CustomFieldDef) -> Json {
  let opts = parse_json_str_array(self.options_json)
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["fieldKey"] = Json::string(self.field_key)
  obj["label"] = Json::string(self.label)
  obj["fieldType"] = Json::string(self.field_type)
  obj["options"] = Json::array(opts.map(s => Json::string(s)))
  obj["required"] = Json::boolean(self.required)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct AlertScanResult {
  scanned_employees : Int32
  contract_alerts : Int32
  probation_alerts : Int32
  credential_alerts : Int32
  birthday_greetings : Int32
  anniversary_greetings : Int32
}

///|
pub fn AlertScanResult::to_json(self : AlertScanResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["scannedEmployees"] = Json::number(self.scanned_employees.to_double())
  obj["contractAlerts"] = Json::number(self.contract_alerts.to_double())
  obj["probationAlerts"] = Json::number(self.probation_alerts.to_double())
  obj["credentialAlerts"] = Json::number(self.credential_alerts.to_double())
  obj["birthdayGreetings"] = Json::number(self.birthday_greetings.to_double())
  obj["anniversaryGreetings"] = Json::number(
    self.anniversary_greetings.to_double(),
  )
  Json::object(obj)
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
pub fn OrgSyncResult::to_json(self : OrgSyncResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["departments"] = Json::number(self.departments.to_double())
  obj["fetchedUsers"] = Json::number(self.fetched_users.to_double())
  obj["created"] = Json::number(self.created.to_double())
  obj["updated"] = Json::number(self.updated.to_double())
  obj["skipped"] = Json::number(self.skipped.to_double())
  Json::object(obj)
}

///|
/// JSON extraction helpers
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_int().to_string()
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    Some(Null) => None
    _ => None
  }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_double(
  m : Map[String, Json],
  key : String,
  default_val : Double,
) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn json_opt_double(m : Map[String, Json], key : String) -> Double? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n)
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_double(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    _ => default_val
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_json_str_map(raw : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "{}" {
    return out
  }
  let parsed = @json.parse(trimmed) catch { _ => return out }
  match parsed {
    Object(m) =>
      for k, v in m {
        match v {
          String(s) => out[k] = s
          Number(n, ..) => out[k] = n.to_string()
          True => out[k] = "true"
          False => out[k] = "false"
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_str_map(m : Map[String, Json], key : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  match m.get(key) {
    Some(Object(sub)) =>
      for k, v in sub {
        match v {
          String(s) => out[k] = s.trim().to_owned()
          Number(n, ..) => out[k] = n.to_string()
          True => out[k] = "true"
          False => out[k] = "false"
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn str_map_to_json(m : Map[String, String]) -> Json {
  let obj : Map[String, Json] = Map([])
  for k, v in m {
    obj[k] = Json::string(v)
  }
  Json::object(obj)
}

///|
pub fn parse_json_str_array(raw : String) -> Array[String] {
  let out : Array[String] = []
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return out
  }
  let parsed = @json.parse(trimmed) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" && !out.contains(t) {
              out.push(t)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" && !out.contains(t) {
              out.push(t)
            }
          }
          _ => ()
        }
      }
    Some(String(s)) => {
      for part in s.split(",") {
        let t = part.trim().to_owned()
        if t != "" && !out.contains(t) {
          out.push(t)
        }
      }
    }
    _ => ()
  }
  out
}
