///|
/// Federated search (contract §1.5) for Safety Incident:
/// Searches incidents (including investigation findings, root causes & addenda),
/// CAPA corrective actions, on-site scene controls, anonymized regulatory packets,
/// safety projects, and (strictly ACL-gated) restricted injured/involved person records.

///|
priv struct SearchCandidate {
  id : String
  score : Int32
  activity : String
  entry : Json
}

///|
fn escape_sql_like(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw.to_array() {
    if ch == '\\' || ch == '%' || ch == '_' {
      buf.write_char('\\')
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
fn split_search_tokens(raw : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in raw.to_array() {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '\u{3000}' {
      let s = buf.to_string().trim().to_owned()
      if s != "" {
        tokens.push(s.to_lower())
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string().trim().to_owned()
  if tail != "" {
    tokens.push(tail.to_lower())
  }
  tokens
}

///|
fn clean_plain_text(raw : String, max_chars~ : Int = 140) -> String {
  let buf = StringBuilder()
  let mut last_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw.to_array() {
    let is_ws = ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r'
    if is_ws {
      if !last_space {
        if count >= max_chars {
          truncated = true
          break
        }
        buf.write_char(' ')
        count = count + 1
        last_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count = count + 1
      last_space = false
    }
  }
  let s = buf.to_string().trim().to_owned()
  if truncated && s != "" {
    s + "…"
  } else {
    s
  }
}

///|
fn format_search_activity(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  // Convert ISO-8601 like "2026-05-03T06:20:00Z" to "2026-05-03 06:20:00"
  let chars = s.to_array()
  if chars.length() >= 19 && chars[10] == 'T' {
    let buf = StringBuilder()
    for i in 0..<19 {
      let ch = chars[i]
      if i == 10 {
        buf.write_char(' ')
      } else {
        buf.write_char(ch)
      }
    }
    return buf.to_string()
  }
  s
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let safe_tone = match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(safe_tone)
  Json::object(obj)
}

///|
fn make_search_entry(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  query : Map[String, Json],
) -> Json {
  let capped_tags : Array[Json] = []
  let max_tags = if tags.length() > 3 { 3 } else { tags.length() }
  for i in 0..<max_tags {
    capped_tags.push(tags[i])
  }
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(clean_plain_text(desc, max_chars=140))
  entry["activity"] = Json::string(format_search_activity(activity))
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(capped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
fn incident_type_tag(t : String, is_en : Bool) -> Json {
  match t {
    "near_miss" =>
      make_search_tag(if is_en { "Near Miss" } else { "未遂事件" }, "info")
    "injury" =>
      make_search_tag(if is_en { "Injury" } else { "人身伤害" }, "danger")
    "environmental" =>
      make_search_tag(
        if is_en { "Environmental" } else { "环境事件" },
        "warning",
      )
    "property_damage" =>
      make_search_tag(if is_en { "Property" } else { "财产损失" }, "warning")
    "equipment_failure" =>
      make_search_tag(if is_en { "Equipment" } else { "设备故障" }, "muted")
    _ => make_search_tag(if is_en { "Incident" } else { "安全事件" }, "info")
  }
}

///|
fn severity_tag(sev : String, is_en : Bool) -> Json {
  match sev {
    "emergency" =>
      make_search_tag(if is_en { "Emergency" } else { "紧急" }, "danger")
    "critical" =>
      make_search_tag(if is_en { "Critical" } else { "重大" }, "danger")
    "major" => make_search_tag(if is_en { "Major" } else { "较大" }, "warning")
    "moderate" =>
      make_search_tag(if is_en { "Moderate" } else { "一般" }, "info")
    _ => make_search_tag(if is_en { "Minor" } else { "轻微" }, "muted")
  }
}

///|
fn incident_status_tag(st : String, is_en : Bool) -> Json {
  match st {
    "closed" =>
      make_search_tag(if is_en { "Closed" } else { "已关闭" }, "success")
    "reopened" =>
      make_search_tag(if is_en { "Reopened" } else { "已重开" }, "danger")
    "verifying" =>
      make_search_tag(if is_en { "Verifying" } else { "待复核" }, "warning")
    "actions_open" =>
      make_search_tag(if is_en { "Actions Open" } else { "整改中" }, "warning")
    "investigating" =>
      make_search_tag(if is_en { "Investigating" } else { "调查中" }, "info")
    "controlled" =>
      make_search_tag(if is_en { "Controlled" } else { "已隔离" }, "info")
    "triaged" =>
      make_search_tag(if is_en { "Triaged" } else { "已分级" }, "info")
    _ => make_search_tag(if is_en { "Reported" } else { "已上报" }, "muted")
  }
}

///|
fn hierarchy_tag(h : String, is_en : Bool) -> Json {
  match h {
    "engineering" =>
      make_search_tag(if is_en { "Engineering" } else { "工程控制" }, "success")
    "administrative" =>
      make_search_tag(
        if is_en { "Administrative" } else { "管理措施" },
        "info",
      )
    "training" =>
      make_search_tag(if is_en { "Training" } else { "培训教育" }, "muted")
    "ppe" => make_search_tag(if is_en { "PPE" } else { "个人防护" }, "warning")
    _ => make_search_tag(if is_en { "Control" } else { "控制措施" }, "info")
  }
}

///|
fn action_status_tag(st : String, is_en : Bool) -> Json {
  match st {
    "verified" =>
      make_search_tag(if is_en { "Verified" } else { "已验证" }, "success")
    "reopened" =>
      make_search_tag(if is_en { "Reopened" } else { "已重开" }, "danger")
    "in_progress" =>
      make_search_tag(if is_en { "In Progress" } else { "整改中" }, "warning")
    "waived" =>
      make_search_tag(if is_en { "Waived" } else { "已豁免" }, "muted")
    _ => make_search_tag(if is_en { "Open" } else { "待整改" }, "warning")
  }
}

///|
fn injury_level_tag(lvl : String, is_en : Bool) -> Json {
  match lvl {
    "fatality" =>
      make_search_tag(if is_en { "Fatality" } else { "死亡" }, "danger")
    "lost_time" =>
      make_search_tag(if is_en { "Lost Time" } else { "损工伤害" }, "danger")
    "restricted_work" =>
      make_search_tag(
        if is_en { "Restricted Work" } else { "受限作业" },
        "danger",
      )
    "medical_treatment" =>
      make_search_tag(
        if is_en { "Medical Treatment" } else { "医疗处理" },
        "danger",
      )
    "first_aid" =>
      make_search_tag(if is_en { "First Aid" } else { "急救轻伤" }, "warning")
    _ => make_search_tag(if is_en { "No Injury" } else { "无伤害" }, "muted")
  }
}

///|
fn compute_text_score(
  phrase : String,
  tokens : Array[String],
  code_text : String,
  title_text : String,
  secondary_text : String,
  body_text : String,
  base_bonus : Int32,
) -> Int32 {
  let code_low = code_text.to_lower()
  let title_low = title_text.to_lower()
  let sec_low = secondary_text.to_lower()
  let body_low = body_text.to_lower()
  let mut score = base_bonus
  if code_low == phrase {
    score = score + 120
  } else if code_low.contains(phrase) {
    score = score + 90
  }
  if title_low.contains(phrase) {
    score = score + 65
  }
  if sec_low.contains(phrase) {
    score = score + 35
  }
  if body_low.contains(phrase) {
    score = score + 20
  }
  for tok in tokens {
    if code_low.contains(tok) {
      score = score + 25
    }
    if title_low.contains(tok) {
      score = score + 20
    }
    if sec_low.contains(tok) {
      score = score + 10
    }
    if body_low.contains(tok) {
      score = score + 6
    }
  }
  score
}

///|
fn all_tokens_match(haystack_low : String, tokens : Array[String]) -> Bool {
  for tok in tokens {
    if !haystack_low.contains(tok) {
      return false
    }
  }
  true
}

///|
fn any_token_matches(text : String, tokens : Array[String]) -> Bool {
  let low = text.to_lower()
  for tok in tokens {
    if low.contains(tok) {
      return true
    }
  }
  false
}

///|
fn build_like_where(expr : String, token_count : Int) -> String {
  let parts : Array[String] = []
  for _ in 0..<token_count {
    parts.push("LOWER(\{expr}) LIKE ? ESCAPE '\\'")
  }
  parts.join(" AND ")
}

///|
fn bind_like_tokens(
  stmt : @sqlite3.Statement,
  tokens : Array[String],
  start_index~ : Int32 = 1,
) -> Unit {
  for i in 0..<tokens.length() {
    let pat = "%\{escape_sql_like(tokens[i])}%"
    bind_str(stmt, start_index + i, pat)
  }
}

///|
fn Store::has_any_people_acl(self : Store, userid : Int32) -> Bool {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM incident_people_acl WHERE userid = ? LIMIT 1",
  ) catch {
    _ => return false
  }
  bind_int(stmt, 1, userid)
  let ok = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }
  ok
}

///|
/// Execute federated unified search across all visible Safety Incident entities.
/// Strictly respects authentication & `incident_people` privacy ACL isolation.
pub fn Store::unified_search(
  self : Store,
  raw_term : String,
  user : AuthUser,
  limit : Int32,
  offset : Int32,
  is_en : Bool,
) -> (Array[Json], Bool) raise @plugin_kit.ApiFail {
  let trimmed = raw_term.trim().to_owned()
  if trimmed == "" {
    return ([], false)
  }
  let phrase = trimmed.to_lower()
  let tokens = split_search_tokens(trimmed)
  if tokens.length() == 0 {
    return ([], false)
  }

  let candidates : Array[SearchCandidate] = []

  // 1. Core Incidents (including investigation findings, root causes & post-close addenda)
  let inc_haystack_expr =
    #|i.incident_no || ' ' || i.title || ' ' || i.location || ' ' || i.crew_name || ' ' ||
    #|i.description || ' ' || i.immediate_action || ' ' || i.close_note || ' ' ||
    #|i.reporter_name || ' ' || i.safety_manager_name || ' ' || p.name || ' ' ||
    #|i.incident_type || ' ' || i.severity || ' ' || i.status || ' ' ||
    #|COALESCE(inv.findings_summary, '') || ' ' || COALESCE(inv.witness_summary, '') || ' ' ||
    #|COALESCE((SELECT GROUP_CONCAT(rc.description, ' ') FROM root_causes rc WHERE rc.incident_id = i.id), '') || ' ' ||
    #|COALESCE((SELECT GROUP_CONCAT(ad.reason || ' ' || ad.content, ' ') FROM incident_addenda ad WHERE ad.incident_id = i.id), '')
  let inc_where = build_like_where(inc_haystack_expr, tokens.length())
  let inc_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  i.id, i.incident_no, i.title, i.incident_type, i.severity, i.status,
      #|  i.location, i.crew_name, i.description, i.immediate_action, i.close_note,
      #|  i.reporter_name, i.safety_manager_name, p.name, i.occurred_at, i.updated_at,
      #|  COALESCE(inv.findings_summary, ''), COALESCE(inv.witness_summary, ''),
      #|  COALESCE((SELECT GROUP_CONCAT(rc.description, '；') FROM root_causes rc WHERE rc.incident_id = i.id), ''),
      #|  COALESCE((SELECT GROUP_CONCAT(ad.reason || '：' || ad.content, '；') FROM incident_addenda ad WHERE ad.incident_id = i.id), '')
      #|FROM incidents i
      #|JOIN projects p ON p.id = i.project_id
      #|LEFT JOIN investigations inv ON inv.incident_id = i.id
      #|WHERE 
    ) +
    inc_where +
    " ORDER BY i.updated_at DESC, i.occurred_at DESC LIMIT 100",
  )
  bind_like_tokens(inc_stmt, tokens)
  while (inc_stmt.step() catch { _ => false }) {
    let id = col_str(inc_stmt, 0)
    let incident_no = col_str(inc_stmt, 1)
    let title = col_str(inc_stmt, 2)
    let incident_type = col_str(inc_stmt, 3)
    let severity = col_str(inc_stmt, 4)
    let status = col_str(inc_stmt, 5)
    let location = col_str(inc_stmt, 6)
    let crew_name = col_str(inc_stmt, 7)
    let description = col_str(inc_stmt, 8)
    let immediate_action = col_str(inc_stmt, 9)
    let close_note = col_str(inc_stmt, 10)
    let reporter_name = col_str(inc_stmt, 11)
    let safety_manager_name = col_str(inc_stmt, 12)
    let project_name = col_str(inc_stmt, 13)
    let occurred_at = col_str(inc_stmt, 14)
    let updated_at = col_str(inc_stmt, 15)
    let findings_summary = col_str(inc_stmt, 16)
    let witness_summary = col_str(inc_stmt, 17)
    let root_causes_text = col_str(inc_stmt, 18)
    let addenda_text = col_str(inc_stmt, 19)

    let primary_text = "\{incident_no} \{title} \{location} \{crew_name} \{description} \{immediate_action} \{project_name} \{reporter_name} \{safety_manager_name}"
    let inv_text = "\{findings_summary} \{witness_summary} \{root_causes_text}"
    let full_low = "\{primary_text} \{close_note} \{inv_text} \{addenda_text} \{incident_type} \{severity} \{status}".to_lower()
    if !all_tokens_match(full_low, tokens) {
      continue
    }

    let matched_inv_only = !all_tokens_match(primary_text.to_lower(), tokens) &&
      any_token_matches(inv_text, tokens)
    let detail_tab = if matched_inv_only { "investigation" } else { "overview" }

    let desc_raw = if matched_inv_only {
      if findings_summary != "" && any_token_matches(findings_summary, tokens) {
        findings_summary
      } else if root_causes_text != "" {
        root_causes_text
      } else {
        description
      }
    } else if description != "" {
      "\{project_name} · \{location}｜\{description}"
    } else if immediate_action != "" {
      "\{project_name} · \{location}｜\{immediate_action}"
    } else {
      "\{project_name} · \{location}"
    }

    let score = compute_text_score(
      phrase,
      tokens,
      incident_no,
      title,
      "\{project_name} \{location} \{crew_name}",
      "\{description} \{immediate_action} \{inv_text} \{addenda_text}",
      15,
    )
    let activity = if updated_at != "" { updated_at } else { occurred_at }
    let tags : Array[Json] = [
      incident_type_tag(incident_type, is_en),
      severity_tag(severity, is_en),
      incident_status_tag(status, is_en),
    ]
    let q : Map[String, Json] = Map([])
    q["incidentId"] = Json::string(id)
    q["detailTab"] = Json::string(detail_tab)

    candidates.push({
      id,
      score,
      activity: format_search_activity(activity),
      entry: make_search_entry(
        id,
        "\{incident_no} · \{title}",
        desc_raw,
        activity,
        tags,
        q,
      ),
    })
  }
  inc_stmt.finalize() catch { _ => () }

  // 2. CAPA Corrective Actions
  let act_haystack_expr =
    #|a.action_no || ' ' || a.title || ' ' || a.description || ' ' ||
    #|a.verification_criteria || ' ' || a.evidence_note || ' ' ||
    #|a.owner_name || ' ' || a.hierarchy_type || ' ' || a.status || ' ' ||
    #|i.incident_no || ' ' || i.title || ' ' || p.name
  let act_where = build_like_where(act_haystack_expr, tokens.length())
  let act_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  a.id, a.incident_id, i.incident_no, a.action_no, a.hierarchy_type,
      #|  a.title, a.description, a.verification_criteria, a.evidence_note,
      #|  a.owner_name, a.due_date, a.status, a.created_at, a.updated_at, p.name
      #|FROM corrective_actions a
      #|JOIN incidents i ON i.id = a.incident_id
      #|JOIN projects p ON p.id = i.project_id
      #|WHERE 
    ) +
    act_where +
    " ORDER BY a.updated_at DESC, a.due_date ASC LIMIT 100",
  )
  bind_like_tokens(act_stmt, tokens)
  while (act_stmt.step() catch { _ => false }) {
    let id = col_str(act_stmt, 0)
    let incident_id = col_str(act_stmt, 1)
    let incident_no = col_str(act_stmt, 2)
    let action_no = col_str(act_stmt, 3)
    let hierarchy_type = col_str(act_stmt, 4)
    let title = col_str(act_stmt, 5)
    let description = col_str(act_stmt, 6)
    let verification_criteria = col_str(act_stmt, 7)
    let evidence_note = col_str(act_stmt, 8)
    let owner_name = col_str(act_stmt, 9)
    let due_date = col_str(act_stmt, 10)
    let status = col_str(act_stmt, 11)
    let created_at = col_str(act_stmt, 12)
    let updated_at = col_str(act_stmt, 13)
    let project_name = col_str(act_stmt, 14)

    let full_low = "\{action_no} \{title} \{description} \{verification_criteria} \{evidence_note} \{owner_name} \{hierarchy_type} \{status} \{incident_no} \{project_name}".to_lower()
    if !all_tokens_match(full_low, tokens) {
      continue
    }

    let owner_label = if is_en { "Owner" } else { "责任人" }
    let due_label = if is_en { "Due" } else { "期限" }
    let desc_body = if description != "" {
      description
    } else if verification_criteria != "" {
      verification_criteria
    } else {
      evidence_note
    }
    let desc_raw = if desc_body != "" {
      "\{incident_no} · \{owner_label} \{owner_name}（\{due_label} \{due_date}）｜\{desc_body}"
    } else {
      "\{incident_no} · \{owner_label} \{owner_name} · \{due_label} \{due_date}"
    }

    let score = compute_text_score(
      phrase,
      tokens,
      action_no,
      title,
      "\{incident_no} \{owner_name} \{project_name}",
      "\{description} \{verification_criteria} \{evidence_note}",
      12,
    )
    let activity = if updated_at != "" { updated_at } else { created_at }
    let tags : Array[Json] = [
      make_search_tag(if is_en { "CAPA Action" } else { "整改措施" }, "info"),
      hierarchy_tag(hierarchy_type, is_en),
      action_status_tag(status, is_en),
    ]
    let q : Map[String, Json] = Map([])
    q["tab"] = Json::string("actions")
    q["incidentId"] = Json::string(incident_id)
    q["detailTab"] = Json::string("actions")
    q["actionId"] = Json::string(id)

    candidates.push({
      id,
      score,
      activity: format_search_activity(activity),
      entry: make_search_entry(
        id,
        "\{action_no} · \{title}",
        desc_raw,
        activity,
        tags,
        q,
      ),
    })
  }
  act_stmt.finalize() catch { _ => () }

  // 3. On-site Scene Controls (Emergency Isolation / Barricade / LOTO)
  let ctrl_haystack_expr =
    #|c.title || ' ' || c.zone || ' ' || c.notes || ' ' || c.owner_name || ' ' ||
    #|c.control_type || ' ' || c.status || ' ' || i.incident_no || ' ' || i.title || ' ' || p.name
  let ctrl_where = build_like_where(ctrl_haystack_expr, tokens.length())
  let ctrl_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  c.id, c.incident_id, i.incident_no, c.control_type, c.title, c.zone,
      #|  c.priority, c.status, c.owner_name, c.notes, c.completed_at, c.created_at, p.name
      #|FROM scene_controls c
      #|JOIN incidents i ON i.id = c.incident_id
      #|JOIN projects p ON p.id = i.project_id
      #|WHERE 
    ) +
    ctrl_where +
    " ORDER BY c.created_at DESC LIMIT 80",
  )
  bind_like_tokens(ctrl_stmt, tokens)
  while (ctrl_stmt.step() catch { _ => false }) {
    let id = col_str(ctrl_stmt, 0)
    let incident_id = col_str(ctrl_stmt, 1)
    let incident_no = col_str(ctrl_stmt, 2)
    let control_type = col_str(ctrl_stmt, 3)
    let title = col_str(ctrl_stmt, 4)
    let zone = col_str(ctrl_stmt, 5)
    let priority = col_str(ctrl_stmt, 6)
    let status = col_str(ctrl_stmt, 7)
    let owner_name = col_str(ctrl_stmt, 8)
    let notes = col_str(ctrl_stmt, 9)
    let completed_at = col_str(ctrl_stmt, 10)
    let created_at = col_str(ctrl_stmt, 11)
    let project_name = col_str(ctrl_stmt, 12)

    let full_low = "\{title} \{zone} \{notes} \{owner_name} \{control_type} \{status} \{incident_no} \{project_name}".to_lower()
    if !all_tokens_match(full_low, tokens) {
      continue
    }

    let desc_raw = if notes != "" {
      "\{incident_no} · \{zone}｜\{notes}"
    } else {
      "\{incident_no} · \{zone} · \{owner_name}"
    }
    let score = compute_text_score(
      phrase,
      tokens,
      incident_no,
      title,
      "\{zone} \{owner_name} \{project_name}",
      notes,
      10,
    )
    let activity = if completed_at != "" { completed_at } else { created_at }
    let tags : Array[Json] = [
      make_search_tag(
        if is_en { "Scene Control" } else { "现场隔离" },
        "warning",
      ),
    ]
    if priority == "urgent" {
      tags.push(
        make_search_tag(if is_en { "Urgent" } else { "紧急" }, "danger"),
      )
    } else if priority == "high" {
      tags.push(
        make_search_tag(if is_en { "High" } else { "高优先" }, "warning"),
      )
    }
    let st_tag = match status {
      "completed" =>
        make_search_tag(if is_en { "Completed" } else { "已完成" }, "success")
      "in_progress" =>
        make_search_tag(if is_en { "In Progress" } else { "执行中" }, "info")
      _ => make_search_tag(if is_en { "Open" } else { "待执行" }, "warning")
    }
    tags.push(st_tag)

    let q : Map[String, Json] = Map([])
    q["incidentId"] = Json::string(incident_id)
    q["detailTab"] = Json::string("overview")
    q["controlId"] = Json::string(id)

    candidates.push({
      id,
      score,
      activity: format_search_activity(activity),
      entry: make_search_entry(id, title, desc_raw, activity, tags, q),
    })
  }
  ctrl_stmt.finalize() catch { _ => () }

  // 4. Anonymized Regulatory Packets
  let pkt_haystack_expr =
    #|r.packet_no || ' ' || r.jurisdiction || ' ' || r.report_type || ' ' ||
    #|r.anonymized_summary || ' ' || i.incident_no || ' ' || i.title
  let pkt_where = build_like_where(pkt_haystack_expr, tokens.length())
  let pkt_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  r.id, r.incident_id, i.incident_no, r.packet_no, r.jurisdiction,
      #|  r.report_type, r.status, r.anonymized_summary, r.generated_at, r.updated_at
      #|FROM regulatory_packets r
      #|JOIN incidents i ON i.id = r.incident_id
      #|WHERE 
    ) +
    pkt_where +
    " ORDER BY r.updated_at DESC, r.generated_at DESC LIMIT 60",
  )
  bind_like_tokens(pkt_stmt, tokens)
  while (pkt_stmt.step() catch { _ => false }) {
    let id = col_str(pkt_stmt, 0)
    let incident_id = col_str(pkt_stmt, 1)
    let incident_no = col_str(pkt_stmt, 2)
    let packet_no = col_str(pkt_stmt, 3)
    let jurisdiction = col_str(pkt_stmt, 4)
    let report_type = col_str(pkt_stmt, 5)
    let status = col_str(pkt_stmt, 6)
    let summary = col_str(pkt_stmt, 7)
    let generated_at = col_str(pkt_stmt, 8)
    let updated_at = col_str(pkt_stmt, 9)

    let full_low = "\{packet_no} \{jurisdiction} \{report_type} \{summary} \{incident_no}".to_lower()
    if !all_tokens_match(full_low, tokens) {
      continue
    }

    let score = compute_text_score(
      phrase,
      tokens,
      packet_no,
      "\{packet_no} \{jurisdiction}",
      incident_no,
      summary,
      8,
    )
    let activity = if updated_at != "" { updated_at } else { generated_at }
    let st_tag = match status {
      "ready" =>
        make_search_tag(if is_en { "Ready" } else { "已就绪" }, "success")
      "submitted" =>
        make_search_tag(if is_en { "Submitted" } else { "已报送" }, "success")
      "reviewed" =>
        make_search_tag(if is_en { "Reviewed" } else { "已复核" }, "info")
      _ => make_search_tag(if is_en { "Draft" } else { "草稿" }, "muted")
    }
    let tags : Array[Json] = [
      make_search_tag(if is_en { "Regulatory" } else { "监管报送" }, "info"),
      st_tag,
    ]
    let q : Map[String, Json] = Map([])
    q["tab"] = Json::string("regulatory")
    q["incidentId"] = Json::string(incident_id)
    q["detailTab"] = Json::string("regulatory")
    q["packetId"] = Json::string(id)

    candidates.push({
      id,
      score,
      activity: format_search_activity(activity),
      entry: make_search_entry(
        id,
        "\{packet_no} · \{jurisdiction}",
        summary,
        activity,
        tags,
        q,
      ),
    })
  }
  pkt_stmt.finalize() catch { _ => () }

  // 5. Safety Projects
  let proj_haystack_expr =
    #|p.code || ' ' || p.name || ' ' || p.location || ' ' || p.safety_manager_name || ' ' || p.crews_json
  let proj_where = build_like_where(proj_haystack_expr, tokens.length())
  let proj_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  p.id, p.code, p.name, p.location, p.safety_manager_name,
      #|  p.crews_json, p.status, p.created_at
      #|FROM projects p
      #|WHERE 
    ) +
    proj_where +
    " ORDER BY p.created_at DESC LIMIT 40",
  )
  bind_like_tokens(proj_stmt, tokens)
  while (proj_stmt.step() catch { _ => false }) {
    let id = col_str(proj_stmt, 0)
    let code = col_str(proj_stmt, 1)
    let name = col_str(proj_stmt, 2)
    let location = col_str(proj_stmt, 3)
    let manager_name = col_str(proj_stmt, 4)
    let crews_json = col_str(proj_stmt, 5)
    let status = col_str(proj_stmt, 6)
    let created_at = col_str(proj_stmt, 7)

    let crews = decode_string_list_json(crews_json)
    let crews_text = crews.join("、")
    let full_low = "\{code} \{name} \{location} \{manager_name} \{crews_text}".to_lower()
    if !all_tokens_match(full_low, tokens) {
      continue
    }

    let mgr_label = if is_en { "Safety Manager" } else { "安全负责人" }
    let desc_raw = if crews_text != "" {
      "\{location} · \{mgr_label} \{manager_name}｜\{crews_text}"
    } else {
      "\{location} · \{mgr_label} \{manager_name}"
    }
    let score = compute_text_score(
      phrase,
      tokens,
      code,
      name,
      "\{location} \{manager_name}",
      crews_text,
      6,
    )
    let st_tag = if status == "active" {
      make_search_tag(if is_en { "Active" } else { "进行中" }, "success")
    } else {
      make_search_tag(if is_en { "Archived" } else { "已归档" }, "muted")
    }
    let tags : Array[Json] = [
      make_search_tag(if is_en { "Project" } else { "安全项目" }, "info"),
      st_tag,
    ]
    let q : Map[String, Json] = Map([])
    q["projectId"] = Json::string(id)

    candidates.push({
      id,
      score,
      activity: format_search_activity(created_at),
      entry: make_search_entry(
        id,
        "\{code} · \{name}",
        desc_raw,
        created_at,
        tags,
        q,
      ),
    })
  }
  proj_stmt.finalize() catch { _ => () }

  // 6. Restricted Injured/Involved Person Records (STRICT ACL isolation!)
  // Only evaluated if the current user is Medical/HR or holds explicit incident_people_acl grants.
  if user.is_medical_hr || self.has_any_people_acl(user.userid) {
    let ppl_haystack_expr =
      #|ip.full_name || ' ' || ip.crew_name || ' ' || ip.body_part || ' ' ||
      #|ip.medical_notes || ' ' || ip.hospital_name || ' ' || i.incident_no || ' ' || i.title
    let ppl_where = build_like_where(ppl_haystack_expr, tokens.length())
    let ppl_stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT
        #|  ip.id, ip.incident_id, i.incident_no, ip.full_name, ip.crew_name,
        #|  ip.injury_level, ip.body_part, ip.hospital_name, ip.medical_notes, ip.created_at
        #|FROM incident_people ip
        #|JOIN incidents i ON i.id = ip.incident_id
        #|WHERE 
      ) +
      ppl_where +
      " ORDER BY ip.created_at DESC LIMIT 40",
    )
    bind_like_tokens(ppl_stmt, tokens)
    while (ppl_stmt.step() catch { _ => false }) {
      let id = col_str(ppl_stmt, 0)
      let incident_id = col_str(ppl_stmt, 1)
      // Double-check per-incident ACL before exposing ANY field
      if !self.can_view_incident_people(incident_id, user) {
        continue
      }
      let incident_no = col_str(ppl_stmt, 2)
      let full_name = col_str(ppl_stmt, 3)
      let crew_name = col_str(ppl_stmt, 4)
      let injury_level = col_str(ppl_stmt, 5)
      let body_part = col_str(ppl_stmt, 6)
      let hospital_name = col_str(ppl_stmt, 7)
      let medical_notes = col_str(ppl_stmt, 8)
      let created_at = col_str(ppl_stmt, 9)

      let full_low = "\{full_name} \{crew_name} \{body_part} \{hospital_name} \{medical_notes} \{incident_no}".to_lower()
      if !all_tokens_match(full_low, tokens) {
        continue
      }

      // Never expose phone number or ID last4 in search summary
      let parts : Array[String] = []
      if crew_name != "" {
        parts.push(crew_name)
      }
      if body_part != "" {
        parts.push(body_part)
      }
      if hospital_name != "" {
        parts.push(hospital_name)
      }
      let desc_raw = if parts.length() > 0 && medical_notes != "" {
        parts.join(" · ") + "｜" + medical_notes
      } else if parts.length() > 0 {
        parts.join(" · ")
      } else {
        medical_notes
      }

      let score = compute_text_score(
        phrase,
        tokens,
        incident_no,
        full_name,
        "\{crew_name} \{body_part} \{hospital_name}",
        medical_notes,
        5,
      )
      let tags : Array[Json] = [
        make_search_tag(
          if is_en { "Restricted Person" } else { "受限隐私" },
          "warning",
        ),
        injury_level_tag(injury_level, is_en),
      ]
      let q : Map[String, Json] = Map([])
      q["incidentId"] = Json::string(incident_id)
      q["detailTab"] = Json::string("people")

      candidates.push({
        id,
        score,
        activity: format_search_activity(created_at),
        entry: make_search_entry(
          id,
          "\{full_name} · \{incident_no}",
          desc_raw,
          created_at,
          tags,
          q,
        ),
      })
    }
    ppl_stmt.finalize() catch { _ => () }
  }

  // Deterministic ranking: relevance score DESC -> activity DESC -> id ASC
  candidates.sort_by(fn(a, b) {
    if a.score != b.score {
      if a.score > b.score { -1 } else { 1 }
    } else if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = candidates.length()
  let safe_offset = if offset < 0 { 0 } else { offset }
  let safe_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }

  if safe_offset >= total {
    return ([], false)
  }

  let end_idx = if safe_offset + safe_limit < total {
    safe_offset + safe_limit
  } else {
    total
  }
  let entries : Array[Json] = []
  for i = safe_offset; i < end_idx; i = i + 1 {
    entries.push(candidates[i].entry)
  }
  let has_more = total > end_idx
  (entries, has_more)
}
