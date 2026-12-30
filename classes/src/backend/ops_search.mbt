///|
/// Federated unified search (`GET /api/unified-search`) for Class Scheduling (contract §1.5).
/// Searches classes/cohorts, schedule sessions, and students/enrollments with strict RBAC &
/// minor-privacy isolation:
/// - Admin / Academic / Reviewer / Guardian Viewer see workspace-wide classes, sessions, students.
/// - Teachers without staff roles see ONLY their own classes, assigned sessions, and minimal info
///   of their own students (never guardian contacts, notes, or hour balances).
/// - Guardians see ONLY their own linked children, those children's enrolled classes, and sessions.
/// - Unprivileged normal users (viewer) see 0 results.
/// - Guardian raw phone/contact_ref is NEVER returned in plaintext (always masked) and is NEVER
///   searchable unless explicitly authorized via `can_view_guardian_contact && !is_ai` (or the
///   guardian's own contact for their own child).

///|
priv struct UnifiedSearchCandidate {
  score : Int
  updated_at : String
  id : String
  json : Json
}

///|
fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim().to_owned()
  if s.is_empty() {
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
fn truncate_plain(raw : String, max_chars : Int) -> String {
  let clean = raw.trim().to_owned()
  let buf = StringBuilder()
  let mut count = 0
  let mut prev_space = false
  for ch in clean {
    let c = if ch == '\n' || ch == '\r' || ch == '\t' { ' ' } else { ch }
    if c == ' ' {
      if prev_space {
        continue
      }
      prev_space = true
    } else {
      prev_space = false
    }
    if count >= max_chars {
      buf.write_string("…")
      break
    }
    buf.write_char(c)
    count += 1
  }
  buf.to_string().trim().to_owned()
}

///|
fn format_activity_ts(iso : String) -> String {
  let s = iso.trim().to_owned()
  if s == "" {
    return ""
  }
  let buf = StringBuilder()
  let mut n = 0
  for ch in s {
    if n >= 19 {
      break
    }
    if ch == 'T' {
      buf.write_char(' ')
    } else if ch == 'Z' {
      break
    } else {
      buf.write_char(ch)
    }
    n += 1
  }
  buf.to_string()
}

///|
fn tz_fixed_offset_minutes(tz : String) -> Int64 {
  match tz.trim().to_owned() {
    "Asia/Shanghai" | "Asia/Singapore" | "Asia/Hong_Kong" | "Asia/Taipei" | "PRC" =>
      480L
    "Asia/Tokyo" | "Asia/Seoul" => 540L
    _ => 0L
  }
}

///|
fn format_local_session_range(
  start_ms : Int64,
  end_ms : Int64,
  tz : String,
) -> (String, String) {
  let off_ms = tz_fixed_offset_minutes(tz) * 60_000L
  let s_iso = format_utc_sec(start_ms + off_ms)
  let e_iso = format_utc_sec(end_ms + off_ms)
  if s_iso.length() >= 16 && e_iso.length() >= 16 {
    let full_date = s_iso[:10].to_owned()
    let md = s_iso[5:10].to_owned()
    let sh = s_iso[11:16].to_owned()
    let eh = e_iso[11:16].to_owned()
    (full_date, "\{md} \{sh}–\{eh}")
  } else {
    ("", format_activity_ts(s_iso))
  }
}

///|
fn split_search_tokens(term : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in term.to_lower() {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '　' {
      let tok = buf.to_string()
      if tok != "" {
        tokens.push(tok)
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
fn all_tokens_match(haystack : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  for tok in tokens {
    if !haystack.contains(tok) {
      return false
    }
  }
  true
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  json_obj_of([("name", Json::string(name)), ("tone", Json::string(tone))])
}

///|
fn join_non_empty(parts : Array[String], sep : String) -> String {
  let buf = StringBuilder()
  let mut first = true
  for p in parts {
    let t = p.trim().to_owned()
    if t == "" {
      continue
    }
    if !first {
      buf.write_string(sep)
    }
    buf.write_string(t)
    first = false
  }
  buf.to_string()
}

///|
fn class_status_meta(status : String) -> (String, String, String) {
  match status {
    "active" => ("开班中", "Active", "success")
    "enrolling" => ("招生中", "Enrolling", "info")
    "draft" => ("草稿", "Draft", "muted")
    "completed" => ("已结班", "Completed", "muted")
    "closed" => ("已关闭", "Closed", "danger")
    other => (other, other, "muted")
  }
}

///|
fn session_status_meta(status : String) -> (String, String, String) {
  match status {
    "planned" => ("计划中", "Planned", "muted")
    "published" => ("已发布", "Published", "info")
    "in_progress" => ("上课中", "In Progress", "warning")
    "attendance_pending" => ("待确认消课", "Pending Settle", "warning")
    "settled" => ("已结算", "Settled", "success")
    "cancelled" => ("已取消", "Cancelled", "danger")
    "rescheduled" => ("已调课", "Rescheduled", "muted")
    other => (other, other, "muted")
  }
}

///|
fn student_status_meta(status : String) -> (String, String, String) {
  match status {
    "active" => ("在读", "Active", "success")
    "paused" => ("休学", "Paused", "warning")
    "graduated" => ("已结业", "Graduated", "muted")
    "archived" => ("已归档", "Archived", "muted")
    other => (other, other, "muted")
  }
}

///|
fn Store::get_low_balance_minutes(self : Store) -> Int {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT low_balance_minutes FROM app_settings WHERE id = 'default' LIMIT 1",
  ) catch {
    _ => return 90
  }
  let mut val = 90
  if (stmt.step() catch { _ => false }) {
    let v = col_int(stmt, 0)
    if v >= 0 {
      val = v
    }
  }
  stmt.finalize() catch { _ => () }
  val
}

///|
/// Unified federated search across classes, schedule sessions, and students/enrollments
/// with strict role-based visibility & guardian contact privacy isolation.
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  term : String,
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
  let clean_term = term.trim().to_owned()

  let empty_resp = fn() {
    json_obj_of([
      ("entries", Json::array([])),
      ("isPaginated", Json::boolean(false)),
      ("cursor", Json::null()),
    ])
  }

  if clean_term == "" {
    return empty_resp()
  }

  // Determine RBAC visibility scope
  let is_staff_all = user.is_admin ||
    user.is_academic ||
    user.is_reviewer ||
    user.can_view_guardian_contact
  let own_teacher_id : String? = if !is_staff_all && user.is_teacher {
    self.teacher_id_for_user(user.userid)
  } else {
    None
  }
  let guardian_ids : Array[String] = if !is_staff_all && user.is_guardian {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }

  // Unprivileged normal users (viewer) with no staff, teacher, or guardian link see 0 hits
  if !is_staff_all && own_teacher_id is None && guardian_ids.is_empty() {
    return empty_resp()
  }

  let guardian_student_set : Map[String, Bool] = Map([])
  for gid in guardian_ids {
    guardian_student_set[gid] = true
  }

  let allowed_student_ids : Map[String, Bool] = Map([])
  let allowed_class_ids : Map[String, Bool] = Map([])
  let allowed_session_ids : Map[String, Bool] = Map([])

  if !is_staff_all {
    for gid in guardian_ids {
      allowed_student_ids[gid] = true
    }
    if own_teacher_id is Some(tid) {
      let ts = prepare_stmt(
        self.conn,
        "SELECT DISTINCT ss.student_id FROM session_students ss JOIN sessions s ON s.id = ss.session_id WHERE s.workspace_id = ?1 AND s.domain_id = ?2 AND s.teacher_id = ?3 UNION SELECT DISTINCT e.student_id FROM enrollments e JOIN classes c ON c.id = e.class_id WHERE e.workspace_id = ?1 AND e.domain_id = ?2 AND c.default_teacher_id = ?3 AND e.status = 'active'",
      )
      bind_str(ts, 1, DEFAULT_WORKSPACE_ID)
      bind_str(ts, 2, DEFAULT_DOMAIN_ID)
      bind_str(ts, 3, tid)
      while step_row(ts) {
        allowed_student_ids[col_str(ts, 0)] = true
      }
      ts.finalize() catch { _ => () }

      let tc = prepare_stmt(
        self.conn,
        "SELECT id FROM classes WHERE workspace_id = ?1 AND domain_id = ?2 AND default_teacher_id = ?3 UNION SELECT DISTINCT class_id FROM sessions WHERE workspace_id = ?1 AND domain_id = ?2 AND teacher_id = ?3",
      )
      bind_str(tc, 1, DEFAULT_WORKSPACE_ID)
      bind_str(tc, 2, DEFAULT_DOMAIN_ID)
      bind_str(tc, 3, tid)
      while step_row(tc) {
        allowed_class_ids[col_str(tc, 0)] = true
      }
      tc.finalize() catch { _ => () }

      let tses = prepare_stmt(
        self.conn,
        "SELECT id FROM sessions WHERE workspace_id = ?1 AND domain_id = ?2 AND teacher_id = ?3",
      )
      bind_str(tses, 1, DEFAULT_WORKSPACE_ID)
      bind_str(tses, 2, DEFAULT_DOMAIN_ID)
      bind_str(tses, 3, tid)
      while step_row(tses) {
        allowed_session_ids[col_str(tses, 0)] = true
      }
      tses.finalize() catch { _ => () }
    }

    if !guardian_ids.is_empty() {
      let gc = prepare_stmt(
        self.conn,
        "SELECT DISTINCT class_id, student_id FROM enrollments WHERE workspace_id = ?1 AND domain_id = ?2 AND status = 'active'",
      )
      bind_str(gc, 1, DEFAULT_WORKSPACE_ID)
      bind_str(gc, 2, DEFAULT_DOMAIN_ID)
      while step_row(gc) {
        let cid = col_str(gc, 0)
        let sid = col_str(gc, 1)
        if guardian_student_set.contains(sid) {
          allowed_class_ids[cid] = true
        }
      }
      gc.finalize() catch { _ => () }

      let gses = prepare_stmt(
        self.conn,
        "SELECT DISTINCT session_id, student_id FROM session_students WHERE workspace_id = ?1 AND domain_id = ?2",
      )
      bind_str(gses, 1, DEFAULT_WORKSPACE_ID)
      bind_str(gses, 2, DEFAULT_DOMAIN_ID)
      while step_row(gses) {
        let ses_id = col_str(gses, 0)
        let sid = col_str(gses, 1)
        if guardian_student_set.contains(sid) {
          allowed_session_ids[ses_id] = true
        }
      }
      gses.finalize() catch { _ => () }
    }
  }

  let is_guardian_only = !is_staff_all &&
    own_teacher_id is None &&
    !guardian_ids.is_empty()
  let can_search_any_raw_contact = user.can_view_guardian_contact && !user.is_ai
  let low_balance_threshold = self.get_low_balance_minutes()

  let tokens = split_search_tokens(clean_term)
  let kw_lower = clean_term.to_lower()
  let candidates : Array[UnifiedSearchCandidate] = []

  // 1. Search Classes / Cohorts (课程班次)
  let cl_stmt = prepare_stmt(
    self.conn,
    "SELECT cl.id, cl.code, cl.name, cr.code, cr.name, cr.standard_minutes, cp.code, cp.name, cp.city, COALESCE(rm.code,''), COALESCE(rm.name,''), COALESCE(tc.name,''), cl.capacity, cl.status, cl.updated_at, (SELECT COUNT(1) FROM enrollments e WHERE e.class_id = cl.id AND e.status = 'active') FROM classes cl JOIN courses cr ON cr.id = cl.course_id JOIN campuses cp ON cp.id = cl.campus_id LEFT JOIN rooms rm ON rm.id = cl.default_room_id LEFT JOIN teachers tc ON tc.id = cl.default_teacher_id WHERE cl.workspace_id = ?1 AND cl.domain_id = ?2 ORDER BY cl.updated_at DESC, cl.code ASC",
  )
  bind_str(cl_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(cl_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(cl_stmt) {
    let cid = col_str(cl_stmt, 0)
    if !is_staff_all && !allowed_class_ids.contains(cid) {
      continue
    }
    let code = col_str(cl_stmt, 1)
    let name = col_str(cl_stmt, 2)
    let course_code = col_str(cl_stmt, 3)
    let course_name = col_str(cl_stmt, 4)
    let std_min = col_int(cl_stmt, 5)
    let campus_code = col_str(cl_stmt, 6)
    let campus_name = col_str(cl_stmt, 7)
    let campus_city = col_str(cl_stmt, 8)
    let room_code = col_str(cl_stmt, 9)
    let room_name = col_str(cl_stmt, 10)
    let teacher_name = col_str(cl_stmt, 11)
    let capacity = col_int(cl_stmt, 12)
    let status = col_str(cl_stmt, 13)
    let updated_at = col_str(cl_stmt, 14)
    let active_cnt = col_int(cl_stmt, 15)

    let (st_zh, st_en, st_tone) = class_status_meta(status)
    let hay = (code +
      " " +
      name +
      " " +
      course_code +
      " " +
      course_name +
      " " +
      campus_code +
      " " +
      campus_name +
      " " +
      campus_city +
      " " +
      room_code +
      " " +
      room_name +
      " " +
      teacher_name +
      " " +
      status +
      " " +
      st_zh +
      " " +
      st_en +
      " 班级 课程 class course").to_lower()

    if !all_tokens_match(hay, tokens) {
      continue
    }

    let mut score = 45
    if code.to_lower() == kw_lower {
      score = 100
    } else if code.to_lower().contains(kw_lower) {
      score = 88
    } else if name.to_lower().contains(kw_lower) {
      score = 78
    } else if course_name.to_lower().contains(kw_lower) ||
      teacher_name.to_lower().contains(kw_lower) ||
      campus_name.to_lower().contains(kw_lower) ||
      room_name.to_lower().contains(kw_lower) {
      score = 65
    }

    let title = "\{code} · \{name}"
    let cap_part = if is_guardian_only {
      ""
    } else if is_en {
      "\{active_cnt}/\{capacity} enrolled"
    } else {
      "在读 \{active_cnt}/\{capacity} 人"
    }
    let dur_part = "\{std_min}m"
    let desc = truncate_plain(
      join_non_empty(
        [campus_name, room_name, teacher_name, course_name, cap_part, dur_part],
        " · ",
      ),
      160,
    )

    let tags : Array[Json] = []
    tags.push(make_search_tag(if is_en { "Class" } else { "班级" }, "info"))
    tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
    if campus_name != "" {
      tags.push(make_search_tag(campus_name, "muted"))
    }

    let open_q = json_obj_of([
      ("tab", Json::string("classes")),
      ("class_id", Json::string(cid)),
    ])
    let open_obj = json_obj_of([
      ("key", Json::string("home")),
      ("query", open_q),
    ])
    let entry_id = "class:\{cid}"
    let entry = json_obj_of([
      ("id", Json::string(entry_id)),
      ("title", Json::string(title)),
      ("desc", Json::string(desc)),
      ("activity", Json::string(format_activity_ts(updated_at))),
      ("icon", Json::string("")),
      ("tags", Json::array(tags)),
      ("open", open_obj),
    ])

    candidates.push({ score, updated_at, id: entry_id, json: entry })
  }
  cl_stmt.finalize() catch { _ => () }

  // 2. Search Schedule Sessions (排课课次)
  let ses_stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.class_id, cl.code, cl.name, cr.code, cr.name, cr.standard_minutes, cp.code, cp.name, rm.code, rm.name, COALESCE(tc.name, s.teacher_snapshot_name), s.original_teacher_name, s.start_at, s.start_ms, s.end_ms, s.timezone, s.status, s.cancel_reason, s.updated_at, (SELECT COUNT(1) FROM session_students ss WHERE ss.session_id = s.id) FROM sessions s JOIN classes cl ON cl.id = s.class_id JOIN courses cr ON cr.id = cl.course_id JOIN campuses cp ON cp.id = s.campus_id JOIN rooms rm ON rm.id = s.room_id LEFT JOIN teachers tc ON tc.id = s.teacher_id WHERE s.workspace_id = ?1 AND s.domain_id = ?2 ORDER BY s.start_ms DESC",
  )
  bind_str(ses_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ses_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(ses_stmt) {
    let sid = col_str(ses_stmt, 0)
    if !is_staff_all && !allowed_session_ids.contains(sid) {
      continue
    }
    let class_code = col_str(ses_stmt, 2)
    let class_name = col_str(ses_stmt, 3)
    let course_code = col_str(ses_stmt, 4)
    let course_name = col_str(ses_stmt, 5)
    let std_min = col_int(ses_stmt, 6)
    let campus_code = col_str(ses_stmt, 7)
    let campus_name = col_str(ses_stmt, 8)
    let room_code = col_str(ses_stmt, 9)
    let room_name = col_str(ses_stmt, 10)
    let teacher_name = col_str(ses_stmt, 11)
    let orig_teacher_name = col_str(ses_stmt, 12)
    let start_at = col_str(ses_stmt, 13)
    let start_ms = col_int64(ses_stmt, 14)
    let end_ms = col_int64(ses_stmt, 15)
    let timezone = col_str(ses_stmt, 16)
    let status = col_str(ses_stmt, 17)
    let cancel_reason = col_str(ses_stmt, 18)
    let updated_at = col_str(ses_stmt, 19)
    let student_cnt = col_int(ses_stmt, 20)

    let (st_zh, st_en, st_tone) = session_status_meta(status)
    let (local_date, local_range) = format_local_session_range(
      start_ms,
      end_ms,
      timezone,
    )

    let hay = (sid +
      " " +
      class_code +
      " " +
      class_name +
      " " +
      course_code +
      " " +
      course_name +
      " " +
      campus_code +
      " " +
      campus_name +
      " " +
      room_code +
      " " +
      room_name +
      " " +
      teacher_name +
      " " +
      orig_teacher_name +
      " " +
      local_date +
      " " +
      local_range +
      " " +
      start_at +
      " " +
      status +
      " " +
      st_zh +
      " " +
      st_en +
      " " +
      cancel_reason +
      " 排课 课次 课表 session schedule").to_lower()

    if !all_tokens_match(hay, tokens) {
      continue
    }

    let mut score = 42
    if sid.to_lower() == kw_lower {
      score = 100
    } else if class_code.to_lower().contains(kw_lower) ||
      (local_date != "" && local_date.to_lower().contains(kw_lower)) {
      score = 80
    } else if class_name.to_lower().contains(kw_lower) ||
      teacher_name.to_lower().contains(kw_lower) {
      score = 72
    } else if room_name.to_lower().contains(kw_lower) ||
      campus_name.to_lower().contains(kw_lower) {
      score = 62
    }

    let title = if local_range != "" {
      "\{class_code} \{class_name} · \{local_range}"
    } else {
      "\{class_code} \{class_name}"
    }
    let cnt_part = if is_guardian_only {
      ""
    } else if is_en {
      "\{student_cnt} students"
    } else {
      "\{student_cnt} 人"
    }
    let teacher_part = if orig_teacher_name != "" &&
      orig_teacher_name != teacher_name {
      if is_en {
        "\{teacher_name} (orig: \{orig_teacher_name})"
      } else {
        "\{teacher_name}（原：\{orig_teacher_name}）"
      }
    } else {
      teacher_name
    }
    let desc = truncate_plain(
      join_non_empty(
        [
          campus_name,
          room_name,
          teacher_part,
          cnt_part,
          "\{std_min}m",
          cancel_reason,
        ],
        " · ",
      ),
      160,
    )

    let tags : Array[Json] = []
    tags.push(make_search_tag(if is_en { "Session" } else { "排课" }, "info"))
    tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
    if room_name != "" {
      tags.push(make_search_tag(room_name, "muted"))
    } else if campus_name != "" {
      tags.push(make_search_tag(campus_name, "muted"))
    }

    let target_tab = if status == "cancelled" || status == "rescheduled" {
      "schedule"
    } else {
      "attendance"
    }
    let open_q = json_obj_of([
      ("tab", Json::string(target_tab)),
      ("session_id", Json::string(sid)),
    ])
    let open_obj = json_obj_of([
      ("key", Json::string("home")),
      ("query", open_q),
    ])
    let act_ts = if updated_at != "" { updated_at } else { start_at }
    let entry_id = "session:\{sid}"
    let entry = json_obj_of([
      ("id", Json::string(entry_id)),
      ("title", Json::string(title)),
      ("desc", Json::string(desc)),
      ("activity", Json::string(format_activity_ts(act_ts))),
      ("icon", Json::string("")),
      ("tags", Json::array(tags)),
      ("open", open_obj),
    ])

    candidates.push({ score, updated_at: act_ts, id: entry_id, json: entry })
  }
  ses_stmt.finalize() catch { _ => () }

  // 3. Preload active enrollments & guardians per student (no N+1)
  let enr_by_student : Map[String, Array[(String, String, String)]] = Map([])
  let enr_stmt = prepare_stmt(
    self.conn,
    "SELECT e.student_id, c.id, c.code, c.name FROM enrollments e JOIN classes c ON c.id = e.class_id WHERE e.workspace_id = ?1 AND e.domain_id = ?2 AND e.status = 'active' ORDER BY c.code ASC",
  )
  bind_str(enr_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(enr_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(enr_stmt) {
    let sid = col_str(enr_stmt, 0)
    let cid = col_str(enr_stmt, 1)
    let ccode = col_str(enr_stmt, 2)
    let cname = col_str(enr_stmt, 3)
    if !is_staff_all && !allowed_class_ids.contains(cid) {
      continue
    }
    match enr_by_student.get(sid) {
      Some(arr) => arr.push((cid, ccode, cname))
      None => enr_by_student[sid] = [(cid, ccode, cname)]
    }
  }
  enr_stmt.finalize() catch { _ => () }

  let grd_by_student : Map[String, Array[(Int32, String, String, String)]] = Map([])
  let grd_stmt = prepare_stmt(
    self.conn,
    "SELECT student_id, host_user_id, guardian_name, contact_ref, relationship FROM guardians WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY id ASC",
  )
  bind_str(grd_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(grd_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(grd_stmt) {
    let sid = col_str(grd_stmt, 0)
    let item = (
      col_int(grd_stmt, 1),
      col_str(grd_stmt, 2),
      col_str(grd_stmt, 3),
      col_str(grd_stmt, 4),
    )
    match grd_by_student.get(sid) {
      Some(arr) => arr.push(item)
      None => grd_by_student[sid] = [item]
    }
  }
  grd_stmt.finalize() catch { _ => () }

  // 4. Search Students & Enrollments (学员与课表)
  let stu_stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.code, s.name, s.status, COALESCE(cp.name,''), s.note, s.updated_at, COALESCE((SELECT SUM(available_minutes) FROM hour_packages hp WHERE hp.student_id = s.id AND hp.status IN ('active','frozen')), 0), COALESCE((SELECT COUNT(1) FROM attendance a WHERE a.student_id = s.id AND a.status = 'settlement_pending'), 0) FROM students s LEFT JOIN campuses cp ON cp.id = s.campus_id WHERE s.workspace_id = ?1 AND s.domain_id = ?2 ORDER BY s.updated_at DESC, s.code ASC",
  )
  bind_str(stu_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stu_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(stu_stmt) {
    let sid = col_str(stu_stmt, 0)
    if !is_staff_all && !allowed_student_ids.contains(sid) {
      continue
    }
    let code = col_str(stu_stmt, 1)
    let name = col_str(stu_stmt, 2)
    let status = col_str(stu_stmt, 3)
    let campus_name = col_str(stu_stmt, 4)
    let note = col_str(stu_stmt, 5)
    let updated_at = col_str(stu_stmt, 6)
    let avail_minutes = col_int(stu_stmt, 7)
    let pending_settle = col_int(stu_stmt, 8)

    // Teachers without staff role see minimal student info only (no guardian, no note, no balances)
    let can_see_student_details = is_staff_all ||
      guardian_student_set.contains(sid)

    let (st_zh, st_en, st_tone) = student_status_meta(status)
    let enrs = enr_by_student.get(sid).unwrap_or([])
    let enr_hay_buf = StringBuilder()
    let enr_labels : Array[String] = []
    let mut first_class_code = ""
    for item in enrs {
      let (_, ccode, cname) = item
      if first_class_code == "" {
        first_class_code = ccode
      }
      enr_hay_buf.write_string(" ")
      enr_hay_buf.write_string(ccode)
      enr_hay_buf.write_string(" ")
      enr_hay_buf.write_string(cname)
      enr_labels.push("\{ccode} \{cname}")
    }

    let grd_hay_buf = StringBuilder()
    let grd_desc_parts : Array[String] = []
    if can_see_student_details {
      let gs = grd_by_student.get(sid).unwrap_or([])
      for g in gs {
        let (g_uid, g_name, g_contact, g_rel) = g
        grd_hay_buf.write_string(" ")
        grd_hay_buf.write_string(g_name)
        grd_hay_buf.write_string(" ")
        grd_hay_buf.write_string(g_rel)
        let allow_search_raw = can_search_any_raw_contact ||
          (g_uid > 0 && g_uid == user.userid && !user.is_ai)
        if allow_search_raw && g_contact != "" {
          grd_hay_buf.write_string(" ")
          grd_hay_buf.write_string(g_contact)
        }
        // Always mask phone numbers in federated search preview!
        let masked = mask_contact(g_contact)
        if g_name != "" && masked != "" {
          grd_desc_parts.push("\{g_name}(\{masked})")
        } else if g_name != "" {
          grd_desc_parts.push(g_name)
        }
      }
    }

    let hay_base = (code +
      " " +
      name +
      " " +
      campus_name +
      " " +
      status +
      " " +
      st_zh +
      " " +
      st_en +
      enr_hay_buf.to_string() +
      " 学员 学生 课表 student enrollment").to_lower()
    let hay = if can_see_student_details {
      hay_base +
      " " +
      note.to_lower() +
      grd_hay_buf.to_string().to_lower()
    } else {
      hay_base
    }

    if !all_tokens_match(hay, tokens) {
      continue
    }

    let mut score = 44
    if code.to_lower() == kw_lower || name.to_lower() == kw_lower {
      score = 100
    } else if code.to_lower().contains(kw_lower) {
      score = 88
    } else if name.to_lower().contains(kw_lower) {
      score = 82
    } else if enr_hay_buf.to_string().to_lower().contains(kw_lower) {
      score = 66
    }

    let title = "\{code} · \{name}"
    let enr_summary = join_non_empty(enr_labels, " / ")
    let desc_parts : Array[String] = [campus_name, enr_summary]
    if can_see_student_details {
      let bal_part = if is_en {
        "\{avail_minutes}m avail"
      } else {
        "剩余 \{avail_minutes}m"
      }
      desc_parts.push(bal_part)
      let g_summary = join_non_empty(grd_desc_parts, ", ")
      if g_summary != "" {
        desc_parts.push(g_summary)
      }
      if note != "" {
        desc_parts.push(note)
      }
    }
    let desc = truncate_plain(join_non_empty(desc_parts, " · "), 160)

    let tags : Array[Json] = []
    tags.push(make_search_tag(if is_en { "Student" } else { "学员" }, "info"))
    tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
    if can_see_student_details && pending_settle > 0 {
      tags.push(
        make_search_tag(
          if is_en { "Pending Settle" } else { "待结算" },
          "danger",
        ),
      )
    } else if can_see_student_details && avail_minutes <= low_balance_threshold {
      tags.push(
        make_search_tag(
          if is_en { "Low Hours" } else { "余额偏低" },
          "warning",
        ),
      )
    } else if first_class_code != "" {
      tags.push(make_search_tag(first_class_code, "muted"))
    }

    let open_q = json_obj_of([
      ("tab", Json::string("classes")),
      ("student_id", Json::string(sid)),
    ])
    let open_obj = json_obj_of([
      ("key", Json::string("home")),
      ("query", open_q),
    ])
    let entry_id = "student:\{sid}"
    let entry = json_obj_of([
      ("id", Json::string(entry_id)),
      ("title", Json::string(title)),
      ("desc", Json::string(desc)),
      ("activity", Json::string(format_activity_ts(updated_at))),
      ("icon", Json::string("")),
      ("tags", Json::array(tags)),
      ("open", open_obj),
    ])

    candidates.push({ score, updated_at, id: entry_id, json: entry })
  }
  stu_stmt.finalize() catch { _ => () }

  // Sort by score DESC, updated_at DESC, id ASC
  candidates.sort_by(fn(a, b) {
    if a.score != b.score {
      b.score - a.score
    } else {
      let ts_cmp = b.updated_at.compare(a.updated_at)
      if ts_cmp != 0 {
        ts_cmp
      } else {
        a.id.compare(b.id)
      }
    }
  })

  let total = candidates.length()
  let entries : Array[Json] = []
  let end_idx = if offset + clamped_limit < total {
    offset + clamped_limit
  } else {
    total
  }
  if offset < total {
    for i = offset; i < end_idx; i = i + 1 {
      entries.push(candidates[i].json)
    }
  }
  let has_more = entries.length() > 0 && offset + clamped_limit < total

  json_obj_of([
    ("entries", Json::array(entries)),
    ("isPaginated", Json::boolean(has_more)),
    (
      "cursor",
      if has_more {
        Json::string((offset + clamped_limit).to_string())
      } else {
        Json::null()
      },
    ),
  ])
}
