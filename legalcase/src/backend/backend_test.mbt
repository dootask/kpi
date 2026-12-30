///|
/// Comprehensive unit & SQLite integration tests covering ALL PRD §03.6 acceptance cases
/// and Batch 15 common contract invariants for Legal Case (案件管理):
/// 1. Seed verification: LC-2026-0088 (星河科技 vs 陈某, 中国大陆, 2026-06-12, 赵律师)
/// 2. Conflict check hit -> case stays in conflict_hold; cannot open & strategy redacted; compliance clearance unlocks open
/// 3. Statutory calendar deadline calculation (CN_STATUTORY skipping weekends & 2026 holidays) + concurrent edit optimistic lock (409)
/// 4. External counsel scoped portal hides strategyNotes & internal docs; revoked short link immediately returns 403
/// 5. Evidence duplicate SHA-256 warns while preserving distinct provenance; privilege level cannot auto-downgrade
/// 6. Issued document immutability: direct modification rejected (409); correction revision preserves original Rev 1
/// 7. Case closure gate: missing judgment blocks closing (LC-2026-0076 -> 409); adding approved judgment enables closing; post-close preservation event allowed
/// 8. Idempotency key replay & payload conflict (409) + privileged CSV export gate & formula neutralization + CSV import preview errors

///|
fn mk_actor(
  userid : Int32,
  name : String,
  is_admin~ : Bool = false,
  is_legal_head~ : Bool = false,
  is_compliance~ : Bool = false,
  can_export_privileged~ : Bool = false,
  can_share_external~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname: name,
    email: "\{name}@example.com",
    avatar: "",
    is_admin,
    is_legal_head,
    is_compliance,
    is_auditor: is_admin,
    can_export_privileged,
    can_share_external,
    token: "test_tok",
  }
}

///|
test "1. seed data includes LC-2026-0088 with PRD entities and hearing date" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let c = store.get_case("LC-2026-0088").unwrap()
  assert_eq(c.case_no, "LC-2026-0088")
  assert_eq(c.jurisdiction, "中国大陆")
  assert_eq(c.hearing_date, "2026-06-12")
  assert_eq(c.owner_name, "赵律师")
  assert_eq(c.status, "active")

  let parties = store.list_parties(c.id)
  let names = parties.map(fn(p) { p.name })
  assert_true(names.contains("星河科技"))
  assert_true(names.contains("陈某"))
}

///|
test "2. conflict check hit freezes case in conflict_hold and blocks opening until cleared" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let counsel = mk_actor(201, "沈律师", is_legal_head=true)
  let compliance = mk_actor(202, "合规官", is_compliance=true)

  // Adverse party 启明智造 was our non-adverse party in LC-2025-0042 -> MUST HIT!
  let (created, chk) = store.create_case(
    {
      case_no: "LC-2026-9001",
      external_docket_no: "",
      title: "测试利益冲突案件",
      summary: "起诉启明智造违约",
      case_type: "contract",
      jurisdiction: "中国大陆",
      forum: "上海法院",
      dispute_amount_cents: 5000000L,
      currency: "CNY",
      priority: "high",
      privilege_level: "attorney_client",
      strategy_notes: "绝密诉讼策略不可在冲突冻结期间暴露",
      owner_userid: 201,
      owner_name: "沈律师",
      urgent_deadline: "",
      hearing_date: "",
      external_source_system: "",
      external_source_id: "",
      external_source_version: "",
      parties: [
        {
          role: "plaintiff",
          name: "星河科技",
          entity_type: "company",
          identifier: "91440101MA5D8821X4",
          contact_info: "",
          is_adverse: false,
          notes: "",
        },
        {
          role: "defendant",
          name: "启明智造",
          entity_type: "company",
          identifier: "91310115MA1K9902B7",
          contact_info: "",
          is_adverse: true,
          notes: "",
        },
      ],
    },
    counsel,
  )

  assert_eq(chk.status, "hit")
  assert_eq(chk.matched_case_no, "LC-2025-0042")
  assert_eq(created.status, "conflict_hold")

  // Strategy notes must be redacted in JSON while on conflict_hold!
  let j = created.to_json(include_privileged=true)
  match j {
    Object(m) => {
      assert_eq(json_str(m, "strategyNotes", "X"), "")
      assert_true(json_bool(m, "strategyRedacted", false))
    }
    _ => fail("expected object")
  }

  // Attempting to open while in conflict_hold MUST fail with CONFLICT_HOLD_ACTIVE!
  let mut blocked = false
  try {
    let _ = store.open_case(
      created.id,
      "（2026）沪01民初999号",
      "上海法院",
      "pleading",
      201,
      "沈律师",
      "2026-09-01",
      true,
      counsel,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "CONFLICT_HOLD_ACTIVE")
      blocked = true
    }
  }
  assert_true(blocked)

  // Compliance waives/clears the conflict -> now opening succeeds!
  let (resolved_case, _) = store.resolve_conflict_check(
    created.id,
    "waived",
    "已取得双方书面豁免并建立信息隔离墙",
    compliance,
  )
  assert_eq(resolved_case.status, "intake")

  let opened = store.open_case(
    created.id,
    "（2026）沪01民初999号",
    "上海法院",
    "pleading",
    201,
    "沈律师",
    "2026-09-01",
    true,
    counsel,
  )
  assert_eq(opened.status, "active")
  assert_eq(opened.external_docket_no, "（2026）沪01民初999号")
}

///|
test "3. statutory calendar rolls holiday/weekend forward and optimistic lock prevents concurrent overwrite" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = mk_actor(101, "赵律师", is_admin=true)

  // 2026-04-16 + 15 days = 2026-05-01 (May Day holiday), May 2-3 weekend, May 4-5 CN holiday -> rolls to 2026-05-06!
  let dl = store.create_deadline(
    "case_0088",
    "劳动节跨假法定上诉期测试",
    "appeal",
    "CN_STATUTORY",
    "2026-04-16",
    15,
    "",
    0,
    101,
    "赵律师",
    actor,
  )
  assert_eq(dl.due_date, "2026-05-06")
  assert_eq(dl.effective_due_date, "2026-05-06")
  assert_eq(dl.version, 1)

  // First concurrent edit with expected_version=1 succeeds, keeps previous_due_date & increments version_no
  let updated = store.update_deadline(
    dl.id,
    "modify",
    "2026-05-11",
    2,
    "仲裁委书面同意顺延举证期限",
    1,
    actor,
  )
  assert_eq(updated.previous_due_date, "2026-05-06")
  assert_eq(updated.due_date, "2026-05-11")
  assert_eq(updated.version_no, 2)
  assert_eq(updated.version, 2)

  // Second concurrent edit using stale expected_version=1 MUST FAIL with DEADLINE_VERSION_CONFLICT (409)!
  let mut conflict = false
  try {
    let _ = store.update_deadline(
      dl.id,
      "modify",
      "2026-05-15",
      0,
      "并发冲突修改",
      1,
      actor,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "DEADLINE_VERSION_CONFLICT")
      conflict = true
    }
  }
  assert_true(conflict)
}

///|
test "4. external counsel portal hides strategy notes and revocation immediately blocks access" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = mk_actor(101, "赵律师", is_admin=true, can_share_external=true)

  let portal = store.get_external_portal_payload("ext_demo_0088_lin_9f8a7b6c5d4e")
  let raw_str = portal.stringify()
  // Internal strategy notes & internal-only DOC-0088-03 MUST NEVER appear!
  assert_false(raw_str.contains("strategyNotes"))
  assert_false(raw_str.contains("底线控制在18万元"))
  assert_false(raw_str.contains("DOC-0088-03"))
  // Allowed visible document DOC-0088-01 IS present
  assert_true(raw_str.contains("DOC-0088-01"))

  // Revoke short link -> next access MUST fail with Forbidden!
  let _ = store.revoke_external_grant("case_0088", "ext_0088_1", admin)
  let mut denied = false
  try {
    let _ = store.get_external_portal_payload("ext_demo_0088_lin_9f8a7b6c5d4e")
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 403)
      denied = true
    }
  }
  assert_true(denied)
}

///|
test "5. evidence duplicate hash warns while preserving distinct source and enforces privilege floor" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = mk_actor(101, "赵律师", is_admin=true)

  // Register duplicate of EV-0088-01's SHA-256 hash from a second independent source, requesting lower 'standard' privilege
  let dup_hash = "a4c8e91f3b2d7041c56f8e2a9103b4d8e7f6a1c2d3e4f5a6b7c8d9e0f1a2b3c4"
  let ev = store.create_evidence(
    "case_0088",
    "竞业限制协议（业务部门副本留存）",
    "contract",
    "华南研发中心档案柜副本扫描",
    "2026-05-18",
    "研发行政",
    "collected",
    dup_hash,
    "standard",
    "",
    "copy_noncompete.pdf",
    1843200L,
    "application/pdf",
    "交叉核验副本",
    actor,
  )
  // Duplicate warning populated AND independent source preserved!
  assert_eq(ev.duplicate_of_no, "EV-0088-01")
  assert_eq(ev.source, "华南研发中心档案柜副本扫描")
  // Privilege non-downgrade invariant: case_0088 is attorney_client, so standard is lifted to attorney_client!
  assert_eq(ev.privilege_level, "attorney_client")
}

///|
test "6. issued document cannot be overwritten; must create correction revision" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = mk_actor(101, "赵律师", is_admin=true, is_legal_head=true)

  // doc_0088_1 Rev 1 is already 'issued' -> attempting to review/modify Rev 1 MUST return 409!
  let mut immutable = false
  try {
    let _ = store.review_document("doc_0088_1", "reject", 1, "试图撤回已发原件", actor)
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "ISSUED_REVISION_IMMUTABLE")
      immutable = true
    }
  }
  assert_true(immutable)

  // Creating a new revision produces Rev 3 marked as correction of Rev 1
  let updated_doc = store.create_document_or_revision(
    "case_0088",
    "doc_0088_1",
    "",
    "",
    "补充证据页码更正版",
    "更正后的正文内容",
    "standard",
    true,
    "",
    "defense_v3_correction.pdf",
    500000L,
    "application/pdf",
    actor,
  )
  assert_eq(updated_doc.current_revision_no, 3)
  assert_eq(updated_doc.revisions[0].is_correction_of_rev, 1)
  assert_eq(updated_doc.revisions[0].privilege_level, "attorney_client")
}

///|
test "7. closure checklist blocks closing without judgment and allows post-close preservation events" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let head = mk_actor(101, "赵律师", is_legal_head=true)

  // LC-2026-0076 (case_0076) is missing a judgment/settlement document -> MUST FAIL!
  let mut blocked = false
  try {
    let _ = store.close_case(
      "case_0076",
      "2032-12-31",
      "FEE-2026-0076",
      "尝试无判决书结案",
      head,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "CLOSURE_CHECKLIST_FAILED")
      blocked = true
    }
  }
  assert_true(blocked)

  // Register & approve final judgment document -> now closing succeeds!
  let jdoc = store.create_document_or_revision(
    "case_0076",
    "",
    "（2026）粤0305民初4912号民事判决书",
    "judgment",
    "领取并登记生效民事判决书",
    "判令被告宏达精密制造支付违约金 960,000 元。",
    "confidential",
    false,
    "",
    "judgment_0076.pdf",
    780000L,
    "application/pdf",
    head,
  )
  let _ = store.review_document(jdoc.id, "approve", 1, "核验院印与生效证明无误", head)

  let (closed_case, chk) = store.close_case(
    "case_0076",
    "2032-12-31",
    "FEE-2026-0076",
    "生效判决书已入库，完成结案归档。",
    head,
  )
  assert_true(chk.can_close)
  assert_eq(closed_case.status, "closed")
  assert_true(closed_case.closing_package_json.contains("\"readOnly\":true"))

  // Post-close: regular deadline creation MUST be blocked, while preservation event append SUCCEEDS!
  let mut post_close_blocked = false
  try {
    let _ = store.create_deadline(
      "case_0076",
      "结案后违规加期限",
      "internal",
      "CN_STATUTORY",
      "2026-06-01",
      5,
      "",
      0,
      101,
      "赵律师",
      head,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "CASE_CLOSED_READONLY")
      post_close_blocked = true
    }
  }
  assert_true(post_close_blocked)

  let pres_evt = store.append_preservation_event(
    "case_0076",
    "归档后纸质判决书原件移交总档案室双签封存",
    "柜号 C-12",
    head,
  )
  assert_true(pres_evt.is_preservation_event)
}

///|
test "8. idempotency key replay & mismatch 409, privileged CSV export gate, and CSV import preview" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  // Idempotency replay & 409 conflict
  store.save_idempotency("idem-1", "POST:/api/cases", 101, "hash_a", 201, "{\"ok\":true}")
  let replay = store.check_idempotency("idem-1", "POST:/api/cases", 101, "hash_a")
  assert_eq(replay, Some((201, "{\"ok\":true}")))
  let mut mismatch = false
  try {
    let _ = store.check_idempotency("idem-1", "POST:/api/cases", 101, "hash_b")
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "IDEMPOTENCY_PAYLOAD_MISMATCH")
      mismatch = true
    }
  }
  assert_true(mismatch)

  // Privileged CSV export requires explicit authorization
  let normal_user = mk_actor(301, "普通法务")
  let admin_user = mk_actor(101, "赵律师", is_admin=true, can_export_privileged=true)
  let (cases, _) = store.list_cases(admin_user)
  let mut export_denied = false
  try {
    let _ = store.export_cases_csv(normal_user, cases, true, "all")
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 403)
      export_denied = true
    }
  }
  assert_true(export_denied)

  let csv = store.export_cases_csv(admin_user, cases, true, "all")
  assert_true(csv.contains("Timezone: Asia/Shanghai"))
  assert_true(csv.contains("[CONFLICT_HOLD_REDACTED]"))
  assert_eq(safe_csv_cell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")

  // CSV Import Preview detects duplicate caseNo & bad date cleanly
  let preview = store.preview_csv_import(
    "caseNo,title,jurisdiction,applicant,adverse,amountYuan,hearingDate\nLC-2026-0088,重复案号,中国大陆,星河科技,王某,10000,bad-date\nLC-2026-7777,新导入合同案,中国大陆,星河科技,某供应商,250000,2026-09-18",
  )
  match preview {
    Object(m) => {
      assert_eq(json_int(m, "validCount", 0), 1)
      assert_eq(json_int(m, "errorCount", 0), 1)
    }
    _ => fail("expected object")
  }
}

///|
test "9. unified search hits cases/parties/deadlines/docs, handles empty term & pagination, and validates tags/open.query" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = mk_actor(101, "赵律师", is_admin=true)

  // Empty / whitespace term -> empty entries, has_more = false
  let (empty_hits, empty_more) = store.unified_search(admin, "   ", limit=10, offset=0)
  assert_eq(empty_hits.length(), 0)
  assert_false(empty_more)

  // Search by party name & case_no -> hits case_0088
  let (party_hits, _) = store.unified_search(admin, "陈某", limit=10, offset=0, is_en=false)
  assert_true(party_hits.length() >= 1)
  match party_hits[0] {
    Object(m) => {
      assert_eq(json_str(m, "id", ""), "case_0088")
      assert_true(json_str(m, "title", "").contains("LC-2026-0088"))
      assert_eq(json_str(m, "icon", "x"), "")
      assert_true(json_str(m, "activity", "") != "")
      // Validate open.key == "home" and flat primitive query
      match m.get("open") {
        Some(Object(om)) => {
          assert_eq(json_str(om, "key", ""), "home")
          match om.get("query") {
            Some(Object(qm)) => assert_eq(json_str(qm, "case_id", ""), "case_0088")
            _ => fail("expected open.query object")
          }
        }
        _ => fail("expected open object")
      }
      // Validate tag count <= 3 and allowed tones (zh)
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() >= 1 && tags.length() <= 3)
          let mut has_zh_active = false
          for t in tags {
            match t {
              Object(tm) => {
                let tone = json_str(tm, "tone", "")
                assert_true(
                  tone == "success" ||
                  tone == "danger" ||
                  tone == "warning" ||
                  tone == "info" ||
                  tone == "muted",
                )
                if json_str(tm, "name", "") == "审理中" {
                  has_zh_active = true
                }
              }
              _ => fail("expected tag object")
            }
          }
          assert_true(has_zh_active)
        }
        _ => fail("expected tags array")
      }
    }
    _ => fail("expected entry object")
  }

  // English Accept-Language localization check
  let (en_hits, _) = store.unified_search(admin, "LC-2026-0088", limit=5, offset=0, is_en=true)
  assert_true(en_hits.length() >= 1)
  match en_hits[0] {
    Object(m) =>
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          let names = tags.map(fn(t) {
            match t {
              Object(tm) => json_str(tm, "name", "")
              _ => ""
            }
          })
          assert_true(names.contains("Active"))
        }
        _ => fail("expected tags array")
      }
    _ => fail("expected entry object")
  }

  // Search deadlines / hearings and legal documents
  let (dl_hits, _) = store.unified_search(admin, "天河仲裁委正式开庭日", limit=5, offset=0)
  assert_eq(dl_hits.length(), 1)
  match dl_hits[0] {
    Object(m) => {
      assert_eq(json_str(m, "id", ""), "dl_0088_2")
      match m.get("open") {
        Some(Object(om)) =>
          match om.get("query") {
            Some(Object(qm)) => {
              assert_eq(json_str(qm, "case_id", ""), "case_0088")
              assert_eq(json_str(qm, "detail_tab", ""), "deadlines")
            }
            _ => fail("expected query")
          }
        _ => fail("expected open")
      }
    }
    _ => fail("expected deadline hit")
  }

  // Pagination & cursor offset check with broad term "2026"
  let (p1, more1) = store.unified_search(admin, "2026", limit=2, offset=0)
  assert_eq(p1.length(), 2)
  assert_true(more1)
  let (p2, _) = store.unified_search(admin, "2026", limit=2, offset=2)
  assert_eq(p2.length(), 2)
  let id1 = match p1[0] {
    Object(m) => json_str(m, "id", "")
    _ => ""
  }
  let id3 = match p2[0] {
    Object(m) => json_str(m, "id", "")
    _ => ""
  }
  assert_true(id1 != id3)

  // Offset past end -> empty entries and has_more = false
  let (p_end, more_end) = store.unified_search(admin, "2026", limit=10, offset=999)
  assert_eq(p_end.length(), 0)
  assert_false(more_end)
}

///|
test "10. unified search enforces strict visibility and privilege isolation" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  // 1. Unassigned regular user (userid=999) gets ZERO hits for all seeded cases
  let outsider = mk_actor(999, "外部成员")
  let (out_hits, out_more) = store.unified_search(outsider, "2026", limit=50, offset=0)
  assert_eq(out_hits.length(), 0)
  assert_false(out_more)

  // 2. Revoked former counsel (userid=106 on case_0088 with is_active=0) gets ZERO hits
  let revoked = mk_actor(106, "吴前法务")
  let (rev_hits, _) = store.unified_search(revoked, "LC-2026-0088", limit=50, offset=0)
  assert_eq(rev_hits.length(), 0)

  // 3. Assigned paralegal (userid=105 on case_0088 only) sees case_0088 but NOT case_0091 or case_0076
  let paralegal = mk_actor(105, "林助理")
  let (para_ok, _) = store.unified_search(paralegal, "LC-2026-0088", limit=50, offset=0)
  assert_true(para_ok.length() >= 1)
  let (para_other, _) = store.unified_search(paralegal, "LC-2026-0076", limit=50, offset=0)
  assert_eq(para_other.length(), 0)
  let (para_conflict, _) = store.unified_search(paralegal, "启明智造", limit=50, offset=0)
  assert_eq(para_conflict.length(), 0)

  // 4. Strategy notes & sensitive party identifiers are NEVER searchable or leaked (even for admin)
  let admin = mk_actor(101, "赵律师", is_admin=true)
  let (strat_hits, _) = store.unified_search(admin, "底线控制在18万元", limit=10, offset=0)
  assert_eq(strat_hits.length(), 0)
  let (id_hits, _) = store.unified_search(admin, "91440101MA5D8821X4", limit=10, offset=0)
  assert_eq(id_hits.length(), 0)

  // 5. Read-only auditor (can_read=true, can_view_privileged=false) sees confidential doc DOC-0076-01
  //    but MUST NOT see attorney_client doc DOC-0088-03 or work_product doc DOC-0042-01
  let auditor : AuthUser = {
    userid: 404,
    nickname: "独立审计员",
    email: "auditor@example.com",
    avatar: "",
    is_admin: false,
    is_legal_head: false,
    is_compliance: false,
    is_auditor: true,
    can_export_privileged: false,
    can_share_external: false,
    token: "audit_tok",
  }
  let (aud_priv_doc, _) = store.unified_search(auditor, "DOC-0088-03", limit=10, offset=0)
  assert_eq(aud_priv_doc.length(), 0)
  let (aud_wp_doc, _) = store.unified_search(auditor, "DOC-0042-01", limit=10, offset=0)
  assert_eq(aud_wp_doc.length(), 0)
  let (aud_conf_doc, _) = store.unified_search(auditor, "DOC-0076-01", limit=10, offset=0)
  assert_eq(aud_conf_doc.length(), 1)
}
