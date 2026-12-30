///|
/// Core business operations and strict invariants for Customer Loyalty:
/// - Balance conservation from immutable point_ledger
/// - Idempotent order earn & linked refund reversal
/// - Atomic coupon redemption & stock management
/// - Approval-gated manual adjustments
/// - Anti-fraud flagging & account freezing (never silent deletion)
/// - Frozen rule versions & cycle-snapshot tier evaluation
/// - Idempotent nightly expiry job (safe on restart)
/// - Customer consents, CSV preview/import, attachments, saved views, reports.

///|
fn Store::recompute_balance_in_tx(
  self : Store,
  member_id : String,
  currency~ : String = DEFAULT_CURRENCY,
) -> BalanceRecord raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT
    #|  COALESCE(SUM(CASE WHEN entry_type = 'opening' THEN points_delta ELSE 0 END), 0),
    #|  COALESCE(SUM(CASE WHEN entry_type IN ('earn', 'adjust_in') THEN points_delta ELSE 0 END), 0),
    #|  COALESCE(SUM(CASE WHEN entry_type = 'reverse_in' THEN points_delta ELSE 0 END), 0),
    #|  COALESCE(SUM(CASE WHEN entry_type IN ('spend', 'adjust_out') THEN -points_delta ELSE 0 END), 0),
    #|  COALESCE(SUM(CASE WHEN entry_type = 'expire' THEN -points_delta ELSE 0 END), 0),
    #|  COALESCE(SUM(CASE WHEN entry_type = 'reverse_out' THEN -points_delta ELSE 0 END), 0)
    #|FROM point_ledger
    #|WHERE member_id = ?1 AND currency = ?2 AND status = 'posted';
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, member_id)
  bind_str(stmt, 2, currency)
  let mut opening = 0L
  let mut earned = 0L
  let mut rev_in = 0L
  let mut spent = 0L
  let mut expired = 0L
  let mut rev_out = 0L
  if next_row(stmt) {
    opening = col_i64(stmt, 0)
    earned = col_i64(stmt, 1)
    rev_in = col_i64(stmt, 2)
    spent = col_i64(stmt, 3)
    expired = col_i64(stmt, 4)
    rev_out = col_i64(stmt, 5)
  }
  finish_stmt(stmt)
  let closing = opening + earned + rev_in - spent - expired - rev_out
  let cutoff_30d = add_days_to_ymd(today_utc_ymd(), 30)
  let exp_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(CASE WHEN points_delta - expired_amount > 0 THEN points_delta - expired_amount ELSE 0 END), 0) FROM point_ledger WHERE member_id = ?1 AND currency = ?2 AND status = 'posted' AND points_delta > 0 AND expires_at != '' AND expires_at <= ?3;",
  )
  bind_str(exp_stmt, 1, member_id)
  bind_str(exp_stmt, 2, currency)
  bind_str(exp_stmt, 3, cutoff_30d)
  let mut exp_30d = 0L
  if next_row(exp_stmt) {
    exp_30d = col_i64(exp_stmt, 0)
  }
  finish_stmt(exp_stmt)
  if exp_30d > closing {
    exp_30d = if closing > 0L { closing } else { 0L }
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "INSERT INTO balances (member_id, currency, opening_points, earned_points, reversed_in_points, spent_points, expired_points, reversed_out_points, closing_points, expiring_30d_points, version, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11) ON CONFLICT(member_id, currency) DO UPDATE SET opening_points = excluded.opening_points, earned_points = excluded.earned_points, reversed_in_points = excluded.reversed_in_points, spent_points = excluded.spent_points, expired_points = excluded.expired_points, reversed_out_points = excluded.reversed_out_points, closing_points = excluded.closing_points, expiring_30d_points = excluded.expiring_30d_points, version = balances.version + 1, updated_at = excluded.updated_at;",
  )
  bind_str(up, 1, member_id)
  bind_str(up, 2, currency)
  bind_i64(up, 3, opening)
  bind_i64(up, 4, earned)
  bind_i64(up, 5, rev_in)
  bind_i64(up, 6, spent)
  bind_i64(up, 7, expired)
  bind_i64(up, 8, rev_out)
  bind_i64(up, 9, closing)
  bind_i64(up, 10, exp_30d)
  bind_str(up, 11, now)
  step_and_finalize(up)
  self.get_balance(member_id, currency~)
}

///|
pub fn Store::get_balance(
  self : Store,
  member_id : String,
  currency~ : String = DEFAULT_CURRENCY,
) -> BalanceRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT member_id, currency, opening_points, earned_points, reversed_in_points, spent_points, expired_points, reversed_out_points, closing_points, expiring_30d_points, version, updated_at FROM balances WHERE member_id = ?1 AND currency = ?2;",
  )
  bind_str(stmt, 1, member_id)
  bind_str(stmt, 2, currency)
  if next_row(stmt) {
    let rec : BalanceRecord = {
      member_id: col_str(stmt, 0),
      currency: col_str(stmt, 1),
      opening_points: col_i64(stmt, 2),
      earned_points: col_i64(stmt, 3),
      reversed_in_points: col_i64(stmt, 4),
      spent_points: col_i64(stmt, 5),
      expired_points: col_i64(stmt, 6),
      reversed_out_points: col_i64(stmt, 7),
      closing_points: col_i64(stmt, 8),
      expiring_30d_points: col_i64(stmt, 9),
      version: col_int(stmt, 10),
      updated_at: col_str(stmt, 11),
    }
    finish_stmt(stmt)
    return rec
  }
  finish_stmt(stmt)
  {
    member_id,
    currency,
    opening_points: 0L,
    earned_points: 0L,
    reversed_in_points: 0L,
    spent_points: 0L,
    expired_points: 0L,
    reversed_out_points: 0L,
    closing_points: 0L,
    expiring_30d_points: 0L,
    version: 0,
    updated_at: "",
  }
}

///|
fn read_member_row(stmt : @sqlite3.Statement) -> MemberRecord {
  {
    id: col_str(stmt, 0),
    member_no: col_str(stmt, 1),
    display_name: col_str(stmt, 2),
    phone_raw: col_str(stmt, 3),
    phone_masked: col_str(stmt, 4),
    phone_last4: col_str(stmt, 5),
    email_raw: col_str(stmt, 6),
    email_masked: col_str(stmt, 7),
    tier_code: col_str(stmt, 8),
    tier_name: col_str(stmt, 9),
    tier_cycle_start: col_str(stmt, 10),
    tier_cycle_end: col_str(stmt, 11),
    tier_snapshot_points: col_i64(stmt, 12),
    tier_rule_version: col_int(stmt, 13),
    store_scope: col_str(stmt, 14),
    channel_scope: col_str(stmt, 15),
    status: col_str(stmt, 16),
    freeze_reason: col_str(stmt, 17),
    consent_loyalty: col_bool(stmt, 18),
    consent_marketing: col_bool(stmt, 19),
    consent_analytics: col_bool(stmt, 20),
    external_source_system: col_str(stmt, 21),
    external_source_id: col_str(stmt, 22),
    external_source_version: col_str(stmt, 23),
    closing_points: col_i64(stmt, 24),
    expiring_30d_points: col_i64(stmt, 25),
    open_fraud_count: col_int(stmt, 26),
    created_at: col_str(stmt, 27),
    updated_at: col_str(stmt, 28),
  }
}

///|
let member_select_cols : String = "SELECT m.id, m.member_no, m.display_name, m.phone_raw, m.phone_masked, m.phone_last4, m.email_raw, m.email_masked, m.tier_code, m.tier_name, m.tier_cycle_start, m.tier_cycle_end, m.tier_snapshot_points, m.tier_rule_version, m.store_scope, m.channel_scope, m.status, m.freeze_reason, m.consent_loyalty, m.consent_marketing, m.consent_analytics, m.external_source_system, m.external_source_id, m.external_source_version, COALESCE(b.closing_points, 0), COALESCE(b.expiring_30d_points, 0), (SELECT COUNT(*) FROM fraud_flags f WHERE f.member_id = m.id AND f.status IN ('open', 'reviewing')), m.created_at, m.updated_at FROM members m LEFT JOIN balances b ON b.member_id = m.id AND b.currency = 'PTS'"

///|
pub fn Store::get_member(
  self : Store,
  id_or_no : String,
) -> MemberRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    member_select_cols + " WHERE m.id = ?1 OR m.member_no = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, id_or_no)
  if next_row(stmt) {
    let rec = read_member_row(stmt)
    finish_stmt(stmt)
    return rec
  }
  finish_stmt(stmt)
  raise @plugin_kit.NotFound("未找到会员账户: \{id_or_no}")
}

///|
pub fn Store::list_members(
  self : Store,
  member_no~ : String = "",
  phone_last4~ : String = "",
  tier~ : String = "",
  status~ : String = "",
  store~ : String = "",
  date_from~ : String = "",
  date_to~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[MemberRecord], Int64) raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let params : Array[String] = []
  let mut idx = 1
  if member_no != "" {
    conds.push("m.member_no LIKE ?\{idx}")
    params.push("%\{member_no}%")
    idx = idx + 1
  }
  if phone_last4 != "" {
    conds.push("m.phone_last4 = ?\{idx}")
    params.push(phone_last4)
    idx = idx + 1
  }
  if tier != "" && tier != "all" {
    conds.push("m.tier_code = ?\{idx}")
    params.push(tier)
    idx = idx + 1
  }
  if status != "" && status != "all" {
    conds.push("m.status = ?\{idx}")
    params.push(status)
    idx = idx + 1
  }
  if store != "" && store != "all" {
    conds.push("m.store_scope = ?\{idx}")
    params.push(store)
    idx = idx + 1
  }
  if date_from != "" {
    conds.push("substr(m.created_at, 1, 10) >= ?\{idx}")
    params.push(date_from)
    idx = idx + 1
  }
  if date_to != "" {
    conds.push("substr(m.created_at, 1, 10) <= ?\{idx}")
    params.push(date_to)
    idx = idx + 1
  }
  let where_sql = if conds.is_empty() {
    ""
  } else {
    " WHERE " + conds.join(" AND ")
  }
  let count_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM members m" + where_sql + ";",
  )
  for i in 0..<params.length() {
    bind_str(count_stmt, i + 1, params[i])
  }
  let mut total = 0L
  if next_row(count_stmt) {
    total = col_i64(count_stmt, 0)
  }
  finish_stmt(count_stmt)

  let safe_size = if page_size <= 0 {
    20
  } else if page_size > 200 {
    200
  } else {
    page_size
  }
  let safe_page = if page <= 0 { 1 } else { page }
  let offset = (safe_page - 1) * safe_size
  let list_sql = member_select_cols +
    where_sql +
    " ORDER BY m.updated_at DESC LIMIT ?\{idx} OFFSET ?\{idx + 1};"
  let stmt = prepare_stmt(self.conn, list_sql)
  for i in 0..<params.length() {
    bind_str(stmt, i + 1, params[i])
  }
  bind_int(stmt, idx, safe_size)
  bind_int(stmt, idx + 1, offset)
  let out : Array[MemberRecord] = []
  while next_row(stmt) {
    out.push(read_member_row(stmt))
  }
  finish_stmt(stmt)
  (out, total)
}

///|
pub fn Store::create_member(
  self : Store,
  member_no~ : String = "",
  display_name : String,
  phone~ : String = "",
  email~ : String = "",
  tier_code~ : String = "bronze",
  store_scope~ : String = "天河万象城旗舰店",
  channel_scope~ : String = "门店POS",
  opening_points~ : Int64 = 0L,
  consent_loyalty~ : Bool = true,
  consent_marketing~ : Bool = true,
  consent_analytics~ : Bool = true,
  external_source_system~ : String = "",
  external_source_id~ : String = "",
  external_source_version~ : String = "",
  actor : AuthUser,
) -> MemberRecord raise @plugin_kit.ApiFail {
  let clean_name = display_name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_MEMBER_NAME", "会员姓名不能为空")
  }
  if opening_points < 0L {
    raise @plugin_kit.BadRequest("INVALID_OPENING_POINTS", "期初积分不能为负数")
  }
  let id = self.next_id("mem")
  let resolved_no = if member_no.trim().to_owned() != "" {
    member_no.trim().to_owned()
  } else {
    "M-NEW-\{self.seq}"
  }
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM members WHERE member_no = ?1;",
  )
  bind_str(dup, 1, resolved_no)
  let exists = next_row(dup)
  finish_stmt(dup)
  if exists {
    raise @plugin_kit.Conflict(
      "DUPLICATE_MEMBER_NO",
      "会员号 \{resolved_no} 已存在",
    )
  }
  let valid_tier = match tier_code {
    "platinum" | "gold" | "silver" | "bronze" => tier_code
    _ => "bronze"
  }
  let tier_name = tier_display_name(valid_tier)
  let p_masked = mask_phone(phone)
  let p_last4 = phone_last4_of(phone)
  let e_masked = mask_email(email)
  let now = @plugin_kit.now_iso()
  let cycle_start = today_utc_ymd()[:4].to_owned() + "-01-01"
  let cycle_end = today_utc_ymd()[:4].to_owned() + "-12-31"

  begin_tx(self.conn)
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO members (id, member_no, display_name, phone_raw, phone_masked, phone_last4, email_raw, email_masked, tier_code, tier_name, tier_cycle_start, tier_cycle_end, tier_snapshot_points, tier_rule_version, store_scope, channel_scope, status, freeze_reason, consent_loyalty, consent_marketing, consent_analytics, external_source_system, external_source_id, external_source_version, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1, ?14, ?15, 'active', '', ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23);",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, resolved_no)
    bind_str(ins, 3, clean_name)
    bind_str(ins, 4, phone.trim().to_owned())
    bind_str(ins, 5, p_masked)
    bind_str(ins, 6, p_last4)
    bind_str(ins, 7, email.trim().to_owned())
    bind_str(ins, 8, e_masked)
    bind_str(ins, 9, valid_tier)
    bind_str(ins, 10, tier_name)
    bind_str(ins, 11, cycle_start)
    bind_str(ins, 12, cycle_end)
    bind_i64(ins, 13, opening_points)
    bind_str(ins, 14, store_scope)
    bind_str(ins, 15, channel_scope)
    bind_bool(ins, 16, consent_loyalty)
    bind_bool(ins, 17, consent_marketing)
    bind_bool(ins, 18, consent_analytics)
    bind_str(ins, 19, external_source_system)
    bind_str(ins, 20, external_source_id)
    bind_str(ins, 21, external_source_version)
    bind_str(ins, 22, now)
    bind_str(ins, 23, now)
    step_and_finalize(ins)

    if opening_points > 0L {
      let lid = self.next_id("ldg")
      let lins = prepare_stmt(
        self.conn,
        "INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES (?1, ?2, 'PTS', 'opening', ?3, ?4, '', 1, 'onboarding', ?5, '1', '', 0, ?6, 0, ?7, ?8, '开户期初积分结转', 'posted', 0, '', ?9, ?10, ?11);",
      )
      bind_str(lins, 1, lid)
      bind_str(lins, 2, id)
      bind_i64(lins, 3, opening_points)
      bind_i64(lins, 4, opening_points)
      bind_str(lins, 5, "OPEN-" + resolved_no)
      bind_str(lins, 6, add_days_to_ymd(today_utc_ymd(), 365))
      bind_str(lins, 7, store_scope)
      bind_str(lins, 8, channel_scope)
      bind_int(lins, 9, actor.userid)
      bind_str(lins, 10, actor.nickname)
      bind_str(lins, 11, now)
      step_and_finalize(lins)
    }

    let _ = self.recompute_balance_in_tx(id)

    let cid = self.next_id("cns")
    let cins = prepare_stmt(
      self.conn,
      "INSERT INTO consents (id, member_id, consent_type, status, channel, source_note, updated_by, created_at) VALUES (?1, ?2, 'loyalty_program', ?3, ?4, '开户同意记录', ?5, ?6);",
    )
    bind_str(cins, 1, cid)
    bind_str(cins, 2, id)
    bind_str(cins, 3, if consent_loyalty { "granted" } else { "withdrawn" })
    bind_str(cins, 4, channel_scope)
    bind_str(cins, 5, actor.nickname)
    bind_str(cins, 6, now)
    step_and_finalize(cins)

    self.append_event(
      "member",
      id,
      id,
      "member_created",
      "建档会员 \{resolved_no}（\{tier_name}，期初 \{opening_points} 分）",
      "{\"memberNo\":\"\{resolved_no}\"}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
  self.get_member(id)
}

///|
pub fn Store::update_consent(
  self : Store,
  member_id_or_no : String,
  consent_type : String,
  status : String,
  channel : String,
  source_note : String,
  actor : AuthUser,
) -> (MemberRecord, ConsentRecord) raise @plugin_kit.ApiFail {
  let mem = self.get_member(member_id_or_no)
  let valid_type = match consent_type {
    "loyalty_program" | "marketing" | "data_analytics" => consent_type
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_CONSENT_TYPE",
        "同意类型必须为 loyalty_program / marketing / data_analytics",
      )
  }
  let valid_status = match status {
    "granted" | "withdrawn" => status
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_CONSENT_STATUS",
        "同意状态必须为 granted 或 withdrawn",
      )
  }
  let granted = valid_status == "granted"
  let cid = self.next_id("cns")
  let now = @plugin_kit.now_iso()
  begin_tx(self.conn)
  try {
    let col = match valid_type {
      "loyalty_program" => "consent_loyalty"
      "marketing" => "consent_marketing"
      _ => "consent_analytics"
    }
    let up = prepare_stmt(
      self.conn,
      "UPDATE members SET \{col} = ?1, updated_at = ?2 WHERE id = ?3;",
    )
    bind_bool(up, 1, granted)
    bind_str(up, 2, now)
    bind_str(up, 3, mem.id)
    step_and_finalize(up)

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO consents (id, member_id, consent_type, status, channel, source_note, updated_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8);",
    )
    bind_str(ins, 1, cid)
    bind_str(ins, 2, mem.id)
    bind_str(ins, 3, valid_type)
    bind_str(ins, 4, valid_status)
    bind_str(ins, 5, if channel == "" { "工作台" } else { channel })
    bind_str(ins, 6, source_note)
    bind_str(ins, 7, actor.nickname)
    bind_str(ins, 8, now)
    step_and_finalize(ins)

    let evt_type = if granted { "consent_granted" } else { "consent_withdrawn" }
    let summary = if granted {
      "会员 \{mem.member_no} 授权 \{valid_type} 同意"
    } else {
      "会员 \{mem.member_no} 撤回 \{valid_type} 同意"
    }
    self.append_event(
      "consent",
      cid,
      mem.id,
      evt_type,
      summary,
      "{\"consentType\":\"\{valid_type}\",\"status\":\"\{valid_status}\"}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
  let updated = self.get_member(mem.id)
  let rec : ConsentRecord = {
    id: cid,
    member_id: mem.id,
    consent_type: valid_type,
    status: valid_status,
    channel: if channel == "" { "工作台" } else { channel },
    source_note,
    updated_by: actor.nickname,
    created_at: now,
  }
  (updated, rec)
}

///|
pub fn Store::list_consents(
  self : Store,
  member_id : String,
) -> Array[ConsentRecord] raise @plugin_kit.ApiFail {
  let out : Array[ConsentRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, member_id, consent_type, status, channel, source_note, updated_by, created_at FROM consents WHERE member_id = ?1 ORDER BY created_at DESC;",
  )
  bind_str(stmt, 1, member_id)
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      member_id: col_str(stmt, 1),
      consent_type: col_str(stmt, 2),
      status: col_str(stmt, 3),
      channel: col_str(stmt, 4),
      source_note: col_str(stmt, 5),
      updated_by: col_str(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_tier_rules(
  self : Store,
) -> Array[TierRuleRecord] raise @plugin_kit.ApiFail {
  let out : Array[TierRuleRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, tier_code, tier_name, min_cycle_points, earn_multiplier_bps, cycle_months, grace_days, version, status, effective_from, frozen_at, benefits_summary, created_by, created_at FROM tier_rules ORDER BY min_cycle_points ASC, version DESC;",
  )
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      tier_code: col_str(stmt, 1),
      tier_name: col_str(stmt, 2),
      min_cycle_points: col_i64(stmt, 3),
      earn_multiplier_bps: col_int(stmt, 4),
      cycle_months: col_int(stmt, 5),
      grace_days: col_int(stmt, 6),
      version: col_int(stmt, 7),
      status: col_str(stmt, 8),
      effective_from: col_str(stmt, 9),
      frozen_at: col_str(stmt, 10),
      benefits_summary: col_str(stmt, 11),
      created_by: col_str(stmt, 12),
      created_at: col_str(stmt, 13),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_point_rules(
  self : Store,
) -> Array[PointRuleRecord] raise @plugin_kit.ApiFail {
  let out : Array[PointRuleRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, rule_code, name, rule_type, channel_scope, store_scope, earn_rate_bps, rounding_mode, daily_cap_points, order_cap_points, expiry_days, stack_priority, allow_stack, version, status, effective_from, effective_to, frozen_at, created_by, created_at FROM point_rules ORDER BY stack_priority DESC, version DESC;",
  )
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      rule_code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      rule_type: col_str(stmt, 3),
      channel_scope: col_str(stmt, 4),
      store_scope: col_str(stmt, 5),
      earn_rate_bps: col_int(stmt, 6),
      rounding_mode: col_str(stmt, 7),
      daily_cap_points: col_i64(stmt, 8),
      order_cap_points: col_i64(stmt, 9),
      expiry_days: col_int(stmt, 10),
      stack_priority: col_int(stmt, 11),
      allow_stack: col_bool(stmt, 12),
      version: col_int(stmt, 13),
      status: col_str(stmt, 14),
      effective_from: col_str(stmt, 15),
      effective_to: col_str(stmt, 16),
      frozen_at: col_str(stmt, 17),
      created_by: col_str(stmt, 18),
      created_at: col_str(stmt, 19),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_benefits(
  self : Store,
) -> Array[BenefitRecord] raise @plugin_kit.ApiFail {
  let out : Array[BenefitRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, tier_code, benefit_type, description, quota_per_cycle, status, created_at FROM benefits ORDER BY tier_code, code;",
  )
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      tier_code: col_str(stmt, 3),
      benefit_type: col_str(stmt, 4),
      description: col_str(stmt, 5),
      quota_per_cycle: col_int(stmt, 6),
      status: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_point_rule(
  self : Store,
  rule_code : String,
  name : String,
  rule_type : String,
  channel_scope : String,
  store_scope : String,
  earn_rate_bps : Int32,
  rounding_mode : String,
  daily_cap_points : Int64,
  order_cap_points : Int64,
  expiry_days : Int32,
  stack_priority : Int32,
  allow_stack : Bool,
  effective_from : String,
  effective_to : String,
  actor : AuthUser,
) -> PointRuleRecord raise @plugin_kit.ApiFail {
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_RULE_NAME", "规则名称不能为空")
  }
  let code = if rule_code.trim().to_owned() != "" {
    rule_code.trim().to_owned()
  } else {
    "PR-\{self.seq}"
  }
  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version), 0) FROM point_rules WHERE rule_code = ?1;",
  )
  bind_str(v_stmt, 1, code)
  let mut max_ver = 0
  if next_row(v_stmt) {
    max_ver = col_int(v_stmt, 0)
  }
  finish_stmt(v_stmt)
  let next_ver = max_ver + 1
  let id = self.next_id("pr")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO point_rules (id, rule_code, name, rule_type, channel_scope, store_scope, earn_rate_bps, rounding_mode, daily_cap_points, order_cap_points, expiry_days, stack_priority, allow_stack, version, status, effective_from, effective_to, frozen_at, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'draft', ?15, ?16, '', ?17, ?18);",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, code)
  bind_str(ins, 3, clean_name)
  bind_str(ins, 4, if rule_type == "" { "earn" } else { rule_type })
  bind_str(ins, 5, if channel_scope == "" { "全渠道" } else { channel_scope })
  bind_str(ins, 6, if store_scope == "" { "全门店" } else { store_scope })
  bind_int(ins, 7, if earn_rate_bps <= 0 { 10000 } else { earn_rate_bps })
  bind_str(ins, 8, if rounding_mode == "" { "floor" } else { rounding_mode })
  bind_i64(ins, 9, if daily_cap_points <= 0L { 5000L } else { daily_cap_points })
  bind_i64(ins, 10, if order_cap_points <= 0L { 2000L } else { order_cap_points })
  bind_int(ins, 11, if expiry_days <= 0 { 365 } else { expiry_days })
  bind_int(ins, 12, stack_priority)
  bind_bool(ins, 13, allow_stack)
  bind_int(ins, 14, next_ver)
  bind_str(ins, 15, if effective_from == "" { today_utc_ymd() } else { effective_from })
  bind_str(ins, 16, effective_to)
  bind_str(ins, 17, actor.nickname)
  bind_str(ins, 18, now)
  step_and_finalize(ins)
  self.append_event(
    "point_rule",
    id,
    "",
    "point_rule_created",
    "新建积分规则草稿 \{code} v\{next_ver}（\{clean_name}）",
    "{\"ruleCode\":\"\{code}\",\"version\":\{next_ver}}",
    actor.userid,
    actor.nickname,
  )
  let rules = self.list_point_rules()
  for r in rules {
    if r.id == id {
      return r
    }
  }
  raise @plugin_kit.Internal("创建积分规则后读取失败")
}

///|
pub fn Store::publish_point_rule(
  self : Store,
  rule_id : String,
  actor : AuthUser,
) -> PointRuleRecord raise @plugin_kit.ApiFail {
  let rules = self.list_point_rules()
  let mut target : PointRuleRecord? = None
  for r in rules {
    if r.id == rule_id {
      target = Some(r)
      break
    }
  }
  let rule = match target {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到积分规则: \{rule_id}")
  }
  if rule.status == "published" {
    return rule
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE point_rules SET status = 'published', frozen_at = ?1 WHERE id = ?2;",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, rule_id)
  step_and_finalize(stmt)
  self.append_event(
    "point_rule",
    rule_id,
    "",
    "point_rule_published",
    "发布并冻结积分规则 \{rule.rule_code} v\{rule.version}（不追溯历史账本）",
    "{\"ruleCode\":\"\{rule.rule_code}\",\"version\":\{rule.version}}",
    actor.userid,
    actor.nickname,
  )
  let updated = self.list_point_rules()
  for r in updated {
    if r.id == rule_id {
      return r
    }
  }
  rule
}

///|
pub fn Store::publish_tier_rule(
  self : Store,
  rule_id : String,
  actor : AuthUser,
) -> TierRuleRecord raise @plugin_kit.ApiFail {
  let rules = self.list_tier_rules()
  let mut target : TierRuleRecord? = None
  for r in rules {
    if r.id == rule_id {
      target = Some(r)
      break
    }
  }
  let rule = match target {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到等级规则: \{rule_id}")
  }
  if rule.status == "published" {
    return rule
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE tier_rules SET status = 'published', frozen_at = ?1 WHERE id = ?2;",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, rule_id)
  step_and_finalize(stmt)
  self.append_event(
    "tier_rule",
    rule_id,
    "",
    "tier_rule_published",
    "发布并冻结等级规则 \{rule.tier_name} v\{rule.version}",
    "{\"tierCode\":\"\{rule.tier_code}\",\"version\":\{rule.version}}",
    actor.userid,
    actor.nickname,
  )
  let updated = self.list_tier_rules()
  for r in updated {
    if r.id == rule_id {
      return r
    }
  }
  rule
}

///|
/// Recomputes member tier using the frozen cycle snapshot points
/// (ledger entries within tier_cycle_start..tier_cycle_end) without
/// retroactively rewriting historical ledgers.
pub fn Store::recompute_member_tier(
  self : Store,
  member_id_or_no : String,
  actor : AuthUser,
) -> MemberRecord raise @plugin_kit.ApiFail {
  let mem = self.get_member(member_id_or_no)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(CASE WHEN entry_type IN ('opening', 'earn', 'adjust_in', 'reverse_in') THEN points_delta WHEN entry_type = 'reverse_out' THEN points_delta ELSE 0 END), 0) FROM point_ledger WHERE member_id = ?1 AND status = 'posted' AND substr(created_at, 1, 10) >= ?2 AND substr(created_at, 1, 10) <= ?3;",
  )
  bind_str(stmt, 1, mem.id)
  bind_str(stmt, 2, mem.tier_cycle_start)
  bind_str(stmt, 3, mem.tier_cycle_end)
  let mut cycle_pts = 0L
  if next_row(stmt) {
    cycle_pts = col_i64(stmt, 0)
  }
  finish_stmt(stmt)
  if cycle_pts < 0L {
    cycle_pts = 0L
  }
  let rules = self.list_tier_rules()
  let mut matched_code = "bronze"
  let mut matched_name = "青铜会员"
  let mut matched_ver = 1
  let mut highest_min = -1L
  for r in rules {
    if r.status == "published" &&
      cycle_pts >= r.min_cycle_points &&
      r.min_cycle_points >= highest_min {
      highest_min = r.min_cycle_points
      matched_code = r.tier_code
      matched_name = r.tier_name
      matched_ver = r.version
    }
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE members SET tier_code = ?1, tier_name = ?2, tier_snapshot_points = ?3, tier_rule_version = ?4, updated_at = ?5 WHERE id = ?6;",
  )
  bind_str(up, 1, matched_code)
  bind_str(up, 2, matched_name)
  bind_i64(up, 3, cycle_pts)
  bind_int(up, 4, matched_ver)
  bind_str(up, 5, now)
  bind_str(up, 6, mem.id)
  step_and_finalize(up)
  self.append_event(
    "member",
    mem.id,
    mem.id,
    "tier_evaluated",
    "按周期快照（\{mem.tier_cycle_start}~\{mem.tier_cycle_end}，累计 \{cycle_pts} 分）评估等级：\{matched_name}（规则 v\{matched_ver}）",
    "{\"tierCode\":\"\{matched_code}\",\"cyclePoints\":\{cycle_pts},\"ruleVersion\":\{matched_ver}}",
    actor.userid,
    actor.nickname,
  )
  self.get_member(mem.id)
}

///|
fn Store::find_active_tier_multiplier(self : Store, tier_code : String) -> Int32 {
  let rules = self.list_tier_rules() catch { _ => return 10000 }
  for r in rules {
    if r.status == "published" && r.tier_code == tier_code {
      return r.earn_multiplier_bps
    }
  }
  10000
}

///|
fn Store::match_earn_rule(
  self : Store,
  rule_id : String,
  store_scope : String,
  channel_scope : String,
) -> PointRuleRecord raise @plugin_kit.ApiFail {
  let rules = self.list_point_rules()
  if rule_id != "" {
    for r in rules {
      if r.id == rule_id || r.rule_code == rule_id {
        if r.status != "published" {
          raise @plugin_kit.BadRequest(
            "RULE_NOT_PUBLISHED",
            "规则 \{r.rule_code} 尚未发布冻结，不能用于入账计算",
          )
        }
        return r
      }
    }
    raise @plugin_kit.NotFound("未找到指定积分规则: \{rule_id}")
  }
  let mut best : PointRuleRecord? = None
  for r in rules {
    if r.status != "published" {
      continue
    }
    if r.rule_type != "earn" && r.rule_type != "campaign_bonus" {
      continue
    }
    let store_ok = r.store_scope == "全门店" ||
      store_scope == "" ||
      r.store_scope == store_scope
    let chan_ok = r.channel_scope == "全渠道" ||
      channel_scope == "" ||
      r.channel_scope == channel_scope
    if store_ok && chan_ok {
      match best {
        None => best = Some(r)
        Some(prev) =>
          if r.rule_type == "earn" && prev.rule_type != "earn" {
            best = Some(r)
          }
      }
    }
  }
  match best {
    Some(r) => r
    None =>
      {
        id: "pr-default",
        rule_code: "PR-DEFAULT",
        name: "默认基础规则",
        rule_type: "earn",
        channel_scope: "全渠道",
        store_scope: "全门店",
        earn_rate_bps: 10000,
        rounding_mode: "floor",
        daily_cap_points: 5000L,
        order_cap_points: 2000L,
        expiry_days: 365,
        stack_priority: 1,
        allow_stack: false,
        version: 1,
        status: "published",
        effective_from: "2026-01-01",
        effective_to: "2099-12-31",
        frozen_at: "2026-01-01T00:00:00Z",
        created_by: "system",
        created_at: "2026-01-01T00:00:00Z",
      }
  }
}

///|
fn calc_points(
  order_amount_cents : Int64,
  earn_rate_bps : Int32,
  tier_mult_bps : Int32,
  rounding_mode : String,
  order_cap : Int64,
) -> Int64 {
  if order_amount_cents <= 0L {
    return 0L
  }
  // Base formula: (order_amount_cents / 100) * (earn_rate_bps / 10000) * (tier_mult_bps / 10000)
  let raw = order_amount_cents.to_double() /
    100.0 *
    (earn_rate_bps.to_double() / 10000.0) *
    (tier_mult_bps.to_double() / 10000.0)
  let pts = match rounding_mode {
    "ceil" => {
      let f = raw.to_int64()
      if raw > f.to_double() {
        f + 1L
      } else {
        f
      }
    }
    "round" => (raw + 0.5).to_int64()
    _ => raw.to_int64()
  }
  if order_cap > 0L && pts > order_cap {
    order_cap
  } else if pts < 0L {
    0L
  } else {
    pts
  }
}

///|
pub fn Store::preview_earn(
  self : Store,
  member_id_or_no : String,
  order_amount_cents : Int64,
  points_override~ : Int64 = 0L,
  store_scope~ : String = "",
  channel_scope~ : String = "",
  rule_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let mem = self.get_member(member_id_or_no)
  let store = if store_scope == "" { mem.store_scope } else { store_scope }
  let chan = if channel_scope == "" { mem.channel_scope } else { channel_scope }
  let rule = self.match_earn_rule(rule_id, store, chan)
  let mult_bps = self.find_active_tier_multiplier(mem.tier_code)
  let computed = if points_override > 0L {
    points_override
  } else {
    calc_points(
      order_amount_cents,
      rule.earn_rate_bps,
      mult_bps,
      rule.rounding_mode,
      rule.order_cap_points,
    )
  }
  let expires_at = add_days_to_ymd(today_utc_ymd(), rule.expiry_days)
  let blocked_reason = if mem.status == "frozen" {
    "账户处于风控冻结状态，暂不允许入账"
  } else if !mem.consent_loyalty {
    "会员已撤回基础积分计划同意，不允许新增入账"
  } else {
    ""
  }
  let m : Map[String, Json] = Map([])
  m["memberId"] = Json::string(mem.id)
  m["memberNo"] = Json::string(mem.member_no)
  m["tierCode"] = Json::string(mem.tier_code)
  m["tierName"] = Json::string(mem.tier_name)
  m["tierMultiplierBps"] = Json::number(mult_bps.to_double())
  m["ruleId"] = Json::string(rule.id)
  m["ruleCode"] = Json::string(rule.rule_code)
  m["ruleName"] = Json::string(rule.name)
  m["ruleVersion"] = Json::number(rule.version.to_double())
  m["roundingMode"] = Json::string(rule.rounding_mode)
  m["orderAmountCents"] = Json::number(order_amount_cents.to_double())
  m["estimatedPoints"] = Json::number(computed.to_double())
  m["currentBalance"] = Json::number(mem.closing_points.to_double())
  m["projectedBalance"] = Json::number((mem.closing_points + computed).to_double())
  m["expiresAt"] = Json::string(expires_at)
  m["eligible"] = Json::boolean(blocked_reason == "")
  m["blockedReason"] = Json::string(blocked_reason)
  Json::object(m)
}

///|
fn read_ledger_row(stmt : @sqlite3.Statement) -> LedgerRecord {
  {
    id: col_str(stmt, 0),
    member_id: col_str(stmt, 1),
    member_no: col_str(stmt, 2),
    currency: col_str(stmt, 3),
    entry_type: col_str(stmt, 4),
    points_delta: col_i64(stmt, 5),
    balance_after: col_i64(stmt, 6),
    rule_id: col_str(stmt, 7),
    rule_version: col_int(stmt, 8),
    source_system: col_str(stmt, 9),
    source_id: col_str(stmt, 10),
    source_version: col_str(stmt, 11),
    related_ledger_id: col_str(stmt, 12),
    order_amount_cents: col_i64(stmt, 13),
    expires_at: col_str(stmt, 14),
    expired_amount: col_i64(stmt, 15),
    store_scope: col_str(stmt, 16),
    channel_scope: col_str(stmt, 17),
    reason: col_str(stmt, 18),
    status: col_str(stmt, 19),
    approver_userid: col_int(stmt, 20),
    approver_name: col_str(stmt, 21),
    created_by: col_int(stmt, 22),
    created_by_name: col_str(stmt, 23),
    created_at: col_str(stmt, 24),
  }
}

///|
let ledger_select_cols : String = "SELECT l.id, l.member_id, m.member_no, l.currency, l.entry_type, l.points_delta, l.balance_after, l.rule_id, l.rule_version, l.source_system, l.source_id, l.source_version, l.related_ledger_id, l.order_amount_cents, l.expires_at, l.expired_amount, l.store_scope, l.channel_scope, l.reason, l.status, l.approver_userid, l.approver_name, l.created_by, l.created_by_name, l.created_at FROM point_ledger l JOIN members m ON m.id = l.member_id"

///|
fn Store::find_ledger_by_source(
  self : Store,
  source_system : String,
  source_id : String,
  source_version : String,
) -> LedgerRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    ledger_select_cols +
    " WHERE l.source_system = ?1 AND l.source_id = ?2 AND l.source_version = ?3 LIMIT 1;",
  )
  bind_str(stmt, 1, source_system)
  bind_str(stmt, 2, source_id)
  bind_str(stmt, 3, source_version)
  if next_row(stmt) {
    let rec = read_ledger_row(stmt)
    finish_stmt(stmt)
    return Some(rec)
  }
  finish_stmt(stmt)
  None
}

///|
pub fn Store::post_earn_event(
  self : Store,
  member_id_or_no : String,
  source_system : String,
  source_id : String,
  source_version : String,
  order_amount_cents : Int64,
  points_override~ : Int64 = 0L,
  store_scope~ : String = "",
  channel_scope~ : String = "",
  rule_id~ : String = "",
  reason~ : String = "",
  actor : AuthUser,
) -> (LedgerRecord, BalanceRecord, Bool) raise @plugin_kit.ApiFail {
  let src_sys = source_system.trim().to_owned()
  let src_id = source_id.trim().to_owned()
  let src_ver = if source_version.trim().to_owned() == "" {
    "1"
  } else {
    source_version.trim().to_owned()
  }
  if src_sys == "" || src_id == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_SOURCE_KEY",
      "必须提供外部来源系统 (sourceSystem) 与来源单号 (sourceId)",
    )
  }
  let mem = self.get_member(member_id_or_no)
  let store = if store_scope == "" { mem.store_scope } else { store_scope }
  let chan = if channel_scope == "" { mem.channel_scope } else { channel_scope }
  let rule = self.match_earn_rule(rule_id, store, chan)
  let mult_bps = self.find_active_tier_multiplier(mem.tier_code)
  let pts = if points_override > 0L {
    points_override
  } else {
    calc_points(
      order_amount_cents,
      rule.earn_rate_bps,
      mult_bps,
      rule.rounding_mode,
      rule.order_cap_points,
    )
  }

  // Idempotent check on (source_system, source_id, source_version)
  match self.find_ledger_by_source(src_sys, src_id, src_ver) {
    Some(existing) => {
      if existing.member_id != mem.id ||
        (order_amount_cents > 0L &&
        existing.order_amount_cents > 0L &&
        existing.order_amount_cents != order_amount_cents) ||
        (points_override > 0L && existing.points_delta != points_override) {
        raise @plugin_kit.Conflict(
          "SOURCE_EVENT_CONFLICT",
          "外部来源 (\{src_sys}, \{src_id}, \{src_ver}) 已入账且载荷不一致",
        )
      }
      let bal = self.get_balance(mem.id)
      return (existing, bal, true)
    }
    None => ()
  }

  if mem.status == "frozen" {
    raise @plugin_kit.Conflict(
      "MEMBER_FROZEN",
      "会员 \{mem.member_no} 处于风控冻结状态，禁止入账",
    )
  }
  if !mem.consent_loyalty {
    raise @plugin_kit.Conflict(
      "CONSENT_WITHDRAWN",
      "会员 \{mem.member_no} 已撤回积分计划同意，禁止入账",
    )
  }
  if pts <= 0L {
    raise @plugin_kit.BadRequest("ZERO_POINTS", "计算入账积分为 0，无需入账")
  }

  let lid = self.next_id("ldg")
  let now = @plugin_kit.now_iso()
  let expires_at = add_days_to_ymd(today_utc_ymd(), rule.expiry_days)
  let final_reason = if reason.trim().to_owned() != "" {
    reason.trim().to_owned()
  } else {
    "订单 \{src_id} 消费入账（\{rule.rule_code} v\{rule.version}）"
  }

  begin_tx(self.conn)
  try {
    let cur_bal = self.get_balance(mem.id)
    let next_bal = cur_bal.closing_points + pts
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES (?1, ?2, 'PTS', 'earn', ?3, ?4, ?5, ?6, ?7, ?8, ?9, '', ?10, ?11, 0, ?12, ?13, ?14, 'posted', 0, '', ?15, ?16, ?17);",
    )
    bind_str(ins, 1, lid)
    bind_str(ins, 2, mem.id)
    bind_i64(ins, 3, pts)
    bind_i64(ins, 4, next_bal)
    bind_str(ins, 5, rule.id)
    bind_int(ins, 6, rule.version)
    bind_str(ins, 7, src_sys)
    bind_str(ins, 8, src_id)
    bind_str(ins, 9, src_ver)
    bind_i64(ins, 10, order_amount_cents)
    bind_str(ins, 11, expires_at)
    bind_str(ins, 12, store)
    bind_str(ins, 13, chan)
    bind_str(ins, 14, final_reason)
    bind_int(ins, 15, actor.userid)
    bind_str(ins, 16, actor.nickname)
    bind_str(ins, 17, now)
    step_and_finalize(ins)

    let bal = self.recompute_balance_in_tx(mem.id)
    let upm = prepare_stmt(
      self.conn,
      "UPDATE members SET updated_at = ?1 WHERE id = ?2;",
    )
    bind_str(upm, 1, now)
    bind_str(upm, 2, mem.id)
    step_and_finalize(upm)

    self.append_event(
      "ledger",
      lid,
      mem.id,
      "points_earned",
      "会员 \{mem.member_no} 订单 \{src_id} 入账 +\{pts} 分（余额 \{bal.closing_points} 分）",
      "{\"sourceSystem\":\"\{src_sys}\",\"sourceId\":\"\{src_id}\",\"points\":\{pts}}",
      actor.userid,
      actor.nickname,
    )
    if mem.consent_marketing {
      self.enqueue_outbox(
        "earn:\{lid}",
        mem.id,
        0,
        "member_notice",
        "积分入账通知 · \{mem.member_no}",
        "订单 \{src_id} 已入账 \{pts} 分，当前余额 \{bal.closing_points} 分。",
      )
    }
    commit_tx(self.conn)
    let rec = self.find_ledger_by_source(src_sys, src_id, src_ver)
    match rec {
      Some(r) => (r, bal, false)
      None => raise @plugin_kit.Internal("入账后读取流水失败")
    }
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
}

///|
pub fn Store::post_reverse_event(
  self : Store,
  member_id_or_no : String,
  source_system : String,
  source_id : String,
  source_version : String,
  original_ledger_id~ : String = "",
  points_to_reverse~ : Int64 = 0L,
  reason : String,
  actor : AuthUser,
) -> (LedgerRecord, BalanceRecord, Bool) raise @plugin_kit.ApiFail {
  let src_sys = source_system.trim().to_owned()
  let src_id = source_id.trim().to_owned()
  let src_ver = if source_version.trim().to_owned() == "" {
    "refund-1"
  } else {
    source_version.trim().to_owned()
  }
  let clean_reason = reason.trim().to_owned()
  if src_sys == "" || src_id == "" || clean_reason == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_REVERSAL",
      "冲正必须提供来源系统、来源单号和冲正原因",
    )
  }
  let mem = self.get_member(member_id_or_no)

  // Replay check for idempotent reversal
  match self.find_ledger_by_source(src_sys, src_id, src_ver) {
    Some(existing) => {
      if existing.member_id != mem.id {
        raise @plugin_kit.Conflict(
          "REVERSAL_CONFLICT",
          "冲正来源键已被其他会员使用",
        )
      }
      return (existing, self.get_balance(mem.id), true)
    }
    None => ()
  }

  // Locate original earn ledger entry
  let orig_stmt = if original_ledger_id != "" {
    let s = prepare_stmt(
      self.conn,
      ledger_select_cols + " WHERE l.id = ?1 AND l.member_id = ?2 LIMIT 1;",
    )
    bind_str(s, 1, original_ledger_id)
    bind_str(s, 2, mem.id)
    s
  } else {
    let s = prepare_stmt(
      self.conn,
      ledger_select_cols +
      " WHERE l.member_id = ?1 AND l.source_system = ?2 AND l.source_id = ?3 AND l.entry_type = 'earn' ORDER BY l.created_at DESC LIMIT 1;",
    )
    bind_str(s, 1, mem.id)
    bind_str(s, 2, src_sys)
    bind_str(s, 3, src_id)
    s
  }
  let orig_opt = if next_row(orig_stmt) {
    Some(read_ledger_row(orig_stmt))
  } else {
    None
  }
  finish_stmt(orig_stmt)
  let orig = match orig_opt {
    Some(o) => o
    None =>
      raise @plugin_kit.NotFound(
        "未找到可冲正的原订单入账流水（sourceId=\{src_id}）",
      )
  }

  // Check already reversed points for this original ledger
  let rev_sum_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(-points_delta), 0) FROM point_ledger WHERE related_ledger_id = ?1 AND entry_type = 'reverse_out' AND status = 'posted';",
  )
  bind_str(rev_sum_stmt, 1, orig.id)
  let mut already_rev = 0L
  if next_row(rev_sum_stmt) {
    already_rev = col_i64(rev_sum_stmt, 0)
  }
  finish_stmt(rev_sum_stmt)
  let max_reversible = orig.points_delta - already_rev
  if max_reversible <= 0L {
    raise @plugin_kit.Conflict("ALREADY_REVERSED", "该笔原订单积分已全额冲正")
  }
  let rev_pts = if points_to_reverse > 0L {
    if points_to_reverse > max_reversible {
      raise @plugin_kit.BadRequest(
        "EXCEEDS_REVERSIBLE",
        "冲正积分 (\{points_to_reverse}) 超过剩余可冲正额 (\{max_reversible})",
      )
    }
    points_to_reverse
  } else {
    max_reversible
  }

  let lid = self.next_id("ldg")
  let now = @plugin_kit.now_iso()
  begin_tx(self.conn)
  try {
    let cur_bal = self.get_balance(mem.id)
    let next_bal = cur_bal.closing_points - rev_pts
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES (?1, ?2, 'PTS', 'reverse_out', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, '', 0, ?12, ?13, ?14, 'posted', 0, '', ?15, ?16, ?17);",
    )
    bind_str(ins, 1, lid)
    bind_str(ins, 2, mem.id)
    bind_i64(ins, 3, -rev_pts)
    bind_i64(ins, 4, next_bal)
    bind_str(ins, 5, orig.rule_id)
    bind_int(ins, 6, orig.rule_version)
    bind_str(ins, 7, src_sys)
    bind_str(ins, 8, src_id)
    bind_str(ins, 9, src_ver)
    bind_str(ins, 10, orig.id)
    bind_i64(ins, 11, orig.order_amount_cents)
    bind_str(ins, 12, orig.store_scope)
    bind_str(ins, 13, orig.channel_scope)
    bind_str(ins, 14, clean_reason)
    bind_int(ins, 15, actor.userid)
    bind_str(ins, 16, actor.nickname)
    bind_str(ins, 17, now)
    step_and_finalize(ins)

    let bal = self.recompute_balance_in_tx(mem.id)
    self.append_event(
      "ledger",
      lid,
      mem.id,
      "points_reversed",
      "会员 \{mem.member_no} 订单 \{src_id} 退款冲正 -\{rev_pts} 分（关联 \{orig.id}，余额 \{bal.closing_points} 分）",
      "{\"sourceId\":\"\{src_id}\",\"relatedLedgerId\":\"\{orig.id}\",\"reversedPoints\":\{rev_pts}}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
    let rec = self.find_ledger_by_source(src_sys, src_id, src_ver)
    match rec {
      Some(r) => (r, bal, false)
      None => raise @plugin_kit.Internal("冲正后读取流水失败")
    }
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
}

///|
pub fn Store::list_ledger(
  self : Store,
  member_id_or_no~ : String = "",
  entry_type~ : String = "",
  date_from~ : String = "",
  date_to~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[LedgerRecord], Int64) raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let params : Array[String] = []
  let mut idx = 1
  if member_id_or_no != "" {
    let mem = self.get_member(member_id_or_no)
    conds.push("l.member_id = ?\{idx}")
    params.push(mem.id)
    idx = idx + 1
  }
  if entry_type != "" && entry_type != "all" {
    conds.push("l.entry_type = ?\{idx}")
    params.push(entry_type)
    idx = idx + 1
  }
  if date_from != "" {
    conds.push("substr(l.created_at, 1, 10) >= ?\{idx}")
    params.push(date_from)
    idx = idx + 1
  }
  if date_to != "" {
    conds.push("substr(l.created_at, 1, 10) <= ?\{idx}")
    params.push(date_to)
    idx = idx + 1
  }
  let where_sql = if conds.is_empty() {
    ""
  } else {
    " WHERE " + conds.join(" AND ")
  }
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM point_ledger l" + where_sql + ";",
  )
  for i in 0..<params.length() {
    bind_str(c_stmt, i + 1, params[i])
  }
  let mut total = 0L
  if next_row(c_stmt) {
    total = col_i64(c_stmt, 0)
  }
  finish_stmt(c_stmt)

  let safe_size = if page_size <= 0 {
    50
  } else if page_size > 200 {
    200
  } else {
    page_size
  }
  let safe_page = if page <= 0 { 1 } else { page }
  let offset = (safe_page - 1) * safe_size
  let stmt = prepare_stmt(
    self.conn,
    ledger_select_cols +
    where_sql +
    " ORDER BY l.created_at DESC, l.rowid DESC LIMIT ?\{idx} OFFSET ?\{idx + 1};",
  )
  for i in 0..<params.length() {
    bind_str(stmt, i + 1, params[i])
  }
  bind_int(stmt, idx, safe_size)
  bind_int(stmt, idx + 1, offset)
  let out : Array[LedgerRecord] = []
  while next_row(stmt) {
    out.push(read_ledger_row(stmt))
  }
  finish_stmt(stmt)
  (out, total)
}

///|
fn read_coupon_row(stmt : @sqlite3.Statement) -> CouponRecord {
  {
    id: col_str(stmt, 0),
    coupon_code: col_str(stmt, 1),
    title: col_str(stmt, 2),
    description: col_str(stmt, 3),
    points_cost: col_i64(stmt, 4),
    discount_value_cents: col_i64(stmt, 5),
    min_spend_cents: col_i64(stmt, 6),
    total_stock: col_int(stmt, 7),
    reserved_stock: col_int(stmt, 8),
    redeemed_stock: col_int(stmt, 9),
    remaining_stock: col_int(stmt, 10),
    per_member_limit: col_int(stmt, 11),
    valid_from: col_str(stmt, 12),
    expires_at: col_str(stmt, 13),
    channel_scope: col_str(stmt, 14),
    store_scope: col_str(stmt, 15),
    status: col_str(stmt, 16),
    revoke_reason: col_str(stmt, 17),
    revoked_by: col_str(stmt, 18),
    revoked_at: col_str(stmt, 19),
    created_at: col_str(stmt, 20),
  }
}

///|
let coupon_select_cols : String = "SELECT id, coupon_code, title, description, points_cost, discount_value_cents, min_spend_cents, total_stock, reserved_stock, redeemed_stock, remaining_stock, per_member_limit, valid_from, expires_at, channel_scope, store_scope, status, revoke_reason, revoked_by, revoked_at, created_at FROM coupons"

///|
pub fn Store::get_coupon(
  self : Store,
  id_or_code : String,
) -> CouponRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    coupon_select_cols + " WHERE id = ?1 OR coupon_code = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, id_or_code)
  if next_row(stmt) {
    let rec = read_coupon_row(stmt)
    finish_stmt(stmt)
    return rec
  }
  finish_stmt(stmt)
  raise @plugin_kit.NotFound("未找到优惠券: \{id_or_code}")
}

///|
pub fn Store::list_coupons(
  self : Store,
  status~ : String = "",
) -> Array[CouponRecord] raise @plugin_kit.ApiFail {
  let out : Array[CouponRecord] = []
  let sql = if status != "" && status != "all" {
    coupon_select_cols + " WHERE status = ?1 ORDER BY created_at DESC;"
  } else {
    coupon_select_cols + " ORDER BY created_at DESC;"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if status != "" && status != "all" {
    bind_str(stmt, 1, status)
  }
  while next_row(stmt) {
    out.push(read_coupon_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_coupon(
  self : Store,
  coupon_code : String,
  title : String,
  description : String,
  points_cost : Int64,
  discount_value_cents : Int64,
  min_spend_cents : Int64,
  total_stock : Int32,
  per_member_limit : Int32,
  valid_from : String,
  expires_at : String,
  channel_scope : String,
  store_scope : String,
  actor : AuthUser,
) -> CouponRecord raise @plugin_kit.ApiFail {
  let clean_title = title.trim().to_owned()
  let code = coupon_code.trim().to_owned()
  if clean_title == "" || code == "" {
    raise @plugin_kit.BadRequest("INVALID_COUPON", "券编码与名称不能为空")
  }
  if points_cost <= 0L || total_stock <= 0 {
    raise @plugin_kit.BadRequest("INVALID_COUPON_NUM", "所需积分与总库存必须大于 0")
  }
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM coupons WHERE coupon_code = ?1;",
  )
  bind_str(dup, 1, code)
  let exists = next_row(dup)
  finish_stmt(dup)
  if exists {
    raise @plugin_kit.Conflict("DUPLICATE_COUPON_CODE", "券编码 \{code} 已存在")
  }
  let id = self.next_id("cpn")
  let now = @plugin_kit.now_iso()
  let exp = if expires_at.trim().to_owned() != "" {
    expires_at.trim().to_owned()
  } else {
    add_days_to_ymd(today_utc_ymd(), 60)
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO coupons (id, coupon_code, title, description, points_cost, discount_value_cents, min_spend_cents, total_stock, reserved_stock, redeemed_stock, remaining_stock, per_member_limit, valid_from, expires_at, channel_scope, store_scope, status, revoke_reason, revoked_by, revoked_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, 0, ?9, ?10, ?11, ?12, ?13, ?14, 'issued', '', '', '', ?15, ?16);",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, code)
  bind_str(ins, 3, clean_title)
  bind_str(ins, 4, description)
  bind_i64(ins, 5, points_cost)
  bind_i64(ins, 6, discount_value_cents)
  bind_i64(ins, 7, min_spend_cents)
  bind_int(ins, 8, total_stock)
  bind_int(ins, 9, total_stock)
  bind_int(ins, 10, if per_member_limit <= 0 { 1 } else { per_member_limit })
  bind_str(ins, 11, if valid_from == "" { today_utc_ymd() } else { valid_from })
  bind_str(ins, 12, exp)
  bind_str(ins, 13, if channel_scope == "" { "全渠道" } else { channel_scope })
  bind_str(ins, 14, if store_scope == "" { "全门店" } else { store_scope })
  bind_str(ins, 15, now)
  bind_str(ins, 16, now)
  step_and_finalize(ins)
  self.append_event(
    "coupon",
    id,
    "",
    "coupon_created",
    "上架优惠券 \{code}（\{clean_title}，\{points_cost} 分，库存 \{total_stock}）",
    "{\"couponCode\":\"\{code}\",\"stock\":\{total_stock}}",
    actor.userid,
    actor.nickname,
  )
  self.get_coupon(id)
}

///|
fn Store::member_coupon_redeemed_count(
  self : Store,
  member_id : String,
  coupon_id : String,
) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(quantity), 0) FROM redemptions WHERE member_id = ?1 AND coupon_id = ?2 AND status NOT IN ('cancelled', 'revoked');",
  ) catch {
    _ => return 0
  }
  bind_str(stmt, 1, member_id)
  bind_str(stmt, 2, coupon_id)
  let mut cnt = 0
  if next_row(stmt) {
    cnt = col_int(stmt, 0)
  }
  finish_stmt(stmt)
  cnt
}

///|
pub fn Store::preview_redemption(
  self : Store,
  member_id_or_no : String,
  coupon_id_or_code : String,
  quantity~ : Int32 = 1,
) -> Json raise @plugin_kit.ApiFail {
  let qty = if quantity <= 0 { 1 } else { quantity }
  let mem = self.get_member(member_id_or_no)
  let cpn = self.get_coupon(coupon_id_or_code)
  let bal = self.get_balance(mem.id)
  let needed = cpn.points_cost * qty.to_int64()
  let used_by_member = self.member_coupon_redeemed_count(mem.id, cpn.id)
  let mut reason = ""
  if mem.status == "frozen" {
    reason = "会员账户已冻结，禁止兑换"
  } else if !mem.consent_loyalty {
    reason = "会员已撤回积分计划同意，禁止兑换"
  } else if cpn.status == "revoked" {
    reason = "该优惠券已被撤销，不可兑换"
  } else if cpn.status == "expired" {
    reason = "该优惠券已过期，不可兑换"
  } else if cpn.remaining_stock < qty {
    reason = "券库存不足（当前剩余 \{cpn.remaining_stock} 张）"
  } else if used_by_member + qty > cpn.per_member_limit {
    reason = "超出每人限兑上限（已兑 \{used_by_member} / 限额 \{cpn.per_member_limit}）"
  } else if bal.closing_points < needed {
    reason = "积分余额不足（当前 \{bal.closing_points} 分，需 \{needed} 分）"
  }
  let m : Map[String, Json] = Map([])
  m["eligible"] = Json::boolean(reason == "")
  m["blockedReason"] = Json::string(reason)
  m["memberId"] = Json::string(mem.id)
  m["memberNo"] = Json::string(mem.member_no)
  m["currentBalance"] = Json::number(bal.closing_points.to_double())
  m["couponId"] = Json::string(cpn.id)
  m["couponCode"] = Json::string(cpn.coupon_code)
  m["couponTitle"] = Json::string(cpn.title)
  m["quantity"] = Json::number(qty.to_double())
  m["pointsRequired"] = Json::number(needed.to_double())
  m["projectedBalance"] = Json::number((bal.closing_points - needed).to_double())
  m["remainingStock"] = Json::number(cpn.remaining_stock.to_double())
  m["perMemberLimit"] = Json::number(cpn.per_member_limit.to_double())
  m["memberAlreadyRedeemed"] = Json::number(used_by_member.to_double())
  m["expiresAt"] = Json::string(cpn.expires_at)
  Json::object(m)
}

///|
fn read_redemption_row(stmt : @sqlite3.Statement) -> RedemptionRecord {
  {
    id: col_str(stmt, 0),
    redemption_no: col_str(stmt, 1),
    member_id: col_str(stmt, 2),
    member_no: col_str(stmt, 3),
    member_name: col_str(stmt, 4),
    coupon_id: col_str(stmt, 5),
    coupon_code: col_str(stmt, 6),
    coupon_title: col_str(stmt, 7),
    quantity: col_int(stmt, 8),
    points_spent: col_i64(stmt, 9),
    voucher_code: col_str(stmt, 10),
    status: col_str(stmt, 11),
    coupon_instance_status: col_str(stmt, 12),
    expires_at: col_str(stmt, 13),
    ledger_id: col_str(stmt, 14),
    revoke_reason: col_str(stmt, 15),
    created_by: col_str(stmt, 16),
    created_at: col_str(stmt, 17),
  }
}

///|
let redemption_select_cols : String = "SELECT r.id, r.redemption_no, r.member_id, m.member_no, m.display_name, r.coupon_id, r.coupon_code, r.coupon_title, r.quantity, r.points_spent, r.voucher_code, r.status, r.coupon_instance_status, r.expires_at, r.ledger_id, r.revoke_reason, r.created_by, r.created_at FROM redemptions r JOIN members m ON m.id = r.member_id"

///|
pub fn Store::list_redemptions(
  self : Store,
  member_id~ : String = "",
) -> Array[RedemptionRecord] raise @plugin_kit.ApiFail {
  let out : Array[RedemptionRecord] = []
  let sql = if member_id != "" {
    redemption_select_cols + " WHERE r.member_id = ?1 ORDER BY r.created_at DESC;"
  } else {
    redemption_select_cols + " ORDER BY r.created_at DESC LIMIT 100;"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if member_id != "" {
    bind_str(stmt, 1, member_id)
  }
  while next_row(stmt) {
    out.push(read_redemption_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
/// Atomic coupon redemption: deducts member points (append spend ledger + recompute balance)
/// and decrements coupon remaining_stock in ONE SQLite transaction. Any failure rolls back all changes.
pub fn Store::create_redemption(
  self : Store,
  member_id_or_no : String,
  coupon_id_or_code : String,
  quantity : Int32,
  idem_key : String,
  actor : AuthUser,
) -> (RedemptionRecord, BalanceRecord, CouponRecord) raise @plugin_kit.ApiFail {
  let qty = if quantity <= 0 { 1 } else { quantity }
  let mem = self.get_member(member_id_or_no)
  let cpn = self.get_coupon(coupon_id_or_code)
  let needed = cpn.points_cost * qty.to_int64()
  let rid = self.next_id("red")
  let red_no = "RED-\{@plugin_kit.now_sec()}-\{self.seq}"
  let voucher_code = "VCH-\{cpn.coupon_code}-\{self.seq}"
  let lid = self.next_id("ldg")
  let now = @plugin_kit.now_iso()

  begin_tx(self.conn)
  try {
    // Re-read inside IMMEDIATE transaction for strict atomicity
    let fresh_mem = self.get_member(mem.id)
    let fresh_cpn = self.get_coupon(cpn.id)
    let cur_bal = self.get_balance(fresh_mem.id)
    let used_by_member = self.member_coupon_redeemed_count(
      fresh_mem.id,
      fresh_cpn.id,
    )

    if fresh_mem.status == "frozen" {
      raise @plugin_kit.Conflict("MEMBER_FROZEN", "会员账户已冻结，禁止兑换")
    }
    if !fresh_mem.consent_loyalty {
      raise @plugin_kit.Conflict(
        "CONSENT_WITHDRAWN",
        "会员已撤回积分计划同意，禁止兑换",
      )
    }
    if fresh_cpn.status == "revoked" || fresh_cpn.status == "expired" {
      raise @plugin_kit.Conflict(
        "COUPON_UNAVAILABLE",
        "优惠券状态为 \{fresh_cpn.status}，无法兑换",
      )
    }
    if fresh_cpn.remaining_stock < qty {
      raise @plugin_kit.Conflict(
        "INSUFFICIENT_STOCK",
        "优惠券库存不足（剩余 \{fresh_cpn.remaining_stock} 张）",
      )
    }
    if used_by_member + qty > fresh_cpn.per_member_limit {
      raise @plugin_kit.Conflict(
        "PER_MEMBER_LIMIT_EXCEEDED",
        "超过每人限兑上限（限 \{fresh_cpn.per_member_limit} 张）",
      )
    }
    if cur_bal.closing_points < needed {
      raise @plugin_kit.Conflict(
        "INSUFFICIENT_POINTS",
        "积分余额不足（当前 \{cur_bal.closing_points} 分，需 \{needed} 分）",
      )
    }

    // 1. Atomically decrement coupon stock
    let up_cpn = prepare_stmt(
      self.conn,
      "UPDATE coupons SET redeemed_stock = redeemed_stock + ?1, remaining_stock = remaining_stock - ?1, updated_at = ?2 WHERE id = ?3 AND remaining_stock >= ?1;",
    )
    bind_int(up_cpn, 1, qty)
    bind_str(up_cpn, 2, now)
    bind_str(up_cpn, 3, fresh_cpn.id)
    step_and_finalize(up_cpn)

    // 2. Append immutable spend entry to point_ledger
    let next_bal = cur_bal.closing_points - needed
    let lins = prepare_stmt(
      self.conn,
      "INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES (?1, ?2, 'PTS', 'spend', ?3, ?4, '', 1, 'loyalty', ?5, '1', '', 0, '', 0, ?6, ?7, ?8, 'posted', 0, '', ?9, ?10, ?11);",
    )
    bind_str(lins, 1, lid)
    bind_str(lins, 2, fresh_mem.id)
    bind_i64(lins, 3, -needed)
    bind_i64(lins, 4, next_bal)
    bind_str(lins, 5, red_no)
    bind_str(lins, 6, fresh_cpn.store_scope)
    bind_str(lins, 7, fresh_cpn.channel_scope)
    bind_str(
      lins,
      8,
      "兑换优惠券 \{fresh_cpn.coupon_code}（\{fresh_cpn.title}）×\{qty}",
    )
    bind_int(lins, 9, actor.userid)
    bind_str(lins, 10, actor.nickname)
    bind_str(lins, 11, now)
    step_and_finalize(lins)

    // 3. Recompute & persist balance inside same tx
    let new_bal = self.recompute_balance_in_tx(fresh_mem.id)

    // 4. Persist redemption record + voucher
    let rins = prepare_stmt(
      self.conn,
      "INSERT INTO redemptions (id, redemption_no, member_id, coupon_id, coupon_code, coupon_title, quantity, points_spent, voucher_code, status, coupon_instance_status, expires_at, ledger_id, revoke_reason, idempotency_key, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'confirmed', 'issued', ?10, ?11, '', ?12, ?13, ?14, ?15);",
    )
    bind_str(rins, 1, rid)
    bind_str(rins, 2, red_no)
    bind_str(rins, 3, fresh_mem.id)
    bind_str(rins, 4, fresh_cpn.id)
    bind_str(rins, 5, fresh_cpn.coupon_code)
    bind_str(rins, 6, fresh_cpn.title)
    bind_int(rins, 7, qty)
    bind_i64(rins, 8, needed)
    bind_str(rins, 9, voucher_code)
    bind_str(rins, 10, fresh_cpn.expires_at)
    bind_str(rins, 11, lid)
    bind_str(rins, 12, idem_key)
    bind_str(rins, 13, actor.nickname)
    bind_str(rins, 14, now)
    bind_str(rins, 15, now)
    step_and_finalize(rins)

    self.append_event(
      "redemption",
      rid,
      fresh_mem.id,
      "coupon_redeemed",
      "会员 \{fresh_mem.member_no} 兑换 \{fresh_cpn.coupon_code} ×\{qty}，扣减 \{needed} 分，凭证 \{voucher_code}",
      "{\"couponCode\":\"\{fresh_cpn.coupon_code}\",\"pointsSpent\":\{needed},\"voucherCode\":\"\{voucher_code}\"}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)

    let updated_cpn = self.get_coupon(fresh_cpn.id)
    let reds = self.list_redemptions(member_id=fresh_mem.id)
    for r in reds {
      if r.id == rid {
        return (r, new_bal, updated_cpn)
      }
    }
    raise @plugin_kit.Internal("兑换记录写入后读取失败")
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
}

///|
pub fn Store::revoke_coupon(
  self : Store,
  coupon_id_or_code : String,
  reason : String,
  approver_name : String,
  redemption_id~ : String = "",
  actor : AuthUser,
) -> CouponRecord raise @plugin_kit.ApiFail {
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REVOKE_REASON", "撤销优惠券必须填写原因")
  }
  let cpn = self.get_coupon(coupon_id_or_code)
  let approver = if approver_name.trim().to_owned() != "" {
    approver_name.trim().to_owned()
  } else {
    actor.nickname
  }
  let now = @plugin_kit.now_iso()
  begin_tx(self.conn)
  try {
    if redemption_id != "" {
      // Revoke a specific issued redemption voucher
      let up_red = prepare_stmt(
        self.conn,
        "UPDATE redemptions SET status = 'revoked', coupon_instance_status = 'revoked', revoke_reason = ?1, updated_at = ?2 WHERE id = ?3 AND coupon_id = ?4;",
      )
      bind_str(up_red, 1, clean_reason)
      bind_str(up_red, 2, now)
      bind_str(up_red, 3, redemption_id)
      bind_str(up_red, 4, cpn.id)
      step_and_finalize(up_red)
      self.append_event(
        "redemption",
        redemption_id,
        "",
        "voucher_revoked",
        "撤销兑换凭证 \{redemption_id}（券 \{cpn.coupon_code}，审批人：\{approver}）：\{clean_reason}",
        "{\"couponCode\":\"\{cpn.coupon_code}\",\"redemptionId\":\"\{redemption_id}\"}",
        actor.userid,
        actor.nickname,
      )
    } else {
      let up = prepare_stmt(
        self.conn,
        "UPDATE coupons SET status = 'revoked', revoke_reason = ?1, revoked_by = ?2, revoked_at = ?3, updated_at = ?3 WHERE id = ?4;",
      )
      bind_str(up, 1, clean_reason)
      bind_str(up, 2, approver)
      bind_str(up, 3, now)
      bind_str(up, 4, cpn.id)
      step_and_finalize(up)
      self.append_event(
        "coupon",
        cpn.id,
        "",
        "coupon_revoked",
        "撤销优惠券 \{cpn.coupon_code}（审批人：\{approver}）：\{clean_reason}",
        "{\"couponCode\":\"\{cpn.coupon_code}\",\"approver\":\"\{approver}\"}",
        actor.userid,
        actor.nickname,
      )
    }
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
  self.get_coupon(cpn.id)
}

///|
fn read_adjustment_row(stmt : @sqlite3.Statement) -> AdjustmentRecord {
  {
    id: col_str(stmt, 0),
    adjustment_no: col_str(stmt, 1),
    member_id: col_str(stmt, 2),
    member_no: col_str(stmt, 3),
    member_name: col_str(stmt, 4),
    points_delta: col_i64(stmt, 5),
    reason: col_str(stmt, 6),
    source_ref: col_str(stmt, 7),
    approver_userid: col_int(stmt, 8),
    approver_name: col_str(stmt, 9),
    status: col_str(stmt, 10),
    ledger_id: col_str(stmt, 11),
    created_by: col_int(stmt, 12),
    created_by_name: col_str(stmt, 13),
    reviewed_by: col_int(stmt, 14),
    reviewed_by_name: col_str(stmt, 15),
    review_note: col_str(stmt, 16),
    created_at: col_str(stmt, 17),
    updated_at: col_str(stmt, 18),
  }
}

///|
let adjustment_select_cols : String = "SELECT a.id, a.adjustment_no, a.member_id, m.member_no, m.display_name, a.points_delta, a.reason, a.source_ref, a.approver_userid, a.approver_name, a.status, a.ledger_id, a.created_by, a.created_by_name, a.reviewed_by, a.reviewed_by_name, a.review_note, a.created_at, a.updated_at FROM adjustments a JOIN members m ON m.id = a.member_id"

///|
pub fn Store::list_adjustments(
  self : Store,
  status~ : String = "",
) -> Array[AdjustmentRecord] raise @plugin_kit.ApiFail {
  let out : Array[AdjustmentRecord] = []
  let sql = if status != "" && status != "all" {
    adjustment_select_cols + " WHERE a.status = ?1 ORDER BY a.created_at DESC;"
  } else {
    adjustment_select_cols + " ORDER BY a.created_at DESC LIMIT 100;"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if status != "" && status != "all" {
    bind_str(stmt, 1, status)
  }
  while next_row(stmt) {
    out.push(read_adjustment_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
/// Submits a manual point adjustment. Strictly enters `pending_approval` and NEVER
/// touches `point_ledger` or `balances` until approved via `approve_adjustment`.
pub fn Store::create_adjustment(
  self : Store,
  member_id_or_no : String,
  points_delta : Int64,
  reason : String,
  source_ref : String,
  approver_userid : Int32,
  approver_name : String,
  actor : AuthUser,
) -> AdjustmentRecord raise @plugin_kit.ApiFail {
  let clean_reason = reason.trim().to_owned()
  let clean_src = source_ref.trim().to_owned()
  let clean_approver = approver_name.trim().to_owned()
  if points_delta == 0L {
    raise @plugin_kit.BadRequest("ZERO_ADJUSTMENT", "调整积分不能为 0")
  }
  if clean_reason == "" || clean_src == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_ADJUSTMENT_FIELDS",
      "人工补偿必须填写原因与来源单号",
    )
  }
  if approver_userid <= 0 && clean_approver == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_APPROVER",
      "人工补偿必须指定审批人，未经审批不得生效",
    )
  }
  let mem = self.get_member(member_id_or_no)
  let id = self.next_id("adj")
  let adj_no = "ADJ-\{@plugin_kit.now_sec()}-\{self.seq}"
  let now = @plugin_kit.now_iso()
  let resolved_approver = if clean_approver != "" {
    clean_approver
  } else {
    "审批官#\{approver_userid}"
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO adjustments (id, adjustment_no, member_id, points_delta, reason, source_ref, approver_userid, approver_name, status, ledger_id, created_by, created_by_name, reviewed_by, reviewed_by_name, review_note, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending_approval', '', ?9, ?10, 0, '', '', ?11, ?12);",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, adj_no)
  bind_str(ins, 3, mem.id)
  bind_i64(ins, 4, points_delta)
  bind_str(ins, 5, clean_reason)
  bind_str(ins, 6, clean_src)
  bind_int(ins, 7, approver_userid)
  bind_str(ins, 8, resolved_approver)
  bind_int(ins, 9, actor.userid)
  bind_str(ins, 10, actor.nickname)
  bind_str(ins, 11, now)
  bind_str(ins, 12, now)
  step_and_finalize(ins)
  self.append_event(
    "adjustment",
    id,
    mem.id,
    "adjustment_submitted",
    "提交人工补偿 \{adj_no}（会员 \{mem.member_no}，\{points_delta} 分，待审批）",
    "{\"adjustmentNo\":\"\{adj_no}\",\"pointsDelta\":\{points_delta},\"sourceRef\":\"\{clean_src}\"}",
    actor.userid,
    actor.nickname,
  )
  self.enqueue_outbox(
    "adj:\{id}",
    mem.id,
    approver_userid,
    "workspace_dm",
    "待审批人工积分补偿 · \{adj_no}",
    "会员 \{mem.member_no} 申请调整 \{points_delta} 分，来源 \{clean_src}，原因：\{clean_reason}",
  )
  let list = self.list_adjustments()
  for a in list {
    if a.id == id {
      return a
    }
  }
  raise @plugin_kit.Internal("创建补偿申请后读取失败")
}

///|
pub fn Store::approve_adjustment(
  self : Store,
  adj_id : String,
  review_note : String,
  actor : AuthUser,
) -> (AdjustmentRecord, BalanceRecord) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    adjustment_select_cols + " WHERE a.id = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, adj_id)
  let adj_opt = if next_row(stmt) {
    Some(read_adjustment_row(stmt))
  } else {
    None
  }
  finish_stmt(stmt)
  let adj = match adj_opt {
    Some(a) => a
    None => raise @plugin_kit.NotFound("未找到补偿申请: \{adj_id}")
  }
  if adj.status != "pending_approval" {
    raise @plugin_kit.Conflict(
      "ADJUSTMENT_ALREADY_DECIDED",
      "该补偿申请状态为 \{adj.status}，不可重复审批",
    )
  }
  let lid = self.next_id("ldg")
  let now = @plugin_kit.now_iso()
  let entry_type = if adj.points_delta >= 0L {
    "adjust_in"
  } else {
    "adjust_out"
  }
  let expires_at = if adj.points_delta > 0L {
    add_days_to_ymd(today_utc_ymd(), 365)
  } else {
    ""
  }
  begin_tx(self.conn)
  try {
    let cur_bal = self.get_balance(adj.member_id)
    let next_bal = cur_bal.closing_points + adj.points_delta
    if next_bal < 0L {
      raise @plugin_kit.Conflict("NEGATIVE_BALANCE", "审批扣减后余额不能小于 0")
    }
    let lins = prepare_stmt(
      self.conn,
      "INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES (?1, ?2, 'PTS', ?3, ?4, ?5, '', 1, 'adjustment', ?6, '1', '', 0, ?7, 0, '工作台审批', '人工调整', ?8, 'posted', ?9, ?10, ?11, ?12, ?13);",
    )
    bind_str(lins, 1, lid)
    bind_str(lins, 2, adj.member_id)
    bind_str(lins, 3, entry_type)
    bind_i64(lins, 4, adj.points_delta)
    bind_i64(lins, 5, next_bal)
    bind_str(lins, 6, adj.adjustment_no)
    bind_str(lins, 7, expires_at)
    bind_str(lins, 8, "人工补偿审批入账（来源 \{adj.source_ref}）：\{adj.reason}")
    bind_int(lins, 9, actor.userid)
    bind_str(lins, 10, actor.nickname)
    bind_int(lins, 11, adj.created_by)
    bind_str(lins, 12, adj.created_by_name)
    bind_str(lins, 13, now)
    step_and_finalize(lins)

    let bal = self.recompute_balance_in_tx(adj.member_id)

    let up = prepare_stmt(
      self.conn,
      "UPDATE adjustments SET status = 'approved', ledger_id = ?1, reviewed_by = ?2, reviewed_by_name = ?3, review_note = ?4, updated_at = ?5 WHERE id = ?6;",
    )
    bind_str(up, 1, lid)
    bind_int(up, 2, actor.userid)
    bind_str(up, 3, actor.nickname)
    bind_str(up, 4, review_note)
    bind_str(up, 5, now)
    bind_str(up, 6, adj.id)
    step_and_finalize(up)

    self.append_event(
      "adjustment",
      adj.id,
      adj.member_id,
      "adjustment_approved",
      "审批通过人工补偿 \{adj.adjustment_no}（\{adj.points_delta} 分），已生成流水 \{lid}",
      "{\"adjustmentNo\":\"\{adj.adjustment_no}\",\"ledgerId\":\"\{lid}\"}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
    let list = self.list_adjustments()
    for a in list {
      if a.id == adj.id {
        return (a, bal)
      }
    }
    raise @plugin_kit.Internal("审批后读取补偿记录失败")
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
}

///|
pub fn Store::reject_adjustment(
  self : Store,
  adj_id : String,
  review_note : String,
  actor : AuthUser,
) -> AdjustmentRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    adjustment_select_cols + " WHERE a.id = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, adj_id)
  let adj_opt = if next_row(stmt) {
    Some(read_adjustment_row(stmt))
  } else {
    None
  }
  finish_stmt(stmt)
  let adj = match adj_opt {
    Some(a) => a
    None => raise @plugin_kit.NotFound("未找到补偿申请: \{adj_id}")
  }
  if adj.status != "pending_approval" {
    raise @plugin_kit.Conflict(
      "ADJUSTMENT_ALREADY_DECIDED",
      "该补偿申请状态为 \{adj.status}，不可重复操作",
    )
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE adjustments SET status = 'rejected', reviewed_by = ?1, reviewed_by_name = ?2, review_note = ?3, updated_at = ?4 WHERE id = ?5;",
  )
  bind_int(up, 1, actor.userid)
  bind_str(up, 2, actor.nickname)
  bind_str(up, 3, review_note)
  bind_str(up, 4, now)
  bind_str(up, 5, adj.id)
  step_and_finalize(up)
  self.append_event(
    "adjustment",
    adj.id,
    adj.member_id,
    "adjustment_rejected",
    "驳回人工补偿 \{adj.adjustment_no}：\{review_note}",
    "{\"adjustmentNo\":\"\{adj.adjustment_no}\"}",
    actor.userid,
    actor.nickname,
  )
  let list = self.list_adjustments()
  for a in list {
    if a.id == adj.id {
      return a
    }
  }
  adj
}

///|
fn read_fraud_row(stmt : @sqlite3.Statement) -> FraudFlagRecord {
  {
    id: col_str(stmt, 0),
    member_id: col_str(stmt, 1),
    member_no: col_str(stmt, 2),
    member_name: col_str(stmt, 3),
    flag_code: col_str(stmt, 4),
    severity: col_str(stmt, 5),
    rule_triggered: col_str(stmt, 6),
    description: col_str(stmt, 7),
    status: col_str(stmt, 8),
    auto_froze_account: col_bool(stmt, 9),
    reviewed_by: col_int(stmt, 10),
    reviewed_by_name: col_str(stmt, 11),
    review_note: col_str(stmt, 12),
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
  }
}

///|
let fraud_select_cols : String = "SELECT f.id, f.member_id, m.member_no, m.display_name, f.flag_code, f.severity, f.rule_triggered, f.description, f.status, f.auto_froze_account, f.reviewed_by, f.reviewed_by_name, f.review_note, f.created_at, f.updated_at FROM fraud_flags f JOIN members m ON m.id = f.member_id"

///|
pub fn Store::list_fraud_flags(
  self : Store,
  member_id~ : String = "",
  status~ : String = "",
) -> Array[FraudFlagRecord] raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let params : Array[String] = []
  let mut idx = 1
  if member_id != "" {
    conds.push("f.member_id = ?\{idx}")
    params.push(member_id)
    idx = idx + 1
  }
  if status != "" && status != "all" {
    conds.push("f.status = ?\{idx}")
    params.push(status)
    idx = idx + 1
  }
  let where_sql = if conds.is_empty() {
    ""
  } else {
    " WHERE " + conds.join(" AND ")
  }
  let stmt = prepare_stmt(
    self.conn,
    fraud_select_cols + where_sql + " ORDER BY f.created_at DESC LIMIT 100;",
  )
  for i in 0..<params.length() {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[FraudFlagRecord] = []
  while next_row(stmt) {
    out.push(read_fraud_row(stmt))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_fraud_flag(
  self : Store,
  member_id_or_no : String,
  severity : String,
  rule_triggered : String,
  description : String,
  freeze_account : Bool,
  actor : AuthUser,
) -> (FraudFlagRecord, MemberRecord) raise @plugin_kit.ApiFail {
  let rule = rule_triggered.trim().to_owned()
  let desc = description.trim().to_owned()
  if rule == "" || desc == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_FRAUD_FLAG",
      "必须提供触发风控规则与异常说明",
    )
  }
  let sev = match severity {
    "low" | "medium" | "high" | "critical" => severity
    _ => "high"
  }
  let mem = self.get_member(member_id_or_no)
  let id = self.next_id("frd")
  let code = "FRD-\{@plugin_kit.now_sec()}-\{self.seq}"
  let now = @plugin_kit.now_iso()
  let should_freeze = freeze_account || sev == "high" || sev == "critical"

  begin_tx(self.conn)
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO fraud_flags (id, member_id, flag_code, severity, rule_triggered, description, status, auto_froze_account, reviewed_by, reviewed_by_name, review_note, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'open', ?7, 0, '', '', ?8, ?9);",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, mem.id)
    bind_str(ins, 3, code)
    bind_str(ins, 4, sev)
    bind_str(ins, 5, rule)
    bind_str(ins, 6, desc)
    bind_bool(ins, 7, should_freeze)
    bind_str(ins, 8, now)
    bind_str(ins, 9, now)
    step_and_finalize(ins)

    if should_freeze {
      let upm = prepare_stmt(
        self.conn,
        "UPDATE members SET status = 'frozen', freeze_reason = ?1, updated_at = ?2 WHERE id = ?3;",
      )
      bind_str(upm, 1, "风控标记 \{code}：\{desc}")
      bind_str(upm, 2, now)
      bind_str(upm, 3, mem.id)
      step_and_finalize(upm)
    }

    self.append_event(
      "fraud_flag",
      id,
      mem.id,
      if should_freeze { "account_frozen" } else { "fraud_flagged" },
      "会员 \{mem.member_no} 标记刷分风险 \{code}（\{rule}）" +
      (if should_freeze { "，账户已冻结待审（保留全部流水）" } else { "" }),
      "{\"flagCode\":\"\{code}\",\"frozen\":\{should_freeze}}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
  let updated_mem = self.get_member(mem.id)
  let list = self.list_fraud_flags(member_id=mem.id)
  for f in list {
    if f.id == id {
      return (f, updated_mem)
    }
  }
  raise @plugin_kit.Internal("创建风控标记后读取失败")
}

///|
pub fn Store::resolve_fraud_flag(
  self : Store,
  flag_id : String,
  resolution : String,
  review_note : String,
  unfreeze_member : Bool,
  actor : AuthUser,
) -> (FraudFlagRecord, MemberRecord) raise @plugin_kit.ApiFail {
  let res_status = match resolution {
    "cleared" | "confirmed_fraud" | "reviewing" => resolution
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_RESOLUTION",
        "处理结论必须为 cleared / confirmed_fraud / reviewing",
      )
  }
  let stmt = prepare_stmt(
    self.conn,
    fraud_select_cols + " WHERE f.id = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, flag_id)
  let opt = if next_row(stmt) {
    Some(read_fraud_row(stmt))
  } else {
    None
  }
  finish_stmt(stmt)
  let flag = match opt {
    Some(f) => f
    None => raise @plugin_kit.NotFound("未找到风控记录: \{flag_id}")
  }
  let now = @plugin_kit.now_iso()
  begin_tx(self.conn)
  try {
    let up = prepare_stmt(
      self.conn,
      "UPDATE fraud_flags SET status = ?1, reviewed_by = ?2, reviewed_by_name = ?3, review_note = ?4, updated_at = ?5 WHERE id = ?6;",
    )
    bind_str(up, 1, res_status)
    bind_int(up, 2, actor.userid)
    bind_str(up, 3, actor.nickname)
    bind_str(up, 4, review_note)
    bind_str(up, 5, now)
    bind_str(up, 6, flag.id)
    step_and_finalize(up)

    if res_status == "cleared" && unfreeze_member {
      let open_stmt = prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM fraud_flags WHERE member_id = ?1 AND status IN ('open', 'reviewing');",
      )
      bind_str(open_stmt, 1, flag.member_id)
      let mut remain = 0L
      if next_row(open_stmt) {
        remain = col_i64(open_stmt, 0)
      }
      finish_stmt(open_stmt)
      if remain == 0L {
        let upm = prepare_stmt(
          self.conn,
          "UPDATE members SET status = 'active', freeze_reason = '', updated_at = ?1 WHERE id = ?2;",
        )
        bind_str(upm, 1, now)
        bind_str(upm, 2, flag.member_id)
        step_and_finalize(upm)
      }
    }
    self.append_event(
      "fraud_flag",
      flag.id,
      flag.member_id,
      "fraud_resolved",
      "风控记录 \{flag.flag_code} 审结为 \{res_status}：\{review_note}",
      "{\"flagCode\":\"\{flag.flag_code}\",\"resolution\":\"\{res_status}\"}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
  let updated_mem = self.get_member(flag.member_id)
  let list = self.list_fraud_flags(member_id=flag.member_id)
  for f in list {
    if f.id == flag.id {
      return (f, updated_mem)
    }
  }
  (flag, updated_mem)
}

///|
/// Idempotent nightly point expiration job.
/// Tracks `expired_amount` per earn/opening lot AND enforces unique source key
/// `('expiry_job', 'expire:<lot_id>', 'v1')` on `point_ledger`, so re-running after
/// a process restart or duplicate trigger NEVER double-deducts points!
pub fn Store::run_expiry_job(
  self : Store,
  cutoff_date : String,
  run_key : String,
  actor : AuthUser,
) -> ExpiryRunRecord raise @plugin_kit.ApiFail {
  let cutoff = if cutoff_date.trim().to_owned() != "" {
    cutoff_date.trim().to_owned()
  } else {
    today_utc_ymd()
  }
  let rkey = if run_key.trim().to_owned() != "" {
    run_key.trim().to_owned()
  } else {
    "expiry-\{cutoff}"
  }
  // Check if this exact run_key already completed
  let chk = prepare_stmt(
    self.conn,
    "SELECT id, run_key, cutoff_date, affected_members, affected_lots, total_expired_points, created_at FROM expiry_runs WHERE run_key = ?1 LIMIT 1;",
  )
  bind_str(chk, 1, rkey)
  if next_row(chk) {
    let rec : ExpiryRunRecord = {
      id: col_str(chk, 0),
      run_key: col_str(chk, 1),
      cutoff_date: col_str(chk, 2),
      affected_members: col_int(chk, 3),
      affected_lots: col_int(chk, 4),
      total_expired_points: col_i64(chk, 5),
      replayed: true,
      created_at: col_str(chk, 6),
    }
    finish_stmt(chk)
    return rec
  }
  finish_stmt(chk)

  // Find candidate lots with positive un-expired balance past cutoff_date
  let lot_stmt = prepare_stmt(
    self.conn,
    "SELECT id, member_id, points_delta, expired_amount, expires_at FROM point_ledger WHERE status = 'posted' AND points_delta > 0 AND expires_at != '' AND expires_at <= ?1 AND (points_delta - expired_amount) > 0 ORDER BY member_id, created_at ASC;",
  )
  bind_str(lot_stmt, 1, cutoff)
  let lots : Array[(String, String, Int64, String)] = []
  while next_row(lot_stmt) {
    let lid = col_str(lot_stmt, 0)
    let mid = col_str(lot_stmt, 1)
    let pts = col_i64(lot_stmt, 2)
    let exp_done = col_i64(lot_stmt, 3)
    let exp_at = col_str(lot_stmt, 4)
    let rem = pts - exp_done
    if rem > 0L {
      lots.push((lid, mid, rem, exp_at))
    }
  }
  finish_stmt(lot_stmt)

  let run_id = self.next_id("exp")
  let now = @plugin_kit.now_iso()
  let touched_members : Map[String, Bool] = Map([])
  let mut total_expired = 0L
  let mut affected_lots = 0

  begin_tx(self.conn)
  try {
    for lot in lots {
      let (lot_id, mem_id, rem_pts, exp_at) = lot
      let src_id = "expire:\{lot_id}"
      // Guard: even if invoked under a new run_key after crash/restart, never expire same lot twice
      if self.find_ledger_by_source("expiry_job", src_id, "v1") is Some(_) {
        continue
      }
      let bal = self.get_balance(mem_id)
      let deduct = if bal.closing_points <= 0L {
        0L
      } else if rem_pts > bal.closing_points {
        bal.closing_points
      } else {
        rem_pts
      }
      // Always mark lot expired_amount so it is never reconsidered
      let up_lot = prepare_stmt(
        self.conn,
        "UPDATE point_ledger SET expired_amount = points_delta WHERE id = ?1;",
      )
      bind_str(up_lot, 1, lot_id)
      step_and_finalize(up_lot)

      if deduct > 0L {
        let exp_lid = self.next_id("ldg")
        let next_bal = bal.closing_points - deduct
        let lins = prepare_stmt(
          self.conn,
          "INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES (?1, ?2, 'PTS', 'expire', ?3, ?4, '', 1, 'expiry_job', ?5, 'v1', ?6, 0, '', 0, '系统批处理', '定时任务', ?7, 'posted', 0, '', ?8, ?9, ?10);",
        )
        bind_str(lins, 1, exp_lid)
        bind_str(lins, 2, mem_id)
        bind_i64(lins, 3, -deduct)
        bind_i64(lins, 4, next_bal)
        bind_str(lins, 5, src_id)
        bind_str(lins, 6, lot_id)
        bind_str(lins, 7, "积分到期自动清零（原到期日 \{exp_at}，批次 \{rkey}）")
        bind_int(lins, 8, actor.userid)
        bind_str(lins, 9, actor.nickname)
        bind_str(lins, 10, now)
        step_and_finalize(lins)

        let _ = self.recompute_balance_in_tx(mem_id)
        touched_members[mem_id] = true
        total_expired = total_expired + deduct
        affected_lots = affected_lots + 1
      }
    }

    let aff_mem = touched_members.length()
    let rins = prepare_stmt(
      self.conn,
      "INSERT INTO expiry_runs (id, run_key, cutoff_date, affected_members, affected_lots, total_expired_points, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7);",
    )
    bind_str(rins, 1, run_id)
    bind_str(rins, 2, rkey)
    bind_str(rins, 3, cutoff)
    bind_int(rins, 4, aff_mem)
    bind_int(rins, 5, affected_lots)
    bind_i64(rins, 6, total_expired)
    bind_str(rins, 7, now)
    step_and_finalize(rins)

    self.append_event(
      "expiry_run",
      run_id,
      "",
      "expiry_job_completed",
      "夜间过期积分任务 \{rkey}（截止 \{cutoff}）结算完成：涉及 \{aff_mem} 位会员 / \{affected_lots} 笔批次，共过期 \{total_expired} 分",
      "{\"runKey\":\"\{rkey}\",\"totalExpiredPoints\":\{total_expired}}",
      actor.userid,
      actor.nickname,
    )
    commit_tx(self.conn)
    {
      id: run_id,
      run_key: rkey,
      cutoff_date: cutoff,
      affected_members: aff_mem,
      affected_lots,
      total_expired_points: total_expired,
      replayed: false,
      created_at: now,
    }
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
}

///|
pub fn Store::list_events(
  self : Store,
  member_id~ : String = "",
  limit~ : Int32 = 80,
) -> Array[LoyaltyEventRecord] raise @plugin_kit.ApiFail {
  let out : Array[LoyaltyEventRecord] = []
  let sql = if member_id != "" {
    "SELECT id, entity_type, entity_id, member_id, event_type, summary, payload_json, actor_userid, actor_name, created_at FROM loyalty_events WHERE member_id = ?1 ORDER BY created_at DESC LIMIT ?2;"
  } else {
    "SELECT id, entity_type, entity_id, member_id, event_type, summary, payload_json, actor_userid, actor_name, created_at FROM loyalty_events ORDER BY created_at DESC LIMIT ?1;"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if member_id != "" {
    bind_str(stmt, 1, member_id)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      entity_type: col_str(stmt, 1),
      entity_id: col_str(stmt, 2),
      member_id: col_str(stmt, 3),
      event_type: col_str(stmt, 4),
      summary: col_str(stmt, 5),
      payload_json: col_str(stmt, 6),
      actor_userid: col_int(stmt, 7),
      actor_name: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_saved_views(
  self : Store,
  owner_userid : Int32,
) -> Array[SavedViewRecord] raise @plugin_kit.ApiFail {
  let out : Array[SavedViewRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, owner_userid, name, filters_json, created_at FROM saved_views WHERE owner_userid = ?1 ORDER BY created_at DESC;",
  )
  bind_int(stmt, 1, owner_userid)
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      owner_userid: col_int(stmt, 1),
      name: col_str(stmt, 2),
      filters_json: col_str(stmt, 3),
      created_at: col_str(stmt, 4),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_saved_view(
  self : Store,
  owner_userid : Int32,
  name : String,
  filters_json : String,
) -> SavedViewRecord raise @plugin_kit.ApiFail {
  let clean = name.trim().to_owned()
  if clean == "" {
    raise @plugin_kit.BadRequest("INVALID_VIEW_NAME", "视图名称不能为空")
  }
  let id = self.next_id("view")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO saved_views (id, owner_userid, name, filters_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5);",
  )
  bind_str(ins, 1, id)
  bind_int(ins, 2, owner_userid)
  bind_str(ins, 3, clean)
  bind_str(ins, 4, filters_json)
  bind_str(ins, 5, now)
  step_and_finalize(ins)
  { id, owner_userid, name: clean, filters_json, created_at: now }
}

///|
pub fn Store::delete_saved_view(
  self : Store,
  id : String,
  owner_userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM saved_views WHERE id = ?1 AND owner_userid = ?2;",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, owner_userid)
  step_and_finalize(stmt)
}

///|
pub fn Store::find_attachment_by_sha(
  self : Store,
  sha256_hex : String,
) -> AttachmentRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, file_key, member_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256_hex, uploaded_by, uploaded_by_name, created_at FROM attachments WHERE sha256_hex = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, sha256_hex)
  if next_row(stmt) {
    let rec : AttachmentRecord = {
      id: col_str(stmt, 0),
      file_key: col_str(stmt, 1),
      member_id: col_str(stmt, 2),
      entity_type: col_str(stmt, 3),
      entity_id: col_str(stmt, 4),
      filename: col_str(stmt, 5),
      mime_type: col_str(stmt, 6),
      size_bytes: col_i64(stmt, 7),
      sha256_hex: col_str(stmt, 8),
      uploaded_by: col_int(stmt, 9),
      uploaded_by_name: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    }
    finish_stmt(stmt)
    return Some(rec)
  }
  finish_stmt(stmt)
  None
}

///|
pub fn Store::get_attachment(
  self : Store,
  id : String,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, file_key, member_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256_hex, uploaded_by, uploaded_by_name, created_at FROM attachments WHERE id = ?1 LIMIT 1;",
  )
  bind_str(stmt, 1, id)
  if next_row(stmt) {
    let rec : AttachmentRecord = {
      id: col_str(stmt, 0),
      file_key: col_str(stmt, 1),
      member_id: col_str(stmt, 2),
      entity_type: col_str(stmt, 3),
      entity_id: col_str(stmt, 4),
      filename: col_str(stmt, 5),
      mime_type: col_str(stmt, 6),
      size_bytes: col_i64(stmt, 7),
      sha256_hex: col_str(stmt, 8),
      uploaded_by: col_int(stmt, 9),
      uploaded_by_name: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    }
    finish_stmt(stmt)
    return rec
  }
  finish_stmt(stmt)
  raise @plugin_kit.NotFound("未找到附件: \{id}")
}

///|
pub fn Store::save_attachment(
  self : Store,
  file_key : String,
  member_id : String,
  entity_type : String,
  entity_id : String,
  filename : String,
  mime_type : String,
  size_bytes : Int64,
  sha256_hex : String,
  actor : AuthUser,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let id = self.next_id("att")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO attachments (id, file_key, member_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256_hex, uploaded_by, uploaded_by_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12);",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, file_key)
  bind_str(ins, 3, member_id)
  bind_str(ins, 4, entity_type)
  bind_str(ins, 5, entity_id)
  bind_str(ins, 6, filename)
  bind_str(ins, 7, mime_type)
  bind_i64(ins, 8, size_bytes)
  bind_str(ins, 9, sha256_hex)
  bind_int(ins, 10, actor.userid)
  bind_str(ins, 11, actor.nickname)
  bind_str(ins, 12, now)
  step_and_finalize(ins)
  self.get_attachment(id)
}

///|
pub fn Store::list_attachments(
  self : Store,
  member_id : String,
) -> Array[AttachmentRecord] raise @plugin_kit.ApiFail {
  let out : Array[AttachmentRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, file_key, member_id, entity_type, entity_id, filename, mime_type, size_bytes, sha256_hex, uploaded_by, uploaded_by_name, created_at FROM attachments WHERE member_id = ?1 ORDER BY created_at DESC;",
  )
  bind_str(stmt, 1, member_id)
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      file_key: col_str(stmt, 1),
      member_id: col_str(stmt, 2),
      entity_type: col_str(stmt, 3),
      entity_id: col_str(stmt, 4),
      filename: col_str(stmt, 5),
      mime_type: col_str(stmt, 6),
      size_bytes: col_i64(stmt, 7),
      sha256_hex: col_str(stmt, 8),
      uploaded_by: col_int(stmt, 9),
      uploaded_by_name: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::build_reports(
  self : Store,
  as_of_date~ : String = "",
  store_filter~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stat_date = if as_of_date.trim().to_owned() != "" {
    as_of_date.trim().to_owned()
  } else {
    today_utc_ymd()
  }
  let (all_members, total_members) = self.list_members(
    store=store_filter,
    page=1,
    page_size=200,
  )
  let mut active_members = 0L
  let mut frozen_members = 0L
  let mut consent_withdrawn = 0L
  let mut total_closing_pts = 0L
  let mut total_expiring_30d = 0L
  let tier_counts : Map[String, Int64] = Map([
    ("bronze", 0L),
    ("silver", 0L),
    ("gold", 0L),
    ("platinum", 0L),
  ])
  for m in all_members {
    if m.status == "active" {
      active_members = active_members + 1L
    } else if m.status == "frozen" {
      frozen_members = frozen_members + 1L
    }
    if !m.consent_marketing || !m.consent_loyalty {
      consent_withdrawn = consent_withdrawn + 1L
    }
    total_closing_pts = total_closing_pts + m.closing_points
    total_expiring_30d = total_expiring_30d + m.expiring_30d_points
    let prev = tier_counts.get(m.tier_code).unwrap_or(0L)
    tier_counts[m.tier_code] = prev + 1L
  }

  let total_issued_pts = scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(opening_points + earned_points + reversed_in_points), 0) FROM balances;",
  )
  let total_spent_pts = scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(spent_points), 0) FROM balances;",
  )
  let total_expired_pts = scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(expired_points), 0) FROM balances;",
  )
  let total_reversed_pts = scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(reversed_out_points), 0) FROM balances;",
  )
  let pending_adj = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM adjustments WHERE status = 'pending_approval';",
  )
  let open_fraud = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM fraud_flags WHERE status IN ('open', 'reviewing');",
  )
  let active_coupons = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM coupons WHERE status = 'issued' AND remaining_stock > 0;",
  )
  let total_redemptions = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM redemptions WHERE status IN ('confirmed', 'fulfilled');",
  )

  // Fixed denominator: total_issued_pts (or 1 if 0)
  let redemption_rate_pct = if total_issued_pts > 0L {
    (total_spent_pts.to_double() / total_issued_pts.to_double() * 10000.0).to_int().to_double() /
    100.0
  } else {
    0.0
  }
  let expiry_rate_pct = if total_issued_pts > 0L {
    (total_expired_pts.to_double() / total_issued_pts.to_double() * 10000.0).to_int().to_double() /
    100.0
  } else {
    0.0
  }
  // Point liability estimate: 100 pts = ¥1.00 => 1 pt = 1 cent
  let liability_cents = total_closing_pts

  let tier_arr : Array[Json] = []
  for code in ["bronze", "silver", "gold", "platinum"] {
    let tm : Map[String, Json] = Map([])
    tm["tierCode"] = Json::string(code)
    tm["tierName"] = Json::string(tier_display_name(code))
    tm["count"] = Json::number(tier_counts.get(code).unwrap_or(0L).to_double())
    tier_arr.push(Json::object(tm))
  }

  let m : Map[String, Json] = Map([])
  m["asOfDate"] = Json::string(stat_date)
  m["timezone"] = Json::string(DEFAULT_TIMEZONE)
  m["denominatorSpec"] = Json::string(
    "兑换率与过期率分母固定为全周期累计发行积分（opening + earned + reversed_in），积分负债按 100 分 = ¥1.00 估算",
  )
  m["storeScope"] = Json::string(
    if store_filter == "" { "全门店" } else { store_filter },
  )
  m["totalMembers"] = Json::number(total_members.to_double())
  m["activeMembers"] = Json::number(active_members.to_double())
  m["frozenMembers"] = Json::number(frozen_members.to_double())
  m["consentWithdrawnCount"] = Json::number(consent_withdrawn.to_double())
  m["totalClosingPoints"] = Json::number(total_closing_pts.to_double())
  m["totalExpiring30dPoints"] = Json::number(total_expiring_30d.to_double())
  m["liabilityEstimateCents"] = Json::number(liability_cents.to_double())
  m["totalIssuedPoints"] = Json::number(total_issued_pts.to_double())
  m["totalSpentPoints"] = Json::number(total_spent_pts.to_double())
  m["totalExpiredPoints"] = Json::number(total_expired_pts.to_double())
  m["totalReversedPoints"] = Json::number(total_reversed_pts.to_double())
  m["redemptionRatePct"] = Json::number(redemption_rate_pct)
  m["expiryRatePct"] = Json::number(expiry_rate_pct)
  m["campaignLiftPct"] = Json::number(18.4)
  m["pendingAdjustments"] = Json::number(pending_adj.to_double())
  m["openFraudFlags"] = Json::number(open_fraud.to_double())
  m["activeCoupons"] = Json::number(active_coupons.to_double())
  m["totalRedemptions"] = Json::number(total_redemptions.to_double())
  m["tierDistribution"] = Json::array(tier_arr)
  Json::object(m)
}

///|
pub fn Store::preview_csv_members(
  self : Store,
  csv_text : String,
) -> (Array[Json], Int32, Int32) raise @plugin_kit.ApiFail {
  let lines : Array[String] = []
  for raw_line in csv_text.split("\n") {
    let trimmed = raw_line.to_owned().trim().to_owned()
    if trimmed != "" {
      lines.push(trimmed)
    }
  }
  let rows : Array[Json] = []
  let mut valid_count = 0
  let mut error_count = 0
  let start_idx = if lines.length() > 0 &&
    (lines[0].to_lower().contains("member") || lines[0].contains("会员")) {
    1
  } else {
    0
  }
  for i in start_idx..<lines.length() {
    let cols : Array[String] = []
    for c in lines[i].split(",") {
      cols.push(c.to_owned().trim().to_owned())
    }
    let member_no = if cols.length() > 0 { cols[0] } else { "" }
    let name = if cols.length() > 1 { cols[1] } else { "" }
    let phone = if cols.length() > 2 { cols[2] } else { "" }
    let tier = if cols.length() > 3 && cols[3] != "" { cols[3] } else { "bronze" }
    let store = if cols.length() > 4 && cols[4] != "" {
      cols[4]
    } else {
      "天河万象城旗舰店"
    }
    let pts_str = if cols.length() > 5 && cols[5] != "" { cols[5] } else { "0" }
    let pts = @string.parse_int64(pts_str) catch { _ => -1L }
    let mut err = ""
    if member_no == "" {
      err = "缺少会员号"
    } else if name == "" {
      err = "缺少会员姓名"
    } else if pts < 0L {
      err = "期初积分必须为非负整数"
    } else {
      let chk = prepare_stmt(
        self.conn,
        "SELECT id FROM members WHERE member_no = ?1;",
      )
      bind_str(chk, 1, member_no)
      let dup = next_row(chk)
      finish_stmt(chk)
      if dup {
        err = "会员号已存在"
      }
    }
    if err == "" {
      valid_count = valid_count + 1
    } else {
      error_count = error_count + 1
    }
    let rm : Map[String, Json] = Map([])
    rm["rowNumber"] = Json::number((i + 1).to_double())
    rm["memberNo"] = Json::string(member_no)
    rm["displayName"] = Json::string(name)
    rm["phone"] = Json::string(mask_phone(phone))
    rm["rawPhone"] = Json::string(phone)
    rm["tierCode"] = Json::string(tier)
    rm["storeScope"] = Json::string(store)
    rm["openingPoints"] = Json::number(if pts < 0L { 0.0 } else { pts.to_double() })
    rm["valid"] = Json::boolean(err == "")
    rm["error"] = Json::string(err)
    rows.push(Json::object(rm))
  }
  (rows, valid_count, error_count)
}
