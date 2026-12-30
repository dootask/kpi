///|
fn make_user(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_supervisor~ : Bool = false,
  can_weather_stop~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@example.com",
    avatar: "",
    is_admin,
    is_supervisor,
    can_weather_stop,
    token: "tok_\{userid}",
  }
}

///|
test "seed data matches PRD demo scenario" {
  let store = Store::open(":memory:")
  defer store.close()
  let admin = make_user(101, "陈志远", is_admin=true)

  let projects = store.list_projects(admin, "all")
  assert_true(projects.length() >= 2)
  assert_eq(projects[0].name, "天河智谷二期")

  let detail = store.get_daily_log_detail("log_th_260428", admin)
  assert_eq(detail.log.project_name, "天河智谷二期")
  assert_eq(detail.log.log_date, "2026-04-28")
  assert_eq(detail.log.stoppage_minutes, 55)
  assert_eq(detail.photos.length(), 6)
  assert_eq(detail.crew[0].team_name, "混凝土班")
  assert_eq(detail.crew[0].headcount, 18)
  assert_eq(detail.equipment[0].run_hours, 2.0)
  assert_eq(detail.progress[0].quantity, 42.0)
  assert_eq(detail.progress[0].unit, "m³")
  assert_eq(detail.obstacles[0].obstacle_no, "OBS-260428-03")
}

///|
test "same-day collaborative editing produces mergeable versions and version conflict returns 409" {
  let store = Store::open(":memory:")
  defer store.close()
  let u1 = make_user(201, "施工员甲")
  let u2 = make_user(202, "施工员乙")

  // Create draft on 2026-05-01
  let create_body : Map[String, Json] = Map([])
  create_body["projectId"] = Json::string("prj_thzg_02")
  create_body["logDate"] = Json::string("2026-05-01")
  create_body["summary"] = Json::string("上午完成 A3-12F 模板清理")
  let (log1, merged1) = store.create_or_merge_daily_log(create_body, u1)
  assert_eq(merged1, false)
  assert_eq(log1.version, 1)

  // Second user without mergeDraft hits 409 Conflict
  let dup_body : Map[String, Json] = Map([])
  dup_body["projectId"] = Json::string("prj_thzg_02")
  dup_body["logDate"] = Json::string("2026-05-01")
  dup_body["summary"] = Json::string("下午钢筋绑扎")
  let mut got_dup_conflict = false
  try {
    let _ = store.create_or_merge_daily_log(dup_body, u2)
  } catch {
    e => got_dup_conflict = @plugin_kit.api_fail_status(e) == 409
  }
  assert_true(got_dup_conflict)

  // Second user WITH mergeDraft succeeds and increments version
  dup_body["mergeDraft"] = Json::boolean(true)
  let (log2, merged2) = store.create_or_merge_daily_log(dup_body, u2)
  assert_eq(merged2, true)
  assert_eq(log2.version, 2)
  assert_true(log2.summary.contains("施工员乙 合并补充"))
  assert_true(log2.collaborators.contains("施工员乙"))

  // User 1 trying to PATCH with stale expectedVersion=1 hits 409 unless merge=true
  let patch_body : Map[String, Json] = Map([])
  patch_body["expectedVersion"] = Json::number(1.0)
  patch_body["summary"] = Json::string("补充夜间养护计划")
  let mut got_ver_conflict = false
  try {
    let _ = store.update_daily_log(log1.id, patch_body, u1)
  } catch {
    e => got_ver_conflict = @plugin_kit.api_fail_code(e) == "VERSION_CONFLICT"
  }
  assert_true(got_ver_conflict)

  // With merge=true it merges cleanly into v3
  patch_body["merge"] = Json::boolean(true)
  let log3 = store.update_daily_log(log1.id, patch_body, u1)
  assert_eq(log3.version, 3)
  assert_true(log3.summary.contains("补充夜间养护计划"))
}

///|
test "locked log rejects direct overwrite and records post-lock amendment with original date and reason" {
  let store = Store::open(":memory:")
  defer store.close()
  let mgr = make_user(101, "陈志远", is_admin=true)

  // Attempt to overwrite locked log_th_260427 must fail with LOG_LOCKED
  let patch : Map[String, Json] = Map([])
  patch["summary"] = Json::string("非法篡改")
  let mut locked_err = ""
  try {
    let _ = store.update_daily_log("log_th_260427", patch, mgr)
  } catch {
    e => locked_err = @plugin_kit.api_fail_code(e)
  }
  assert_eq(locked_err, "LOG_LOCKED")

  // Attempt to add crew to locked log also fails
  let crew : Map[String, Json] = Map([])
  crew["teamName"] = Json::string("突击班")
  crew["headcount"] = Json::number(5.0)
  crew["workHours"] = Json::number(4.0)
  let mut crew_locked = false
  try {
    let _ = store.add_crew_entry("log_th_260427", crew, mgr)
  } catch {
    e => crew_locked = @plugin_kit.api_fail_code(e) == "LOG_LOCKED"
  }
  assert_true(crew_locked)

  // Formal post-lock amendment succeeds and records amend_date + original_log_date + reason
  let amend_body : Map[String, Json] = Map([])
  amend_body["amendDate"] = Json::string("2026-04-29")
  amend_body["fieldName"] = Json::string("crew_entries.headcount")
  amend_body["oldValue"] = Json::string("16 人")
  amend_body["newValue"] = Json::string("17 人")
  amend_body["reason"] = Json::string("补录晚班增援木工 1 人考勤")
  let rev = store.amend_daily_log("log_th_260427", amend_body, mgr)
  assert_eq(rev.action, "amend")
  assert_eq(rev.amend_date, "2026-04-29")
  assert_eq(rev.original_log_date, "2026-04-27")
  assert_eq(rev.reason, "补录晚班增援木工 1 人考勤")
}

///|
test "material unit conversion is stable and negative hours/quantities are rejected" {
  let (u1, bu1, f1, bq1) = normalize_material_unit("t", 6.5)
  assert_eq(u1, "t")
  assert_eq(bu1, "kg")
  assert_eq(f1, 1000.0)
  assert_eq(bq1, 6500.0)

  let (u2, bu2, f2, bq2) = normalize_material_unit("m3", 42.0)
  assert_eq(u2, "m³")
  assert_eq(bu2, "L")
  assert_eq(f2, 1000.0)
  assert_eq(bq2, 42000.0)

  let (u3, bu3, f3, bq3) = normalize_material_unit("bag", 12.0)
  assert_eq(u3, "袋(50kg)")
  assert_eq(bu3, "kg")
  assert_eq(f3, 50.0)
  assert_eq(bq3, 600.0)

  let store = Store::open(":memory:")
  defer store.close()
  let eng = make_user(105, "张伟")

  // Negative crew work hours rejected
  let neg_crew : Map[String, Json] = Map([])
  neg_crew["teamName"] = Json::string("测试班")
  neg_crew["headcount"] = Json::number(5.0)
  neg_crew["workHours"] = Json::number(-2.0)
  let mut neg_rejected = false
  try {
    let _ = store.add_crew_entry("log_th_260429", neg_crew, eng)
  } catch {
    e => neg_rejected = @plugin_kit.api_fail_status(e) == 400
  }
  assert_true(neg_rejected)

  // Progress without sourceRef rejected
  let vague_prog : Map[String, Json] = Map([])
  vague_prog["workItem"] = Json::string("已完成")
  vague_prog["quantity"] = Json::number(10.0)
  vague_prog["unit"] = Json::string("m²")
  vague_prog["areaName"] = Json::string("A3 楼 12 层")
  let mut missing_src = false
  try {
    let _ = store.add_progress_entry("log_th_260429", vague_prog, eng)
  } catch {
    e => missing_src = @plugin_kit.api_fail_code(e) == "MISSING_PROGRESS_SOURCE"
  }
  assert_true(missing_src)
}

///|
test "weak-network photo uploads deduplicate by deviceSeq and block identical SHA-256 reuse" {
  let store = Store::open(":memory:")
  defer store.close()
  let eng = make_user(105, "张伟")

  let img_a = make_seed_png(0)
  let digest_a = @plugin_kit.sha256_hex(img_a)
  let (ph1, dedup1) = store.record_photo(
    "log_th_260429",
    "area_th_a3_12",
    "A3 楼 12 层",
    "cure_1.png",
    "seed:0",
    "image/png",
    img_a.length(),
    digest_a,
    "PAD-09",
    "SEQ-100",
    "2026-04-29T09:00:00+08:00",
    23.16,
    113.41,
    3.5,
    "养护覆膜照片",
    "progress",
    eng,
  )
  assert_eq(dedup1, false)

  // Same deviceId + deviceSeq retries idempotently (uploaded only once)
  let (ph2, dedup2) = store.record_photo(
    "log_th_260429",
    "area_th_a3_12",
    "A3 楼 12 层",
    "cure_1.png",
    "seed:0",
    "image/png",
    img_a.length(),
    digest_a,
    "PAD-09",
    "SEQ-100",
    "2026-04-29T09:00:00+08:00",
    23.16,
    113.41,
    3.5,
    "养护覆膜照片",
    "progress",
    eng,
  )
  assert_eq(dedup2, true)
  assert_eq(ph2.id, ph1.id)

  // Different deviceSeq with IDENTICAL image digest rejected (prevent filler photos)
  let mut dup_digest_err = ""
  try {
    let _ = store.record_photo(
      "log_th_260429",
      "area_th_a3_12",
      "A3 楼 12 层",
      "fake_dup.png",
      "seed:0",
      "image/png",
      img_a.length(),
      digest_a,
      "PAD-09",
      "SEQ-101",
      "2026-04-29T09:05:00+08:00",
      23.16,
      113.41,
      3.5,
      "重复充数照片",
      "progress",
      eng,
    )
  } catch {
    e => dup_digest_err = @plugin_kit.api_fail_code(e)
  }
  assert_eq(dup_digest_err, "DUPLICATE_PHOTO_DIGEST")
}

///|
test "weather stoppage requires authorized role and offline sync blocks submit/lock" {
  let store = Store::open(":memory:")
  defer store.close()
  let eng = make_user(105, "张伟")
  let weather_auth = make_user(108, "安全总监", can_weather_stop=true)

  let ws_body : Map[String, Json] = Map([])
  ws_body["weatherCondition"] = Json::string("storm")
  ws_body["stoppageMinutes"] = Json::number(45.0)
  ws_body["stoppageReason"] = Json::string("雷暴大风停工")

  // Regular engineer cannot authorize severe weather stoppage
  let mut forbidden = false
  try {
    let _ = store.authorize_weather_stop("log_th_260429", ws_body, eng)
  } catch {
    e => forbidden = @plugin_kit.api_fail_status(e) == 403
  }
  assert_true(forbidden)

  // Authorized role succeeds
  let updated = store.authorize_weather_stop("log_th_260429", ws_body, weather_auth)
  assert_eq(updated.stoppage_minutes, 45)
  assert_eq(updated.weather_stop_authorized_name, "安全总监")

  // Offline sync: sorts events by deviceSeq, deduplicates replays, blocks submit
  let ev1 : Map[String, Json] = Map([])
  ev1["deviceSeq"] = Json::number(2.0)
  ev1["action"] = Json::string("submit")
  ev1["logId"] = Json::string("log_th_260429")
  ev1["payload"] = Json::object(Map([]))

  let p_crew : Map[String, Json] = Map([])
  p_crew["teamName"] = Json::string("水电预埋班")
  p_crew["headcount"] = Json::number(6.0)
  p_crew["workHours"] = Json::number(8.0)
  let ev2 : Map[String, Json] = Map([])
  ev2["deviceSeq"] = Json::number(1.0)
  ev2["action"] = Json::string("crew_add")
  ev2["logId"] = Json::string("log_th_260429")
  ev2["payload"] = Json::object(p_crew)

  let sync_body : Map[String, Json] = Map([])
  sync_body["deviceId"] = Json::string("PAD-FIELD-1")
  sync_body["events"] = Json::array([Json::object(ev1), Json::object(ev2)])
  let res = store.sync_offline_events(sync_body, eng)
  match res {
    Object(m) => {
      assert_eq(json_int(m, "applied", 0), 1)
      assert_eq(json_int(m, "rejected", 0), 1)
    }
    _ => assert_true(false)
  }

  // Replaying same seq=1 deduplicates
  let res2 = store.sync_offline_events(sync_body, eng)
  match res2 {
    Object(m) => {
      assert_eq(json_int(m, "applied", 0), 0)
      assert_eq(json_int(m, "deduplicated", 0), 1)
    }
    _ => assert_true(false)
  }
}

///|
test "weekly report, project scope isolation, and CSV import/export desensitization" {
  let store = Store::open(":memory:")
  defer store.close()
  let admin = make_user(101, "陈志远", is_admin=true)

  // Weekly report detects open obstacle OBS-260428-03 and photo gaps
  let wr = store.get_weekly_report(admin, "prj_thzg_02", "2026-04-24", "2026-04-30")
  match wr {
    Object(m) => {
      assert_eq(json_int(m, "denominatorDays", 0), 7)
      assert_true(json_int(m, "recordedLogDays", 0) >= 4)
      assert_true(json_int(m, "openObstacleCount", 0) >= 1)
      assert_true(json_int(m, "photoGapCount", 0) >= 1)
    }
    _ => assert_true(false)
  }

  // Restricted project blocks outsider access
  let p_body : Map[String, Json] = Map([])
  p_body["name"] = Json::string("保密试验楼项目")
  p_body["memberIds"] = Json::array([Json::number(101.0)])
  let secret_proj = store.create_project(p_body, admin)
  let outsider = make_user(999, "外部访客")
  let outsider_projects = store.list_projects(outsider, "all")
  let mut sees_secret = false
  for p in outsider_projects {
    if p.id == secret_proj.id {
      sees_secret = true
    }
  }
  assert_eq(sees_secret, false)

  // CSV export desensitization masks names
  let csv = store.export_logs_csv(admin, "prj_thzg_02", "", "", "all", true)
  assert_true(csv.contains("天河智谷二期"))
  assert_true(csv.contains("张*"))
  assert_eq(csv.contains("张伟"), false)

  // CSV import preview + dedup + commit
  let imp : Map[String, Json] = Map([])
  imp["projectId"] = Json::string("prj_thzg_02")
  imp["preview"] = Json::boolean(true)
  imp["csv"] = Json::string(
    "\u{FEFF}source_key,log_date,weather,temp_min,temp_max,wind_level,summary\nIMP-01,2026-05-02,sunny,21,29,2级,屋面女儿墙砌筑\nIMP-01,2026-05-03,cloudy,20,27,3级,重复来源键应跳过\nIMP-BAD,bad-date,sunny,20,28,2级,错误日期",
  )
  let prev_res = store.import_csv_logs(imp, admin)
  match prev_res {
    Object(m) => {
      assert_eq(json_int(m, "duplicateCount", 0), 1)
      assert_eq(json_int(m, "errorCount", 0), 1)
      assert_eq(json_int(m, "importedCount", 0), 0)
    }
    _ => assert_true(false)
  }
  imp["preview"] = Json::boolean(false)
  let commit_res = store.import_csv_logs(imp, admin)
  match commit_res {
    Object(m) => assert_eq(json_int(m, "importedCount", 0), 1)
    _ => assert_true(false)
  }
}

///|
fn is_valid_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
fn assert_valid_unified_entry(entry : Json) -> Map[String, Json] raise {
  match entry {
    Object(m) => {
      let id = @site_log_server.json_str(m, "id", "")
      let title = @site_log_server.json_str(m, "title", "")
      assert_true(id != "")
      assert_true(title != "")
      assert_true(m.contains("desc"))
      assert_true(m.contains("activity"))
      assert_true(m.contains("icon"))
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          for tag in tags {
            match tag {
              Object(tm) => {
                assert_true(@site_log_server.json_str(tm, "name", "") != "")
                assert_true(is_valid_tone(@site_log_server.json_str(tm, "tone", "")))
              }
              _ => assert_true(false)
            }
          }
        }
        _ => assert_true(false)
      }
      match m.get("open") {
        Some(Object(om)) => {
          assert_eq(@site_log_server.json_str(om, "key", ""), "home")
          match om.get("query") {
            Some(Object(qm)) =>
              for _, v in qm {
                let is_flat = match v {
                  String(_) | Number(_, ..) | True | False => true
                  _ => false
                }
                assert_true(is_flat)
              }
            _ => assert_true(false)
          }
        }
        _ => assert_true(false)
      }
      m
    }
    _ => {
      assert_true(false)
      Map([])
    }
  }
}

///|
test "unified search covers logs, projects, obstacles, observations with visibility isolation and pagination" {
  let store = @site_log_server.Store::open(":memory:")
  defer store.close()
  let admin = make_user(101, "陈志远", is_admin=true)
  let proj_member = make_user(201, "项目专员")
  let outsider = make_user(999, "外部成员")

  // Empty query returns empty non-paginated response
  let (empty_entries, empty_pag, empty_cur) = store.unified_search(
    admin, "   ", 10, 0, false,
  )
  assert_eq(empty_entries.length(), 0)
  assert_eq(empty_pag, false)
  assert_eq(empty_cur, None)

  // Core entities hit on seeded data: daily log + project + obstacle + observation
  let (hits_zh, _, _) = store.unified_search(admin, "天河智谷", 20, 0, false)
  assert_true(hits_zh.length() >= 4)
  let mut has_project = false
  let mut has_log = false
  let mut has_obstacle = false
  let mut has_observation = false
  for entry in hits_zh {
    let m = assert_valid_unified_entry(entry)
    let id = @site_log_server.json_str(m, "id", "")
    if id.has_prefix("project:") {
      has_project = true
    } else if id.has_prefix("log:") {
      has_log = true
    } else if id.has_prefix("obstacle:") {
      has_obstacle = true
    } else if id.has_prefix("observation:") {
      has_observation = true
    }
  }
  assert_true(has_project)
  assert_true(has_log)
  assert_true(has_obstacle)
  assert_true(has_observation)

  // Child metadata search (e.g. equipment "汽车泵车" matches daily log)
  let (pump_hits, _, _) = store.unified_search(admin, "汽车泵车", 10, 0, false)
  assert_true(pump_hits.length() >= 1)
  let first_pump = assert_valid_unified_entry(pump_hits[0])
  assert_true(@site_log_server.json_str(first_pump, "id", "").has_prefix("log:"))

  // Restricted project isolation: create private project, log, obstacle, observation
  let p_body : Map[String, Json] = Map([])
  p_body["name"] = Json::string("绝密地下管廊SecretSiteX")
  p_body["code"] = Json::string("PRJ-SEC-X")
  p_body["memberIds"] = Json::array([Json::number(201.0)])
  let sec_proj = store.create_project(p_body, admin)

  let l_body : Map[String, Json] = Map([])
  l_body["projectId"] = Json::string(sec_proj.id)
  l_body["logDate"] = Json::string("2026-05-05")
  l_body["summary"] = Json::string("SecretSiteX 盾构掘进首日记录")
  let (sec_log, _) = store.create_or_merge_daily_log(l_body, proj_member)

  let ob_body : Map[String, Json] = Map([])
  ob_body["title"] = Json::string("SecretSiteX 管片渗水阻碍")
  ob_body["severity"] = Json::string("high")
  let _ = store.add_obstacle(sec_log.id, ob_body, proj_member)

  let obs_body : Map[String, Json] = Map([])
  obs_body["obsType"] = Json::string("side_station")
  obs_body["title"] = Json::string("SecretSiteX 注浆旁站")
  obs_body["content"] = Json::string("SecretSiteX 同步注浆压力与浆液配比旁站核验正常")
  let _ = store.add_observation(sec_log.id, obs_body, admin)

  // Outsider sees 0 hits for restricted project entities
  let (out_hits, out_pag, out_cur) = store.unified_search(
    outsider, "SecretSiteX", 10, 0, false,
  )
  assert_eq(out_hits.length(), 0)
  assert_eq(out_pag, false)
  assert_eq(out_cur, None)

  // Authorized member sees all 4 restricted entities and paginates with cursor
  let (p1, pag1, cur1) = store.unified_search(
    proj_member, "SecretSiteX", 2, 0, false,
  )
  assert_eq(p1.length(), 2)
  assert_eq(pag1, true)
  assert_eq(cur1, Some("2"))

  let (p2, pag2, cur2) = store.unified_search(
    proj_member, "SecretSiteX", 2, 2, false,
  )
  assert_eq(p2.length(), 2)
  assert_eq(pag2, false)
  assert_eq(cur2, None)
  // No duplicate IDs across pages
  let p1_ids : Array[String] = []
  for e in p1 {
    p1_ids.push(@site_log_server.json_str(assert_valid_unified_entry(e), "id", ""))
  }
  for e in p2 {
    let id = @site_log_server.json_str(assert_valid_unified_entry(e), "id", "")
    assert_eq(p1_ids.contains(id), false)
  }

  // English localization via is_en=true
  let (en_hits, _, _) = store.unified_search(admin, "OBS-260428-03", 5, 0, true)
  assert_true(en_hits.length() >= 1)
  let en_m = assert_valid_unified_entry(en_hits[0])
  match en_m.get("tags") {
    Some(Array(tags)) =>
      match tags[0] {
        Object(tm) =>
          assert_eq(@site_log_server.json_str(tm, "name", ""), "Obstacle")
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }
}

///|
async test "HTTP GET /api/unified-search enforces auth, q fallback, Accept-Language, limit and cursor" {
  let tmp = @fs.tmpdir(prefix="site_log_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  let cfg : @site_log_server.AppConfig = {
    db_path: "\{tmp}/site_log.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "site-log",
    app_secret: "",
    admin_user_ids: [101],
    supervisor_user_ids: [102],
    weather_stop_user_ids: [101],
    skip_seed: false,
    version: @site_log_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @site_log_server.AppState::init(cfg)
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "admin-tok" {
        Some(make_user(101, "陈志远", is_admin=true))
      } else if tok == "outsider-tok" {
        Some(make_user(999, "外部访客"))
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=2026")
    assert_eq(r401.code, 401)

    let h_zh : Map[@http.CaseInsensitiveString, String] = Map([])
    h_zh[@http.CaseInsensitiveString("Authorization")] = "Bearer admin-tok"
    h_zh[@http.CaseInsensitiveString("Accept-Language")] = "zh-CN"

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=h_zh,
    )
    assert_eq(r_empty.code, 200)
    match (@json.parse(b_empty.text()) catch { _ => Json::null() }) {
      Object(m) => {
        match m.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 0)
          _ => assert_true(false)
        }
        assert_eq(m.get("isPaginated"), Some(Json::boolean(false)))
        assert_eq(m.get("cursor"), Some(Json::null()))
      }
      _ => assert_true(false)
    }

    // 3. `q` fallback + cursor pagination (limit=1)
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?q=2026&limit=1",
      headers=h_zh,
    )
    assert_eq(r_p1.code, 200)
    let text_p1 = b_p1.text()
    assert_eq(text_p1.contains("DooTask"), false)
    match (@json.parse(text_p1) catch { _ => Json::null() }) {
      Object(m) => {
        assert_eq(m.get("isPaginated"), Some(Json::boolean(true)))
        assert_eq(m.get("cursor"), Some(Json::string("1")))
        match m.get("entries") {
          Some(Array(arr)) => {
            assert_eq(arr.length(), 1)
            let _ = assert_valid_unified_entry(arr[0])
          }
          _ => assert_true(false)
        }
      }
      _ => assert_true(false)
    }

    // 4. Page 2 via cursor=1 with English Accept-Language
    let h_en : Map[@http.CaseInsensitiveString, String] = Map([])
    h_en[@http.CaseInsensitiveString("Authorization")] = "Bearer admin-tok"
    h_en[@http.CaseInsensitiveString("Accept-Language")] = "en-US"
    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=OBS-260428-03&limit=5&cursor=0",
      headers=h_en,
    )
    assert_eq(r_p2.code, 200)
    match (@json.parse(b_p2.text()) catch { _ => Json::null() }) {
      Object(m) =>
        match m.get("entries") {
          Some(Array(arr)) => {
            assert_true(arr.length() >= 1)
            let e0 = assert_valid_unified_entry(arr[0])
            match e0.get("open") {
              Some(Object(om)) =>
                match om.get("query") {
                  Some(Object(qm)) =>
                    assert_eq(@site_log_server.json_str(qm, "tab", ""), "obstacles")
                  _ => assert_true(false)
                }
              _ => assert_true(false)
            }
          }
          _ => assert_true(false)
        }
      _ => assert_true(false)
    }
  })
}
