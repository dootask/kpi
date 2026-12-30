///|
/// Pure domain logic for DooTask Inspect:
/// - Frequency period & overdue (missed inspection) calculation
/// - Auto-abnormal evaluation (including numeric min/max thresholds & delta vs previous reading)
/// - Cooldown duplicate-submission guard
/// - Abnormal ticket rectification & review state machine
/// - Strict photo upload MIME/extension whitelist (JPG/PNG/WebP only; blocks SVG/HTML/JS)
/// - Cryptographic scan token & verify code generation
/// - Safe HTML paragraph formatting for DooTask addTask

///|
pub const MAX_PHOTO_UPLOAD_BYTES : Int32 = 10 * 1024 * 1024

///|
pub fn normalize_frequency(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "daily" => "daily"
    "weekly" => "weekly"
    "monthly" => "monthly"
    _ => "daily"
  }
}

///|
pub fn frequency_period_ms(frequency : String) -> Int64 {
  match frequency {
    "weekly" => 7L * 24L * 3_600_000L
    "monthly" => 30L * 24L * 3_600_000L
    _ => 24L * 3_600_000L
  }
}

///|
pub fn frequency_label_zh(frequency : String) -> String {
  match frequency {
    "weekly" => "每周一次"
    "monthly" => "每月一次"
    _ => "每日一次"
  }
}

///|
/// Determine whether an active point is overdue (missed inspection) at `now_ms`.
/// Returns `(is_overdue, overdue_hours)`.
pub fn compute_overdue_status(
  active : Bool,
  frequency : String,
  last_checked_at_ms : Int64,
  created_at_ms : Int64,
  now_ms : Int64,
) -> (Bool, Int32) {
  if !active {
    return (false, 0)
  }
  let period = frequency_period_ms(frequency)
  let base_ms = if last_checked_at_ms > 0L {
    last_checked_at_ms
  } else {
    created_at_ms
  }
  if base_ms <= 0L {
    return (true, 24)
  }
  let elapsed = now_ms - base_ms
  if elapsed > period {
    let overdue_ms = elapsed - period
    let hours = ((overdue_ms + 3_599_999L) / 3_600_000L).to_int()
    (true, if hours < 1 { 1 } else { hours })
  } else {
    (false, 0)
  }
}

///|
/// Check whether a point is currently within its anti-duplicate check-in cooldown window.
/// Returns `Some(remaining_seconds)` if blocked, or `None` if allowed.
pub fn check_cooldown_remaining_sec(
  cooldown_minutes : Int32,
  last_checked_at_ms : Int64,
  now_ms : Int64,
) -> Int32? {
  if cooldown_minutes <= 0 || last_checked_at_ms <= 0L {
    return None
  }
  let window_ms = cooldown_minutes.to_int64() * 60_000L
  let elapsed = now_ms - last_checked_at_ms
  if elapsed >= 0L && elapsed < window_ms {
    let rem_ms = window_ms - elapsed
    let rem_sec = ((rem_ms + 999L) / 1000L).to_int()
    Some(if rem_sec < 1 { 1 } else { rem_sec })
  } else {
    None
  }
}

///|
pub(all) struct AnswerSubmission {
  item_id : String
  value : String
  status : String?
  note : String
}

///|
pub(all) struct EvaluatedInspection {
  answers : Array[RecordAnswer]
  abnormal_items : Array[RecordAnswer]
  result : String // "normal" | "abnormal"
  abnormal_count : Int32
  summary : String
  severity : String // "low" | "medium" | "high"
}

///|
fn round2(v : Double) -> Double {
  let scaled = (v * 100.0).round()
  scaled / 100.0
}

///|
pub fn format_number_clean(v : Double) -> String {
  let r = round2(v)
  let as_int = r.to_int()
  if r == as_int.to_double() {
    as_int.to_string()
  } else {
    r.to_string()
  }
}

///|
/// Evaluate submitted inspection answers against template rules:
/// - `status`: abnormal when value == "abnormal"
/// - `number`: parse float, auto-flag abnormal if `< min_value` or `> max_value`, compute `delta` vs `prev_readings`
/// - `checkbox`: checked ("true"/"1"/"yes") => normal; unchecked when required => abnormal
/// - `text`: required check; optional manual abnormal override
pub fn evaluate_inspection_answers(
  template : ChecklistTemplate,
  submissions : Array[AnswerSubmission],
  prev_readings : Map[String, Double],
  photos_count : Int32,
) -> EvaluatedInspection raise @plugin_kit.ApiFail {
  let sub_map : Map[String, AnswerSubmission] = Map([])
  for s in submissions {
    sub_map[s.item_id] = s
  }

  let evaluated : Array[RecordAnswer] = []
  let abnormal_items : Array[RecordAnswer] = []

  for item in template.items {
    let sub = sub_map.get(item.id)
    let raw_val = match sub {
      Some(s) => s.value.trim().to_owned()
      None => ""
    }
    let note = match sub {
      Some(s) => s.note.trim().to_owned()
      None => ""
    }
    let explicit_status = match sub {
      Some(s) => s.status
      None => None
    }

    match item.item_type {
      "status" => {
        let val = if raw_val == "" {
          if item.required {
            raise @plugin_kit.BadRequest(
              "MISSING_ANSWER",
              "检查项「\{item.label}」未选择状态",
            )
          }
          "normal"
        } else if raw_val == "abnormal" {
          "abnormal"
        } else {
          "normal"
        }
        let ans : RecordAnswer = {
          item_id: item.id,
          label: item.label,
          item_type: item.item_type,
          status: val,
          value: val,
          numeric_value: None,
          prev_numeric_value: None,
          delta: None,
          unit: item.unit,
          min_value: item.min_value,
          max_value: item.max_value,
          note,
        }
        evaluated.push(ans)
        if val == "abnormal" {
          abnormal_items.push(ans)
        }
      }
      "number" => {
        if raw_val == "" {
          if item.required {
            raise @plugin_kit.BadRequest(
              "MISSING_ANSWER",
              "数值项「\{item.label}」未填写读数",
            )
          }
          evaluated.push({
            item_id: item.id,
            label: item.label,
            item_type: item.item_type,
            status: "normal",
            value: "",
            numeric_value: None,
            prev_numeric_value: prev_readings.get(item.id),
            delta: None,
            unit: item.unit,
            min_value: item.min_value,
            max_value: item.max_value,
            note,
          })
        } else {
          let num = @string.parse_double(raw_val) catch {
            _ =>
              raise @plugin_kit.BadRequest(
                "INVALID_NUMBER",
                "数值项「\{item.label}」读数格式无效：\{raw_val}",
              )
          }
          let out_low = match item.min_value {
            Some(mn) => num < mn
            None => false
          }
          let out_high = match item.max_value {
            Some(mx) => num > mx
            None => false
          }
          let st = if out_low || out_high || explicit_status == Some("abnormal") {
            "abnormal"
          } else {
            "normal"
          }
          let prev = prev_readings.get(item.id)
          let delta = match prev {
            Some(pv) => Some(round2(num - pv))
            None => None
          }
          let ans : RecordAnswer = {
            item_id: item.id,
            label: item.label,
            item_type: item.item_type,
            status: st,
            value: format_number_clean(num),
            numeric_value: Some(round2(num)),
            prev_numeric_value: prev,
            delta,
            unit: item.unit,
            min_value: item.min_value,
            max_value: item.max_value,
            note,
          }
          evaluated.push(ans)
          if st == "abnormal" {
            abnormal_items.push(ans)
          }
        }
      }
      "checkbox" => {
        let lower = raw_val.to_lower()
        let checked = lower == "true" || lower == "1" || lower == "yes" || lower == "checked"
        let st = if explicit_status == Some("abnormal") || (item.required && !checked) {
          "abnormal"
        } else {
          "normal"
        }
        let ans : RecordAnswer = {
          item_id: item.id,
          label: item.label,
          item_type: item.item_type,
          status: st,
          value: if checked { "true" } else { "false" },
          numeric_value: None,
          prev_numeric_value: None,
          delta: None,
          unit: item.unit,
          min_value: None,
          max_value: None,
          note,
        }
        evaluated.push(ans)
        if st == "abnormal" {
          abnormal_items.push(ans)
        }
      }
      _ => {
        // text
        if item.required && raw_val == "" {
          raise @plugin_kit.BadRequest(
            "MISSING_ANSWER",
            "文本项「\{item.label}」不能为空",
          )
        }
        let st = if explicit_status == Some("abnormal") {
          "abnormal"
        } else {
          "normal"
        }
        let ans : RecordAnswer = {
          item_id: item.id,
          label: item.label,
          item_type: "text",
          status: st,
          value: raw_val,
          numeric_value: None,
          prev_numeric_value: None,
          delta: None,
          unit: "",
          min_value: None,
          max_value: None,
          note,
        }
        evaluated.push(ans)
        if st == "abnormal" {
          abnormal_items.push(ans)
        }
      }
    }
  }

  let abnormal_count = abnormal_items.length()
  if template.require_photo_on_abnormal && abnormal_count > 0 && photos_count <= 0 {
    raise @plugin_kit.BadRequest(
      "PHOTO_REQUIRED_ON_ABNORMAL",
      "当前检查模板已开启「异常必拍现场照」，请至少上传 1 张现场照片后再提交",
    )
  }

  let summary_parts : Array[String] = []
  for ab in abnormal_items {
    if ab.item_type == "number" {
      let range_desc = match (ab.min_value, ab.max_value) {
        (Some(mn), Some(mx)) =>
          "（正常 \{format_number_clean(mn)}–\{format_number_clean(mx)}\{ab.unit}）"
        (Some(mn), None) => "（应 ≥ \{format_number_clean(mn)}\{ab.unit}）"
        (None, Some(mx)) => "（应 ≤ \{format_number_clean(mx)}\{ab.unit}）"
        _ => ""
      }
      summary_parts.push("\{ab.label}：\{ab.value}\{ab.unit}\{range_desc}")
    } else if ab.note != "" {
      summary_parts.push("\{ab.label}：异常（\{ab.note}）")
    } else if ab.item_type == "checkbox" {
      summary_parts.push("\{ab.label}：未确认")
    } else {
      summary_parts.push("\{ab.label}：异常")
    }
  }
  let summary = summary_parts.join("；")
  let severity = if abnormal_count >= 2 {
    "high"
  } else if abnormal_count == 1 {
    "medium"
  } else {
    "low"
  }

  {
    answers: evaluated,
    abnormal_items,
    result: if abnormal_count > 0 { "abnormal" } else { "normal" },
    abnormal_count,
    summary,
    severity,
  }
}

///|
/// Validate abnormal ticket workflow state transition.
/// Allowed transitions:
/// - pending -> in_progress | pending_review
/// - in_progress -> pending_review
/// - pending_review -> closed | in_progress (review rejected)
/// - closed -> in_progress (admin reopen)
pub fn validate_ticket_transition(
  current : String,
  next : String,
  is_admin : Bool,
) -> Result[String, @plugin_kit.ApiFail] {
  if current == next {
    return Ok(next)
  }
  match (current, next) {
    ("pending", "in_progress") => Ok("in_progress")
    ("pending", "pending_review") => Ok("pending_review")
    ("in_progress", "pending_review") => Ok("pending_review")
    ("pending_review", "closed") => Ok("closed")
    ("pending_review", "in_progress") => Ok("in_progress")
    ("closed", "in_progress") =>
      if is_admin {
        Ok("in_progress")
      } else {
        Err(@plugin_kit.Forbidden("仅巡检管理员可重新打开已销项工单"))
      }
    _ =>
      Err(
        @plugin_kit.BadRequest(
          "INVALID_TRANSITION",
          "不允许从状态「\{current}」流转至「\{next}」",
        ),
      )
  }
}

///|
/// Strict photo upload validation:
/// ONLY permits real JPG/JPEG, PNG, or WebP images (<= 10 MB).
/// Explicitly rejects SVG, HTML, JS, GIF, or spoofed magic bytes.
pub fn validate_photo_upload(
  filename : String,
  content_type : String,
  data : Bytes,
) -> Result[@plugin_kit.ValidatedUpload, @plugin_kit.ApiFail] {
  if data.length() == 0 {
    return Err(@plugin_kit.BadRequest("EMPTY_FILE", "上传图片不能为空"))
  }
  let allowed_exts = [".jpg", ".jpeg", ".png", ".webp"]
  match
    @plugin_kit.validate_upload(
      filename,
      content_type,
      data,
      allowed_exts~,
      max_bytes=MAX_PHOTO_UPLOAD_BYTES,
    ) {
    Err(e) => Err(e)
    Ok(v) =>
      match v.content_type {
        "image/jpeg" | "image/png" | "image/webp" => Ok(v)
        _ =>
          Err(
            @plugin_kit.BadRequest(
              "UNSUPPORTED_PHOTO_TYPE",
              "仅支持上传 JPG、PNG、WebP 现场照片，拒绝 \{v.content_type}",
            ),
          )
      }
  }
}

///|
/// Generate a cryptographically random QR scan token (24 hex chars = 96 bits of entropy).
pub async fn generate_scan_token() -> String noraise {
  @plugin_kit.random_hex(12)
}

///|
/// Generate a cryptographically random 6-digit numeric anti-spoof verification code.
pub async fn generate_verify_code() -> String noraise {
  let raw = @plugin_kit.random_bytes(6)
  let buf = StringBuilder()
  for i in 0..<6 {
    let digit = raw[i].to_int() % 10
    buf.write_string(digit.to_string())
  }
  buf.to_string()
}

///|
/// Escape HTML special characters and format plain text lines as safe `<p>` paragraphs for DooTask addTask.
pub fn plain_text_to_safe_task_html(text : String) -> String {
  let buf = StringBuilder()
  let lines = text.split("\n")
  for line_view in lines {
    let line = line_view.to_owned().trim_end(chars="\r").to_owned()
    if line.trim().to_owned() == "" {
      buf.write_string("<p><br></p>")
    } else {
      buf.write_string("<p>")
      for ch in line {
        match ch {
          '&' => buf.write_string("&amp;")
          '<' => buf.write_string("&lt;")
          '>' => buf.write_string("&gt;")
          '"' => buf.write_string("&quot;")
          '\'' => buf.write_string("&#39;")
          _ => buf.write_char(ch)
        }
      }
      buf.write_string("</p>")
    }
  }
  buf.to_string()
}

///|
/// Today's UTC date string (YYYY-MM-DD) using millisecond timestamp for `@plugin_kit.format_date_utc`.
pub fn today_utc_date_from_ms(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms)
}

///|
/// Build safe public scan payload for a point (privacy-isolated: NEVER exposes ownerId,
/// ownerName, verifyCode, alertDialogId, or createdBy).
pub fn build_public_scan_json(
  point : InspectionPoint,
  template : ChecklistTemplate,
  last_numeric_readings : Map[String, Double],
  cooldown_remaining_sec : Int32,
) -> Json {
  let p : Map[String, Json] = Map([])
  p["pointCode"] = Json::string(point.code)
  p["pointName"] = Json::string(point.name)
  p["area"] = Json::string(point.area)
  p["category"] = Json::string(point.category)
  p["location"] = Json::string(point.location)
  p["frequency"] = Json::string(point.frequency)
  p["publicScanEnabled"] = Json::boolean(point.public_scan_enabled)
  p["requireVerifyCode"] = Json::boolean(point.verify_code != "")
  p["cooldownMinutes"] = Json::number(point.cooldown_minutes.to_double())
  p["cooldownRemainingSec"] = Json::number(cooldown_remaining_sec.to_double())
  match point.last_checked_at {
    Some(s) => p["lastCheckedAt"] = Json::string(s)
    None => p["lastCheckedAt"] = Json::null()
  }
  p["lastStatus"] = Json::string(point.last_status)

  let tpl : Map[String, Json] = Map([])
  tpl["id"] = Json::string(template.id)
  tpl["name"] = Json::string(template.name)
  tpl["description"] = Json::string(template.description)
  tpl["items"] = Json::array(template.items.map(i => i.to_json()))
  tpl["requirePhotoOnAbnormal"] = Json::boolean(
    template.require_photo_on_abnormal,
  )
  tpl["forceCamera"] = Json::boolean(template.force_camera)

  let readings : Map[String, Json] = Map([])
  last_numeric_readings.each((k, v) => readings[k] = Json::number(v))

  let root : Map[String, Json] = Map([])
  root["point"] = Json::object(p)
  root["template"] = Json::object(tpl)
  root["lastNumericReadings"] = Json::object(readings)
  Json::object(root)
}
