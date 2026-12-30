///|
/// Domain types, configuration, JSON helpers, and serializers for Shop Floor.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "车间报工助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  planner_user_ids : Array[Int32]
  lead_user_ids : Array[Int32]
  operator_user_ids : Array[Int32]
  qa_user_ids : Array[Int32]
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
  is_planner : Bool
  is_lead : Bool
  is_operator : Bool
  is_qa : Bool
  token : String
}

///|
pub fn AuthUser::can_plan(self : AuthUser) -> Bool {
  self.is_admin || self.is_planner
}

///|
pub fn AuthUser::can_lead(self : AuthUser) -> Bool {
  self.is_admin || self.is_planner || self.is_lead
}

///|
pub fn AuthUser::can_qa(self : AuthUser) -> Bool {
  self.is_admin || self.is_qa
}

///|
pub fn AuthUser::can_operate(self : AuthUser) -> Bool {
  self.is_admin || self.is_lead || self.is_operator || self.is_planner
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isPlanner"] = Json::boolean(self.is_planner)
  obj["isLead"] = Json::boolean(self.is_lead)
  obj["isOperator"] = Json::boolean(self.is_operator)
  obj["isQa"] = Json::boolean(self.is_qa)
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("admin"))
  }
  if self.is_planner {
    roles.push(Json::string("planner"))
  }
  if self.is_lead {
    roles.push(Json::string("lead"))
  }
  if self.is_qa {
    roles.push(Json::string("qa"))
  }
  if self.is_operator {
    roles.push(Json::string("operator"))
  }
  obj["roles"] = Json::array(roles)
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
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub(all) struct RouteStep {
  id : String
  route_id : String
  step_seq : Int32
  step_code : String
  step_name : String
  station_code : String
  station_name : String
  team_dept_id : Int32
  team_name : String
  std_minutes_per_unit : Int32
  require_qa : Bool
  allow_skip : Bool
  authorized_operator_ids : Array[Int32]
}

///|
pub fn RouteStep::to_json(self : RouteStep) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["routeId"] = Json::string(self.route_id)
  obj["stepSeq"] = Json::number(self.step_seq.to_double())
  obj["stepCode"] = Json::string(self.step_code)
  obj["stepName"] = Json::string(self.step_name)
  obj["stationCode"] = Json::string(self.station_code)
  obj["stationName"] = Json::string(self.station_name)
  obj["teamDeptId"] = Json::number(self.team_dept_id.to_double())
  obj["teamName"] = Json::string(self.team_name)
  obj["stdMinutesPerUnit"] = Json::number(self.std_minutes_per_unit.to_double())
  obj["requireQa"] = Json::boolean(self.require_qa)
  obj["allowSkip"] = Json::boolean(self.allow_skip)
  obj["authorizedOperatorIds"] = Json::array(
    self.authorized_operator_ids.map(fn(id) { Json::number(id.to_double()) }),
  )
  Json::object(obj)
}

///|
pub(all) struct RouteTemplate {
  id : String
  route_code : String
  product_code : String
  product_name : String
  version : Int32
  unit : String
  qty_precision : Int32
  status : String
  is_frozen : Bool
  description : String
  created_at : String
  updated_at : String
  steps : Array[RouteStep]
}

///|
pub fn RouteTemplate::to_json(self : RouteTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["routeCode"] = Json::string(self.route_code)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["version"] = Json::number(self.version.to_double())
  obj["unit"] = Json::string(self.unit)
  obj["qtyPrecision"] = Json::number(self.qty_precision.to_double())
  obj["status"] = Json::string(self.status)
  obj["isFrozen"] = Json::boolean(self.is_frozen)
  obj["description"] = Json::string(self.description)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["steps"] = Json::array(self.steps.map(fn(s) { s.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct ShiftTemplate {
  id : String
  shift_code : String
  shift_name : String
  start_time : String
  end_time : String
  crosses_midnight : Bool
  timezone : String
  team_dept_id : Int32
  team_name : String
  active : Bool
}

///|
pub fn ShiftTemplate::to_json(self : ShiftTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["shiftCode"] = Json::string(self.shift_code)
  obj["shiftName"] = Json::string(self.shift_name)
  obj["startTime"] = Json::string(self.start_time)
  obj["endTime"] = Json::string(self.end_time)
  obj["crossesMidnight"] = Json::boolean(self.crosses_midnight)
  obj["timezone"] = Json::string(self.timezone)
  obj["teamDeptId"] = Json::number(self.team_dept_id.to_double())
  obj["teamName"] = Json::string(self.team_name)
  obj["active"] = Json::boolean(self.active)
  Json::object(obj)
}

///|
pub(all) struct Operation {
  id : String
  lot_id : String
  lot_no : String
  lot_type : String
  wo_id : String
  wo_no : String
  product_code : String
  product_name : String
  unit : String
  step_seq : Int32
  step_code : String
  step_name : String
  station_code : String
  station_name : String
  team_dept_id : Int32
  team_name : String
  is_terminal : Bool
  require_qa : Bool
  status : String
  received_qty : Int32
  rework_in_qty : Int32
  material_issued_qty : Int32
  wip_qty : Int32
  good_retained_qty : Int32
  good_transferred_qty : Int32
  hold_qty : Int32
  scrap_qty : Int32
  rework_out_qty : Int32
  first_pass_inspected : Int32
  first_pass_good : Int32
  claimed_by : Int32
  claimed_by_name : String
  assigned_operator_ids : Array[Int32]
  pause_reason : String
  started_at : String
  last_report_at : String
  version : Int32
  updated_at : String
}

///|
pub fn Operation::is_balanced(self : Operation) -> Bool {
  let lhs = self.received_qty + self.rework_in_qty
  let rhs = self.wip_qty +
    self.good_retained_qty +
    self.good_transferred_qty +
    self.hold_qty +
    self.scrap_qty +
    self.rework_out_qty
  lhs == rhs &&
  self.received_qty >= 0 &&
  self.rework_in_qty >= 0 &&
  self.wip_qty >= 0 &&
  self.good_retained_qty >= 0 &&
  self.good_transferred_qty >= 0 &&
  self.hold_qty >= 0 &&
  self.scrap_qty >= 0 &&
  self.rework_out_qty >= 0
}

///|
pub fn Operation::to_json(self : Operation) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["lotType"] = Json::string(self.lot_type)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["unit"] = Json::string(self.unit)
  obj["stepSeq"] = Json::number(self.step_seq.to_double())
  obj["stepCode"] = Json::string(self.step_code)
  obj["stepName"] = Json::string(self.step_name)
  obj["stationCode"] = Json::string(self.station_code)
  obj["stationName"] = Json::string(self.station_name)
  obj["teamDeptId"] = Json::number(self.team_dept_id.to_double())
  obj["teamName"] = Json::string(self.team_name)
  obj["isTerminal"] = Json::boolean(self.is_terminal)
  obj["requireQa"] = Json::boolean(self.require_qa)
  obj["status"] = Json::string(self.status)
  obj["receivedQty"] = Json::number(self.received_qty.to_double())
  obj["reworkInQty"] = Json::number(self.rework_in_qty.to_double())
  obj["materialIssuedQty"] = Json::number(self.material_issued_qty.to_double())
  obj["wipQty"] = Json::number(self.wip_qty.to_double())
  obj["goodRetainedQty"] = Json::number(self.good_retained_qty.to_double())
  obj["goodTransferredQty"] = Json::number(
    self.good_transferred_qty.to_double(),
  )
  obj["holdQty"] = Json::number(self.hold_qty.to_double())
  obj["scrapQty"] = Json::number(self.scrap_qty.to_double())
  obj["reworkOutQty"] = Json::number(self.rework_out_qty.to_double())
  obj["firstPassInspected"] = Json::number(
    self.first_pass_inspected.to_double(),
  )
  obj["firstPassGood"] = Json::number(self.first_pass_good.to_double())
  obj["claimedBy"] = Json::number(self.claimed_by.to_double())
  obj["claimedByName"] = Json::string(self.claimed_by_name)
  obj["assignedOperatorIds"] = Json::array(
    self.assigned_operator_ids.map(fn(id) { Json::number(id.to_double()) }),
  )
  obj["pauseReason"] = Json::string(self.pause_reason)
  obj["startedAt"] = Json::string(self.started_at)
  obj["lastReportAt"] = Json::string(self.last_report_at)
  obj["version"] = Json::number(self.version.to_double())
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["balanced"] = Json::boolean(self.is_balanced())
  Json::object(obj)
}

///|
pub(all) struct Lot {
  id : String
  lot_no : String
  wo_id : String
  wo_no : String
  parent_lot_id : String
  lot_type : String
  lot_qty : Int32
  current_step_seq : Int32
  status : String
  shift_date : String
  team_dept_id : Int32
  team_name : String
  qr_code : String
  version : Int32
  notes : String
  created_at : String
  updated_at : String
  operations : Array[Operation]
}

///|
pub fn Lot::to_json(self : Lot) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["parentLotId"] = Json::string(self.parent_lot_id)
  obj["lotType"] = Json::string(self.lot_type)
  obj["lotQty"] = Json::number(self.lot_qty.to_double())
  obj["currentStepSeq"] = Json::number(self.current_step_seq.to_double())
  obj["status"] = Json::string(self.status)
  obj["shiftDate"] = Json::string(self.shift_date)
  obj["teamDeptId"] = Json::number(self.team_dept_id.to_double())
  obj["teamName"] = Json::string(self.team_name)
  obj["qrCode"] = Json::string(self.qr_code)
  obj["version"] = Json::number(self.version.to_double())
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["operations"] = Json::array(self.operations.map(fn(o) { o.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct LotLink {
  id : String
  parent_lot_id : String
  parent_lot_no : String
  child_lot_id : String
  child_lot_no : String
  link_type : String
  source_op_id : String
  target_step_seq : Int32
  qty : Int32
  reason : String
  created_by : Int32
  created_by_name : String
  created_at : String
}

///|
pub fn LotLink::to_json(self : LotLink) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["parentLotId"] = Json::string(self.parent_lot_id)
  obj["parentLotNo"] = Json::string(self.parent_lot_no)
  obj["childLotId"] = Json::string(self.child_lot_id)
  obj["childLotNo"] = Json::string(self.child_lot_no)
  obj["linkType"] = Json::string(self.link_type)
  obj["sourceOpId"] = Json::string(self.source_op_id)
  obj["targetStepSeq"] = Json::number(self.target_step_seq.to_double())
  obj["qty"] = Json::number(self.qty.to_double())
  obj["reason"] = Json::string(self.reason)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ConservationSummary {
  released_qty : Int32
  terminal_net_good_qty : Int32
  total_wip_qty : Int32
  total_hold_qty : Int32
  total_scrap_qty : Int32
  total_in_transit_qty : Int32
  total_rework_qty : Int32
  first_pass_inspected : Int32
  first_pass_good : Int32
  fpy_rate : Double?
  balanced : Bool
  can_close : Bool
  blockers : Array[String]
}

///|
pub fn ConservationSummary::to_json(self : ConservationSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["releasedQty"] = Json::number(self.released_qty.to_double())
  obj["terminalNetGoodQty"] = Json::number(
    self.terminal_net_good_qty.to_double(),
  )
  obj["totalWipQty"] = Json::number(self.total_wip_qty.to_double())
  obj["totalHoldQty"] = Json::number(self.total_hold_qty.to_double())
  obj["totalScrapQty"] = Json::number(self.total_scrap_qty.to_double())
  obj["totalInTransitQty"] = Json::number(self.total_in_transit_qty.to_double())
  obj["totalReworkQty"] = Json::number(self.total_rework_qty.to_double())
  obj["firstPassInspected"] = Json::number(
    self.first_pass_inspected.to_double(),
  )
  obj["firstPassGood"] = Json::number(self.first_pass_good.to_double())
  obj["fpyRate"] = match self.fpy_rate {
    Some(r) => Json::number(r)
    None => Json::null()
  }
  obj["balanced"] = Json::boolean(self.balanced)
  obj["canClose"] = Json::boolean(self.can_close)
  obj["blockers"] = Json::array(self.blockers.map(fn(s) { Json::string(s) }))
  Json::object(obj)
}

///|
pub(all) struct WorkOrder {
  id : String
  wo_no : String
  product_code : String
  product_name : String
  route_id : String
  route_code : String
  route_version : Int32
  unit : String
  planned_qty : Int32
  released_qty : Int32
  status : String
  priority : String
  team_dept_id : Int32
  team_name : String
  shift_id : String
  shift_name : String
  shift_date : String
  due_date : String
  customer_ref : String
  pause_reason : String
  version : Int32
  notes : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  closed_at : String
  lots : Array[Lot]
  links : Array[LotLink]
  conservation : ConservationSummary
}

///|
pub fn WorkOrder::to_json(self : WorkOrder) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["productCode"] = Json::string(self.product_code)
  obj["productName"] = Json::string(self.product_name)
  obj["routeId"] = Json::string(self.route_id)
  obj["routeCode"] = Json::string(self.route_code)
  obj["routeVersion"] = Json::number(self.route_version.to_double())
  obj["unit"] = Json::string(self.unit)
  obj["plannedQty"] = Json::number(self.planned_qty.to_double())
  obj["releasedQty"] = Json::number(self.released_qty.to_double())
  obj["status"] = Json::string(self.status)
  obj["priority"] = Json::string(self.priority)
  obj["teamDeptId"] = Json::number(self.team_dept_id.to_double())
  obj["teamName"] = Json::string(self.team_name)
  obj["shiftId"] = Json::string(self.shift_id)
  obj["shiftName"] = Json::string(self.shift_name)
  obj["shiftDate"] = Json::string(self.shift_date)
  obj["dueDate"] = Json::string(self.due_date)
  obj["customerRef"] = Json::string(self.customer_ref)
  obj["pauseReason"] = Json::string(self.pause_reason)
  obj["version"] = Json::number(self.version.to_double())
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["closedAt"] = Json::string(self.closed_at)
  obj["lots"] = Json::array(self.lots.map(fn(l) { l.to_json() }))
  obj["links"] = Json::array(self.links.map(fn(l) { l.to_json() }))
  obj["conservation"] = self.conservation.to_json()
  Json::object(obj)
}

///|
pub(all) struct Report {
  id : String
  report_no : String
  op_id : String
  lot_id : String
  lot_no : String
  wo_id : String
  wo_no : String
  step_seq : Int32
  step_name : String
  station_code : String
  operator_id : Int32
  operator_name : String
  shift_id : String
  shift_date : String
  is_rework : Bool
  good_qty : Int32
  hold_qty : Int32
  scrap_qty : Int32
  material_qty : Int32
  defect_code : String
  defect_reason : String
  photo_ids : Array[String]
  notes : String
  device_event_id : String
  op_version_snapshot : Int32
  source : String
  is_reversed : Bool
  reversed_by_id : String
  created_at : String
}

///|
pub fn Report::to_json(self : Report) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["reportNo"] = Json::string(self.report_no)
  obj["opId"] = Json::string(self.op_id)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["stepSeq"] = Json::number(self.step_seq.to_double())
  obj["stepName"] = Json::string(self.step_name)
  obj["stationCode"] = Json::string(self.station_code)
  obj["operatorId"] = Json::number(self.operator_id.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["shiftId"] = Json::string(self.shift_id)
  obj["shiftDate"] = Json::string(self.shift_date)
  obj["isRework"] = Json::boolean(self.is_rework)
  obj["goodQty"] = Json::number(self.good_qty.to_double())
  obj["holdQty"] = Json::number(self.hold_qty.to_double())
  obj["scrapQty"] = Json::number(self.scrap_qty.to_double())
  obj["materialQty"] = Json::number(self.material_qty.to_double())
  obj["defectCode"] = Json::string(self.defect_code)
  obj["defectReason"] = Json::string(self.defect_reason)
  obj["photoIds"] = Json::array(self.photo_ids.map(fn(s) { Json::string(s) }))
  obj["notes"] = Json::string(self.notes)
  obj["deviceEventId"] = Json::string(self.device_event_id)
  obj["opVersionSnapshot"] = Json::number(self.op_version_snapshot.to_double())
  obj["source"] = Json::string(self.source)
  obj["isReversed"] = Json::boolean(self.is_reversed)
  obj["reversedById"] = Json::string(self.reversed_by_id)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Transfer {
  id : String
  transfer_no : String
  lot_id : String
  lot_no : String
  wo_id : String
  wo_no : String
  from_op_id : String
  to_op_id : String
  from_step_seq : Int32
  to_step_seq : Int32
  from_step_name : String
  to_step_name : String
  qty : Int32
  status : String
  scan_token : String
  handed_by : Int32
  handed_by_name : String
  received_by : Int32
  received_by_name : String
  handed_at : String
  received_at : String
  device_event_id : String
}

///|
pub fn Transfer::to_json(self : Transfer) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["transferNo"] = Json::string(self.transfer_no)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["fromOpId"] = Json::string(self.from_op_id)
  obj["toOpId"] = Json::string(self.to_op_id)
  obj["fromStepSeq"] = Json::number(self.from_step_seq.to_double())
  obj["toStepSeq"] = Json::number(self.to_step_seq.to_double())
  obj["fromStepName"] = Json::string(self.from_step_name)
  obj["toStepName"] = Json::string(self.to_step_name)
  obj["qty"] = Json::number(self.qty.to_double())
  obj["status"] = Json::string(self.status)
  obj["scanToken"] = Json::string(self.scan_token)
  obj["handedBy"] = Json::number(self.handed_by.to_double())
  obj["handedByName"] = Json::string(self.handed_by_name)
  obj["receivedBy"] = Json::number(self.received_by.to_double())
  obj["receivedByName"] = Json::string(self.received_by_name)
  obj["handedAt"] = Json::string(self.handed_at)
  obj["receivedAt"] = Json::string(self.received_at)
  obj["deviceEventId"] = Json::string(self.device_event_id)
  Json::object(obj)
}

///|
pub(all) struct QualityDisposition {
  id : String
  disp_no : String
  op_id : String
  lot_id : String
  lot_no : String
  wo_id : String
  wo_no : String
  step_seq : Int32
  step_name : String
  qty : Int32
  decision : String
  target_step_seq : Int32
  rework_lot_id : String
  rework_lot_no : String
  defect_code : String
  defect_reason : String
  photo_ids : Array[String]
  inspector_id : Int32
  inspector_name : String
  notes : String
  created_at : String
}

///|
pub fn QualityDisposition::to_json(self : QualityDisposition) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["dispNo"] = Json::string(self.disp_no)
  obj["opId"] = Json::string(self.op_id)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["stepSeq"] = Json::number(self.step_seq.to_double())
  obj["stepName"] = Json::string(self.step_name)
  obj["qty"] = Json::number(self.qty.to_double())
  obj["decision"] = Json::string(self.decision)
  obj["targetStepSeq"] = Json::number(self.target_step_seq.to_double())
  obj["reworkLotId"] = Json::string(self.rework_lot_id)
  obj["reworkLotNo"] = Json::string(self.rework_lot_no)
  obj["defectCode"] = Json::string(self.defect_code)
  obj["defectReason"] = Json::string(self.defect_reason)
  obj["photoIds"] = Json::array(self.photo_ids.map(fn(s) { Json::string(s) }))
  obj["inspectorId"] = Json::number(self.inspector_id.to_double())
  obj["inspectorName"] = Json::string(self.inspector_name)
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Reversal {
  id : String
  reversal_no : String
  original_report_id : String
  original_report_no : String
  op_id : String
  lot_id : String
  lot_no : String
  wo_id : String
  wo_no : String
  reversed_good_qty : Int32
  reversed_hold_qty : Int32
  reversed_scrap_qty : Int32
  reason : String
  requested_by : Int32
  requested_by_name : String
  approved_by : Int32
  approved_by_name : String
  status : String
  created_at : String
}

///|
pub fn Reversal::to_json(self : Reversal) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["reversalNo"] = Json::string(self.reversal_no)
  obj["originalReportId"] = Json::string(self.original_report_id)
  obj["originalReportNo"] = Json::string(self.original_report_no)
  obj["opId"] = Json::string(self.op_id)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["reversedGoodQty"] = Json::number(self.reversed_good_qty.to_double())
  obj["reversedHoldQty"] = Json::number(self.reversed_hold_qty.to_double())
  obj["reversedScrapQty"] = Json::number(self.reversed_scrap_qty.to_double())
  obj["reason"] = Json::string(self.reason)
  obj["requestedBy"] = Json::number(self.requested_by.to_double())
  obj["requestedByName"] = Json::string(self.requested_by_name)
  obj["approvedBy"] = Json::number(self.approved_by.to_double())
  obj["approvedByName"] = Json::string(self.approved_by_name)
  obj["status"] = Json::string(self.status)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct DowntimeEvent {
  id : String
  op_id : String
  lot_id : String
  lot_no : String
  wo_id : String
  wo_no : String
  station_code : String
  step_name : String
  category : String
  reason : String
  started_at : String
  resumed_at : String
  duration_minutes : Int32
  reported_by : Int32
  reported_by_name : String
}

///|
pub fn DowntimeEvent::to_json(self : DowntimeEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["opId"] = Json::string(self.op_id)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["woId"] = Json::string(self.wo_id)
  obj["woNo"] = Json::string(self.wo_no)
  obj["stationCode"] = Json::string(self.station_code)
  obj["stepName"] = Json::string(self.step_name)
  obj["category"] = Json::string(self.category)
  obj["reason"] = Json::string(self.reason)
  obj["startedAt"] = Json::string(self.started_at)
  obj["resumedAt"] = Json::string(self.resumed_at)
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["reportedBy"] = Json::number(self.reported_by.to_double())
  obj["reportedByName"] = Json::string(self.reported_by_name)
  Json::object(obj)
}

///|
pub(all) struct ScreenGrant {
  id : String
  token_prefix : String
  site_name : String
  team_dept_id : Int32
  team_name : String
  station_code : String
  expires_at : String
  revoked_at : String
  has_passcode : Bool
  created_by : Int32
  created_by_name : String
  created_at : String
}

///|
pub fn ScreenGrant::to_json(self : ScreenGrant) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["tokenPrefix"] = Json::string(self.token_prefix)
  obj["siteName"] = Json::string(self.site_name)
  obj["teamDeptId"] = Json::number(self.team_dept_id.to_double())
  obj["teamName"] = Json::string(self.team_name)
  obj["stationCode"] = Json::string(self.station_code)
  obj["expiresAt"] = Json::string(self.expires_at)
  obj["revokedAt"] = Json::string(self.revoked_at)
  obj["hasPasscode"] = Json::boolean(self.has_passcode)
  obj["active"] = Json::boolean(self.revoked_at == "")
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct OfflineConflict {
  id : String
  operator_id : Int32
  operator_name : String
  device_event_id : String
  op_id : String
  lot_id : String
  lot_no : String
  payload_json : String
  conflict_reason : String
  status : String
  created_at : String
}

///|
pub fn OfflineConflict::to_json(self : OfflineConflict) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["operatorId"] = Json::number(self.operator_id.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["deviceEventId"] = Json::string(self.device_event_id)
  obj["opId"] = Json::string(self.op_id)
  obj["lotId"] = Json::string(self.lot_id)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["conflictReason"] = Json::string(self.conflict_reason)
  obj["status"] = Json::string(self.status)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct UploadFile {
  id : String
  ref_type : String
  ref_id : String
  filename : String
  ext : String
  mime : String
  size_bytes : Int32
  sha256 : String
  storage_path : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn UploadFile::to_json(self : UploadFile) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["refType"] = Json::string(self.ref_type)
  obj["refId"] = Json::string(self.ref_id)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mime"] = Json::string(self.mime)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["sha256"] = Json::string(self.sha256)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AuditEvent {
  id : String
  actor_id : Int32
  actor_name : String
  action : String
  entity_type : String
  entity_id : String
  before_state : String
  after_state : String
  reason : String
  source : String
  created_at : String
}

///|
pub fn AuditEvent::to_json(self : AuditEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["action"] = Json::string(self.action)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["beforeState"] = Json::string(self.before_state)
  obj["afterState"] = Json::string(self.after_state)
  obj["reason"] = Json::string(self.reason)
  obj["source"] = Json::string(self.source)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ReportSubmitInput {
  op_id : String
  good_qty : Int32
  hold_qty : Int32
  scrap_qty : Int32
  material_qty : Int32
  defect_code : String
  defect_reason : String
  photo_ids : Array[String]
  notes : String
  device_event_id : String
  op_version_snapshot : Int32
  offline_sync : Bool
  original_operator_id : Int32
  shift_id : String
  shift_date : String
}

///|
pub(all) struct RouteStepInput {
  step_seq : Int32
  step_code : String
  step_name : String
  station_code : String
  station_name : String
  team_dept_id : Int32
  team_name : String
  std_minutes_per_unit : Int32
  require_qa : Bool
  allow_skip : Bool
  authorized_operator_ids : Array[Int32]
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
pub fn json_i64(
  m : Map[String, Json],
  key : String,
  default_val : Int64,
) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s.trim().to_owned()) catch { _ => default_val }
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
      l == "true" || l == "1" || l == "yes"
    }
    _ => default_val
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  if m.get(key) is Some(Array(arr)) {
    for item in arr {
      if item is String(s) && s.trim().to_owned() != "" {
        out.push(s.trim().to_owned())
      }
    }
  }
  out
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  if m.get(key) is Some(Array(arr)) {
    for item in arr {
      match item {
        Number(n, ..) => {
          let v = n.to_int()
          if v > 0 {
            out.push(v)
          }
        }
        String(s) => {
          let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
          if v > 0 {
            out.push(v)
          }
        }
        _ => ()
      }
    }
  }
  out
}

///|
pub fn parse_json_str_list(raw : String) -> Array[String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[String] = []
  if parsed is Array(arr) {
    for item in arr {
      if item is String(s) && s != "" {
        out.push(s)
      }
    }
  }
  out
}

///|
pub fn parse_json_int_list(raw : String) -> Array[Int32] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[Int32] = []
  if parsed is Array(arr) {
    for item in arr {
      match item {
        Number(n, ..) => out.push(n.to_int())
        String(s) => {
          let v = @string.parse_int(s) catch { _ => 0 }
          if v > 0 {
            out.push(v)
          }
        }
        _ => ()
      }
    }
  }
  out
}

///|
pub fn encode_str_list(items : Array[String]) -> String {
  Json::array(items.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn encode_int_list(items : Array[Int32]) -> String {
  Json::array(items.map(fn(v) { Json::number(v.to_double()) })).stringify()
}
