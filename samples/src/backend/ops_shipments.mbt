///|
/// Sample Shipments, Atomic `unit_claims` Reservation, Tracking Events vs Physical Receipt Separation,
/// Manual Customer Feedback (evidence required), and High-Entropy Single-Use Public Confirmation Grants
/// with SHA-256 Digest Storage, Replay Idempotency, Mismatch 409, and Immediate Revocation (SA-01, SA-02, SA-03, SA-05).

///|
pub fn Store::list_sample_shipments(
  self : Store,
  user : AuthUser,
  status~ : String = "",
  request_id~ : String = "",
  q~ : String = "",
  limit~ : Int32 = 100,
) -> Json raise @plugin_kit.ApiFail {
  let eff_limit = if limit <= 0 || limit > 100 { 100 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT s.id, s.code, s.request_id, s.spec_version_id, s.customer_ref, s.customer_name,
      #|       s.address_ref, s.recipient_name, s.recipient_phone_masked, s.shipping_address,
      #|       s.carrier, s.tracking_no, s.freight_cost_minor, s.currency,
      #|       s.dispatched_at, s.delivered_at, s.physical_received_at, s.status, s.notes,
      #|       s.row_version, s.created_at, s.updated_at,
      #|       r.code, r.title, v.rev_label, v.digest_sha256
      #|FROM sample_shipments s
      #|JOIN sample_requests r ON s.request_id = r.id
      #|JOIN sample_spec_versions v ON s.spec_version_id = v.id
      #|WHERE s.workspace_id = ? AND s.domain_id = ?
      #|ORDER BY s.updated_at DESC, s.id DESC
    ),
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  let q_low = q.to_lower()
  while step_row(stmt) {
    let sh_id = col_str(stmt, 0)
    let code = col_str(stmt, 1)
    let rid = col_str(stmt, 2)
    let cname = col_str(stmt, 5)
    let tracking = col_str(stmt, 11)
    let st_val = col_str(stmt, 17)
    if status != "" && status != "all" && st_val != status {
      continue
    }
    if request_id != "" && rid != request_id {
      continue
    }
    if q_low != "" &&
      !code.to_lower().contains(q_low) &&
      !cname.to_lower().contains(q_low) &&
      !tracking.to_lower().contains(q_low) &&
      !col_str(stmt, 22).to_lower().contains(q_low) {
      continue
    }

    // Units in this shipment
    let u_stmt = prepare_stmt(
      self.conn,
      "SELECT u.id, u.unit_code, u.custody_status FROM shipment_items si JOIN sample_units u ON si.unit_id = u.id WHERE si.shipment_id = ? ORDER BY u.unit_code ASC",
    )
    bind_str(u_stmt, 1, sh_id)
    let sh_units : Array[Json] = []
    while step_row(u_stmt) {
      let um : Map[String, Json] = Map([])
      um["id"] = Json::string(col_str(u_stmt, 0))
      um["unit_code"] = Json::string(col_str(u_stmt, 1))
      um["custody_status"] = Json::string(col_str(u_stmt, 2))
      sh_units.push(Json::object(um))
    }
    u_stmt.finalize() catch { _ => () }

    // Tracking events
    let t_stmt = prepare_stmt(
      self.conn,
      "SELECT id, source_key, occurred_at, location, status, note FROM tracking_events WHERE shipment_id = ? ORDER BY occurred_at DESC",
    )
    bind_str(t_stmt, 1, sh_id)
    let tev : Array[Json] = []
    while step_row(t_stmt) {
      let tm : Map[String, Json] = Map([])
      tm["id"] = Json::string(col_str(t_stmt, 0))
      tm["source_key"] = Json::string(col_str(t_stmt, 1))
      tm["occurred_at"] = Json::string(col_str(t_stmt, 2))
      tm["location"] = Json::string(col_str(t_stmt, 3))
      tm["status"] = Json::string(col_str(t_stmt, 4))
      tm["note"] = Json::string(col_str(t_stmt, 5))
      tev.push(Json::object(tm))
    }
    t_stmt.finalize() catch { _ => () }

    let raw_addr = col_str(stmt, 9)
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(sh_id)
    m["code"] = Json::string(code)
    m["request_id"] = Json::string(rid)
    m["spec_version_id"] = Json::string(col_str(stmt, 3))
    m["customer_ref"] = Json::string(col_str(stmt, 4))
    m["customer_name"] = Json::string(cname)
    m["address_ref"] = Json::string(col_str(stmt, 6))
    m["recipient_name"] = Json::string(col_str(stmt, 7))
    m["recipient_phone_masked"] = Json::string(col_str(stmt, 8))
    // C2 / C7: Customer shipping address requires explicit address viewing permission
    m["shipping_address"] = Json::string(
      if !user.is_ai && user.can_view_address {
        raw_addr
      } else {
        mask_address(raw_addr)
      },
    )
    m["address_redacted"] = Json::boolean(user.is_ai || !user.can_view_address)
    m["carrier"] = Json::string(col_str(stmt, 10))
    m["tracking_no"] = Json::string(tracking)
    if !user.is_ai {
      m["freight_cost_minor"] = Json::number(col_int64(stmt, 12).to_double())
    }
    m["currency"] = Json::string(col_str(stmt, 13))
    m["dispatched_at"] = Json::string(col_str(stmt, 14))
    m["delivered_at"] = Json::string(col_str(stmt, 15))
    m["physical_received_at"] = Json::string(col_str(stmt, 16))
    m["status"] = Json::string(st_val)
    m["notes"] = Json::string(col_str(stmt, 18))
    m["version"] = Json::number(col_int(stmt, 19).to_double())
    m["created_at"] = Json::string(col_str(stmt, 20))
    m["updated_at"] = Json::string(col_str(stmt, 21))
    m["request_code"] = Json::string(col_str(stmt, 22))
    m["request_title"] = Json::string(col_str(stmt, 23))
    m["rev_label"] = Json::string(col_str(stmt, 24))
    m["spec_digest"] = Json::string(col_str(stmt, 25))
    m["units"] = Json::array(sh_units)
    m["tracking_events"] = Json::array(tev)

    let acts : Array[Json] = []
    if st_val == "reserved" {
      acts.push(Json::string("dispatch"))
    }
    if st_val == "in_transit" || st_val == "delivered" {
      acts.push(Json::string("record_tracking"))
      acts.push(Json::string("confirm_physical_receipt"))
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
/// Preview a shipment before committing (Tier D: AI or human). Checks unit availability, claim conflicts, spec consistency.
pub fn Store::preview_sample_shipment(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let unit_ids = j_str_array(body, "unit_ids")
  if unit_ids.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_UNITS", "请选择至少一件待寄实物")
  }
  let checks : Array[Json] = []
  let issues : Array[Json] = []
  let mut common_spec_id = ""
  let mut common_req_id = ""
  let mut all_ok = true

  for uid in unit_ids {
    let st = prepare_stmt(
      self.conn,
      "SELECT u.unit_code, u.spec_version_id, u.custody_status, u.sealed, v.request_id, v.rev_label, v.status, COALESCE(c.claim_type, ''), COALESCE(c.claim_id, '') FROM sample_units u JOIN sample_spec_versions v ON u.spec_version_id = v.id LEFT JOIN unit_claims c ON u.id = c.unit_id WHERE u.id = ? AND u.workspace_id = ? AND u.domain_id = ?",
    )
    bind_str(st, 1, uid)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    if !step_row(st) {
      st.finalize() catch { _ => () }
      all_ok = false
      issues.push(Json::string("实物 \{uid} 不存在"))
      continue
    }
    let ucode = col_str(st, 0)
    let svid = col_str(st, 1)
    let cst = col_str(st, 2)
    let sealed = col_bool(st, 3)
    let rid = col_str(st, 4)
    let rev_label = col_str(st, 5)
    let spec_st = col_str(st, 6)
    let claim_type = col_str(st, 7)
    let claim_id = col_str(st, 8)
    st.finalize() catch { _ => () }

    let mut ok = true
    let mut reason = "可用"
    if sealed || cst == "sealed" {
      ok = false
      reason = "已封存金样，未经独立解封审批不可寄出"
    } else if cst != "available" {
      ok = false
      reason = "当前保管状态为 \{cst}，不可寄出"
    } else if claim_type != "" {
      ok = false
      reason = "已被 \{claim_type}(\{claim_id}) 独占占用"
    } else if spec_st != "frozen" {
      ok = false
      reason = "关联技术版次非冻结状态（\{spec_st}）"
    }

    if common_spec_id == "" {
      common_spec_id = svid
      common_req_id = rid
    } else if common_spec_id != svid {
      ok = false
      reason = "单次寄样仅允许同一技术修订版次的实物"
    }

    if !ok {
      all_ok = false
      issues.push(Json::string("\{ucode}: \{reason}"))
    }
    let cm : Map[String, Json] = Map([])
    cm["unit_id"] = Json::string(uid)
    cm["unit_code"] = Json::string(ucode)
    cm["rev_label"] = Json::string(rev_label)
    cm["custody_status"] = Json::string(cst)
    cm["eligible"] = Json::boolean(ok)
    cm["reason"] = Json::string(reason)
    checks.push(Json::object(cm))
  }

  let out : Map[String, Json] = Map([])
  out["eligible"] = Json::boolean(all_ok)
  out["request_id"] = Json::string(common_req_id)
  out["spec_version_id"] = Json::string(common_spec_id)
  out["address_permission_granted"] = Json::boolean(
    !user.is_ai && user.can_view_address,
  )
  out["units"] = Json::array(checks)
  out["issues"] = Json::array(issues)
  Json::object(out)
}

///|
/// Create a sample shipment and atomically claim units in `unit_claims` inside one transaction (SA-03).
pub fn Store::create_sample_shipment(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "create_sample_shipment")
  let unit_ids = j_str_array(body, "unit_ids")
  if unit_ids.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_UNITS", "必须选择至少一件实物")
  }
  let recipient_name = j_str(body, "recipient_name")
  let recipient_phone_masked = j_str(body, "recipient_phone_masked")
  let shipping_address = j_str(body, "shipping_address")
  let address_ref = j_str(body, "address_ref", def="ADDR-MANUAL")
  let carrier = j_str(body, "carrier")
  let freight_cost_minor = j_int64(body, "freight_cost_minor", def=0L)
  let notes = j_str(body, "notes")
  let custom_code = j_str(body, "code").to_upper()

  if recipient_name == "" {
    raise @plugin_kit.BadRequest("MISSING_RECIPIENT", "收件人名称不能为空")
  }
  if freight_cost_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_FREIGHT", "快递参考费不可为负")
  }

  let digest = sha256_str(
    "shp|\{unit_ids.join(",")}| \{recipient_name}|\{address_ref}|\{carrier}|\{notes}",
  )
  match self.check_idempotency("create_sample_shipment", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let sh_id = next_id("shp")
  let sh_code = if custom_code != "" {
    custom_code
  } else {
    "SHP-\{@plugin_kit.now_sec() % 100000L}"
  }
  let now = @plugin_kit.now_iso()
  let mut resolved_req_id = ""
  let mut resolved_spec_id = ""
  let mut resolved_cust_ref = ""
  let mut resolved_cust_name = ""

  self.with_tx(fn() {
    // 1. Validate every unit and check single spec_version_id
    let unit_meta : Array[(String, String, String, Int32)] = []
    for uid in unit_ids {
      let st = prepare_stmt(
        self.conn,
        "SELECT u.unit_code, u.spec_version_id, u.custody_status, u.sealed, u.current_holder_name, u.row_version, v.request_id, v.status, r.customer_ref, r.customer_name FROM sample_units u JOIN sample_spec_versions v ON u.spec_version_id = v.id JOIN sample_requests r ON v.request_id = r.id WHERE u.id = ? AND u.workspace_id = ? AND u.domain_id = ?",
      )
      bind_str(st, 1, uid)
      bind_str(st, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st, 3, DEFAULT_DOMAIN_ID)
      if !step_row(st) {
        st.finalize() catch { _ => () }
        raise @plugin_kit.NotFound("未找到实物 \{uid}")
      }
      let ucode = col_str(st, 0)
      let svid = col_str(st, 1)
      let cst = col_str(st, 2)
      let sealed = col_bool(st, 3)
      let holder = col_str(st, 4)
      let uver = col_int(st, 5)
      let rid = col_str(st, 6)
      let spec_st = col_str(st, 7)
      let cref = col_str(st, 8)
      let cname = col_str(st, 9)
      st.finalize() catch { _ => () }

      if sealed || cst == "sealed" {
        raise @plugin_kit.Conflict(
          "GOLDEN_SEALED",
          "金样 \{ucode} 已封存，未经独立解封审批严禁寄出",
        )
      }
      if cst != "available" {
        raise @plugin_kit.Conflict(
          "UNIT_NOT_AVAILABLE",
          "实物 \{ucode} 当前状态为 \{cst}，仅在库可用（available）实物可寄出",
        )
      }
      if spec_st != "frozen" {
        raise @plugin_kit.Conflict(
          "SPEC_NOT_FROZEN",
          "实物 \{ucode} 关联技术版次未冻结，不可寄出",
        )
      }
      if resolved_spec_id == "" {
        resolved_spec_id = svid
        resolved_req_id = rid
        resolved_cust_ref = cref
        resolved_cust_name = cname
      } else if resolved_spec_id != svid {
        raise @plugin_kit.BadRequest(
          "MIXED_SPEC_VERSIONS",
          "同一寄样单只允许包含同一技术修订版本的实物",
        )
      }
      unit_meta.push((uid, ucode, holder, uver))
    }

    // 2. Insert shipment record
    let st_sh = prepare_stmt(
      self.conn,
      "INSERT INTO sample_shipments (id, workspace_id, domain_id, code, request_id, spec_version_id, customer_ref, customer_name, address_ref, recipient_name, recipient_phone_masked, shipping_address, carrier, tracking_no, freight_cost_minor, currency, status, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_sh, 1, sh_id)
    bind_str(st_sh, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_sh, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_sh, 4, sh_code)
    bind_str(st_sh, 5, resolved_req_id)
    bind_str(st_sh, 6, resolved_spec_id)
    bind_str(st_sh, 7, resolved_cust_ref)
    bind_str(st_sh, 8, resolved_cust_name)
    bind_str(st_sh, 9, address_ref)
    bind_str(st_sh, 10, recipient_name)
    bind_str(st_sh, 11, recipient_phone_masked)
    bind_str(st_sh, 12, shipping_address)
    bind_str(st_sh, 13, carrier)
    bind_str(st_sh, 14, "")
    bind_int64(st_sh, 15, freight_cost_minor)
    bind_str(st_sh, 16, "CNY")
    bind_str(st_sh, 17, "reserved")
    bind_str(st_sh, 18, notes)
    bind_int(st_sh, 19, user.userid)
    bind_str(st_sh, 20, now)
    bind_str(st_sh, 21, now)
    let _ = st_sh.step() catch {
      _ => {
        st_sh.finalize() catch { _ => () }
        raise @plugin_kit.Conflict("DUPLICATE_SHIPMENT_CODE", "寄样单号已存在")
      }
    }
    st_sh.finalize() catch { _ => () }

    // 3. Atomically lock each unit in `unit_claims` (PRIMARY KEY unit_id) & move to `reserved`
    for um in unit_meta {
      let (uid, ucode, old_holder, uver) = um
      let st_clm = prepare_stmt(
        self.conn,
        "INSERT INTO unit_claims (unit_id, workspace_id, domain_id, claim_type, claim_id, created_at) VALUES (?,?,?,?,?,?)",
      )
      bind_str(st_clm, 1, uid)
      bind_str(st_clm, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st_clm, 3, DEFAULT_DOMAIN_ID)
      bind_str(st_clm, 4, "shipment")
      bind_str(st_clm, 5, sh_id)
      bind_str(st_clm, 6, now)
      let _ = st_clm.step() catch {
        _ => {
          st_clm.finalize() catch { _ => () }
          raise @plugin_kit.Conflict(
            "UNIT_CLAIM_CONFLICT",
            "实物 \{ucode} 已被其他寄样单或借样单独占，无法重复占用",
          )
        }
      }
      st_clm.finalize() catch { _ => () }

      let st_si = prepare_stmt(
        self.conn,
        "INSERT INTO shipment_items (id, workspace_id, domain_id, shipment_id, unit_id, created_at) VALUES (?,?,?,?,?,?)",
      )
      bind_str(st_si, 1, next_id("shpi"))
      bind_str(st_si, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st_si, 3, DEFAULT_DOMAIN_ID)
      bind_str(st_si, 4, sh_id)
      bind_str(st_si, 5, uid)
      bind_str(st_si, 6, now)
      step_and_finalize(st_si)

      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'reserved', current_holder_id = ?, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
      )
      bind_int(up_u, 1, user.userid)
      bind_str(up_u, 2, user.nickname)
      bind_str(up_u, 3, now)
      bind_str(up_u, 4, uid)
      bind_int(up_u, 5, uver)
      step_and_finalize(up_u)
      if changes_count(self.conn) == 0 {
        raise @plugin_kit.Conflict("VERSION_CONFLICT", "实物 \{ucode} 并发状态冲突")
      }

      self.record_custody_event(
        uid,
        "shp:reserve:\{sh_id}:\{uid}",
        "available",
        "reserved",
        old_holder,
        user.nickname,
        "创建寄样单 \{sh_code} 预留",
        user.userid,
        user.nickname,
      )
    }

    self.record_audit(
      user.userid,
      user.nickname,
      "create_sample_shipment",
      "sample_shipment",
      sh_id,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(sh_id)
  out["code"] = Json::string(sh_code)
  out["request_id"] = Json::string(resolved_req_id)
  out["spec_version_id"] = Json::string(resolved_spec_id)
  out["customer_name"] = Json::string(resolved_cust_name)
  out["status"] = Json::string("reserved")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)
  self.save_idempotency("create_sample_shipment", idem_key, digest, 201, res)
  res
}

///|
pub fn Store::dispatch_sample_shipment(
  self : Store,
  sh_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "dispatch_sample_shipment")
  let carrier = j_str(body, "carrier")
  let tracking_no = j_str(body, "tracking_no")
  if carrier == "" || tracking_no == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_CARRIER_INFO",
      "发运必须填写承运商与运单号",
    )
  }
  let digest = sha256_str("disp|\{sh_id}|\{carrier}|\{tracking_no}")
  match self.check_idempotency("dispatch_sample_shipment", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }
  let st = prepare_stmt(
    self.conn,
    "SELECT code, request_id, status, row_version FROM sample_shipments WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, sh_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到寄样单")
  }
  let sh_code = col_str(st, 0)
  let req_id = col_str(st, 1)
  let status = col_str(st, 2)
  let row_ver = col_int(st, 3)
  st.finalize() catch { _ => () }

  if status != "reserved" {
    raise @plugin_kit.Conflict("INVALID_SHIPMENT_STATE", "仅预留状态寄样单可执行发运")
  }
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_shipments SET carrier = ?, tracking_no = ?, dispatched_at = ?, status = 'in_transit', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up, 1, carrier)
    bind_str(up, 2, tracking_no)
    bind_str(up, 3, now)
    bind_str(up, 4, now)
    bind_str(up, 5, sh_id)
    bind_int(up, 6, row_ver)
    step_and_finalize(up)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "寄样单并发发运冲突")
    }

    // Move shipment units from reserved -> in_transit
    let u_stmt = prepare_stmt(
      self.conn,
      "SELECT u.id, u.current_holder_name FROM shipment_items si JOIN sample_units u ON si.unit_id = u.id WHERE si.shipment_id = ?",
    )
    bind_str(u_stmt, 1, sh_id)
    let uids : Array[(String, String)] = []
    while step_row(u_stmt) {
      uids.push((col_str(u_stmt, 0), col_str(u_stmt, 1)))
    }
    u_stmt.finalize() catch { _ => () }

    for pair in uids {
      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'in_transit', current_holder_id = 0, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up_u, 1, carrier)
      bind_str(up_u, 2, now)
      bind_str(up_u, 3, pair.0)
      step_and_finalize(up_u)

      self.record_custody_event(
        pair.0,
        "shp:dispatch:\{sh_id}:\{pair.0}",
        "reserved",
        "in_transit",
        pair.1,
        carrier,
        "寄样单 \{sh_code} 发运（\{carrier} \{tracking_no}）",
        user.userid,
        user.nickname,
      )
    }

    let up_r = prepare_stmt(
      self.conn,
      "UPDATE sample_requests SET status = 'customer_review', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND status IN ('approved','sampling','clarifying')",
    )
    bind_str(up_r, 1, now)
    bind_str(up_r, 2, req_id)
    step_and_finalize(up_r)

    self.record_audit(
      user.userid,
      user.nickname,
      "dispatch_sample_shipment",
      "sample_shipment",
      sh_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(sh_id)
  out["code"] = Json::string(sh_code)
  out["carrier"] = Json::string(carrier)
  out["tracking_no"] = Json::string(tracking_no)
  out["dispatched_at"] = Json::string(now)
  out["status"] = Json::string("in_transit")
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("dispatch_sample_shipment", idem_key, digest, 200, res)
  res
}

///|
/// Record a manual carrier tracking event (SA-02):
/// CRITICAL: `status == 'delivered'` ONLY updates shipment logistics status to `delivered`.
/// It NEVER automatically sets `physical_received_at`, moves units to `at_customer`,
/// or creates any `customer_confirmations` record!
pub fn Store::record_sample_tracking(
  self : Store,
  sh_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "record_sample_tracking")
  let ev_status = j_str(body, "status", def="in_transit")
  let occurred_at = j_str(body, "occurred_at", def=@plugin_kit.now_iso())
  let location = j_str(body, "location")
  let note = j_str(body, "note")
  let source_key = j_str(
    body,
    "source_key",
    def="trk_\{sh_id}_\{ev_status}_\{occurred_at}",
  )

  if ev_status != "picked_up" &&
    ev_status != "in_transit" &&
    ev_status != "customs" &&
    ev_status != "out_for_delivery" &&
    ev_status != "delivered" &&
    ev_status != "exception" {
    raise @plugin_kit.BadRequest(
      "INVALID_TRACKING_STATUS",
      "无效物流节点状态：\{ev_status}",
    )
  }

  let digest = sha256_str(
    "trk|\{sh_id}|\{source_key}|\{ev_status}|\{occurred_at}|\{location}",
  )
  match self.check_idempotency("record_sample_tracking", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT status, row_version FROM sample_shipments WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, sh_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到寄样单")
  }
  let cur_status = col_str(st, 0)
  let row_ver = col_int(st, 1)
  st.finalize() catch { _ => () }

  if cur_status == "reserved" || cur_status == "cancelled" {
    raise @plugin_kit.Conflict("NOT_DISPATCHED", "未发运或已取消寄样单不可登记物流节点")
  }

  let ev_id = next_id("trk")
  let now = @plugin_kit.now_iso()
  let next_status = if ev_status == "delivered" && cur_status == "in_transit" {
    "delivered"
  } else {
    cur_status
  }

  self.with_tx(fn() {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO tracking_events (id, workspace_id, domain_id, shipment_id, source_key, occurred_at, location, status, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(ins, 1, ev_id)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, sh_id)
    bind_str(ins, 5, source_key)
    bind_str(ins, 6, occurred_at)
    bind_str(ins, 7, location)
    bind_str(ins, 8, ev_status)
    bind_str(ins, 9, note)
    bind_int(ins, 10, user.userid)
    bind_str(ins, 11, now)
    let _ = ins.step() catch {
      _ => {
        ins.finalize() catch { _ => () }
        raise @plugin_kit.Conflict("DUPLICATE_TRACKING_EVENT", "相同来源键的物流节点已登记")
      }
    }
    ins.finalize() catch { _ => () }

    if ev_status == "delivered" && cur_status == "in_transit" {
      let up = prepare_stmt(
        self.conn,
        "UPDATE sample_shipments SET status = 'delivered', delivered_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up, 1, occurred_at)
      bind_str(up, 2, now)
      bind_str(up, 3, sh_id)
      step_and_finalize(up)
    }

    self.record_audit(
      user.userid,
      user.nickname,
      "record_sample_tracking",
      "sample_shipment",
      sh_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason="物流节点 \{ev_status}（不自动生成客户实收或技术确认）",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["event_id"] = Json::string(ev_id)
  out["shipment_id"] = Json::string(sh_id)
  out["shipment_status"] = Json::string(next_status)
  out["event_status"] = Json::string(ev_status)
  out["auto_confirmed"] = Json::boolean(false)
  out["auto_physical_received"] = Json::boolean(false)
  let res = Json::object(out)
  self.save_idempotency("record_sample_tracking", idem_key, digest, 201, res)
  res
}

///|
/// Confirm physical receipt of sample units by customer (SA-02):
/// Moves shipment -> `received_by_customer`, moves units -> `at_customer`, releases `unit_claims`.
/// Does NOT create technical confirmation!
pub fn Store::confirm_sample_physical_receipt(
  self : Store,
  sh_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "confirm_sample_physical_receipt")
  let received_at = j_str(body, "received_at", def=@plugin_kit.now_iso())
  let receiver_note = j_str(body, "note", def="客户确认实物签收")
  let digest = sha256_str("phy_rcpt|\{sh_id}|\{received_at}|\{receiver_note}")
  match self.check_idempotency("confirm_sample_physical_receipt", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT code, customer_name, status, row_version FROM sample_shipments WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, sh_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到寄样单")
  }
  let sh_code = col_str(st, 0)
  let cust_name = col_str(st, 1)
  let status = col_str(st, 2)
  let row_ver = col_int(st, 3)
  st.finalize() catch { _ => () }

  if status != "in_transit" && status != "delivered" {
    raise @plugin_kit.Conflict(
      "INVALID_SHIPMENT_STATE",
      "仅在途或已妥投寄样单可确认客户实物签收",
    )
  }

  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_shipments SET status = 'received_by_customer', physical_received_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up, 1, received_at)
    bind_str(up, 2, now)
    bind_str(up, 3, sh_id)
    bind_int(up, 4, row_ver)
    step_and_finalize(up)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "并发签收冲突")
    }

    let u_stmt = prepare_stmt(
      self.conn,
      "SELECT u.id, u.current_holder_name FROM shipment_items si JOIN sample_units u ON si.unit_id = u.id WHERE si.shipment_id = ?",
    )
    bind_str(u_stmt, 1, sh_id)
    let uids : Array[(String, String)] = []
    while step_row(u_stmt) {
      uids.push((col_str(u_stmt, 0), col_str(u_stmt, 1)))
    }
    u_stmt.finalize() catch { _ => () }

    for pair in uids {
      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'at_customer', current_holder_id = 0, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up_u, 1, cust_name)
      bind_str(up_u, 2, now)
      bind_str(up_u, 3, pair.0)
      step_and_finalize(up_u)

      // Release shipment claim now that unit is physically at customer
      let del_c = prepare_stmt(
        self.conn,
        "DELETE FROM unit_claims WHERE unit_id = ? AND claim_type = 'shipment' AND claim_id = ?",
      )
      bind_str(del_c, 1, pair.0)
      bind_str(del_c, 2, sh_id)
      step_and_finalize(del_c)

      self.record_custody_event(
        pair.0,
        "shp:receipt:\{sh_id}:\{pair.0}",
        "in_transit",
        "at_customer",
        pair.1,
        cust_name,
        "寄样单 \{sh_code} 客户实物签收：\{receiver_note}",
        user.userid,
        user.nickname,
      )
    }

    self.record_audit(
      user.userid,
      user.nickname,
      "confirm_sample_physical_receipt",
      "sample_shipment",
      sh_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason=receiver_note,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(sh_id)
  out["status"] = Json::string("received_by_customer")
  out["physical_received_at"] = Json::string(received_at)
  out["technical_confirmation_created"] = Json::boolean(false)
  let res = Json::object(out)
  self.save_idempotency("confirm_sample_physical_receipt", idem_key, digest, 200, res)
  res
}

///|
/// Manual customer technical feedback entry (SA-01, SA-02):
/// - Requires non-empty `evidence_ref` (email ID, screenshot file ID, meeting note ref)
/// - Bound strictly to `spec_version_id` and its frozen `digest_sha256`
/// - AI is strictly forbidden from recording customer confirmations!
pub fn Store::record_sample_customer_feedback(
  self : Store,
  spec_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "record_sample_customer_feedback")
  if !(user.is_admin || user.is_sales || user.is_approver || user.is_engineer) {
    raise @plugin_kit.Forbidden("当前账号无权代录客户技术反馈")
  }
  let result = j_str(body, "result")
  let conditions = j_str(body, "conditions")
  let comments = j_str(body, "comments")
  let evidence_ref = j_str(body, "evidence_ref")
  let confirmed_by = j_str(body, "confirmed_by")
  let shipment_id = j_str(body, "shipment_id")

  if result != "accepted" &&
    result != "accepted_with_conditions" &&
    result != "rejected" {
    raise @plugin_kit.BadRequest(
      "INVALID_RESULT",
      "客户反馈结果仅支持 accepted / accepted_with_conditions / rejected",
    )
  }
  if evidence_ref == "" {
    raise @plugin_kit.BadRequest(
      "EVIDENCE_REQUIRED",
      "人工代录客户反馈必须提供来源证据编号（如邮件号、截图附件 ID 或沟通纪要号）",
    )
  }
  if confirmed_by == "" {
    raise @plugin_kit.BadRequest("MISSING_CONFIRMER", "请填写客户确认人姓名")
  }
  if result == "accepted_with_conditions" && conditions == "" {
    raise @plugin_kit.BadRequest(
      "CONDITIONS_REQUIRED",
      "有条件接受必须明确填写附加条件说明",
    )
  }

  let digest_in = sha256_str(
    "fb|\{spec_id}|\{shipment_id}|\{result}|\{conditions}|\{comments}|\{evidence_ref}|\{confirmed_by}",
  )
  match self.check_idempotency("record_sample_customer_feedback", idem_key, digest_in) {
    Some(cached) => return cached
    None => ()
  }

  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT request_id, status, digest_sha256 FROM sample_spec_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(v_stmt, 1, spec_id)
  bind_str(v_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(v_stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(v_stmt) {
    v_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到技术版本")
  }
  let req_id = col_str(v_stmt, 0)
  let spec_status = col_str(v_stmt, 1)
  let spec_digest = col_str(v_stmt, 2)
  v_stmt.finalize() catch { _ => () }

  if spec_status != "frozen" {
    raise @plugin_kit.Conflict(
      "SPEC_NOT_FROZEN",
      "仅已冻结（frozen）的技术版本可记录客户确认结论；草稿或已替代版本不可确认",
    )
  }

  let conf_id = next_id("conf")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO customer_confirmations (id, workspace_id, domain_id, spec_version_id, shipment_id, grant_id, result, conditions, comments, evidence_ref, spec_digest, confirmed_by, confirmed_at, source, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, conf_id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, spec_id)
    bind_str(st, 5, shipment_id)
    bind_str(st, 6, "")
    bind_str(st, 7, result)
    bind_str(st, 8, conditions)
    bind_str(st, 9, comments)
    bind_str(st, 10, evidence_ref)
    bind_str(st, 11, spec_digest)
    bind_str(st, 12, confirmed_by)
    bind_str(st, 13, now)
    bind_str(st, 14, "manual")
    bind_int(st, 15, user.userid)
    bind_str(st, 16, now)
    bind_str(st, 17, now)
    step_and_finalize(st)

    let next_req_status = if result == "accepted" {
      "confirmed"
    } else {
      "clarifying"
    }
    let up_r = prepare_stmt(
      self.conn,
      "UPDATE sample_requests SET status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(up_r, 1, next_req_status)
    bind_str(up_r, 2, now)
    bind_str(up_r, 3, req_id)
    step_and_finalize(up_r)

    self.record_audit(
      user.userid,
      user.nickname,
      "record_sample_customer_feedback",
      "customer_confirmation",
      conf_id,
      reason="结果=\{result}，来源证据=\{evidence_ref}",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(conf_id)
  out["spec_version_id"] = Json::string(spec_id)
  out["shipment_id"] = Json::string(shipment_id)
  out["result"] = Json::string(result)
  out["conditions"] = Json::string(conditions)
  out["comments"] = Json::string(comments)
  out["evidence_ref"] = Json::string(evidence_ref)
  out["spec_digest"] = Json::string(spec_digest)
  out["confirmed_by"] = Json::string(confirmed_by)
  out["confirmed_at"] = Json::string(now)
  out["source"] = Json::string("manual")
  out["eligible_for_golden_seal"] = Json::boolean(result == "accepted")
  let res = Json::object(out)
  self.save_idempotency("record_sample_customer_feedback", idem_key, digest_in, 201, res)
  res
}

///|
/// Explicitly create a single-use high-entropy customer confirmation link for a FROZEN spec version (C7, SA-05).
/// Stores ONLY `sha256(token)` in DB. NEVER logs the raw token!
pub fn Store::create_confirmation_grant_with_token(
  self : Store,
  spec_id : String,
  body : Map[String, Json],
  raw_token : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "create_sample_confirmation_grant")
  if !(user.is_admin || user.is_sales || user.is_approver) {
    raise @plugin_kit.Forbidden("当前账号无权开启外部客户确认链接")
  }
  let shipment_id = j_str(body, "shipment_id")
  let ttl_hours = j_int(body, "expires_in_hours", def=72)
  if ttl_hours <= 0 || ttl_hours > 720 {
    raise @plugin_kit.BadRequest(
      "INVALID_TTL",
      "外链有效期须在 1~720 小时之间",
    )
  }
  let consent_text = j_str(
    body,
    "consent_text",
    def="我方已核对本页展示的技术规格摘要与实物样品，确认所提交意见仅针对该冻结技术版本，正式合同签约仍以双方签署文件为准。",
  )

  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT status, digest_sha256, rev_label FROM sample_spec_versions WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(v_stmt, 1, spec_id)
  bind_str(v_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(v_stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(v_stmt) {
    v_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到技术版本")
  }
  let spec_status = col_str(v_stmt, 0)
  let spec_digest = col_str(v_stmt, 1)
  let rev_label = col_str(v_stmt, 2)
  v_stmt.finalize() catch { _ => () }

  if spec_status != "frozen" {
    raise @plugin_kit.Conflict(
      "SPEC_NOT_FROZEN",
      "仅已冻结（frozen）的技术版本允许生成客户确认外链",
    )
  }

  let grant_id = next_id("grt")
  let token_digest = sha256_str(raw_token)
  let now = @plugin_kit.now_iso()
  let expires_sec = @plugin_kit.now_sec() + ttl_hours.to_int64() * 3600L
  let expires_at = @plugin_kit.format_iso_sec(expires_sec)

  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO confirmation_grants (id, workspace_id, domain_id, spec_version_id, shipment_id, token_digest, spec_digest, consent_text, allowed_actions, max_uses, use_count, expires_at, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, grant_id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, spec_id)
    bind_str(st, 5, shipment_id)
    bind_str(st, 6, token_digest)
    bind_str(st, 7, spec_digest)
    bind_str(st, 8, consent_text)
    bind_str(st, 9, "accepted,accepted_with_conditions,rejected")
    bind_int(st, 10, 1)
    bind_int(st, 11, 0)
    bind_str(st, 12, expires_at)
    bind_int(st, 13, user.userid)
    bind_str(st, 14, now)
    bind_str(st, 15, now)
    step_and_finalize(st)

    // Audit log NEVER contains the raw token!
    self.record_audit(
      user.userid,
      user.nickname,
      "create_confirmation_grant",
      "confirmation_grant",
      grant_id,
      reason="为版次 \{rev_label} 开启一次性客户确认外链（有效期至 \{expires_at}）",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(grant_id)
  out["spec_version_id"] = Json::string(spec_id)
  out["shipment_id"] = Json::string(shipment_id)
  out["spec_digest"] = Json::string(spec_digest)
  out["expires_at"] = Json::string(expires_at)
  out["token"] = Json::string(raw_token) // Returned ONCE at creation time
  out["public_page_path"] = Json::string(
    "/apps/samples/?public_token=\{raw_token}",
  )
  out["public_api_path"] = Json::string(
    "/apps/samples/public/sample-confirmations/\{raw_token}",
  )
  out["status"] = Json::string("active")
  Json::object(out)
}

///|
/// Immediately revoke a confirmation grant so any already-opened browser tab cannot submit or view (SA-05).
pub fn Store::revoke_confirmation_grant(
  self : Store,
  grant_id : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "revoke_sample_confirmation_grant")
  if !(user.is_admin || user.is_sales || user.is_approver) {
    raise @plugin_kit.Forbidden("当前账号无权撤销外部客户确认链接")
  }
  let st = prepare_stmt(
    self.conn,
    "SELECT revoked_at, row_version FROM confirmation_grants WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, grant_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到确认外链授权")
  }
  let already_revoked = col_str(st, 0)
  let row_ver = col_int(st, 1)
  st.finalize() catch { _ => () }

  let now = if already_revoked != "" {
    already_revoked
  } else {
    @plugin_kit.now_iso()
  }
  if already_revoked == "" {
    self.with_tx(fn() {
      let up = prepare_stmt(
        self.conn,
        "UPDATE confirmation_grants SET revoked_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up, 1, now)
      bind_str(up, 2, now)
      bind_str(up, 3, grant_id)
      step_and_finalize(up)
      self.record_audit(
        user.userid,
        user.nickname,
        "revoke_confirmation_grant",
        "confirmation_grant",
        grant_id,
        before_version=row_ver,
        after_version=row_ver + 1,
        reason="管理员/业务员主动撤销客户确认外链",
        request_id~,
      )
    })
  }
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(grant_id)
  out["revoked"] = Json::boolean(true)
  out["revoked_at"] = Json::string(now)
  Json::object(out)
}

///|
/// Public sanitized projection for customer confirmation page (C7, SA-05):
/// - Looks up by SHA-256 digest of token
/// - Rejects revoked or expired tokens
/// - NEVER exposes internal_cost_minor, cost_estimate_minor, freight_cost_minor, other customers, or room stock!
pub fn Store::get_public_confirmation_page(
  self : Store,
  raw_token : String,
) -> Json raise @plugin_kit.ApiFail {
  let trimmed = raw_token.trim().to_owned()
  if trimmed.length() < 16 {
    raise @plugin_kit.NotFound("确认链接无效或已失效")
  }
  let token_digest = sha256_str(trimmed)
  let st = prepare_stmt(
    self.conn,
    (
      #|SELECT g.id, g.spec_version_id, g.shipment_id, g.spec_digest, g.consent_text,
      #|       g.expires_at, g.used_at, g.revoked_at, g.last_confirmation_id,
      #|       v.revision_no, v.rev_label, v.dimensions, v.material, v.color, v.tolerance,
      #|       v.diff_summary, v.reference_manifest, v.status,
      #|       r.code, r.title, r.customer_name, r.product_name, r.purpose
      #|FROM confirmation_grants g
      #|JOIN sample_spec_versions v ON g.spec_version_id = v.id
      #|JOIN sample_requests r ON v.request_id = r.id
      #|WHERE g.token_digest = ? AND g.workspace_id = ? AND g.domain_id = ?
    ),
  )
  bind_str(st, 1, token_digest)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("确认链接无效或已失效")
  }
  let grant_id = col_str(st, 0)
  let spec_id = col_str(st, 1)
  let shipment_id = col_str(st, 2)
  let spec_digest = col_str(st, 3)
  let consent_text = col_str(st, 4)
  let expires_at = col_str(st, 5)
  let used_at = col_str(st, 6)
  let revoked_at = col_str(st, 7)
  let last_conf_id = col_str(st, 8)
  let rev_no = col_int(st, 9)
  let rev_label = col_str(st, 10)
  let dimensions = col_str(st, 11)
  let material = col_str(st, 12)
  let color = col_str(st, 13)
  let tolerance = col_str(st, 14)
  let diff_summary = col_str(st, 15)
  let ref_manifest = col_str(st, 16)
  let spec_status = col_str(st, 17)
  let req_code = col_str(st, 18)
  let req_title = col_str(st, 19)
  let cust_name = col_str(st, 20)
  let prod_name = col_str(st, 21)
  let purpose = col_str(st, 22)
  st.finalize() catch { _ => () }

  if revoked_at != "" {
    raise @plugin_kit.Conflict(
      "GRANT_REVOKED",
      "该确认链接已被撤销，无法继续查看或提交",
    )
  }
  match @plugin_kit.parse_iso_to_sec(expires_at) {
    Some(exp_s) if @plugin_kit.now_sec() > exp_s =>
      raise @plugin_kit.Conflict("GRANT_EXPIRED", "该确认链接已过期")
    _ => ()
  }
  if spec_status != "frozen" && used_at == "" {
    raise @plugin_kit.Conflict(
      "SPEC_SUPERSEDED",
      "该技术版本已变更或被替代，请联系业务员获取新版确认链接",
    )
  }

  // Only list unit codes explicitly in the linked shipment (if any) — never internal room stock!
  let unit_codes : Array[Json] = []
  if shipment_id != "" {
    let ust = prepare_stmt(
      self.conn,
      "SELECT u.unit_code FROM shipment_items si JOIN sample_units u ON si.unit_id = u.id WHERE si.shipment_id = ? ORDER BY u.unit_code ASC",
    )
    bind_str(ust, 1, shipment_id)
    while step_row(ust) {
      unit_codes.push(Json::string(col_str(ust, 0)))
    }
    ust.finalize() catch { _ => () }
  }

  // If already submitted, include sanitized confirmation receipt
  let mut submitted_obj : Json = Json::null()
  if last_conf_id != "" {
    let cst = prepare_stmt(
      self.conn,
      "SELECT id, result, conditions, comments, confirmed_by, confirmed_at FROM customer_confirmations WHERE id = ?",
    )
    bind_str(cst, 1, last_conf_id)
    if step_row(cst) {
      let cm : Map[String, Json] = Map([])
      cm["id"] = Json::string(col_str(cst, 0))
      cm["result"] = Json::string(col_str(cst, 1))
      cm["conditions"] = Json::string(col_str(cst, 2))
      cm["comments"] = Json::string(col_str(cst, 3))
      cm["confirmed_by"] = Json::string(col_str(cst, 4))
      cm["confirmed_at"] = Json::string(col_str(cst, 5))
      submitted_obj = Json::object(cm)
    }
    cst.finalize() catch { _ => () }
  }

  let out : Map[String, Json] = Map([])
  out["grant_id"] = Json::string(grant_id)
  out["request_code"] = Json::string(req_code)
  out["request_title"] = Json::string(req_title)
  out["customer_name"] = Json::string(cust_name)
  out["product_name"] = Json::string(prod_name)
  out["purpose"] = Json::string(purpose)
  out["spec_version_id"] = Json::string(spec_id)
  out["revision_no"] = Json::number(rev_no.to_double())
  out["rev_label"] = Json::string(rev_label)
  out["dimensions"] = Json::string(dimensions)
  out["material"] = Json::string(material)
  out["color"] = Json::string(color)
  out["tolerance"] = Json::string(tolerance)
  out["diff_summary"] = Json::string(diff_summary)
  out["reference_manifest"] = parse_json_or_empty_arr(ref_manifest)
  out["spec_digest"] = Json::string(spec_digest)
  out["consent_text"] = Json::string(consent_text)
  out["shipment_unit_codes"] = Json::array(unit_codes)
  out["expires_at"] = Json::string(expires_at)
  out["already_submitted"] = Json::boolean(used_at != "")
  out["submitted_confirmation"] = submitted_obj
  Json::object(out)
}

///|
/// Submit external customer confirmation via one-time link (C7, SA-05):
/// - Rejects revoked / expired grants
/// - Verifies `spec_digest` against frozen spec digest (409 on tamper or version mismatch)
/// - Same payload replay -> idempotent 200 returning original confirmation (single record)
/// - Different payload replay -> 409 Conflict!
pub fn Store::submit_public_confirmation(
  self : Store,
  raw_token : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let trimmed = raw_token.trim().to_owned()
  if trimmed.length() < 16 {
    raise @plugin_kit.NotFound("确认链接无效或已失效")
  }
  let result = j_str(body, "result")
  let conditions = j_str(body, "conditions")
  let comments = j_str(body, "comments")
  let confirmed_by = j_str(body, "confirmed_by")
  let submitted_digest = j_str(body, "spec_digest")
  let consent_accepted = j_bool(body, "consent_accepted", def=false)

  if !consent_accepted {
    raise @plugin_kit.BadRequest("CONSENT_REQUIRED", "提交前请先勾选确认同意声明")
  }
  if result != "accepted" &&
    result != "accepted_with_conditions" &&
    result != "rejected" {
    raise @plugin_kit.BadRequest(
      "INVALID_RESULT",
      "确认结论仅支持 accepted / accepted_with_conditions / rejected",
    )
  }
  if confirmed_by == "" {
    raise @plugin_kit.BadRequest("MISSING_CONFIRMER", "请填写确认人姓名或职务")
  }
  if result == "accepted_with_conditions" && conditions == "" {
    raise @plugin_kit.BadRequest(
      "CONDITIONS_REQUIRED",
      "选择有条件接受时请注明具体修改条件",
    )
  }

  let token_digest = sha256_str(trimmed)
  let st = prepare_stmt(
    self.conn,
    (
      #|SELECT g.id, g.spec_version_id, g.shipment_id, g.spec_digest, g.expires_at,
      #|       g.used_at, g.revoked_at, g.last_payload_digest, g.last_confirmation_id, g.row_version,
      #|       v.request_id, v.status, v.digest_sha256
      #|FROM confirmation_grants g
      #|JOIN sample_spec_versions v ON g.spec_version_id = v.id
      #|WHERE g.token_digest = ? AND g.workspace_id = ? AND g.domain_id = ?
    ),
  )
  bind_str(st, 1, token_digest)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("确认链接无效或已失效")
  }
  let grant_id = col_str(st, 0)
  let spec_id = col_str(st, 1)
  let shipment_id = col_str(st, 2)
  let grant_digest = col_str(st, 3)
  let expires_at = col_str(st, 4)
  let used_at = col_str(st, 5)
  let revoked_at = col_str(st, 6)
  let last_payload_digest = col_str(st, 7)
  let last_conf_id = col_str(st, 8)
  let row_ver = col_int(st, 9)
  let req_id = col_str(st, 10)
  let spec_status = col_str(st, 11)
  let live_spec_digest = col_str(st, 12)
  st.finalize() catch { _ => () }

  if revoked_at != "" {
    raise @plugin_kit.Conflict(
      "GRANT_REVOKED",
      "该确认链接已被撤销，禁止提交",
    )
  }
  match @plugin_kit.parse_iso_to_sec(expires_at) {
    Some(exp_s) if @plugin_kit.now_sec() > exp_s =>
      raise @plugin_kit.Conflict("GRANT_EXPIRED", "该确认链接已过期，无法提交")
    _ => ()
  }
  if submitted_digest == "" ||
    submitted_digest != grant_digest ||
    grant_digest != live_spec_digest {
    raise @plugin_kit.Conflict(
      "SPEC_DIGEST_MISMATCH",
      "版本内容摘要不匹配，可能已换版或数据被篡改，请刷新确认页面",
    )
  }

  let payload_digest = compute_confirmation_payload_digest(
    submitted_digest,
    result,
    conditions,
    comments,
    confirmed_by,
  )

  // Already used? Check idempotent replay vs conflicting payload!
  if used_at != "" {
    if payload_digest == last_payload_digest {
      // Idempotent replay -> return original confirmation without creating a second row
      let cst = prepare_stmt(
        self.conn,
        "SELECT id, result, conditions, comments, spec_digest, confirmed_by, confirmed_at FROM customer_confirmations WHERE id = ?",
      )
      bind_str(cst, 1, last_conf_id)
      let out : Map[String, Json] = Map([])
      if step_row(cst) {
        out["id"] = Json::string(col_str(cst, 0))
        out["spec_version_id"] = Json::string(spec_id)
        out["result"] = Json::string(col_str(cst, 1))
        out["conditions"] = Json::string(col_str(cst, 2))
        out["comments"] = Json::string(col_str(cst, 3))
        out["spec_digest"] = Json::string(col_str(cst, 4))
        out["confirmed_by"] = Json::string(col_str(cst, 5))
        out["confirmed_at"] = Json::string(col_str(cst, 6))
        out["source"] = Json::string("public_link")
        out["idempotent_replay"] = Json::boolean(true)
      }
      cst.finalize() catch { _ => () }
      return Json::object(out)
    } else {
      raise @plugin_kit.Conflict(
        "GRANT_ALREADY_USED_DIFF_PAYLOAD",
        "该一次性确认链接已提交过不同结论，禁止篡改或重放覆盖",
      )
    }
  }

  if spec_status != "frozen" {
    raise @plugin_kit.Conflict(
      "SPEC_NOT_FROZEN",
      "该技术版本已不再处于冻结可确认状态",
    )
  }

  let conf_id = next_id("conf")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    // Atomic CAS update on grant row_version & used_at == ''
    let up_g = prepare_stmt(
      self.conn,
      "UPDATE confirmation_grants SET used_at = ?, use_count = use_count + 1, last_payload_digest = ?, last_confirmation_id = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND used_at = '' AND revoked_at = '' AND row_version = ?",
    )
    bind_str(up_g, 1, now)
    bind_str(up_g, 2, payload_digest)
    bind_str(up_g, 3, conf_id)
    bind_str(up_g, 4, now)
    bind_str(up_g, 5, grant_id)
    bind_int(up_g, 6, row_ver)
    step_and_finalize(up_g)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict(
        "GRANT_CONCURRENT_SUBMIT",
        "确认链接状态已变更（已提交或已撤销），请刷新确认",
      )
    }

    let st_c = prepare_stmt(
      self.conn,
      "INSERT INTO customer_confirmations (id, workspace_id, domain_id, spec_version_id, shipment_id, grant_id, result, conditions, comments, evidence_ref, spec_digest, confirmed_by, confirmed_at, source, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_c, 1, conf_id)
    bind_str(st_c, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_c, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_c, 4, spec_id)
    bind_str(st_c, 5, shipment_id)
    bind_str(st_c, 6, grant_id)
    bind_str(st_c, 7, result)
    bind_str(st_c, 8, conditions)
    bind_str(st_c, 9, comments)
    bind_str(st_c, 10, "PUBLIC-GRANT:\{grant_id}")
    bind_str(st_c, 11, grant_digest)
    bind_str(st_c, 12, confirmed_by)
    bind_str(st_c, 13, now)
    bind_str(st_c, 14, "public_link")
    bind_int(st_c, 15, 0)
    bind_str(st_c, 16, now)
    bind_str(st_c, 17, now)
    step_and_finalize(st_c)

    let next_req_status = if result == "accepted" {
      "confirmed"
    } else {
      "clarifying"
    }
    let up_r = prepare_stmt(
      self.conn,
      "UPDATE sample_requests SET status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(up_r, 1, next_req_status)
    bind_str(up_r, 2, now)
    bind_str(up_r, 3, req_id)
    step_and_finalize(up_r)

    // Audit event NEVER logs token!
    self.record_audit(
      0,
      confirmed_by,
      "submit_public_confirmation",
      "customer_confirmation",
      conf_id,
      reason="外部客户通过一次性授权 \{grant_id} 提交结论：\{result}",
      source="public_link",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(conf_id)
  out["spec_version_id"] = Json::string(spec_id)
  out["result"] = Json::string(result)
  out["conditions"] = Json::string(conditions)
  out["comments"] = Json::string(comments)
  out["spec_digest"] = Json::string(grant_digest)
  out["confirmed_by"] = Json::string(confirmed_by)
  out["confirmed_at"] = Json::string(now)
  out["source"] = Json::string("public_link")
  out["idempotent_replay"] = Json::boolean(false)
  Json::object(out)
}
