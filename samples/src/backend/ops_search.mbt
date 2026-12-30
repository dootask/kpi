///|
/// Federated Unified Search (`GET /api/unified-search`, contract §1.5) for Sample Management (samples).
/// Searches across:
///   1. Sample Requests (`sample_requests`)
///   2. Golden Samples (`golden_samples`)
///   3. Technical Spec Revisions (`sample_spec_versions`)
///   4. Physical Sample Units (`sample_units`)
///   5. Sample Shipments (`sample_shipments`) — STRICTLY excludes `shipping_address`,
///      `recipient_phone_masked`, `address_ref`, and cost fields so unauthorized address/cost data
///      can NEVER be matched or leaked in search summaries.
///   6. Internal Sample Loans (`sample_loans`)

///|
priv struct SearchCandidate {
  score : Int
  activity : String
  id : String
  entry : Json
}

///|
fn format_search_activity(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let mut s = trimmed.replace(old="T", new=" ")
  if s.has_suffix("Z") {
    s = s[:s.length() - 1].to_owned()
  }
  // Strip fractional seconds if present (e.g. "2027-03-22 15:40:00.123")
  match s.find(".") {
    Some(idx) if idx >= 19 => s[:idx].to_owned()
    _ => s
  }
}

///|
fn join_non_empty(parts : Array[String], sep : String) -> String {
  let filtered : Array[String] = []
  for p in parts {
    let t = p.trim().to_owned()
    if t != "" {
      filtered.push(t)
    }
  }
  filtered.join(sep)
}

///|
fn truncate_text(raw : String, max_chars : Int) -> String {
  let chars = raw.trim().to_owned().to_array()
  if chars.length() <= max_chars {
    return raw.trim().to_owned()
  }
  let buf = StringBuilder::new()
  for i = 0; i < max_chars; i = i + 1 {
    buf.write_char(chars[i])
  }
  buf.write_string("...")
  buf.to_string()
}

///|
fn make_tag(name : String, tone : String) -> Json {
  let valid_tone = match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(valid_tone)
  Json::object(m)
}

///|
fn make_search_entry(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  open_query : Map[String, Json],
) -> Json {
  let capped_tags : Array[Json] = []
  let max_tags = if tags.length() > 3 { 3 } else { tags.length() }
  for i = 0; i < max_tags; i = i + 1 {
    capped_tags.push(tags[i])
  }
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)
  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(truncate_text(desc, 160))
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(capped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
fn split_tokens(q_low : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder::new()
  for ch in q_low {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' {
      let tok = buf.to_string()
      if tok != "" {
        tokens.push(tok)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string()
  if tail != "" {
    tokens.push(tail)
  }
  tokens
}

///|
fn score_match(
  q_low : String,
  tokens : Array[String],
  exact_codes : Array[String],
  primary : Array[String],
  secondary : Array[String],
) -> Int {
  for f in exact_codes {
    let fl = f.trim().to_owned().to_lower()
    if fl != "" && fl == q_low {
      return 100
    }
  }
  for f in exact_codes {
    let fl = f.trim().to_owned().to_lower()
    if fl != "" && fl.has_prefix(q_low) {
      return 85
    }
  }
  for f in primary {
    let fl = f.trim().to_owned().to_lower()
    if fl != "" && fl.has_prefix(q_low) {
      return 80
    }
  }
  for f in exact_codes {
    let fl = f.trim().to_owned().to_lower()
    if fl != "" && fl.contains(q_low) {
      return 65
    }
  }
  for f in primary {
    let fl = f.trim().to_owned().to_lower()
    if fl != "" && fl.contains(q_low) {
      return 60
    }
  }
  for f in secondary {
    let fl = f.trim().to_owned().to_lower()
    if fl != "" && fl.contains(q_low) {
      return 40
    }
  }
  // Multi-token AND match across all fields
  if tokens.length() >= 2 {
    let mut all_hit = true
    for tok in tokens {
      let mut tok_hit = false
      for f in exact_codes {
        if f.to_lower().contains(tok) {
          tok_hit = true
          break
        }
      }
      if !tok_hit {
        for f in primary {
          if f.to_lower().contains(tok) {
            tok_hit = true
            break
          }
        }
      }
      if !tok_hit {
        for f in secondary {
          if f.to_lower().contains(tok) {
            tok_hit = true
            break
          }
        }
      }
      if !tok_hit {
        all_hit = false
        break
      }
    }
    if all_hit {
      return 50
    }
  }
  0
}

///|
fn request_status_meta(status : String, is_en : Bool) -> (String, String) {
  match status {
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "clarifying" => (if is_en { "Clarifying" } else { "澄清改版" }, "warning")
    "approved" => (if is_en { "Approved" } else { "已批准" }, "info")
    "sampling" => (if is_en { "Sampling" } else { "制样中" }, "info")
    "customer_review" => (if is_en { "Review" } else { "待客户确认" }, "warning")
    "confirmed" => (if is_en { "Confirmed" } else { "已确认" }, "success")
    "closed" => (if is_en { "Closed" } else { "已结案" }, "muted")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn spec_status_meta(status : String, is_en : Bool) -> (String, String) {
  match status {
    "frozen" => (if is_en { "Frozen" } else { "已冻结" }, "success")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "warning")
    "superseded" => (if is_en { "Superseded" } else { "已替代" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn golden_status_meta(status : String, is_en : Bool) -> (String, String) {
  match status {
    "sealed" => (if is_en { "Sealed" } else { "已封存" }, "success")
    "unseal_requested" =>
      (if is_en { "Unseal Pending" } else { "解封待审" }, "warning")
    "unsealed" => (if is_en { "Unsealed" } else { "已解封" }, "muted")
    "replaced" => (if is_en { "Replaced" } else { "已替代" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn custody_status_meta(status : String, is_en : Bool) -> (String, String) {
  match status {
    "available" => (if is_en { "Available" } else { "在库可用" }, "success")
    "reserved" => (if is_en { "Reserved" } else { "在库预留" }, "info")
    "quarantine" => (if is_en { "Quarantine" } else { "隔离待处置" }, "danger")
    "sealed" => (if is_en { "Sealed Golden" } else { "已封金样" }, "success")
    "on_loan" => (if is_en { "On Loan" } else { "内部在借" }, "warning")
    "in_transit" => (if is_en { "In Transit" } else { "寄样在途" }, "info")
    "at_customer" => (if is_en { "At Customer" } else { "客户处" }, "warning")
    "return_in_transit" =>
      (if is_en { "Return Transit" } else { "退样在途" }, "info")
    "customer_retained" => (if is_en { "Retained" } else { "客户留样" }, "muted")
    "scrapped" => (if is_en { "Scrapped" } else { "已报废" }, "danger")
    "lost" => (if is_en { "Lost" } else { "已遗失" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn shipment_status_meta(status : String, is_en : Bool) -> (String, String) {
  match status {
    "reserved" => (if is_en { "Reserved" } else { "待发运" }, "warning")
    "in_transit" => (if is_en { "In Transit" } else { "寄样在途" }, "info")
    "delivered" => (if is_en { "Delivered" } else { "物流妥投" }, "info")
    "received_by_customer" =>
      (if is_en { "Received" } else { "客户实收" }, "success")
    "lost" => (if is_en { "Lost" } else { "物流遗失" }, "danger")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn loan_status_meta(status : String, is_en : Bool) -> (String, String) {
  match status {
    "active" => (if is_en { "Active" } else { "在借中" }, "warning")
    "partially_returned" =>
      (if is_en { "Partial Return" } else { "部分归还" }, "warning")
    "returned" => (if is_en { "Returned" } else { "已归还" }, "success")
    "overdue" => (if is_en { "Overdue" } else { "已逾期" }, "danger")
    _ => (status, "muted")
  }
}

///|
/// Unified search across sample requests, golden samples, technical spec revisions,
/// physical sample units, shipments (address/cost strictly excluded), and internal loans.
pub fn Store::unified_search(
  self : Store,
  _user : AuthUser,
  term : String,
  limit~ : Int = 10,
  offset~ : Int = 0,
  is_en~ : Bool = false,
) -> Json raise @plugin_kit.ApiFail {
  let clean_term = term.trim().to_owned()
  let eff_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }
  let eff_offset = if offset < 0 { 0 } else { offset }

  if clean_term == "" {
    let empty_res : Map[String, Json] = Map([])
    empty_res["entries"] = Json::array([])
    empty_res["isPaginated"] = Json::boolean(false)
    empty_res["cursor"] = Json::null()
    return Json::object(empty_res)
  }

  let q_low = clean_term.to_lower()
  let tokens = split_tokens(q_low)
  let candidates : Array[SearchCandidate] = []

  // 1. Sample Requests (`sample_requests`) — excludes `internal_cost_minor`
  {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT r.id, r.code, r.title, r.customer_ref, r.customer_name,
        #|       r.product_ref, r.product_name, r.purpose, r.owner_name,
        #|       r.status, r.notes, r.updated_at,
        #|       COALESCE((SELECT v.rev_label FROM sample_spec_versions v WHERE v.request_id = r.id ORDER BY v.revision_no DESC LIMIT 1), ''),
        #|       COALESCE((SELECT v.color FROM sample_spec_versions v WHERE v.request_id = r.id ORDER BY v.revision_no DESC LIMIT 1), '')
        #|FROM sample_requests r
        #|WHERE r.workspace_id = ? AND r.domain_id = ?
      ),
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    while step_row(stmt) {
      let id = col_str(stmt, 0)
      let code = col_str(stmt, 1)
      let title = col_str(stmt, 2)
      let cust_ref = col_str(stmt, 3)
      let cust_name = col_str(stmt, 4)
      let prod_ref = col_str(stmt, 5)
      let prod_name = col_str(stmt, 6)
      let purpose = col_str(stmt, 7)
      let owner_name = col_str(stmt, 8)
      let status = col_str(stmt, 9)
      let notes = col_str(stmt, 10)
      let updated_at = col_str(stmt, 11)
      let rev_label = col_str(stmt, 12)
      let color = col_str(stmt, 13)
      let (st_zh, _) = request_status_meta(status, false)
      let (st_en, st_tone) = request_status_meta(status, true)
      let st_label = if is_en { st_en } else { st_zh }

      let score = score_match(
        q_low,
        tokens,
        [code, prod_ref, cust_ref],
        [title, prod_name, cust_name],
        [purpose, owner_name, notes, status, st_zh, st_en, color, "样品需求", "打样"],
      )
      if score > 0 {
        let rev_part = if rev_label != "" {
          if color != "" {
            "Rev \{rev_label} (\{color})"
          } else {
            "Rev \{rev_label}"
          }
        } else {
          ""
        }
        let desc = join_non_empty(
          [cust_name, prod_name, rev_part, owner_name, notes],
          " · ",
        )
        let tags : Array[Json] = [
          make_tag(if is_en { "Request" } else { "样品需求" }, "info"),
          make_tag(st_label, st_tone),
        ]
        if rev_label != "" {
          tags.push(make_tag("Rev \{rev_label}", "muted"))
        }
        let oq : Map[String, Json] = Map([])
        oq["tab"] = Json::string("requests")
        oq["request_id"] = Json::string(id)
        let activity = format_search_activity(updated_at)
        candidates.push({
          score: score + 3, // Slight tie-break preference for primary request entities
          activity,
          id,
          entry: make_search_entry(
            id,
            "\{code} · \{title}",
            desc,
            activity,
            tags,
            oq,
          ),
        })
      }
    }
    stmt.finalize() catch { _ => () }
  }

  // 2. Golden Samples (`golden_samples`)
  {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT g.id, g.seal_no, g.status, g.custodian_name, g.usable_scope,
        #|       g.retain_until, g.updated_at,
        #|       u.unit_code, COALESCE(l.code, ''),
        #|       v.rev_label, r.code, r.title, r.customer_name
        #|FROM golden_samples g
        #|JOIN sample_units u ON g.unit_id = u.id
        #|LEFT JOIN sample_locations l ON u.location_id = l.id
        #|JOIN sample_spec_versions v ON g.spec_version_id = v.id
        #|JOIN sample_requests r ON v.request_id = r.id
        #|WHERE g.workspace_id = ? AND g.domain_id = ?
      ),
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    while step_row(stmt) {
      let id = col_str(stmt, 0)
      let seal_no = col_str(stmt, 1)
      let status = col_str(stmt, 2)
      let custodian = col_str(stmt, 3)
      let scope = col_str(stmt, 4)
      let retain_until = col_str(stmt, 5)
      let updated_at = col_str(stmt, 6)
      let unit_code = col_str(stmt, 7)
      let loc_code = col_str(stmt, 8)
      let rev_label = col_str(stmt, 9)
      let req_code = col_str(stmt, 10)
      let req_title = col_str(stmt, 11)
      let cust_name = col_str(stmt, 12)
      let (st_zh, _) = golden_status_meta(status, false)
      let (st_en, st_tone) = golden_status_meta(status, true)
      let st_label = if is_en { st_en } else { st_zh }

      let score = score_match(
        q_low,
        tokens,
        [seal_no, unit_code, req_code],
        [req_title, cust_name, scope],
        [
          custodian,
          loc_code,
          status,
          st_zh,
          st_en,
          "Rev \{rev_label}",
          "金样",
          "封样",
          "golden",
        ],
      )
      if score > 0 {
        let retain_part = if retain_until != "" {
          if is_en {
            "Retain until \{retain_until}"
          } else {
            "保留至 \{retain_until}"
          }
        } else {
          ""
        }
        let desc = join_non_empty(
          [
            "\{req_code} Rev \{rev_label}",
            cust_name,
            loc_code,
            scope,
            retain_part,
          ],
          " · ",
        )
        let tags : Array[Json] = [
          make_tag(if is_en { "Golden Sample" } else { "封样金样" }, "info"),
          make_tag(st_label, st_tone),
        ]
        if loc_code != "" {
          tags.push(make_tag(loc_code, "muted"))
        }
        let oq : Map[String, Json] = Map([])
        oq["tab"] = Json::string("custody")
        oq["golden_id"] = Json::string(id)
        oq["unit_code"] = Json::string(unit_code)
        let activity = format_search_activity(updated_at)
        candidates.push({
          score: score + 2,
          activity,
          id,
          entry: make_search_entry(
            id,
            "\{seal_no} · \{unit_code} (\{req_title})",
            desc,
            activity,
            tags,
            oq,
          ),
        })
      }
    }
    stmt.finalize() catch { _ => () }
  }

  // 3. Technical Spec Revisions (`sample_spec_versions`)
  {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT v.id, v.request_id, v.rev_label, v.dimensions, v.material, v.color,
        #|       v.tolerance, v.diff_summary, v.change_reason, v.status,
        #|       v.approved_by_name, v.updated_at,
        #|       r.code, r.title, r.customer_name
        #|FROM sample_spec_versions v
        #|JOIN sample_requests r ON v.request_id = r.id
        #|WHERE v.workspace_id = ? AND v.domain_id = ?
      ),
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    while step_row(stmt) {
      let id = col_str(stmt, 0)
      let req_id = col_str(stmt, 1)
      let rev_label = col_str(stmt, 2)
      let dims = col_str(stmt, 3)
      let material = col_str(stmt, 4)
      let color = col_str(stmt, 5)
      let tol = col_str(stmt, 6)
      let diff_summary = col_str(stmt, 7)
      let change_reason = col_str(stmt, 8)
      let status = col_str(stmt, 9)
      let approved_by = col_str(stmt, 10)
      let updated_at = col_str(stmt, 11)
      let req_code = col_str(stmt, 12)
      let req_title = col_str(stmt, 13)
      let cust_name = col_str(stmt, 14)
      let (st_zh, _) = spec_status_meta(status, false)
      let (st_en, st_tone) = spec_status_meta(status, true)
      let st_label = if is_en { st_en } else { st_zh }

      let rev_tag = "Rev \{rev_label}"
      let score = score_match(
        q_low,
        tokens,
        ["\{req_code} \{rev_tag}", rev_tag, "Rev\{rev_label}", "\{rev_label}版"],
        [req_code, req_title, cust_name, color, material],
        [
          dims,
          tol,
          diff_summary,
          change_reason,
          approved_by,
          status,
          st_zh,
          st_en,
          "技术版次",
          "版次",
        ],
      )
      if score > 0 {
        let desc = join_non_empty(
          [cust_name, color, material, dims, diff_summary],
          " · ",
        )
        let tags : Array[Json] = [
          make_tag(if is_en { "Spec Rev" } else { "技术版次" }, "info"),
          make_tag(st_label, st_tone),
          make_tag(rev_tag, "muted"),
        ]
        let oq : Map[String, Json] = Map([])
        oq["tab"] = Json::string("requests")
        oq["request_id"] = Json::string(req_id)
        oq["spec_id"] = Json::string(id)
        let activity = format_search_activity(updated_at)
        candidates.push({
          score,
          activity,
          id,
          entry: make_search_entry(
            id,
            "\{req_code} \{rev_tag} · \{req_title}",
            desc,
            activity,
            tags,
            oq,
          ),
        })
      }
    }
    stmt.finalize() catch { _ => () }
  }

  // 4. Physical Sample Units (`sample_units`)
  {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT u.id, u.unit_code, u.custody_status, u.current_holder_name,
        #|       u.condition, u.notes, u.updated_at,
        #|       COALESCE(l.code, ''), v.rev_label, v.color,
        #|       r.id, r.code, r.title, r.customer_name
        #|FROM sample_units u
        #|JOIN sample_spec_versions v ON u.spec_version_id = v.id
        #|JOIN sample_requests r ON v.request_id = r.id
        #|LEFT JOIN sample_locations l ON u.location_id = l.id
        #|WHERE u.workspace_id = ? AND u.domain_id = ?
      ),
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    while step_row(stmt) {
      let id = col_str(stmt, 0)
      let unit_code = col_str(stmt, 1)
      let custody_status = col_str(stmt, 2)
      let holder = col_str(stmt, 3)
      let cond = col_str(stmt, 4)
      let notes = col_str(stmt, 5)
      let updated_at = col_str(stmt, 6)
      let loc_code = col_str(stmt, 7)
      let rev_label = col_str(stmt, 8)
      let color = col_str(stmt, 9)
      let req_id = col_str(stmt, 10)
      let req_code = col_str(stmt, 11)
      let req_title = col_str(stmt, 12)
      let cust_name = col_str(stmt, 13)
      let (st_zh, _) = custody_status_meta(custody_status, false)
      let (st_en, st_tone) = custody_status_meta(custody_status, true)
      let st_label = if is_en { st_en } else { st_zh }

      let score = score_match(
        q_low,
        tokens,
        [unit_code, loc_code],
        [req_code, req_title, cust_name],
        [
          holder,
          color,
          cond,
          notes,
          custody_status,
          st_zh,
          st_en,
          "Rev \{rev_label}",
          "实物",
          "实物码",
        ],
      )
      if score > 0 {
        let desc = join_non_empty(
          ["\{req_code} Rev \{rev_label}", cust_name, loc_code, holder, notes],
          " · ",
        )
        let tags : Array[Json] = [
          make_tag(if is_en { "Sample Unit" } else { "实物台账" }, "info"),
          make_tag(st_label, st_tone),
        ]
        if loc_code != "" {
          tags.push(make_tag(loc_code, "muted"))
        }
        let oq : Map[String, Json] = Map([])
        oq["tab"] = Json::string("units")
        oq["unit_id"] = Json::string(id)
        oq["unit_code"] = Json::string(unit_code)
        oq["request_id"] = Json::string(req_id)
        let activity = format_search_activity(updated_at)
        candidates.push({
          score: score + 1,
          activity,
          id,
          entry: make_search_entry(
            id,
            "\{unit_code} · \{req_title} (Rev \{rev_label})",
            desc,
            activity,
            tags,
            oq,
          ),
        })
      }
    }
    stmt.finalize() catch { _ => () }
  }

  // 5. Sample Shipments (`sample_shipments`)
  // SECURITY: `shipping_address`, `recipient_phone_masked`, `address_ref`, and `freight_cost_minor`
  // are intentionally NOT selected or matched here so unauthorized address/cost data is never leaked.
  {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT s.id, s.code, s.request_id, s.customer_ref, s.customer_name,
        #|       s.recipient_name, s.carrier, s.tracking_no, s.status, s.notes, s.updated_at,
        #|       r.code, r.title, v.rev_label
        #|FROM sample_shipments s
        #|JOIN sample_requests r ON s.request_id = r.id
        #|JOIN sample_spec_versions v ON s.spec_version_id = v.id
        #|WHERE s.workspace_id = ? AND s.domain_id = ?
      ),
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    while step_row(stmt) {
      let id = col_str(stmt, 0)
      let code = col_str(stmt, 1)
      let req_id = col_str(stmt, 2)
      let cust_ref = col_str(stmt, 3)
      let cust_name = col_str(stmt, 4)
      let recipient = col_str(stmt, 5)
      let carrier = col_str(stmt, 6)
      let tracking_no = col_str(stmt, 7)
      let status = col_str(stmt, 8)
      let notes = col_str(stmt, 9)
      let updated_at = col_str(stmt, 10)
      let req_code = col_str(stmt, 11)
      let req_title = col_str(stmt, 12)
      let rev_label = col_str(stmt, 13)
      let (st_zh, _) = shipment_status_meta(status, false)
      let (st_en, st_tone) = shipment_status_meta(status, true)
      let st_label = if is_en { st_en } else { st_zh }

      let score = score_match(
        q_low,
        tokens,
        [code, tracking_no],
        [cust_name, req_code, req_title, carrier],
        [
          cust_ref,
          recipient,
          notes,
          status,
          st_zh,
          st_en,
          "Rev \{rev_label}",
          "寄样",
          "运单",
        ],
      )
      if score > 0 {
        let track_part = join_non_empty([carrier, tracking_no], " ")
        let desc = join_non_empty(
          ["\{req_code} Rev \{rev_label}", track_part, recipient, notes],
          " · ",
        )
        let tags : Array[Json] = [
          make_tag(if is_en { "Shipment" } else { "寄样单" }, "info"),
          make_tag(st_label, st_tone),
        ]
        if carrier != "" {
          tags.push(make_tag(carrier, "muted"))
        }
        let oq : Map[String, Json] = Map([])
        oq["tab"] = Json::string("shipments")
        oq["shipment_id"] = Json::string(id)
        oq["shipment_code"] = Json::string(code)
        oq["request_id"] = Json::string(req_id)
        let activity = format_search_activity(updated_at)
        candidates.push({
          score: score + 2,
          activity,
          id,
          entry: make_search_entry(
            id,
            "\{code} · \{cust_name} (\{req_title})",
            desc,
            activity,
            tags,
            oq,
          ),
        })
      }
    }
    stmt.finalize() catch { _ => () }
  }

  // 6. Internal Sample Loans (`sample_loans`)
  {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT id, code, borrower_name, custodian_name, due_on, purpose, status, updated_at
        #|FROM sample_loans
        #|WHERE workspace_id = ? AND domain_id = ?
      ),
    )
    bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
    while step_row(stmt) {
      let id = col_str(stmt, 0)
      let code = col_str(stmt, 1)
      let borrower = col_str(stmt, 2)
      let custodian = col_str(stmt, 3)
      let due_on = col_str(stmt, 4)
      let purpose = col_str(stmt, 5)
      let status = col_str(stmt, 6)
      let updated_at = col_str(stmt, 7)
      let (st_zh, _) = loan_status_meta(status, false)
      let (st_en, st_tone) = loan_status_meta(status, true)
      let st_label = if is_en { st_en } else { st_zh }

      let score = score_match(
        q_low,
        tokens,
        [code],
        [borrower, purpose],
        [custodian, due_on, status, st_zh, st_en, "借样", "借还"],
      )
      if score > 0 {
        let due_part = if due_on != "" {
          if is_en { "Due \{due_on}" } else { "应还 \{due_on}" }
        } else {
          ""
        }
        let desc = join_non_empty([borrower, purpose, due_part, custodian], " · ")
        let tags : Array[Json] = [
          make_tag(if is_en { "Loan" } else { "借样单" }, "info"),
          make_tag(st_label, st_tone),
        ]
        let oq : Map[String, Json] = Map([])
        oq["tab"] = Json::string("custody")
        oq["loan_id"] = Json::string(id)
        oq["loan_code"] = Json::string(code)
        let activity = format_search_activity(updated_at)
        candidates.push({
          score,
          activity,
          id,
          entry: make_search_entry(
            id,
            "\{code} · \{borrower}",
            desc,
            activity,
            tags,
            oq,
          ),
        })
      }
    }
    stmt.finalize() catch { _ => () }
  }

  // Deterministic ranking: score DESC, activity DESC, id ASC
  candidates.sort_by(fn(a, b) {
    if a.score != b.score {
      b.score - a.score
    } else if a.activity != b.activity {
      if a.activity > b.activity { -1 } else { 1 }
    } else if a.id < b.id {
      -1
    } else if a.id > b.id {
      1
    } else {
      0
    }
  })

  let total = candidates.length()
  let end_idx = if eff_offset + eff_limit < total {
    eff_offset + eff_limit
  } else {
    total
  }
  let entries : Array[Json] = []
  if eff_offset < total {
    for i = eff_offset; i < end_idx; i = i + 1 {
      entries.push(candidates[i].entry)
    }
  }
  let has_more = total > eff_offset + eff_limit

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((eff_offset + eff_limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
