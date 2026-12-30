///|
/// Cross-app federated search (`/api/unified-search`) for Test Hub.

///|
fn parse_non_neg_int(raw : String, fallback : Int32) -> Int32 {
  let t = raw.trim().to_owned()
  if t == "" {
    return fallback
  }
  let v = @string.parse_int(t) catch { _ => return fallback }
  if v < 0 { 0 } else { v }
}

///|
fn truncate_snippet(raw : String, max_chars : Int32) -> String {
  let clean = raw.trim().to_owned()
  if clean == "" || max_chars <= 0 {
    return ""
  }
  let buf = StringBuilder()
  let mut count : Int32 = 0
  let mut truncated = false
  let mut prev_space = false
  for ch in clean {
    let norm = if ch == '\n' || ch == '\r' || ch == '\t' { ' ' } else { ch }
    if norm == ' ' {
      if prev_space {
        continue
      }
      prev_space = true
    } else {
      prev_space = false
    }
    if count >= max_chars {
      truncated = true
      break
    }
    buf.write_char(norm)
    count += 1
  }
  if truncated {
    buf.write_string("…")
  }
  buf.to_string().trim().to_owned()
}

///|
fn case_type_label(case_type : String, is_en : Bool) -> String {
  if is_en {
    match case_type {
      "api" => "API"
      "performance" => "Performance"
      "security" => "Security"
      "compatibility" => "Compatibility"
      _ => "Functional"
    }
  } else {
    case_type_label_zh(case_type)
  }
}

///|
fn priority_tone(priority : String) -> String {
  match priority {
    "P0" => "danger"
    "P1" => "warning"
    "P2" => "info"
    _ => "muted"
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(tone)
  Json::object(obj)
}

///|
fn max_score(a : Int32, b : Int32) -> Int32 {
  if a >= b { a } else { b }
}

///|
fn compare_desc_str(a : String, b : String) -> Int32 {
  if a > b {
    -1
  } else if a < b {
    1
  } else {
    0
  }
}

///|
fn compare_asc_str(a : String, b : String) -> Int32 {
  if a < b {
    -1
  } else if a > b {
    1
  } else {
    0
  }
}

///|
priv struct SearchCandidate {
  id : String
  score : Int32
  activity : String
  entry : Json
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
  let capped_tags : Array[Json] = []
  let max_tags = if tags.length() > 3 { 3 } else { tags.length() }
  for i in 0..<max_tags {
    capped_tags.push(tags[i])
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
  entry["tags"] = Json::array(capped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Execute federated search across visible test cases, test plans, and execution check items / defects.
pub async fn AppState::unified_search(
  self : AppState,
  user : AuthUser,
  raw_term : String,
  limit : Int32,
  offset : Int32,
  is_en : Bool,
) -> Json raise @plugin_kit.ApiFail {
  let trimmed = raw_term.trim().to_owned()
  if trimmed == "" {
    let res : Map[String, Json] = Map([])
    res["entries"] = Json::array([])
    res["isPaginated"] = Json::boolean(false)
    res["cursor"] = Json::null()
    return Json::object(res)
  }

  let kw = trimmed.to_lower()

  // Resolve project visibility scope & project names for current authenticated user.
  let allowed_projects : Map[Int32, Bool] = Map([])
  allowed_projects[DEMO_PROJECT_ID] = true

  let project_names : Map[Int32, String] = Map([])
  project_names[DEMO_PROJECT_ID] = DEMO_PROJECT_NAME

  for lp in self.store.list_local_projects_with_data() {
    if !project_names.contains(lp.0) {
      project_names[lp.0] = lp.1
    }
  }

  let remote_projects = self.fetch_remote_projects(user.token)
  for rp in remote_projects {
    allowed_projects[rp.id] = true
    if rp.name != "" {
      project_names[rp.id] = rp.name
    }
  }

  let is_visible = fn(
    project_id : Int32,
    owner_id : Int32,
    created_by : Int32,
  ) -> Bool {
    user.is_admin ||
    allowed_projects.contains(project_id) ||
    owner_id == user.userid ||
    created_by == user.userid
  }

  let resolve_project_name = fn(project_id : Int32, fallback : String) -> String {
    if fallback != "" && !fallback.has_prefix("项目 #") {
      return fallback
    }
    match project_names.get(project_id) {
      Some(name) if name != "" => name
      _ =>
        if fallback != "" {
          fallback
        } else if project_id == DEMO_PROJECT_ID {
          DEMO_PROJECT_NAME
        } else if is_en {
          "Project #\{project_id}"
        } else {
          "项目 #\{project_id}"
        }
    }
  }

  let candidates : Array[SearchCandidate] = []
  let existing_case_ids : Map[String, Bool] = Map([])

  // 1. Test Cases
  let all_cases = self.store.list_all_cases()
  for tc in all_cases {
    existing_case_ids[tc.id] = true
    if !is_visible(tc.project_id, tc.owner_id, tc.created_by) {
      continue
    }
    let proj_name = resolve_project_name(tc.project_id, "")
    let mut score : Int32 = 0
    let mut matched_snippet = ""

    let code_l = tc.case_code.to_lower()
    let title_l = tc.title.to_lower()
    if code_l == kw {
      score = max_score(score, 100)
    } else if code_l.contains(kw) {
      score = max_score(score, 86)
    }
    if title_l.has_prefix(kw) {
      score = max_score(score, 92)
    } else if title_l.contains(kw) {
      score = max_score(score, 82)
    }
    if tc.module_path.to_lower().contains(kw) ||
      tc.module_name.to_lower().contains(kw) {
      score = max_score(score, 72)
    }
    for tag in tc.tags {
      if tag.to_lower().contains(kw) {
        score = max_score(score, 70)
        break
      }
    }
    if tc.priority.to_lower().contains(kw) ||
      tc.case_type.to_lower().contains(kw) ||
      case_type_label_zh(tc.case_type).to_lower().contains(kw) ||
      case_type_label(tc.case_type, true).to_lower().contains(kw) {
      score = max_score(score, 60)
    }
    if tc.preconditions != "" && tc.preconditions.to_lower().contains(kw) {
      score = max_score(score, 58)
      matched_snippet = tc.preconditions
    }
    for step in tc.steps {
      if step.action.to_lower().contains(kw) {
        score = max_score(score, 56)
        if matched_snippet == "" {
          matched_snippet = step.action
        }
        break
      }
      if step.expected.to_lower().contains(kw) {
        score = max_score(score, 55)
        if matched_snippet == "" {
          matched_snippet = step.expected
        }
        break
      }
    }
    if proj_name.to_lower().contains(kw) ||
      tc.owner_name.to_lower().contains(kw) {
      score = max_score(score, 50)
    }

    if score > 0 {
      let extra_text = if matched_snippet != "" {
        matched_snippet
      } else if tc.preconditions != "" {
        tc.preconditions
      } else if !tc.steps.is_empty() {
        tc.steps[0].action
      } else {
        ""
      }
      let desc_parts : Array[String] = [proj_name]
      if tc.module_path != "" && tc.module_path != "未分组" {
        desc_parts.push(tc.module_path)
      }
      if extra_text != "" {
        desc_parts.push(extra_text)
      }
      let desc = truncate_snippet(desc_parts.join(" · "), 160)
      let activity = if tc.updated_at != "" {
        tc.updated_at
      } else {
        tc.created_at
      }
      let tags : Array[Json] = [
        make_search_tag(if is_en { "Test Case" } else { "测试用例" }, "info"),
        make_search_tag(tc.priority, priority_tone(tc.priority)),
        make_search_tag(case_type_label(tc.case_type, is_en), "muted"),
      ]
      let open_query : Map[String, Json] = Map([])
      open_query["tab"] = Json::string("cases")
      open_query["caseId"] = Json::string(tc.id)
      open_query["projectId"] = Json::string(tc.project_id.to_string())

      let eid = "case:\{tc.id}"
      candidates.push({
        id: eid,
        score,
        activity,
        entry: build_entry_json(
          eid,
          "[\{tc.case_code}] \{tc.title}",
          desc,
          activity,
          tags,
          open_query,
        ),
      })
    }
  }

  // 2. Test Plans & Execution Check Items / Linked Defects
  let plans_with_items = self.store.list_all_plans_with_items()
  for pair in plans_with_items {
    let plan = pair.0
    let items = pair.1
    let plan_visible = is_visible(
      plan.project_id,
      plan.owner_id,
      plan.created_by,
    )
    let proj_name = resolve_project_name(plan.project_id, plan.project_name)

    if plan_visible {
      let mut pscore : Int32 = 0
      let ver_l = plan.version.to_lower()
      let title_l = plan.title.to_lower()
      if ver_l == kw {
        pscore = max_score(pscore, 98)
      } else if ver_l.contains(kw) {
        pscore = max_score(pscore, 85)
      }
      if title_l.has_prefix(kw) {
        pscore = max_score(pscore, 94)
      } else if title_l.contains(kw) {
        pscore = max_score(pscore, 84)
      }
      if plan.description.to_lower().contains(kw) {
        pscore = max_score(pscore, 64)
      }
      if proj_name.to_lower().contains(kw) {
        pscore = max_score(pscore, 60)
      }
      if plan.owner_name.to_lower().contains(kw) ||
        plan.status.to_lower().contains(kw) ||
        plan.stats.verdict_reason.to_lower().contains(kw) ||
        verdict_label_zh(plan.stats.verdict).to_lower().contains(kw) {
        pscore = max_score(pscore, 54)
      }

      if pscore > 0 {
        let display_title = if plan.version != "" &&
          !plan.title.to_lower().contains(plan.version.to_lower()) {
          "\{plan.title} (\{plan.version})"
        } else {
          plan.title
        }
        let s = plan.stats
        let summary_text = if is_en {
          "\{proj_name} · Pass \{s.pass_rate}% (\{s.passed}/\{s.total}) · Executed \{s.executed}/\{s.total}"
        } else {
          "\{proj_name} · 通过率 \{s.pass_rate}% (\{s.passed}/\{s.total}) · \{s.verdict_reason}"
        }
        let desc = truncate_snippet(summary_text, 160)
        let activity = if plan.updated_at != "" {
          plan.updated_at
        } else {
          plan.created_at
        }
        let (verdict_name, verdict_tone) = match s.verdict {
          "pass" => (if is_en { "Ready" } else { "建议通过" }, "success")
          "block" => (if is_en { "Blocked" } else { "禁止发版" }, "danger")
          _ => (if is_en { "At Risk" } else { "有风险" }, "warning")
        }
        let tags : Array[Json] = [
          make_search_tag(if is_en { "Test Plan" } else { "测试计划" }, "info"),
          make_search_tag(verdict_name, verdict_tone),
        ]
        if plan.version != "" {
          tags.push(make_search_tag(plan.version, "muted"))
        } else {
          let (st_name, st_tone) = match plan.status {
            "completed" =>
              (if is_en { "Completed" } else { "已完成" }, "success")
            "archived" => (if is_en { "Archived" } else { "已归档" }, "muted")
            _ => (if is_en { "Active" } else { "进行中" }, "info")
          }
          tags.push(make_search_tag(st_name, st_tone))
        }
        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("plans")
        open_query["planId"] = Json::string(plan.id)
        open_query["projectId"] = Json::string(plan.project_id.to_string())

        let eid = "plan:\{plan.id}"
        candidates.push({
          id: eid,
          score: pscore,
          activity,
          entry: build_entry_json(
            eid,
            display_title,
            desc,
            activity,
            tags,
            open_query,
          ),
        })
      }
    }

    // 3. Plan Execution Check Items / Linked Defects
    for item in items {
      let item_visible = plan_visible || item.executed_by == Some(user.userid)
      if !item_visible {
        continue
      }
      let is_issue = item.status == "failed" ||
        item.status == "blocked" ||
        !item.linked_bugs.is_empty()
      let is_orphan = match item.source_case_id {
        Some(scid) if scid != "" => !existing_case_ids.contains(scid)
        _ => true
      }

      let mut exec_score : Int32 = 0
      let mut matched_bug_text = ""
      for b in item.linked_bugs {
        let tid_str = b.task_id.to_string()
        if tid_str == kw || "#\{tid_str}" == kw {
          exec_score = max_score(exec_score, 100)
          matched_bug_text = "#\{b.task_id} \{b.title}"
        } else if b.title.to_lower().contains(kw) || tid_str.contains(kw) {
          exec_score = max_score(exec_score, 88)
          if matched_bug_text == "" {
            matched_bug_text = "#\{b.task_id} \{b.title}"
          }
        }
      }
      if item.actual_result != "" && item.actual_result.to_lower().contains(kw) {
        exec_score = max_score(exec_score, 74)
      }
      if item.executed_by_name != "" &&
        item.executed_by_name.to_lower().contains(kw) {
        exec_score = max_score(exec_score, 52)
      }
      if is_issue &&
        (
          item.status.to_lower().contains(kw) ||
          exec_status_label_zh(item.status).to_lower().contains(kw)
        ) {
        exec_score = max_score(exec_score, 58)
      }

      let mut general_score : Int32 = 0
      if is_issue || is_orphan {
        let code_l = item.case_code.to_lower()
        let title_l = item.title.to_lower()
        if code_l == kw {
          general_score = max_score(general_score, 90)
        } else if code_l.contains(kw) {
          general_score = max_score(general_score, 76)
        }
        if title_l.contains(kw) {
          general_score = max_score(general_score, 75)
        }
        if item.module_path.to_lower().contains(kw) ||
          item.preconditions.to_lower().contains(kw) {
          general_score = max_score(general_score, 60)
        }
        for tag in item.tags {
          if tag.to_lower().contains(kw) {
            general_score = max_score(general_score, 62)
            break
          }
        }
        if plan.title.to_lower().contains(kw) ||
          plan.version.to_lower().contains(kw) ||
          proj_name.to_lower().contains(kw) {
          general_score = max_score(general_score, 50)
        }
      }

      let final_score = max_score(exec_score, general_score)
      if final_score > 0 {
        let detail_part = if matched_bug_text != "" {
          matched_bug_text
        } else if !item.linked_bugs.is_empty() {
          let b0 = item.linked_bugs[0]
          "#\{b0.task_id} \{b0.title}"
        } else if item.actual_result != "" {
          item.actual_result
        } else {
          item.module_path
        }
        let desc = truncate_snippet("\{plan.title} · \{detail_part}", 160)
        let activity = match item.executed_at {
          Some(t) if t != "" => t
          _ =>
            if item.updated_at != "" {
              item.updated_at
            } else {
              plan.updated_at
            }
        }
        let (st_name, st_tone) = match item.status {
          "failed" =>
            (if is_en { "Failed Check" } else { "失败检查项" }, "danger")
          "blocked" =>
            (if is_en { "Blocked Check" } else { "阻塞检查项" }, "warning")
          "passed" =>
            (if is_en { "Passed Check" } else { "通过检查项" }, "success")
          "skipped" =>
            (if is_en { "Skipped Check" } else { "跳过检查项" }, "muted")
          _ => (if is_en { "Check Item" } else { "发版检查项" }, "info")
        }
        let tags : Array[Json] = [
          make_search_tag(st_name, st_tone),
          make_search_tag(item.priority, priority_tone(item.priority)),
        ]
        if !item.linked_bugs.is_empty() {
          let bc = item.linked_bugs.length()
          let bname = if is_en {
            if bc == 1 { "1 Bug" } else { "\{bc} Bugs" }
          } else {
            "\{bc} 个缺陷"
          }
          tags.push(make_search_tag(bname, "danger"))
        } else if plan.version != "" {
          tags.push(make_search_tag(plan.version, "muted"))
        }
        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("plans")
        open_query["planId"] = Json::string(plan.id)
        open_query["itemId"] = Json::string(item.id)
        open_query["projectId"] = Json::string(plan.project_id.to_string())

        let eid = "item:\{item.id}"
        candidates.push({
          id: eid,
          score: final_score,
          activity,
          entry: build_entry_json(
            eid,
            "[\{item.case_code}] \{item.title}",
            desc,
            activity,
            tags,
            open_query,
          ),
        })
      }
    }
  }

  candidates.sort_by((a, b) => {
    let sd = b.score - a.score
    if sd != 0 {
      return sd
    }
    let ad = compare_desc_str(a.activity, b.activity)
    if ad != 0 {
      return ad
    }
    compare_asc_str(a.id, b.id)
  })

  let total = candidates.length()
  let entries : Array[Json] = []
  let start = if offset < 0 { 0 } else { offset }
  let end_idx = if start + limit < total { start + limit } else { total }
  if start < end_idx {
    for i = start; i < end_idx; i = i + 1 {
      entries.push(candidates[i].entry)
    }
  }
  let has_more = total > start + limit

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((start + limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
