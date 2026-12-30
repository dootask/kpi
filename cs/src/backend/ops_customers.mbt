///|
/// Customer portfolio operations: list, detail with column-level sensitive masking,
/// draft creation, activation, CSM handoff preview/commit, non-cyclic merge,
/// contacts, touchpoints, and draft deletion.

///|
fn Store::latest_customer_snapshot(
  self : Store,
  customer_id : String,
) -> (Double, Double, Bool, String, String) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT score_scaled, coverage_scaled, estimated, band, as_of FROM health_snapshots WHERE customer_id = ? ORDER BY as_of DESC, created_at DESC LIMIT 1",
  )
  bind_str(stmt, 1, customer_id)
  let mut res = (0.0, 0.0, false, "unknown", "")
  try {
    if stmt.step() {
      res = (
        col_double(stmt, 0),
        col_double(stmt, 1),
        col_bool(stmt, 2),
        col_str(stmt, 3),
        col_str(stmt, 4),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Snapshot lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
fn Store::primary_service_summary(
  self : Store,
  customer_id : String,
) -> (String, String, String, String, Int64, Int32) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, product_name, end_on, currency, reference_amount_minor FROM service_instances WHERE customer_id = ? ORDER BY end_on ASC",
  )
  bind_str(stmt, 1, customer_id)
  let mut svc_id = ""
  let mut prod_name = ""
  let mut end_on = ""
  let mut currency = "CNY"
  let mut amount = 0L
  let mut cnt = 0
  try {
    while stmt.step() {
      cnt = cnt + 1
      if cnt == 1 {
        svc_id = col_str(stmt, 0)
        prod_name = col_str(stmt, 1)
        end_on = col_str(stmt, 2)
        currency = col_str(stmt, 3)
        amount = col_int64(stmt, 4)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Service summary failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  (svc_id, prod_name, end_on, currency, amount, cnt)
}

///|
pub fn Store::list_customers(
  self : Store,
  actor : AuthUser,
  csm_id~ : Int32 = 0,
  segment~ : String = "",
  status~ : String = "",
  health_band~ : String = "",
  renewal_before~ : String = "",
  q~ : String = "",
  limit~ : Int32 = 50,
) -> Json raise @plugin_kit.ApiFail {
  let can_sensitive = actor.can_read_sensitive()
  let safe_limit = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, source, external_key, name, segment, csm_id, csm_name, backup_csm_id, backup_csm_name, status, COALESCE(merged_into, ''), success_goal, row_version, created_at, updated_at FROM customers ORDER BY updated_at DESC, id ASC",
  )
  let items : Array[Json] = []
  let kw = q.trim().to_owned().to_lower()
  try {
    while stmt.step() {
      let id = col_str(stmt, 0)
      let code = col_str(stmt, 1)
      let source = col_str(stmt, 2)
      let external_key = col_str(stmt, 3)
      let name = col_str(stmt, 4)
      let seg = col_str(stmt, 5)
      let cid = col_int(stmt, 6)
      let cname = col_str(stmt, 7)
      let bcid = col_int(stmt, 8)
      let bcname = col_str(stmt, 9)
      let st = col_str(stmt, 10)
      let merged_into = col_str(stmt, 11)
      let goal = col_str(stmt, 12)
      let rv = col_int(stmt, 13)
      let created_at = col_str(stmt, 14)
      let updated_at = col_str(stmt, 15)

      if csm_id > 0 && cid != csm_id {
        continue
      }
      if segment != "" && segment != "all" && seg != segment {
        continue
      }
      if status != "" && status != "all" {
        if st != status {
          continue
        }
      } else if st == "merged" {
        continue
      }
      if kw != "" {
        let hay = "\{code} \{name} \{cname} \{external_key}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }

      let (score, cov, est, band, as_of) = self.latest_customer_snapshot(id)
      if health_band != "" && health_band != "all" && band != health_band {
        continue
      }

      let (svc_id, prod_name, end_on, currency, amount_minor, svc_count) = self.primary_service_summary(
        id,
      )
      if renewal_before != "" && end_on != "" && end_on > renewal_before {
        continue
      }

      // Count active signals
      let sig_stmt = prepare_stmt(
        self.conn,
        "SELECT COUNT(1) FROM signals WHERE customer_id = ? AND state IN ('open', 'acknowledged')",
      )
      bind_str(sig_stmt, 1, id)
      let mut open_signals = 0
      if sig_stmt.step() {
        open_signals = col_int(sig_stmt, 0)
      }
      sig_stmt.finalize() catch { _ => () }

      let obj : Map[String, Json] = Map([])
      obj["id"] = Json::string(id)
      obj["code"] = Json::string(code)
      obj["source"] = Json::string(source)
      obj["external_key"] = Json::string(external_key)
      obj["name"] = Json::string(name)
      obj["segment"] = Json::string(seg)
      obj["csm_id"] = Json::number(cid.to_double())
      obj["csm_name"] = Json::string(cname)
      obj["backup_csm_id"] = Json::number(bcid.to_double())
      obj["backup_csm_name"] = Json::string(bcname)
      obj["status"] = Json::string(st)
      obj["merged_into"] = Json::string(merged_into)
      obj["success_goal"] = Json::string(goal)
      obj["version"] = Json::number(rv.to_double())
      obj["primary_service_id"] = Json::string(svc_id)
      obj["primary_product_name"] = Json::string(prod_name)
      obj["service_count"] = Json::number(svc_count.to_double())
      obj["next_renewal_on"] = Json::string(end_on)
      obj["currency"] = Json::string(currency)
      if can_sensitive {
        obj["reference_amount_minor"] = Json::number(amount_minor.to_double())
        obj["reference_amount_masked"] = Json::boolean(false)
      } else {
        obj["reference_amount_minor"] = Json::null()
        obj["reference_amount_masked"] = Json::boolean(true)
      }
      obj["health_score"] = Json::number(score)
      obj["health_coverage"] = Json::number(cov)
      obj["health_estimated"] = Json::boolean(est)
      obj["health_band"] = Json::string(band)
      obj["health_as_of"] = Json::string(as_of)
      obj["active_signals"] = Json::number(open_signals.to_double())
      obj["created_at"] = Json::string(created_at)
      obj["updated_at"] = Json::string(updated_at)

      items.push(Json::object(obj))
      if items.length() >= safe_limit {
        break
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List customers failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["next_cursor"] = Json::null()
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
pub fn Store::get_customer_detail(
  self : Store,
  customer_id : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let can_sensitive = actor.can_read_sensitive()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, source, external_key, name, segment, csm_id, csm_name, backup_csm_id, backup_csm_name, status, COALESCE(merged_into, ''), success_goal, row_version, created_at, updated_at FROM customers WHERE id = ?",
  )
  bind_str(stmt, 1, customer_id)
  let cust : Map[String, Json] = Map([])
  let mut found = false
  let mut status = ""
  try {
    if stmt.step() {
      found = true
      status = col_str(stmt, 10)
      cust["id"] = Json::string(col_str(stmt, 0))
      cust["code"] = Json::string(col_str(stmt, 1))
      cust["source"] = Json::string(col_str(stmt, 2))
      cust["external_key"] = Json::string(col_str(stmt, 3))
      cust["name"] = Json::string(col_str(stmt, 4))
      cust["segment"] = Json::string(col_str(stmt, 5))
      cust["csm_id"] = Json::number(col_int(stmt, 6).to_double())
      cust["csm_name"] = Json::string(col_str(stmt, 7))
      cust["backup_csm_id"] = Json::number(col_int(stmt, 8).to_double())
      cust["backup_csm_name"] = Json::string(col_str(stmt, 9))
      cust["status"] = Json::string(status)
      cust["merged_into"] = Json::string(col_str(stmt, 11))
      cust["success_goal"] = Json::string(col_str(stmt, 12))
      cust["version"] = Json::number(col_int(stmt, 13).to_double())
      cust["created_at"] = Json::string(col_str(stmt, 14))
      cust["updated_at"] = Json::string(col_str(stmt, 15))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Customer detail failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("未找到该客户或无访问权限")
  }

  // Service instances
  let svcs : Array[Json] = []
  let sstmt = prepare_stmt(
    self.conn,
    "SELECT id, product_key, product_name, start_on, end_on, contract_ref, currency, reference_amount_minor, status, row_version FROM service_instances WHERE customer_id = ? ORDER BY end_on ASC",
  )
  bind_str(sstmt, 1, customer_id)
  try {
    while sstmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(sstmt, 0))
      m["product_key"] = Json::string(col_str(sstmt, 1))
      m["product_name"] = Json::string(col_str(sstmt, 2))
      m["start_on"] = Json::string(col_str(sstmt, 3))
      m["end_on"] = Json::string(col_str(sstmt, 4))
      m["contract_ref"] = Json::string(col_str(sstmt, 5))
      m["currency"] = Json::string(col_str(sstmt, 6))
      if can_sensitive {
        m["reference_amount_minor"] = Json::number(col_int64(sstmt, 7).to_double())
        m["reference_amount_masked"] = Json::boolean(false)
      } else {
        m["reference_amount_minor"] = Json::null()
        m["reference_amount_masked"] = Json::boolean(true)
      }
      m["status"] = Json::string(col_str(sstmt, 8))
      m["version"] = Json::number(col_int(sstmt, 9).to_double())
      svcs.push(Json::object(m))
    }
  } catch { _ => () }
  sstmt.finalize() catch { _ => () }

  // Contacts (column-level authorization!)
  let contacts : Array[Json] = []
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT id, name, role, phone, email, is_key, visibility, created_at FROM contacts WHERE customer_id = ? ORDER BY is_key DESC, created_at ASC",
  )
  bind_str(cstmt, 1, customer_id)
  try {
    while cstmt.step() {
      let vis = col_str(cstmt, 6)
      let phone = col_str(cstmt, 3)
      let email = col_str(cstmt, 4)
      let show_plain = can_sensitive
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(cstmt, 0))
      m["name"] = Json::string(col_str(cstmt, 1))
      m["role"] = Json::string(col_str(cstmt, 2))
      m["phone"] = Json::string(if show_plain { phone } else { mask_phone(phone) })
      m["email"] = Json::string(if show_plain { email } else { mask_email(email) })
      m["masked"] = Json::boolean(!show_plain)
      m["is_key"] = Json::boolean(col_bool(cstmt, 5))
      m["visibility"] = Json::string(vis)
      m["created_at"] = Json::string(col_str(cstmt, 7))
      contacts.push(Json::object(m))
    }
  } catch { _ => () }
  cstmt.finalize() catch { _ => () }

  // Aliases
  let aliases : Array[Json] = []
  let astmt = prepare_stmt(
    self.conn,
    "SELECT id, alias_code, alias_name, source_customer_id, created_at FROM customer_aliases WHERE customer_id = ? ORDER BY created_at DESC",
  )
  bind_str(astmt, 1, customer_id)
  try {
    while astmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(astmt, 0))
      m["alias_code"] = Json::string(col_str(astmt, 1))
      m["alias_name"] = Json::string(col_str(astmt, 2))
      m["source_customer_id"] = Json::string(col_str(astmt, 3))
      m["created_at"] = Json::string(col_str(astmt, 4))
      aliases.push(Json::object(m))
    }
  } catch { _ => () }
  astmt.finalize() catch { _ => () }

  // Touchpoints
  let touchpoints : Array[Json] = []
  let tstmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, occurred_at, summary, next_on, author_id, author_name, created_at FROM touchpoints WHERE customer_id = ? ORDER BY occurred_at DESC LIMIT 30",
  )
  bind_str(tstmt, 1, customer_id)
  try {
    while tstmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(tstmt, 0))
      m["kind"] = Json::string(col_str(tstmt, 1))
      m["occurred_at"] = Json::string(col_str(tstmt, 2))
      m["summary"] = Json::string(col_str(tstmt, 3))
      m["next_on"] = Json::string(col_str(tstmt, 4))
      m["author_id"] = Json::number(col_int(tstmt, 5).to_double())
      m["author_name"] = Json::string(col_str(tstmt, 6))
      m["created_at"] = Json::string(col_str(tstmt, 7))
      touchpoints.push(Json::object(m))
    }
  } catch { _ => () }
  tstmt.finalize() catch { _ => () }

  // Actions
  let actions : Array[Json] = []
  let acstmt = prepare_stmt(
    self.conn,
    "SELECT id, milestone_id, title, owner_id, owner_name, due_on, status, created_at FROM cs_actions WHERE customer_id = ? ORDER BY due_on ASC",
  )
  bind_str(acstmt, 1, customer_id)
  try {
    while acstmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(acstmt, 0))
      m["milestone_id"] = Json::string(col_str(acstmt, 1))
      m["title"] = Json::string(col_str(acstmt, 2))
      m["owner_id"] = Json::number(col_int(acstmt, 3).to_double())
      m["owner_name"] = Json::string(col_str(acstmt, 4))
      m["due_on"] = Json::string(col_str(acstmt, 5))
      m["status"] = Json::string(col_str(acstmt, 6))
      m["created_at"] = Json::string(col_str(acstmt, 7))
      actions.push(Json::object(m))
    }
  } catch { _ => () }
  acstmt.finalize() catch { _ => () }

  let plans = self.list_success_plans(customer_id~)
  let snapshots = self.get_customer_health_history(customer_id)
  let signals = self.list_signals(customer_id~)
  let renewals = self.list_renewals(actor, customer_id~)

  let allowed : Array[Json] = []
  if actor.can_operate_cs() {
    if status == "draft" {
      allowed.push(Json::string("activate"))
      allowed.push(Json::string("delete_draft"))
    }
    allowed.push(Json::string("create_plan"))
    allowed.push(Json::string("record_touchpoint"))
    allowed.push(Json::string("add_contact"))
  }
  if actor.can_manage() {
    allowed.push(Json::string("handoff"))
    allowed.push(Json::string("merge"))
  }

  let resp : Map[String, Json] = Map([])
  resp["customer"] = Json::object(cust)
  resp["service_instances"] = Json::array(svcs)
  resp["contacts"] = Json::array(contacts)
  resp["aliases"] = Json::array(aliases)
  resp["touchpoints"] = Json::array(touchpoints)
  resp["actions"] = Json::array(actions)
  resp["plans"] = plans
  resp["health_history"] = snapshots
  resp["signals"] = signals
  resp["renewals"] = renewals
  resp["allowed_actions"] = Json::array(allowed)
  Json::object(resp)
}

///|
pub fn Store::create_customer_draft(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "create_customer", digest) {
    Some(prev) => return prev
    None => ()
  }
  let name = json_str(body, "name")
  let source = json_str(body, "source", default_val="contracts")
  let external_key = json_str(body, "external_key")
  if name == "" || external_key == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_REQUIRED_FIELDS",
      "客户名称与成交来源唯一号（external_key）为必填项",
    )
  }
  let seg_raw = json_str(body, "segment", default_val="growth")
  let segment = if seg_raw == "enterprise" || seg_raw == "growth" || seg_raw == "smb" {
    seg_raw
  } else {
    raise @plugin_kit.BadRequest("INVALID_SEGMENT", "客户分层仅支持 enterprise / growth / smb")
  }
  // Check uniqueness of (source, external_key)
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM customers WHERE workspace_id = 'default' AND domain_id = 'cs' AND source = ? AND external_key = ?",
  )
  bind_str(dup, 1, source)
  bind_str(dup, 2, external_key)
  let mut exists = false
  try {
    if dup.step() {
      exists = true
    }
  } catch { _ => () }
  dup.finalize() catch { _ => () }
  if exists {
    raise @plugin_kit.Conflict(
      "DUPLICATE_EXTERNAL_KEY",
      "相同来源与外部编号（\{source}:\{external_key}）的客户已存在",
    )
  }

  let id = next_id("cust")
  let code_raw = json_str(body, "code")
  let code = if code_raw == "" { "CS-\{@plugin_kit.now_sec()}" } else { code_raw }
  let csm_id = json_int(body, "csm_id", default_val=actor.userid)
  let csm_name = json_str(body, "csm_name", default_val=actor.nickname)
  let backup_csm_id = json_int(body, "backup_csm_id", default_val=0)
  let backup_csm_name = json_str(body, "backup_csm_name", default_val="")
  let success_goal = json_str(body, "success_goal")
  let now = @plugin_kit.now_iso()

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO customers(id, code, source, external_key, name, segment, csm_id, csm_name, backup_csm_id, backup_csm_name, status, success_goal, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, 1, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, code)
  bind_str(ins, 3, source)
  bind_str(ins, 4, external_key)
  bind_str(ins, 5, name)
  bind_str(ins, 6, segment)
  bind_int(ins, 7, csm_id)
  bind_str(ins, 8, csm_name)
  bind_int(ins, 9, backup_csm_id)
  bind_str(ins, 10, backup_csm_name)
  bind_str(ins, 11, success_goal)
  bind_str(ins, 12, now)
  bind_str(ins, 13, now)
  step_and_finalize(ins)

  // Optionally create initial service instance if start_on & end_on provided
  let product_key = json_str(body, "product_key", default_val="core-suite")
  let product_name = json_str(body, "product_name", default_val=product_key)
  let start_on = json_str(body, "start_on")
  let end_on = json_str(body, "end_on")
  if start_on != "" && end_on != "" {
    let svc_id = next_id("svc")
    let contract_ref = json_str(body, "contract_ref", default_val=external_key)
    let currency = json_str(body, "currency", default_val="CNY").to_upper()
    let amount_minor = json_int64(body, "reference_amount_minor", default_val=0L)
    let sins = prepare_stmt(
      self.conn,
      "INSERT INTO service_instances(id, customer_id, product_key, product_name, start_on, end_on, contract_ref, currency, reference_amount_minor, status, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)",
    )
    bind_str(sins, 1, svc_id)
    bind_str(sins, 2, id)
    bind_str(sins, 3, product_key)
    bind_str(sins, 4, product_name)
    bind_str(sins, 5, start_on)
    bind_str(sins, 6, end_on)
    bind_str(sins, 7, contract_ref)
    bind_str(sins, 8, currency)
    bind_int64(sins, 9, amount_minor)
    bind_str(sins, 10, now)
    bind_str(sins, 11, now)
    step_and_finalize(sins)
  }

  self.write_audit(actor, "customer.create_draft", "customer", id, after_version=1, reason=name)
  let detail = self.get_customer_detail(id, actor)
  self.save_idempotency(idempotency_key, "create_customer", digest, detail)
  detail
}

///|
pub fn Store::activate_customer(
  self : Store,
  customer_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("仅授权 CSM 或主管可激活客户档案")
  }
  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "activate_customer:\{customer_id}", digest) {
    Some(prev) => return prev
    None => ()
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, csm_id, csm_name, row_version FROM customers WHERE id = ?",
  )
  bind_str(stmt, 1, customer_id)
  let mut status = ""
  let mut csm_id = 0
  let mut csm_name = ""
  let mut rv = 0
  try {
    if stmt.step() {
      status = col_str(stmt, 0)
      csm_id = col_int(stmt, 1)
      csm_name = col_str(stmt, 2)
      rv = col_int(stmt, 3)
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  if status == "" {
    raise @plugin_kit.NotFound("未找到客户档案")
  }
  if status != "draft" {
    raise @plugin_kit.Conflict("CUSTOMER_NOT_DRAFT", "仅草稿状态客户可执行激活")
  }
  let expected_version = json_int(body, "expected_version", default_val=0)
  if expected_version > 0 && expected_version != rv {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "客户记录已被他人更新，请刷新后重试")
  }
  let next_csm_id = json_int(body, "csm_id", default_val=csm_id)
  let next_csm_name = json_str(body, "csm_name", default_val=csm_name)
  if next_csm_id <= 0 {
    raise @plugin_kit.BadRequest("CSM_REQUIRED", "激活前必须指定负责 CSM")
  }
  let svc_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM service_instances WHERE customer_id = ?",
  )
  bind_str(svc_stmt, 1, customer_id)
  let mut svc_cnt = 0
  try {
    if svc_stmt.step() {
      svc_cnt = col_int(svc_stmt, 0)
    }
  } catch { _ => () }
  svc_stmt.finalize() catch { _ => () }
  if svc_cnt == 0 {
    raise @plugin_kit.BadRequest("SERVICE_INSTANCE_REQUIRED", "激活前必须至少包含一个有效服务实例")
  }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE customers SET status = 'onboarding', csm_id = ?, csm_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
  )
  bind_int(upd, 1, next_csm_id)
  bind_str(upd, 2, next_csm_name)
  bind_str(upd, 3, @plugin_kit.now_iso())
  bind_str(upd, 4, customer_id)
  bind_int(upd, 5, rv)
  step_and_finalize(upd)

  self.write_audit(actor, "customer.activate", "customer", customer_id, before_version=rv, after_version=rv + 1)
  let detail = self.get_customer_detail(customer_id, actor)
  self.save_idempotency(idempotency_key, "activate_customer:\{customer_id}", digest, detail)
  detail
}

///|
/// CSM handoff preview and commit: previews active plans, open actions, and open renewals;
/// commit transfers current ownership while strictly preserving historical owner snapshots.
pub fn Store::handoff_customer(
  self : Store,
  customer_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅客户成功主管或管理员可执行 CSM 转交")
  }
  let to_csm_id = json_int(body, "to_csm_id")
  let to_csm_name = json_str(body, "to_csm_name")
  let reason = json_str(body, "reason", default_val="组织调整或离职交接")
  let preview_only = json_bool(body, "preview", default_val=false)
  if to_csm_id <= 0 || to_csm_name == "" {
    raise @plugin_kit.BadRequest("MISSING_TARGET_CSM", "必须指定接任 CSM 的用户 ID 与姓名")
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT name, csm_id, csm_name, status, row_version FROM customers WHERE id = ?",
  )
  bind_str(stmt, 1, customer_id)
  let mut cname = ""
  let mut from_csm_id = 0
  let mut from_csm_name = ""
  let mut status = ""
  let mut rv = 0
  try {
    if stmt.step() {
      cname = col_str(stmt, 0)
      from_csm_id = col_int(stmt, 1)
      from_csm_name = col_str(stmt, 2)
      status = col_str(stmt, 3)
      rv = col_int(stmt, 4)
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  if cname == "" || status == "merged" {
    raise @plugin_kit.NotFound("未找到可转交的客户档案")
  }

  // Collect pending plans, open actions, and active renewal cycles
  let plan_stmt = prepare_stmt(
    self.conn,
    "SELECT id, goal, status FROM success_plans WHERE customer_id = ? AND status IN ('draft', 'active')",
  )
  bind_str(plan_stmt, 1, customer_id)
  let pending_plans : Array[Json] = []
  try {
    while plan_stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(plan_stmt, 0))
      m["goal"] = Json::string(col_str(plan_stmt, 1))
      m["status"] = Json::string(col_str(plan_stmt, 2))
      pending_plans.push(Json::object(m))
    }
  } catch { _ => () }
  plan_stmt.finalize() catch { _ => () }

  let act_stmt = prepare_stmt(
    self.conn,
    "SELECT id, title, due_on FROM cs_actions WHERE customer_id = ? AND status = 'open'",
  )
  bind_str(act_stmt, 1, customer_id)
  let open_actions : Array[Json] = []
  try {
    while act_stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(act_stmt, 0))
      m["title"] = Json::string(col_str(act_stmt, 1))
      m["due_on"] = Json::string(col_str(act_stmt, 2))
      open_actions.push(Json::object(m))
    }
  } catch { _ => () }
  act_stmt.finalize() catch { _ => () }

  let ren_stmt = prepare_stmt(
    self.conn,
    "SELECT id, cycle_key, due_on, status FROM renewal_cycles WHERE customer_id = ? AND status IN ('upcoming', 'engaging', 'pending_confirmation', 'deferred')",
  )
  bind_str(ren_stmt, 1, customer_id)
  let open_renewals : Array[Json] = []
  try {
    while ren_stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(ren_stmt, 0))
      m["cycle_key"] = Json::string(col_str(ren_stmt, 1))
      m["due_on"] = Json::string(col_str(ren_stmt, 2))
      m["status"] = Json::string(col_str(ren_stmt, 3))
      open_renewals.push(Json::object(m))
    }
  } catch { _ => () }
  ren_stmt.finalize() catch { _ => () }

  let out : Map[String, Json] = Map([])
  out["preview"] = Json::boolean(preview_only)
  out["customer_id"] = Json::string(customer_id)
  out["customer_name"] = Json::string(cname)
  out["from_csm_id"] = Json::number(from_csm_id.to_double())
  out["from_csm_name"] = Json::string(from_csm_name)
  out["to_csm_id"] = Json::number(to_csm_id.to_double())
  out["to_csm_name"] = Json::string(to_csm_name)
  out["pending_plans"] = Json::array(pending_plans)
  out["open_actions"] = Json::array(open_actions)
  out["open_renewals"] = Json::array(open_renewals)
  out["pending_plan_count"] = Json::number(pending_plans.length().to_double())
  out["open_action_count"] = Json::number(open_actions.length().to_double())
  out["open_renewal_count"] = Json::number(open_renewals.length().to_double())
  out["historical_snapshots_preserved"] = Json::boolean(true)

  if preview_only {
    return Json::object(out)
  }

  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "handoff:\{customer_id}", digest) {
    Some(prev) => return prev
    None => ()
  }
  let expected_version = json_int(body, "expected_version", default_val=0)
  if expected_version > 0 && expected_version != rv {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "客户版本冲突，请刷新后重试")
  }

  let now = @plugin_kit.now_iso()
  let u1 = prepare_stmt(
    self.conn,
    "UPDATE customers SET csm_id = ?, csm_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_int(u1, 1, to_csm_id)
  bind_str(u1, 2, to_csm_name)
  bind_str(u1, 3, now)
  bind_str(u1, 4, customer_id)
  step_and_finalize(u1)

  let u2 = prepare_stmt(
    self.conn,
    "UPDATE success_plans SET owner_id = ?, owner_name = ?, updated_at = ? WHERE customer_id = ? AND status IN ('draft', 'active')",
  )
  bind_int(u2, 1, to_csm_id)
  bind_str(u2, 2, to_csm_name)
  bind_str(u2, 3, now)
  bind_str(u2, 4, customer_id)
  step_and_finalize(u2)

  let u3 = prepare_stmt(
    self.conn,
    "UPDATE cs_actions SET owner_id = ?, owner_name = ?, updated_at = ? WHERE customer_id = ? AND status = 'open'",
  )
  bind_int(u3, 1, to_csm_id)
  bind_str(u3, 2, to_csm_name)
  bind_str(u3, 3, now)
  bind_str(u3, 4, customer_id)
  step_and_finalize(u3)

  let u4 = prepare_stmt(
    self.conn,
    "UPDATE renewal_cycles SET owner_id = ?, owner_name = ?, updated_at = ? WHERE customer_id = ? AND status IN ('upcoming', 'engaging', 'pending_confirmation', 'deferred')",
  )
  bind_int(u4, 1, to_csm_id)
  bind_str(u4, 2, to_csm_name)
  bind_str(u4, 3, now)
  bind_str(u4, 4, customer_id)
  step_and_finalize(u4)

  // Note: health_snapshots.owner_snapshot_id, touchpoints.author_id, and verified milestones are untouched!
  self.write_audit(
    actor,
    "customer.handoff",
    "customer",
    customer_id,
    before_version=rv,
    after_version=rv + 1,
    reason="\{from_csm_name}->\{to_csm_name}: \{reason}",
  )
  let resp = Json::object(out)
  self.save_idempotency(idempotency_key, "handoff:\{customer_id}", digest, resp)
  resp
}

///|
/// Non-cyclic customer merge preserving source aliases and all service instances.
pub fn Store::merge_customers(
  self : Store,
  source_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅客户成功主管或管理员可执行客户合并")
  }
  let target_id = json_str(body, "target_customer_id")
  let reason = json_str(body, "reason", default_val="重复建档归并")
  if target_id == "" {
    raise @plugin_kit.BadRequest("MISSING_TARGET_CUSTOMER", "必须指定合并目标客户 ID")
  }
  if target_id == source_id {
    raise @plugin_kit.BadRequest("MERGE_CYCLE_FORBIDDEN", "禁止将客户合并至自身")
  }
  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "merge:\{source_id}", digest) {
    Some(prev) => return prev
    None => ()
  }

  // Verify source exists and is not already merged
  let sstmt = prepare_stmt(
    self.conn,
    "SELECT code, name, status, row_version FROM customers WHERE id = ?",
  )
  bind_str(sstmt, 1, source_id)
  let mut src_code = ""
  let mut src_name = ""
  let mut src_status = ""
  let mut src_rv = 0
  try {
    if sstmt.step() {
      src_code = col_str(sstmt, 0)
      src_name = col_str(sstmt, 1)
      src_status = col_str(sstmt, 2)
      src_rv = col_int(sstmt, 3)
    }
  } catch { _ => () }
  sstmt.finalize() catch { _ => () }
  if src_name == "" {
    raise @plugin_kit.NotFound("未找到源客户")
  }
  if src_status == "merged" {
    raise @plugin_kit.Conflict("ALREADY_MERGED", "源客户已完成合并，不可重复合并")
  }

  // Walk target chain to prevent cycles and reject merged target
  let mut cursor = target_id
  let mut hops = 0
  while cursor != "" && hops < 16 {
    if cursor == source_id {
      raise @plugin_kit.Conflict("MERGE_CYCLE_FORBIDDEN", "检测到循环合并链，操作已阻断")
    }
    let tstmt = prepare_stmt(
      self.conn,
      "SELECT status, COALESCE(merged_into, '') FROM customers WHERE id = ?",
    )
    bind_str(tstmt, 1, cursor)
    let mut t_status = ""
    let mut t_next = ""
    try {
      if tstmt.step() {
        t_status = col_str(tstmt, 0)
        t_next = col_str(tstmt, 1)
      }
    } catch { _ => () }
    tstmt.finalize() catch { _ => () }
    if t_status == "" {
      raise @plugin_kit.NotFound("未找到目标客户")
    }
    if hops == 0 && t_status == "merged" {
      raise @plugin_kit.Conflict("TARGET_ALREADY_MERGED", "目标客户已被合并，请选择最终主客户")
    }
    cursor = t_next
    hops = hops + 1
  }

  let now = @plugin_kit.now_iso()
  // Record alias on target customer
  let ains = prepare_stmt(
    self.conn,
    "INSERT INTO customer_aliases(id, customer_id, alias_code, alias_name, source_customer_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_str(ains, 1, next_id("als"))
  bind_str(ains, 2, target_id)
  bind_str(ains, 3, src_code)
  bind_str(ains, 4, src_name)
  bind_str(ains, 5, source_id)
  bind_str(ains, 6, now)
  step_and_finalize(ains)

  // Re-parent service instances, contacts, plans, milestones, touchpoints, actions, snapshots, signals, playbooks, renewals
  let tables = [
    "service_instances",
    "contacts",
    "success_plans",
    "milestones",
    "touchpoints",
    "cs_actions",
    "health_snapshots",
    "signals",
    "playbooks",
    "renewal_cycles",
  ]
  for tbl in tables {
    let u = prepare_stmt(
      self.conn,
      "UPDATE \{tbl} SET customer_id = ? WHERE customer_id = ?",
    )
    bind_str(u, 1, target_id)
    bind_str(u, 2, source_id)
    step_and_finalize(u)
  }

  // Mark source merged
  let sm = prepare_stmt(
    self.conn,
    "UPDATE customers SET status = 'merged', merged_into = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(sm, 1, target_id)
  bind_str(sm, 2, now)
  bind_str(sm, 3, source_id)
  step_and_finalize(sm)

  self.write_audit(
    actor,
    "customer.merge",
    "customer",
    source_id,
    before_version=src_rv,
    after_version=src_rv + 1,
    reason="merged into \{target_id}: \{reason}",
  )
  let detail = self.get_customer_detail(target_id, actor)
  self.save_idempotency(idempotency_key, "merge:\{source_id}", digest, detail)
  detail
}

///|
pub fn Store::create_contact(
  self : Store,
  customer_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权新增客户联系人")
  }
  let name = json_str(body, "name")
  let role = json_str(body, "role")
  if name == "" {
    raise @plugin_kit.BadRequest("MISSING_CONTACT_NAME", "联系人姓名不能为空")
  }
  let phone = json_str(body, "phone")
  let email = json_str(body, "email")
  let is_key = json_bool(body, "is_key", default_val=false)
  let vis_raw = json_str(body, "visibility", default_val="restricted")
  let visibility = if vis_raw == "team" { "team" } else { "restricted" }
  let id = next_id("ct")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO contacts(id, customer_id, name, role, phone, email, is_key, visibility, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, customer_id)
  bind_str(ins, 3, name)
  bind_str(ins, 4, role)
  bind_str(ins, 5, phone)
  bind_str(ins, 6, email)
  bind_bool(ins, 7, is_key)
  bind_str(ins, 8, visibility)
  bind_str(ins, 9, now)
  bind_str(ins, 10, now)
  step_and_finalize(ins)
  self.write_audit(actor, "contact.create", "contact", id, reason=name)

  let can_sensitive = actor.can_read_sensitive()
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["customer_id"] = Json::string(customer_id)
  m["name"] = Json::string(name)
  m["role"] = Json::string(role)
  m["phone"] = Json::string(if can_sensitive { phone } else { mask_phone(phone) })
  m["email"] = Json::string(if can_sensitive { email } else { mask_email(email) })
  m["masked"] = Json::boolean(!can_sensitive)
  m["is_key"] = Json::boolean(is_key)
  m["visibility"] = Json::string(visibility)
  Json::object(m)
}

///|
pub fn Store::record_touchpoint(
  self : Store,
  customer_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权记录客户跟进纪要")
  }
  let kind = json_str(body, "kind", default_val="meeting")
  let summary = json_str(body, "summary")
  if summary == "" {
    raise @plugin_kit.BadRequest("MISSING_SUMMARY", "沟通纪要内容不能为空")
  }
  let now = @plugin_kit.now_iso()
  let occurred_at = json_str(body, "occurred_at", default_val=now)
  let next_on = json_str(body, "next_on")
  let id = next_id("tp")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO touchpoints(id, customer_id, kind, occurred_at, summary, next_on, author_id, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, customer_id)
  bind_str(ins, 3, kind)
  bind_str(ins, 4, occurred_at)
  bind_str(ins, 5, summary)
  bind_str(ins, 6, next_on)
  bind_int(ins, 7, actor.userid)
  bind_str(ins, 8, actor.nickname)
  bind_str(ins, 9, now)
  step_and_finalize(ins)

  let action_title = json_str(body, "action_title")
  if action_title != "" {
    let aid = next_id("act")
    let ains = prepare_stmt(
      self.conn,
      "INSERT INTO cs_actions(id, customer_id, milestone_id, title, owner_id, owner_name, due_on, status, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?, ?, 'open', ?, ?)",
    )
    bind_str(ains, 1, aid)
    bind_str(ains, 2, customer_id)
    bind_str(ains, 3, action_title)
    bind_int(ains, 4, json_int(body, "action_owner_id", default_val=actor.userid))
    bind_str(ains, 5, json_str(body, "action_owner_name", default_val=actor.nickname))
    bind_str(ains, 6, next_on)
    bind_str(ains, 7, now)
    bind_str(ains, 8, now)
    step_and_finalize(ains)
  }

  self.write_audit(actor, "touchpoint.record", "touchpoint", id, reason=kind)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["customer_id"] = Json::string(customer_id)
  m["kind"] = Json::string(kind)
  m["occurred_at"] = Json::string(occurred_at)
  m["summary"] = Json::string(summary)
  m["next_on"] = Json::string(next_on)
  m["author_id"] = Json::number(actor.userid.to_double())
  m["author_name"] = Json::string(actor.nickname)
  Json::object(m)
}

///|
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权删除草稿")
  }
  match kind {
    "customer" => {
      let chk = prepare_stmt(self.conn, "SELECT status FROM customers WHERE id = ?")
      bind_str(chk, 1, id)
      let mut st = ""
      if step_row(chk) {
        st = col_str(chk, 0)
      }
      chk.finalize() catch { _ => () }
      if st == "" {
        raise @plugin_kit.NotFound("未找到草稿客户")
      }
      if st != "draft" {
        raise @plugin_kit.Conflict("ONLY_DRAFT_DELETABLE", "仅未引用草稿可删除，正式记录请归档")
      }
      let d1 = prepare_stmt(self.conn, "DELETE FROM service_instances WHERE customer_id = ?")
      bind_str(d1, 1, id)
      step_and_finalize(d1)
      let d2 = prepare_stmt(self.conn, "DELETE FROM customers WHERE id = ?")
      bind_str(d2, 1, id)
      step_and_finalize(d2)
    }
    "plan" => {
      let chk = prepare_stmt(self.conn, "SELECT status FROM success_plans WHERE id = ?")
      bind_str(chk, 1, id)
      let mut st = ""
      if step_row(chk) {
        st = col_str(chk, 0)
      }
      chk.finalize() catch { _ => () }
      if st == "" {
        raise @plugin_kit.NotFound("未找到草稿计划")
      }
      if st != "draft" {
        raise @plugin_kit.Conflict("ONLY_DRAFT_DELETABLE", "仅草稿计划可删除")
      }
      let d1 = prepare_stmt(self.conn, "DELETE FROM milestones WHERE plan_id = ?")
      bind_str(d1, 1, id)
      step_and_finalize(d1)
      let d2 = prepare_stmt(self.conn, "DELETE FROM success_plans WHERE id = ?")
      bind_str(d2, 1, id)
      step_and_finalize(d2)
    }
    "scorecard" => {
      let chk = prepare_stmt(self.conn, "SELECT status FROM scorecard_versions WHERE id = ?")
      bind_str(chk, 1, id)
      let mut st = ""
      if step_row(chk) {
        st = col_str(chk, 0)
      }
      chk.finalize() catch { _ => () }
      if st == "" {
        raise @plugin_kit.NotFound("未找到草稿评分卡")
      }
      if st != "draft" {
        raise @plugin_kit.Conflict("ONLY_DRAFT_DELETABLE", "已发布评分卡不可删除")
      }
      let d = prepare_stmt(self.conn, "DELETE FROM scorecard_versions WHERE id = ?")
      bind_str(d, 1, id)
      step_and_finalize(d)
    }
    _ => raise @plugin_kit.BadRequest("INVALID_DRAFT_KIND", "不支持的草稿类型，仅允许 customer / plan / scorecard")
  }
  self.write_audit(actor, "draft.delete", kind, id)
  let m : Map[String, Json] = Map([])
  m["deleted"] = Json::boolean(true)
  m["kind"] = Json::string(kind)
  m["id"] = Json::string(id)
  Json::object(m)
}
