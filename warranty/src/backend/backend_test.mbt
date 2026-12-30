///|
/// Comprehensive unit & domain invariant tests for Warranty Service (Batch 15).
fn admin_user() -> AuthUser {
  {
    userid: 1,
    nickname: "管理员·林峰",
    email: "admin@example.com",
    avatar: "",
    token: "tok_admin",
    is_admin: true,
    is_manager: true,
    is_technician: true,
    is_auditor: true,
    can_export: true,
    can_view_sensitive: true,
    is_revoked: false,
    regions: [],
  }
}

///|
fn east_tech_user() -> AuthUser {
  {
    userid: 20,
    nickname: "华东工程师·刘洋",
    email: "east@example.com",
    avatar: "",
    token: "tok_east",
    is_admin: false,
    is_manager: false,
    is_technician: true,
    is_auditor: false,
    can_export: false,
    can_view_sensitive: false,
    is_revoked: false,
    regions: ["华东区"],
  }
}

///|
test "PRD seed data and policy version non-retroactivity" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()

  // Verify PRD core seed: SN-GREE-8821, 2025-08-16, 24 months, WR-260506-031, E6
  let asset = store.get_asset_by_serial("SN-GREE-8821").unwrap()
  assert_eq(asset.purchase_date, "2025-08-16")
  assert_eq(asset.warranty_expires_at, "2027-08-16")

  let claim = store.get_claim("WR-260506-031").unwrap()
  assert_eq(claim.serial_no, "SN-GREE-8821")
  assert_eq(claim.fault_code, "E6")
  assert_eq(claim.eligibility_policy_version, 1)

  let auths = store.list_claim_authorizations(claim.id)
  assert_eq(auths.length(), 2)

  // Publish policy v3 (48 months) and verify existing eligibility check elg_031 is untouched!
  let v3_body : Map[String, Json] = Map([])
  v3_body["name"] = Json::string("家用空调 48 个月旗舰延保（v3）")
  v3_body["durationMonths"] = Json::number(48.0)
  v3_body["effectiveFrom"] = Json::string("2026-09-01")
  let v3 = store.create_policy(admin, v3_body, parent_id="pol_hvac_24m_v2")
  assert_eq(v3.version, 3)

  let elgs = store.list_claim_eligibilities(claim.id)
  assert_eq(elgs.length(), 1)
  assert_eq(elgs[0].policy_version, 1)
  assert_eq(elgs[0].warranty_expires_at, "2027-08-16")
}

///|
test "Authorization quota conservation and reject reuse after 1 visit used" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()
  let claim = store.get_claim("WR-260506-031").unwrap()

  // Use auth_031_visit (approved_qty = 1) once -> succeeds
  let rep1 : Map[String, Json] = Map([])
  rep1["authorizationId"] = Json::string("auth_031_visit")
  rep1["actionDetail"] = Json::string("首次上门检测并更换外机风机启动电容")
  rep1["partName"] = Json::string("风机电容 3.5uF")
  rep1["partSerialNo"] = Json::string("CAP-260506-01")
  rep1["oldPartRecovered"] = Json::boolean(true)
  rep1["consumeQty"] = Json::number(1.0)
  rep1["laborAmountCents"] = Json::number(20000.0)
  rep1["partsAmountCents"] = Json::number(0.0)
  rep1["testResult"] = Json::string("passed")
  rep1["testNotes"] = Json::string("制冷连续运行 30 分钟无 E6 报错")
  let (_, rec1) = store.create_repair_action(admin, claim.id, rep1)
  assert_eq(rec1.revision_no, 1)

  let auth_after = store.get_authorization("auth_031_visit").unwrap()
  assert_eq(auth_after.used_qty, 1)
  assert_eq(auth_after.remaining_qty, 0)
  assert_eq(
    auth_after.approved_qty,
    auth_after.used_qty + auth_after.cancelled_qty + auth_after.remaining_qty,
  )

  // Attempt to use auth_031_visit a SECOND time -> must fail with Conflict (AUTH_EXHAUSTED)
  let mut rejected = false
  let _ = store.create_repair_action(admin, claim.id, rep1) catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "AUTH_EXHAUSTED")
      rejected = true
      (claim, rec1)
    }
    _ => abort("expected Conflict(AUTH_EXHAUSTED)")
  }
  assert_true(rejected)

  // Revision of repair action preserves original and increments revision_no
  let rev_body : Map[String, Json] = Map([])
  rev_body["parentActionId"] = Json::string(rec1.id)
  rev_body["actionDetail"] = Json::string("修订补充：复测外机风机电流 0.42A 正常")
  rev_body["consumeQty"] = Json::number(0.0)
  rev_body["testResult"] = Json::string("passed")
  let (_, rev2) = store.create_repair_action(admin, claim.id, rev_body)
  assert_eq(rev2.revision_no, 2)
  assert_eq(rev2.parent_action_id, rec1.id)
}

///|
test "Close gate requires customer confirmation and test result" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()
  let claim = store.get_claim("WR-260503-026").unwrap() // awaiting_customer, has passed test, NO customer confirmation

  // Closing without customer confirmation MUST fail
  let mut blocked_confirm = false
  let _ = store.close_claim(admin, claim.id, Map([])) catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "CUSTOMER_CONFIRMATION_REQUIRED")
      blocked_confirm = true
      claim
    }
    _ => abort("expected CUSTOMER_CONFIRMATION_REQUIRED")
  }
  assert_true(blocked_confirm)

  // Record customer confirmation -> now close succeeds
  let cnf_body : Map[String, Json] = Map([])
  cnf_body["confirmedByName"] = Json::string("沈思敏")
  cnf_body["confirmed"] = Json::boolean(true)
  cnf_body["satisfactionScore"] = Json::number(5.0)
  let _ = store.record_customer_confirmation(admin, claim.id, cnf_body)

  let closed = store.close_claim(admin, claim.id, Map([]))
  assert_eq(closed.status, "closed")
  assert_true(closed.closed_at != "")
}

///|
test "1-to-1 replacement asset binding rejects duplicate serial reuse" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()
  let claim = store.get_claim("WR-260506-031").unwrap()

  let rpl_body : Map[String, Json] = Map([])
  rpl_body["oldSerialNo"] = Json::string("SN-GREE-8821")
  rpl_body["newSerialNo"] = Json::string("SN-GREE-8821-NEW1")
  rpl_body["oldUnitReturnStatus"] = Json::string("in_transit")
  let (_, rpl) = store.bind_replacement_asset(admin, claim.id, rpl_body)
  assert_eq(rpl.old_serial_no, "SN-GREE-8821")
  assert_eq(rpl.new_serial_no, "SN-GREE-8821-NEW1")

  let old_a = store.get_asset_by_serial("SN-GREE-8821").unwrap()
  let new_a = store.get_asset_by_serial("SN-GREE-8821-NEW1").unwrap()
  assert_eq(old_a.status, "replaced")
  assert_eq(old_a.replaced_by_asset_id, new_a.id)
  assert_eq(new_a.replaces_asset_id, old_a.id)

  // Attempting to bind same old serial or same new serial again MUST fail
  let rpl_dup : Map[String, Json] = Map([])
  rpl_dup["oldSerialNo"] = Json::string("SN-GREE-8821")
  rpl_dup["newSerialNo"] = Json::string("SN-GREE-8821-NEW2")
  let mut dup_rejected = false
  let _ = store.bind_replacement_asset(admin, claim.id, rpl_dup) catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "REPLACEMENT_ONE_TO_ONE_CONFLICT")
      dup_rejected = true
      (claim, rpl)
    }
    _ => abort("expected REPLACEMENT_ONE_TO_ONE_CONFLICT")
  }
  assert_true(dup_rejected)
}

///|
test "90-day repeat fault auto links without merging and idempotency conflict check" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()

  // Create new E6 claim on SN-GREE-8821 within 90 days of WR-260506-031 (2026-05-06)
  let body : Map[String, Json] = Map([])
  body["serialNo"] = Json::string("SN-GREE-8821")
  body["faultCode"] = Json::string("E6")
  body["faultSymptom"] = Json::string("更换电容 20 天后再次报 E6 通讯保护")
  body["receivedAt"] = Json::string("2026-05-26T09:00:00Z")
  let new_claim = store.create_claim(admin, body)
  assert_true(new_claim.is_repeat_fault)
  assert_eq(new_claim.repeat_of_claim_no, "WR-260506-031")
  assert_true(new_claim.escalated)
  // Original claim remains separate (not merged)
  let orig = store.get_claim("WR-260506-031").unwrap()
  assert_true(orig.id != new_claim.id)

  // Pending proof eligibility check (cannot blindly mark in_warranty without proof)
  let elg_body : Map[String, Json] = Map([])
  elg_body["policyId"] = Json::string("pol_hvac_24m_v1")
  elg_body["proofStatus"] = Json::string("missing")
  let (_, elg) = store.check_claim_eligibility(admin, new_claim.id, elg_body)
  assert_eq(elg.verdict, "pending_proof")

  // Idempotency replay & 409 conflict on payload mismatch
  store.save_idempotency("idem-1", "POST", "/api/claims", "hash_a", 201, Json::string("ok"))
  let replay = store.check_idempotency("idem-1", "POST", "/api/claims", "hash_a")
  assert_true(replay is Some(_))
  let mut idem_conflict = false
  let _ = store.check_idempotency("idem-1", "POST", "/api/claims", "hash_b") catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "IDEMPOTENCY_CONFLICT")
      idem_conflict = true
      None
    }
    _ => abort("expected IDEMPOTENCY_CONFLICT")
  }
  assert_true(idem_conflict)

  // Regional scope isolation: East tech cannot see South claim WR-260506-031
  let east = east_tech_user()
  assert_true(!east.can_access_region(orig.region))

  // CSV preview detects duplicate & invalid date rows
  let csv = "serialNo,productName,productModel,batchNo,supplier,region,channel,customerName,customerContact,purchaseDate,salesProofRef,policyId\nSN-GREE-8821,重复序列,M1,B1,S1,华南区,线上,张三,13800001111,2026-01-01,INV1,pol_hvac_24m_v1\nSN-NEW-9001,新空调,KFR-35GW,B2,S1,华南区,线上,李四,13800002222,2026-02-01,INV2,pol_hvac_24m_v1\nSN-BAD-DATE,日期错,M2,B2,S1,华南区,线上,王五,13800003333,invalid,INV3,pol_hvac_24m_v1\n"
  let (valid, errors) = store.preview_assets_csv(csv)
  assert_eq(valid.length(), 1)
  assert_eq(errors.length(), 2)
}

///|
fn revoked_user() -> AuthUser {
  {
    userid: 99,
    nickname: "已离职专员",
    email: "revoked@example.com",
    avatar: "",
    token: "tok_revoked",
    is_admin: false,
    is_manager: false,
    is_technician: false,
    is_auditor: false,
    can_export: false,
    can_view_sensitive: false,
    is_revoked: true,
    regions: [],
  }
}

///|
fn expect_obj(j : Json) -> Map[String, Json] {
  match j {
    Object(m) => m
    _ => abort("expected JSON object")
  }
}

///|
fn expect_arr(j : Json) -> Array[Json] {
  match j {
    Array(a) => a
    _ => abort("expected JSON array")
  }
}

///|
fn is_valid_search_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
fn assert_valid_search_entry(entry : Json) -> Map[String, Json] raise {
  let e = expect_obj(entry)
  assert_true(json_str(e, "id", "") != "")
  assert_true(json_str(e, "title", "") != "")
  assert_true(e.get("desc") is Some(String(_)))
  assert_true(e.get("activity") is Some(String(_)))
  assert_eq(json_str(e, "icon", "x"), "")
  let tags = expect_arr(e.get("tags").unwrap())
  assert_true(tags.length() >= 1 && tags.length() <= 3)
  for t in tags {
    let tm = expect_obj(t)
    assert_true(json_str(tm, "name", "") != "")
    assert_true(is_valid_search_tone(json_str(tm, "tone", "")))
  }
  let open = expect_obj(e.get("open").unwrap())
  assert_eq(json_str(open, "key", ""), "home")
  let q = expect_obj(open.get("query").unwrap())
  for _, v in q {
    let is_prim = match v {
      String(_) | Number(_, ..) | True | False => true
      _ => false
    }
    assert_true(is_prim)
  }
  e
}

///|
test "federated unified-search: hits claims, assets, and policies with valid §1.5 shape and zh/en tags" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()

  // 1. Empty / whitespace term -> empty entries, isPaginated=false, cursor=null
  let empty_res = expect_obj(store.unified_search(admin, "   "))
  assert_eq(expect_arr(empty_res.get("entries").unwrap()).length(), 0)
  assert_eq(json_bool(empty_res, "isPaginated", true), false)
  assert_true(empty_res.get("cursor") is Some(Null))

  // 2. Serial search "SN-GREE-8821" hits both claim and covered asset with exact open.query
  let sn_res = expect_obj(store.unified_search(admin, "SN-GREE-8821", is_en=false))
  let sn_entries = expect_arr(sn_res.get("entries").unwrap())
  assert_eq(sn_entries.length(), 2)
  let mut saw_claim = false
  let mut saw_asset = false
  for item in sn_entries {
    let e = assert_valid_search_entry(item)
    let id = json_str(e, "id", "")
    let open_q = expect_obj(expect_obj(e.get("open").unwrap()).get("query").unwrap())
    if id == "claim:clm_260506_031" {
      saw_claim = true
      assert_eq(json_str(open_q, "tab", ""), "claims")
      assert_eq(json_str(open_q, "claim_id", ""), "clm_260506_031")
      let tags = expect_arr(e.get("tags").unwrap())
      assert_eq(json_str(expect_obj(tags[0]), "name", ""), "报修案件")
      assert_eq(json_str(expect_obj(tags[1]), "name", ""), "已授权")
    } else if id == "asset:ast_gree_8821" {
      saw_asset = true
      assert_eq(json_str(open_q, "tab", ""), "policies")
      assert_eq(json_str(open_q, "sub", ""), "assets")
      assert_eq(json_str(open_q, "asset_id", ""), "ast_gree_8821")
      assert_eq(json_str(open_q, "serial_no", ""), "SN-GREE-8821")
      let tags = expect_arr(e.get("tags").unwrap())
      assert_eq(json_str(expect_obj(tags[0]), "name", ""), "在保资产")
      assert_eq(json_str(expect_obj(tags[1]), "name", ""), "在保")
    }
  }
  assert_true(saw_claim)
  assert_true(saw_asset)

  // 3. Policy code search "POL-HVAC-24M" hits policies with English tags when is_en=true
  let pol_res = expect_obj(store.unified_search(admin, "POL-HVAC-24M", is_en=true))
  let pol_entries = expect_arr(pol_res.get("entries").unwrap())
  assert_eq(pol_entries.length(), 2)
  for item in pol_entries {
    let e = assert_valid_search_entry(item)
    assert_true(json_str(e, "id", "").has_prefix("policy:"))
    let open_q = expect_obj(expect_obj(e.get("open").unwrap()).get("query").unwrap())
    assert_eq(json_str(open_q, "tab", ""), "policies")
    assert_eq(json_str(open_q, "sub", ""), "policies")
    assert_true(json_str(open_q, "policy_id", "") != "")
    let tags = expect_arr(e.get("tags").unwrap())
    assert_eq(json_str(expect_obj(tags[0]), "name", ""), "Policy")
  }

  // 4. Common Chinese term ("空调"), English term ("warranty"), year ("2026"), and auth code ("AUTH-260506-01")
  let zh_all = expect_obj(store.unified_search(admin, "空调", limit=50))
  let zh_entries = expect_arr(zh_all.get("entries").unwrap())
  let mut has_c = false
  let mut has_a = false
  let mut has_p = false
  for item in zh_entries {
    let e = assert_valid_search_entry(item)
    let id = json_str(e, "id", "")
    if id.has_prefix("claim:") { has_c = true }
    if id.has_prefix("asset:") { has_a = true }
    if id.has_prefix("policy:") { has_p = true }
  }
  assert_true(has_c && has_a && has_p)

  let en_res = expect_obj(store.unified_search(admin, "warranty", limit=50, is_en=true))
  assert_true(expect_arr(en_res.get("entries").unwrap()).length() >= 10)

  let yr_res = expect_obj(store.unified_search(admin, "2026", limit=50))
  assert_true(expect_arr(yr_res.get("entries").unwrap()).length() >= 5)

  let auth_res = expect_obj(store.unified_search(admin, "AUTH-260506-01", is_en=true))
  let auth_entries = expect_arr(auth_res.get("entries").unwrap())
  assert_eq(auth_entries.length(), 1)
  let ae0 = assert_valid_search_entry(auth_entries[0])
  assert_eq(json_str(ae0, "id", ""), "claim:clm_260506_031")
  let atags = expect_arr(ae0.get("tags").unwrap())
  assert_eq(json_str(expect_obj(atags[0]), "name", ""), "Claim")
  assert_eq(json_str(expect_obj(atags[1]), "name", ""), "Authorized")
}

///|
test "federated unified-search: pagination, cursor boundaries, and limit clamping" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()

  let full = expect_obj(store.unified_search(admin, "空调", limit=50, cursor=0))
  let full_entries = expect_arr(full.get("entries").unwrap())
  let total = full_entries.length()
  assert_true(total >= 5)
  assert_eq(json_bool(full, "isPaginated", true), false)
  assert_true(full.get("cursor") is Some(Null))

  // Paginate with limit=2 across all pages
  let seen : Map[String, Bool] = Map([])
  let mut cursor = 0
  let mut pages = 0
  while true {
    let page = expect_obj(store.unified_search(admin, "空调", limit=2, cursor~))
    let arr = expect_arr(page.get("entries").unwrap())
    for item in arr {
      let e = assert_valid_search_entry(item)
      let id = json_str(e, "id", "")
      assert_true(!seen.contains(id))
      seen[id] = true
    }
    pages += 1
    let is_pag = json_bool(page, "isPaginated", false)
    if !is_pag {
      assert_true(page.get("cursor") is Some(Null))
      break
    }
    let next_cur_str = json_str(page, "cursor", "")
    assert_true(next_cur_str != "")
    cursor = @string.parse_int(next_cur_str) catch { _ => abort("bad cursor") }
    assert_true(pages <= 20)
  }
  assert_eq(seen.length(), total)
  assert_true(pages >= 3)

  // Out-of-bounds cursor -> empty + isPaginated=false + cursor=null
  let oob = expect_obj(store.unified_search(admin, "空调", limit=10, cursor=999))
  assert_eq(expect_arr(oob.get("entries").unwrap()).length(), 0)
  assert_eq(json_bool(oob, "isPaginated", true), false)
  assert_true(oob.get("cursor") is Some(Null))

  // Limit clamped to 1 when <= 0
  let min_lim = expect_obj(store.unified_search(admin, "空调", limit=0, cursor=0))
  assert_eq(expect_arr(min_lim.get("entries").unwrap()).length(), 1)
  assert_eq(json_bool(min_lim, "isPaginated", false), true)
  assert_eq(json_str(min_lim, "cursor", ""), "1")
}

///|
test "federated unified-search: strict regional RBAC, revoked isolation, and PII protection" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = admin_user()
  let east = east_tech_user() // regions: ["华东区"], can_view_sensitive: false
  let revoked = revoked_user()

  // 1. East technician CANNOT see South region claim, asset, or South-only policy
  assert_eq(
    expect_arr(expect_obj(store.unified_search(east, "SN-GREE-8821")).get("entries").unwrap()).length(),
    0,
  )
  assert_eq(
    expect_arr(expect_obj(store.unified_search(east, "WR-260506-031")).get("entries").unwrap()).length(),
    0,
  )
  assert_eq(
    expect_arr(expect_obj(store.unified_search(east, "POL-HVAC-24M")).get("entries").unwrap()).length(),
    0,
  )

  // 2. East technician CAN see East region claims/assets/policies and 全国 policies
  let east_heat = expect_arr(
    expect_obj(store.unified_search(east, "SN-HEAT-4109")).get("entries").unwrap(),
  )
  assert_eq(east_heat.length(), 2)
  let east_pol = expect_arr(
    expect_obj(store.unified_search(east, "POL-HEAT-18M")).get("entries").unwrap(),
  )
  assert_eq(east_pol.length(), 1)
  let national_pol = expect_arr(
    expect_obj(store.unified_search(east, "POL-AIR-12M")).get("entries").unwrap(),
  )
  assert_eq(national_pol.length(), 1)

  // 3. PII protection: East tech (can_view_sensitive=false) CANNOT probe unmasked phone 13588714109
  let east_pii = expect_arr(
    expect_obj(store.unified_search(east, "13588714109")).get("entries").unwrap(),
  )
  assert_eq(east_pii.length(), 0)
  // Admin (can_view_sensitive=true) CAN find by phone, and desc NEVER leaks full unmasked phone
  let admin_pii = expect_arr(
    expect_obj(store.unified_search(admin, "13588714109")).get("entries").unwrap(),
  )
  assert_true(admin_pii.length() >= 1)
  for item in admin_pii {
    let e = assert_valid_search_entry(item)
    assert_true(!json_str(e, "desc", "").contains("13588714109"))
  }

  // 4. Revoked user gets 0 entries
  let rev_entries = expect_arr(
    expect_obj(store.unified_search(revoked, "SN-GREE-8821")).get("entries").unwrap(),
  )
  assert_eq(rev_entries.length(), 0)
}

///|
async test "HTTP /api/unified-search: 401 auth, 403 revoked, q fallback, Accept-Language, pagination, and RBAC" {
  let tmp = @fs.tmpdir(prefix="warranty_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  let config : AppConfig = {
    db_path: "\{tmp}/warranty.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "warranty",
    app_secret: "",
    admin_user_ids: [1],
    manager_user_ids: [],
    technician_user_ids: [20],
    auditor_user_ids: [],
    skip_seed: false,
    version: APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "tok_admin" {
        Some(admin_user())
      } else if tok == "tok_east" {
        Some(east_tech_user())
      } else if tok == "tok_revoked" {
        Some(revoked_user())
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  let mk_headers = fn(tok : String, lang : String) -> Map[@http.CaseInsensitiveString, String] {
    let h : Map[@http.CaseInsensitiveString, String] = Map([])
    if tok != "" {
      h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{tok}"
    }
    if lang != "" {
      h[@http.CaseInsensitiveString("Accept-Language")] = lang
    }
    h
  }

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=WR-260506-031")
    assert_eq(r401.code, 401)
    let (r401_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=WR-260506-031",
      headers=mk_headers("invalid_tok", ""),
    )
    assert_eq(r401_bad.code, 401)

    // 2. Revoked user -> 403
    let (r403, _) = @http.get(
      "\{base_url}/api/unified-search?term=WR-260506-031",
      headers=mk_headers("tok_revoked", ""),
    )
    assert_eq(r403.code, 403)

    // 3. Empty term -> 200 empty shape
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=mk_headers("tok_admin", "zh-CN"),
    )
    assert_eq(r_empty.code, 200)
    let j_empty = expect_obj(@json.parse(b_empty.text()))
    assert_eq(expect_arr(j_empty.get("entries").unwrap()).length(), 0)
    assert_eq(json_bool(j_empty, "isPaginated", true), false)
    assert_true(j_empty.get("cursor") is Some(Null))

    // 4. Fallback to `q` when `term` is empty, honoring Accept-Language: en-US
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=&q=WR-260506-031",
      headers=mk_headers("tok_admin", "en-US,en;q=0.9"),
    )
    assert_eq(r_en.code, 200)
    let j_en = expect_obj(@json.parse(b_en.text()))
    let arr_en = expect_arr(j_en.get("entries").unwrap())
    assert_eq(arr_en.length(), 1)
    let e_en = assert_valid_search_entry(arr_en[0])
    assert_eq(json_str(e_en, "id", ""), "claim:clm_260506_031")
    let tags_en = expect_arr(e_en.get("tags").unwrap())
    assert_eq(json_str(expect_obj(tags_en[0]), "name", ""), "Claim")
    assert_eq(json_str(expect_obj(tags_en[1]), "name", ""), "Authorized")

    // 5. Accept-Language: zh-CN returns Chinese tags
    let (r_zh, b_zh) = @http.get(
      "\{base_url}/api/unified-search?term=WR-260506-031",
      headers=mk_headers("tok_admin", "zh-CN,zh;q=0.9"),
    )
    assert_eq(r_zh.code, 200)
    let arr_zh = expect_arr(expect_obj(@json.parse(b_zh.text())).get("entries").unwrap())
    assert_eq(arr_zh.length(), 1)
    let tags_zh = expect_arr(assert_valid_search_entry(arr_zh[0]).get("tags").unwrap())
    assert_eq(json_str(expect_obj(tags_zh[0]), "name", ""), "报修案件")
    assert_eq(json_str(expect_obj(tags_zh[1]), "name", ""), "已授权")

    // 6. Regional RBAC over HTTP: east tech cannot see South claim WR-260506-031, CAN see East SN-HEAT-4109
    let (r_east_blocked, b_east_blocked) = @http.get(
      "\{base_url}/api/unified-search?term=WR-260506-031",
      headers=mk_headers("tok_east", "zh-CN"),
    )
    assert_eq(r_east_blocked.code, 200)
    assert_eq(
      expect_arr(expect_obj(@json.parse(b_east_blocked.text())).get("entries").unwrap()).length(),
      0,
    )

    let (r_east_ok, b_east_ok) = @http.get(
      "\{base_url}/api/unified-search?term=SN-HEAT-4109",
      headers=mk_headers("tok_east", "zh-CN"),
    )
    assert_eq(r_east_ok.code, 200)
    assert_eq(
      expect_arr(expect_obj(@json.parse(b_east_ok.text())).get("entries").unwrap()).length(),
      2,
    )

    // 7. Pagination & clamping over HTTP (limit=0 -> 1, cursor=-5 -> 0)
    let (r_clamp, b_clamp) = @http.get(
      "\{base_url}/api/unified-search?term=2025&limit=0&cursor=-5",
      headers=mk_headers("tok_admin", "zh-CN"),
    )
    assert_eq(r_clamp.code, 200)
    let j_clamp = expect_obj(@json.parse(b_clamp.text()))
    assert_eq(expect_arr(j_clamp.get("entries").unwrap()).length(), 1)
    assert_eq(json_bool(j_clamp, "isPaginated", false), true)
    assert_eq(json_str(j_clamp, "cursor", ""), "1")
  })
}
