///|
/// Core database operations, state machine transitions, and safety invariant
/// enforcement for Permit to Work (PTW).

///|
pub fn Store::list_permit_types(
  self : Store,
) -> Array[PermitType] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, code, name, name_en, risk_level, max_duration_hours, max_extension_hours,
      #|       require_gas_test, require_isolation, suspend_reconfirm_minutes, exclusive_group,
      #|       required_roles_json, default_hazards_json, default_controls_json, sort_order, created_at
      #|FROM permit_types ORDER BY sort_order ASC, code ASC
    ),
  )
  let out : Array[PermitType] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        name_en: col_str(stmt, 3),
        risk_level: col_str(stmt, 4),
        max_duration_hours: col_int(stmt, 5),
        max_extension_hours: col_int(stmt, 6),
        require_gas_test: col_bool(stmt, 7),
        require_isolation: col_bool(stmt, 8),
        suspend_reconfirm_minutes: col_int(stmt, 9),
        exclusive_group: col_str(stmt, 10),
        required_roles: parse_string_array_json(col_str(stmt, 11)),
        default_hazards: parse_string_array_json(col_str(stmt, 12)),
        default_controls: parse_string_array_json(col_str(stmt, 13)),
        sort_order: col_int(stmt, 14),
        created_at: col_str(stmt, 15),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_permit_types failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_permit_type_by_code(
  self : Store,
  code : String,
) -> PermitType raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, code, name, name_en, risk_level, max_duration_hours, max_extension_hours,
      #|       require_gas_test, require_isolation, suspend_reconfirm_minutes, exclusive_group,
      #|       required_roles_json, default_hazards_json, default_controls_json, sort_order, created_at
      #|FROM permit_types WHERE code = ?
    ),
  )
  bind_str(stmt, 1, code)
  let mut found : PermitType? = None
  try {
    if stmt.step() {
      found = Some({
        id: col_str(stmt, 0),
        code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        name_en: col_str(stmt, 3),
        risk_level: col_str(stmt, 4),
        max_duration_hours: col_int(stmt, 5),
        max_extension_hours: col_int(stmt, 6),
        require_gas_test: col_bool(stmt, 7),
        require_isolation: col_bool(stmt, 8),
        suspend_reconfirm_minutes: col_int(stmt, 9),
        exclusive_group: col_str(stmt, 10),
        required_roles: parse_string_array_json(col_str(stmt, 11)),
        default_hazards: parse_string_array_json(col_str(stmt, 12)),
        default_controls: parse_string_array_json(col_str(stmt, 13)),
        sort_order: col_int(stmt, 14),
        created_at: col_str(stmt, 15),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "get_permit_type_by_code failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(pt) => pt
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_PERMIT_TYPE",
        "不支持的作业许可类型: \{code}",
      )
  }
}

///|
pub fn Store::list_project_areas(
  self : Store,
) -> Array[ProjectArea] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT DISTINCT project_id, project_name, area_id, area_name, timezone
      #|FROM permits
      #|ORDER BY project_name ASC, area_name ASC
    ),
  )
  let out : Array[ProjectArea] = []
  try {
    while stmt.step() {
      out.push({
        project_id: col_str(stmt, 0),
        project_name: col_str(stmt, 1),
        area_id: col_str(stmt, 2),
        area_name: col_str(stmt, 3),
        timezone: col_str(stmt, 4),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_project_areas failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  if out.length() == 0 {
    out.push({
      project_id: "prj_thzg_02",
      project_name: "天河智谷二期",
      area_id: "area_b1_mech",
      area_name: "B1 机房",
      timezone: "Asia/Shanghai",
    })
    out.push({
      project_id: "prj_thzg_02",
      project_name: "天河智谷二期",
      area_id: "area_a3_facade",
      area_name: "A3 楼外幕墙",
      timezone: "Asia/Shanghai",
    })
    out.push({
      project_id: "prj_zjs_01",
      project_name: "珠江新城配套中学",
      area_id: "area_east_trench",
      area_name: "东区主电缆沟",
      timezone: "Asia/Shanghai",
    })
  }
  out
}

///|
fn scan_permit_row(
  stmt : @sqlite3.Statement,
) -> Permit {
  {
    id: col_str(stmt, 0),
    permit_no: col_str(stmt, 1),
    permit_group_id: col_str(stmt, 2),
    version: col_int(stmt, 3),
    is_latest: col_bool(stmt, 4),
    parent_permit_id: col_str(stmt, 5),
    supersede_reason: col_str(stmt, 6),
    project_id: col_str(stmt, 7),
    project_name: col_str(stmt, 8),
    area_id: col_str(stmt, 9),
    area_name: col_str(stmt, 10),
    equipment_name: col_str(stmt, 11),
    work_team: col_str(stmt, 12),
    permit_type_code: col_str(stmt, 13),
    permit_type_name: col_str(stmt, 14),
    permit_type_name_en: col_str(stmt, 15),
    risk_level: col_str(stmt, 16),
    title: col_str(stmt, 17),
    description: col_str(stmt, 18),
    applicant_id: col_int(stmt, 19),
    applicant_name: col_str(stmt, 20),
    guardian_id: col_int(stmt, 21),
    guardian_name: col_str(stmt, 22),
    site_lead_id: col_int(stmt, 23),
    site_lead_name: col_str(stmt, 24),
    safety_officer_id: col_int(stmt, 25),
    safety_officer_name: col_str(stmt, 26),
    emergency_contact: col_str(stmt, 27),
    emergency_phone: col_str(stmt, 28),
    qualification_no: col_str(stmt, 29),
    qualification_valid_until: col_str(stmt, 30),
    planned_start_at: col_str(stmt, 31),
    planned_end_at: col_str(stmt, 32),
    actual_start_at: col_str(stmt, 33),
    actual_end_at: col_str(stmt, 34),
    max_valid_until: col_str(stmt, 35),
    status: col_str(stmt, 36),
    conflict_waived: col_bool(stmt, 37),
    conflict_waiver_reason: col_str(stmt, 38),
    conflict_waived_by: col_int(stmt, 39),
    conflict_waived_by_name: col_str(stmt, 40),
    suspended_at: col_str(stmt, 41),
    suspend_reason: col_str(stmt, 42),
    reconfirm_required: col_bool(stmt, 43),
    reconfirmed_at: col_str(stmt, 44),
    reconfirmed_by: col_int(stmt, 45),
    reconfirmed_by_name: col_str(stmt, 46),
    ppe_checked: col_bool(stmt, 47),
    weather_ok: col_bool(stmt, 48),
    pre_start_checked_at: col_str(stmt, 49),
    close_people_cleared: col_bool(stmt, 50),
    close_tools_cleared: col_bool(stmt, 51),
    close_residual_risk_note: col_str(stmt, 52),
    closed_by: col_int(stmt, 53),
    closed_by_name: col_str(stmt, 54),
    closed_at: col_str(stmt, 55),
    revoked_by: col_int(stmt, 56),
    revoked_by_name: col_str(stmt, 57),
    revoked_at: col_str(stmt, 58),
    revoke_reason: col_str(stmt, 59),
    verify_code: col_str(stmt, 60),
    timezone: col_str(stmt, 61),
    source_key: col_str(stmt, 62),
    revision_lock: col_int(stmt, 63),
    isolation_total: col_int(stmt, 64),
    isolation_verified: col_int(stmt, 65),
    isolation_removed: col_int(stmt, 66),
    gas_test_count: col_int(stmt, 67),
    gas_test_passed: col_bool(stmt, 68),
    signed_role_count: col_int(stmt, 69),
    required_role_count: col_int(stmt, 70),
    control_completed_count: col_int(stmt, 71),
    control_required_count: col_int(stmt, 72),
    created_by: col_int(stmt, 73),
    created_at: col_str(stmt, 74),
    updated_at: col_str(stmt, 75),
  }
}

///|
let permit_select_sql : String =
  #|SELECT p.id, p.permit_no, p.permit_group_id, p.version, p.is_latest, p.parent_permit_id, p.supersede_reason,
  #|       p.project_id, p.project_name, p.area_id, p.area_name, p.equipment_name, p.work_team,
  #|       p.permit_type_code, pt.name, pt.name_en, p.risk_level, p.title, p.description,
  #|       p.applicant_id, p.applicant_name, p.guardian_id, p.guardian_name, p.site_lead_id, p.site_lead_name, p.safety_officer_id, p.safety_officer_name,
  #|       p.emergency_contact, p.emergency_phone, p.qualification_no, p.qualification_valid_until,
  #|       p.planned_start_at, p.planned_end_at, p.actual_start_at, p.actual_end_at, p.max_valid_until,
  #|       p.status, p.conflict_waived, p.conflict_waiver_reason, p.conflict_waived_by, p.conflict_waived_by_name,
  #|       p.suspended_at, p.suspend_reason, p.reconfirm_required, p.reconfirmed_at, p.reconfirmed_by, p.reconfirmed_by_name,
  #|       p.ppe_checked, p.weather_ok, p.pre_start_checked_at,
  #|       p.close_people_cleared, p.close_tools_cleared, p.close_residual_risk_note, p.closed_by, p.closed_by_name, p.closed_at,
  #|       p.revoked_by, p.revoked_by_name, p.revoked_at, p.revoke_reason,
  #|       p.verify_code, p.timezone, p.source_key, p.revision_lock,
  #|       (SELECT COUNT(*) FROM isolations i WHERE i.permit_id = p.id),
  #|       (SELECT COUNT(*) FROM isolations i WHERE i.permit_id = p.id AND i.status = 'verified'),
  #|       (SELECT COUNT(*) FROM isolations i WHERE i.permit_id = p.id AND i.status = 'removed'),
  #|       (SELECT COUNT(*) FROM gas_tests g WHERE g.permit_id = p.id),
  #|       (SELECT CASE WHEN EXISTS(SELECT 1 FROM gas_tests g WHERE g.permit_id = p.id AND g.result = 'pass' AND g.valid_until >= p.planned_start_at) THEN 1 ELSE 0 END),
  #|       (SELECT COUNT(DISTINCT s.role) FROM signatures s WHERE s.permit_id = p.id AND s.decision = 'approved'),
  #|       (SELECT CASE WHEN pt.required_roles_json LIKE '%safety_officer%' THEN 4 ELSE 3 END),
  #|       (SELECT COUNT(*) FROM controls c WHERE c.permit_id = p.id AND c.required = 1 AND c.completed = 1),
  #|       (SELECT COUNT(*) FROM controls c WHERE c.permit_id = p.id AND c.required = 1),
  #|       p.created_by, p.created_at, p.updated_at
  #|FROM permits p
  #|JOIN permit_types pt ON pt.code = p.permit_type_code

///|
pub fn Store::get_permit(
  self : Store,
  id : String,
) -> Permit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{permit_select_sql} WHERE p.id = ? OR p.permit_no = ?",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, id)
  let mut found : Permit? = None
  try {
    if stmt.step() {
      found = Some(scan_permit_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_permit failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定的作业许可")
  }
}

///|
pub fn Store::list_permits(
  self : Store,
  project~ : String = "",
  area~ : String = "",
  permit_type~ : String = "",
  status~ : String = "",
  from~ : String = "",
  to~ : String = "",
  include_history~ : Bool = false,
) -> Array[Permit] raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let params : Array[String] = []
  if !include_history {
    conds.push("p.is_latest = 1")
  }
  if project != "" && project != "all" {
    conds.push("(p.project_id = ? OR p.project_name = ?)")
    params.push(project)
    params.push(project)
  }
  if area != "" && area != "all" {
    conds.push("(p.area_id = ? OR p.area_name = ?)")
    params.push(area)
    params.push(area)
  }
  if permit_type != "" && permit_type != "all" {
    conds.push("p.permit_type_code = ?")
    params.push(permit_type)
  }
  if status != "" && status != "all" {
    conds.push("p.status = ?")
    params.push(status)
  }
  if from != "" {
    conds.push("p.planned_end_at >= ?")
    params.push(from)
  }
  if to != "" {
    conds.push("p.planned_start_at <= ?")
    params.push(to)
  }
  let where_clause = if conds.length() > 0 {
    " WHERE " + conds.join(" AND ")
  } else {
    ""
  }
  let sql = "\{permit_select_sql}\{where_clause} ORDER BY p.updated_at DESC, p.planned_start_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  for i in 0..<params.length() {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[Permit] = []
  try {
    while stmt.step() {
      out.push(scan_permit_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_permits failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Find same-area + same-exclusive-group permits with overlapping valid time windows.
pub fn Store::find_area_time_conflicts(
  self : Store,
  area_id : String,
  exclusive_group : String,
  planned_start_at : String,
  planned_end_at : String,
  exclude_group_id~ : String = "",
) -> Array[Permit] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      "\{permit_select_sql} WHERE p.is_latest = 1 AND p.area_id = ? AND pt.exclusive_group = ? AND p.status IN ('submitted','risk_review','awaiting_signoff','issued','active','suspended')"
    ),
  )
  bind_str(stmt, 1, area_id)
  bind_str(stmt, 2, exclusive_group)
  let conflicts : Array[Permit] = []
  try {
    while stmt.step() {
      let cand = scan_permit_row(stmt)
      if exclude_group_id != "" && cand.permit_group_id == exclude_group_id {
        continue
      }
      if time_windows_overlap(
          planned_start_at,
          planned_end_at,
          cand.planned_start_at,
          cand.planned_end_at,
        ) {
        conflicts.push(cand)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "find_area_time_conflicts failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  conflicts
}

///|
fn Store::log_event(
  self : Store,
  permit_id : String,
  event_type : String,
  actor : AuthUser,
  from_status : String,
  to_status : String,
  detail : Map[String, Json],
  idempotency_key~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO permit_events (
      #|  id, permit_id, event_type, actor_id, actor_name, from_status, to_status, detail_json, idempotency_key, created_at
      #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, next_id("evt"))
  bind_str(stmt, 2, permit_id)
  bind_str(stmt, 3, event_type)
  bind_int(stmt, 4, actor.userid)
  bind_str(stmt, 5, actor.nickname)
  bind_str(stmt, 6, from_status)
  bind_str(stmt, 7, to_status)
  bind_str(stmt, 8, Json::object(detail).stringify())
  bind_str(stmt, 9, idempotency_key)
  bind_str(stmt, 10, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_idempotency(
  self : Store,
  key : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  let k = key.trim().to_owned()
  if k == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT response_status, response_body FROM idempotency_keys WHERE key = ?",
  )
  bind_str(stmt, 1, k)
  let mut found : (Int32, String)? = None
  try {
    if stmt.step() {
      found = Some((col_int(stmt, 0), col_str(stmt, 1)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "get_idempotency failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  http_method : String,
  path : String,
  status : Int32,
  body : String,
) -> Unit raise @plugin_kit.ApiFail {
  let k = key.trim().to_owned()
  if k == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(key, method, path, response_status, response_body, created_at) VALUES(?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, k)
  bind_str(stmt, 2, http_method)
  bind_str(stmt, 3, path)
  bind_int(stmt, 4, status)
  bind_str(stmt, 5, body)
  bind_str(stmt, 6, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_hazards(
  self : Store,
  permit_id : String,
) -> Array[Hazard] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_id, code, category, description, severity, identified_by, created_at FROM hazards WHERE permit_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[Hazard] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        code: col_str(stmt, 2),
        category: col_str(stmt, 3),
        description: col_str(stmt, 4),
        severity: col_str(stmt, 5),
        identified_by: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_hazards failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_controls(
  self : Store,
  permit_id : String,
) -> Array[ControlItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_id, hazard_id, title, measure_type, required, completed, verified_by, verified_by_name, verified_at, note, created_at FROM controls WHERE permit_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[ControlItem] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        hazard_id: col_str(stmt, 2),
        title: col_str(stmt, 3),
        measure_type: col_str(stmt, 4),
        required: col_bool(stmt, 5),
        completed: col_bool(stmt, 6),
        verified_by: col_int(stmt, 7),
        verified_by_name: col_str(stmt, 8),
        verified_at: col_str(stmt, 9),
        note: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_controls failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_isolations(
  self : Store,
  permit_id : String,
) -> Array[IsolationPoint] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, permit_id, point_no, equipment_tag, energy_type, isolation_method, lock_tag_no,
      #|       energy_state, status, photo_id, photo_url, verified_by, verified_by_name, verified_at,
      #|       removed_by, removed_by_name, removed_at, residual_risk_recorded, residual_risk_note, created_at
      #|FROM isolations WHERE permit_id = ? ORDER BY point_no ASC, created_at ASC
    ),
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[IsolationPoint] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        point_no: col_str(stmt, 2),
        equipment_tag: col_str(stmt, 3),
        energy_type: col_str(stmt, 4),
        isolation_method: col_str(stmt, 5),
        lock_tag_no: col_str(stmt, 6),
        energy_state: col_str(stmt, 7),
        status: col_str(stmt, 8),
        photo_id: col_str(stmt, 9),
        photo_url: col_str(stmt, 10),
        verified_by: col_int(stmt, 11),
        verified_by_name: col_str(stmt, 12),
        verified_at: col_str(stmt, 13),
        removed_by: col_int(stmt, 14),
        removed_by_name: col_str(stmt, 15),
        removed_at: col_str(stmt, 16),
        residual_risk_recorded: col_bool(stmt, 17),
        residual_risk_note: col_str(stmt, 18),
        created_at: col_str(stmt, 19),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_isolations failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_gas_tests(
  self : Store,
  permit_id : String,
) -> Array[GasTest] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, permit_id, tested_at, valid_until, oxygen_pct, lel_pct, h2s_ppm, co_ppm,
      #|       detector_no, tester_id, tester_name, result, note, created_at
      #|FROM gas_tests WHERE permit_id = ? ORDER BY tested_at DESC, created_at DESC
    ),
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[GasTest] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        tested_at: col_str(stmt, 2),
        valid_until: col_str(stmt, 3),
        oxygen_pct: col_double(stmt, 4),
        lel_pct: col_double(stmt, 5),
        h2s_ppm: col_double(stmt, 6),
        co_ppm: col_double(stmt, 7),
        detector_no: col_str(stmt, 8),
        tester_id: col_int(stmt, 9),
        tester_name: col_str(stmt, 10),
        result: col_str(stmt, 11),
        note: col_str(stmt, 12),
        created_at: col_str(stmt, 13),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_gas_tests failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_signatures(
  self : Store,
  permit_id : String,
) -> Array[Signature] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_id, role, signer_id, signer_name, decision, signed_at, on_site_verified, comment, signature_hash FROM signatures WHERE permit_id = ? ORDER BY signed_at ASC",
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[Signature] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        role: col_str(stmt, 2),
        signer_id: col_int(stmt, 3),
        signer_name: col_str(stmt, 4),
        decision: col_str(stmt, 5),
        signed_at: col_str(stmt, 6),
        on_site_verified: col_bool(stmt, 7),
        comment: col_str(stmt, 8),
        signature_hash: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_signatures failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_extensions(
  self : Store,
  permit_id : String,
) -> Array[PermitExtension] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, permit_id, new_permit_id, old_end_at, new_end_at, extended_hours, reason,
      #|       requested_by, requested_by_name, approved_by, approved_by_name, status, created_at
      #|FROM extensions WHERE permit_id = ? OR new_permit_id = ? ORDER BY created_at DESC
    ),
  )
  bind_str(stmt, 1, permit_id)
  bind_str(stmt, 2, permit_id)
  let out : Array[PermitExtension] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        new_permit_id: col_str(stmt, 2),
        old_end_at: col_str(stmt, 3),
        new_end_at: col_str(stmt, 4),
        extended_hours: col_double(stmt, 5),
        reason: col_str(stmt, 6),
        requested_by: col_int(stmt, 7),
        requested_by_name: col_str(stmt, 8),
        approved_by: col_int(stmt, 9),
        approved_by_name: col_str(stmt, 10),
        status: col_str(stmt, 11),
        created_at: col_str(stmt, 12),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_extensions failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_handovers(
  self : Store,
  permit_id : String,
) -> Array[HandoverLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, permit_id, handover_type, from_user_id, from_user_name, to_user_id, to_user_name,
      #|       role_changed, new_permit_id, summary, open_items, created_at
      #|FROM handover_logs WHERE permit_id = ? OR new_permit_id = ? ORDER BY created_at DESC
    ),
  )
  bind_str(stmt, 1, permit_id)
  bind_str(stmt, 2, permit_id)
  let out : Array[HandoverLog] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        handover_type: col_str(stmt, 2),
        from_user_id: col_int(stmt, 3),
        from_user_name: col_str(stmt, 4),
        to_user_id: col_int(stmt, 5),
        to_user_name: col_str(stmt, 6),
        role_changed: col_str(stmt, 7),
        new_permit_id: col_str(stmt, 8),
        summary: col_str(stmt, 9),
        open_items: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_handovers failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_events(
  self : Store,
  permit_id : String,
) -> Array[PermitEvent] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_id, event_type, actor_id, actor_name, from_status, to_status, detail_json, idempotency_key, created_at FROM permit_events WHERE permit_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[PermitEvent] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        event_type: col_str(stmt, 2),
        actor_id: col_int(stmt, 3),
        actor_name: col_str(stmt, 4),
        from_status: col_str(stmt, 5),
        to_status: col_str(stmt, 6),
        detail_json: col_str(stmt, 7),
        idempotency_key: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list_events failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_attachments(
  self : Store,
  permit_id : String,
) -> Array[PermitAttachment] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_id, category, filename, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at FROM permit_attachments WHERE permit_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, permit_id)
  let out : Array[PermitAttachment] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        category: col_str(stmt, 2),
        filename: col_str(stmt, 3),
        mime_type: col_str(stmt, 4),
        size_bytes: col_int(stmt, 5),
        sha256: col_str(stmt, 6),
        uploaded_by: col_int(stmt, 7),
        uploaded_by_name: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_attachments failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_permit_versions(
  self : Store,
  permit_group_id : String,
) -> Array[PermitVersionLite] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_no, version, is_latest, status, supersede_reason, planned_start_at, planned_end_at, created_at FROM permits WHERE permit_group_id = ? ORDER BY version DESC",
  )
  bind_str(stmt, 1, permit_group_id)
  let out : Array[PermitVersionLite] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        permit_no: col_str(stmt, 1),
        version: col_int(stmt, 2),
        is_latest: col_bool(stmt, 3),
        status: col_str(stmt, 4),
        supersede_reason: col_str(stmt, 5),
        planned_start_at: col_str(stmt, 6),
        planned_end_at: col_str(stmt, 7),
        created_at: col_str(stmt, 8),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list_permit_versions failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_permit_detail(
  self : Store,
  id : String,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(id)
  let pt = self.get_permit_type_by_code(permit.permit_type_code)
  let hazards = self.list_hazards(permit.id)
  let controls = self.list_controls(permit.id)
  let isolations = self.list_isolations(permit.id)
  let conservation = compute_isolation_conservation(isolations)
  let gas_tests = self.list_gas_tests(permit.id)
  let signatures = self.list_signatures(permit.id)
  let missing_roles = compute_missing_roles(pt.required_roles, signatures)
  let extensions = self.list_extensions(permit.id)
  let handovers = self.list_handovers(permit.id)
  let events = self.list_events(permit.id)
  let attachments = self.list_attachments(permit.id)
  let versions = self.list_permit_versions(permit.permit_group_id)
  let conflicts = if permit.is_latest && !is_terminal_status(permit.status) {
    self.find_area_time_conflicts(
      permit.area_id,
      pt.exclusive_group,
      permit.planned_start_at,
      permit.planned_end_at,
      exclude_group_id=permit.permit_group_id,
    )
  } else {
    []
  }
  {
    permit,
    permit_type: pt,
    hazards,
    controls,
    isolations,
    isolation_conservation: conservation,
    gas_tests,
    signatures,
    missing_roles,
    extensions,
    handovers,
    events,
    attachments,
    versions,
    conflicts,
  }
}

///|
fn Store::ensure_latest_mutable(
  permit : Permit,
) -> Unit raise @plugin_kit.ApiFail {
  if !permit.is_latest {
    raise @plugin_kit.Conflict(
      "HISTORICAL_VERSION_READONLY",
      "该版本许可已被新版本替代，历史版本仅支持只读查阅",
    )
  }
}

///|
pub fn Store::create_permit(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit_type_code = json_str(body, "permitTypeCode", "").trim().to_owned()
  if permit_type_code == "" {
    raise @plugin_kit.BadRequest("MISSING_PERMIT_TYPE", "请选择作业许可类型")
  }
  let pt = self.get_permit_type_by_code(permit_type_code)

  let project_id = json_str(body, "projectId", "prj_thzg_02").trim().to_owned()
  let project_name = json_str(body, "projectName", "天河智谷二期").trim().to_owned()
  let area_id = json_str(body, "areaId", "").trim().to_owned()
  let area_name = json_str(body, "areaName", "").trim().to_owned()
  if area_id == "" || area_name == "" {
    raise @plugin_kit.BadRequest("MISSING_AREA", "请填写作业区域")
  }
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "请填写作业内容标题")
  }
  let planned_start_at = json_str(body, "plannedStartAt", "").trim().to_owned()
  let planned_end_at = json_str(body, "plannedEndAt", "").trim().to_owned()
  if planned_start_at == "" || planned_end_at == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_TIME_WINDOW",
      "请填写计划开始与结束时间",
    )
  }
  if compare_iso(planned_end_at, planned_start_at) <= 0 {
    raise @plugin_kit.BadRequest(
      "INVALID_TIME_WINDOW",
      "计划结束时间必须晚于计划开始时间",
    )
  }
  let max_valid_until = add_hours_iso(planned_start_at, pt.max_duration_hours)
  if compare_iso(planned_end_at, max_valid_until) > 0 {
    raise @plugin_kit.BadRequest(
      "EXCEEDS_MAX_DURATION",
      "计划作业时长超过该类许可最大有效时长（\{pt.max_duration_hours} 小时）",
    )
  }

  let qualification_valid_until = json_str(body, "qualificationValidUntil", "")
    .trim()
    .to_owned()
  if qualification_valid_until != "" &&
    planned_start_at.length() >= 10 &&
    qualification_valid_until < planned_start_at[:10].to_owned() {
    raise @plugin_kit.BadRequest(
      "QUALIFICATION_EXPIRED",
      "特种作业人员资质有效期早于作业开始日期，无法申请",
    )
  }

  // Same-area + same-exclusive-group time window conflict check
  let conflicts = self.find_area_time_conflicts(
    area_id,
    pt.exclusive_group,
    planned_start_at,
    planned_end_at,
  )
  let conflict_waived = json_bool(body, "conflictWaived", false)
  let conflict_waiver_reason = json_str(body, "conflictWaiverReason", "")
    .trim()
    .to_owned()
  if conflicts.length() > 0 {
    if !conflict_waived {
      let nos = conflicts.map(fn(c) { c.permit_no }).join("、")
      raise @plugin_kit.Conflict(
        "AREA_TIME_CONFLICT",
        "同区域（\{area_name}）存在重叠时间窗的互斥作业许可：\{nos}，如需并行须经授权角色显式豁免",
      )
    }
    if !(actor.is_admin || actor.is_safety_officer) {
      raise @plugin_kit.Forbidden(
        "仅许可管理员或安全员有权审批同区域冲突豁免",
      )
    }
    if conflict_waiver_reason == "" {
      raise @plugin_kit.BadRequest(
        "MISSING_WAIVER_REASON",
        "同区域冲突豁免必须填写明确的安全管控理由",
      )
    }
  }

  let source_key = json_str(body, "sourceKey", "").trim().to_owned()
  if source_key != "" {
    let dup_stmt = prepare_stmt(
      self.conn,
      "SELECT id FROM permits WHERE source_key = ? LIMIT 1",
    )
    bind_str(dup_stmt, 1, source_key)
    let mut existing_id = ""
    try {
      if dup_stmt.step() {
        existing_id = col_str(dup_stmt, 0)
      }
    } catch {
      _ => ()
    }
    dup_stmt.finalize() catch { _ => () }
    if existing_id != "" {
      return self.get_permit_detail(existing_id)
    }
  }

  let id = next_id("ptw")
  let group_id = next_id("grp")
  let seq = self.count_table("permits") + 10
  let date_tag = if planned_start_at.length() >= 10 {
    let y = planned_start_at[2:4].to_owned()
    let m = planned_start_at[5:7].to_owned()
    let d = planned_start_at[8:10].to_owned()
    "\{y}\{m}\{d}"
  } else {
    "260504"
  }
  let seq_str = if seq < 10 {
    "00\{seq}"
  } else if seq < 100 {
    "0\{seq}"
  } else {
    seq.to_string()
  }
  let permit_no = json_str(body, "permitNo", "").trim().to_owned()
  let final_no = if permit_no != "" {
    permit_no
  } else {
    "PTW-TH-\{date_tag}-\{seq_str}"
  }
  let verify_code = "PTW-VERIFY-\{date_tag}-\{seq_str}-\{id[id.length() - 3:].to_owned()}"
  let now = @plugin_kit.now_iso()

  let applicant_id = json_int(body, "applicantId", actor.userid)
  let applicant_name = {
    let n = json_str(body, "applicantName", "").trim().to_owned()
    if n == "" { actor.nickname } else { n }
  }
  let guardian_id = json_int(body, "guardianId", 0)
  let guardian_name = json_str(body, "guardianName", "").trim().to_owned()
  let site_lead_id = json_int(body, "siteLeadId", 0)
  let site_lead_name = json_str(body, "siteLeadName", "").trim().to_owned()
  let safety_officer_id = json_int(body, "safetyOfficerId", 0)
  let safety_officer_name = json_str(body, "safetyOfficerName", "")
    .trim()
    .to_owned()
  let initial_status = if json_bool(body, "submitImmediately", false) {
    "submitted"
  } else {
    "draft"
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO permits (
      #|  id, permit_no, permit_group_id, version, is_latest, parent_permit_id, supersede_reason,
      #|  project_id, project_name, area_id, area_name, equipment_name, work_team,
      #|  permit_type_code, risk_level, title, description,
      #|  applicant_id, applicant_name, guardian_id, guardian_name, site_lead_id, site_lead_name, safety_officer_id, safety_officer_name,
      #|  emergency_contact, emergency_phone, qualification_no, qualification_valid_until,
      #|  planned_start_at, planned_end_at, max_valid_until, status,
      #|  conflict_waived, conflict_waiver_reason, conflict_waived_by, conflict_waived_by_name,
      #|  verify_code, timezone, source_key, revision_lock, created_by, created_at, updated_at
      #|) VALUES (
      #|  ?, ?, ?, 1, 1, '', '',
      #|  ?, ?, ?, ?, ?, ?,
      #|  ?, ?, ?, ?,
      #|  ?, ?, ?, ?, ?, ?, ?, ?,
      #|  ?, ?, ?, ?,
      #|  ?, ?, ?, ?,
      #|  ?, ?, ?, ?,
      #|  ?, ?, ?, 1, ?, ?, ?
      #|)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, final_no)
  bind_str(stmt, 3, group_id)
  bind_str(stmt, 4, project_id)
  bind_str(stmt, 5, project_name)
  bind_str(stmt, 6, area_id)
  bind_str(stmt, 7, area_name)
  bind_str(stmt, 8, json_str(body, "equipmentName", "").trim().to_owned())
  bind_str(stmt, 9, json_str(body, "workTeam", "").trim().to_owned())
  bind_str(stmt, 10, pt.code)
  bind_str(stmt, 11, pt.risk_level)
  bind_str(stmt, 12, title)
  bind_str(stmt, 13, json_str(body, "description", "").trim().to_owned())
  bind_int(stmt, 14, applicant_id)
  bind_str(stmt, 15, applicant_name)
  bind_int(stmt, 16, guardian_id)
  bind_str(stmt, 17, guardian_name)
  bind_int(stmt, 18, site_lead_id)
  bind_str(stmt, 19, site_lead_name)
  bind_int(stmt, 20, safety_officer_id)
  bind_str(stmt, 21, safety_officer_name)
  bind_str(stmt, 22, json_str(body, "emergencyContact", "").trim().to_owned())
  bind_str(stmt, 23, json_str(body, "emergencyPhone", "").trim().to_owned())
  bind_str(stmt, 24, json_str(body, "qualificationNo", "").trim().to_owned())
  bind_str(stmt, 25, qualification_valid_until)
  bind_str(stmt, 26, planned_start_at)
  bind_str(stmt, 27, planned_end_at)
  bind_str(stmt, 28, max_valid_until)
  bind_str(stmt, 29, initial_status)
  bind_bool(stmt, 30, conflict_waived && conflicts.length() > 0)
  bind_str(stmt, 31, conflict_waiver_reason)
  bind_int(
    stmt,
    32,
    if conflict_waived && conflicts.length() > 0 { actor.userid } else { 0 },
  )
  bind_str(
    stmt,
    33,
    if conflict_waived && conflicts.length() > 0 { actor.nickname } else { "" },
  )
  bind_str(stmt, 34, verify_code)
  bind_str(stmt, 35, json_str(body, "timezone", "Asia/Shanghai"))
  bind_str(stmt, 36, source_key)
  bind_int(stmt, 37, actor.userid)
  bind_str(stmt, 38, now)
  bind_str(stmt, 39, now)
  step_and_finalize(stmt)

  // Seed default hazards & controls from permit_type template
  for idx in 0..<pt.default_hazards.length() {
    let h_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO hazards(id, permit_id, code, category, description, severity, identified_by, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(h_stmt, 1, next_id("hz"))
    bind_str(h_stmt, 2, id)
    bind_str(h_stmt, 3, "HZ-0\{idx + 1}")
    bind_str(h_stmt, 4, pt.code)
    bind_str(h_stmt, 5, pt.default_hazards[idx])
    bind_str(h_stmt, 6, pt.risk_level)
    bind_str(h_stmt, 7, actor.nickname)
    bind_str(h_stmt, 8, now)
    step_and_finalize(h_stmt)
  }
  for idx in 0..<pt.default_controls.length() {
    let c_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO controls(id, permit_id, hazard_id, title, measure_type, required, completed, created_at) VALUES(?, ?, '', ?, 'admin', 1, 0, ?)",
    )
    bind_str(c_stmt, 1, next_id("ctl"))
    bind_str(c_stmt, 2, id)
    bind_str(c_stmt, 3, pt.default_controls[idx])
    bind_str(c_stmt, 4, now)
    step_and_finalize(c_stmt)
  }

  let detail : Map[String, Json] = Map([])
  detail["permitNo"] = Json::string(final_no)
  detail["conflictWaived"] = Json::boolean(
    conflict_waived && conflicts.length() > 0,
  )
  self.log_event(id, "created", actor, "", initial_status, detail)
  self.get_permit_detail(id)
}

///|
pub fn Store::update_permit_draft(
  self : Store,
  id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(id)
  Store::ensure_latest_mutable(permit)
  if permit.status != "draft" &&
    permit.status != "submitted" &&
    permit.status != "risk_review" {
    raise @plugin_kit.Conflict(
      "PERMIT_NOT_EDITABLE",
      "当前状态（\{permit.status}）不可直接编辑基础字段，请使用延期或变更交接流程",
    )
  }
  let expected_lock = json_int(body, "expectedRevision", 0)
  if expected_lock > 0 && expected_lock != permit.revision_lock {
    raise @plugin_kit.Conflict(
      "VERSION_CONFLICT",
      "许可已被他人更新，请刷新后重试",
    )
  }
  let title = {
    let t = json_str(body, "title", "").trim().to_owned()
    if t == "" { permit.title } else { t }
  }
  let description = match body.get("description") {
    Some(String(s)) => s.trim().to_owned()
    _ => permit.description
  }
  let equipment_name = match body.get("equipmentName") {
    Some(String(s)) => s.trim().to_owned()
    _ => permit.equipment_name
  }
  let work_team = match body.get("workTeam") {
    Some(String(s)) => s.trim().to_owned()
    _ => permit.work_team
  }
  let emergency_contact = match body.get("emergencyContact") {
    Some(String(s)) => s.trim().to_owned()
    _ => permit.emergency_contact
  }
  let emergency_phone = match body.get("emergencyPhone") {
    Some(String(s)) => s.trim().to_owned()
    _ => permit.emergency_phone
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE permits SET title = ?, description = ?, equipment_name = ?, work_team = ?,
      #|       emergency_contact = ?, emergency_phone = ?, revision_lock = revision_lock + 1, updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_str(stmt, 1, title)
  bind_str(stmt, 2, description)
  bind_str(stmt, 3, equipment_name)
  bind_str(stmt, 4, work_team)
  bind_str(stmt, 5, emergency_contact)
  bind_str(stmt, 6, emergency_phone)
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["title"] = Json::string(title)
  self.log_event(
    permit.id,
    "updated",
    actor,
    permit.status,
    permit.status,
    detail,
  )
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::submit_permit(
  self : Store,
  id : String,
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(id)
  Store::ensure_latest_mutable(permit)
  if permit.status != "draft" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "仅草稿状态的许可可提交审查",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET status = 'submitted', revision_lock = revision_lock + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, @plugin_kit.now_iso())
  bind_str(stmt, 2, permit.id)
  step_and_finalize(stmt)
  let detail : Map[String, Json] = Map([])
  detail["note"] = Json::string("提交作业许可进入风险审查")
  self.log_event(permit.id, "submitted", actor, "draft", "submitted", detail)
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::risk_review_permit(
  self : Store,
  id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(id)
  Store::ensure_latest_mutable(permit)
  if is_terminal_status(permit.status) ||
    permit.status == "issued" ||
    permit.status == "active" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "当前状态不可修改风险控制审查清单",
    )
  }
  let now = @plugin_kit.now_iso()

  // Optional new hazard
  if body.get("addHazard") is Some(Object(hm)) {
    let desc = json_str(hm, "description", "").trim().to_owned()
    if desc != "" {
      let h_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO hazards(id, permit_id, code, category, description, severity, identified_by, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(h_stmt, 1, next_id("hz"))
      bind_str(h_stmt, 2, permit.id)
      bind_str(h_stmt, 3, json_str(hm, "code", "HZ-NEW"))
      bind_str(h_stmt, 4, json_str(hm, "category", "general"))
      bind_str(h_stmt, 5, desc)
      bind_str(h_stmt, 6, json_str(hm, "severity", "high"))
      bind_str(h_stmt, 7, actor.nickname)
      bind_str(h_stmt, 8, now)
      step_and_finalize(h_stmt)
    }
  }

  // Optional new control item
  if body.get("addControl") is Some(Object(cm)) {
    let ctitle = json_str(cm, "title", "").trim().to_owned()
    if ctitle != "" {
      let c_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO controls(id, permit_id, hazard_id, title, measure_type, required, completed, verified_by, verified_by_name, verified_at, note, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      let completed = json_bool(cm, "completed", false)
      bind_str(c_stmt, 1, next_id("ctl"))
      bind_str(c_stmt, 2, permit.id)
      bind_str(c_stmt, 3, json_str(cm, "hazardId", ""))
      bind_str(c_stmt, 4, ctitle)
      bind_str(c_stmt, 5, json_str(cm, "measureType", "admin"))
      bind_bool(c_stmt, 6, json_bool(cm, "required", true))
      bind_bool(c_stmt, 7, completed)
      bind_int(c_stmt, 8, if completed { actor.userid } else { 0 })
      bind_str(c_stmt, 9, if completed { actor.nickname } else { "" })
      bind_str(c_stmt, 10, if completed { now } else { "" })
      bind_str(c_stmt, 11, json_str(cm, "note", ""))
      bind_str(c_stmt, 12, now)
      step_and_finalize(c_stmt)
    }
  }

  // Toggle or bulk update controls
  if body.get("controls") is Some(Array(items)) {
    for item in items {
      if item is Object(cm) {
        let cid = json_str(cm, "id", "").trim().to_owned()
        if cid == "" {
          continue
        }
        let completed = json_bool(cm, "completed", true)
        let note = json_str(cm, "note", "")
        let u_stmt = prepare_stmt(
          self.conn,
          "UPDATE controls SET completed = ?, verified_by = ?, verified_by_name = ?, verified_at = ?, note = CASE WHEN ? <> '' THEN ? ELSE note END WHERE id = ? AND permit_id = ?",
        )
        bind_bool(u_stmt, 1, completed)
        bind_int(u_stmt, 2, if completed { actor.userid } else { 0 })
        bind_str(u_stmt, 3, if completed { actor.nickname } else { "" })
        bind_str(u_stmt, 4, if completed { now } else { "" })
        bind_str(u_stmt, 5, note)
        bind_str(u_stmt, 6, note)
        bind_str(u_stmt, 7, cid)
        bind_str(u_stmt, 8, permit.id)
        step_and_finalize(u_stmt)
      }
    }
  }

  // Complete all controls shortcut when reviewing
  if json_bool(body, "completeAllControls", false) {
    let all_stmt = prepare_stmt(
      self.conn,
      "UPDATE controls SET completed = 1, verified_by = ?, verified_by_name = ?, verified_at = ? WHERE permit_id = ? AND completed = 0",
    )
    bind_int(all_stmt, 1, actor.userid)
    bind_str(all_stmt, 2, actor.nickname)
    bind_str(all_stmt, 3, now)
    bind_str(all_stmt, 4, permit.id)
    step_and_finalize(all_stmt)
  }

  let advance_to_signoff = json_bool(body, "advanceToSignoff", false)
  let next_status = if advance_to_signoff {
    "awaiting_signoff"
  } else if permit.status == "draft" || permit.status == "submitted" {
    "risk_review"
  } else {
    permit.status
  }
  let p_stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET status = ?, revision_lock = revision_lock + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(p_stmt, 1, next_status)
  bind_str(p_stmt, 2, now)
  bind_str(p_stmt, 3, permit.id)
  step_and_finalize(p_stmt)

  let detail : Map[String, Json] = Map([])
  detail["advanceToSignoff"] = Json::boolean(advance_to_signoff)
  self.log_event(
    permit.id,
    "risk_reviewed",
    actor,
    permit.status,
    next_status,
    detail,
  )
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::upsert_isolation(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if is_terminal_status(permit.status) {
    raise @plugin_kit.BadRequest(
      "PERMIT_TERMINAL",
      "已终结的许可不可修改隔离点",
    )
  }
  let now = @plugin_kit.now_iso()
  let iso_id = json_str(body, "id", "").trim().to_owned()
  let status = {
    let s = json_str(body, "status", "planned").trim().to_owned().to_lower()
    match s {
      "planned" | "verified" | "failed" | "removed" => s
      _ => "planned"
    }
  }
  let energy_state = match status {
    "verified" => "zero_energy_verified"
    "removed" => "restored"
    "failed" => "failed"
    _ => json_str(body, "energyState", "isolated")
  }
  if iso_id != "" {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|UPDATE isolations SET
        #|  status = ?,
        #|  energy_state = ?,
        #|  lock_tag_no = CASE WHEN ? <> '' THEN ? ELSE lock_tag_no END,
        #|  photo_id = CASE WHEN ? <> '' THEN ? ELSE photo_id END,
        #|  photo_url = CASE WHEN ? <> '' THEN ? ELSE photo_url END,
        #|  verified_by = CASE WHEN ? = 'verified' THEN ? ELSE verified_by END,
        #|  verified_by_name = CASE WHEN ? = 'verified' THEN ? ELSE verified_by_name END,
        #|  verified_at = CASE WHEN ? = 'verified' THEN ? ELSE verified_at END,
        #|  removed_by = CASE WHEN ? = 'removed' THEN ? ELSE removed_by END,
        #|  removed_by_name = CASE WHEN ? = 'removed' THEN ? ELSE removed_by_name END,
        #|  removed_at = CASE WHEN ? = 'removed' THEN ? ELSE removed_at END,
        #|  residual_risk_note = CASE WHEN ? <> '' THEN ? ELSE residual_risk_note END
        #|WHERE id = ? AND permit_id = ?
      ),
    )
    let lock_tag = json_str(body, "lockTagNo", "")
    let photo_id = json_str(body, "photoId", "")
    let photo_url = json_str(body, "photoUrl", "")
    let residual_note = json_str(body, "residualRiskNote", "")
    bind_str(stmt, 1, status)
    bind_str(stmt, 2, energy_state)
    bind_str(stmt, 3, lock_tag)
    bind_str(stmt, 4, lock_tag)
    bind_str(stmt, 5, photo_id)
    bind_str(stmt, 6, photo_id)
    bind_str(stmt, 7, photo_url)
    bind_str(stmt, 8, photo_url)
    bind_str(stmt, 9, status)
    bind_int(stmt, 10, actor.userid)
    bind_str(stmt, 11, status)
    bind_str(stmt, 12, actor.nickname)
    bind_str(stmt, 13, status)
    bind_str(stmt, 14, now)
    bind_str(stmt, 15, status)
    bind_int(stmt, 16, actor.userid)
    bind_str(stmt, 17, status)
    bind_str(stmt, 18, actor.nickname)
    bind_str(stmt, 19, status)
    bind_str(stmt, 20, now)
    bind_str(stmt, 21, residual_note)
    bind_str(stmt, 22, residual_note)
    bind_str(stmt, 23, iso_id)
    bind_str(stmt, 24, permit.id)
    step_and_finalize(stmt)
  } else {
    let existing = self.list_isolations(permit.id)
    let point_no = {
      let p = json_str(body, "pointNo", "").trim().to_owned()
      if p == "" {
        "ISO-0\{existing.length() + 1}"
      } else {
        p
      }
    }
    let equipment_tag = json_str(body, "equipmentTag", "").trim().to_owned()
    if equipment_tag == "" {
      raise @plugin_kit.BadRequest(
        "MISSING_EQUIPMENT_TAG",
        "请填写隔离点设备/阀门位号",
      )
    }
    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO isolations (
        #|  id, permit_id, point_no, equipment_tag, energy_type, isolation_method, lock_tag_no,
        #|  energy_state, status, photo_id, photo_url,
        #|  verified_by, verified_by_name, verified_at,
        #|  removed_by, removed_by_name, removed_at, created_at
        #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ),
    )
    bind_str(stmt, 1, next_id("iso"))
    bind_str(stmt, 2, permit.id)
    bind_str(stmt, 3, point_no)
    bind_str(stmt, 4, equipment_tag)
    bind_str(stmt, 5, json_str(body, "energyType", "electrical"))
    bind_str(stmt, 6, json_str(body, "isolationMethod", "上锁挂牌（LOTO）"))
    bind_str(stmt, 7, json_str(body, "lockTagNo", "LOTO-\{point_no}"))
    bind_str(stmt, 8, energy_state)
    bind_str(stmt, 9, status)
    bind_str(stmt, 10, json_str(body, "photoId", ""))
    bind_str(stmt, 11, json_str(body, "photoUrl", ""))
    bind_int(stmt, 12, if status == "verified" { actor.userid } else { 0 })
    bind_str(stmt, 13, if status == "verified" { actor.nickname } else { "" })
    bind_str(stmt, 14, if status == "verified" { now } else { "" })
    bind_int(stmt, 15, if status == "removed" { actor.userid } else { 0 })
    bind_str(stmt, 16, if status == "removed" { actor.nickname } else { "" })
    bind_str(stmt, 17, if status == "removed" { now } else { "" })
    bind_str(stmt, 18, now)
    step_and_finalize(stmt)
  }

  let u_stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET updated_at = ? WHERE id = ?",
  )
  bind_str(u_stmt, 1, now)
  bind_str(u_stmt, 2, permit.id)
  step_and_finalize(u_stmt)

  let detail : Map[String, Json] = Map([])
  detail["status"] = Json::string(status)
  self.log_event(
    permit.id,
    "isolation_updated",
    actor,
    permit.status,
    permit.status,
    detail,
  )
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::record_gas_test(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if is_terminal_status(permit.status) {
    raise @plugin_kit.BadRequest(
      "PERMIT_TERMINAL",
      "已终结的许可不可录入气体检测",
    )
  }
  let now = @plugin_kit.now_iso()
  let tested_at = {
    let t = json_str(body, "testedAt", "").trim().to_owned()
    if t == "" { now } else { t }
  }
  let valid_until = json_str(body, "validUntil", "").trim().to_owned()
  if valid_until == "" {
    raise @plugin_kit.BadRequest("MISSING_VALID_UNTIL", "请填写气体检测有效期")
  }
  // Invariant: gas test validity cannot be earlier than planned start time
  if compare_iso(valid_until, permit.planned_start_at) < 0 {
    raise @plugin_kit.BadRequest(
      "GAS_TEST_VALIDITY_BEFORE_START",
      "气体检测有效期（\{valid_until}）不得早于作业计划开始时间（\{permit.planned_start_at}）",
    )
  }
  let oxygen_pct = json_double(body, "oxygenPct", 20.8)
  let lel_pct = json_double(body, "lelPct", 0.0)
  let h2s_ppm = json_double(body, "h2sPpm", 0.0)
  let co_ppm = json_double(body, "coPpm", 0.0)
  let result = evaluate_gas_test_result(oxygen_pct, lel_pct, h2s_ppm, co_ppm)

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO gas_tests (
      #|  id, permit_id, tested_at, valid_until, oxygen_pct, lel_pct, h2s_ppm, co_ppm,
      #|  detector_no, tester_id, tester_name, result, note, created_at
      #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, next_id("gas"))
  bind_str(stmt, 2, permit.id)
  bind_str(stmt, 3, tested_at)
  bind_str(stmt, 4, valid_until)
  bind_double(stmt, 5, oxygen_pct)
  bind_double(stmt, 6, lel_pct)
  bind_double(stmt, 7, h2s_ppm)
  bind_double(stmt, 8, co_ppm)
  bind_str(stmt, 9, json_str(body, "detectorNo", "MSA-ALTAIR-4XR"))
  bind_int(stmt, 10, actor.userid)
  bind_str(stmt, 11, actor.nickname)
  bind_str(stmt, 12, result)
  bind_str(stmt, 13, json_str(body, "note", ""))
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  let u_stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET updated_at = ? WHERE id = ?",
  )
  bind_str(u_stmt, 1, now)
  bind_str(u_stmt, 2, permit.id)
  step_and_finalize(u_stmt)

  let detail : Map[String, Json] = Map([])
  detail["oxygenPct"] = Json::number(oxygen_pct)
  detail["lelPct"] = Json::number(lel_pct)
  detail["result"] = Json::string(result)
  self.log_event(
    permit.id,
    "gas_test_recorded",
    actor,
    permit.status,
    permit.status,
    detail,
  )
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::sign_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if is_terminal_status(permit.status) ||
    permit.status == "issued" ||
    permit.status == "active" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "当前状态不可进行联签操作",
    )
  }
  let role = json_str(body, "role", "").trim().to_owned().to_lower()
  match role {
    "applicant" | "guardian" | "site_lead" | "safety_officer" | "area_owner" =>
      ()
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_SIGN_ROLE",
        "无效的联签角色: \{role}",
      )
  }
  if role == "safety_officer" &&
    !(actor.is_admin || actor.is_safety_officer || actor.userid == permit.safety_officer_id) {
    raise @plugin_kit.Forbidden("仅授权安全员或管理员可执行安全员联签")
  }
  let decision = {
    let d = json_str(body, "decision", "approved").trim().to_owned().to_lower()
    if d == "rejected" { "rejected" } else { "approved" }
  }
  let on_site = json_bool(body, "onSiteVerified", true)
  let comment = json_str(body, "comment", "").trim().to_owned()
  let now = @plugin_kit.now_iso()
  let sig_hash = compute_signature_hash(
    permit.id,
    role,
    actor.userid,
    decision,
    now,
  )

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO signatures(id, permit_id, role, signer_id, signer_name, decision, signed_at, on_site_verified, comment, signature_hash)
      #|VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      #|ON CONFLICT(permit_id, role, signer_id) DO UPDATE SET
      #|  decision = excluded.decision,
      #|  signed_at = excluded.signed_at,
      #|  on_site_verified = excluded.on_site_verified,
      #|  comment = excluded.comment,
      #|  signature_hash = excluded.signature_hash
    ),
  )
  bind_str(stmt, 1, next_id("sig"))
  bind_str(stmt, 2, permit.id)
  bind_str(stmt, 3, role)
  bind_int(stmt, 4, actor.userid)
  bind_str(stmt, 5, actor.nickname)
  bind_str(stmt, 6, decision)
  bind_str(stmt, 7, now)
  bind_bool(stmt, 8, on_site)
  bind_str(stmt, 9, comment)
  bind_str(stmt, 10, sig_hash)
  step_and_finalize(stmt)

  let next_status = if decision == "rejected" {
    "risk_review"
  } else {
    "awaiting_signoff"
  }
  let u_stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET status = ?, revision_lock = revision_lock + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(u_stmt, 1, next_status)
  bind_str(u_stmt, 2, now)
  bind_str(u_stmt, 3, permit.id)
  step_and_finalize(u_stmt)

  let detail : Map[String, Json] = Map([])
  detail["role"] = Json::string(role)
  detail["decision"] = Json::string(decision)
  detail["onSiteVerified"] = Json::boolean(on_site)
  self.log_event(permit.id, "signed", actor, permit.status, next_status, detail)
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::issue_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)

  // Idempotent replay if same idempotency_key already issued this permit
  if idempotency_key != "" {
    let chk = prepare_stmt(
      self.conn,
      "SELECT id FROM permit_events WHERE permit_id = ? AND event_type = 'issued' AND idempotency_key = ? LIMIT 1",
    )
    bind_str(chk, 1, permit.id)
    bind_str(chk, 2, idempotency_key)
    let mut already = false
    try {
      if chk.step() {
        already = true
      }
    } catch {
      _ => ()
    }
    chk.finalize() catch { _ => () }
    if already {
      return self.get_permit_detail(permit.id)
    }
  }

  if permit.status == "issued" || permit.status == "active" {
    raise @plugin_kit.Conflict("ALREADY_ISSUED", "该作业许可已签发，请勿重复签发")
  }
  if is_terminal_status(permit.status) {
    raise @plugin_kit.BadRequest("PERMIT_TERMINAL", "已终结的许可不可签发")
  }
  if !(actor.is_admin || actor.is_safety_officer || actor.userid == permit.safety_officer_id) {
    raise @plugin_kit.Forbidden("仅授权安全员或管理员可执行正式签发")
  }

  let pt = self.get_permit_type_by_code(permit.permit_type_code)

  // 1. Check area-time conflicts unless explicitly waived
  if !permit.conflict_waived {
    let conflicts = self.find_area_time_conflicts(
      permit.area_id,
      pt.exclusive_group,
      permit.planned_start_at,
      permit.planned_end_at,
      exclude_group_id=permit.permit_group_id,
    )
    if conflicts.length() > 0 {
      let nos = conflicts.map(fn(c) { c.permit_no }).join("、")
      raise @plugin_kit.Conflict(
        "AREA_TIME_CONFLICT",
        "存在未豁免的同区域时间窗冲突许可：\{nos}，禁止签发",
      )
    }
  }

  // 2. Check all required roles have approved signatures (e.g. missing safety_officer blocks issue!)
  let signatures = self.list_signatures(permit.id)
  let missing_roles = compute_missing_roles(pt.required_roles, signatures)
  if missing_roles.length() > 0 {
    let missing_str = missing_roles.join(", ")
    raise @plugin_kit.BadRequest(
      "MISSING_REQUIRED_SIGNATURES",
      "签发前缺少必需角色联签：\{missing_str}",
    )
  }

  // 3. Check all required control items are completed
  let controls = self.list_controls(permit.id)
  let mut incomplete_cnt = 0
  for c in controls {
    if c.required && !c.completed {
      incomplete_cnt = incomplete_cnt + 1
    }
  }
  if incomplete_cnt > 0 {
    raise @plugin_kit.BadRequest(
      "INCOMPLETE_CONTROLS",
      "仍有 \{incomplete_cnt} 项必需安全控制措施未完成核验，不得签发",
    )
  }

  // 4. Check isolations if required
  if pt.require_isolation {
    let isolations = self.list_isolations(permit.id)
    if isolations.length() == 0 {
      raise @plugin_kit.BadRequest(
        "ISOLATIONS_REQUIRED",
        "该类作业须至少登记并核验 1 个能量隔离点（LOTO）后方可签发",
      )
    }
    let mut unverified = 0
    for iso in isolations {
      if iso.status != "verified" {
        unverified = unverified + 1
      }
    }
    if unverified > 0 {
      raise @plugin_kit.BadRequest(
        "ISOLATIONS_NOT_VERIFIED",
        "仍有 \{unverified} 个隔离点未完成零能量核验，不得签发",
      )
    }
  }

  // 5. Check gas test if required (must have passing test with valid_until >= planned_start_at)
  if pt.require_gas_test {
    let gas_tests = self.list_gas_tests(permit.id)
    let mut has_valid_pass = false
    for gt in gas_tests {
      if gt.result == "pass" &&
        compare_iso(gt.valid_until, permit.planned_start_at) >= 0 {
        has_valid_pass = true
        break
      }
    }
    if !has_valid_pass {
      raise @plugin_kit.BadRequest(
        "GAS_TEST_REQUIRED",
        "动火/有限空间作业缺少合格且覆盖开始时间的气体检测记录，不得签发",
      )
    }
  }

  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET status = 'issued', revision_lock = revision_lock + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["note"] = Json::string(json_str(body, "note", "全部联签与安全核验通过，正式签发"))
  self.log_event(
    permit.id,
    "issued",
    actor,
    permit.status,
    "issued",
    detail,
    idempotency_key=idempotency_key,
  )
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::activate_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if permit.status == "expired" {
    raise @plugin_kit.BadRequest(
      "PERMIT_EXPIRED",
      "已过期的作业许可不可激活，请重新申请或办理合规延期",
    )
  }
  if permit.status != "issued" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "仅已签发状态的许可可以激活开工",
    )
  }
  let check_now = {
    let n = json_str(body, "nowAt", "").trim().to_owned()
    if n != "" { n } else { "" }
  }
  if check_now != "" && compare_iso(check_now, permit.planned_end_at) > 0 {
    // Automatically transition to expired if past planned_end_at
    let exp_stmt = prepare_stmt(
      self.conn,
      "UPDATE permits SET status = 'expired', updated_at = ? WHERE id = ?",
    )
    bind_str(exp_stmt, 1, check_now)
    bind_str(exp_stmt, 2, permit.id)
    step_and_finalize(exp_stmt)
    raise @plugin_kit.BadRequest(
      "PERMIT_EXPIRED",
      "许可已超过有效结束时间（\{permit.planned_end_at}），已标记为过期且不可激活",
    )
  }
  let ppe_checked = json_bool(body, "ppeChecked", true)
  let weather_ok = json_bool(body, "weatherOk", true)
  if !ppe_checked || !weather_ok {
    raise @plugin_kit.BadRequest(
      "PRE_START_CHECK_FAILED",
      "开工前必须完成 PPE 佩戴与现场天气/环境核对",
    )
  }

  let now = if check_now != "" { check_now } else { @plugin_kit.now_iso() }
  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE permits SET status = 'active', ppe_checked = 1, weather_ok = 1,
      #|       pre_start_checked_at = ?, actual_start_at = CASE WHEN actual_start_at = '' THEN ? ELSE actual_start_at END,
      #|       revision_lock = revision_lock + 1, updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["ppeChecked"] = Json::boolean(true)
  detail["weatherOk"] = Json::boolean(true)
  self.log_event(permit.id, "activated", actor, "issued", "active", detail)
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::suspend_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if permit.status != "issued" && permit.status != "active" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "仅已签发或作业中的许可可以暂停",
    )
  }
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_SUSPEND_REASON", "请填写暂停作业原因")
  }
  let suspended_at = {
    let s = json_str(body, "suspendedAt", "").trim().to_owned()
    if s == "" { @plugin_kit.now_iso() } else { s }
  }
  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE permits SET status = 'suspended', suspended_at = ?, suspend_reason = ?,
      #|       reconfirm_required = 0, revision_lock = revision_lock + 1, updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_str(stmt, 1, suspended_at)
  bind_str(stmt, 2, reason)
  bind_str(stmt, 3, suspended_at)
  bind_str(stmt, 4, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["reason"] = Json::string(reason)
  self.log_event(
    permit.id,
    "suspended",
    actor,
    permit.status,
    "suspended",
    detail,
  )
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::resume_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if permit.status != "suspended" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "仅已暂停状态的许可可以复工",
    )
  }
  let pt = self.get_permit_type_by_code(permit.permit_type_code)
  let resume_at = {
    let r = json_str(body, "resumeAt", "").trim().to_owned()
    if r == "" { @plugin_kit.now_iso() } else { r }
  }
  let paused_minutes = if permit.suspended_at != "" {
    diff_minutes_iso(permit.suspended_at, resume_at)
  } else {
    0.0
  }
  let threshold = pt.suspend_reconfirm_minutes.to_double()
  let needs_reconfirm = permit.reconfirm_required || paused_minutes >= threshold
  let reconfirmed = json_bool(body, "reconfirmed", false)
  let reconfirm_note = json_str(body, "reconfirmNote", "").trim().to_owned()

  if needs_reconfirm && !reconfirmed {
    let mark_stmt = prepare_stmt(
      self.conn,
      "UPDATE permits SET reconfirm_required = 1, updated_at = ? WHERE id = ?",
    )
    bind_str(mark_stmt, 1, resume_at)
    bind_str(mark_stmt, 2, permit.id)
    step_and_finalize(mark_stmt)
    raise @plugin_kit.BadRequest(
      "RECONFIRM_REQUIRED_AFTER_SUSPEND",
      "暂停时长已达或超过阈值（\{pt.suspend_reconfirm_minutes} 分钟），复工前必须完成现场安全与气体检测重新确认",
    )
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE permits SET status = 'active', reconfirm_required = 0,
      #|       reconfirmed_at = CASE WHEN ? THEN ? ELSE reconfirmed_at END,
      #|       reconfirmed_by = CASE WHEN ? THEN ? ELSE reconfirmed_by END,
      #|       reconfirmed_by_name = CASE WHEN ? THEN ? ELSE reconfirmed_by_name END,
      #|       revision_lock = revision_lock + 1, updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_bool(stmt, 1, needs_reconfirm)
  bind_str(stmt, 2, resume_at)
  bind_bool(stmt, 3, needs_reconfirm)
  bind_int(stmt, 4, actor.userid)
  bind_bool(stmt, 5, needs_reconfirm)
  bind_str(stmt, 6, actor.nickname)
  bind_str(stmt, 7, resume_at)
  bind_str(stmt, 8, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["pausedMinutes"] = Json::number(round2(paused_minutes))
  detail["reconfirmed"] = Json::boolean(needs_reconfirm)
  detail["note"] = Json::string(reconfirm_note)
  self.log_event(permit.id, "resumed", actor, "suspended", "active", detail)
  self.get_permit_detail(permit.id)
}

///|
/// Clone permit + child records into a new version (version + 1) and freeze old version read-only.
fn Store::clone_to_new_version(
  self : Store,
  old : Permit,
  supersede_reason : String,
  new_end_at : String,
  new_applicant : (Int32, String),
  new_guardian : (Int32, String),
  new_site_lead : (Int32, String),
  new_safety_officer : (Int32, String),
  actor : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  let new_id = next_id("ptw")
  let new_version = old.version + 1
  // Base permit_no without -V<n> suffix
  let base_no = match old.permit_no.find("-V") {
    Some(idx) => old.permit_no[:idx].to_owned()
    None => old.permit_no
  }
  let new_permit_no = "\{base_no}-V\{new_version}"
  let new_verify_code = "\{old.verify_code}-V\{new_version}"
  let now = @plugin_kit.now_iso()

  // Mark old version read-only (is_latest = 0)
  let freeze_stmt = prepare_stmt(
    self.conn,
    "UPDATE permits SET is_latest = 0, updated_at = ? WHERE id = ?",
  )
  bind_str(freeze_stmt, 1, now)
  bind_str(freeze_stmt, 2, old.id)
  step_and_finalize(freeze_stmt)

  // Insert new version row
  let ins = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO permits (
      #|  id, permit_no, permit_group_id, version, is_latest, parent_permit_id, supersede_reason,
      #|  project_id, project_name, area_id, area_name, equipment_name, work_team,
      #|  permit_type_code, risk_level, title, description,
      #|  applicant_id, applicant_name, guardian_id, guardian_name, site_lead_id, site_lead_name, safety_officer_id, safety_officer_name,
      #|  emergency_contact, emergency_phone, qualification_no, qualification_valid_until,
      #|  planned_start_at, planned_end_at, actual_start_at, actual_end_at, max_valid_until,
      #|  status, conflict_waived, conflict_waiver_reason, conflict_waived_by, conflict_waived_by_name,
      #|  suspended_at, suspend_reason, reconfirm_required, reconfirmed_at, reconfirmed_by, reconfirmed_by_name,
      #|  ppe_checked, weather_ok, pre_start_checked_at,
      #|  verify_code, timezone, source_key, revision_lock, created_by, created_at, updated_at
      #|) VALUES (
      #|  ?, ?, ?, ?, 1, ?, ?,
      #|  ?, ?, ?, ?, ?, ?,
      #|  ?, ?, ?, ?,
      #|  ?, ?, ?, ?, ?, ?, ?, ?,
      #|  ?, ?, ?, ?,
      #|  ?, ?, ?, ?, ?,
      #|  ?, ?, ?, ?, ?,
      #|  ?, ?, ?, ?, ?, ?,
      #|  ?, ?, ?,
      #|  ?, ?, '', 1, ?, ?, ?
      #|)
    ),
  )
  bind_str(ins, 1, new_id)
  bind_str(ins, 2, new_permit_no)
  bind_str(ins, 3, old.permit_group_id)
  bind_int(ins, 4, new_version)
  bind_str(ins, 5, old.id)
  bind_str(ins, 6, supersede_reason)
  bind_str(ins, 7, old.project_id)
  bind_str(ins, 8, old.project_name)
  bind_str(ins, 9, old.area_id)
  bind_str(ins, 10, old.area_name)
  bind_str(ins, 11, old.equipment_name)
  bind_str(ins, 12, old.work_team)
  bind_str(ins, 13, old.permit_type_code)
  bind_str(ins, 14, old.risk_level)
  bind_str(ins, 15, old.title)
  bind_str(ins, 16, old.description)
  bind_int(ins, 17, new_applicant.0)
  bind_str(ins, 18, new_applicant.1)
  bind_int(ins, 19, new_guardian.0)
  bind_str(ins, 20, new_guardian.1)
  bind_int(ins, 21, new_site_lead.0)
  bind_str(ins, 22, new_site_lead.1)
  bind_int(ins, 23, new_safety_officer.0)
  bind_str(ins, 24, new_safety_officer.1)
  bind_str(ins, 25, old.emergency_contact)
  bind_str(ins, 26, old.emergency_phone)
  bind_str(ins, 27, old.qualification_no)
  bind_str(ins, 28, old.qualification_valid_until)
  bind_str(ins, 29, old.planned_start_at)
  bind_str(ins, 30, new_end_at)
  bind_str(ins, 31, old.actual_start_at)
  bind_str(ins, 32, old.actual_end_at)
  bind_str(ins, 33, old.max_valid_until)
  bind_str(ins, 34, old.status)
  bind_bool(ins, 35, old.conflict_waived)
  bind_str(ins, 36, old.conflict_waiver_reason)
  bind_int(ins, 37, old.conflict_waived_by)
  bind_str(ins, 38, old.conflict_waived_by_name)
  bind_str(ins, 39, old.suspended_at)
  bind_str(ins, 40, old.suspend_reason)
  bind_bool(ins, 41, old.reconfirm_required)
  bind_str(ins, 42, old.reconfirmed_at)
  bind_int(ins, 43, old.reconfirmed_by)
  bind_str(ins, 44, old.reconfirmed_by_name)
  bind_bool(ins, 45, old.ppe_checked)
  bind_bool(ins, 46, old.weather_ok)
  bind_str(ins, 47, old.pre_start_checked_at)
  bind_str(ins, 48, new_verify_code)
  bind_str(ins, 49, old.timezone)
  bind_int(ins, 50, actor.userid)
  bind_str(ins, 51, now)
  bind_str(ins, 52, now)
  step_and_finalize(ins)

  // Copy hazards, controls, isolations, gas_tests, signatures to new version
  for h in self.list_hazards(old.id) {
    let s = prepare_stmt(
      self.conn,
      "INSERT INTO hazards(id, permit_id, code, category, description, severity, identified_by, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(s, 1, next_id("hz"))
    bind_str(s, 2, new_id)
    bind_str(s, 3, h.code)
    bind_str(s, 4, h.category)
    bind_str(s, 5, h.description)
    bind_str(s, 6, h.severity)
    bind_str(s, 7, h.identified_by)
    bind_str(s, 8, h.created_at)
    step_and_finalize(s)
  }
  for c in self.list_controls(old.id) {
    let s = prepare_stmt(
      self.conn,
      "INSERT INTO controls(id, permit_id, hazard_id, title, measure_type, required, completed, verified_by, verified_by_name, verified_at, note, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(s, 1, next_id("ctl"))
    bind_str(s, 2, new_id)
    bind_str(s, 3, c.hazard_id)
    bind_str(s, 4, c.title)
    bind_str(s, 5, c.measure_type)
    bind_bool(s, 6, c.required)
    bind_bool(s, 7, c.completed)
    bind_int(s, 8, c.verified_by)
    bind_str(s, 9, c.verified_by_name)
    bind_str(s, 10, c.verified_at)
    bind_str(s, 11, c.note)
    bind_str(s, 12, c.created_at)
    step_and_finalize(s)
  }
  for iso in self.list_isolations(old.id) {
    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO isolations(
        #|  id, permit_id, point_no, equipment_tag, energy_type, isolation_method, lock_tag_no,
        #|  energy_state, status, photo_id, photo_url, verified_by, verified_by_name, verified_at,
        #|  removed_by, removed_by_name, removed_at, residual_risk_recorded, residual_risk_note, created_at
        #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ),
    )
    bind_str(s, 1, next_id("iso"))
    bind_str(s, 2, new_id)
    bind_str(s, 3, iso.point_no)
    bind_str(s, 4, iso.equipment_tag)
    bind_str(s, 5, iso.energy_type)
    bind_str(s, 6, iso.isolation_method)
    bind_str(s, 7, iso.lock_tag_no)
    bind_str(s, 8, iso.energy_state)
    bind_str(s, 9, iso.status)
    bind_str(s, 10, iso.photo_id)
    bind_str(s, 11, iso.photo_url)
    bind_int(s, 12, iso.verified_by)
    bind_str(s, 13, iso.verified_by_name)
    bind_str(s, 14, iso.verified_at)
    bind_int(s, 15, iso.removed_by)
    bind_str(s, 16, iso.removed_by_name)
    bind_str(s, 17, iso.removed_at)
    bind_bool(s, 18, iso.residual_risk_recorded)
    bind_str(s, 19, iso.residual_risk_note)
    bind_str(s, 20, iso.created_at)
    step_and_finalize(s)
  }
  for gt in self.list_gas_tests(old.id) {
    let s = prepare_stmt(
      self.conn,
      "INSERT INTO gas_tests(id, permit_id, tested_at, valid_until, oxygen_pct, lel_pct, h2s_ppm, co_ppm, detector_no, tester_id, tester_name, result, note, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(s, 1, next_id("gas"))
    bind_str(s, 2, new_id)
    bind_str(s, 3, gt.tested_at)
    bind_str(s, 4, gt.valid_until)
    bind_double(s, 5, gt.oxygen_pct)
    bind_double(s, 6, gt.lel_pct)
    bind_double(s, 7, gt.h2s_ppm)
    bind_double(s, 8, gt.co_ppm)
    bind_str(s, 9, gt.detector_no)
    bind_int(s, 10, gt.tester_id)
    bind_str(s, 11, gt.tester_name)
    bind_str(s, 12, gt.result)
    bind_str(s, 13, gt.note)
    bind_str(s, 14, gt.created_at)
    step_and_finalize(s)
  }
  for sig in self.list_signatures(old.id) {
    let s = prepare_stmt(
      self.conn,
      "INSERT INTO signatures(id, permit_id, role, signer_id, signer_name, decision, signed_at, on_site_verified, comment, signature_hash) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(s, 1, next_id("sig"))
    bind_str(s, 2, new_id)
    bind_str(s, 3, sig.role)
    bind_int(s, 4, sig.signer_id)
    bind_str(s, 5, sig.signer_name)
    bind_str(s, 6, sig.decision)
    bind_str(s, 7, sig.signed_at)
    bind_bool(s, 8, sig.on_site_verified)
    bind_str(s, 9, sig.comment)
    bind_str(s, 10, sig.signature_hash)
    step_and_finalize(s)
  }

  new_id
}

///|
pub fn Store::extend_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if permit.status != "issued" &&
    permit.status != "active" &&
    permit.status != "suspended" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "仅已签发、作业中或暂停状态的许可可办理延期",
    )
  }
  let pt = self.get_permit_type_by_code(permit.permit_type_code)
  let new_end_at = json_str(body, "newEndAt", "").trim().to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  if new_end_at == "" {
    raise @plugin_kit.BadRequest("MISSING_NEW_END_AT", "请填写延期后的结束时间")
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_EXTENSION_REASON", "请填写延期原因")
  }
  if compare_iso(new_end_at, permit.planned_end_at) <= 0 {
    raise @plugin_kit.BadRequest(
      "INVALID_EXTENSION_TIME",
      "延期后的结束时间必须晚于原计划结束时间",
    )
  }
  // Invariant: extension cannot exceed max_valid_until (planned_start_at + max_duration_hours)
  if compare_iso(new_end_at, permit.max_valid_until) > 0 {
    raise @plugin_kit.BadRequest(
      "EXTENSION_EXCEEDS_MAX_DURATION",
      "延期结束时间（\{new_end_at}）超出该类许可最大有效时长上限（\{permit.max_valid_until}，最长 \{pt.max_duration_hours} 小时），已拒绝",
    )
  }
  let extended_hours = diff_hours_iso(permit.planned_end_at, new_end_at)
  if extended_hours > pt.max_extension_hours.to_double() {
    raise @plugin_kit.BadRequest(
      "EXTENSION_EXCEEDS_STEP_LIMIT",
      "单次延期时长（\{extended_hours}h）超过允许上限（\{pt.max_extension_hours}h）",
    )
  }

  // Check area-time conflict on extended window
  if !permit.conflict_waived {
    let conflicts = self.find_area_time_conflicts(
      permit.area_id,
      pt.exclusive_group,
      permit.planned_start_at,
      new_end_at,
      exclude_group_id=permit.permit_group_id,
    )
    if conflicts.length() > 0 {
      let nos = conflicts.map(fn(c) { c.permit_no }).join("、")
      raise @plugin_kit.Conflict(
        "AREA_TIME_CONFLICT",
        "延期时段与同区域许可 \{nos} 存在冲突，禁止延期",
      )
    }
  }

  let new_id = self.clone_to_new_version(
    permit,
    "extension",
    new_end_at,
    (permit.applicant_id, permit.applicant_name),
    (permit.guardian_id, permit.guardian_name),
    (permit.site_lead_id, permit.site_lead_name),
    (permit.safety_officer_id, permit.safety_officer_name),
    actor,
  )

  let now = @plugin_kit.now_iso()
  let ext_stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO extensions(
      #|  id, permit_id, new_permit_id, old_end_at, new_end_at, extended_hours, reason,
      #|  requested_by, requested_by_name, approved_by, approved_by_name, status, created_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?)
    ),
  )
  bind_str(ext_stmt, 1, next_id("ext"))
  bind_str(ext_stmt, 2, permit.id)
  bind_str(ext_stmt, 3, new_id)
  bind_str(ext_stmt, 4, permit.planned_end_at)
  bind_str(ext_stmt, 5, new_end_at)
  bind_double(ext_stmt, 6, extended_hours)
  bind_str(ext_stmt, 7, reason)
  bind_int(ext_stmt, 8, actor.userid)
  bind_str(ext_stmt, 9, actor.nickname)
  bind_int(ext_stmt, 10, actor.userid)
  bind_str(ext_stmt, 11, actor.nickname)
  bind_str(ext_stmt, 12, now)
  step_and_finalize(ext_stmt)

  let detail : Map[String, Json] = Map([])
  detail["oldEndAt"] = Json::string(permit.planned_end_at)
  detail["newEndAt"] = Json::string(new_end_at)
  detail["newPermitId"] = Json::string(new_id)
  detail["reason"] = Json::string(reason)
  self.log_event(
    permit.id,
    "superseded_by_extension",
    actor,
    permit.status,
    permit.status,
    detail,
  )
  self.log_event(
    new_id,
    "extended_version_created",
    actor,
    permit.status,
    permit.status,
    detail,
  )
  self.get_permit_detail(new_id)
}

///|
pub fn Store::handover_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if is_terminal_status(permit.status) {
    raise @plugin_kit.BadRequest(
      "PERMIT_TERMINAL",
      "已终结的许可不可进行交接或人员替换",
    )
  }
  let handover_type = {
    let t = json_str(body, "handoverType", "shift_handover")
      .trim()
      .to_owned()
      .to_lower()
    if t == "personnel_change" || t == "scope_change" {
      t
    } else {
      "shift_handover"
    }
  }
  let role_changed = json_str(body, "roleChanged", "guardian").trim().to_owned()
  let to_user_id = json_int(body, "toUserId", 0)
  let to_user_name = json_str(body, "toUserName", "").trim().to_owned()
  let summary = json_str(body, "summary", "").trim().to_owned()
  let open_items = json_str(body, "openItems", "").trim().to_owned()
  if summary == "" {
    raise @plugin_kit.BadRequest("MISSING_HANDOVER_SUMMARY", "请填写交接/变更说明")
  }
  if handover_type == "personnel_change" && to_user_name == "" {
    raise @plugin_kit.BadRequest("MISSING_NEW_PERSON", "人员替换必须指定接替人员")
  }

  let (from_uid, from_name) = match role_changed {
    "applicant" => (permit.applicant_id, permit.applicant_name)
    "site_lead" => (permit.site_lead_id, permit.site_lead_name)
    "safety_officer" => (permit.safety_officer_id, permit.safety_officer_name)
    _ => (permit.guardian_id, permit.guardian_name)
  }

  let target_permit_id = if handover_type == "personnel_change" {
    let next_app = if role_changed == "applicant" {
      (to_user_id, to_user_name)
    } else {
      (permit.applicant_id, permit.applicant_name)
    }
    let next_guard = if role_changed == "guardian" {
      (to_user_id, to_user_name)
    } else {
      (permit.guardian_id, permit.guardian_name)
    }
    let next_lead = if role_changed == "site_lead" {
      (to_user_id, to_user_name)
    } else {
      (permit.site_lead_id, permit.site_lead_name)
    }
    let next_safety = if role_changed == "safety_officer" {
      (to_user_id, to_user_name)
    } else {
      (permit.safety_officer_id, permit.safety_officer_name)
    }
    self.clone_to_new_version(
      permit,
      "personnel_change",
      permit.planned_end_at,
      next_app,
      next_guard,
      next_lead,
      next_safety,
      actor,
    )
  } else {
    permit.id
  }

  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO handover_logs(
      #|  id, permit_id, handover_type, from_user_id, from_user_name, to_user_id, to_user_name,
      #|  role_changed, new_permit_id, summary, open_items, created_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, next_id("ho"))
  bind_str(stmt, 2, permit.id)
  bind_str(stmt, 3, handover_type)
  bind_int(stmt, 4, from_uid)
  bind_str(stmt, 5, from_name)
  bind_int(stmt, 6, to_user_id)
  bind_str(stmt, 7, to_user_name)
  bind_str(stmt, 8, role_changed)
  bind_str(
    stmt,
    9,
    if target_permit_id != permit.id { target_permit_id } else { "" },
  )
  bind_str(stmt, 10, summary)
  bind_str(stmt, 11, open_items)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["handoverType"] = Json::string(handover_type)
  detail["roleChanged"] = Json::string(role_changed)
  detail["toUserName"] = Json::string(to_user_name)
  detail["summary"] = Json::string(summary)
  self.log_event(
    target_permit_id,
    if handover_type == "personnel_change" {
      "personnel_replaced_new_version"
    } else {
      "shift_handover"
    },
    actor,
    permit.status,
    permit.status,
    detail,
  )
  self.get_permit_detail(target_permit_id)
}

///|
pub fn Store::close_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if permit.status != "issued" &&
    permit.status != "active" &&
    permit.status != "suspended" {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "仅已签发、作业中或暂停状态的许可可执行关闭归档",
    )
  }
  let people_cleared = json_bool(body, "peopleCleared", false)
  let tools_cleared = json_bool(body, "toolsCleared", false)
  if !people_cleared || !tools_cleared {
    raise @plugin_kit.BadRequest(
      "CLEARANCE_INCOMPLETE",
      "关闭许可前必须确认作业人员与工器具全部清点撤离",
    )
  }

  let isolations = self.list_isolations(permit.id)
  let unremoved : Array[IsolationPoint] = []
  for iso in isolations {
    if iso.status != "removed" {
      unremoved.push(iso)
    }
  }
  let record_residual = json_bool(body, "recordResidualRisk", false)
  let residual_note = json_str(body, "residualRiskNote", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  if unremoved.length() > 0 {
    if !record_residual || residual_note == "" {
      let pts = unremoved.map(fn(i) { i.point_no }).join("、")
      raise @plugin_kit.BadRequest(
        "UNREMOVED_ISOLATIONS_REQUIRE_RESIDUAL_RISK",
        "存在未拆除隔离点（\{pts}）：请先拆除所有隔离点，或显式勾选转为遗留风险并填写管控说明",
      )
    }
    for iso in unremoved {
      let u = prepare_stmt(
        self.conn,
        "UPDATE isolations SET residual_risk_recorded = 1, residual_risk_note = ? WHERE id = ?",
      )
      bind_str(u, 1, residual_note)
      bind_str(u, 2, iso.id)
      step_and_finalize(u)
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE permits SET
      #|  status = 'closed',
      #|  actual_end_at = ?,
      #|  close_people_cleared = 1,
      #|  close_tools_cleared = 1,
      #|  close_residual_risk_note = ?,
      #|  closed_by = ?,
      #|  closed_by_name = ?,
      #|  closed_at = ?,
      #|  revision_lock = revision_lock + 1,
      #|  updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, if unremoved.length() > 0 { residual_note } else { "" })
  bind_int(stmt, 3, actor.userid)
  bind_str(stmt, 4, actor.nickname)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["unremovedIsolations"] = Json::number(unremoved.length().to_double())
  detail["residualRiskRecorded"] = Json::boolean(unremoved.length() > 0)
  detail["residualRiskNote"] = Json::string(residual_note)
  self.log_event(permit.id, "closed", actor, permit.status, "closed", detail)
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::revoke_permit(
  self : Store,
  permit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> PermitDetail raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  Store::ensure_latest_mutable(permit)
  if is_terminal_status(permit.status) {
    raise @plugin_kit.BadRequest("PERMIT_TERMINAL", "该许可已处于终态，不可重复作废")
  }
  if !(actor.is_admin || actor.is_safety_officer) {
    raise @plugin_kit.Forbidden("仅许可管理员或安全员有权作废作业许可")
  }
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REVOKE_REASON", "请填写作废原因")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE permits SET
      #|  status = 'revoked',
      #|  revoked_by = ?,
      #|  revoked_by_name = ?,
      #|  revoked_at = ?,
      #|  revoke_reason = ?,
      #|  revision_lock = revision_lock + 1,
      #|  updated_at = ?
      #|WHERE id = ?
    ),
  )
  bind_int(stmt, 1, actor.userid)
  bind_str(stmt, 2, actor.nickname)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, reason)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, permit.id)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["reason"] = Json::string(reason)
  self.log_event(permit.id, "revoked", actor, permit.status, "revoked", detail)
  self.get_permit_detail(permit.id)
}

///|
pub fn Store::verify_permit_by_code(
  self : Store,
  code : String,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{permit_select_sql} WHERE p.verify_code = ? OR p.permit_no = ? LIMIT 1",
  )
  bind_str(stmt, 1, code)
  bind_str(stmt, 2, code)
  let mut found : Permit? = None
  try {
    if stmt.step() {
      found = Some(scan_permit_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "verify_permit_by_code failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => raise @plugin_kit.NotFound("未找到对应的作业许可核验码")
    Some(p) => {
      let verdict = if !p.is_latest {
        "SUPERSEDED"
      } else {
        match p.status {
          "active" | "issued" => "VALID"
          "suspended" => "SUSPENDED"
          "expired" => "EXPIRED"
          "revoked" => "REVOKED"
          "closed" => "CLOSED"
          _ => "NOT_ISSUED"
        }
      }
      let out : Map[String, Json] = Map([])
      out["verdict"] = Json::string(verdict)
      out["verifiedAt"] = Json::string(@plugin_kit.now_iso())
      // Always mask sensitive PII on public QR verification response
      out["permit"] = p.to_json(mask_sensitive=true)
      Json::object(out)
    }
  }
}

///|
pub fn Store::save_attachment(
  self : Store,
  permit_id : String,
  category : String,
  filename : String,
  stored_path : String,
  mime_type : String,
  size_bytes : Int32,
  sha256 : String,
  actor : AuthUser,
) -> PermitAttachment raise @plugin_kit.ApiFail {
  let permit = self.get_permit(permit_id)
  let id = next_id("att")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO permit_attachments(
      #|  id, permit_id, category, filename, stored_path, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at
      #|) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ),
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, permit.id)
  bind_str(stmt, 3, category)
  bind_str(stmt, 4, filename)
  bind_str(stmt, 5, stored_path)
  bind_str(stmt, 6, mime_type)
  bind_int(stmt, 7, size_bytes)
  bind_str(stmt, 8, sha256)
  bind_int(stmt, 9, actor.userid)
  bind_str(stmt, 10, actor.nickname)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  let detail : Map[String, Json] = Map([])
  detail["filename"] = Json::string(filename)
  detail["category"] = Json::string(category)
  self.log_event(
    permit.id,
    "attachment_uploaded",
    actor,
    permit.status,
    permit.status,
    detail,
  )
  {
    id,
    permit_id: permit.id,
    category,
    filename,
    mime_type,
    size_bytes,
    sha256,
    uploaded_by: actor.userid,
    uploaded_by_name: actor.nickname,
    created_at: now,
  }
}

///|
pub fn Store::get_attachment_file(
  self : Store,
  att_id : String,
) -> (PermitAttachment, String) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, permit_id, category, filename, stored_path, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at FROM permit_attachments WHERE id = ?",
  )
  bind_str(stmt, 1, att_id)
  let mut found : (PermitAttachment, String)? = None
  try {
    if stmt.step() {
      let att : PermitAttachment = {
        id: col_str(stmt, 0),
        permit_id: col_str(stmt, 1),
        category: col_str(stmt, 2),
        filename: col_str(stmt, 3),
        mime_type: col_str(stmt, 5),
        size_bytes: col_int(stmt, 6),
        sha256: col_str(stmt, 7),
        uploaded_by: col_int(stmt, 8),
        uploaded_by_name: col_str(stmt, 9),
        created_at: col_str(stmt, 10),
      }
      found = Some((att, col_str(stmt, 4)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "get_attachment_file failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(pair) => pair
    None => raise @plugin_kit.NotFound("未找到附件记录")
  }
}

///|
pub fn Store::count_pending_attention_permits(
  self : Store,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM permits WHERE is_latest = 1 AND status IN ('submitted','risk_review','awaiting_signoff','suspended')",
  )
  let mut cnt = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
pub fn Store::get_dashboard(
  self : Store,
  project~ : String = "",
  area~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let permits = self.list_permits(project=project, area=area)
  let types = self.list_permit_types()
  let type_group : Map[String, String] = Map([])
  for t in types {
    type_group[t.code] = t.exclusive_group
  }

  let mut active_count = 0
  let mut awaiting_signoff_count = 0
  let mut suspended_count = 0
  let mut expiring_soon_count = 0
  let mut overdue_unclosed_count = 0
  let mut high_risk_active_count = 0
  let mut closed_count = 0
  let mut expired_count = 0
  let conflict_areas : Array[String] = []
  let active_list : Array[Permit] = []

  for p in permits {
    match p.status {
      "active" => {
        active_count = active_count + 1
        active_list.push(p)
        if p.risk_level == "critical" || p.risk_level == "high" {
          high_risk_active_count = high_risk_active_count + 1
        }
        // Highlight expiring soon (planned window <= 4h or active hot_work/confined)
        let dur_h = diff_hours_iso(p.planned_start_at, p.planned_end_at)
        if dur_h <= 4.5 {
          expiring_soon_count = expiring_soon_count + 1
        }
      }
      "issued" => {
        active_list.push(p)
        if p.risk_level == "critical" || p.risk_level == "high" {
          high_risk_active_count = high_risk_active_count + 1
        }
      }
      "awaiting_signoff" | "submitted" | "risk_review" =>
        awaiting_signoff_count = awaiting_signoff_count + 1
      "suspended" => {
        suspended_count = suspended_count + 1
        overdue_unclosed_count = overdue_unclosed_count + 1
        active_list.push(p)
      }
      "closed" => closed_count = closed_count + 1
      "expired" => {
        expired_count = expired_count + 1
        overdue_unclosed_count = overdue_unclosed_count + 1
      }
      _ => ()
    }
  }

  // Detect any overlapping areas among occupying permits
  for i in 0..<active_list.length() {
    for j in (i + 1)..<active_list.length() {
      let a = active_list[i]
      let b = active_list[j]
      if a.area_id == b.area_id &&
        type_group.get(a.permit_type_code).unwrap_or("") ==
        type_group.get(b.permit_type_code).unwrap_or("") &&
        time_windows_overlap(
          a.planned_start_at,
          a.planned_end_at,
          b.planned_start_at,
          b.planned_end_at,
        ) {
        if !conflict_areas.contains(a.area_name) {
          conflict_areas.push(a.area_name)
        }
      }
    }
  }

  let status_counts : Map[String, Json] = Map([])
  status_counts["active"] = Json::number(active_count.to_double())
  status_counts["awaiting_signoff"] = Json::number(
    awaiting_signoff_count.to_double(),
  )
  status_counts["suspended"] = Json::number(suspended_count.to_double())
  status_counts["closed"] = Json::number(closed_count.to_double())
  status_counts["expired"] = Json::number(expired_count.to_double())

  let out : Map[String, Json] = Map([])
  out["totalPermits"] = Json::number(permits.length().to_double())
  out["activeCount"] = Json::number(active_count.to_double())
  out["awaitingSignoffCount"] = Json::number(awaiting_signoff_count.to_double())
  out["suspendedCount"] = Json::number(suspended_count.to_double())
  out["expiringSoonCount"] = Json::number(expiring_soon_count.to_double())
  out["overdueUnclosedCount"] = Json::number(overdue_unclosed_count.to_double())
  out["highRiskActiveCount"] = Json::number(high_risk_active_count.to_double())
  out["conflictAreaCount"] = Json::number(conflict_areas.length().to_double())
  out["conflictAreas"] = Json::array(
    conflict_areas.map(fn(s) { Json::string(s) }),
  )
  out["statusCounts"] = Json::object(status_counts)
  Json::object(out)
}

///|
pub fn Store::export_permits_csv(
  self : Store,
  project~ : String = "",
  area~ : String = "",
  permit_type~ : String = "",
  status~ : String = "",
  from~ : String = "",
  to~ : String = "",
  desensitize~ : Bool = false,
) -> String raise @plugin_kit.ApiFail {
  let rows = self.list_permits(
    project=project,
    area=area,
    permit_type=permit_type,
    status=status,
    from=from,
    to=to,
  )
  let buf = StringBuilder()
  buf.write_string("\u{FEFF}")
  buf.write_string(
    "permit_no,version,project_name,area_name,permit_type,risk_level,title,status,applicant,guardian,safety_officer,planned_start_utc,planned_end_utc,timezone,isolations_verified,isolations_total,gas_passed\n",
  )
  for p in rows {
    let app_name = if desensitize {
      desensitize_name(p.applicant_name)
    } else {
      p.applicant_name
    }
    let guard_name = if desensitize {
      desensitize_name(p.guardian_name)
    } else {
      p.guardian_name
    }
    let safe_name = if desensitize {
      desensitize_name(p.safety_officer_name)
    } else {
      p.safety_officer_name
    }
    let cols : Array[String] = [
      csv_safe_cell(p.permit_no),
      "v\{p.version}",
      csv_safe_cell(p.project_name),
      csv_safe_cell(p.area_name),
      csv_safe_cell(p.permit_type_name),
      csv_safe_cell(p.risk_level),
      csv_safe_cell(p.title),
      csv_safe_cell(p.status),
      csv_safe_cell(app_name),
      csv_safe_cell(guard_name),
      csv_safe_cell(safe_name),
      csv_safe_cell(p.planned_start_at),
      csv_safe_cell(p.planned_end_at),
      csv_safe_cell(p.timezone),
      p.isolation_verified.to_string(),
      p.isolation_total.to_string(),
      if p.gas_test_passed { "yes" } else { "no" },
    ]
    buf.write_string(cols.join(","))
    buf.write_char('\n')
  }
  buf.to_string()
}

///|
pub fn Store::import_permits_csv(
  self : Store,
  csv_raw : String,
  dry_run : Bool,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let lines = split_csv_lines(csv_raw)
  if lines.length() < 2 {
    raise @plugin_kit.BadRequest(
      "EMPTY_CSV",
      "CSV 至少需要表头行与一条数据行",
    )
  }
  let valid_rows : Array[Json] = []
  let errors : Array[Json] = []
  let mut imported_count = 0
  let mut skipped_count = 0

  for i in 1..<lines.length() {
    let cols = parse_csv_line(lines[i])
    let row_num = i + 1
    if cols.length() < 7 {
      let eobj : Map[String, Json] = Map([])
      eobj["row"] = Json::number(row_num.to_double())
      eobj["error"] = Json::string(
        "列数不足（需要至少 7 列：projectName,areaName,permitTypeCode,title,plannedStartAt,plannedEndAt,sourceKey）",
      )
      errors.push(Json::object(eobj))
      continue
    }
    let project_name = cols[0]
    let area_name = cols[1]
    let type_code = cols[2]
    let title = cols[3]
    let start_at = cols[4]
    let end_at = cols[5]
    let source_key = cols[6]
    let work_team = if cols.length() > 7 { cols[7] } else { "" }

    if title == "" || area_name == "" || start_at == "" || end_at == "" {
      let eobj : Map[String, Json] = Map([])
      eobj["row"] = Json::number(row_num.to_double())
      eobj["error"] = Json::string("区域、标题、开始/结束时间为必填项")
      errors.push(Json::object(eobj))
      continue
    }

    // Deduplicate by source_key
    if source_key != "" {
      let chk = prepare_stmt(
        self.conn,
        "SELECT id FROM permits WHERE source_key = ? LIMIT 1",
      )
      bind_str(chk, 1, source_key)
      let mut dup = false
      try {
        if chk.step() {
          dup = true
        }
      } catch {
        _ => ()
      }
      chk.finalize() catch { _ => () }
      if dup {
        skipped_count = skipped_count + 1
        continue
      }
    }

    let preview : Map[String, Json] = Map([])
    preview["row"] = Json::number(row_num.to_double())
    preview["projectName"] = Json::string(project_name)
    preview["areaName"] = Json::string(area_name)
    preview["permitTypeCode"] = Json::string(type_code)
    preview["title"] = Json::string(title)
    preview["plannedStartAt"] = Json::string(start_at)
    preview["plannedEndAt"] = Json::string(end_at)
    preview["sourceKey"] = Json::string(source_key)
    valid_rows.push(Json::object(preview))

    if !dry_run {
      let body : Map[String, Json] = Map([])
      body["projectId"] = Json::string(
        if project_name == "珠江新城配套中学" { "prj_zjs_01" } else { "prj_thzg_02" },
      )
      body["projectName"] = Json::string(
        if project_name == "" { "天河智谷二期" } else { project_name },
      )
      body["areaId"] = Json::string("area_csv_\{row_num}")
      body["areaName"] = Json::string(area_name)
      body["permitTypeCode"] = Json::string(type_code)
      body["title"] = Json::string(title)
      body["plannedStartAt"] = Json::string(start_at)
      body["plannedEndAt"] = Json::string(end_at)
      body["sourceKey"] = Json::string(source_key)
      body["workTeam"] = Json::string(work_team)
      try {
        let _ = self.create_permit(body, actor)
        imported_count = imported_count + 1
      } catch {
        e => {
          let eobj : Map[String, Json] = Map([])
          eobj["row"] = Json::number(row_num.to_double())
          eobj["error"] = Json::string(@plugin_kit.api_fail_message(e))
          errors.push(Json::object(eobj))
        }
      }
    }
  }

  let out : Map[String, Json] = Map([])
  out["dryRun"] = Json::boolean(dry_run)
  out["validCount"] = Json::number(valid_rows.length().to_double())
  out["importedCount"] = Json::number(imported_count.to_double())
  out["skippedDuplicateCount"] = Json::number(skipped_count.to_double())
  out["errorCount"] = Json::number(errors.length().to_double())
  out["preview"] = Json::array(valid_rows)
  out["errors"] = Json::array(errors)
  Json::object(out)
}

///|
pub fn Store::sync_offline_queue(
  self : Store,
  items : Array[Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let results : Array[Json] = []
  for item in items {
    if item is Object(m) {
      let device_seq = json_str(m, "deviceSeq", "").trim().to_owned()
      let action = json_str(m, "action", "").trim().to_owned().to_lower()
      let permit_id = json_str(m, "permitId", "").trim().to_owned()
      let payload = match m.get("payload") {
        Some(Object(pm)) => pm
        _ => Map([])
      }
      let res_obj : Map[String, Json] = Map([])
      res_obj["deviceSeq"] = Json::string(device_seq)
      res_obj["action"] = Json::string(action)

      // Deduplicate by device_seq
      if device_seq != "" {
        let chk = prepare_stmt(
          self.conn,
          "SELECT result_json FROM offline_sync_receipts WHERE device_seq = ?",
        )
        bind_str(chk, 1, device_seq)
        let mut prev : String? = None
        try {
          if chk.step() {
            prev = Some(col_str(chk, 0))
          }
        } catch {
          _ => ()
        }
        chk.finalize() catch { _ => () }
        if prev is Some(_) {
          res_obj["status"] = Json::string("duplicate_skipped")
          results.push(Json::object(res_obj))
          continue
        }
      }

      if is_offline_blocked_action(action) {
        res_obj["status"] = Json::string("rejected")
        res_obj["code"] = Json::string("ONLINE_REVERIFY_REQUIRED")
        res_obj["error"] = Json::string(
          "高风险动作（\{action}）必须在线复核执行，禁止通过离线队列提交",
        )
        results.push(Json::object(res_obj))
        continue
      }

      let outcome_status = try {
        match action {
          "update_draft" => {
            let _ = self.update_permit_draft(permit_id, payload, actor)
            "applied"
          }
          "risk_review" => {
            let _ = self.risk_review_permit(permit_id, payload, actor)
            "applied"
          }
          "add_isolation" => {
            let _ = self.upsert_isolation(permit_id, payload, actor)
            "applied"
          }
          "shift_handover" => {
            payload["handoverType"] = Json::string("shift_handover")
            let _ = self.handover_permit(permit_id, payload, actor)
            "applied"
          }
          _ => {
            res_obj["error"] = Json::string("不支持的离线同步动作: \{action}")
            "rejected"
          }
        }
      } catch {
        e => {
          res_obj["code"] = Json::string(@plugin_kit.api_fail_code(e))
          res_obj["error"] = Json::string(@plugin_kit.api_fail_message(e))
          "failed"
        }
      }

      res_obj["status"] = Json::string(outcome_status)
      let res_json = Json::object(res_obj)
      if device_seq != "" && outcome_status == "applied" {
        let ins = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO offline_sync_receipts(device_seq, action, permit_id, result_json, created_at) VALUES(?, ?, ?, ?, ?)",
        )
        bind_str(ins, 1, device_seq)
        bind_str(ins, 2, action)
        bind_str(ins, 3, permit_id)
        bind_str(ins, 4, res_json.stringify())
        bind_str(ins, 5, @plugin_kit.now_iso())
        step_and_finalize(ins)
      }
      results.push(res_json)
    }
  }
  let out : Map[String, Json] = Map([])
  out["results"] = Json::array(results)
  Json::object(out)
}
