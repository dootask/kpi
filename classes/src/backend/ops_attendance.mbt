///|
/// Attendance verification, minute-precision hour consumption & settlement,
/// non-negative balance protection, settlement_pending idempotent retry,
/// exact original-package reversal (expired -> restricted_minutes without silent renewal),
/// leave requests, makeup anti-double-charge links, hour packages, adjustments, and ledger.

///|
fn Store::load_session_policy_and_course(
  self : Store,
  session_id : String,
) -> (String, String, Int32, String, String, String, Bool, String) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT cl.course_id, s.campus_id, cr.standard_minutes, COALESCE(p.late_rule,'charge_standard'), COALESCE(p.leave_rule,'approved_free'), COALESCE(p.absence_rule,'charge_standard'), COALESCE(p.require_guardian_ack,0), s.status FROM sessions s JOIN classes cl ON cl.id = s.class_id JOIN courses cr ON cr.id = cl.course_id LEFT JOIN consumption_policies p ON p.version_no = s.policy_version WHERE s.id = ?",
  )
  bind_str(stmt, 1, session_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("课次不存在")
  }
  let res = (
    col_str(stmt, 0),
    col_str(stmt, 1),
    col_int(stmt, 2),
    col_str(stmt, 3),
    col_str(stmt, 4),
    col_str(stmt, 5),
    col_bool(stmt, 6),
    col_str(stmt, 7),
  )
  stmt.finalize() catch { _ => () }
  res
}

///|
fn Store::is_free_makeup_for_session(
  self : Store,
  session_id : String,
  student_id : String,
) -> Bool {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT charge_policy FROM makeup_links WHERE makeup_session_id = ? AND student_id = ? AND status != 'cancelled' LIMIT 1",
  ) catch {
    _ => return false
  }
  bind_str(stmt, 1, session_id)
  bind_str(stmt, 2, student_id)
  let mut free = false
  if (stmt.step() catch { _ => false }) {
    free = col_str(stmt, 0) == "free_makeup"
  }
  stmt.finalize() catch { _ => () }
  free
}

///|
/// List eligible active packages ordered by earliest expires_on ASC (FIFO by expiry).
fn Store::eligible_packages(
  self : Store,
  student_id : String,
  course_id : String,
  campus_id : String,
) -> Array[(String, Int32, String)] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, available_minutes, expires_on FROM hour_packages WHERE workspace_id = ? AND domain_id = ? AND student_id = ? AND status IN ('active','frozen') AND available_minutes > 0 AND (course_scope = ? OR course_scope = '*' OR course_scope = '') AND (campus_scope = '' OR campus_scope = '*' OR campus_scope = ?) ORDER BY expires_on ASC, created_at ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, student_id)
  bind_str(stmt, 4, course_id)
  bind_str(stmt, 5, campus_id)
  let out : Array[(String, Int32, String)] = []
  while step_row(stmt) {
    out.push((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Reverse every active hour_allocation for an attendance record back to its EXACT original package.
/// If the original package has already expired (`status == 'expired'`), minutes go to `restricted_minutes`
/// and NEVER silently renew `available_minutes` or `expires_on`.
/// Returns (reversed_to_available, reversed_to_restricted).
fn Store::reverse_attendance_allocations_in_tx(
  self : Store,
  attendance_id : String,
  approver_id : Int32,
  reason : String,
) -> (Int32, Int32) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ha.id, ha.package_id, ha.minutes, ha.ledger_id, hp.student_id, hp.status FROM hour_allocations ha JOIN hour_packages hp ON hp.id = ha.package_id WHERE ha.attendance_id = ? AND ha.status = 'active'",
  )
  bind_str(stmt, 1, attendance_id)
  let allocs : Array[(String, String, Int32, String, String, String)] = []
  while step_row(stmt) {
    allocs.push(
      (
        col_str(stmt, 0),
        col_str(stmt, 1),
        col_int(stmt, 2),
        col_str(stmt, 3),
        col_str(stmt, 4),
        col_str(stmt, 5),
      ),
    )
  }
  stmt.finalize() catch { _ => () }

  let now = @plugin_kit.now_iso()
  let mut rev_avail = 0
  let mut rev_restr = 0

  for a in allocs {
    let alloc_id = a.0
    let pkg_id = a.1
    let mins = a.2
    let orig_ledger_id = a.3
    let student_id = a.4
    let pkg_status = a.5

    let is_expired = pkg_status == "expired"
    let ldg_id = next_id("ldg")
    let ev_key = "rev:" + alloc_id
    let kind = if is_expired { "reversal_restricted" } else { "reversal" }
    let sub_acc = if is_expired { "restricted" } else { "available" }

    let lins = prepare_stmt(
      self.conn,
      "INSERT INTO hour_ledger (id, workspace_id, domain_id, package_id, student_id, event_key, kind, sub_account, delta_minutes, attendance_id, reverses_id, approved_by, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(lins, 1, ldg_id)
    bind_str(lins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(lins, 3, DEFAULT_DOMAIN_ID)
    bind_str(lins, 4, pkg_id)
    bind_str(lins, 5, student_id)
    bind_str(lins, 6, ev_key)
    bind_str(lins, 7, kind)
    bind_str(lins, 8, sub_acc)
    bind_int(lins, 9, mins)
    bind_str(lins, 10, attendance_id)
    bind_str(lins, 11, orig_ledger_id)
    bind_int(lins, 12, approver_id)
    bind_str(lins, 13, reason)
    bind_str(lins, 14, now)
    bind_str(lins, 15, now)
    step_and_finalize(lins)

    if is_expired {
      rev_restr = rev_restr + mins
      let upd = prepare_stmt(
        self.conn,
        "UPDATE hour_packages SET restricted_minutes = restricted_minutes + ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_int(upd, 1, mins)
      bind_str(upd, 2, now)
      bind_str(upd, 3, pkg_id)
      step_and_finalize(upd)
    } else {
      rev_avail = rev_avail + mins
      let upd = prepare_stmt(
        self.conn,
        "UPDATE hour_packages SET available_minutes = available_minutes + ?, status = CASE WHEN status = 'depleted' THEN 'active' ELSE status END, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_int(upd, 1, mins)
      bind_str(upd, 2, now)
      bind_str(upd, 3, pkg_id)
      step_and_finalize(upd)
    }

    let ual = prepare_stmt(
      self.conn,
      "UPDATE hour_allocations SET status = 'reversed', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(ual, 1, now)
    bind_str(ual, 2, alloc_id)
    step_and_finalize(ual)
  }
  (rev_avail, rev_restr)
}

///|
/// Settle a single attendance row inside an open SQLite transaction.
/// Guarantees:
/// - Never creates negative package balance.
/// - If total eligible available < required_minutes, marks attendance `settlement_pending` and logs `settlement_exceptions`.
/// - Otherwise allocates across earliest-expiry packages atomically with unique event_key per (attendance_id, settlement_version, package_id).
fn Store::settle_attendance_in_tx(
  self : Store,
  attendance_id : String,
  session_id : String,
  student_id : String,
  required_minutes : Int32,
  settlement_version : Int32,
  approver_id : Int32,
) -> (String, Int32, Int32) raise @plugin_kit.ApiFail {
  let (course_id, campus_id, _, _, _, _, _, _) = self.load_session_policy_and_course(
    session_id,
  )
  let now = @plugin_kit.now_iso()

  if required_minutes <= 0 {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE attendance SET charged_minutes = 0, status = 'settled', confirmed_by = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_int(upd, 1, approver_id)
    bind_str(upd, 2, now)
    bind_str(upd, 3, attendance_id)
    step_and_finalize(upd)
    let uex = prepare_stmt(
      self.conn,
      "UPDATE settlement_exceptions SET status = 'resolved', updated_at = ?, row_version = row_version + 1 WHERE attendance_id = ? AND status = 'open'",
    )
    bind_str(uex, 1, now)
    bind_str(uex, 2, attendance_id)
    step_and_finalize(uex)
    return ("settled", 0, 0)
  }

  let pkgs = self.eligible_packages(student_id, course_id, campus_id)
  let mut total_avail = 0
  for p in pkgs {
    total_avail = total_avail + p.1
  }

  if total_avail < required_minutes {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE attendance SET charged_minutes = 0, status = 'settlement_pending', confirmed_by = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_int(upd, 1, approver_id)
    bind_str(upd, 2, now)
    bind_str(upd, 3, attendance_id)
    step_and_finalize(upd)

    // Ensure an open settlement_exception exists (avoid duplicates)
    let chk = prepare_stmt(
      self.conn,
      "SELECT id FROM settlement_exceptions WHERE attendance_id = ? AND status = 'open' LIMIT 1",
    )
    bind_str(chk, 1, attendance_id)
    let mut existing_ex = ""
    if step_row(chk) {
      existing_ex = col_str(chk, 0)
    }
    chk.finalize() catch { _ => () }

    if existing_ex == "" {
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO settlement_exceptions (id, workspace_id, domain_id, attendance_id, student_id, required_minutes, available_minutes, reason, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)",
      )
      bind_str(ins, 1, next_id("sex"))
      bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ins, 3, DEFAULT_DOMAIN_ID)
      bind_str(ins, 4, attendance_id)
      bind_str(ins, 5, student_id)
      bind_int(ins, 6, required_minutes)
      bind_int(ins, 7, total_avail)
      bind_str(
        ins,
        8,
        "可用课时余额不足（需 \{required_minutes} 分钟，当前仅 \{total_avail} 分钟），已保留出勤事实并进入待结算",
      )
      bind_str(ins, 9, now)
      bind_str(ins, 10, now)
      step_and_finalize(ins)
    } else {
      let uex = prepare_stmt(
        self.conn,
        "UPDATE settlement_exceptions SET required_minutes = ?, available_minutes = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_int(uex, 1, required_minutes)
      bind_int(uex, 2, total_avail)
      bind_str(uex, 3, now)
      bind_str(uex, 4, existing_ex)
      step_and_finalize(uex)
    }
    return ("settlement_pending", 0, total_avail)
  }

  // Deduct earliest-expiry-first across eligible packages
  let mut remaining = required_minutes
  for p in pkgs {
    if remaining <= 0 {
      break
    }
    let pkg_id = p.0
    let avail = p.1
    let take = if avail < remaining { avail } else { remaining }
    if take <= 0 {
      continue
    }

    let ldg_id = next_id("ldg")
    let ev_key = "consume:\{attendance_id}:v\{settlement_version}:\{pkg_id}"
    let lins = prepare_stmt(
      self.conn,
      "INSERT INTO hour_ledger (id, workspace_id, domain_id, package_id, student_id, event_key, kind, sub_account, delta_minutes, attendance_id, approved_by, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'consume', 'available', ?, ?, ?, '课次消课结算', ?, ?)",
    )
    bind_str(lins, 1, ldg_id)
    bind_str(lins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(lins, 3, DEFAULT_DOMAIN_ID)
    bind_str(lins, 4, pkg_id)
    bind_str(lins, 5, student_id)
    bind_str(lins, 6, ev_key)
    bind_int(lins, 7, -take)
    bind_str(lins, 8, attendance_id)
    bind_int(lins, 9, approver_id)
    bind_str(lins, 10, now)
    bind_str(lins, 11, now)
    step_and_finalize(lins)

    let ains = prepare_stmt(
      self.conn,
      "INSERT INTO hour_allocations (id, workspace_id, domain_id, attendance_id, package_id, settlement_version, ledger_id, minutes, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)",
    )
    bind_str(ains, 1, next_id("alc"))
    bind_str(ains, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ains, 3, DEFAULT_DOMAIN_ID)
    bind_str(ains, 4, attendance_id)
    bind_str(ains, 5, pkg_id)
    bind_int(ains, 6, settlement_version)
    bind_str(ains, 7, ldg_id)
    bind_int(ains, 8, take)
    bind_str(ains, 9, now)
    bind_str(ains, 10, now)
    step_and_finalize(ains)

    let pupd = prepare_stmt(
      self.conn,
      "UPDATE hour_packages SET available_minutes = available_minutes - ?, status = CASE WHEN available_minutes - ? = 0 AND frozen_minutes = 0 THEN 'depleted' ELSE status END, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND available_minutes >= ?",
    )
    bind_int(pupd, 1, take)
    bind_int(pupd, 2, take)
    bind_str(pupd, 3, now)
    bind_str(pupd, 4, pkg_id)
    bind_int(pupd, 5, take)
    step_and_finalize(pupd)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("INSUFFICIENT_BALANCE", "课时包扣减并发冲突")
    }
    remaining = remaining - take
  }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE attendance SET charged_minutes = ?, status = 'settled', confirmed_by = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
  )
  bind_int(upd, 1, required_minutes)
  bind_int(upd, 2, approver_id)
  bind_str(upd, 3, now)
  bind_str(upd, 4, attendance_id)
  step_and_finalize(upd)

  let uex = prepare_stmt(
    self.conn,
    "UPDATE settlement_exceptions SET status = 'resolved', updated_at = ?, row_version = row_version + 1 WHERE attendance_id = ? AND status = 'open'",
  )
  bind_str(uex, 1, now)
  bind_str(uex, 2, attendance_id)
  step_and_finalize(uex)

  ("settled", required_minutes, total_avail - required_minutes)
}

///|
pub fn Store::preview_consumption(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let _ = user
  let (course_id, campus_id, std_min, late_rule, leave_rule, absence_rule, _, _) = self.load_session_policy_and_course(
    session_id,
  )
  // Build override map from optional body.records
  let overrides : Map[String, (String, Int32)] = Map([])
  for item in json_arr(body, "records") {
    match item {
      Object(m) => {
        let sid = json_str(m, "student_id")
        let res = json_str(m, "result", default_val="present")
        let mins = json_int(m, "actual_minutes", default_val=std_min)
        if sid != "" {
          overrides[sid] = (res, mins)
        }
      }
      _ => ()
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT ss.student_id, st.name, COALESCE(a.result,''), COALESCE(a.actual_minutes,0), COALESCE((SELECT lr.status FROM leave_requests lr WHERE lr.session_id = ss.session_id AND lr.student_id = ss.student_id ORDER BY lr.created_at DESC LIMIT 1),'') FROM session_students ss JOIN students st ON st.id = ss.student_id LEFT JOIN attendance a ON a.session_id = ss.session_id AND a.student_id = ss.student_id WHERE ss.session_id = ? ORDER BY st.code",
  )
  bind_str(stmt, 1, session_id)
  let rows : Array[Json] = []
  while step_row(stmt) {
    let stu_id = col_str(stmt, 0)
    let stu_name = col_str(stmt, 1)
    let saved_res = col_str(stmt, 2)
    let saved_mins = col_int(stmt, 3)
    let leave_st = col_str(stmt, 4)

    let (res, actual_mins) = match overrides.get(stu_id) {
      Some(ov) => ov
      None =>
        if saved_res != "" {
          (saved_res, saved_mins)
        } else if leave_st == "approved" {
          ("excused_leave", 0)
        } else {
          ("present", std_min)
        }
    }
    let free_makeup = self.is_free_makeup_for_session(session_id, stu_id)
    let charge = calculate_charge_minutes(
      res,
      actual_mins,
      std_min,
      late_rule,
      leave_rule,
      absence_rule,
      is_free_makeup=free_makeup,
    )
    let pkgs = self.eligible_packages(stu_id, course_id, campus_id)
    let mut total_avail = 0
    for p in pkgs {
      total_avail = total_avail + p.1
    }
    let sufficient = total_avail >= charge
    let projected_after = if sufficient { total_avail - charge } else { total_avail }

    rows.push(
      json_obj_of([
        ("student_id", Json::string(stu_id)),
        ("student_name", Json::string(stu_name)),
        ("result", Json::string(res)),
        ("actual_minutes", json_int_num(actual_mins)),
        ("charge_minutes", json_int_num(charge)),
        ("free_makeup", Json::boolean(free_makeup)),
        ("available_minutes", json_int_num(total_avail)),
        ("sufficient", Json::boolean(sufficient)),
        ("projected_status", Json::string(if sufficient { "settled" } else { "settlement_pending" })),
        ("projected_balance_minutes", json_int_num(projected_after)),
        ("projected_display_lessons", Json::string(format_display_lessons(projected_after, std_min))),
      ]),
    )
  }
  stmt.finalize() catch { _ => () }

  json_obj_of([
    ("session_id", Json::string(session_id)),
    ("standard_minutes", json_int_num(std_min)),
    ("items", Json::array(rows)),
  ])
}

///|
pub fn Store::save_attendance(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_teacher && !user.is_academic && !user.is_admin {
    raise @plugin_kit.Forbidden("仅授课教师或教务可登记点名考勤")
  }
  let scope = "save_attendance:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let (_, _, std_min, _, _, _, _, ses_status) = self.load_session_policy_and_course(
    session_id,
  )
  if ses_status == "cancelled" || ses_status == "rescheduled" {
    raise @plugin_kit.Conflict("SESSION_INACTIVE", "已取消或已调课的课次不可登记考勤")
  }
  let records = json_arr(body, "records")
  if records.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_RECORDS", "请至少提交一条学员出勤记录")
  }

  self.begin_tx()
  try {
    let now = @plugin_kit.now_iso()
    let saved : Array[Json] = []
    for item in records {
      match item {
        Object(m) => {
          let stu_id = json_str(m, "student_id")
          let result = json_str(m, "result", default_val="present")
          let actual_minutes = json_int(m, "actual_minutes", default_val=std_min)
          let note = json_str(m, "note")
          if stu_id == "" || !validate_attendance_result(result) {
            raise @plugin_kit.BadRequest("INVALID_ATTENDANCE", "学员或出勤结果无效")
          }
          if actual_minutes < 0 {
            raise @plugin_kit.BadRequest("INVALID_MINUTES", "实上分钟数不能为负")
          }

          // Check if record already exists
          let chk = prepare_stmt(
            self.conn,
            "SELECT id, status FROM attendance WHERE session_id = ? AND student_id = ?",
          )
          bind_str(chk, 1, session_id)
          bind_str(chk, 2, stu_id)
          let mut exist_id = ""
          let mut exist_st = ""
          if step_row(chk) {
            exist_id = col_str(chk, 0)
            exist_st = col_str(chk, 1)
          }
          chk.finalize() catch { _ => () }

          if exist_id == "" {
            let aid = next_id("att")
            let ins = prepare_stmt(
              self.conn,
              "INSERT INTO attendance (id, workspace_id, domain_id, session_id, student_id, result, actual_minutes, charged_minutes, recorded_by, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'submitted', ?, ?)",
            )
            bind_str(ins, 1, aid)
            bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
            bind_str(ins, 3, DEFAULT_DOMAIN_ID)
            bind_str(ins, 4, session_id)
            bind_str(ins, 5, stu_id)
            bind_str(ins, 6, result)
            bind_int(ins, 7, actual_minutes)
            bind_int(ins, 8, user.userid)
            bind_str(ins, 9, note)
            bind_str(ins, 10, now)
            bind_str(ins, 11, now)
            step_and_finalize(ins)
            saved.push(
              json_obj_of([
                ("id", Json::string(aid)),
                ("student_id", Json::string(stu_id)),
                ("result", Json::string(result)),
                ("actual_minutes", json_int_num(actual_minutes)),
                ("status", Json::string("submitted")),
              ]),
            )
          } else {
            if exist_st == "settled" {
              raise @plugin_kit.Conflict(
                "ATTENDANCE_ALREADY_SETTLED",
                "已结算考勤不可直接覆盖，请走独立审批的考勤更正流程",
              )
            }
            let upd = prepare_stmt(
              self.conn,
              "UPDATE attendance SET result = ?, actual_minutes = ?, recorded_by = ?, note = ?, status = 'submitted', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
            )
            bind_str(upd, 1, result)
            bind_int(upd, 2, actual_minutes)
            bind_int(upd, 3, user.userid)
            bind_str(upd, 4, note)
            bind_str(upd, 5, now)
            bind_str(upd, 6, exist_id)
            step_and_finalize(upd)
            saved.push(
              json_obj_of([
                ("id", Json::string(exist_id)),
                ("student_id", Json::string(stu_id)),
                ("result", Json::string(result)),
                ("actual_minutes", json_int_num(actual_minutes)),
                ("status", Json::string("submitted")),
              ]),
            )
          }
        }
        _ => ()
      }
    }

    if ses_status == "published" || ses_status == "in_progress" {
      let us = prepare_stmt(
        self.conn,
        "UPDATE sessions SET status = 'attendance_pending', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(us, 1, now)
      bind_str(us, 2, session_id)
      step_and_finalize(us)
    }

    let resp = json_obj_of([
      ("session_id", Json::string(session_id)),
      ("saved_count", json_int_num(saved.length())),
      ("records", Json::array(saved)),
    ])
    self.append_audit(
      user,
      "save_attendance",
      "session",
      session_id,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 200, resp)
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
/// Confirm attendance for a session and settle per student.
pub fn Store::confirm_attendance(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_reviewer && !user.is_academic && !user.is_admin {
    raise @plugin_kit.Forbidden("需要教务或独立复核人权限确认消课")
  }
  let scope = "confirm_attendance:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let (_, _, std_min, late_rule, leave_rule, absence_rule, _, ses_status) = self.load_session_policy_and_course(
    session_id,
  )
  if ses_status == "cancelled" || ses_status == "rescheduled" {
    raise @plugin_kit.Conflict("SESSION_INACTIVE", "已取消或调课课次不可结算")
  }

  self.begin_tx()
  try {
    let astmt = prepare_stmt(
      self.conn,
      "SELECT id, student_id, result, actual_minutes, settlement_version, status FROM attendance WHERE session_id = ?",
    )
    bind_str(astmt, 1, session_id)
    let rows : Array[(String, String, String, Int32, Int32, String)] = []
    while step_row(astmt) {
      rows.push(
        (
          col_str(astmt, 0),
          col_str(astmt, 1),
          col_str(astmt, 2),
          col_int(astmt, 3),
          col_int(astmt, 4),
          col_str(astmt, 5),
        ),
      )
    }
    astmt.finalize() catch { _ => () }
    if rows.is_empty() {
      raise @plugin_kit.BadRequest("NO_ATTENDANCE", "该课次尚未提交出勤记录")
    }

    let results : Array[Json] = []
    let mut settled_cnt = 0
    let mut pending_cnt = 0

    for r in rows {
      let aid = r.0
      let stu_id = r.1
      let res = r.2
      let act_min = r.3
      let s_ver = r.4
      let cur_st = r.5

      if cur_st == "settled" {
        settled_cnt = settled_cnt + 1
        results.push(
          json_obj_of([
            ("attendance_id", Json::string(aid)),
            ("student_id", Json::string(stu_id)),
            ("status", Json::string("settled")),
            ("already_settled", Json::boolean(true)),
          ]),
        )
        continue
      }

      let free_makeup = self.is_free_makeup_for_session(session_id, stu_id)
      let charge = calculate_charge_minutes(
        res,
        act_min,
        std_min,
        late_rule,
        leave_rule,
        absence_rule,
        is_free_makeup=free_makeup,
      )
      let (new_st, charged, remain) = self.settle_attendance_in_tx(
        aid,
        session_id,
        stu_id,
        charge,
        s_ver,
        user.userid,
      )
      if new_st == "settled" {
        settled_cnt = settled_cnt + 1
      } else {
        pending_cnt = pending_cnt + 1
      }
      results.push(
        json_obj_of([
          ("attendance_id", Json::string(aid)),
          ("student_id", Json::string(stu_id)),
          ("result", Json::string(res)),
          ("required_minutes", json_int_num(charge)),
          ("charged_minutes", json_int_num(charged)),
          ("remaining_available_minutes", json_int_num(remain)),
          ("display_lessons", Json::string(format_display_lessons(remain, std_min))),
          ("status", Json::string(new_st)),
        ]),
      )
    }

    let final_ses_status = if pending_cnt == 0 {
      "settled"
    } else {
      "attendance_pending"
    }
    let us = prepare_stmt(
      self.conn,
      "UPDATE sessions SET status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(us, 1, final_ses_status)
    bind_str(us, 2, @plugin_kit.now_iso())
    bind_str(us, 3, session_id)
    step_and_finalize(us)

    let resp = json_obj_of([
      ("session_id", Json::string(session_id)),
      ("session_status", Json::string(final_ses_status)),
      ("settled_count", json_int_num(settled_cnt)),
      ("settlement_pending_count", json_int_num(pending_cnt)),
      ("results", Json::array(results)),
    ])
    self.append_audit(
      user,
      "confirm_attendance",
      "session",
      session_id,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 200, resp)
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
pub fn Store::acknowledge_attendance(
  self : Store,
  attendance_id : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT student_id, row_version FROM attendance WHERE id = ?",
  )
  bind_str(stmt, 1, attendance_id)
  let mut stu_id = ""
  let mut cur_ver = 0
  let mut found = false
  if step_row(stmt) {
    found = true
    stu_id = col_str(stmt, 0)
    cur_ver = col_int(stmt, 1)
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("出勤记录不存在")
  }
  let linked = self.guardian_student_ids(user.userid)
  if !linked.contains(stu_id) {
    raise @plugin_kit.Forbidden("仅本人关联学员的受权监护人可确认本人出勤事实，不可代签")
  }
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE attendance SET acknowledged_by = ?, acknowledged_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_int(upd, 1, user.userid)
    bind_str(upd, 2, now)
    bind_str(upd, 3, now)
    bind_str(upd, 4, attendance_id)
    step_and_finalize(upd)

    let resp = json_obj_of([
      ("id", Json::string(attendance_id)),
      ("student_id", Json::string(stu_id)),
      ("acknowledged_by", json_int_num(user.userid)),
      ("acknowledged_at", Json::string(now)),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "acknowledge_attendance",
      "attendance",
      attendance_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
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
/// Idempotent retry of a `settlement_pending` attendance record after balance top-up.
/// Double-clicking or calling repeatedly NEVER double-charges!
pub fn Store::retry_settlement(
  self : Store,
  attendance_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_reviewer && !user.is_academic && !user.is_admin {
    raise @plugin_kit.Forbidden("需要教务或独立复核人权限重试结算")
  }
  let scope = "retry_settlement:" + attendance_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT session_id, student_id, result, actual_minutes, charged_minutes, settlement_version, status, row_version FROM attendance WHERE id = ?",
    )
    bind_str(stmt, 1, attendance_id)
    let mut ses_id = ""
    let mut stu_id = ""
    let mut res = ""
    let mut act_min = 0
    let mut prev_charged = 0
    let mut s_ver = 1
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      ses_id = col_str(stmt, 0)
      stu_id = col_str(stmt, 1)
      res = col_str(stmt, 2)
      act_min = col_int(stmt, 3)
      prev_charged = col_int(stmt, 4)
      s_ver = col_int(stmt, 5)
      st = col_str(stmt, 6)
      cur_ver = col_int(stmt, 7)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("考勤记录不存在")
    }

    // Idempotent guard: if already settled, return existing result with 0 extra deduction!
    if st == "settled" {
      let resp = json_obj_of([
        ("attendance_id", Json::string(attendance_id)),
        ("student_id", Json::string(stu_id)),
        ("status", Json::string("settled")),
        ("charged_minutes", json_int_num(prev_charged)),
        ("already_settled", Json::boolean(true)),
        ("version", json_int_num(cur_ver)),
      ])
      self.save_idempotency(idem_key, scope, body, 200, resp)
      self.commit_tx()
      return resp
    }
    if st != "settlement_pending" {
      raise @plugin_kit.Conflict("NOT_PENDING_SETTLEMENT", "仅待结算（settlement_pending）考勤可执行重试结算")
    }

    let (_, _, std_min, late_rule, leave_rule, absence_rule, _, _) = self.load_session_policy_and_course(
      ses_id,
    )
    let free_makeup = self.is_free_makeup_for_session(ses_id, stu_id)
    let charge = calculate_charge_minutes(
      res,
      act_min,
      std_min,
      late_rule,
      leave_rule,
      absence_rule,
      is_free_makeup=free_makeup,
    )
    let (new_st, charged, remain) = self.settle_attendance_in_tx(
      attendance_id,
      ses_id,
      stu_id,
      charge,
      s_ver,
      user.userid,
    )

    // Update session status to settled if no pending attendance remains
    if new_st == "settled" {
      let pcnt = {
        let pchk = prepare_stmt(
          self.conn,
          "SELECT COUNT(1) FROM attendance WHERE session_id = ? AND status = 'settlement_pending'",
        )
        bind_str(pchk, 1, ses_id)
        let mut c = 0
        if step_row(pchk) {
          c = col_int(pchk, 0)
        }
        pchk.finalize() catch { _ => () }
        c
      }
      if pcnt == 0 {
        let us = prepare_stmt(
          self.conn,
          "UPDATE sessions SET status = 'settled', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND status = 'attendance_pending'",
        )
        bind_str(us, 1, @plugin_kit.now_iso())
        bind_str(us, 2, ses_id)
        step_and_finalize(us)
      }
    }

    let resp = json_obj_of([
      ("attendance_id", Json::string(attendance_id)),
      ("student_id", Json::string(stu_id)),
      ("status", Json::string(new_st)),
      ("charged_minutes", json_int_num(charged)),
      ("remaining_available_minutes", json_int_num(remain)),
      ("already_settled", Json::boolean(false)),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "retry_settlement",
      "attendance",
      attendance_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 200, resp)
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
/// Independently approved attendance correction:
/// 1. Reverses exact original package allocations first (expired packages -> restricted_minutes).
/// 2. Increments settlement_version and settles under new attendance result.
pub fn Store::correct_attendance(
  self : Store,
  attendance_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(user)
  let scope = "correct_attendance:" + attendance_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let new_result = json_str(body, "result")
  let new_actual = json_int(body, "actual_minutes", default_val=0)
  let reason = json_str(body, "reason", default_val="考勤更正")
  let expected_ver = json_int(body, "expected_version", default_val=0)
  if !validate_attendance_result(new_result) {
    raise @plugin_kit.BadRequest("INVALID_RESULT", "无效的更正后考勤结果")
  }

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT session_id, student_id, result, settlement_version, row_version FROM attendance WHERE id = ?",
    )
    bind_str(stmt, 1, attendance_id)
    let mut ses_id = ""
    let mut stu_id = ""
    let mut old_res = ""
    let mut s_ver = 1
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      ses_id = col_str(stmt, 0)
      stu_id = col_str(stmt, 1)
      old_res = col_str(stmt, 2)
      s_ver = col_int(stmt, 3)
      cur_ver = col_int(stmt, 4)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("考勤记录不存在")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "考勤版本冲突，请刷新后重试")
    }

    // Step 1: Exact original-package reversal
    let (rev_avail, rev_restr) = self.reverse_attendance_allocations_in_tx(
      attendance_id,
      user.userid,
      "考勤更正冲回原包：" + reason,
    )

    // Step 2: Update attendance result & bump settlement_version
    let next_s_ver = s_ver + 1
    let now = @plugin_kit.now_iso()
    let upd = prepare_stmt(
      self.conn,
      "UPDATE attendance SET result = ?, actual_minutes = ?, charged_minutes = 0, settlement_version = ?, note = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(upd, 1, new_result)
    bind_int(upd, 2, new_actual)
    bind_int(upd, 3, next_s_ver)
    bind_str(upd, 4, reason)
    bind_str(upd, 5, now)
    bind_str(upd, 6, attendance_id)
    step_and_finalize(upd)

    // Step 3: Settle under new result
    let (_, _, std_min, late_rule, leave_rule, absence_rule, _, _) = self.load_session_policy_and_course(
      ses_id,
    )
    let free_makeup = self.is_free_makeup_for_session(ses_id, stu_id)
    let new_charge = calculate_charge_minutes(
      new_result,
      new_actual,
      std_min,
      late_rule,
      leave_rule,
      absence_rule,
      is_free_makeup=free_makeup,
    )
    let (new_st, charged, remain) = self.settle_attendance_in_tx(
      attendance_id,
      ses_id,
      stu_id,
      new_charge,
      next_s_ver,
      user.userid,
    )

    let resp = json_obj_of([
      ("attendance_id", Json::string(attendance_id)),
      ("student_id", Json::string(stu_id)),
      ("old_result", Json::string(old_res)),
      ("new_result", Json::string(new_result)),
      ("reversed_available_minutes", json_int_num(rev_avail)),
      ("reversed_restricted_minutes", json_int_num(rev_restr)),
      ("new_charged_minutes", json_int_num(charged)),
      ("remaining_available_minutes", json_int_num(remain)),
      ("status", Json::string(new_st)),
      ("version", json_int_num(cur_ver + 2)),
    ])
    self.append_audit(
      user,
      "correct_attendance",
      "attendance",
      attendance_id,
      before_version=cur_ver,
      after_version=cur_ver + 2,
      reason~,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 200, resp)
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
pub fn Store::list_leave_requests(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let is_guardian_only = user.is_guardian && !user.is_academic && !user.is_admin &&
    !user.is_reviewer
  let guardian_ids = if is_guardian_only {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT lr.id, lr.student_id, st.name, lr.session_id, cl.code, cl.name, s.start_at, s.end_at, lr.reason, lr.charge_policy, lr.submitted_at, lr.status, lr.approved_by, lr.review_note, lr.row_version FROM leave_requests lr JOIN students st ON st.id = lr.student_id JOIN sessions s ON s.id = lr.session_id JOIN classes cl ON cl.id = s.class_id WHERE lr.workspace_id = ? AND lr.domain_id = ? ORDER BY lr.submitted_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let stu_id = col_str(stmt, 1)
    if is_guardian_only && !guardian_ids.contains(stu_id) {
      continue
    }
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("student_id", Json::string(stu_id)),
        ("student_name", Json::string(col_str(stmt, 2))),
        ("session_id", Json::string(col_str(stmt, 3))),
        ("class_code", Json::string(col_str(stmt, 4))),
        ("class_name", Json::string(col_str(stmt, 5))),
        ("session_start_at", Json::string(col_str(stmt, 6))),
        ("session_end_at", Json::string(col_str(stmt, 7))),
        ("reason", Json::string(col_str(stmt, 8))),
        ("charge_policy", Json::string(col_str(stmt, 9))),
        ("submitted_at", Json::string(col_str(stmt, 10))),
        ("status", Json::string(col_str(stmt, 11))),
        ("approved_by", json_int_num(col_int(stmt, 12))),
        ("review_note", Json::string(col_str(stmt, 13))),
        ("version", json_int_num(col_int(stmt, 14))),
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
pub fn Store::request_leave(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  match self.check_idempotency(idem_key, "request_leave", body) {
    Some(cached) => return cached
    None => ()
  }
  let student_id = json_str(body, "student_id")
  let session_id = json_str(body, "session_id")
  let reason = json_str(body, "reason", default_val="学员请假")
  if student_id == "" || session_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "请指定学员与课次")
  }
  if !user.is_academic && !user.is_admin {
    let linked = self.guardian_student_ids(user.userid)
    if !linked.contains(student_id) {
      raise @plugin_kit.Forbidden("无权为非本人关联学员提交请假")
    }
  }

  let lid = next_id("lv")
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO leave_requests (id, workspace_id, domain_id, student_id, session_id, reason, charge_policy, submitted_by, submitted_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'no_charge', ?, ?, 'pending', ?, ?)",
    )
    bind_str(ins, 1, lid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, student_id)
    bind_str(ins, 5, session_id)
    bind_str(ins, 6, reason)
    bind_int(ins, 7, user.userid)
    bind_str(ins, 8, now)
    bind_str(ins, 9, now)
    bind_str(ins, 10, now)
    step_and_finalize(ins)

    let resp = json_obj_of([
      ("id", Json::string(lid)),
      ("student_id", Json::string(student_id)),
      ("session_id", Json::string(session_id)),
      ("reason", Json::string(reason)),
      ("status", Json::string("pending")),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "request_leave",
      "leave_request",
      lid,
      after_version=1,
      reason~,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "request_leave", body, 201, resp)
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
pub fn Store::review_leave(
  self : Store,
  leave_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "review_leave:" + leave_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let decision = json_str(body, "decision")
  let charge_policy = json_str(body, "charge_policy", default_val="no_charge")
  let note = json_str(body, "note")
  let expected_ver = json_int(body, "expected_version", default_val=0)
  if decision != "approved" && decision != "rejected" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "decision 必须为 approved 或 rejected")
  }

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT student_id, session_id, status, row_version FROM leave_requests WHERE id = ?",
    )
    bind_str(stmt, 1, leave_id)
    let mut stu_id = ""
    let mut ses_id = ""
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      stu_id = col_str(stmt, 0)
      ses_id = col_str(stmt, 1)
      st = col_str(stmt, 2)
      cur_ver = col_int(stmt, 3)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("请假申请不存在")
    }
    if st != "pending" {
      raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该请假申请已审核")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "请假申请版本冲突")
    }

    let now = @plugin_kit.now_iso()
    let upd = prepare_stmt(
      self.conn,
      "UPDATE leave_requests SET status = ?, charge_policy = ?, approved_by = ?, review_note = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, decision)
    bind_str(upd, 2, if charge_policy == "charge_standard" { "charge_standard" } else { "no_charge" })
    bind_int(upd, 3, user.userid)
    bind_str(upd, 4, note)
    bind_str(upd, 5, now)
    bind_str(upd, 6, leave_id)
    bind_int(upd, 7, cur_ver)
    step_and_finalize(upd)

    let resp = json_obj_of([
      ("id", Json::string(leave_id)),
      ("student_id", Json::string(stu_id)),
      ("session_id", Json::string(ses_id)),
      ("status", Json::string(decision)),
      ("charge_policy", Json::string(charge_policy)),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "review_leave",
      "leave_request",
      leave_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason=note,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 200, resp)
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
pub fn Store::list_makeup_links(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let is_guardian_only = user.is_guardian && !user.is_academic && !user.is_admin &&
    !user.is_reviewer
  let guardian_ids = if is_guardian_only {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ml.id, ml.original_attendance_id, a.session_id, a.result, a.charged_minutes, ml.student_id, st.name, ml.makeup_session_id, ms.start_at, ms.end_at, cl.code, cl.name, ml.charge_policy, ml.status, ml.row_version FROM makeup_links ml JOIN attendance a ON a.id = ml.original_attendance_id JOIN students st ON st.id = ml.student_id JOIN sessions ms ON ms.id = ml.makeup_session_id JOIN classes cl ON cl.id = ms.class_id WHERE ml.workspace_id = ? AND ml.domain_id = ? ORDER BY ml.created_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let stu_id = col_str(stmt, 5)
    if is_guardian_only && !guardian_ids.contains(stu_id) {
      continue
    }
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("original_attendance_id", Json::string(col_str(stmt, 1))),
        ("original_session_id", Json::string(col_str(stmt, 2))),
        ("original_result", Json::string(col_str(stmt, 3))),
        ("original_charged_minutes", json_int_num(col_int(stmt, 4))),
        ("student_id", Json::string(stu_id)),
        ("student_name", Json::string(col_str(stmt, 6))),
        ("makeup_session_id", Json::string(col_str(stmt, 7))),
        ("makeup_start_at", Json::string(col_str(stmt, 8))),
        ("makeup_end_at", Json::string(col_str(stmt, 9))),
        ("makeup_class_code", Json::string(col_str(stmt, 10))),
        ("makeup_class_name", Json::string(col_str(stmt, 11))),
        ("charge_policy", Json::string(col_str(stmt, 12))),
        ("status", Json::string(col_str(stmt, 13))),
        ("version", json_int_num(col_int(stmt, 14))),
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
/// Arrange a makeup session tied to an original attendance record.
/// Anti-double-charge invariant: if original attendance already deducted hours (charged_minutes > 0),
/// automatically enforces `free_makeup` so net consumption across original + makeup never doubles!
pub fn Store::arrange_makeup(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  match self.check_idempotency(idem_key, "arrange_makeup", body) {
    Some(cached) => return cached
    None => ()
  }
  let orig_att_id = json_str(body, "original_attendance_id")
  let makeup_ses_id = json_str(body, "makeup_session_id")
  let req_policy = json_str(body, "charge_policy", default_val="auto")
  if orig_att_id == "" || makeup_ses_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "必须关联原出勤记录和补课课次")
  }

  self.begin_tx()
  try {
    let astmt = prepare_stmt(
      self.conn,
      "SELECT student_id, session_id, charged_minutes, result FROM attendance WHERE id = ?",
    )
    bind_str(astmt, 1, orig_att_id)
    let mut stu_id = ""
    let mut orig_ses_id = ""
    let mut orig_charged = 0
    let mut orig_res = ""
    let mut found = false
    if step_row(astmt) {
      found = true
      stu_id = col_str(astmt, 0)
      orig_ses_id = col_str(astmt, 1)
      orig_charged = col_int(astmt, 2)
      orig_res = col_str(astmt, 3)
    }
    astmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("原出勤记录不存在")
    }
    if orig_ses_id == makeup_ses_id {
      raise @plugin_kit.BadRequest("SAME_SESSION", "补课课次不能与原课次相同")
    }

    // Check makeup session exists & room capacity
    let mstmt = prepare_stmt(
      self.conn,
      "SELECT s.status, rm.capacity, (SELECT COUNT(1) FROM session_students ss WHERE ss.session_id = s.id) FROM sessions s JOIN rooms rm ON rm.id = s.room_id WHERE s.id = ?",
    )
    bind_str(mstmt, 1, makeup_ses_id)
    let mut ms_status = ""
    let mut rm_cap = 0
    let mut cur_cnt = 0
    let mut ms_found = false
    if step_row(mstmt) {
      ms_found = true
      ms_status = col_str(mstmt, 0)
      rm_cap = col_int(mstmt, 1)
      cur_cnt = col_int(mstmt, 2)
    }
    mstmt.finalize() catch { _ => () }
    if !ms_found || ms_status == "cancelled" || ms_status == "rescheduled" {
      raise @plugin_kit.NotFound("目标补课课次不可用")
    }

    // Anti-double-charge rule: if original attendance already charged > 0, ALWAYS free_makeup!
    let resolved_policy = if orig_charged > 0 {
      if req_policy == "charge_once" {
        raise @plugin_kit.Conflict(
          "ANTI_DOUBLE_CHARGE",
          "原出勤已扣减 \{orig_charged} 分钟，补课禁止再次收费（须使用免费补课）",
        )
      }
      "free_makeup"
    } else if req_policy == "free_makeup" {
      "free_makeup"
    } else {
      "charge_once"
    }

    let dup = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM makeup_links WHERE original_attendance_id = ? AND status != 'cancelled'",
    )
    bind_str(dup, 1, orig_att_id)
    let mut dup_cnt = 0
    if step_row(dup) {
      dup_cnt = col_int(dup, 0)
    }
    dup.finalize() catch { _ => () }
    if dup_cnt > 0 {
      raise @plugin_kit.Conflict("MAKEUP_ALREADY_LINKED", "该原出勤记录已关联补课，禁止重复挂接")
    }

    // Check if student already in makeup session
    let in_ss = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM session_students WHERE session_id = ? AND student_id = ?",
    )
    bind_str(in_ss, 1, makeup_ses_id)
    bind_str(in_ss, 2, stu_id)
    let mut already_in = 0
    if step_row(in_ss) {
      already_in = col_int(in_ss, 0)
    }
    in_ss.finalize() catch { _ => () }
    if already_in == 0 && cur_cnt >= rm_cap {
      raise @plugin_kit.Conflict("MAKEUP_ROOM_FULL", "补课教室容量已满（\{cur_cnt}/\{rm_cap}）")
    }

    let now = @plugin_kit.now_iso()
    let mid = next_id("mkp")
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO makeup_links (id, workspace_id, domain_id, original_attendance_id, student_id, makeup_session_id, charge_policy, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)",
    )
    bind_str(ins, 1, mid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, orig_att_id)
    bind_str(ins, 5, stu_id)
    bind_str(ins, 6, makeup_ses_id)
    bind_str(ins, 7, resolved_policy)
    bind_int(ins, 8, user.userid)
    bind_str(ins, 9, now)
    bind_str(ins, 10, now)
    step_and_finalize(ins)

    if already_in == 0 {
      let ss = prepare_stmt(
        self.conn,
        "INSERT INTO session_students (id, workspace_id, domain_id, session_id, student_id, attendance_scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'makeup', ?, ?)",
      )
      bind_str(ss, 1, next_id("ss"))
      bind_str(ss, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ss, 3, DEFAULT_DOMAIN_ID)
      bind_str(ss, 4, makeup_ses_id)
      bind_str(ss, 5, stu_id)
      bind_str(ss, 6, now)
      bind_str(ss, 7, now)
      step_and_finalize(ss)
    }

    let resp = json_obj_of([
      ("id", Json::string(mid)),
      ("original_attendance_id", Json::string(orig_att_id)),
      ("original_result", Json::string(orig_res)),
      ("original_charged_minutes", json_int_num(orig_charged)),
      ("student_id", Json::string(stu_id)),
      ("makeup_session_id", Json::string(makeup_ses_id)),
      ("charge_policy", Json::string(resolved_policy)),
      ("status", Json::string("scheduled")),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "arrange_makeup",
      "makeup_link",
      mid,
      after_version=1,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "arrange_makeup", body, 201, resp)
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
pub fn Store::list_hour_packages(
  self : Store,
  user : AuthUser,
  student_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let is_guardian_only = user.is_guardian && !user.is_academic && !user.is_admin &&
    !user.is_reviewer
  let guardian_ids = if is_guardian_only {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT hp.id, hp.student_id, st.name, hp.course_scope, COALESCE(cr.name, hp.course_scope), COALESCE(cr.standard_minutes, 45), hp.campus_scope, hp.granted_minutes, hp.available_minutes, hp.frozen_minutes, hp.expired_minutes, hp.restricted_minutes, hp.expires_on, hp.source_ref, hp.approved_by, hp.status, hp.row_version FROM hour_packages hp JOIN students st ON st.id = hp.student_id LEFT JOIN courses cr ON cr.id = hp.course_scope WHERE hp.workspace_id = ? AND hp.domain_id = ? ORDER BY hp.expires_on ASC, hp.created_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let sid = col_str(stmt, 1)
    if student_id != "" && sid != student_id {
      continue
    }
    if is_guardian_only && !guardian_ids.contains(sid) {
      continue
    }
    let avail = col_int(stmt, 8)
    let std_min = col_int(stmt, 5)
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("student_id", Json::string(sid)),
        ("student_name", Json::string(col_str(stmt, 2))),
        ("course_scope", Json::string(col_str(stmt, 3))),
        ("course_name", Json::string(col_str(stmt, 4))),
        ("standard_minutes", json_int_num(std_min)),
        ("campus_scope", Json::string(col_str(stmt, 6))),
        ("granted_minutes", json_int_num(col_int(stmt, 7))),
        ("available_minutes", json_int_num(avail)),
        ("display_lessons", Json::string(format_display_lessons(avail, std_min))),
        ("frozen_minutes", json_int_num(col_int(stmt, 9))),
        ("expired_minutes", json_int_num(col_int(stmt, 10))),
        ("restricted_minutes", json_int_num(col_int(stmt, 11))),
        ("expires_on", Json::string(col_str(stmt, 12))),
        ("source_ref", Json::string(col_str(stmt, 13))),
        ("approved_by", json_int_num(col_int(stmt, 14))),
        ("status", Json::string(col_str(stmt, 15))),
        ("version", json_int_num(col_int(stmt, 16))),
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
/// Grant an hour package (requires independent reviewer role; teacher cannot self-grant!).
pub fn Store::create_hour_package(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(user)
  match self.check_idempotency(idem_key, "create_hour_package", body) {
    Some(cached) => return cached
    None => ()
  }
  let student_id = json_str(body, "student_id")
  let course_scope = json_str(body, "course_scope", default_val="crs_piano_45")
  let campus_scope = json_str(body, "campus_scope")
  let granted_minutes = json_int(body, "granted_minutes", default_val=0)
  let expires_on = json_str(body, "expires_on", default_val="2027-12-31")
  let source_ref = json_str(body, "source_ref")
  if student_id == "" || granted_minutes <= 0 || source_ref == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_FIELDS",
      "学员、正整数授予分钟数与核准来源号均为必填",
    )
  }

  let pid = next_id("pkg")
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO hour_packages (id, workspace_id, domain_id, student_id, course_scope, campus_scope, granted_minutes, available_minutes, frozen_minutes, expired_minutes, restricted_minutes, expires_on, source_ref, approved_by, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, 'active', ?, ?)",
    )
    bind_str(ins, 1, pid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, student_id)
    bind_str(ins, 5, course_scope)
    bind_str(ins, 6, campus_scope)
    bind_int(ins, 7, granted_minutes)
    bind_int(ins, 8, granted_minutes)
    bind_str(ins, 9, expires_on)
    bind_str(ins, 10, source_ref)
    bind_int(ins, 11, user.userid)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    let lins = prepare_stmt(
      self.conn,
      "INSERT INTO hour_ledger (id, workspace_id, domain_id, package_id, student_id, event_key, kind, sub_account, delta_minutes, approved_by, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'grant', 'available', ?, ?, ?, ?, ?)",
    )
    bind_str(lins, 1, next_id("ldg"))
    bind_str(lins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(lins, 3, DEFAULT_DOMAIN_ID)
    bind_str(lins, 4, pid)
    bind_str(lins, 5, student_id)
    bind_str(lins, 6, "grant:" + pid)
    bind_int(lins, 7, granted_minutes)
    bind_int(lins, 8, user.userid)
    bind_str(lins, 9, "核准授时来源：" + source_ref)
    bind_str(lins, 10, now)
    bind_str(lins, 11, now)
    step_and_finalize(lins)

    let resp = json_obj_of([
      ("id", Json::string(pid)),
      ("student_id", Json::string(student_id)),
      ("course_scope", Json::string(course_scope)),
      ("granted_minutes", json_int_num(granted_minutes)),
      ("available_minutes", json_int_num(granted_minutes)),
      ("expires_on", Json::string(expires_on)),
      ("source_ref", Json::string(source_ref)),
      ("approved_by", json_int_num(user.userid)),
      ("status", Json::string("active")),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "create_hour_package",
      "hour_package",
      pid,
      after_version=1,
      reason=source_ref,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "create_hour_package", body, 201, resp)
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
pub fn Store::list_hour_adjustments(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let _ = user
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ha.id, ha.student_id, st.name, ha.package_id, ha.kind, ha.delta_minutes, ha.reason, ha.requested_by, ha.approved_by, ha.review_note, ha.status, ha.created_at, ha.row_version FROM hour_adjustment_requests ha JOIN students st ON st.id = ha.student_id WHERE ha.workspace_id = ? AND ha.domain_id = ? ORDER BY ha.created_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("student_id", Json::string(col_str(stmt, 1))),
        ("student_name", Json::string(col_str(stmt, 2))),
        ("package_id", Json::string(col_str(stmt, 3))),
        ("kind", Json::string(col_str(stmt, 4))),
        ("delta_minutes", json_int_num(col_int(stmt, 5))),
        ("reason", Json::string(col_str(stmt, 6))),
        ("requested_by", json_int_num(col_int(stmt, 7))),
        ("approved_by", json_int_num(col_int(stmt, 8))),
        ("review_note", Json::string(col_str(stmt, 9))),
        ("status", Json::string(col_str(stmt, 10))),
        ("created_at", Json::string(col_str(stmt, 11))),
        ("version", json_int_num(col_int(stmt, 12))),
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
pub fn Store::request_hour_adjustment(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_academic && !user.is_admin && !user.is_teacher {
    raise @plugin_kit.Forbidden("无权发起课时调整申请")
  }
  match self.check_idempotency(idem_key, "request_hour_adjustment", body) {
    Some(cached) => return cached
    None => ()
  }
  let student_id = json_str(body, "student_id")
  let package_id = json_str(body, "package_id")
  let kind = json_str(body, "kind", default_val="adjust_add")
  let delta_minutes = json_int(body, "delta_minutes", default_val=0)
  let reason = json_str(body, "reason")
  if student_id == "" || reason == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "学员与调整原因为必填项")
  }
  if kind != "expire" && delta_minutes <= 0 {
    raise @plugin_kit.BadRequest("INVALID_MINUTES", "调整分钟数必须为正整数")
  }

  let aid = next_id("hadj")
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO hour_adjustment_requests (id, workspace_id, domain_id, student_id, package_id, kind, delta_minutes, reason, requested_by, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
    )
    bind_str(ins, 1, aid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, student_id)
    bind_str(ins, 5, package_id)
    bind_str(ins, 6, kind)
    bind_int(ins, 7, delta_minutes)
    bind_str(ins, 8, reason)
    bind_int(ins, 9, user.userid)
    bind_str(ins, 10, now)
    bind_str(ins, 11, now)
    step_and_finalize(ins)

    let resp = json_obj_of([
      ("id", Json::string(aid)),
      ("student_id", Json::string(student_id)),
      ("package_id", Json::string(package_id)),
      ("kind", Json::string(kind)),
      ("delta_minutes", json_int_num(delta_minutes)),
      ("reason", Json::string(reason)),
      ("requested_by", json_int_num(user.userid)),
      ("status", Json::string("pending")),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "request_hour_adjustment",
      "hour_adjustment",
      aid,
      after_version=1,
      reason~,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "request_hour_adjustment", body, 201, resp)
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
/// Independently approve or reject an hour adjustment (self-approval strictly forbidden!).
/// Supports: gift, adjust_add, adjust_deduct, freeze (available->frozen zero-sum),
/// unfreeze (frozen->available zero-sum), expire (remaining available+frozen -> expired),
/// transfer_convert, and extend_restricted (restricted->available).
pub fn Store::review_hour_adjustment(
  self : Store,
  adj_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(user)
  let scope = "review_hour_adjustment:" + adj_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let decision = json_str(body, "decision")
  let note = json_str(body, "note")
  let expected_ver = json_int(body, "expected_version", default_val=0)
  if decision != "approved" && decision != "rejected" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "decision 必须为 approved 或 rejected")
  }

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT student_id, package_id, kind, delta_minutes, reason, requested_by, status, row_version FROM hour_adjustment_requests WHERE id = ?",
    )
    bind_str(stmt, 1, adj_id)
    let mut stu_id = ""
    let mut pkg_id = ""
    let mut kind = ""
    let mut delta = 0
    let mut reason = ""
    let mut req_by = 0
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      stu_id = col_str(stmt, 0)
      pkg_id = col_str(stmt, 1)
      kind = col_str(stmt, 2)
      delta = col_int(stmt, 3)
      reason = col_str(stmt, 4)
      req_by = col_int(stmt, 5)
      st = col_str(stmt, 6)
      cur_ver = col_int(stmt, 7)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("课时调整申请不存在")
    }
    if st != "pending" {
      raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该课时调整申请已处理")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "版本冲突")
    }
    // Strict separation of duties: requester cannot self-approve!
    if req_by == user.userid {
      raise @plugin_kit.Forbidden("禁止自提自审：申请人不可自行审批本人发起的课时调整")
    }

    let now = @plugin_kit.now_iso()
    if decision == "approved" {
      // Pick target package if not specified
      if pkg_id == "" {
        let pstmt = prepare_stmt(
          self.conn,
          "SELECT id FROM hour_packages WHERE student_id = ? ORDER BY expires_on ASC LIMIT 1",
        )
        bind_str(pstmt, 1, stu_id)
        if step_row(pstmt) {
          pkg_id = col_str(pstmt, 0)
        }
        pstmt.finalize() catch { _ => () }
      }
      if pkg_id == "" {
        raise @plugin_kit.NotFound("未找到该学员可操作的课时包")
      }

      let pinfo = prepare_stmt(
        self.conn,
        "SELECT available_minutes, frozen_minutes, restricted_minutes, status FROM hour_packages WHERE id = ?",
      )
      bind_str(pinfo, 1, pkg_id)
      let mut avail = 0
      let mut frozen = 0
      let mut restr = 0
      let mut p_st = ""
      let mut p_found = false
      if step_row(pinfo) {
        p_found = true
        avail = col_int(pinfo, 0)
        frozen = col_int(pinfo, 1)
        restr = col_int(pinfo, 2)
        p_st = col_str(pinfo, 3)
      }
      pinfo.finalize() catch { _ => () }
      if !p_found {
        raise @plugin_kit.NotFound("指定课时包不存在")
      }

      let post_ledger = fn(
        ev_suffix : String,
        lkind : String,
        sub_acc : String,
        d_min : Int32,
      ) -> Unit raise @plugin_kit.ApiFail {
        let lins = prepare_stmt(
          self.conn,
          "INSERT INTO hour_ledger (id, workspace_id, domain_id, package_id, student_id, event_key, kind, sub_account, delta_minutes, approved_by, reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        bind_str(lins, 1, next_id("ldg"))
        bind_str(lins, 2, DEFAULT_WORKSPACE_ID)
        bind_str(lins, 3, DEFAULT_DOMAIN_ID)
        bind_str(lins, 4, pkg_id)
        bind_str(lins, 5, stu_id)
        bind_str(lins, 6, "adj:" + adj_id + ":" + ev_suffix)
        bind_str(lins, 7, lkind)
        bind_str(lins, 8, sub_acc)
        bind_int(lins, 9, d_min)
        bind_int(lins, 10, user.userid)
        bind_str(lins, 11, reason)
        bind_str(lins, 12, now)
        bind_str(lins, 13, now)
        step_and_finalize(lins)
      }

      if kind == "gift" || kind == "adjust_add" || kind == "transfer_convert" {
        if p_st == "expired" {
          raise @plugin_kit.Conflict("PACKAGE_EXPIRED", "不可向已失效课时包直接增补可用分钟")
        }
        post_ledger("add", kind, "available", delta)
        let pupd = prepare_stmt(
          self.conn,
          "UPDATE hour_packages SET granted_minutes = granted_minutes + ?, available_minutes = available_minutes + ?, status = 'active', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_int(pupd, 1, delta)
        bind_int(pupd, 2, delta)
        bind_str(pupd, 3, now)
        bind_str(pupd, 4, pkg_id)
        step_and_finalize(pupd)
      } else if kind == "adjust_deduct" {
        if avail < delta {
          raise @plugin_kit.Conflict("INSUFFICIENT_BALANCE", "可用余额不足，禁止扣减至负值")
        }
        post_ledger("deduct", "adjust_deduct", "available", -delta)
        let pupd = prepare_stmt(
          self.conn,
          "UPDATE hour_packages SET available_minutes = available_minutes - ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_int(pupd, 1, delta)
        bind_str(pupd, 2, now)
        bind_str(pupd, 3, pkg_id)
        step_and_finalize(pupd)
      } else if kind == "freeze" {
        // Zero-sum sub-account transfer: available -> frozen
        if avail < delta {
          raise @plugin_kit.Conflict("INSUFFICIENT_BALANCE", "可用余额不足以冻结 \{delta} 分钟")
        }
        post_ledger("frz_out", "freeze_out", "available", -delta)
        post_ledger("frz_in", "freeze_in", "frozen", delta)
        let pupd = prepare_stmt(
          self.conn,
          "UPDATE hour_packages SET available_minutes = available_minutes - ?, frozen_minutes = frozen_minutes + ?, status = 'frozen', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_int(pupd, 1, delta)
        bind_int(pupd, 2, delta)
        bind_str(pupd, 3, now)
        bind_str(pupd, 4, pkg_id)
        step_and_finalize(pupd)
      } else if kind == "unfreeze" {
        // Zero-sum sub-account transfer: frozen -> available
        if frozen < delta {
          raise @plugin_kit.Conflict("INSUFFICIENT_FROZEN", "冻结余额不足以解冻 \{delta} 分钟")
        }
        post_ledger("unfrz_out", "unfreeze_out", "frozen", -delta)
        post_ledger("unfrz_in", "unfreeze_in", "available", delta)
        let pupd = prepare_stmt(
          self.conn,
          "UPDATE hour_packages SET available_minutes = available_minutes + ?, frozen_minutes = frozen_minutes - ?, status = CASE WHEN frozen_minutes - ? = 0 THEN 'active' ELSE 'frozen' END, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_int(pupd, 1, delta)
        bind_int(pupd, 2, delta)
        bind_int(pupd, 3, delta)
        bind_str(pupd, 4, now)
        bind_str(pupd, 5, pkg_id)
        step_and_finalize(pupd)
      } else if kind == "expire" {
        // Expire remaining available AND frozen into expired sub-account (never re-deducts history!)
        if avail > 0 {
          post_ledger("exp_av_out", "expire_avail", "available", -avail)
          post_ledger("exp_av_in", "expire_avail", "expired", avail)
        }
        if frozen > 0 {
          post_ledger("exp_fz_out", "expire_frozen", "frozen", -frozen)
          post_ledger("exp_fz_in", "expire_frozen", "expired", frozen)
        }
        let total_exp = avail + frozen
        let pupd = prepare_stmt(
          self.conn,
          "UPDATE hour_packages SET available_minutes = 0, frozen_minutes = 0, expired_minutes = expired_minutes + ?, status = 'expired', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_int(pupd, 1, total_exp)
        bind_str(pupd, 2, now)
        bind_str(pupd, 3, pkg_id)
        step_and_finalize(pupd)
      } else if kind == "extend_restricted" {
        if restr < delta {
          raise @plugin_kit.Conflict("INSUFFICIENT_RESTRICTED", "受限余额不足以延展")
        }
        post_ledger("ext_out", "extend_restricted", "restricted", -delta)
        post_ledger("ext_in", "extend_restricted", "available", delta)
        let pupd = prepare_stmt(
          self.conn,
          "UPDATE hour_packages SET restricted_minutes = restricted_minutes - ?, available_minutes = available_minutes + ?, status = 'active', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_int(pupd, 1, delta)
        bind_int(pupd, 2, delta)
        bind_str(pupd, 3, now)
        bind_str(pupd, 4, pkg_id)
        step_and_finalize(pupd)
      }
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE hour_adjustment_requests SET status = ?, approved_by = ?, review_note = ?, package_id = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, decision)
    bind_int(upd, 2, user.userid)
    bind_str(upd, 3, note)
    bind_str(upd, 4, pkg_id)
    bind_str(upd, 5, now)
    bind_str(upd, 6, adj_id)
    bind_int(upd, 7, cur_ver)
    step_and_finalize(upd)

    let resp = json_obj_of([
      ("id", Json::string(adj_id)),
      ("student_id", Json::string(stu_id)),
      ("package_id", Json::string(pkg_id)),
      ("kind", Json::string(kind)),
      ("delta_minutes", json_int_num(delta)),
      ("status", Json::string(decision)),
      ("approved_by", json_int_num(user.userid)),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "review_hour_adjustment",
      "hour_adjustment",
      adj_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason=note,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 200, resp)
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
/// Get student hour ledger strictly scoped to authorized caller.
/// Verifies conservation invariant: ledger sum by sub_account == package sub_account totals!
pub fn Store::get_student_hour_ledger(
  self : Store,
  student_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let is_guardian_only = user.is_guardian && !user.is_academic && !user.is_admin &&
    !user.is_reviewer
  if is_guardian_only {
    let linked = self.guardian_student_ids(user.userid)
    if !linked.contains(student_id) {
      raise @plugin_kit.NotFound("学员不存在")
    }
  } else if user.is_teacher && !user.is_academic && !user.is_admin &&
    !user.is_reviewer {
    raise @plugin_kit.NotFound("学员不存在")
  }

  let sstmt = prepare_stmt(
    self.conn,
    "SELECT code, name FROM students WHERE id = ? AND workspace_id = ?",
  )
  bind_str(sstmt, 1, student_id)
  bind_str(sstmt, 2, DEFAULT_WORKSPACE_ID)
  let mut s_code = ""
  let mut s_name = ""
  if !step_row(sstmt) {
    sstmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("学员不存在")
  }
  s_code = col_str(sstmt, 0)
  s_name = col_str(sstmt, 1)
  sstmt.finalize() catch { _ => () }

  let pstmt = prepare_stmt(
    self.conn,
    "SELECT hp.id, hp.course_scope, COALESCE(cr.name, hp.course_scope), COALESCE(cr.standard_minutes, 45), hp.granted_minutes, hp.available_minutes, hp.frozen_minutes, hp.expired_minutes, hp.restricted_minutes, hp.expires_on, hp.source_ref, hp.status FROM hour_packages hp LEFT JOIN courses cr ON cr.id = hp.course_scope WHERE hp.student_id = ? ORDER BY hp.expires_on ASC",
  )
  bind_str(pstmt, 1, student_id)
  let packages : Array[Json] = []
  let mut avail_total = 0
  let mut frozen_total = 0
  let mut expired_total = 0
  let mut restricted_total = 0
  while step_row(pstmt) {
    let std_m = col_int(pstmt, 3)
    let av = col_int(pstmt, 5)
    let fr = col_int(pstmt, 6)
    let ex = col_int(pstmt, 7)
    let re = col_int(pstmt, 8)
    avail_total = avail_total + av
    frozen_total = frozen_total + fr
    expired_total = expired_total + ex
    restricted_total = restricted_total + re
    packages.push(
      json_obj_of([
        ("id", Json::string(col_str(pstmt, 0))),
        ("course_scope", Json::string(col_str(pstmt, 1))),
        ("course_name", Json::string(col_str(pstmt, 2))),
        ("standard_minutes", json_int_num(std_m)),
        ("granted_minutes", json_int_num(col_int(pstmt, 4))),
        ("available_minutes", json_int_num(av)),
        ("display_lessons", Json::string(format_display_lessons(av, std_m))),
        ("frozen_minutes", json_int_num(fr)),
        ("expired_minutes", json_int_num(ex)),
        ("restricted_minutes", json_int_num(re)),
        ("expires_on", Json::string(col_str(pstmt, 9))),
        ("source_ref", Json::string(col_str(pstmt, 10))),
        ("status", Json::string(col_str(pstmt, 11))),
      ]),
    )
  }
  pstmt.finalize() catch { _ => () }

  let lstmt = prepare_stmt(
    self.conn,
    "SELECT id, package_id, event_key, kind, sub_account, delta_minutes, attendance_id, reverses_id, approved_by, reason, created_at FROM hour_ledger WHERE student_id = ? ORDER BY created_at DESC, id DESC",
  )
  bind_str(lstmt, 1, student_id)
  let entries : Array[Json] = []
  let mut ldg_avail = 0
  let mut ldg_frozen = 0
  let mut ldg_expired = 0
  let mut ldg_restricted = 0
  while step_row(lstmt) {
    let sub = col_str(lstmt, 4)
    let d = col_int(lstmt, 5)
    if sub == "available" {
      ldg_avail = ldg_avail + d
    } else if sub == "frozen" {
      ldg_frozen = ldg_frozen + d
    } else if sub == "expired" {
      ldg_expired = ldg_expired + d
    } else if sub == "restricted" {
      ldg_restricted = ldg_restricted + d
    }
    entries.push(
      json_obj_of([
        ("id", Json::string(col_str(lstmt, 0))),
        ("package_id", Json::string(col_str(lstmt, 1))),
        ("event_key", Json::string(col_str(lstmt, 2))),
        ("kind", Json::string(col_str(lstmt, 3))),
        ("sub_account", Json::string(sub)),
        ("delta_minutes", json_int_num(d)),
        ("attendance_id", Json::string(col_str(lstmt, 6))),
        ("reverses_id", Json::string(col_str(lstmt, 7))),
        ("approved_by", json_int_num(col_int(lstmt, 8))),
        ("reason", Json::string(col_str(lstmt, 9))),
        ("created_at", Json::string(col_str(lstmt, 10))),
      ]),
    )
  }
  lstmt.finalize() catch { _ => () }

  let reconciled = ldg_avail == avail_total &&
    ldg_frozen == frozen_total &&
    ldg_expired == expired_total &&
    ldg_restricted == restricted_total

  json_obj_of([
    ("student_id", Json::string(student_id)),
    ("student_code", Json::string(s_code)),
    ("student_name", Json::string(s_name)),
    ("available_minutes", json_int_num(avail_total)),
    ("frozen_minutes", json_int_num(frozen_total)),
    ("expired_minutes", json_int_num(expired_total)),
    ("restricted_minutes", json_int_num(restricted_total)),
    ("ledger_reconciled", Json::boolean(reconciled)),
    ("ledger_sum_available", json_int_num(ldg_avail)),
    ("ledger_sum_frozen", json_int_num(ldg_frozen)),
    ("ledger_sum_expired", json_int_num(ldg_expired)),
    ("ledger_sum_restricted", json_int_num(ldg_restricted)),
    ("packages", Json::array(packages)),
    ("entries", Json::array(entries)),
    ("as_of", Json::string(@plugin_kit.now_iso())),
  ])
}
