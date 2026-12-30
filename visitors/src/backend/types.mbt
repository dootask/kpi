///|
/// Core types, DTOs, and JSON serializers for Visitors Management.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "访客助手"

///|
pub const DEFAULT_NDA_TITLE : String = "访客入场保密与安全须知"

///|
pub const DEFAULT_NDA_CONTENT : String = "一、保密义务：访客在进入本公司办公及作业区域期间，对所接触、获知或观察到的任何非公开商业信息、技术资料、客户名单、研发成果及内部流程负有严格保密义务。未经本公司书面许可，不得以拍照、录音、录像、复制或向第三方披露等任何形式对外传播。\n\n二、现场安全与行为规范：访客须在被访人或接待人员陪同下进入授权区域，遵守园区及办公场所的消防、安保、网络与设备管理规定，严禁擅自进入非授权机房、实验室或涉密办公区。\n\n三、物品与通行管理：随身携带的专业摄影器材、存储介质或测试设备须如实登记；电子通行证仅限本人当日有效，离场时请配合前台完成签出登记。\n\n四、确认声明：本人已完整阅读并充分理解上述条款，承诺严格遵守相关保密与安全管理要求。"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  reception_user_ids : Array[Int32]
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
  is_reception : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isReception"] = Json::boolean(self.is_reception)
  Json::object(obj)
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
pub(all) struct PublicHostItem {
  userid : Int32
  nickname : String
  dept : String
}

///|
pub fn PublicHostItem::to_json(self : PublicHostItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["dept"] = Json::string(self.dept)
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct VisitorSettings {
  public_register_enabled : Bool
  public_require_approval : Bool
  default_require_nda : Bool
  default_location : String
  nda_title : String
  nda_content : String
  nda_version : String
  kiosk_enabled : Bool
  kiosk_auto_approve : Bool
  overstay_enabled : Bool
  overstay_max_hours : Int32
  overstay_cutoff_time : String
}

///|
pub fn default_visitor_settings() -> VisitorSettings {
  {
    public_register_enabled: true,
    public_require_approval: true,
    default_require_nda: true,
    default_location: "A座一楼大堂前台",
    nda_title: DEFAULT_NDA_TITLE,
    nda_content: DEFAULT_NDA_CONTENT,
    nda_version: "1.0",
    kiosk_enabled: true,
    kiosk_auto_approve: true,
    overstay_enabled: true,
    overstay_max_hours: 4,
    overstay_cutoff_time: "19:00",
  }
}

///|
pub fn VisitorSettings::to_json(self : VisitorSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["publicRegisterEnabled"] = Json::boolean(self.public_register_enabled)
  obj["publicRequireApproval"] = Json::boolean(self.public_require_approval)
  obj["defaultRequireNda"] = Json::boolean(self.default_require_nda)
  obj["defaultLocation"] = Json::string(self.default_location)
  obj["ndaTitle"] = Json::string(self.nda_title)
  obj["ndaContent"] = Json::string(self.nda_content)
  obj["ndaVersion"] = Json::string(self.nda_version)
  obj["kioskEnabled"] = Json::boolean(self.kiosk_enabled)
  obj["kioskAutoApprove"] = Json::boolean(self.kiosk_auto_approve)
  obj["overstayEnabled"] = Json::boolean(self.overstay_enabled)
  obj["overstayMaxHours"] = Json::number(self.overstay_max_hours.to_double())
  obj["overstayCutoffTime"] = Json::string(self.overstay_cutoff_time)
  Json::object(obj)
}

///|
pub(all) struct VisitCompanion {
  id : String
  visit_id : String
  name : String
  phone : String
  id_no : String
  status : String
  checked_in_at : String?
  checked_out_at : String?
  created_at : String
}

///|
pub fn VisitCompanion::to_json(self : VisitCompanion) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["visitId"] = Json::string(self.visit_id)
  obj["name"] = Json::string(self.name)
  obj["phone"] = Json::string(self.phone)
  obj["idNo"] = Json::string(self.id_no)
  obj["status"] = Json::string(self.status)
  obj["checkedInAt"] = opt_str_json(self.checked_in_at)
  obj["checkedOutAt"] = opt_str_json(self.checked_out_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub fn VisitCompanion::to_public_json(self : VisitCompanion) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["phoneMasked"] = Json::string(mask_phone(self.phone))
  obj["status"] = Json::string(self.status)
  obj["checkedInAt"] = opt_str_json(self.checked_in_at)
  obj["checkedOutAt"] = opt_str_json(self.checked_out_at)
  Json::object(obj)
}

///|
pub(all) struct ParkingSpot {
  id : String
  zone : String
  code : String
  label : String
  status : String
  current_visit_id : String
  current_plate : String
  current_visitor_name : String
  assigned_at : String?
  updated_at : String
}

///|
pub fn ParkingSpot::to_json(self : ParkingSpot) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["zone"] = Json::string(self.zone)
  obj["code"] = Json::string(self.code)
  obj["label"] = Json::string(self.label)
  obj["status"] = Json::string(self.status)
  obj["currentVisitId"] = Json::string(self.current_visit_id)
  obj["currentPlate"] = Json::string(self.current_plate)
  obj["currentVisitorName"] = Json::string(self.current_visitor_name)
  obj["assignedAt"] = opt_str_json(self.assigned_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct OverstayInfo {
  is_overstay : Bool
  stay_minutes : Int32
  reason : String
}

///|
pub(all) struct VisitRecord {
  id : String
  pass_token : String
  pass_code : String
  source : String
  status : String
  visitor_name : String
  visitor_phone : String
  visitor_company : String
  visitor_id_no : String
  purpose : String
  expected_at : String
  expected_end_at : String
  companion_count : Int32
  companions : Array[VisitCompanion]
  plate_number : String
  parking_spot_id : String
  parking_spot_code : String
  belongings : String
  reception_location : String
  host_userid : Int32
  host_name : String
  host_dept : String
  created_by : Int32
  created_by_name : String
  approved_by : Int32?
  approved_by_name : String
  approved_at : String?
  reject_reason : String
  require_nda : Bool
  nda_signed : Bool
  nda_signed_at : String?
  nda_signer_name : String
  nda_signature_data : String
  nda_version : String
  checked_in_at : String?
  checked_in_by : Int32?
  checked_in_by_name : String
  checked_out_at : String?
  checked_out_by : Int32?
  checked_out_by_name : String
  arrival_notified : Bool
  arrival_notified_at : String?
  arrival_notify_status : String
  overstay_alerted_at : String?
  overstay_alert_count : Int32
  notes : String
  created_at : String
  updated_at : String
}

///|
fn opt_str_json(v : String?) -> Json {
  match v {
    Some(s) if s != "" => Json::string(s)
    _ => Json::null()
  }
}

///|
fn opt_int_json(v : Int32?) -> Json {
  match v {
    Some(n) if n > 0 => Json::number(n.to_double())
    _ => Json::null()
  }
}

///|
pub fn VisitRecord::to_json(
  self : VisitRecord,
  include_signature~ : Bool = true,
  settings? : VisitorSettings,
) -> Json {
  let eff_settings = match settings {
    Some(s) => s
    None => default_visitor_settings()
  }
  let overstay = compute_overstay_info(self, eff_settings, @plugin_kit.now_ms())
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["passToken"] = Json::string(self.pass_token)
  obj["passCode"] = Json::string(self.pass_code)
  obj["source"] = Json::string(self.source)
  obj["status"] = Json::string(self.status)
  obj["visitorName"] = Json::string(self.visitor_name)
  obj["visitorPhone"] = Json::string(self.visitor_phone)
  obj["visitorCompany"] = Json::string(self.visitor_company)
  obj["visitorIdNo"] = Json::string(self.visitor_id_no)
  obj["purpose"] = Json::string(self.purpose)
  obj["expectedAt"] = Json::string(self.expected_at)
  obj["expectedEndAt"] = Json::string(self.expected_end_at)
  obj["companionCount"] = Json::number(self.companion_count.to_double())
  obj["companions"] = Json::array(self.companions.map(c => c.to_json()))
  obj["plateNumber"] = Json::string(self.plate_number)
  obj["parkingSpotId"] = Json::string(self.parking_spot_id)
  obj["parkingSpotCode"] = Json::string(self.parking_spot_code)
  obj["belongings"] = Json::string(self.belongings)
  obj["receptionLocation"] = Json::string(self.reception_location)
  obj["hostUserid"] = Json::number(self.host_userid.to_double())
  obj["hostName"] = Json::string(self.host_name)
  obj["hostDept"] = Json::string(self.host_dept)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["approvedBy"] = opt_int_json(self.approved_by)
  obj["approvedByName"] = Json::string(self.approved_by_name)
  obj["approvedAt"] = opt_str_json(self.approved_at)
  obj["rejectReason"] = Json::string(self.reject_reason)
  obj["requireNda"] = Json::boolean(self.require_nda)
  obj["ndaSigned"] = Json::boolean(self.nda_signed)
  obj["ndaSignedAt"] = opt_str_json(self.nda_signed_at)
  obj["ndaSignerName"] = Json::string(self.nda_signer_name)
  obj["ndaSignatureData"] = if include_signature {
    Json::string(self.nda_signature_data)
  } else {
    Json::string("")
  }
  obj["hasNdaSignature"] = Json::boolean(self.nda_signature_data != "")
  obj["ndaVersion"] = Json::string(self.nda_version)
  obj["checkedInAt"] = opt_str_json(self.checked_in_at)
  obj["checkedInBy"] = opt_int_json(self.checked_in_by)
  obj["checkedInByName"] = Json::string(self.checked_in_by_name)
  obj["checkedOutAt"] = opt_str_json(self.checked_out_at)
  obj["checkedOutBy"] = opt_int_json(self.checked_out_by)
  obj["checkedOutByName"] = Json::string(self.checked_out_by_name)
  obj["arrivalNotified"] = Json::boolean(self.arrival_notified)
  obj["arrivalNotifiedAt"] = opt_str_json(self.arrival_notified_at)
  obj["arrivalNotifyStatus"] = Json::string(self.arrival_notify_status)
  obj["isOverstay"] = Json::boolean(overstay.is_overstay)
  obj["stayMinutes"] = Json::number(overstay.stay_minutes.to_double())
  obj["overstayReason"] = Json::string(overstay.reason)
  obj["overstayAlertedAt"] = opt_str_json(self.overstay_alerted_at)
  obj["overstayAlertCount"] = Json::number(
    self.overstay_alert_count.to_double(),
  )
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
/// Privacy-safe public view of a visitor pass (no host userid, no internal operator IDs,
/// passCode only shown once approved/checked_in/checked_out).
pub fn VisitRecord::to_public_json(
  self : VisitRecord,
  settings : VisitorSettings,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["passToken"] = Json::string(self.pass_token)
  let show_pass = self.status == "approved" ||
    self.status == "checked_in" ||
    self.status == "checked_out"
  obj["passCode"] = if show_pass {
    Json::string(self.pass_code)
  } else {
    Json::string("")
  }
  obj["status"] = Json::string(self.status)
  obj["visitorName"] = Json::string(self.visitor_name)
  obj["visitorPhoneMasked"] = Json::string(mask_phone(self.visitor_phone))
  obj["visitorCompany"] = Json::string(self.visitor_company)
  obj["purpose"] = Json::string(self.purpose)
  obj["expectedAt"] = Json::string(self.expected_at)
  obj["expectedEndAt"] = Json::string(self.expected_end_at)
  obj["companionCount"] = Json::number(self.companion_count.to_double())
  obj["companions"] = Json::array(
    self.companions.map(c => c.to_public_json()),
  )
  obj["plateNumber"] = Json::string(self.plate_number)
  obj["parkingSpotCode"] = Json::string(self.parking_spot_code)
  obj["belongings"] = Json::string(self.belongings)
  obj["receptionLocation"] = Json::string(self.reception_location)
  obj["hostName"] = Json::string(self.host_name)
  obj["hostDept"] = Json::string(self.host_dept)
  obj["rejectReason"] = Json::string(self.reject_reason)
  obj["requireNda"] = Json::boolean(self.require_nda)
  obj["ndaSigned"] = Json::boolean(self.nda_signed)
  obj["ndaSignedAt"] = opt_str_json(self.nda_signed_at)
  obj["ndaSignerName"] = Json::string(self.nda_signer_name)
  obj["ndaSignatureData"] = Json::string(self.nda_signature_data)
  obj["ndaTitle"] = Json::string(settings.nda_title)
  obj["ndaContent"] = Json::string(settings.nda_content)
  obj["ndaVersion"] = Json::string(
    if self.nda_version != "" { self.nda_version } else { settings.nda_version },
  )
  obj["checkedInAt"] = opt_str_json(self.checked_in_at)
  obj["checkedOutAt"] = opt_str_json(self.checked_out_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct FrequentVisitor {
  id : String
  owner_userid : Int32
  is_shared : Bool
  visitor_name : String
  visitor_phone : String
  visitor_company : String
  visitor_id_no : String
  plate_number : String
  default_purpose : String
  visit_count : Int32
  last_visit_at : String?
  notes : String
  created_at : String
  updated_at : String
}

///|
pub fn FrequentVisitor::to_json(self : FrequentVisitor) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["isShared"] = Json::boolean(self.is_shared)
  obj["visitorName"] = Json::string(self.visitor_name)
  obj["visitorPhone"] = Json::string(self.visitor_phone)
  obj["visitorCompany"] = Json::string(self.visitor_company)
  obj["visitorIdNo"] = Json::string(self.visitor_id_no)
  obj["plateNumber"] = Json::string(self.plate_number)
  obj["defaultPurpose"] = Json::string(self.default_purpose)
  obj["visitCount"] = Json::number(self.visit_count.to_double())
  obj["lastVisitAt"] = opt_str_json(self.last_visit_at)
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct BlacklistRule {
  id : String
  match_type : String
  match_value : String
  reason : String
  active : Bool
  hit_count : Int32
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
}

///|
pub fn BlacklistRule::to_json(self : BlacklistRule) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["matchType"] = Json::string(self.match_type)
  obj["matchValue"] = Json::string(self.match_value)
  obj["reason"] = Json::string(self.reason)
  obj["active"] = Json::boolean(self.active)
  obj["hitCount"] = Json::number(self.hit_count.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct BlacklistLog {
  id : String
  rule_id : String
  match_type : String
  match_value : String
  stage : String
  visitor_name : String
  visitor_phone : String
  visitor_company : String
  visitor_id_no : String
  operator_name : String
  reason : String
  created_at : String
}

///|
pub fn BlacklistLog::to_json(self : BlacklistLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ruleId"] = Json::string(self.rule_id)
  obj["matchType"] = Json::string(self.match_type)
  obj["matchValue"] = Json::string(self.match_value)
  obj["stage"] = Json::string(self.stage)
  obj["visitorName"] = Json::string(self.visitor_name)
  obj["visitorPhone"] = Json::string(self.visitor_phone)
  obj["visitorCompany"] = Json::string(self.visitor_company)
  obj["visitorIdNo"] = Json::string(self.visitor_id_no)
  obj["operatorName"] = Json::string(self.operator_name)
  obj["reason"] = Json::string(self.reason)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct DashboardStats {
  in_house_today : Int32
  expected_today : Int32
  pending_approval : Int32
  total_visits : Int32
  checked_out_today : Int32
  blacklist_hits : Int32
  frequent_count : Int32
  blacklist_rule_count : Int32
  overstay_count : Int32
  parking_total : Int32
  parking_occupied : Int32
  parking_available : Int32
}

///|
pub fn DashboardStats::to_json(self : DashboardStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["inHouseToday"] = Json::number(self.in_house_today.to_double())
  obj["expectedToday"] = Json::number(self.expected_today.to_double())
  obj["pendingApproval"] = Json::number(self.pending_approval.to_double())
  obj["totalVisits"] = Json::number(self.total_visits.to_double())
  obj["checkedOutToday"] = Json::number(self.checked_out_today.to_double())
  obj["blacklistHits"] = Json::number(self.blacklist_hits.to_double())
  obj["frequentCount"] = Json::number(self.frequent_count.to_double())
  obj["blacklistRuleCount"] = Json::number(
    self.blacklist_rule_count.to_double(),
  )
  obj["overstayCount"] = Json::number(self.overstay_count.to_double())
  obj["parkingTotal"] = Json::number(self.parking_total.to_double())
  obj["parkingOccupied"] = Json::number(self.parking_occupied.to_double())
  obj["parkingAvailable"] = Json::number(self.parking_available.to_double())
  Json::object(obj)
}

///|
pub(all) struct DailyTrendPoint {
  date : String
  label : String
  total : Int32
  guest_total : Int32
  invite_count : Int32
  public_count : Int32
  kiosk_count : Int32
}

///|
pub fn DailyTrendPoint::to_json(self : DailyTrendPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["label"] = Json::string(self.label)
  obj["total"] = Json::number(self.total.to_double())
  obj["guestTotal"] = Json::number(self.guest_total.to_double())
  obj["inviteCount"] = Json::number(self.invite_count.to_double())
  obj["publicCount"] = Json::number(self.public_count.to_double())
  obj["kioskCount"] = Json::number(self.kiosk_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct TopCompanyItem {
  company : String
  visit_count : Int32
  guest_count : Int32
}

///|
pub fn TopCompanyItem::to_json(self : TopCompanyItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["company"] = Json::string(self.company)
  obj["visitCount"] = Json::number(self.visit_count.to_double())
  obj["guestCount"] = Json::number(self.guest_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct AnalyticsReport {
  days : Int32
  total_visits : Int32
  total_guests : Int32
  daily_trend : Array[DailyTrendPoint]
  top_companies : Array[TopCompanyItem]
  nda_required_count : Int32
  nda_signed_count : Int32
  nda_sign_rate : Int32
  completed_count : Int32
  avg_stay_minutes : Int32
  overstay_count : Int32
  overstay_rate : Int32
  invite_count : Int32
  public_count : Int32
  kiosk_count : Int32
  parking_total : Int32
  parking_occupied : Int32
  parking_available : Int32
  parking_disabled : Int32
  parking_occupancy_rate : Int32
  parking_spots : Array[ParkingSpot]
}

///|
pub fn AnalyticsReport::to_json(self : AnalyticsReport) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["days"] = Json::number(self.days.to_double())
  obj["totalVisits"] = Json::number(self.total_visits.to_double())
  obj["totalGuests"] = Json::number(self.total_guests.to_double())
  obj["dailyTrend"] = Json::array(self.daily_trend.map(p => p.to_json()))
  obj["topCompanies"] = Json::array(self.top_companies.map(c => c.to_json()))
  let nda : Map[String, Json] = Map([])
  nda["requiredCount"] = Json::number(self.nda_required_count.to_double())
  nda["signedCount"] = Json::number(self.nda_signed_count.to_double())
  nda["rate"] = Json::number(self.nda_sign_rate.to_double())
  obj["ndaStats"] = Json::object(nda)
  let stay : Map[String, Json] = Map([])
  stay["completedCount"] = Json::number(self.completed_count.to_double())
  stay["avgStayMinutes"] = Json::number(self.avg_stay_minutes.to_double())
  stay["overstayCount"] = Json::number(self.overstay_count.to_double())
  stay["overstayRate"] = Json::number(self.overstay_rate.to_double())
  obj["stayStats"] = Json::object(stay)
  let src : Map[String, Json] = Map([])
  src["invite"] = Json::number(self.invite_count.to_double())
  src["public"] = Json::number(self.public_count.to_double())
  src["kiosk"] = Json::number(self.kiosk_count.to_double())
  obj["sourceBreakdown"] = Json::object(src)
  let pk : Map[String, Json] = Map([])
  pk["total"] = Json::number(self.parking_total.to_double())
  pk["occupied"] = Json::number(self.parking_occupied.to_double())
  pk["available"] = Json::number(self.parking_available.to_double())
  pk["disabled"] = Json::number(self.parking_disabled.to_double())
  pk["occupancyRate"] = Json::number(self.parking_occupancy_rate.to_double())
  pk["spots"] = Json::array(self.parking_spots.map(s => s.to_json()))
  obj["parkingStats"] = Json::object(pk)
  Json::object(obj)
}

///|
pub(all) struct CompanionInput {
  name : String
  phone : String
  id_no : String
}

///|
pub fn parse_companions_input(m : Map[String, Json]) -> Array[CompanionInput] {
  let out : Array[CompanionInput] = []
  match m.get("companions") {
    Some(Array(items)) =>
      for item in items {
        if item is Object(cm) {
          let name = json_str(cm, "name", "").trim().to_owned()
          if name != "" {
            out.push({
              name,
              phone: json_str(cm, "phone", "").trim().to_owned(),
              id_no: json_str(cm, "idNo", "").trim().to_owned(),
            })
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_string_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        if item is String(s) {
          let t = s.trim().to_owned()
          if t != "" {
            out.push(t)
          }
        }
      }
    _ => ()
  }
  out
}

///|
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
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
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
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch {
      _ => default_val
    }
    _ => default_val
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
      if l == "true" || l == "1" || l == "yes" {
        true
      } else if l == "false" || l == "0" || l == "no" {
        false
      } else {
        default_val
      }
    }
    _ => default_val
  }
}
