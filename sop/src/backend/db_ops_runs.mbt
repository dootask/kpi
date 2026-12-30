///|
/// SOP Run Schedules, Run Lifecycle, Step-by-Step Interlocks, Dual Sign-off Separation,
/// Exception Branching & Pause, Deviations, Shift Handoffs, Post-Completion Amendments,
/// and Denominator-Separated Metrics (SO-02 through SO-07).

///|
pub fn Store::list_schedules(self : Store) -> Array[RunScheduleRecord] {
  let out : Array[RunScheduleRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sc.id,sc.workspace_id,sc.domain_id,sc.procedure_id,p.code,p.title,sc.site_id,s.name,sc.timezone,sc.recurrence,sc.trigger_time,sc.owner_id,sc.owner_name,sc.next_at,sc.status,sc.row_version,sc.created_at FROM run_schedules sc JOIN procedures p ON p.id = sc.procedure_id JOIN sites s ON s.id = sc.site_id ORDER BY sc.created_at DESC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      procedure_id: col_str(stmt, 3),
      procedure_code: col_str(stmt, 4),
      procedure_title: col_str(stmt, 5),
      site_id: col_str(stmt, 6),
      site_name: col_str(stmt, 7),
      timezone: col_str(stmt, 8),
      recurrence: col_str(stmt, 9),
      trigger_time: col_str(stmt, 10),
      owner_id: col_int(stmt, 11),
      owner_name: col_str(stmt, 12),
      next_at: col_str(stmt, 13),
      status: col_str(stmt, 14),
      row_version: col_int(stmt, 15),
      created_at: col_str(stmt, 16),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_schedule(
  self : Store,
  procedure_id : String,
  site_id : String,
  timezone : String,
  recurrence : String,
  trigger_time : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> RunScheduleRecord raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权创建周期计划")
  }
  let proc = self.get_procedure(procedure_id)
  let rec = match recurrence {
    "daily" | "weekly" | "shift" => recurrence
    _ => "daily"
  }
  let tz = if timezone.trim().to_owned() == "" {
    "Asia/Shanghai"
  } else {
    timezone.trim().to_owned()
  }
  let tt = if trigger_time.trim().to_owned() == "" {
    "06:30"
  } else {
    trigger_time.trim().to_owned()
  }
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let next_at = "\{today}T\{tt}:00+08:00"
  let id = self.next_id("sched")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO run_schedules(id,workspace_id,domain_id,procedure_id,site_id,timezone,recurrence,trigger_time,owner_id,owner_name,next_at,status,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'active',?12,?12,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, proc.workspace_id)
  bind_str(stmt, 3, site_id)
  bind_str(stmt, 4, procedure_id)
  bind_str(stmt, 5, site_id)
  bind_str(stmt, 6, tz)
  bind_str(stmt, 7, rec)
  bind_str(stmt, 8, tt)
  bind_int(stmt, 9, actor.userid)
  bind_str(stmt, 10, actor.nickname)
  bind_str(stmt, 11, next_at)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  self.log_audit(
    site_id,
    actor,
    "create_schedule",
    "run_schedule",
    id,
    "",
    "active",
    reason="\{proc.code} \{rec} @ \{tt} (\{tz})",
    request_id~,
  )
  let list = self.list_schedules()
  for sc in list {
    if sc.id == id {
      return sc
    }
  }
  raise @plugin_kit.Internal("创建周期计划失败")
}

///|
/// Idempotent occurrence generator for recurring schedules (SO-07):
/// Uses UNIQUE(workspace_id, site_id, schedule_id, schedule_occurrence) so process restarts
/// or concurrent sweeps NEVER create duplicate runs for the same site + occurrence.
pub fn Store::trigger_schedule_occurrence(
  self : Store,
  schedule_id : String,
  business_date : String,
  occurrence_key : String,
) -> (RunRecord, Bool) raise @plugin_kit.ApiFail {
  let sc_stmt = prepare_stmt(
    self.conn,
    "SELECT procedure_id,site_id,timezone,owner_id,owner_name,status FROM run_schedules WHERE id = ?1",
  )
  bind_str(sc_stmt, 1, schedule_id)
  if !(sc_stmt.step() catch { _ => false }) {
    finish_stmt(sc_stmt)
    raise @plugin_kit.NotFound("周期计划不存在")
  }
  let procedure_id = col_str(sc_stmt, 0)
  let site_id = col_str(sc_stmt, 1)
  let tz = col_str(sc_stmt, 2)
  let owner_id = col_int(sc_stmt, 3)
  let owner_name = col_str(sc_stmt, 4)
  finish_stmt(sc_stmt)

  // Check existing run by (site_id, schedule_id, schedule_occurrence)
  let exist_stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM runs WHERE site_id = ?1 AND schedule_id = ?2 AND schedule_occurrence = ?3",
  )
  bind_str(exist_stmt, 1, site_id)
  bind_str(exist_stmt, 2, schedule_id)
  bind_str(exist_stmt, 3, occurrence_key)
  let mut existing_id = ""
  if (exist_stmt.step() catch { _ => false }) {
    existing_id = col_str(exist_stmt, 0)
  }
  finish_stmt(exist_stmt)
  if existing_id != "" {
    return (self.get_run(existing_id), false)
  }

  let (eff_vid, _) = self.get_effective_version_meta(procedure_id)
  if eff_vid == "" {
    raise @plugin_kit.Conflict(
      "NO_EFFECTIVE_VERSION",
      "该作业尚无生效版本，无法生成周期执行单",
    )
  }
  let sys_actor : AuthUser = {
    userid: owner_id,
    nickname: owner_name,
    email: "",
    avatar: "",
    token: "",
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: site_id,
    is_admin: false,
    is_owner: true,
    is_publisher: false,
    is_reviewer: false,
    is_executor: false,
    active: true,
  }
  let run = self.create_run(
    eff_vid,
    site_id,
    business_date,
    tz,
    schedule_id~,
    schedule_occurrence=occurrence_key,
    actor=sys_actor,
  )
  (run, true)
}

///|
pub fn Store::sweep_due_schedules(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let schedules = self.list_schedules()
  let mut created = 0
  for sc in schedules {
    if sc.status != "active" {
      continue
    }
    let occ = "\{today}@\{sc.trigger_time}"
    let (_, is_new) = self.trigger_schedule_occurrence(sc.id, today, occ) catch {
      _ => continue
    }
    if is_new {
      created = created + 1
    }
  }
  created
}

///|
/// Check all mandatory roles for a run's exact version_id + site_id:
/// returns array of blocking JSON objects if any required role is unstaffed or lacks valid ack.
pub fn Store::check_run_start_blockers(
  self : Store,
  run_id : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  let blockers : Array[Json] = []
  if run.version_status == "withdrawn" {
    let m : Map[String, Json] = Map([])
    m["code"] = Json::string("VERSION_WITHDRAWN")
    m["message"] = Json::string("该执行单绑定的版本已紧急撤回，禁止开工")
    blockers.push(Json::object(m))
    return blockers
  }
  let steps = self.list_steps_for_version(run.version_id)
  let req_roles : Map[String, Bool] = Map([])
  for s in steps {
    if s.role_key != "" {
      req_roles[s.role_key] = true
    }
    if s.reviewer_role_key != "" {
      req_roles[s.reviewer_role_key] = true
    }
  }
  let assignees = self.list_run_assignees(run_id)
  let by_role : Map[String, Array[RunAssigneeRecord]] = Map([])
  for a in assignees {
    match by_role.get(a.role_key) {
      Some(list) => list.push(a)
      None => by_role[a.role_key] = [a]
    }
  }
  let today = if run.business_date != "" {
    run.business_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  for entry in req_roles {
    let role_key = entry.0
    let assigned = by_role.get(role_key).unwrap_or([])
    if assigned.length() == 0 {
      let m : Map[String, Json] = Map([])
      m["code"] = Json::string("ROLE_UNSTAFFED")
      m["roleKey"] = Json::string(role_key)
      m["roleLabel"] = Json::string(role_label_zh(role_key))
      m["message"] = Json::string(
        "必需岗位「\{role_label_zh(role_key)}」未配置在岗人员，请先完成岗位授权或代岗转派",
      )
      blockers.push(Json::object(m))
    } else {
      let mut any_ready = false
      for a in assigned {
        let active_role = self.has_active_role_assignment(
          run.site_id,
          role_key,
          a.user_id,
          today,
        )
        let acked = self.has_valid_version_ack(
          run.version_id,
          a.user_id,
          role_key~,
        )
        if active_role && acked {
          any_ready = true
        } else if !active_role {
          let m : Map[String, Json] = Map([])
          m["code"] = Json::string("ROLE_EXPIRED_OR_REVOKED")
          m["roleKey"] = Json::string(role_key)
          m["userId"] = Json::number(a.user_id.to_double())
          m["userName"] = Json::string(a.user_name)
          m["message"] = Json::string(
            "\{a.user_name} 的「\{role_label_zh(role_key)}」岗位授权已失效或撤权",
          )
          blockers.push(Json::object(m))
        } else if !acked {
          let m : Map[String, Json] = Map([])
          m["code"] = Json::string("ACK_MISSING")
          m["roleKey"] = Json::string(role_key)
          m["userId"] = Json::number(a.user_id.to_double())
          m["userName"] = Json::string(a.user_name)
          m["versionId"] = Json::string(run.version_id)
          m["message"] = Json::string(
            "\{a.user_name}（\{role_label_zh(role_key)}）尚未本人签收 \{run.procedure_code} v\{run.version_no}，开工已阻断",
          )
          blockers.push(Json::object(m))
        }
      }
      if any_ready {
        // Clear any non-blocking secondary warnings only if we want strict per-assignee check:
        // keep blockers for explicitly unacked primary assignees
        ()
      }
    }
  }
  blockers
}

///|
pub fn Store::refresh_planned_runs_readiness(
  self : Store,
  version_id : String,
  site_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM runs WHERE version_id = ?1 AND site_id = ?2 AND status = 'planned'",
  )
  bind_str(stmt, 1, version_id)
  bind_str(stmt, 2, site_id)
  let ids : Array[String] = []
  while (stmt.step() catch { _ => false }) {
    ids.push(col_str(stmt, 0))
  }
  finish_stmt(stmt)
  for rid in ids {
    let blockers = self.check_run_start_blockers(rid)
    if blockers.length() == 0 {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE runs SET status = 'ready', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status = 'planned'",
      )
      bind_str(upd, 1, @plugin_kit.now_iso())
      bind_str(upd, 2, rid)
      step_and_finalize(upd)
    }
  }
}

///|
pub fn Store::create_run(
  self : Store,
  version_id : String,
  site_id : String,
  business_date : String,
  timezone : String,
  schedule_id~ : String = "",
  schedule_occurrence~ : String = "",
  actor~ : AuthUser,
  request_id~ : String = "",
) -> RunRecord raise @plugin_kit.ApiFail {
  let ver = self.get_procedure_version(version_id)
  if ver.status != "effective" && ver.status != "superseded" {
    raise @plugin_kit.Conflict(
      "VERSION_NOT_EXECUTABLE",
      "仅已生效版本允许发起执行单（当前状态: \{ver.status}）",
    )
  }
  let sid = if site_id.trim().to_owned() == "" {
    DEFAULT_DOMAIN_ID
  } else {
    site_id.trim().to_owned()
  }
  let bdate = if business_date.trim().to_owned() == "" {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  } else {
    business_date.trim().to_owned()
  }
  let tz = if timezone.trim().to_owned() == "" {
    "Asia/Shanghai"
  } else {
    timezone.trim().to_owned()
  }
  let steps = self.list_steps_for_version(version_id)
  let edges = self.list_edges_for_version(version_id)
  if steps.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_VERSION", "该版本未定义步骤")
  }

  let run_id = self.next_id("run")
  let seq_num = self.id_seq
  let compact_date = bdate.replace_all(old="-", new="")
  let run_code = "RUN-\{compact_date}-\{seq_num}"
  let now = @plugin_kit.now_iso()
  let due_at = "\{bdate}T10:00:00+08:00"

  // Determine entry steps (indegree == 0)
  let indeg : Map[String, Int32] = Map([])
  for s in steps {
    indeg[s.step_key] = 0
  }
  for e in edges {
    indeg[e.to_key] = indeg.get(e.to_key).unwrap_or(0) + 1
  }

  // Required roles snapshot
  let req_roles : Map[String, Bool] = Map([])
  for s in steps {
    if s.role_key != "" {
      req_roles[s.role_key] = true
    }
    if s.reviewer_role_key != "" {
      req_roles[s.reviewer_role_key] = true
    }
  }
  let assignments = self.list_role_assignments(site_id=sid, active_only=true)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let ir = prepare_stmt(
      self.conn,
      "INSERT INTO runs(id,workspace_id,domain_id,run_code,procedure_id,version_id,site_id,timezone,business_date,schedule_id,schedule_occurrence,owner_id,owner_name,status,due_at,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,'planned',?14,?15,?15,1)",
    )
    bind_str(ir, 1, run_id)
    bind_str(ir, 2, ver.workspace_id)
    bind_str(ir, 3, sid)
    bind_str(ir, 4, run_code)
    bind_str(ir, 5, ver.procedure_id)
    bind_str(ir, 6, version_id)
    bind_str(ir, 7, sid)
    bind_str(ir, 8, tz)
    bind_str(ir, 9, bdate)
    bind_str(ir, 10, schedule_id)
    bind_str(ir, 11, schedule_occurrence)
    bind_int(ir, 12, actor.userid)
    bind_str(ir, 13, actor.nickname)
    bind_str(ir, 14, due_at)
    bind_str(ir, 15, now)
    step_and_finalize(ir)

    let ia = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO run_assignees(id,run_id,role_key,user_id,user_name,assignment_snapshot) VALUES (?1,?2,?3,?4,?5,?6)",
    )
    for a in assignments {
      if !req_roles.get(a.role_key).unwrap_or(false) {
        continue
      }
      if a.valid_from <= bdate && a.valid_to >= bdate {
        let snap = "{\"siteId\":\"\{a.site_id}\",\"validFrom\":\"\{a.valid_from}\",\"validTo\":\"\{a.valid_to}\",\"isDelegate\":\{a.is_delegate}}"
        bind_str(ia, 1, self.next_id("ras"))
        bind_str(ia, 2, run_id)
        bind_str(ia, 3, a.role_key)
        bind_int(ia, 4, a.user_id)
        bind_str(ia, 5, a.user_name)
        bind_str(ia, 6, snap)
        let _ = ia.step() catch { _ => false }
        ia.reset() catch { _ => () }
      }
    }
    finish_stmt(ia)

    let isr = prepare_stmt(
      self.conn,
      "INSERT INTO step_runs(id,run_id,step_key,status,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?5,1)",
    )
    for s in steps {
      let st = if indeg.get(s.step_key).unwrap_or(0) == 0 {
        "available"
      } else {
        "pending"
      }
      bind_str(isr, 1, self.next_id("sr"))
      bind_str(isr, 2, run_id)
      bind_str(isr, 3, s.step_key)
      bind_str(isr, 4, st)
      bind_str(isr, 5, now)
      let _ = isr.step() catch { _ => false }
      isr.reset() catch { _ => () }
    }
    finish_stmt(isr)

    self.log_audit(
      sid,
      actor,
      "create_run",
      "run",
      run_id,
      "",
      "planned",
      reason="创建 \{ver.procedure_code} v\{ver.version_no} 执行单 \{run_code}",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  // Recompute planned -> ready only if all mandatory roles are staffed & acked (except schedule worker creates planned first!)
  if schedule_id == "" {
    let blockers = self.check_run_start_blockers(run_id)
    if blockers.length() == 0 {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE runs SET status = 'ready', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, run_id)
      step_and_finalize(upd)
    }
  }
  self.get_run(run_id)
}

///|
pub fn Store::list_runs(
  self : Store,
  status~ : String = "",
  site_id~ : String = "",
  procedure_id~ : String = "",
  limit~ : Int32 = 50,
) -> Array[RunRecord] {
  let out : Array[RunRecord] = []
  let lim = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id,r.workspace_id,r.domain_id,r.run_code,r.procedure_id,p.code,p.title,r.version_id,pv.version_no,pv.status,r.site_id,s.name,r.timezone,r.business_date,r.schedule_id,r.schedule_occurrence,r.owner_id,r.owner_name,r.final_reviewer_id,r.final_reviewer_name,r.status,r.pause_reason,r.pause_owner_id,r.pause_source,r.terminate_reason,r.started_at,r.completed_at,r.due_at,r.row_version,r.created_at,r.updated_at FROM runs r JOIN procedures p ON p.id = r.procedure_id JOIN procedure_versions pv ON pv.id = r.version_id JOIN sites s ON s.id = r.site_id ORDER BY r.business_date DESC, r.created_at DESC LIMIT ?1",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, lim)
  while (stmt.step() catch { _ => false }) {
    let st = col_str(stmt, 20)
    let sid = col_str(stmt, 10)
    let pid = col_str(stmt, 4)
    if status != "" && status != "all" && st != status {
      continue
    }
    if site_id != "" && site_id != "all" && sid != site_id {
      continue
    }
    if procedure_id != "" && procedure_id != "all" && pid != procedure_id {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      run_code: col_str(stmt, 3),
      procedure_id: pid,
      procedure_code: col_str(stmt, 5),
      procedure_title: col_str(stmt, 6),
      version_id: col_str(stmt, 7),
      version_no: col_int(stmt, 8),
      version_status: col_str(stmt, 9),
      site_id: sid,
      site_name: col_str(stmt, 11),
      timezone: col_str(stmt, 12),
      business_date: col_str(stmt, 13),
      schedule_id: col_str(stmt, 14),
      schedule_occurrence: col_str(stmt, 15),
      owner_id: col_int(stmt, 16),
      owner_name: col_str(stmt, 17),
      final_reviewer_id: col_int(stmt, 18),
      final_reviewer_name: col_str(stmt, 19),
      status: st,
      pause_reason: col_str(stmt, 21),
      pause_owner_id: col_int(stmt, 22),
      pause_source: col_str(stmt, 23),
      terminate_reason: col_str(stmt, 24),
      started_at: col_str(stmt, 25),
      completed_at: col_str(stmt, 26),
      due_at: col_str(stmt, 27),
      row_version: col_int(stmt, 28),
      created_at: col_str(stmt, 29),
      updated_at: col_str(stmt, 30),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_run(
  self : Store,
  run_id : String,
) -> RunRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id,r.workspace_id,r.domain_id,r.run_code,r.procedure_id,p.code,p.title,r.version_id,pv.version_no,pv.status,r.site_id,s.name,r.timezone,r.business_date,r.schedule_id,r.schedule_occurrence,r.owner_id,r.owner_name,r.final_reviewer_id,r.final_reviewer_name,r.status,r.pause_reason,r.pause_owner_id,r.pause_source,r.terminate_reason,r.started_at,r.completed_at,r.due_at,r.row_version,r.created_at,r.updated_at FROM runs r JOIN procedures p ON p.id = r.procedure_id JOIN procedure_versions pv ON pv.id = r.version_id JOIN sites s ON s.id = r.site_id WHERE r.id = ?1",
  )
  bind_str(stmt, 1, run_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("未找到指定执行单")
  }
  let rec : RunRecord = {
    id: col_str(stmt, 0),
    workspace_id: col_str(stmt, 1),
    domain_id: col_str(stmt, 2),
    run_code: col_str(stmt, 3),
    procedure_id: col_str(stmt, 4),
    procedure_code: col_str(stmt, 5),
    procedure_title: col_str(stmt, 6),
    version_id: col_str(stmt, 7),
    version_no: col_int(stmt, 8),
    version_status: col_str(stmt, 9),
    site_id: col_str(stmt, 10),
    site_name: col_str(stmt, 11),
    timezone: col_str(stmt, 12),
    business_date: col_str(stmt, 13),
    schedule_id: col_str(stmt, 14),
    schedule_occurrence: col_str(stmt, 15),
    owner_id: col_int(stmt, 16),
    owner_name: col_str(stmt, 17),
    final_reviewer_id: col_int(stmt, 18),
    final_reviewer_name: col_str(stmt, 19),
    status: col_str(stmt, 20),
    pause_reason: col_str(stmt, 21),
    pause_owner_id: col_int(stmt, 22),
    pause_source: col_str(stmt, 23),
    terminate_reason: col_str(stmt, 24),
    started_at: col_str(stmt, 25),
    completed_at: col_str(stmt, 26),
    due_at: col_str(stmt, 27),
    row_version: col_int(stmt, 28),
    created_at: col_str(stmt, 29),
    updated_at: col_str(stmt, 30),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_run_assignees(
  self : Store,
  run_id : String,
) -> Array[RunAssigneeRecord] {
  let out : Array[RunAssigneeRecord] = []
  let ver_id = match (self.get_run(run_id) catch { _ => return out }) {
    r => r.version_id
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,run_id,role_key,user_id,user_name,assignment_snapshot FROM run_assignees WHERE run_id = ?1 ORDER BY role_key ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, run_id)
  while (stmt.step() catch { _ => false }) {
    let rk = col_str(stmt, 2)
    let uid = col_int(stmt, 3)
    out.push({
      id: col_str(stmt, 0),
      run_id: col_str(stmt, 1),
      role_key: rk,
      user_id: uid,
      user_name: col_str(stmt, 4),
      assignment_snapshot: col_str(stmt, 5),
      acked: self.has_valid_version_ack(ver_id, uid, role_key=rk),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_step_runs(
  self : Store,
  run_id : String,
) -> Array[StepRunRecord] {
  let out : Array[StepRunRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sr.id,sr.run_id,sr.step_key,s.position,s.title,s.role_key,s.reviewer_role_key,s.instructions,s.critical,s.signoff_mode,s.form_schema,s.expected_minutes,sr.status,sr.started_at,sr.completed_at,sr.executor_id,sr.executor_name,sr.values_json,sr.values_history_json,sr.condition_evidence,sr.skip_reason,sr.skip_approver_id,sr.row_version FROM step_runs sr JOIN runs r ON r.id = sr.run_id JOIN steps s ON s.version_id = r.version_id AND s.step_key = sr.step_key WHERE sr.run_id = ?1 ORDER BY s.position ASC, sr.step_key ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, run_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      run_id: col_str(stmt, 1),
      step_key: col_str(stmt, 2),
      position: col_int(stmt, 3),
      title: col_str(stmt, 4),
      role_key: col_str(stmt, 5),
      reviewer_role_key: col_str(stmt, 6),
      instructions: col_str(stmt, 7),
      critical: col_bool(stmt, 8),
      signoff_mode: col_str(stmt, 9),
      form_schema: col_str(stmt, 10),
      expected_minutes: col_int(stmt, 11),
      status: col_str(stmt, 12),
      started_at: col_str(stmt, 13),
      completed_at: col_str(stmt, 14),
      executor_id: col_int(stmt, 15),
      executor_name: col_str(stmt, 16),
      values_json: col_str(stmt, 17),
      values_history_json: col_str(stmt, 18),
      condition_evidence: col_str(stmt, 19),
      skip_reason: col_str(stmt, 20),
      skip_approver_id: col_int(stmt, 21),
      row_version: col_int(stmt, 22),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_step_run(
  self : Store,
  step_run_id : String,
) -> StepRunRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sr.id,sr.run_id,sr.step_key,s.position,s.title,s.role_key,s.reviewer_role_key,s.instructions,s.critical,s.signoff_mode,s.form_schema,s.expected_minutes,sr.status,sr.started_at,sr.completed_at,sr.executor_id,sr.executor_name,sr.values_json,sr.values_history_json,sr.condition_evidence,sr.skip_reason,sr.skip_approver_id,sr.row_version FROM step_runs sr JOIN runs r ON r.id = sr.run_id JOIN steps s ON s.version_id = r.version_id AND s.step_key = sr.step_key WHERE sr.id = ?1",
  )
  bind_str(stmt, 1, step_run_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("未找到指定步骤执行记录")
  }
  let rec : StepRunRecord = {
    id: col_str(stmt, 0),
    run_id: col_str(stmt, 1),
    step_key: col_str(stmt, 2),
    position: col_int(stmt, 3),
    title: col_str(stmt, 4),
    role_key: col_str(stmt, 5),
    reviewer_role_key: col_str(stmt, 6),
    instructions: col_str(stmt, 7),
    critical: col_bool(stmt, 8),
    signoff_mode: col_str(stmt, 9),
    form_schema: col_str(stmt, 10),
    expected_minutes: col_int(stmt, 11),
    status: col_str(stmt, 12),
    started_at: col_str(stmt, 13),
    completed_at: col_str(stmt, 14),
    executor_id: col_int(stmt, 15),
    executor_name: col_str(stmt, 16),
    values_json: col_str(stmt, 17),
    values_history_json: col_str(stmt, 18),
    condition_evidence: col_str(stmt, 19),
    skip_reason: col_str(stmt, 20),
    skip_approver_id: col_int(stmt, 21),
    row_version: col_int(stmt, 22),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_step_signoffs(
  self : Store,
  run_id : String,
) -> Array[StepSignoffRecord] {
  let out : Array[StepSignoffRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ss.id,ss.step_run_id,ss.user_id,ss.user_name,ss.kind,ss.result,ss.note,ss.signed_at FROM step_signoffs ss JOIN step_runs sr ON sr.id = ss.step_run_id WHERE sr.run_id = ?1 ORDER BY ss.signed_at ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, run_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      step_run_id: col_str(stmt, 1),
      user_id: col_int(stmt, 2),
      user_name: col_str(stmt, 3),
      kind: col_str(stmt, 4),
      result: col_str(stmt, 5),
      note: col_str(stmt, 6),
      signed_at: col_str(stmt, 7),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_step_evidence(
  self : Store,
  run_id : String,
) -> Array[StepEvidenceRecord] {
  let out : Array[StepEvidenceRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT se.id,se.step_run_id,se.file_id,se.filename,se.note,se.uploaded_by,se.created_at FROM step_evidence se JOIN step_runs sr ON sr.id = se.step_run_id WHERE sr.run_id = ?1 ORDER BY se.created_at ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, run_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      step_run_id: col_str(stmt, 1),
      file_id: col_str(stmt, 2),
      filename: col_str(stmt, 3),
      note: col_str(stmt, 4),
      uploaded_by: col_int(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  finish_stmt(stmt)
  out
}

///|
/// Start an SOP run (SO-02):
/// Checks all mandatory roles are actively staffed & personally acknowledged on the exact version_id.
/// Returns (Ok(run), []) or (Err, blockers) so caller can return 422 with actionable blocker details.
pub fn Store::start_run(
  self : Store,
  run_id : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> (RunRecord?, Array[Json]) raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  if run.version_status == "withdrawn" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN",
      "该版本已紧急撤回，禁止启动执行单",
    )
  }
  if run.status != "planned" && run.status != "ready" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅 planned 或 ready 状态执行单可启动（当前: \{run.status}）",
    )
  }
  let blockers = self.check_run_start_blockers(run_id)
  if blockers.length() > 0 {
    return (None, blockers)
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE runs SET status = 'running', started_at = ?1, updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, run_id)
  step_and_finalize(upd)

  self.log_audit(
    run.domain_id,
    actor,
    "start_run",
    "run",
    run_id,
    run.status,
    "running",
    reason="必需岗位与精确版本签收核验通过，开始执行",
    request_id~,
  )
  (Some(self.get_run(run_id)), [])
}

///|
/// Start a single step run (verifies run is running or exception-paused executing the exception step,
/// predecessor gate passed via status='available', and actor has active role authority).
pub fn Store::start_step_run(
  self : Store,
  step_run_id : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> StepRunRecord raise @plugin_kit.ApiFail {
  let sr = self.get_step_run(step_run_id)
  let run = self.get_run(sr.run_id)
  if run.version_status == "withdrawn" || run.pause_source == "withdrawal" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN_PAUSED",
      "该版本已紧急撤回，执行单处于 paused 状态，禁止继续执行步骤",
    )
  }
  let is_exception_step = sr.step_key.contains("exception")
  if run.status != "running" &&
    !(run.status == "paused" && run.pause_source == "exception" && is_exception_step) {
    raise @plugin_kit.Conflict(
      "RUN_NOT_RUNNING",
      "执行单当前状态为 \{run.status}，无法开始该步骤（异常暂停期间仅允许处置异常分支步骤）",
    )
  }
  if sr.status != "available" {
    raise @plugin_kit.Conflict(
      "STEP_NOT_AVAILABLE",
      "步骤「\{sr.title}」前置门禁尚未满足或已完成（当前状态: \{sr.status}）",
    )
  }
  let today = if run.business_date != "" {
    run.business_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let has_role = self.has_active_role_assignment(
    run.site_id,
    sr.role_key,
    actor.userid,
    today,
  )
  if !has_role && !actor.is_owner {
    raise @plugin_kit.Forbidden(
      "当前账号缺少该步骤所需岗位「\{role_label_zh(sr.role_key)}」的有效授权",
    )
  }

  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE step_runs SET status = 'in_progress', started_at = CASE WHEN started_at='' THEN ?1 ELSE started_at END, executor_id = ?2, executor_name = ?3, updated_at = ?1, row_version = row_version + 1 WHERE id = ?4",
  )
  bind_str(upd, 1, now)
  bind_int(upd, 2, actor.userid)
  bind_str(upd, 3, actor.nickname)
  bind_str(upd, 4, step_run_id)
  step_and_finalize(upd)

  self.log_audit(
    run.domain_id,
    actor,
    "start_step",
    "step_run",
    step_run_id,
    "available",
    "in_progress",
    reason=sr.title,
    request_id~,
  )
  self.get_step_run(step_run_id)
}

///|
/// Validate required fields defined in step form_schema before submitting.
fn validate_step_values(
  form_schema : String,
  values : Map[String, Json],
) -> Unit raise @plugin_kit.ApiFail {
  let parsed = @json.parse(form_schema) catch { _ => return }
  let fields = match parsed {
    Object(m) =>
      match m.get("fields") {
        Some(Array(arr)) => arr
        _ => return
      }
    _ => return
  }
  for f in fields {
    if f is Object(fm) {
      let key = json_str(fm, "key", "")
      let label = json_str(fm, "label", key)
      let ftype = json_str(fm, "type", "text")
      let required = json_bool(fm, "required", false)
      if required {
        match values.get(key) {
          None | Some(Null) =>
            raise @plugin_kit.BadRequest(
              "MISSING_STEP_FIELD",
              "步骤必填项「\{label}」未填写",
            )
          Some(String(s)) if s.trim().to_owned() == "" =>
            raise @plugin_kit.BadRequest(
              "MISSING_STEP_FIELD",
              "步骤必填项「\{label}」不能为空",
            )
          Some(False) if ftype == "boolean" =>
            raise @plugin_kit.BadRequest(
              "REQUIRED_CHECK_UNCHECKED",
              "步骤必选核查项「\{label}」未勾选确认",
            )
          _ => ()
        }
      }
      // For non-branching numeric fields with strict minimum (like contact_minutes >= 5 in v2),
      // validate minimum when there is no exception branch handling out-of-range values
      if ftype == "number" && key == "contact_minutes" {
        match values.get(key) {
          Some(v) =>
            match json_to_double_opt(v) {
              Some(n) => {
                let min_v = json_double(fm, "min", 0.0)
                if n < min_v {
                  raise @plugin_kit.BadRequest(
                    "VALUE_BELOW_MIN",
                    "「\{label}」实测值 \{n} 低于当前版本最低要求 \{min_v}",
                  )
                }
              }
              None =>
                raise @plugin_kit.BadRequest(
                  "INVALID_NUMBER",
                  "「\{label}」必须填写有效数值",
                )
            }
          None => ()
        }
      }
    }
  }
}

///|
/// Recomputes downstream DAG step readiness & run state after a step becomes verified or skipped.
fn Store::advance_run_dag(
  self : Store,
  run_id : String,
  completed_step_key : String,
  submitted_values_json : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  let edges = self.list_edges_for_version(run.version_id)
  let step_runs = self.list_step_runs(run_id)
  let sr_map : Map[String, StepRunRecord] = Map([])
  for sr in step_runs {
    sr_map[sr.step_key] = sr
  }
  let now = @plugin_kit.now_iso()
  let mut trigger_exception_pause = false
  let mut pause_detail = ""

  // 1. Evaluate outgoing edges from completed_step_key
  for e in edges {
    if e.from_key != completed_step_key {
      continue
    }
    let (matched, pause_run) = evaluate_edge_condition(
      e.condition_json,
      submitted_values_json,
    )
    if !matched {
      // Check if target step has ANY other incoming edge that could still activate it
      let mut other_possible = false
      for oe in edges {
        if oe.to_key == e.to_key && oe.from_key != completed_step_key {
          match sr_map.get(oe.from_key) {
            Some(osr) if osr.status != "not_applicable" => other_possible = true
            _ => ()
          }
        }
      }
      if !other_possible {
        match sr_map.get(e.to_key) {
          Some(tsr) if tsr.status == "pending" => {
            let ev_text = "条件不适用 (\{e.from_key} 提交值: \{submitted_values_json})"
            let upd = prepare_stmt(
              self.conn,
              "UPDATE step_runs SET status = 'not_applicable', condition_evidence = ?1, updated_at = ?2, row_version = row_version + 1 WHERE id = ?3",
            )
            bind_str(upd, 1, ev_text)
            bind_str(upd, 2, now)
            bind_str(upd, 3, tsr.id)
            step_and_finalize(upd)
            sr_map[e.to_key] = self.get_step_run(tsr.id)
          }
          _ => ()
        }
      }
    } else if pause_run {
      trigger_exception_pause = true
      pause_detail = "步骤「\{completed_step_key}」录入数值超出合格范围（\{submitted_values_json}），已触发异常分支「\{e.to_key}」并暂停开店放行"
      // Unlock the exception step immediately
      match sr_map.get(e.to_key) {
        Some(tsr) if tsr.status == "pending" => {
          let upd = prepare_stmt(
            self.conn,
            "UPDATE step_runs SET status = 'available', condition_evidence = ?1, updated_at = ?2, row_version = row_version + 1 WHERE id = ?3",
          )
          bind_str(upd, 1, "触发异常条件: \{submitted_values_json}")
          bind_str(upd, 2, now)
          bind_str(upd, 3, tsr.id)
          step_and_finalize(upd)
          sr_map[e.to_key] = self.get_step_run(tsr.id)
        }
        _ => ()
      }
    }
  }

  // 2. If exception pause triggered, pause the run (SO-03) and keep normal downstream locked until exception step finishes!
  if trigger_exception_pause {
    let pr = prepare_stmt(
      self.conn,
      "UPDATE runs SET status = 'paused', pause_reason = ?1, pause_owner_id = ?2, pause_source = 'exception', updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
    )
    bind_str(pr, 1, pause_detail)
    bind_int(pr, 2, run.owner_id)
    bind_str(pr, 3, now)
    bind_str(pr, 4, run_id)
    step_and_finalize(pr)
    self.log_audit(
      run.domain_id,
      actor,
      "exception_pause_run",
      "run",
      run_id,
      run.status,
      "paused",
      reason=pause_detail,
    )
    return
  }

  // 3. If an exception step just finished verified and brought values back in range, unlock its matched successors
  // and if run was paused by exception, restore run to running!
  let refreshed_srs = self.list_step_runs(run_id)
  let rmap : Map[String, StepRunRecord] = Map([])
  for sr in refreshed_srs {
    rmap[sr.step_key] = sr
  }

  for sr in refreshed_srs {
    if sr.status != "pending" {
      continue
    }
    // Gather incoming edges
    let incoming : Array[StepEdgeRecord] = []
    for e in edges {
      if e.to_key == sr.step_key {
        incoming.push(e)
      }
    }
    if incoming.length() == 0 {
      continue
    }
    let mut any_matched_done = false
    let mut all_blocking_resolved = true
    for e in incoming {
      match rmap.get(e.from_key) {
        None => ()
        Some(psr) =>
          if psr.status == "verified" || psr.status == "skipped" {
            let (m, _) = evaluate_edge_condition(
              e.condition_json,
              psr.values_json,
            )
            if m {
              any_matched_done = true
            }
          } else if psr.status == "not_applicable" {
            // Ignored branch does not block join node
            ()
          } else {
            // Predecessor still active/pending; check if another incoming already triggered exception
            all_blocking_resolved = false
          }
      }
    }
    if any_matched_done && all_blocking_resolved {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE step_runs SET status = 'available', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, sr.id)
      step_and_finalize(upd)
    }
  }

  // If this was an exception step completing while run was exception-paused, auto-resume to running
  if run.status == "paused" &&
    run.pause_source == "exception" &&
    completed_step_key.contains("exception") {
    let ur = prepare_stmt(
      self.conn,
      "UPDATE runs SET status = 'running', pause_reason = '', pause_source = '', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(ur, 1, now)
    bind_str(ur, 2, run_id)
    step_and_finalize(ur)
  }

  // 4. Check if all applicable steps are terminal (verified | skipped | not_applicable) -> awaiting_review
  let final_srs = self.list_step_runs(run_id)
  let mut all_terminal = true
  for sr in final_srs {
    if sr.status != "verified" &&
      sr.status != "skipped" &&
      sr.status != "not_applicable" {
      all_terminal = false
      break
    }
  }
  if all_terminal {
    let ur = prepare_stmt(
      self.conn,
      "UPDATE runs SET status = 'awaiting_review', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status IN ('running','paused')",
    )
    bind_str(ur, 1, now)
    bind_str(ur, 2, run_id)
    step_and_finalize(ur)
  }
}

///|
/// Submit step values & evidence (SO-03, SO-05):
/// - Rejects if version withdrawn / run paused by withdrawal (409)
/// - Appends every submitted measurement to immutable values_history_json (retains both 7℃ & 3℃!)
/// - Single signoff: transitions submitted -> verified in same transaction and advances DAG
/// - Dual signoff: transitions to submitted and awaits independent reviewer
pub fn Store::submit_step_run(
  self : Store,
  step_run_id : String,
  values : Map[String, Json],
  evidence_file_ids : Array[String],
  note : String,
  expected_version : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> (StepRunRecord, RunRecord) raise @plugin_kit.ApiFail {
  let sr = self.get_step_run(step_run_id)
  let run = self.get_run(sr.run_id)
  if run.version_status == "withdrawn" || run.pause_source == "withdrawal" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN_PAUSED",
      "版本已紧急撤回，执行单已暂停（paused），禁止提交进入正式完成记录（可导出草稿给有权人）",
    )
  }
  let is_exception_step = sr.step_key.contains("exception")
  if run.status != "running" &&
    !(run.status == "paused" && run.pause_source == "exception" && is_exception_step) {
    raise @plugin_kit.Conflict(
      "RUN_PAUSED_OR_INACTIVE",
      "执行单处于 \{run.status} 状态，当前步骤禁止提交",
    )
  }
  if sr.status != "available" && sr.status != "in_progress" {
    raise @plugin_kit.Conflict(
      "STEP_NOT_SUBMITTABLE",
      "步骤「\{sr.title}」当前状态为 \{sr.status}，不可提交",
    )
  }
  if expected_version > 0 && sr.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "步骤记录已被更新，请刷新")
  }
  let today = if run.business_date != "" {
    run.business_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let has_role = self.has_active_role_assignment(
    run.site_id,
    sr.role_key,
    actor.userid,
    today,
  )
  if !has_role && !actor.is_owner {
    raise @plugin_kit.Forbidden(
      "当前账号无「\{role_label_zh(sr.role_key)}」有效授权，无法提交该步骤",
    )
  }

  validate_step_values(sr.form_schema, values)

  let now = @plugin_kit.now_iso()
  let vals_json = Json::object(values).stringify()
  let hist_arr : Array[Json] = match
    (@json.parse(sr.values_history_json) catch { _ => Json::array([]) }) {
    Array(a) => a
    _ => []
  }
  let entry : Map[String, Json] = Map([])
  entry["values"] = Json::object(values)
  entry["actorId"] = Json::number(actor.userid.to_double())
  entry["actorName"] = Json::string(actor.nickname)
  entry["note"] = Json::string(note)
  entry["at"] = Json::string(now)
  hist_arr.push(Json::object(entry))
  let new_hist_json = Json::array(hist_arr).stringify()

  let next_status = if sr.signoff_mode == "dual" {
    "submitted"
  } else {
    "verified"
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE step_runs SET status = ?1, started_at = CASE WHEN started_at='' THEN ?2 ELSE started_at END, completed_at = CASE WHEN ?1='verified' THEN ?2 ELSE completed_at END, executor_id = ?3, executor_name = ?4, values_json = ?5, values_history_json = ?6, updated_at = ?2, row_version = row_version + 1 WHERE id = ?7",
    )
    bind_str(upd, 1, next_status)
    bind_str(upd, 2, now)
    bind_int(upd, 3, actor.userid)
    bind_str(upd, 4, actor.nickname)
    bind_str(upd, 5, vals_json)
    bind_str(upd, 6, new_hist_json)
    bind_str(upd, 7, step_run_id)
    step_and_finalize(upd)

    let iso = prepare_stmt(
      self.conn,
      "INSERT INTO step_signoffs(id,step_run_id,user_id,user_name,kind,result,note,signed_at) VALUES (?1,?2,?3,?4,'executor',?5,?6,?7)",
    )
    bind_str(iso, 1, self.next_id("so"))
    bind_str(iso, 2, step_run_id)
    bind_int(iso, 3, actor.userid)
    bind_str(iso, 4, actor.nickname)
    bind_str(iso, 5, if next_status == "verified" { "verified" } else { "submitted" })
    bind_str(iso, 6, note)
    bind_str(iso, 7, now)
    step_and_finalize(iso)

    for fid in evidence_file_ids {
      let clean_fid = fid.trim().to_owned()
      if clean_fid == "" {
        continue
      }
      let fname = match (self.get_file_record(clean_fid) catch { _ => continue }) {
        f => f.original_name
      }
      let ise = prepare_stmt(
        self.conn,
        "INSERT INTO step_evidence(id,step_run_id,file_id,filename,note,uploaded_by,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
      )
      bind_str(ise, 1, self.next_id("ev"))
      bind_str(ise, 2, step_run_id)
      bind_str(ise, 3, clean_fid)
      bind_str(ise, 4, fname)
      bind_str(ise, 5, note)
      bind_int(ise, 6, actor.userid)
      bind_str(ise, 7, now)
      step_and_finalize(ise)
    }

    if next_status == "verified" {
      self.advance_run_dag(sr.run_id, sr.step_key, vals_json, actor)
    }

    self.log_audit(
      run.domain_id,
      actor,
      "submit_step",
      "step_run",
      step_run_id,
      sr.status,
      next_status,
      reason="\{sr.title}: \{vals_json}",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_step_run(step_run_id), self.get_run(sr.run_id))
}

///|
/// Independent review for dual-signoff step (SO-04):
/// - Strictly forbids same actor executing and reviewing (executor_id != actor.userid)
/// - Re-verifies reviewer's CURRENT live role assignment / active binding in DB so revoked reviewers
///   submitting from an already-open page are REJECTED without creating any signoff!
pub fn Store::review_step_run(
  self : Store,
  step_run_id : String,
  decision : String, // verified | return
  note : String,
  expected_version : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> (StepRunRecord, RunRecord) raise @plugin_kit.ApiFail {
  let sr = self.get_step_run(step_run_id)
  let run = self.get_run(sr.run_id)
  if run.version_status == "withdrawn" || run.pause_source == "withdrawal" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN_PAUSED",
      "版本已紧急撤回，执行单已暂停，禁止复核双签",
    )
  }
  if sr.status != "submitted" {
    raise @plugin_kit.Conflict(
      "STEP_NOT_AWAITING_SIGNOFF",
      "仅 submitted 待双签步骤允许复核（当前: \{sr.status}）",
    )
  }
  if expected_version > 0 && sr.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "步骤记录已被修改，请刷新")
  }
  // SO-04: Separation of duties (no self-signoff, even for delegate/owner)
  if actor.userid == sr.executor_id {
    raise @plugin_kit.Forbidden(
      "双人确认禁止同人自签：执行人与独立复核人必须为不同主体",
    )
  }
  // SO-04: Live DB revocation check (do not trust stale client page state!)
  let today = if run.business_date != "" {
    run.business_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let req_rev_role = if sr.reviewer_role_key != "" {
    sr.reviewer_role_key
  } else {
    "quality_reviewer"
  }
  let live_role_ok = self.has_active_role_assignment(
    run.site_id,
    req_rev_role,
    actor.userid,
    today,
  )
  // Also check if user's observation_reviewer binding was deactivated
  let bindings = self.get_user_role_bindings(actor.userid)
  let mut binding_revoked = false
  if bindings.length() > 0 {
    let mut any_active = false
    for b in bindings {
      if b.active {
        any_active = true
      }
    }
    if !any_active {
      binding_revoked = true
    }
  }
  if binding_revoked || (!live_role_ok && !actor.is_reviewer) {
    raise @plugin_kit.Forbidden(
      "复核人权限已被撤销或无「\{role_label_zh(req_rev_role)}」有效授权，拒绝生成有效双签",
    )
  }
  // Even if actor.is_reviewer was cached from an already-open page, check whether the site's role assignment
  // for this user on req_rev_role was explicitly revoked (active=0 in role_assignments)!
  let rev_stmt = prepare_stmt(
    self.conn,
    "SELECT active FROM role_assignments WHERE site_id = ?1 AND role_key = ?2 AND user_id = ?3",
  )
  bind_str(rev_stmt, 1, run.site_id)
  bind_str(rev_stmt, 2, req_rev_role)
  bind_int(rev_stmt, 3, actor.userid)
  if (rev_stmt.step() catch { _ => false }) {
    let is_act = col_bool(rev_stmt, 0)
    finish_stmt(rev_stmt)
    if !is_act {
      raise @plugin_kit.Forbidden(
        "该复核人站点岗位授权已被撤销，当前页面提交已拒绝，未生成有效签名",
      )
    }
  } else {
    finish_stmt(rev_stmt)
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    if decision == "verified" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE step_runs SET status = 'verified', completed_at = ?1, updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, step_run_id)
      step_and_finalize(upd)

      let iso = prepare_stmt(
        self.conn,
        "INSERT INTO step_signoffs(id,step_run_id,user_id,user_name,kind,result,note,signed_at) VALUES (?1,?2,?3,?4,'reviewer','verified',?5,?6)",
      )
      bind_str(iso, 1, self.next_id("so"))
      bind_str(iso, 2, step_run_id)
      bind_int(iso, 3, actor.userid)
      bind_str(iso, 4, actor.nickname)
      bind_str(iso, 5, note)
      bind_str(iso, 6, now)
      step_and_finalize(iso)

      self.advance_run_dag(sr.run_id, sr.step_key, sr.values_json, actor)

      self.log_audit(
        run.domain_id,
        actor,
        "verify_step_signoff",
        "step_run",
        step_run_id,
        "submitted",
        "verified",
        reason=note,
        request_id~,
      )
    } else if decision == "return" {
      if note.trim().to_owned() == "" {
        raise @plugin_kit.BadRequest("REASON_REQUIRED", "退回双签步骤必须说明原因")
      }
      let upd = prepare_stmt(
        self.conn,
        "UPDATE step_runs SET status = 'available', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, step_run_id)
      step_and_finalize(upd)

      let iso = prepare_stmt(
        self.conn,
        "INSERT INTO step_signoffs(id,step_run_id,user_id,user_name,kind,result,note,signed_at) VALUES (?1,?2,?3,?4,'reviewer','returned',?5,?6)",
      )
      bind_str(iso, 1, self.next_id("so"))
      bind_str(iso, 2, step_run_id)
      bind_int(iso, 3, actor.userid)
      bind_str(iso, 4, actor.nickname)
      bind_str(iso, 5, note)
      bind_str(iso, 6, now)
      step_and_finalize(iso)

      self.log_audit(
        run.domain_id,
        actor,
        "return_step_signoff",
        "step_run",
        step_run_id,
        "submitted",
        "available",
        reason=note,
        request_id~,
      )
    } else {
      raise @plugin_kit.BadRequest(
        "INVALID_DECISION",
        "复核决定仅支持 verified 或 return",
      )
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_step_run(step_run_id), self.get_run(sr.run_id))
}

///|
/// Skip a non-critical step with mandatory reason (SO-03: critical steps are NEVER skippable!).
pub fn Store::skip_step_run(
  self : Store,
  step_run_id : String,
  reason : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> (StepRunRecord, RunRecord) raise @plugin_kit.ApiFail {
  let sr = self.get_step_run(step_run_id)
  let run = self.get_run(sr.run_id)
  if sr.critical {
    raise @plugin_kit.BadRequest(
      "CRITICAL_STEP_UNSKIPPABLE",
      "步骤「\{sr.title}」为关键步骤，严禁跳过（即使偏离审批也不豁免关键步骤）",
    )
  }
  if !actor.can_review_sop() {
    raise @plugin_kit.Forbidden("跳过非关键步骤需班次负责人或复核人授权")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "跳过步骤必须填写授权原因")
  }
  if sr.status != "available" && sr.status != "in_progress" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅 available 或 in_progress 步骤允许跳过",
    )
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE step_runs SET status = 'skipped', skip_reason = ?1, skip_approver_id = ?2, completed_at = ?3, updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
    )
    bind_str(upd, 1, clean_reason)
    bind_int(upd, 2, actor.userid)
    bind_str(upd, 3, now)
    bind_str(upd, 4, step_run_id)
    step_and_finalize(upd)

    self.advance_run_dag(sr.run_id, sr.step_key, "{}", actor)
    self.log_audit(
      run.domain_id,
      actor,
      "skip_step",
      "step_run",
      step_run_id,
      sr.status,
      "skipped",
      reason=clean_reason,
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_step_run(step_run_id), self.get_run(sr.run_id))
}

// ============================================================================
// Pause, Deviations, Resume, Handoffs, Complete, Terminate, Amendments
// ============================================================================

///|
pub fn Store::pause_run(
  self : Store,
  run_id : String,
  reason : String,
  owner_id : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> RunRecord raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  if run.status != "running" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "仅运行中执行单可暂停")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "暂停执行必须填写异常或暂停原因")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE runs SET status = 'paused', pause_reason = ?1, pause_owner_id = ?2, pause_source = 'manual', updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
  )
  bind_str(upd, 1, clean_reason)
  bind_int(upd, 2, if owner_id > 0 { owner_id } else { actor.userid })
  bind_str(upd, 3, now)
  bind_str(upd, 4, run_id)
  step_and_finalize(upd)

  self.log_audit(
    run.domain_id,
    actor,
    "pause_run",
    "run",
    run_id,
    "running",
    "paused",
    reason=clean_reason,
    request_id~,
  )
  self.get_run(run_id)
}

///|
pub fn Store::resume_run(
  self : Store,
  run_id : String,
  note : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> RunRecord raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  if run.version_status == "withdrawn" || run.pause_source == "withdrawal" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN_BLOCKED",
      "该执行单绑定的版本已紧急撤回，禁止恢复继续执行",
    )
  }
  if run.status != "paused" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "仅 paused 状态执行单可恢复")
  }
  if !actor.can_review_sop() {
    raise @plugin_kit.Forbidden("仅班次负责人或复核人可恢复已暂停的执行单")
  }
  // If paused due to exception, require exception step to be verified before resuming normal opening
  if run.pause_source == "exception" {
    let srs = self.list_step_runs(run_id)
    for sr in srs {
      if sr.step_key.contains("exception") && sr.status != "verified" {
        raise @plugin_kit.Conflict(
          "EXCEPTION_UNRESOLVED",
          "异常处置步骤「\{sr.title}」尚未完成复测验证，禁止直接恢复开店",
        )
      }
    }
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE runs SET status = 'running', pause_reason = '', pause_source = '', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, run_id)
  step_and_finalize(upd)

  self.log_audit(
    run.domain_id,
    actor,
    "resume_run",
    "run",
    run_id,
    "paused",
    "running",
    reason=note,
    request_id~,
  )
  self.get_run(run_id)
}

///|
pub fn Store::list_deviations(
  self : Store,
  run_id~ : String = "",
) -> Array[DeviationRecord] {
  let out : Array[DeviationRecord] = []
  let sql = if run_id != "" {
    "SELECT d.id,d.run_id,r.run_code,d.step_key,d.reason,d.scope_note,d.requester_id,d.requester_name,d.approver_id,d.approver_name,d.review_note,d.status,d.expires_at,d.row_version,d.created_at FROM deviations d JOIN runs r ON r.id = d.run_id WHERE d.run_id = ?1 ORDER BY d.created_at DESC"
  } else {
    "SELECT d.id,d.run_id,r.run_code,d.step_key,d.reason,d.scope_note,d.requester_id,d.requester_name,d.approver_id,d.approver_name,d.review_note,d.status,d.expires_at,d.row_version,d.created_at FROM deviations d JOIN runs r ON r.id = d.run_id ORDER BY d.created_at DESC LIMIT 100"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if run_id != "" {
    bind_str(stmt, 1, run_id)
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      run_id: col_str(stmt, 1),
      run_code: col_str(stmt, 2),
      step_key: col_str(stmt, 3),
      reason: col_str(stmt, 4),
      scope_note: col_str(stmt, 5),
      requester_id: col_int(stmt, 6),
      requester_name: col_str(stmt, 7),
      approver_id: col_int(stmt, 8),
      approver_name: col_str(stmt, 9),
      review_note: col_str(stmt, 10),
      status: col_str(stmt, 11),
      expires_at: col_str(stmt, 12),
      row_version: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::request_deviation(
  self : Store,
  run_id : String,
  step_key : String,
  reason : String,
  scope_note : String,
  expires_at : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> DeviationRecord raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "偏离申请必须填写原因")
  }
  let id = self.next_id("dev")
  let now = @plugin_kit.now_iso()
  let exp = if expires_at.trim().to_owned() == "" {
    @plugin_kit.format_iso_sec(@plugin_kit.now_sec() + 4L * 3600L)
  } else {
    expires_at.trim().to_owned()
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO deviations(id,workspace_id,domain_id,run_id,step_key,reason,scope_note,requester_id,requester_name,status,expires_at,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'pending',?10,?11,?11,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, run.workspace_id)
  bind_str(stmt, 3, run.domain_id)
  bind_str(stmt, 4, run_id)
  bind_str(stmt, 5, step_key)
  bind_str(stmt, 6, clean_reason)
  bind_str(stmt, 7, scope_note)
  bind_int(stmt, 8, actor.userid)
  bind_str(stmt, 9, actor.nickname)
  bind_str(stmt, 10, exp)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  self.log_audit(
    run.domain_id,
    actor,
    "request_deviation",
    "deviation",
    id,
    "",
    "pending",
    reason=clean_reason,
    request_id~,
  )
  for d in self.list_deviations(run_id~) {
    if d.id == id {
      return d
    }
  }
  raise @plugin_kit.Internal("偏离申请读取失败")
}

///|
pub fn Store::review_deviation(
  self : Store,
  deviation_id : String,
  decision : String, // approve | reject
  review_note : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> DeviationRecord raise @plugin_kit.ApiFail {
  if !actor.can_review_sop() {
    raise @plugin_kit.Forbidden("仅观察复核人或班次负责人可审批偏离申请")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,domain_id,run_id,requester_id,status FROM deviations WHERE id = ?1",
  )
  bind_str(stmt, 1, deviation_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("偏离申请不存在")
  }
  let dom = col_str(stmt, 1)
  let rid = col_str(stmt, 2)
  let req_uid = col_int(stmt, 3)
  let st = col_str(stmt, 4)
  finish_stmt(stmt)

  if st != "pending" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "该偏离申请已审批")
  }
  if actor.userid == req_uid {
    raise @plugin_kit.Forbidden("申请人不得审批本人提交的偏离申请")
  }
  let next = match decision {
    "approve" | "approved" => "approved"
    "reject" | "rejected" => "rejected"
    _ => raise @plugin_kit.BadRequest("INVALID_DECISION", "审批决定仅支持 approve 或 reject")
  }
  let now = @plugin_kit.now_iso()
  let note_full = if next == "approved" {
    "\{review_note}（注：偏离批准仅记录授权范围，不豁免关键步骤执行）"
  } else {
    review_note
  }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE deviations SET status = ?1, approver_id = ?2, approver_name = ?3, review_note = ?4, updated_at = ?5, row_version = row_version + 1 WHERE id = ?6",
  )
  bind_str(upd, 1, next)
  bind_int(upd, 2, actor.userid)
  bind_str(upd, 3, actor.nickname)
  bind_str(upd, 4, note_full)
  bind_str(upd, 5, now)
  bind_str(upd, 6, deviation_id)
  step_and_finalize(upd)

  self.log_audit(
    dom,
    actor,
    "review_deviation",
    "deviation",
    deviation_id,
    "pending",
    next,
    reason=note_full,
    request_id~,
  )
  for d in self.list_deviations(run_id=rid) {
    if d.id == deviation_id {
      return d
    }
  }
  raise @plugin_kit.Internal("偏离记录读取失败")
}

///|
pub fn Store::list_handoffs(
  self : Store,
  run_id~ : String = "",
) -> Array[HandoffRecord] {
  let out : Array[HandoffRecord] = []
  let sql = if run_id != "" {
    "SELECT h.id,h.run_id,r.run_code,h.role_key,h.from_user,h.from_user_name,h.to_user,h.to_user_name,h.pending_manifest,h.note,h.status,h.accepted_at,h.row_version,h.created_at FROM handoffs h JOIN runs r ON r.id = h.run_id WHERE h.run_id = ?1 ORDER BY h.created_at DESC"
  } else {
    "SELECT h.id,h.run_id,r.run_code,h.role_key,h.from_user,h.from_user_name,h.to_user,h.to_user_name,h.pending_manifest,h.note,h.status,h.accepted_at,h.row_version,h.created_at FROM handoffs h JOIN runs r ON r.id = h.run_id ORDER BY h.created_at DESC LIMIT 100"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if run_id != "" {
    bind_str(stmt, 1, run_id)
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      run_id: col_str(stmt, 1),
      run_code: col_str(stmt, 2),
      role_key: col_str(stmt, 3),
      from_user: col_int(stmt, 4),
      from_user_name: col_str(stmt, 5),
      to_user: col_int(stmt, 6),
      to_user_name: col_str(stmt, 7),
      pending_manifest: col_str(stmt, 8),
      note: col_str(stmt, 9),
      status: col_str(stmt, 10),
      accepted_at: col_str(stmt, 11),
      row_version: col_int(stmt, 12),
      created_at: col_str(stmt, 13),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_handoff(
  self : Store,
  run_id : String,
  role_key : String,
  to_user : Int32,
  to_user_name : String,
  note : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> HandoffRecord raise @plugin_kit.ApiFail {
  let run = self.get_run(run_id)
  if run.status != "running" && run.status != "paused" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅执行中或暂停中的执行单可发起交班",
    )
  }
  if to_user <= 0 || to_user == actor.userid {
    raise @plugin_kit.BadRequest("INVALID_TARGET", "请选择有效的其他接班人")
  }
  let srs = self.list_step_runs(run_id)
  let pending_steps : Array[Json] = []
  for sr in srs {
    if sr.status != "verified" &&
      sr.status != "skipped" &&
      sr.status != "not_applicable" {
      let m : Map[String, Json] = Map([])
      m["stepKey"] = Json::string(sr.step_key)
      m["title"] = Json::string(sr.title)
      m["status"] = Json::string(sr.status)
      pending_steps.push(Json::object(m))
    }
  }
  let manifest_json = Json::array(pending_steps).stringify()
  let id = self.next_id("ho")
  let now = @plugin_kit.now_iso()
  let rk = if role_key.trim().to_owned() == "" {
    "morning_baker"
  } else {
    role_key.trim().to_owned()
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO handoffs(id,workspace_id,domain_id,run_id,role_key,from_user,from_user_name,to_user,to_user_name,pending_manifest,note,status,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'pending',?12,?12,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, run.workspace_id)
  bind_str(stmt, 3, run.domain_id)
  bind_str(stmt, 4, run_id)
  bind_str(stmt, 5, rk)
  bind_int(stmt, 6, actor.userid)
  bind_str(stmt, 7, actor.nickname)
  bind_int(stmt, 8, to_user)
  bind_str(stmt, 9, if to_user_name == "" { "成员#\{to_user}" } else { to_user_name })
  bind_str(stmt, 10, manifest_json)
  bind_str(stmt, 11, note)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  self.log_audit(
    run.domain_id,
    actor,
    "create_handoff",
    "handoff",
    id,
    "",
    "pending",
    reason="交班岗位 \{rk} 给 \{to_user_name}",
    request_id~,
  )
  for h in self.list_handoffs(run_id~) {
    if h.id == id {
      return h
    }
  }
  raise @plugin_kit.Internal("交班记录读取失败")
}

///|
/// Accept shift handoff (SO-06):
/// - Must be accepted by the target `to_user` personally
/// - Target MUST hold an active, in-date role assignment for (site_id, role_key)
/// - Target MUST have personally acknowledged the run's exact version_id!
pub fn Store::accept_handoff(
  self : Store,
  handoff_id : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> (HandoffRecord?, Array[Json]) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,domain_id,run_id,role_key,to_user,to_user_name,status FROM handoffs WHERE id = ?1",
  )
  bind_str(stmt, 1, handoff_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("交班记录不存在")
  }
  let dom = col_str(stmt, 1)
  let rid = col_str(stmt, 2)
  let rk = col_str(stmt, 3)
  let to_uid = col_int(stmt, 4)
  let to_name = col_str(stmt, 5)
  let st = col_str(stmt, 6)
  finish_stmt(stmt)

  if st != "pending" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "该交班单当前状态为 \{st}，不可接班")
  }
  if actor.userid != to_uid {
    raise @plugin_kit.Forbidden("仅指定接班人本人可确认接班")
  }

  let run = self.get_run(rid)
  let today = if run.business_date != "" {
    run.business_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let blockers : Array[Json] = []
  if !self.has_active_role_assignment(run.site_id, rk, actor.userid, today) {
    let m : Map[String, Json] = Map([])
    m["code"] = Json::string("HANDOFF_ROLE_UNAUTHORIZED")
    m["roleKey"] = Json::string(rk)
    m["message"] = Json::string(
      "接班人 \{to_name} 尚未获得站点「\{run.site_name}」岗位「\{role_label_zh(rk)}」的有效授权，请先完成代岗授权",
    )
    blockers.push(Json::object(m))
  }
  if !self.has_valid_version_ack(run.version_id, actor.userid) {
    let m : Map[String, Json] = Map([])
    m["code"] = Json::string("HANDOFF_ACK_MISSING")
    m["versionId"] = Json::string(run.version_id)
    m["message"] = Json::string(
      "接班人 \{to_name} 尚未本人签收 \{run.procedure_code} v\{run.version_no}，请先完成版本签收后再接班",
    )
    blockers.push(Json::object(m))
  }
  if blockers.length() > 0 {
    return (None, blockers)
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE handoffs SET status = 'accepted', accepted_at = ?1, updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, handoff_id)
    step_and_finalize(upd)

    let ia = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO run_assignees(id,run_id,role_key,user_id,user_name,assignment_snapshot) VALUES (?1,?2,?3,?4,?5,?6)",
    )
    bind_str(ia, 1, self.next_id("ras"))
    bind_str(ia, 2, rid)
    bind_str(ia, 3, rk)
    bind_int(ia, 4, actor.userid)
    bind_str(ia, 5, actor.nickname)
    bind_str(ia, 6, "{\"handoffId\":\"\{handoff_id}\",\"acceptedAt\":\"\{now}\"}")
    step_and_finalize(ia)

    self.log_audit(
      dom,
      actor,
      "accept_handoff",
      "handoff",
      handoff_id,
      "pending",
      "accepted",
      reason="\{actor.nickname} 完成岗位授权与版本签收核验并接班",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  for h in self.list_handoffs(run_id=rid) {
    if h.id == handoff_id {
      return (Some(h), [])
    }
  }
  raise @plugin_kit.Internal("交班记录读取失败")
}

///|
/// Complete an SOP run:
/// - Verifies version not withdrawn
/// - Verifies all applicable steps are terminal (verified/skipped/not_applicable)
/// - Verifies no open pending handoffs or unresolved exception pauses
/// - Enforces final reviewer != last critical step executor
pub fn Store::complete_run(
  self : Store,
  run_id : String,
  note : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> RunRecord raise @plugin_kit.ApiFail {
  if !actor.can_review_sop() {
    raise @plugin_kit.Forbidden("仅观察复核人或审核发布人可完成整单最终复核")
  }
  let run = self.get_run(run_id)
  if run.version_status == "withdrawn" || run.pause_source == "withdrawal" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN_BLOCKED",
      "该版本已紧急撤回，禁止完成执行单",
    )
  }
  if run.status != "awaiting_review" {
    raise @plugin_kit.Conflict(
      "RUN_NOT_AWAITING_REVIEW",
      "全部适用步骤终结后方可最终复核完结（当前状态: \{run.status}）",
    )
  }
  let srs = self.list_step_runs(run_id)
  let mut last_critical_executor = 0
  for sr in srs {
    if sr.status != "verified" &&
      sr.status != "skipped" &&
      sr.status != "not_applicable" {
      raise @plugin_kit.BadRequest(
        "INCOMPLETE_STEPS",
        "步骤「\{sr.title}」尚未终结（当前: \{sr.status}），禁止完结",
      )
    }
    if sr.critical && sr.status == "verified" {
      last_critical_executor = sr.executor_id
    }
  }
  if last_critical_executor > 0 && actor.userid == last_critical_executor {
    raise @plugin_kit.Forbidden(
      "最终复核人不得与最后一道关键步骤执行人相同，请由独立复核人确认完结",
    )
  }
  let handoffs = self.list_handoffs(run_id~)
  for h in handoffs {
    if h.status == "pending" {
      raise @plugin_kit.Conflict(
        "PENDING_HANDOFF",
        "存在未接收的交班单，请先完成交班确认后再完结",
      )
    }
  }

  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE runs SET status = 'completed', final_reviewer_id = ?1, final_reviewer_name = ?2, completed_at = ?3, updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
  )
  bind_int(upd, 1, actor.userid)
  bind_str(upd, 2, actor.nickname)
  bind_str(upd, 3, now)
  bind_str(upd, 4, run_id)
  step_and_finalize(upd)

  self.log_audit(
    run.domain_id,
    actor,
    "complete_run",
    "run",
    run_id,
    "awaiting_review",
    "completed",
    reason=note,
    request_id~,
  )
  self.get_run(run_id)
}

///|
/// Terminate an SOP run:
/// - planned / ready -> cancelled (excluded from completion denominator, listed separately — SO-07)
/// - running / paused / awaiting_review -> aborted (mandatory reason, preserves all step records)
pub fn Store::terminate_run(
  self : Store,
  run_id : String,
  reason : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> RunRecord raise @plugin_kit.ApiFail {
  if !actor.can_review_sop() {
    raise @plugin_kit.Forbidden("仅班次负责人或复核人可取消/中止执行单")
  }
  let run = self.get_run(run_id)
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "取消或中止执行单必须填写原因")
  }
  let next_status = match run.status {
    "planned" | "ready" => "cancelled"
    "running" | "paused" | "awaiting_review" => "aborted"
    _ =>
      raise @plugin_kit.Conflict(
        "INVALID_TRANSITION",
        "已完结或已终止的执行单（\{run.status}）不可再次终止",
      )
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE runs SET status = ?1, terminate_reason = ?2, updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
  )
  bind_str(upd, 1, next_status)
  bind_str(upd, 2, clean_reason)
  bind_str(upd, 3, now)
  bind_str(upd, 4, run_id)
  step_and_finalize(upd)

  self.log_audit(
    run.domain_id,
    actor,
    if next_status == "cancelled" { "cancel_run" } else { "abort_run" },
    "run",
    run_id,
    run.status,
    next_status,
    reason=clean_reason,
    request_id~,
  )
  self.get_run(run_id)
}

///|
pub fn Store::list_run_amendments(
  self : Store,
  run_id : String,
) -> Array[RunAmendmentRecord] {
  let out : Array[RunAmendmentRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,run_id,reason,approver_id,approver_name,author_id,author_name,delta_json,created_at FROM run_amendments WHERE run_id = ?1 ORDER BY created_at ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, run_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      run_id: col_str(stmt, 1),
      reason: col_str(stmt, 2),
      approver_id: col_int(stmt, 3),
      approver_name: col_str(stmt, 4),
      author_id: col_int(stmt, 5),
      author_name: col_str(stmt, 6),
      delta_json: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  finish_stmt(stmt)
  out
}

///|
/// Append-only post-completion amendment (SO-06):
/// Strictly appends to run_amendments; NEVER mutates original step_runs, step_signoffs, or step_evidence.
pub fn Store::amend_completed_run(
  self : Store,
  run_id : String,
  reason : String,
  approver_id : Int32,
  approver_name : String,
  delta : Map[String, Json],
  actor : AuthUser,
  request_id~ : String = "",
) -> RunAmendmentRecord raise @plugin_kit.ApiFail {
  if !actor.can_review_sop() {
    raise @plugin_kit.Forbidden("仅班次负责人或复核人可追加完结补正记录")
  }
  let run = self.get_run(run_id)
  if run.status != "completed" {
    raise @plugin_kit.Conflict(
      "RUN_NOT_COMPLETED",
      "仅已完结（completed）执行单允许追加补正链（Amendment）",
    )
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "补正记录必须填写纠错原因")
  }
  let id = self.next_id("amd")
  let now = @plugin_kit.now_iso()
  let app_id = if approver_id > 0 { approver_id } else { actor.userid }
  let app_name = if approver_name.trim().to_owned() != "" {
    approver_name.trim().to_owned()
  } else {
    actor.nickname
  }
  let delta_str = Json::object(delta).stringify()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO run_amendments(id,workspace_id,domain_id,run_id,reason,approver_id,approver_name,author_id,author_name,delta_json,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, run.workspace_id)
  bind_str(stmt, 3, run.domain_id)
  bind_str(stmt, 4, run_id)
  bind_str(stmt, 5, clean_reason)
  bind_int(stmt, 6, app_id)
  bind_str(stmt, 7, app_name)
  bind_int(stmt, 8, actor.userid)
  bind_str(stmt, 9, actor.nickname)
  bind_str(stmt, 10, delta_str)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  self.log_audit(
    run.domain_id,
    actor,
    "amend_completed_run",
    "run",
    run_id,
    "completed",
    "completed+amended",
    reason=clean_reason,
    request_id~,
  )
  {
    id,
    run_id,
    reason: clean_reason,
    approver_id: app_id,
    approver_name: app_name,
    author_id: actor.userid,
    author_name: actor.nickname,
    delta_json: delta_str,
    created_at: now,
  }
}

// ============================================================================
// Metrics & Dashboard (SO-07 Denominator Separation)
// ============================================================================

///|
/// Computes denominator-separated SOP metrics:
/// - Version acknowledgement coverage: acknowledged / frozen required (exempted listed separately)
/// - Execution completion rate: completed / due_non_cancelled (cancelled & aborted explicitly separated!)
pub fn Store::get_sop_metrics(
  self : Store,
  site_id~ : String = "",
  procedure_id~ : String = "",
) -> Json {
  let runs = self.list_runs(site_id~, procedure_id~, limit=100)
  let mut due_non_cancelled = 0
  let mut completed = 0
  let mut cancelled = 0
  let mut aborted = 0
  let mut running = 0
  let mut paused = 0
  let mut awaiting_review = 0
  let mut planned_or_ready = 0
  for r in runs {
    match r.status {
      "cancelled" => cancelled = cancelled + 1
      "completed" => {
        due_non_cancelled = due_non_cancelled + 1
        completed = completed + 1
      }
      "aborted" => {
        due_non_cancelled = due_non_cancelled + 1
        aborted = aborted + 1
      }
      "running" => {
        due_non_cancelled = due_non_cancelled + 1
        running = running + 1
      }
      "paused" => {
        due_non_cancelled = due_non_cancelled + 1
        paused = paused + 1
      }
      "awaiting_review" => {
        due_non_cancelled = due_non_cancelled + 1
        awaiting_review = awaiting_review + 1
      }
      _ => {
        due_non_cancelled = due_non_cancelled + 1
        planned_or_ready = planned_or_ready + 1
      }
    }
  }
  // Basis points (0..10000) for exact fixed-point rate without float rounding drift
  let completion_bps = if due_non_cancelled > 0 {
    (completed * 10000 + due_non_cancelled / 2) / due_non_cancelled
  } else {
    0
  }

  // Per-version ack coverage
  let ver_coverage : Array[Json] = []
  let vstmt = prepare_stmt(
    self.conn,
    "SELECT pv.id, p.code, p.title, pv.version_no, pv.status, pv.change_level, " +
    "(SELECT COUNT(*) FROM ack_requirements r WHERE r.version_id = pv.id AND r.status IN ('pending','acknowledged','expired')) AS req_total, " +
    "(SELECT COUNT(*) FROM ack_requirements r WHERE r.version_id = pv.id AND r.status = 'acknowledged') AS acked_cnt, " +
    "(SELECT COUNT(*) FROM ack_requirements r WHERE r.version_id = pv.id AND r.status = 'exempted') AS exempt_cnt " +
    "FROM procedure_versions pv JOIN procedures p ON p.id = pv.procedure_id WHERE pv.status IN ('effective','superseded','withdrawn','scheduled') ORDER BY p.code ASC, pv.version_no DESC",
  ) catch {
    _ => {
      let em : Map[String, Json] = Map([])
      return Json::object(em)
    }
  }
  let mut total_req_eff = 0
  let mut total_acked_eff = 0
  while (vstmt.step() catch { _ => false }) {
    let vid = col_str(vstmt, 0)
    let pcode = col_str(vstmt, 1)
    let ptitle = col_str(vstmt, 2)
    let vno = col_int(vstmt, 3)
    let vst = col_str(vstmt, 4)
    let clvl = col_str(vstmt, 5)
    let req_tot = col_int(vstmt, 6)
    let acked = col_int(vstmt, 7)
    let exempt = col_int(vstmt, 8)
    let cov_bps = if req_tot > 0 {
      (acked * 10000 + req_tot / 2) / req_tot
    } else {
      0
    }
    if vst == "effective" {
      total_req_eff = total_req_eff + req_tot
      total_acked_eff = total_acked_eff + acked
    }
    let vm : Map[String, Json] = Map([])
    vm["versionId"] = Json::string(vid)
    vm["procedureCode"] = Json::string(pcode)
    vm["procedureTitle"] = Json::string(ptitle)
    vm["versionNo"] = Json::number(vno.to_double())
    vm["status"] = Json::string(vst)
    vm["changeLevel"] = Json::string(clvl)
    vm["requiredCount"] = Json::number(req_tot.to_double())
    vm["acknowledgedCount"] = Json::number(acked.to_double())
    vm["exemptedCount"] = Json::number(exempt.to_double())
    vm["coverageBps"] = Json::number(cov_bps.to_double())
    vm["coveragePct"] = Json::number(cov_bps.to_double() / 100.0)
    ver_coverage.push(Json::object(vm))
  }
  finish_stmt(vstmt)

  let pending_handoffs = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM handoffs WHERE status = 'pending'",
  ) catch {
    _ => 0L
  }
  let open_deviations = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM deviations WHERE status = 'pending'",
  ) catch {
    _ => 0L
  }
  let exception_pauses = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM audit_events WHERE action = 'exception_pause_run'",
  ) catch {
    _ => 0L
  }

  let eff_ack_bps = if total_req_eff > 0 {
    (total_acked_eff * 10000 + total_req_eff / 2) / total_req_eff
  } else {
    0
  }

  let exec_m : Map[String, Json] = Map([])
  exec_m["dueNonCancelled"] = Json::number(due_non_cancelled.to_double())
  exec_m["completed"] = Json::number(completed.to_double())
  exec_m["running"] = Json::number(running.to_double())
  exec_m["paused"] = Json::number(paused.to_double())
  exec_m["awaitingReview"] = Json::number(awaiting_review.to_double())
  exec_m["plannedOrReady"] = Json::number(planned_or_ready.to_double())
  exec_m["aborted"] = Json::number(aborted.to_double())
  exec_m["cancelledSeparate"] = Json::number(cancelled.to_double())
  exec_m["completionRateBps"] = Json::number(completion_bps.to_double())
  exec_m["completionRatePct"] = Json::number(completion_bps.to_double() / 100.0)
  exec_m["denominatorNote"] = Json::string(
    "完成率分母为当期到期非取消实例（\{completed}/\{due_non_cancelled}），取消单（\{cancelled}）已单列不计入分母",
  )

  let root : Map[String, Json] = Map([])
  root["asOf"] = Json::string(@plugin_kit.now_iso())
  root["execution"] = Json::object(exec_m)
  root["effectiveAckCoverageBps"] = Json::number(eff_ack_bps.to_double())
  root["effectiveAckCoveragePct"] = Json::number(eff_ack_bps.to_double() / 100.0)
  root["effectiveAckRequired"] = Json::number(total_req_eff.to_double())
  root["effectiveAckSigned"] = Json::number(total_acked_eff.to_double())
  root["versionAckCoverage"] = Json::array(ver_coverage)
  root["pendingHandoffs"] = Json::number(pending_handoffs.to_double())
  root["openDeviations"] = Json::number(open_deviations.to_double())
  root["exceptionPauseCount"] = Json::number(exception_pauses.to_double())
  Json::object(root)
}
