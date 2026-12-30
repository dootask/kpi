///|
/// Federated unified search (`GET /api/unified-search`) for Warranty Service (contract §1.5).
/// Searches warranty claims, covered assets (warranty cards / serial numbers), and warranty policies
/// with strict authentication, revocation checks, regional visibility isolation, and PII protection:
/// - Revoked users receive empty results (and HTTP 403 at the router layer).
/// - Region-scoped users only see claims, covered assets, and policies allowed by
///   `user.can_access_region(region)` (`""` and `"全国"` policies remain accessible).
/// - Unmasked `customer_contact_full` is NEVER returned in search snippets and NEVER searched
///   unless `user.can_see_contact_full()` is true.

///|
priv struct UnifiedSearchCandidate {
  score : Int
  updated_at : String
  id : String
  json : Json
}

///|
fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim()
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
fn parse_clamped_limit(raw : String, default_val : Int) -> Int {
  let s = raw.trim().to_owned()
  if s == "" {
    return default_val
  }
  let parsed = @string.parse_int(s) catch { _ => return default_val }
  if parsed < 1 {
    1
  } else if parsed > 50 {
    50
  } else {
    parsed
  }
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
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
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
fn claim_status_meta(status : String) -> (String, String, String) {
  match status {
    "received" => ("已受理", "Received", "info")
    "verifying" => ("待核验", "Verifying", "warning")
    "eligible" => ("保内", "Eligible", "success")
    "ineligible" => ("保外", "Ineligible", "danger")
    "authorized" => ("已授权", "Authorized", "info")
    "in_repair" => ("维修中", "In Repair", "warning")
    "awaiting_customer" => ("待客户确认", "Awaiting Customer", "warning")
    "completed" => ("待结案", "Completed", "success")
    "closed" => ("已关闭", "Closed", "success")
    "on_hold" => ("已挂起", "On Hold", "muted")
    "reopened" => ("已重开", "Reopened", "danger")
    other => (other, other, "muted")
  }
}

///|
fn eligibility_verdict_labels(verdict : String) -> (String, String) {
  match verdict {
    "in_warranty" => ("保内", "In Warranty")
    "pending_proof" => ("待补证", "Pending Proof")
    "out_of_warranty" => ("保外", "Out of Warranty")
    "pending" => ("未核验", "Pending")
    other => (other, other)
  }
}

///|
fn service_mode_labels(mode : String) -> (String, String) {
  match mode {
    "onsite_repair" => ("上门维修", "Onsite Repair")
    "remote_guide" => ("远程指导", "Remote Guide")
    "mail_in" => ("寄修服务", "Mail-In Repair")
    "replacement" => ("整机换新", "Replacement")
    "goodwill" => ("善后关怀", "Goodwill")
    other => (other, other)
  }
}

///|
fn asset_status_meta(status : String) -> (String, String, String) {
  match status {
    "active" => ("在保", "Active", "success")
    "replaced" => ("已换新", "Replaced", "warning")
    "expired" => ("已过保", "Expired", "muted")
    "void" => ("已作废", "Void", "danger")
    other => (other, other, "muted")
  }
}

///|
fn policy_status_meta(status : String) -> (String, String, String) {
  match status {
    "active" => ("生效中", "Active", "success")
    "superseded" => ("已替代", "Superseded", "muted")
    "draft" => ("草稿", "Draft", "warning")
    other => (other, other, "muted")
  }
}

///|
/// Unified federated search across warranty claims, covered assets (warranty cards / serials),
/// and warranty policies with strict regional RBAC & PII isolation.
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

  if clean_term == "" || user.is_revoked {
    let empty : Map[String, Json] = Map([])
    empty["entries"] = Json::array([])
    empty["isPaginated"] = Json::boolean(false)
    empty["cursor"] = Json::null()
    return Json::object(empty)
  }

  let tokens = split_search_tokens(clean_term)
  let kw_lower = clean_term.to_lower()
  let can_pii = user.can_see_contact_full()
  let candidates : Array[UnifiedSearchCandidate] = []

  // Preload authorization numbers / part codes per claim (single query, no N+1)
  let auth_terms_by_claim : Map[String, String] = Map([])
  let a_stmt = prepare_stmt(
    self.conn,
    "SELECT claim_id, auth_no, item_name, part_code FROM authorizations",
  )
  try {
    while a_stmt.step() {
      let cid = col_str(a_stmt, 0)
      let chunk = col_str(a_stmt, 1) +
        " " +
        col_str(a_stmt, 2) +
        " " +
        col_str(a_stmt, 3)
      match auth_terms_by_claim.get(cid) {
        Some(prev) => auth_terms_by_claim[cid] = prev + " " + chunk
        None => auth_terms_by_claim[cid] = chunk
      }
    }
  } catch {
    e => {
      finish_stmt(a_stmt)
      raise @plugin_kit.Internal(
        "unified_search authorizations failed: \{@debug.to_string(e)}",
      )
    }
  }
  finish_stmt(a_stmt)

  // 1. Search Warranty Claims (报修案件 / 工单 / 索赔单)
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_no, asset_id, serial_no, batch_no, product_name, product_model, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, fault_code, fault_symptom, service_mode, status, eligibility_result, eligibility_policy_id, eligibility_policy_version, is_repeat_fault, repeat_of_claim_id, repeat_of_claim_no, repeat_window_days, escalated, assignee_userid, assignee_name, external_source_system, external_source_id, external_source_version, version, received_at, closed_at, created_by, created_at, updated_at FROM claims ORDER BY updated_at DESC, received_at DESC",
  )
  try {
    while c_stmt.step() {
      let c = read_claim_row(c_stmt)
      if !user.can_access_region(c.region) {
        continue
      }
      let (st_zh, st_en, st_tone) = claim_status_meta(c.status)
      let (vd_zh, vd_en) = eligibility_verdict_labels(c.eligibility_result)
      let (sm_zh, sm_en) = service_mode_labels(c.service_mode)
      let auth_extra = auth_terms_by_claim.get(c.id).unwrap_or("")
      let repeat_kw = if c.is_repeat_fault {
        "repeat 重复故障 升级 " + c.repeat_of_claim_no
      } else {
        ""
      }

      let hay_base = ("claim warranty repair 报修 案件 工单 索赔 保修 " +
        c.claim_no +
        " " +
        c.serial_no +
        " " +
        c.batch_no +
        " " +
        c.product_name +
        " " +
        c.product_model +
        " " +
        c.supplier +
        " " +
        c.region +
        " " +
        c.channel +
        " " +
        c.customer_name +
        " " +
        c.customer_contact_masked +
        " " +
        c.purchase_date +
        " " +
        c.fault_code +
        " " +
        c.fault_symptom +
        " " +
        c.service_mode +
        " " +
        sm_zh +
        " " +
        sm_en +
        " " +
        c.status +
        " " +
        st_zh +
        " " +
        st_en +
        " " +
        c.eligibility_result +
        " " +
        vd_zh +
        " " +
        vd_en +
        " " +
        c.assignee_name +
        " " +
        c.external_source_id +
        " " +
        c.received_at +
        " " +
        repeat_kw +
        " " +
        auth_extra).to_lower()
      let hay = if can_pii && c.customer_contact_full != "" {
        hay_base + " " + c.customer_contact_full.to_lower()
      } else {
        hay_base
      }

      if !all_tokens_match(hay, tokens) {
        continue
      }

      let mut score = 40
      if c.claim_no.to_lower() == kw_lower ||
        c.serial_no.to_lower() == kw_lower ||
        c.external_source_id.to_lower() == kw_lower {
        score = 100
      } else if c.claim_no.to_lower().contains(kw_lower) ||
        c.serial_no.to_lower().contains(kw_lower) ||
        c.batch_no.to_lower().contains(kw_lower) ||
        c.fault_code.to_lower() == kw_lower {
        score = 85
      } else if c.product_name.to_lower().contains(kw_lower) ||
        c.product_model.to_lower().contains(kw_lower) {
        score = 75
      } else if c.customer_name.to_lower().contains(kw_lower) ||
        c.supplier.to_lower().contains(kw_lower) ||
        c.region.to_lower().contains(kw_lower) {
        score = 65
      }

      let title = if c.product_name != "" {
        "\{c.claim_no} · \{c.product_name}"
      } else {
        c.claim_no
      }
      let desc = truncate_plain(
        join_non_empty(
          [c.serial_no, c.fault_code, c.customer_name, c.region, c.fault_symptom],
          " · ",
        ),
        160,
      )
      let ts = if c.updated_at != "" { c.updated_at } else { c.received_at }

      let tags : Array[Json] = []
      tags.push(
        make_search_tag(if is_en { "Claim" } else { "报修案件" }, "info"),
      )
      tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
      if c.is_repeat_fault {
        tags.push(
          make_search_tag(
            if is_en { "Repeat Fault" } else { "重复故障" },
            "danger",
          ),
        )
      } else if c.fault_code != "" {
        tags.push(make_search_tag(c.fault_code, "muted"))
      }

      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("claims")
      open_q["claim_id"] = Json::string(c.id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_q)

      let entry_id = "claim:\{c.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_activity_ts(ts))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)

      candidates.push({
        score,
        updated_at: ts,
        id: entry_id,
        json: Json::object(entry),
      })
    }
  } catch {
    e => {
      finish_stmt(c_stmt)
      raise @plugin_kit.Internal(
        "unified_search claims failed: \{@debug.to_string(e)}",
      )
    }
  }
  finish_stmt(c_stmt)

  // 2. Search Covered Assets / Warranty Cards (在保资产 / 保修卡 / 序列号)
  let ast_stmt = prepare_stmt(
    self.conn,
    "SELECT id, serial_no, batch_no, product_name, product_model, product_category, supplier, region, channel, customer_name, customer_contact_masked, customer_contact_full, purchase_date, sales_proof_ref, policy_id, policy_version, warranty_expires_at, status, replaced_by_asset_id, replaces_asset_id, external_source_system, external_source_id, external_source_version, created_at, updated_at FROM covered_assets ORDER BY updated_at DESC, created_at DESC",
  )
  try {
    while ast_stmt.step() {
      let a = read_asset_row(ast_stmt)
      if !user.can_access_region(a.region) {
        continue
      }
      let (st_zh, st_en, st_tone) = asset_status_meta(a.status)
      let hay_base = ("asset card serial warranty 在保 资产 保修卡 序列号 台账 保修 " +
        a.serial_no +
        " " +
        a.batch_no +
        " " +
        a.product_name +
        " " +
        a.product_model +
        " " +
        a.product_category +
        " " +
        a.supplier +
        " " +
        a.region +
        " " +
        a.channel +
        " " +
        a.customer_name +
        " " +
        a.customer_contact_masked +
        " " +
        a.purchase_date +
        " " +
        a.sales_proof_ref +
        " " +
        a.warranty_expires_at +
        " " +
        a.external_source_id +
        " " +
        a.status +
        " " +
        st_zh +
        " " +
        st_en).to_lower()
      let hay = if can_pii && a.customer_contact_full != "" {
        hay_base + " " + a.customer_contact_full.to_lower()
      } else {
        hay_base
      }

      if !all_tokens_match(hay, tokens) {
        continue
      }

      let mut score = 40
      if a.serial_no.to_lower() == kw_lower ||
        a.sales_proof_ref.to_lower() == kw_lower ||
        a.external_source_id.to_lower() == kw_lower {
        score = 100
      } else if a.serial_no.to_lower().contains(kw_lower) ||
        a.batch_no.to_lower().contains(kw_lower) ||
        a.sales_proof_ref.to_lower().contains(kw_lower) {
        score = 85
      } else if a.product_name.to_lower().contains(kw_lower) ||
        a.product_model.to_lower().contains(kw_lower) {
        score = 75
      } else if a.customer_name.to_lower().contains(kw_lower) ||
        a.supplier.to_lower().contains(kw_lower) ||
        a.region.to_lower().contains(kw_lower) {
        score = 65
      }

      let title = if a.product_name != "" {
        "\{a.serial_no} · \{a.product_name}"
      } else {
        a.serial_no
      }
      let expires_part = if a.warranty_expires_at != "" {
        if is_en {
          "Expires \{a.warranty_expires_at}"
        } else {
          "保修至 \{a.warranty_expires_at}"
        }
      } else {
        ""
      }
      let desc = truncate_plain(
        join_non_empty(
          [a.product_model, a.batch_no, a.customer_name, a.region, expires_part],
          " · ",
        ),
        160,
      )
      let ts = if a.updated_at != "" { a.updated_at } else { a.created_at }

      let tags : Array[Json] = []
      tags.push(
        make_search_tag(if is_en { "Asset" } else { "在保资产" }, "info"),
      )
      tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
      if a.region != "" {
        tags.push(make_search_tag(a.region, "muted"))
      }

      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("policies")
      open_q["sub"] = Json::string("assets")
      open_q["asset_id"] = Json::string(a.id)
      open_q["serial_no"] = Json::string(a.serial_no)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_q)

      let entry_id = "asset:\{a.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_activity_ts(ts))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)

      candidates.push({
        score,
        updated_at: ts,
        id: entry_id,
        json: Json::object(entry),
      })
    }
  } catch {
    e => {
      finish_stmt(ast_stmt)
      raise @plugin_kit.Internal(
        "unified_search assets failed: \{@debug.to_string(e)}",
      )
    }
  }
  finish_stmt(ast_stmt)

  // 3. Search Warranty Policies (保修政策)
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, version, parent_policy_id, name, product_category, product_model, region, channel, duration_months, usage_conditions, exclusions_json, max_auth_amount_cents, max_visits, repeat_window_days, effective_from, effective_to, status, is_frozen, notes, created_by, created_at FROM warranty_policies ORDER BY created_at DESC, code ASC, version DESC",
  )
  try {
    while p_stmt.step() {
      let p = read_policy_row(p_stmt)
      if !user.can_access_region(p.region) {
        continue
      }
      let (st_zh, st_en, st_tone) = policy_status_meta(p.status)
      let excl_joined = p.exclusions.join(" ")
      let hay = ("policy warranty 保修 政策 质保 条款 " +
        p.code +
        " v" +
        p.version.to_string() +
        " " +
        p.name +
        " " +
        p.product_category +
        " " +
        p.product_model +
        " " +
        p.region +
        " " +
        p.channel +
        " " +
        p.duration_months.to_string() +
        "m " +
        p.duration_months.to_string() +
        "个月 " +
        p.usage_conditions +
        " " +
        excl_joined +
        " " +
        p.effective_from +
        " " +
        p.effective_to +
        " " +
        p.notes +
        " " +
        p.status +
        " " +
        st_zh +
        " " +
        st_en).to_lower()

      if !all_tokens_match(hay, tokens) {
        continue
      }

      let mut score = 40
      if p.code.to_lower() == kw_lower {
        score = 100
      } else if p.code.to_lower().contains(kw_lower) {
        score = 85
      } else if p.name.to_lower().contains(kw_lower) ||
        p.product_model.to_lower().contains(kw_lower) {
        score = 75
      } else if p.product_category.to_lower().contains(kw_lower) ||
        p.region.to_lower().contains(kw_lower) {
        score = 65
      }

      let title = "\{p.code} v\{p.version} · \{p.name}"
      let desc = truncate_plain(
        join_non_empty(
          [
            p.product_category,
            p.product_model,
            p.region,
            p.channel,
            p.usage_conditions,
          ],
          " · ",
        ),
        160,
      )

      let tags : Array[Json] = []
      tags.push(
        make_search_tag(if is_en { "Policy" } else { "保修政策" }, "info"),
      )
      tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
      tags.push(
        make_search_tag(
          if is_en {
            "\{p.duration_months} mo"
          } else {
            "\{p.duration_months} 个月"
          },
          "muted",
        ),
      )

      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("policies")
      open_q["sub"] = Json::string("policies")
      open_q["policy_id"] = Json::string(p.id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_q)

      let entry_id = "policy:\{p.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_activity_ts(p.created_at))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)

      candidates.push({
        score,
        updated_at: p.created_at,
        id: entry_id,
        json: Json::object(entry),
      })
    }
  } catch {
    e => {
      finish_stmt(p_stmt)
      raise @plugin_kit.Internal(
        "unified_search policies failed: \{@debug.to_string(e)}",
      )
    }
  }
  finish_stmt(p_stmt)

  // Deterministic ranking: score DESC, updated_at DESC, id ASC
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

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((offset + clamped_limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
