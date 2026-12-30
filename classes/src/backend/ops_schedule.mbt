///|
/// Scheduling engine, conflict checks (half-open [start,end), teacher, room,
/// student, resource blocks, cross-campus travel buffer, qualification, capacity, DST),
/// session lifecycle (publish, start, reschedule, substitute, cancel with exact reversal).

///|
pub(all) struct ConflictItem {
  kind : String
  resource_id : String
  conflicting_session_id : String
  message : String
}

///|
fn ConflictItem::to_json(self : ConflictItem) -> Json {
  json_obj_of([
    ("kind", Json::string(self.kind)),
    ("resource_id", Json::string(self.resource_id)),
    ("conflicting_session_id", Json::string(self.conflicting_session_id)),
    ("message", Json::string(self.message)),
  ])
}

///|
fn Store::find_conflicts(
  self : Store,
  class_id : String,
  campus_id : String,
  room_id : String,
  teacher_id : String,
  start_ms : Int64,
  end_ms : Int64,
  exclude_session_id~ : String = "",
) -> Array[ConflictItem] raise @plugin_kit.ApiFail {
  let conflicts : Array[ConflictItem] = []
  let travel_buf = self.get_travel_buffer_minutes()

  // 1. Check course qualification rule vs teacher qualifications + status
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT cr.qualification_rule, cl.capacity, (SELECT COUNT(1) FROM enrollments e WHERE e.class_id = cl.id AND e.status = 'active') FROM classes cl JOIN courses cr ON cr.id = cl.course_id WHERE cl.id = ?",
  )
  bind_str(cstmt, 1, class_id)
  let mut qual_rule = ""
  let mut enrolled_cnt = 0
  let mut cls_found = false
  if step_row(cstmt) {
    cls_found = true
    qual_rule = col_str(cstmt, 0)
    enrolled_cnt = col_int(cstmt, 2)
  }
  cstmt.finalize() catch { _ => () }
  if !cls_found {
    conflicts.push({
      kind: "class_not_found",
      resource_id: class_id,
      conflicting_session_id: "",
      message: "班级不存在",
    })
    return conflicts
  }

  // Room capacity & campus check
  let rstmt = prepare_stmt(
    self.conn,
    "SELECT campus_id, capacity, name, status FROM rooms WHERE id = ?",
  )
  bind_str(rstmt, 1, room_id)
  let mut r_campus = ""
  let mut r_cap = 0
  let mut r_name = ""
  let mut r_status = ""
  let mut r_found = false
  if step_row(rstmt) {
    r_found = true
    r_campus = col_str(rstmt, 0)
    r_cap = col_int(rstmt, 1)
    r_name = col_str(rstmt, 2)
    r_status = col_str(rstmt, 3)
  }
  rstmt.finalize() catch { _ => () }
  if !r_found || r_status != "active" {
    conflicts.push({
      kind: "room_unavailable",
      resource_id: room_id,
      conflicting_session_id: "",
      message: "教室不存在或已停用",
    })
  } else {
    if r_campus != campus_id {
      conflicts.push({
        kind: "room_campus_mismatch",
        resource_id: room_id,
        conflicting_session_id: "",
        message: "教室 \{r_name} 不属于所选校区",
      })
    }
    if enrolled_cnt > r_cap {
      conflicts.push({
        kind: "room_capacity_exceeded",
        resource_id: room_id,
        conflicting_session_id: "",
        message: "教室 \{r_name} 容量（\{r_cap}）小于班级在读人数（\{enrolled_cnt}）",
      })
    }
  }

  // Teacher status & qualification check
  let tstmt = prepare_stmt(
    self.conn,
    "SELECT name, qualification_json, status FROM teachers WHERE id = ?",
  )
  bind_str(tstmt, 1, teacher_id)
  let mut t_name = ""
  let mut t_qual = "[]"
  let mut t_status = ""
  let mut t_found = false
  if step_row(tstmt) {
    t_found = true
    t_name = col_str(tstmt, 0)
    t_qual = col_str(tstmt, 1)
    t_status = col_str(tstmt, 2)
  }
  tstmt.finalize() catch { _ => () }
  if !t_found || t_status != "active" {
    conflicts.push({
      kind: "teacher_inactive",
      resource_id: teacher_id,
      conflicting_session_id: "",
      message: "授课教师不存在或已离职/停用",
    })
  } else if !teacher_has_qualification(t_qual, qual_rule) {
    conflicts.push({
      kind: "teacher_qualification_mismatch",
      resource_id: teacher_id,
      conflicting_session_id: "",
      message: "教师 \{t_name} 未具备该课程所需资质（\{qual_rule}）",
    })
  }

  // 2. Check existing active sessions (not cancelled/rescheduled) for room, teacher, and cross-campus travel buffer
  let sstmt = prepare_stmt(
    self.conn,
    "SELECT id, campus_id, room_id, teacher_id, start_ms, end_ms, start_at, end_at FROM sessions WHERE workspace_id = ? AND domain_id = ? AND status NOT IN ('cancelled','rescheduled')",
  )
  bind_str(sstmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(sstmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(sstmt) {
    let sid = col_str(sstmt, 0)
    if exclude_session_id != "" && sid == exclude_session_id {
      continue
    }
    let s_cmp = col_str(sstmt, 1)
    let s_rm = col_str(sstmt, 2)
    let s_tch = col_str(sstmt, 3)
    let s_start = col_int64(sstmt, 4)
    let s_end = col_int64(sstmt, 5)
    let s_start_iso = col_str(sstmt, 6)
    let s_end_iso = col_str(sstmt, 7)

    if s_rm == room_id && intervals_overlap(start_ms, end_ms, s_start, s_end) {
      conflicts.push({
        kind: "room_conflict",
        resource_id: room_id,
        conflicting_session_id: sid,
        message: "教室时间冲突：与课次 \{sid}（\{s_start_iso}–\{s_end_iso}）重叠",
      })
    }

    if s_tch == teacher_id {
      if intervals_overlap(start_ms, end_ms, s_start, s_end) {
        conflicts.push({
          kind: "teacher_conflict",
          resource_id: teacher_id,
          conflicting_session_id: sid,
          message: "教师时间冲突：与课次 \{sid}（\{s_start_iso}–\{s_end_iso}）重叠",
        })
      } else if violates_travel_buffer(
        campus_id,
        start_ms,
        end_ms,
        s_cmp,
        s_start,
        s_end,
        travel_buf,
      ) {
        conflicts.push({
          kind: "cross_campus_travel_buffer",
          resource_id: teacher_id,
          conflicting_session_id: sid,
          message: "跨校区交通缓冲不足（需至少 \{travel_buf} 分钟）：与课次 \{sid} 跨校区衔接过紧",
        })
      }
    }
  }
  sstmt.finalize() catch { _ => () }

  // 3. Check resource_blocks for teacher & room
  let bstmt = prepare_stmt(
    self.conn,
    "SELECT id, resource_type, resource_id, start_ms, end_ms, reason FROM resource_blocks WHERE workspace_id = ? AND domain_id = ?",
  )
  bind_str(bstmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(bstmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(bstmt) {
    let bid = col_str(bstmt, 0)
    let rtype = col_str(bstmt, 1)
    let rid = col_str(bstmt, 2)
    let b_start = col_int64(bstmt, 3)
    let b_end = col_int64(bstmt, 4)
    let breason = col_str(bstmt, 5)
    if !intervals_overlap(start_ms, end_ms, b_start, b_end) {
      continue
    }
    if rtype == "teacher" && rid == teacher_id {
      conflicts.push({
        kind: "teacher_blocked",
        resource_id: teacher_id,
        conflicting_session_id: bid,
        message: "教师在不可用阻塞时段内（\{breason}）",
      })
    }
    if rtype == "room" && rid == room_id {
      conflicts.push({
        kind: "room_blocked",
        resource_id: room_id,
        conflicting_session_id: bid,
        message: "教室在不可用阻塞时段内（\{breason}）",
      })
    }
  }
  bstmt.finalize() catch { _ => () }

  // 4. Check enrolled students overlap with other active sessions
  let st_stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT e.student_id, s.id, s.start_ms, s.end_ms FROM enrollments e JOIN session_students ss ON ss.student_id = e.student_id JOIN sessions s ON s.id = ss.session_id WHERE e.class_id = ? AND e.status = 'active' AND s.status NOT IN ('cancelled','rescheduled')",
  )
  bind_str(st_stmt, 1, class_id)
  while step_row(st_stmt) {
    let stu_id = col_str(st_stmt, 0)
    let other_ses = col_str(st_stmt, 1)
    if exclude_session_id != "" && other_ses == exclude_session_id {
      continue
    }
    let o_start = col_int64(st_stmt, 2)
    let o_end = col_int64(st_stmt, 3)
    if intervals_overlap(start_ms, end_ms, o_start, o_end) {
      conflicts.push({
        kind: "student_conflict",
        resource_id: stu_id,
        conflicting_session_id: other_ses,
        message: "班内学员时间冲突：与课次 \{other_ses} 重叠（已脱敏）",
      })
    }
  }
  st_stmt.finalize() catch { _ => () }

  conflicts
}

///|
fn Store::suggest_available_slots(
  self : Store,
  class_id : String,
  campus_id : String,
  room_id : String,
  teacher_id : String,
  base_start_ms : Int64,
  duration_ms : Int64,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let step_ms = 30L * 60_000L
  let mut probe = base_start_ms + step_ms
  let mut tries = 0
  while out.length() < 3 && tries < 16 {
    let cs = self.find_conflicts(
      class_id,
      campus_id,
      room_id,
      teacher_id,
      probe,
      probe + duration_ms,
    )
    if cs.is_empty() {
      out.push(
        json_obj_of([
          ("start_at", Json::string(format_utc_sec(probe))),
          (
            "end_at",
            Json::string(format_utc_sec(probe + duration_ms)),
          ),
        ]),
      )
    }
    probe = probe + step_ms
    tries = tries + 1
  }
  out
}

///|
fn Store::expand_schedule_windows(
  self : Store,
  body : Map[String, Json],
) -> (String, String, String, String, String, Array[(Int64, Int64)]) raise @plugin_kit.ApiFail {
  let class_id = json_str(body, "class_id")
  let campus_id = json_str(body, "campus_id")
  let room_id = json_str(body, "room_id")
  let teacher_id = json_str(body, "teacher_id")
  if class_id == "" || campus_id == "" || room_id == "" || teacher_id == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_FIELDS",
      "class_id、campus_id、room_id、teacher_id 均为必填",
    )
  }

  // Fetch course standard_minutes as default duration
  let dstmt = prepare_stmt(
    self.conn,
    "SELECT cr.standard_minutes FROM classes cl JOIN courses cr ON cr.id = cl.course_id WHERE cl.id = ?",
  )
  bind_str(dstmt, 1, class_id)
  let mut std_min = 45
  if step_row(dstmt) {
    std_min = col_int(dstmt, 0)
  }
  dstmt.finalize() catch { _ => () }

  let (first_start, first_end, tz) = resolve_session_window(
    body,
    default_duration=std_min,
  )
  let repeat_weeks_raw = json_int(body, "repeat_weeks", default_val=1)
  let repeat_weeks = if repeat_weeks_raw < 1 {
    1
  } else if repeat_weeks_raw > 24 {
    24
  } else {
    repeat_weeks_raw
  }
  let skip_dates = json_str_arr(body, "skip_dates")
  let week_ms = 7L * 24L * 3600L * 1000L

  let windows : Array[(Int64, Int64)] = []
  let mut i = 0
  while i < repeat_weeks {
    let s = first_start + i.to_int64() * week_ms
    let e = first_end + i.to_int64() * week_ms
    let date_utc = @plugin_kit.format_date_utc(s)
    if !skip_dates.contains(date_utc) {
      windows.push((s, e))
    }
    i = i + 1
  }
  (class_id, campus_id, room_id, teacher_id, tz, windows)
}

///|
fn compute_preview_digest(
  class_id : String,
  campus_id : String,
  room_id : String,
  teacher_id : String,
  tz : String,
  windows : Array[(Int64, Int64)],
) -> String {
  let sb = StringBuilder::new()
  sb.write_string(class_id)
  sb.write_char('|')
  sb.write_string(campus_id)
  sb.write_char('|')
  sb.write_string(room_id)
  sb.write_char('|')
  sb.write_string(teacher_id)
  sb.write_char('|')
  sb.write_string(tz)
  for w in windows {
    sb.write_char('|')
    sb.write_string(w.0.to_string())
    sb.write_char('-')
    sb.write_string(w.1.to_string())
  }
  @plugin_kit.sha256_hex(@utf8.encode(sb.to_string()))
}

///|
pub fn Store::preview_schedule(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let _ = user
  let (class_id, campus_id, room_id, teacher_id, tz, windows) = self.expand_schedule_windows(
    body,
  )
  let digest = compute_preview_digest(
    class_id,
    campus_id,
    room_id,
    teacher_id,
    tz,
    windows,
  )

  let slots_json : Array[Json] = []
  let all_conflicts : Array[Json] = []
  let mut has_conflict = false

  for w in windows {
    let cs = self.find_conflicts(
      class_id,
      campus_id,
      room_id,
      teacher_id,
      w.0,
      w.1,
    )
    let cs_json = cs.map(fn(c) { c.to_json() })
    if !cs.is_empty() {
      has_conflict = true
      for c in cs_json {
        all_conflicts.push(c)
      }
    }
    let suggestions = if !cs.is_empty() {
      self.suggest_available_slots(
        class_id,
        campus_id,
        room_id,
        teacher_id,
        w.0,
        w.1 - w.0,
      )
    } else {
      []
    }
    slots_json.push(
      json_obj_of([
        ("start_at", Json::string(format_utc_sec(w.0))),
        ("end_at", Json::string(format_utc_sec(w.1))),
        ("timezone", Json::string(tz)),
        ("ok", Json::boolean(cs.is_empty())),
        ("conflicts", Json::array(cs_json)),
        ("suggested_slots", Json::array(suggestions)),
      ]),
    )
  }

  json_obj_of([
    ("preview_digest", Json::string(digest)),
    ("can_commit", Json::boolean(!has_conflict && !windows.is_empty())),
    ("travel_buffer_minutes", json_int_num(self.get_travel_buffer_minutes())),
    ("timezone", Json::string(tz)),
    ("slots", Json::array(slots_json)),
    ("conflicts", Json::array(all_conflicts)),
  ])
}

///|
pub fn Store::commit_schedule(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  match self.check_idempotency(idem_key, "commit_schedule", body) {
    Some(cached) => return cached
    None => ()
  }
  let (class_id, campus_id, room_id, teacher_id, tz, windows) = self.expand_schedule_windows(
    body,
  )
  if windows.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_SCHEDULE", "没有可生成的课次窗口")
  }
  let expected_digest = json_str(body, "preview_digest")
  let computed_digest = compute_preview_digest(
    class_id,
    campus_id,
    room_id,
    teacher_id,
    tz,
    windows,
  )
  if expected_digest != "" && expected_digest != computed_digest {
    raise @plugin_kit.Conflict(
      "PREVIEW_DIGEST_MISMATCH",
      "排课参数与预览摘要不一致，请重新预览后再提交",
    )
  }
  let auto_publish = json_bool(body, "auto_publish", default_val=false)

  self.begin_tx()
  try {
    // Re-check all conflicts inside serialized BEGIN IMMEDIATE transaction
    for w in windows {
      let cs = self.find_conflicts(
        class_id,
        campus_id,
        room_id,
        teacher_id,
        w.0,
        w.1,
      )
      if !cs.is_empty() {
        let first = cs[0]
        raise @plugin_kit.Conflict(first.kind.to_upper(), first.message)
      }
    }

    // Load teacher name snapshot & active policy version
    let tstmt = prepare_stmt(
      self.conn,
      "SELECT name FROM teachers WHERE id = ?",
    )
    bind_str(tstmt, 1, teacher_id)
    let mut teacher_name = ""
    if step_row(tstmt) {
      teacher_name = col_str(tstmt, 0)
    }
    tstmt.finalize() catch { _ => () }

    let pol_ver = {
      let pv = query_single_int(
        self.conn,
        "SELECT COALESCE(MAX(version_no), 1) FROM consumption_policies WHERE status = 'active'",
      )
      if pv <= 0 { 1 } else { pv }
    }

    let enrolled_students : Array[String] = []
    let estmt = prepare_stmt(
      self.conn,
      "SELECT student_id FROM enrollments WHERE class_id = ? AND status = 'active'",
    )
    bind_str(estmt, 1, class_id)
    while step_row(estmt) {
      enrolled_students.push(col_str(estmt, 0))
    }
    estmt.finalize() catch { _ => () }

    let now = @plugin_kit.now_iso()
    let run_id = next_id("srun")
    let rins = prepare_stmt(
      self.conn,
      "INSERT INTO schedule_runs (id, workspace_id, domain_id, rule_json, timezone, preview_digest, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'committed', ?, ?, ?)",
    )
    bind_str(rins, 1, run_id)
    bind_str(rins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(rins, 3, DEFAULT_DOMAIN_ID)
    bind_str(rins, 4, Json::object(body).stringify())
    bind_str(rins, 5, tz)
    bind_str(rins, 6, computed_digest)
    bind_int(rins, 7, user.userid)
    bind_str(rins, 8, now)
    bind_str(rins, 9, now)
    step_and_finalize(rins)

    let created : Array[Json] = []
    let ses_status = if auto_publish { "published" } else { "planned" }

    for w in windows {
      let sid = next_id("ses")
      let s_iso = format_utc_sec(w.0)
      let e_iso = format_utc_sec(w.1)
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO sessions (id, workspace_id, domain_id, class_id, campus_id, room_id, teacher_id, teacher_snapshot_name, original_teacher_id, original_teacher_name, start_at, end_at, start_ms, end_ms, timezone, policy_version, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins, 1, sid)
      bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ins, 3, DEFAULT_DOMAIN_ID)
      bind_str(ins, 4, class_id)
      bind_str(ins, 5, campus_id)
      bind_str(ins, 6, room_id)
      bind_str(ins, 7, teacher_id)
      bind_str(ins, 8, teacher_name)
      bind_str(ins, 9, teacher_id)
      bind_str(ins, 10, teacher_name)
      bind_str(ins, 11, s_iso)
      bind_str(ins, 12, e_iso)
      bind_int64(ins, 13, w.0)
      bind_int64(ins, 14, w.1)
      bind_str(ins, 15, tz)
      bind_int(ins, 16, pol_ver)
      bind_str(ins, 17, ses_status)
      bind_str(ins, 18, now)
      bind_str(ins, 19, now)
      step_and_finalize(ins)

      for stu_id in enrolled_students {
        let ss = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO session_students (id, workspace_id, domain_id, session_id, student_id, attendance_scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'regular', ?, ?)",
        )
        bind_str(ss, 1, next_id("ss"))
        bind_str(ss, 2, DEFAULT_WORKSPACE_ID)
        bind_str(ss, 3, DEFAULT_DOMAIN_ID)
        bind_str(ss, 4, sid)
        bind_str(ss, 5, stu_id)
        bind_str(ss, 6, now)
        bind_str(ss, 7, now)
        step_and_finalize(ss)
      }

      created.push(
        json_obj_of([
          ("id", Json::string(sid)),
          ("class_id", Json::string(class_id)),
          ("campus_id", Json::string(campus_id)),
          ("room_id", Json::string(room_id)),
          ("teacher_id", Json::string(teacher_id)),
          ("start_at", Json::string(s_iso)),
          ("end_at", Json::string(e_iso)),
          ("timezone", Json::string(tz)),
          ("status", Json::string(ses_status)),
          ("version", json_int_num(1)),
        ]),
      )
    }

    let resp = json_obj_of([
      ("schedule_run_id", Json::string(run_id)),
      ("preview_digest", Json::string(computed_digest)),
      ("created_count", json_int_num(created.length())),
      ("sessions", Json::array(created)),
    ])
    self.append_audit(
      user,
      "commit_schedule",
      "schedule_run",
      run_id,
      after_version=1,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "commit_schedule", body, 201, resp)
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
pub fn Store::list_sessions(
  self : Store,
  user : AuthUser,
  campus_id~ : String = "",
  class_id~ : String = "",
  teacher_id~ : String = "",
  status~ : String = "",
  from~ : String = "",
  to~ : String = "",
  limit~ : Int32 = 100,
) -> Json raise @plugin_kit.ApiFail {
  let lim = if limit <= 0 || limit > 100 { 100 } else { limit }
  let is_guardian_only = user.is_guardian && !user.is_academic && !user.is_admin &&
    !user.is_reviewer
  let guardian_ids = if is_guardian_only {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }
  let is_teacher_only = user.is_teacher && !user.is_academic && !user.is_admin &&
    !user.is_reviewer && !is_guardian_only
  let own_teacher_id = if is_teacher_only {
    self.teacher_id_for_user(user.userid)
  } else {
    None
  }

  let from_ms = if from != "" {
    @plugin_kit.parse_iso_to_ms(from).unwrap_or(0L)
  } else {
    0L
  }
  let to_ms = if to != "" {
    @plugin_kit.parse_iso_to_ms(to).unwrap_or(0L)
  } else {
    0L
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.class_id, cl.code, cl.name, cr.id, cr.name, cr.standard_minutes, s.campus_id, cp.name, s.room_id, rm.code, rm.name, s.teacher_id, COALESCE(tc.name, s.teacher_snapshot_name), s.teacher_snapshot_name, s.original_teacher_id, s.original_teacher_name, s.start_at, s.end_at, s.start_ms, s.end_ms, s.timezone, s.policy_version, s.status, s.replaces_session_id, s.cancel_reason, s.row_version, (SELECT COUNT(1) FROM session_students ss WHERE ss.session_id = s.id), (SELECT COUNT(1) FROM attendance a WHERE a.session_id = s.id AND a.status = 'settled'), (SELECT COUNT(1) FROM attendance a WHERE a.session_id = s.id AND a.status = 'settlement_pending') FROM sessions s JOIN classes cl ON cl.id = s.class_id JOIN courses cr ON cr.id = cl.course_id JOIN campuses cp ON cp.id = s.campus_id JOIN rooms rm ON rm.id = s.room_id LEFT JOIN teachers tc ON tc.id = s.teacher_id WHERE s.workspace_id = ? AND s.domain_id = ? ORDER BY s.start_ms ASC LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, lim)

  let items : Array[Json] = []
  while step_row(stmt) {
    let sid = col_str(stmt, 0)
    let s_cls = col_str(stmt, 1)
    let s_cmp = col_str(stmt, 7)
    let s_tch = col_str(stmt, 12)
    let s_start_ms = col_int64(stmt, 19)
    let s_end_ms = col_int64(stmt, 20)
    let st = col_str(stmt, 23)

    if campus_id != "" && s_cmp != campus_id {
      continue
    }
    if class_id != "" && s_cls != class_id {
      continue
    }
    if teacher_id != "" && s_tch != teacher_id {
      continue
    }
    if status != "" && st != status {
      continue
    }
    if from_ms > 0L && s_end_ms <= from_ms {
      continue
    }
    if to_ms > 0L && s_start_ms >= to_ms {
      continue
    }
    if is_teacher_only {
      match own_teacher_id {
        Some(tid) if s_tch == tid => ()
        _ => continue
      }
    }
    if is_guardian_only {
      // Check if any linked child is in session_students
      let gchk = prepare_stmt(
        self.conn,
        "SELECT student_id FROM session_students WHERE session_id = ?",
      )
      bind_str(gchk, 1, sid)
      let mut has_child = false
      while step_row(gchk) {
        if guardian_ids.contains(col_str(gchk, 0)) {
          has_child = true
        }
      }
      gchk.finalize() catch { _ => () }
      if !has_child {
        continue
      }
    }

    let actions : Array[Json] = []
    if !user.is_ai {
      if user.is_academic {
        if st == "planned" {
          actions.push(Json::string("publish"))
          actions.push(Json::string("delete_draft"))
        }
        if st == "planned" || st == "published" {
          actions.push(Json::string("reschedule"))
          actions.push(Json::string("substitute"))
          actions.push(Json::string("cancel"))
        }
        if st == "settled" || st == "attendance_pending" || st == "in_progress" {
          actions.push(Json::string("cancel"))
        }
      }
      if (user.is_teacher || user.is_academic) && st == "published" {
        actions.push(Json::string("start"))
      }
      if (user.is_teacher || user.is_academic) &&
        (st == "published" || st == "in_progress" || st == "attendance_pending") {
        actions.push(Json::string("record_attendance"))
      }
      if (user.is_reviewer || user.is_academic) &&
        (st == "in_progress" || st == "attendance_pending") {
        actions.push(Json::string("confirm_attendance"))
      }
    }

    items.push(
      json_obj_of([
        ("id", Json::string(sid)),
        ("class_id", Json::string(s_cls)),
        ("class_code", Json::string(col_str(stmt, 2))),
        ("class_name", Json::string(col_str(stmt, 3))),
        ("course_id", Json::string(col_str(stmt, 4))),
        ("course_name", Json::string(col_str(stmt, 5))),
        ("standard_minutes", json_int_num(col_int(stmt, 6))),
        ("campus_id", Json::string(s_cmp)),
        ("campus_name", Json::string(col_str(stmt, 8))),
        ("room_id", Json::string(col_str(stmt, 9))),
        ("room_code", Json::string(col_str(stmt, 10))),
        ("room_name", Json::string(col_str(stmt, 11))),
        ("teacher_id", Json::string(s_tch)),
        ("teacher_name", Json::string(col_str(stmt, 13))),
        ("teacher_snapshot_name", Json::string(col_str(stmt, 14))),
        ("original_teacher_id", Json::string(col_str(stmt, 15))),
        ("original_teacher_name", Json::string(col_str(stmt, 16))),
        ("start_at", Json::string(col_str(stmt, 17))),
        ("end_at", Json::string(col_str(stmt, 18))),
        ("timezone", Json::string(col_str(stmt, 21))),
        ("policy_version", json_int_num(col_int(stmt, 22))),
        ("status", Json::string(st)),
        ("replaces_session_id", Json::string(col_str(stmt, 24))),
        ("cancel_reason", Json::string(col_str(stmt, 25))),
        ("version", json_int_num(col_int(stmt, 26))),
        (
          "student_count",
          json_int_num(if is_guardian_only { 1 } else { col_int(stmt, 27) }),
        ),
        ("settled_count", json_int_num(col_int(stmt, 28))),
        ("pending_settlement_count", json_int_num(col_int(stmt, 29))),
        ("allowed_actions", Json::array(actions)),
      ]),
    )
  }
  stmt.finalize() catch { _ => () }

  json_obj_of([
    ("items", Json::array(items)),
    ("next_cursor", Json::null()),
    ("as_of", Json::string(@plugin_kit.now_iso())),
  ])
}

///|
pub fn Store::get_session(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let is_guardian_only = user.is_guardian && !user.is_academic && !user.is_admin &&
    !user.is_reviewer
  let guardian_ids = if is_guardian_only {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }
  let is_teacher_only = user.is_teacher && !user.is_academic && !user.is_admin &&
    !user.is_reviewer && !is_guardian_only
  let own_teacher_id = if is_teacher_only {
    self.teacher_id_for_user(user.userid)
  } else {
    None
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.class_id, cl.code, cl.name, cr.id, cr.name, cr.standard_minutes, s.campus_id, cp.name, s.room_id, rm.code, rm.name, s.teacher_id, COALESCE(tc.name, s.teacher_snapshot_name), s.teacher_snapshot_name, s.original_teacher_id, s.original_teacher_name, s.start_at, s.end_at, s.timezone, s.policy_version, s.status, s.replaces_session_id, s.cancel_reason, s.row_version FROM sessions s JOIN classes cl ON cl.id = s.class_id JOIN courses cr ON cr.id = cl.course_id JOIN campuses cp ON cp.id = s.campus_id JOIN rooms rm ON rm.id = s.room_id LEFT JOIN teachers tc ON tc.id = s.teacher_id WHERE s.id = ? AND s.workspace_id = ? AND s.domain_id = ?",
  )
  bind_str(stmt, 1, session_id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("课次不存在")
  }
  let s_tch = col_str(stmt, 12)
  if is_teacher_only {
    match own_teacher_id {
      Some(tid) if s_tch == tid => ()
      _ => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.NotFound("课次不存在")
      }
    }
  }

  let pol_ver = col_int(stmt, 20)
  let base_pairs : Array[(String, Json)] = [
    ("id", Json::string(col_str(stmt, 0))),
    ("class_id", Json::string(col_str(stmt, 1))),
    ("class_code", Json::string(col_str(stmt, 2))),
    ("class_name", Json::string(col_str(stmt, 3))),
    ("course_id", Json::string(col_str(stmt, 4))),
    ("course_name", Json::string(col_str(stmt, 5))),
    ("standard_minutes", json_int_num(col_int(stmt, 6))),
    ("campus_id", Json::string(col_str(stmt, 7))),
    ("campus_name", Json::string(col_str(stmt, 8))),
    ("room_id", Json::string(col_str(stmt, 9))),
    ("room_code", Json::string(col_str(stmt, 10))),
    ("room_name", Json::string(col_str(stmt, 11))),
    ("teacher_id", Json::string(s_tch)),
    ("teacher_name", Json::string(col_str(stmt, 13))),
    ("teacher_snapshot_name", Json::string(col_str(stmt, 14))),
    ("original_teacher_id", Json::string(col_str(stmt, 15))),
    ("original_teacher_name", Json::string(col_str(stmt, 16))),
    ("start_at", Json::string(col_str(stmt, 17))),
    ("end_at", Json::string(col_str(stmt, 18))),
    ("timezone", Json::string(col_str(stmt, 19))),
    ("policy_version", json_int_num(pol_ver)),
    ("status", Json::string(col_str(stmt, 21))),
    ("replaces_session_id", Json::string(col_str(stmt, 22))),
    ("cancel_reason", Json::string(col_str(stmt, 23))),
    ("version", json_int_num(col_int(stmt, 24))),
  ]
  stmt.finalize() catch { _ => () }

  // Fetch frozen policy
  let pstmt = prepare_stmt(
    self.conn,
    "SELECT name, late_rule, leave_rule, absence_rule, rounding, require_guardian_ack FROM consumption_policies WHERE version_no = ? LIMIT 1",
  )
  bind_int(pstmt, 1, pol_ver)
  if step_row(pstmt) {
    base_pairs.push(
      (
        "policy",
        json_obj_of([
          ("version_no", json_int_num(pol_ver)),
          ("name", Json::string(col_str(pstmt, 0))),
          ("late_rule", Json::string(col_str(pstmt, 1))),
          ("leave_rule", Json::string(col_str(pstmt, 2))),
          ("absence_rule", Json::string(col_str(pstmt, 3))),
          ("rounding", Json::string(col_str(pstmt, 4))),
          ("require_guardian_ack", Json::boolean(col_bool(pstmt, 5))),
        ]),
      ),
    )
  }
  pstmt.finalize() catch { _ => () }

  // Role-minimized roster with attendance & leave status
  let rstmt = prepare_stmt(
    self.conn,
    "SELECT ss.student_id, st.code, st.name, ss.attendance_scope, COALESCE(a.id,''), COALESCE(a.result,''), COALESCE(a.actual_minutes,0), COALESCE(a.charged_minutes,0), COALESCE(a.status,''), COALESCE(a.acknowledged_by,0), COALESCE(a.acknowledged_at,''), COALESCE(a.note,''), COALESCE(a.row_version,0), COALESCE((SELECT lr.status FROM leave_requests lr WHERE lr.session_id = ss.session_id AND lr.student_id = ss.student_id ORDER BY lr.created_at DESC LIMIT 1), ''), COALESCE((SELECT ml.charge_policy FROM makeup_links ml WHERE ml.makeup_session_id = ss.session_id AND ml.student_id = ss.student_id AND ml.status != 'cancelled' LIMIT 1), ''), COALESCE((SELECT SUM(hp.available_minutes) FROM hour_packages hp WHERE hp.student_id = ss.student_id AND hp.status IN ('active','frozen')), 0) FROM session_students ss JOIN students st ON st.id = ss.student_id LEFT JOIN attendance a ON a.session_id = ss.session_id AND a.student_id = ss.student_id WHERE ss.session_id = ? ORDER BY st.code",
  )
  bind_str(rstmt, 1, session_id)
  let roster : Array[Json] = []
  let mut guardian_saw_child = !is_guardian_only
  while step_row(rstmt) {
    let stu_id = col_str(rstmt, 0)
    if is_guardian_only {
      if !guardian_ids.contains(stu_id) {
        continue
      }
      guardian_saw_child = true
    }
    let row_pairs : Array[(String, Json)] = [
      ("student_id", Json::string(stu_id)),
      ("student_code", Json::string(col_str(rstmt, 1))),
      ("student_name", Json::string(col_str(rstmt, 2))),
      ("attendance_scope", Json::string(col_str(rstmt, 3))),
      ("attendance_id", Json::string(col_str(rstmt, 4))),
      ("result", Json::string(col_str(rstmt, 5))),
      ("actual_minutes", json_int_num(col_int(rstmt, 6))),
      ("charged_minutes", json_int_num(col_int(rstmt, 7))),
      ("attendance_status", Json::string(col_str(rstmt, 8))),
      ("acknowledged_by", json_int_num(col_int(rstmt, 9))),
      ("acknowledged_at", Json::string(col_str(rstmt, 10))),
      ("note", Json::string(col_str(rstmt, 11))),
      ("attendance_version", json_int_num(col_int(rstmt, 12))),
      ("leave_status", Json::string(col_str(rstmt, 13))),
      ("makeup_charge_policy", Json::string(col_str(rstmt, 14))),
    ]
    if !is_teacher_only {
      row_pairs.push(("available_minutes", json_int_num(col_int(rstmt, 15))))
    }
    roster.push(json_obj_of(row_pairs))
  }
  rstmt.finalize() catch { _ => () }

  if is_guardian_only && !guardian_saw_child {
    raise @plugin_kit.NotFound("课次不存在")
  }

  base_pairs.push(("students", Json::array(roster)))
  json_obj_of(base_pairs)
}

///|
pub fn Store::publish_session(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "publish_session:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let expected_ver = json_int(body, "expected_version", default_val=0)

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT class_id, status, row_version FROM sessions WHERE id = ?",
    )
    bind_str(stmt, 1, session_id)
    let mut cls_id = ""
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      cls_id = col_str(stmt, 0)
      st = col_str(stmt, 1)
      cur_ver = col_int(stmt, 2)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("课次不存在")
    }
    if st != "planned" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅计划中（planned）课次可执行发布")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "课次版本冲突")
    }

    let pol_ver = {
      let pv = query_single_int(
        self.conn,
        "SELECT COALESCE(MAX(version_no), 1) FROM consumption_policies WHERE status = 'active'",
      )
      if pv <= 0 { 1 } else { pv }
    }
    let now = @plugin_kit.now_iso()
    let upd = prepare_stmt(
      self.conn,
      "UPDATE sessions SET status = 'published', policy_version = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(upd, 1, pol_ver)
    bind_str(upd, 2, now)
    bind_str(upd, 3, session_id)
    bind_int(upd, 4, cur_ver)
    step_and_finalize(upd)

    // Freeze current active enrollments into session_students
    let estmt = prepare_stmt(
      self.conn,
      "SELECT student_id FROM enrollments WHERE class_id = ? AND status = 'active'",
    )
    bind_str(estmt, 1, cls_id)
    let sids : Array[String] = []
    while step_row(estmt) {
      sids.push(col_str(estmt, 0))
    }
    estmt.finalize() catch { _ => () }

    for stu_id in sids {
      let ins = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO session_students (id, workspace_id, domain_id, session_id, student_id, attendance_scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'regular', ?, ?)",
      )
      bind_str(ins, 1, next_id("ss"))
      bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ins, 3, DEFAULT_DOMAIN_ID)
      bind_str(ins, 4, session_id)
      bind_str(ins, 5, stu_id)
      bind_str(ins, 6, now)
      bind_str(ins, 7, now)
      step_and_finalize(ins)
    }

    let resp = json_obj_of([
      ("id", Json::string(session_id)),
      ("status", Json::string("published")),
      ("policy_version", json_int_num(pol_ver)),
      ("frozen_student_count", json_int_num(sids.length())),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "publish_session",
      "session",
      session_id,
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
pub fn Store::start_session(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_teacher && !user.is_academic && !user.is_admin {
    raise @plugin_kit.Forbidden("仅授课老师或教务可确认开课")
  }
  let scope = "start_session:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT teacher_id, status, row_version FROM sessions WHERE id = ?",
    )
    bind_str(stmt, 1, session_id)
    let mut s_tch = ""
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      s_tch = col_str(stmt, 0)
      st = col_str(stmt, 1)
      cur_ver = col_int(stmt, 2)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("课次不存在")
    }
    if !user.is_academic && !user.is_admin {
      match self.teacher_id_for_user(user.userid) {
        Some(tid) if tid == s_tch => ()
        _ => raise @plugin_kit.Forbidden("仅本课次授课教师可确认开课")
      }
    }
    if st == "cancelled" || st == "rescheduled" {
      raise @plugin_kit.Conflict("SESSION_CANCELLED", "已取消或已调课课次禁止开课")
    }
    if st != "published" && st != "in_progress" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅已发布课次可确认开课")
    }
    if st == "published" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE sessions SET status = 'in_progress', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
      )
      bind_str(upd, 1, @plugin_kit.now_iso())
      bind_str(upd, 2, session_id)
      bind_int(upd, 3, cur_ver)
      step_and_finalize(upd)
    }
    let resp = json_obj_of([
      ("id", Json::string(session_id)),
      ("status", Json::string("in_progress")),
      ("version", json_int_num(if st == "published" { cur_ver + 1 } else { cur_ver })),
    ])
    self.append_audit(
      user,
      "start_session",
      "session",
      session_id,
      before_version=cur_ver,
      after_version=if st == "published" { cur_ver + 1 } else { cur_ver },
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
pub fn Store::reschedule_session(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "reschedule:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let reason = json_str(body, "reason", default_val="教务调课")
  let expected_ver = json_int(body, "expected_version", default_val=0)

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT s.class_id, s.campus_id, s.room_id, s.teacher_id, s.teacher_snapshot_name, s.start_at, s.end_at, s.timezone, s.policy_version, s.status, s.row_version, cr.standard_minutes FROM sessions s JOIN classes cl ON cl.id = s.class_id JOIN courses cr ON cr.id = cl.course_id WHERE s.id = ?",
    )
    bind_str(stmt, 1, session_id)
    let mut cls_id = ""
    let mut old_cmp = ""
    let mut old_rm = ""
    let mut old_tch = ""
    let mut old_tch_name = ""
    let mut old_start = ""
    let mut old_end = ""
    let mut old_tz = "Asia/Shanghai"
    let mut pol_ver = 1
    let mut st = ""
    let mut cur_ver = 0
    let mut std_min = 45
    let mut found = false
    if step_row(stmt) {
      found = true
      cls_id = col_str(stmt, 0)
      old_cmp = col_str(stmt, 1)
      old_rm = col_str(stmt, 2)
      old_tch = col_str(stmt, 3)
      old_tch_name = col_str(stmt, 4)
      old_start = col_str(stmt, 5)
      old_end = col_str(stmt, 6)
      old_tz = col_str(stmt, 7)
      pol_ver = col_int(stmt, 8)
      st = col_str(stmt, 9)
      cur_ver = col_int(stmt, 10)
      std_min = col_int(stmt, 11)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("课次不存在")
    }
    if st != "planned" && st != "published" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅未开始课次可调课")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "课次版本冲突")
    }

    let new_cmp = json_str(body, "campus_id", default_val=old_cmp)
    let new_rm = json_str(body, "room_id", default_val=old_rm)
    let new_tch = json_str(body, "teacher_id", default_val=old_tch)
    // Resolve window with DST validation
    let body_with_tz : Map[String, Json] = Map([])
    for k, v in body {
      body_with_tz[k] = v
    }
    if json_str(body, "timezone") == "" {
      body_with_tz["timezone"] = Json::string(old_tz)
    }
    let (new_start_ms, new_end_ms, new_tz) = resolve_session_window(
      body_with_tz,
      default_duration=std_min,
    )

    let conflicts = self.find_conflicts(
      cls_id,
      new_cmp,
      new_rm,
      new_tch,
      new_start_ms,
      new_end_ms,
      exclude_session_id=session_id,
    )
    if !conflicts.is_empty() {
      let c = conflicts[0]
      raise @plugin_kit.Conflict(c.kind.to_upper(), c.message)
    }

    let now = @plugin_kit.now_iso()
    let new_start_iso = format_utc_sec(new_start_ms)
    let new_end_iso = format_utc_sec(new_end_ms)
    let new_sid = next_id("ses")

    // Mark original session rescheduled (preserving history chain)
    let upd = prepare_stmt(
      self.conn,
      "UPDATE sessions SET status = 'rescheduled', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, session_id)
    bind_int(upd, 3, cur_ver)
    step_and_finalize(upd)

    // Create replacement session linking replaces_session_id
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO sessions (id, workspace_id, domain_id, class_id, campus_id, room_id, teacher_id, teacher_snapshot_name, original_teacher_id, original_teacher_name, start_at, end_at, start_ms, end_ms, timezone, policy_version, status, replaces_session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, new_sid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, cls_id)
    bind_str(ins, 5, new_cmp)
    bind_str(ins, 6, new_rm)
    bind_str(ins, 7, new_tch)
    bind_str(ins, 8, old_tch_name)
    bind_str(ins, 9, old_tch)
    bind_str(ins, 10, old_tch_name)
    bind_str(ins, 11, new_start_iso)
    bind_str(ins, 12, new_end_iso)
    bind_int64(ins, 13, new_start_ms)
    bind_int64(ins, 14, new_end_ms)
    bind_str(ins, 15, new_tz)
    bind_int(ins, 16, pol_ver)
    bind_str(ins, 17, st)
    bind_str(ins, 18, session_id)
    bind_str(ins, 19, now)
    bind_str(ins, 20, now)
    step_and_finalize(ins)

    // Copy frozen session_students to replacement session
    let cp_stmt = prepare_stmt(
      self.conn,
      "SELECT student_id, attendance_scope FROM session_students WHERE session_id = ?",
    )
    bind_str(cp_stmt, 1, session_id)
    let copied : Array[(String, String)] = []
    while step_row(cp_stmt) {
      copied.push((col_str(cp_stmt, 0), col_str(cp_stmt, 1)))
    }
    cp_stmt.finalize() catch { _ => () }

    let affected_ids : Array[Json] = []
    for pair in copied {
      affected_ids.push(Json::string(pair.0))
      let ss = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO session_students (id, workspace_id, domain_id, session_id, student_id, attendance_scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ss, 1, next_id("ss"))
      bind_str(ss, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ss, 3, DEFAULT_DOMAIN_ID)
      bind_str(ss, 4, new_sid)
      bind_str(ss, 5, pair.0)
      bind_str(ss, 6, pair.1)
      bind_str(ss, 7, now)
      bind_str(ss, 8, now)
      step_and_finalize(ss)
    }

    let old_j = json_obj_of([
      ("start_at", Json::string(old_start)),
      ("end_at", Json::string(old_end)),
      ("room_id", Json::string(old_rm)),
    ])
    let new_j = json_obj_of([
      ("new_session_id", Json::string(new_sid)),
      ("start_at", Json::string(new_start_iso)),
      ("end_at", Json::string(new_end_iso)),
      ("room_id", Json::string(new_rm)),
    ])
    let chg = prepare_stmt(
      self.conn,
      "INSERT INTO schedule_changes (id, workspace_id, domain_id, session_id, change_type, old_json, new_json, reason, approved_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'reschedule', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(chg, 1, next_id("chg"))
    bind_str(chg, 2, DEFAULT_WORKSPACE_ID)
    bind_str(chg, 3, DEFAULT_DOMAIN_ID)
    bind_str(chg, 4, session_id)
    bind_str(chg, 5, old_j.stringify())
    bind_str(chg, 6, new_j.stringify())
    bind_str(chg, 7, reason)
    bind_int(chg, 8, user.userid)
    bind_str(chg, 9, now)
    bind_str(chg, 10, now)
    step_and_finalize(chg)

    let notify_manifest = json_obj_of([
      ("event", Json::string("session_rescheduled")),
      ("old_session_id", Json::string(session_id)),
      ("new_session_id", Json::string(new_sid)),
      ("affected_student_count", json_int_num(copied.length())),
      ("delivery_status", Json::string("pending_confirm")),
    ])
    self.append_outbox("session_rescheduled", new_sid, notify_manifest)

    let resp = json_obj_of([
      ("old_session_id", Json::string(session_id)),
      ("new_session_id", Json::string(new_sid)),
      ("start_at", Json::string(new_start_iso)),
      ("end_at", Json::string(new_end_iso)),
      ("timezone", Json::string(new_tz)),
      ("replaces_session_id", Json::string(session_id)),
      ("affected_student_ids", Json::array(affected_ids)),
      ("notification_manifest", notify_manifest),
    ])
    self.append_audit(
      user,
      "reschedule_session",
      "session",
      session_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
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
/// Substitute instructor with qualification & conflict checks while preserving original teacher snapshot.
pub fn Store::substitute_teacher(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "substitute:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let new_teacher_id = json_str(body, "teacher_id")
  let reason = json_str(body, "reason", default_val="教务安排代课")
  let expected_ver = json_int(body, "expected_version", default_val=0)
  if new_teacher_id == "" {
    raise @plugin_kit.BadRequest("MISSING_TEACHER", "请选择代课教师")
  }

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT class_id, campus_id, room_id, teacher_id, teacher_snapshot_name, original_teacher_id, original_teacher_name, start_ms, end_ms, status, row_version FROM sessions WHERE id = ?",
    )
    bind_str(stmt, 1, session_id)
    let mut cls_id = ""
    let mut cmp_id = ""
    let mut rm_id = ""
    let mut old_tid = ""
    let mut old_tname = ""
    let mut orig_tid = ""
    let mut orig_tname = ""
    let mut s_ms = 0L
    let mut e_ms = 0L
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      cls_id = col_str(stmt, 0)
      cmp_id = col_str(stmt, 1)
      rm_id = col_str(stmt, 2)
      old_tid = col_str(stmt, 3)
      old_tname = col_str(stmt, 4)
      orig_tid = col_str(stmt, 5)
      orig_tname = col_str(stmt, 6)
      s_ms = col_int64(stmt, 7)
      e_ms = col_int64(stmt, 8)
      st = col_str(stmt, 9)
      cur_ver = col_int(stmt, 10)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("课次不存在")
    }
    if st == "cancelled" || st == "rescheduled" || st == "settled" {
      raise @plugin_kit.Conflict("INVALID_STATE", "当前课次状态不可安排代课")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "课次版本冲突")
    }

    let conflicts = self.find_conflicts(
      cls_id,
      cmp_id,
      rm_id,
      new_teacher_id,
      s_ms,
      e_ms,
      exclude_session_id=session_id,
    )
    if !conflicts.is_empty() {
      let c = conflicts[0]
      if c.kind == "teacher_qualification_mismatch" {
        raise @plugin_kit.BadRequest(c.kind.to_upper(), c.message)
      }
      raise @plugin_kit.Conflict(c.kind.to_upper(), c.message)
    }

    let tstmt = prepare_stmt(
      self.conn,
      "SELECT name FROM teachers WHERE id = ?",
    )
    bind_str(tstmt, 1, new_teacher_id)
    let mut new_tname = ""
    if step_row(tstmt) {
      new_tname = col_str(tstmt, 0)
    }
    tstmt.finalize() catch { _ => () }

    let kept_orig_id = if orig_tid == "" { old_tid } else { orig_tid }
    let kept_orig_name = if orig_tname == "" { old_tname } else { orig_tname }
    let now = @plugin_kit.now_iso()

    let upd = prepare_stmt(
      self.conn,
      "UPDATE sessions SET teacher_id = ?, teacher_snapshot_name = ?, original_teacher_id = ?, original_teacher_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, new_teacher_id)
    bind_str(upd, 2, new_tname)
    bind_str(upd, 3, kept_orig_id)
    bind_str(upd, 4, kept_orig_name)
    bind_str(upd, 5, now)
    bind_str(upd, 6, session_id)
    bind_int(upd, 7, cur_ver)
    step_and_finalize(upd)

    let chg = prepare_stmt(
      self.conn,
      "INSERT INTO schedule_changes (id, workspace_id, domain_id, session_id, change_type, old_json, new_json, reason, approved_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'substitute', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(chg, 1, next_id("chg"))
    bind_str(chg, 2, DEFAULT_WORKSPACE_ID)
    bind_str(chg, 3, DEFAULT_DOMAIN_ID)
    bind_str(chg, 4, session_id)
    bind_str(
      chg,
      5,
      json_obj_of([
        ("teacher_id", Json::string(old_tid)),
        ("teacher_name", Json::string(old_tname)),
      ]).stringify(),
    )
    bind_str(
      chg,
      6,
      json_obj_of([
        ("teacher_id", Json::string(new_teacher_id)),
        ("teacher_name", Json::string(new_tname)),
      ]).stringify(),
    )
    bind_str(chg, 7, reason)
    bind_int(chg, 8, user.userid)
    bind_str(chg, 9, now)
    bind_str(chg, 10, now)
    step_and_finalize(chg)

    let resp = json_obj_of([
      ("id", Json::string(session_id)),
      ("teacher_id", Json::string(new_teacher_id)),
      ("teacher_name", Json::string(new_tname)),
      ("original_teacher_id", Json::string(kept_orig_id)),
      ("original_teacher_name", Json::string(kept_orig_name)),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "substitute_teacher",
      "session",
      session_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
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
/// Institution cancel session: sets status=cancelled and reverses any already-charged
/// attendance allocations back to exact original packages WITHOUT creating synthetic attendance.
pub fn Store::cancel_session(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "cancel_session:" + session_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let reason = json_str(body, "reason", default_val="机构停课取消")
  let expected_ver = json_int(body, "expected_version", default_val=0)

  self.begin_tx()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT status, row_version FROM sessions WHERE id = ?",
    )
    bind_str(stmt, 1, session_id)
    let mut st = ""
    let mut cur_ver = 0
    let mut found = false
    if step_row(stmt) {
      found = true
      st = col_str(stmt, 0)
      cur_ver = col_int(stmt, 1)
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("课次不存在")
    }
    if st == "cancelled" {
      raise @plugin_kit.Conflict("ALREADY_CANCELLED", "该课次已取消")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "课次版本冲突")
    }

    // Reverse any active attendance allocations on this session without creating synthetic attendance
    let astmt = prepare_stmt(
      self.conn,
      "SELECT id FROM attendance WHERE session_id = ?",
    )
    bind_str(astmt, 1, session_id)
    let att_ids : Array[String] = []
    while step_row(astmt) {
      att_ids.push(col_str(astmt, 0))
    }
    astmt.finalize() catch { _ => () }

    let mut total_reversed = 0
    let mut restricted_reversed = 0
    for aid in att_ids {
      let (rev_avail, rev_restr) = self.reverse_attendance_allocations_in_tx(
        aid,
        user.userid,
        "机构取消课次冲回：" + reason,
      )
      total_reversed = total_reversed + rev_avail + rev_restr
      restricted_reversed = restricted_reversed + rev_restr
      let uatt = prepare_stmt(
        self.conn,
        "UPDATE attendance SET charged_minutes = 0, status = 'settled', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(uatt, 1, @plugin_kit.now_iso())
      bind_str(uatt, 2, aid)
      step_and_finalize(uatt)
      // Resolve any open settlement exceptions for this cancelled session
      let uex = prepare_stmt(
        self.conn,
        "UPDATE settlement_exceptions SET status = 'waived', updated_at = ?, row_version = row_version + 1 WHERE attendance_id = ? AND status = 'open'",
      )
      bind_str(uex, 1, @plugin_kit.now_iso())
      bind_str(uex, 2, aid)
      step_and_finalize(uex)
    }

    let now = @plugin_kit.now_iso()
    let upd = prepare_stmt(
      self.conn,
      "UPDATE sessions SET status = 'cancelled', cancel_reason = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, reason)
    bind_str(upd, 2, now)
    bind_str(upd, 3, session_id)
    bind_int(upd, 4, cur_ver)
    step_and_finalize(upd)

    let chg = prepare_stmt(
      self.conn,
      "INSERT INTO schedule_changes (id, workspace_id, domain_id, session_id, change_type, old_json, new_json, reason, approved_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'cancel', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(chg, 1, next_id("chg"))
    bind_str(chg, 2, DEFAULT_WORKSPACE_ID)
    bind_str(chg, 3, DEFAULT_DOMAIN_ID)
    bind_str(chg, 4, session_id)
    bind_str(chg, 5, json_obj_of([("status", Json::string(st))]).stringify())
    bind_str(
      chg,
      6,
      json_obj_of([
        ("status", Json::string("cancelled")),
        ("reversed_minutes", json_int_num(total_reversed)),
      ]).stringify(),
    )
    bind_str(chg, 7, reason)
    bind_int(chg, 8, user.userid)
    bind_str(chg, 9, now)
    bind_str(chg, 10, now)
    step_and_finalize(chg)

    let resp = json_obj_of([
      ("id", Json::string(session_id)),
      ("status", Json::string("cancelled")),
      ("cancel_reason", Json::string(reason)),
      ("reversed_minutes", json_int_num(total_reversed)),
      ("restricted_reversed_minutes", json_int_num(restricted_reversed)),
      ("version", json_int_num(cur_ver + 1)),
    ])
    self.append_audit(
      user,
      "cancel_session",
      "session",
      session_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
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
