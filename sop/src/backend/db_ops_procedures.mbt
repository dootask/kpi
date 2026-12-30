///|
/// SOP Procedures, Versions, DAG Steps, Role Assignments, Personal Acknowledgements,
/// Templates, Imports, Exports, Settings, and Draft Deletion operations.

///|
pub fn Store::list_steps_for_version(
  self : Store,
  version_id : String,
) -> Array[StepRecord] {
  let out : Array[StepRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,version_id,step_key,position,title,role_key,reviewer_role_key,instructions,wiki_ref,image_url,critical,form_schema,signoff_mode,expected_minutes FROM steps WHERE version_id = ?1 ORDER BY position ASC, step_key ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, version_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      version_id: col_str(stmt, 1),
      step_key: col_str(stmt, 2),
      position: col_int(stmt, 3),
      title: col_str(stmt, 4),
      role_key: col_str(stmt, 5),
      reviewer_role_key: col_str(stmt, 6),
      instructions: col_str(stmt, 7),
      wiki_ref: col_str(stmt, 8),
      image_url: col_str(stmt, 9),
      critical: col_bool(stmt, 10),
      form_schema: col_str(stmt, 11),
      signoff_mode: col_str(stmt, 12),
      expected_minutes: col_int(stmt, 13),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_edges_for_version(
  self : Store,
  version_id : String,
) -> Array[StepEdgeRecord] {
  let out : Array[StepEdgeRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,version_id,from_key,to_key,condition_json,label FROM step_edges WHERE version_id = ?1 ORDER BY id ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, version_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      version_id: col_str(stmt, 1),
      from_key: col_str(stmt, 2),
      to_key: col_str(stmt, 3),
      condition_json: col_str(stmt, 4),
      label: col_str(stmt, 5),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_procedures(
  self : Store,
  status~ : String = "",
  category~ : String = "",
  keyword~ : String = "",
  limit~ : Int32 = 50,
) -> Array[ProcedureRecord] {
  let out : Array[ProcedureRecord] = []
  let lim = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,workspace_id,domain_id,code,title,category,description,wiki_ref,owner_id,owner_name,status,row_version,created_at,updated_at FROM procedures ORDER BY code ASC LIMIT ?1",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, lim)
  let kw = keyword.trim().to_owned().to_lower()
  while (stmt.step() catch { _ => false }) {
    let pid = col_str(stmt, 0)
    let code = col_str(stmt, 3)
    let title = col_str(stmt, 4)
    let cat = col_str(stmt, 5)
    let st = col_str(stmt, 10)
    if status != "" && status != "all" && st != status {
      continue
    }
    if category != "" && category != "all" && cat != category {
      continue
    }
    if kw != "" &&
      !code.to_lower().contains(kw) &&
      !title.to_lower().contains(kw) &&
      !cat.to_lower().contains(kw) {
      continue
    }
    let (cur_vid, cur_vno) = self.get_effective_version_meta(pid)
    let (lat_vid, lat_vno, lat_vst) = self.get_latest_version_meta(pid)
    out.push({
      id: pid,
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      code,
      title,
      category: cat,
      description: col_str(stmt, 6),
      wiki_ref: col_str(stmt, 7),
      owner_id: col_int(stmt, 8),
      owner_name: col_str(stmt, 9),
      status: st,
      current_version_id: cur_vid,
      current_version_no: cur_vno,
      latest_version_id: lat_vid,
      latest_version_no: lat_vno,
      latest_version_status: lat_vst,
      row_version: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
      updated_at: col_str(stmt, 13),
    })
  }
  finish_stmt(stmt)
  out
}

///|
fn Store::get_effective_version_meta(
  self : Store,
  procedure_id : String,
) -> (String, Int32) {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, version_no FROM procedure_versions WHERE procedure_id = ?1 AND status = 'effective' ORDER BY version_no DESC LIMIT 1",
  ) catch {
    _ => return ("", 0)
  }
  bind_str(stmt, 1, procedure_id)
  let mut out = ("", 0)
  if (stmt.step() catch { _ => false }) {
    out = (col_str(stmt, 0), col_int(stmt, 1))
  }
  finish_stmt(stmt)
  out
}

///|
fn Store::get_latest_version_meta(
  self : Store,
  procedure_id : String,
) -> (String, Int32, String) {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, version_no, status FROM procedure_versions WHERE procedure_id = ?1 ORDER BY version_no DESC LIMIT 1",
  ) catch {
    _ => return ("", 0, "")
  }
  bind_str(stmt, 1, procedure_id)
  let mut out = ("", 0, "")
  if (stmt.step() catch { _ => false }) {
    out = (col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_procedure(
  self : Store,
  id : String,
) -> ProcedureRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,workspace_id,domain_id,code,title,category,description,wiki_ref,owner_id,owner_name,status,row_version,created_at,updated_at FROM procedures WHERE id = ?1",
  )
  bind_str(stmt, 1, id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("未找到指定标准作业")
  }
  let (cur_vid, cur_vno) = self.get_effective_version_meta(id)
  let (lat_vid, lat_vno, lat_vst) = self.get_latest_version_meta(id)
  let rec : ProcedureRecord = {
    id: col_str(stmt, 0),
    workspace_id: col_str(stmt, 1),
    domain_id: col_str(stmt, 2),
    code: col_str(stmt, 3),
    title: col_str(stmt, 4),
    category: col_str(stmt, 5),
    description: col_str(stmt, 6),
    wiki_ref: col_str(stmt, 7),
    owner_id: col_int(stmt, 8),
    owner_name: col_str(stmt, 9),
    status: col_str(stmt, 10),
    current_version_id: cur_vid,
    current_version_no: cur_vno,
    latest_version_id: lat_vid,
    latest_version_no: lat_vno,
    latest_version_status: lat_vst,
    row_version: col_int(stmt, 11),
    created_at: col_str(stmt, 12),
    updated_at: col_str(stmt, 13),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_versions_for_procedure(
  self : Store,
  procedure_id : String,
) -> Array[ProcedureVersionRecord] {
  let out : Array[ProcedureVersionRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT pv.id,pv.workspace_id,pv.domain_id,pv.procedure_id,p.code,p.title,pv.version_no,pv.revision_no,pv.author_id,pv.author_name,pv.reviewer_id,pv.reviewer_name,pv.review_note,pv.change_level,pv.change_summary,pv.requires_reack,pv.effective_at,pv.withdrawn_at,pv.withdraw_reason,pv.replacement_note,pv.status,pv.content_digest,pv.row_version,pv.created_at,pv.updated_at FROM procedure_versions pv JOIN procedures p ON p.id = pv.procedure_id WHERE pv.procedure_id = ?1 ORDER BY pv.version_no DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, procedure_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      procedure_id: col_str(stmt, 3),
      procedure_code: col_str(stmt, 4),
      procedure_title: col_str(stmt, 5),
      version_no: col_int(stmt, 6),
      revision_no: col_int(stmt, 7),
      author_id: col_int(stmt, 8),
      author_name: col_str(stmt, 9),
      reviewer_id: col_int(stmt, 10),
      reviewer_name: col_str(stmt, 11),
      review_note: col_str(stmt, 12),
      change_level: col_str(stmt, 13),
      change_summary: col_str(stmt, 14),
      requires_reack: col_bool(stmt, 15),
      effective_at: col_str(stmt, 16),
      withdrawn_at: col_str(stmt, 17),
      withdraw_reason: col_str(stmt, 18),
      replacement_note: col_str(stmt, 19),
      status: col_str(stmt, 20),
      content_digest: col_str(stmt, 21),
      row_version: col_int(stmt, 22),
      created_at: col_str(stmt, 23),
      updated_at: col_str(stmt, 24),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_procedure_version(
  self : Store,
  version_id : String,
) -> ProcedureVersionRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT pv.id,pv.workspace_id,pv.domain_id,pv.procedure_id,p.code,p.title,pv.version_no,pv.revision_no,pv.author_id,pv.author_name,pv.reviewer_id,pv.reviewer_name,pv.review_note,pv.change_level,pv.change_summary,pv.requires_reack,pv.effective_at,pv.withdrawn_at,pv.withdraw_reason,pv.replacement_note,pv.status,pv.content_digest,pv.row_version,pv.created_at,pv.updated_at FROM procedure_versions pv JOIN procedures p ON p.id = pv.procedure_id WHERE pv.id = ?1",
  )
  bind_str(stmt, 1, version_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("未找到指定作业版本")
  }
  let rec : ProcedureVersionRecord = {
    id: col_str(stmt, 0),
    workspace_id: col_str(stmt, 1),
    domain_id: col_str(stmt, 2),
    procedure_id: col_str(stmt, 3),
    procedure_code: col_str(stmt, 4),
    procedure_title: col_str(stmt, 5),
    version_no: col_int(stmt, 6),
    revision_no: col_int(stmt, 7),
    author_id: col_int(stmt, 8),
    author_name: col_str(stmt, 9),
    reviewer_id: col_int(stmt, 10),
    reviewer_name: col_str(stmt, 11),
    review_note: col_str(stmt, 12),
    change_level: col_str(stmt, 13),
    change_summary: col_str(stmt, 14),
    requires_reack: col_bool(stmt, 15),
    effective_at: col_str(stmt, 16),
    withdrawn_at: col_str(stmt, 17),
    withdraw_reason: col_str(stmt, 18),
    replacement_note: col_str(stmt, 19),
    status: col_str(stmt, 20),
    content_digest: col_str(stmt, 21),
    row_version: col_int(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::create_procedure_draft(
  self : Store,
  code : String,
  title : String,
  category : String,
  description : String,
  wiki_ref : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> (ProcedureRecord, ProcedureVersionRecord) raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权创建标准作业草稿")
  }
  let clean_code = code.trim().to_owned()
  let clean_title = title.trim().to_owned()
  if clean_code == "" || clean_title == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "作业编号与名称不能为空")
  }
  let dup = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM procedures WHERE workspace_id = ?1 AND code = ?2",
  )
  bind_str(dup, 1, actor.workspace_id)
  bind_str(dup, 2, clean_code)
  let mut exists = 0L
  if (dup.step() catch { _ => false }) {
    exists = col_i64(dup, 0)
  }
  finish_stmt(dup)
  if exists > 0L {
    raise @plugin_kit.Conflict("DUPLICATE_CODE", "作业编号 \{clean_code} 已存在")
  }

  let now = @plugin_kit.now_iso()
  let pid = self.next_id("proc")
  let vid = self.next_id("ver")
  let dom = if actor.domain_id == "*" || actor.domain_id == "" {
    DEFAULT_DOMAIN_ID
  } else {
    actor.domain_id
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let ps = prepare_stmt(
      self.conn,
      "INSERT INTO procedures(id,workspace_id,domain_id,code,title,category,description,wiki_ref,owner_id,owner_name,status,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'draft',?11,?11,1)",
    )
    bind_str(ps, 1, pid)
    bind_str(ps, 2, actor.workspace_id)
    bind_str(ps, 3, dom)
    bind_str(ps, 4, clean_code)
    bind_str(ps, 5, clean_title)
    bind_str(
      ps,
      6,
      if category.trim().to_owned() == "" { "门店运营" } else { category.trim().to_owned() },
    )
    bind_str(ps, 7, description)
    bind_str(ps, 8, wiki_ref)
    bind_int(ps, 9, actor.userid)
    bind_str(ps, 10, actor.nickname)
    bind_str(ps, 11, now)
    step_and_finalize(ps)

    let vs = prepare_stmt(
      self.conn,
      "INSERT INTO procedure_versions(id,workspace_id,domain_id,procedure_id,version_no,revision_no,author_id,author_name,change_level,change_summary,requires_reack,status,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,1,1,?5,?6,'initial','初始草稿',1,'draft',?7,?7,1)",
    )
    bind_str(vs, 1, vid)
    bind_str(vs, 2, actor.workspace_id)
    bind_str(vs, 3, dom)
    bind_str(vs, 4, pid)
    bind_int(vs, 5, actor.userid)
    bind_str(vs, 6, actor.nickname)
    bind_str(vs, 7, now)
    step_and_finalize(vs)

    self.log_audit(
      dom,
      actor,
      "create_procedure_draft",
      "procedure",
      pid,
      "",
      "draft",
      reason=clean_title,
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_procedure(pid), self.get_procedure_version(vid))
}

///|
pub fn Store::create_version_draft(
  self : Store,
  procedure_id : String,
  change_level : String,
  change_summary : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> ProcedureVersionRecord raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权创建新版本草稿")
  }
  let proc = self.get_procedure(procedure_id)
  let versions = self.list_versions_for_procedure(procedure_id)
  let mut max_vno = 0
  let mut source_vid = ""
  for v in versions {
    if v.version_no > max_vno {
      max_vno = v.version_no
      source_vid = v.id
    }
    if v.status == "draft" || v.status == "in_review" {
      raise @plugin_kit.Conflict(
        "ACTIVE_DRAFT_EXISTS",
        "该作业已有进行中的草稿或审核版本 v\{v.version_no}，请先处理后再新建版本",
      )
    }
  }
  let next_vno = max_vno + 1
  let lvl = match change_level {
    "minor" | "major" | "initial" => change_level
    _ => "major"
  }
  let vid = self.next_id("ver")
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let vs = prepare_stmt(
      self.conn,
      "INSERT INTO procedure_versions(id,workspace_id,domain_id,procedure_id,version_no,revision_no,author_id,author_name,change_level,change_summary,requires_reack,status,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,1,?6,?7,?8,?9,?10,'draft',?11,?11,1)",
    )
    bind_str(vs, 1, vid)
    bind_str(vs, 2, proc.workspace_id)
    bind_str(vs, 3, proc.domain_id)
    bind_str(vs, 4, procedure_id)
    bind_int(vs, 5, next_vno)
    bind_int(vs, 6, actor.userid)
    bind_str(vs, 7, actor.nickname)
    bind_str(vs, 8, lvl)
    bind_str(vs, 9, change_summary)
    bind_bool(vs, 10, lvl == "major" || lvl == "initial")
    bind_str(vs, 11, now)
    step_and_finalize(vs)

    if source_vid != "" {
      let old_steps = self.list_steps_for_version(source_vid)
      let ins_s = prepare_stmt(
        self.conn,
        "INSERT INTO steps(id,version_id,step_key,position,title,role_key,reviewer_role_key,instructions,wiki_ref,image_url,critical,form_schema,signoff_mode,expected_minutes) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
      )
      for s in old_steps {
        bind_str(ins_s, 1, self.next_id("st"))
        bind_str(ins_s, 2, vid)
        bind_str(ins_s, 3, s.step_key)
        bind_int(ins_s, 4, s.position)
        bind_str(ins_s, 5, s.title)
        bind_str(ins_s, 6, s.role_key)
        bind_str(ins_s, 7, s.reviewer_role_key)
        bind_str(ins_s, 8, s.instructions)
        bind_str(ins_s, 9, s.wiki_ref)
        bind_str(ins_s, 10, s.image_url)
        bind_bool(ins_s, 11, s.critical)
        bind_str(ins_s, 12, s.form_schema)
        bind_str(ins_s, 13, s.signoff_mode)
        bind_int(ins_s, 14, s.expected_minutes)
        let _ = ins_s.step() catch { _ => false }
        ins_s.reset() catch { _ => () }
      }
      finish_stmt(ins_s)

      let old_edges = self.list_edges_for_version(source_vid)
      let ins_e = prepare_stmt(
        self.conn,
        "INSERT INTO step_edges(id,version_id,from_key,to_key,condition_json,label) VALUES (?1,?2,?3,?4,?5,?6)",
      )
      for e in old_edges {
        bind_str(ins_e, 1, self.next_id("ed"))
        bind_str(ins_e, 2, vid)
        bind_str(ins_e, 3, e.from_key)
        bind_str(ins_e, 4, e.to_key)
        bind_str(ins_e, 5, e.condition_json)
        bind_str(ins_e, 6, e.label)
        let _ = ins_e.step() catch { _ => false }
        ins_e.reset() catch { _ => () }
      }
      finish_stmt(ins_e)
    }

    self.log_audit(
      proc.domain_id,
      actor,
      "create_version_draft",
      "procedure_version",
      vid,
      "",
      "draft",
      reason=change_summary,
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  self.get_procedure_version(vid)
}

///|
/// Atomic draft step & edge save with immediate DAG cycle detection (SO-01).
pub fn Store::save_procedure_steps(
  self : Store,
  version_id : String,
  steps : Array[StepInput],
  edges : Array[StepEdgeInput],
  expected_version : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> (ProcedureVersionRecord, DagValidationResult) raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权编辑作业步骤")
  }
  let ver = self.get_procedure_version(version_id)
  if ver.status != "draft" {
    raise @plugin_kit.Conflict(
      "VERSION_IMMUTABLE",
      "仅 draft 草稿版本允许编辑步骤（当前状态: \{ver.status}），生效版本不可覆盖",
    )
  }
  if expected_version > 0 && ver.row_version != expected_version {
    raise @plugin_kit.Conflict(
      "VERSION_CONFLICT",
      "版本已被他人更新，请刷新后重试",
    )
  }
  let val = validate_steps_dag(steps, edges)
  // Cycle errors reject immediately on save (SO-01)
  for err in val.errors {
    if err.code == "CYCLE_DETECTED" ||
      err.code == "DUPLICATE_STEP_KEY" ||
      err.code == "INVALID_EDGE_ENDPOINT" {
      raise @plugin_kit.BadRequest(err.code, err.message)
    }
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let del_e = prepare_stmt(
      self.conn,
      "DELETE FROM step_edges WHERE version_id = ?1",
    )
    bind_str(del_e, 1, version_id)
    step_and_finalize(del_e)

    let del_s = prepare_stmt(
      self.conn,
      "DELETE FROM steps WHERE version_id = ?1",
    )
    bind_str(del_s, 1, version_id)
    step_and_finalize(del_s)

    let ins_s = prepare_stmt(
      self.conn,
      "INSERT INTO steps(id,version_id,step_key,position,title,role_key,reviewer_role_key,instructions,wiki_ref,image_url,critical,form_schema,signoff_mode,expected_minutes) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
    )
    for idx, s in steps {
      bind_str(ins_s, 1, self.next_id("st"))
      bind_str(ins_s, 2, version_id)
      bind_str(ins_s, 3, s.step_key.trim().to_owned())
      bind_int(ins_s, 4, if s.position > 0 { s.position } else { idx + 1 })
      bind_str(ins_s, 5, s.title.trim().to_owned())
      bind_str(ins_s, 6, s.role_key.trim().to_owned())
      bind_str(ins_s, 7, s.reviewer_role_key.trim().to_owned())
      bind_str(ins_s, 8, s.instructions)
      bind_str(ins_s, 9, s.wiki_ref)
      bind_str(ins_s, 10, s.image_url)
      bind_bool(ins_s, 11, s.critical)
      bind_str(
        ins_s,
        12,
        if s.form_schema.trim().to_owned() == "" { "{}" } else { s.form_schema },
      )
      bind_str(ins_s, 13, s.signoff_mode)
      bind_int(ins_s, 14, if s.expected_minutes > 0 { s.expected_minutes } else { 5 })
      let _ = ins_s.step() catch { _ => false }
      ins_s.reset() catch { _ => () }
    }
    finish_stmt(ins_s)

    let ins_e = prepare_stmt(
      self.conn,
      "INSERT INTO step_edges(id,version_id,from_key,to_key,condition_json,label) VALUES (?1,?2,?3,?4,?5,?6)",
    )
    for e in edges {
      bind_str(ins_e, 1, self.next_id("ed"))
      bind_str(ins_e, 2, version_id)
      bind_str(ins_e, 3, e.from_key.trim().to_owned())
      bind_str(ins_e, 4, e.to_key.trim().to_owned())
      bind_str(
        ins_e,
        5,
        if e.condition_json.trim().to_owned() == "" {
          "{\"op\":\"always\"}"
        } else {
          e.condition_json
        },
      )
      bind_str(ins_e, 6, e.label)
      let _ = ins_e.step() catch { _ => false }
      ins_e.reset() catch { _ => () }
    }
    finish_stmt(ins_e)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE procedure_versions SET updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, version_id)
    step_and_finalize(upd)

    self.log_audit(
      ver.domain_id,
      actor,
      "save_procedure_steps",
      "procedure_version",
      version_id,
      "draft",
      "draft",
      reason="保存 \{steps.length()} 个步骤与 \{edges.length()} 条连线",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_procedure_version(version_id), val)
}

///|
pub fn Store::validate_version(
  self : Store,
  version_id : String,
) -> DagValidationResult raise @plugin_kit.ApiFail {
  let _ = self.get_procedure_version(version_id)
  let steps = self.list_steps_for_version(version_id)
  let edges = self.list_edges_for_version(version_id)
  let s_inputs = steps.map(fn(s) {
    {
      step_key: s.step_key,
      position: s.position,
      title: s.title,
      role_key: s.role_key,
      reviewer_role_key: s.reviewer_role_key,
      instructions: s.instructions,
      wiki_ref: s.wiki_ref,
      image_url: s.image_url,
      critical: s.critical,
      form_schema: s.form_schema,
      signoff_mode: s.signoff_mode,
      expected_minutes: s.expected_minutes,
    }
  })
  let e_inputs = edges.map(fn(e) {
    {
      from_key: e.from_key,
      to_key: e.to_key,
      condition_json: e.condition_json,
      label: e.label,
    }
  })
  validate_steps_dag(s_inputs, e_inputs)
}

///|
pub fn Store::submit_procedure_version(
  self : Store,
  version_id : String,
  change_summary : String,
  change_level : String,
  expected_version : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> ProcedureVersionRecord raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权提交版本审核")
  }
  let ver = self.get_procedure_version(version_id)
  if ver.status != "draft" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅 draft 状态版本可提交审核",
    )
  }
  if expected_version > 0 && ver.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "版本已被修改，请刷新")
  }
  let val = self.validate_version(version_id)
  if !val.valid {
    raise @plugin_kit.BadRequest(
      val.errors[0].code,
      "步骤校验未通过：\{val.errors[0].message}",
    )
  }
  let steps = self.list_steps_for_version(version_id)
  let edges = self.list_edges_for_version(version_id)
  let dig = compute_version_digest(
    ver.procedure_code,
    ver.version_no,
    steps,
    edges,
  )
  let lvl = match change_level {
    "initial" | "minor" | "major" => change_level
    _ => ver.change_level
  }
  let summary = if change_summary.trim().to_owned() != "" {
    change_summary.trim().to_owned()
  } else {
    ver.change_summary
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE procedure_versions SET status = 'in_review', change_level = ?1, change_summary = ?2, requires_reack = ?3, content_digest = ?4, updated_at = ?5, row_version = row_version + 1 WHERE id = ?6 AND row_version = ?7",
  )
  bind_str(upd, 1, lvl)
  bind_str(upd, 2, summary)
  bind_bool(upd, 3, lvl == "major" || lvl == "initial")
  bind_str(upd, 4, dig)
  bind_str(upd, 5, now)
  bind_str(upd, 6, version_id)
  bind_int(upd, 7, ver.row_version)
  step_and_finalize(upd)

  self.log_audit(
    ver.domain_id,
    actor,
    "submit_version",
    "procedure_version",
    version_id,
    "draft",
    "in_review",
    reason=summary,
    request_id~,
  )
  self.get_procedure_version(version_id)
}

///|
/// Independent review of procedure version: strictly enforces reviewer != author (SO-01).
pub fn Store::review_procedure_version(
  self : Store,
  version_id : String,
  decision : String, // approve | return
  note : String,
  expected_version : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> ProcedureVersionRecord raise @plugin_kit.ApiFail {
  if !actor.can_publish_sop() {
    raise @plugin_kit.Forbidden("仅版本审核发布人可执行独立审核")
  }
  let ver = self.get_procedure_version(version_id)
  if ver.status != "in_review" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅 in_review 状态版本可审核",
    )
  }
  if expected_version > 0 && ver.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "版本已被修改，请刷新")
  }
  if actor.userid == ver.author_id {
    raise @plugin_kit.Forbidden(
      "审核人与编写作者必须分离，作者本人不得批准自己提交的版本",
    )
  }
  let val = self.validate_version(version_id)
  if decision == "approve" && !val.valid {
    raise @plugin_kit.BadRequest(
      val.errors[0].code,
      "步骤校验未通过，无法批准：\{val.errors[0].message}",
    )
  }
  let now = @plugin_kit.now_iso()
  if decision == "approve" {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE procedure_versions SET status = 'approved', reviewer_id = ?1, reviewer_name = ?2, review_note = ?3, updated_at = ?4, row_version = row_version + 1 WHERE id = ?5",
    )
    bind_int(upd, 1, actor.userid)
    bind_str(upd, 2, actor.nickname)
    bind_str(upd, 3, note)
    bind_str(upd, 4, now)
    bind_str(upd, 5, version_id)
    step_and_finalize(upd)
    self.log_audit(
      ver.domain_id,
      actor,
      "approve_version",
      "procedure_version",
      version_id,
      "in_review",
      "approved",
      reason=note,
      request_id~,
    )
  } else if decision == "return" {
    if note.trim().to_owned() == "" {
      raise @plugin_kit.BadRequest("REASON_REQUIRED", "退回版本必须填写退回原因")
    }
    let upd = prepare_stmt(
      self.conn,
      "UPDATE procedure_versions SET status = 'draft', revision_no = revision_no + 1, reviewer_id = ?1, reviewer_name = ?2, review_note = ?3, updated_at = ?4, row_version = row_version + 1 WHERE id = ?5",
    )
    bind_int(upd, 1, actor.userid)
    bind_str(upd, 2, actor.nickname)
    bind_str(upd, 3, note)
    bind_str(upd, 4, now)
    bind_str(upd, 5, version_id)
    step_and_finalize(upd)
    self.log_audit(
      ver.domain_id,
      actor,
      "return_version",
      "procedure_version",
      version_id,
      "in_review",
      "draft",
      reason=note,
      request_id~,
    )
  } else {
    raise @plugin_kit.BadRequest(
      "INVALID_DECISION",
      "审核决策仅支持 approve 或 return",
    )
  }
  self.get_procedure_version(version_id)
}

///|
/// Publish approved version: freezes digest, supersedes previous effective version,
/// generates ack_requirements for all active site/role assignments (re-ack on major change).
pub fn Store::publish_procedure_version(
  self : Store,
  version_id : String,
  effective_at : String,
  requires_reack : Bool,
  site_ids : Array[String],
  ack_due_at : String,
  expected_version : Int32,
  actor : AuthUser,
  request_id~ : String = "",
) -> (ProcedureVersionRecord, Int32) raise @plugin_kit.ApiFail {
  if !actor.can_publish_sop() {
    raise @plugin_kit.Forbidden("仅版本审核发布人可发布作业版本")
  }
  let ver = self.get_procedure_version(version_id)
  if ver.status != "approved" && ver.status != "scheduled" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "仅已批准（approved）或已排期（scheduled）版本可发布",
    )
  }
  if expected_version > 0 && ver.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "版本已被修改，请刷新")
  }
  let val = self.validate_version(version_id)
  if !val.valid {
    raise @plugin_kit.BadRequest(
      val.errors[0].code,
      "发布前校验未通过：\{val.errors[0].message}",
    )
  }

  let now = @plugin_kit.now_iso()
  let eff = if effective_at.trim().to_owned() == "" {
    now
  } else {
    effective_at.trim().to_owned()
  }
  let target_status = if eff > now { "scheduled" } else { "effective" }
  let force_reack = requires_reack || ver.change_level == "major" ||
    ver.change_level == "initial"
  let due = if ack_due_at.trim().to_owned() == "" {
    @plugin_kit.format_iso_sec(@plugin_kit.now_sec() + 7L * 86400L)
  } else {
    ack_due_at.trim().to_owned()
  }

  let steps = self.list_steps_for_version(version_id)
  let edges = self.list_edges_for_version(version_id)
  let digest = compute_version_digest(
    ver.procedure_code,
    ver.version_no,
    steps,
    edges,
  )

  // Collect distinct role_keys required by this version's steps (executor + reviewer roles)
  let req_roles : Map[String, Bool] = Map([])
  for s in steps {
    if s.role_key != "" {
      req_roles[s.role_key] = true
    }
    if s.reviewer_role_key != "" {
      req_roles[s.reviewer_role_key] = true
    }
  }

  let target_sites = if site_ids.length() > 0 { site_ids } else { ["site-hq"] }
  let mut created_acks = 0

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    if target_status == "effective" {
      // Supersede prior effective versions (active runs stay on their frozen version_id!)
      let sup = prepare_stmt(
        self.conn,
        "UPDATE procedure_versions SET status = 'superseded', updated_at = ?1, row_version = row_version + 1 WHERE procedure_id = ?2 AND status = 'effective' AND id <> ?3",
      )
      bind_str(sup, 1, now)
      bind_str(sup, 2, ver.procedure_id)
      bind_str(sup, 3, version_id)
      step_and_finalize(sup)

      let up_p = prepare_stmt(
        self.conn,
        "UPDATE procedures SET status = 'active', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(up_p, 1, now)
      bind_str(up_p, 2, ver.procedure_id)
      step_and_finalize(up_p)
    }

    let up_v = prepare_stmt(
      self.conn,
      "UPDATE procedure_versions SET status = ?1, effective_at = ?2, requires_reack = ?3, content_digest = ?4, updated_at = ?5, row_version = row_version + 1 WHERE id = ?6",
    )
    bind_str(up_v, 1, target_status)
    bind_str(up_v, 2, eff)
    bind_bool(up_v, 3, force_reack)
    bind_str(up_v, 4, digest)
    bind_str(up_v, 5, now)
    bind_str(up_v, 6, version_id)
    step_and_finalize(up_v)

    if force_reack {
      let assignments = self.list_role_assignments(active_only=true)
      let ins_ack = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO ack_requirements(id,workspace_id,domain_id,version_id,site_id,user_id,user_name,role_key,due_at,status,exempt_reason,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'pending','',?10,?10,1)",
      )
      for a in assignments {
        if !target_sites.contains(a.site_id) {
          continue
        }
        if !req_roles.get(a.role_key).unwrap_or(false) {
          continue
        }
        bind_str(ins_ack, 1, self.next_id("ackreq"))
        bind_str(ins_ack, 2, ver.workspace_id)
        bind_str(ins_ack, 3, ver.domain_id)
        bind_str(ins_ack, 4, version_id)
        bind_str(ins_ack, 5, a.site_id)
        bind_int(ins_ack, 6, a.user_id)
        bind_str(ins_ack, 7, a.user_name)
        bind_str(ins_ack, 8, a.role_key)
        bind_str(ins_ack, 9, due)
        bind_str(ins_ack, 10, now)
        let _ = ins_ack.step() catch { _ => false }
        ins_ack.reset() catch { _ => () }
        created_acks = created_acks + 1
        self.enqueue_outbox(
          ver.domain_id,
          a.user_id,
          "【待签收】\{ver.procedure_code} v\{ver.version_no} 已发布",
          "请核阅变更内容并完成本人岗位签收（截止：\{due}）。",
          link_query="acks",
        )
      }
      finish_stmt(ins_ack)
    }

    self.log_audit(
      ver.domain_id,
      actor,
      "publish_version",
      "procedure_version",
      version_id,
      ver.status,
      target_status,
      reason="发布 v\{ver.version_no}，生成 \{created_acks} 条待签要求",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_procedure_version(version_id), created_acks)
}

///|
/// Emergency withdrawal of an effective/scheduled version (SO-05):
/// - preview_only=true returns impacted active runs without mutating
/// - preview_only=false sets version -> withdrawn AND pauses all running/ready/awaiting_review runs on this version
///   without silently upgrading them to another version.
pub fn Store::withdraw_procedure_version(
  self : Store,
  version_id : String,
  reason : String,
  replacement_note : String,
  preview_only : Bool,
  actor : AuthUser,
  request_id~ : String = "",
) -> (ProcedureVersionRecord, Array[String]) raise @plugin_kit.ApiFail {
  if !actor.can_publish_sop() {
    raise @plugin_kit.Forbidden("仅版本审核发布人可执行紧急撤版")
  }
  let ver = self.get_procedure_version(version_id)
  if ver.status != "effective" &&
    ver.status != "scheduled" &&
    ver.status != "superseded" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "当前状态（\{ver.status}）不可执行紧急撤版",
    )
  }
  let clean_reason = reason.trim().to_owned()
  if !preview_only && clean_reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "紧急撤版必须填写撤回原因")
  }

  let impacted : Array[String] = []
  let q = prepare_stmt(
    self.conn,
    "SELECT id FROM runs WHERE version_id = ?1 AND status IN ('ready','running','awaiting_review')",
  )
  bind_str(q, 1, version_id)
  while (q.step() catch { _ => false }) {
    impacted.push(col_str(q, 0))
  }
  finish_stmt(q)

  if preview_only {
    return (ver, impacted)
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let uv = prepare_stmt(
      self.conn,
      "UPDATE procedure_versions SET status = 'withdrawn', withdrawn_at = ?1, withdraw_reason = ?2, replacement_note = ?3, updated_at = ?1, row_version = row_version + 1 WHERE id = ?4",
    )
    bind_str(uv, 1, now)
    bind_str(uv, 2, clean_reason)
    bind_str(uv, 3, replacement_note)
    bind_str(uv, 4, version_id)
    step_and_finalize(uv)

    let ur = prepare_stmt(
      self.conn,
      "UPDATE runs SET status = 'paused', pause_reason = ?1, pause_owner_id = ?2, pause_source = 'withdrawal', updated_at = ?3, row_version = row_version + 1 WHERE version_id = ?4 AND status IN ('ready','running','awaiting_review')",
    )
    bind_str(
      ur,
      1,
      "【紧急撤版暂停】\{clean_reason}（替代指引：\{replacement_note}）",
    )
    bind_int(ur, 2, actor.userid)
    bind_str(ur, 3, now)
    bind_str(ur, 4, version_id)
    step_and_finalize(ur)

    self.log_audit(
      ver.domain_id,
      actor,
      "withdraw_version",
      "procedure_version",
      version_id,
      ver.status,
      "withdrawn",
      reason="\{clean_reason}; 暂停运行实例数: \{impacted.length()}",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_procedure_version(version_id), impacted)
}

// ============================================================================
// Role Assignments & Personal Acknowledgements (SO-02, SO-04, SO-06)
// ============================================================================

///|
pub fn Store::list_role_assignments(
  self : Store,
  site_id~ : String = "",
  active_only~ : Bool = false,
) -> Array[RoleAssignmentRecord] {
  let out : Array[RoleAssignmentRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ra.id,ra.workspace_id,ra.domain_id,ra.site_id,s.name,ra.role_key,ra.user_id,ra.user_name,ra.valid_from,ra.valid_to,ra.active,ra.is_delegate,ra.created_at FROM role_assignments ra JOIN sites s ON s.id = ra.site_id ORDER BY ra.site_id ASC, ra.role_key ASC, ra.user_id ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    let sid = col_str(stmt, 3)
    let act = col_bool(stmt, 10)
    if site_id != "" && site_id != "all" && sid != site_id {
      continue
    }
    if active_only && !act {
      continue
    }
    let rk = col_str(stmt, 5)
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      site_id: sid,
      site_name: col_str(stmt, 4),
      role_key: rk,
      role_label: role_label_zh(rk),
      user_id: col_int(stmt, 6),
      user_name: col_str(stmt, 7),
      valid_from: col_str(stmt, 8),
      valid_to: col_str(stmt, 9),
      active: act,
      is_delegate: col_bool(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::has_active_role_assignment(
  self : Store,
  site_id : String,
  role_key : String,
  user_id : Int32,
  as_of_date : String,
) -> Bool {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM role_assignments WHERE site_id = ?1 AND role_key = ?2 AND user_id = ?3 AND active = 1 AND valid_from <= ?4 AND valid_to >= ?4",
  ) catch {
    _ => return false
  }
  bind_str(stmt, 1, site_id)
  bind_str(stmt, 2, role_key)
  bind_int(stmt, 3, user_id)
  bind_str(stmt, 4, as_of_date)
  let mut cnt = 0L
  if (stmt.step() catch { _ => false }) {
    cnt = col_i64(stmt, 0)
  }
  finish_stmt(stmt)
  cnt > 0L
}

///|
pub fn Store::has_valid_version_ack(
  self : Store,
  version_id : String,
  user_id : Int32,
  role_key~ : String = "",
) -> Bool {
  let digest = self.get_version_digest(version_id)
  let sql = if role_key != "" {
    "SELECT COUNT(*) FROM acknowledgements a JOIN ack_requirements r ON r.id = a.requirement_id WHERE a.version_id = ?1 AND a.actor_id = ?2 AND r.user_id = ?2 AND r.status = 'acknowledged' AND a.content_digest = ?3 AND r.role_key = ?4"
  } else {
    "SELECT COUNT(*) FROM acknowledgements a JOIN ack_requirements r ON r.id = a.requirement_id WHERE a.version_id = ?1 AND a.actor_id = ?2 AND r.user_id = ?2 AND r.status = 'acknowledged' AND a.content_digest = ?3"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return false }
  bind_str(stmt, 1, version_id)
  bind_int(stmt, 2, user_id)
  bind_str(stmt, 3, digest)
  if role_key != "" {
    bind_str(stmt, 4, role_key)
  }
  let mut cnt = 0L
  if (stmt.step() catch { _ => false }) {
    cnt = col_i64(stmt, 0)
  }
  finish_stmt(stmt)
  cnt > 0L
}

///|
pub fn Store::upsert_role_assignments(
  self : Store,
  items : Array[Map[String, Json]],
  actor : AuthUser,
  request_id~ : String = "",
) -> Array[RoleAssignmentRecord] raise @plugin_kit.ApiFail {
  if !actor.can_manage_roles() {
    raise @plugin_kit.Forbidden("仅系统管理员或流程负责人可维护站点岗位授权")
  }
  let now = @plugin_kit.now_iso()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let default_due = @plugin_kit.format_iso_sec(@plugin_kit.now_sec() + 3L * 86400L)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for it in items {
      let site_id = json_str(it, "siteId", DEFAULT_DOMAIN_ID)
      let role_key = json_str(it, "roleKey", "").trim().to_owned()
      let user_id = json_int(it, "userId", 0)
      let user_name = json_str(it, "userName", "成员#\{user_id}")
      let valid_from = json_str(it, "validFrom", today)
      let valid_to = json_str(it, "validTo", "2027-12-31")
      let active = json_bool(it, "active", true)
      let is_delegate = json_bool(it, "isDelegate", false)
      if role_key == "" || user_id <= 0 {
        raise @plugin_kit.BadRequest(
          "INVALID_ASSIGNMENT",
          "岗位标识与人员 ID 均为必填",
        )
      }
      if valid_from > valid_to {
        raise @plugin_kit.BadRequest(
          "INVALID_VALIDITY",
          "岗位有效期起始日期不得晚于结束日期",
        )
      }
      let stmt = prepare_stmt(
        self.conn,
        "INSERT INTO role_assignments(id,workspace_id,domain_id,site_id,role_key,user_id,user_name,valid_from,valid_to,active,is_delegate,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?12,1) " +
        "ON CONFLICT(workspace_id,site_id,role_key,user_id) DO UPDATE SET user_name=excluded.user_name, valid_from=excluded.valid_from, valid_to=excluded.valid_to, active=excluded.active, is_delegate=excluded.is_delegate, updated_at=excluded.updated_at, row_version=row_version+1",
      )
      bind_str(stmt, 1, self.next_id("ra"))
      bind_str(stmt, 2, actor.workspace_id)
      bind_str(stmt, 3, site_id)
      bind_str(stmt, 4, site_id)
      bind_str(stmt, 5, role_key)
      bind_int(stmt, 6, user_id)
      bind_str(stmt, 7, user_name)
      bind_str(stmt, 8, valid_from)
      bind_str(stmt, 9, valid_to)
      bind_bool(stmt, 10, active)
      bind_bool(stmt, 11, is_delegate)
      bind_str(stmt, 12, now)
      step_and_finalize(stmt)

      // When actively assigning a person (including backup/delegate) to a role, auto-ensure ack requirements exist
      // for currently effective versions that use this role so they can sign before taking over!
      if active {
        let evs = prepare_stmt(
          self.conn,
          "SELECT DISTINCT pv.id FROM procedure_versions pv JOIN steps s ON s.version_id = pv.id WHERE pv.status = 'effective' AND (s.role_key = ?1 OR s.reviewer_role_key = ?1)",
        )
        bind_str(evs, 1, role_key)
        let vers : Array[String] = []
        while (evs.step() catch { _ => false }) {
          vers.push(col_str(evs, 0))
        }
        finish_stmt(evs)
        let ins_req = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO ack_requirements(id,workspace_id,domain_id,version_id,site_id,user_id,user_name,role_key,due_at,status,exempt_reason,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'pending','',?10,?10,1)",
        )
        for vid in vers {
          bind_str(ins_req, 1, self.next_id("ackreq"))
          bind_str(ins_req, 2, actor.workspace_id)
          bind_str(ins_req, 3, site_id)
          bind_str(ins_req, 4, vid)
          bind_str(ins_req, 5, site_id)
          bind_int(ins_req, 6, user_id)
          bind_str(ins_req, 7, user_name)
          bind_str(ins_req, 8, role_key)
          bind_str(ins_req, 9, default_due)
          bind_str(ins_req, 10, now)
          let _ = ins_req.step() catch { _ => false }
          ins_req.reset() catch { _ => () }
        }
        finish_stmt(ins_req)
      }

      self.log_audit(
        site_id,
        actor,
        if active { "grant_role_assignment" } else { "revoke_role_assignment" },
        "role_assignment",
        "\{site_id}:\{role_key}:\{user_id}",
        "",
        if active { "active" } else { "revoked" },
        reason="\{user_name} (\{role_key}) \{valid_from}..\{valid_to}",
        request_id~,
      )
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  self.list_role_assignments()
}

///|
pub fn Store::list_ack_requirements(
  self : Store,
  actor : AuthUser,
  scope~ : String = "mine", // mine | all
  status~ : String = "",
  version_id~ : String = "",
) -> Array[AckRequirementRecord] {
  let out : Array[AckRequirementRecord] = []
  let show_all = scope == "all" && (actor.is_owner || actor.is_publisher || actor.is_admin || actor.is_reviewer)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id,r.workspace_id,r.domain_id,r.version_id,pv.procedure_id,p.code,p.title,pv.version_no,pv.change_level,pv.change_summary,pv.content_digest,r.site_id,s.name,r.user_id,r.user_name,r.role_key,r.due_at,r.status,r.exempt_reason,COALESCE(a.ack_at,''),COALESCE(a.actor_id,0),r.row_version FROM ack_requirements r JOIN procedure_versions pv ON pv.id = r.version_id JOIN procedures p ON p.id = pv.procedure_id JOIN sites s ON s.id = r.site_id LEFT JOIN acknowledgements a ON a.requirement_id = r.id ORDER BY CASE WHEN r.status='pending' THEN 0 ELSE 1 END, r.due_at ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    let uid = col_int(stmt, 13)
    let st = col_str(stmt, 17)
    let vid = col_str(stmt, 3)
    if !show_all && uid != actor.userid {
      continue
    }
    if status != "" && status != "all" && st != status {
      continue
    }
    if version_id != "" && vid != version_id {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      version_id: vid,
      procedure_id: col_str(stmt, 4),
      procedure_code: col_str(stmt, 5),
      procedure_title: col_str(stmt, 6),
      version_no: col_int(stmt, 7),
      change_level: col_str(stmt, 8),
      change_summary: col_str(stmt, 9),
      content_digest: col_str(stmt, 10),
      site_id: col_str(stmt, 11),
      site_name: col_str(stmt, 12),
      user_id: uid,
      user_name: col_str(stmt, 14),
      role_key: col_str(stmt, 15),
      due_at: col_str(stmt, 16),
      status: st,
      exempt_reason: col_str(stmt, 18),
      ack_at: col_str(stmt, 19),
      ack_actor_id: col_int(stmt, 20),
      row_version: col_int(stmt, 21),
    })
  }
  finish_stmt(stmt)
  out
}

///|
/// Personal acknowledgement of an SOP version (SO-02):
/// - Strictly forbids delegation: actor.userid MUST equal req.user_id (even owners/admins cannot click for someone else!)
/// - Binds exact version_id + content_digest
/// - Recomputes any planned runs for this version+site to ready if all mandatory roles are now satisfied!
pub fn Store::acknowledge_requirement(
  self : Store,
  requirement_id : String,
  confirmed_digest : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> AckRequirementRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id,r.workspace_id,r.domain_id,r.version_id,pv.procedure_id,p.code,p.title,pv.version_no,pv.change_level,pv.change_summary,pv.content_digest,r.site_id,s.name,r.user_id,r.user_name,r.role_key,r.due_at,r.status,r.exempt_reason,r.row_version,pv.status FROM ack_requirements r JOIN procedure_versions pv ON pv.id = r.version_id JOIN procedures p ON p.id = pv.procedure_id JOIN sites s ON s.id = r.site_id WHERE r.id = ?1",
  )
  bind_str(stmt, 1, requirement_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("未找到指定版本签收要求")
  }
  let target_uid = col_int(stmt, 13)
  let ver_id = col_str(stmt, 3)
  let ver_digest = col_str(stmt, 10)
  let ver_status = col_str(stmt, 20)
  let cur_status = col_str(stmt, 17)
  let domain_id = col_str(stmt, 2)
  let site_id = col_str(stmt, 11)
  let proc_code = col_str(stmt, 5)
  let ver_no = col_int(stmt, 7)
  finish_stmt(stmt)

  // SO-02: Strict no-delegation invariant!
  if actor.userid != target_uid {
    raise @plugin_kit.Forbidden(
      "版本签收必须由本人亲自确认，严禁店长、管理员或他人代签",
    )
  }
  if ver_status == "withdrawn" {
    raise @plugin_kit.Conflict(
      "VERSION_WITHDRAWN",
      "该版本已紧急撤回，禁止签收",
    )
  }
  if confirmed_digest.trim().to_owned() != "" &&
    confirmed_digest.trim().to_owned() != ver_digest {
    raise @plugin_kit.Conflict(
      "DIGEST_MISMATCH",
      "版本摘要已变化，请重新阅读最新版后再签收",
    )
  }
  if cur_status == "acknowledged" {
    // Idempotent return of already-signed record
    let list = self.list_ack_requirements(actor, scope="mine", version_id=ver_id)
    for item in list {
      if item.id == requirement_id {
        return item
      }
    }
  }
  if cur_status != "pending" {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "当前签收要求状态（\{cur_status}）不可签收",
    )
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO acknowledgements(id,requirement_id,version_id,actor_id,content_digest,ack_at) VALUES (?1,?2,?3,?4,?5,?6)",
    )
    bind_str(ins, 1, self.next_id("ack"))
    bind_str(ins, 2, requirement_id)
    bind_str(ins, 3, ver_id)
    bind_int(ins, 4, actor.userid)
    bind_str(ins, 5, ver_digest)
    bind_str(ins, 6, now)
    step_and_finalize(ins)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE ack_requirements SET status = 'acknowledged', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, requirement_id)
    step_and_finalize(upd)

    self.log_audit(
      domain_id,
      actor,
      "acknowledge_version",
      "ack_requirement",
      requirement_id,
      "pending",
      "acknowledged",
      reason="本人签收 \{proc_code} v\{ver_no} (digest=\{ver_digest})",
      request_id~,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  // Re-evaluate planned runs on this version+site -> ready if all mandatory roles now acked
  self.refresh_planned_runs_readiness(ver_id, site_id) catch { _ => () }

  let list = self.list_ack_requirements(actor, scope="mine", version_id=ver_id)
  for item in list {
    if item.id == requirement_id {
      return item
    }
  }
  raise @plugin_kit.Internal("签收记录读取失败")
}

// ============================================================================
// Templates, Imports, Exports, Settings, Draft Deletion (C5 Common)
// ============================================================================

///|
pub fn Store::list_templates(self : Store) -> Array[TemplateRecord] {
  let out : Array[TemplateRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,code,name,kind,current_version_no,schema_json,created_at FROM templates ORDER BY code ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      kind: col_str(stmt, 3),
      current_version_no: col_int(stmt, 4),
      schema_json: col_str(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_template(
  self : Store,
  code : String,
  name : String,
  kind : String,
  schema_json : String,
  actor : AuthUser,
) -> TemplateRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员可管理导入模板")
  }
  let id = self.next_id("tpl")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO templates(id,workspace_id,domain_id,code,name,kind,current_version_no,schema_json,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8,?8,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, actor.workspace_id)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, code)
  bind_str(stmt, 5, name)
  bind_str(stmt, 6, kind)
  bind_str(stmt, 7, schema_json)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
  {
    id,
    code,
    name,
    kind,
    current_version_no: 1,
    schema_json,
    created_at: now,
  }
}

///|
pub fn Store::create_template_version(
  self : Store,
  template_id : String,
  schema_json : String,
  actor : AuthUser,
) -> TemplateRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员可发布模板新版本")
  }
  let cur_stmt = prepare_stmt(
    self.conn,
    "SELECT id,code,name,kind,current_version_no,created_at FROM templates WHERE id = ?1",
  )
  bind_str(cur_stmt, 1, template_id)
  if !(cur_stmt.step() catch { _ => false }) {
    finish_stmt(cur_stmt)
    raise @plugin_kit.NotFound("模板不存在")
  }
  let code = col_str(cur_stmt, 1)
  let name = col_str(cur_stmt, 2)
  let kind = col_str(cur_stmt, 3)
  let next_v = col_int(cur_stmt, 4) + 1
  let created_at = col_str(cur_stmt, 5)
  finish_stmt(cur_stmt)

  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO template_versions(id,template_id,version_no,schema_json,created_by,created_at) VALUES (?1,?2,?3,?4,?5,?6)",
  )
  bind_str(ins, 1, self.next_id("tplv"))
  bind_str(ins, 2, template_id)
  bind_int(ins, 3, next_v)
  bind_str(ins, 4, schema_json)
  bind_int(ins, 5, actor.userid)
  bind_str(ins, 6, now)
  step_and_finalize(ins)

  let upd = prepare_stmt(
    self.conn,
    "UPDATE templates SET current_version_no = ?1, schema_json = ?2, updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
  )
  bind_int(upd, 1, next_v)
  bind_str(upd, 2, schema_json)
  bind_str(upd, 3, now)
  bind_str(upd, 4, template_id)
  step_and_finalize(upd)

  {
    id: template_id,
    code,
    name,
    kind,
    current_version_no: next_v,
    schema_json,
    created_at,
  }
}

///|
pub fn Store::preview_steps_import(
  self : Store,
  filename : String,
  csv_text : String,
  target_version_id : String,
  actor : AuthUser,
) -> (ImportRunRecord, Array[Json]) raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权导入作业步骤")
  }
  let lines = csv_text.split("\n").map(fn(s) { s.to_string() }).collect()
  if lines.length() > 10001 {
    raise @plugin_kit.PayloadTooLarge("导入行数超过默认上限 10,000 行")
  }
  let import_id = self.next_id("imp")
  let now = @plugin_kit.now_iso()
  let rows_preview : Array[Json] = []
  let seen_keys : Map[String, Bool] = Map([])
  let mut total = 0
  let mut valid_cnt = 0
  let mut err_cnt = 0

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let ins_run = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs(id,workspace_id,domain_id,kind,filename,status,total_rows,valid_rows,error_rows,committed_rows,created_by,created_at,updated_at,row_version) VALUES (?1,?2,?3,'sop_steps',?4,'previewed',0,0,0,0,?5,?6,?6,1)",
    )
    bind_str(ins_run, 1, import_id)
    bind_str(ins_run, 2, actor.workspace_id)
    bind_str(ins_run, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins_run, 4, filename)
    bind_int(ins_run, 5, actor.userid)
    bind_str(ins_run, 6, now)
    step_and_finalize(ins_run)

    let ins_row = prepare_stmt(
      self.conn,
      "INSERT INTO import_rows(id,import_id,row_no,source_key,payload_json,valid,error_msg,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
    )
    for i in 1..<lines.length() {
      let line = lines[i].trim().to_owned()
      if line == "" {
        continue
      }
      total = total + 1
      let cols = line.split(",").map(fn(s) { s.to_string().trim().to_owned() }).collect()
      let step_key = if cols.length() > 0 { cols[0] } else { "" }
      let title = if cols.length() > 1 { cols[1] } else { "" }
      let role_key = if cols.length() > 2 { cols[2] } else { "" }
      let critical = if cols.length() > 3 {
        cols[3].to_lower() == "true" || cols[3] == "1"
      } else {
        false
      }
      let signoff = if cols.length() > 4 && cols[4] == "dual" {
        "dual"
      } else {
        "single"
      }
      let instructions = if cols.length() > 5 { cols[5] } else { "" }

      let mut err = ""
      if step_key == "" || title == "" {
        err = "缺少必填 step_key 或步骤名称"
      } else if seen_keys.get(step_key).unwrap_or(false) {
        err = "重复的来源键 step_key: \{step_key}"
      } else if critical && role_key == "" {
        err = "关键步骤缺少责任岗位 role_key"
      }
      seen_keys[step_key] = true
      let is_valid = err == ""
      if is_valid {
        valid_cnt = valid_cnt + 1
      } else {
        err_cnt = err_cnt + 1
      }
      let pm : Map[String, Json] = Map([])
      pm["targetVersionId"] = Json::string(target_version_id)
      pm["stepKey"] = Json::string(step_key)
      pm["title"] = Json::string(title)
      pm["roleKey"] = Json::string(role_key)
      pm["critical"] = Json::boolean(critical)
      pm["signoffMode"] = Json::string(signoff)
      pm["instructions"] = Json::string(instructions)
      let p_str = Json::object(pm).stringify()

      bind_str(ins_row, 1, self.next_id("impr"))
      bind_str(ins_row, 2, import_id)
      bind_int(ins_row, 3, i)
      bind_str(ins_row, 4, step_key)
      bind_str(ins_row, 5, p_str)
      bind_bool(ins_row, 6, is_valid)
      bind_str(ins_row, 7, err)
      bind_str(ins_row, 8, now)
      let _ = ins_row.step() catch { _ => false }
      ins_row.reset() catch { _ => () }

      let rm : Map[String, Json] = Map([])
      rm["rowNo"] = Json::number(i.to_double())
      rm["sourceKey"] = Json::string(step_key)
      rm["valid"] = Json::boolean(is_valid)
      rm["error"] = Json::string(err)
      rows_preview.push(Json::object(rm))
    }
    finish_stmt(ins_row)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET total_rows=?1, valid_rows=?2, error_rows=?3 WHERE id=?4",
    )
    bind_int(upd, 1, total)
    bind_int(upd, 2, valid_cnt)
    bind_int(upd, 3, err_cnt)
    bind_str(upd, 4, import_id)
    step_and_finalize(upd)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  (self.get_import_run(import_id), rows_preview)
}

///|
pub fn Store::get_import_run(
  self : Store,
  import_id : String,
) -> ImportRunRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,kind,filename,status,total_rows,valid_rows,error_rows,committed_rows,created_by,created_at FROM import_runs WHERE id = ?1",
  )
  bind_str(stmt, 1, import_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("导入批次不存在")
  }
  let rec : ImportRunRecord = {
    id: col_str(stmt, 0),
    kind: col_str(stmt, 1),
    filename: col_str(stmt, 2),
    status: col_str(stmt, 3),
    total_rows: col_int(stmt, 4),
    valid_rows: col_int(stmt, 5),
    error_rows: col_int(stmt, 6),
    committed_rows: col_int(stmt, 7),
    created_by: col_int(stmt, 8),
    created_at: col_str(stmt, 9),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::commit_steps_import(
  self : Store,
  import_id : String,
  target_version_id : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> ImportRunRecord raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权提交步骤导入")
  }
  let run = self.get_import_run(import_id)
  if run.status == "committed" {
    return run
  }
  if run.error_rows > 0 {
    raise @plugin_kit.BadRequest(
      "IMPORT_HAS_ERRORS",
      "导入批次包含 \{run.error_rows} 行错误，修正前禁止提交（不会留下半张正式单）",
    )
  }
  let steps : Array[StepInput] = []
  let edges : Array[StepEdgeInput] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_json FROM import_rows WHERE import_id = ?1 AND valid = 1 ORDER BY row_no ASC",
  )
  bind_str(stmt, 1, import_id)
  let mut pos = 1
  let mut prev_key = ""
  while (stmt.step() catch { _ => false }) {
    let parsed = @json.parse(col_str(stmt, 0)) catch { _ => Json::null() }
    if parsed is Object(m) {
      let sk = json_str(m, "stepKey", "")
      steps.push({
        step_key: sk,
        position: pos,
        title: json_str(m, "title", ""),
        role_key: json_str(m, "roleKey", ""),
        reviewer_role_key: if json_str(m, "signoffMode", "single") == "dual" {
          "quality_reviewer"
        } else {
          ""
        },
        instructions: json_str(m, "instructions", ""),
        wiki_ref: "",
        image_url: "",
        critical: json_bool(m, "critical", false),
        form_schema: "{}",
        signoff_mode: json_str(m, "signoffMode", "single"),
        expected_minutes: 5,
      })
      if prev_key != "" {
        edges.push({
          from_key: prev_key,
          to_key: sk,
          condition_json: "{\"op\":\"always\"}",
          label: "顺序",
        })
      }
      prev_key = sk
      pos = pos + 1
    }
  }
  finish_stmt(stmt)

  let _ = self.save_procedure_steps(
    target_version_id,
    steps,
    edges,
    0,
    actor,
    request_id~,
  )
  let upd = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status='committed', committed_rows=?1, updated_at=?2 WHERE id=?3",
  )
  bind_int(upd, 1, steps.length())
  bind_str(upd, 2, @plugin_kit.now_iso())
  bind_str(upd, 3, import_id)
  step_and_finalize(upd)
  self.get_import_run(import_id)
}

///|
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_author_sop() {
    raise @plugin_kit.Forbidden("当前账号无权删除草稿")
  }
  match kind {
    "procedure" => {
      let proc = self.get_procedure(id)
      if proc.status != "draft" {
        raise @plugin_kit.Conflict(
          "NOT_A_DRAFT",
          "仅未生效草稿作业允许删除，已生效作业请归档",
        )
      }
      let r_cnt = scalar_i64(
        self.conn,
        "SELECT COUNT(*) FROM runs WHERE procedure_id = '\{id}'",
      )
      if r_cnt > 0L {
        raise @plugin_kit.Conflict(
          "DRAFT_REFERENCED",
          "该作业已被执行单引用，禁止删除",
        )
      }
      let del = prepare_stmt(self.conn, "DELETE FROM procedures WHERE id = ?1")
      bind_str(del, 1, id)
      step_and_finalize(del)
      self.log_audit(
        proc.domain_id,
        actor,
        "delete_draft",
        "procedure",
        id,
        "draft",
        "deleted",
        request_id~,
      )
    }
    "procedure_version" => {
      let ver = self.get_procedure_version(id)
      if ver.status != "draft" {
        raise @plugin_kit.Conflict(
          "NOT_A_DRAFT",
          "仅 draft 草稿版本允许删除",
        )
      }
      let del = prepare_stmt(
        self.conn,
        "DELETE FROM procedure_versions WHERE id = ?1",
      )
      bind_str(del, 1, id)
      step_and_finalize(del)
      self.log_audit(
        ver.domain_id,
        actor,
        "delete_draft",
        "procedure_version",
        id,
        "draft",
        "deleted",
        request_id~,
      )
    }
    _ =>
      raise @plugin_kit.BadRequest(
        "UNSUPPORTED_DRAFT_KIND",
        "不支持的草稿类型白名单（仅允许 procedure / procedure_version）",
      )
  }
}

///|
pub fn Store::get_job(
  self : Store,
  job_id : String,
) -> JobRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,kind,status,progress,result_json,error_msg,created_at,updated_at FROM jobs WHERE id = ?1",
  )
  bind_str(stmt, 1, job_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("任务不存在")
  }
  let rec : JobRecord = {
    id: col_str(stmt, 0),
    kind: col_str(stmt, 1),
    status: col_str(stmt, 2),
    progress: col_int(stmt, 3),
    result_json: col_str(stmt, 4),
    error_msg: col_str(stmt, 5),
    created_at: col_str(stmt, 6),
    updated_at: col_str(stmt, 7),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::create_export_record(
  self : Store,
  kind : String,
  format : String,
  filter_snapshot : String,
  download_token : String,
  actor : AuthUser,
) -> ExportRunRecord raise @plugin_kit.ApiFail {
  let id = self.next_id("exp")
  let now = @plugin_kit.now_iso()
  let expires_at = @plugin_kit.format_iso_sec(@plugin_kit.now_sec() + 86400L)
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO export_runs(id,workspace_id,domain_id,kind,format,status,filter_snapshot,download_token,expires_at,created_by,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,'ready',?6,?7,?8,?9,?10,?10,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, actor.workspace_id)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, kind)
  bind_str(stmt, 5, format)
  bind_str(stmt, 6, filter_snapshot)
  bind_str(stmt, 7, download_token)
  bind_str(stmt, 8, expires_at)
  bind_int(stmt, 9, actor.userid)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
  {
    id,
    kind,
    format,
    status: "ready",
    filter_snapshot,
    download_token,
    expires_at,
    created_by: actor.userid,
    created_at: now,
  }
}
