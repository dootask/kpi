///|
/// SQLite WAL persistence layer for Customer Loyalty (客户忠诚):
/// Schema initialization, low-level statement/transaction helpers,
/// and rich Chinese demonstration seed data covering PRD acceptance scenarios.
pub struct Store {
  conn : @sqlite3.Connection
  mut seq : Int64
}

///|
pub fn Store::next_id(self : Store, prefix : String) -> String {
  self.seq = self.seq + 1L
  gen_id(prefix, self.seq)
}

///|
fn exec_sql(
  conn : @sqlite3.Connection,
  sql : String,
) -> Unit raise @plugin_kit.ApiFail {
  let mut remaining : StringView = sql[:]
  while true {
    let next = conn.prepare_next(remaining) catch {
      e =>
        raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
    }
    match next {
      None => break
      Some((stmt, rest)) => {
        try {
          while stmt.step() {
            ()
          }
        } catch {
          e => {
            stmt.finalize() catch { _ => () }
            raise @plugin_kit.Internal("SQL exec failed: \{@debug.to_string(e)}")
          }
        }
        stmt.finalize() catch {
          e =>
            raise @plugin_kit.Internal(
              "SQL finalize failed: \{@debug.to_string(e)}",
            )
        }
        remaining = rest
      }
    }
  }
}

///|
fn prepare_stmt(
  conn : @sqlite3.Connection,
  sql : String,
) -> @sqlite3.Statement raise @plugin_kit.ApiFail {
  conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
  }
}

///|
fn col_str(stmt : @sqlite3.Statement, index : Int32) -> String {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => s
    @sqlite3.Integer(i) => i.to_string()
    @sqlite3.Real(d) => d.to_string()
    _ => ""
  }
}

///|
fn col_int(stmt : @sqlite3.Statement, index : Int32) -> Int32 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i.to_int()
    @sqlite3.Real(d) => d.to_int()
    @sqlite3.Text(s) => @string.parse_int(s) catch { _ => 0 }
    _ => 0
  }
}

///|
fn col_i64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i
    @sqlite3.Real(d) => d.to_int64()
    @sqlite3.Text(s) => @string.parse_int64(s) catch { _ => 0L }
    _ => 0L
  }
}

///|
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_i64(stmt, index) != 0L
}

///|
fn bind_str(stmt : @sqlite3.Statement, index : Int32, val : String) -> Unit {
  stmt.bind(index~, @sqlite3.Text(val)) catch { _ => () }
}

///|
fn bind_int(stmt : @sqlite3.Statement, index : Int32, val : Int32) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val.to_int64())) catch { _ => () }
}

///|
fn bind_i64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
}

///|
fn step_and_finalize(
  stmt : @sqlite3.Statement,
) -> Unit raise @plugin_kit.ApiFail {
  try {
    while stmt.step() {
      ()
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch {
    e =>
      raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
fn finish_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
}

///|
fn next_row(stmt : @sqlite3.Statement) -> Bool {
  stmt.step() catch { _ => false }
}

///|
fn scalar_i64(
  conn : @sqlite3.Connection,
  sql : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  let mut out = 0L
  try {
    if stmt.step() {
      out = col_i64(stmt, 0)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL scalar failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
fn begin_tx(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(conn, "BEGIN IMMEDIATE;")
}

///|
fn commit_tx(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(conn, "COMMIT;")
}

///|
fn rollback_tx(conn : @sqlite3.Connection) -> Unit {
  exec_sql(conn, "ROLLBACK;") catch { _ => () }
}

///|
pub fn Store::open(
  path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 8000;",
  )
  let store : Store = { conn, seq: 100L }
  store.init_schema()
  if !skip_seed {
    store.seed_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS meta_kv (
    #|  k TEXT PRIMARY KEY,
    #|  v TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS members (
    #|  id TEXT PRIMARY KEY,
    #|  member_no TEXT NOT NULL UNIQUE,
    #|  display_name TEXT NOT NULL,
    #|  phone_raw TEXT NOT NULL DEFAULT '',
    #|  phone_masked TEXT NOT NULL DEFAULT '',
    #|  phone_last4 TEXT NOT NULL DEFAULT '',
    #|  email_raw TEXT NOT NULL DEFAULT '',
    #|  email_masked TEXT NOT NULL DEFAULT '',
    #|  tier_code TEXT NOT NULL DEFAULT 'bronze',
    #|  tier_name TEXT NOT NULL DEFAULT '青铜会员',
    #|  tier_cycle_start TEXT NOT NULL DEFAULT '2026-01-01',
    #|  tier_cycle_end TEXT NOT NULL DEFAULT '2026-12-31',
    #|  tier_snapshot_points INTEGER NOT NULL DEFAULT 0,
    #|  tier_rule_version INTEGER NOT NULL DEFAULT 1,
    #|  store_scope TEXT NOT NULL DEFAULT '全门店',
    #|  channel_scope TEXT NOT NULL DEFAULT '全渠道',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  freeze_reason TEXT NOT NULL DEFAULT '',
    #|  consent_loyalty INTEGER NOT NULL DEFAULT 1,
    #|  consent_marketing INTEGER NOT NULL DEFAULT 1,
    #|  consent_analytics INTEGER NOT NULL DEFAULT 1,
    #|  external_source_system TEXT NOT NULL DEFAULT '',
    #|  external_source_id TEXT NOT NULL DEFAULT '',
    #|  external_source_version TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_members_phone_last4 ON members(phone_last4);
    #|CREATE INDEX IF NOT EXISTS idx_members_tier_status ON members(tier_code, status);
    #|CREATE TABLE IF NOT EXISTS tier_rules (
    #|  id TEXT PRIMARY KEY,
    #|  tier_code TEXT NOT NULL,
    #|  tier_name TEXT NOT NULL,
    #|  min_cycle_points INTEGER NOT NULL DEFAULT 0,
    #|  earn_multiplier_bps INTEGER NOT NULL DEFAULT 10000,
    #|  cycle_months INTEGER NOT NULL DEFAULT 12,
    #|  grace_days INTEGER NOT NULL DEFAULT 30,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  effective_from TEXT NOT NULL DEFAULT '',
    #|  frozen_at TEXT NOT NULL DEFAULT '',
    #|  benefits_summary TEXT NOT NULL DEFAULT '',
    #|  created_by TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS point_rules (
    #|  id TEXT PRIMARY KEY,
    #|  rule_code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  rule_type TEXT NOT NULL DEFAULT 'earn',
    #|  channel_scope TEXT NOT NULL DEFAULT '全渠道',
    #|  store_scope TEXT NOT NULL DEFAULT '全门店',
    #|  earn_rate_bps INTEGER NOT NULL DEFAULT 10000,
    #|  rounding_mode TEXT NOT NULL DEFAULT 'floor',
    #|  daily_cap_points INTEGER NOT NULL DEFAULT 5000,
    #|  order_cap_points INTEGER NOT NULL DEFAULT 2000,
    #|  expiry_days INTEGER NOT NULL DEFAULT 365,
    #|  stack_priority INTEGER NOT NULL DEFAULT 10,
    #|  allow_stack INTEGER NOT NULL DEFAULT 0,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  effective_from TEXT NOT NULL DEFAULT '',
    #|  effective_to TEXT NOT NULL DEFAULT '',
    #|  frozen_at TEXT NOT NULL DEFAULT '',
    #|  created_by TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS point_ledger (
    #|  id TEXT PRIMARY KEY,
    #|  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    #|  currency TEXT NOT NULL DEFAULT 'PTS',
    #|  entry_type TEXT NOT NULL,
    #|  points_delta INTEGER NOT NULL,
    #|  balance_after INTEGER NOT NULL,
    #|  rule_id TEXT NOT NULL DEFAULT '',
    #|  rule_version INTEGER NOT NULL DEFAULT 1,
    #|  source_system TEXT NOT NULL DEFAULT '',
    #|  source_id TEXT NOT NULL DEFAULT '',
    #|  source_version TEXT NOT NULL DEFAULT '',
    #|  related_ledger_id TEXT NOT NULL DEFAULT '',
    #|  order_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  expired_amount INTEGER NOT NULL DEFAULT 0,
    #|  store_scope TEXT NOT NULL DEFAULT '',
    #|  channel_scope TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'posted',
    #|  approver_userid INTEGER NOT NULL DEFAULT 0,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ledger_member_created ON point_ledger(member_id, created_at DESC);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_source_unique ON point_ledger(source_system, source_id, source_version) WHERE source_system != '' AND source_id != '';
    #|CREATE TABLE IF NOT EXISTS balances (
    #|  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    #|  currency TEXT NOT NULL DEFAULT 'PTS',
    #|  opening_points INTEGER NOT NULL DEFAULT 0,
    #|  earned_points INTEGER NOT NULL DEFAULT 0,
    #|  reversed_in_points INTEGER NOT NULL DEFAULT 0,
    #|  spent_points INTEGER NOT NULL DEFAULT 0,
    #|  expired_points INTEGER NOT NULL DEFAULT 0,
    #|  reversed_out_points INTEGER NOT NULL DEFAULT 0,
    #|  closing_points INTEGER NOT NULL DEFAULT 0,
    #|  expiring_30d_points INTEGER NOT NULL DEFAULT 0,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  updated_at TEXT NOT NULL,
    #|  PRIMARY KEY (member_id, currency)
    #|);
    #|CREATE TABLE IF NOT EXISTS benefits (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  tier_code TEXT NOT NULL,
    #|  benefit_type TEXT NOT NULL DEFAULT 'discount',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  quota_per_cycle INTEGER NOT NULL DEFAULT 1,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS coupons (
    #|  id TEXT PRIMARY KEY,
    #|  coupon_code TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  points_cost INTEGER NOT NULL,
    #|  discount_value_cents INTEGER NOT NULL DEFAULT 0,
    #|  min_spend_cents INTEGER NOT NULL DEFAULT 0,
    #|  total_stock INTEGER NOT NULL,
    #|  reserved_stock INTEGER NOT NULL DEFAULT 0,
    #|  redeemed_stock INTEGER NOT NULL DEFAULT 0,
    #|  remaining_stock INTEGER NOT NULL,
    #|  per_member_limit INTEGER NOT NULL DEFAULT 2,
    #|  valid_from TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL,
    #|  channel_scope TEXT NOT NULL DEFAULT '全渠道',
    #|  store_scope TEXT NOT NULL DEFAULT '全门店',
    #|  status TEXT NOT NULL DEFAULT 'issued',
    #|  revoke_reason TEXT NOT NULL DEFAULT '',
    #|  revoked_by TEXT NOT NULL DEFAULT '',
    #|  revoked_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS redemptions (
    #|  id TEXT PRIMARY KEY,
    #|  redemption_no TEXT NOT NULL UNIQUE,
    #|  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    #|  coupon_id TEXT NOT NULL REFERENCES coupons(id),
    #|  coupon_code TEXT NOT NULL,
    #|  coupon_title TEXT NOT NULL,
    #|  quantity INTEGER NOT NULL DEFAULT 1,
    #|  points_spent INTEGER NOT NULL,
    #|  voucher_code TEXT NOT NULL UNIQUE,
    #|  status TEXT NOT NULL DEFAULT 'confirmed',
    #|  coupon_instance_status TEXT NOT NULL DEFAULT 'redeemed',
    #|  expires_at TEXT NOT NULL,
    #|  ledger_id TEXT NOT NULL DEFAULT '',
    #|  revoke_reason TEXT NOT NULL DEFAULT '',
    #|  idempotency_key TEXT NOT NULL DEFAULT '',
    #|  created_by TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_redemptions_member ON redemptions(member_id, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS consents (
    #|  id TEXT PRIMARY KEY,
    #|  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    #|  consent_type TEXT NOT NULL,
    #|  status TEXT NOT NULL,
    #|  channel TEXT NOT NULL DEFAULT '门店POS',
    #|  source_note TEXT NOT NULL DEFAULT '',
    #|  updated_by TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_consents_member ON consents(member_id, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS adjustments (
    #|  id TEXT PRIMARY KEY,
    #|  adjustment_no TEXT NOT NULL UNIQUE,
    #|  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    #|  points_delta INTEGER NOT NULL,
    #|  reason TEXT NOT NULL,
    #|  source_ref TEXT NOT NULL,
    #|  approver_userid INTEGER NOT NULL DEFAULT 0,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending_approval',
    #|  ledger_id TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
    #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS fraud_flags (
    #|  id TEXT PRIMARY KEY,
    #|  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    #|  flag_code TEXT NOT NULL UNIQUE,
    #|  severity TEXT NOT NULL DEFAULT 'high',
    #|  rule_triggered TEXT NOT NULL,
    #|  description TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  auto_froze_account INTEGER NOT NULL DEFAULT 1,
    #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
    #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS loyalty_events (
    #|  id TEXT PRIMARY KEY,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  member_id TEXT NOT NULL DEFAULT '',
    #|  event_type TEXT NOT NULL,
    #|  summary TEXT NOT NULL,
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_events_created ON loyalty_events(created_at DESC);
    #|CREATE TABLE IF NOT EXISTS expiry_runs (
    #|  id TEXT PRIMARY KEY,
    #|  run_key TEXT NOT NULL UNIQUE,
    #|  cutoff_date TEXT NOT NULL,
    #|  affected_members INTEGER NOT NULL DEFAULT 0,
    #|  affected_lots INTEGER NOT NULL DEFAULT 0,
    #|  total_expired_points INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  idem_key TEXT PRIMARY KEY,
    #|  route TEXT NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS outbox (
    #|  id TEXT PRIMARY KEY,
    #|  dedup_key TEXT NOT NULL UNIQUE,
    #|  member_id TEXT NOT NULL DEFAULT '',
    #|  target_userid INTEGER NOT NULL DEFAULT 0,
    #|  channel TEXT NOT NULL DEFAULT 'workspace_dm',
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS attachments (
    #|  id TEXT PRIMARY KEY,
    #|  file_key TEXT NOT NULL UNIQUE,
    #|  member_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL DEFAULT 'member',
    #|  entity_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  sha256_hex TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS saved_views (
    #|  id TEXT PRIMARY KEY,
    #|  owner_userid INTEGER NOT NULL,
    #|  name TEXT NOT NULL,
    #|  filters_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  nickname TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL,
    #|  store_scope TEXT NOT NULL DEFAULT '全门店',
    #|  can_export_unmasked INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(userid, role)
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM members;")
  if cnt > 0L {
    return
  }
  let seed_sql =
    #|INSERT INTO tier_rules (id, tier_code, tier_name, min_cycle_points, earn_multiplier_bps, cycle_months, grace_days, version, status, effective_from, frozen_at, benefits_summary, created_by, created_at) VALUES
    #|  ('tr-bronze-v1', 'bronze', '青铜会员', 0, 10000, 12, 30, 1, 'published', '2026-01-01', '2026-01-01T00:00:00Z', '基础消费 1.0x 积分、首单欢迎券', '系统初始化', '2026-01-01T00:00:00Z'),
    #|  ('tr-silver-v1', 'silver', '白银会员', 3000, 11000, 12, 30, 1, 'published', '2026-01-01', '2026-01-01T00:00:00Z', '消费 1.1x 积分、每月 1 次免费停车、生日月双倍积分', '系统初始化', '2026-01-01T00:00:00Z'),
    #|  ('tr-gold-v1', 'gold', '黄金会员', 10000, 12500, 12, 45, 1, 'published', '2026-01-01', '2026-01-01T00:00:00Z', '消费 1.25x 积分、免费停车 3 次/月、专属礼遇券与优先客服', '系统初始化', '2026-01-01T00:00:00Z'),
    #|  ('tr-platinum-v1', 'platinum', '铂金会员', 25000, 15000, 12, 60, 1, 'published', '2026-01-01', '2026-01-01T00:00:00Z', '消费 1.5x 积分、VIP 休息室不限次、专属礼宾与全年免运费', '系统初始化', '2026-01-01T00:00:00Z');
    #|
    #|INSERT INTO point_rules (id, rule_code, name, rule_type, channel_scope, store_scope, earn_rate_bps, rounding_mode, daily_cap_points, order_cap_points, expiry_days, stack_priority, allow_stack, version, status, effective_from, effective_to, frozen_at, created_by, created_at) VALUES
    #|  ('pr-std-v1', 'PR-STD-EARN', '全渠道标准消费积分规则', 'earn', '全渠道', '全门店', 10000, 'floor', 5000, 2000, 365, 10, 0, 1, 'published', '2026-01-01', '2026-12-31', '2026-01-01T00:00:00Z', '林总监', '2026-01-01T00:00:00Z'),
    #|  ('pr-wknd-v1', 'PR-WKND-2X', '周末旗舰店活动加赠规则', 'campaign_bonus', '门店POS', '天河万象城旗舰店', 20000, 'floor', 8000, 3000, 180, 20, 1, 1, 'published', '2026-05-01', '2026-06-30', '2026-04-28T09:00:00Z', '林总监', '2026-04-28T09:00:00Z'),
    #|  ('pr-summer-v2', 'PR-SUMMER-DRAFT', '暑期满额阶梯加赠规则（草稿）', 'campaign_bonus', '小程序', '全门店', 15000, 'round', 6000, 2500, 180, 15, 0, 2, 'draft', '2026-07-01', '2026-08-31', '', '王运营', '2026-05-05T10:00:00Z');
    #|
    #|INSERT INTO benefits (id, code, name, tier_code, benefit_type, description, quota_per_cycle, status, created_at) VALUES
    #|  ('ben-01', 'BEN-GOLD-PARK', '黄金会员免费停车 3 小时', 'gold', 'lounge', '天河万象城与核心旗舰店每月可享 3 次免费停车券兑换优先权', 36, 'active', '2026-01-01T00:00:00Z'),
    #|  ('ben-02', 'BEN-GOLD-BDAY', '生日季双倍积分礼遇', 'gold', 'birthday', '会员生日当月首笔消费自动叠加双倍积分并获赠百元满减券资格', 1, 'active', '2026-01-01T00:00:00Z'),
    #|  ('ben-03', 'BEN-PLAT-LOUNGE', '旗舰店 VIP 贵宾休息室', 'platinum', 'lounge', '本人及 1 名随行宾客凭电子会员卡全年不限次进入贵宾室', 99, 'active', '2026-01-01T00:00:00Z'),
    #|  ('ben-04', 'BEN-SILV-SHIP', '小程序商城每月免邮券', 'silver', 'shipping', '白银及以上等级每月发放 2 张全品类免运费权益', 24, 'active', '2026-01-01T00:00:00Z');
    #|
    #|INSERT INTO members (id, member_no, display_name, phone_raw, phone_masked, phone_last4, email_raw, email_masked, tier_code, tier_name, tier_cycle_start, tier_cycle_end, tier_snapshot_points, tier_rule_version, store_scope, channel_scope, status, freeze_reason, consent_loyalty, consent_marketing, consent_analytics, external_source_system, external_source_id, external_source_version, created_at, updated_at) VALUES
    #|  ('mem-728', 'M-TH-000728', '陈思远', '13800134728', '138****4728', '4728', 'chensiyuan@example.com', 'ch***@example.com', 'gold', '黄金会员', '2026-01-01', '2026-12-31', 13500, 1, '天河万象城旗舰店', '门店POS', 'active', '', 1, 1, 1, 'crm', 'CRM-CUST-000728', 'v2', '2026-01-05T09:30:00Z', '2026-05-06T14:20:00Z'),
    #|  ('mem-815', 'M-TH-000815', '林嘉欣', '13922886815', '139****6815', '6815', 'linjiaxin@example.com', 'li***@example.com', 'platinum', '铂金会员', '2026-01-01', '2026-12-31', 31640, 1, '天河万象城旗舰店', '小程序', 'active', '', 1, 1, 1, 'crm', 'CRM-CUST-000815', 'v1', '2026-01-12T11:00:00Z', '2026-05-05T18:10:00Z'),
    #|  ('mem-1042', 'M-SH-001042', '周明轩', '13651091042', '136****1042', '1042', 'zhoumx@example.com', 'zh***@example.com', 'silver', '白银会员', '2026-01-01', '2026-12-31', 5320, 1, '静安嘉里中心店', '门店POS', 'active', '', 1, 1, 1, 'crm', 'CRM-CUST-001042', 'v1', '2026-02-08T10:15:00Z', '2026-05-04T16:40:00Z'),
    #|  ('mem-1209', 'M-SZ-001209', '吴佩珊', '13580801209', '135****1209', '1209', 'wups@example.com', 'wu***@example.com', 'gold', '黄金会员', '2026-01-01', '2026-12-31', 11250, 1, '深圳万象天地店', '小程序', 'active', '', 1, 0, 1, 'crm', 'CRM-CUST-001209', 'v1', '2026-02-20T13:45:00Z', '2026-05-03T11:20:00Z'),
    #|  ('mem-1388', 'M-GZ-001388', '郑浩然', '13711221388', '137****1388', '1388', 'zhenghr@example.com', 'zh***@example.com', 'silver', '白银会员', '2026-01-01', '2026-12-31', 6180, 1, '珠江新城店', '门店POS', 'frozen', '疑似短时高频拆单刷分（10 分钟内 14 笔同额订单），冻结待人工复核', 1, 0, 0, 'crm', 'CRM-CUST-001388', 'v1', '2026-03-01T08:50:00Z', '2026-05-06T09:15:00Z'),
    #|  ('mem-512', 'M-BJ-000512', '苏晚晴', '18610080512', '186****0512', '0512', 'suwq@example.com', 'su***@example.com', 'bronze', '青铜会员', '2026-01-01', '2026-12-31', 1260, 1, '朝阳合生汇店', '小程序', 'active', '', 1, 1, 1, 'crm', 'CRM-CUST-000512', 'v1', '2025-04-01T09:00:00Z', '2026-04-28T15:00:00Z');
    #|
    #|INSERT INTO point_ledger (id, member_id, currency, entry_type, points_delta, balance_after, rule_id, rule_version, source_system, source_id, source_version, related_ledger_id, order_amount_cents, expires_at, expired_amount, store_scope, channel_scope, reason, status, approver_userid, approver_name, created_by, created_by_name, created_at) VALUES
    #|  ('ldg-728-01', 'mem-728', 'PTS', 'opening', 10000, 10000, 'pr-std-v1', 1, 'migration', 'OPEN-M-TH-000728', '1', '', 0, '2026-12-31', 0, '天河万象城旗舰店', '门店POS', '2026 年度期初结转积分', 'posted', 0, '', 0, '系统结转', '2026-01-01T00:05:00Z'),
    #|  ('ldg-728-02', 'mem-728', 'PTS', 'earn', 3180, 13180, 'pr-std-v1', 1, 'pos', 'ORD-260318-0412', '1', '', 254400, '2027-03-18', 0, '天河万象城旗舰店', '门店POS', '门店消费入账（黄金 1.25x 倍率）', 'posted', 0, '', 0, 'POS同步', '2026-03-18T15:40:00Z'),
    #|  ('ldg-728-03', 'mem-728', 'PTS', 'spend', -1000, 12180, '', 1, 'loyalty', 'RED-260412-001', '1', '', 0, '', 0, '天河万象城旗舰店', '小程序', '兑换万象城 3 小时免费停车券 ×2', 'posted', 0, '', 0, '自助兑换', '2026-04-12T13:10:00Z'),
    #|  ('ldg-728-04', 'mem-728', 'PTS', 'earn', 320, 12500, 'pr-std-v1', 1, 'pos', 'ORD-260506-1028', '1', '', 25600, '2027-05-06', 0, '天河万象城旗舰店', '门店POS', '订单 ORD-260506-1028 消费入账（¥256 × 1.25x）', 'posted', 0, '', 0, 'POS同步', '2026-05-06T14:20:00Z'),
    #|  ('ldg-815-01', 'mem-815', 'PTS', 'opening', 26000, 26000, 'pr-std-v1', 1, 'migration', 'OPEN-M-TH-000815', '1', '', 0, '2026-12-31', 0, '天河万象城旗舰店', '小程序', '2026 年度期初结转积分', 'posted', 0, '', 0, '系统结转', '2026-01-01T00:05:00Z'),
    #|  ('ldg-815-02', 'mem-815', 'PTS', 'earn', 5640, 31640, 'pr-std-v1', 1, 'miniapp', 'ORD-260420-2091', '1', '', 376000, '2027-04-20', 0, '天河万象城旗舰店', '小程序', '春季新品套装消费入账（铂金 1.5x）', 'posted', 0, '', 0, '小程序同步', '2026-04-20T19:22:00Z'),
    #|  ('ldg-815-03', 'mem-815', 'PTS', 'spend', -3000, 28640, '', 1, 'loyalty', 'RED-260502-008', '1', '', 0, '', 0, '天河万象城旗舰店', '小程序', '兑换满 300 减 50 礼遇券 C-50OFF-2606', 'posted', 0, '', 0, '自助兑换', '2026-05-02T10:05:00Z'),
    #|  ('ldg-1042-01', 'mem-1042', 'PTS', 'opening', 4000, 4000, 'pr-std-v1', 1, 'migration', 'OPEN-M-SH-001042', '1', '', 0, '2026-12-31', 0, '静安嘉里中心店', '门店POS', '2026 年度期初结转', 'posted', 0, '', 0, '系统结转', '2026-02-08T10:15:00Z'),
    #|  ('ldg-1042-02', 'mem-1042', 'PTS', 'earn', 1320, 5320, 'pr-std-v1', 1, 'pos', 'ORD-260425-0719', '1', '', 120000, '2027-04-25', 0, '静安嘉里中心店', '门店POS', '门店消费入账（白银 1.1x）', 'posted', 0, '', 0, 'POS同步', '2026-04-25T16:30:00Z'),
    #|  ('ldg-1042-03', 'mem-1042', 'PTS', 'reverse_out', -500, 4820, 'pr-std-v1', 1, 'pos', 'ORD-260425-0719', 'refund-1', 'ldg-1042-02', 45454, '', 0, '静安嘉里中心店', '门店POS', '部分退货冲正 500 分', 'posted', 0, '', 0, '售后同步', '2026-04-27T11:12:00Z'),
    #|  ('ldg-1209-01', 'mem-1209', 'PTS', 'opening', 8000, 8000, 'pr-std-v1', 1, 'migration', 'OPEN-M-SZ-001209', '1', '', 0, '2026-12-31', 0, '深圳万象天地店', '小程序', '2026 年度期初结转', 'posted', 0, '', 0, '系统结转', '2026-02-20T13:45:00Z'),
    #|  ('ldg-1209-02', 'mem-1209', 'PTS', 'earn', 2250, 10250, 'pr-std-v1', 1, 'miniapp', 'ORD-260418-3310', '1', '', 180000, '2027-04-18', 0, '深圳万象天地店', '小程序', '小程序下单入账（黄金 1.25x）', 'posted', 0, '', 0, '小程序同步', '2026-04-18T20:10:00Z'),
    #|  ('ldg-1209-03', 'mem-1209', 'PTS', 'spend', -800, 9450, '', 1, 'loyalty', 'RED-260430-015', '1', '', 0, '', 0, '深圳万象天地店', '小程序', '兑换旗舰店手冲咖啡兑换券', 'posted', 0, '', 0, '自助兑换', '2026-04-30T15:30:00Z'),
    #|  ('ldg-1388-01', 'mem-1388', 'PTS', 'opening', 1500, 1500, 'pr-std-v1', 1, 'migration', 'OPEN-M-GZ-001388', '1', '', 0, '2026-12-31', 0, '珠江新城店', '门店POS', '期初结转', 'posted', 0, '', 0, '系统结转', '2026-03-01T08:50:00Z'),
    #|  ('ldg-1388-02', 'mem-1388', 'PTS', 'earn', 4680, 6180, 'pr-std-v1', 1, 'pos', 'ORD-260506-0899', '1', '', 425455, '2027-05-06', 0, '珠江新城店', '门店POS', '异常拆单入账（已触发刷分风控冻结）', 'posted', 0, '', 0, 'POS同步', '2026-05-06T09:10:00Z'),
    #|  ('ldg-512-01', 'mem-512', 'PTS', 'opening', 1000, 1000, 'pr-std-v1', 1, 'migration', 'OPEN-M-BJ-000512', '1', '', 0, '2026-12-31', 0, '朝阳合生汇店', '小程序', '期初结转', 'posted', 0, '', 0, '系统结转', '2025-04-01T09:00:00Z'),
    #|  ('ldg-512-02', 'mem-512', 'PTS', 'earn', 260, 1260, 'pr-std-v1', 1, 'miniapp', 'ORD-250430-0091', '1', '', 26000, '2026-04-30', 0, '朝阳合生汇店', '小程序', '去年度消费积分（已到 2026-04-30 过期日，待夜间任务结算）', 'posted', 0, '', 0, '小程序同步', '2025-04-30T14:00:00Z');
    #|
    #|INSERT INTO balances (member_id, currency, opening_points, earned_points, reversed_in_points, spent_points, expired_points, reversed_out_points, closing_points, expiring_30d_points, version, updated_at) VALUES
    #|  ('mem-728', 'PTS', 10000, 3500, 0, 1000, 0, 0, 12500, 0, 4, '2026-05-06T14:20:00Z'),
    #|  ('mem-815', 'PTS', 26000, 5640, 0, 3000, 0, 0, 28640, 0, 3, '2026-05-02T10:05:00Z'),
    #|  ('mem-1042', 'PTS', 4000, 1320, 0, 0, 0, 500, 4820, 0, 3, '2026-04-27T11:12:00Z'),
    #|  ('mem-1209', 'PTS', 8000, 2250, 0, 800, 0, 0, 9450, 0, 3, '2026-04-30T15:30:00Z'),
    #|  ('mem-1388', 'PTS', 1500, 4680, 0, 0, 0, 0, 6180, 0, 2, '2026-05-06T09:10:00Z'),
    #|  ('mem-512', 'PTS', 1000, 260, 0, 0, 0, 0, 1260, 260, 2, '2026-04-28T15:00:00Z');
    #|
    #|INSERT INTO coupons (id, coupon_code, title, description, points_cost, discount_value_cents, min_spend_cents, total_stock, reserved_stock, redeemed_stock, remaining_stock, per_member_limit, valid_from, expires_at, channel_scope, store_scope, status, revoke_reason, revoked_by, revoked_at, created_at, updated_at) VALUES
    #|  ('cpn-50off', 'C-50OFF-2606', '满 300 减 50 礼遇券', '全渠道正价商品满 ¥300 立减 ¥50，需 3,000 积分兑换，2026 年 6 月 30 日到期', 3000, 5000, 30000, 200, 0, 52, 148, 2, '2026-05-01', '2026-06-30', '全渠道', '全门店', 'issued', '', '', '', '2026-04-25T09:00:00Z', '2026-05-06T10:00:00Z'),
    #|  ('cpn-coffee', 'C-COFFEE-2606', '旗舰店手冲咖啡兑换券', '凭兑换凭证至天河万象城或静安嘉里门店吧台免费领取当季手冲一杯', 800, 3800, 0, 500, 0, 188, 312, 5, '2026-05-01', '2026-06-30', '门店POS', '全门店', 'issued', '', '', '', '2026-04-25T09:05:00Z', '2026-05-05T16:20:00Z'),
    #|  ('cpn-parking', 'C-VIP-PARKING', '万象城 3 小时免费停车券', '天河万象城旗舰店专属停车减免凭证，自动绑定车牌核销', 500, 2400, 0, 300, 0, 60, 240, 4, '2026-04-01', '2026-07-31', '小程序', '天河万象城旗舰店', 'issued', '', '', '', '2026-04-01T08:00:00Z', '2026-05-04T11:30:00Z'),
    #|  ('cpn-bday', 'C-BIRTHDAY-100', '生日季百元满减礼券', '满 ¥600 减 ¥100，仅限黄金及以上会员兑换', 5000, 10000, 60000, 50, 0, 32, 18, 1, '2026-05-01', '2026-08-31', '全渠道', '全门店', 'issued', '', '', '', '2026-04-28T10:00:00Z', '2026-05-06T08:40:00Z'),
    #|  ('cpn-revoked', 'C-FLASH-REVOKED', '五一快闪加赠券（已撤销）', '原定五一快闪活动发放，因满减门槛勘误由运营审批撤回', 1500, 3000, 15000, 100, 0, 0, 100, 1, '2026-05-01', '2026-05-15', '小程序', '全门店', 'revoked', '活动门槛配置勘误，审批统一撤回', '林总监', '2026-05-01T08:30:00Z', '2026-04-29T18:00:00Z', '2026-05-01T08:30:00Z');
    #|
    #|INSERT INTO redemptions (id, redemption_no, member_id, coupon_id, coupon_code, coupon_title, quantity, points_spent, voucher_code, status, coupon_instance_status, expires_at, ledger_id, revoke_reason, idempotency_key, created_by, created_at, updated_at) VALUES
    #|  ('red-01', 'RED-260412-001', 'mem-728', 'cpn-parking', 'C-VIP-PARKING', '万象城 3 小时免费停车券', 2, 1000, 'VCH-TH-88412A', 'fulfilled', 'redeemed', '2026-07-31', 'ldg-728-03', '', 'seed-red-01', '自助兑换', '2026-04-12T13:10:00Z', '2026-04-12T13:10:00Z'),
    #|  ('red-02', 'RED-260502-008', 'mem-815', 'cpn-50off', 'C-50OFF-2606', '满 300 减 50 礼遇券', 1, 3000, 'VCH-TH-99205B', 'confirmed', 'issued', '2026-06-30', 'ldg-815-03', '', 'seed-red-02', '自助兑换', '2026-05-02T10:05:00Z', '2026-05-02T10:05:00Z'),
    #|  ('red-03', 'RED-260430-015', 'mem-1209', 'cpn-coffee', 'C-COFFEE-2606', '旗舰店手冲咖啡兑换券', 1, 800, 'VCH-SZ-77319C', 'fulfilled', 'redeemed', '2026-06-30', 'ldg-1209-03', '', 'seed-red-03', '自助兑换', '2026-04-30T15:30:00Z', '2026-04-30T15:30:00Z');
    #|
    #|INSERT INTO consents (id, member_id, consent_type, status, channel, source_note, updated_by, created_at) VALUES
    #|  ('cns-01', 'mem-728', 'loyalty_program', 'granted', '门店POS', '门店入会扫码签署会员积分条款 v2.1', '会员本人', '2026-01-05T09:30:00Z'),
    #|  ('cns-02', 'mem-728', 'marketing', 'granted', '小程序', '允许接收礼遇券与活动提醒', '会员本人', '2026-01-05T09:31:00Z'),
    #|  ('cns-03', 'mem-1209', 'loyalty_program', 'granted', '小程序', '签署基础会员服务协议', '会员本人', '2026-02-20T13:45:00Z'),
    #|  ('cns-04', 'mem-1209', 'marketing', 'withdrawn', '小程序隐私中心', '客户主动撤回营销触达同意，已停止营销通知', '会员本人', '2026-05-03T11:20:00Z');
    #|
    #|INSERT INTO adjustments (id, adjustment_no, member_id, points_delta, reason, source_ref, approver_userid, approver_name, status, ledger_id, created_by, created_by_name, reviewed_by, reviewed_by_name, review_note, created_at, updated_at) VALUES
    #|  ('adj-01', 'ADJ-260505-001', 'mem-1042', 600, '静安门店 POS 网络波动漏记活动加赠积分，按客诉工单补发 600 分', 'CS-TICKET-260505-88', 1, '林审批官', 'pending_approval', '', 2, '王运营', 0, '', '', '2026-05-05T14:30:00Z', '2026-05-05T14:30:00Z'),
    #|  ('adj-02', 'ADJ-260501-002', 'mem-728', 200, '五一门店排队延时服务致歉补偿（已批准入账示范）', 'CS-TICKET-260501-12', 1, '林审批官', 'rejected', '', 2, '王运营', 1, '林审批官', '该订单已通过活动规则自动补足，驳回重复补偿', '2026-05-01T16:00:00Z', '2026-05-01T17:10:00Z');
    #|
    #|INSERT INTO fraud_flags (id, member_id, flag_code, severity, rule_triggered, description, status, auto_froze_account, reviewed_by, reviewed_by_name, review_note, created_at, updated_at) VALUES
    #|  ('frd-01', 'mem-1388', 'FRD-260506-001', 'high', 'RULE_VELOCITY_SPLIT_ORDER', '同一会员 10 分钟内在珠江新城店连续提交 14 笔 ¥300 同额订单获取 4,680 分，系统已自动冻结账户待人工审核，原流水保持完整留证', 'open', 1, 0, '', '', '2026-05-06T09:15:00Z', '2026-05-06T09:15:00Z');
    #|
    #|INSERT INTO outbox (id, dedup_key, member_id, target_userid, channel, title, body, status, attempts, last_error, created_at, updated_at) VALUES
    #|  ('obx-01', 'earn:ldg-728-04', 'mem-728', 0, 'member_notice', '积分入账通知 · M-TH-000728', '订单 ORD-260506-1028 已入账 320 积分，当前可用余额 12,500 分。', 'sent', 1, '', '2026-05-06T14:20:02Z', '2026-05-06T14:20:05Z'),
    #|  ('obx-02', 'adj:adj-01', 'mem-1042', 1, 'workspace_dm', '待审批人工积分补偿 · ADJ-260505-001', '会员周明轩（M-SH-001042）申请补偿 +600 分，来源工单 CS-TICKET-260505-88，请审批。', 'failed', 1, 'awaiting_bot_config', '2026-05-05T14:30:05Z', '2026-05-05T14:31:00Z'),
    #|  ('obx-03', 'fraud:frd-01', 'mem-1388', 1, 'workspace_dm', '刷分风控冻结告警 · M-GZ-001388', '账户郑浩然触发高频拆单规则并已自动冻结，请风控官尽快复核。', 'pending', 0, '', '2026-05-06T09:15:05Z', '2026-05-06T09:15:05Z');
    #|
    #|INSERT INTO loyalty_events (id, entity_type, entity_id, member_id, event_type, summary, payload_json, actor_userid, actor_name, created_at) VALUES
    #|  ('evt-01', 'ledger', 'ldg-728-04', 'mem-728', 'points_earned', '会员 M-TH-000728 订单 ORD-260506-1028 入账 +320 分（余额 12,500 分）', '{"sourceId":"ORD-260506-1028","points":320}', 0, 'POS同步', '2026-05-06T14:20:00Z'),
    #|  ('evt-02', 'fraud_flag', 'frd-01', 'mem-1388', 'account_frozen', '会员 M-GZ-001388 触发疑似刷分规则 RULE_VELOCITY_SPLIT_ORDER，账户已冻结待审', '{"flagCode":"FRD-260506-001"}', 0, '风控引擎', '2026-05-06T09:15:00Z'),
    #|  ('evt-03', 'adjustment', 'adj-01', 'mem-1042', 'adjustment_submitted', '提交人工补偿申请 ADJ-260505-001（+600 分），等待审批生效', '{"adjustmentNo":"ADJ-260505-001","pointsDelta":600}', 2, '王运营', '2026-05-05T14:30:00Z'),
    #|  ('evt-04', 'consent', 'cns-04', 'mem-1209', 'consent_withdrawn', '会员 M-SZ-001209 撤回营销触达同意', '{"consentType":"marketing","status":"withdrawn"}', 0, '会员本人', '2026-05-03T11:20:00Z'),
    #|  ('evt-05', 'coupon', 'cpn-revoked', '', 'coupon_revoked', '撤销优惠券 C-FLASH-REVOKED：活动门槛配置勘误，审批统一撤回', '{"couponCode":"C-FLASH-REVOKED"}', 1, '林总监', '2026-05-01T08:30:00Z');
  exec_sql(self.conn, seed_sql)
}

///|
pub fn Store::get_meta(self : Store, key : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT v FROM meta_kv WHERE k = ?1;") catch {
    _ => return ""
  }
  bind_str(stmt, 1, key)
  let mut out = ""
  let has = next_row(stmt)
  if has {
    out = col_str(stmt, 0)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::set_meta(
  self : Store,
  key : String,
  val : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO meta_kv (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v;",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, val)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_str = self.get_meta("bot_id")
  let id = @string.parse_int(id_str) catch { _ => 0 }
  let name = self.get_meta("bot_name")
  let token = self.get_meta("bot_token")
  { id, name, token }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_meta("bot_id", cfg.id.to_string())
  self.set_meta("bot_name", cfg.name)
  self.set_meta("bot_token", cfg.token)
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let raw = self.get_meta("known_admins")
  let ids = @plugin_kit.parse_admin_ids(raw)
  if !ids.contains(userid) {
    ids.push(userid)
    let parts = ids.map(fn(x) { x.to_string() })
    self.set_meta("known_admins", parts.join(","))
  }
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  @plugin_kit.parse_admin_ids(self.get_meta("known_admins"))
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBinding] {
  let out : Array[RoleBinding] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, nickname, role, store_scope, can_export_unmasked, created_at FROM role_bindings WHERE userid = ?1;",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, userid)
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      nickname: col_str(stmt, 2),
      role: col_str(stmt, 3),
      store_scope: col_str(stmt, 4),
      can_export_unmasked: col_bool(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_role_bindings(self : Store) -> Array[RoleBinding] {
  let out : Array[RoleBinding] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, nickname, role, store_scope, can_export_unmasked, created_at FROM role_bindings ORDER BY created_at DESC;",
  ) catch {
    _ => return out
  }
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      nickname: col_str(stmt, 2),
      role: col_str(stmt, 3),
      store_scope: col_str(stmt, 4),
      can_export_unmasked: col_bool(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::upsert_role_binding(
  self : Store,
  userid : Int32,
  nickname : String,
  role : String,
  store_scope : String,
  can_export_unmasked : Bool,
) -> RoleBinding raise @plugin_kit.ApiFail {
  let id = self.next_id("rb")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings (id, userid, nickname, role, store_scope, can_export_unmasked, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(userid, role) DO UPDATE SET nickname = excluded.nickname, store_scope = excluded.store_scope, can_export_unmasked = excluded.can_export_unmasked;",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, nickname)
  bind_str(stmt, 4, role)
  bind_str(stmt, 5, store_scope)
  bind_bool(stmt, 6, can_export_unmasked)
  bind_str(stmt, 7, now)
  step_and_finalize(stmt)
  {
    id,
    userid,
    nickname,
    role,
    store_scope,
    can_export_unmasked,
    created_at: now,
  }
}

///|
pub fn Store::pending_action_count(self : Store) -> Int32 {
  let adj = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM adjustments WHERE status = 'pending_approval';",
  ) catch {
    _ => 0L
  }
  let frd = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM fraud_flags WHERE status IN ('open', 'reviewing');",
  ) catch {
    _ => 0L
  }
  (adj + frd).to_int()
}

///|
pub fn Store::append_event(
  self : Store,
  entity_type : String,
  entity_id : String,
  member_id : String,
  event_type : String,
  summary : String,
  payload_json : String,
  actor_userid : Int32,
  actor_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  let id = self.next_id("evt")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO loyalty_events (id, entity_type, entity_id, member_id, event_type, summary, payload_json, actor_userid, actor_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10);",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, entity_type)
  bind_str(stmt, 3, entity_id)
  bind_str(stmt, 4, member_id)
  bind_str(stmt, 5, event_type)
  bind_str(stmt, 6, summary)
  bind_str(stmt, 7, payload_json)
  bind_int(stmt, 8, actor_userid)
  bind_str(stmt, 9, actor_name)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  dedup_key : String,
  member_id : String,
  target_userid : Int32,
  channel : String,
  title : String,
  body : String,
) -> Unit raise @plugin_kit.ApiFail {
  let id = self.next_id("obx")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox (id, dedup_key, member_id, target_userid, channel, title, body, status, attempts, last_error, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', 0, '', ?8, ?9);",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, dedup_key)
  bind_str(stmt, 3, member_id)
  bind_int(stmt, 4, target_userid)
  bind_str(stmt, 5, channel)
  bind_str(stmt, 6, title)
  bind_str(stmt, 7, body)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_outbox(
  self : Store,
  status_filter~ : String = "",
  limit~ : Int32 = 50,
) -> Array[OutboxRecord] raise @plugin_kit.ApiFail {
  let out : Array[OutboxRecord] = []
  let sql = if status_filter != "" {
    "SELECT id, dedup_key, member_id, target_userid, channel, title, body, status, attempts, last_error, created_at, updated_at FROM outbox WHERE status = ?1 ORDER BY created_at DESC LIMIT ?2;"
  } else {
    "SELECT id, dedup_key, member_id, target_userid, channel, title, body, status, attempts, last_error, created_at, updated_at FROM outbox ORDER BY created_at DESC LIMIT ?1;"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if status_filter != "" {
    bind_str(stmt, 1, status_filter)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  while next_row(stmt) {
    out.push({
      id: col_str(stmt, 0),
      dedup_key: col_str(stmt, 1),
      member_id: col_str(stmt, 2),
      target_userid: col_int(stmt, 3),
      channel: col_str(stmt, 4),
      title: col_str(stmt, 5),
      body: col_str(stmt, 6),
      status: col_str(stmt, 7),
      attempts: col_int(stmt, 8),
      last_error: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
      updated_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::mark_outbox_status(
  self : Store,
  id : String,
  status : String,
  last_error : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox SET status = ?1, attempts = attempts + 1, last_error = ?2, updated_at = ?3 WHERE id = ?4;",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::retry_outbox(
  self : Store,
  id : String,
) -> OutboxRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox SET status = 'pending', last_error = '', updated_at = ?1 WHERE id = ?2;",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, id)
  step_and_finalize(stmt)
  let items = self.list_outbox(limit=200)
  for item in items {
    if item.id == id {
      return item
    }
  }
  raise @plugin_kit.NotFound("未找到通知记录: \{id}")
}

///|
/// Idempotency lookup: returns None if unseen, Some((status, json)) if exact match,
/// or raises 409 Conflict if same key was used with a different payload.
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let full_key = "\{route}::\{idem_key}"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idem_key = ?1;",
  )
  bind_str(stmt, 1, full_key)
  let found = next_row(stmt)
  if !found {
    finish_stmt(stmt)
    return None
  }
  let stored_hash = col_str(stmt, 0)
  let status_code = col_int(stmt, 1)
  let resp_json = col_str(stmt, 2)
  finish_stmt(stmt)
  if stored_hash != payload_hash {
    raise @plugin_kit.Conflict(
      "IDEMPOTENCY_PAYLOAD_MISMATCH",
      "相同幂等键提交了不同请求载荷，已拒绝重复执行",
    )
  }
  Some((status_code, resp_json))
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return
  }
  let full_key = "\{route}::\{idem_key}"
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idem_key, route, payload_hash, status_code, response_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6);",
  )
  bind_str(stmt, 1, full_key)
  bind_str(stmt, 2, route)
  bind_str(stmt, 3, payload_hash)
  bind_int(stmt, 4, status_code)
  bind_str(stmt, 5, response_json)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)
}
