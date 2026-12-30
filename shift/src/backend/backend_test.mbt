///|
/// Comprehensive native unit & integration tests verifying every Staff Shift PRD invariant.

///|
fn make_admin_user() -> @shift_server.AuthUser {
  {
    userid: 1,
    nickname: "排班主管",
    email: "mgr@example.com",
    avatar: "",
    token: "tok_admin",
    is_admin: true,
    is_manager: true,
    is_supervisor: true,
    is_auditor: true,
    store_ids: [],
    employee_id: "",
    employment_status: "active",
  }
}

///|
fn make_employee_user(
  userid : Int32,
  name : String,
  emp_id : String,
  status~ : String = "active",
) -> @shift_server.AuthUser {
  {
    userid,
    nickname: name,
    email: "",
    avatar: "",
    token: "tok_emp",
    is_admin: false,
    is_manager: false,
    is_supervisor: false,
    is_auditor: false,
    store_ids: ["store_thwxc"],
    employee_id: emp_id,
    employment_status: status,
  }
}

///|
fn open_mem_store() -> @shift_server.Store {
  try! @shift_server.Store::open(":memory:", skip_seed=false)
}

///|
test "seed data matches PRD spec and weekday math" {
  let store = open_mem_store()
  defer store.close()
  assert_eq(@shift_server.iso_weekday_of_ymd("2026-05-04"), 1) // Monday
  assert_eq(@shift_server.iso_weekday_of_ymd("2026-05-06"), 3) // Wednesday
  assert_eq(@shift_server.iso_weekday_of_ymd("2026-05-10"), 7) // Sunday
  let s = store.get_store("store_thwxc").unwrap()
  assert_eq(s.name, "天河万象城")
  assert_eq(s.timezone, "Asia/Shanghai")
  let emps = store.list_employees(store_id="store_thwxc")
  assert_true(emps.length() >= 5)
  let r1 = store.get_roster("roster_th_20260504_v1").unwrap()
  assert_eq(r1.status, "published")
  let r2 = store.get_roster("roster_th_20260511_v1").unwrap()
  assert_eq(r2.status, "draft")
}

///|
test "overlapping shift for same employee is rejected" {
  let store = open_mem_store()
  defer store.close()
  let admin = make_admin_user()
  // Draft roster 2026-05-11 already has 张颖 09:00-17:00 on 2026-05-11
  let body : Map[String, Json] = Map([])
  body["employeeId"] = Json::string("emp_zhangying")
  body["position"] = Json::string("收银")
  body["workDate"] = Json::string("2026-05-11")
  body["startTime"] = Json::string("14:00")
  body["endTime"] = Json::string("22:00")
  body["breakMinutes"] = Json::number(60.0)
  let mut rejected_code = ""
  try {
    let _ = store.add_assignment("roster_th_20260511_v1", body, admin)
  } catch {
    e => rejected_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(rejected_code, "OVERLAP_CONFLICT")
}

///|
test "expired qualification cannot be assigned to position" {
  let store = open_mem_store()
  defer store.close()
  let admin = make_admin_user()
  // 陈思琪 has EXPIRED 收银 qualification (expired 2026-03-31)
  let body : Map[String, Json] = Map([])
  body["employeeId"] = Json::string("emp_chensiqi")
  body["position"] = Json::string("收银")
  body["workDate"] = Json::string("2026-05-13")
  body["startTime"] = Json::string("09:00")
  body["endTime"] = Json::string("17:00")
  let mut rejected_code = ""
  try {
    let _ = store.add_assignment("roster_th_20260511_v1", body, admin)
  } catch {
    e => rejected_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(rejected_code, "QUALIFICATION_INVALID")
}

///|
test "unavailable employee (李洋 Wednesday) blocked and skipped by generate-preview" {
  let store = open_mem_store()
  defer store.close()
  let admin = make_admin_user()
  // 2026-05-13 is Wednesday -> 李洋 unavailable!
  let body : Map[String, Json] = Map([])
  body["employeeId"] = Json::string("emp_liyang")
  body["position"] = Json::string("收银")
  body["workDate"] = Json::string("2026-05-13")
  body["startTime"] = Json::string("09:00")
  body["endTime"] = Json::string("17:00")
  let mut rejected_code = ""
  try {
    let _ = store.add_assignment("roster_th_20260511_v1", body, admin)
  } catch {
    e => rejected_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(rejected_code, "EMPLOYEE_UNAVAILABLE")

  // Generate preview should NOT suggest 李洋 for 2026-05-13
  let (suggestions, _) = try! store.generate_roster_preview("roster_th_20260511_v1")
  assert_true(suggestions.length() > 0)
  for s in suggestions {
    if s.work_date == "2026-05-13" {
      assert_true(s.employee_id != "emp_liyang")
    }
  }
}

///|
test "publish with gap requires explicit confirmation and published roster is immutable" {
  let store = open_mem_store()
  defer store.close()
  let admin = make_admin_user()

  // Publishing draft with gaps WITHOUT confirmGaps must fail with GAP_CONFIRMATION_REQUIRED
  let mut code = ""
  try {
    let _ = store.publish_roster("roster_th_20260511_v1", false, "", admin)
  } catch {
    e => code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(code, "GAP_CONFIRMATION_REQUIRED")

  // Publishing WITH confirmGaps=true succeeds and creates deduplicated outbox notifications
  let (pub_r, chk, notified) = try! store.publish_roster(
    "roster_th_20260511_v1",
    true,
    "周三调峰门店自行顶岗确认",
    admin,
  )
  assert_eq(pub_r.status, "published")
  assert_true(pub_r.gap_confirmed)
  assert_true(chk.gap_count > 0)
  assert_true(notified > 0)

  // Trying to mutate published roster directly is rejected (ROSTER_IMMUTABLE)
  let body : Map[String, Json] = Map([])
  body["employeeId"] = Json::string("emp_zhoumingyuan")
  body["position"] = Json::string("收银")
  body["workDate"] = Json::string("2026-05-13")
  body["startTime"] = Json::string("09:00")
  body["endTime"] = Json::string("17:00")
  let mut mut_code = ""
  try {
    let _ = store.add_assignment("roster_th_20260511_v1", body, admin)
  } catch {
    e => mut_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(mut_code, "ROSTER_IMMUTABLE")

  // Creating new version v2 succeeds while v1 remains intact
  let v2 = try! store.create_roster_new_version("roster_th_20260511_v1", admin)
  assert_eq(v2.version, 2)
  assert_eq(v2.status, "draft")
  assert_eq(v2.parent_roster_id, "roster_th_20260511_v1")
}

///|
test "swap accepted by both parties does NOT apply until supervisor approves" {
  let store = open_mem_store()
  defer store.close()
  let admin = make_admin_user()
  let chen = make_employee_user(103, "陈思琪", "emp_chensiqi")

  // Seeded swap_demo_requested: 林晓雯 (asg_0507_lxw) <-> 陈思琪 (asg_0508_csq)
  let before_lxw = store.get_assignment("asg_0507_lxw").unwrap()
  let before_csq = store.get_assignment("asg_0508_csq").unwrap()
  assert_eq(before_lxw.employee_id, "emp_linxiaowen")
  assert_eq(before_csq.employee_id, "emp_chensiqi")

  // Supervisor cannot approve BEFORE target accepts
  let mut early_code = ""
  try {
    let _ = store.approve_swap_request("swap_demo_requested", admin)
  } catch {
    e => early_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(early_code, "SWAP_NOT_ACCEPTED")

  // Target accepts -> status = accepted, assignments MUST NOT change yet!
  let accepted = try! store.accept_swap_request("swap_demo_requested", chen)
  assert_eq(accepted.status, "accepted")
  assert_eq(store.get_assignment("asg_0507_lxw").unwrap().employee_id, "emp_linxiaowen")
  assert_eq(store.get_assignment("asg_0508_csq").unwrap().employee_id, "emp_chensiqi")

  // Supervisor approves -> status = applied, assignments atomically swapped!
  let applied = try! store.approve_swap_request("swap_demo_requested", admin)
  assert_eq(applied.status, "applied")
  assert_eq(store.get_assignment("asg_0507_lxw").unwrap().employee_id, "emp_chensiqi")
  assert_eq(store.get_assignment("asg_0508_csq").unwrap().employee_id, "emp_linxiaowen")
}

///|
test "midnight-crossing shift splits hours by store timezone across calendar days" {
  let iv = try! @shift_server.compute_shift_interval(
    "2026-05-08",
    "22:00",
    "06:00",
    0,
    "Asia/Shanghai",
  )
  assert_true(iv.crosses_midnight)
  assert_eq(iv.next_date, "2026-05-09")
  // 22:00-24:00 = 2.0h (20 tenths), 00:00-06:00 = 6.0h (60 tenths)
  assert_eq(iv.same_day_hours_tenths, 20)
  assert_eq(iv.next_day_hours_tenths, 60)

  // Verify seeded overnight shift in 2026-05-04 roster
  let store = open_mem_store()
  defer store.close()
  let nt = store.get_assignment("asg_0508_zmy_nt").unwrap()
  assert_true(nt.crosses_midnight)
  assert_eq(nt.same_day_hours_tenths, 20)
  assert_eq(nt.next_day_hours_tenths, 60)
}

///|
test "idempotency key, outbox dedupe, csv preview/export leading zeros, and permission isolation" {
  let store = open_mem_store()
  defer store.close()

  // Idempotency: same key + same hash returns cached; different hash -> 409
  try! store.save_idempotency("k1", "POST /api/rosters", 1, "hash_a", 201, "{\"ok\":true}")
  let hit = try! store.check_idempotency("k1", "POST /api/rosters", 1, "hash_a")
  assert_true(hit is Some(_))
  let mut mismatch_code = ""
  try {
    let _ = store.check_idempotency("k1", "POST /api/rosters", 1, "hash_b")
  } catch {
    e => mismatch_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(mismatch_code, "IDEMPOTENCY_PAYLOAD_MISMATCH")

  // Outbox dedupe
  let first = try! store.enqueue_outbox("dedupe_test_1", "store_thwxc", 101, "T", "B", "roster")
  let second = try! store.enqueue_outbox("dedupe_test_1", "store_thwxc", 101, "T", "B", "roster")
  assert_true(first)
  assert_false(second)

  // CSV export preserves leading zeros (00101) and includes scope/timezone
  let csv = store.export_handoff_csv(roster_id="roster_th_20260504_v1")
  assert_true(csv.contains("Asia/Shanghai"))
  assert_true(csv.contains("00101"))

  // CSV import preview flags invalid store & date
  let preview = store.preview_employees_csv(
    "empCode,name,storeId,primaryPosition,certCode,expiresAt,unavailableDay\n00201,吴海涛,store_thwxc,收银,CERT-99,2027-12-31,4\n00202,错误行,bad_store,收银,CERT-00,bad-date,9",
  )
  assert_eq(preview.length(), 2)
  assert_true(preview[0].valid)
  assert_false(preview[1].valid)

  // Permission isolation: regular employee cannot publish roster; resigned employee blocked
  let zhang = make_employee_user(101, "张颖", "emp_zhangying")
  let mut forb = ""
  try {
    let _ = store.publish_roster("roster_th_20260511_v1", true, "", zhang)
  } catch {
    e => forb = @plugin_kit.api_fail_code(e)
  }
  assert_eq(forb, "FORBIDDEN")

  let resigned = make_employee_user(107, "赵敏", "emp_zhaomin", status="resigned")
  assert_true(resigned.is_resigned())
  assert_false(resigned.can_manage())
}
