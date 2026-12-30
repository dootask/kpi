///|
/// Cash locations, denominations, shifts, signed minor-unit entries,
/// reversal requests with independent review, post-close amendments, and CSV import/export.

///|
/// Check whether a shift has at least one sealed count round (submitted / recount / accepted).
fn Store::shift_has_sealed_count(
  self : Store,
  shift_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM counts WHERE shift_id = ? AND status IN ('submitted','recount','accepted')",
  )
  bind_str(stmt, 1, shift_id)
  let mut cnt = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query sealed count failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cnt > 0
}

///|
/// Check whether book balance MUST be hidden from this actor for the given shift.
/// PRD CB-01: Before the first round count is sealed, UI, detail API, entries,
/// aggregations, exports, and AI must NOT expose book balance to cashier/AI actors.
pub fn Store::is_blind_hidden_for_shift(
  self : Store,
  shift_id : String,
  shift_status : String,
  user : AuthUser,
) -> Bool raise @plugin_kit.ApiFail {
  if user.can_view_book_during_blind() {
    return false
  }
  if shift_status == "closed" || shift_status == "cancelled" || shift_status == "planned" {
    return false
  }
  !self.shift_has_sealed_count(shift_id)
}

///|
/// Check whether a location currently has an active shift in blind-hidden state for this user.
fn Store::is_blind_hidden_for_location(
  self : Store,
  location_id : String,
  user : AuthUser,
) -> Bool raise @plugin_kit.ApiFail {
  if user.can_view_book_during_blind() {
    return false
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, status FROM shifts WHERE location_id = ? AND status IN ('open','counting','awaiting_review') LIMIT 1",
  )
  bind_str(stmt, 1, location_id)
  let mut found : (String, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_str(stmt, 1)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query active shift failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => false
    Some((sid, st)) => self.is_blind_hidden_for_shift(sid, st, user)
  }
}

///|
/// Compute shift book balance up to cutoff_seq (0 means all entries in the shift).
/// Formula: shift.opening_minor + SUM(cash_entries.amount_minor WHERE seq <= cutoff_seq)
pub fn Store::compute_shift_book_balance(
  self : Store,
  shift_id : String,
  cutoff_seq~ : Int32 = 0,
) -> (Int64, Int32) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT opening_minor FROM shifts WHERE id = ?",
  )
  bind_str(stmt, 1, shift_id)
  let mut found = false
  let mut opening : Int64 = 0L
  try {
    if stmt.step() {
      found = true
      opening = col_int64(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query shift opening failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("班次不存在")
  }

  let sql = if cutoff_seq > 0 {
    "SELECT COALESCE(SUM(amount_minor), 0), COALESCE(MAX(seq), 0) FROM cash_entries WHERE shift_id = ? AND seq <= ?"
  } else {
    "SELECT COALESCE(SUM(amount_minor), 0), COALESCE(MAX(seq), 0) FROM cash_entries WHERE shift_id = ?"
  }
  let s2 = prepare_stmt(self.conn, sql)
  bind_str(s2, 1, shift_id)
  if cutoff_seq > 0 {
    bind_int(s2, 2, cutoff_seq)
  }
  let mut sum_entries : Int64 = 0L
  let mut max_seq : Int32 = 0
  try {
    if s2.step() {
      sum_entries = col_int64(s2, 0)
      max_seq = col_int(s2, 1)
    }
  } catch {
    e => {
      s2.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query shift entries sum failed: \{@debug.to_string(e)}")
    }
  }
  s2.finalize() catch { _ => () }
  (opening + sum_entries, max_seq)
}

///|
/// Rebuild location balance strictly from active shift opening + entries (or last closed shift + subsequent non-shift transfers),
/// and compare against location_balances cache. Used for CB-06 crash recovery integrity verification.
pub fn Store::rebuild_location_balance(
  self : Store,
  location_id : String,
) -> (Int64, Int64, Bool) raise @plugin_kit.ApiFail {
  let s_bal = prepare_stmt(
    self.conn,
    "SELECT balance_minor FROM location_balances WHERE location_id = ?",
  )
  bind_str(s_bal, 1, location_id)
  let mut cached : Int64 = 0L
  let mut found = false
  try {
    if s_bal.step() {
      found = true
      cached = col_int64(s_bal, 0)
    }
  } catch {
    e => {
      s_bal.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query balance cache failed: \{@debug.to_string(e)}")
    }
  }
  s_bal.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("钱箱余额记录不存在")
  }

  // Find latest active or closed shift for this location
  let s_sh = prepare_stmt(
    self.conn,
    "SELECT id, status, closed_minor FROM shifts WHERE location_id = ? AND status != 'cancelled' ORDER BY CASE WHEN status IN ('open','counting','awaiting_review') THEN 0 ELSE 1 END, business_date DESC, sequence DESC, created_at DESC LIMIT 1",
  )
  bind_str(s_sh, 1, location_id)
  let mut sh_opt : (String, String, Int64)? = None
  try {
    if s_sh.step() {
      sh_opt = Some((col_str(s_sh, 0), col_str(s_sh, 1), col_int64(s_sh, 2)))
    }
  } catch {
    e => {
      s_sh.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query latest shift failed: \{@debug.to_string(e)}")
    }
  }
  s_sh.finalize() catch { _ => () }

  let rebuilt = match sh_opt {
    None => cached
    Some((sid, status, closed_minor)) =>
      if status == "closed" {
        closed_minor
      } else {
        let (calc, _) = self.compute_shift_book_balance(sid)
        calc
      }
  }
  (rebuilt, cached, rebuilt == cached)
}

///|
fn Store::get_location_currency_and_code(
  self : Store,
  location_id : String,
) -> (String, String, String, String) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT code, name, currency, status FROM cash_locations WHERE id = ?",
  )
  bind_str(stmt, 1, location_id)
  let mut res : (String, String, String, String)? = None
  try {
    if stmt.step() {
      res = Some(
        (col_str(stmt, 0), col_str(stmt, 1), col_str(stmt, 2), col_str(stmt, 3)),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query location failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match res {
    Some(r) => r
    None => raise @plugin_kit.NotFound("钱箱/现金位置不存在")
  }
}

///|
fn Store::get_location_balance_minor(
  self : Store,
  location_id : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT balance_minor FROM location_balances WHERE location_id = ?",
  )
  bind_str(stmt, 1, location_id)
  let mut bal : Int64 = 0L
  try {
    if stmt.step() {
      bal = col_int64(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query location balance failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  bal
}

///|
fn Store::update_location_balance_delta(
  self : Store,
  location_id : String,
  delta_minor : Int64,
  new_seq~ : Int32 = -1,
  allow_negative~ : Bool = false,
) -> Int64 raise @plugin_kit.ApiFail {
  let current = self.get_location_balance_minor(location_id)
  let next_bal = current + delta_minor
  if !allow_negative && next_bal < 0L {
    raise @plugin_kit.BadRequest(
      "NEGATIVE_BALANCE_FORBIDDEN",
      "钱箱余额不允许为负（当前 \{format_minor(current)}，变动 \{format_minor(delta_minor)}）",
    )
  }
  let sql = if new_seq >= 0 {
    "UPDATE location_balances SET balance_minor = ?, last_seq = ?, updated_at = ? WHERE location_id = ?"
  } else {
    "UPDATE location_balances SET balance_minor = ?, updated_at = ? WHERE location_id = ?"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_int64(stmt, 1, next_bal)
  if new_seq >= 0 {
    bind_int(stmt, 2, new_seq)
    bind_str(stmt, 3, @plugin_kit.now_iso())
    bind_str(stmt, 4, location_id)
  } else {
    bind_str(stmt, 2, @plugin_kit.now_iso())
    bind_str(stmt, 3, location_id)
  }
  step_and_finalize(stmt)
  next_bal
}

///|
fn Store::get_active_shift_id(
  self : Store,
  location_id : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM shifts WHERE location_id = ? AND status IN ('open','counting','awaiting_review') LIMIT 1",
  )
  bind_str(stmt, 1, location_id)
  let mut out : String? = None
  try {
    if stmt.step() {
      out = Some(col_str(stmt, 0))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query active shift failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_denominations(
  self : Store,
  currency~ : String = "",
  business_date~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let sql = if currency != "" && business_date != "" {
    "SELECT id, currency, value_minor, label, kind, valid_from, valid_to, sort_order FROM denominations WHERE currency = ? AND valid_from <= ? AND valid_to >= ? ORDER BY currency, sort_order ASC, value_minor DESC"
  } else if currency != "" {
    "SELECT id, currency, value_minor, label, kind, valid_from, valid_to, sort_order FROM denominations WHERE currency = ? ORDER BY currency, sort_order ASC, value_minor DESC"
  } else {
    "SELECT id, currency, value_minor, label, kind, valid_from, valid_to, sort_order FROM denominations ORDER BY currency, sort_order ASC, value_minor DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if currency != "" {
    bind_str(stmt, 1, currency)
    if business_date != "" {
      bind_str(stmt, 2, business_date)
      bind_str(stmt, 3, business_date)
    }
  }
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["currency"] = Json::string(col_str(stmt, 1))
      let v = col_int64(stmt, 2)
      m["value_minor"] = Json::number(v.to_double())
      m["value_formatted"] = Json::string(format_minor(v))
      m["label"] = Json::string(col_str(stmt, 3))
      m["kind"] = Json::string(col_str(stmt, 4))
      m["valid_from"] = Json::string(col_str(stmt, 5))
      m["valid_to"] = Json::string(col_str(stmt, 6))
      m["sort_order"] = Json::number(col_int(stmt, 7).to_double())
      items.push(Json::object(m))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List denominations failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
pub fn Store::list_cash_locations(
  self : Store,
  user : AuthUser,
  currency~ : String = "",
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT l.id, l.code, l.name, l.site_id, l.site_name, l.location_type, l.currency, l.custodian_id, l.custodian_name, l.status, l.row_version, l.updated_at, COALESCE(b.balance_minor, 0), COALESCE(b.last_seq, 0) FROM cash_locations l LEFT JOIN location_balances b ON b.location_id = l.id ORDER BY l.site_id, l.code",
  )
  let raw_rows : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
      String,
      String,
      Int32,
      String,
      Int64,
      Int32,
    ),
  ] = []
  try {
    while stmt.step() {
      let cur = col_str(stmt, 6)
      let st = col_str(stmt, 9)
      if currency != "" && cur != currency {
        continue
      }
      if status != "" && st != status {
        continue
      }
      raw_rows.push(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          col_str(stmt, 5),
          cur,
          col_int(stmt, 7),
          col_str(stmt, 8),
          st,
          col_int(stmt, 10),
          col_str(stmt, 11),
          col_int64(stmt, 12),
          col_int(stmt, 13),
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List locations failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let items : Array[Json] = []
  for row in raw_rows {
    let (
      id,
      code,
      name,
      site_id,
      site_name,
      loc_type,
      cur,
      cust_id,
      cust_name,
      st,
      ver,
      upd,
      bal,
      last_seq,
    ) = row
    let blind_hidden = self.is_blind_hidden_for_location(id, user)
    let active_sid = self.get_active_shift_id(id).unwrap_or("")
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(id)
    m["code"] = Json::string(code)
    m["name"] = Json::string(name)
    m["site_id"] = Json::string(site_id)
    m["site_name"] = Json::string(site_name)
    m["location_type"] = Json::string(loc_type)
    m["currency"] = Json::string(cur)
    m["custodian_id"] = Json::number(cust_id.to_double())
    m["custodian_name"] = Json::string(cust_name)
    m["status"] = Json::string(st)
    m["version"] = Json::number(ver.to_double())
    m["active_shift_id"] = Json::string(active_sid)
    m["blind_hidden"] = Json::boolean(blind_hidden)
    if blind_hidden {
      m["balance_minor"] = Json::null()
      m["balance_formatted"] = Json::null()
    } else {
      m["balance_minor"] = Json::number(bal.to_double())
      m["balance_formatted"] = Json::string(format_minor(bal))
    }
    m["last_seq"] = Json::number(last_seq.to_double())
    m["updated_at"] = Json::string(upd)
    items.push(Json::object(m))
  }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["next_cursor"] = Json::null()
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
pub fn Store::create_cash_location(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_supervise() {
    raise @plugin_kit.Forbidden("仅现金主管可创建钱箱或现金位置")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let code = json_str(body, "code").to_upper()
  let name = json_str(body, "name")
  let site_id = json_str(body, "site_id", default_val="SZ01")
  let site_name = json_str(body, "site_name", default_val="拾光便利·苏州一店")
  let loc_type = json_str(body, "location_type", default_val="till")
  let currency = json_str(body, "currency", default_val="CNY").to_upper()
  let custodian_id = json_int(body, "custodian_id", default_val=user.userid)
  let custodian_name = json_str(
    body,
    "custodian_name",
    default_val=user.nickname,
  )
  let initial_minor = json_int64(body, "initial_balance_minor", default_val=0L)

  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "钱箱编码与名称不能为空")
  }
  if currency.length() != 3 {
    raise @plugin_kit.BadRequest("INVALID_CURRENCY", "币种必须为 3 位标准代码（如 CNY / USD）")
  }
  if loc_type != "till" && loc_type != "safe" && loc_type != "treasury" {
    raise @plugin_kit.BadRequest("INVALID_TYPE", "位置类型仅支持 till / safe / treasury")
  }
  if initial_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "初始余额不能为负")
  }

  let id = next_id("loc")
  let now = @plugin_kit.now_iso()
  self.begin_immediate()
  try {
    let s1 = prepare_stmt(
      self.conn,
      "INSERT INTO cash_locations (id, code, name, site_id, site_name, location_type, currency, custodian_id, custodian_name, status, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)",
    )
    bind_str(s1, 1, id)
    bind_str(s1, 2, code)
    bind_str(s1, 3, name)
    bind_str(s1, 4, site_id)
    bind_str(s1, 5, site_name)
    bind_str(s1, 6, loc_type)
    bind_str(s1, 7, currency)
    bind_int(s1, 8, custodian_id)
    bind_str(s1, 9, custodian_name)
    bind_str(s1, 10, now)
    bind_str(s1, 11, now)
    step_and_finalize(s1)

    let s2 = prepare_stmt(
      self.conn,
      "INSERT INTO location_balances (location_id, currency, balance_minor, last_seq, updated_at) VALUES (?, ?, ?, 0, ?)",
    )
    bind_str(s2, 1, id)
    bind_str(s2, 2, currency)
    bind_int64(s2, 3, initial_minor)
    bind_str(s2, 4, now)
    step_and_finalize(s2)

    // Optional denominations array
    match body.get("denominations") {
      Some(Array(arr)) => {
        let mut ord = 1
        for item in arr {
          match item {
            Object(dm) => {
              let v = json_int64(dm, "value_minor")
              if v > 0L {
                let lbl = json_str(
                  dm,
                  "label",
                  default_val="\{currency} \{format_minor(v)}",
                )
                let dkind = json_str(dm, "kind", default_val="note")
                let vf = json_str(dm, "valid_from", default_val="2020-01-01")
                let vt = json_str(dm, "valid_to", default_val="2099-12-31")
                let sd = prepare_stmt(
                  self.conn,
                  "INSERT OR IGNORE INTO denominations (id, currency, value_minor, label, kind, valid_from, valid_to, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                bind_str(sd, 1, next_id("den"))
                bind_str(sd, 2, currency)
                bind_int64(sd, 3, v)
                bind_str(sd, 4, lbl)
                bind_str(sd, 5, if dkind == "coin" { "coin" } else { "note" })
                bind_str(sd, 6, vf)
                bind_str(sd, 7, vt)
                bind_int(sd, 8, ord)
                bind_str(sd, 9, now)
                step_and_finalize(sd)
                ord += 1
              }
            }
            _ => ()
          }
        }
      }
      _ => ()
    }

    let resp_m : Map[String, Json] = Map([])
    resp_m["id"] = Json::string(id)
    resp_m["code"] = Json::string(code)
    resp_m["name"] = Json::string(name)
    resp_m["site_id"] = Json::string(site_id)
    resp_m["site_name"] = Json::string(site_name)
    resp_m["location_type"] = Json::string(loc_type)
    resp_m["currency"] = Json::string(currency)
    resp_m["custodian_id"] = Json::number(custodian_id.to_double())
    resp_m["custodian_name"] = Json::string(custodian_name)
    resp_m["balance_minor"] = Json::number(initial_minor.to_double())
    resp_m["balance_formatted"] = Json::string(format_minor(initial_minor))
    resp_m["status"] = Json::string("active")
    resp_m["version"] = Json::number(1.0)
    let resp = Json::object(resp_m)
    self.record_audit(
      user,
      "location.create",
      "cash_location",
      id,
      after_json=resp.stringify(),
    )
    self.save_idempotency(idempotency_key, payload_hash, 201, resp)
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
pub fn Store::preview_shift_opening(
  self : Store,
  body : Map[String, Json],
  _user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let location_id = json_str(body, "location_id")
  if location_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请指定钱箱位置 location_id")
  }
  let (code, name, currency, status) = self.get_location_currency_and_code(
    location_id,
  )
  if status != "active" {
    raise @plugin_kit.BadRequest("LOCATION_INACTIVE", "该钱箱已停用，无法开班")
  }
  let active_shift = self.get_active_shift_id(location_id)

  // Latest closed shift for handoff linkage
  let s_prev = prepare_stmt(
    self.conn,
    "SELECT id, business_date, sequence, shift_name, closed_minor, closed_at, closed_by_name FROM shifts WHERE location_id = ? AND status = 'closed' ORDER BY business_date DESC, sequence DESC, closed_at DESC LIMIT 1",
  )
  bind_str(s_prev, 1, location_id)
  let mut prev_json = Json::null()
  let mut expected_opening : Int64 = self.get_location_balance_minor(location_id)
  let mut opening_source = "initial_float"
  try {
    if s_prev.step() {
      let pm : Map[String, Json] = Map([])
      pm["id"] = Json::string(col_str(s_prev, 0))
      pm["business_date"] = Json::string(col_str(s_prev, 1))
      pm["sequence"] = Json::number(col_int(s_prev, 2).to_double())
      pm["shift_name"] = Json::string(col_str(s_prev, 3))
      let cm = col_int64(s_prev, 4)
      pm["closed_minor"] = Json::number(cm.to_double())
      pm["closed_formatted"] = Json::string(format_minor(cm))
      pm["closed_at"] = Json::string(col_str(s_prev, 5))
      pm["closed_by_name"] = Json::string(col_str(s_prev, 6))
      prev_json = Json::object(pm)
      expected_opening = cm
      opening_source = "prev_handoff"
    }
  } catch {
    e => {
      s_prev.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query prev shift failed: \{@debug.to_string(e)}")
    }
  }
  s_prev.finalize() catch { _ => () }

  // Open differences & pending transfers for this location
  let s_diff = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM differences WHERE location_id = ? AND status IN ('open','investigating','explained_no_adjustment')",
  )
  bind_str(s_diff, 1, location_id)
  let mut open_diffs = 0
  try {
    if s_diff.step() {
      open_diffs = col_int(s_diff, 0)
    }
  } catch {
    _ => ()
  }
  s_diff.finalize() catch { _ => () }

  let s_trf = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM transfers WHERE (source_location_id = ? OR dest_location_id = ?) AND outstanding_minor > 0",
  )
  bind_str(s_trf, 1, location_id)
  bind_str(s_trf, 2, location_id)
  let mut open_transfers = 0
  try {
    if s_trf.step() {
      open_transfers = col_int(s_trf, 0)
    }
  } catch {
    _ => ()
  }
  s_trf.finalize() catch { _ => () }

  let m : Map[String, Json] = Map([])
  m["location_id"] = Json::string(location_id)
  m["location_code"] = Json::string(code)
  m["location_name"] = Json::string(name)
  m["currency"] = Json::string(currency)
  m["can_open"] = Json::boolean(active_shift is None)
  m["blocking_active_shift_id"] = match active_shift {
    Some(sid) => Json::string(sid)
    None => Json::null()
  }
  m["opening_source"] = Json::string(opening_source)
  m["expected_opening_minor"] = Json::number(expected_opening.to_double())
  m["expected_opening_formatted"] = Json::string(format_minor(expected_opening))
  m["previous_shift"] = prev_json
  m["unresolved_differences_count"] = Json::number(open_diffs.to_double())
  m["in_transit_transfers_count"] = Json::number(open_transfers.to_double())
  Json::object(m)
}

///|
pub fn Store::open_shift(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权执行开班操作")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let location_id = json_str(body, "location_id")
  let business_date = json_str(body, "business_date", default_val="2027-02-01")
  let shift_name = json_str(body, "shift_name")
  let confirm_physical = json_bool(body, "confirm_physical_received", default_val=true)
  if location_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "缺少 location_id")
  }
  if !confirm_physical {
    raise @plugin_kit.BadRequest("PHYSICAL_NOT_CONFIRMED", "必须先核对并确认期初实物现钞后才可开班")
  }
  let (_, _, currency, loc_status) = self.get_location_currency_and_code(
    location_id,
  )
  if loc_status != "active" {
    raise @plugin_kit.BadRequest("LOCATION_INACTIVE", "该钱箱已停用")
  }

  self.begin_immediate()
  try {
    match self.get_active_shift_id(location_id) {
      Some(_) =>
        raise @plugin_kit.Conflict(
          "ACTIVE_SHIFT_EXISTS",
          "该钱箱已存在活动班次，同一钱箱最多仅允许一个活动班",
        )
      None => ()
    }

    // Determine previous closed shift handoff base
    let s_prev = prepare_stmt(
      self.conn,
      "SELECT id, closed_minor FROM shifts WHERE location_id = ? AND status = 'closed' ORDER BY business_date DESC, sequence DESC, closed_at DESC LIMIT 1",
    )
    bind_str(s_prev, 1, location_id)
    let mut prev_shift_id = ""
    let mut prev_closed_minor : Int64 = -1L
    try {
      if s_prev.step() {
        prev_shift_id = col_str(s_prev, 0)
        prev_closed_minor = col_int64(s_prev, 1)
      }
    } catch {
      e => {
        s_prev.finalize() catch { _ => () }
        raise @plugin_kit.Internal("Query prev shift failed: \{@debug.to_string(e)}")
      }
    }
    s_prev.finalize() catch { _ => () }

    let has_explicit_opening = body.contains("opening_minor")
    let req_opening = json_int64(body, "opening_minor", default_val=-1L)
    let opening_source = if prev_shift_id != "" {
      "prev_handoff"
    } else {
      "initial_float"
    }
    let opening_minor = if prev_shift_id != "" {
      if has_explicit_opening && req_opening != prev_closed_minor {
        raise @plugin_kit.BadRequest(
          "INVALID_AMOUNT",
          "期初金额必须与前班交接实盘基数（\{format_minor(prev_closed_minor)}）一致，不能手工篡改覆盖上期差额",
        )
      }
      prev_closed_minor
    } else if has_explicit_opening {
      if req_opening < 0L {
        raise @plugin_kit.BadRequest("INVALID_AMOUNT", "期初备用金不能为负")
      }
      req_opening
    } else {
      self.get_location_balance_minor(location_id)
    }

    // Next sequence on this business_date
    let s_seq = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(sequence), 0) FROM shifts WHERE location_id = ? AND business_date = ?",
    )
    bind_str(s_seq, 1, location_id)
    bind_str(s_seq, 2, business_date)
    let mut seq = 0
    try {
      if s_seq.step() {
        seq = col_int(s_seq, 0)
      }
    } catch {
      _ => ()
    }
    s_seq.finalize() catch { _ => () }
    let next_seq = seq + 1

    let resolved_name = if shift_name != "" {
      shift_name
    } else {
      "\{business_date} 第\{next_seq}班"
    }
    let sid = next_id("shift")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO shifts (id, location_id, business_date, sequence, shift_name, opened_by, opened_by_name, prev_shift_id, opening_minor, opening_source, cutoff_seq, status, closed_minor, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'open', 0, 1, ?, ?)",
    )
    bind_str(ins, 1, sid)
    bind_str(ins, 2, location_id)
    bind_str(ins, 3, business_date)
    bind_int(ins, 4, next_seq)
    bind_str(ins, 5, resolved_name)
    bind_int(ins, 6, user.userid)
    bind_str(ins, 7, user.nickname)
    bind_str(ins, 8, prev_shift_id)
    bind_int64(ins, 9, opening_minor)
    bind_str(ins, 10, opening_source)
    bind_str(ins, 11, now)
    bind_str(ins, 12, now)
    step_and_finalize(ins)

    // Align location_balances cache to opening_minor
    let ub = prepare_stmt(
      self.conn,
      "UPDATE location_balances SET balance_minor = ?, last_seq = 0, updated_at = ? WHERE location_id = ?",
    )
    bind_int64(ub, 1, opening_minor)
    bind_str(ub, 2, now)
    bind_str(ub, 3, location_id)
    step_and_finalize(ub)

    let resp_m : Map[String, Json] = Map([])
    resp_m["id"] = Json::string(sid)
    resp_m["location_id"] = Json::string(location_id)
    resp_m["currency"] = Json::string(currency)
    resp_m["business_date"] = Json::string(business_date)
    resp_m["sequence"] = Json::number(next_seq.to_double())
    resp_m["shift_name"] = Json::string(resolved_name)
    resp_m["prev_shift_id"] = Json::string(prev_shift_id)
    resp_m["opening_minor"] = Json::number(opening_minor.to_double())
    resp_m["opening_formatted"] = Json::string(format_minor(opening_minor))
    resp_m["opening_source"] = Json::string(opening_source)
    resp_m["status"] = Json::string("open")
    resp_m["version"] = Json::number(1.0)
    let resp = Json::object(resp_m)
    self.record_audit(
      user,
      "shift.open",
      "shift",
      sid,
      after_json=resp.stringify(),
    )
    self.save_idempotency(idempotency_key, payload_hash, 201, resp)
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
pub fn Store::list_shifts(
  self : Store,
  user : AuthUser,
  location_id~ : String = "",
  status~ : String = "",
  business_date~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.location_id, l.code, l.name, l.currency, s.business_date, s.sequence, s.shift_name, s.opened_by, s.opened_by_name, s.prev_shift_id, s.opening_minor, s.opening_source, s.cutoff_seq, s.status, s.closed_minor, s.closed_at, s.closed_by_name, s.row_version, s.created_at FROM shifts s JOIN cash_locations l ON l.id = s.location_id ORDER BY CASE WHEN s.status IN ('open','counting','awaiting_review') THEN 0 ELSE 1 END, s.business_date DESC, s.sequence DESC, s.created_at DESC",
  )
  let rows : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
      String,
      Int32,
      String,
      String,
      Int64,
      String,
      Int32,
      String,
      Int64,
      String,
      String,
      Int32,
      String,
    ),
  ] = []
  try {
    while stmt.step() {
      let lid = col_str(stmt, 1)
      let bdate = col_str(stmt, 5)
      let st = col_str(stmt, 14)
      if location_id != "" && lid != location_id {
        continue
      }
      if status != "" && st != status {
        continue
      }
      if business_date != "" && bdate != business_date {
        continue
      }
      rows.push(
        (
          col_str(stmt, 0),
          lid,
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          bdate,
          col_int(stmt, 6),
          col_str(stmt, 7),
          col_int(stmt, 8),
          col_str(stmt, 9),
          col_str(stmt, 10),
          col_int64(stmt, 11),
          col_str(stmt, 12),
          col_int(stmt, 13),
          st,
          col_int64(stmt, 15),
          col_str(stmt, 16),
          col_str(stmt, 17),
          col_int(stmt, 18),
          col_str(stmt, 19),
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List shifts failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let items : Array[Json] = []
  for r in rows {
    let (
      sid,
      lid,
      lcode,
      lname,
      cur,
      bdate,
      seq,
      sname,
      oby,
      oname,
      prev_id,
      open_m,
      open_src,
      cutoff,
      st,
      closed_m,
      closed_at,
      closed_by,
      ver,
      created,
    ) = r
    let blind_hidden = self.is_blind_hidden_for_shift(sid, st, user)
    let (book_m, max_seq) = self.compute_shift_book_balance(sid)
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(sid)
    m["location_id"] = Json::string(lid)
    m["location_code"] = Json::string(lcode)
    m["location_name"] = Json::string(lname)
    m["currency"] = Json::string(cur)
    m["business_date"] = Json::string(bdate)
    m["sequence"] = Json::number(seq.to_double())
    m["shift_name"] = Json::string(sname)
    m["opened_by"] = Json::number(oby.to_double())
    m["opened_by_name"] = Json::string(oname)
    m["prev_shift_id"] = Json::string(prev_id)
    m["opening_minor"] = Json::number(open_m.to_double())
    m["opening_formatted"] = Json::string(format_minor(open_m))
    m["opening_source"] = Json::string(open_src)
    m["cutoff_seq"] = Json::number(cutoff.to_double())
    m["entries_count"] = Json::number(max_seq.to_double())
    m["status"] = Json::string(st)
    m["blind_hidden"] = Json::boolean(blind_hidden)
    if blind_hidden {
      m["book_balance_minor"] = Json::null()
      m["book_balance_formatted"] = Json::null()
    } else {
      let disp = if st == "closed" { closed_m } else { book_m }
      m["book_balance_minor"] = Json::number(disp.to_double())
      m["book_balance_formatted"] = Json::string(format_minor(disp))
    }
    m["closed_minor"] = if st == "closed" {
      Json::number(closed_m.to_double())
    } else {
      Json::null()
    }
    m["closed_at"] = Json::string(closed_at)
    m["closed_by_name"] = Json::string(closed_by)
    m["version"] = Json::number(ver.to_double())
    m["created_at"] = Json::string(created)
    items.push(Json::object(m))
  }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["next_cursor"] = Json::null()
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
pub fn Store::get_shift(
  self : Store,
  shift_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.location_id, l.code, l.name, l.site_name, l.currency, s.business_date, s.sequence, s.shift_name, s.opened_by, s.opened_by_name, s.prev_shift_id, s.opening_minor, s.opening_source, s.cutoff_seq, s.status, s.closed_minor, s.closed_at, s.closed_by, s.closed_by_name, s.row_version, s.created_at, s.updated_at FROM shifts s JOIN cash_locations l ON l.id = s.location_id WHERE s.id = ?",
  )
  bind_str(stmt, 1, shift_id)
  let mut found = false
  let mut lid = ""
  let mut lcode = ""
  let mut lname = ""
  let mut sname_site = ""
  let mut cur = ""
  let mut bdate = ""
  let mut seq = 0
  let mut sname = ""
  let mut oby = 0
  let mut oname = ""
  let mut prev_id = ""
  let mut open_m : Int64 = 0L
  let mut open_src = ""
  let mut cutoff = 0
  let mut st = ""
  let mut closed_m : Int64 = 0L
  let mut closed_at = ""
  let mut closed_by_id = 0
  let mut closed_by = ""
  let mut ver = 1
  let mut created = ""
  let mut updated = ""
  try {
    if stmt.step() {
      found = true
      lid = col_str(stmt, 1)
      lcode = col_str(stmt, 2)
      lname = col_str(stmt, 3)
      sname_site = col_str(stmt, 4)
      cur = col_str(stmt, 5)
      bdate = col_str(stmt, 6)
      seq = col_int(stmt, 7)
      sname = col_str(stmt, 8)
      oby = col_int(stmt, 9)
      oname = col_str(stmt, 10)
      prev_id = col_str(stmt, 11)
      open_m = col_int64(stmt, 12)
      open_src = col_str(stmt, 13)
      cutoff = col_int(stmt, 14)
      st = col_str(stmt, 15)
      closed_m = col_int64(stmt, 16)
      closed_at = col_str(stmt, 17)
      closed_by_id = col_int(stmt, 18)
      closed_by = col_str(stmt, 19)
      ver = col_int(stmt, 20)
      created = col_str(stmt, 21)
      updated = col_str(stmt, 22)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Get shift failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("班次不存在")
  }

  let blind_hidden = self.is_blind_hidden_for_shift(shift_id, st, user)
  let (book_m, max_seq) = self.compute_shift_book_balance(shift_id)
  let counts = self.list_counts_for_shift(shift_id, blind_hidden)

  // List amendments referencing this shift (as original_shift_id)
  let s_am = prepare_stmt(
    self.conn,
    "SELECT id, current_shift_id, amount_minor, reason, entry_id, created_by_name, created_at FROM shift_amendments WHERE original_shift_id = ? ORDER BY created_at DESC",
  )
  bind_str(s_am, 1, shift_id)
  let amendments : Array[Json] = []
  try {
    while s_am.step() {
      let am : Map[String, Json] = Map([])
      am["id"] = Json::string(col_str(s_am, 0))
      am["current_shift_id"] = Json::string(col_str(s_am, 1))
      let amt = col_int64(s_am, 2)
      am["amount_minor"] = Json::number(amt.to_double())
      am["amount_formatted"] = Json::string(format_minor(amt))
      am["reason"] = Json::string(col_str(s_am, 3))
      am["entry_id"] = Json::string(col_str(s_am, 4))
      am["created_by_name"] = Json::string(col_str(s_am, 5))
      am["created_at"] = Json::string(col_str(s_am, 6))
      amendments.push(Json::object(am))
    }
  } catch {
    _ => ()
  }
  s_am.finalize() catch { _ => () }

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(shift_id)
  m["location_id"] = Json::string(lid)
  m["location_code"] = Json::string(lcode)
  m["location_name"] = Json::string(lname)
  m["site_name"] = Json::string(sname_site)
  m["currency"] = Json::string(cur)
  m["business_date"] = Json::string(bdate)
  m["sequence"] = Json::number(seq.to_double())
  m["shift_name"] = Json::string(sname)
  m["opened_by"] = Json::number(oby.to_double())
  m["opened_by_name"] = Json::string(oname)
  m["prev_shift_id"] = Json::string(prev_id)
  m["opening_minor"] = Json::number(open_m.to_double())
  m["opening_formatted"] = Json::string(format_minor(open_m))
  m["opening_source"] = Json::string(open_src)
  m["cutoff_seq"] = Json::number(cutoff.to_double())
  m["entries_count"] = Json::number(max_seq.to_double())
  m["status"] = Json::string(st)
  m["blind_hidden"] = Json::boolean(blind_hidden)
  if !blind_hidden {
    let disp = if st == "closed" { closed_m } else { book_m }
    m["book_balance_minor"] = Json::number(disp.to_double())
    m["book_balance_formatted"] = Json::string(format_minor(disp))
  }
  if st == "closed" {
    m["closed_minor"] = Json::number(closed_m.to_double())
    m["closed_formatted"] = Json::string(format_minor(closed_m))
  }
  m["closed_at"] = Json::string(closed_at)
  m["closed_by"] = Json::number(closed_by_id.to_double())
  m["closed_by_name"] = Json::string(closed_by)
  m["counts"] = Json::array(counts)
  m["amendments"] = Json::array(amendments)
  m["version"] = Json::number(ver.to_double())
  m["created_at"] = Json::string(created)
  m["updated_at"] = Json::string(updated)
  Json::object(m)
}

///|
pub fn Store::list_cash_entries(
  self : Store,
  shift_id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if user.is_ai {
    raise @plugin_kit.Forbidden("AI 角色不可直接拉取受控现金明细流水")
  }
  let s_sh = prepare_stmt(
    self.conn,
    "SELECT status, opening_minor, location_id FROM shifts WHERE id = ?",
  )
  bind_str(s_sh, 1, shift_id)
  let mut found = false
  let mut status = ""
  let mut opening : Int64 = 0L
  try {
    if s_sh.step() {
      found = true
      status = col_str(s_sh, 0)
      opening = col_int64(s_sh, 1)
    }
  } catch {
    e => {
      s_sh.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query shift failed: \{@debug.to_string(e)}")
    }
  }
  s_sh.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("班次不存在")
  }

  let blind_hidden = self.is_blind_hidden_for_shift(shift_id, status, user)
  if blind_hidden {
    // PRD §5.④ & CB-01: Strictly forbid reading/aggregating entries to back-calculate book balance during blind count
    raise @plugin_kit.Forbidden(
      "首轮盲盘封存前禁止收银角色拉取明细金额或聚合反推账面余额",
    )
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, seq, kind, amount_minor, currency, source_system, source_key, reason, voucher_no, file_id, reverses_id, approval_id, posted_by, posted_by_name, posted_at, business_date FROM cash_entries WHERE shift_id = ? ORDER BY seq ASC",
  )
  bind_str(stmt, 1, shift_id)
  let items : Array[Json] = []
  let mut running = opening
  try {
    while stmt.step() {
      let amt = col_int64(stmt, 3)
      running = running + amt
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["shift_id"] = Json::string(shift_id)
      m["seq"] = Json::number(col_int(stmt, 1).to_double())
      m["kind"] = Json::string(col_str(stmt, 2))
      m["amount_minor"] = Json::number(amt.to_double())
      m["amount_formatted"] = Json::string(format_minor(amt))
      m["running_balance_minor"] = Json::number(running.to_double())
      m["running_balance_formatted"] = Json::string(format_minor(running))
      m["currency"] = Json::string(col_str(stmt, 4))
      m["source_system"] = Json::string(col_str(stmt, 5))
      m["source_key"] = Json::string(col_str(stmt, 6))
      m["reason"] = Json::string(col_str(stmt, 7))
      m["voucher_no"] = Json::string(col_str(stmt, 8))
      m["file_id"] = Json::string(col_str(stmt, 9))
      m["reverses_id"] = Json::string(col_str(stmt, 10))
      m["approval_id"] = Json::string(col_str(stmt, 11))
      m["posted_by"] = Json::number(col_int(stmt, 12).to_double())
      m["posted_by_name"] = Json::string(col_str(stmt, 13))
      m["posted_at"] = Json::string(col_str(stmt, 14))
      m["business_date"] = Json::string(col_str(stmt, 15))
      items.push(Json::object(m))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List entries failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["opening_minor"] = Json::number(opening.to_double())
  resp["book_balance_minor"] = Json::number(running.to_double())
  resp["book_balance_formatted"] = Json::string(format_minor(running))
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
fn Store::validate_cash_entry_input(
  self : Store,
  body : Map[String, Json],
) -> (String, String, String, String, Int64, String, String, String, String, String) raise @plugin_kit.ApiFail {
  let shift_id = json_str(body, "shift_id")
  let kind = json_str(body, "kind")
  let payment_method = json_str(body, "payment_method", default_val="cash")
  let source_system = json_str(body, "source_system", default_val="manual")
  let source_key = json_str(body, "source_key")
  let reason = json_str(body, "reason")
  let voucher_no = json_str(body, "voucher_no")
  let req_currency = json_str(body, "currency").to_upper()

  if is_electronic_payment_method(payment_method) ||
    is_electronic_payment_method(source_system) ||
    is_electronic_payment_method(reason) {
    raise @plugin_kit.BadRequest(
      "NON_CASH_REJECTED",
      "仅记录实物现金收付，已拒绝微信/支付宝/刷卡/储值等非现金支付流水",
    )
  }
  if shift_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "缺少 shift_id")
  }
  if !is_valid_entry_kind(kind) {
    raise @plugin_kit.BadRequest(
      "INVALID_KIND",
      "流水类型仅支持 receipt / refund / cash_payout / float_in / safe_drop",
    )
  }
  let amount_minor = if body.contains("amount_minor") {
    json_int64(body, "amount_minor")
  } else {
    let raw_dec = json_str(body, "amount_decimal")
    match parse_decimal_to_minor(raw_dec) {
      Some(v) => v
      None => 0L
    }
  }
  if amount_minor == 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "现金金额必须为非零最小单位整数")
  }
  let exp_sign = expected_sign_for_kind(kind)
  if exp_sign > 0 && amount_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_SIGN", "类型 \{kind} 金额必须为正数")
  }
  if exp_sign < 0 && amount_minor > 0L {
    raise @plugin_kit.BadRequest("INVALID_SIGN", "类型 \{kind} 金额必须为负数")
  }

  let s_sh = prepare_stmt(
    self.conn,
    "SELECT s.location_id, l.currency, s.status, s.business_date FROM shifts s JOIN cash_locations l ON l.id = s.location_id WHERE s.id = ?",
  )
  bind_str(s_sh, 1, shift_id)
  let mut found = false
  let mut loc_id = ""
  let mut loc_cur = ""
  let mut st = ""
  let mut bdate = ""
  try {
    if s_sh.step() {
      found = true
      loc_id = col_str(s_sh, 0)
      loc_cur = col_str(s_sh, 1)
      st = col_str(s_sh, 2)
      bdate = col_str(s_sh, 3)
    }
  } catch {
    e => {
      s_sh.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query shift failed: \{@debug.to_string(e)}")
    }
  }
  s_sh.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("班次不存在")
  }
  if st == "closed" || st == "cancelled" {
    raise @plugin_kit.BadRequest(
      "SHIFT_ALREADY_CLOSED",
      "已关班不可直接补插流水，请在当前活动班创建补正记录并引用原班",
    )
  }
  if st != "open" && st != "counting" {
    raise @plugin_kit.BadRequest("SHIFT_NOT_OPEN", "当前班次状态不允许过账新流水")
  }
  if req_currency != "" && req_currency != loc_cur {
    raise @plugin_kit.BadRequest(
      "CURRENCY_MISMATCH",
      "币种不匹配：钱箱币种为 \{loc_cur}，禁止混入 \{req_currency}",
    )
  }
  (
    shift_id,
    loc_id,
    loc_cur,
    kind,
    amount_minor,
    source_system,
    source_key,
    reason,
    voucher_no,
    bdate,
  )
}

///|
pub fn Store::preview_cash_entry(
  self : Store,
  body : Map[String, Json],
  _user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let (
    shift_id,
    loc_id,
    loc_cur,
    kind,
    amount_minor,
    source_system,
    source_key,
    reason,
    voucher_no,
    bdate,
  ) = self.validate_cash_entry_input(body)

  let mut duplicate = false
  if source_key != "" {
    let sd = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM cash_entries WHERE source_system = ? AND source_key = ? AND kind = ?",
    )
    bind_str(sd, 1, source_system)
    bind_str(sd, 2, source_key)
    bind_str(sd, 3, kind)
    try {
      if sd.step() {
        duplicate = col_int(sd, 0) > 0
      }
    } catch {
      _ => ()
    }
    sd.finalize() catch { _ => () }
  }

  let m : Map[String, Json] = Map([])
  m["valid"] = Json::boolean(!duplicate)
  m["duplicate_source"] = Json::boolean(duplicate)
  m["shift_id"] = Json::string(shift_id)
  m["location_id"] = Json::string(loc_id)
  m["currency"] = Json::string(loc_cur)
  m["kind"] = Json::string(kind)
  m["amount_minor"] = Json::number(amount_minor.to_double())
  m["amount_formatted"] = Json::string(format_minor(amount_minor))
  m["source_system"] = Json::string(source_system)
  m["source_key"] = Json::string(source_key)
  m["reason"] = Json::string(reason)
  m["voucher_no"] = Json::string(voucher_no)
  m["business_date"] = Json::string(bdate)
  Json::object(m)
}

///|
pub fn Store::post_cash_entry(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权过账现金流水")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let (
    shift_id,
    loc_id,
    loc_cur,
    kind,
    amount_minor,
    source_system,
    source_key,
    reason,
    voucher_no,
    bdate,
  ) = self.validate_cash_entry_input(body)
  let file_id = json_str(body, "file_id")

  self.begin_immediate()
  try {
    // Check source deduplication (return existing entry idempotently or reject duplicate)
    if source_key != "" {
      let sd = prepare_stmt(
        self.conn,
        "SELECT id, seq, amount_minor, posted_at FROM cash_entries WHERE source_system = ? AND source_key = ? AND kind = ?",
      )
      bind_str(sd, 1, source_system)
      bind_str(sd, 2, source_key)
      bind_str(sd, 3, kind)
      let mut dup_opt : (String, Int32, Int64, String)? = None
      try {
        if sd.step() {
          dup_opt = Some(
            (col_str(sd, 0), col_int(sd, 1), col_int64(sd, 2), col_str(sd, 3)),
          )
        }
      } catch {
        _ => ()
      }
      sd.finalize() catch { _ => () }
      match dup_opt {
        Some((eid, eseq, eamt, eposted)) => {
          let dm : Map[String, Json] = Map([])
          dm["id"] = Json::string(eid)
          dm["shift_id"] = Json::string(shift_id)
          dm["location_id"] = Json::string(loc_id)
          dm["seq"] = Json::number(eseq.to_double())
          dm["kind"] = Json::string(kind)
          dm["amount_minor"] = Json::number(eamt.to_double())
          dm["amount_formatted"] = Json::string(format_minor(eamt))
          dm["currency"] = Json::string(loc_cur)
          dm["source_system"] = Json::string(source_system)
          dm["source_key"] = Json::string(source_key)
          dm["deduplicated"] = Json::boolean(true)
          dm["posted_at"] = Json::string(eposted)
          let resp = Json::object(dm)
          self.save_idempotency(idempotency_key, payload_hash, 200, resp)
          self.commit_tx()
          return resp
        }
        None => ()
      }
    }

    let (_, cur_seq) = self.compute_shift_book_balance(shift_id)
    let next_seq = cur_seq + 1
    let _ = self.update_location_balance_delta(
      loc_id,
      amount_minor,
      new_seq=next_seq,
    )

    let eid = next_id("ent")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, voucher_no, file_id, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, eid)
    bind_str(ins, 2, shift_id)
    bind_str(ins, 3, loc_id)
    bind_int(ins, 4, next_seq)
    bind_str(ins, 5, kind)
    bind_int64(ins, 6, amount_minor)
    bind_str(ins, 7, loc_cur)
    bind_str(ins, 8, source_system)
    bind_str(ins, 9, source_key)
    bind_str(ins, 10, reason)
    bind_str(ins, 11, voucher_no)
    bind_str(ins, 12, file_id)
    bind_int(ins, 13, user.userid)
    bind_str(ins, 14, user.nickname)
    bind_str(ins, 15, now)
    bind_str(ins, 16, bdate)
    bind_str(ins, 17, now)
    step_and_finalize(ins)

    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(eid)
    rm["shift_id"] = Json::string(shift_id)
    rm["location_id"] = Json::string(loc_id)
    rm["seq"] = Json::number(next_seq.to_double())
    rm["kind"] = Json::string(kind)
    rm["amount_minor"] = Json::number(amount_minor.to_double())
    rm["amount_formatted"] = Json::string(format_minor(amount_minor))
    rm["currency"] = Json::string(loc_cur)
    rm["source_system"] = Json::string(source_system)
    rm["source_key"] = Json::string(source_key)
    rm["reason"] = Json::string(reason)
    rm["voucher_no"] = Json::string(voucher_no)
    rm["deduplicated"] = Json::boolean(false)
    rm["posted_at"] = Json::string(now)
    let resp = Json::object(rm)
    self.record_audit(
      user,
      "entry.post",
      "cash_entry",
      eid,
      after_json=resp.stringify(),
      reason=reason,
    )
    self.save_idempotency(idempotency_key, payload_hash, 201, resp)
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
pub fn Store::request_entry_reversal(
  self : Store,
  original_entry_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权提交反向冲正申请")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(original_entry_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let reason = json_str(body, "reason")
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请填写错账反向原因")
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT shift_id, location_id, amount_minor, currency, kind FROM cash_entries WHERE id = ?",
  )
  bind_str(stmt, 1, original_entry_id)
  let mut found = false
  let mut sid = ""
  let mut lid = ""
  let mut orig_amt : Int64 = 0L
  let mut cur = ""
  try {
    if stmt.step() {
      found = true
      sid = col_str(stmt, 0)
      lid = col_str(stmt, 1)
      orig_amt = col_int64(stmt, 2)
      cur = col_str(stmt, 3)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query original entry failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("原现金流水不存在")
  }

  // Reversal amount defaults to -orig_amt; if partial specified, validate opposite sign and cumulative cap
  let rev_amt = if body.contains("amount_minor") {
    json_int64(body, "amount_minor")
  } else {
    -orig_amt
  }
  if rev_amt == 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "反向金额不能为 0")
  }
  if (orig_amt > 0L && rev_amt > 0L) || (orig_amt < 0L && rev_amt < 0L) {
    raise @plugin_kit.BadRequest("INVALID_SIGN", "反向金额符号必须与原单相反")
  }

  self.begin_immediate()
  try {
    // Sum existing approved + pending reversals against original_entry_id
    let s_sum = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(ABS(amount_minor)), 0) FROM cash_reversal_requests WHERE original_entry_id = ? AND status IN ('pending','approved')",
    )
    bind_str(s_sum, 1, original_entry_id)
    let mut existing_abs : Int64 = 0L
    try {
      if s_sum.step() {
        existing_abs = col_int64(s_sum, 0)
      }
    } catch {
      _ => ()
    }
    s_sum.finalize() catch { _ => () }

    if existing_abs + abs_i64(rev_amt) > abs_i64(orig_amt) {
      raise @plugin_kit.BadRequest(
        "REVERSAL_EXCEEDS_ORIGINAL",
        "累计反向金额（\{format_minor(existing_abs + abs_i64(rev_amt))}）超过原单金额（\{format_minor(abs_i64(orig_amt))}）",
      )
    }

    let rid = next_id("rev")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO cash_reversal_requests (id, original_entry_id, shift_id, location_id, amount_minor, currency, reason, requester_id, requester_name, status, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)",
    )
    bind_str(ins, 1, rid)
    bind_str(ins, 2, original_entry_id)
    bind_str(ins, 3, sid)
    bind_str(ins, 4, lid)
    bind_int64(ins, 5, rev_amt)
    bind_str(ins, 6, cur)
    bind_str(ins, 7, reason)
    bind_int(ins, 8, user.userid)
    bind_str(ins, 9, user.nickname)
    bind_str(ins, 10, now)
    bind_str(ins, 11, now)
    step_and_finalize(ins)

    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(rid)
    rm["original_entry_id"] = Json::string(original_entry_id)
    rm["shift_id"] = Json::string(sid)
    rm["location_id"] = Json::string(lid)
    rm["amount_minor"] = Json::number(rev_amt.to_double())
    rm["amount_formatted"] = Json::string(format_minor(rev_amt))
    rm["currency"] = Json::string(cur)
    rm["reason"] = Json::string(reason)
    rm["requester_id"] = Json::number(user.userid.to_double())
    rm["requester_name"] = Json::string(user.nickname)
    rm["status"] = Json::string("pending")
    rm["version"] = Json::number(1.0)
    let resp = Json::object(rm)
    self.record_audit(
      user,
      "reversal.request",
      "cash_reversal_request",
      rid,
      after_json=resp.stringify(),
      reason=reason,
    )
    self.save_idempotency(idempotency_key, payload_hash, 201, resp)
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
pub fn Store::review_entry_reversal(
  self : Store,
  reversal_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("仅独立复核人或主管可审批错账反向申请")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(reversal_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let decision = json_str(body, "decision")
  let note = json_str(body, "note")
  if decision != "approve" && decision != "reject" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "decision 必须为 approve 或 reject")
  }

  self.begin_immediate()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT original_entry_id, shift_id, location_id, amount_minor, currency, reason, requester_id, status, row_version FROM cash_reversal_requests WHERE id = ?",
    )
    bind_str(stmt, 1, reversal_id)
    let mut found = false
    let mut orig_id = ""
    let mut sid = ""
    let mut lid = ""
    let mut rev_amt : Int64 = 0L
    let mut cur = ""
    let mut reason = ""
    let mut req_uid = 0
    let mut st = ""
    let mut ver = 1
    try {
      if stmt.step() {
        found = true
        orig_id = col_str(stmt, 0)
        sid = col_str(stmt, 1)
        lid = col_str(stmt, 2)
        rev_amt = col_int64(stmt, 3)
        cur = col_str(stmt, 4)
        reason = col_str(stmt, 5)
        req_uid = col_int(stmt, 6)
        st = col_str(stmt, 7)
        ver = col_int(stmt, 8)
      }
    } catch {
      e => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.Internal("Query reversal failed: \{@debug.to_string(e)}")
      }
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("反向申请不存在")
    }
    if st != "pending" {
      raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该反向申请已完成复核")
    }
    if req_uid == user.userid {
      raise @plugin_kit.BadRequest(
        "SELF_APPROVAL_FORBIDDEN",
        "错账反向须由独立复核人审批，发起人不可自批",
      )
    }

    let now = @plugin_kit.now_iso()
    let mut rev_entry_id = ""
    let next_status = if decision == "approve" { "approved" } else { "rejected" }

    if decision == "approve" {
      // Determine target active shift (if original shift still open/counting, use it; else current active shift)
      let s_sh = prepare_stmt(
        self.conn,
        "SELECT status, business_date FROM shifts WHERE id = ?",
      )
      bind_str(s_sh, 1, sid)
      let mut sh_st = ""
      let mut bdate = "2027-02-01"
      try {
        if s_sh.step() {
          sh_st = col_str(s_sh, 0)
          bdate = col_str(s_sh, 1)
        }
      } catch {
        _ => ()
      }
      s_sh.finalize() catch { _ => () }

      let target_sid = if sh_st == "open" || sh_st == "counting" {
        sid
      } else {
        match self.get_active_shift_id(lid) {
          Some(asid) => asid
          None =>
            raise @plugin_kit.BadRequest(
              "SHIFT_NOT_OPEN",
              "原班次已关闭且当前无活动班次，无法落反向流水",
            )
        }
      }

      let (_, cur_seq) = self.compute_shift_book_balance(target_sid)
      let next_seq = cur_seq + 1
      let _ = self.update_location_balance_delta(
        lid,
        rev_amt,
        new_seq=next_seq,
      )
      rev_entry_id = next_id("ent")
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, reverses_id, approval_id, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, 'reversal', ?, ?, 'reversal', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins, 1, rev_entry_id)
      bind_str(ins, 2, target_sid)
      bind_str(ins, 3, lid)
      bind_int(ins, 4, next_seq)
      bind_int64(ins, 5, rev_amt)
      bind_str(ins, 6, cur)
      bind_str(ins, 7, "REV-" + reversal_id)
      bind_str(ins, 8, "反向冲正：" + reason)
      bind_str(ins, 9, orig_id)
      bind_str(ins, 10, reversal_id)
      bind_int(ins, 11, user.userid)
      bind_str(ins, 12, user.nickname)
      bind_str(ins, 13, now)
      bind_str(ins, 14, bdate)
      bind_str(ins, 15, now)
      step_and_finalize(ins)
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE cash_reversal_requests SET status = ?, reviewer_id = ?, reviewer_name = ?, review_note = ?, reversal_entry_id = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, next_status)
    bind_int(upd, 2, user.userid)
    bind_str(upd, 3, user.nickname)
    bind_str(upd, 4, note)
    bind_str(upd, 5, rev_entry_id)
    bind_str(upd, 6, now)
    bind_str(upd, 7, reversal_id)
    bind_int(upd, 8, ver)
    step_and_finalize(upd)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "反向申请已被并发修改")
    }

    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(reversal_id)
    rm["original_entry_id"] = Json::string(orig_id)
    rm["status"] = Json::string(next_status)
    rm["amount_minor"] = Json::number(rev_amt.to_double())
    rm["amount_formatted"] = Json::string(format_minor(rev_amt))
    rm["reviewer_id"] = Json::number(user.userid.to_double())
    rm["reviewer_name"] = Json::string(user.nickname)
    rm["reversal_entry_id"] = Json::string(rev_entry_id)
    rm["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(rm)
    self.record_audit(
      user,
      "reversal." + decision,
      "cash_reversal_request",
      reversal_id,
      after_json=resp.stringify(),
      reason=note,
    )
    self.save_idempotency(idempotency_key, payload_hash, 200, resp)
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
pub fn Store::list_reversals(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.original_entry_id, r.shift_id, r.location_id, l.code, r.amount_minor, r.currency, r.reason, r.requester_id, r.requester_name, r.reviewer_id, r.reviewer_name, r.review_note, r.status, r.reversal_entry_id, r.row_version, r.created_at FROM cash_reversal_requests r JOIN cash_locations l ON l.id = r.location_id ORDER BY r.created_at DESC",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let st = col_str(stmt, 13)
      if status != "" && st != status {
        continue
      }
      let amt = col_int64(stmt, 5)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["original_entry_id"] = Json::string(col_str(stmt, 1))
      m["shift_id"] = Json::string(col_str(stmt, 2))
      m["location_id"] = Json::string(col_str(stmt, 3))
      m["location_code"] = Json::string(col_str(stmt, 4))
      m["amount_minor"] = Json::number(amt.to_double())
      m["amount_formatted"] = Json::string(format_minor(amt))
      m["currency"] = Json::string(col_str(stmt, 6))
      m["reason"] = Json::string(col_str(stmt, 7))
      m["requester_id"] = Json::number(col_int(stmt, 8).to_double())
      m["requester_name"] = Json::string(col_str(stmt, 9))
      m["reviewer_id"] = Json::number(col_int(stmt, 10).to_double())
      m["reviewer_name"] = Json::string(col_str(stmt, 11))
      m["review_note"] = Json::string(col_str(stmt, 12))
      m["status"] = Json::string(st)
      m["reversal_entry_id"] = Json::string(col_str(stmt, 14))
      m["version"] = Json::number(col_int(stmt, 15).to_double())
      m["created_at"] = Json::string(col_str(stmt, 16))
      items.push(Json::object(m))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List reversals failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
/// Close shift: requires sealed closing count, dual distinct-person handoff signatures,
/// no unresolved differences, and exact equality between shift book balance and sealed physical actual_minor.
pub fn Store::close_shift(
  self : Store,
  shift_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权执行关班操作")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(shift_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }

  self.begin_immediate()
  try {
    let s_sh = prepare_stmt(
      self.conn,
      "SELECT location_id, status, row_version FROM shifts WHERE id = ?",
    )
    bind_str(s_sh, 1, shift_id)
    let mut found = false
    let mut lid = ""
    let mut st = ""
    let mut ver = 1
    try {
      if s_sh.step() {
        found = true
        lid = col_str(s_sh, 0)
        st = col_str(s_sh, 1)
        ver = col_int(s_sh, 2)
      }
    } catch {
      e => {
        s_sh.finalize() catch { _ => () }
        raise @plugin_kit.Internal("Query shift failed: \{@debug.to_string(e)}")
      }
    }
    s_sh.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("班次不存在")
    }
    if st == "closed" {
      raise @plugin_kit.Conflict("SHIFT_ALREADY_CLOSED", "该班次已关闭")
    }

    // Find latest sealed closing count
    let s_cnt = prepare_stmt(
      self.conn,
      "SELECT id, status, actual_minor, expected_minor, difference_minor FROM counts WHERE shift_id = ? AND count_type = 'closing' AND status IN ('submitted','accepted') ORDER BY round_no DESC LIMIT 1",
    )
    bind_str(s_cnt, 1, shift_id)
    let mut cnt_opt : (String, String, Int64, Int64, Int64)? = None
    try {
      if s_cnt.step() {
        cnt_opt = Some(
          (
            col_str(s_cnt, 0),
            col_str(s_cnt, 1),
            col_int64(s_cnt, 2),
            col_int64(s_cnt, 3),
            col_int64(s_cnt, 4),
          ),
        )
      }
    } catch {
      e => {
        s_cnt.finalize() catch { _ => () }
        raise @plugin_kit.Internal("Query closing count failed: \{@debug.to_string(e)}")
      }
    }
    s_cnt.finalize() catch { _ => () }
    let (cnt_id, _, actual_minor, _, _) = match cnt_opt {
      Some(c) => c
      None =>
        raise @plugin_kit.BadRequest(
          "COUNT_NOT_SEALED",
          "关班前必须完成并封存至少一轮正式交班盲盘",
        )
    }

    // Check dual distinct signatures (handover + receiver)
    let s_sig = prepare_stmt(
      self.conn,
      "SELECT kind, signer_id FROM handoff_signatures WHERE count_id = ?",
    )
    bind_str(s_sig, 1, cnt_id)
    let mut ho_uid = 0
    let mut rc_uid = 0
    try {
      while s_sig.step() {
        let k = col_str(s_sig, 0)
        let uid = col_int(s_sig, 1)
        if k == "handover" {
          ho_uid = uid
        } else if k == "receiver" {
          rc_uid = uid
        }
      }
    } catch {
      _ => ()
    }
    s_sig.finalize() catch { _ => () }
    if ho_uid == 0 || rc_uid == 0 {
      raise @plugin_kit.BadRequest(
        "HANDOFF_SIGNATURES_INCOMPLETE",
        "关班必须完成交出人与接收人双人签交确认",
      )
    }
    if ho_uid == rc_uid {
      raise @plugin_kit.BadRequest(
        "SAME_SIGNER_FORBIDDEN",
        "交出人与接收人必须为不同主体",
      )
    }

    // Check no unresolved differences on this shift
    let s_dif = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM differences WHERE shift_id = ? AND status IN ('open','investigating','explained_no_adjustment')",
    )
    bind_str(s_dif, 1, shift_id)
    let mut unresolved = 0
    try {
      if s_dif.step() {
        unresolved = col_int(s_dif, 0)
      }
    } catch {
      _ => ()
    }
    s_dif.finalize() catch { _ => () }
    if unresolved > 0 {
      raise @plugin_kit.BadRequest(
        "UNRESOLVED_DIFFERENCE",
        "当前班次仍有未完成调整处置的盘点差异，须经独立复核批准入账后方可关班",
      )
    }

    // Verify book balance == actual_minor (after any approved adjustment entries)
    let (book_minor, _) = self.compute_shift_book_balance(shift_id)
    if book_minor != actual_minor {
      raise @plugin_kit.BadRequest(
        "BALANCE_MISMATCH_ON_CLOSE",
        "关班账面余额（\{format_minor(book_minor)}）与实盘交接基数（\{format_minor(actual_minor)}）不一致，须先完成差异调整复核或重新复点",
      )
    }

    let now = @plugin_kit.now_iso()
    let u_cnt = prepare_stmt(
      self.conn,
      "UPDATE counts SET status = 'accepted', row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(u_cnt, 1, now)
    bind_str(u_cnt, 2, cnt_id)
    step_and_finalize(u_cnt)

    let u_sh = prepare_stmt(
      self.conn,
      "UPDATE shifts SET status = 'closed', closed_minor = ?, closed_at = ?, closed_by = ?, closed_by_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
    )
    bind_int64(u_sh, 1, actual_minor)
    bind_str(u_sh, 2, now)
    bind_int(u_sh, 3, user.userid)
    bind_str(u_sh, 4, user.nickname)
    bind_str(u_sh, 5, now)
    bind_str(u_sh, 6, shift_id)
    bind_int(u_sh, 7, ver)
    step_and_finalize(u_sh)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "班次状态已被并发修改")
    }

    let u_bal = prepare_stmt(
      self.conn,
      "UPDATE location_balances SET balance_minor = ?, updated_at = ? WHERE location_id = ?",
    )
    bind_int64(u_bal, 1, actual_minor)
    bind_str(u_bal, 2, now)
    bind_str(u_bal, 3, lid)
    step_and_finalize(u_bal)

    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(shift_id)
    rm["location_id"] = Json::string(lid)
    rm["status"] = Json::string("closed")
    rm["closed_minor"] = Json::number(actual_minor.to_double())
    rm["closed_formatted"] = Json::string(format_minor(actual_minor))
    rm["closed_at"] = Json::string(now)
    rm["closed_by"] = Json::number(user.userid.to_double())
    rm["closed_by_name"] = Json::string(user.nickname)
    rm["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(rm)
    self.record_audit(
      user,
      "shift.close",
      "shift",
      shift_id,
      after_json=resp.stringify(),
    )
    self.save_idempotency(idempotency_key, payload_hash, 200, resp)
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
/// PRD CB-06: Amend a closed shift by posting an amendment entry into the CURRENT active shift
/// of the same location referencing original_shift_id; closed shift report & closed_minor remain immutable!
pub fn Store::amend_closed_shift(
  self : Store,
  original_shift_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权提交已关班补正")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(original_shift_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let amount_minor = json_int64(body, "amount_minor")
  let reason = json_str(body, "reason")
  let voucher_no = json_str(body, "voucher_no")
  if amount_minor == 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "补正金额必须为非零整数")
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请填写补正说明原因")
  }

  self.begin_immediate()
  try {
    let s_orig = prepare_stmt(
      self.conn,
      "SELECT location_id, status, closed_minor FROM shifts WHERE id = ?",
    )
    bind_str(s_orig, 1, original_shift_id)
    let mut found = false
    let mut lid = ""
    let mut orig_st = ""
    let mut orig_closed_minor : Int64 = 0L
    try {
      if s_orig.step() {
        found = true
        lid = col_str(s_orig, 0)
        orig_st = col_str(s_orig, 1)
        orig_closed_minor = col_int64(s_orig, 2)
      }
    } catch {
      e => {
        s_orig.finalize() catch { _ => () }
        raise @plugin_kit.Internal("Query original shift failed: \{@debug.to_string(e)}")
      }
    }
    s_orig.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("原班次不存在")
    }
    if orig_st != "closed" {
      raise @plugin_kit.BadRequest(
        "SHIFT_NOT_CLOSED",
        "仅对已关闭班次使用补正接口；活动班次请直接过账现金流水",
      )
    }

    let current_sid = match self.get_active_shift_id(lid) {
      Some(sid) => sid
      None =>
        raise @plugin_kit.BadRequest(
          "SHIFT_NOT_OPEN",
          "该钱箱当前无活动班次，请先开班后再在当前班补正已关班晚到款项",
        )
    }
    let (_, _, cur, _) = self.get_location_currency_and_code(lid)

    let s_cur = prepare_stmt(
      self.conn,
      "SELECT business_date FROM shifts WHERE id = ?",
    )
    bind_str(s_cur, 1, current_sid)
    let mut cur_bdate = "2027-02-01"
    try {
      if s_cur.step() {
        cur_bdate = col_str(s_cur, 0)
      }
    } catch {
      _ => ()
    }
    s_cur.finalize() catch { _ => () }

    let (_, cur_seq) = self.compute_shift_book_balance(current_sid)
    let next_seq = cur_seq + 1
    let _ = self.update_location_balance_delta(
      lid,
      amount_minor,
      new_seq=next_seq,
    )

    let eid = next_id("ent")
    let aid = next_id("amd")
    let now = @plugin_kit.now_iso()

    let ins_e = prepare_stmt(
      self.conn,
      "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, voucher_no, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, 'amendment', ?, ?, 'amendment', ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins_e, 1, eid)
    bind_str(ins_e, 2, current_sid)
    bind_str(ins_e, 3, lid)
    bind_int(ins_e, 4, next_seq)
    bind_int64(ins_e, 5, amount_minor)
    bind_str(ins_e, 6, cur)
    bind_str(ins_e, 7, "AMD-" + aid)
    bind_str(ins_e, 8, "补正原班[\{original_shift_id}]：" + reason)
    bind_str(ins_e, 9, voucher_no)
    bind_int(ins_e, 10, user.userid)
    bind_str(ins_e, 11, user.nickname)
    bind_str(ins_e, 12, now)
    bind_str(ins_e, 13, cur_bdate)
    bind_str(ins_e, 14, now)
    step_and_finalize(ins_e)

    let ins_a = prepare_stmt(
      self.conn,
      "INSERT INTO shift_amendments (id, original_shift_id, current_shift_id, location_id, currency, amount_minor, reason, entry_id, created_by, created_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins_a, 1, aid)
    bind_str(ins_a, 2, original_shift_id)
    bind_str(ins_a, 3, current_sid)
    bind_str(ins_a, 4, lid)
    bind_str(ins_a, 5, cur)
    bind_int64(ins_a, 6, amount_minor)
    bind_str(ins_a, 7, reason)
    bind_str(ins_a, 8, eid)
    bind_int(ins_a, 9, user.userid)
    bind_str(ins_a, 10, user.nickname)
    bind_str(ins_a, 11, now)
    step_and_finalize(ins_a)

    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(aid)
    rm["original_shift_id"] = Json::string(original_shift_id)
    rm["original_shift_closed_minor"] = Json::number(
      orig_closed_minor.to_double(),
    )
    rm["current_shift_id"] = Json::string(current_sid)
    rm["location_id"] = Json::string(lid)
    rm["currency"] = Json::string(cur)
    rm["amount_minor"] = Json::number(amount_minor.to_double())
    rm["amount_formatted"] = Json::string(format_minor(amount_minor))
    rm["entry_id"] = Json::string(eid)
    rm["reason"] = Json::string(reason)
    rm["created_at"] = Json::string(now)
    let resp = Json::object(rm)
    self.record_audit(
      user,
      "shift.amend",
      "shift_amendment",
      aid,
      after_json=resp.stringify(),
      reason=reason,
    )
    self.save_idempotency(idempotency_key, payload_hash, 201, resp)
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
/// Parse simple CSV lines (header + rows) for POS/Cash entries import preview & commit (C4 + CB-05).
fn split_csv_line(line : String) -> Array[String] {
  let out : Array[String] = []
  let cur = StringBuilder::new()
  let mut in_quotes = false
  let chars = line.to_array()
  let mut i = 0
  while i < chars.length() {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < chars.length() && chars[i + 1] == '"' {
          cur.write_char('"')
          i += 2
          continue
        }
        in_quotes = false
      } else {
        cur.write_char(ch)
      }
    } else if ch == '"' {
      in_quotes = true
    } else if ch == ',' {
      out.push(cur.to_string().trim().to_owned())
      cur.reset()
    } else {
      cur.write_char(ch)
    }
    i += 1
  }
  out.push(cur.to_string().trim().to_owned())
  out
}

///|
pub fn Store::preview_import(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let shift_id = json_str(body, "shift_id")
  let csv_raw = json_str(body, "csv")
  if shift_id == "" || csv_raw == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请提供目标班次 shift_id 与 csv 内容")
  }
  // Verify shift exists and is open/counting
  let s_sh = prepare_stmt(
    self.conn,
    "SELECT s.location_id, l.currency, s.status FROM shifts s JOIN cash_locations l ON l.id = s.location_id WHERE s.id = ?",
  )
  bind_str(s_sh, 1, shift_id)
  let mut found = false
  let mut loc_cur = ""
  let mut sh_st = ""
  try {
    if s_sh.step() {
      found = true
      loc_cur = col_str(s_sh, 1)
      sh_st = col_str(s_sh, 2)
    }
  } catch {
    _ => ()
  }
  s_sh.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("目标班次不存在")
  }
  if sh_st != "open" && sh_st != "counting" {
    raise @plugin_kit.BadRequest("SHIFT_NOT_OPEN", "仅可向活动班次导入现金流水")
  }

  let cleaned = if csv_raw.has_prefix("\u{FEFF}") {
    csv_raw[1:].to_owned()
  } else {
    csv_raw
  }
  let lines : Array[String] = []
  for ln in cleaned.split("\n") {
    let trimmed = ln.to_owned().replace_all(old="\r", new="").trim().to_owned()
    if trimmed != "" {
      lines.push(trimmed)
    }
  }
  if lines.length() < 2 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 至少包含表头与一行数据")
  }

  let run_id = next_id("imp")
  let now = @plugin_kit.now_iso()
  let mut valid_cnt = 0
  let mut err_cnt = 0
  let mut dup_cnt = 0
  let row_jsons : Array[Json] = []
  let seen_keys : Map[String, Bool] = Map([])

  self.begin_immediate()
  try {
    let ins_run = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs (id, shift_id, status, total_rows, valid_rows, error_rows, skipped_rows, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, 'previewed', ?, 0, 0, 0, ?, ?, ?, ?)",
    )
    bind_str(ins_run, 1, run_id)
    bind_str(ins_run, 2, shift_id)
    bind_int(ins_run, 3, lines.length() - 1)
    bind_int(ins_run, 4, user.userid)
    bind_str(ins_run, 5, user.nickname)
    bind_str(ins_run, 6, now)
    bind_str(ins_run, 7, now)
    step_and_finalize(ins_run)

    // Expected columns: kind,amount_minor_or_decimal,currency,payment_method,source_system,source_key,reason,voucher_no
    let mut idx = 1
    while idx < lines.length() {
      let cols = split_csv_line(lines[idx])
      let kind = if cols.length() > 0 { cols[0] } else { "" }
      let amt_str = if cols.length() > 1 { cols[1] } else { "" }
      let cur = if cols.length() > 2 && cols[2] != "" {
        cols[2].to_upper()
      } else {
        loc_cur
      }
      let pay_method = if cols.length() > 3 { cols[3] } else { "cash" }
      let src_sys = if cols.length() > 4 && cols[4] != "" {
        cols[4]
      } else {
        "pos"
      }
      let src_key = if cols.length() > 5 { cols[5] } else { "" }
      let reason = if cols.length() > 6 { cols[6] } else { "" }
      let voucher = if cols.length() > 7 { cols[7] } else { "" }

      let row_payload : Map[String, Json] = Map([])
      row_payload["shift_id"] = Json::string(shift_id)
      row_payload["kind"] = Json::string(kind)
      row_payload["currency"] = Json::string(cur)
      row_payload["payment_method"] = Json::string(pay_method)
      row_payload["source_system"] = Json::string(src_sys)
      row_payload["source_key"] = Json::string(src_key)
      row_payload["reason"] = Json::string(reason)
      row_payload["voucher_no"] = Json::string(voucher)

      let mut status = "valid"
      let mut err_code = ""
      let mut err_msg = ""

      let parsed_amt = if amt_str.contains(".") {
        parse_decimal_to_minor(amt_str)
      } else {
        let p = @string.parse_int64(amt_str) catch { _ => 0L }
        if p != 0L { Some(p) } else { parse_decimal_to_minor(amt_str) }
      }

      if is_electronic_payment_method(pay_method) ||
        is_electronic_payment_method(src_sys) {
        status = "error"
        err_code = "NON_CASH_REJECTED"
        err_msg = "拒绝电子支付/非现金方式：\{pay_method}"
      } else if !is_valid_entry_kind(kind) {
        status = "error"
        err_code = "INVALID_KIND"
        err_msg = "无效现金类型：\{kind}"
      } else if cur != loc_cur {
        status = "error"
        err_code = "CURRENCY_MISMATCH"
        err_msg = "币种 \{cur} 与钱箱币种 \{loc_cur} 不符"
      } else {
        match parsed_amt {
          None => {
            status = "error"
            err_code = "INVALID_AMOUNT"
            err_msg = "金额格式无效：\{amt_str}"
          }
          Some(am) => {
            row_payload["amount_minor"] = Json::number(am.to_double())
            let exp_s = expected_sign_for_kind(kind)
            if am == 0L || (exp_s > 0 && am < 0L) || (exp_s < 0 && am > 0L) {
              status = "error"
              err_code = "INVALID_SIGN"
              err_msg = "金额符号与类型 \{kind} 不一致"
            } else if src_key != "" {
              let dedup_k = src_sys + "|" + src_key + "|" + kind
              if seen_keys.contains(dedup_k) {
                status = "duplicate"
                err_code = "DUPLICATE_SOURCE"
                err_msg = "同批次内来源键重复，提交时将跳过"
              } else {
                seen_keys[dedup_k] = true
                let sd = prepare_stmt(
                  self.conn,
                  "SELECT COUNT(*) FROM cash_entries WHERE source_system = ? AND source_key = ? AND kind = ?",
                )
                bind_str(sd, 1, src_sys)
                bind_str(sd, 2, src_key)
                bind_str(sd, 3, kind)
                let mut exists = false
                try {
                  if sd.step() {
                    exists = col_int(sd, 0) > 0
                  }
                } catch {
                  _ => ()
                }
                sd.finalize() catch { _ => () }
                if exists {
                  status = "duplicate"
                  err_code = "DUPLICATE_SOURCE"
                  err_msg = "来源键已存在，提交时将去重跳过"
                }
              }
            }
          }
        }
      }

      if status == "valid" {
        valid_cnt += 1
      } else if status == "duplicate" {
        dup_cnt += 1
      } else {
        err_cnt += 1
      }

      let raw_json_str = Json::object(row_payload).stringify()
      let ir = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows (id, run_id, row_no, raw_json, status, error_code, error_message) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ir, 1, next_id("impr"))
      bind_str(ir, 2, run_id)
      bind_int(ir, 3, idx)
      bind_str(ir, 4, raw_json_str)
      bind_str(ir, 5, status)
      bind_str(ir, 6, err_code)
      bind_str(ir, 7, err_msg)
      step_and_finalize(ir)

      let rj : Map[String, Json] = Map([])
      rj["row_no"] = Json::number(idx.to_double())
      rj["status"] = Json::string(status)
      rj["error_code"] = Json::string(err_code)
      rj["error_message"] = Json::string(err_msg)
      rj["payload"] = Json::object(row_payload)
      row_jsons.push(Json::object(rj))
      idx += 1
    }

    let ur = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET valid_rows = ?, error_rows = ?, skipped_rows = ? WHERE id = ?",
    )
    bind_int(ur, 1, valid_cnt)
    bind_int(ur, 2, err_cnt)
    bind_int(ur, 3, dup_cnt)
    bind_str(ur, 4, run_id)
    step_and_finalize(ur)
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  let resp : Map[String, Json] = Map([])
  resp["id"] = Json::string(run_id)
  resp["shift_id"] = Json::string(shift_id)
  resp["status"] = Json::string("previewed")
  resp["total_rows"] = Json::number((lines.length() - 1).to_double())
  resp["valid_rows"] = Json::number(valid_cnt.to_double())
  resp["skipped_rows"] = Json::number(dup_cnt.to_double())
  resp["error_rows"] = Json::number(err_cnt.to_double())
  resp["rows"] = Json::array(row_jsons)
  Json::object(resp)
}

///|
pub fn Store::commit_import(
  self : Store,
  run_id : String,
  user : AuthUser,
  allow_partial~ : Bool = true,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("无权提交导入批次")
  }
  let s_run = prepare_stmt(
    self.conn,
    "SELECT status, shift_id, error_rows FROM import_runs WHERE id = ?",
  )
  bind_str(s_run, 1, run_id)
  let mut found = false
  let mut st = ""
  let mut sid = ""
  let mut err_rows = 0
  try {
    if s_run.step() {
      found = true
      st = col_str(s_run, 0)
      sid = col_str(s_run, 1)
      err_rows = col_int(s_run, 2)
    }
  } catch {
    _ => ()
  }
  s_run.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("导入批次不存在")
  }
  if st == "committed" {
    return self.get_import(run_id)
  }
  if !allow_partial && err_rows > 0 {
    raise @plugin_kit.BadRequest("IMPORT_HAS_ERRORS", "导入批次包含错误行，拒绝提交")
  }

  let s_rows = prepare_stmt(
    self.conn,
    "SELECT id, raw_json FROM import_rows WHERE run_id = ? AND status = 'valid' ORDER BY row_no ASC",
  )
  bind_str(s_rows, 1, run_id)
  let valid_rows : Array[(String, String)] = []
  try {
    while s_rows.step() {
      valid_rows.push((col_str(s_rows, 0), col_str(s_rows, 1)))
    }
  } catch {
    _ => ()
  }
  s_rows.finalize() catch { _ => () }

  let mut committed_cnt = 0
  for pair in valid_rows {
    let (row_id, raw_str) = pair
    let parsed = @json.parse(raw_str) catch { _ => Json::object(Map([])) }
    match parsed {
      Object(m) => {
        let res = self.post_cash_entry(m, user)
        let eid = match res {
          Object(rm) => json_str(rm, "id")
          _ => ""
        }
        let u = prepare_stmt(
          self.conn,
          "UPDATE import_rows SET status = 'committed', entry_id = ? WHERE id = ?",
        )
        bind_str(u, 1, eid)
        bind_str(u, 2, row_id)
        step_and_finalize(u)
        committed_cnt += 1
      }
      _ => ()
    }
  }

  let ur = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status = 'committed', updated_at = ? WHERE id = ?",
  )
  bind_str(ur, 1, @plugin_kit.now_iso())
  bind_str(ur, 2, run_id)
  step_and_finalize(ur)

  self.record_audit(
    user,
    "import.commit",
    "import_run",
    run_id,
    after_json="{\"shift_id\":\"\{sid}\",\"committed\":\{committed_cnt}}",
  )
  self.get_import(run_id)
}

///|
pub fn Store::get_import(
  self : Store,
  run_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let s = prepare_stmt(
    self.conn,
    "SELECT id, shift_id, status, total_rows, valid_rows, error_rows, skipped_rows, created_by_name, created_at FROM import_runs WHERE id = ?",
  )
  bind_str(s, 1, run_id)
  let mut found = false
  let m : Map[String, Json] = Map([])
  try {
    if s.step() {
      found = true
      m["id"] = Json::string(col_str(s, 0))
      m["shift_id"] = Json::string(col_str(s, 1))
      m["status"] = Json::string(col_str(s, 2))
      m["total_rows"] = Json::number(col_int(s, 3).to_double())
      m["valid_rows"] = Json::number(col_int(s, 4).to_double())
      m["error_rows"] = Json::number(col_int(s, 5).to_double())
      m["skipped_rows"] = Json::number(col_int(s, 6).to_double())
      m["created_by_name"] = Json::string(col_str(s, 7))
      m["created_at"] = Json::string(col_str(s, 8))
    }
  } catch {
    _ => ()
  }
  s.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("导入批次不存在")
  }

  let sr = prepare_stmt(
    self.conn,
    "SELECT row_no, status, error_code, error_message, entry_id FROM import_rows WHERE run_id = ? ORDER BY row_no ASC",
  )
  bind_str(sr, 1, run_id)
  let rows : Array[Json] = []
  try {
    while sr.step() {
      let rm : Map[String, Json] = Map([])
      rm["row_no"] = Json::number(col_int(sr, 0).to_double())
      rm["status"] = Json::string(col_str(sr, 1))
      rm["error_code"] = Json::string(col_str(sr, 2))
      rm["error_message"] = Json::string(col_str(sr, 3))
      rm["entry_id"] = Json::string(col_str(sr, 4))
      rows.push(Json::object(rm))
    }
  } catch {
    _ => ()
  }
  sr.finalize() catch { _ => () }
  m["rows"] = Json::array(rows)
  Json::object(m)
}

///|
pub fn Store::create_export(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if user.is_ai {
    raise @plugin_kit.Forbidden("AI 角色不可直接导出敏感现金明细")
  }
  let kind = json_str(body, "kind", default_val="daily_report")
  let shift_id = json_str(body, "shift_id")

  if shift_id != "" {
    let s_sh = prepare_stmt(self.conn, "SELECT status FROM shifts WHERE id = ?")
    bind_str(s_sh, 1, shift_id)
    let mut sh_st = ""
    try {
      if s_sh.step() {
        sh_st = col_str(s_sh, 0)
      }
    } catch {
      _ => ()
    }
    s_sh.finalize() catch { _ => () }
    if sh_st != "" && self.is_blind_hidden_for_shift(shift_id, sh_st, user) {
      raise @plugin_kit.Forbidden("盲盘未封存期间禁止导出当班账面金额或明细")
    }
  }

  let sb = StringBuilder::new()
  sb.write_string("\u{FEFF}")
  if kind == "entries" && shift_id != "" {
    sb.write_string("seq,kind,currency,amount,source_system,source_key,voucher_no,reason,posted_by,posted_at\n")
    let stmt = prepare_stmt(
      self.conn,
      "SELECT seq, kind, currency, amount_minor, source_system, source_key, voucher_no, reason, posted_by_name, posted_at FROM cash_entries WHERE shift_id = ? ORDER BY seq ASC",
    )
    bind_str(stmt, 1, shift_id)
    try {
      while stmt.step() {
        sb.write_string("\{col_int(stmt, 0)},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 1))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 2))},")
        sb.write_string("\{format_minor(col_int64(stmt, 3))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 4))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 5))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 6))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 7))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 8))},")
        sb.write_string("\{safe_csv_cell(col_str(stmt, 9))}\n")
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
  } else {
    sb.write_string("location_code,location_name,currency,status,balance\n")
    let stmt = prepare_stmt(
      self.conn,
      "SELECT l.id, l.code, l.name, l.currency, l.status, COALESCE(b.balance_minor, 0) FROM cash_locations l LEFT JOIN location_balances b ON b.location_id = l.id ORDER BY l.code",
    )
    let rows : Array[(String, String, String, String, String, Int64)] = []
    try {
      while stmt.step() {
        rows.push(
          (
            col_str(stmt, 0),
            col_str(stmt, 1),
            col_str(stmt, 2),
            col_str(stmt, 3),
            col_str(stmt, 4),
            col_int64(stmt, 5),
          ),
        )
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
    for r in rows {
      let (lid, code, name, cur, st, bal) = r
      let hidden = self.is_blind_hidden_for_location(lid, user)
      sb.write_string("\{safe_csv_cell(code)},")
      sb.write_string("\{safe_csv_cell(name)},")
      sb.write_string("\{safe_csv_cell(cur)},")
      sb.write_string("\{safe_csv_cell(st)},")
      if hidden {
        sb.write_string("BLIND_HIDDEN\n")
      } else {
        sb.write_string("\{format_minor(bal)}\n")
      }
    }
  }

  let exp_id = next_id("exp")
  let csv_content = sb.to_string()
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO export_runs (id, kind, filters_json, status, content_text, created_by, created_at) VALUES (?, ?, ?, 'ready', ?, ?, ?)",
  )
  bind_str(ins, 1, exp_id)
  bind_str(ins, 2, kind)
  bind_str(ins, 3, Json::object(body).stringify())
  bind_str(ins, 4, csv_content)
  bind_int(ins, 5, user.userid)
  bind_str(ins, 6, now)
  step_and_finalize(ins)

  self.record_audit(user, "export.create", "export_run", exp_id)

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(exp_id)
  m["kind"] = Json::string(kind)
  m["status"] = Json::string("ready")
  m["csv"] = Json::string(csv_content)
  m["created_at"] = Json::string(now)
  Json::object(m)
}
