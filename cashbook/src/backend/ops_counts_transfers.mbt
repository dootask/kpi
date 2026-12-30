///|
/// Blind denomination counting, sealing, recounts, dual-signer handoff,
/// variance & independent adjustment review, conserved in-transit transfers
/// with optimistic-lock concurrency protection, currency-segregated metrics,
/// audit log, settings, and templates.

///|
fn Store::list_count_lines(
  self : Store,
  count_id : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, denomination_minor, quantity, subtotal_minor FROM count_lines WHERE count_id = ? ORDER BY denomination_minor DESC",
  )
  bind_str(stmt, 1, count_id)
  let out : Array[Json] = []
  try {
    while stmt.step() {
      let dm = col_int64(stmt, 1)
      let qty = col_int(stmt, 2)
      let sub = col_int64(stmt, 3)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["denomination_minor"] = Json::number(dm.to_double())
      m["denomination_formatted"] = Json::string(format_minor(dm))
      m["quantity"] = Json::number(qty.to_double())
      m["subtotal_minor"] = Json::number(sub.to_double())
      m["subtotal_formatted"] = Json::string(format_minor(sub))
      out.push(Json::object(m))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List count lines failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::list_count_signatures(
  self : Store,
  count_id : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, signer_id, signer_name, kind, note, signed_at FROM handoff_signatures WHERE count_id = ? ORDER BY signed_at ASC",
  )
  bind_str(stmt, 1, count_id)
  let out : Array[Json] = []
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["signer_id"] = Json::number(col_int(stmt, 1).to_double())
      m["signer_name"] = Json::string(col_str(stmt, 2))
      m["kind"] = Json::string(col_str(stmt, 3))
      m["note"] = Json::string(col_str(stmt, 4))
      m["signed_at"] = Json::string(col_str(stmt, 5))
      out.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_counts_for_shift(
  self : Store,
  shift_id : String,
  blind_hidden : Bool,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, count_type, round_no, cutoff_seq, bag_seal_no, status, counted_by, counted_by_name, expected_minor, actual_minor, difference_minor, sealed_at, recount_reason, recount_by_name, row_version, created_at FROM counts WHERE shift_id = ? ORDER BY round_no DESC",
  )
  bind_str(stmt, 1, shift_id)
  let rows : Array[
    (
      String,
      String,
      Int32,
      Int32,
      String,
      String,
      Int32,
      String,
      Int64,
      Int64,
      Int64,
      String,
      String,
      String,
      Int32,
      String,
    ),
  ] = []
  try {
    while stmt.step() {
      rows.push(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_int(stmt, 2),
          col_int(stmt, 3),
          col_str(stmt, 4),
          col_str(stmt, 5),
          col_int(stmt, 6),
          col_str(stmt, 7),
          col_int64(stmt, 8),
          col_int64(stmt, 9),
          col_int64(stmt, 10),
          col_str(stmt, 11),
          col_str(stmt, 12),
          col_str(stmt, 13),
          col_int(stmt, 14),
          col_str(stmt, 15),
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List counts failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let out : Array[Json] = []
  for r in rows {
    let (
      cid,
      ctype,
      rno,
      cutoff,
      seal,
      st,
      cby,
      cname,
      exp_m,
      act_m,
      diff_m,
      sealed_at,
      rec_reason,
      rec_by,
      ver,
      created,
    ) = r
    let hide_expected = blind_hidden && st == "draft"
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(cid)
    m["shift_id"] = Json::string(shift_id)
    m["count_type"] = Json::string(ctype)
    m["round_no"] = Json::number(rno.to_double())
    m["cutoff_seq"] = Json::number(cutoff.to_double())
    m["bag_seal_no"] = Json::string(seal)
    m["status"] = Json::string(st)
    m["counted_by"] = Json::number(cby.to_double())
    m["counted_by_name"] = Json::string(cname)
    m["actual_minor"] = Json::number(act_m.to_double())
    m["actual_formatted"] = Json::string(format_minor(act_m))
    if hide_expected {
      m["expected_minor"] = Json::null()
      m["expected_formatted"] = Json::null()
      m["difference_minor"] = Json::null()
      m["difference_formatted"] = Json::null()
    } else {
      m["expected_minor"] = Json::number(exp_m.to_double())
      m["expected_formatted"] = Json::string(format_minor(exp_m))
      m["difference_minor"] = Json::number(diff_m.to_double())
      m["difference_formatted"] = Json::string(format_minor(diff_m))
    }
    m["sealed_at"] = Json::string(sealed_at)
    m["recount_reason"] = Json::string(rec_reason)
    m["recount_by_name"] = Json::string(rec_by)
    m["lines"] = Json::array(self.list_count_lines(cid))
    m["signatures"] = Json::array(self.list_count_signatures(cid))
    m["version"] = Json::number(ver.to_double())
    m["created_at"] = Json::string(created)
    out.push(Json::object(m))
  }
  out
}

///|
pub fn Store::start_cash_count(
  self : Store,
  shift_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权发起现金盘点")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(shift_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let count_type = json_str(body, "count_type", default_val="closing")
  let bag_seal_no = json_str(body, "bag_seal_no")
  if count_type != "closing" && count_type != "spot_check" {
    raise @plugin_kit.BadRequest("INVALID_TYPE", "count_type 仅支持 closing 或 spot_check")
  }

  self.begin_immediate()
  try {
    let s_sh = prepare_stmt(
      self.conn,
      "SELECT location_id, status FROM shifts WHERE id = ?",
    )
    bind_str(s_sh, 1, shift_id)
    let mut found = false
    let mut lid = ""
    let mut sh_st = ""
    try {
      if s_sh.step() {
        found = true
        lid = col_str(s_sh, 0)
        sh_st = col_str(s_sh, 1)
      }
    } catch {
      _ => ()
    }
    s_sh.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("班次不存在")
    }
    if sh_st != "open" && sh_st != "counting" {
      raise @plugin_kit.BadRequest("SHIFT_NOT_OPEN", "仅活动班次可发起盘点")
    }

    let (expected_minor, max_seq) = self.compute_shift_book_balance(shift_id)
    let cutoff_seq = if body.contains("cutoff_seq") {
      let req_cut = json_int(body, "cutoff_seq")
      if req_cut > 0 && req_cut <= max_seq { req_cut } else { max_seq }
    } else {
      max_seq
    }
    let (cut_expected, _) = self.compute_shift_book_balance(
      shift_id,
      cutoff_seq=cutoff_seq,
    )
    let _ = expected_minor

    // Next round_no
    let s_rno = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(round_no), 0) FROM counts WHERE shift_id = ?",
    )
    bind_str(s_rno, 1, shift_id)
    let mut prev_rno = 0
    try {
      if s_rno.step() {
        prev_rno = col_int(s_rno, 0)
      }
    } catch {
      _ => ()
    }
    s_rno.finalize() catch { _ => () }
    let next_round = prev_rno + 1

    let cid = next_id("cnt")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO counts (id, shift_id, location_id, count_type, round_no, cutoff_seq, bag_seal_no, status, counted_by, counted_by_name, expected_minor, actual_minor, difference_minor, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, 0, ?, 1, ?, ?)",
    )
    bind_str(ins, 1, cid)
    bind_str(ins, 2, shift_id)
    bind_str(ins, 3, lid)
    bind_str(ins, 4, count_type)
    bind_int(ins, 5, next_round)
    bind_int(ins, 6, cutoff_seq)
    bind_str(ins, 7, bag_seal_no)
    bind_int(ins, 8, user.userid)
    bind_str(ins, 9, user.nickname)
    bind_int64(ins, 10, cut_expected)
    bind_int64(ins, 11, -cut_expected)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    if count_type == "closing" {
      let u_sh = prepare_stmt(
        self.conn,
        "UPDATE shifts SET status = 'counting', cutoff_seq = ?, updated_at = ? WHERE id = ?",
      )
      bind_int(u_sh, 1, cutoff_seq)
      bind_str(u_sh, 2, now)
      bind_str(u_sh, 3, shift_id)
      step_and_finalize(u_sh)
    }

    let blind_hidden = !user.can_view_book_during_blind()
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(cid)
    m["shift_id"] = Json::string(shift_id)
    m["location_id"] = Json::string(lid)
    m["count_type"] = Json::string(count_type)
    m["round_no"] = Json::number(next_round.to_double())
    m["cutoff_seq"] = Json::number(cutoff_seq.to_double())
    m["bag_seal_no"] = Json::string(bag_seal_no)
    m["status"] = Json::string("draft")
    m["actual_minor"] = Json::number(0.0)
    m["blind_hidden"] = Json::boolean(blind_hidden)
    if !blind_hidden {
      m["expected_minor"] = Json::number(cut_expected.to_double())
    }
    m["version"] = Json::number(1.0)
    let resp = Json::object(m)
    self.record_audit(
      user,
      "count.start",
      "count",
      cid,
      after_json="{\"shift_id\":\"\{shift_id}\",\"round_no\":\{next_round},\"cutoff_seq\":\{cutoff_seq}}",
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
pub fn Store::save_cash_count_draft(
  self : Store,
  count_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权录入盘点券别数量")
  }
  self.begin_immediate()
  try {
    let s_c = prepare_stmt(
      self.conn,
      "SELECT c.shift_id, c.location_id, c.status, l.currency, s.business_date, c.expected_minor, c.row_version FROM counts c JOIN cash_locations l ON l.id = c.location_id JOIN shifts s ON s.id = c.shift_id WHERE c.id = ?",
    )
    bind_str(s_c, 1, count_id)
    let mut found = false
    let mut lid = ""
    let mut st = ""
    let mut cur = ""
    let mut bdate = ""
    let mut exp_m : Int64 = 0L
    let mut ver = 1
    try {
      if s_c.step() {
        found = true
        lid = col_str(s_c, 1)
        st = col_str(s_c, 2)
        cur = col_str(s_c, 3)
        bdate = col_str(s_c, 4)
        exp_m = col_int64(s_c, 5)
        ver = col_int(s_c, 6)
      }
    } catch {
      _ => ()
    }
    s_c.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("盘点单不存在")
    }
    if st != "draft" {
      // PRD CB-02: Sealed count denomination lines cannot be altered to cover up variance!
      raise @plugin_kit.BadRequest(
        "COUNT_ALREADY_SEALED",
        "盘点单已封存，禁止修改券别数量以抹平差异；如需重盘请由主管退回复点开启新一轮",
      )
    }

    // Load valid denominations for this currency on business_date
    let s_den = prepare_stmt(
      self.conn,
      "SELECT value_minor FROM denominations WHERE currency = ? AND valid_from <= ? AND valid_to >= ?",
    )
    bind_str(s_den, 1, cur)
    bind_str(s_den, 2, bdate)
    bind_str(s_den, 3, bdate)
    let valid_denoms : Map[Int64, Bool] = Map([])
    try {
      while s_den.step() {
        valid_denoms[col_int64(s_den, 0)] = true
      }
    } catch {
      _ => ()
    }
    s_den.finalize() catch { _ => () }

    let lines_arr = match body.get("lines") {
      Some(Array(arr)) => arr
      _ => raise @plugin_kit.BadRequest("MISSING_FIELD", "缺少券别明细 lines 数组")
    }

    let del = prepare_stmt(self.conn, "DELETE FROM count_lines WHERE count_id = ?")
    bind_str(del, 1, count_id)
    step_and_finalize(del)

    let mut actual_total : Int64 = 0L
    let bag_seal = json_str(body, "bag_seal_no")

    for item in lines_arr {
      match item {
        Object(lm) => {
          let denom = json_int64(lm, "denomination_minor")
          let qty = json_int(lm, "quantity")
          if denom <= 0L {
            raise @plugin_kit.BadRequest("INVALID_DENOMINATION", "券别面额必须为正整数")
          }
          if !valid_denoms.is_empty() && !valid_denoms.contains(denom) {
            raise @plugin_kit.BadRequest(
              "INVALID_DENOMINATION",
              "面额 \{format_minor(denom)} 不在 \{cur} 当日有效券别范围内",
            )
          }
          if qty < 0 {
            raise @plugin_kit.BadRequest("INVALID_AMOUNT", "券别张数必须为非负整数")
          }
          let sub = denom * qty.to_int64()
          actual_total = actual_total + sub
          if qty > 0 {
            let ins = prepare_stmt(
              self.conn,
              "INSERT INTO count_lines (id, count_id, denomination_minor, quantity, subtotal_minor) VALUES (?, ?, ?, ?, ?)",
            )
            bind_str(ins, 1, next_id("cl"))
            bind_str(ins, 2, count_id)
            bind_int64(ins, 3, denom)
            bind_int(ins, 4, qty)
            bind_int64(ins, 5, sub)
            step_and_finalize(ins)
          }
        }
        _ => ()
      }
    }

    let diff = actual_total - exp_m
    let now = @plugin_kit.now_iso()
    let upd = if bag_seal != "" {
      let u = prepare_stmt(
        self.conn,
        "UPDATE counts SET actual_minor = ?, difference_minor = ?, bag_seal_no = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
      )
      bind_int64(u, 1, actual_total)
      bind_int64(u, 2, diff)
      bind_str(u, 3, bag_seal)
      bind_str(u, 4, now)
      bind_str(u, 5, count_id)
      bind_int(u, 6, ver)
      u
    } else {
      let u = prepare_stmt(
        self.conn,
        "UPDATE counts SET actual_minor = ?, difference_minor = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
      )
      bind_int64(u, 1, actual_total)
      bind_int64(u, 2, diff)
      bind_str(u, 3, now)
      bind_str(u, 4, count_id)
      bind_int(u, 5, ver)
      u
    }
    step_and_finalize(upd)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(count_id)
    m["location_id"] = Json::string(lid)
    m["currency"] = Json::string(cur)
    m["status"] = Json::string("draft")
    m["actual_minor"] = Json::number(actual_total.to_double())
    m["actual_formatted"] = Json::string(format_minor(actual_total))
    m["lines"] = Json::array(self.list_count_lines(count_id))
    m["version"] = Json::number((ver + 1).to_double())
    // Note: Do NOT return expected_minor or difference_minor while draft!
    let resp = Json::object(m)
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
/// Seal a blind count round. Reveals expected_minor & difference_minor to the counter
/// only AFTER sealing, freezes denomination snapshot, and opens a difference record if diff != 0.
pub fn Store::seal_cash_count(
  self : Store,
  count_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权封存盘点单")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(count_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }

  self.begin_immediate()
  try {
    let s_c = prepare_stmt(
      self.conn,
      "SELECT c.shift_id, c.location_id, c.cutoff_seq, c.status, c.actual_minor, l.currency, c.row_version, c.count_type FROM counts c JOIN cash_locations l ON l.id = c.location_id WHERE c.id = ?",
    )
    bind_str(s_c, 1, count_id)
    let mut found = false
    let mut sid = ""
    let mut lid = ""
    let mut cutoff = 0
    let mut st = ""
    let mut act_m : Int64 = 0L
    let mut cur = ""
    let mut ver = 1
    let mut ctype = "closing"
    try {
      if s_c.step() {
        found = true
        sid = col_str(s_c, 0)
        lid = col_str(s_c, 1)
        cutoff = col_int(s_c, 2)
        st = col_str(s_c, 3)
        act_m = col_int64(s_c, 4)
        cur = col_str(s_c, 5)
        ver = col_int(s_c, 6)
        ctype = col_str(s_c, 7)
      }
    } catch {
      _ => ()
    }
    s_c.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("盘点单不存在")
    }
    if st != "draft" {
      raise @plugin_kit.Conflict("COUNT_ALREADY_SEALED", "该盘点轮次已封存，无法重复封存")
    }

    // Recompute exact expected_minor at cutoff_seq (or current shift balance)
    let (exp_m, _) = self.compute_shift_book_balance(sid, cutoff_seq=cutoff)
    let lines = self.list_count_lines(count_id)
    let snap_str = Json::array(lines).stringify()
    let diff_m = act_m - exp_m
    let now = @plugin_kit.now_iso()

    let upd = prepare_stmt(
      self.conn,
      "UPDATE counts SET status = 'submitted', expected_minor = ?, difference_minor = ?, denom_snapshot_json = ?, sealed_at = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
    )
    bind_int64(upd, 1, exp_m)
    bind_int64(upd, 2, diff_m)
    bind_str(upd, 3, snap_str)
    bind_str(upd, 4, now)
    bind_str(upd, 5, now)
    bind_str(upd, 6, count_id)
    bind_int(upd, 7, ver)
    step_and_finalize(upd)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "盘点单已被并发修改")
    }

    let mut diff_id = ""
    if diff_m != 0L {
      diff_id = next_id("diff")
      let reason = json_str(
        body,
        "reason",
        default_val=if diff_m < 0L {
          "盲盘封存发现短款 \{format_minor(diff_m)}"
        } else {
          "盲盘封存发现长款 +\{format_minor(diff_m)}"
        },
      )
      let ins_d = prepare_stmt(
        self.conn,
        "INSERT INTO differences (id, count_id, shift_id, location_id, currency, expected_minor, actual_minor, difference_minor, reason, status, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1, ?, ?)",
      )
      bind_str(ins_d, 1, diff_id)
      bind_str(ins_d, 2, count_id)
      bind_str(ins_d, 3, sid)
      bind_str(ins_d, 4, lid)
      bind_str(ins_d, 5, cur)
      bind_int64(ins_d, 6, exp_m)
      bind_int64(ins_d, 7, act_m)
      bind_int64(ins_d, 8, diff_m)
      bind_str(ins_d, 9, reason)
      bind_str(ins_d, 10, now)
      bind_str(ins_d, 11, now)
      step_and_finalize(ins_d)

      if ctype == "closing" {
        let u_sh = prepare_stmt(
          self.conn,
          "UPDATE shifts SET status = 'awaiting_review', updated_at = ? WHERE id = ?",
        )
        bind_str(u_sh, 1, now)
        bind_str(u_sh, 2, sid)
        step_and_finalize(u_sh)
      }
    }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(count_id)
    m["shift_id"] = Json::string(sid)
    m["location_id"] = Json::string(lid)
    m["currency"] = Json::string(cur)
    m["status"] = Json::string("submitted")
    m["expected_minor"] = Json::number(exp_m.to_double())
    m["expected_formatted"] = Json::string(format_minor(exp_m))
    m["actual_minor"] = Json::number(act_m.to_double())
    m["actual_formatted"] = Json::string(format_minor(act_m))
    m["difference_minor"] = Json::number(diff_m.to_double())
    m["difference_formatted"] = Json::string(format_minor(diff_m))
    m["difference_id"] = if diff_id != "" {
      Json::string(diff_id)
    } else {
      Json::null()
    }
    m["sealed_at"] = Json::string(now)
    m["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(m)
    self.record_audit(
      user,
      "count.seal",
      "count",
      count_id,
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
/// Supervisor requests a recount: marks current round `recount` (immutable) and creates a new draft round_no + 1.
pub fn Store::request_cash_recount(
  self : Store,
  count_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_supervise() {
    raise @plugin_kit.Forbidden("仅现金主管可退回复点并开启新一轮盘点")
  }
  let reason = json_str(body, "reason", default_val="主管要求重新复点")

  self.begin_immediate()
  try {
    let s_c = prepare_stmt(
      self.conn,
      "SELECT shift_id, location_id, count_type, round_no, cutoff_seq, bag_seal_no, status, counted_by, counted_by_name FROM counts WHERE id = ?",
    )
    bind_str(s_c, 1, count_id)
    let mut found = false
    let mut sid = ""
    let mut lid = ""
    let mut ctype = "closing"
    let mut cutoff = 0
    let mut seal = ""
    let mut st = ""
    let mut cby = 0
    let mut cname = ""
    try {
      if s_c.step() {
        found = true
        sid = col_str(s_c, 0)
        lid = col_str(s_c, 1)
        ctype = col_str(s_c, 2)
        cutoff = col_int(s_c, 4)
        seal = col_str(s_c, 5)
        st = col_str(s_c, 6)
        cby = col_int(s_c, 7)
        cname = col_str(s_c, 8)
      }
    } catch {
      _ => ()
    }
    s_c.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("盘点单不存在")
    }
    if st != "submitted" {
      raise @plugin_kit.BadRequest("INVALID_STATE", "仅已封存（submitted）的盘点轮次可退回复点")
    }

    let now = @plugin_kit.now_iso()
    let u_old = prepare_stmt(
      self.conn,
      "UPDATE counts SET status = 'recount', recount_reason = ?, recount_by = ?, recount_by_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(u_old, 1, reason)
    bind_int(u_old, 2, user.userid)
    bind_str(u_old, 3, user.nickname)
    bind_str(u_old, 4, now)
    bind_str(u_old, 5, count_id)
    step_and_finalize(u_old)

    // Resolve any open difference tied solely to the superseded count
    let u_dif = prepare_stmt(
      self.conn,
      "UPDATE differences SET status = 'resolved', updated_at = ? WHERE count_id = ? AND status IN ('open','investigating')",
    )
    bind_str(u_dif, 1, now)
    bind_str(u_dif, 2, count_id)
    step_and_finalize(u_dif)

    let s_max = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(round_no), 0) FROM counts WHERE shift_id = ?",
    )
    bind_str(s_max, 1, sid)
    let mut max_r = 1
    try {
      if s_max.step() {
        max_r = col_int(s_max, 0)
      }
    } catch {
      _ => ()
    }
    s_max.finalize() catch { _ => () }
    let next_r = max_r + 1

    let (exp_m, _) = self.compute_shift_book_balance(sid, cutoff_seq=cutoff)
    let new_cid = next_id("cnt")
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO counts (id, shift_id, location_id, count_type, round_no, cutoff_seq, bag_seal_no, status, counted_by, counted_by_name, expected_minor, actual_minor, difference_minor, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, 0, ?, 1, ?, ?)",
    )
    bind_str(ins, 1, new_cid)
    bind_str(ins, 2, sid)
    bind_str(ins, 3, lid)
    bind_str(ins, 4, ctype)
    bind_int(ins, 5, next_r)
    bind_int(ins, 6, cutoff)
    bind_str(ins, 7, seal)
    bind_int(ins, 8, cby)
    bind_str(ins, 9, cname)
    bind_int64(ins, 10, exp_m)
    bind_int64(ins, 11, -exp_m)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    let u_sh = prepare_stmt(
      self.conn,
      "UPDATE shifts SET status = 'counting', updated_at = ? WHERE id = ?",
    )
    bind_str(u_sh, 1, now)
    bind_str(u_sh, 2, sid)
    step_and_finalize(u_sh)

    let m : Map[String, Json] = Map([])
    m["previous_count_id"] = Json::string(count_id)
    m["new_count_id"] = Json::string(new_cid)
    m["shift_id"] = Json::string(sid)
    m["round_no"] = Json::number(next_r.to_double())
    m["status"] = Json::string("draft")
    m["reason"] = Json::string(reason)
    let resp = Json::object(m)
    self.record_audit(
      user,
      "count.recount",
      "count",
      count_id,
      after_json=resp.stringify(),
      reason=reason,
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

///|
/// Dual-signer handoff: handover signer and receiver signer MUST be two distinct actors.
pub fn Store::sign_cash_handoff(
  self : Store,
  count_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权签署交班确认")
  }
  let kind = json_str(body, "kind")
  let note = json_str(body, "note")
  if kind != "handover" && kind != "receiver" {
    raise @plugin_kit.BadRequest("INVALID_KIND", "签交角色 kind 必须为 handover 或 receiver")
  }

  self.begin_immediate()
  try {
    let s_c = prepare_stmt(
      self.conn,
      "SELECT status FROM counts WHERE id = ?",
    )
    bind_str(s_c, 1, count_id)
    let mut found = false
    let mut st = ""
    try {
      if s_c.step() {
        found = true
        st = col_str(s_c, 0)
      }
    } catch {
      _ => ()
    }
    s_c.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("盘点单不存在")
    }
    if st != "submitted" && st != "accepted" {
      raise @plugin_kit.BadRequest("COUNT_NOT_SEALED", "必须先封存盘点单后才可双人签交")
    }

    // Check existing signatures for distinct-person enforcement
    let s_sig = prepare_stmt(
      self.conn,
      "SELECT kind, signer_id FROM handoff_signatures WHERE count_id = ?",
    )
    bind_str(s_sig, 1, count_id)
    let mut other_uid = 0
    let mut same_kind_exists = false
    try {
      while s_sig.step() {
        let sk = col_str(s_sig, 0)
        let suid = col_int(s_sig, 1)
        if sk == kind {
          same_kind_exists = true
        } else {
          other_uid = suid
        }
      }
    } catch {
      _ => ()
    }
    s_sig.finalize() catch { _ => () }

    if same_kind_exists {
      raise @plugin_kit.Conflict("ALREADY_SIGNED", "该签交角色已完成签名")
    }
    if other_uid != 0 && other_uid == user.userid {
      raise @plugin_kit.BadRequest(
        "SAME_SIGNER_FORBIDDEN",
        "交出人与接收人必须为不同主体，严禁同一人完成双签",
      )
    }

    let sig_id = next_id("sig")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO handoff_signatures (id, count_id, signer_id, signer_name, kind, note, signed_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, sig_id)
    bind_str(ins, 2, count_id)
    bind_int(ins, 3, user.userid)
    bind_str(ins, 4, user.nickname)
    bind_str(ins, 5, kind)
    bind_str(ins, 6, note)
    bind_str(ins, 7, now)
    step_and_finalize(ins)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(sig_id)
    m["count_id"] = Json::string(count_id)
    m["kind"] = Json::string(kind)
    m["signer_id"] = Json::number(user.userid.to_double())
    m["signer_name"] = Json::string(user.nickname)
    m["dual_signed"] = Json::boolean(other_uid != 0)
    m["signed_at"] = Json::string(now)
    let resp = Json::object(m)
    self.record_audit(
      user,
      "handoff.sign",
      "count",
      count_id,
      after_json=resp.stringify(),
      reason=note,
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

///|
pub fn Store::list_differences(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT d.id, d.count_id, d.shift_id, d.location_id, l.code, l.name, d.currency, d.expected_minor, d.actual_minor, d.difference_minor, d.reason, d.evidence_note, d.status, d.row_version, d.created_at FROM differences d JOIN cash_locations l ON l.id = d.location_id ORDER BY d.created_at DESC",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let st = col_str(stmt, 12)
      if status != "" && st != status {
        continue
      }
      let exp_m = col_int64(stmt, 7)
      let act_m = col_int64(stmt, 8)
      let diff_m = col_int64(stmt, 9)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["count_id"] = Json::string(col_str(stmt, 1))
      m["shift_id"] = Json::string(col_str(stmt, 2))
      m["location_id"] = Json::string(col_str(stmt, 3))
      m["location_code"] = Json::string(col_str(stmt, 4))
      m["location_name"] = Json::string(col_str(stmt, 5))
      m["currency"] = Json::string(col_str(stmt, 6))
      m["expected_minor"] = Json::number(exp_m.to_double())
      m["expected_formatted"] = Json::string(format_minor(exp_m))
      m["actual_minor"] = Json::number(act_m.to_double())
      m["actual_formatted"] = Json::string(format_minor(act_m))
      m["difference_minor"] = Json::number(diff_m.to_double())
      m["difference_formatted"] = Json::string(format_minor(diff_m))
      m["reason"] = Json::string(col_str(stmt, 10))
      m["evidence_note"] = Json::string(col_str(stmt, 11))
      m["status"] = Json::string(st)
      m["version"] = Json::number(col_int(stmt, 13).to_double())
      m["created_at"] = Json::string(col_str(stmt, 14))
      items.push(Json::object(m))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List differences failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
pub fn Store::request_cash_adjustment(
  self : Store,
  difference_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权提交盘盈盘亏调整申请")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(difference_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let reason = json_str(body, "reason")
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请填写长短款差异说明原因")
  }

  self.begin_immediate()
  try {
    let s_d = prepare_stmt(
      self.conn,
      "SELECT shift_id, location_id, currency, difference_minor, status FROM differences WHERE id = ?",
    )
    bind_str(s_d, 1, difference_id)
    let mut found = false
    let mut sid = ""
    let mut lid = ""
    let mut cur = ""
    let mut diff_m : Int64 = 0L
    let mut dst = ""
    try {
      if s_d.step() {
        found = true
        sid = col_str(s_d, 0)
        lid = col_str(s_d, 1)
        cur = col_str(s_d, 2)
        diff_m = col_int64(s_d, 3)
        dst = col_str(s_d, 4)
      }
    } catch {
      _ => ()
    }
    s_d.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("差异记录不存在")
    }
    if dst == "approved_adjustment" || dst == "resolved" {
      raise @plugin_kit.Conflict("ALREADY_RESOLVED", "该差异已完成调整处置")
    }

    let req_amt = if body.contains("amount_minor") {
      json_int64(body, "amount_minor")
    } else {
      diff_m
    }
    if req_amt == 0L {
      raise @plugin_kit.BadRequest("INVALID_AMOUNT", "调整金额不能为 0")
    }

    let adj_id = next_id("adj")
    let now = @plugin_kit.now_iso()
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO adjustment_requests (id, difference_id, shift_id, location_id, currency, amount_minor, reason, requester_id, requester_name, status, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)",
    )
    bind_str(ins, 1, adj_id)
    bind_str(ins, 2, difference_id)
    bind_str(ins, 3, sid)
    bind_str(ins, 4, lid)
    bind_str(ins, 5, cur)
    bind_int64(ins, 6, req_amt)
    bind_str(ins, 7, reason)
    bind_int(ins, 8, user.userid)
    bind_str(ins, 9, user.nickname)
    bind_str(ins, 10, now)
    bind_str(ins, 11, now)
    step_and_finalize(ins)

    let u_d = prepare_stmt(
      self.conn,
      "UPDATE differences SET status = 'investigating', reason = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(u_d, 1, reason)
    bind_str(u_d, 2, now)
    bind_str(u_d, 3, difference_id)
    step_and_finalize(u_d)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(adj_id)
    m["difference_id"] = Json::string(difference_id)
    m["shift_id"] = Json::string(sid)
    m["location_id"] = Json::string(lid)
    m["currency"] = Json::string(cur)
    m["amount_minor"] = Json::number(req_amt.to_double())
    m["amount_formatted"] = Json::string(format_minor(req_amt))
    m["reason"] = Json::string(reason)
    m["requester_id"] = Json::number(user.userid.to_double())
    m["requester_name"] = Json::string(user.nickname)
    m["status"] = Json::string("pending")
    m["version"] = Json::number(1.0)
    let resp = Json::object(m)
    self.record_audit(
      user,
      "adjustment.request",
      "adjustment_request",
      adj_id,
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
/// Independent review of cash adjustment (overage/shortage).
/// Requester CANNOT self-approve. Approval atomically posts an `adjustment` entry and updates location balance.
pub fn Store::review_cash_adjustment(
  self : Store,
  adjustment_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("仅独立复核人或主管可审批盘盈盘亏调整申请")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(adjustment_id + ":" + Json::object(body).stringify()),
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
      "SELECT difference_id, shift_id, location_id, currency, amount_minor, reason, requester_id, status, row_version FROM adjustment_requests WHERE id = ?",
    )
    bind_str(stmt, 1, adjustment_id)
    let mut found = false
    let mut diff_id = ""
    let mut sid = ""
    let mut lid = ""
    let mut cur = ""
    let mut amt : Int64 = 0L
    let mut reason = ""
    let mut req_uid = 0
    let mut st = ""
    let mut ver = 1
    try {
      if stmt.step() {
        found = true
        diff_id = col_str(stmt, 0)
        sid = col_str(stmt, 1)
        lid = col_str(stmt, 2)
        cur = col_str(stmt, 3)
        amt = col_int64(stmt, 4)
        reason = col_str(stmt, 5)
        req_uid = col_int(stmt, 6)
        st = col_str(stmt, 7)
        ver = col_int(stmt, 8)
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("调整申请不存在")
    }
    if st != "pending" {
      raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该调整申请已完成复核")
    }
    if req_uid == user.userid {
      raise @plugin_kit.BadRequest(
        "SELF_APPROVAL_FORBIDDEN",
        "盘盈盘亏调整须独立复核，申请人不可自批",
      )
    }

    let now = @plugin_kit.now_iso()
    let mut entry_id = ""
    let mut next_bal : Int64 = self.get_location_balance_minor(lid)
    let next_status = if decision == "approve" { "approved" } else { "rejected" }

    if decision == "approve" {
      let s_sh = prepare_stmt(
        self.conn,
        "SELECT business_date FROM shifts WHERE id = ?",
      )
      bind_str(s_sh, 1, sid)
      let mut bdate = "2027-02-01"
      try {
        if s_sh.step() {
          bdate = col_str(s_sh, 0)
        }
      } catch {
        _ => ()
      }
      s_sh.finalize() catch { _ => () }

      let (_, cur_seq) = self.compute_shift_book_balance(sid)
      let next_seq = cur_seq + 1
      next_bal = self.update_location_balance_delta(lid, amt, new_seq=next_seq)
      entry_id = next_id("ent")
      let ins_e = prepare_stmt(
        self.conn,
        "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, approval_id, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, 'adjustment', ?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins_e, 1, entry_id)
      bind_str(ins_e, 2, sid)
      bind_str(ins_e, 3, lid)
      bind_int(ins_e, 4, next_seq)
      bind_int64(ins_e, 5, amt)
      bind_str(ins_e, 6, cur)
      bind_str(ins_e, 7, "ADJ-" + adjustment_id)
      bind_str(ins_e, 8, "盘盈盘亏调整：" + reason)
      bind_str(ins_e, 9, adjustment_id)
      bind_int(ins_e, 10, user.userid)
      bind_str(ins_e, 11, user.nickname)
      bind_str(ins_e, 12, now)
      bind_str(ins_e, 13, bdate)
      bind_str(ins_e, 14, now)
      step_and_finalize(ins_e)

      let u_dif = prepare_stmt(
        self.conn,
        "UPDATE differences SET status = 'approved_adjustment', row_version = row_version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(u_dif, 1, now)
      bind_str(u_dif, 2, diff_id)
      step_and_finalize(u_dif)
    }

    let u_adj = prepare_stmt(
      self.conn,
      "UPDATE adjustment_requests SET status = ?, reviewer_id = ?, reviewer_name = ?, review_note = ?, entry_id = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
    )
    bind_str(u_adj, 1, next_status)
    bind_int(u_adj, 2, user.userid)
    bind_str(u_adj, 3, user.nickname)
    bind_str(u_adj, 4, note)
    bind_str(u_adj, 5, entry_id)
    bind_str(u_adj, 6, now)
    bind_str(u_adj, 7, adjustment_id)
    bind_int(u_adj, 8, ver)
    step_and_finalize(u_adj)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "调整申请已被并发修改")
    }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(adjustment_id)
    m["difference_id"] = Json::string(diff_id)
    m["status"] = Json::string(next_status)
    m["amount_minor"] = Json::number(amt.to_double())
    m["amount_formatted"] = Json::string(format_minor(amt))
    m["entry_id"] = Json::string(entry_id)
    m["balance_minor"] = Json::number(next_bal.to_double())
    m["balance_formatted"] = Json::string(format_minor(next_bal))
    m["reviewer_id"] = Json::number(user.userid.to_double())
    m["reviewer_name"] = Json::string(user.nickname)
    m["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(m)
    self.record_audit(
      user,
      "adjustment." + decision,
      "adjustment_request",
      adjustment_id,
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
pub fn Store::list_adjustments(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.difference_id, a.shift_id, a.location_id, l.code, l.name, a.currency, a.amount_minor, a.reason, a.requester_id, a.requester_name, a.reviewer_id, a.reviewer_name, a.review_note, a.status, a.entry_id, a.row_version, a.created_at FROM adjustment_requests a JOIN cash_locations l ON l.id = a.location_id ORDER BY a.created_at DESC",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let st = col_str(stmt, 14)
      if status != "" && st != status {
        continue
      }
      let amt = col_int64(stmt, 7)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["difference_id"] = Json::string(col_str(stmt, 1))
      m["shift_id"] = Json::string(col_str(stmt, 2))
      m["location_id"] = Json::string(col_str(stmt, 3))
      m["location_code"] = Json::string(col_str(stmt, 4))
      m["location_name"] = Json::string(col_str(stmt, 5))
      m["currency"] = Json::string(col_str(stmt, 6))
      m["amount_minor"] = Json::number(amt.to_double())
      m["amount_formatted"] = Json::string(format_minor(amt))
      m["reason"] = Json::string(col_str(stmt, 8))
      m["requester_id"] = Json::number(col_int(stmt, 9).to_double())
      m["requester_name"] = Json::string(col_str(stmt, 10))
      m["reviewer_id"] = Json::number(col_int(stmt, 11).to_double())
      m["reviewer_name"] = Json::string(col_str(stmt, 12))
      m["review_note"] = Json::string(col_str(stmt, 13))
      m["status"] = Json::string(st)
      m["entry_id"] = Json::string(col_str(stmt, 15))
      m["version"] = Json::number(col_int(stmt, 16).to_double())
      m["created_at"] = Json::string(col_str(stmt, 17))
      items.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
fn Store::list_transfer_events(
  self : Store,
  transfer_id : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, amount_minor, actor_id, actor_name, note, evidence_ref, created_at FROM transfer_events WHERE transfer_id = ? ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, transfer_id)
  let out : Array[Json] = []
  try {
    while stmt.step() {
      let amt = col_int64(stmt, 2)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["kind"] = Json::string(col_str(stmt, 1))
      m["amount_minor"] = Json::number(amt.to_double())
      m["amount_formatted"] = Json::string(format_minor(amt))
      m["actor_id"] = Json::number(col_int(stmt, 3).to_double())
      m["actor_name"] = Json::string(col_str(stmt, 4))
      m["note"] = Json::string(col_str(stmt, 5))
      m["evidence_ref"] = Json::string(col_str(stmt, 6))
      m["created_at"] = Json::string(col_str(stmt, 7))
      out.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_transfers(
  self : Store,
  status~ : String = "",
  currency~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT t.id, t.code, t.source_location_id, sl.code, sl.name, t.dest_location_id, dl.code, dl.name, t.currency, t.bag_seal_no, t.sent_minor, t.received_minor, t.returned_minor, t.loss_minor, t.outstanding_minor, t.status, t.sender_id, t.sender_name, t.receiver_id, t.receiver_name, t.note, t.row_version, t.created_at, t.updated_at FROM transfers t JOIN cash_locations sl ON sl.id = t.source_location_id JOIN cash_locations dl ON dl.id = t.dest_location_id ORDER BY t.created_at DESC",
  )
  let rows : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      Int64,
      Int64,
      Int64,
      Int64,
      Int64,
      String,
      Int32,
      String,
      Int32,
      String,
      String,
      Int32,
      String,
      String,
    ),
  ] = []
  try {
    while stmt.step() {
      let cur = col_str(stmt, 8)
      let st = col_str(stmt, 15)
      if status != "" && st != status {
        continue
      }
      if currency != "" && cur != currency {
        continue
      }
      rows.push(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          col_str(stmt, 5),
          col_str(stmt, 6),
          col_str(stmt, 7),
          cur,
          col_str(stmt, 9),
          col_int64(stmt, 10),
          col_int64(stmt, 11),
          col_int64(stmt, 12),
          col_int64(stmt, 13),
          col_int64(stmt, 14),
          st,
          col_int(stmt, 16),
          col_str(stmt, 17),
          col_int(stmt, 18),
          col_str(stmt, 19),
          col_str(stmt, 20),
          col_int(stmt, 21),
          col_str(stmt, 22),
          col_str(stmt, 23),
        ),
      )
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List transfers failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let items : Array[Json] = []
  for r in rows {
    let (
      tid,
      code,
      slid,
      scode,
      sname,
      dlid,
      dcode,
      dname,
      cur,
      seal,
      sent,
      recv,
      ret,
      loss,
      out_m,
      st,
      sid,
      send_n,
      rid,
      recv_n,
      note,
      ver,
      created,
      updated,
    ) = r
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(tid)
    m["code"] = Json::string(code)
    m["source_location_id"] = Json::string(slid)
    m["source_location_code"] = Json::string(scode)
    m["source_location_name"] = Json::string(sname)
    m["dest_location_id"] = Json::string(dlid)
    m["dest_location_code"] = Json::string(dcode)
    m["dest_location_name"] = Json::string(dname)
    m["currency"] = Json::string(cur)
    m["bag_seal_no"] = Json::string(seal)
    m["sent_minor"] = Json::number(sent.to_double())
    m["sent_formatted"] = Json::string(format_minor(sent))
    m["received_minor"] = Json::number(recv.to_double())
    m["received_formatted"] = Json::string(format_minor(recv))
    m["returned_minor"] = Json::number(ret.to_double())
    m["returned_formatted"] = Json::string(format_minor(ret))
    m["loss_minor"] = Json::number(loss.to_double())
    m["loss_formatted"] = Json::string(format_minor(loss))
    m["outstanding_minor"] = Json::number(out_m.to_double())
    m["outstanding_formatted"] = Json::string(format_minor(out_m))
    m["conserved"] = Json::boolean(
      st == "draft" || sent == recv + ret + loss + out_m,
    )
    m["status"] = Json::string(st)
    m["sender_id"] = Json::number(sid.to_double())
    m["sender_name"] = Json::string(send_n)
    m["receiver_id"] = Json::number(rid.to_double())
    m["receiver_name"] = Json::string(recv_n)
    m["note"] = Json::string(note)
    m["events"] = Json::array(self.list_transfer_events(tid))
    m["version"] = Json::number(ver.to_double())
    m["created_at"] = Json::string(created)
    m["updated_at"] = Json::string(updated)
    items.push(Json::object(m))
  }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
/// Create draft cash transfer. Enforces same currency between source & dest (CB-05).
pub fn Store::create_cash_transfer(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权创建现金移交单")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let src_id = json_str(body, "source_location_id")
  let dst_id = json_str(body, "dest_location_id")
  let sent_minor = json_int64(body, "sent_minor")
  let bag_seal_no = json_str(body, "bag_seal_no")
  let note = json_str(body, "note")
  let req_currency = json_str(body, "currency").to_upper()

  if src_id == "" || dst_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请指定源位置与目的位置")
  }
  if src_id == dst_id {
    raise @plugin_kit.BadRequest("INVALID_LOCATION", "源位置与目的位置不能相同")
  }
  if sent_minor <= 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "移交金额必须为正整数")
  }

  let (_, _, src_cur, src_st) = self.get_location_currency_and_code(src_id)
  let (_, _, dst_cur, dst_st) = self.get_location_currency_and_code(dst_id)
  if src_st != "active" || dst_st != "active" {
    raise @plugin_kit.BadRequest("LOCATION_INACTIVE", "源位置或目的位置已停用")
  }
  if src_cur != dst_cur {
    raise @plugin_kit.BadRequest(
      "CROSS_CURRENCY_NETTING_FORBIDDEN",
      "禁止跨币种移交或净额抵销：源位置为 \{src_cur}，目的位置为 \{dst_cur}",
    )
  }
  if req_currency != "" && req_currency != src_cur {
    raise @plugin_kit.BadRequest(
      "CURRENCY_MISMATCH",
      "移交币种 \{req_currency} 与位置币种 \{src_cur} 不一致",
    )
  }

  let tid = next_id("trf")
  let code = json_str(body, "code", default_val="TRF-\{@plugin_kit.now_ms()}")
  let now = @plugin_kit.now_iso()
  let src_shift_id = self.get_active_shift_id(src_id).unwrap_or("")

  self.begin_immediate()
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO transfers (id, code, source_location_id, dest_location_id, source_shift_id, currency, bag_seal_no, sent_minor, received_minor, returned_minor, loss_minor, outstanding_minor, status, sender_id, sender_name, note, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 'draft', ?, ?, ?, 1, ?, ?)",
    )
    bind_str(ins, 1, tid)
    bind_str(ins, 2, code)
    bind_str(ins, 3, src_id)
    bind_str(ins, 4, dst_id)
    bind_str(ins, 5, src_shift_id)
    bind_str(ins, 6, src_cur)
    bind_str(ins, 7, bag_seal_no)
    bind_int64(ins, 8, sent_minor)
    bind_int(ins, 9, user.userid)
    bind_str(ins, 10, user.nickname)
    bind_str(ins, 11, note)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    let ev = prepare_stmt(
      self.conn,
      "INSERT INTO transfer_events (id, transfer_id, kind, amount_minor, actor_id, actor_name, note, evidence_ref, created_at) VALUES (?, ?, 'created', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ev, 1, next_id("trfe"))
    bind_str(ev, 2, tid)
    bind_int64(ev, 3, sent_minor)
    bind_int(ev, 4, user.userid)
    bind_str(ev, 5, user.nickname)
    bind_str(ev, 6, note)
    bind_str(ev, 7, bag_seal_no)
    bind_str(ev, 8, now)
    step_and_finalize(ev)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(tid)
    m["code"] = Json::string(code)
    m["source_location_id"] = Json::string(src_id)
    m["dest_location_id"] = Json::string(dst_id)
    m["currency"] = Json::string(src_cur)
    m["bag_seal_no"] = Json::string(bag_seal_no)
    m["sent_minor"] = Json::number(sent_minor.to_double())
    m["sent_formatted"] = Json::string(format_minor(sent_minor))
    m["outstanding_minor"] = Json::number(0.0)
    m["status"] = Json::string("draft")
    m["version"] = Json::number(1.0)
    let resp = Json::object(m)
    self.record_audit(
      user,
      "transfer.create",
      "transfer",
      tid,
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
/// Send transfer: atomically deducts source location balance, posts transfer_out entry if source has active shift,
/// and sets outstanding_minor = sent_minor. Dest location balance does NOT increase until received! (CB-03)
pub fn Store::send_cash_transfer(
  self : Store,
  transfer_id : String,
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("当前身份无权发出移交现金")
  }
  let payload_hash = @plugin_kit.sha256_hex(@utf8.encode("send:" + transfer_id))
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }

  self.begin_immediate()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT code, source_location_id, dest_location_id, currency, sent_minor, bag_seal_no, status, row_version FROM transfers WHERE id = ?",
    )
    bind_str(stmt, 1, transfer_id)
    let mut found = false
    let mut code = ""
    let mut src_id = ""
    let mut dst_id = ""
    let mut cur = ""
    let mut sent_m : Int64 = 0L
    let mut seal = ""
    let mut st = ""
    let mut ver = 1
    try {
      if stmt.step() {
        found = true
        code = col_str(stmt, 0)
        src_id = col_str(stmt, 1)
        dst_id = col_str(stmt, 2)
        cur = col_str(stmt, 3)
        sent_m = col_int64(stmt, 4)
        seal = col_str(stmt, 5)
        st = col_str(stmt, 6)
        ver = col_int(stmt, 7)
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("移交单不存在")
    }
    if st != "draft" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅草稿态移交单可执行发出操作")
    }

    let now = @plugin_kit.now_iso()
    // Deduct source balance
    let next_src_bal = self.update_location_balance_delta(src_id, -sent_m)

    // Record transfer_out cash entry on source active shift if present
    match self.get_active_shift_id(src_id) {
      Some(src_sid) => {
        let (_, cur_seq) = self.compute_shift_book_balance(src_sid)
        let next_seq = cur_seq + 1
        let ins_e = prepare_stmt(
          self.conn,
          "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, voucher_no, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, 'transfer_out', ?, ?, 'transfer', ?, ?, ?, ?, ?, ?, '2027-02-01', ?)",
        )
        bind_str(ins_e, 1, next_id("ent"))
        bind_str(ins_e, 2, src_sid)
        bind_str(ins_e, 3, src_id)
        bind_int(ins_e, 4, next_seq)
        bind_int64(ins_e, 5, -sent_m)
        bind_str(ins_e, 6, cur)
        bind_str(ins_e, 7, code + "-OUT")
        bind_str(ins_e, 8, "移交发出：\{code}")
        bind_str(ins_e, 9, seal)
        bind_int(ins_e, 10, user.userid)
        bind_str(ins_e, 11, user.nickname)
        bind_str(ins_e, 12, now)
        bind_str(ins_e, 13, now)
        step_and_finalize(ins_e)
      }
      None => ()
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE transfers SET status = 'sent', outstanding_minor = sent_minor, sender_id = ?, sender_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND status = 'draft' AND row_version = ?",
    )
    bind_int(upd, 1, user.userid)
    bind_str(upd, 2, user.nickname)
    bind_str(upd, 3, now)
    bind_str(upd, 4, transfer_id)
    bind_int(upd, 5, ver)
    step_and_finalize(upd)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "移交单已被并发发出")
    }

    let ev = prepare_stmt(
      self.conn,
      "INSERT INTO transfer_events (id, transfer_id, kind, amount_minor, actor_id, actor_name, note, evidence_ref, created_at) VALUES (?, ?, 'sent', ?, ?, ?, '封袋发出，源位置扣减余额并记入在途', ?, ?)",
    )
    bind_str(ev, 1, next_id("trfe"))
    bind_str(ev, 2, transfer_id)
    bind_int64(ev, 3, sent_m)
    bind_int(ev, 4, user.userid)
    bind_str(ev, 5, user.nickname)
    bind_str(ev, 6, seal)
    bind_str(ev, 7, now)
    step_and_finalize(ev)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(transfer_id)
    m["code"] = Json::string(code)
    m["source_location_id"] = Json::string(src_id)
    m["dest_location_id"] = Json::string(dst_id)
    m["source_balance_minor"] = Json::number(next_src_bal.to_double())
    m["sent_minor"] = Json::number(sent_m.to_double())
    m["received_minor"] = Json::number(0.0)
    m["returned_minor"] = Json::number(0.0)
    m["loss_minor"] = Json::number(0.0)
    m["outstanding_minor"] = Json::number(sent_m.to_double())
    m["status"] = Json::string("sent")
    m["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(m)
    self.record_audit(
      user,
      "transfer.send",
      "transfer",
      transfer_id,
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
/// Receive transfer (full or partial). Enforces expected_version optimistic lock and outstanding_minor >= amount_minor
/// so concurrent double-receive against the same remaining balance only succeeds ONCE (CB-03 & CB-04).
pub fn Store::receive_cash_transfer(
  self : Store,
  transfer_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() && !user.can_review() {
    raise @plugin_kit.Forbidden("当前身份无权签收在途现金")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode("receive:" + transfer_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let recv_amt = json_int64(body, "amount_minor")
  let note = json_str(body, "note")
  let evidence = json_str(body, "evidence_ref")
  let expected_ver = json_int(body, "expected_version", default_val=0)
  if recv_amt <= 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "实收金额必须为正整数")
  }

  self.begin_immediate()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT code, dest_location_id, currency, sent_minor, received_minor, returned_minor, loss_minor, outstanding_minor, status, sender_id, row_version FROM transfers WHERE id = ?",
    )
    bind_str(stmt, 1, transfer_id)
    let mut found = false
    let mut code = ""
    let mut dst_id = ""
    let mut cur = ""
    let mut sent_m : Int64 = 0L
    let mut cur_recv : Int64 = 0L
    let mut cur_ret : Int64 = 0L
    let mut cur_loss : Int64 = 0L
    let mut out_m : Int64 = 0L
    let mut st = ""
    let mut sender_uid = 0
    let mut ver = 1
    try {
      if stmt.step() {
        found = true
        code = col_str(stmt, 0)
        dst_id = col_str(stmt, 1)
        cur = col_str(stmt, 2)
        sent_m = col_int64(stmt, 3)
        cur_recv = col_int64(stmt, 4)
        cur_ret = col_int64(stmt, 5)
        cur_loss = col_int64(stmt, 6)
        out_m = col_int64(stmt, 7)
        st = col_str(stmt, 8)
        sender_uid = col_int(stmt, 9)
        ver = col_int(stmt, 10)
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("移交单不存在")
    }
    if expected_ver > 0 && expected_ver != ver {
      raise @plugin_kit.Conflict(
        "VERSION_CONFLICT",
        "并发冲突：移交单版本已变更（期望 v\{expected_ver}，当前 v\{ver}），禁止重复签收",
      )
    }
    if st != "sent" && st != "partially_received" {
      raise @plugin_kit.Conflict("INVALID_STATE", "当前移交单状态（\{st}）不可再签收")
    }
    if sender_uid == user.userid {
      raise @plugin_kit.BadRequest(
        "SAME_SIGNER_FORBIDDEN",
        "发出人与接收人必须为不同主体，严禁自发自收",
      )
    }
    if recv_amt > out_m {
      raise @plugin_kit.Conflict(
        "EXCEEDS_OUTSTANDING",
        "本次实收（\{format_minor(recv_amt)}）超过剩余在途余额（\{format_minor(out_m)}）",
      )
    }

    let next_recv = cur_recv + recv_amt
    let next_out = out_m - recv_amt
    // Conservation check: sent = received + returned + loss + outstanding
    if sent_m != next_recv + cur_ret + cur_loss + next_out {
      raise @plugin_kit.BadRequest("CONSERVATION_VIOLATION", "在途移交金额不守恒")
    }
    let next_st = if next_out == 0L { "received" } else { "partially_received" }
    let now = @plugin_kit.now_iso()

    let upd = prepare_stmt(
      self.conn,
      "UPDATE transfers SET received_minor = ?, outstanding_minor = ?, status = ?, receiver_id = ?, receiver_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ? AND outstanding_minor >= ?",
    )
    bind_int64(upd, 1, next_recv)
    bind_int64(upd, 2, next_out)
    bind_str(upd, 3, next_st)
    bind_int(upd, 4, user.userid)
    bind_str(upd, 5, user.nickname)
    bind_str(upd, 6, now)
    bind_str(upd, 7, transfer_id)
    bind_int(upd, 8, ver)
    bind_int64(upd, 9, recv_amt)
    step_and_finalize(upd)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("CONCURRENT_RECEIVE_CONFLICT", "并发签收冲突，仅允许一次成功")
    }

    let next_dst_bal = self.update_location_balance_delta(dst_id, recv_amt)

    match self.get_active_shift_id(dst_id) {
      Some(dst_sid) => {
        let (_, cur_seq) = self.compute_shift_book_balance(dst_sid)
        let next_seq = cur_seq + 1
        let ins_e = prepare_stmt(
          self.conn,
          "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, voucher_no, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, 'transfer_in', ?, ?, 'transfer', ?, ?, ?, ?, ?, ?, '2027-02-01', ?)",
        )
        bind_str(ins_e, 1, next_id("ent"))
        bind_str(ins_e, 2, dst_sid)
        bind_str(ins_e, 3, dst_id)
        bind_int(ins_e, 4, next_seq)
        bind_int64(ins_e, 5, recv_amt)
        bind_str(ins_e, 6, cur)
        bind_str(ins_e, 7, code + "-IN-v\{ver}")
        bind_str(ins_e, 8, "移交签收：\{code}")
        bind_str(ins_e, 9, evidence)
        bind_int(ins_e, 10, user.userid)
        bind_str(ins_e, 11, user.nickname)
        bind_str(ins_e, 12, now)
        bind_str(ins_e, 13, now)
        step_and_finalize(ins_e)
      }
      None => ()
    }

    let ev = prepare_stmt(
      self.conn,
      "INSERT INTO transfer_events (id, transfer_id, kind, amount_minor, actor_id, actor_name, note, evidence_ref, created_at) VALUES (?, ?, 'received', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ev, 1, next_id("trfe"))
    bind_str(ev, 2, transfer_id)
    bind_int64(ev, 3, recv_amt)
    bind_int(ev, 4, user.userid)
    bind_str(ev, 5, user.nickname)
    bind_str(ev, 6, note)
    bind_str(ev, 7, evidence)
    bind_str(ev, 8, now)
    step_and_finalize(ev)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(transfer_id)
    m["sent_minor"] = Json::number(sent_m.to_double())
    m["received_minor"] = Json::number(next_recv.to_double())
    m["returned_minor"] = Json::number(cur_ret.to_double())
    m["loss_minor"] = Json::number(cur_loss.to_double())
    m["outstanding_minor"] = Json::number(next_out.to_double())
    m["dest_balance_minor"] = Json::number(next_dst_bal.to_double())
    m["status"] = Json::string(next_st)
    m["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(m)
    self.record_audit(
      user,
      "transfer.receive",
      "transfer",
      transfer_id,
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
/// Return remaining (or specified) outstanding in-transit cash back to source location (CB-04).
pub fn Store::return_cash_transfer(
  self : Store,
  transfer_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() && !user.can_review() {
    raise @plugin_kit.Forbidden("当前身份无权办理在途余款退回")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode("return:" + transfer_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let note = json_str(body, "note", default_val="在途余款退回源钱箱并签收")
  let expected_ver = json_int(body, "expected_version", default_val=0)

  self.begin_immediate()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT code, source_location_id, currency, sent_minor, received_minor, returned_minor, loss_minor, outstanding_minor, status, row_version FROM transfers WHERE id = ?",
    )
    bind_str(stmt, 1, transfer_id)
    let mut found = false
    let mut code = ""
    let mut src_id = ""
    let mut cur = ""
    let mut sent_m : Int64 = 0L
    let mut cur_recv : Int64 = 0L
    let mut cur_ret : Int64 = 0L
    let mut cur_loss : Int64 = 0L
    let mut out_m : Int64 = 0L
    let mut st = ""
    let mut ver = 1
    try {
      if stmt.step() {
        found = true
        code = col_str(stmt, 0)
        src_id = col_str(stmt, 1)
        cur = col_str(stmt, 2)
        sent_m = col_int64(stmt, 3)
        cur_recv = col_int64(stmt, 4)
        cur_ret = col_int64(stmt, 5)
        cur_loss = col_int64(stmt, 6)
        out_m = col_int64(stmt, 7)
        st = col_str(stmt, 8)
        ver = col_int(stmt, 9)
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("移交单不存在")
    }
    if expected_ver > 0 && expected_ver != ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "移交单已被并发修改")
    }
    if out_m <= 0L {
      raise @plugin_kit.Conflict("NO_OUTSTANDING", "该移交单已无在途余额可退回")
    }

    let ret_amt = if body.contains("amount_minor") {
      json_int64(body, "amount_minor")
    } else {
      out_m
    }
    if ret_amt <= 0L || ret_amt > out_m {
      raise @plugin_kit.BadRequest("INVALID_AMOUNT", "退回金额必须在 (0, 在途余额] 范围内")
    }

    let next_ret = cur_ret + ret_amt
    let next_out = out_m - ret_amt
    if sent_m != cur_recv + next_ret + cur_loss + next_out {
      raise @plugin_kit.BadRequest("CONSERVATION_VIOLATION", "退回后在途总额不守恒")
    }
    let next_st = if next_out == 0L {
      if cur_recv > 0L { "closed" } else { "returned" }
    } else {
      "returning"
    }
    let now = @plugin_kit.now_iso()

    let upd = prepare_stmt(
      self.conn,
      "UPDATE transfers SET returned_minor = ?, outstanding_minor = ?, status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ? AND outstanding_minor >= ?",
    )
    bind_int64(upd, 1, next_ret)
    bind_int64(upd, 2, next_out)
    bind_str(upd, 3, next_st)
    bind_str(upd, 4, now)
    bind_str(upd, 5, transfer_id)
    bind_int(upd, 6, ver)
    bind_int64(upd, 7, ret_amt)
    step_and_finalize(upd)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("CONCURRENT_RETURN_CONFLICT", "在途退回发生并发冲突")
    }

    let next_src_bal = self.update_location_balance_delta(src_id, ret_amt)

    match self.get_active_shift_id(src_id) {
      Some(src_sid) => {
        let (_, cur_seq) = self.compute_shift_book_balance(src_sid)
        let next_seq = cur_seq + 1
        let ins_e = prepare_stmt(
          self.conn,
          "INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES (?, ?, ?, ?, 'transfer_in', ?, ?, 'transfer_return', ?, ?, ?, ?, ?, '2027-02-01', ?)",
        )
        bind_str(ins_e, 1, next_id("ent"))
        bind_str(ins_e, 2, src_sid)
        bind_str(ins_e, 3, src_id)
        bind_int(ins_e, 4, next_seq)
        bind_int64(ins_e, 5, ret_amt)
        bind_str(ins_e, 6, cur)
        bind_str(ins_e, 7, code + "-RET-v\{ver}")
        bind_str(ins_e, 8, "移交退回源箱：\{code}")
        bind_int(ins_e, 9, user.userid)
        bind_str(ins_e, 10, user.nickname)
        bind_str(ins_e, 11, now)
        bind_str(ins_e, 12, now)
        step_and_finalize(ins_e)
      }
      None => ()
    }

    let ev = prepare_stmt(
      self.conn,
      "INSERT INTO transfer_events (id, transfer_id, kind, amount_minor, actor_id, actor_name, note, created_at) VALUES (?, ?, 'returned', ?, ?, ?, ?, ?)",
    )
    bind_str(ev, 1, next_id("trfe"))
    bind_str(ev, 2, transfer_id)
    bind_int64(ev, 3, ret_amt)
    bind_int(ev, 4, user.userid)
    bind_str(ev, 5, user.nickname)
    bind_str(ev, 6, note)
    bind_str(ev, 7, now)
    step_and_finalize(ev)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(transfer_id)
    m["sent_minor"] = Json::number(sent_m.to_double())
    m["received_minor"] = Json::number(cur_recv.to_double())
    m["returned_minor"] = Json::number(next_ret.to_double())
    m["loss_minor"] = Json::number(cur_loss.to_double())
    m["outstanding_minor"] = Json::number(next_out.to_double())
    m["source_balance_minor"] = Json::number(next_src_bal.to_double())
    m["status"] = Json::string(next_st)
    m["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(m)
    self.record_audit(
      user,
      "transfer.return",
      "transfer",
      transfer_id,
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
/// Independent review of in-transit loss: only reviewer (distinct from sender) can approve loss disposition.
pub fn Store::review_cash_transfer_loss(
  self : Store,
  transfer_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("仅独立复核人或主管可批准在途损失处置")
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode("loss:" + transfer_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idempotency_key, payload_hash) {
    Some(cached) => return cached
    None => ()
  }
  let decision = json_str(body, "decision", default_val="approve")
  let note = json_str(body, "note", default_val="在途短款核查定损")
  if decision != "approve" && decision != "reject" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "decision 必须为 approve 或 reject")
  }

  self.begin_immediate()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT sent_minor, received_minor, returned_minor, loss_minor, outstanding_minor, sender_id, row_version FROM transfers WHERE id = ?",
    )
    bind_str(stmt, 1, transfer_id)
    let mut found = false
    let mut sent_m : Int64 = 0L
    let mut cur_recv : Int64 = 0L
    let mut cur_ret : Int64 = 0L
    let mut cur_loss : Int64 = 0L
    let mut out_m : Int64 = 0L
    let mut sender_uid = 0
    let mut ver = 1
    try {
      if stmt.step() {
        found = true
        sent_m = col_int64(stmt, 0)
        cur_recv = col_int64(stmt, 1)
        cur_ret = col_int64(stmt, 2)
        cur_loss = col_int64(stmt, 3)
        out_m = col_int64(stmt, 4)
        sender_uid = col_int(stmt, 5)
        ver = col_int(stmt, 6)
      }
    } catch {
      _ => ()
    }
    stmt.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("移交单不存在")
    }
    if sender_uid == user.userid {
      raise @plugin_kit.BadRequest(
        "SELF_APPROVAL_FORBIDDEN",
        "在途损失须独立复核批准，发出人不可自批",
      )
    }
    if out_m <= 0L {
      raise @plugin_kit.Conflict("NO_OUTSTANDING", "该移交单已无在途余额")
    }
    let loss_amt = if body.contains("amount_minor") {
      json_int64(body, "amount_minor")
    } else {
      out_m
    }
    if loss_amt <= 0L || loss_amt > out_m {
      raise @plugin_kit.BadRequest("INVALID_AMOUNT", "定损金额必须在 (0, 在途余额] 范围内")
    }

    let now = @plugin_kit.now_iso()
    let mut next_loss = cur_loss
    let mut next_out = out_m
    let mut next_st = "disposition_pending"

    if decision == "approve" {
      next_loss = cur_loss + loss_amt
      next_out = out_m - loss_amt
      if sent_m != cur_recv + cur_ret + next_loss + next_out {
        raise @plugin_kit.BadRequest("CONSERVATION_VIOLATION", "定损后移交总额不守恒")
      }
      next_st = if next_out == 0L { "closed" } else { "disposition_pending" }
      let upd = prepare_stmt(
        self.conn,
        "UPDATE transfers SET loss_minor = ?, outstanding_minor = ?, status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ? AND outstanding_minor >= ?",
      )
      bind_int64(upd, 1, next_loss)
      bind_int64(upd, 2, next_out)
      bind_str(upd, 3, next_st)
      bind_str(upd, 4, now)
      bind_str(upd, 5, transfer_id)
      bind_int(upd, 6, ver)
      bind_int64(upd, 7, loss_amt)
      step_and_finalize(upd)
      if sql_changes(self.conn) == 0 {
        raise @plugin_kit.Conflict("VERSION_CONFLICT", "移交定损并发冲突")
      }
    }

    let ev = prepare_stmt(
      self.conn,
      "INSERT INTO transfer_events (id, transfer_id, kind, amount_minor, actor_id, actor_name, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ev, 1, next_id("trfe"))
    bind_str(ev, 2, transfer_id)
    bind_str(
      ev,
      3,
      if decision == "approve" { "loss_approved" } else { "loss_rejected" },
    )
    bind_int64(ev, 4, loss_amt)
    bind_int(ev, 5, user.userid)
    bind_str(ev, 6, user.nickname)
    bind_str(ev, 7, note)
    bind_str(ev, 8, now)
    step_and_finalize(ev)

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(transfer_id)
    m["decision"] = Json::string(decision)
    m["sent_minor"] = Json::number(sent_m.to_double())
    m["received_minor"] = Json::number(cur_recv.to_double())
    m["returned_minor"] = Json::number(cur_ret.to_double())
    m["loss_minor"] = Json::number(next_loss.to_double())
    m["outstanding_minor"] = Json::number(next_out.to_double())
    m["status"] = Json::string(next_st)
    m["version"] = Json::number((ver + 1).to_double())
    let resp = Json::object(m)
    self.record_audit(
      user,
      "transfer.loss_" + decision,
      "transfer",
      transfer_id,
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
/// Currency-segregated cash metrics (NO cross-currency netting!).
/// Strictly masks locations currently in blind count for cashier/AI actors.
pub fn Store::get_cash_metrics(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let s_loc = prepare_stmt(
    self.conn,
    "SELECT l.id, l.currency, COALESCE(b.balance_minor, 0) FROM cash_locations l LEFT JOIN location_balances b ON b.location_id = l.id WHERE l.status = 'active'",
  )
  let loc_rows : Array[(String, String, Int64)] = []
  try {
    while s_loc.step() {
      loc_rows.push((col_str(s_loc, 0), col_str(s_loc, 1), col_int64(s_loc, 2)))
    }
  } catch {
    _ => ()
  }
  s_loc.finalize() catch { _ => () }

  let cur_on_hand : Map[String, Int64] = Map([])
  let cur_hidden_cnt : Map[String, Int32] = Map([])
  let cur_loc_cnt : Map[String, Int32] = Map([])
  let currencies_seen : Map[String, Bool] = Map([])

  for row in loc_rows {
    let (lid, cur, bal) = row
    currencies_seen[cur] = true
    cur_loc_cnt[cur] = cur_loc_cnt.get(cur).unwrap_or(0) + 1
    if self.is_blind_hidden_for_location(lid, user) {
      cur_hidden_cnt[cur] = cur_hidden_cnt.get(cur).unwrap_or(0) + 1
    } else {
      cur_on_hand[cur] = cur_on_hand.get(cur).unwrap_or(0L) + bal
    }
  }

  let s_trf = prepare_stmt(
    self.conn,
    "SELECT currency, COALESCE(SUM(outstanding_minor), 0), COUNT(*) FROM transfers WHERE outstanding_minor > 0 GROUP BY currency",
  )
  let cur_transit : Map[String, Int64] = Map([])
  let cur_transit_cnt : Map[String, Int32] = Map([])
  try {
    while s_trf.step() {
      let cur = col_str(s_trf, 0)
      currencies_seen[cur] = true
      cur_transit[cur] = col_int64(s_trf, 1)
      cur_transit_cnt[cur] = col_int(s_trf, 2)
    }
  } catch {
    _ => ()
  }
  s_trf.finalize() catch { _ => () }

  let s_dif = prepare_stmt(
    self.conn,
    "SELECT currency, COALESCE(SUM(difference_minor), 0), COUNT(*) FROM differences WHERE status IN ('open','investigating','explained_no_adjustment') GROUP BY currency",
  )
  let cur_diff : Map[String, Int64] = Map([])
  let cur_diff_cnt : Map[String, Int32] = Map([])
  try {
    while s_dif.step() {
      let cur = col_str(s_dif, 0)
      currencies_seen[cur] = true
      cur_diff[cur] = col_int64(s_dif, 1)
      cur_diff_cnt[cur] = col_int(s_dif, 2)
    }
  } catch {
    _ => ()
  }
  s_dif.finalize() catch { _ => () }

  let by_currency : Array[Json] = []
  for pair in currencies_seen {
    let cur = pair.0
    let hidden_n = cur_hidden_cnt.get(cur).unwrap_or(0)
    let on_hand = cur_on_hand.get(cur).unwrap_or(0L)
    let transit = cur_transit.get(cur).unwrap_or(0L)
    let diff_sum = cur_diff.get(cur).unwrap_or(0L)
    let cm : Map[String, Json] = Map([])
    cm["currency"] = Json::string(cur)
    cm["locations_count"] = Json::number(
      cur_loc_cnt.get(cur).unwrap_or(0).to_double(),
    )
    cm["blind_hidden_locations"] = Json::number(hidden_n.to_double())
    if hidden_n > 0 {
      // Prevent back-calculating hidden location balance from currency total!
      cm["on_hand_minor"] = Json::null()
      cm["on_hand_formatted"] = Json::null()
      cm["total_physical_minor"] = Json::null()
      cm["total_physical_formatted"] = Json::null()
    } else {
      cm["on_hand_minor"] = Json::number(on_hand.to_double())
      cm["on_hand_formatted"] = Json::string(format_minor(on_hand))
      cm["total_physical_minor"] = Json::number((on_hand + transit).to_double())
      cm["total_physical_formatted"] = Json::string(
        format_minor(on_hand + transit),
      )
    }
    cm["in_transit_minor"] = Json::number(transit.to_double())
    cm["in_transit_formatted"] = Json::string(format_minor(transit))
    cm["in_transit_count"] = Json::number(
      cur_transit_cnt.get(cur).unwrap_or(0).to_double(),
    )
    cm["open_difference_minor"] = Json::number(diff_sum.to_double())
    cm["open_difference_formatted"] = Json::string(format_minor(diff_sum))
    cm["open_difference_count"] = Json::number(
      cur_diff_cnt.get(cur).unwrap_or(0).to_double(),
    )
    by_currency.push(Json::object(cm))
  }

  let active_shifts = query_single_int(
    self.conn,
    "SELECT COUNT(*) FROM shifts WHERE status IN ('open','counting','awaiting_review')",
  )
  let pending_adj = query_single_int(
    self.conn,
    "SELECT COUNT(*) FROM adjustment_requests WHERE status = 'pending'",
  )
  let pending_rev = query_single_int(
    self.conn,
    "SELECT COUNT(*) FROM cash_reversal_requests WHERE status = 'pending'",
  )
  let open_transfers = query_single_int(
    self.conn,
    "SELECT COUNT(*) FROM transfers WHERE outstanding_minor > 0",
  )

  let m : Map[String, Json] = Map([])
  m["by_currency"] = Json::array(by_currency)
  m["cross_currency_netting"] = Json::boolean(false)
  m["active_shifts_count"] = Json::number(active_shifts.to_double())
  m["pending_adjustments_count"] = Json::number(pending_adj.to_double())
  m["pending_reversals_count"] = Json::number(pending_rev.to_double())
  m["in_transit_transfers_count"] = Json::number(open_transfers.to_double())
  m["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(m)
}

///|
pub fn Store::list_audit_events(
  self : Store,
  limit~ : Int32 = 50,
) -> Json raise @plugin_kit.ApiFail {
  let lim = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, target_type, target_id, reason, source, created_at FROM audit_events ORDER BY created_at DESC LIMIT ?",
  )
  bind_int(stmt, 1, lim)
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["actor_id"] = Json::number(col_int(stmt, 1).to_double())
      m["actor_name"] = Json::string(col_str(stmt, 2))
      m["action"] = Json::string(col_str(stmt, 3))
      m["target_type"] = Json::string(col_str(stmt, 4))
      m["target_id"] = Json::string(col_str(stmt, 5))
      m["reason"] = Json::string(col_str(stmt, 6))
      m["source"] = Json::string(col_str(stmt, 7))
      m["created_at"] = Json::string(col_str(stmt, 8))
      items.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  resp["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(resp)
}

///|
pub fn Store::get_settings(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value_json, updated_at FROM settings WHERE key = 'general'",
  )
  let mut val_str = "{}"
  let mut upd = ""
  try {
    if stmt.step() {
      val_str = col_str(stmt, 0)
      upd = col_str(stmt, 1)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  let parsed = @json.parse(val_str) catch { _ => Json::object(Map([])) }
  let m : Map[String, Json] = Map([])
  m["general"] = parsed
  m["updated_at"] = Json::string(upd)
  Json::object(m)
}

///|
pub fn Store::update_settings(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_supervise() {
    raise @plugin_kit.Forbidden("仅现金主管或管理员可修改系统设置")
  }
  let now = @plugin_kit.now_iso()
  let val_str = Json::object(body).stringify()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO settings (key, value_json, updated_by, updated_at) VALUES ('general', ?, ?, ?)",
  )
  bind_str(stmt, 1, val_str)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, now)
  step_and_finalize(stmt)
  self.record_audit(
    user,
    "settings.update",
    "settings",
    "general",
    after_json=val_str,
  )
  self.get_settings()
}

///|
pub fn Store::list_templates(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT t.id, t.code, t.name, t.kind, t.currency, COALESCE((SELECT MAX(version_no) FROM template_versions v WHERE v.template_id = t.id), 1), t.updated_at FROM templates t ORDER BY t.currency, t.code",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["code"] = Json::string(col_str(stmt, 1))
      m["name"] = Json::string(col_str(stmt, 2))
      m["kind"] = Json::string(col_str(stmt, 3))
      m["currency"] = Json::string(col_str(stmt, 4))
      m["latest_version"] = Json::number(col_int(stmt, 5).to_double())
      m["updated_at"] = Json::string(col_str(stmt, 6))
      items.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  let resp : Map[String, Json] = Map([])
  resp["items"] = Json::array(items)
  Json::object(resp)
}

///|
pub fn Store::create_template(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_supervise() {
    raise @plugin_kit.Forbidden("仅主管可创建模板")
  }
  let code = json_str(body, "code").to_upper()
  let name = json_str(body, "name")
  let currency = json_str(body, "currency", default_val="CNY").to_upper()
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "模板编码与名称不能为空")
  }
  let id = next_id("tpl")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO templates (id, code, name, kind, currency, created_at, updated_at) VALUES (?, ?, ?, 'denomination', ?, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, code)
  bind_str(ins, 3, name)
  bind_str(ins, 4, currency)
  bind_str(ins, 5, now)
  bind_str(ins, 6, now)
  step_and_finalize(ins)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["code"] = Json::string(code)
  m["name"] = Json::string(name)
  m["currency"] = Json::string(currency)
  Json::object(m)
}

///|
pub fn Store::create_template_version(
  self : Store,
  template_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_supervise() {
    raise @plugin_kit.Forbidden("仅主管可新增模板版本")
  }
  let s = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM template_versions WHERE template_id = ?",
  )
  bind_str(s, 1, template_id)
  let mut cur_v = 0
  try {
    if s.step() {
      cur_v = col_int(s, 0)
    }
  } catch {
    _ => ()
  }
  s.finalize() catch { _ => () }
  let next_v = cur_v + 1
  let vid = next_id("tplv")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO template_versions (id, template_id, version_no, schema_json, status, created_by, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?)",
  )
  bind_str(ins, 1, vid)
  bind_str(ins, 2, template_id)
  bind_int(ins, 3, next_v)
  bind_str(ins, 4, Json::object(body).stringify())
  bind_int(ins, 5, user.userid)
  bind_str(ins, 6, now)
  step_and_finalize(ins)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(vid)
  m["template_id"] = Json::string(template_id)
  m["version_no"] = Json::number(next_v.to_double())
  Json::object(m)
}

///|
/// C5: Delete unreferenced draft only (whitelist: transfer | count).
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !user.can_operate_cash() {
    raise @plugin_kit.Forbidden("无权删除草稿")
  }
  if kind == "transfer" {
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM transfers WHERE id = ? AND status = 'draft'",
    )
    bind_str(del, 1, id)
    step_and_finalize(del)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅草稿态移交单允许删除")
    }
    self.record_audit(user, "draft.delete", "transfer", id)
  } else if kind == "count" {
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM counts WHERE id = ? AND status = 'draft'",
    )
    bind_str(del, 1, id)
    step_and_finalize(del)
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅未封存盘点草稿允许删除")
    }
    self.record_audit(user, "draft.delete", "count", id)
  } else {
    raise @plugin_kit.BadRequest("INVALID_DRAFT_KIND", "仅允许删除白名单草稿（transfer / count）")
  }
  let m : Map[String, Json] = Map([])
  m["deleted"] = Json::boolean(true)
  m["kind"] = Json::string(kind)
  m["id"] = Json::string(id)
  Json::object(m)
}

///|
pub fn Store::get_job(
  self : Store,
  job_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, result_json, error_message, created_at, updated_at FROM jobs WHERE id = ?",
  )
  bind_str(stmt, 1, job_id)
  let mut found = false
  let m : Map[String, Json] = Map([])
  try {
    if stmt.step() {
      found = true
      m["id"] = Json::string(col_str(stmt, 0))
      m["kind"] = Json::string(col_str(stmt, 1))
      m["status"] = Json::string(col_str(stmt, 2))
      m["result"] = @json.parse(col_str(stmt, 3)) catch { _ => Json::null() }
      m["error_message"] = Json::string(col_str(stmt, 4))
      m["created_at"] = Json::string(col_str(stmt, 5))
      m["updated_at"] = Json::string(col_str(stmt, 6))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("异步任务不存在")
  }
  Json::object(m)
}
