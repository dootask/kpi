///|
/// Resources (campuses/rooms/teachers/courses/policies), classes, students,
/// guardian minimal-privacy isolation, enrollments, atomic transfers, and resource blocks.

///|
pub fn Store::list_resources(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let campuses : Array[Json] = []
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, timezone, city, address, status, row_version FROM campuses WHERE workspace_id = ? AND domain_id = ? ORDER BY code",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(c_stmt) {
    campuses.push(
      json_obj_of([
        ("id", Json::string(col_str(c_stmt, 0))),
        ("code", Json::string(col_str(c_stmt, 1))),
        ("name", Json::string(col_str(c_stmt, 2))),
        ("timezone", Json::string(col_str(c_stmt, 3))),
        ("city", Json::string(col_str(c_stmt, 4))),
        ("address", Json::string(col_str(c_stmt, 5))),
        ("status", Json::string(col_str(c_stmt, 6))),
        ("version", json_int_num(col_int(c_stmt, 7))),
      ]),
    )
  }
  c_stmt.finalize() catch { _ => () }

  let rooms : Array[Json] = []
  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.campus_id, c.name, r.code, r.name, r.capacity, r.status, r.row_version FROM rooms r JOIN campuses c ON c.id = r.campus_id WHERE r.workspace_id = ? AND r.domain_id = ? ORDER BY r.code",
  )
  bind_str(r_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(r_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(r_stmt) {
    rooms.push(
      json_obj_of([
        ("id", Json::string(col_str(r_stmt, 0))),
        ("campus_id", Json::string(col_str(r_stmt, 1))),
        ("campus_name", Json::string(col_str(r_stmt, 2))),
        ("code", Json::string(col_str(r_stmt, 3))),
        ("name", Json::string(col_str(r_stmt, 4))),
        ("capacity", json_int_num(col_int(r_stmt, 5))),
        ("status", Json::string(col_str(r_stmt, 6))),
        ("version", json_int_num(col_int(r_stmt, 7))),
      ]),
    )
  }
  r_stmt.finalize() catch { _ => () }

  let teachers : Array[Json] = []
  let t_stmt = prepare_stmt(
    self.conn,
    "SELECT id, host_user_id, name, qualification_json, primary_campus_id, status, row_version FROM teachers WHERE workspace_id = ? AND domain_id = ? ORDER BY id",
  )
  bind_str(t_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(t_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(t_stmt) {
    let q_json = @json.parse(col_str(t_stmt, 3)) catch { _ => Json::array([]) }
    teachers.push(
      json_obj_of([
        ("id", Json::string(col_str(t_stmt, 0))),
        ("host_user_id", json_int_num(col_int(t_stmt, 1))),
        ("name", Json::string(col_str(t_stmt, 2))),
        ("qualifications", q_json),
        ("primary_campus_id", Json::string(col_str(t_stmt, 4))),
        ("status", Json::string(col_str(t_stmt, 5))),
        ("version", json_int_num(col_int(t_stmt, 6))),
      ]),
    )
  }
  t_stmt.finalize() catch { _ => () }

  let courses : Array[Json] = []
  let cr_stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, standard_minutes, qualification_rule, status, row_version FROM courses WHERE workspace_id = ? AND domain_id = ? ORDER BY code",
  )
  bind_str(cr_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(cr_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(cr_stmt) {
    courses.push(
      json_obj_of([
        ("id", Json::string(col_str(cr_stmt, 0))),
        ("code", Json::string(col_str(cr_stmt, 1))),
        ("name", Json::string(col_str(cr_stmt, 2))),
        ("standard_minutes", json_int_num(col_int(cr_stmt, 3))),
        ("qualification_rule", Json::string(col_str(cr_stmt, 4))),
        ("status", Json::string(col_str(cr_stmt, 5))),
        ("version", json_int_num(col_int(cr_stmt, 6))),
      ]),
    )
  }
  cr_stmt.finalize() catch { _ => () }

  let policies : Array[Json] = []
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT id, version_no, name, late_rule, leave_rule, absence_rule, rounding, require_guardian_ack, status FROM consumption_policies WHERE workspace_id = ? AND domain_id = ? ORDER BY version_no DESC",
  )
  bind_str(p_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(p_stmt, 2, DEFAULT_DOMAIN_ID)
  while step_row(p_stmt) {
    policies.push(
      json_obj_of([
        ("id", Json::string(col_str(p_stmt, 0))),
        ("version_no", json_int_num(col_int(p_stmt, 1))),
        ("name", Json::string(col_str(p_stmt, 2))),
        ("late_rule", Json::string(col_str(p_stmt, 3))),
        ("leave_rule", Json::string(col_str(p_stmt, 4))),
        ("absence_rule", Json::string(col_str(p_stmt, 5))),
        ("rounding", Json::string(col_str(p_stmt, 6))),
        ("require_guardian_ack", Json::boolean(col_bool(p_stmt, 7))),
        ("status", Json::string(col_str(p_stmt, 8))),
      ]),
    )
  }
  p_stmt.finalize() catch { _ => () }

  let _ = user
  json_obj_of([
    ("campuses", Json::array(campuses)),
    ("rooms", Json::array(rooms)),
    ("teachers", Json::array(teachers)),
    ("courses", Json::array(courses)),
    ("policies", Json::array(policies)),
    ("travel_buffer_minutes", json_int_num(self.get_travel_buffer_minutes())),
    ("as_of", Json::string(@plugin_kit.now_iso())),
  ])
}

///|
pub fn Store::list_classes(
  self : Store,
  user : AuthUser,
  campus_id~ : String = "",
  course_id~ : String = "",
  status~ : String = "",
  q~ : String = "",
  limit~ : Int32 = 100,
) -> Json raise @plugin_kit.ApiFail {
  let lim = if limit <= 0 || limit > 100 { 100 } else { limit }
  let guardian_ids = if user.is_guardian && !user.is_academic && !user.is_admin {
    self.guardian_student_ids(user.userid)
  } else {
    []
  }
  let teacher_only_id = if user.is_teacher && !user.is_academic && !user.is_admin &&
    !user.is_reviewer {
    self.teacher_id_for_user(user.userid)
  } else {
    None
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT cl.id, cl.code, cl.name, cl.course_id, cr.name, cr.standard_minutes, cr.qualification_rule, cl.campus_id, cp.name, cl.default_room_id, COALESCE(rm.name,''), COALESCE(rm.capacity,0), cl.default_teacher_id, COALESCE(tc.name,''), cl.capacity, cl.status, cl.row_version, (SELECT COUNT(1) FROM enrollments e WHERE e.class_id = cl.id AND e.status = 'active') FROM classes cl JOIN courses cr ON cr.id = cl.course_id JOIN campuses cp ON cp.id = cl.campus_id LEFT JOIN rooms rm ON rm.id = cl.default_room_id LEFT JOIN teachers tc ON tc.id = cl.default_teacher_id WHERE cl.workspace_id = ? AND cl.domain_id = ? ORDER BY cl.code LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, lim)

  let q_low = q.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let cid = col_str(stmt, 0)
    let code = col_str(stmt, 1)
    let name = col_str(stmt, 2)
    let crs_id = col_str(stmt, 3)
    let cmp_id = col_str(stmt, 7)
    let def_tch_id = col_str(stmt, 12)
    let st = col_str(stmt, 15)

    if campus_id != "" && cmp_id != campus_id {
      continue
    }
    if course_id != "" && crs_id != course_id {
      continue
    }
    if status != "" && st != status {
      continue
    }
    if q_low != "" &&
      !code.to_lower().contains(q_low) &&
      !name.to_lower().contains(q_low) {
      continue
    }
    if teacher_only_id is Some(tid) && def_tch_id != tid {
      continue
    }

    // Load active enrollments for this class (scoped for guardian!)
    let enr_list : Array[Json] = []
    let estmt = prepare_stmt(
      self.conn,
      "SELECT e.id, e.student_id, s.code, s.name, e.start_on, e.end_on, e.status, e.row_version FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.class_id = ? AND e.status = 'active' ORDER BY e.start_on, s.code",
    )
    bind_str(estmt, 1, cid)
    let mut guardian_match = guardian_ids.is_empty()
    while step_row(estmt) {
      let sid = col_str(estmt, 1)
      if !guardian_ids.is_empty() {
        if !guardian_ids.contains(sid) {
          continue
        }
        guardian_match = true
      }
      enr_list.push(
        json_obj_of([
          ("id", Json::string(col_str(estmt, 0))),
          ("student_id", Json::string(sid)),
          ("student_code", Json::string(col_str(estmt, 2))),
          ("student_name", Json::string(col_str(estmt, 3))),
          ("start_on", Json::string(col_str(estmt, 4))),
          ("end_on", Json::string(col_str(estmt, 5))),
          ("status", Json::string(col_str(estmt, 6))),
          ("version", json_int_num(col_int(estmt, 7))),
        ]),
      )
    }
    estmt.finalize() catch { _ => () }

    if !guardian_match {
      continue
    }

    let actions : Array[Json] = []
    if user.is_academic && !user.is_ai {
      actions.push(Json::string("enroll"))
      actions.push(Json::string("schedule"))
      if st == "draft" {
        actions.push(Json::string("delete_draft"))
      }
    }

    items.push(
      json_obj_of([
        ("id", Json::string(cid)),
        ("code", Json::string(code)),
        ("name", Json::string(name)),
        ("course_id", Json::string(crs_id)),
        ("course_name", Json::string(col_str(stmt, 4))),
        ("standard_minutes", json_int_num(col_int(stmt, 5))),
        ("qualification_rule", Json::string(col_str(stmt, 6))),
        ("campus_id", Json::string(cmp_id)),
        ("campus_name", Json::string(col_str(stmt, 8))),
        ("default_room_id", Json::string(col_str(stmt, 9))),
        ("default_room_name", Json::string(col_str(stmt, 10))),
        ("default_room_capacity", json_int_num(col_int(stmt, 11))),
        ("default_teacher_id", Json::string(def_tch_id)),
        ("default_teacher_name", Json::string(col_str(stmt, 13))),
        ("capacity", json_int_num(col_int(stmt, 14))),
        ("status", Json::string(st)),
        ("version", json_int_num(col_int(stmt, 16))),
        ("active_enrollment_count", json_int_num(col_int(stmt, 17))),
        ("enrollments", Json::array(enr_list)),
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
pub fn Store::create_class(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_academic && !user.is_admin && !user.is_ai {
    raise @plugin_kit.Forbidden("无权限创建班级")
  }
  match self.check_idempotency(idem_key, "create_class", body) {
    Some(cached) => return cached
    None => ()
  }

  let code = json_str(body, "code")
  let name = json_str(body, "name")
  let course_id = json_str(body, "course_id")
  let campus_id = json_str(body, "campus_id")
  let default_room_id = json_str(body, "default_room_id")
  let default_teacher_id = json_str(body, "default_teacher_id")
  let capacity = json_int(body, "capacity", default_val=4)
  // AI caller may only create draft classes (D permission)
  let raw_status = json_str(body, "status", default_val="draft")
  let status = if user.is_ai {
    "draft"
  } else if raw_status == "enrolling" || raw_status == "active" {
    raw_status
  } else {
    "draft"
  }

  if code == "" || name == "" || course_id == "" || campus_id == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_FIELDS",
      "班级编号、名称、课程与校区为必填项",
    )
  }
  if capacity <= 0 {
    raise @plugin_kit.BadRequest("INVALID_CAPACITY", "班级容量必须大于 0")
  }

  // Validate course & qualification rule
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT qualification_rule FROM courses WHERE id = ? AND workspace_id = ?",
  )
  bind_str(cstmt, 1, course_id)
  bind_str(cstmt, 2, DEFAULT_WORKSPACE_ID)
  let mut qual_rule = ""
  let mut course_found = false
  if step_row(cstmt) {
    course_found = true
    qual_rule = col_str(cstmt, 0)
  }
  cstmt.finalize() catch { _ => () }
  if !course_found {
    raise @plugin_kit.NotFound("课程不存在")
  }

  // Validate room capacity if room specified
  if default_room_id != "" {
    let rstmt = prepare_stmt(
      self.conn,
      "SELECT capacity, campus_id FROM rooms WHERE id = ?",
    )
    bind_str(rstmt, 1, default_room_id)
    let mut r_cap = 0
    let mut r_cmp = ""
    let mut r_found = false
    if step_row(rstmt) {
      r_found = true
      r_cap = col_int(rstmt, 0)
      r_cmp = col_str(rstmt, 1)
    }
    rstmt.finalize() catch { _ => () }
    if !r_found {
      raise @plugin_kit.NotFound("默认教室不存在")
    }
    if r_cmp != campus_id {
      raise @plugin_kit.BadRequest(
        "ROOM_CAMPUS_MISMATCH",
        "默认教室不属于所选校区",
      )
    }
    if capacity > r_cap {
      raise @plugin_kit.Conflict(
        "CAPACITY_EXCEEDS_ROOM",
        "班级人数上限（\{capacity}）超过教室容量（\{r_cap}）",
      )
    }
  }

  // Validate teacher qualification if teacher specified
  if default_teacher_id != "" {
    let tstmt = prepare_stmt(
      self.conn,
      "SELECT qualification_json, status FROM teachers WHERE id = ?",
    )
    bind_str(tstmt, 1, default_teacher_id)
    let mut t_qual = "[]"
    let mut t_status = ""
    let mut t_found = false
    if step_row(tstmt) {
      t_found = true
      t_qual = col_str(tstmt, 0)
      t_status = col_str(tstmt, 1)
    }
    tstmt.finalize() catch { _ => () }
    if !t_found {
      raise @plugin_kit.NotFound("默认教师不存在")
    }
    if t_status != "active" {
      raise @plugin_kit.Conflict("TEACHER_INACTIVE", "所选教师当前非在职可授课状态")
    }
    if !teacher_has_qualification(t_qual, qual_rule) {
      raise @plugin_kit.BadRequest(
        "TEACHER_QUALIFICATION_MISMATCH",
        "所选教师未具备课程要求的资质（\{qual_rule}）",
      )
    }
  }

  let cid = next_id("cls")
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let dup = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM classes WHERE workspace_id = ? AND domain_id = ? AND code = ?",
    )
    bind_str(dup, 1, DEFAULT_WORKSPACE_ID)
    bind_str(dup, 2, DEFAULT_DOMAIN_ID)
    bind_str(dup, 3, code)
    let mut cnt = 0
    if step_row(dup) {
      cnt = col_int(dup, 0)
    }
    dup.finalize() catch { _ => () }
    if cnt > 0 {
      raise @plugin_kit.Conflict("DUPLICATE_CLASS_CODE", "班级编号 \{code} 已存在")
    }

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO classes (id, workspace_id, domain_id, code, name, course_id, campus_id, default_room_id, default_teacher_id, capacity, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, cid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, code)
    bind_str(ins, 5, name)
    bind_str(ins, 6, course_id)
    bind_str(ins, 7, campus_id)
    bind_str(ins, 8, default_room_id)
    bind_str(ins, 9, default_teacher_id)
    bind_int(ins, 10, capacity)
    bind_str(ins, 11, status)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    let resp = json_obj_of([
      ("id", Json::string(cid)),
      ("code", Json::string(code)),
      ("name", Json::string(name)),
      ("course_id", Json::string(course_id)),
      ("campus_id", Json::string(campus_id)),
      ("default_room_id", Json::string(default_room_id)),
      ("default_teacher_id", Json::string(default_teacher_id)),
      ("capacity", json_int_num(capacity)),
      ("status", Json::string(status)),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "create_class",
      "class",
      cid,
      after_version=1,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "create_class", body, 201, resp)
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
/// List students strictly within caller authorization scope:
/// - Guardians see ONLY explicitly linked children (never other students' names, hours, or contacts).
/// - Teachers without academic/admin role see ONLY minimal info of students in their classes (no guardian contacts).
/// - Guardian raw contact_ref requires explicit `can_view_guardian_contact` (system admin does NOT inherit automatically!).
pub fn Store::list_students(
  self : Store,
  user : AuthUser,
  q~ : String = "",
  status~ : String = "",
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
  let teacher_student_ids : Array[String] = []
  if is_teacher_only {
    match self.teacher_id_for_user(user.userid) {
      Some(tid) => {
        let ts = prepare_stmt(
          self.conn,
          "SELECT DISTINCT ss.student_id FROM session_students ss JOIN sessions s ON s.id = ss.session_id WHERE s.teacher_id = ? UNION SELECT DISTINCT e.student_id FROM enrollments e JOIN classes c ON c.id = e.class_id WHERE c.default_teacher_id = ? AND e.status = 'active'",
        )
        bind_str(ts, 1, tid)
        bind_str(ts, 2, tid)
        while step_row(ts) {
          teacher_student_ids.push(col_str(ts, 0))
        }
        ts.finalize() catch { _ => () }
      }
      None => ()
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.code, s.name, s.status, s.campus_id, COALESCE(cp.name,''), s.note, s.row_version, COALESCE((SELECT SUM(available_minutes) FROM hour_packages hp WHERE hp.student_id = s.id AND hp.status IN ('active','frozen')), 0), COALESCE((SELECT SUM(frozen_minutes) FROM hour_packages hp WHERE hp.student_id = s.id), 0), COALESCE((SELECT SUM(restricted_minutes) FROM hour_packages hp WHERE hp.student_id = s.id), 0), COALESCE((SELECT COUNT(1) FROM attendance a WHERE a.student_id = s.id AND a.status = 'settlement_pending'), 0) FROM students s LEFT JOIN campuses cp ON cp.id = s.campus_id WHERE s.workspace_id = ? AND s.domain_id = ? ORDER BY s.code LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, lim)

  let q_low = q.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let sid = col_str(stmt, 0)
    let code = col_str(stmt, 1)
    let name = col_str(stmt, 2)
    let st = col_str(stmt, 3)

    if is_guardian_only && !guardian_ids.contains(sid) {
      continue
    }
    if is_teacher_only && !teacher_student_ids.contains(sid) {
      continue
    }
    if status != "" && st != status {
      continue
    }
    if q_low != "" &&
      !code.to_lower().contains(q_low) &&
      !name.to_lower().contains(q_low) {
      continue
    }

    // Guardians info with strict privacy masking
    let g_list : Array[Json] = []
    if !is_teacher_only {
      let gstmt = prepare_stmt(
        self.conn,
        "SELECT id, host_user_id, guardian_name, contact_ref, relationship, verified_scope FROM guardians WHERE student_id = ?",
      )
      bind_str(gstmt, 1, sid)
      while step_row(gstmt) {
        let g_uid = col_int(gstmt, 1)
        let raw_contact = col_str(gstmt, 3)
        let allow_raw = (user.can_view_guardian_contact && !user.is_ai) ||
          (g_uid > 0 && g_uid == user.userid)
        let shown_contact = if allow_raw {
          raw_contact
        } else {
          mask_contact(raw_contact)
        }
        g_list.push(
          json_obj_of([
            ("id", Json::string(col_str(gstmt, 0))),
            ("host_user_id", json_int_num(g_uid)),
            ("guardian_name", Json::string(col_str(gstmt, 2))),
            ("contact_ref", Json::string(shown_contact)),
            ("contact_masked", Json::boolean(!allow_raw)),
            ("relationship", Json::string(col_str(gstmt, 4))),
            ("verified_scope", Json::string(col_str(gstmt, 5))),
          ]),
        )
      }
      gstmt.finalize() catch { _ => () }
    }

    let obj_pairs : Array[(String, Json)] = [
      ("id", Json::string(sid)),
      ("code", Json::string(code)),
      ("name", Json::string(name)),
      ("status", Json::string(st)),
      ("campus_id", Json::string(col_str(stmt, 4))),
      ("campus_name", Json::string(col_str(stmt, 5))),
      ("note", Json::string(if is_teacher_only { "" } else { col_str(stmt, 6) })),
      ("version", json_int_num(col_int(stmt, 7))),
      ("guardians", Json::array(g_list)),
    ]
    if !is_teacher_only {
      obj_pairs.push(("available_minutes", json_int_num(col_int(stmt, 8))))
      obj_pairs.push(("frozen_minutes", json_int_num(col_int(stmt, 9))))
      obj_pairs.push(("restricted_minutes", json_int_num(col_int(stmt, 10))))
      obj_pairs.push(("pending_settlement_count", json_int_num(col_int(stmt, 11))))
    }
    items.push(json_obj_of(obj_pairs))
  }
  stmt.finalize() catch { _ => () }

  json_obj_of([
    ("items", Json::array(items)),
    ("next_cursor", Json::null()),
    ("as_of", Json::string(@plugin_kit.now_iso())),
  ])
}

///|
pub fn Store::create_student(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  match self.check_idempotency(idem_key, "create_student", body) {
    Some(cached) => return cached
    None => ()
  }
  let code = json_str(body, "code")
  let name = json_str(body, "name")
  let campus_id = json_str(body, "campus_id", default_val="cmp_sh")
  let note = json_str(body, "note")
  let g_name = json_str(body, "guardian_name")
  let g_rel = json_str(body, "guardian_relationship", default_val="监护人")
  let g_contact = json_str(body, "guardian_contact")
  let g_uid = json_int(body, "guardian_user_id", default_val=0)
  let verified_scope = json_str(
    body,
    "verified_scope",
    default_val="schedule,attendance,leave,ledger",
  )

  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "学员编号与姓名为必填项")
  }

  let sid = next_id("stu")
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let dup = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM students WHERE workspace_id = ? AND domain_id = ? AND code = ?",
    )
    bind_str(dup, 1, DEFAULT_WORKSPACE_ID)
    bind_str(dup, 2, DEFAULT_DOMAIN_ID)
    bind_str(dup, 3, code)
    let mut cnt = 0
    if step_row(dup) {
      cnt = col_int(dup, 0)
    }
    dup.finalize() catch { _ => () }
    if cnt > 0 {
      raise @plugin_kit.Conflict("DUPLICATE_STUDENT_CODE", "学员编号 \{code} 已存在")
    }

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO students (id, workspace_id, domain_id, code, name, status, campus_id, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)",
    )
    bind_str(ins, 1, sid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, code)
    bind_str(ins, 5, name)
    bind_str(ins, 6, campus_id)
    bind_str(ins, 7, note)
    bind_str(ins, 8, now)
    bind_str(ins, 9, now)
    step_and_finalize(ins)

    if g_name != "" || g_uid > 0 {
      let gins = prepare_stmt(
        self.conn,
        "INSERT INTO guardians (id, workspace_id, domain_id, student_id, host_user_id, guardian_name, contact_ref, relationship, verified_scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(gins, 1, next_id("grd"))
      bind_str(gins, 2, DEFAULT_WORKSPACE_ID)
      bind_str(gins, 3, DEFAULT_DOMAIN_ID)
      bind_str(gins, 4, sid)
      bind_int(gins, 5, g_uid)
      bind_str(gins, 6, if g_name == "" { "监护人" } else { g_name })
      bind_str(gins, 7, g_contact)
      bind_str(gins, 8, g_rel)
      bind_str(gins, 9, verified_scope)
      bind_str(gins, 10, now)
      bind_str(gins, 11, now)
      step_and_finalize(gins)
    }

    let resp = json_obj_of([
      ("id", Json::string(sid)),
      ("code", Json::string(code)),
      ("name", Json::string(name)),
      ("campus_id", Json::string(campus_id)),
      ("status", Json::string("active")),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "create_student",
      "student",
      sid,
      after_version=1,
      request_id~,
      detail=json_obj_of([
        ("code", Json::string(code)),
        ("campus_id", Json::string(campus_id)),
      ]),
    )
    self.save_idempotency(idem_key, "create_student", body, 201, resp)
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
/// Enroll student into class with strict class capacity + room capacity check inside transaction.
pub fn Store::enroll_student(
  self : Store,
  class_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "enroll:" + class_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let student_id = json_str(body, "student_id")
  let start_on = json_str(
    body,
    "start_on",
    default_val=@plugin_kit.format_date_utc(@plugin_kit.now_ms()),
  )
  let end_on = json_str(body, "end_on", default_val="2027-12-31")
  let add_to_future_sessions = json_bool(
    body,
    "sync_future_sessions",
    default_val=false,
  )
  if student_id == "" {
    raise @plugin_kit.BadRequest("MISSING_STUDENT", "请选择要入班的学员")
  }

  self.begin_tx()
  try {
    let cstmt = prepare_stmt(
      self.conn,
      "SELECT cl.capacity, cl.status, COALESCE(rm.capacity, cl.capacity) FROM classes cl LEFT JOIN rooms rm ON rm.id = cl.default_room_id WHERE cl.id = ?",
    )
    bind_str(cstmt, 1, class_id)
    let mut cls_cap = 0
    let mut cls_status = ""
    let mut room_cap = 0
    let mut found = false
    if step_row(cstmt) {
      found = true
      cls_cap = col_int(cstmt, 0)
      cls_status = col_str(cstmt, 1)
      room_cap = col_int(cstmt, 2)
    }
    cstmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("班级不存在")
    }
    if cls_status == "completed" || cls_status == "closed" {
      raise @plugin_kit.Conflict("CLASS_CLOSED", "已结班或关闭的班级不可新增入班")
    }

    let sstmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM students WHERE id = ?",
    )
    bind_str(sstmt, 1, student_id)
    let mut s_exists = 0
    if step_row(sstmt) {
      s_exists = col_int(sstmt, 0)
    }
    sstmt.finalize() catch { _ => () }
    if s_exists == 0 {
      raise @plugin_kit.NotFound("学员不存在")
    }

    let dup = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM enrollments WHERE class_id = ? AND student_id = ? AND status = 'active'",
    )
    bind_str(dup, 1, class_id)
    bind_str(dup, 2, student_id)
    let mut dup_cnt = 0
    if step_row(dup) {
      dup_cnt = col_int(dup, 0)
    }
    dup.finalize() catch { _ => () }
    if dup_cnt > 0 {
      raise @plugin_kit.Conflict("ALREADY_ENROLLED", "该学员已在当前班级中")
    }

    let cnt_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM enrollments WHERE class_id = ? AND status = 'active'",
    )
    bind_str(cnt_stmt, 1, class_id)
    let mut active_cnt = 0
    if step_row(cnt_stmt) {
      active_cnt = col_int(cnt_stmt, 0)
    }
    cnt_stmt.finalize() catch { _ => () }

    let eff_cap = if room_cap > 0 && room_cap < cls_cap {
      room_cap
    } else {
      cls_cap
    }
    if active_cnt >= eff_cap {
      raise @plugin_kit.Conflict(
        "CLASS_CAPACITY_FULL",
        "班级容量已满（当前 \{active_cnt}/\{eff_cap}），禁止超员入班",
      )
    }

    let eid = next_id("enr")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO enrollments (id, workspace_id, domain_id, class_id, student_id, start_on, end_on, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)",
    )
    bind_str(ins, 1, eid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, class_id)
    bind_str(ins, 5, student_id)
    bind_str(ins, 6, start_on)
    bind_str(ins, 7, end_on)
    bind_str(ins, 8, now)
    bind_str(ins, 9, now)
    step_and_finalize(ins)

    // Preview / optionally sync future planned/published sessions (never touch settled sessions!)
    let future_sessions : Array[Json] = []
    let fstmt = prepare_stmt(
      self.conn,
      "SELECT id, start_at, end_at, status FROM sessions WHERE class_id = ? AND status IN ('planned','published') ORDER BY start_ms",
    )
    bind_str(fstmt, 1, class_id)
    while step_row(fstmt) {
      let ses_id = col_str(fstmt, 0)
      future_sessions.push(
        json_obj_of([
          ("session_id", Json::string(ses_id)),
          ("start_at", Json::string(col_str(fstmt, 1))),
          ("end_at", Json::string(col_str(fstmt, 2))),
          ("status", Json::string(col_str(fstmt, 3))),
        ]),
      )
      if add_to_future_sessions {
        let ss = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO session_students (id, workspace_id, domain_id, session_id, student_id, attendance_scope, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'regular', ?, ?)",
        )
        bind_str(ss, 1, next_id("ss"))
        bind_str(ss, 2, DEFAULT_WORKSPACE_ID)
        bind_str(ss, 3, DEFAULT_DOMAIN_ID)
        bind_str(ss, 4, ses_id)
        bind_str(ss, 5, student_id)
        bind_str(ss, 6, now)
        bind_str(ss, 7, now)
        step_and_finalize(ss)
      }
    }
    fstmt.finalize() catch { _ => () }

    let resp = json_obj_of([
      ("id", Json::string(eid)),
      ("class_id", Json::string(class_id)),
      ("student_id", Json::string(student_id)),
      ("start_on", Json::string(start_on)),
      ("end_on", Json::string(end_on)),
      ("status", Json::string("active")),
      ("active_enrollment_count", json_int_num(active_cnt + 1)),
      ("capacity", json_int_num(eff_cap)),
      ("future_sessions_preview", Json::array(future_sessions)),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "enroll_student",
      "enrollment",
      eid,
      after_version=1,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, scope, body, 201, resp)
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
/// Atomic class transfer: closes old enrollment and creates target enrollment in one SQLite transaction.
/// Never alters already settled sessions; hour conversion across different standard minutes must be approved separately.
pub fn Store::transfer_enrollment(
  self : Store,
  enrollment_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let scope = "transfer:" + enrollment_id
  match self.check_idempotency(idem_key, scope, body) {
    Some(cached) => return cached
    None => ()
  }
  let target_class_id = json_str(body, "target_class_id")
  let effective_on = json_str(
    body,
    "effective_on",
    default_val=@plugin_kit.format_date_utc(@plugin_kit.now_ms()),
  )
  let reason = json_str(body, "reason", default_val="学员转班")
  let expected_ver = json_int(body, "expected_version", default_val=0)
  if target_class_id == "" {
    raise @plugin_kit.BadRequest("MISSING_TARGET_CLASS", "请选择目标班级")
  }

  self.begin_tx()
  try {
    let estmt = prepare_stmt(
      self.conn,
      "SELECT e.class_id, e.student_id, e.status, e.row_version, c1.course_id, cr1.standard_minutes FROM enrollments e JOIN classes c1 ON c1.id = e.class_id JOIN courses cr1 ON cr1.id = c1.course_id WHERE e.id = ?",
    )
    bind_str(estmt, 1, enrollment_id)
    let mut old_class_id = ""
    let mut student_id = ""
    let mut old_status = ""
    let mut cur_ver = 0
    let mut old_std_min = 45
    let mut found = false
    if step_row(estmt) {
      found = true
      old_class_id = col_str(estmt, 0)
      student_id = col_str(estmt, 1)
      old_status = col_str(estmt, 2)
      cur_ver = col_int(estmt, 3)
      old_std_min = col_int(estmt, 5)
    }
    estmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("入班记录不存在")
    }
    if old_status != "active" {
      raise @plugin_kit.Conflict("ENROLLMENT_NOT_ACTIVE", "当前入班记录非在读状态，不可转班")
    }
    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "入班记录版本已变更，请刷新后重试")
    }
    if old_class_id == target_class_id {
      raise @plugin_kit.BadRequest("SAME_CLASS", "目标班级与当前班级相同")
    }

    let tstmt = prepare_stmt(
      self.conn,
      "SELECT cl.capacity, cl.status, COALESCE(rm.capacity, cl.capacity), cr.standard_minutes FROM classes cl JOIN courses cr ON cr.id = cl.course_id LEFT JOIN rooms rm ON rm.id = cl.default_room_id WHERE cl.id = ?",
    )
    bind_str(tstmt, 1, target_class_id)
    let mut t_cap = 0
    let mut t_status = ""
    let mut t_room_cap = 0
    let mut new_std_min = 45
    let mut t_found = false
    if step_row(tstmt) {
      t_found = true
      t_cap = col_int(tstmt, 0)
      t_status = col_str(tstmt, 1)
      t_room_cap = col_int(tstmt, 2)
      new_std_min = col_int(tstmt, 3)
    }
    tstmt.finalize() catch { _ => () }
    if !t_found {
      raise @plugin_kit.NotFound("目标班级不存在")
    }
    if t_status == "completed" || t_status == "closed" {
      raise @plugin_kit.Conflict("TARGET_CLASS_CLOSED", "目标班级已关闭")
    }

    let cnt_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM enrollments WHERE class_id = ? AND status = 'active'",
    )
    bind_str(cnt_stmt, 1, target_class_id)
    let mut t_active = 0
    if step_row(cnt_stmt) {
      t_active = col_int(cnt_stmt, 0)
    }
    cnt_stmt.finalize() catch { _ => () }
    let eff_cap = if t_room_cap > 0 && t_room_cap < t_cap {
      t_room_cap
    } else {
      t_cap
    }
    if t_active >= eff_cap {
      raise @plugin_kit.Conflict(
        "TARGET_CLASS_FULL",
        "目标班级容量已满（\{t_active}/\{eff_cap}），转班被阻断",
      )
    }

    let new_eid = next_id("enr")
    let now = @plugin_kit.now_iso()
    let upd = prepare_stmt(
      self.conn,
      "UPDATE enrollments SET status = 'transferred', end_on = ?, transferred_to_id = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, effective_on)
    bind_str(upd, 2, new_eid)
    bind_str(upd, 3, now)
    bind_str(upd, 4, enrollment_id)
    bind_int(upd, 5, cur_ver)
    step_and_finalize(upd)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "转班并发冲突，请重试")
    }

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO enrollments (id, workspace_id, domain_id, class_id, student_id, start_on, end_on, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '2027-12-31', 'active', ?, ?)",
    )
    bind_str(ins, 1, new_eid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, target_class_id)
    bind_str(ins, 5, student_id)
    bind_str(ins, 6, effective_on)
    bind_str(ins, 7, now)
    bind_str(ins, 8, now)
    step_and_finalize(ins)

    let needs_hour_conversion = old_std_min != new_std_min
    let resp = json_obj_of([
      ("old_enrollment_id", Json::string(enrollment_id)),
      ("new_enrollment_id", Json::string(new_eid)),
      ("student_id", Json::string(student_id)),
      ("from_class_id", Json::string(old_class_id)),
      ("to_class_id", Json::string(target_class_id)),
      ("effective_on", Json::string(effective_on)),
      ("needs_hour_conversion_review", Json::boolean(needs_hour_conversion)),
      ("old_standard_minutes", json_int_num(old_std_min)),
      ("new_standard_minutes", json_int_num(new_std_min)),
    ])
    self.append_audit(
      user,
      "transfer_enrollment",
      "enrollment",
      enrollment_id,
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
pub fn Store::list_resource_blocks(
  self : Store,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, resource_type, resource_id, start_at, end_at, source_ref, reason, row_version FROM resource_blocks WHERE workspace_id = ? AND domain_id = ? ORDER BY start_ms",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    items.push(
      json_obj_of([
        ("id", Json::string(col_str(stmt, 0))),
        ("resource_type", Json::string(col_str(stmt, 1))),
        ("resource_id", Json::string(col_str(stmt, 2))),
        ("start_at", Json::string(col_str(stmt, 3))),
        ("end_at", Json::string(col_str(stmt, 4))),
        ("source_ref", Json::string(col_str(stmt, 5))),
        ("reason", Json::string(col_str(stmt, 6))),
        ("version", json_int_num(col_int(stmt, 7))),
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
pub fn Store::create_resource_block(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  match self.check_idempotency(idem_key, "create_resource_block", body) {
    Some(cached) => return cached
    None => ()
  }
  let rtype = json_str(body, "resource_type")
  let rid = json_str(body, "resource_id")
  let source_ref = json_str(body, "source_ref")
  let reason = json_str(body, "reason")
  if (rtype != "teacher" && rtype != "room") || rid == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_RESOURCE",
      "resource_type 必须为 teacher 或 room 且需提供 resource_id",
    )
  }
  let (start_ms, end_ms, _) = resolve_session_window(body)
  let bid = next_id("blk")
  let now = @plugin_kit.now_iso()
  let start_iso = format_utc_sec(start_ms)
  let end_iso = format_utc_sec(end_ms)

  self.begin_tx()
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO resource_blocks (id, workspace_id, domain_id, resource_type, resource_id, start_at, end_at, start_ms, end_ms, source_ref, reason, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, bid)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, rtype)
    bind_str(ins, 5, rid)
    bind_str(ins, 6, start_iso)
    bind_str(ins, 7, end_iso)
    bind_int64(ins, 8, start_ms)
    bind_int64(ins, 9, end_ms)
    bind_str(ins, 10, source_ref)
    bind_str(ins, 11, reason)
    bind_int(ins, 12, user.userid)
    bind_str(ins, 13, now)
    bind_str(ins, 14, now)
    step_and_finalize(ins)

    let resp = json_obj_of([
      ("id", Json::string(bid)),
      ("resource_type", Json::string(rtype)),
      ("resource_id", Json::string(rid)),
      ("start_at", Json::string(start_iso)),
      ("end_at", Json::string(end_iso)),
      ("source_ref", Json::string(source_ref)),
      ("reason", Json::string(reason)),
      ("version", json_int_num(1)),
    ])
    self.append_audit(
      user,
      "create_resource_block",
      "resource_block",
      bid,
      after_version=1,
      reason~,
      request_id~,
      detail=resp,
    )
    self.save_idempotency(idem_key, "create_resource_block", body, 201, resp)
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
/// Mark a teacher departed while preserving historical session snapshots.
pub fn Store::mark_teacher_departed(
  self : Store,
  teacher_id : String,
  user : AuthUser,
  reason~ : String = "教师离职停权",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_academic(user)
  let now = @plugin_kit.now_iso()
  self.begin_tx()
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE teachers SET status = 'departed', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, teacher_id)
    step_and_finalize(upd)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.NotFound("教师不存在")
    }
    let resp = json_obj_of([
      ("id", Json::string(teacher_id)),
      ("status", Json::string("departed")),
    ])
    self.append_audit(
      user,
      "teacher_departed",
      "teacher",
      teacher_id,
      reason~,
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
