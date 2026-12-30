///|
fn make_academic_user() -> AuthUser {
  {
    userid: 101,
    nickname: "江澜",
    email: "jianglan@xingqiao.example",
    avatar: "",
    is_admin: true,
    is_academic: true,
    is_teacher: false,
    is_reviewer: false,
    can_view_guardian_contact: false,
    is_guardian: false,
    is_ai: false,
    token: "tok_academic",
  }
}

///|
fn make_reviewer_user() -> AuthUser {
  {
    userid: 102,
    nickname: "宋薇",
    email: "songwei@xingqiao.example",
    avatar: "",
    is_admin: false,
    is_academic: false,
    is_teacher: false,
    is_reviewer: true,
    can_view_guardian_contact: false,
    is_guardian: false,
    is_ai: false,
    token: "tok_reviewer",
  }
}

///|
fn make_teacher_user() -> AuthUser {
  {
    userid: 201,
    nickname: "秦雨",
    email: "qinyu@xingqiao.example",
    avatar: "",
    is_admin: false,
    is_academic: false,
    is_teacher: true,
    is_reviewer: false,
    can_view_guardian_contact: false,
    is_guardian: false,
    is_ai: false,
    token: "tok_teacher",
  }
}

///|
fn make_guardian_lin() -> AuthUser {
  {
    userid: 301,
    nickname: "林女士",
    email: "lin@example.com",
    avatar: "",
    is_admin: false,
    is_academic: false,
    is_teacher: false,
    is_reviewer: false,
    can_view_guardian_contact: false,
    is_guardian: true,
    is_ai: false,
    token: "tok_g_lin",
  }
}

///|
fn make_ai_caller() -> AuthUser {
  {
    userid: 101,
    nickname: "AI助手",
    email: "",
    avatar: "",
    is_admin: true,
    is_academic: true,
    is_teacher: true,
    is_reviewer: true,
    can_view_guardian_contact: false,
    is_guardian: false,
    is_ai: true,
    token: "tok_ai",
  }
}

///|
fn obj_get_str(j : Json, key : String) -> String {
  match j {
    Object(m) => json_str(m, key)
    _ => ""
  }
}

///|
fn obj_get_int(j : Json, key : String) -> Int32 {
  match j {
    Object(m) => json_int(m, key)
    _ => 0
  }
}

///|
fn obj_get_bool(j : Json, key : String) -> Bool {
  match j {
    Object(m) => json_bool(m, key)
    _ => false
  }
}

///|
fn obj_get_arr(j : Json, key : String) -> Array[Json] {
  match j {
    Object(m) => json_arr(m, key)
    _ => []
  }
}

///|
test "CL-01: half-open [start,end), adjacent allowed, cross-campus 90m travel buffer, and room booking serialization" {
  let store = Store::open(":memory:")
  defer store.close()
  let acad = make_academic_user()

  // Seeded ses_p01_1 is 2027-03-01 09:00-09:45 Asia/Shanghai (UTC 01:00-01:45), rm_sh_a, tch_qinyu.
  // 1. Overlapping 09:30-10:15 (UTC 01:30-02:15) MUST be rejected.
  let overlap_body : Map[String, Json] = Map([
    ("class_id", Json::string("cls_p01")),
    ("campus_id", Json::string("cmp_sh")),
    ("room_id", Json::string("rm_sh_a")),
    ("teacher_id", Json::string("tch_qinyu")),
    ("timezone", Json::string("Asia/Shanghai")),
    ("start_at", Json::string("2027-03-01T01:30:00Z")),
    ("end_at", Json::string("2027-03-01T02:15:00Z")),
  ])
  let prev_overlap = store.preview_schedule(overlap_body, acad)
  assert_eq(obj_get_bool(prev_overlap, "can_commit"), false)
  let mut rejected = false
  let _ = store.commit_schedule(overlap_body, acad) catch {
    _ => {
      rejected = true
      Json::null()
    }
  }
  assert_eq(rejected, true)

  // 2. Immediately adjacent 09:45-10:30 (UTC 01:45-02:30) in same campus MUST be allowed.
  let adj_body : Map[String, Json] = Map([
    ("class_id", Json::string("cls_p01")),
    ("campus_id", Json::string("cmp_sh")),
    ("room_id", Json::string("rm_sh_a")),
    ("teacher_id", Json::string("tch_qinyu")),
    ("timezone", Json::string("Asia/Shanghai")),
    ("start_at", Json::string("2027-03-01T01:45:00Z")),
    ("end_at", Json::string("2027-03-01T02:30:00Z")),
  ])
  let prev_adj = store.preview_schedule(adj_body, acad)
  assert_eq(obj_get_bool(prev_adj, "can_commit"), true)
  let committed_adj = store.commit_schedule(adj_body, acad)
  assert_eq(obj_get_int(committed_adj, "created_count"), 1)

  // 3. Same teacher in Suzhou at 10:00 (UTC 02:00) or 11:00 (UTC 03:00, only 30m after 10:30)
  // violates 90-minute cross-campus travel buffer -> MUST be rejected.
  let sz_body : Map[String, Json] = Map([
    ("class_id", Json::string("cls_p02")),
    ("campus_id", Json::string("cmp_sz")),
    ("room_id", Json::string("rm_sz_a")),
    ("teacher_id", Json::string("tch_qinyu")),
    ("timezone", Json::string("Asia/Shanghai")),
    ("start_at", Json::string("2027-03-01T03:00:00Z")),
    ("end_at", Json::string("2027-03-01T03:45:00Z")),
  ])
  let prev_sz = store.preview_schedule(sz_body, acad)
  assert_eq(obj_get_bool(prev_sz, "can_commit"), false)
  let mut buf_rejected = false
  let _ = store.commit_schedule(sz_body, acad) catch {
    e => {
      buf_rejected = @plugin_kit.api_fail_code(e) == "CROSS_CAMPUS_TRAVEL_BUFFER"
      Json::null()
    }
  }
  assert_eq(buf_rejected, true)

  // 4. Two bookings fighting for the exact same room slot 14:00-14:45 (UTC 06:00-06:45): only first succeeds.
  let race_body : Map[String, Json] = Map([
    ("class_id", Json::string("cls_p01")),
    ("campus_id", Json::string("cmp_sh")),
    ("room_id", Json::string("rm_sh_a")),
    ("teacher_id", Json::string("tch_qinyu")),
    ("timezone", Json::string("Asia/Shanghai")),
    ("start_at", Json::string("2027-03-05T06:00:00Z")),
    ("end_at", Json::string("2027-03-05T06:45:00Z")),
  ])
  let first = store.commit_schedule(race_body, acad, idem_key="race-1")
  assert_eq(obj_get_int(first, "created_count"), 1)
  let mut second_failed = false
  let _ = store.commit_schedule(race_body, acad, idem_key="race-2") catch {
    _ => {
      second_failed = true
      Json::null()
    }
  }
  assert_eq(second_failed, true)
}

///|
test "CL-02 & CL-03: minute consumption, non-negative pending settlement, reviewer-only topup & idempotent retry" {
  let store = Store::open(":memory:")
  defer store.close()
  let acad = make_academic_user()
  let rev = make_reviewer_user()
  let tch = make_teacher_user()

  // Approve Chen Zimo's seeded leave request
  let _ = store.review_leave(
    "lv_chen_1",
    Map([("decision", Json::string("approved")), ("charge_policy", Json::string("no_charge"))]),
    acad,
  )

  // Teacher starts session and submits attendance facts
  let _ = store.start_session("ses_p01_1", Map([]), tch)
  let _ = store.save_attendance(
    "ses_p01_1",
    Map([
      (
        "records",
        Json::array([
          json_obj_of([
            ("student_id", Json::string("stu_lin")),
            ("result", Json::string("present")),
            ("actual_minutes", json_int_num(45)),
          ]),
          json_obj_of([
            ("student_id", Json::string("stu_chen")),
            ("result", Json::string("excused_leave")),
            ("actual_minutes", json_int_num(0)),
          ]),
          json_obj_of([
            ("student_id", Json::string("stu_xu")),
            ("result", Json::string("present")),
            ("actual_minutes", json_int_num(45)),
          ]),
        ]),
      ),
    ]),
    tch,
  )

  // Reviewer confirms & settles
  let confirmed = store.confirm_attendance("ses_p01_1", Map([]), rev)
  assert_eq(obj_get_int(confirmed, "settled_count"), 2)
  assert_eq(obj_get_int(confirmed, "settlement_pending_count"), 1)

  // Verify CL-02 balances:
  // Lin Xiaohe: 450 - 45 = 405 (9 display lessons)
  let ldg_lin = store.get_student_hour_ledger("stu_lin", rev)
  assert_eq(obj_get_int(ldg_lin, "available_minutes"), 405)
  assert_eq(format_display_lessons(405, 45), "9")
  assert_eq(obj_get_bool(ldg_lin, "ledger_reconciled"), true)

  // Chen Zimo: 90 - 0 = 90
  let ldg_chen = store.get_student_hour_ledger("stu_chen", rev)
  assert_eq(obj_get_int(ldg_chen, "available_minutes"), 90)

  // Xu Anning: still 30 (NOT -15!), attendance is settlement_pending
  let ldg_xu = store.get_student_hour_ledger("stu_xu", rev)
  assert_eq(obj_get_int(ldg_xu, "available_minutes"), 30)

  // CL-03: Teacher CANNOT self-approve hour additions!
  let adj = store.request_hour_adjustment(
    Map([
      ("student_id", Json::string("stu_xu")),
      ("package_id", Json::string("pkg_xu_1")),
      ("kind", Json::string("adjust_add")),
      ("delta_minutes", json_int_num(45)),
      ("reason", Json::string("续课增补 45 分钟")),
    ]),
    tch,
  )
  let adj_id = obj_get_str(adj, "id")

  let mut teacher_self_blocked = false
  let _ = store.review_hour_adjustment(
    adj_id,
    Map([("decision", Json::string("approved"))]),
    tch,
  ) catch {
    _ => {
      teacher_self_blocked = true
      Json::null()
    }
  }
  assert_eq(teacher_self_blocked, true)

  // Independent reviewer approves +45 min -> Xu Anning now has 75 min
  let _ = store.review_hour_adjustment(
    adj_id,
    Map([("decision", Json::string("approved"))]),
    rev,
  )
  let ldg_xu_mid = store.get_student_hour_ledger("stu_xu", rev)
  assert_eq(obj_get_int(ldg_xu_mid, "available_minutes"), 75)

  // Find Xu Anning's pending attendance ID
  let ses_detail = store.get_session("ses_p01_1", rev)
  let mut xu_att_id = ""
  for st_row in obj_get_arr(ses_detail, "students") {
    if obj_get_str(st_row, "student_id") == "stu_xu" {
      xu_att_id = obj_get_str(st_row, "attendance_id")
      assert_eq(obj_get_str(st_row, "attendance_status"), "settlement_pending")
    }
  }
  assert_true(xu_att_id != "")

  // Retry settlement once -> deducts 45, remaining = 30
  let retry1 = store.retry_settlement(xu_att_id, Map([]), rev)
  assert_eq(obj_get_str(retry1, "status"), "settled")
  assert_eq(obj_get_int(retry1, "charged_minutes"), 45)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_xu", rev), "available_minutes"), 30)

  // Double-click retry -> already_settled = true, balance STILL 30 (no double charge!)
  let retry2 = store.retry_settlement(xu_att_id, Map([]), rev)
  assert_eq(obj_get_bool(retry2, "already_settled"), true)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_xu", rev), "available_minutes"), 30)
}

///|
test "CL-04: attendance correction reverses exact original package; expired package goes to restricted_minutes" {
  let store = Store::open(":memory:")
  defer store.close()
  let rev = make_reviewer_user()
  let acad = make_academic_user()
  let tch = make_teacher_user()

  // Settle Lin Xiaohe present (-45 -> 405)
  let _ = store.save_attendance(
    "ses_p01_1",
    Map([
      (
        "records",
        Json::array([
          json_obj_of([
            ("student_id", Json::string("stu_lin")),
            ("result", Json::string("present")),
            ("actual_minutes", json_int_num(45)),
          ]),
        ]),
      ),
    ]),
    tch,
  )
  let _ = store.confirm_attendance("ses_p01_1", Map([]), rev)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_lin", rev), "available_minutes"), 405)

  let ses = store.get_session("ses_p01_1", rev)
  let mut lin_att_id = ""
  for row in obj_get_arr(ses, "students") {
    if obj_get_str(row, "student_id") == "stu_lin" {
      lin_att_id = obj_get_str(row, "attendance_id")
    }
  }

  // 1. Active original package correction: present -> excused_leave restores 450
  let corr1 = store.correct_attendance(
    lin_att_id,
    Map([
      ("result", Json::string("excused_leave")),
      ("actual_minutes", json_int_num(0)),
      ("reason", Json::string("补交病假条更正为批准请假")),
    ]),
    rev,
  )
  assert_eq(obj_get_int(corr1, "reversed_available_minutes"), 45)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_lin", rev), "available_minutes"), 450)

  // 2. Expired original package reversal: settle ses_p01_2, expire pkg_chen_1, then correct -> restricted_minutes = 45, available = 0
  let _ = store.save_attendance(
    "ses_p01_2",
    Map([
      (
        "records",
        Json::array([
          json_obj_of([
            ("student_id", Json::string("stu_chen")),
            ("result", Json::string("present")),
            ("actual_minutes", json_int_num(45)),
          ]),
        ]),
      ),
    ]),
    tch,
  )
  let _ = store.confirm_attendance("ses_p01_2", Map([]), rev)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_chen", rev), "available_minutes"), 45)

  // Expire pkg_chen_1 via academic request + reviewer approval
  let exp_req = store.request_hour_adjustment(
    Map([
      ("student_id", Json::string("stu_chen")),
      ("package_id", Json::string("pkg_chen_1")),
      ("kind", Json::string("expire")),
      ("delta_minutes", json_int_num(0)),
      ("reason", Json::string("课时包到期转入失效子账")),
    ]),
    acad,
  )
  let _ = store.review_hour_adjustment(
    obj_get_str(exp_req, "id"),
    Map([("decision", Json::string("approved"))]),
    rev,
  )
  let chen_after_exp = store.get_student_hour_ledger("stu_chen", rev)
  assert_eq(obj_get_int(chen_after_exp, "available_minutes"), 0)
  assert_eq(obj_get_int(chen_after_exp, "expired_minutes"), 45)

  // Now correct Chen Zimo's ses_p01_2 attendance -> reverses 45 into restricted_minutes (NOT available!)
  let ses2 = store.get_session("ses_p01_2", rev)
  let mut chen_att_id = ""
  for row in obj_get_arr(ses2, "students") {
    if obj_get_str(row, "student_id") == "stu_chen" {
      chen_att_id = obj_get_str(row, "attendance_id")
    }
  }
  let corr2 = store.correct_attendance(
    chen_att_id,
    Map([
      ("result", Json::string("excused_leave")),
      ("actual_minutes", json_int_num(0)),
      ("reason", Json::string("更正已过期包对应考勤")),
    ]),
    rev,
  )
  assert_eq(obj_get_int(corr2, "reversed_available_minutes"), 0)
  assert_eq(obj_get_int(corr2, "reversed_restricted_minutes"), 45)
  let chen_final = store.get_student_hour_ledger("stu_chen", rev)
  assert_eq(obj_get_int(chen_final, "available_minutes"), 0)
  assert_eq(obj_get_int(chen_final, "restricted_minutes"), 45)
  assert_eq(obj_get_bool(chen_final, "ledger_reconciled"), true)
}

///|
test "CL-05: makeup anti-double-charge & institution cancel exact reversal" {
  let store = Store::open(":memory:")
  defer store.close()
  let acad = make_academic_user()
  let rev = make_reviewer_user()
  let tch = make_teacher_user()

  // Unexcused absence on ses_p01_1 charges Chen Zimo 45 min (90 -> 45)
  let _ = store.save_attendance(
    "ses_p01_1",
    Map([
      (
        "records",
        Json::array([
          json_obj_of([
            ("student_id", Json::string("stu_chen")),
            ("result", Json::string("unexcused_absent")),
            ("actual_minutes", json_int_num(0)),
          ]),
        ]),
      ),
    ]),
    tch,
  )
  let _ = store.confirm_attendance("ses_p01_1", Map([]), rev)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_chen", rev), "available_minutes"), 45)

  let ses1 = store.get_session("ses_p01_1", rev)
  let mut chen_orig_att = ""
  for r in obj_get_arr(ses1, "students") {
    if obj_get_str(r, "student_id") == "stu_chen" {
      chen_orig_att = obj_get_str(r, "attendance_id")
    }
  }

  // Publish ses_p02_1 as a makeup target session
  let _ = store.publish_session("ses_p02_1", Map([]), acad)

  // Arrange makeup linked to original attendance -> auto resolves to free_makeup
  let mkp = store.arrange_makeup(
    Map([
      ("original_attendance_id", Json::string(chen_orig_att)),
      ("makeup_session_id", Json::string("ses_p02_1")),
      ("charge_policy", Json::string("auto")),
    ]),
    acad,
  )
  assert_eq(obj_get_str(mkp, "charge_policy"), "free_makeup")

  // Mark makeup attendance present and settle -> MUST deduct 0 (net remains 45, balance stays 45!)
  let _ = store.save_attendance(
    "ses_p02_1",
    Map([
      (
        "records",
        Json::array([
          json_obj_of([
            ("student_id", Json::string("stu_chen")),
            ("result", Json::string("makeup_present")),
            ("actual_minutes", json_int_num(45)),
          ]),
        ]),
      ),
    ]),
    tch,
  )
  let _ = store.confirm_attendance("ses_p02_1", Map([]), rev)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_chen", rev), "available_minutes"), 45)

  // Institution cancel on already-settled ses_p01_1 -> reverses 45 min back to 90 without synthetic attendance
  let cancelled = store.cancel_session(
    "ses_p01_1",
    Map([("reason", Json::string("琴房临时检修机构停课"))]),
    acad,
  )
  assert_eq(obj_get_int(cancelled, "reversed_minutes"), 45)
  assert_eq(obj_get_int(store.get_student_hour_ledger("stu_chen", rev), "available_minutes"), 90)
}

///|
test "CL-06: class capacity 4 blocks 5th student, teacher departure snapshot, guardian privacy isolation" {
  let store = Store::open(":memory:")
  defer store.close()
  let acad = make_academic_user()
  let g_lin = make_guardian_lin()

  // cls_p01 currently has 3 students (capacity 4). Create 2 more students.
  let s4 = store.create_student(
    Map([
      ("code", Json::string("ST-2027-005")),
      ("name", Json::string("周予安")),
    ]),
    acad,
  )
  let s5 = store.create_student(
    Map([
      ("code", Json::string("ST-2027-006")),
      ("name", Json::string("沈知行")),
    ]),
    acad,
  )

  // 4th student succeeds
  let e4 = store.enroll_student(
    "cls_p01",
    Map([("student_id", Json::string(obj_get_str(s4, "id")))]),
    acad,
  )
  assert_eq(obj_get_int(e4, "active_enrollment_count"), 4)

  // 5th student MUST be rejected (CLASS_CAPACITY_FULL)
  let mut fifth_rejected = false
  let _ = store.enroll_student(
    "cls_p01",
    Map([("student_id", Json::string(obj_get_str(s5, "id")))]),
    acad,
  ) catch {
    e => {
      fifth_rejected = @plugin_kit.api_fail_code(e) == "CLASS_CAPACITY_FULL"
      Json::null()
    }
  }
  assert_eq(fifth_rejected, true)

  // Teacher departure + substitute preserves original teacher snapshot ("秦雨")
  let _ = store.mark_teacher_departed("tch_qinyu", acad)
  let sub = store.substitute_teacher(
    "ses_p01_1",
    Map([
      ("teacher_id", Json::string("tch_zhou")),
      ("reason", Json::string("原教师离职后由周明代课")),
    ]),
    acad,
  )
  assert_eq(obj_get_str(sub, "teacher_name"), "周明")
  assert_eq(obj_get_str(sub, "original_teacher_name"), "秦雨")

  // Guardian isolation: Lin's guardian sees ONLY stu_lin, cannot view stu_chen ledger
  let g_students = store.list_students(g_lin)
  assert_eq(obj_get_arr(g_students, "items").length(), 1)
  assert_eq(obj_get_str(obj_get_arr(g_students, "items")[0], "id"), "stu_lin")

  let g_ses = store.get_session("ses_p01_1", g_lin)
  assert_eq(obj_get_arr(g_ses, "students").length(), 1)
  assert_eq(obj_get_str(obj_get_arr(g_ses, "students")[0], "student_id"), "stu_lin")

  let mut other_ledger_blocked = false
  let _ = store.get_student_hour_ledger("stu_chen", g_lin) catch {
    _ => {
      other_ledger_blocked = true
      Json::null()
    }
  }
  assert_eq(other_ledger_blocked, true)

  // System admin WITHOUT explicit can_view_guardian_contact sees masked guardian phone
  let admin_students = store.list_students(acad)
  let mut found_masked = false
  for st in obj_get_arr(admin_students, "items") {
    if obj_get_str(st, "id") == "stu_lin" {
      let gs = obj_get_arr(st, "guardians")
      if !gs.is_empty() {
        assert_eq(obj_get_bool(gs[0], "contact_masked"), true)
        assert_eq(obj_get_str(gs[0], "contact_ref"), "138****1001")
        found_masked = true
      }
    }
  }
  assert_eq(found_masked, true)
}

///|
test "CL-07 & AI/Idempotency: DST non-existent/ambiguous guard, freeze/expire conservation after reopen" {
  let db_path = "/tmp/classes_test_cl07_\{@plugin_kit.now_ms()}.db"
  let store = Store::open(db_path)
  let acad = make_academic_user()
  let rev = make_reviewer_user()
  let ai = make_ai_caller()

  // 1. DST non-existent spring-forward time (America/New_York 2027-03-14 02:30) MUST be rejected
  let mut dst_gap_blocked = false
  let _ = store.preview_schedule(
    Map([
      ("class_id", Json::string("cls_p01")),
      ("campus_id", Json::string("cmp_sh")),
      ("room_id", Json::string("rm_sh_a")),
      ("teacher_id", Json::string("tch_qinyu")),
      ("timezone", Json::string("America/New_York")),
      ("local_start", Json::string("2027-03-14T02:30")),
      ("duration_minutes", json_int_num(45)),
    ]),
    acad,
  ) catch {
    e => {
      dst_gap_blocked = @plugin_kit.api_fail_code(e) == "DST_NONEXISTENT_TIME"
      Json::null()
    }
  }
  assert_eq(dst_gap_blocked, true)

  // 2. DST ambiguous fall-back time (America/New_York 2027-11-07 01:30) without offset -> rejected; with offset -240 -> accepted
  let mut dst_amb_blocked = false
  let _ = store.preview_schedule(
    Map([
      ("class_id", Json::string("cls_p01")),
      ("campus_id", Json::string("cmp_sh")),
      ("room_id", Json::string("rm_sh_a")),
      ("teacher_id", Json::string("tch_qinyu")),
      ("timezone", Json::string("America/New_York")),
      ("local_start", Json::string("2027-11-07T01:30")),
      ("duration_minutes", json_int_num(45)),
    ]),
    acad,
  ) catch {
    e => {
      dst_amb_blocked = @plugin_kit.api_fail_code(e) == "DST_AMBIGUOUS_TIME"
      Json::null()
    }
  }
  assert_eq(dst_amb_blocked, true)

  let dst_ok_body : Map[String, Json] = Map([
    ("class_id", Json::string("cls_p01")),
    ("campus_id", Json::string("cmp_sh")),
    ("room_id", Json::string("rm_sh_a")),
    ("teacher_id", Json::string("tch_qinyu")),
    ("timezone", Json::string("America/New_York")),
    ("local_start", Json::string("2027-11-07T01:30")),
    ("utc_offset_minutes", json_int_num(-240)),
    ("duration_minutes", json_int_num(45)),
  ])
  let prev_ok = store.preview_schedule(dst_ok_body, acad)
  assert_eq(obj_get_bool(prev_ok, "can_commit"), true)
  let preview_start = obj_get_str(obj_get_arr(prev_ok, "slots")[0], "start_at")
  assert_eq(preview_start, "2027-11-07T05:30:00Z")
  let committed = store.commit_schedule(dst_ok_body, acad)
  let committed_start = obj_get_str(obj_get_arr(committed, "sessions")[0], "start_at")
  assert_eq(committed_start, preview_start)

  // 3. Freeze 90 min on Lin Xiaohe (450 -> 360 avail + 90 frozen) & verify after closing + reopening DB!
  let frz_req = store.request_hour_adjustment(
    Map([
      ("student_id", Json::string("stu_lin")),
      ("package_id", Json::string("pkg_lin_1")),
      ("kind", Json::string("freeze")),
      ("delta_minutes", json_int_num(90)),
      ("reason", Json::string("寒假休学冻结 2 课时")),
    ]),
    acad,
  )
  let _ = store.review_hour_adjustment(
    obj_get_str(frz_req, "id"),
    Map([("decision", Json::string("approved"))]),
    rev,
  )

  // 4. AI guardrail: AI can create draft class (D), CANNOT create hour package (H)
  let ai_cls = store.create_class(
    Map([
      ("code", Json::string("CL-AI-01")),
      ("name", Json::string("AI 拟定试算班")),
      ("course_id", Json::string("crs_piano_45")),
      ("campus_id", Json::string("cmp_sh")),
      ("capacity", json_int_num(4)),
      ("status", Json::string("active")),
    ]),
    ai,
  )
  assert_eq(obj_get_str(ai_cls, "status"), "draft")

  let mut ai_blocked = false
  let _ = store.create_hour_package(
    Map([
      ("student_id", Json::string("stu_xu")),
      ("course_scope", Json::string("crs_piano_45")),
      ("granted_minutes", json_int_num(90)),
      ("expires_on", Json::string("2027-12-31")),
      ("source_ref", Json::string("AI-BYPASS")),
    ]),
    ai,
  ) catch {
    _ => {
      ai_blocked = true
      Json::null()
    }
  }
  assert_eq(ai_blocked, true)

  // 5. Idempotency same-key different-payload -> 409 conflict
  let mut idem_conflict = false
  let _ = store.create_student(
    Map([("code", Json::string("ST-IDEM-1")), ("name", Json::string("甲"))]),
    acad,
    idem_key="idem-same-key",
  )
  let _ = store.create_student(
    Map([("code", Json::string("ST-IDEM-2")), ("name", Json::string("乙"))]),
    acad,
    idem_key="idem-same-key",
  ) catch {
    e => {
      idem_conflict = @plugin_kit.api_fail_code(e) == "IDEMPOTENCY_PAYLOAD_MISMATCH"
      Json::null()
    }
  }
  assert_eq(idem_conflict, true)

  // Close & reopen DB from disk to verify durable recovery + ledger conservation
  store.close()
  let reopened = Store::open(db_path)
  defer reopened.close()
  let ldg_after = reopened.get_student_hour_ledger("stu_lin", rev)
  assert_eq(obj_get_int(ldg_after, "available_minutes"), 360)
  assert_eq(obj_get_int(ldg_after, "frozen_minutes"), 90)
  assert_eq(obj_get_bool(ldg_after, "ledger_reconciled"), true)
  let metrics = reopened.get_teaching_metrics(rev)
  match metrics {
    Object(m) =>
      match m.get("consumption_summary") {
        Some(cs) => assert_eq(obj_get_bool(cs, "ledger_balanced"), true)
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }
}

///|
fn make_guardian_viewer_user() -> AuthUser {
  {
    userid: 103,
    nickname: "前台林珊",
    email: "linshan@xingqiao.example",
    avatar: "",
    is_admin: false,
    is_academic: false,
    is_teacher: false,
    is_reviewer: false,
    can_view_guardian_contact: true,
    is_guardian: false,
    is_ai: false,
    token: "tok_gviewer",
  }
}

///|
fn make_normal_viewer_user() -> AuthUser {
  {
    userid: 999,
    nickname: "普通访客",
    email: "viewer@xingqiao.example",
    avatar: "",
    is_admin: false,
    is_academic: false,
    is_teacher: false,
    is_reviewer: false,
    can_view_guardian_contact: false,
    is_guardian: false,
    is_ai: false,
    token: "tok_viewer",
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
fn assert_valid_search_entry(entry_json : Json) -> Unit raise {
  let e = match entry_json {
    Object(m) => m
    _ => abort("search entry must be an object")
  }
  assert_true(json_str(e, "id") != "")
  assert_true(json_str(e, "title") != "")
  assert_eq(json_str(e, "icon"), "")
  assert_true(json_str(e, "activity") != "")
  let desc = json_str(e, "desc")
  assert_true(!desc.contains("\n"))
  assert_true(!desc.contains("13800011001"))
  assert_true(!desc.contains("13800011002"))
  assert_true(!desc.contains("13800011003"))
  assert_true(!desc.contains("13800011004"))
  let tags = json_arr(e, "tags")
  assert_true(tags.length() <= 3)
  for t in tags {
    match t {
      Object(tm) => {
        assert_true(json_str(tm, "name") != "")
        assert_true(is_valid_search_tone(json_str(tm, "tone")))
      }
      _ => abort("tag must be object")
    }
  }
  match e.get("open") {
    Some(Object(open_m)) => {
      assert_eq(json_str(open_m, "key"), "home")
      match open_m.get("query") {
        Some(Object(q)) =>
          for _, v in q {
            let is_prim = match v {
              String(_) | Number(_, ..) | True | False => true
              _ => false
            }
            assert_true(is_prim)
          }
        _ => abort("open.query must be object")
      }
    }
    _ => abort("open must be object")
  }
}

///|
fn search_headers(
  token : String,
  lang~ : String = "zh-CN",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
async fn with_classes_test_server(
  run : async (AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="classes_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>Classes</body></html>")

  let config : AppConfig = {
    db_path: "\{tmp}/classes.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "classes",
    app_secret: "",
    admin_user_ids: [101],
    teacher_user_ids: [201],
    reviewer_user_ids: [102],
    guardian_viewer_ids: [103],
    skip_seed: false,
    version: APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "tok_academic" {
        Some(make_academic_user())
      } else if tok == "tok_reviewer" {
        Some(make_reviewer_user())
      } else if tok == "tok_teacher" {
        Some(make_teacher_user())
      } else if tok == "tok_g_lin" {
        Some(make_guardian_lin())
      } else if tok == "tok_gviewer" {
        Some(make_guardian_viewer_user())
      } else if tok == "tok_viewer" {
        Some(make_normal_viewer_user())
      } else if tok == "tok_ai" {
        Some({ ..make_ai_caller(), can_view_guardian_contact: true })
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
    run(app, base_url)
  })
}

///|
async test "federated unified-search HTTP: 401 auth, empty term, q fallback, multi-entity hits, pagination & bilingual tags" {
  with_classes_test_server((app, base_url) => {
    // 1. Unauthenticated & invalid bearer token -> 401
    let (r401_no_hdr, _) = @http.get("\{base_url}/api/unified-search?term=CL-P01")
    assert_eq(r401_no_hdr.code, 401)
    let (r401_bad_tok, _) = @http.get(
      "\{base_url}/apps/classes/api/unified-search?term=CL-P01",
      headers=search_headers("invalid_token"),
    )
    assert_eq(r401_bad_tok.code, 401)

    // 2. Empty / whitespace term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20&limit=10",
      headers=search_headers("tok_academic"),
    )
    assert_eq(r_empty.code, 200)
    let j_empty = @json.parse(b_empty.text())
    assert_eq(obj_get_arr(j_empty, "entries").length(), 0)
    assert_eq(obj_get_bool(j_empty, "isPaginated"), false)
    match j_empty {
      Object(m) => assert_true(m.get("cursor") is Some(Null))
      _ => assert_true(false)
    }

    // 3. Multi-entity hit across classes, sessions, and students via "CL-P01" + /apps/classes prefix
    let (r_clp01, b_clp01) = @http.get(
      "\{base_url}/apps/classes/api/unified-search?term=CL-P01&limit=20",
      headers=search_headers("tok_academic", lang="zh-CN"),
    )
    assert_eq(r_clp01.code, 200)
    let j_clp01 = @json.parse(b_clp01.text())
    let entries_clp01 = obj_get_arr(j_clp01, "entries")
    // 1 class (cls_p01) + 2 sessions (ses_p01_1, ses_p01_2) + 3 students (stu_lin, stu_chen, stu_xu) = 6
    assert_eq(entries_clp01.length(), 6)
    let mut saw_class = false
    let mut saw_session = false
    let mut saw_student = false
    for item in entries_clp01 {
      assert_valid_search_entry(item)
      let eid = obj_get_str(item, "id")
      let open_q = match item {
        Object(m) =>
          match m.get("open") {
            Some(Object(om)) => om.get("query").unwrap()
            _ => Json::null()
          }
        _ => Json::null()
      }
      if eid == "class:cls_p01" {
        saw_class = true
        assert_eq(obj_get_str(open_q, "tab"), "classes")
        assert_eq(obj_get_str(open_q, "class_id"), "cls_p01")
      } else if eid == "session:ses_p01_1" {
        saw_session = true
        assert_eq(obj_get_str(open_q, "tab"), "attendance")
        assert_eq(obj_get_str(open_q, "session_id"), "ses_p01_1")
      } else if eid == "student:stu_lin" {
        saw_student = true
        assert_eq(obj_get_str(open_q, "tab"), "classes")
        assert_eq(obj_get_str(open_q, "student_id"), "stu_lin")
        assert_true(obj_get_str(item, "desc").contains("138****1001"))
      }
    }
    assert_true(saw_class)
    assert_true(saw_session)
    assert_true(saw_student)

    // 4. `q` fallback when `term` is empty + Accept-Language: en-US returns English tags
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=&q=ST-2027-001",
      headers=search_headers("tok_academic", lang="en-US,en;q=0.9"),
    )
    assert_eq(r_en.code, 200)
    let j_en = @json.parse(b_en.text())
    let en_entries = obj_get_arr(j_en, "entries")
    assert_eq(en_entries.length(), 1)
    assert_valid_search_entry(en_entries[0])
    assert_eq(obj_get_str(en_entries[0], "id"), "student:stu_lin")
    let tags_en = obj_get_arr(en_entries[0], "tags")
    assert_eq(obj_get_str(tags_en[0], "name"), "Student")
    assert_eq(obj_get_str(tags_en[1], "name"), "Active")

    // 5. Pagination: limit=2, cursor=0 -> 2 items + isPaginated=true + cursor="2"
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=CL-P01&limit=2&cursor=0",
      headers=search_headers("tok_academic"),
    )
    assert_eq(r_p1.code, 200)
    let j_p1 = @json.parse(b_p1.text())
    let e_p1 = obj_get_arr(j_p1, "entries")
    assert_eq(e_p1.length(), 2)
    assert_eq(obj_get_bool(j_p1, "isPaginated"), true)
    assert_eq(obj_get_str(j_p1, "cursor"), "2")

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=CL-P01&limit=2&cursor=2",
      headers=search_headers("tok_academic"),
    )
    assert_eq(r_p2.code, 200)
    let j_p2 = @json.parse(b_p2.text())
    let e_p2 = obj_get_arr(j_p2, "entries")
    assert_eq(e_p2.length(), 2)
    assert_true(obj_get_str(e_p1[0], "id") != obj_get_str(e_p2[0], "id"))

    // limit=0 clamps to 1
    let (r_lim0, b_lim0) = @http.get(
      "\{base_url}/api/unified-search?term=CL-P01&limit=0&cursor=0",
      headers=search_headers("tok_academic"),
    )
    assert_eq(r_lim0.code, 200)
    let j_lim0 = @json.parse(b_lim0.text())
    assert_eq(obj_get_arr(j_lim0, "entries").length(), 1)
    assert_eq(obj_get_bool(j_lim0, "isPaginated"), true)

    // cursor beyond end -> empty, isPaginated=false, cursor=null
    let (r_end, b_end) = @http.get(
      "\{base_url}/api/unified-search?term=CL-P01&limit=10&cursor=999",
      headers=search_headers("tok_academic"),
    )
    assert_eq(r_end.code, 200)
    let j_end = @json.parse(b_end.text())
    assert_eq(obj_get_arr(j_end, "entries").length(), 0)
    assert_eq(obj_get_bool(j_end, "isPaginated"), false)
    match j_end {
      Object(m) => assert_true(m.get("cursor") is Some(Null))
      _ => assert_true(false)
    }

    // 6. Cancelled session routes deep-link to tab="schedule" instead of "attendance"
    let _ = app.store.cancel_session(
      "ses_p02_1",
      Map([("reason", Json::string("设备维护取消"))]),
      make_academic_user(),
    )
    let (r_can, b_can) = @http.get(
      "\{base_url}/api/unified-search?term=ses_p02_1",
      headers=search_headers("tok_academic"),
    )
    assert_eq(r_can.code, 200)
    let j_can = @json.parse(b_can.text())
    let can_entries = obj_get_arr(j_can, "entries")
    assert_eq(can_entries.length(), 1)
    assert_valid_search_entry(can_entries[0])
    let can_open_q = match can_entries[0] {
      Object(m) =>
        match m.get("open") {
          Some(Object(om)) => om.get("query").unwrap()
          _ => Json::null()
        }
      _ => Json::null()
    }
    assert_eq(obj_get_str(can_open_q, "tab"), "schedule")
    assert_eq(obj_get_str(can_open_q, "session_id"), "ses_p02_1")
  })
}

///|
test "federated unified-search RBAC & privacy isolation across all roles" {
  let store = Store::open(":memory:")
  defer store.close()

  let acad = make_academic_user()
  let rev = make_reviewer_user()
  let tch = make_teacher_user()
  let g_lin = make_guardian_lin()
  let gviewer = make_guardian_viewer_user()
  let viewer = make_normal_viewer_user()
  let ai_priv = { ..make_ai_caller(), can_view_guardian_contact: true }

  // 1. Unprivileged normal user (viewer) sees 0 hits for all queries
  assert_eq(obj_get_arr(store.unified_search(viewer, "CL-P01"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(viewer, "林小禾"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(viewer, "2027"), "entries").length(), 0)

  // 2. Teacher (秦雨, tch_qinyu) sees own classes/sessions/students, NEVER 周明's cls_v01/ses_v01_1/stu_zhao
  let tch_p01 = obj_get_arr(store.unified_search(tch, "CL-P01", limit=20), "entries")
  assert_eq(tch_p01.length(), 6)
  for item in tch_p01 {
    assert_valid_search_entry(item)
    if obj_get_str(item, "id") == "student:stu_lin" {
      let d = obj_get_str(item, "desc")
      // Teacher must NOT see guardian name, masked phone, balance, or note
      assert_true(!d.contains("林女士"))
      assert_true(!d.contains("138****"))
      assert_true(!d.contains("450m"))
      assert_true(!d.contains("节拍感"))
    }
  }
  assert_eq(obj_get_arr(store.unified_search(tch, "CL-V01"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(tch, "赵清扬"), "entries").length(), 0)
  // Teacher cannot probe by guardian name, guardian phone, or student note
  assert_eq(obj_get_arr(store.unified_search(tch, "林女士"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(tch, "13800011001"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(tch, "节拍感"), "entries").length(), 0)

  // 3. Guardian (林女士, userid=301) sees ONLY stu_lin + cls_p01 + ses_p01_1 + ses_p01_2
  let g_all = obj_get_arr(store.unified_search(g_lin, "CL-P01", limit=20), "entries")
  assert_eq(g_all.length(), 4)
  for item in g_all {
    assert_valid_search_entry(item)
    let eid = obj_get_str(item, "id")
    assert_true(
      eid == "class:cls_p01" ||
      eid == "session:ses_p01_1" ||
      eid == "session:ses_p01_2" ||
      eid == "student:stu_lin",
    )
  }
  // Guardian NEVER sees other students, other classes, or other guardians' phones
  assert_eq(obj_get_arr(store.unified_search(g_lin, "陈子墨"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(g_lin, "许安宁"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(g_lin, "赵清扬"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(g_lin, "CL-V01"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(g_lin, "CL-P02"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(g_lin, "13800011002"), "entries").length(), 0)
  // Guardian CAN match own child by own phone, while desc still masks phone
  let g_own_phone = obj_get_arr(store.unified_search(g_lin, "13800011001"), "entries")
  assert_eq(g_own_phone.length(), 1)
  assert_eq(obj_get_str(g_own_phone[0], "id"), "student:stu_lin")
  assert_valid_search_entry(g_own_phone[0])

  // 4. Admin & Reviewer WITHOUT can_view_guardian_contact CANNOT probe raw guardian phone
  assert_eq(obj_get_arr(store.unified_search(acad, "13800011001"), "entries").length(), 0)
  assert_eq(obj_get_arr(store.unified_search(rev, "13800011001"), "entries").length(), 0)
  // Reviewer sees all students (e.g. 赵清扬) with masked contact
  let rev_zhao = obj_get_arr(store.unified_search(rev, "赵清扬"), "entries")
  assert_eq(rev_zhao.length(), 1)
  assert_valid_search_entry(rev_zhao[0])
  assert_true(obj_get_str(rev_zhao[0], "desc").contains("138****1004"))

  // 5. Explicitly authorized human guardian_viewer CAN search by raw phone, and desc STILL masks phone
  let gv_hits = obj_get_arr(store.unified_search(gviewer, "13800011001"), "entries")
  assert_eq(gv_hits.length(), 1)
  assert_eq(obj_get_str(gv_hits[0], "id"), "student:stu_lin")
  assert_valid_search_entry(gv_hits[0])
  assert_true(obj_get_str(gv_hits[0], "desc").contains("138****1001"))

  // 6. AI caller NEVER searches raw guardian phone even if can_view_guardian_contact=true
  assert_eq(obj_get_arr(store.unified_search(ai_priv, "13800011001"), "entries").length(), 0)
}
