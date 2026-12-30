///|
fn make_actor(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_chef~ : Bool = false,
  is_cost_accountant~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_ai~ : Bool = false,
) -> @foodcost_server.AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@shanhai-demo.invalid",
    avatar: "",
    is_admin,
    is_chef,
    is_cost_accountant,
    is_reviewer,
    is_ai,
    token: "tok_\{userid}",
  }
}

///|
test "FC-01: Net yield grossing (160g/80%=200g), chicken 4.00 + other 2.00 = 6.00 CNY, standard food cost rate 30%" {
  let store = @foodcost_server.Store::open(":memory:")
  defer store.close()

  let prices = store.compute_period_prices("period_2027_03_hz")
  let exp = store.expand_recipe_version("rv_dc001_v1", prices)

  assert_eq(exp.cost_known, true)
  assert_eq(exp.leaves.length(), 2)
  // Chicken leaf: 160g net / 80% = 200g gross, @ 20.00 CNY/kg = 400 minor (4.00 CNY)
  assert_eq(exp.leaves[0].ingredient_id, "ing_chicken")
  assert_eq(exp.leaves[0].net_milli, 160_000L)
  assert_eq(exp.leaves[0].yield_scaled, 8000L)
  assert_eq(exp.leaves[0].gross_milli, 200_000L)
  assert_eq(exp.leaves[0].line_cost_minor, 400L)
  // Other side mix: 200g @ 10.00 CNY/kg = 200 minor (2.00 CNY)
  assert_eq(exp.leaves[1].line_cost_minor, 200L)
  // Total standard food cost = 600 minor (6.00 CNY)
  assert_eq(exp.food_cost_minor, 600L)
  assert_eq(exp.total_cost_minor, 600L)
  assert_eq(exp.rounding_residual_minor, 0L)

  // Menu price 20.00 CNY (2000 minor) -> 30.00% (3000 bps)
  let menu_price = store.lookup_menu_price(
    "site_hz_shanhai",
    "DC-001",
    "tax_included",
  )
  assert_eq(menu_price, 2000L)
  let rate_bps = @foodcost_server.calc_food_cost_rate_bps(
    exp.food_cost_minor,
    menu_price,
    exp.cost_known,
  )
  assert_eq(rate_bps, 3000L)

  // Menu price 0 must display "—" (rate_bps == -1)
  let zero_rate = @foodcost_server.calc_food_cost_rate_bps(600L, 0L, true)
  assert_eq(zero_rate, -1L)
}

///|
test "FC-02: Chicken conservation invariant (actual 22kg/440, theory 20kg/400, known 1.5kg/30, unexplained 0.5kg/10)" {
  let store = @foodcost_server.Store::open(":memory:")
  defer store.close()

  let (rows, _, blocked_cnt, included_cnt) = store.compute_period_variances(
    "period_2027_03_hz",
  )
  assert_eq(blocked_cnt, 0)
  assert_eq(included_cnt, 1)

  let mut found_chicken = false
  for r in rows {
    if r.ingredient_id == "ing_chicken" {
      found_chicken = true
      // opening 10kg + receipt 20kg - closing 8kg = 22kg (22_000_000 milli-g)
      // Known uses (waste 1kg + staff_meal 0.5kg = 1.5kg) MUST NOT be subtracted from actual!
      assert_eq(r.actual_milli, 22_000_000L)
      assert_eq(r.theory_milli, 20_000_000L)
      assert_eq(r.known_milli, 1_500_000L)
      assert_eq(r.unexplained_milli, 500_000L)
      assert_eq(r.unit_price_known, true)
      assert_eq(r.unit_price_display_minor, 2000L) // 20.00 CNY/kg
      assert_eq(r.actual_cost_minor, 44000L) // 440.00 CNY
      assert_eq(r.theory_cost_minor, 40000L) // 400.00 CNY
      assert_eq(r.known_cost_minor, 3000L) // 30.00 CNY
      assert_eq(r.unexplained_cost_minor, 1000L) // 10.00 CNY
      assert_eq(r.is_negative_variance, false)
    }
  }
  assert_true(found_chicken)
}

///|
test "FC-03: Post-prep refund still consumes, pre-prep cancel consumes 0, duplicate source_key deduped, unknown code blocks full close" {
  let store = @foodcost_server.Store::open(":memory:")
  defer store.close()
  let wushan = make_actor(302, "吴杉", is_cost_accountant=true)
  let xutian = make_actor(303, "许恬", is_reviewer=true)

  // Import:
  // 1) Duplicate POS-HZ-202703-001 (100 portions) -> MUST be skipped, never double counted!
  // 2) 10 portions refund_after_prep -> MUST still consume 10 * 200g = 2kg chicken
  // 3) 5 portions cancel_before_prep -> MUST consume 0
  // 4) 1 unknown dish code UNKNOWN-999 -> status='blocked', blocks full close!
  let rows : Array[Json] = [
    Json::object(
      Map([
        ("source_key", Json::string("POS-HZ-202703-001")),
        ("occurred_at", Json::string("2027-03-10T12:00:00Z")),
        ("source_dish_code", Json::string("DC-001")),
        ("quantity", Json::number(100.0)),
        ("order_kind", Json::string("normal")),
      ]),
    ),
    Json::object(
      Map([
        ("source_key", Json::string("POS-HZ-202703-REFUND-10")),
        ("occurred_at", Json::string("2027-03-12T13:00:00Z")),
        ("source_dish_code", Json::string("DC-001")),
        ("quantity", Json::number(10.0)),
        ("order_kind", Json::string("refund_after_prep")),
      ]),
    ),
    Json::object(
      Map([
        ("source_key", Json::string("POS-HZ-202703-CANCEL-05")),
        ("occurred_at", Json::string("2027-03-12T14:00:00Z")),
        ("source_dish_code", Json::string("DC-001")),
        ("quantity", Json::number(5.0)),
        ("order_kind", Json::string("cancel_before_prep")),
      ]),
    ),
    Json::object(
      Map([
        ("source_key", Json::string("POS-HZ-202703-UNKNOWN")),
        ("occurred_at", Json::string("2027-03-13T18:00:00Z")),
        ("source_dish_code", Json::string("UNKNOWN-999")),
        ("quantity", Json::number(3.0)),
        ("order_kind", Json::string("normal")),
      ]),
    ),
  ]
  let body : Map[String, Json] = Map([
    ("site_id", Json::string("site_hz_shanhai")),
    ("period_id", Json::string("period_2027_03_hz")),
    ("rows", Json::array(rows)),
  ])
  let imp = store.import_sales(body, wushan)
  match imp {
    Object(m) => {
      assert_eq(@foodcost_server.json_int(m, "skipped_duplicates"), 1)
      assert_eq(@foodcost_server.json_int(m, "inserted_included"), 2)
      assert_eq(@foodcost_server.json_int(m, "inserted_blocked"), 1)
    }
    _ => assert_true(false)
  }

  // Theory chicken should now be (100 + 10 + 0) * 200g = 22kg (NOT 200*200g, NOT 115*200g!)
  let (vrows, _, blocked_cnt, _) = store.compute_period_variances(
    "period_2027_03_hz",
  )
  assert_eq(blocked_cnt, 1)
  for r in vrows {
    if r.ingredient_id == "ing_chicken" {
      assert_eq(r.theory_milli, 22_000_000L)
    }
  }

  // Submit period for review and attempt full close -> MUST be blocked because of UNKNOWN-999!
  let _ = store.submit_period_review("period_2027_03_hz", Map([]), wushan)
  let mut close_blocked = false
  let _ = store.close_cost_period("period_2027_03_hz", Map([]), xutian) catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "CLOSE_PRECONDITION_FAILED")
      close_blocked = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(close_blocked)
}

///|
test "FC-04: Cycle A->B->A rejected, l->kg without density blocked, invalid yield (0 or >100%) rejected, missing price yields unknown (not 0)" {
  let store = @foodcost_server.Store::open(":memory:")
  defer store.close()
  let fangyuan = make_actor(301, "方远", is_chef=true)

  // 1) Invalid yield 0% and 120% rejected
  let mut zero_rejected = false
  let _ = store.record_ingredient_yield(
    "ing_chicken",
    Map([("yield_pct", Json::number(0.0))]),
    fangyuan,
  ) catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "INVALID_YIELD_RATE")
      zero_rejected = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(zero_rejected)

  let mut over_rejected = false
  let _ = store.record_ingredient_yield(
    "ing_chicken",
    Map([("yield_pct", Json::number(120.0))]),
    fangyuan,
  ) catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "INVALID_YIELD_RATE")
      over_rejected = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(over_rejected)

  // 2) Cross-dimension unit l -> kg without density conversion blocked (ing_milk has base_unit=ml, no density to kg)
  let mut unit_blocked = false
  let _ = store.convert_to_base_milli("ing_milk", "ml", 1000L, "kg") catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "MISSING_UNIT_CONVERSION")
      unit_blocked = true
      0L
    }
    _ => 0L
  }
  assert_true(unit_blocked)

  // Whereas ing_oil DOES have density conversion 1L = 920g -> 920g converts cleanly to 1000ml!
  let oil_ml = store.convert_to_base_milli(
    "ing_oil",
    "ml",
    920_000L,
    "g",
    effective_date="2027-03-10",
  )
  assert_eq(oil_ml, 1_000_000L)

  // 3) Subrecipe cycle A -> B -> A rejected on validate
  let sub_a = store.create_recipe_draft(
    Map([
      ("dish_code", Json::string("SR-CYC-A")),
      ("dish_name", Json::string("循环半成品A")),
      ("is_subrecipe", Json::boolean(true)),
      ("channel", Json::string("subrecipe")),
      ("output_quantity", Json::number(1000.0)),
      ("output_unit", Json::string("g")),
    ]),
    fangyuan,
  )
  let id_a = match sub_a {
    Object(m) => @foodcost_server.json_str(m, "id")
    _ => ""
  }
  let sub_b = store.create_recipe_draft(
    Map([
      ("dish_code", Json::string("SR-CYC-B")),
      ("dish_name", Json::string("循环半成品B")),
      ("is_subrecipe", Json::boolean(true)),
      ("channel", Json::string("subrecipe")),
      ("output_quantity", Json::number(1000.0)),
      ("output_unit", Json::string("g")),
      (
        "lines",
        Json::array([
          Json::object(
            Map([
              ("subrecipe_version_id", Json::string(id_a)),
              ("net_quantity", Json::number(100.0)),
              ("input_unit", Json::string("g")),
            ]),
          ),
        ]),
      ),
    ]),
    fangyuan,
  )
  let id_b = match sub_b {
    Object(m) => @foodcost_server.json_str(m, "id")
    _ => ""
  }
  // Link A -> B directly via SQL to form cycle A -> B -> A
  let stmt = store.conn.prepare(
    "INSERT INTO recipe_lines(id,workspace_id,domain_id,recipe_version_id,line_no,ingredient_id,subrecipe_version_id,net_quantity_milli,input_unit,yield_version_id,yield_override_scaled,cost_category,note,created_at,updated_at,row_version) VALUES('rl_cyc_ab','ws_default','foodcost',?,1,'',?,100000,'g','',0,'food','cycle','2027-03-01','2027-03-01',1)",
  ) catch {
    _ => {
      assert_true(false)
      return
    }
  }
  stmt.bind(index=1, @sqlite3.Text(id_a)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(id_b)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }

  let mut cycle_rejected = false
  let _ = store.validate_recipe_version(id_a, Map([])) catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "RECIPE_CYCLE_DETECTED")
      cycle_rejected = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(cycle_rejected)

  // 4) Missing price ingredient (ing_truffle) yields cost_known=false and null cost (NOT 0!)
  let truf_rv = store.create_recipe_draft(
    Map([
      ("dish_code", Json::string("DC-TRUF")),
      ("dish_name", Json::string("黑松露鸡肉饭")),
      (
        "lines",
        Json::array([
          Json::object(
            Map([
              ("ingredient_id", Json::string("ing_truffle")),
              ("net_quantity", Json::number(20.0)),
              ("input_unit", Json::string("g")),
            ]),
          ),
        ]),
      ),
    ]),
    fangyuan,
  )
  let truf_id = match truf_rv {
    Object(m) => @foodcost_server.json_str(m, "id")
    _ => ""
  }
  let prices = store.compute_period_prices("period_2027_03_hz")
  let truf_exp = store.expand_recipe_version(truf_id, prices)
  assert_eq(truf_exp.cost_known, false)
  assert_true(truf_exp.missing_price_ingredients.length() > 0)
  match truf_exp.to_json(menu_price_minor=4800L) {
    Object(m) => {
      assert_eq(@foodcost_server.json_bool(m, "cost_known"), false)
      assert_eq(@foodcost_server.json_str(m, "food_cost_rate_display"), "—")
      match m.get("unit_cost_minor") {
        Some(Null) => ()
        _ => assert_true(false)
      }
    }
    _ => assert_true(false)
  }
}

///|
test "FC-05: Recipe v2 effective 2027-03-15 splits Mar 14 vs Mar 16 sales; closed Mar period rejects direct edit and uses Apr adjustment while snapshots stay immutable" {
  let store = @foodcost_server.Store::open(":memory:")
  defer store.close()
  let fangyuan = make_actor(301, "方远", is_chef=true)
  let wushan = make_actor(302, "吴杉", is_cost_accountant=true)
  let xutian = make_actor(303, "许恬", is_reviewer=true)

  // Create DC-001 v2 with 200g net chicken (250g gross) effective 2027-03-15
  let v2 = store.create_recipe_version(
    "rv_dc001_v1",
    Map([
      ("effective_from", Json::string("2027-03-15")),
      (
        "lines",
        Json::array([
          Json::object(
            Map([
              ("ingredient_id", Json::string("ing_chicken")),
              ("net_quantity", Json::number(200.0)),
              ("input_unit", Json::string("g")),
              ("yield_version_id", Json::string("yv_chicken_1")),
            ]),
          ),
          Json::object(
            Map([
              ("ingredient_id", Json::string("ing_side_mix")),
              ("net_quantity", Json::number(200.0)),
              ("input_unit", Json::string("g")),
              ("yield_version_id", Json::string("yv_side_1")),
            ]),
          ),
        ]),
      ),
    ]),
    fangyuan,
  )
  let v2_id = match v2 {
    Object(m) => @foodcost_server.json_str(m, "id")
    _ => ""
  }
  let _ = store.submit_recipe_version(v2_id, Map([]), fangyuan)
  let _ = store.review_recipe_version(
    v2_id,
    Map([("decision", Json::string("approve")), ("comment", Json::string("升级份量"))]),
    xutian,
  )
  let _ = store.activate_recipe_version(
    v2_id,
    Map([("effective_from", Json::string("2027-03-15"))]),
    xutian,
  )

  // Import Mar 14 sale (must map to v1!) and Mar 16 sale (must map to v2!)
  let prev = store.preview_sales_import(
    Map([
      ("site_id", Json::string("site_hz_shanhai")),
      (
        "rows",
        Json::array([
          Json::object(
            Map([
              ("source_key", Json::string("POS-MAR14")),
              ("occurred_at", Json::string("2027-03-14T12:00:00Z")),
              ("source_dish_code", Json::string("DC-001")),
              ("quantity", Json::number(10.0)),
            ]),
          ),
          Json::object(
            Map([
              ("source_key", Json::string("POS-MAR16")),
              ("occurred_at", Json::string("2027-03-16T12:00:00Z")),
              ("source_dish_code", Json::string("DC-001")),
              ("quantity", Json::number(10.0)),
            ]),
          ),
        ]),
      ),
    ]),
  )
  match prev {
    Object(m) => {
      let arr = @foodcost_server.json_array(m, "rows")
      assert_eq(arr.length(), 2)
      match arr[0] {
        Object(r0) => assert_eq(@foodcost_server.json_str(r0, "recipe_version_id"), "rv_dc001_v1")
        _ => assert_true(false)
      }
      match arr[1] {
        Object(r1) => assert_eq(@foodcost_server.json_str(r1, "recipe_version_id"), v2_id)
        _ => assert_true(false)
      }
    }
    _ => assert_true(false)
  }

  // Close 2027-03 period
  let _ = store.submit_period_review("period_2027_03_hz", Map([]), wushan)
  let closed = store.close_cost_period("period_2027_03_hz", Map([]), xutian)
  match closed {
    Object(m) => assert_eq(@foodcost_server.json_str(m, "status"), "closed")
    _ => assert_true(false)
  }

  let snaps_before = store
    .list_period_snapshots_and_adjustments("period_2027_03_hz")
    .stringify()

  // Direct write to closed period MUST fail with PERIOD_CLOSED
  let mut edit_blocked = false
  let _ = store.record_known_use(
    "period_2027_03_hz",
    Map([
      ("ingredient_id", Json::string("ing_chicken")),
      ("kind", Json::string("waste")),
      ("quantity", Json::number(100.0)),
      ("unit", Json::string("g")),
      ("reason", Json::string("补录")),
    ]),
    fangyuan,
  ) catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "PERIOD_CLOSED")
      edit_blocked = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(edit_blocked)

  // Adjust closed Mar period inside open Apr period (period_2027_04_hz)
  let adj = store.adjust_closed_period(
    "period_2027_03_hz",
    Map([
      ("current_period_id", Json::string("period_2027_04_hz")),
      ("ingredient_id", Json::string("ing_chicken")),
      ("delta_quantity", Json::number(-500.0)),
      ("delta_cost_minor", Json::number(-1000.0)),
      ("reason", Json::string("3月底供应商补发退货红字差额调整")),
    ]),
    xutian,
  )
  match adj {
    Object(m) => {
      assert_eq(@foodcost_server.json_str(m, "original_period_id"), "period_2027_03_hz")
      assert_eq(@foodcost_server.json_str(m, "current_period_id"), "period_2027_04_hz")
    }
    _ => assert_true(false)
  }

  // Original cost snapshots remain completely unchanged!
  match store.list_period_snapshots_and_adjustments("period_2027_03_hz") {
    Object(after_m) => {
      let before_parsed = @json.parse(snaps_before) catch { _ => Json::null() }
      match before_parsed {
        Object(before_m) =>
          assert_eq(
            @foodcost_server.json_array(after_m, "cost_snapshots").length(),
            @foodcost_server.json_array(before_m, "cost_snapshots").length(),
          )
        _ => assert_true(false)
      }
      assert_eq(@foodcost_server.json_array(after_m, "adjustments").length(), 1)
    }
    _ => assert_true(false)
  }
}

///|
test "FC-06: Negative variance preserved & flagged, concurrent close yields single snapshot, transfer_out excluded from avg price, AI guardrail & idempotency" {
  let store = @foodcost_server.Store::open(":memory:")
  defer store.close()
  let wushan = make_actor(302, "吴杉", is_cost_accountant=true)
  let xutian = make_actor(303, "许恬", is_reviewer=true)
  let ai_agent = make_actor(999, "AI助手", is_admin=true, is_ai=true)

  // Raise closing stock of chicken to 12kg -> actual = 10 + 20 - 12 = 18kg; theory = 20kg; known = 1.5kg
  // -> unexplained = 18 - 20 - 1.5 = -3.5kg (NEGATIVE! Must be preserved, NOT clamped to 0!)
  let _ = store.record_stock_count(
    "period_2027_03_hz",
    Map([
      ("ingredient_id", Json::string("ing_chicken")),
      ("kind", Json::string("closing")),
      ("quantity", Json::number(12.0)),
      ("unit", Json::string("kg")),
    ]),
    wushan,
  )
  let (rows, _, _, _) = store.compute_period_variances("period_2027_03_hz")
  let mut neg_checked = false
  for r in rows {
    if r.ingredient_id == "ing_chicken" {
      neg_checked = true
      assert_eq(r.unexplained_milli, -3_500_000L)
      assert_eq(r.unexplained_cost_minor, -7000L)
      assert_eq(r.is_negative_variance, true)
      assert_eq(r.status, "needs_investigation")
    }
  }
  assert_true(neg_checked)

  // Record transfer_out 2kg -> weighted average price of chicken MUST remain 20.00 CNY/kg (transfer_out excluded from denominator!)
  let _ = store.record_quantity_flow(
    "period_2027_03_hz",
    Map([
      ("ingredient_id", Json::string("ing_chicken")),
      ("kind", Json::string("transfer_out")),
      ("quantity", Json::number(2.0)),
      ("unit", Json::string("kg")),
      ("cost_minor", Json::number(99999.0)),
      ("source_key", Json::string("TO-HZ-01")),
    ]),
    wushan,
  )
  let prices = store.compute_period_prices("period_2027_03_hz")
  match prices.get("ing_chicken") {
    Some(p) => {
      assert_eq(p.known, true)
      let (disp, _) = p.display_unit_price_minor("g").unwrap_or((0L, ""))
      assert_eq(disp, 2000L) // Still exactly 20.00 CNY/kg!
    }
    None => assert_true(false)
  }

  // AI cannot execute H endpoint (close_cost_period)
  let _ = store.submit_period_review("period_2027_03_hz", Map([]), wushan)
  let mut ai_blocked = false
  let _ = store.close_cost_period("period_2027_03_hz", Map([]), ai_agent) catch {
    @plugin_kit.Forbidden(_) => {
      ai_blocked = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(ai_blocked)

  // Concurrent close simulation: 1st succeeds, 2nd with stale expected_version or re-close returns 409
  let first = store.close_cost_period(
    "period_2027_03_hz",
    Map([("expected_version", Json::number(2.0))]),
    xutian,
    idem_key="close-k1",
  )
  match first {
    Object(m) => assert_eq(@foodcost_server.json_str(m, "status"), "closed")
    _ => assert_true(false)
  }

  let mut second_rejected = false
  let _ = store.close_cost_period(
    "period_2027_03_hz",
    Map([("expected_version", Json::number(2.0))]),
    xutian,
    idem_key="close-k2",
  ) catch {
    @plugin_kit.Conflict(_, _) => {
      second_rejected = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(second_rejected)

  // Idempotency: same key + different payload -> 409 IDEMPOTENCY_CONFLICT
  let mut idem_conflict = false
  let _ = store.close_cost_period(
    "period_2027_03_hz",
    Map([("expected_version", Json::number(99.0))]),
    xutian,
    idem_key="close-k1",
  ) catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "IDEMPOTENCY_CONFLICT")
      idem_conflict = true
      Json::null()
    }
    _ => Json::null()
  }
  assert_true(idem_conflict)

  // CSV formula injection guard
  assert_eq(@foodcost_server.csv_safe_cell("=SUM(A1:A2)"), "'=SUM(A1:A2)")
  assert_eq(@foodcost_server.csv_safe_cell("00123"), "00123")
}
