///|
/// C5 common endpoints & teaching reports:
/// - get_teaching_metrics / get_dashboard (separated attendance & consumption denominators)
/// - settings, templates, CSV imports (preview/commit/get), formula-safe CSV exports
/// - persistent jobs, private file uploads/downloads, audit events, whitelisted delete_draft

///|
pub fn Store::get_teaching_metrics(
  self : Store,
  user : AuthUser,
  campus_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let _ = user
  let cmp_filter = campus_id.trim().to_owned()

  let total_classes = if cmp_filter == "" {
    query_single_int(
      self.conn,
      "SELECT COUNT(1) FROM classes WHERE status IN ('enrolling','active')",
    )
  } else {
    let s = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM classes WHERE status IN ('enrolling','active') AND campus_id = ?",
    )
    bind_str(s, 1, cmp_filter)
    let mut c = 0
    if step_row(s) {
      c = col_int(s, 0)
    }
    s.finalize() catch { _ => () }
    c
  }

  let total_students = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM students WHERE status = 'active'",
  )
  let total_sessions = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sessions WHERE status NOT IN ('cancelled','rescheduled')",
  )
  let pending_leaves = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM leave_requests WHERE status = 'pending'",
  )
  let pending_adjustments = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM hour_adjustment_requests WHERE status = 'pending'",
  )
  let pending_settlements = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM attendance WHERE status = 'settlement_pending'",
  )

  // Separated attendance metrics
  let att_total = query_single_int(self.conn, "SELECT COUNT(1) FROM attendance")
  let att_present = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM attendance WHERE result IN ('present','late','early_leave','makeup_present')",
  )
  let att_excused = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM attendance WHERE result = 'excused_leave'",
  )
  let att_unexcused = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM attendance WHERE result = 'unexcused_absent'",
  )

  // Separated minute consumption & sub-account totals
  let total_consumed_minutes = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(charged_minutes), 0) FROM attendance WHERE status = 'settled'",
  )
  let total_available_minutes = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(available_minutes), 0) FROM hour_packages",
  )
  let total_frozen_minutes = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(frozen_minutes), 0) FROM hour_packages",
  )
  let total_expired_minutes = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(expired_minutes), 0) FROM hour_packages",
  )
  let total_restricted_minutes = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(restricted_minutes), 0) FROM hour_packages",
  )

  // Ledger conservation check across entire workspace
  let ldg_avail = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(delta_minutes), 0) FROM hour_ledger WHERE sub_account = 'available'",
  )
  let ldg_frozen = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(delta_minutes), 0) FROM hour_ledger WHERE sub_account = 'frozen'",
  )
  let ldg_expired = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(delta_minutes), 0) FROM hour_ledger WHERE sub_account = 'expired'",
  )
  let ldg_restricted = query_single_int(
    self.conn,
    "SELECT COALESCE(SUM(delta_minutes), 0) FROM hour_ledger WHERE sub_account = 'restricted'",
  )
  let ledger_balanced = ldg_avail == total_available_minutes &&
    ldg_frozen == total_frozen_minutes &&
    ldg_expired == total_expired_minutes &&
    ldg_restricted == total_restricted_minutes

  // Low balance & settlement exception list
  let low_list : Array[Json] = []
  let lstmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.code, s.name, COALESCE(SUM(hp.available_minutes), 0), MIN(hp.expires_on) FROM students s LEFT JOIN hour_packages hp ON hp.student_id = s.id AND hp.status IN ('active','frozen') WHERE s.status = 'active' GROUP BY s.id HAVING COALESCE(SUM(hp.available_minutes), 0) <= 90 ORDER BY COALESCE(SUM(hp.available_minutes), 0) ASC",
  )
  while step_row(lstmt) {
    low_list.push(
      json_obj_of([
        ("student_id", Json::string(col_str(lstmt, 0))),
        ("student_code", Json::string(col_str(lstmt, 1))),
        ("student_name", Json::string(col_str(lstmt, 2))),
        ("available_minutes", json_int_num(col_int(lstmt, 3))),
        ("earliest_expires_on", Json::string(col_str(lstmt, 4))),
      ]),
    )
  }
  lstmt.finalize() catch { _ => () }

  let pending_list : Array[Json] = []
  let pstmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.session_id, a.student_id, st.name, cl.code, cl.name, s.start_at, a.result, a.actual_minutes, COALESCE(se.required_minutes, 45), COALESCE(se.reason, '余额不足待结算') FROM attendance a JOIN students st ON st.id = a.student_id JOIN sessions s ON s.id = a.session_id JOIN classes cl ON cl.id = s.class_id LEFT JOIN settlement_exceptions se ON se.attendance_id = a.id AND se.status = 'open' WHERE a.status = 'settlement_pending' ORDER BY a.created_at DESC",
  )
  while step_row(pstmt) {
    pending_list.push(
      json_obj_of([
        ("attendance_id", Json::string(col_str(pstmt, 0))),
        ("session_id", Json::string(col_str(pstmt, 1))),
        ("student_id", Json::string(col_str(pstmt, 2))),
        ("student_name", Json::string(col_str(pstmt, 3))),
        ("class_code", Json::string(col_str(pstmt, 4))),
        ("class_name", Json::string(col_str(pstmt, 5))),
        ("session_start_at", Json::string(col_str(pstmt, 6))),
        ("result", Json::string(col_str(pstmt, 7))),
        ("actual_minutes", json_int_num(col_int(pstmt, 8))),
        ("required_minutes", json_int_num(col_int(pstmt, 9))),
        ("reason", Json::string(col_str(pstmt, 10))),
      ]),
    )
  }
  pstmt.finalize() catch { _ => () }

  json_obj_of([
    ("active_classes", json_int_num(total_classes)),
    ("active_students", json_int_num(total_students)),
    ("active_sessions", json_int_num(total_sessions)),
    ("pending_leaves", json_int_num(pending_leaves)),
    ("pending_adjustments", json_int_num(pending_adjustments)),
    ("pending_settlements", json_int_num(pending_settlements)),
    (
      "attendance_summary",
      json_obj_of([
        ("total_records", json_int_num(att_total)),
        ("present_count", json_int_num(att_present)),
        ("excused_leave_count", json_int_num(att_excused)),
        ("unexcused_absent_count", json_int_num(att_unexcused)),
      ]),
    ),
    (
      "consumption_summary",
      json_obj_of([
        ("consumed_minutes", json_int_num(total_consumed_minutes)),
        ("available_minutes", json_int_num(total_available_minutes)),
        ("frozen_minutes", json_int_num(total_frozen_minutes)),
        ("expired_minutes", json_int_num(total_expired_minutes)),
        ("restricted_minutes", json_int_num(total_restricted_minutes)),
        ("ledger_balanced", Json::boolean(ledger_balanced)),
      ]),
    ),
    ("low_balance_students", Json::array(low_list)),
    ("settlement_pending_items", Json::array(pending_list)),
    ("as_of", Json::string(@plugin_kit.now_iso())),
  ])
}

///|
pub fn Store::get_settings(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT institution_name, default_timezone, travel_buffer_minutes, leave_cutoff_hours, low_balance_minutes, require_guardian_ack, retention_days, row_version FROM app_settings WHERE id = 'default' LIMIT 1",
  )
  let mut out = json_obj_of([
    ("institution_name", Json::string("星桥艺术中心")),
    ("default_timezone", Json::string("Asia/Shanghai")),
    ("travel_buffer_minutes", json_int_num(90)),
    ("leave_cutoff_hours", json_int_num(2)),
    ("low_balance_minutes", json_int_num(90)),
    ("require_guardian_ack", Json::boolean(false)),
    ("retention_days", json_int_num(0)),
    ("version", json_int_num(1)),
  ])
  if step_row(stmt) {
    out = json_obj_of([
      ("institution_name", Json::string(col_str(stmt, 0))),
      ("default_timezone", Json::string(col_str(stmt, 1))),
      ("travel_buffer_minutes", json_int_num(col_int(stmt, 2))),
      ("leave_cutoff_hours", json_int_num(col_int(stmt, 3))),
      ("low_balance_minutes", json_int_num(col_int(stmt, 4))),
      ("require_guardian_ack", Json::boolean(col_bool(stmt, 5))),
      ("retention_days", json_int_num(col_int(stmt, 6))),
      ("version", json_int_num(col_int(stmt, 7))),
    ])
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_settings(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user)
  let inst = json_str(body, "institution_name", default_val="星桥艺术中心")
  let tz = json_str(body, "default_timezone", default_val="Asia/Shanghai")
  let buf = json_int(body, "travel_buffer_minutes", default_val=90)
  let cutoff = json_int(body, "leave_cutoff_hours", default_val=2)
  let low_m = json_int(body, "low_balance_minutes", default_val=90)
  let req_ack = json_bool(body, "require_guardian_ack", default_val=false)
  let ret_days = json_int(body, "retention_days", default_val=0)
  let now = @plugin_kit.now_iso()

  self.begin_tx()
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE app_settings SET institution_name = ?, default_timezone = ?, travel_buffer_minutes = ?, leave_cutoff_hours = ?, low_balance_minutes = ?, require_guardian_ack = ?, retention_days = ?, updated_at = ?, row_version = row_version + 1 WHERE id = 'default'",
    )
    bind_str(upd, 1, inst)
    bind_str(upd, 2, tz)
    bind_int(upd, 3, buf)
    bind_int(upd, 4, cutoff)
    bind_int(upd, 5, low_m)
    bind_bool(upd, 6, req_ack)
    bind_int(upd, 7, ret_days)
    bind_str(upd, 8, now)
    step_and_finalize(upd)

    let resp = json_obj_of([
      ("institution_name", Json::string(inst)),
      ("default_timezone", Json::string(tz)),
      ("travel_buffer_minutes", json_int_num(buf)),
      ("leave_cutoff_hours", json_int_num(cutoff)),
      ("low_balance_minutes", json_int_num(low_m)),
      ("require_guardian_ack", Json::boolean(req_ack)),
      ("retention_days", json_int_num(ret_days)),
    ])
    self.append_audit(
      user,
      "update_settings",
      "settings",
      "default",
      request_id~,
      detail=resp,
    )
    self.commit_tx()
    resp
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
}

///|
pub fn Store::list_templates(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT t.id, t.kind, t.name, t.description, COALESCE(tv.version_no, 1), COALESCE(tv.sample_csv, '') FROM templates t LEFT JOIN template_versions tv ON tv.template_id = t.id WHERE t.workspace_id = ? AND t.domain_id = ? ORDER BY t.id, tv.version_no DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("kind", Json::string(col_str(stmt, 1))),
        ("name", Json::string(col_str(stmt, 2))),
        ("description", Json::string(col_str(stmt, 3))),
        ("version_no", json_int_num(col_int(stmt, 4))),
        ("sample_csv", Json::string(col_str(stmt, 5))),
      ]),
    )
  }
  stmt.finalize() catch { _ => () }
  json_obj_of([("items", Json::array(items))])
}

///|
pub fn Store::create_template(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user)
  let kind = json_str(body, "kind", default_val="students")
  let name = json_str(body, "name")
  let desc = json_str(body, "description")
  if name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "模板名称必填")
  }
  let tid = next_id("tpl")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO templates (id, workspace_id, domain_id, kind, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, tid)
  bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
  bind_str(ins, 3, DEFAULT_DOMAIN_ID)
  bind_str(ins, 4, kind)
  bind_str(ins, 5, name)
  bind_str(ins, 6, desc)
  bind_str(ins, 7, now)
  bind_str(ins, 8, now)
  step_and_finalize(ins)
  json_obj_of([
    ("id", Json::string(tid)),
    ("kind", Json::string(kind)),
    ("name", Json::string(name)),
    ("description", Json::string(desc)),
  ])
}

///|
pub fn Store::create_template_version(
  self : Store,
  template_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user)
  let sample_csv = json_raw_str(body, "sample_csv")
  let schema_json = json_str(body, "schema_json", default_val="{}")
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM template_versions WHERE template_id = ?",
  )
  bind_str(cstmt, 1, template_id)
  let mut next_ver = 1
  if step_row(cstmt) {
    next_ver = col_int(cstmt, 0) + 1
  }
  cstmt.finalize() catch { _ => () }
  let vid = next_id("tplv")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, schema_json, sample_csv, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, vid)
  bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
  bind_str(ins, 3, DEFAULT_DOMAIN_ID)
  bind_str(ins, 4, template_id)
  bind_int(ins, 5, next_ver)
  bind_str(ins, 6, schema_json)
  bind_str(ins, 7, sample_csv)
  bind_int(ins, 8, user.userid)
  bind_str(ins, 9, now)
  bind_str(ins, 10, now)
  step_and_finalize(ins)
  json_obj_of([
    ("id", Json::string(vid)),
    ("template_id", Json::string(template_id)),
    ("version_no", json_int_num(next_ver)),
  ])
}

///|
fn split_csv_lines(raw : String) -> Array[Array[String]] {
  let cleaned = if raw.has_prefix("\u{feff}") {
    raw[1:].to_owned()
  } else {
    raw
  }
  let lines : Array[Array[String]] = []
  for part in cleaned.split("\n") {
    let line = part.to_string().trim().to_owned()
    if line == "" {
      continue
    }
    let cols : Array[String] = []
    for c in line.split(",") {
      let cell = c.to_string().trim().to_owned()
      let unquoted = if cell.length() >= 2 && cell[0] == '"' &&
        cell[cell.length() - 1] == '"' {
        cell[1:cell.length() - 1].to_owned()
      } else {
        cell
      }
      cols.push(unquoted)
    }
    lines.push(cols)
  }
  lines
}

///|
pub fn Store::preview_import(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let kind = json_str(body, "kind", default_val="students")
  let csv_text = json_raw_str(body, "csv")
  if csv_text.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "请提供 CSV 内容")
  }
  let lines = split_csv_lines(csv_text)
  if lines.length() < 2 {
    raise @plugin_kit.BadRequest("NO_DATA_ROWS", "CSV 至少需包含表头与一行数据")
  }

  let run_id = next_id("imp")
  let now = @plugin_kit.now_iso()
  let mut valid_cnt = 0
  let mut err_cnt = 0
  let mut dup_cnt = 0
  let row_previews : Array[Json] = []

  self.begin_tx()
  try {
    let rins = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs (id, workspace_id, domain_id, kind, status, total_rows, valid_rows, error_rows, skipped_rows, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'previewed', ?, 0, 0, 0, ?, ?, ?)",
    )
    bind_str(rins, 1, run_id)
    bind_str(rins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(rins, 3, DEFAULT_DOMAIN_ID)
    bind_str(rins, 4, kind)
    bind_int(rins, 5, lines.length() - 1)
    bind_int(rins, 6, user.userid)
    bind_str(rins, 7, now)
    bind_str(rins, 8, now)
    step_and_finalize(rins)

    let mut i = 1
    while i < lines.length() {
      let cols = lines[i]
      let mut st = "valid"
      let mut err = ""
      let mut src_key = ""
      let raw_obj : Map[String, Json] = Map([])

      if kind == "students" {
        if cols.length() < 2 || cols[0] == "" || cols[1] == "" {
          st = "error"
          err = "学员编号与姓名不能为空"
        } else {
          src_key = cols[0]
          raw_obj["code"] = Json::string(cols[0])
          raw_obj["name"] = Json::string(cols[1])
          raw_obj["campus_code"] = Json::string(if cols.length() > 2 { cols[2] } else { "SH-01" })
          raw_obj["guardian_name"] = Json::string(if cols.length() > 3 { cols[3] } else { "" })
          raw_obj["relationship"] = Json::string(if cols.length() > 4 { cols[4] } else { "监护人" })
          raw_obj["contact_ref"] = Json::string(if cols.length() > 5 { cols[5] } else { "" })
          let chk = prepare_stmt(
            self.conn,
            "SELECT COUNT(1) FROM students WHERE code = ?",
          )
          bind_str(chk, 1, cols[0])
          if step_row(chk) && col_int(chk, 0) > 0 {
            st = "duplicate"
            err = "学员编号已存在"
          }
          chk.finalize() catch { _ => () }
        }
      } else {
        // hour_packages opening balance import
        if cols.length() < 5 {
          st = "error"
          err = "需要 student_code,course_code,granted_minutes,expires_on,source_ref 五列"
        } else {
          let mins = @string.parse_int(cols[2]) catch { _ => -1 }
          if mins <= 0 || cols[4] == "" {
            st = "error"
            err = "分钟数必须为正整数且 source_ref 必填"
          } else {
            src_key = cols[4]
            raw_obj["student_code"] = Json::string(cols[0])
            raw_obj["course_code"] = Json::string(cols[1])
            raw_obj["granted_minutes"] = json_int_num(mins)
            raw_obj["expires_on"] = Json::string(cols[3])
            raw_obj["source_ref"] = Json::string(cols[4])
          }
        }
      }

      if st == "valid" {
        valid_cnt = valid_cnt + 1
      } else if st == "duplicate" {
        dup_cnt = dup_cnt + 1
      } else {
        err_cnt = err_cnt + 1
      }

      let ir = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows (id, workspace_id, domain_id, import_run_id, row_no, source_key, status, raw_json, error_msg, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ir, 1, next_id("irow"))
      bind_str(ir, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ir, 3, DEFAULT_DOMAIN_ID)
      bind_str(ir, 4, run_id)
      bind_int(ir, 5, i)
      bind_str(ir, 6, src_key)
      bind_str(ir, 7, st)
      bind_str(ir, 8, Json::object(raw_obj).stringify())
      bind_str(ir, 9, err)
      bind_str(ir, 10, now)
      bind_str(ir, 11, now)
      step_and_finalize(ir)

      row_previews.push(
        json_obj_of([
          ("row_no", json_int_num(i)),
          ("source_key", Json::string(src_key)),
          ("status", Json::string(st)),
          ("error", Json::string(err)),
        ]),
      )
      i = i + 1
    }

    let ur = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET valid_rows = ?, error_rows = ?, skipped_rows = ? WHERE id = ?",
    )
    bind_int(ur, 1, valid_cnt)
    bind_int(ur, 2, err_cnt)
    bind_int(ur, 3, dup_cnt)
    bind_str(ur, 4, run_id)
    step_and_finalize(ur)

    self.commit_tx()
    json_obj_of([
      ("id", Json::string(run_id)),
      ("kind", Json::string(kind)),
      ("status", Json::string("previewed")),
      ("total_rows", json_int_num(lines.length() - 1)),
      ("valid_rows", json_int_num(valid_cnt)),
      ("error_rows", json_int_num(err_cnt)),
      ("skipped_rows", json_int_num(dup_cnt)),
      ("rows", Json::array(row_previews)),
    ])
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
}

///|
pub fn Store::commit_import(
  self : Store,
  import_id : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  self.begin_tx()
  try {
    let rstmt = prepare_stmt(
      self.conn,
      "SELECT kind, status, error_rows FROM import_runs WHERE id = ?",
    )
    bind_str(rstmt, 1, import_id)
    let mut kind = ""
    let mut st = ""
    let mut err_rows = 0
    let mut found = false
    if step_row(rstmt) {
      found = true
      kind = col_str(rstmt, 0)
      st = col_str(rstmt, 1)
      err_rows = col_int(rstmt, 2)
    }
    rstmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("导入批次不存在")
    }
    if st == "committed" {
      raise @plugin_kit.Conflict("ALREADY_COMMITTED", "该导入批次已提交")
    }
    if err_rows > 0 {
      raise @plugin_kit.Conflict(
        "IMPORT_HAS_ERRORS",
        "存在 \{err_rows} 行错误，禁止部分落库，请修正后重新预检",
      )
    }
    if kind == "hour_packages" && !user.is_reviewer && !user.is_admin {
      raise @plugin_kit.Forbidden("导入期初课时包需要独立复核人权限，不可通过通用导入绕过审批")
    }

    let rows_stmt = prepare_stmt(
      self.conn,
      "SELECT id, raw_json FROM import_rows WHERE import_run_id = ? AND status = 'valid' ORDER BY row_no",
    )
    bind_str(rows_stmt, 1, import_id)
    let rows : Array[(String, String)] = []
    while step_row(rows_stmt) {
      rows.push((col_str(rows_stmt, 0), col_str(rows_stmt, 1)))
    }
    rows_stmt.finalize() catch { _ => () }

    let now = @plugin_kit.now_iso()
    let mut committed = 0
    for r in rows {
      let parsed = @json.parse(r.1) catch { _ => Json::object(Map([])) }
      match parsed {
        Object(m) => {
          if kind == "students" {
            let sid = next_id("stu")
            let ins = prepare_stmt(
              self.conn,
              "INSERT INTO students (id, workspace_id, domain_id, code, name, status, campus_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', 'cmp_sh', ?, ?)",
            )
            bind_str(ins, 1, sid)
            bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
            bind_str(ins, 3, DEFAULT_DOMAIN_ID)
            bind_str(ins, 4, json_str(m, "code"))
            bind_str(ins, 5, json_str(m, "name"))
            bind_str(ins, 6, now)
            bind_str(ins, 7, now)
            step_and_finalize(ins)

            let gname = json_str(m, "guardian_name")
            if gname != "" {
              let gins = prepare_stmt(
                self.conn,
                "INSERT INTO guardians (id, workspace_id, domain_id, student_id, guardian_name, contact_ref, relationship, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
              )
              bind_str(gins, 1, next_id("grd"))
              bind_str(gins, 2, DEFAULT_WORKSPACE_ID)
              bind_str(gins, 3, DEFAULT_DOMAIN_ID)
              bind_str(gins, 4, sid)
              bind_str(gins, 5, gname)
              bind_str(gins, 6, json_str(m, "contact_ref"))
              bind_str(gins, 7, json_str(m, "relationship", default_val="监护人"))
              bind_str(gins, 8, now)
              bind_str(gins, 9, now)
              step_and_finalize(gins)
            }
          } else {
            // Find student & course by code
            let s_code = json_str(m, "student_code")
            let c_code = json_str(m, "course_code")
            let mins = json_int(m, "granted_minutes")
            let exp = json_str(m, "expires_on", default_val="2027-12-31")
            let sref = json_str(m, "source_ref")
            let sfind = prepare_stmt(
              self.conn,
              "SELECT id FROM students WHERE code = ?",
            )
            bind_str(sfind, 1, s_code)
            let mut sid = ""
            if step_row(sfind) {
              sid = col_str(sfind, 0)
            }
            sfind.finalize() catch { _ => () }
            if sid == "" {
              raise @plugin_kit.BadRequest("STUDENT_NOT_FOUND", "学员编号 \{s_code} 不存在")
            }
            let cfind = prepare_stmt(
              self.conn,
              "SELECT id FROM courses WHERE code = ?",
            )
            bind_str(cfind, 1, c_code)
            let mut cid = "crs_piano_45"
            if step_row(cfind) {
              cid = col_str(cfind, 0)
            }
            cfind.finalize() catch { _ => () }
            let pid = next_id("pkg")
            let pins = prepare_stmt(
              self.conn,
              "INSERT INTO hour_packages (id, workspace_id, domain_id, student_id, course_scope, granted_minutes, available_minutes, expires_on, source_ref, approved_by, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)",
            )
            bind_str(pins, 1, pid)
            bind_str(pins, 2, DEFAULT_WORKSPACE_ID)
            bind_str(pins, 3, DEFAULT_DOMAIN_ID)
            bind_str(pins, 4, sid)
            bind_str(pins, 5, cid)
            bind_int(pins, 6, mins)
            bind_int(pins, 7, mins)
            bind_str(pins, 8, exp)
            bind_str(pins, 9, sref)
            bind_int(pins, 10, user.userid)
            bind_str(pins, 11, now)
            bind_str(pins, 12, now)
            step_and_finalize(pins)

            let lins = prepare_stmt(
              self.conn,
              "INSERT INTO hour_ledger (id, workspace_id, domain_id, package_id, student_id, event_key, kind, sub_account, delta_minutes, approved_by, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'grant', 'available', ?, ?, ?, ?, ?)",
            )
            bind_str(lins, 1, next_id("ldg"))
            bind_str(lins, 2, DEFAULT_WORKSPACE_ID)
            bind_str(lins, 3, DEFAULT_DOMAIN_ID)
            bind_str(lins, 4, pid)
            bind_str(lins, 5, sid)
            bind_str(lins, 6, "import:" + import_id + ":" + pid)
            bind_int(lins, 7, mins)
            bind_int(lins, 8, user.userid)
            bind_str(lins, 9, "批量核准导入：" + sref)
            bind_str(lins, 10, now)
            bind_str(lins, 11, now)
            step_and_finalize(lins)
          }

          let uir = prepare_stmt(
            self.conn,
            "UPDATE import_rows SET status = 'committed', updated_at = ? WHERE id = ?",
          )
          bind_str(uir, 1, now)
          bind_str(uir, 2, r.0)
          step_and_finalize(uir)
          committed = committed + 1
        }
        _ => ()
      }
    }

    let ur = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET status = 'committed', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(ur, 1, now)
    bind_str(ur, 2, import_id)
    step_and_finalize(ur)

    let resp = json_obj_of([
      ("id", Json::string(import_id)),
      ("status", Json::string("committed")),
      ("committed_rows", json_int_num(committed)),
    ])
    self.append_audit(
      user,
      "commit_import",
      "import_run",
      import_id,
      request_id~,
      detail=resp,
    )
    self.commit_tx()
    resp
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
}

///|
pub fn Store::get_import(
  self : Store,
  import_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, total_rows, valid_rows, error_rows, skipped_rows, created_at FROM import_runs WHERE id = ?",
  )
  bind_str(stmt, 1, import_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("导入记录不存在")
  }
  let res = json_obj_of([
    ("id", Json::string(col_str(stmt, 0))),
    ("kind", Json::string(col_str(stmt, 1))),
    ("status", Json::string(col_str(stmt, 2))),
    ("total_rows", json_int_num(col_int(stmt, 3))),
    ("valid_rows", json_int_num(col_int(stmt, 4))),
    ("error_rows", json_int_num(col_int(stmt, 5))),
    ("skipped_rows", json_int_num(col_int(stmt, 6))),
    ("created_at", Json::string(col_str(stmt, 7))),
  ])
  stmt.finalize() catch { _ => () }
  res
}

///|
/// Generate formula-safe, privacy-redacted UTF-8 BOM CSV export.
pub fn Store::create_export(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let kind = json_str(body, "kind", default_val="roster")
  let sb = StringBuilder::new()
  sb.write_string("\u{feff}")
  let mut filename = "classes-roster.csv"

  if kind == "ledger" {
    filename = "classes-hour-ledger.csv"
    sb.write_string("student_code,student_name,package_id,kind,sub_account,delta_minutes,reason,created_at\n")
    let stmt = prepare_stmt(
      self.conn,
      "SELECT st.code, st.name, hl.package_id, hl.kind, hl.sub_account, hl.delta_minutes, hl.reason, hl.created_at FROM hour_ledger hl JOIN students st ON st.id = hl.student_id ORDER BY hl.created_at DESC",
    )
    while step_row(stmt) {
      sb.write_string(csv_safe_cell(col_str(stmt, 0)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 1)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 2)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 3)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 4)))
      sb.write_char(',')
      sb.write_string(col_int(stmt, 5).to_string())
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 6)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 7)))
      sb.write_char('\n')
    }
    stmt.finalize() catch { _ => () }
  } else {
    // Printable roll-call roster: strictly omits guardian phone/address!
    sb.write_string("class_code,class_name,student_code,student_name,enrollment_status\n")
    let stmt = prepare_stmt(
      self.conn,
      "SELECT cl.code, cl.name, st.code, st.name, e.status FROM enrollments e JOIN classes cl ON cl.id = e.class_id JOIN students st ON st.id = e.student_id WHERE e.status = 'active' ORDER BY cl.code, st.code",
    )
    while step_row(stmt) {
      sb.write_string(csv_safe_cell(col_str(stmt, 0)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 1)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 2)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 3)))
      sb.write_char(',')
      sb.write_string(csv_safe_cell(col_str(stmt, 4)))
      sb.write_char('\n')
    }
    stmt.finalize() catch { _ => () }
  }

  let csv_content = sb.to_string()
  let eid = next_id("exp")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO export_runs (id, workspace_id, domain_id, kind, filter_json, status, filename, content_text, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, eid)
  bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
  bind_str(ins, 3, DEFAULT_DOMAIN_ID)
  bind_str(ins, 4, kind)
  bind_str(ins, 5, Json::object(body).stringify())
  bind_str(ins, 6, filename)
  bind_str(ins, 7, csv_content)
  bind_int(ins, 8, user.userid)
  bind_str(ins, 9, now)
  bind_str(ins, 10, now)
  step_and_finalize(ins)

  self.append_audit(
    user,
    "create_export",
    "export_run",
    eid,
    request_id~,
    detail=json_obj_of([
      ("kind", Json::string(kind)),
      ("filename", Json::string(filename)),
    ]),
  )

  json_obj_of([
    ("id", Json::string(eid)),
    ("kind", Json::string(kind)),
    ("filename", Json::string(filename)),
    ("status", Json::string("ready")),
    ("csv", Json::string(csv_content)),
  ])
}

///|
pub fn Store::get_job(
  self : Store,
  job_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, job_type, status, progress, result_json, error_message, created_at, updated_at FROM jobs WHERE id = ?",
  )
  bind_str(stmt, 1, job_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("任务不存在")
  }
  let res_json = @json.parse(col_str(stmt, 4)) catch { _ => Json::object(Map([])) }
  let out = json_obj_of([
    ("id", Json::string(col_str(stmt, 0))),
    ("job_type", Json::string(col_str(stmt, 1))),
    ("status", Json::string(col_str(stmt, 2))),
    ("progress", json_int_num(col_int(stmt, 3))),
    ("result", res_json),
    ("error_message", Json::string(col_str(stmt, 5))),
    ("created_at", Json::string(col_str(stmt, 6))),
    ("updated_at", Json::string(col_str(stmt, 7))),
  ])
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_audit_events(
  self : Store,
  user : AuthUser,
  limit~ : Int32 = 50,
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_academic && !user.is_admin && !user.is_reviewer {
    raise @plugin_kit.Forbidden("无权查看审计日志")
  }
  let lim = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at FROM audit_events WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, lim)
  let items : Array[Json] = []
  while step_row(stmt) {
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("actor_id", json_int_num(col_int(stmt, 1))),
        ("actor_name", Json::string(col_str(stmt, 2))),
        ("action", Json::string(col_str(stmt, 3))),
        ("entity_type", Json::string(col_str(stmt, 4))),
        ("entity_id", Json::string(col_str(stmt, 5))),
        ("before_version", json_int_num(col_int(stmt, 6))),
        ("after_version", json_int_num(col_int(stmt, 7))),
        ("reason", Json::string(col_str(stmt, 8))),
        ("source", Json::string(col_str(stmt, 9))),
        ("request_id", Json::string(col_str(stmt, 10))),
        ("created_at", Json::string(col_str(stmt, 11))),
      ]),
    )
  }
  stmt.finalize() catch { _ => () }
  json_obj_of([
    ("items", Json::array(items)),
    ("as_of", Json::string(@plugin_kit.now_iso())),
  ])
}

///|
/// Delete whitelisted unreferenced drafts (`class` in draft status, `session` in planned status).
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  if kind != "class" && kind != "session" {
    raise @plugin_kit.BadRequest("INVALID_DRAFT_KIND", "仅允许删除未引用的 class 或 session 草稿")
  }
  self.begin_tx()
  try {
    if kind == "class" {
      let chk = prepare_stmt(
        self.conn,
        "SELECT status, (SELECT COUNT(1) FROM enrollments WHERE class_id = ?), (SELECT COUNT(1) FROM sessions WHERE class_id = ?) FROM classes WHERE id = ?",
      )
      bind_str(chk, 1, id)
      bind_str(chk, 2, id)
      bind_str(chk, 3, id)
      let mut st = ""
      let mut refs = 0
      let mut found = false
      if step_row(chk) {
        found = true
        st = col_str(chk, 0)
        refs = col_int(chk, 1) + col_int(chk, 2)
      }
      chk.finalize() catch { _ => () }
      if !found {
        raise @plugin_kit.NotFound("班级草稿不存在")
      }
      if st != "draft" || refs > 0 {
        raise @plugin_kit.Conflict("DRAFT_REFERENCED", "仅未引用且处于 draft 状态的班级可删除")
      }
      let del = prepare_stmt(self.conn, "DELETE FROM classes WHERE id = ?")
      bind_str(del, 1, id)
      step_and_finalize(del)
    } else {
      let chk = prepare_stmt(
        self.conn,
        "SELECT status, (SELECT COUNT(1) FROM attendance WHERE session_id = ?), (SELECT COUNT(1) FROM leave_requests WHERE session_id = ?) FROM sessions WHERE id = ?",
      )
      bind_str(chk, 1, id)
      bind_str(chk, 2, id)
      bind_str(chk, 3, id)
      let mut st = ""
      let mut refs = 0
      let mut found = false
      if step_row(chk) {
        found = true
        st = col_str(chk, 0)
        refs = col_int(chk, 1) + col_int(chk, 2)
      }
      chk.finalize() catch { _ => () }
      if !found {
        raise @plugin_kit.NotFound("课次草稿不存在")
      }
      if st != "planned" || refs > 0 {
        raise @plugin_kit.Conflict("DRAFT_REFERENCED", "仅未引用且处于 planned 状态的课次可删除")
      }
      let del = prepare_stmt(self.conn, "DELETE FROM sessions WHERE id = ?")
      bind_str(del, 1, id)
      step_and_finalize(del)
    }

    let resp = json_obj_of([
      ("deleted", Json::boolean(true)),
      ("kind", Json::string(kind)),
      ("id", Json::string(id)),
    ])
    self.append_audit(
      user,
      "delete_draft",
      kind,
      id,
      request_id~,
      detail=resp,
    )
    self.commit_tx()
    resp
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
}

///|
pub fn Store::record_file_meta(
  self : Store,
  storage_key : String,
  original_name : String,
  mime_type : String,
  size_bytes : Int32,
  sha256_hex : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let fid = next_id("fil")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO files (id, workspace_id, domain_id, storage_key, original_name, mime_type, size_bytes, sha256, uploaded_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, fid)
  bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
  bind_str(ins, 3, DEFAULT_DOMAIN_ID)
  bind_str(ins, 4, storage_key)
  bind_str(ins, 5, original_name)
  bind_str(ins, 6, mime_type)
  bind_int(ins, 7, size_bytes)
  bind_str(ins, 8, sha256_hex)
  bind_int(ins, 9, user.userid)
  bind_str(ins, 10, now)
  bind_str(ins, 11, now)
  step_and_finalize(ins)
  json_obj_of([
    ("id", Json::string(fid)),
    ("original_name", Json::string(original_name)),
    ("mime_type", Json::string(mime_type)),
    ("size_bytes", json_int_num(size_bytes)),
    ("sha256", Json::string(sha256_hex)),
  ])
}

///|
pub fn Store::get_file_meta(
  self : Store,
  file_id : String,
) -> (String, String, String)? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT storage_key, original_name, mime_type FROM files WHERE id = ?",
  )
  bind_str(stmt, 1, file_id)
  let mut out : (String, String, String)? = None
  if step_row(stmt) {
    out = Some((col_str(stmt, 0), col_str(stmt, 1), col_str(stmt, 2)))
  }
  stmt.finalize() catch { _ => () }
  out
}
