///|
/// SQLite WAL persistence layer for DooTask Vault.
/// 100% schema-compatible with Vault 0.1.0 Node.js SQLite database (`vault.db`).

///|
pub struct Store {
  conn : @sqlite3.Connection
  crypto : VaultCrypto
}

///|
pub(all) struct ScanCredRow {
  id : String
  vault_id : String
  vault_name : String
  title : String
  cred_type : String
  expires_at : String?
  remind_days : Int32
  last_reminded_at : String?
  last_expired_reminded_at : String?
}

///|
pub(all) struct CredentialJoinRow {
  id : String
  vault_id : String
  vault_name : String
  vault_color : String
  cred_type : String
  title : String
  username : String
  url : String
  host : String
  port : String
  tags_json : String
  has_totp : Bool
  has_password : Bool
  has_api_key : Bool
  has_private_key : Bool
  has_certificate : Bool
  has_notes : Bool
  password_strength : String
  expires_at : String?
  remind_days : Int32
  secret_ciphertext : String
  created_by : Int32?
  updated_by : Int32?
  created_at : String
  updated_at : String
}

///|
fn exec_sql(
  conn : @sqlite3.Connection,
  sql : String,
) -> Unit raise @plugin_kit.ApiFail {
  let mut remaining : StringView = sql[:]
  while true {
    let next = conn.prepare_next(remaining) catch {
      e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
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
fn col_val(stmt : @sqlite3.Statement, idx : Int32) -> @sqlite3.Value {
  stmt.column(index=idx) catch { _ => @sqlite3.Value::Null }
}

///|
fn col_str(stmt : @sqlite3.Statement, idx : Int32) -> String {
  match col_val(stmt, idx) {
    Text(s) => s
    Integer(n) => n.to_string()
    Real(d) => d.to_string()
    _ => ""
  }
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, idx : Int32) -> String? {
  match col_val(stmt, idx) {
    Text(s) => Some(s)
    _ => None
  }
}

///|
fn col_i64(stmt : @sqlite3.Statement, idx : Int32) -> Int64 {
  match col_val(stmt, idx) {
    Integer(n) => n
    Real(d) => d.to_int64()
    _ => 0L
  }
}

///|
fn col_i32(stmt : @sqlite3.Statement, idx : Int32) -> Int32 {
  col_i64(stmt, idx).to_int()
}

///|
fn col_opt_i32(stmt : @sqlite3.Statement, idx : Int32) -> Int32? {
  match col_val(stmt, idx) {
    Integer(n) => Some(n.to_int())
    Real(d) => Some(d.to_int())
    _ => None
  }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  idx : Int32,
  val : String?,
) -> Unit {
  match val {
    Some(s) => stmt.bind(index=idx, s) catch { _ => () }
    None => stmt.bind(index=idx, @sqlite3.Value::Null) catch { _ => () }
  }
}

///|
pub fn Store::open(
  db_path : String,
  crypto : VaultCrypto,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\n" +
    "PRAGMA synchronous = NORMAL;\n" +
    "PRAGMA foreign_keys = ON;\n" +
    "PRAGMA busy_timeout = 5000;",
  )
  let store : Store = { conn, crypto }
  store.migrate()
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
pub fn Store::exec_raw(self : Store, sql : String) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, sql)
}

///|
pub fn Store::journal_mode(self : Store) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("PRAGMA journal_mode") catch {
    e => raise @plugin_kit.Internal("journal_mode: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("journal_mode step: \{@debug.to_string(e)}")
  }
  if has {
    col_str(stmt, 0)
  } else {
    ""
  }
}

///|
fn Store::with_immediate_tx(
  self : Store,
  body : () -> Unit raise @plugin_kit.ApiFail,
) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer {
    exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
  }
  body()
  exec_sql(self.conn, "COMMIT;")
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS vaults (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  color TEXT NOT NULL DEFAULT '#84C56A',
    #|  created_by INTEGER,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS vault_members (
    #|  id TEXT PRIMARY KEY,
    #|  vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
    #|  target_type TEXT NOT NULL CHECK(target_type IN ('user', 'department')),
    #|  target_id INTEGER NOT NULL,
    #|  target_name TEXT NOT NULL DEFAULT '',
    #|  target_avatar TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL CHECK(role IN ('viewer', 'editor', 'admin')),
    #|  added_by INTEGER,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(vault_id, target_type, target_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_vault_members_vault
    #|  ON vault_members(vault_id);
    #|CREATE INDEX IF NOT EXISTS idx_vault_members_target
    #|  ON vault_members(target_type, target_id);
    #|CREATE TABLE IF NOT EXISTS credentials (
    #|  id TEXT PRIMARY KEY,
    #|  vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
    #|  type TEXT NOT NULL CHECK(type IN ('login', 'api_key', 'server', 'ssl_cert', 'secure_note')),
    #|  title TEXT NOT NULL,
    #|  username TEXT NOT NULL DEFAULT '',
    #|  url TEXT NOT NULL DEFAULT '',
    #|  host TEXT NOT NULL DEFAULT '',
    #|  port TEXT NOT NULL DEFAULT '',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  has_totp INTEGER NOT NULL DEFAULT 0,
    #|  has_password INTEGER NOT NULL DEFAULT 0,
    #|  has_api_key INTEGER NOT NULL DEFAULT 0,
    #|  has_private_key INTEGER NOT NULL DEFAULT 0,
    #|  has_certificate INTEGER NOT NULL DEFAULT 0,
    #|  has_notes INTEGER NOT NULL DEFAULT 0,
    #|  password_strength TEXT NOT NULL DEFAULT 'none',
    #|  expires_at TEXT,
    #|  remind_days INTEGER NOT NULL DEFAULT 14,
    #|  last_reminded_at TEXT,
    #|  last_expired_reminded_at TEXT,
    #|  secret_ciphertext TEXT NOT NULL,
    #|  created_by INTEGER,
    #|  updated_by INTEGER,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_credentials_vault
    #|  ON credentials(vault_id, updated_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_credentials_expires
    #|  ON credentials(expires_at);
    #|CREATE TABLE IF NOT EXISTS audit_logs (
    #|  id TEXT PRIMARY KEY,
    #|  vault_id TEXT,
    #|  vault_name TEXT NOT NULL DEFAULT '',
    #|  item_id TEXT,
    #|  item_title TEXT NOT NULL DEFAULT '',
    #|  action TEXT NOT NULL,
    #|  detail TEXT NOT NULL DEFAULT '',
    #|  actor_id INTEGER,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  actor_avatar TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_created
    #|  ON audit_logs(created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_audit_vault
    #|  ON audit_logs(vault_id, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn offset_days_ymd(days : Int64) -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_ms() + days * DAY_MS)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = {
    let stmt = self.conn.prepare("SELECT COUNT(*) FROM vaults") catch {
      e => raise @plugin_kit.Internal("seed count: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    if (stmt.step() catch { _ => false }) {
      col_i32(stmt, 0)
    } else {
      0
    }
  }
  if cnt > 0 {
    return
  }

  let now_iso = @plugin_kit.now_iso()
  self.with_immediate_tx(() => {
    let ins_vault = self.conn.prepare(
      "INSERT INTO vaults (id, name, description, color, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6)",
    ) catch {
      e => raise @plugin_kit.Internal("seed vault prep: \{@debug.to_string(e)}")
    }
    defer (ins_vault.finalize() catch { _ => () })

    let seed_vaults : Array[(String, String, String, String)] = [
      (
        "v_demo_ops",
        "运维与云服务（示例）",
        "存放云平台密钥、生产服务器 SSH、SSL 证书与数据库连接（演示保险库）",
        "#2F7AE5",
      ),
      (
        "v_demo_media",
        "运营社媒账号（示例）",
        "存放微信公众号、小红书、抖音等团队共享运营账号与 2FA 动态码（演示保险库）",
        "#84C56A",
      ),
    ]
    for v in seed_vaults {
      ins_vault.reset() catch { _ => () }
      ins_vault.bind(index=1, v.0) catch { _ => () }
      ins_vault.bind(index=2, v.1) catch { _ => () }
      ins_vault.bind(index=3, v.2) catch { _ => () }
      ins_vault.bind(index=4, v.3) catch { _ => () }
      ins_vault.bind(index=5, now_iso) catch { _ => () }
      ins_vault.bind(index=6, now_iso) catch { _ => () }
      let _ = ins_vault.step() catch {
        e => raise @plugin_kit.Internal("seed vault: \{@debug.to_string(e)}")
      }
    }

    let ins_cred = self.conn.prepare(
      "INSERT INTO credentials (id, vault_id, type, title, username, url, host, port, tags_json, has_totp, has_password, has_api_key, has_private_key, has_certificate, has_notes, password_strength, expires_at, remind_days, secret_ciphertext, created_by, updated_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, NULL, NULL, ?20, ?21)",
    ) catch {
      e => raise @plugin_kit.Internal("seed cred prep: \{@debug.to_string(e)}")
    }
    defer (ins_cred.finalize() catch { _ => () })

    let demo_items : Array[
      (
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        Array[String],
        String?,
        Int32,
        SecretPayload,
      ),
    ] = [
      (
        "cred_demo_wechat_2fa",
        "v_demo_media",
        "login",
        "微信公众号主号（示例 · 含 2FA 动态码）",
        "media-demo@example.com",
        "https://mp.weixin.qq.com",
        "",
        "",
        ["示例数据", "2FA", "公众号"],
        Some(offset_days_ymd(90L)),
        14,
        {
          password: Some("Demo#WeChat2026!Safe"),
          api_key: None,
          totp_secret: Some(
            "otpauth://totp/WeChatMP:media-demo@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=WeChatMP&algorithm=SHA1&digits=6&period=30",
          ),
          private_key: None,
          certificate: None,
          passphrase: None,
          notes: Some(
            "【演示数据】配置了标准 RFC 6238 测试密钥，点击「获取动态验证码」可实时体验 6 位 2FA 验证码与 30 秒倒计时。",
          ),
        },
      ),
      (
        "cred_demo_ssl_expiring",
        "v_demo_ops",
        "ssl_cert",
        "阿里云 *.example.com SSL 证书与 API Key（示例 · 即将到期）",
        "ops-cert-bot",
        "https://yundun.console.aliyun.com",
        "*.example.com",
        "443",
        ["示例数据", "即将到期", "SSL"],
        Some(offset_days_ymd(5L)),
        14,
        {
          password: None,
          api_key: Some("DEMO-AK-LTAI5tExampleKeyOnlyNotReal001"),
          totp_secret: None,
          private_key: Some(
            "-----BEGIN PRIVATE KEY-----\nDEMO-PRIVATE-KEY-EXAMPLE-ONLY-DO-NOT-USE\n-----END PRIVATE KEY-----",
          ),
          certificate: Some(
            "-----BEGIN CERTIFICATE-----\nDEMO-WILDCARD-CERT-EXAMPLE-ONLY\n-----END CERTIFICATE-----",
          ),
          passphrase: None,
          notes: Some(
            "【演示数据】距到期仅剩 5 天，用于演示到期轮换预警与角标计数。",
          ),
        },
      ),
      (
        "cred_demo_prod_ssh",
        "v_demo_ops",
        "server",
        "生产跳板机 Bastion SSH（示例）",
        "deploy",
        "",
        "bastion.demo.internal",
        "2222",
        ["示例数据", "SSH", "生产环境"],
        Some(offset_days_ymd(120L)),
        30,
        {
          password: Some("Demo$Bastion99!RotateMe"),
          api_key: None,
          totp_secret: None,
          private_key: Some(
            "-----BEGIN OPENSSH PRIVATE KEY-----\nDEMO-SSH-KEY-FOR-TESTING-ONLY\n-----END OPENSSH PRIVATE KEY-----",
          ),
          certificate: None,
          passphrase: Some("DemoPassphrase#2026"),
          notes: Some(
            "【演示数据】仅限堡垒机白名单 IP 访问，每季度轮换一次密钥。",
          ),
        },
      ),
      (
        "cred_demo_social_xhs",
        "v_demo_media",
        "login",
        "小红书 / 抖音品牌蓝 V 矩阵账号（示例）",
        "brand-official-demo",
        "https://creator.xiaohongshu.com",
        "",
        "",
        ["示例数据", "社媒", "品牌运营"],
        None,
        14,
        {
          password: Some("Demo@BrandMedia2026*"),
          api_key: None,
          totp_secret: None,
          private_key: None,
          certificate: None,
          passphrase: None,
          notes: Some(
            "【演示数据】新媒体运营团队日常发布内容使用，请勿外泄。",
          ),
        },
      ),
    ]

    for item in demo_items {
      let payload = item.11
      let ciphertext = self.crypto.encrypt_payload(payload, item.0)
      let strength_src = match payload.password {
        Some(p) if p != "" => Some(p)
        _ => payload.api_key
      }
      let strength = evaluate_password_strength(strength_src)
      ins_cred.reset() catch { _ => () }
      ins_cred.bind(index=1, item.0) catch { _ => () }
      ins_cred.bind(index=2, item.1) catch { _ => () }
      ins_cred.bind(index=3, item.2) catch { _ => () }
      ins_cred.bind(index=4, item.3) catch { _ => () }
      ins_cred.bind(index=5, item.4) catch { _ => () }
      ins_cred.bind(index=6, item.5) catch { _ => () }
      ins_cred.bind(index=7, item.6) catch { _ => () }
      ins_cred.bind(index=8, item.7) catch { _ => () }
      ins_cred.bind(index=9, tags_to_json_str(item.8)) catch { _ => () }
      ins_cred.bind(index=10, if payload.totp_secret is Some(_) { 1L } else { 0L }) catch { _ => () }
      ins_cred.bind(index=11, if payload.password is Some(_) { 1L } else { 0L }) catch { _ => () }
      ins_cred.bind(index=12, if payload.api_key is Some(_) { 1L } else { 0L }) catch { _ => () }
      ins_cred.bind(index=13, if payload.private_key is Some(_) { 1L } else { 0L }) catch { _ => () }
      ins_cred.bind(index=14, if payload.certificate is Some(_) { 1L } else { 0L }) catch { _ => () }
      ins_cred.bind(index=15, if payload.notes is Some(_) { 1L } else { 0L }) catch { _ => () }
      ins_cred.bind(index=16, strength) catch { _ => () }
      bind_opt_str(ins_cred, 17, item.9)
      ins_cred.bind(index=18, item.10.to_int64()) catch { _ => () }
      ins_cred.bind(index=19, ciphertext) catch { _ => () }
      ins_cred.bind(index=20, now_iso) catch { _ => () }
      ins_cred.bind(index=21, now_iso) catch { _ => () }
      let _ = ins_cred.step() catch {
        e => raise @plugin_kit.Internal("seed cred: \{@debug.to_string(e)}")
      }
    }

    let ins_audit = self.conn.prepare(
      "INSERT INTO audit_logs (id, vault_id, vault_name, item_id, item_title, action, detail, actor_id, actor_name, actor_avatar, created_at) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, NULL, ?7, '', ?8)",
    ) catch {
      e => raise @plugin_kit.Internal("seed audit prep: \{@debug.to_string(e)}")
    }
    defer (ins_audit.finalize() catch { _ => () })
    ins_audit.bind(index=1, "aud_demo_init") catch { _ => () }
    ins_audit.bind(index=2, "v_demo_ops") catch { _ => () }
    ins_audit.bind(index=3, "运维与云服务（示例）") catch { _ => () }
    ins_audit.bind(index=4, "系统初始化") catch { _ => () }
    ins_audit.bind(index=5, "vault_create") catch { _ => () }
    ins_audit.bind(
      index=6,
      "首次启动自动创建 2 个演示保险库与 4 条 AES-256-GCM 加密示例凭据",
    ) catch { _ => () }
    ins_audit.bind(index=7, "系统") catch { _ => () }
    ins_audit.bind(index=8, now_iso) catch { _ => () }
    let _ = ins_audit.step() catch {
      e => raise @plugin_kit.Internal("seed audit: \{@debug.to_string(e)}")
    }
  })
}

///|
/// Resolve a user's highest effective role on `vault_id` (global admin > direct user / department).
pub fn Store::resolve_user_vault_role(
  self : Store,
  user : AuthUser,
  vault_id : String,
) -> String? raise @plugin_kit.ApiFail {
  if user.is_global_admin {
    return Some("admin")
  }
  let stmt = self.conn.prepare(
    "SELECT target_type, target_id, role FROM vault_members WHERE vault_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("resolve role: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, vault_id) catch { _ => () }

  let mut best : String? = None
  while (stmt.step() catch { _ => false }) {
    let target_type = col_str(stmt, 0)
    let target_id = col_i32(stmt, 1)
    let role = col_str(stmt, 2)
    if target_type == "user" && target_id == user.userid {
      best = max_role(best, Some(role))
    } else if target_type == "department" && user.departments.contains(target_id) {
      best = max_role(best, Some(role))
    }
  }
  best
}

///|
pub fn Store::get_accessible_vault_roles(
  self : Store,
  user : AuthUser,
) -> Map[String, String] raise @plugin_kit.ApiFail {
  let map : Map[String, String] = Map([])
  if user.is_global_admin {
    let stmt = self.conn.prepare("SELECT id FROM vaults ORDER BY created_at ASC") catch {
      e => raise @plugin_kit.Internal("list vault ids: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    while (stmt.step() catch { _ => false }) {
      map[col_str(stmt, 0)] = "admin"
    }
    return map
  }

  let stmt = self.conn.prepare(
    "SELECT vault_id, target_type, target_id, role FROM vault_members",
  ) catch {
    e => raise @plugin_kit.Internal("list all members: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let vid = col_str(stmt, 0)
    let target_type = col_str(stmt, 1)
    let target_id = col_i32(stmt, 2)
    let role = col_str(stmt, 3)
    let matched = (target_type == "user" && target_id == user.userid) ||
      (target_type == "department" && user.departments.contains(target_id))
    if !matched {
      continue
    }
    let prev = map.get(vid)
    if max_role(prev, Some(role)) is Some(next) {
      map[vid] = next
    }
  }
  map
}

///|
pub fn Store::list_accessible_vaults(
  self : Store,
  user : AuthUser,
) -> Array[VaultItem] raise @plugin_kit.ApiFail {
  let role_map = self.get_accessible_vault_roles(user)
  if role_map.is_empty() {
    return []
  }

  let member_counts : Map[String, Int32] = Map([])
  {
    let stmt = self.conn.prepare(
      "SELECT vault_id, COUNT(*) FROM vault_members GROUP BY vault_id",
    ) catch {
      e => raise @plugin_kit.Internal("member counts: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    while (stmt.step() catch { _ => false }) {
      member_counts[col_str(stmt, 0)] = col_i32(stmt, 1)
    }
  }

  let item_counts : Map[String, Int32] = Map([])
  let expiring_counts : Map[String, Int32] = Map([])
  let now_ms = @plugin_kit.now_ms()
  {
    let stmt = self.conn.prepare(
      "SELECT vault_id, expires_at, remind_days FROM credentials",
    ) catch {
      e => raise @plugin_kit.Internal("cred counts: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    while (stmt.step() catch { _ => false }) {
      let vid = col_str(stmt, 0)
      item_counts[vid] = item_counts.get(vid).unwrap_or(0) + 1
      let exp = evaluate_expiry(
        col_opt_str(stmt, 1),
        remind_days=col_i32(stmt, 2),
        now_ms~,
      )
      if exp.status == "expiring" || exp.status == "expired" {
        expiring_counts[vid] = expiring_counts.get(vid).unwrap_or(0) + 1
      }
    }
  }

  let out : Array[VaultItem] = []
  let stmt = self.conn.prepare(
    "SELECT id, name, description, color, created_by, created_at, updated_at FROM vaults ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list vaults: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let id = col_str(stmt, 0)
    match role_map.get(id) {
      None => continue
      Some(my_role) =>
        out.push({
          id,
          name: col_str(stmt, 1),
          description: col_str(stmt, 2),
          color: col_str(stmt, 3),
          my_role,
          item_count: item_counts.get(id).unwrap_or(0),
          expiring_count: expiring_counts.get(id).unwrap_or(0),
          member_count: member_counts.get(id).unwrap_or(0),
          created_by: col_opt_i32(stmt, 4),
          created_at: col_str(stmt, 5),
          updated_at: col_str(stmt, 6),
        })
    }
  }
  out
}

///|
pub fn Store::get_vault_by_id(
  self : Store,
  vault_id : String,
) -> VaultRow? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, description, color, created_by, created_at, updated_at FROM vaults WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get vault: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, vault_id) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some({
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    description: col_str(stmt, 2),
    color: col_str(stmt, 3),
    created_by: col_opt_i32(stmt, 4),
    created_at: col_str(stmt, 5),
    updated_at: col_str(stmt, 6),
  })
}

///|
pub fn Store::create_vault(
  self : Store,
  name : String,
  description : String,
  color : String,
  created_by : Int32,
) -> VaultItem raise @plugin_kit.ApiFail {
  let now_iso = @plugin_kit.now_iso()
  let id = "v_\{random_hex_sync(6)}"
  let clean_name = name.trim().to_owned()
  let clean_desc = description.trim().to_owned()
  let clean_color = if color.trim().to_owned() == "" {
    "#84C56A"
  } else {
    color.trim().to_owned()
  }

  let stmt = self.conn.prepare(
    "INSERT INTO vaults (id, name, description, color, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("create vault prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, clean_name) catch { _ => () }
  stmt.bind(index=3, clean_desc) catch { _ => () }
  stmt.bind(index=4, clean_color) catch { _ => () }
  stmt.bind(index=5, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=6, now_iso) catch { _ => () }
  stmt.bind(index=7, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create vault: \{@debug.to_string(e)}")
  }

  {
    id,
    name: clean_name,
    description: clean_desc,
    color: clean_color,
    my_role: "admin",
    item_count: 0,
    expiring_count: 0,
    member_count: 0,
    created_by: Some(created_by),
    created_at: now_iso,
    updated_at: now_iso,
  }
}

///|
pub fn Store::update_vault(
  self : Store,
  vault_id : String,
  name? : String,
  description? : String,
  color? : String,
) -> VaultRow? raise @plugin_kit.ApiFail {
  let existing = match self.get_vault_by_id(vault_id) {
    Some(v) => v
    None => return None
  }
  let now_iso = @plugin_kit.now_iso()
  let next_name = match name {
    Some(n) => n.trim().to_owned()
    None => existing.name
  }
  let next_desc = match description {
    Some(d) => d.trim().to_owned()
    None => existing.description
  }
  let next_color = match color {
    Some(c) => c.trim().to_owned()
    None => existing.color
  }
  let stmt = self.conn.prepare(
    "UPDATE vaults SET name = ?1, description = ?2, color = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("update vault prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_name) catch { _ => () }
  stmt.bind(index=2, next_desc) catch { _ => () }
  stmt.bind(index=3, next_color) catch { _ => () }
  stmt.bind(index=4, now_iso) catch { _ => () }
  stmt.bind(index=5, vault_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update vault: \{@debug.to_string(e)}")
  }
  self.get_vault_by_id(vault_id)
}

///|
pub fn Store::delete_vault(
  self : Store,
  vault_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM vaults WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete vault prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, vault_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete vault: \{@debug.to_string(e)}")
  }
  (self.conn.changes() catch { _ => 0 }) > 0
}

///|
pub fn Store::list_vault_members(
  self : Store,
  vault_id : String,
) -> Array[VaultMember] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, vault_id, target_type, target_id, target_name, target_avatar, role, added_by, created_at FROM vault_members WHERE vault_id = ?1 ORDER BY target_type ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list members: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, vault_id) catch { _ => () }
  let out : Array[VaultMember] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      vault_id: col_str(stmt, 1),
      target_type: col_str(stmt, 2),
      target_id: col_i32(stmt, 3),
      target_name: col_str(stmt, 4),
      target_avatar: col_str(stmt, 5),
      role: col_str(stmt, 6),
      added_by: col_opt_i32(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::upsert_vault_member(
  self : Store,
  vault_id : String,
  target_type : String,
  target_id : Int32,
  target_name : String,
  target_avatar : String,
  role : String,
  added_by : Int32,
) -> VaultMember raise @plugin_kit.ApiFail {
  let now_iso = @plugin_kit.now_iso()
  let clean_name = {
    let t = target_name.trim().to_owned()
    if t == "" { "#\{target_id}" } else { t }
  }

  let existing_id : String? = {
    let stmt = self.conn.prepare(
      "SELECT id FROM vault_members WHERE vault_id = ?1 AND target_type = ?2 AND target_id = ?3",
    ) catch {
      e => raise @plugin_kit.Internal("find member: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, vault_id) catch { _ => () }
    stmt.bind(index=2, target_type) catch { _ => () }
    stmt.bind(index=3, target_id.to_int64()) catch { _ => () }
    if (stmt.step() catch { _ => false }) {
      Some(col_str(stmt, 0))
    } else {
      None
    }
  }

  match existing_id {
    Some(eid) => {
      let upd = self.conn.prepare(
        "UPDATE vault_members SET role = ?1, target_name = ?2, target_avatar = ?3 WHERE id = ?4",
      ) catch {
        e => raise @plugin_kit.Internal("update member prep: \{@debug.to_string(e)}")
      }
      defer (upd.finalize() catch { _ => () })
      upd.bind(index=1, role) catch { _ => () }
      upd.bind(index=2, clean_name) catch { _ => () }
      upd.bind(index=3, target_avatar) catch { _ => () }
      upd.bind(index=4, eid) catch { _ => () }
      let _ = upd.step() catch {
        e => raise @plugin_kit.Internal("update member: \{@debug.to_string(e)}")
      }
      let sel = self.conn.prepare(
        "SELECT id, vault_id, target_type, target_id, target_name, target_avatar, role, added_by, created_at FROM vault_members WHERE id = ?1",
      ) catch {
        e => raise @plugin_kit.Internal("reload member: \{@debug.to_string(e)}")
      }
      defer (sel.finalize() catch { _ => () })
      sel.bind(index=1, eid) catch { _ => () }
      let _ = sel.step() catch { _ => false }
      {
        id: col_str(sel, 0),
        vault_id: col_str(sel, 1),
        target_type: col_str(sel, 2),
        target_id: col_i32(sel, 3),
        target_name: col_str(sel, 4),
        target_avatar: col_str(sel, 5),
        role: col_str(sel, 6),
        added_by: col_opt_i32(sel, 7),
        created_at: col_str(sel, 8),
      }
    }
    None => {
      let id = "vm_\{random_hex_sync(6)}"
      let ins = self.conn.prepare(
        "INSERT INTO vault_members (id, vault_id, target_type, target_id, target_name, target_avatar, role, added_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
      ) catch {
        e => raise @plugin_kit.Internal("insert member prep: \{@debug.to_string(e)}")
      }
      defer (ins.finalize() catch { _ => () })
      ins.bind(index=1, id) catch { _ => () }
      ins.bind(index=2, vault_id) catch { _ => () }
      ins.bind(index=3, target_type) catch { _ => () }
      ins.bind(index=4, target_id.to_int64()) catch { _ => () }
      ins.bind(index=5, clean_name) catch { _ => () }
      ins.bind(index=6, target_avatar) catch { _ => () }
      ins.bind(index=7, role) catch { _ => () }
      ins.bind(index=8, added_by.to_int64()) catch { _ => () }
      ins.bind(index=9, now_iso) catch { _ => () }
      let _ = ins.step() catch {
        e => raise @plugin_kit.Internal("insert member: \{@debug.to_string(e)}")
      }
      {
        id,
        vault_id,
        target_type,
        target_id,
        target_name: clean_name,
        target_avatar,
        role,
        added_by: Some(added_by),
        created_at: now_iso,
      }
    }
  }
}

///|
pub fn Store::remove_vault_member(
  self : Store,
  vault_id : String,
  member_id : String,
) -> VaultMember? raise @plugin_kit.ApiFail {
  let existing : VaultMember? = {
    let stmt = self.conn.prepare(
      "SELECT id, vault_id, target_type, target_id, target_name, target_avatar, role, added_by, created_at FROM vault_members WHERE id = ?1 AND vault_id = ?2",
    ) catch {
      e => raise @plugin_kit.Internal("find member rm: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, member_id) catch { _ => () }
    stmt.bind(index=2, vault_id) catch { _ => () }
    if (stmt.step() catch { _ => false }) {
      Some({
        id: col_str(stmt, 0),
        vault_id: col_str(stmt, 1),
        target_type: col_str(stmt, 2),
        target_id: col_i32(stmt, 3),
        target_name: col_str(stmt, 4),
        target_avatar: col_str(stmt, 5),
        role: col_str(stmt, 6),
        added_by: col_opt_i32(stmt, 7),
        created_at: col_str(stmt, 8),
      })
    } else {
      None
    }
  }
  match existing {
    None => None
    Some(m) => {
      let del = self.conn.prepare(
        "DELETE FROM vault_members WHERE id = ?1 AND vault_id = ?2",
      ) catch {
        e => raise @plugin_kit.Internal("del member prep: \{@debug.to_string(e)}")
      }
      defer (del.finalize() catch { _ => () })
      del.bind(index=1, member_id) catch { _ => () }
      del.bind(index=2, vault_id) catch { _ => () }
      let _ = del.step() catch {
        e => raise @plugin_kit.Internal("del member: \{@debug.to_string(e)}")
      }
      Some(m)
    }
  }
}

///|
pub fn Store::get_vault_manager_user_ids(
  self : Store,
  vault_id : String,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT target_id FROM vault_members WHERE vault_id = ?1 AND target_type = 'user' AND role IN ('admin', 'editor')",
  ) catch {
    e => raise @plugin_kit.Internal("vault managers: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, vault_id) catch { _ => () }
  let out : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    out.push(col_i32(stmt, 0))
  }
  out
}

///|
pub fn Store::get_all_manager_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT DISTINCT target_id FROM vault_members WHERE target_type = 'user' AND role IN ('admin', 'editor')",
  ) catch {
    e => raise @plugin_kit.Internal("all managers: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    out.push(col_i32(stmt, 0))
  }
  out
}

///|
pub fn Store::count_user_managed_expiring_items(
  self : Store,
  user : AuthUser,
) -> Int32 raise @plugin_kit.ApiFail {
  let vaults = self.list_accessible_vaults(user)
  let mut total = 0
  for v in vaults {
    if role_at_least(Some(v.my_role), "editor") {
      total += v.expiring_count
    }
  }
  total
}

///|
pub fn Store::count_user_managed_expired_items(
  self : Store,
  user : AuthUser,
) -> Int32 raise @plugin_kit.ApiFail {
  let vaults = self.list_accessible_vaults(user)
  let managed : Map[String, Bool] = Map([])
  for v in vaults {
    if role_at_least(Some(v.my_role), "editor") {
      managed[v.id] = true
    }
  }
  if managed.is_empty() {
    return 0
  }
  let now_ms = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "SELECT vault_id, expires_at, remind_days FROM credentials WHERE expires_at IS NOT NULL",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "count expired managed: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  let mut cnt = 0
  while (stmt.step() catch { _ => false }) {
    let vid = col_str(stmt, 0)
    if !managed.contains(vid) {
      continue
    }
    let s = evaluate_expiry(
      col_opt_str(stmt, 1),
      remind_days=col_i32(stmt, 2),
      now_ms~,
    ).status
    if s == "expired" {
      cnt += 1
    }
  }
  cnt
}

///|
pub fn Store::count_expired_items_for_user_id(
  self : Store,
  userid : Int32,
  is_global_admin : Bool,
) -> Int32 raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()
  if is_global_admin {
    let stmt = self.conn.prepare(
      "SELECT expires_at, remind_days FROM credentials WHERE expires_at IS NOT NULL",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "count expired admin: \{@debug.to_string(e)}",
        )
    }
    defer (stmt.finalize() catch { _ => () })
    let mut cnt = 0
    while (stmt.step() catch { _ => false }) {
      let s = evaluate_expiry(
        col_opt_str(stmt, 0),
        remind_days=col_i32(stmt, 1),
        now_ms~,
      ).status
      if s == "expired" {
        cnt += 1
      }
    }
    return cnt
  }

  let managed : Map[String, Bool] = Map([])
  {
    let stmt = self.conn.prepare(
      "SELECT DISTINCT vault_id FROM vault_members WHERE target_type = 'user' AND target_id = ?1 AND role IN ('admin', 'editor')",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "managed vaults expired: \{@debug.to_string(e)}",
        )
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, userid.to_int64()) catch { _ => () }
    while (stmt.step() catch { _ => false }) {
      managed[col_str(stmt, 0)] = true
    }
  }
  if managed.is_empty() {
    return 0
  }

  let stmt = self.conn.prepare(
    "SELECT vault_id, expires_at, remind_days FROM credentials WHERE expires_at IS NOT NULL",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "count expired user: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  let mut cnt = 0
  while (stmt.step() catch { _ => false }) {
    let vid = col_str(stmt, 0)
    if !managed.contains(vid) {
      continue
    }
    let s = evaluate_expiry(
      col_opt_str(stmt, 1),
      remind_days=col_i32(stmt, 2),
      now_ms~,
    ).status
    if s == "expired" {
      cnt += 1
    }
  }
  cnt
}

///|
pub fn Store::count_expiring_items_for_user_id(
  self : Store,
  userid : Int32,
  is_global_admin : Bool,
) -> Int32 raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()
  if is_global_admin {
    let stmt = self.conn.prepare(
      "SELECT expires_at, remind_days FROM credentials WHERE expires_at IS NOT NULL",
    ) catch {
      e => raise @plugin_kit.Internal("count expiring admin: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    let mut cnt = 0
    while (stmt.step() catch { _ => false }) {
      let s = evaluate_expiry(
        col_opt_str(stmt, 0),
        remind_days=col_i32(stmt, 1),
        now_ms~,
      ).status
      if s == "expiring" || s == "expired" {
        cnt += 1
      }
    }
    return cnt
  }

  let managed : Map[String, Bool] = Map([])
  {
    let stmt = self.conn.prepare(
      "SELECT DISTINCT vault_id FROM vault_members WHERE target_type = 'user' AND target_id = ?1 AND role IN ('admin', 'editor')",
    ) catch {
      e => raise @plugin_kit.Internal("managed vaults: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, userid.to_int64()) catch { _ => () }
    while (stmt.step() catch { _ => false }) {
      managed[col_str(stmt, 0)] = true
    }
  }
  if managed.is_empty() {
    return 0
  }

  let stmt = self.conn.prepare(
    "SELECT vault_id, expires_at, remind_days FROM credentials WHERE expires_at IS NOT NULL",
  ) catch {
    e => raise @plugin_kit.Internal("count expiring user: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let mut cnt = 0
  while (stmt.step() catch { _ => false }) {
    let vid = col_str(stmt, 0)
    if !managed.contains(vid) {
      continue
    }
    let s = evaluate_expiry(
      col_opt_str(stmt, 1),
      remind_days=col_i32(stmt, 2),
      now_ms~,
    ).status
    if s == "expiring" || s == "expired" {
      cnt += 1
    }
  }
  cnt
}

///|
fn row_to_meta(
  row : CredentialJoinRow,
  my_role : String,
  now_ms : Int64,
) -> CredentialMeta {
  let exp = evaluate_expiry(row.expires_at, remind_days=row.remind_days, now_ms~)
  {
    id: row.id,
    vault_id: row.vault_id,
    vault_name: row.vault_name,
    vault_color: row.vault_color,
    my_role,
    cred_type: row.cred_type,
    title: row.title,
    username: row.username,
    url: row.url,
    host: row.host,
    port: row.port,
    tags: parse_tags_json(row.tags_json),
    has_totp: row.has_totp,
    has_password: row.has_password,
    has_api_key: row.has_api_key,
    has_private_key: row.has_private_key,
    has_certificate: row.has_certificate,
    has_notes: row.has_notes,
    password_strength: row.password_strength,
    expires_at: row.expires_at,
    remind_days: row.remind_days,
    expiry_status: exp.status,
    days_left: exp.days_left,
    created_by: row.created_by,
    updated_by: row.updated_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

///|
fn read_cred_join_row(
  stmt : @sqlite3.Statement,
  include_ciphertext : Bool,
) -> CredentialJoinRow {
  {
    id: col_str(stmt, 0),
    vault_id: col_str(stmt, 1),
    vault_name: col_str(stmt, 2),
    vault_color: col_str(stmt, 3),
    cred_type: col_str(stmt, 4),
    title: col_str(stmt, 5),
    username: col_str(stmt, 6),
    url: col_str(stmt, 7),
    host: col_str(stmt, 8),
    port: col_str(stmt, 9),
    tags_json: col_str(stmt, 10),
    has_totp: col_i32(stmt, 11) == 1,
    has_password: col_i32(stmt, 12) == 1,
    has_api_key: col_i32(stmt, 13) == 1,
    has_private_key: col_i32(stmt, 14) == 1,
    has_certificate: col_i32(stmt, 15) == 1,
    has_notes: col_i32(stmt, 16) == 1,
    password_strength: col_str(stmt, 17),
    expires_at: col_opt_str(stmt, 18),
    remind_days: col_i32(stmt, 19),
    secret_ciphertext: if include_ciphertext { col_str(stmt, 20) } else { "" },
    created_by: col_opt_i32(stmt, 21),
    updated_by: col_opt_i32(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
}

///|
/// List credential metadata (ZERO PLAINTEXT: never selects or returns `secret_ciphertext` or any decrypted field!).
pub fn Store::list_credentials_meta(
  self : Store,
  user : AuthUser,
  vault_id~ : String = "",
  cred_type~ : String = "",
  filter~ : String = "",
  keyword~ : String = "",
) -> (Array[CredentialMeta], Int32, Int32, Int32, Int32) raise @plugin_kit.ApiFail {
  let role_map = self.get_accessible_vault_roles(user)
  if role_map.is_empty() {
    return ([], 0, 0, 0, 0)
  }

  let stmt = self.conn.prepare(
    "SELECT c.id, c.vault_id, v.name, v.color, c.type, c.title, c.username, c.url, c.host, c.port, c.tags_json, c.has_totp, c.has_password, c.has_api_key, c.has_private_key, c.has_certificate, c.has_notes, c.password_strength, c.expires_at, c.remind_days, '', c.created_by, c.updated_by, c.created_at, c.updated_at FROM credentials c JOIN vaults v ON v.id = c.vault_id ORDER BY c.updated_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list creds: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })

  let now_ms = @plugin_kit.now_ms()
  let by_vault : Array[CredentialMeta] = []
  while (stmt.step() catch { _ => false }) {
    let row = read_cred_join_row(stmt, false)
    match role_map.get(row.vault_id) {
      None => continue
      Some(role) => {
        if vault_id != "" && vault_id != "all" && row.vault_id != vault_id {
          continue
        }
        by_vault.push(row_to_meta(row, role, now_ms))
      }
    }
  }

  let count_all = by_vault.length()
  let mut count_totp = 0
  let mut count_expiring = 0
  for item in by_vault {
    if item.has_totp {
      count_totp += 1
    }
    if item.expiry_status == "expiring" || item.expiry_status == "expired" {
      count_expiring += 1
    }
  }

  let kw = keyword.trim().to_owned().to_lower()
  let filtered : Array[CredentialMeta] = []
  for item in by_vault {
    if cred_type != "" && cred_type != "all" && item.cred_type != cred_type {
      continue
    }
    if filter == "totp" && !item.has_totp {
      continue
    }
    if filter == "expiring" &&
      item.expiry_status != "expiring" &&
      item.expiry_status != "expired" {
      continue
    }
    if kw != "" {
      let tags_buf = StringBuilder()
      for t in item.tags {
        tags_buf.write_char(' ')
        tags_buf.write_string(t)
      }
      let hay = "\{item.title} \{item.username} \{item.url} \{item.host} \{item.vault_name}\{tags_buf.to_string()}"
        .to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    filtered.push(item)
  }

  (filtered, filtered.length(), count_all, count_totp, count_expiring)
}

///|
pub fn Store::get_credential_row_with_vault(
  self : Store,
  item_id : String,
) -> CredentialJoinRow? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT c.id, c.vault_id, v.name, v.color, c.type, c.title, c.username, c.url, c.host, c.port, c.tags_json, c.has_totp, c.has_password, c.has_api_key, c.has_private_key, c.has_certificate, c.has_notes, c.password_strength, c.expires_at, c.remind_days, c.secret_ciphertext, c.created_by, c.updated_by, c.created_at, c.updated_at FROM credentials c JOIN vaults v ON v.id = c.vault_id WHERE c.id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get cred: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, item_id) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some(read_cred_join_row(stmt, true))
}

///|
pub fn Store::get_credential_meta_for_user(
  self : Store,
  user : AuthUser,
  item_id : String,
) -> Result[(CredentialMeta, String), String] raise @plugin_kit.ApiFail {
  let row = match self.get_credential_row_with_vault(item_id) {
    Some(r) => r
    None => return Err("not_found")
  }
  match self.resolve_user_vault_role(user, row.vault_id) {
    None => Err("forbidden")
    Some(role) => Ok((row_to_meta(row, role, @plugin_kit.now_ms()), role))
  }
}

///|
pub fn Store::create_credential(
  self : Store,
  vault_id : String,
  cred_type : String,
  title : String,
  username : String,
  url : String,
  host : String,
  port : String,
  tags : Array[String],
  expires_at : String?,
  remind_days : Int32,
  secrets : SecretPayload,
  actor : AuthUser,
) -> CredentialMeta raise @plugin_kit.ApiFail {
  let id = "cred_\{random_hex_sync(6)}"
  let now_iso = @plugin_kit.now_iso()
  let ciphertext = self.crypto.encrypt_payload(secrets, id)
  let strength_src = match secrets.password {
    Some(p) if p != "" => Some(p)
    _ => secrets.api_key
  }
  let strength = evaluate_password_strength(strength_src)
  let mut rdays = remind_days
  if rdays < 1 {
    rdays = 1
  }
  if rdays > 365 {
    rdays = 365
  }
  let clean_exp = match expires_at {
    Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
    _ => None
  }

  let stmt = self.conn.prepare(
    "INSERT INTO credentials (id, vault_id, type, title, username, url, host, port, tags_json, has_totp, has_password, has_api_key, has_private_key, has_certificate, has_notes, password_strength, expires_at, remind_days, secret_ciphertext, created_by, updated_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)",
  ) catch {
    e => raise @plugin_kit.Internal("create cred prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, vault_id) catch { _ => () }
  stmt.bind(index=3, cred_type) catch { _ => () }
  stmt.bind(index=4, title.trim().to_owned()) catch { _ => () }
  stmt.bind(index=5, username.trim().to_owned()) catch { _ => () }
  stmt.bind(index=6, url.trim().to_owned()) catch { _ => () }
  stmt.bind(index=7, host.trim().to_owned()) catch { _ => () }
  stmt.bind(index=8, port.trim().to_owned()) catch { _ => () }
  stmt.bind(index=9, tags_to_json_str(tags)) catch { _ => () }
  stmt.bind(
    index=10,
    match secrets.totp_secret {
      Some(s) if s.trim().to_owned() != "" => 1L
      _ => 0L
    },
  ) catch { _ => () }
  stmt.bind(index=11, if secrets.password is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=12, if secrets.api_key is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=13, if secrets.private_key is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=14, if secrets.certificate is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=15, if secrets.notes is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=16, strength) catch { _ => () }
  bind_opt_str(stmt, 17, clean_exp)
  stmt.bind(index=18, rdays.to_int64()) catch { _ => () }
  stmt.bind(index=19, ciphertext) catch { _ => () }
  stmt.bind(index=20, actor.userid.to_int64()) catch { _ => () }
  stmt.bind(index=21, actor.userid.to_int64()) catch { _ => () }
  stmt.bind(index=22, now_iso) catch { _ => () }
  stmt.bind(index=23, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create cred: \{@debug.to_string(e)}")
  }

  let row = match self.get_credential_row_with_vault(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload created credential")
  }
  let role = self.resolve_user_vault_role(actor, vault_id).unwrap_or("editor")
  row_to_meta(row, role, @plugin_kit.now_ms())
}

///|
fn apply_secret_field_patch(
  current : String?,
  patch : SecretFieldPatch,
) -> String? {
  match patch {
    Keep => current
    Clear => None
    Set(v) => if v == "" { None } else { Some(v) }
  }
}

///|
pub fn Store::update_credential(
  self : Store,
  item_id : String,
  vault_id? : String,
  cred_type? : String,
  title? : String,
  username? : String,
  url? : String,
  host? : String,
  port? : String,
  tags? : Array[String],
  has_expires_patch~ : Bool = false,
  expires_at? : String,
  remind_days? : Int32,
  secrets_patch~ : SecretPayloadPatch = SecretPayloadPatch::keep_all(),
  actor : AuthUser,
) -> CredentialMeta? raise @plugin_kit.ApiFail {
  let existing = match self.get_credential_row_with_vault(item_id) {
    Some(r) => r
    None => return None
  }
  let current_secrets = self.crypto.decrypt_payload(
    existing.secret_ciphertext,
    item_id,
  )
  let next_secrets : SecretPayload = {
    password: apply_secret_field_patch(
      current_secrets.password,
      secrets_patch.password,
    ),
    api_key: apply_secret_field_patch(
      current_secrets.api_key,
      secrets_patch.api_key,
    ),
    totp_secret: apply_secret_field_patch(
      current_secrets.totp_secret,
      secrets_patch.totp_secret,
    ),
    private_key: apply_secret_field_patch(
      current_secrets.private_key,
      secrets_patch.private_key,
    ),
    certificate: apply_secret_field_patch(
      current_secrets.certificate,
      secrets_patch.certificate,
    ),
    passphrase: apply_secret_field_patch(
      current_secrets.passphrase,
      secrets_patch.passphrase,
    ),
    notes: apply_secret_field_patch(current_secrets.notes, secrets_patch.notes),
  }
  let ciphertext = self.crypto.encrypt_payload(next_secrets, item_id)
  let strength_src = match next_secrets.password {
    Some(p) if p != "" => Some(p)
    _ => next_secrets.api_key
  }
  let strength = evaluate_password_strength(strength_src)
  let now_iso = @plugin_kit.now_iso()

  let next_vault_id = vault_id.unwrap_or(existing.vault_id)
  let next_type = cred_type.unwrap_or(existing.cred_type)
  let next_title = match title {
    Some(t) => t.trim().to_owned()
    None => existing.title
  }
  let next_username = match username {
    Some(u) => u.trim().to_owned()
    None => existing.username
  }
  let next_url = match url {
    Some(u) => u.trim().to_owned()
    None => existing.url
  }
  let next_host = match host {
    Some(h) => h.trim().to_owned()
    None => existing.host
  }
  let next_port = match port {
    Some(p) => p.trim().to_owned()
    None => existing.port
  }
  let next_tags_json = match tags {
    Some(ts) => tags_to_json_str(ts)
    None => existing.tags_json
  }
  let next_expires_at = if has_expires_patch {
    match expires_at {
      Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
      _ => None
    }
  } else {
    existing.expires_at
  }
  let next_remind_days = match remind_days {
    Some(d) => if d < 1 { 1 } else if d > 365 { 365 } else { d }
    None => existing.remind_days
  }
  let reset_reminder = next_expires_at != existing.expires_at

  let stmt = self.conn.prepare(
    "UPDATE credentials SET vault_id = ?1, type = ?2, title = ?3, username = ?4, url = ?5, host = ?6, port = ?7, tags_json = ?8, has_totp = ?9, has_password = ?10, has_api_key = ?11, has_private_key = ?12, has_certificate = ?13, has_notes = ?14, password_strength = ?15, expires_at = ?16, remind_days = ?17, last_reminded_at = CASE WHEN ?18 THEN NULL ELSE last_reminded_at END, last_expired_reminded_at = CASE WHEN ?19 THEN NULL ELSE last_expired_reminded_at END, secret_ciphertext = ?20, updated_by = ?21, updated_at = ?22 WHERE id = ?23",
  ) catch {
    e => raise @plugin_kit.Internal("update cred prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_vault_id) catch { _ => () }
  stmt.bind(index=2, next_type) catch { _ => () }
  stmt.bind(index=3, next_title) catch { _ => () }
  stmt.bind(index=4, next_username) catch { _ => () }
  stmt.bind(index=5, next_url) catch { _ => () }
  stmt.bind(index=6, next_host) catch { _ => () }
  stmt.bind(index=7, next_port) catch { _ => () }
  stmt.bind(index=8, next_tags_json) catch { _ => () }
  stmt.bind(
    index=9,
    match next_secrets.totp_secret {
      Some(s) if s.trim().to_owned() != "" => 1L
      _ => 0L
    },
  ) catch { _ => () }
  stmt.bind(index=10, if next_secrets.password is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=11, if next_secrets.api_key is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=12, if next_secrets.private_key is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=13, if next_secrets.certificate is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=14, if next_secrets.notes is Some(_) { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=15, strength) catch { _ => () }
  bind_opt_str(stmt, 16, next_expires_at)
  stmt.bind(index=17, next_remind_days.to_int64()) catch { _ => () }
  stmt.bind(index=18, if reset_reminder { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=19, if reset_reminder { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=20, ciphertext) catch { _ => () }
  stmt.bind(index=21, actor.userid.to_int64()) catch { _ => () }
  stmt.bind(index=22, now_iso) catch { _ => () }
  stmt.bind(index=23, item_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update cred: \{@debug.to_string(e)}")
  }

  let updated = match self.get_credential_row_with_vault(item_id) {
    Some(r) => r
    None => return None
  }
  let role = self
    .resolve_user_vault_role(actor, updated.vault_id)
    .unwrap_or("editor")
  Some(row_to_meta(updated, role, @plugin_kit.now_ms()))
}

///|
pub fn Store::delete_credential(
  self : Store,
  item_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM credentials WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete cred prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, item_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete cred: \{@debug.to_string(e)}")
  }
  (self.conn.changes() catch { _ => 0 }) > 0
}

///|
pub fn Store::reveal_credential_secret(
  self : Store,
  item_id : String,
) -> SecretPayload? raise @plugin_kit.ApiFail {
  let row = match self.get_credential_row_with_vault(item_id) {
    Some(r) => r
    None => return None
  }
  Some(self.crypto.decrypt_payload(row.secret_ciphertext, item_id))
}

///|
pub fn Store::list_expiring_scan_rows(
  self : Store,
) -> Array[ScanCredRow] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT c.id, c.vault_id, v.name, c.title, c.type, c.expires_at, c.remind_days, c.last_reminded_at, c.last_expired_reminded_at FROM credentials c JOIN vaults v ON v.id = c.vault_id WHERE c.expires_at IS NOT NULL",
  ) catch {
    e => raise @plugin_kit.Internal("scan rows: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[ScanCredRow] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      vault_id: col_str(stmt, 1),
      vault_name: col_str(stmt, 2),
      title: col_str(stmt, 3),
      cred_type: col_str(stmt, 4),
      expires_at: col_opt_str(stmt, 5),
      remind_days: col_i32(stmt, 6),
      last_reminded_at: col_opt_str(stmt, 7),
      last_expired_reminded_at: col_opt_str(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::mark_reminded(
  self : Store,
  item_id : String,
  is_expired : Bool,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let sql = if is_expired {
    "UPDATE credentials SET last_expired_reminded_at = ?1 WHERE id = ?2"
  } else {
    "UPDATE credentials SET last_reminded_at = ?1 WHERE id = ?2"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("mark reminded prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  stmt.bind(index=2, item_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("mark reminded: \{@debug.to_string(e)}")
  }
}

///|
/// Immutable audit logs: append-only, NO update or delete methods exist.
pub fn Store::write_audit_log(
  self : Store,
  vault_id~ : String? = None,
  vault_name~ : String = "",
  item_id~ : String? = None,
  item_title~ : String = "",
  action : String,
  detail~ : String = "",
  actor : AuthUser,
) -> AuditLogEntry raise @plugin_kit.ApiFail {
  let id = "aud_\{random_hex_sync(6)}"
  let created_at = @plugin_kit.now_iso()
  let avatar = actor.avatar.unwrap_or("")

  let stmt = self.conn.prepare(
    "INSERT INTO audit_logs (id, vault_id, vault_name, item_id, item_title, action, detail, actor_id, actor_name, actor_avatar, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
  ) catch {
    e => raise @plugin_kit.Internal("write audit prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  bind_opt_str(stmt, 2, vault_id)
  stmt.bind(index=3, vault_name) catch { _ => () }
  bind_opt_str(stmt, 4, item_id)
  stmt.bind(index=5, item_title) catch { _ => () }
  stmt.bind(index=6, action) catch { _ => () }
  stmt.bind(index=7, detail) catch { _ => () }
  stmt.bind(index=8, actor.userid.to_int64()) catch { _ => () }
  stmt.bind(index=9, actor.nickname) catch { _ => () }
  stmt.bind(index=10, avatar) catch { _ => () }
  stmt.bind(index=11, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("write audit: \{@debug.to_string(e)}")
  }

  {
    id,
    vault_id,
    vault_name,
    item_id,
    item_title,
    action,
    detail,
    actor_id: Some(actor.userid),
    actor_name: actor.nickname,
    actor_avatar: avatar,
    created_at,
  }
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  user : AuthUser,
  vault_id~ : String = "",
  action~ : String = "",
  keyword~ : String = "",
  limit~ : Int32 = 100,
) -> (Array[AuditLogEntry], Int32) raise @plugin_kit.ApiFail {
  let clamped_limit = if limit < 1 { 1 } else if limit > 200 { 200 } else { limit }

  let mut allowed_vaults : Map[String, Bool]? = None
  if !user.is_global_admin {
    let role_map = self.get_accessible_vault_roles(user)
    let admin_map : Map[String, Bool] = Map([])
    for vid, role in role_map {
      if role == "admin" {
        admin_map[vid] = true
      }
    }
    if admin_map.is_empty() {
      return ([], 0)
    }
    allowed_vaults = Some(admin_map)
  }

  let stmt = self.conn.prepare(
    "SELECT id, vault_id, vault_name, item_id, item_title, action, detail, actor_id, actor_name, actor_avatar, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 500",
  ) catch {
    e => raise @plugin_kit.Internal("list audit: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })

  let kw = keyword.trim().to_owned().to_lower()
  let filtered : Array[AuditLogEntry] = []
  while (stmt.step() catch { _ => false }) {
    let entry : AuditLogEntry = {
      id: col_str(stmt, 0),
      vault_id: col_opt_str(stmt, 1),
      vault_name: col_str(stmt, 2),
      item_id: col_opt_str(stmt, 3),
      item_title: col_str(stmt, 4),
      action: col_str(stmt, 5),
      detail: col_str(stmt, 6),
      actor_id: col_opt_i32(stmt, 7),
      actor_name: col_str(stmt, 8),
      actor_avatar: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    }
    if allowed_vaults is Some(allowed) {
      match entry.vault_id {
        Some(vid) if allowed.contains(vid) => ()
        _ => continue
      }
    }
    if vault_id != "" && vault_id != "all" {
      if entry.vault_id != Some(vault_id) {
        continue
      }
    }
    if action != "" && action != "all" && entry.action != action {
      continue
    }
    if kw != "" {
      let hay = "\{entry.item_title} \{entry.vault_name} \{entry.actor_name} \{entry.detail}"
        .to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    filtered.push(entry)
  }

  let total = filtered.length()
  let out : Array[AuditLogEntry] = []
  let take = if total < clamped_limit { total } else { clamped_limit }
  for i in 0..<take {
    out.push(filtered[i])
  }
  (out, total)
}

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM sys_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR REPLACE INTO sys_settings (key, value) VALUES (?1, ?2)",
  ) catch {
    e => raise @plugin_kit.Internal("set setting prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set setting: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let raw = match self.get_setting("bot_config") {
    Some(s) => s
    None => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  match parsed {
    Object(m) => {
      let name = json_str(m, "name", DEFAULT_BOT_NAME).trim().to_owned()
      {
        userid: json_opt_int(m, "userid"),
        token: json_str(m, "token", ""),
        name: if name == "" { DEFAULT_BOT_NAME } else { name },
      }
    }
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match cfg.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["token"] = Json::string(cfg.token)
  obj["name"] = Json::string(
    if cfg.name.trim().to_owned() == "" { DEFAULT_BOT_NAME } else { cfg.name },
  )
  self.set_setting("bot_config", Json::object(obj).stringify())
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let raw = match self.get_setting("known_admin_ids") {
    Some(s) => s
    None => return []
  }
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[Int32] = []
      for item in items {
        let id = match item {
          Number(n, ..) => n.to_int()
          String(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
          _ => 0
        }
        if id > 0 && !out.contains(id) {
          out.push(id)
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn Store::record_known_admin_id(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admin_ids()
  if !ids.contains(userid) {
    ids.push(userid)
    let j = Json::array(ids.map(id => Json::number(id.to_double()))).stringify()
    self.set_setting("known_admin_ids", j)
  }
}
