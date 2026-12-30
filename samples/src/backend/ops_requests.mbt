///|
/// Sample Requests, Immutable Technical Spec Revisions (draft -> frozen -> superseded),
/// Sample Builds, Receipt Inspection & Unique Physical Unit Generation (accepted vs rejected),
/// Locations, and Draft Deletion.

///|
pub fn Store::list_locations(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, cabinet, shelf, zone_type, capacity, note, row_version, created_at, updated_at FROM sample_locations WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let loc_id = col_str(stmt, 0)
    let occ_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM sample_units WHERE workspace_id = ? AND domain_id = ? AND location_id = ? AND custody_status IN ('available','reserved','quarantine','sealed')",
    )
    bind_str(occ_stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(occ_stmt, 2, DEFAULT_DOMAIN_ID)
    bind_str(occ_stmt, 3, loc_id)
    let mut occ = 0
    if step_row(occ_stmt) {
      occ = col_int(occ_stmt, 0)
    }
    occ_stmt.finalize() catch { _ => () }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(loc_id)
    m["code"] = Json::string(col_str(stmt, 1))
    m["cabinet"] = Json::string(col_str(stmt, 2))
    m["shelf"] = Json::string(col_str(stmt, 3))
    m["zone_type"] = Json::string(col_str(stmt, 4))
    m["capacity"] = Json::number(col_int(stmt, 5).to_double())
    m["occupied"] = Json::number(occ.to_double())
    m["note"] = Json::string(col_str(stmt, 6))
    m["version"] = Json::number(col_int(stmt, 7).to_double())
    m["created_at"] = Json::string(col_str(stmt, 8))
    m["updated_at"] = Json::string(col_str(stmt, 9))
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
pub fn Store::create_location(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "create_location")
  let code = j_str(body, "code").to_upper()
  let cabinet = j_str(body, "cabinet")
  let shelf = j_str(body, "shelf")
  let zone_type = j_str(body, "zone_type", def="general")
  let capacity = j_int(body, "capacity", def=50)
  let note = j_str(body, "note")
  if code == "" || cabinet == "" || shelf == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_LOCATION",
      "柜位编码、柜体与层位不能为空",
    )
  }
  if zone_type != "general" && zone_type != "golden" && zone_type != "quarantine" {
    raise @plugin_kit.BadRequest(
      "INVALID_ZONE_TYPE",
      "柜位分区仅支持 general / golden / quarantine",
    )
  }
  if capacity <= 0 {
    raise @plugin_kit.BadRequest("INVALID_CAPACITY", "柜位容量必须为正整数")
  }
  let digest = sha256_str("loc|\{code}|\{cabinet}|\{shelf}|\{zone_type}|\{capacity}")
  match self.check_idempotency("create_location", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }
  let id = next_id("loc")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO sample_locations (id, workspace_id, domain_id, code, cabinet, shelf, zone_type, capacity, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, code)
    bind_str(st, 5, cabinet)
    bind_str(st, 6, shelf)
    bind_str(st, 7, zone_type)
    bind_int(st, 8, capacity)
    bind_str(st, 9, note)
    bind_str(st, 10, now)
    bind_str(st, 11, now)
    let _ = st.step() catch {
      _ => {
        st.finalize() catch { _ => () }
        raise @plugin_kit.Conflict("DUPLICATE_LOCATION", "柜位编码 \{code} 已存在")
      }
    }
    st.finalize() catch { _ => () }
    self.record_audit(
      user.userid,
      user.nickname,
      "create_location",
      "sample_location",
      id,
      request_id~,
    )
  })
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["code"] = Json::string(code)
  m["cabinet"] = Json::string(cabinet)
  m["shelf"] = Json::string(shelf)
  m["zone_type"] = Json::string(zone_type)
  m["capacity"] = Json::number(capacity.to_double())
  m["note"] = Json::string(note)
  m["version"] = Json::number(1.0)
  let res = Json::object(m)
  self.save_idempotency("create_location", idem_key, digest, 201, res)
  res
}

///|
pub fn Store::list_sample_requests(
  self : Store,
  status~ : String = "",
  customer~ : String = "",
  q~ : String = "",
  limit~ : Int32 = 100,
) -> Json raise @plugin_kit.ApiFail {
  let eff_limit = if limit <= 0 || limit > 100 { 100 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, title, customer_ref, customer_name, product_ref, product_name, purpose, owner_id, owner_name, requested_on, target_on, target_qty, internal_cost_minor, currency, status, notes, row_version, created_at, updated_at FROM sample_requests WHERE workspace_id = ? AND domain_id = ? ORDER BY updated_at DESC, id DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  let q_low = q.to_lower()
  let cust_low = customer.to_lower()
  while step_row(stmt) {
    let st_val = col_str(stmt, 15)
    let code = col_str(stmt, 1)
    let title = col_str(stmt, 2)
    let cust_ref = col_str(stmt, 3)
    let cust_name = col_str(stmt, 4)
    let prod_ref = col_str(stmt, 5)
    let prod_name = col_str(stmt, 6)
    if status != "" && status != "all" && st_val != status {
      continue
    }
    if cust_low != "" &&
      !cust_ref.to_lower().contains(cust_low) &&
      !cust_name.to_lower().contains(cust_low) {
      continue
    }
    if q_low != "" &&
      !code.to_lower().contains(q_low) &&
      !title.to_lower().contains(q_low) &&
      !cust_name.to_lower().contains(q_low) &&
      !prod_name.to_lower().contains(q_low) &&
      !prod_ref.to_lower().contains(q_low) {
      continue
    }
    let req_id = col_str(stmt, 0)
    // Fetch revision count & latest revision
    let rev_stmt = prepare_stmt(
      self.conn,
      "SELECT id, revision_no, rev_label, status, color, dimensions FROM sample_spec_versions WHERE request_id = ? ORDER BY revision_no DESC",
    )
    bind_str(rev_stmt, 1, req_id)
    let mut rev_count = 0
    let mut latest_rev_id = ""
    let mut latest_rev_label = ""
    let mut latest_rev_status = ""
    let mut latest_color = ""
    let mut latest_dims = ""
    while step_row(rev_stmt) {
      if rev_count == 0 {
        latest_rev_id = col_str(rev_stmt, 0)
        latest_rev_label = col_str(rev_stmt, 2)
        latest_rev_status = col_str(rev_stmt, 3)
        latest_color = col_str(rev_stmt, 4)
        latest_dims = col_str(rev_stmt, 5)
      }
      rev_count = rev_count + 1
    }
    rev_stmt.finalize() catch { _ => () }

    // Count physical units across all versions of this request
    let u_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM sample_units u JOIN sample_spec_versions v ON u.spec_version_id = v.id WHERE v.request_id = ?",
    )
    bind_str(u_stmt, 1, req_id)
    let mut unit_count = 0
    if step_row(u_stmt) {
      unit_count = col_int(u_stmt, 0)
    }
    u_stmt.finalize() catch { _ => () }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(req_id)
    m["code"] = Json::string(code)
    m["title"] = Json::string(title)
    m["customer_ref"] = Json::string(cust_ref)
    m["customer_name"] = Json::string(cust_name)
    m["product_ref"] = Json::string(prod_ref)
    m["product_name"] = Json::string(prod_name)
    m["purpose"] = Json::string(col_str(stmt, 7))
    m["owner_id"] = Json::number(col_int(stmt, 8).to_double())
    m["owner_name"] = Json::string(col_str(stmt, 9))
    m["requested_on"] = Json::string(col_str(stmt, 10))
    m["target_on"] = Json::string(col_str(stmt, 11))
    m["target_qty"] = Json::number(col_int(stmt, 12).to_double())
    m["internal_cost_minor"] = Json::number(col_int64(stmt, 13).to_double())
    m["currency"] = Json::string(col_str(stmt, 14))
    m["status"] = Json::string(st_val)
    m["notes"] = Json::string(col_str(stmt, 16))
    m["version"] = Json::number(col_int(stmt, 17).to_double())
    m["created_at"] = Json::string(col_str(stmt, 18))
    m["updated_at"] = Json::string(col_str(stmt, 19))
    m["revision_count"] = Json::number(rev_count.to_double())
    m["latest_spec_id"] = Json::string(latest_rev_id)
    m["latest_rev_label"] = Json::string(latest_rev_label)
    m["latest_rev_status"] = Json::string(latest_rev_status)
    m["latest_color"] = Json::string(latest_color)
    m["latest_dimensions"] = Json::string(latest_dims)
    m["unit_count"] = Json::number(unit_count.to_double())
    let actions : Array[Json] = [Json::string("create_revision")]
    if st_val == "draft" && unit_count == 0 {
      actions.push(Json::string("delete_draft"))
    }
    m["allowed_actions"] = Json::array(actions)
    items.push(Json::object(m))
    if items.length() >= eff_limit {
      break
    }
  }
  stmt.finalize() catch { _ => () }

  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
pub fn Store::create_sample_request(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  // Tier D: AI may create drafts, authorized humans too
  require_request_writer(user, "create_sample_request")
  let code = j_str(body, "code").to_upper()
  let title = j_str(body, "title")
  let customer_ref = j_str(body, "customer_ref", def="CUST-NEW")
  let customer_name = j_str(body, "customer_name")
  let product_ref = j_str(body, "product_ref", def="SKU-NEW")
  let product_name = j_str(body, "product_name", def=title)
  let purpose = j_str(body, "purpose", def="产前打样")
  let requested_on = j_str(
    body,
    "requested_on",
    def=@plugin_kit.format_date_utc(@plugin_kit.now_sec()),
  )
  let target_on = j_str(body, "target_on", def=requested_on)
  let target_qty = j_int(body, "target_qty", def=2)
  let internal_cost_minor = j_int64(body, "internal_cost_minor", def=0L)
  let currency = j_str(body, "currency", def="CNY")
  let notes = j_str(body, "notes")
  // Optional initial spec fields (Rev A draft)
  let dimensions = j_str(body, "dimensions")
  let material = j_str(body, "material")
  let color = j_str(body, "color")
  let tolerance = j_str(body, "tolerance", def="±2mm")
  let reference_manifest = match body.get("reference_manifest") {
    Some(arr) => arr.stringify()
    None => "[]"
  }

  if title == "" || customer_name == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_FIELDS",
      "打样标题与客户名称为必填项",
    )
  }
  if target_qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_QTY", "目标打样数量必须为正整数")
  }
  if internal_cost_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_COST", "内部成本参考不可为负")
  }

  let final_code = if code == "" {
    "SP-\{@plugin_kit.now_sec() % 100000L}"
  } else {
    code
  }
  let digest = sha256_str(
    "req|\{final_code}|\{title}|\{customer_ref}|\{customer_name}|\{product_ref}|\{target_qty}|\{dimensions}|\{material}|\{color}",
  )
  match self.check_idempotency("create_sample_request", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let req_id = next_id("req")
  let spec_id = next_id("spec")
  let now = @plugin_kit.now_iso()
  let spec_obj : Map[String, Json] = Map([])
  spec_obj["dimensions"] = Json::string(dimensions)
  spec_obj["material"] = Json::string(material)
  spec_obj["color"] = Json::string(color)
  spec_obj["tolerance"] = Json::string(tolerance)
  let spec_json = Json::object(spec_obj).stringify()
  let spec_digest = compute_spec_digest(
    req_id,
    1,
    "A",
    dimensions,
    material,
    color,
    tolerance,
    spec_json,
    reference_manifest,
  )

  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO sample_requests (id, workspace_id, domain_id, code, title, customer_ref, customer_name, product_ref, product_name, purpose, owner_id, owner_name, requested_on, target_on, target_qty, internal_cost_minor, currency, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, req_id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, final_code)
    bind_str(st, 5, title)
    bind_str(st, 6, customer_ref)
    bind_str(st, 7, customer_name)
    bind_str(st, 8, product_ref)
    bind_str(st, 9, product_name)
    bind_str(st, 10, purpose)
    bind_int(st, 11, user.userid)
    bind_str(st, 12, user.nickname)
    bind_str(st, 13, requested_on)
    bind_str(st, 14, target_on)
    bind_int(st, 15, target_qty)
    bind_int64(st, 16, internal_cost_minor)
    bind_str(st, 17, currency)
    bind_str(st, 18, "draft")
    bind_str(st, 19, notes)
    bind_str(st, 20, now)
    bind_str(st, 21, now)
    let _ = st.step() catch {
      _ => {
        st.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "DUPLICATE_REQUEST_CODE",
          "打样需求编号 \{final_code} 已存在",
        )
      }
    }
    st.finalize() catch { _ => () }

    let st_v = prepare_stmt(
      self.conn,
      "INSERT INTO sample_spec_versions (id, workspace_id, domain_id, request_id, revision_no, rev_label, dimensions, material, color, tolerance, spec_json, diff_summary, change_reason, reference_manifest, digest_sha256, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_v, 1, spec_id)
    bind_str(st_v, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_v, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_v, 4, req_id)
    bind_int(st_v, 5, 1)
    bind_str(st_v, 6, "A")
    bind_str(st_v, 7, dimensions)
    bind_str(st_v, 8, material)
    bind_str(st_v, 9, color)
    bind_str(st_v, 10, tolerance)
    bind_str(st_v, 11, spec_json)
    bind_str(st_v, 12, "初始版本 A 草稿")
    bind_str(st_v, 13, "新建打样需求")
    bind_str(st_v, 14, reference_manifest)
    bind_str(st_v, 15, spec_digest)
    bind_str(st_v, 16, "draft")
    bind_str(st_v, 17, now)
    bind_str(st_v, 18, now)
    step_and_finalize(st_v)

    self.record_audit(
      user.userid,
      user.nickname,
      "create_sample_request",
      "sample_request",
      req_id,
      source=if user.is_ai { "ai_draft" } else { "ui" },
      request_id~,
    )
  })

  let res = self.get_sample_request(req_id, user)
  self.save_idempotency("create_sample_request", idem_key, digest, 201, res)
  res
}

///|
pub fn Store::get_sample_request(
  self : Store,
  req_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, title, customer_ref, customer_name, product_ref, product_name, purpose, owner_id, owner_name, requested_on, target_on, target_qty, internal_cost_minor, currency, status, notes, row_version, created_at, updated_at FROM sample_requests WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(stmt, 1, req_id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到打样需求")
  }
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(stmt, 0))
  m["code"] = Json::string(col_str(stmt, 1))
  m["title"] = Json::string(col_str(stmt, 2))
  m["customer_ref"] = Json::string(col_str(stmt, 3))
  m["customer_name"] = Json::string(col_str(stmt, 4))
  m["product_ref"] = Json::string(col_str(stmt, 5))
  m["product_name"] = Json::string(col_str(stmt, 6))
  m["purpose"] = Json::string(col_str(stmt, 7))
  m["owner_id"] = Json::number(col_int(stmt, 8).to_double())
  m["owner_name"] = Json::string(col_str(stmt, 9))
  m["requested_on"] = Json::string(col_str(stmt, 10))
  m["target_on"] = Json::string(col_str(stmt, 11))
  m["target_qty"] = Json::number(col_int(stmt, 12).to_double())
  // AI caller gets redacted internal cost
  if !user.is_ai {
    m["internal_cost_minor"] = Json::number(col_int64(stmt, 13).to_double())
  }
  m["currency"] = Json::string(col_str(stmt, 14))
  let req_status = col_str(stmt, 15)
  m["status"] = Json::string(req_status)
  m["notes"] = Json::string(col_str(stmt, 16))
  m["version"] = Json::number(col_int(stmt, 17).to_double())
  m["created_at"] = Json::string(col_str(stmt, 18))
  m["updated_at"] = Json::string(col_str(stmt, 19))
  stmt.finalize() catch { _ => () }

  // Spec versions + builds + receipts + confirmations + grants + units
  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT id, revision_no, rev_label, dimensions, material, color, tolerance, spec_json, diff_summary, change_reason, reference_manifest, digest_sha256, status, approved_by, approved_by_name, approved_at, row_version, created_at, updated_at FROM sample_spec_versions WHERE request_id = ? ORDER BY revision_no DESC",
  )
  bind_str(v_stmt, 1, req_id)
  let versions : Array[Json] = []
  while step_row(v_stmt) {
    let vid = col_str(v_stmt, 0)
    let v_status = col_str(v_stmt, 12)
    let vm : Map[String, Json] = Map([])
    vm["id"] = Json::string(vid)
    vm["request_id"] = Json::string(req_id)
    vm["revision_no"] = Json::number(col_int(v_stmt, 1).to_double())
    vm["rev_label"] = Json::string(col_str(v_stmt, 2))
    vm["dimensions"] = Json::string(col_str(v_stmt, 3))
    vm["material"] = Json::string(col_str(v_stmt, 4))
    vm["color"] = Json::string(col_str(v_stmt, 5))
    vm["tolerance"] = Json::string(col_str(v_stmt, 6))
    vm["spec"] = parse_json_or_empty_obj(col_str(v_stmt, 7))
    vm["diff_summary"] = Json::string(col_str(v_stmt, 8))
    vm["change_reason"] = Json::string(col_str(v_stmt, 9))
    vm["reference_manifest"] = parse_json_or_empty_arr(col_str(v_stmt, 10))
    vm["digest_sha256"] = Json::string(col_str(v_stmt, 11))
    vm["status"] = Json::string(v_status)
    vm["approved_by"] = Json::number(col_int(v_stmt, 13).to_double())
    vm["approved_by_name"] = Json::string(col_str(v_stmt, 14))
    vm["approved_at"] = Json::string(col_str(v_stmt, 15))
    vm["version"] = Json::number(col_int(v_stmt, 16).to_double())
    vm["created_at"] = Json::string(col_str(v_stmt, 17))
    vm["updated_at"] = Json::string(col_str(v_stmt, 18))

    // Builds for this spec version
    let b_stmt = prepare_stmt(
      self.conn,
      "SELECT id, round_no, source_type, source_ref, factory_name, planned_qty, expected_on, cost_estimate_minor, currency, progress_pct, delay_reason, status, row_version, created_at, updated_at FROM sample_builds WHERE spec_version_id = ? ORDER BY round_no DESC",
    )
    bind_str(b_stmt, 1, vid)
    let builds : Array[Json] = []
    while step_row(b_stmt) {
      let bid = col_str(b_stmt, 0)
      let bm : Map[String, Json] = Map([])
      bm["id"] = Json::string(bid)
      bm["spec_version_id"] = Json::string(vid)
      bm["round_no"] = Json::number(col_int(b_stmt, 1).to_double())
      bm["source_type"] = Json::string(col_str(b_stmt, 2))
      bm["source_ref"] = Json::string(col_str(b_stmt, 3))
      bm["factory_name"] = Json::string(col_str(b_stmt, 4))
      bm["planned_qty"] = Json::number(col_int(b_stmt, 5).to_double())
      bm["expected_on"] = Json::string(col_str(b_stmt, 6))
      if !user.is_ai {
        bm["cost_estimate_minor"] = Json::number(col_int64(b_stmt, 7).to_double())
      }
      bm["currency"] = Json::string(col_str(b_stmt, 8))
      bm["progress_pct"] = Json::number(col_int(b_stmt, 9).to_double())
      bm["delay_reason"] = Json::string(col_str(b_stmt, 10))
      bm["status"] = Json::string(col_str(b_stmt, 11))
      bm["version"] = Json::number(col_int(b_stmt, 12).to_double())
      bm["created_at"] = Json::string(col_str(b_stmt, 13))
      bm["updated_at"] = Json::string(col_str(b_stmt, 14))

      // Receipts for this build
      let rc_stmt = prepare_stmt(
        self.conn,
        "SELECT id, received_qty, accepted_qty, rejected_qty, rejected_note, evidence_ref, measured_json, inspected_by, inspected_by_name, inspected_at FROM sample_receipts WHERE build_id = ? ORDER BY inspected_at DESC",
      )
      bind_str(rc_stmt, 1, bid)
      let receipts : Array[Json] = []
      while step_row(rc_stmt) {
        let rm : Map[String, Json] = Map([])
        rm["id"] = Json::string(col_str(rc_stmt, 0))
        rm["received_qty"] = Json::number(col_int(rc_stmt, 1).to_double())
        rm["accepted_qty"] = Json::number(col_int(rc_stmt, 2).to_double())
        rm["rejected_qty"] = Json::number(col_int(rc_stmt, 3).to_double())
        rm["rejected_note"] = Json::string(col_str(rc_stmt, 4))
        rm["evidence_ref"] = Json::string(col_str(rc_stmt, 5))
        rm["measured"] = parse_json_or_empty_obj(col_str(rc_stmt, 6))
        rm["inspected_by"] = Json::number(col_int(rc_stmt, 7).to_double())
        rm["inspected_by_name"] = Json::string(col_str(rc_stmt, 8))
        rm["inspected_at"] = Json::string(col_str(rc_stmt, 9))
        receipts.push(Json::object(rm))
      }
      rc_stmt.finalize() catch { _ => () }
      bm["receipts"] = Json::array(receipts)
      builds.push(Json::object(bm))
    }
    b_stmt.finalize() catch { _ => () }
    vm["builds"] = Json::array(builds)

    // Customer confirmations for this exact spec version
    let cf_stmt = prepare_stmt(
      self.conn,
      "SELECT id, shipment_id, grant_id, result, conditions, comments, evidence_ref, spec_digest, confirmed_by, confirmed_at, source FROM customer_confirmations WHERE spec_version_id = ? ORDER BY confirmed_at DESC",
    )
    bind_str(cf_stmt, 1, vid)
    let confs : Array[Json] = []
    let mut has_unconditional = false
    while step_row(cf_stmt) {
      let r = col_str(cf_stmt, 3)
      if r == "accepted" {
        has_unconditional = true
      }
      let cm : Map[String, Json] = Map([])
      cm["id"] = Json::string(col_str(cf_stmt, 0))
      cm["spec_version_id"] = Json::string(vid)
      cm["shipment_id"] = Json::string(col_str(cf_stmt, 1))
      cm["grant_id"] = Json::string(col_str(cf_stmt, 2))
      cm["result"] = Json::string(r)
      cm["conditions"] = Json::string(col_str(cf_stmt, 4))
      cm["comments"] = Json::string(col_str(cf_stmt, 5))
      cm["evidence_ref"] = Json::string(col_str(cf_stmt, 6))
      cm["spec_digest"] = Json::string(col_str(cf_stmt, 7))
      cm["confirmed_by"] = Json::string(col_str(cf_stmt, 8))
      cm["confirmed_at"] = Json::string(col_str(cf_stmt, 9))
      cm["source"] = Json::string(col_str(cf_stmt, 10))
      confs.push(Json::object(cm))
    }
    cf_stmt.finalize() catch { _ => () }
    vm["confirmations"] = Json::array(confs)
    vm["has_unconditional_confirmation"] = Json::boolean(has_unconditional)

    // Active/historical grants (NEVER expose token_digest raw token; only metadata)
    let gr_stmt = prepare_stmt(
      self.conn,
      "SELECT id, shipment_id, expires_at, used_at, revoked_at, use_count, max_uses, created_at FROM confirmation_grants WHERE spec_version_id = ? ORDER BY created_at DESC",
    )
    bind_str(gr_stmt, 1, vid)
    let grants : Array[Json] = []
    while step_row(gr_stmt) {
      let gm : Map[String, Json] = Map([])
      gm["id"] = Json::string(col_str(gr_stmt, 0))
      gm["shipment_id"] = Json::string(col_str(gr_stmt, 1))
      gm["expires_at"] = Json::string(col_str(gr_stmt, 2))
      let used = col_str(gr_stmt, 3)
      let revoked = col_str(gr_stmt, 4)
      gm["used_at"] = Json::string(used)
      gm["revoked_at"] = Json::string(revoked)
      gm["use_count"] = Json::number(col_int(gr_stmt, 5).to_double())
      gm["max_uses"] = Json::number(col_int(gr_stmt, 6).to_double())
      gm["status"] = Json::string(
        if revoked != "" {
          "revoked"
        } else if used != "" {
          "used"
        } else {
          "active"
        },
      )
      gm["created_at"] = Json::string(col_str(gr_stmt, 7))
      grants.push(Json::object(gm))
    }
    gr_stmt.finalize() catch { _ => () }
    vm["confirmation_grants"] = Json::array(grants)

    // Units linked to this spec version
    let u_stmt = prepare_stmt(
      self.conn,
      "SELECT u.id, u.unit_code, u.custody_status, u.location_id, COALESCE(l.code, ''), u.current_holder_name, u.condition, u.sealed, u.notes, u.row_version FROM sample_units u LEFT JOIN sample_locations l ON u.location_id = l.id WHERE u.spec_version_id = ? ORDER BY u.unit_code ASC",
    )
    bind_str(u_stmt, 1, vid)
    let ulist : Array[Json] = []
    while step_row(u_stmt) {
      let um : Map[String, Json] = Map([])
      um["id"] = Json::string(col_str(u_stmt, 0))
      um["unit_code"] = Json::string(col_str(u_stmt, 1))
      um["custody_status"] = Json::string(col_str(u_stmt, 2))
      um["location_id"] = Json::string(col_str(u_stmt, 3))
      um["location_code"] = Json::string(col_str(u_stmt, 4))
      um["current_holder_name"] = Json::string(col_str(u_stmt, 5))
      um["condition"] = Json::string(col_str(u_stmt, 6))
      um["sealed"] = Json::boolean(col_bool(u_stmt, 7))
      um["notes"] = Json::string(col_str(u_stmt, 8))
      um["version"] = Json::number(col_int(u_stmt, 9).to_double())
      ulist.push(Json::object(um))
    }
    u_stmt.finalize() catch { _ => () }
    vm["units"] = Json::array(ulist)

    let v_acts : Array[Json] = []
    if v_status == "draft" {
      v_acts.push(Json::string("approve_spec"))
    }
    if v_status == "frozen" {
      v_acts.push(Json::string("create_build"))
      v_acts.push(Json::string("record_feedback"))
      v_acts.push(Json::string("create_confirmation_grant"))
    }
    vm["allowed_actions"] = Json::array(v_acts)
    versions.push(Json::object(vm))
  }
  v_stmt.finalize() catch { _ => () }
  m["spec_versions"] = Json::array(versions)
  m["allowed_actions"] = Json::array([Json::string("create_revision")])
  Json::object(m)
}

///|
pub fn Store::create_spec_revision(
  self : Store,
  req_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_request_writer(user, "create_spec_revision")
  // Verify request exists
  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT status FROM sample_requests WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(r_stmt, 1, req_id)
  bind_str(r_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(r_stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(r_stmt) {
    r_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到打样需求")
  }
  let req_status = col_str(r_stmt, 0)
  r_stmt.finalize() catch { _ => () }
  if req_status == "cancelled" || req_status == "closed" {
    raise @plugin_kit.Conflict(
      "REQUEST_CLOSED",
      "已关闭或已取消的打样需求不可新增技术修订版",
    )
  }

  let dimensions = j_str(body, "dimensions")
  let material = j_str(body, "material")
  let color = j_str(body, "color")
  let tolerance = j_str(body, "tolerance", def="±2mm")
  let diff_summary = j_str(body, "diff_summary")
  let change_reason = j_str(body, "change_reason")
  if change_reason == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_CHANGE_REASON",
      "新增技术修订版必须说明改样原因",
    )
  }
  let reference_manifest = match body.get("reference_manifest") {
    Some(arr) => arr.stringify()
    None => "[]"
  }

  let digest_in = sha256_str(
    "rev|\{req_id}|\{dimensions}|\{material}|\{color}|\{tolerance}|\{diff_summary}|\{change_reason}",
  )
  match self.check_idempotency("create_spec_revision", idem_key, digest_in) {
    Some(cached) => return cached
    None => ()
  }

  // Next revision number
  let n_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM sample_spec_versions WHERE request_id = ?",
  )
  bind_str(n_stmt, 1, req_id)
  let mut max_no = 0
  if step_row(n_stmt) {
    max_no = col_int(n_stmt, 0)
  }
  n_stmt.finalize() catch { _ => () }
  let next_no = max_no + 1
  let custom_label = j_str(body, "rev_label")
  let rev_label = if custom_label != "" {
    custom_label
  } else {
    let letters = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"]
    if next_no >= 1 && next_no <= letters.length() {
      letters[next_no - 1]
    } else {
      "R\{next_no}"
    }
  }

  let spec_obj : Map[String, Json] = Map([])
  spec_obj["dimensions"] = Json::string(dimensions)
  spec_obj["material"] = Json::string(material)
  spec_obj["color"] = Json::string(color)
  spec_obj["tolerance"] = Json::string(tolerance)
  let spec_json = Json::object(spec_obj).stringify()
  let spec_digest = compute_spec_digest(
    req_id,
    next_no,
    rev_label,
    dimensions,
    material,
    color,
    tolerance,
    spec_json,
    reference_manifest,
  )

  let spec_id = next_id("spec")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO sample_spec_versions (id, workspace_id, domain_id, request_id, revision_no, rev_label, dimensions, material, color, tolerance, spec_json, diff_summary, change_reason, reference_manifest, digest_sha256, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, spec_id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, req_id)
    bind_int(st, 5, next_no)
    bind_str(st, 6, rev_label)
    bind_str(st, 7, dimensions)
    bind_str(st, 8, material)
    bind_str(st, 9, color)
    bind_str(st, 10, tolerance)
    bind_str(st, 11, spec_json)
    bind_str(st, 12, diff_summary)
    bind_str(st, 13, change_reason)
    bind_str(st, 14, reference_manifest)
    bind_str(st, 15, spec_digest)
    bind_str(st, 16, "draft")
    bind_str(st, 17, now)
    bind_str(st, 18, now)
    step_and_finalize(st)

    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_requests SET status = 'clarifying', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, req_id)
    step_and_finalize(up)

    self.record_audit(
      user.userid,
      user.nickname,
      "create_spec_revision",
      "sample_spec_version",
      spec_id,
      reason=change_reason,
      source=if user.is_ai { "ai_draft" } else { "ui" },
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(spec_id)
  out["request_id"] = Json::string(req_id)
  out["revision_no"] = Json::number(next_no.to_double())
  out["rev_label"] = Json::string(rev_label)
  out["dimensions"] = Json::string(dimensions)
  out["material"] = Json::string(material)
  out["color"] = Json::string(color)
  out["tolerance"] = Json::string(tolerance)
  out["diff_summary"] = Json::string(diff_summary)
  out["change_reason"] = Json::string(change_reason)
  out["digest_sha256"] = Json::string(spec_digest)
  out["status"] = Json::string("draft")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)
  self.save_idempotency("create_spec_revision", idem_key, digest_in, 201, res)
  res
}

///|
/// Freeze a draft technical spec version (draft -> frozen), superseding any prior frozen revision on the same request.
pub fn Store::approve_sample_spec(
  self : Store,
  spec_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_spec_approver(user, "approve_sample_spec")
  let expected_version = j_int(body, "expected_version", def=0)
  let reason = j_str(body, "reason", def="冻结技术规格版次用于制样与确认")

  let digest = sha256_str("approve_spec|\{spec_id}|\{expected_version}|\{reason}")
  match self.check_idempotency("approve_sample_spec", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT request_id, revision_no, rev_label, status, row_version, digest_sha256 FROM sample_spec_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(stmt, 1, spec_id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到技术版本")
  }
  let req_id = col_str(stmt, 0)
  let rev_no = col_int(stmt, 1)
  let rev_label = col_str(stmt, 2)
  let status = col_str(stmt, 3)
  let row_ver = col_int(stmt, 4)
  let spec_digest = col_str(stmt, 5)
  stmt.finalize() catch { _ => () }

  if expected_version > 0 && expected_version != row_ver {
    raise @plugin_kit.Conflict(
      "VERSION_CONFLICT",
      "技术版本已被更新，请刷新后重试",
    )
  }
  if status == "frozen" {
    raise @plugin_kit.Conflict("ALREADY_FROZEN", "该技术版本已冻结且不可修改")
  }
  if status == "superseded" {
    raise @plugin_kit.Conflict(
      "SPEC_SUPERSEDED",
      "已被替代的历史版本不可重新冻结，请新建修订版",
    )
  }

  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    // Supersede any previously frozen version of this request
    let sup = prepare_stmt(
      self.conn,
      "UPDATE sample_spec_versions SET status = 'superseded', updated_at = ?, row_version = row_version + 1 WHERE request_id = ? AND status = 'frozen' AND id != ?",
    )
    bind_str(sup, 1, now)
    bind_str(sup, 2, req_id)
    bind_str(sup, 3, spec_id)
    step_and_finalize(sup)

    // Freeze target version
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_spec_versions SET status = 'frozen', approved_by = ?, approved_by_name = ?, approved_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(up, 1, user.userid)
    bind_str(up, 2, user.nickname)
    bind_str(up, 3, now)
    bind_str(up, 4, now)
    bind_str(up, 5, spec_id)
    bind_int(up, 6, row_ver)
    step_and_finalize(up)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "并发冻结冲突，请刷新重试")
    }

    let up_req = prepare_stmt(
      self.conn,
      "UPDATE sample_requests SET status = 'approved', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(up_req, 1, now)
    bind_str(up_req, 2, req_id)
    step_and_finalize(up_req)

    self.record_audit(
      user.userid,
      user.nickname,
      "approve_sample_spec",
      "sample_spec_version",
      spec_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason~,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(spec_id)
  out["request_id"] = Json::string(req_id)
  out["revision_no"] = Json::number(rev_no.to_double())
  out["rev_label"] = Json::string(rev_label)
  out["status"] = Json::string("frozen")
  out["digest_sha256"] = Json::string(spec_digest)
  out["approved_by"] = Json::number(user.userid.to_double())
  out["approved_by_name"] = Json::string(user.nickname)
  out["approved_at"] = Json::string(now)
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("approve_sample_spec", idem_key, digest, 200, res)
  res
}

///|
/// Create a sample build round against a FROZEN spec version.
pub fn Store::create_sample_build(
  self : Store,
  spec_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_build_writer(user, "create_sample_build")
  let source_type = j_str(body, "source_type", def="external_factory")
  let source_ref = j_str(body, "source_ref")
  let factory_name = j_str(body, "factory_name", def="内部样品间")
  let planned_qty = j_int(body, "planned_qty", def=1)
  let expected_on = j_str(
    body,
    "expected_on",
    def=@plugin_kit.format_date_utc(@plugin_kit.now_sec() + 7L * 86400L),
  )
  let cost_estimate_minor = j_int64(body, "cost_estimate_minor", def=0L)
  let currency = j_str(body, "currency", def="CNY")

  if source_type != "in_house" && source_type != "external_factory" {
    raise @plugin_kit.BadRequest(
      "INVALID_SOURCE_TYPE",
      "制样来源仅支持 in_house 或 external_factory",
    )
  }
  if planned_qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_PLANNED_QTY", "计划打样件数必须大于 0")
  }
  if cost_estimate_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_COST", "制样参考费用不可为负")
  }

  let digest = sha256_str(
    "bld|\{spec_id}|\{source_type}|\{source_ref}|\{factory_name}|\{planned_qty}|\{expected_on}",
  )
  match self.check_idempotency("create_sample_build", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let s_stmt = prepare_stmt(
    self.conn,
    "SELECT request_id, status FROM sample_spec_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(s_stmt, 1, spec_id)
  bind_str(s_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(s_stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(s_stmt) {
    s_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到技术版本")
  }
  let req_id = col_str(s_stmt, 0)
  let spec_status = col_str(s_stmt, 1)
  s_stmt.finalize() catch { _ => () }
  if spec_status != "frozen" {
    raise @plugin_kit.Conflict(
      "SPEC_NOT_FROZEN",
      "仅已冻结（frozen）的技术版本可下达制样轮次",
    )
  }

  let rn_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(round_no), 0) FROM sample_builds WHERE spec_version_id = ?",
  )
  bind_str(rn_stmt, 1, spec_id)
  let mut max_round = 0
  if step_row(rn_stmt) {
    max_round = col_int(rn_stmt, 0)
  }
  rn_stmt.finalize() catch { _ => () }
  let round_no = max_round + 1
  let build_id = next_id("bld")
  let now = @plugin_kit.now_iso()

  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO sample_builds (id, workspace_id, domain_id, spec_version_id, round_no, source_type, source_ref, factory_name, planned_qty, expected_on, cost_estimate_minor, currency, progress_pct, delay_reason, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, build_id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, spec_id)
    bind_int(st, 5, round_no)
    bind_str(st, 6, source_type)
    bind_str(st, 7, source_ref)
    bind_str(st, 8, factory_name)
    bind_int(st, 9, planned_qty)
    bind_str(st, 10, expected_on)
    bind_int64(st, 11, cost_estimate_minor)
    bind_str(st, 12, currency)
    bind_int(st, 13, 0)
    bind_str(st, 14, "")
    bind_str(st, 15, "planned")
    bind_str(st, 16, now)
    bind_str(st, 17, now)
    step_and_finalize(st)

    let up_req = prepare_stmt(
      self.conn,
      "UPDATE sample_requests SET status = 'sampling', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(up_req, 1, now)
    bind_str(up_req, 2, req_id)
    step_and_finalize(up_req)

    self.record_audit(
      user.userid,
      user.nickname,
      "create_sample_build",
      "sample_build",
      build_id,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(build_id)
  out["spec_version_id"] = Json::string(spec_id)
  out["round_no"] = Json::number(round_no.to_double())
  out["source_type"] = Json::string(source_type)
  out["source_ref"] = Json::string(source_ref)
  out["factory_name"] = Json::string(factory_name)
  out["planned_qty"] = Json::number(planned_qty.to_double())
  out["expected_on"] = Json::string(expected_on)
  out["status"] = Json::string("planned")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)
  self.save_idempotency("create_sample_build", idem_key, digest, 201, res)
  res
}

///|
pub fn Store::record_build_progress(
  self : Store,
  build_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_build_writer(user, "record_build_progress")
  let progress_pct = j_int(body, "progress_pct", def=50)
  let expected_on = j_str(body, "expected_on")
  let delay_reason = j_str(body, "delay_reason")
  if progress_pct < 0 || progress_pct > 100 {
    raise @plugin_kit.BadRequest("INVALID_PROGRESS", "进度百分比须在 0~100 之间")
  }
  let digest = sha256_str(
    "bprog|\{build_id}|\{progress_pct}|\{expected_on}|\{delay_reason}",
  )
  match self.check_idempotency("record_build_progress", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, expected_on, row_version FROM sample_builds WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(stmt, 1, build_id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到制样单")
  }
  let status = col_str(stmt, 0)
  let cur_exp = col_str(stmt, 1)
  let row_ver = col_int(stmt, 2)
  stmt.finalize() catch { _ => () }
  if status == "accepted" || status == "returned_for_rework" {
    raise @plugin_kit.Conflict("BUILD_FINISHED", "已终结的制样轮次不可再更新进度")
  }
  let final_exp = if expected_on == "" { cur_exp } else { expected_on }
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_builds SET progress_pct = ?, expected_on = ?, delay_reason = ?, status = 'working', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(up, 1, progress_pct)
    bind_str(up, 2, final_exp)
    bind_str(up, 3, delay_reason)
    bind_str(up, 4, now)
    bind_str(up, 5, build_id)
    bind_int(up, 6, row_ver)
    step_and_finalize(up)
    self.record_audit(
      user.userid,
      user.nickname,
      "record_build_progress",
      "sample_build",
      build_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason=delay_reason,
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(build_id)
  out["progress_pct"] = Json::number(progress_pct.to_double())
  out["expected_on"] = Json::string(final_exp)
  out["delay_reason"] = Json::string(delay_reason)
  out["status"] = Json::string("working")
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("record_build_progress", idem_key, digest, 200, res)
  res
}

///|
/// Receive sample units from a build round (SA-06):
/// - received_qty == accepted_qty + rejected_qty (all non-negative ints)
/// - Creates unique physical `sample_units` ONLY for `accepted_qty` (NEVER from planned_qty, NEVER for rejected_qty!)
/// - Rejected qty is recorded with evidence/quarantine note and does NOT create borrowable units.
/// - If accepted_qty == 0 and rejected_qty > 0 -> build becomes `returned_for_rework`.
pub fn Store::receive_sample_units(
  self : Store,
  build_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_build_writer(user, "receive_sample_units")
  let received_qty = j_int(body, "received_qty", def=-1)
  let accepted_qty = j_int(body, "accepted_qty", def=-1)
  let rejected_qty = j_int(body, "rejected_qty", def=-1)
  let location_id = j_str(body, "location_id", def="loc_cab_b2")
  let rejected_note = j_str(body, "rejected_note")
  let evidence_ref = j_str(body, "evidence_ref")
  let measured_json = match body.get("measured") {
    Some(j) => j.stringify()
    None => "{}"
  }
  let explicit_codes = j_str_array(body, "unit_codes")

  if received_qty < 0 || accepted_qty < 0 || rejected_qty < 0 {
    raise @plugin_kit.BadRequest(
      "NEGATIVE_QTY",
      "收件数、验收通过数与拒收数必须为非负整数",
    )
  }
  if received_qty == 0 {
    raise @plugin_kit.BadRequest("ZERO_RECEIVED", "本次收样件数必须大于 0")
  }
  if received_qty != accepted_qty + rejected_qty {
    raise @plugin_kit.BadRequest(
      "RECEIPT_CONSERVATION_FAILED",
      "收件数量（\{received_qty}）必须严格等于验收通过（\{accepted_qty}）+ 拒收待处置（\{rejected_qty}）",
    )
  }
  if rejected_qty > 0 && rejected_note == "" && evidence_ref == "" {
    raise @plugin_kit.BadRequest(
      "REJECTED_EVIDENCE_REQUIRED",
      "存在拒收样品时必须填写拒收隔离说明或留存证据编号",
    )
  }
  if explicit_codes.length() > 0 && explicit_codes.length() != accepted_qty {
    raise @plugin_kit.BadRequest(
      "UNIT_CODES_COUNT_MISMATCH",
      "指定的实物码数量（\{explicit_codes.length()}）必须等于验收通过件数（\{accepted_qty}）",
    )
  }

  let digest = sha256_str(
    "rcpt|\{build_id}|\{received_qty}|\{accepted_qty}|\{rejected_qty}|\{location_id}|\{explicit_codes.join(",")}",
  )
  match self.check_idempotency("receive_sample_units", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  // Verify build & spec & location
  let b_stmt = prepare_stmt(
    self.conn,
    "SELECT b.spec_version_id, b.planned_qty, b.status, b.row_version, b.factory_name, v.rev_label, r.code FROM sample_builds b JOIN sample_spec_versions v ON b.spec_version_id = v.id JOIN sample_requests r ON v.request_id = r.id WHERE b.id = ? AND b.workspace_id = ? AND b.domain_id = ?",
  )
  bind_str(b_stmt, 1, build_id)
  bind_str(b_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(b_stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(b_stmt) {
    b_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到制样单")
  }
  let spec_id = col_str(b_stmt, 0)
  let _planned_qty = col_int(b_stmt, 1)
  let b_status = col_str(b_stmt, 2)
  let row_ver = col_int(b_stmt, 3)
  let factory_name = col_str(b_stmt, 4)
  let rev_label = col_str(b_stmt, 5)
  let req_code = col_str(b_stmt, 6)
  b_stmt.finalize() catch { _ => () }

  if b_status == "accepted" || b_status == "returned_for_rework" {
    raise @plugin_kit.Conflict(
      "BUILD_ALREADY_RECEIVED",
      "该制样轮次已收样终结，返工请创建新制样轮次",
    )
  }

  // Ensure location exists
  let loc_chk = prepare_stmt(
    self.conn,
    "SELECT id FROM sample_locations WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(loc_chk, 1, location_id)
  bind_str(loc_chk, 2, DEFAULT_WORKSPACE_ID)
  bind_str(loc_chk, 3, DEFAULT_DOMAIN_ID)
  let mut resolved_loc = ""
  if step_row(loc_chk) {
    resolved_loc = col_str(loc_chk, 0)
  }
  loc_chk.finalize() catch { _ => () }
  if resolved_loc == "" {
    // Fallback to first general location
    let fl = prepare_stmt(
      self.conn,
      "SELECT id FROM sample_locations WHERE workspace_id = ? AND domain_id = ? ORDER BY CASE WHEN zone_type='general' THEN 0 ELSE 1 END, code ASC LIMIT 1",
    )
    bind_str(fl, 1, DEFAULT_WORKSPACE_ID)
    bind_str(fl, 2, DEFAULT_DOMAIN_ID)
    if step_row(fl) {
      resolved_loc = col_str(fl, 0)
    }
    fl.finalize() catch { _ => () }
  }
  if resolved_loc == "" {
    raise @plugin_kit.BadRequest("NO_LOCATION", "请先配置至少一个样品柜位")
  }

  // Count existing units on this spec_version for sequential auto-code generation
  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM sample_units WHERE spec_version_id = ?",
  )
  bind_str(cnt_stmt, 1, spec_id)
  let mut existing_cnt = 0
  if step_row(cnt_stmt) {
    existing_cnt = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }

  let receipt_id = next_id("rcpt")
  let now = @plugin_kit.now_iso()
  let next_build_status = if accepted_qty > 0 {
    "accepted"
  } else {
    "returned_for_rework"
  }
  let created_units : Array[Json] = []

  let prefix = req_code.replace_all(old="-", new="")

  self.with_tx(fn() {
    let st_rc = prepare_stmt(
      self.conn,
      "INSERT INTO sample_receipts (id, workspace_id, domain_id, build_id, received_qty, accepted_qty, rejected_qty, rejected_note, evidence_ref, measured_json, inspected_by, inspected_by_name, inspected_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_rc, 1, receipt_id)
    bind_str(st_rc, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_rc, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_rc, 4, build_id)
    bind_int(st_rc, 5, received_qty)
    bind_int(st_rc, 6, accepted_qty)
    bind_int(st_rc, 7, rejected_qty)
    bind_str(st_rc, 8, rejected_note)
    bind_str(st_rc, 9, evidence_ref)
    bind_str(st_rc, 10, measured_json)
    bind_int(st_rc, 11, user.userid)
    bind_str(st_rc, 12, user.nickname)
    bind_str(st_rc, 13, now)
    bind_str(st_rc, 14, now)
    bind_str(st_rc, 15, now)
    step_and_finalize(st_rc)

    for i = 0; i < accepted_qty; i = i + 1 {
      let uid = next_id("unit")
      let seq = existing_cnt + i + 1
      let seq_str = if seq < 10 { "0\{seq}" } else { "\{seq}" }
      let ucode = if explicit_codes.length() > 0 {
        explicit_codes[i].to_upper()
      } else {
        "\{prefix}-\{rev_label}-\{seq_str}"
      }
      let st_u = prepare_stmt(
        self.conn,
        "INSERT INTO sample_units (id, workspace_id, domain_id, unit_code, spec_version_id, receipt_id, custody_status, location_id, current_holder_id, current_holder_name, condition, sealed, measured_json, photo_file_id, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(st_u, 1, uid)
      bind_str(st_u, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st_u, 3, DEFAULT_DOMAIN_ID)
      bind_str(st_u, 4, ucode)
      bind_str(st_u, 5, spec_id)
      bind_str(st_u, 6, receipt_id)
      bind_str(st_u, 7, "available")
      bind_str(st_u, 8, resolved_loc)
      bind_int(st_u, 9, user.userid)
      bind_str(st_u, 10, user.nickname)
      bind_str(st_u, 11, "good")
      bind_int(st_u, 12, 0)
      bind_str(st_u, 13, measured_json)
      bind_str(st_u, 14, "")
      bind_str(st_u, 15, "收样验收通过自动建档")
      bind_str(st_u, 16, now)
      bind_str(st_u, 17, now)
      let _ = st_u.step() catch {
        _ => {
          st_u.finalize() catch { _ => () }
          raise @plugin_kit.Conflict(
            "DUPLICATE_UNIT_CODE",
            "实物码 \{ucode} 已存在，不可重复贴码",
          )
        }
      }
      st_u.finalize() catch { _ => () }

      self.record_custody_event(
        uid,
        "rcpt:\{receipt_id}:\{ucode}",
        "",
        "available",
        factory_name,
        user.nickname,
        "收样验收通过入库",
        user.userid,
        user.nickname,
      )

      let um : Map[String, Json] = Map([])
      um["id"] = Json::string(uid)
      um["unit_code"] = Json::string(ucode)
      um["spec_version_id"] = Json::string(spec_id)
      um["custody_status"] = Json::string("available")
      um["location_id"] = Json::string(resolved_loc)
      created_units.push(Json::object(um))
    }

    let up_b = prepare_stmt(
      self.conn,
      "UPDATE sample_builds SET status = ?, progress_pct = 100, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up_b, 1, next_build_status)
    bind_str(up_b, 2, now)
    bind_str(up_b, 3, build_id)
    bind_int(up_b, 4, row_ver)
    step_and_finalize(up_b)

    self.record_audit(
      user.userid,
      user.nickname,
      "receive_sample_units",
      "sample_receipt",
      receipt_id,
      reason="实收 \{received_qty} 件（通过 \{accepted_qty}，拒收 \{rejected_qty}）",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["receipt_id"] = Json::string(receipt_id)
  out["build_id"] = Json::string(build_id)
  out["build_status"] = Json::string(next_build_status)
  out["received_qty"] = Json::number(received_qty.to_double())
  out["accepted_qty"] = Json::number(accepted_qty.to_double())
  out["rejected_qty"] = Json::number(rejected_qty.to_double())
  out["rejected_note"] = Json::string(rejected_note)
  out["created_units"] = Json::array(created_units)
  let res = Json::object(out)
  self.save_idempotency("receive_sample_units", idem_key, digest, 201, res)
  res
}

///|
pub fn Store::list_sample_units(
  self : Store,
  custody_status~ : String = "",
  spec_version_id~ : String = "",
  location_id~ : String = "",
  unit_code~ : String = "",
  q~ : String = "",
  limit~ : Int32 = 100,
) -> Json raise @plugin_kit.ApiFail {
  let eff_limit = if limit <= 0 || limit > 100 { 100 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT u.id, u.unit_code, u.spec_version_id, u.receipt_id, u.custody_status,
      #|       u.location_id, COALESCE(l.code, ''), COALESCE(l.cabinet, ''), COALESCE(l.shelf, ''),
      #|       u.current_holder_id, u.current_holder_name, u.condition, u.sealed, u.notes,
      #|       u.row_version, u.created_at, u.updated_at,
      #|       v.rev_label, v.color, v.dimensions, v.status,
      #|       r.id, r.code, r.title, r.customer_name,
      #|       COALESCE(c.claim_type, ''), COALESCE(c.claim_id, '')
      #|FROM sample_units u
      #|JOIN sample_spec_versions v ON u.spec_version_id = v.id
      #|JOIN sample_requests r ON v.request_id = r.id
      #|LEFT JOIN sample_locations l ON u.location_id = l.id
      #|LEFT JOIN unit_claims c ON u.id = c.unit_id
      #|WHERE u.workspace_id = ? AND u.domain_id = ?
      #|ORDER BY u.unit_code ASC
    ),
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  let q_low = q.to_lower()
  let uc_low = unit_code.to_lower()
  while step_row(stmt) {
    let ucode = col_str(stmt, 1)
    let svid = col_str(stmt, 2)
    let cst = col_str(stmt, 4)
    let loc_id = col_str(stmt, 5)
    let rcode = col_str(stmt, 22)
    let rtitle = col_str(stmt, 23)
    let cname = col_str(stmt, 24)
    if custody_status != "" && custody_status != "all" && cst != custody_status {
      continue
    }
    if spec_version_id != "" && svid != spec_version_id {
      continue
    }
    if location_id != "" && location_id != "all" && loc_id != location_id {
      continue
    }
    if uc_low != "" && ucode.to_lower() != uc_low {
      continue
    }
    if q_low != "" &&
      !ucode.to_lower().contains(q_low) &&
      !rcode.to_lower().contains(q_low) &&
      !rtitle.to_lower().contains(q_low) &&
      !cname.to_lower().contains(q_low) {
      continue
    }
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["unit_code"] = Json::string(ucode)
    m["spec_version_id"] = Json::string(svid)
    m["receipt_id"] = Json::string(col_str(stmt, 3))
    m["custody_status"] = Json::string(cst)
    m["location_id"] = Json::string(loc_id)
    m["location_code"] = Json::string(col_str(stmt, 6))
    m["location_label"] = Json::string("\{col_str(stmt, 7)} / \{col_str(stmt, 8)}")
    m["current_holder_id"] = Json::number(col_int(stmt, 9).to_double())
    m["current_holder_name"] = Json::string(col_str(stmt, 10))
    m["condition"] = Json::string(col_str(stmt, 11))
    m["sealed"] = Json::boolean(col_bool(stmt, 12))
    m["notes"] = Json::string(col_str(stmt, 13))
    m["version"] = Json::number(col_int(stmt, 14).to_double())
    m["created_at"] = Json::string(col_str(stmt, 15))
    m["updated_at"] = Json::string(col_str(stmt, 16))
    m["rev_label"] = Json::string(col_str(stmt, 17))
    m["color"] = Json::string(col_str(stmt, 18))
    m["dimensions"] = Json::string(col_str(stmt, 19))
    m["spec_status"] = Json::string(col_str(stmt, 20))
    m["request_id"] = Json::string(col_str(stmt, 21))
    m["request_code"] = Json::string(rcode)
    m["request_title"] = Json::string(rtitle)
    m["customer_name"] = Json::string(cname)
    let claim_type = col_str(stmt, 25)
    m["active_claim_type"] = Json::string(claim_type)
    m["active_claim_id"] = Json::string(col_str(stmt, 26))

    let acts : Array[Json] = []
    if cst == "available" && claim_type == "" {
      acts.push(Json::string("ship"))
      acts.push(Json::string("loan"))
      acts.push(Json::string("seal_golden"))
    }
    if cst == "at_customer" {
      acts.push(Json::string("customer_return"))
      acts.push(Json::string("request_disposition"))
    }
    if cst == "quarantine" || cst == "lost" {
      acts.push(Json::string("request_disposition"))
    }
    m["allowed_actions"] = Json::array(acts)
    items.push(Json::object(m))
    if items.length() >= eff_limit {
      break
    }
  }
  stmt.finalize() catch { _ => () }

  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// C5 deleteDraft: ONLY allowed for unreferenced draft `sample_request` or `sample_spec_version`.
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "delete_draft")
  require_request_writer(user, "delete_draft")
  if kind == "sample_request" {
    let st = prepare_stmt(
      self.conn,
      "SELECT status FROM sample_requests WHERE id = ? AND workspace_id = ? AND domain_id = ?",
    )
    bind_str(st, 1, id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    if !step_row(st) {
      st.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到草稿需求")
    }
    let status = col_str(st, 0)
    st.finalize() catch { _ => () }
    if status != "draft" {
      raise @plugin_kit.Conflict("NOT_DRAFT", "仅未引用的草稿需求允许删除")
    }
    let ref_chk = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM sample_builds b JOIN sample_spec_versions v ON b.spec_version_id = v.id WHERE v.request_id = ?",
    )
    bind_str(ref_chk, 1, id)
    let mut b_cnt = 0
    if step_row(ref_chk) {
      b_cnt = col_int(ref_chk, 0)
    }
    ref_chk.finalize() catch { _ => () }
    if b_cnt > 0 {
      raise @plugin_kit.Conflict("DRAFT_REFERENCED", "已存在制样或下游引用，不可删除")
    }
    self.with_tx(fn() {
      let d1 = prepare_stmt(
        self.conn,
        "DELETE FROM sample_spec_versions WHERE request_id = ?",
      )
      bind_str(d1, 1, id)
      step_and_finalize(d1)
      let d2 = prepare_stmt(self.conn, "DELETE FROM sample_requests WHERE id = ?")
      bind_str(d2, 1, id)
      step_and_finalize(d2)
      self.record_audit(
        user.userid,
        user.nickname,
        "delete_draft",
        "sample_request",
        id,
        request_id~,
      )
    })
    let out : Map[String, Json] = Map([])
    out["deleted"] = Json::boolean(true)
    out["kind"] = Json::string(kind)
    out["id"] = Json::string(id)
    return Json::object(out)
  }
  if kind == "sample_spec_version" {
    let st = prepare_stmt(
      self.conn,
      "SELECT status FROM sample_spec_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?",
    )
    bind_str(st, 1, id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    if !step_row(st) {
      st.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到技术版本草稿")
    }
    let status = col_str(st, 0)
    st.finalize() catch { _ => () }
    if status != "draft" {
      raise @plugin_kit.Conflict("NOT_DRAFT", "已冻结或历史技术版本不可删除")
    }
    self.with_tx(fn() {
      let d1 = prepare_stmt(
        self.conn,
        "DELETE FROM sample_spec_versions WHERE id = ?",
      )
      bind_str(d1, 1, id)
      step_and_finalize(d1)
      self.record_audit(
        user.userid,
        user.nickname,
        "delete_draft",
        "sample_spec_version",
        id,
        request_id~,
      )
    })
    let out : Map[String, Json] = Map([])
    out["deleted"] = Json::boolean(true)
    out["kind"] = Json::string(kind)
    out["id"] = Json::string(id)
    return Json::object(out)
  }
  raise @plugin_kit.BadRequest(
    "INVALID_DRAFT_KIND",
    "仅支持删除 sample_request 或 sample_spec_version 类型的未引用草稿",
  )
}
