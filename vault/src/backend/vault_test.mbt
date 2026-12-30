///|
/// Comprehensive unit & HTTP integration tests for DooTask Vault MoonBit 1.0 Native backend.
/// Covers:
/// - 100% byte-level Node 0.1.0 AES-256-GCM + HKDF-SHA256 cross-runtime compatibility
/// - AES-GCM ciphertext / AuthTag / AAD tamper detection & key file persistence
/// - RFC 6238 TOTP (SHA1 / SHA256 / SHA512, otpauth:// URI, invalid Base32 rejection)
/// - Unauthenticated 401 vs /api/health 200
/// - Multi-vault User & Department RBAC isolation (viewer/editor/admin/outsider -> 403)
/// - Zero-plaintext list APIs (/api/items & /api/credentials) & raw SQLite verification
/// - Explicit reveal & TOTP synchronous immutable audit logging
/// - Old 0.1.0 SQLite schema & ciphertext in-place upgrade compatibility
/// - Expiry evaluation, zero-plaintext bot alert cards & 24h dedup cooldown

///|
const CROSS_MASTER_KEY : String = "cross-runtime-master-key-0123456789abcdef-vault-v1"

///|
const CROSS_DERIVED_HEX : String = "d0f70d4ecd85e634410c2d056e6362765395af4a0f8e8f16fa521c26eea9e471"

///|
// Real Node.js 0.1.0 `crypto.ts` ciphertext vectors generated with CROSS_MASTER_KEY
const NODE_VEC1_ENV : String = "v1:ABEiM0RVZneImaq7:WbRklv9GhSnIPFoDjmwbBg==:DPYqKiVBq7tiWXhsMNB0jPRDnOA="

///|
const NODE_VEC2_ENV : String = "v1:/+7dzLuqmYh3ZlVE:wZ7EIQd9IoRArLZKXRwfEw==:B/G3KII5048rcV4MrTdIxnAvdTvW4t5sqTGAvBGwojnsqfb3uA=="

///|
const NODE_VEC3_ENV : String = "v1:AQIDBAUGBwgJCgsM:G+DycZQe8WcqaZLwds316w==:"

///|
const NODE_VEC4_ENV : String = "v1:obLD1OX2BxgpOktc:elxal+C4XT8TB/KHhNwmqA==:5tI8eM/llShKfufifgFUaiyFqQjzpOFnncjcjZNmPEPswuwRy/+qU+WFCiDg6kE8z93uCSfecz4bj4Q0FX8yreOvCU3otDsu2mfjXVgAlQWwOreV5zxdEjgiiwzR5r10kiv4LmCq4l2TqTog2LcJdngYQBQ5DE+FHqwatd3zDNuNfzZW81Kf7IjPybYIbeqAyMNRoaNA275SnfSassBs4e9yAGIWQeB6QQcMmoKEOiyyqsHLymKE2fwPmlmvraJzcGk6zpZ5w8eTBrVHM8G3Ky+LMBf/8rvcu8dh0Uu/O2ZI1kpc13AsD9OseoFYyxyq76eOEmK3Nfpd9WjS2Gu5eOczlr7ZgvryhNa1mHThnoFFjf+h9I6Id4w87BusYJF/gkD+A1uCEM9Utn/1lvZRyl48T6W1hIpAKuAwY+hbVxnOOnc1wulDpbThTX0JJcAMxehiEqvxkbdjocZmalRcNkmbHDAc7dGVbxPO8fwZLShItYWBJhc2AmDvSsmFWysh4da4xQ9bIgknSmc/EjmvvVf9Dy6GGRPkEiJ+BtJPYRCzYvfBxyyIAQurM9TS17OywCYD7N40hUTAzWhETvnNHB28hoj1Q2Tp4XaMcRCWQVLCbIMDBJn037iHiVMKXKeO6PoYws1zwg=="

///|
fn test_json_str(m : Map[String, Json], key : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => ""
  }
}

///|
fn test_exec_sql(conn : @sqlite3.Connection, sql : String) -> Unit {
  let mut remaining : StringView = sql[:]
  while true {
    let next = conn.prepare_next(remaining) catch {
      e => abort("prepare_next failed: \{@debug.to_string(e)}")
    }
    match next {
      None => break
      Some((stmt, rest)) => {
        while (stmt.step() catch {
          e => abort("step failed: \{@debug.to_string(e)}")
        }) {
          ()
        }
        stmt.finalize() catch { _ => () }
        remaining = rest
      }
    }
  }
}

///|
fn make_test_config(
  db_path~ : String = ":memory:",
  master_key_env~ : String = CROSS_MASTER_KEY,
  skip_seed~ : Bool = true,
  admin_user_ids~ : Array[Int32] = [1],
) -> @vault_server.AppConfig {
  {
    db_path,
    master_key_env,
    master_key_file: "/tmp/vault_test_unused.key",
    static_dir: "/tmp/vault_test_nonexistent_static",
    dootask_server: "http://127.0.0.1:9",
    app_id: "vault",
    app_secret: "",
    admin_user_ids,
    skip_seed,
    dev_bypass_auth: false,
    version: @vault_server.APP_VERSION,
  }
}

///|
async fn with_test_server(
  app : @vault_server.AppState,
  body : async (String) -> Unit,
) -> Unit {
  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()
  let base_url = "http://127.0.0.1:\{port}"
  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      app.serve(srv) catch { _ => () }
    })
    body(base_url)
  })
}

///|
async fn req_json(
  meth : String,
  url : String,
  token~ : String? = None,
  body~ : String? = None,
) -> (Int32, String) {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  if token is Some(t) {
    headers[@http.CaseInsensitiveString("Authorization")] = "Bearer \{t}"
  }
  if body is Some(_) {
    headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
  }
  let (resp, data) = match meth {
    "GET" => @http.get(url, headers~)
    "POST" => @http.post(url, body.unwrap_or(""), headers~)
    "PATCH" => @http.request(url, @http.Patch, headers, body.unwrap_or(""))
    "DELETE" => @http.request(url, @http.Delete, headers, "")
    _ => @http.get(url, headers~)
  }
  let text = data.text() catch { _ => "" }
  (resp.code, text)
}

///|
test "Node 0.1.0 HKDF-SHA256 and AES-256-GCM byte-for-byte cross-runtime compatibility" {
  // 1. Verify HKDF-SHA256 derived key matches Node `crypto.hkdfSync` bit-for-bit
  let derived = @vault_server.derive_master_key(CROSS_MASTER_KEY)
  assert_eq(derived.length(), 32)
  assert_eq(@plugin_kit.bytes_to_hex(derived), CROSS_DERIVED_HEX)

  let crypto = @vault_server.VaultCrypto::from_raw_key(CROSS_MASTER_KEY)

  // 2. Decrypt genuine Node 0.1.0 ciphertexts (ASCII+AAD, CJK/Emoji without AAD, empty+AAD, full SecretPayload)
  assert_eq(
    crypto.decrypt_secret(NODE_VEC1_ENV, aad="cred:item-1"),
    "S3cr3t!P@ssw0rd#2026",
  )
  assert_eq(
    crypto.decrypt_secret(NODE_VEC2_ENV),
    "密钥保险箱🔐生产环境密码",
  )
  assert_eq(crypto.decrypt_secret(NODE_VEC3_ENV, aad="cred:empty"), "")

  let p4 = crypto.decrypt_payload(NODE_VEC4_ENV, "cred_demo_wechat_2fa")
  assert_eq(p4.password, Some("Demo#WeChat2026!Safe"))
  assert_eq(p4.api_key, Some("DEMO-AK-LTAI5tExampleKeyOnlyNotReal001"))
  assert_eq(
    p4.totp_secret,
    Some(
      "otpauth://totp/WeChatMP:media-demo@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=WeChatMP&algorithm=SHA1&digits=6&period=30",
    ),
  )
  assert_eq(
    p4.private_key,
    Some("-----BEGIN PRIVATE KEY-----\nLINE1\nLINE2\n-----END PRIVATE KEY-----"),
  )
  assert_eq(
    p4.certificate,
    Some("-----BEGIN CERTIFICATE-----\nCERT1\n-----END CERTIFICATE-----"),
  )
  assert_eq(p4.passphrase, Some("Pass#Phrase!2026"))
  assert_eq(p4.notes, Some("中文安全备注：每季度轮换一次。"))

  // 3. Deterministic encryption with identical IV yields identical Node 0.1.0 envelope string (bidirectional guarantee!)
  let iv1 = @plugin_kit.hex_to_bytes("00112233445566778899aabb").unwrap()
  let re_env1 = crypto.encrypt_secret_with_iv(
    "S3cr3t!P@ssw0rd#2026",
    iv1,
    aad="cred:item-1",
  )
  assert_eq(re_env1, NODE_VEC1_ENV)

  let iv2 = @plugin_kit.hex_to_bytes("ffeeddccbbaa998877665544").unwrap()
  let re_env2 = crypto.encrypt_secret_with_iv("密钥保险箱🔐生产环境密码", iv2)
  assert_eq(re_env2, NODE_VEC2_ENV)

  let iv3 = @plugin_kit.hex_to_bytes("0102030405060708090a0b0c").unwrap()
  let re_env3 = crypto.encrypt_secret_with_iv("", iv3, aad="cred:empty")
  assert_eq(re_env3, NODE_VEC3_ENV)
}

///|
test "AES-256-GCM random IVs, tamper detection (ciphertext, AuthTag, AAD, wrong key), and key file persistence" {
  let crypto = @vault_server.VaultCrypto::from_raw_key(
    "unit-test-master-key-0123456789abcdefghijklmnopqrstuvwxyzABCDEF",
  )
  let plain = "S3cr3t!P@ssw0rd#2026"
  let c1 = crypto.encrypt_secret(plain, aad="cred:item-1")
  let c2 = crypto.encrypt_secret(plain, aad="cred:item-1")
  assert_true(c1 != c2)
  assert_true(c1.has_prefix("v1:"))
  assert_false(c1.contains(plain))
  assert_eq(crypto.decrypt_secret(c1, aad="cred:item-1"), plain)
  assert_eq(crypto.decrypt_secret(c2, aad="cred:item-1"), plain)

  // Split envelope
  let parts : Array[String] = []
  for s in c1.split(":") {
    parts.push(s.to_owned())
  }
  assert_eq(parts.length(), 4)

  // Flip a byte in ciphertext -> must fail
  let ct = @plugin_kit.base64_decode(parts[3]).unwrap()
  let bad_ct : Array[Byte] = []
  for i in 0..<ct.length() {
    bad_ct.push(if i == 0 { (ct[i].to_int() ^ 0xFF).to_byte() } else { ct[i] })
  }
  let tampered_ct = "\{parts[0]}:\{parts[1]}:\{parts[2]}:\{@plugin_kit.base64_encode(Bytes::from_array(bad_ct))}"
  let ct_failed = try {
    let _ = crypto.decrypt_secret(tampered_ct, aad="cred:item-1")
    false
  } catch {
    _ => true
  }
  assert_true(ct_failed)

  // Flip a byte in AuthTag -> must fail
  let tag = @plugin_kit.base64_decode(parts[2]).unwrap()
  let bad_tag : Array[Byte] = []
  for i in 0..<tag.length() {
    bad_tag.push(
      if i == 0 { (tag[i].to_int() ^ 0x01).to_byte() } else { tag[i] },
    )
  }
  let tampered_tag = "\{parts[0]}:\{parts[1]}:\{@plugin_kit.base64_encode(Bytes::from_array(bad_tag))}:\{parts[3]}"
  let tag_failed = try {
    let _ = crypto.decrypt_secret(tampered_tag, aad="cred:item-1")
    false
  } catch {
    _ => true
  }
  assert_true(tag_failed)

  // Transplanted to another itemId (wrong AAD) -> must fail
  let aad_failed = try {
    let _ = crypto.decrypt_secret(c1, aad="cred:item-2")
    false
  } catch {
    _ => true
  }
  assert_true(aad_failed)

  // Wrong master key -> must fail
  let other_crypto = @vault_server.VaultCrypto::from_raw_key(
    "different-master-key-99999999999999999999999999999999",
  )
  let key_failed = try {
    let _ = other_crypto.decrypt_secret(c1, aad="cred:item-1")
    false
  } catch {
    _ => true
  }
  assert_true(key_failed)

  // Auto-generate & persist fallback master key file, then reload & decrypt
  let key_path = "/tmp/vault_test_master_\{@vault_server.random_hex_sync(4)}.key"
  let c_file1 = @vault_server.VaultCrypto::init("", key_path)
  assert_eq(c_file1.key_source, "file")
  let enc_f = c_file1.encrypt_secret("persisted-secret-val", aad="cred:f1")
  let c_file2 = @vault_server.VaultCrypto::init("", key_path)
  assert_eq(c_file2.key_source, "file")
  assert_eq(
    c_file2.decrypt_secret(enc_f, aad="cred:f1"),
    "persisted-secret-val",
  )
}

///|
test "Strong password generator and strength scoring" {
  let pwd = @vault_server.generate_strong_password(
    length=24,
    uppercase=true,
    lowercase=true,
    numbers=true,
    symbols=true,
  )
  assert_eq(pwd.length(), 24)
  assert_eq(@vault_server.evaluate_password_strength(Some(pwd)), "strong")
  assert_eq(@vault_server.evaluate_password_strength(Some("12345")), "weak")
  assert_eq(@vault_server.evaluate_password_strength(Some("")), "none")
  assert_eq(@vault_server.evaluate_password_strength(None), "none")
}

///|
test "RFC 6238 TOTP authenticator (SHA1, SHA256, SHA512, otpauth URI, invalid Base32)" {
  // RFC 6238 Appendix B SHA1 test secret: ASCII "12345678901234567890"
  let sha1_b32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  let uri = "otpauth://totp/RFC:Test?secret=\{sha1_b32}&algorithm=SHA1&digits=8&period=30"
  assert_eq(@vault_server.generate_totp(uri, now_ms=59_000L).code, "94287082")
  assert_eq(
    @vault_server.generate_totp(uri, now_ms=1_111_111_109_000L).code,
    "07081804",
  )
  assert_eq(
    @vault_server.generate_totp(uri, now_ms=1_234_567_890_000L).code,
    "89005924",
  )
  assert_eq(
    @vault_server.generate_totp(uri, now_ms=2_000_000_000_000L).code,
    "69279037",
  )

  // RFC 6238 Appendix B SHA256 test secret: ASCII "12345678901234567890123456789012"
  let sha256_b32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA"
  let uri256 = "otpauth://totp/RFC:Test256?secret=\{sha256_b32}&algorithm=SHA256&digits=8&period=30"
  assert_eq(@vault_server.generate_totp(uri256, now_ms=59_000L).code, "46119246")
  assert_eq(
    @vault_server.generate_totp(uri256, now_ms=1_111_111_109_000L).code,
    "68084774",
  )

  // RFC 6238 Appendix B SHA512 test secret: 64 bytes "1234567890" repeated
  let sha512_b32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA"
  let uri512 = "otpauth://totp/RFC:Test512?secret=\{sha512_b32}&algorithm=SHA512&digits=8&period=30"
  assert_eq(@vault_server.generate_totp(uri512, now_ms=59_000L).code, "90693936")
  assert_eq(
    @vault_server.generate_totp(uri512, now_ms=1_234_567_890_000L).code,
    "93441116",
  )

  // otpauth URI metadata parsing + raw Base32 + remainingSeconds
  let parsed = @vault_server.parse_otpauth_uri(
    "otpauth://totp/WeChatMP:ops@example.com?secret=\{sha1_b32}&issuer=WeChatMP&digits=6&period=30",
  )
  assert_eq(parsed.issuer, Some("WeChatMP"))
  assert_eq(parsed.account, Some("ops@example.com"))
  assert_eq(parsed.digits, 6)
  assert_eq(parsed.period, 30)

  let res6 = @vault_server.generate_totp(sha1_b32, now_ms=59_000L)
  assert_eq(res6.code, "287082")
  assert_eq(res6.remaining_seconds, 1)

  // Invalid Base32 rejected
  assert_false(@vault_server.is_valid_totp_input("NOT-VALID-BASE32-0189!"))
  assert_false(
    @vault_server.is_valid_totp_input("otpauth://hotp/Bad?secret=\{sha1_b32}"),
  )
}

///|
async test "HTTP security: /api/health 200, missing token 401, RBAC 403, zero-plaintext list, audited reveal & TOTP" {
  let app = @vault_server.AppState::init(make_test_config(skip_seed=true))
  defer app.close()

  let admin_user : @vault_server.AuthUser = {
    userid: 1,
    nickname: "安全管理员",
    email: None,
    avatar: None,
    departments: [1],
    is_global_admin: true,
  }
  let ops_viewer : @vault_server.AuthUser = {
    userid: 20,
    nickname: "运维小王",
    email: None,
    avatar: None,
    departments: [10],
    is_global_admin: false,
  }
  let media_editor : @vault_server.AuthUser = {
    userid: 30,
    nickname: "运营小李",
    email: None,
    avatar: None,
    departments: [20],
    is_global_admin: false,
  }
  let outsider : @vault_server.AuthUser = {
    userid: 99,
    nickname: "未授权成员",
    email: None,
    avatar: None,
    departments: [99],
    is_global_admin: false,
  }

  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "tok-admin" => Some(admin_user)
        "tok-ops" => Some(ops_viewer)
        "tok-media" => Some(media_editor)
        "tok-outsider" => Some(outsider)
        _ => None
      }
    }),
  )
  app.set_notify_hook(Some(fn(_, _) { true }))
  app.set_badge_hook(Some(fn(_, _) { () }))

  with_test_server(app, async fn(base) {
    // 1. /api/health returns 200 without auth
    let (h_code, h_body) = req_json("GET", "\{base}/api/health")
    assert_eq(h_code, 200)
    assert_true(h_body.contains("moonbit-native"))
    assert_true(h_body.contains("AES-256-GCM"))

    // 2. Unauthenticated internal endpoints MUST return 401
    let (u1, _) = req_json("GET", "\{base}/api/items")
    assert_eq(u1, 401)
    let (u2, _) = req_json("GET", "\{base}/api/credentials")
    assert_eq(u2, 401)
    let (u3, _) = req_json("GET", "\{base}/api/me")
    assert_eq(u3, 401)
    let (u4, _) = req_json("GET", "\{base}/api/vaults")
    assert_eq(u4, 401)
    let (u5, _) = req_json("GET", "\{base}/api/audit")
    assert_eq(u5, 401)
    // Invalid bearer token -> 401
    let (u6, _) = req_json(
      "GET",
      "\{base}/api/credentials",
      token=Some("bad-token"),
    )
    assert_eq(u6, 401)

    // 3. Admin creates vault
    let (v_code, v_body) = req_json(
      "POST",
      "\{base}/api/vaults",
      token=Some("tok-admin"),
      body=Some(
        "{\"name\":\"生产运维库\",\"description\":\"核心密钥\",\"color\":\"#2F7AE5\"}",
      ),
    )
    assert_eq(v_code, 201)
    let vault_id = match (@json.parse(v_body) catch { _ => Json::null() }) {
      Object(m) =>
        match m.get("vault") {
          Some(Object(vm)) => test_json_str(vm, "id")
          _ => ""
        }
      _ => ""
    }
    assert_true(vault_id.has_prefix("v_"))

    // 4. Grant department #10 viewer & user #30 editor
    let (m1_code, _) = req_json(
      "POST",
      "\{base}/api/vaults/\{vault_id}/members",
      token=Some("tok-admin"),
      body=Some(
        "{\"targetType\":\"department\",\"targetId\":10,\"targetName\":\"运维部门\",\"role\":\"viewer\"}",
      ),
    )
    assert_eq(m1_code, 201)
    let (m2_code, _) = req_json(
      "POST",
      "\{base}/api/vaults/\{vault_id}/members",
      token=Some("tok-admin"),
      body=Some(
        "{\"targetType\":\"user\",\"targetId\":30,\"targetName\":\"运营小李\",\"role\":\"editor\"}",
      ),
    )
    assert_eq(m2_code, 201)

    // 5. Editor creates a credential with password + apiKey + TOTP
    let secret_pwd = "UltraSecret#Prod2026!"
    let secret_ak = "sk_live_never_expose_in_list_987654"
    let secret_totp = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    let create_payload = "{\"vaultId\":\"\{vault_id}\",\"type\":\"login\",\"title\":\"生产云主控台\",\"username\":\"root-ops\",\"url\":\"https://console.example.com\",\"expiresAt\":\"2026-12-30\",\"remindDays\":14,\"secrets\":{\"password\":\"\{secret_pwd}\",\"apiKey\":\"\{secret_ak}\",\"totpSecret\":\"\{secret_totp}\"}}"
    let (c_code, c_body) = req_json(
      "POST",
      "\{base}/api/items",
      token=Some("tok-media"),
      body=Some(create_payload),
    )
    assert_eq(c_code, 201)
    assert_false(c_body.contains(secret_pwd))
    assert_false(c_body.contains(secret_ak))
    assert_false(c_body.contains(secret_totp))

    let item_id = match (@json.parse(c_body) catch { _ => Json::null() }) {
      Object(m) =>
        match m.get("item") {
          Some(Object(im)) => test_json_str(im, "id")
          _ => ""
        }
      _ => ""
    }
    assert_true(item_id.has_prefix("cred_"))

    // 6. Verify raw SQLite storage contains ZERO plaintext
    let raw_row = app.store.get_credential_row_with_vault(item_id).unwrap()
    assert_true(raw_row.secret_ciphertext.has_prefix("v1:"))
    assert_false(raw_row.secret_ciphertext.contains(secret_pwd))
    assert_false(raw_row.secret_ciphertext.contains(secret_ak))
    assert_false(raw_row.secret_ciphertext.contains(secret_totp))

    // 7. Department-authorized viewer lists items via BOTH /api/items and /api/credentials -> ZERO plaintext!
    let (l1_code, l1_body) = req_json(
      "GET",
      "\{base}/api/items",
      token=Some("tok-ops"),
    )
    assert_eq(l1_code, 200)
    assert_true(l1_body.contains("生产云主控台"))
    assert_false(l1_body.contains(secret_pwd))
    assert_false(l1_body.contains(secret_ak))
    assert_false(l1_body.contains(secret_totp))
    assert_false(l1_body.contains("secret_ciphertext"))

    let (l2_code, l2_body) = req_json(
      "GET",
      "\{base}/api/credentials",
      token=Some("tok-ops"),
    )
    assert_eq(l2_code, 200)
    assert_true(l2_body.contains("生产云主控台"))
    assert_false(l2_body.contains(secret_pwd))
    assert_false(l2_body.contains(secret_ak))

    // Also verify /apps/vault/api/items prefix stripping works
    let (l3_code, l3_body) = req_json(
      "GET",
      "\{base}/apps/vault/api/items",
      token=Some("tok-ops"),
    )
    assert_eq(l3_code, 200)
    assert_true(l3_body.contains("生产云主控台"))

    // 8. Outsider gets empty list and HTTP 403 on all direct access / reveal / totp
    let (ol_code, ol_body) = req_json(
      "GET",
      "\{base}/api/items",
      token=Some("tok-outsider"),
    )
    assert_eq(ol_code, 200)
    assert_false(ol_body.contains("生产云主控台"))

    let (ov_code, _) = req_json(
      "GET",
      "\{base}/api/items?vaultId=\{vault_id}",
      token=Some("tok-outsider"),
    )
    assert_eq(ov_code, 403)

    let (og_code, _) = req_json(
      "GET",
      "\{base}/api/items/\{item_id}",
      token=Some("tok-outsider"),
    )
    assert_eq(og_code, 403)

    let (or_code, _) = req_json(
      "POST",
      "\{base}/api/items/\{item_id}/reveal",
      token=Some("tok-outsider"),
      body=Some("{\"action\":\"view\"}"),
    )
    assert_eq(or_code, 403)

    let (ot_code, _) = req_json(
      "POST",
      "\{base}/api/items/\{item_id}/totp",
      token=Some("tok-outsider"),
      body=Some("{\"action\":\"totp\"}"),
    )
    assert_eq(ot_code, 403)

    // 9. Viewer CANNOT patch or delete (403); Editor CANNOT delete (403)
    let (vp_code, _) = req_json(
      "PATCH",
      "\{base}/api/items/\{item_id}",
      token=Some("tok-ops"),
      body=Some("{\"title\":\"试图篡改\"}"),
    )
    assert_eq(vp_code, 403)

    let (ed_code, _) = req_json(
      "DELETE",
      "\{base}/api/items/\{item_id}",
      token=Some("tok-media"),
    )
    assert_eq(ed_code, 403)

    // 10. Viewer explicitly reveals & fetches TOTP -> succeeds & synchronously writes immutable audit logs
    let (rev_code, rev_body) = req_json(
      "POST",
      "\{base}/api/items/\{item_id}/reveal",
      token=Some("tok-ops"),
      body=Some("{\"action\":\"copy\",\"field\":\"密码\"}"),
    )
    assert_eq(rev_code, 200)
    assert_true(rev_body.contains(secret_pwd))
    assert_true(rev_body.contains(secret_ak))

    let (totp_code, totp_body) = req_json(
      "POST",
      "\{base}/api/items/\{item_id}/totp",
      token=Some("tok-ops"),
      body=Some("{\"action\":\"totp\"}"),
    )
    assert_eq(totp_code, 200)
    let code_str = match (@json.parse(totp_body) catch { _ => Json::null() }) {
      Object(m) =>
        match m.get("totp") {
          Some(Object(tm)) => test_json_str(tm, "code")
          _ => ""
        }
      _ => ""
    }
    assert_eq(code_str.length(), 6)

    // 11. Partial PATCH preserves existing password while updating title
    let (patch_code, _) = req_json(
      "PATCH",
      "\{base}/api/items/\{item_id}",
      token=Some("tok-media"),
      body=Some("{\"title\":\"生产云主控台 v2\"}"),
    )
    assert_eq(patch_code, 200)
    let after_patch = app.store.reveal_credential_secret(item_id).unwrap()
    assert_eq(after_patch.password, Some(secret_pwd))
    assert_eq(after_patch.api_key, Some(secret_ak))

    // 12. Viewer cannot view audit logs (403); Admin sees create, member_change, copy, totp, update
    let (va_code, _) = req_json(
      "GET",
      "\{base}/api/audit",
      token=Some("tok-ops"),
    )
    assert_eq(va_code, 403)

    let (aa_code, aa_body) = req_json(
      "GET",
      "\{base}/api/audit",
      token=Some("tok-admin"),
    )
    assert_eq(aa_code, 200)
    assert_true(aa_body.contains("\"action\":\"copy\""))
    assert_true(aa_body.contains("\"action\":\"totp\""))
    assert_true(aa_body.contains("\"action\":\"create\""))
    assert_true(aa_body.contains("\"action\":\"member_change\""))
    assert_true(aa_body.contains("\"action\":\"update\""))
    // Audit logs MUST NEVER contain plaintext secrets
    assert_false(aa_body.contains(secret_pwd))
    assert_false(aa_body.contains(secret_ak))
  })
}

///|
async test "In-place upgrade compatibility with existing 0.1.0 SQLite DB & Node ciphertexts" {
  let db_path = "/tmp/vault_test_010_compat_\{@vault_server.random_hex_sync(4)}.db"
  // Create a database strictly with 0.1.0 schema & real Node 0.1.0 ciphertext (NODE_VEC4_ENV)
  {
    let conn = @sqlite3.Connection::open(db_path) catch {
      _ => fail("open legacy db")
    }
    let ddl =
      #|CREATE TABLE vaults (
      #|  id TEXT PRIMARY KEY,
      #|  name TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  color TEXT NOT NULL DEFAULT '#84C56A',
      #|  created_by INTEGER,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE TABLE vault_members (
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
      #|CREATE TABLE credentials (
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
      #|CREATE TABLE audit_logs (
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
      #|CREATE TABLE sys_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL
      #|);
    test_exec_sql(conn, ddl)
    test_exec_sql(
      conn,
      "INSERT INTO vaults VALUES ('v_legacy', '旧版0.1.0保险库', '平滑升级验证', '#84C56A', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');",
    )
    let ins = conn.prepare(
      "INSERT INTO credentials (id, vault_id, type, title, username, url, host, port, tags_json, has_totp, has_password, has_api_key, has_private_key, has_certificate, has_notes, password_strength, expires_at, remind_days, secret_ciphertext, created_by, updated_by, created_at, updated_at) VALUES ('cred_demo_wechat_2fa', 'v_legacy', 'login', '旧版加密凭据', 'legacy@example.com', 'https://mp.weixin.qq.com', '', '', '[\"0.1.0\"]', 1, 1, 1, 1, 1, 1, 'strong', '2027-06-01', 14, ?1, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
    ) catch {
      _ => fail("prep legacy insert")
    }
    ins.bind(index=1, NODE_VEC4_ENV) catch { _ => () }
    let _ = ins.step() catch { _ => false }
    ins.finalize() catch { _ => () }
    conn.close() catch { _ => () }
  }

  // Now open the 0.1.0 DB with Vault 0.2.0 MoonBit Native server
  let app = @vault_server.AppState::init(
    make_test_config(db_path~, master_key_env=CROSS_MASTER_KEY, skip_seed=false),
  )
  defer app.close()

  let admin : @vault_server.AuthUser = {
    userid: 1,
    nickname: "管理员",
    email: None,
    avatar: None,
    departments: [1],
    is_global_admin: true,
  }
  app.set_auth_hook(Some(fn(tok) { if tok == "adm" { Some(admin) } else { None } }))
  app.set_badge_hook(Some(fn(_, _) { () }))

  // Existing vaults prevent re-seeding
  let vaults = app.store.list_accessible_vaults(admin)
  assert_eq(vaults.length(), 1)
  assert_eq(vaults[0].id, "v_legacy")

  with_test_server(app, async fn(base) {
    // Reveal decrypts 0.1.0 Node ciphertext seamlessly
    let (r_code, r_body) = req_json(
      "POST",
      "\{base}/api/items/cred_demo_wechat_2fa/reveal",
      token=Some("adm"),
      body=Some("{\"action\":\"view\"}"),
    )
    assert_eq(r_code, 200)
    assert_true(r_body.contains("Demo#WeChat2026!Safe"))
    assert_true(r_body.contains("DEMO-AK-LTAI5tExampleKeyOnlyNotReal001"))
    assert_true(r_body.contains("中文安全备注：每季度轮换一次。"))

    // TOTP generates valid 6-digit code from decrypted 0.1.0 Node otpauth URI
    let (t_code, t_body) = req_json(
      "POST",
      "\{base}/api/items/cred_demo_wechat_2fa/totp",
      token=Some("adm"),
      body=Some("{\"action\":\"totp\"}"),
    )
    assert_eq(t_code, 200)
    assert_true(t_body.contains("\"issuer\":\"WeChatMP\""))
  })
}

///|
async test "Expiry evaluation, scheduled scan zero-plaintext bot cards, and 24h cooldown dedup" {
  let fixed_now = @vault_server.parse_date_to_ms("2026-12-25T00:00:00Z").unwrap()
  assert_eq(
    @vault_server.evaluate_expiry(
      Some("2026-12-20"),
      remind_days=14,
      now_ms=fixed_now,
    ).status,
    "expired",
  )
  assert_eq(
    @vault_server.evaluate_expiry(
      Some("2026-12-30"),
      remind_days=14,
      now_ms=fixed_now,
    ).status,
    "expiring",
  )
  assert_eq(
    @vault_server.evaluate_expiry(
      Some("2027-03-01"),
      remind_days=14,
      now_ms=fixed_now,
    ).status,
    "ok",
  )
  assert_eq(
    @vault_server.evaluate_expiry(None, remind_days=14, now_ms=fixed_now).status,
    "none",
  )

  // Seed demo data (includes expiring SSL cert 5 days out)
  let app = @vault_server.AppState::init(
    make_test_config(skip_seed=false, admin_user_ids=[1]),
  )
  defer app.close()

  let sent_msgs : Array[(Int32, String)] = []
  app.set_notify_hook(
    Some(fn(uid, text) {
      sent_msgs.push((uid, text))
      true
    }),
  )
  app.set_badge_hook(Some(fn(_, _) { () }))

  let scan1 = app.run_expiry_scan()
  assert_true(scan1.expiring_alerts >= 1)
  assert_true(sent_msgs.length() >= 1)

  let card = sent_msgs[0].1
  assert_true(card.contains("open-micro-app"))
  assert_true(card.contains("data-app-id=\"vault\""))
  // Must NEVER leak plaintext secret in alert cards
  assert_false(card.contains("DEMO-AK-LTAI5t"))
  assert_false(card.contains("DEMO-PRIVATE-KEY"))
  assert_false(card.contains("Demo#WeChat2026"))

  // Second scan within 24h cooldown does NOT duplicate
  let scan2 = app.run_expiry_scan()
  assert_eq(scan2.expiring_alerts, 0)
  assert_eq(scan2.expired_alerts, 0)
}
