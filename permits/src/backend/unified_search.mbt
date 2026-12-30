///|
/// Federated search (protocol §1.5) for Permit to Work (PTW).
/// Indexes and ranks:
/// 1. High-risk work permits (latest versions)
/// 2. LOTO isolation points
/// 3. Gas tests / safety inspections
/// 4. Work areas (project + area aggregates)
/// 5. High-risk permit templates
///
/// Enforces identical authentication and PII masking rules as business APIs:
/// non-admin / non-safety-officer callers never match or receive unmasked PII.

///|
priv struct SearchCandidate {
  id : String
  score : Int
  activity : String
  entry : Json
}

///|
pub fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim().to_owned()
  if s == "" {
    return default_val
  }
  let mut acc = 0
  for ch in s.to_array() {
    let code = ch.to_int()
    if code < 48 || code > 57 {
      return default_val
    }
    acc = acc * 10 + (code - 48)
    if acc > 100000 {
      return 100000
    }
  }
  acc
}

///|
pub fn format_activity_time(iso : String) -> String {
  let s = iso.trim().to_owned()
  if s == "" {
    return ""
  }
  let buf = StringBuilder()
  let chars = s.to_array()
  let mut i = 0
  while i < chars.length() {
    let ch = chars[i]
    if ch == 'T' {
      buf.write_char(' ')
    } else if ch == 'Z' || ch == '.' {
      break
    } else {
      buf.write_char(ch)
    }
    i = i + 1
  }
  buf.to_string()
}

///|
fn split_search_tokens(raw : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in raw.trim().to_owned().to_lower().to_array() {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '\u{3000}' {
      let tok = buf.to_string()
      if tok != "" {
        tokens.push(tok)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string()
  if tail != "" {
    tokens.push(tail)
  }
  tokens
}

///|
fn truncate_plain(raw : String, max_chars : Int) -> String {
  let cleaned_buf = StringBuilder()
  let mut prev_space = false
  for ch in raw.trim().to_owned().to_array() {
    if ch == '\r' || ch == '\n' || ch == '\t' || ch == ' ' {
      if !prev_space {
        cleaned_buf.write_char(' ')
        prev_space = true
      }
    } else {
      cleaned_buf.write_char(ch)
      prev_space = false
    }
  }
  let chars = cleaned_buf.to_string().to_array()
  if chars.length() <= max_chars {
    return cleaned_buf.to_string()
  }
  let out = StringBuilder()
  for i in 0..<max_chars {
    out.write_char(chars[i])
  }
  out.write_char('…')
  out.to_string()
}

///|
fn make_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
}

///|
fn permit_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "active" => (if is_en { "Active" } else { "作业中" }, "success")
    "issued" => (if is_en { "Issued" } else { "已签发" }, "info")
    "awaiting_signoff" =>
      (if is_en { "Awaiting Sign-Off" } else { "待联签" }, "warning")
    "risk_review" => (if is_en { "Risk Review" } else { "风险审查" }, "warning")
    "submitted" => (if is_en { "Submitted" } else { "已提交" }, "warning")
    "suspended" => (if is_en { "Suspended" } else { "已暂停" }, "warning")
    "revoked" => (if is_en { "Revoked" } else { "已作废" }, "danger")
    "expired" => (if is_en { "Expired" } else { "已过期" }, "danger")
    "closed" => (if is_en { "Closed" } else { "已关闭" }, "muted")
    _ => (if is_en { "Draft" } else { "草稿" }, "muted")
  }
}

///|
fn risk_level_tag(risk : String, is_en : Bool) -> (String, String)? {
  match risk {
    "critical" => Some((if is_en { "Critical Risk" } else { "特级风险" }, "danger"))
    "high" => Some((if is_en { "High Risk" } else { "高风险" }, "warning"))
    _ => None
  }
}

///|
fn isolation_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "verified" => (if is_en { "Verified" } else { "已核验" }, "success")
    "failed" => (if is_en { "Failed" } else { "异常" }, "danger")
    "removed" => (if is_en { "Removed" } else { "已拆除" }, "muted")
    _ => (if is_en { "Planned" } else { "待核验" }, "info")
  }
}

///|
fn energy_type_label(energy_type : String, is_en : Bool) -> String {
  match energy_type {
    "electrical" => if is_en { "Electrical" } else { "电能" }
    "mechanical" => if is_en { "Mechanical" } else { "机械能" }
    "pneumatic" => if is_en { "Pneumatic" } else { "气压" }
    "hydraulic" => if is_en { "Hydraulic" } else { "液压/水压" }
    "thermal" => if is_en { "Thermal" } else { "热能" }
    "chemical" => if is_en { "Chemical/Fuel" } else { "危化/油气" }
    _ => energy_type
  }
}

///|
/// Score a candidate against all lowercase query tokens.
/// Returns 0 if any token fails to match; otherwise returns positive relevance score.
fn score_tokens(
  tokens : Array[String],
  exact_keys : Array[String],
  primary_fields : Array[String],
  secondary_fields : Array[String],
  body_fields : Array[String],
  base_bonus : Int,
) -> Int {
  let exact_low = exact_keys.map(fn(s) { s.to_lower() })
  let prim_low = primary_fields.map(fn(s) { s.to_lower() })
  let sec_low = secondary_fields.map(fn(s) { s.to_lower() })
  let body_low = body_fields.map(fn(s) { s.to_lower() })

  let mut total = base_bonus
  for tok in tokens {
    let mut best = 0
    for f in exact_low {
      if f == tok {
        if 120 > best {
          best = 120
        }
      } else if f.has_prefix(tok) {
        if 85 > best {
          best = 85
        }
      } else if f.contains(tok) {
        if 60 > best {
          best = 60
        }
      }
    }
    for f in prim_low {
      if f == tok {
        if 100 > best {
          best = 100
        }
      } else if f.has_prefix(tok) {
        if 75 > best {
          best = 75
        }
      } else if f.contains(tok) {
        if 50 > best {
          best = 50
        }
      }
    }
    for f in sec_low {
      if f.contains(tok) {
        if 30 > best {
          best = 30
        }
      }
    }
    for f in body_low {
      if f.contains(tok) {
        if 15 > best {
          best = 15
        }
      }
    }
    if best == 0 {
      return 0
    }
    total = total + best
  }
  total
}

///|
fn build_entry_json(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  open_query : Map[String, Json],
) -> Json {
  let clamped_tags : Array[Json] = []
  for i in 0..<tags.length() {
    if i >= 3 {
      break
    }
    clamped_tags.push(tags[i])
  }
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(desc)
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(clamped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
priv struct AreaAgg {
  project_id : String
  project_name : String
  area_id : String
  area_name : String
  mut total : Int
  mut active : Int
  mut pending : Int
  mut latest_updated : String
}

///|
pub fn Store::unified_search(
  self : Store,
  term : String,
  user : AuthUser,
  limit~ : Int = 10,
  cursor~ : Int = 0,
  is_en~ : Bool = false,
) -> Json raise @plugin_kit.ApiFail {
  let clamped_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }
  let offset = if cursor < 0 { 0 } else { cursor }
  let tokens = split_search_tokens(term)
  if tokens.length() == 0 {
    let empty_res : Map[String, Json] = Map([])
    empty_res["entries"] = Json::array([])
    empty_res["isPaginated"] = Json::boolean(false)
    empty_res["cursor"] = Json::null()
    return Json::object(empty_res)
  }

  // Same PII masking policy as GET /api/permits & GET /api/permits/:id
  let mask = !(user.is_admin || user.is_safety_officer)
  let candidates : Array[SearchCandidate] = []

  // 1. High-risk work permits (latest versions) + accumulate area stats
  let permits = self.list_permits(include_history=false)
  let area_map : Map[String, AreaAgg] = Map([])
  for p in permits {
    let area_key = "\{p.project_id}::\{p.area_id}"
    match area_map.get(area_key) {
      Some(agg) => {
        agg.total = agg.total + 1
        if p.status == "active" {
          agg.active = agg.active + 1
        } else if p.status == "awaiting_signoff" ||
          p.status == "risk_review" ||
          p.status == "submitted" {
          agg.pending = agg.pending + 1
        }
        if p.updated_at > agg.latest_updated {
          agg.latest_updated = p.updated_at
        }
      }
      None =>
        area_map[area_key] = {
          project_id: p.project_id,
          project_name: p.project_name,
          area_id: p.area_id,
          area_name: p.area_name,
          total: 1,
          active: if p.status == "active" { 1 } else { 0 },
          pending: if p.status == "awaiting_signoff" ||
            p.status == "risk_review" ||
            p.status == "submitted" {
            1
          } else {
            0
          },
          latest_updated: p.updated_at,
        }
    }

    let (st_zh, _) = permit_status_tag(p.status, false)
    let (st_en, _) = permit_status_tag(p.status, true)
    let secondary : Array[String] = [
      p.project_name,
      p.area_name,
      p.equipment_name,
      p.work_team,
      p.permit_type_name,
      p.permit_type_name_en,
      p.permit_type_code,
      p.qualification_no,
      p.status,
      st_zh,
      st_en,
    ]
    let body_fields : Array[String] = [
      p.description,
      p.suspend_reason,
      p.revoke_reason,
      p.close_residual_risk_note,
      p.conflict_waiver_reason,
      p.planned_start_at,
      p.updated_at,
    ]
    // Only allow matching against personal names for admin / safety officer
    if !mask {
      secondary.push(p.applicant_name)
      secondary.push(p.guardian_name)
      secondary.push(p.site_lead_name)
      secondary.push(p.safety_officer_name)
      body_fields.push(p.emergency_contact)
    }

    let score = score_tokens(
      tokens,
      [p.permit_no, p.verify_code],
      [p.title],
      secondary,
      body_fields,
      25,
    )
    if score > 0 {
      let tags : Array[Json] = []
      let type_label = if is_en {
        p.permit_type_name_en
      } else {
        p.permit_type_name
      }
      if type_label != "" {
        tags.push(make_tag(type_label, "info"))
      }
      let (st_label, st_tone) = permit_status_tag(p.status, is_en)
      tags.push(make_tag(st_label, st_tone))
      match risk_level_tag(p.risk_level, is_en) {
        Some((r_label, r_tone)) => tags.push(make_tag(r_label, r_tone))
        None => ()
      }

      let applicant_disp = if mask {
        desensitize_name(p.applicant_name)
      } else {
        p.applicant_name
      }
      let meta_parts : Array[String] = []
      if p.project_name != "" {
        meta_parts.push(p.project_name)
      }
      if p.area_name != "" {
        meta_parts.push(p.area_name)
      }
      if p.equipment_name != "" {
        meta_parts.push(p.equipment_name)
      }
      if applicant_disp != "" {
        meta_parts.push(
          if is_en { "Applicant \{applicant_disp}" } else { "申请人 \{applicant_disp}" },
        )
      }
      let meta_str = meta_parts.join(" · ")
      let desc = if p.description.trim().to_owned() != "" {
        truncate_plain("\{meta_str} | \{p.description}", 140)
      } else {
        truncate_plain(meta_str, 140)
      }
      let activity = format_activity_time(p.updated_at)
      let open_query : Map[String, Json] = Map([])
      open_query["permit_id"] = Json::string(p.id)
      open_query["tab"] = Json::string("overview")
      let entry = build_entry_json(
        "permit:\{p.id}",
        "\{p.permit_no} · \{p.title}",
        desc,
        activity,
        tags,
        open_query,
      )
      candidates.push({ id: "permit:\{p.id}", score, activity, entry })
    }
  }

  // 2. LOTO isolation points on latest permits
  let iso_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT i.id, i.permit_id, i.point_no, i.equipment_tag, i.energy_type,
      #|       i.isolation_method, i.lock_tag_no, i.status, i.verified_by_name,
      #|       i.verified_at, i.residual_risk_note, i.created_at,
      #|       p.permit_no, p.project_name, p.area_name, p.title
      #|FROM isolations i
      #|JOIN permits p ON p.id = i.permit_id
      #|WHERE p.is_latest = 1
      #|ORDER BY i.created_at DESC
    ),
  )
  try {
    while iso_stmt.step() {
      let iso_id = col_str(iso_stmt, 0)
      let permit_id = col_str(iso_stmt, 1)
      let point_no = col_str(iso_stmt, 2)
      let equipment_tag = col_str(iso_stmt, 3)
      let energy_type = col_str(iso_stmt, 4)
      let isolation_method = col_str(iso_stmt, 5)
      let lock_tag_no = col_str(iso_stmt, 6)
      let iso_status = col_str(iso_stmt, 7)
      let verified_by_name = col_str(iso_stmt, 8)
      let verified_at = col_str(iso_stmt, 9)
      let residual_risk_note = col_str(iso_stmt, 10)
      let created_at = col_str(iso_stmt, 11)
      let permit_no = col_str(iso_stmt, 12)
      let project_name = col_str(iso_stmt, 13)
      let area_name = col_str(iso_stmt, 14)
      let permit_title = col_str(iso_stmt, 15)

      let energy_zh = energy_type_label(energy_type, false)
      let energy_en = energy_type_label(energy_type, true)
      let (iso_st_zh, _) = isolation_status_tag(iso_status, false)
      let (iso_st_en, _) = isolation_status_tag(iso_status, true)

      let sec : Array[String] = [
        permit_no,
        project_name,
        area_name,
        energy_type,
        energy_zh,
        energy_en,
        iso_st_zh,
        iso_st_en,
        "loto",
        "隔离点",
        "隔离挂牌",
      ]
      let body : Array[String] = [
        isolation_method,
        residual_risk_note,
        permit_title,
        verified_at,
        created_at,
      ]
      if !mask {
        body.push(verified_by_name)
      }
      let score = score_tokens(
        tokens,
        [point_no, lock_tag_no],
        [equipment_tag],
        sec,
        body,
        20,
      )
      if score > 0 {
        let tags : Array[Json] = [
          make_tag(if is_en { "LOTO Point" } else { "LOTO 隔离点" }, "warning"),
        ]
        let (st_label, st_tone) = isolation_status_tag(iso_status, is_en)
        tags.push(make_tag(st_label, st_tone))
        let e_label = energy_type_label(energy_type, is_en)
        if e_label != "" {
          tags.push(make_tag(e_label, "muted"))
        }

        let title = if equipment_tag != "" {
          "\{point_no} · \{equipment_tag}"
        } else {
          point_no
        }
        let desc = if is_en {
          truncate_plain(
            "Lock \{lock_tag_no} · \{isolation_method} · Permit \{permit_no} (\{area_name})",
            140,
          )
        } else {
          truncate_plain(
            "挂牌 \{lock_tag_no} · \{isolation_method} · 关联 \{permit_no}（\{area_name}）",
            140,
          )
        }
        let activity = format_activity_time(
          if verified_at != "" { verified_at } else { created_at },
        )
        let open_query : Map[String, Json] = Map([])
        open_query["permit_id"] = Json::string(permit_id)
        open_query["tab"] = Json::string("loto")
        open_query["isolation_id"] = Json::string(iso_id)
        let entry = build_entry_json(
          "isolation:\{iso_id}",
          title,
          desc,
          activity,
          tags,
          open_query,
        )
        candidates.push({ id: "isolation:\{iso_id}", score, activity, entry })
      }
    }
  } catch {
    e => {
      iso_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified_search isolations failed: \{@debug.to_string(e)}",
      )
    }
  }
  iso_stmt.finalize() catch { _ => () }

  // 3. Gas tests / safety inspections on latest permits
  let gas_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT g.id, g.permit_id, g.tested_at, g.oxygen_pct, g.lel_pct, g.h2s_ppm,
      #|       g.co_ppm, g.detector_no, g.tester_name, g.result, g.note, g.created_at,
      #|       p.permit_no, p.project_name, p.area_name, p.title
      #|FROM gas_tests g
      #|JOIN permits p ON p.id = g.permit_id
      #|WHERE p.is_latest = 1
      #|ORDER BY g.tested_at DESC
    ),
  )
  try {
    while gas_stmt.step() {
      let gas_id = col_str(gas_stmt, 0)
      let permit_id = col_str(gas_stmt, 1)
      let tested_at = col_str(gas_stmt, 2)
      let o2 = col_double(gas_stmt, 3)
      let lel = col_double(gas_stmt, 4)
      let h2s = col_double(gas_stmt, 5)
      let co = col_double(gas_stmt, 6)
      let detector_no = col_str(gas_stmt, 7)
      let tester_name = col_str(gas_stmt, 8)
      let result = col_str(gas_stmt, 9)
      let note = col_str(gas_stmt, 10)
      let created_at = col_str(gas_stmt, 11)
      let permit_no = col_str(gas_stmt, 12)
      let project_name = col_str(gas_stmt, 13)
      let area_name = col_str(gas_stmt, 14)
      let permit_title = col_str(gas_stmt, 15)

      let sec : Array[String] = [
        permit_no,
        project_name,
        area_name,
        "气体检测",
        "气测",
        "安全检查",
        "gas test",
        "o2",
        "lel",
        result,
      ]
      let body : Array[String] = [note, permit_title, tested_at, created_at]
      if !mask {
        body.push(tester_name)
      }
      let score = score_tokens(
        tokens,
        [detector_no],
        [
          if is_en {
            "Gas Test · \{permit_no} (\{area_name})"
          } else {
            "气体检测 · \{permit_no}（\{area_name}）"
          },
        ],
        sec,
        body,
        15,
      )
      if score > 0 {
        let passed = result == "pass"
        let tags : Array[Json] = [
          make_tag(if is_en { "Gas Test" } else { "气体检测" }, "info"),
          make_tag(
            if passed {
              if is_en { "Passed" } else { "检测合格" }
            } else {
              if is_en { "Failed" } else { "检测不合格" }
            },
            if passed { "success" } else { "danger" },
          ),
        ]
        let title = if is_en {
          "Gas Test · \{permit_no} (\{area_name})"
        } else {
          "气体检测 · \{permit_no}（\{area_name}）"
        }
        let metrics = "O2 \{o2}% · LEL \{lel}% · H2S \{h2s}ppm · CO \{co}ppm"
        let det_part = if detector_no != "" { " · \{detector_no}" } else { "" }
        let note_part = if note.trim().to_owned() != "" {
          " · \{note}"
        } else {
          ""
        }
        let desc = truncate_plain("\{metrics}\{det_part}\{note_part}", 140)
        let activity = format_activity_time(
          if tested_at != "" { tested_at } else { created_at },
        )
        let open_query : Map[String, Json] = Map([])
        open_query["permit_id"] = Json::string(permit_id)
        open_query["tab"] = Json::string("gas")
        let entry = build_entry_json(
          "gas:\{gas_id}",
          title,
          desc,
          activity,
          tags,
          open_query,
        )
        candidates.push({ id: "gas:\{gas_id}", score, activity, entry })
      }
    }
  } catch {
    e => {
      gas_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified_search gas_tests failed: \{@debug.to_string(e)}",
      )
    }
  }
  gas_stmt.finalize() catch { _ => () }

  // 4. Work Areas (project + area aggregates)
  for _, agg in area_map {
    let score = score_tokens(
      tokens,
      [agg.area_id, agg.project_id],
      [agg.area_name, agg.project_name],
      ["作业区域", "区域", "work area", "project"],
      [agg.latest_updated],
      10,
    )
    if score > 0 {
      let tags : Array[Json] = [
        make_tag(if is_en { "Work Area" } else { "作业区域" }, "info"),
      ]
      if agg.active > 0 {
        tags.push(
          make_tag(
            if is_en { "\{agg.active} Active" } else { "作业中 \{agg.active}" },
            "success",
          ),
        )
      } else if agg.pending > 0 {
        tags.push(
          make_tag(
            if is_en { "\{agg.pending} Pending" } else { "待联签 \{agg.pending}" },
            "warning",
          ),
        )
      } else {
        tags.push(
          make_tag(
            if is_en { "\{agg.total} Permits" } else { "共 \{agg.total} 份" },
            "muted",
          ),
        )
      }
      let title = "\{agg.project_name} · \{agg.area_name}"
      let desc = if is_en {
        "Work Area · \{agg.total} permit(s) (\{agg.active} active, \{agg.pending} pending sign-off)"
      } else {
        "作业区域 · 共 \{agg.total} 份台账（作业中 \{agg.active} / 待联签 \{agg.pending}）"
      }
      let activity = format_activity_time(agg.latest_updated)
      let open_query : Map[String, Json] = Map([])
      open_query["project"] = Json::string(agg.project_id)
      open_query["area"] = Json::string(agg.area_id)
      let area_entry_id = "area:\{agg.project_id}:\{agg.area_id}"
      let entry = build_entry_json(
        area_entry_id,
        title,
        desc,
        activity,
        tags,
        open_query,
      )
      candidates.push({ id: area_entry_id, score, activity, entry })
    }
  }

  // 5. High-risk permit templates
  let permit_types = self.list_permit_types()
  for pt in permit_types {
    let controls_joined = pt.default_controls.join("；")
    let hazards_joined = pt.default_hazards.join("；")
    let score = score_tokens(
      tokens,
      [pt.code],
      [pt.name, pt.name_en],
      ["高风险模板", "模板", "作业类型", "permit template", pt.exclusive_group],
      [controls_joined, hazards_joined],
      5,
    )
    if score > 0 {
      let tags : Array[Json] = [
        make_tag(if is_en { "Template" } else { "高风险模板" }, "muted"),
      ]
      match risk_level_tag(pt.risk_level, is_en) {
        Some((r_label, r_tone)) => tags.push(make_tag(r_label, r_tone))
        None => ()
      }
      if pt.require_isolation {
        tags.push(
          make_tag(if is_en { "LOTO Required" } else { "强制 LOTO" }, "info"),
        )
      } else if pt.require_gas_test {
        tags.push(
          make_tag(if is_en { "Gas Test" } else { "强制气测" }, "info"),
        )
      }
      let title = if is_en { pt.name_en } else { pt.name }
      let desc = if is_en {
        truncate_plain(
          "Max \{pt.max_duration_hours}h · \{controls_joined}",
          140,
        )
      } else {
        truncate_plain(
          "最长 \{pt.max_duration_hours} 小时 · \{controls_joined}",
          140,
        )
      }
      let activity = format_activity_time(pt.created_at)
      let open_query : Map[String, Json] = Map([])
      open_query["view"] = Json::string("templates")
      open_query["type"] = Json::string(pt.code)
      let type_entry_id = "type:\{pt.code}"
      let entry = build_entry_json(
        type_entry_id,
        title,
        desc,
        activity,
        tags,
        open_query,
      )
      candidates.push({ id: type_entry_id, score, activity, entry })
    }
  }

  // Sort by score DESC, activity DESC, id ASC
  candidates.sort_by(fn(a, b) {
    if a.score != b.score {
      return b.score - a.score
    }
    if a.activity != b.activity {
      return if a.activity > b.activity { -1 } else { 1 }
    }
    if a.id < b.id {
      -1
    } else if a.id > b.id {
      1
    } else {
      0
    }
  })

  let entries : Array[Json] = []
  let end_idx = if offset + clamped_limit < candidates.length() {
    offset + clamped_limit
  } else {
    candidates.length()
  }
  for i = offset; i < end_idx; i = i + 1 {
    entries.push(candidates[i].entry)
  }
  let has_more = candidates.length() > offset + clamped_limit
  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((offset + clamped_limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
