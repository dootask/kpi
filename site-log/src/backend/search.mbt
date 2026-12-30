///|
/// Federated unified search (protocol 1.5) for Site Log.
/// Searches across daily logs (plus their crew/equipment/material/progress/photo records),
/// obstacles, projects/areas, and supervision observations with strict project-scope filtering.

///|
priv struct UnifiedSearchHit {
  score : Int
  activity : String
  id : String
  entry : Json
}

///|
pub fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim().to_owned()
  if s == "" {
    return default_val
  }
  let mut acc = 0
  for ch in s {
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
fn split_search_tokens(raw : String) -> Array[String] {
  let lower = raw.trim().to_owned().to_lower()
  if lower == "" {
    return []
  }
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in lower {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '\u{3000}' {
      let cur = buf.to_string()
      if cur != "" {
        tokens.push(cur)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let last = buf.to_string()
  if last != "" {
    tokens.push(last)
  }
  tokens
}

///|
fn matches_all_tokens(haystack_lower : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  for tok in tokens {
    if !haystack_lower.contains(tok) {
      return false
    }
  }
  true
}

///|
fn clean_search_desc(raw : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r'
    if is_ws {
      if !prev_space {
        if count >= max_chars {
          truncated = true
          break
        }
        buf.write_char(' ')
        count = count + 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count = count + 1
      prev_space = false
    }
  }
  let cleaned = buf.to_string().trim().to_owned()
  if truncated && cleaned != "" {
    "\{cleaned}..."
  } else {
    cleaned
  }
}

///|
fn format_search_activity(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let buf = StringBuilder()
  for ch in trimmed {
    if ch == 'T' {
      buf.write_char(' ')
    } else if ch == 'Z' {
      ()
    } else {
      buf.write_char(ch)
    }
  }
  let normalized = buf.to_string().trim().to_owned()
  let chars = normalized.to_array()
  if chars.length() >= 19 && chars[10] == ' ' {
    let out = StringBuilder()
    for i in 0..<19 {
      out.write_char(chars[i])
    }
    return out.to_string()
  }
  normalized
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(tone)
  Json::object(obj)
}

///|
fn append_extra(map : Map[String, StringBuilder], key : String, text : String) -> Unit {
  let trimmed = text.trim().to_owned()
  if trimmed == "" {
    return
  }
  match map.get(key) {
    Some(sb) => {
      sb.write_char(' ')
      sb.write_string(trimmed)
    }
    None => {
      let sb = StringBuilder()
      sb.write_string(trimmed)
      map[key] = sb
    }
  }
}

///|
fn Store::collect_log_child_text(
  self : Store,
) -> Map[String, String] raise @plugin_kit.ApiFail {
  let builders : Map[String, StringBuilder] = Map([])
  let queries : Array[String] = [
    "SELECT log_id, area_name || ' ' || team_name || ' ' || trade || ' ' || leader_name || ' ' || notes FROM crew_entries",
    "SELECT log_id, area_name || ' ' || equipment_name || ' ' || model_spec || ' ' || operator_name || ' ' || notes FROM equipment_entries",
    "SELECT log_id, area_name || ' ' || material_name || ' ' || spec || ' ' || supplier_name || ' ' || batch_no || ' ' || notes FROM material_deliveries",
    "SELECT log_id, area_name || ' ' || work_item || ' ' || source_ref || ' ' || location_detail || ' ' || notes FROM progress_entries",
    "SELECT log_id, area_name || ' ' || caption || ' ' || category FROM log_photos",
  ]
  for sql in queries {
    let stmt = prepare_stmt(self.conn, sql)
    try {
      while stmt.step() {
        append_extra(builders, col_str(stmt, 0), col_str(stmt, 1))
      }
    } catch {
      e => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
      }
    }
    stmt.finalize() catch { _ => () }
  }
  let out : Map[String, String] = Map([])
  for k, sb in builders {
    out[k] = sb.to_string()
  }
  out
}

///|
fn log_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "locked" => (if is_en { "Locked" } else { "已锁定" }, "success")
    "reviewed" => (if is_en { "Reviewed" } else { "已审核" }, "success")
    "submitted" => (if is_en { "Submitted" } else { "待审核" }, "warning")
    "returned" => (if is_en { "Returned" } else { "已退回" }, "danger")
    _ => (if is_en { "Draft" } else { "草稿" }, "muted")
  }
}

///|
fn obstacle_severity_tag(severity : String, is_en : Bool) -> (String, String) {
  match severity {
    "critical" => (if is_en { "Critical" } else { "特急" }, "danger")
    "high" => (if is_en { "High" } else { "高危" }, "danger")
    "medium" => (if is_en { "Medium" } else { "中危" }, "warning")
    _ => (if is_en { "Low" } else { "低危" }, "muted")
  }
}

///|
fn obstacle_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "resolved" => (if is_en { "Resolved" } else { "已解决" }, "success")
    "escalated" => (if is_en { "Escalated" } else { "已升级" }, "danger")
    "in_progress" => (if is_en { "In Progress" } else { "处理中" }, "info")
    _ => (if is_en { "Open" } else { "待处理" }, "warning")
  }
}

///|
fn observation_type_tag(obs_type : String, is_en : Bool) -> (String, String) {
  match obs_type {
    "side_station" => (if is_en { "Side-Station" } else { "监理旁站" }, "info")
    "witness_sampling" =>
      (if is_en { "Witness Sampling" } else { "见证取样" }, "info")
    "concealed_acceptance" =>
      (if is_en { "Concealed Check" } else { "隐蔽验收" }, "info")
    "verbal_directive" =>
      (if is_en { "Directive" } else { "监理指令" }, "warning")
    _ => (if is_en { "Supervision" } else { "监理记录" }, "info")
  }
}

///|
fn observation_conclusion_tag(
  conclusion : String,
  is_en : Bool,
) -> (String, String) {
  match conclusion {
    "normal" | "pass" | "passed" =>
      (if is_en { "Normal" } else { "正常" }, "success")
    "follow_up" => (if is_en { "Follow-up" } else { "待跟进" }, "warning")
    "rectify" | "failed" => (if is_en { "Rectify" } else { "需整改" }, "danger")
    _ => (if is_en { "Recorded" } else { "已记录" }, "muted")
  }
}

///|
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  term : String,
  limit : Int,
  offset : Int,
  is_en : Bool,
) -> (Array[Json], Bool, String?) raise @plugin_kit.ApiFail {
  let tokens = split_search_tokens(term)
  if tokens.is_empty() {
    return ([], false, None)
  }

  let allowed_projects = self.list_projects(user, "all")
  if allowed_projects.is_empty() {
    return ([], false, None)
  }
  let allowed_ids : Map[String, Bool] = Map([])
  for p in allowed_projects {
    allowed_ids[p.id] = true
  }

  let hits : Array[UnifiedSearchHit] = []

  // 1. Search Projects & Areas
  for proj in allowed_projects {
    let area_parts : Array[String] = []
    let area_search_parts : Array[String] = []
    for a in proj.areas {
      area_parts.push(a.name)
      area_search_parts.push("\{a.code} \{a.name}")
    }
    let code_text = proj.code.to_lower()
    let title_text = "\{proj.code} \{proj.name} \{proj.section_name}".to_lower()
    let body_text = "\{proj.manager_name} \{proj.supervisor_name} \{proj.weather_source} \{area_search_parts.join(" ")}".to_lower()
    let all_text = "\{title_text} \{body_text}"
    if matches_all_tokens(all_text, tokens) {
      let score = if code_text != "" && matches_all_tokens(code_text, tokens) {
        105
      } else if matches_all_tokens(title_text, tokens) {
        80
      } else {
        40
      }
      let title = if proj.code != "" {
        "\{proj.name} (\{proj.code})"
      } else {
        proj.name
      }
      let desc_parts : Array[String] = []
      if proj.section_name != "" {
        desc_parts.push(proj.section_name)
      }
      if proj.manager_name != "" {
        desc_parts.push(
          if is_en {
            "PM: \{proj.manager_name}"
          } else {
            "项目经理：\{proj.manager_name}"
          },
        )
      }
      if !area_parts.is_empty() {
        desc_parts.push(
          if is_en {
            "Zones: \{area_parts.join(", ")}"
          } else {
            "区域：\{area_parts.join("、")}"
          },
        )
      }
      let desc = clean_search_desc(desc_parts.join(" · "), 160)
      let activity = format_search_activity(
        if proj.updated_at != "" { proj.updated_at } else { proj.created_at },
      )
      let tags : Array[Json] = [
        make_search_tag(if is_en { "Project" } else { "工程项目" }, "info"),
        make_search_tag(
          if proj.status == "active" {
            if is_en { "Active" } else { "在建" }
          } else {
            if is_en { "Archived" } else { "已归档" }
          },
          if proj.status == "active" { "success" } else { "muted" },
        ),
      ]
      if proj.open_obstacle_count > 0 {
        tags.push(
          make_search_tag(
            if is_en {
              "\{proj.open_obstacle_count} Open"
            } else {
              "未闭阻碍 \{proj.open_obstacle_count}"
            },
            "warning",
          ),
        )
      } else if proj.log_count > 0 {
        tags.push(
          make_search_tag(
            if is_en {
              "\{proj.log_count} Logs"
            } else {
              "\{proj.log_count} 份日报"
            },
            "muted",
          ),
        )
      }
      let open_query : Map[String, Json] = Map([])
      open_query["tab"] = Json::string("projects")
      open_query["project_id"] = Json::string(proj.id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_query)

      let entry_id = "project:\{proj.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(activity)
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)
      hits.push({ score, activity, id: entry_id, entry: Json::object(entry) })
    }
  }

  // 2. Search Daily Logs (including child crew/equipment/material/progress/photo metadata)
  let log_child_text = self.collect_log_child_text()
  let logs = self.list_daily_logs(user, "", "", "", "", "all")
  for log in logs {
    let code_text = "\{log.log_no} \{log.log_date}".to_lower()
    let title_text = "\{log.project_name} \{log.section_name} \{log.log_no} \{log.log_date}".to_lower()
    let body_text = "\{log.summary} \{log.safety_notes} \{log.stoppage_reason} \{log.progress_summary} \{log.author_name} \{log.collaborators.join(" ")}".to_lower()
    let extra_text = log_child_text.get(log.id).unwrap_or("").to_lower()
    let all_text = "\{title_text} \{body_text} \{extra_text}"
    if matches_all_tokens(all_text, tokens) {
      let score = if matches_all_tokens(code_text, tokens) {
        100
      } else if matches_all_tokens(title_text, tokens) {
        70
      } else if matches_all_tokens(body_text, tokens) {
        45
      } else {
        30
      }
      let title = "\{log.project_name} · \{log.log_date} (\{log.log_no})"
      let raw_desc = if log.summary != "" {
        log.summary
      } else if log.progress_summary != "" {
        log.progress_summary
      } else if log.stoppage_reason != "" {
        log.stoppage_reason
      } else if log.safety_notes != "" {
        log.safety_notes
      } else {
        log.section_name
      }
      let desc = clean_search_desc(raw_desc, 160)
      let activity = format_search_activity(
        if log.updated_at != "" { log.updated_at } else { log.log_date },
      )
      let (st_name, st_tone) = log_status_tag(log.status, is_en)
      let tags : Array[Json] = [
        make_search_tag(if is_en { "Daily Log" } else { "施工日报" }, "info"),
        make_search_tag(st_name, st_tone),
      ]
      if log.stoppage_minutes > 0 {
        tags.push(
          make_search_tag(
            if is_en {
              "Stopped \{log.stoppage_minutes}m"
            } else {
              "停工 \{log.stoppage_minutes}分"
            },
            "warning",
          ),
        )
      } else if log.open_obstacle_count > 0 {
        tags.push(
          make_search_tag(
            if is_en {
              "\{log.open_obstacle_count} Obstacles"
            } else {
              "阻碍 \{log.open_obstacle_count}"
            },
            "danger",
          ),
        )
      }
      let open_query : Map[String, Json] = Map([])
      open_query["tab"] = Json::string("logs")
      open_query["log_id"] = Json::string(log.id)
      open_query["project_id"] = Json::string(log.project_id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_query)

      let entry_id = "log:\{log.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(activity)
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)
      hits.push({ score, activity, id: entry_id, entry: Json::object(entry) })
    }
  }

  // 3. Search Obstacles
  let obstacles = self.list_obstacles(user, "", "all", "all")
  for ob in obstacles {
    let code_text = ob.obstacle_no.to_lower()
    let title_text = "\{ob.obstacle_no} \{ob.title} \{ob.project_name} \{ob.area_name}".to_lower()
    let body_text = "\{ob.description} \{ob.resolution_notes} \{ob.owner_name} \{ob.category} \{ob.escalation_rule} \{ob.log_date}".to_lower()
    let all_text = "\{title_text} \{body_text}"
    if matches_all_tokens(all_text, tokens) {
      let score = if code_text != "" && matches_all_tokens(code_text, tokens) {
        105
      } else if matches_all_tokens(title_text, tokens) {
        75
      } else {
        45
      }
      let title = "[\{ob.obstacle_no}] \{ob.title}"
      let prefix_parts : Array[String] = []
      if ob.project_name != "" {
        prefix_parts.push(ob.project_name)
      }
      if ob.area_name != "" {
        prefix_parts.push(ob.area_name)
      }
      let detail_text = if ob.description != "" {
        ob.description
      } else {
        ob.resolution_notes
      }
      let combined_desc = if prefix_parts.is_empty() {
        detail_text
      } else if detail_text != "" {
        "\{prefix_parts.join(" · ")}：\{detail_text}"
      } else {
        prefix_parts.join(" · ")
      }
      let desc = clean_search_desc(combined_desc, 160)
      let activity = format_search_activity(
        if ob.updated_at != "" { ob.updated_at } else { ob.created_at },
      )
      let (sev_name, sev_tone) = obstacle_severity_tag(ob.severity, is_en)
      let (st_name, st_tone) = obstacle_status_tag(ob.status, is_en)
      let tags : Array[Json] = [
        make_search_tag(if is_en { "Obstacle" } else { "现场阻碍" }, "warning"),
        make_search_tag(sev_name, sev_tone),
        make_search_tag(st_name, st_tone),
      ]
      let open_query : Map[String, Json] = Map([])
      open_query["tab"] = Json::string("obstacles")
      open_query["obstacle_id"] = Json::string(ob.id)
      open_query["log_id"] = Json::string(ob.log_id)
      open_query["project_id"] = Json::string(ob.project_id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_query)

      let entry_id = "obstacle:\{ob.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(activity)
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)
      hits.push({ score, activity, id: entry_id, entry: Json::object(entry) })
    }
  }

  // 4. Search Supervision Observations
  let obs_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT o.id, o.log_id, l.project_id, p.name, l.log_date, o.area_name,
      #|       o.obs_type, o.title, o.content, o.inspector_name, o.conclusion,
      #|       o.directive_ref, o.created_at
      #|FROM observations o
      #|JOIN daily_logs l ON l.id = o.log_id
      #|JOIN projects p ON p.id = l.project_id
      #|ORDER BY o.created_at DESC
    ),
  )
  try {
    while obs_stmt.step() {
      let obs_id = col_str(obs_stmt, 0)
      let log_id = col_str(obs_stmt, 1)
      let project_id = col_str(obs_stmt, 2)
      if !allowed_ids.contains(project_id) {
        continue
      }
      let project_name = col_str(obs_stmt, 3)
      let log_date = col_str(obs_stmt, 4)
      let area_name = col_str(obs_stmt, 5)
      let obs_type = col_str(obs_stmt, 6)
      let obs_title = col_str(obs_stmt, 7)
      let obs_content = col_str(obs_stmt, 8)
      let inspector_name = col_str(obs_stmt, 9)
      let conclusion = col_str(obs_stmt, 10)
      let directive_ref = col_str(obs_stmt, 11)
      let created_at = col_str(obs_stmt, 12)

      let code_text = directive_ref.to_lower()
      let title_text = "\{obs_title} \{directive_ref} \{project_name} \{area_name}".to_lower()
      let body_text = "\{obs_content} \{inspector_name} \{obs_type} \{log_date}".to_lower()
      let all_text = "\{title_text} \{body_text}"
      if matches_all_tokens(all_text, tokens) {
        let score = if code_text != "" && matches_all_tokens(code_text, tokens) {
          100
        } else if matches_all_tokens(title_text, tokens) {
          68
        } else {
          38
        }
        let title = if directive_ref != "" {
          "[\{directive_ref}] \{obs_title}"
        } else {
          obs_title
        }
        let meta_parts : Array[String] = []
        if project_name != "" {
          meta_parts.push(project_name)
        }
        if area_name != "" {
          meta_parts.push(area_name)
        }
        if inspector_name != "" {
          meta_parts.push(inspector_name)
        }
        let combined = if meta_parts.is_empty() {
          obs_content
        } else if obs_content != "" {
          "\{meta_parts.join(" · ")}：\{obs_content}"
        } else {
          meta_parts.join(" · ")
        }
        let desc = clean_search_desc(combined, 160)
        let activity = format_search_activity(
          if created_at != "" { created_at } else { log_date },
        )
        let (type_name, type_tone) = observation_type_tag(obs_type, is_en)
        let (conc_name, conc_tone) = observation_conclusion_tag(
          conclusion, is_en,
        )
        let tags : Array[Json] = [
          make_search_tag(type_name, type_tone),
          make_search_tag(conc_name, conc_tone),
        ]
        if area_name != "" {
          tags.push(make_search_tag(area_name, "muted"))
        }
        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("logs")
        open_query["log_id"] = Json::string(log_id)
        open_query["detail_tab"] = Json::string("supervision")
        open_query["project_id"] = Json::string(project_id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry_id = "observation:\{obs_id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(activity)
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        hits.push({ score, activity, id: entry_id, entry: Json::object(entry) })
      }
    }
  } catch {
    e => {
      obs_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  obs_stmt.finalize() catch { _ => () }

  // Sort by score DESC, activity DESC, id ASC for deterministic cursor pagination
  hits.sort_by(fn(a, b) {
    if a.score != b.score {
      b.score.compare(a.score)
    } else if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = hits.length()
  let entries : Array[Json] = []
  let mut idx = offset
  while idx < total && entries.length() < limit {
    entries.push(hits[idx].entry)
    idx = idx + 1
  }
  let has_more = total > offset + limit
  let next_cursor : String? = if has_more {
    Some((offset + limit).to_string())
  } else {
    None
  }
  (entries, has_more, next_cursor)
}
