///|
/// Core types, constants, and JSON serialization helpers for DooTask Fleet.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "车队管理助手"

///|
pub const DEFAULT_ALERT_DAYS : Int32 = 30

///|
pub const DEFAULT_ALERT_KM : Int32 = 1000

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_alert_dialog_id : Int32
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
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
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
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["desc"] = Json::string(self.desc)
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct FleetSettings {
  alert_dialog_id : Int32
  alert_dialog_name : String
  alert_days_before : Int32
  alert_km_before : Int32
  last_alert_digest_date : String
}

///|
pub fn FleetSettings::to_json(self : FleetSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["alertDialogId"] = Json::number(self.alert_dialog_id.to_double())
  obj["alertDialogName"] = Json::string(self.alert_dialog_name)
  obj["alertDaysBefore"] = Json::number(self.alert_days_before.to_double())
  obj["alertKmBefore"] = Json::number(self.alert_km_before.to_double())
  obj["lastAlertDigestDate"] = Json::string(self.last_alert_digest_date)
  Json::object(obj)
}

///|
pub(all) struct VehicleAlert {
  vehicle_id : String
  plate_no : String
  vehicle_label : String
  kind : String // "inspection" | "compulsory_insurance" | "commercial_insurance" | "maintenance_date" | "maintenance_km"
  severity : String // "critical" | "warning"
  due_date : String
  days_left : Int32?
  current_km : Int32
  threshold_km : Int32
  km_left : Int32?
  message : String
}

///|
pub fn VehicleAlert::to_json(self : VehicleAlert) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["vehicleId"] = Json::string(self.vehicle_id)
  obj["plateNo"] = Json::string(self.plate_no)
  obj["vehicleLabel"] = Json::string(self.vehicle_label)
  obj["kind"] = Json::string(self.kind)
  obj["severity"] = Json::string(self.severity)
  obj["dueDate"] = Json::string(self.due_date)
  match self.days_left {
    Some(d) => obj["daysLeft"] = Json::number(d.to_double())
    None => obj["daysLeft"] = Json::null()
  }
  obj["currentKm"] = Json::number(self.current_km.to_double())
  obj["thresholdKm"] = Json::number(self.threshold_km.to_double())
  match self.km_left {
    Some(k) => obj["kmLeft"] = Json::number(k.to_double())
    None => obj["kmLeft"] = Json::null()
  }
  obj["message"] = Json::string(self.message)
  Json::object(obj)
}

///|
pub(all) struct Vehicle {
  id : String
  plate_no : String
  brand : String
  model : String
  vehicle_type : String // mpv | sedan | suv | van | other
  fuel_type : String // petrol | ev | hybrid | diesel
  seats : Int32
  color : String
  vin : String
  current_odometer : Int32
  inspection_due_date : String
  compulsory_insurance_due : String
  commercial_insurance_due : String
  next_maintenance_date : String
  next_maintenance_km : Int32
  status : String // available | in_use | maintenance | retired
  notes : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn Vehicle::label(self : Vehicle) -> String {
  let bm = "\{self.brand} \{self.model}".trim().to_owned()
  if bm == "" {
    self.plate_no
  } else {
    "\{self.plate_no} · \{bm}"
  }
}

///|
pub fn Vehicle::to_json(
  self : Vehicle,
  alerts~ : Array[VehicleAlert] = [],
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["plateNo"] = Json::string(self.plate_no)
  obj["brand"] = Json::string(self.brand)
  obj["model"] = Json::string(self.model)
  obj["vehicleType"] = Json::string(self.vehicle_type)
  obj["fuelType"] = Json::string(self.fuel_type)
  obj["seats"] = Json::number(self.seats.to_double())
  obj["color"] = Json::string(self.color)
  obj["vin"] = Json::string(self.vin)
  obj["currentOdometer"] = Json::number(self.current_odometer.to_double())
  obj["inspectionDueDate"] = Json::string(self.inspection_due_date)
  obj["compulsoryInsuranceDue"] = Json::string(self.compulsory_insurance_due)
  obj["commercialInsuranceDue"] = Json::string(self.commercial_insurance_due)
  obj["nextMaintenanceDate"] = Json::string(self.next_maintenance_date)
  obj["nextMaintenanceKm"] = Json::number(self.next_maintenance_km.to_double())
  obj["status"] = Json::string(self.status)
  obj["notes"] = Json::string(self.notes)
  obj["alerts"] = Json::array(alerts.map(fn(a) { a.to_json() }))
  obj["hasAlert"] = Json::boolean(alerts.length() > 0)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct TripAttachment {
  id : String
  trip_id : String
  stage : String // checkout | return
  filename : String
  mime : String
  size_bytes : Int32
  stored_path : String
  uploaded_by : Int32
  created_at : Int64
}

///|
pub fn TripAttachment::to_json(self : TripAttachment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["tripId"] = Json::string(self.trip_id)
  obj["stage"] = Json::string(self.stage)
  obj["filename"] = Json::string(self.filename)
  obj["mime"] = Json::string(self.mime)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct TripRequest {
  id : String
  request_no : String
  vehicle_id : String
  plate_no : String
  vehicle_brand : String
  vehicle_model : String
  vehicle_type : String
  vehicle_status : String
  vehicle_current_odometer : Int32
  applicant_id : Int32
  applicant_name : String
  applicant_avatar : String
  department : String
  start_at : Int64
  end_at : Int64
  origin : String
  destination : String
  purpose : String
  passengers : Int32
  need_driver : Bool
  driver_name : String
  project_id : Int32
  project_name : String
  status : String // pending | approved | in_use | returned | rejected | cancelled
  approver_id : Int32
  approver_name : String
  approval_note : String
  approved_at : Int64
  checkout_at : Int64
  checkout_by : Int32
  start_odometer : Int32
  checkout_note : String
  return_at : Int64
  return_by : Int32
  end_odometer : Int32
  trip_distance_km : Int32
  parking_fee : Double
  toll_fee : Double
  fuel_fee : Double
  vehicle_condition : String // normal | minor_issue | damaged
  return_note : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn TripRequest::to_json(
  self : TripRequest,
  attachments~ : Array[TripAttachment]? = None,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["requestNo"] = Json::string(self.request_no)
  obj["vehicleId"] = Json::string(self.vehicle_id)
  obj["plateNo"] = Json::string(self.plate_no)
  obj["vehicleBrand"] = Json::string(self.vehicle_brand)
  obj["vehicleModel"] = Json::string(self.vehicle_model)
  obj["vehicleType"] = Json::string(self.vehicle_type)
  obj["vehicleStatus"] = Json::string(self.vehicle_status)
  obj["vehicleCurrentOdometer"] = Json::number(
    self.vehicle_current_odometer.to_double(),
  )
  obj["applicantId"] = Json::number(self.applicant_id.to_double())
  obj["applicantName"] = Json::string(self.applicant_name)
  obj["applicantAvatar"] = Json::string(self.applicant_avatar)
  obj["department"] = Json::string(self.department)
  obj["startAt"] = Json::number(self.start_at.to_double())
  obj["endAt"] = Json::number(self.end_at.to_double())
  obj["origin"] = Json::string(self.origin)
  obj["destination"] = Json::string(self.destination)
  obj["purpose"] = Json::string(self.purpose)
  obj["passengers"] = Json::number(self.passengers.to_double())
  obj["needDriver"] = Json::boolean(self.need_driver)
  obj["driverName"] = Json::string(self.driver_name)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["status"] = Json::string(self.status)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["approvalNote"] = Json::string(self.approval_note)
  obj["approvedAt"] = Json::number(self.approved_at.to_double())
  obj["checkoutAt"] = Json::number(self.checkout_at.to_double())
  obj["checkoutBy"] = Json::number(self.checkout_by.to_double())
  obj["startOdometer"] = Json::number(self.start_odometer.to_double())
  obj["checkoutNote"] = Json::string(self.checkout_note)
  obj["returnAt"] = Json::number(self.return_at.to_double())
  obj["returnBy"] = Json::number(self.return_by.to_double())
  obj["endOdometer"] = Json::number(self.end_odometer.to_double())
  obj["tripDistanceKm"] = Json::number(self.trip_distance_km.to_double())
  obj["parkingFee"] = Json::number(round2(self.parking_fee))
  obj["tollFee"] = Json::number(round2(self.toll_fee))
  obj["fuelFee"] = Json::number(round2(self.fuel_fee))
  obj["totalTripFee"] = Json::number(
    round2(self.parking_fee + self.toll_fee + self.fuel_fee),
  )
  obj["vehicleCondition"] = Json::string(self.vehicle_condition)
  obj["returnNote"] = Json::string(self.return_note)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  match attachments {
    Some(list) =>
      obj["attachments"] = Json::array(list.map(fn(a) { a.to_json() }))
    None => ()
  }
  Json::object(obj)
}

///|
pub(all) struct CostRecord {
  id : String
  vehicle_id : String
  plate_no : String
  vehicle_brand : String
  vehicle_model : String
  record_type : String // fuel | charge | maintenance | violation | insurance | other
  record_date : String // YYYY-MM-DD
  amount : Double
  odometer : Int32
  energy_qty : Double
  vendor : String
  driver_id : Int32
  driver_name : String
  violation_points : Int32
  trip_id : String
  notes : String
  created_by : Int32
  created_by_name : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn CostRecord::to_json(self : CostRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["vehicleId"] = Json::string(self.vehicle_id)
  obj["plateNo"] = Json::string(self.plate_no)
  obj["vehicleBrand"] = Json::string(self.vehicle_brand)
  obj["vehicleModel"] = Json::string(self.vehicle_model)
  obj["recordType"] = Json::string(self.record_type)
  obj["recordDate"] = Json::string(self.record_date)
  obj["amount"] = Json::number(round2(self.amount))
  obj["odometer"] = Json::number(self.odometer.to_double())
  obj["energyQty"] = Json::number(round2(self.energy_qty))
  obj["vendor"] = Json::string(self.vendor)
  obj["driverId"] = Json::number(self.driver_id.to_double())
  obj["driverName"] = Json::string(self.driver_name)
  obj["violationPoints"] = Json::number(self.violation_points.to_double())
  obj["tripId"] = Json::string(self.trip_id)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct VehicleMonthlyCost {
  vehicle_id : String
  plate_no : String
  vehicle_label : String
  vehicle_type : String
  fuel_type : String
  current_odometer : Int32
  month : String
  trip_count : Int32
  total_distance_km : Int32
  fuel_cost : Double
  maintenance_cost : Double
  violation_cost : Double
  other_cost : Double
  trip_fees_cost : Double
  total_cost : Double
  cost_per_100km : Double
  violation_points : Int32
}

///|
pub fn VehicleMonthlyCost::to_json(self : VehicleMonthlyCost) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["vehicleId"] = Json::string(self.vehicle_id)
  obj["plateNo"] = Json::string(self.plate_no)
  obj["vehicleLabel"] = Json::string(self.vehicle_label)
  obj["vehicleType"] = Json::string(self.vehicle_type)
  obj["fuelType"] = Json::string(self.fuel_type)
  obj["currentOdometer"] = Json::number(self.current_odometer.to_double())
  obj["month"] = Json::string(self.month)
  obj["tripCount"] = Json::number(self.trip_count.to_double())
  obj["totalDistanceKm"] = Json::number(self.total_distance_km.to_double())
  obj["fuelCost"] = Json::number(round2(self.fuel_cost))
  obj["maintenanceCost"] = Json::number(round2(self.maintenance_cost))
  obj["violationCost"] = Json::number(round2(self.violation_cost))
  obj["otherCost"] = Json::number(round2(self.other_cost))
  obj["tripFeesCost"] = Json::number(round2(self.trip_fees_cost))
  obj["totalCost"] = Json::number(round2(self.total_cost))
  obj["costPer100Km"] = Json::number(round2(self.cost_per_100km))
  obj["violationPoints"] = Json::number(self.violation_points.to_double())
  Json::object(obj)
}

///|
pub(all) struct DashboardKpi {
  pending_approval_count : Int32
  in_use_count : Int32
  today_scheduled_count : Int32
  available_vehicles : Int32
  total_vehicles : Int32
  alert_vehicle_count : Int32
  alert_item_count : Int32
  month_total_cost : Double
  month_distance_km : Int32
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["pendingApprovalCount"] = Json::number(
    self.pending_approval_count.to_double(),
  )
  obj["inUseCount"] = Json::number(self.in_use_count.to_double())
  obj["todayScheduledCount"] = Json::number(
    self.today_scheduled_count.to_double(),
  )
  obj["availableVehicles"] = Json::number(self.available_vehicles.to_double())
  obj["totalVehicles"] = Json::number(self.total_vehicles.to_double())
  obj["alertVehicleCount"] = Json::number(self.alert_vehicle_count.to_double())
  obj["alertItemCount"] = Json::number(self.alert_item_count.to_double())
  obj["monthTotalCost"] = Json::number(round2(self.month_total_cost))
  obj["monthDistanceKm"] = Json::number(self.month_distance_km.to_double())
  Json::object(obj)
}

///|
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { def } else { @string.parse_int(t) catch { _ => def } }
    }
    _ => def
  }
}

///|
pub fn json_int64(m : Map[String, Json], key : String, def : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { def } else { @string.parse_int64(t) catch { _ => def } }
    }
    _ => def
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, def : Double) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { def } else { @string.parse_double(t) catch { _ => def } }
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
      let lower = s.trim().to_owned().to_lower()
      if lower == "true" || lower == "1" || lower == "yes" {
        true
      } else if lower == "false" || lower == "0" || lower == "no" {
        false
      } else {
        def
      }
    }
    _ => def
  }
}
