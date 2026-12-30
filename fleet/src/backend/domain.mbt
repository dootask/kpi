///|
/// Pure domain logic for DooTask Fleet:
/// rounding, date math, status normalization, expiry & mileage alert evaluation,
/// and cost-per-100km calculation.

///|
pub fn round2(v : Double) -> Double {
  let scaled = v * 100.0
  let rounded = if scaled >= 0.0 {
    (scaled + 0.5).floor()
  } else {
    (scaled - 0.5).ceil()
  }
  rounded / 100.0
}

///|
pub fn calc_cost_per_100km(total_cost : Double, distance_km : Int32) -> Double {
  if distance_km <= 0 || total_cost <= 0.0 {
    return 0.0
  }
  round2(total_cost / distance_km.to_double() * 100.0)
}

///|
pub fn normalize_plate_no(raw : String) -> String {
  raw.trim().to_owned().to_upper()
}

///|
pub fn normalize_vehicle_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "mpv" => "mpv"
    "sedan" => "sedan"
    "suv" => "suv"
    "van" => "van"
    _ => "other"
  }
}

///|
pub fn normalize_fuel_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "petrol" => "petrol"
    "ev" => "ev"
    "hybrid" => "hybrid"
    "diesel" => "diesel"
    _ => "petrol"
  }
}

///|
pub fn normalize_vehicle_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "available" => "available"
    "in_use" => "in_use"
    "maintenance" => "maintenance"
    "retired" => "retired"
    _ => "available"
  }
}

///|
pub fn normalize_cost_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "fuel" => "fuel"
    "charge" => "charge"
    "maintenance" => "maintenance"
    "violation" => "violation"
    "insurance" => "insurance"
    _ => "other"
  }
}

///|
pub fn normalize_vehicle_condition(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "normal" => "normal"
    "minor_issue" => "minor_issue"
    "damaged" => "damaged"
    _ => "normal"
  }
}

///|
pub fn normalize_attachment_stage(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "checkout" => "checkout"
    _ => "return"
  }
}

///|
/// Parse YYYY-MM-DD into UTC midnight milliseconds.
pub fn parse_ymd_ms(ymd : String) -> Int64? {
  let s = ymd.trim().to_owned()
  if s.length() < 10 {
    return None
  }
  let y_str = s[:4].to_owned()
  let m_str = s[5:7].to_owned()
  let d_str = s[8:10].to_owned()
  let y = @string.parse_int(y_str) catch { _ => return None }
  let m = @string.parse_int(m_str) catch { _ => return None }
  let d = @string.parse_int(d_str) catch { _ => return None }
  if y < 1970 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some(@plugin_kit.datetime_to_unix_ms(y, m, d))
}

///|
/// Format YYYY-MM-DD in Asia/Shanghai (UTC+8) from Unix ms.
pub fn format_date_cn(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms + 8L * 3_600_000L)
}

///|
/// Format YYYY-MM in Asia/Shanghai (UTC+8) from Unix ms.
pub fn format_month_cn(ms : Int64) -> String {
  let ymd = format_date_cn(ms)
  if ymd.length() >= 7 {
    ymd[:7].to_owned()
  } else {
    ymd
  }
}

///|
/// Format YYYY-MM-DD HH:MM in Asia/Shanghai (UTC+8) from Unix ms.
pub fn format_datetime_cn(ms : Int64) -> String {
  let local_ms = ms + 8L * 3_600_000L
  let dt = @plugin_kit.unix_ms_to_datetime(local_ms)
  let date_part = @plugin_kit.format_date_utc(local_ms)
  let hh = if dt.hour < 10 { "0\{dt.hour}" } else { "\{dt.hour}" }
  let mm = if dt.minute < 10 { "0\{dt.minute}" } else { "\{dt.minute}" }
  "\{date_part} \{hh}:\{mm}"
}

///|
/// Compute days between today (UTC+8 date) and target YYYY-MM-DD.
/// Positive = future days left, 0 = due today, negative = overdue days.
pub fn days_until_ymd(target_ymd : String, now_ms : Int64) -> Int32? {
  let today_ymd = format_date_cn(now_ms)
  match (parse_ymd_ms(today_ymd), parse_ymd_ms(target_ymd)) {
    (Some(t0), Some(t1)) => Some(((t1 - t0) / 86_400_000L).to_int())
    _ => None
  }
}

///|
/// Evaluate all expiry & maintenance threshold alerts for a single vehicle.
pub fn compute_vehicle_alerts(
  v : Vehicle,
  now_ms : Int64,
  days_before~ : Int32 = DEFAULT_ALERT_DAYS,
  km_before~ : Int32 = DEFAULT_ALERT_KM,
) -> Array[VehicleAlert] {
  if v.status == "retired" {
    return []
  }
  let out : Array[VehicleAlert] = []
  let label = v.label()

  let checks : Array[(String, String, String)] = [
    ("inspection", v.inspection_due_date, "年检"),
    ("compulsory_insurance", v.compulsory_insurance_due, "交强险"),
    ("commercial_insurance", v.commercial_insurance_due, "商业险"),
    ("maintenance_date", v.next_maintenance_date, "定期保养"),
  ]

  for check in checks {
    let (kind, due, zh_name) = check
    if due.trim().to_owned() == "" {
      continue
    }
    match days_until_ymd(due, now_ms) {
      Some(d) if d <= days_before => {
        let severity = if d <= 7 { "critical" } else { "warning" }
        let msg = if d < 0 {
          "\{zh_name}已逾期 \{-d} 天（到期日 \{due}）"
        } else if d == 0 {
          "\{zh_name}今日到期（\{due}）"
        } else {
          "\{zh_name}将于 \{d} 天后到期（\{due}）"
        }
        out.push({
          vehicle_id: v.id,
          plate_no: v.plate_no,
          vehicle_label: label,
          kind,
          severity,
          due_date: due,
          days_left: Some(d),
          current_km: v.current_odometer,
          threshold_km: v.next_maintenance_km,
          km_left: None,
          message: msg,
        })
      }
      _ => ()
    }
  }

  if v.next_maintenance_km > 0 {
    let km_left = v.next_maintenance_km - v.current_odometer
    if km_left <= km_before {
      let severity = if km_left <= 0 { "critical" } else { "warning" }
      let msg = if km_left <= 0 {
        "里程已超保养阈值 \{-km_left} km（当前 \{v.current_odometer} / 阈值 \{v.next_maintenance_km} km）"
      } else {
        "距保养里程阈值仅剩 \{km_left} km（当前 \{v.current_odometer} / 阈值 \{v.next_maintenance_km} km）"
      }
      out.push({
        vehicle_id: v.id,
        plate_no: v.plate_no,
        vehicle_label: label,
        kind: "maintenance_km",
        severity,
        due_date: "",
        days_left: None,
        current_km: v.current_odometer,
        threshold_km: v.next_maintenance_km,
        km_left: Some(km_left),
        message: msg,
      })
    }
  }

  out
}

///|
pub fn allowed_photo_exts() -> Array[String] {
  [".jpg", ".jpeg", ".png", ".webp"]
}
