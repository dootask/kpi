///|
/// Sites, Ingredients, Unit Conversions, Yield Versions, Recipes, Menu Prices,
/// and What-If Cost Simulations operations.
pub fn Store::list_sites(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, timezone, currency, manager_id, manager_name, status, row_version FROM sites WHERE workspace_id=? AND domain_id=? ORDER BY code ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["code"] = Json::string(col_str(stmt, 1))
    m["name"] = Json::string(col_str(stmt, 2))
    m["timezone"] = Json::string(col_str(stmt, 3))
    m["currency"] = Json::string(col_str(stmt, 4))
    m["manager_id"] = Json::number(col_int(stmt, 5).to_double())
    m["manager_name"] = Json::string(col_str(stmt, 6))
    m["status"] = Json::string(col_str(stmt, 7))
    m["version"] = Json::number(col_int(stmt, 8).to_double())
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  let res : Map[String, Json] = Map([])
  res["items"] = Json::array(items)
  res["next_cursor"] = Json::null()
  res["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(res)
}

///|
pub fn Store::list_ingredients(
  self : Store,
  period_id~ : String = "",
  q~ : String = "",
  category~ : String = "",
  limit~ : Int32 = 100,
) -> Json raise @plugin_kit.ApiFail {
  let eff_period = if period_id != "" {
    period_id
  } else {
    let ps = prepare_stmt(
      self.conn,
      "SELECT id FROM cost_periods WHERE workspace_id=? AND domain_id=? ORDER BY end_on DESC LIMIT 1",
    )
    bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
    bind_str(ps, 2, DEFAULT_DOMAIN_ID)
    let mut pid = ""
    if step_row(ps) {
      pid = col_str(ps, 0)
    }
    ps.finalize() catch { _ => () }
    pid
  }
  let prices = if eff_period != "" {
    self.compute_period_prices(eff_period)
  } else {
    Map([])
  }

  // Load conversions grouped by ingredient_id
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT id, ingredient_id, from_unit, to_unit, numerator, denominator, valid_from, valid_to, note FROM unit_conversions WHERE workspace_id=? AND domain_id=? ORDER BY valid_from ASC",
  )
  bind_str(cstmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(cstmt, 2, DEFAULT_DOMAIN_ID)
  let conv_map : Map[String, Array[Json]] = Map([])
  while step_row(cstmt) {
    let iid = col_str(cstmt, 1)
    let cm : Map[String, Json] = Map([])
    cm["id"] = Json::string(col_str(cstmt, 0))
    cm["from_unit"] = Json::string(col_str(cstmt, 2))
    cm["to_unit"] = Json::string(col_str(cstmt, 3))
    cm["numerator"] = Json::number(col_int64(cstmt, 4).to_double())
    cm["denominator"] = Json::number(col_int64(cstmt, 5).to_double())
    cm["valid_from"] = Json::string(col_str(cstmt, 6))
    cm["valid_to"] = Json::string(col_str(cstmt, 7))
    cm["note"] = Json::string(col_str(cstmt, 8))
    let arr = conv_map.get(iid).unwrap_or([])
    arr.push(Json::object(cm))
    conv_map[iid] = arr
  }
  cstmt.finalize() catch { _ => () }

  // Load yield versions grouped by ingredient_id
  let ystmt = prepare_stmt(
    self.conn,
    "SELECT id, ingredient_id, version_no, net_yield_scaled, effective_on, test_source, season_tag, recorded_by_name FROM yield_versions WHERE workspace_id=? AND domain_id=? ORDER BY effective_on DESC, version_no DESC",
  )
  bind_str(ystmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ystmt, 2, DEFAULT_DOMAIN_ID)
  let y_map : Map[String, Array[Json]] = Map([])
  let latest_yield : Map[String, Int64] = Map([])
  while step_row(ystmt) {
    let iid = col_str(ystmt, 1)
    let yval = col_int64(ystmt, 3)
    if !latest_yield.contains(iid) {
      latest_yield[iid] = yval
    }
    let ym : Map[String, Json] = Map([])
    ym["id"] = Json::string(col_str(ystmt, 0))
    ym["version_no"] = Json::number(col_int(ystmt, 2).to_double())
    ym["net_yield_scaled"] = Json::number(yval.to_double())
    ym["yield_pct"] = Json::number(round_double(yval.to_double() / 100.0, 2))
    ym["effective_on"] = Json::string(col_str(ystmt, 4))
    ym["test_source"] = Json::string(col_str(ystmt, 5))
    ym["season_tag"] = Json::string(col_str(ystmt, 6))
    ym["recorded_by_name"] = Json::string(col_str(ystmt, 7))
    let arr = y_map.get(iid).unwrap_or([])
    arr.push(Json::object(ym))
    y_map[iid] = arr
  }
  ystmt.finalize() catch { _ => () }

  let eff_limit = if limit <= 0 || limit > 100 { 100 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, category, cost_category, brand_spec, purchase_unit, base_unit, quantity_scale, default_yield_scaled, status, row_version, updated_at FROM ingredients WHERE workspace_id=? AND domain_id=? ORDER BY code ASC LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, eff_limit)

  let q_lower = q.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let id = col_str(stmt, 0)
    let code = col_str(stmt, 1)
    let name = col_str(stmt, 2)
    let cat = col_str(stmt, 3)
    let cost_cat = col_str(stmt, 4)
    let spec = col_str(stmt, 5)
    let p_unit = col_str(stmt, 6)
    let b_unit = col_str(stmt, 7)
    let q_scale = col_int64(stmt, 8)
    let def_yield = col_int64(stmt, 9)
    let status = col_str(stmt, 10)
    let ver = col_int(stmt, 11)
    let updated_at = col_str(stmt, 12)

    if category != "" && category != "all" && cat != category && cost_cat != category {
      continue
    }
    if q_lower != "" {
      let hay = (code + " " + name + " " + spec).to_lower()
      if !hay.contains(q_lower) {
        continue
      }
    }

    let eff_yield = latest_yield.get(id).unwrap_or(def_yield)
    let wp = prices.get(id)
    let (price_known, disp_minor, disp_unit) = match wp {
      Some(p) if p.known =>
        match p.display_unit_price_minor(b_unit) {
          Some((dm, du)) => (true, dm, du)
          None => (false, 0L, b_unit)
        }
      _ => (false, 0L, b_unit)
    }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(id)
    m["code"] = Json::string(code)
    m["name"] = Json::string(name)
    m["category"] = Json::string(cat)
    m["cost_category"] = Json::string(cost_cat)
    m["brand_spec"] = Json::string(spec)
    m["purchase_unit"] = Json::string(p_unit)
    m["base_unit"] = Json::string(b_unit)
    m["quantity_scale"] = Json::number(q_scale.to_double())
    m["default_yield_scaled"] = Json::number(def_yield.to_double())
    m["effective_yield_scaled"] = Json::number(eff_yield.to_double())
    m["effective_yield_pct"] = Json::number(
      round_double(eff_yield.to_double() / 100.0, 2),
    )
    m["status"] = Json::string(status)
    m["version"] = Json::number(ver.to_double())
    m["updated_at"] = Json::string(updated_at)
    m["price_known"] = Json::boolean(price_known)
    m["price_period_id"] = Json::string(eff_period)
    m["unit_price_display_minor"] = if price_known {
      Json::number(disp_minor.to_double())
    } else {
      Json::null()
    }
    m["unit_price_display_unit"] = Json::string(disp_unit)
    m["conversions"] = Json::array(conv_map.get(id).unwrap_or([]))
    m["yield_versions"] = Json::array(y_map.get(id).unwrap_or([]))
    m["allowed_actions"] = Json::array([
      Json::string("configure_conversion"),
      Json::string("record_yield"),
    ])
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }

  let res : Map[String, Json] = Map([])
  res["items"] = Json::array(items)
  res["next_cursor"] = Json::null()
  res["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(res)
}

///|
pub fn Store::create_ingredient(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_recipe_writer(actor, "createFoodIngredient")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "create_ingredient", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let code = json_str(body, "code")
  let name = json_str(body, "name")
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "原料编码和名称为必填项")
  }
  let base_unit = normalize_unit_name(json_str_or(body, "base_unit", "g"))
  if base_unit != "g" && base_unit != "ml" && base_unit != "pcs" {
    raise @plugin_kit.BadRequest(
      "INVALID_BASE_UNIT",
      "基础单位仅支持 g（质量）、ml（体积）、pcs（件）",
    )
  }
  let purchase_unit = normalize_unit_name(
    json_str_or(body, "purchase_unit", if base_unit == "g" { "kg" } else { base_unit }),
  )
  let category = json_str_or(body, "category", "protein")
  let cost_category = json_str_or(body, "cost_category", "food")
  if cost_category != "food" &&
    cost_category != "packaging" &&
    cost_category != "other_variable" {
    raise @plugin_kit.BadRequest(
      "INVALID_COST_CATEGORY",
      "成本分类仅支持 food / packaging / other_variable",
    )
  }
  let brand_spec = json_str(body, "brand_spec")
  let yield_scaled = if has_key(body, "default_yield_scaled") {
    json_int64(body, "default_yield_scaled")
  } else if has_key(body, "yield_pct") {
    (json_double(body, "yield_pct") * 100.0 + 0.5).to_int64()
  } else {
    YIELD_SCALE
  }
  if yield_scaled <= 0L || yield_scaled > YIELD_SCALE {
    raise @plugin_kit.BadRequest(
      "INVALID_YIELD_RATE",
      "净料率必须满足 0 < y <= 100%（scaled 1..10000）",
    )
  }

  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM ingredients WHERE workspace_id=? AND domain_id=? AND code=?",
  )
  bind_str(dup, 1, DEFAULT_WORKSPACE_ID)
  bind_str(dup, 2, DEFAULT_DOMAIN_ID)
  bind_str(dup, 3, code)
  let exists = step_row(dup)
  dup.finalize() catch { _ => () }
  if exists {
    raise @plugin_kit.Conflict("DUPLICATE_INGREDIENT_CODE", "原料编码 \{code} 已存在")
  }

  let id = next_id("ing")
  let now = @plugin_kit.now_iso()
  let status = json_str_or(body, "status", "active")
  if status != "draft" && status != "active" {
    raise @plugin_kit.BadRequest("INVALID_STATUS", "状态仅支持 draft 或 active")
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO ingredients(id,workspace_id,domain_id,code,name,category,cost_category,brand_spec,purchase_unit,base_unit,quantity_scale,default_yield_scaled,status,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, code)
  bind_str(stmt, 5, name)
  bind_str(stmt, 6, category)
  bind_str(stmt, 7, cost_category)
  bind_str(stmt, 8, brand_spec)
  bind_str(stmt, 9, purchase_unit)
  bind_str(stmt, 10, base_unit)
  bind_int64(stmt, 11, QTY_SCALE)
  bind_int64(stmt, 12, yield_scaled)
  bind_str(stmt, 13, status)
  bind_str(stmt, 14, now)
  bind_str(stmt, 15, now)
  step_and_finalize(stmt)

  // Also record initial yield version v1
  let ystmt = prepare_stmt(
    self.conn,
    "INSERT INTO yield_versions(id,workspace_id,domain_id,ingredient_id,version_no,net_yield_scaled,effective_on,test_source,season_tag,recorded_by,recorded_by_name,created_at,updated_at,row_version) VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(ystmt, 1, next_id("yv"))
  bind_str(ystmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(ystmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(ystmt, 4, id)
  bind_int64(ystmt, 5, yield_scaled)
  bind_str(ystmt, 6, extract_date_part(now))
  bind_str(ystmt, 7, "建档初始净料率")
  bind_str(ystmt, 8, "标准")
  bind_int(ystmt, 9, actor.userid)
  bind_str(ystmt, 10, actor.nickname)
  bind_str(ystmt, 11, now)
  bind_str(ystmt, 12, now)
  step_and_finalize(ystmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["code"] = Json::string(code)
  out["name"] = Json::string(name)
  out["base_unit"] = Json::string(base_unit)
  out["purchase_unit"] = Json::string(purchase_unit)
  out["cost_category"] = Json::string(cost_category)
  out["default_yield_scaled"] = Json::number(yield_scaled.to_double())
  out["status"] = Json::string(status)
  out["version"] = Json::number(1.0)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "ingredient.create",
    "ingredient",
    id,
    after_version=1,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "create_ingredient", payload_hash, 201, res)
  res
}

///|
pub fn Store::configure_unit_conversion(
  self : Store,
  ingredient_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_recipe_writer(actor, "configureFoodUnitConversion")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(ingredient_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "unit_conversion", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let check = prepare_stmt(
    self.conn,
    "SELECT base_unit FROM ingredients WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(check, 1, DEFAULT_WORKSPACE_ID)
  bind_str(check, 2, DEFAULT_DOMAIN_ID)
  bind_str(check, 3, ingredient_id)
  if !step_row(check) {
    check.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定原料")
  }
  check.finalize() catch { _ => () }

  let from_unit = normalize_unit_name(json_str(body, "from_unit"))
  let to_unit = normalize_unit_name(json_str(body, "to_unit"))
  let numerator = json_int64(body, "numerator")
  let denominator = json_int64(body, "denominator", default_val=1L)
  let valid_from = json_str(body, "valid_from")
  let valid_to = json_str(body, "valid_to")
  let note = json_str(body, "note")

  if from_unit == "" || to_unit == "" || from_unit == to_unit {
    raise @plugin_kit.BadRequest(
      "INVALID_UNIT_PAIR",
      "源单位和目标单位必填且不能相同",
    )
  }
  if numerator <= 0L || denominator <= 0L {
    raise @plugin_kit.BadRequest(
      "INVALID_CONVERSION_RATIO",
      "换算分子与分母必须大于 0",
    )
  }
  if valid_from != "" && valid_to != "" && valid_to < valid_from {
    raise @plugin_kit.BadRequest("INVALID_DATE_WINDOW", "失效日期不能早于生效日期")
  }

  // Ensure non-overlapping validity window for same (ingredient_id, from_unit, to_unit)
  let ov = prepare_stmt(
    self.conn,
    "SELECT valid_from, valid_to FROM unit_conversions WHERE workspace_id=? AND domain_id=? AND ingredient_id=? AND from_unit=? AND to_unit=?",
  )
  bind_str(ov, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ov, 2, DEFAULT_DOMAIN_ID)
  bind_str(ov, 3, ingredient_id)
  bind_str(ov, 4, from_unit)
  bind_str(ov, 5, to_unit)
  let mut has_overlap = false
  while step_row(ov) {
    if date_windows_overlap(valid_from, valid_to, col_str(ov, 0), col_str(ov, 1)) {
      has_overlap = true
    }
  }
  ov.finalize() catch { _ => () }
  if has_overlap {
    raise @plugin_kit.Conflict(
      "CONVERSION_WINDOW_OVERLAP",
      "该原料单位换算（\{from_unit} -> \{to_unit}）在所选生效期内存在重叠配置",
    )
  }

  let id = next_id("uc")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO unit_conversions(id,workspace_id,domain_id,ingredient_id,from_unit,to_unit,numerator,denominator,valid_from,valid_to,note,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, ingredient_id)
  bind_str(stmt, 5, from_unit)
  bind_str(stmt, 6, to_unit)
  bind_int64(stmt, 7, numerator)
  bind_int64(stmt, 8, denominator)
  bind_str(stmt, 9, valid_from)
  bind_str(stmt, 10, valid_to)
  bind_str(stmt, 11, note)
  bind_str(stmt, 12, now)
  bind_str(stmt, 13, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["ingredient_id"] = Json::string(ingredient_id)
  out["from_unit"] = Json::string(from_unit)
  out["to_unit"] = Json::string(to_unit)
  out["numerator"] = Json::number(numerator.to_double())
  out["denominator"] = Json::number(denominator.to_double())
  out["valid_from"] = Json::string(valid_from)
  out["valid_to"] = Json::string(valid_to)
  out["note"] = Json::string(note)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "ingredient.unit_conversion",
    "unit_conversion",
    id,
    after_version=1,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "unit_conversion", payload_hash, 201, res)
  res
}

///|
pub fn Store::record_ingredient_yield(
  self : Store,
  ingredient_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_recipe_writer(actor, "recordIngredientYield")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(ingredient_id + ":" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "record_yield", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let check = prepare_stmt(
    self.conn,
    "SELECT id FROM ingredients WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(check, 1, DEFAULT_WORKSPACE_ID)
  bind_str(check, 2, DEFAULT_DOMAIN_ID)
  bind_str(check, 3, ingredient_id)
  if !step_row(check) {
    check.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定原料")
  }
  check.finalize() catch { _ => () }

  let net_yield_scaled = if has_key(body, "net_yield_scaled") {
    json_int64(body, "net_yield_scaled")
  } else if has_key(body, "yield_pct") {
    (json_double(body, "yield_pct") * 100.0 + 0.5).to_int64()
  } else {
    0L
  }
  if net_yield_scaled <= 0L || net_yield_scaled > YIELD_SCALE {
    raise @plugin_kit.BadRequest(
      "INVALID_YIELD_RATE",
      "净料率必须严格大于 0% 且不超过 100%（禁止重复扣减损耗率）",
    )
  }
  let effective_on = json_str_or(
    body,
    "effective_on",
    extract_date_part(@plugin_kit.now_iso()),
  )
  let test_source = json_str(body, "test_source")
  let season_tag = json_str_or(body, "season_tag", "实测")

  let vstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM yield_versions WHERE workspace_id=? AND domain_id=? AND ingredient_id=?",
  )
  bind_str(vstmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(vstmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(vstmt, 3, ingredient_id)
  let mut max_v = 0
  if step_row(vstmt) {
    max_v = col_int(vstmt, 0)
  }
  vstmt.finalize() catch { _ => () }
  let next_v = max_v + 1

  let id = next_id("yv")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO yield_versions(id,workspace_id,domain_id,ingredient_id,version_no,net_yield_scaled,effective_on,test_source,season_tag,recorded_by,recorded_by_name,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, ingredient_id)
  bind_int(stmt, 5, next_v)
  bind_int64(stmt, 6, net_yield_scaled)
  bind_str(stmt, 7, effective_on)
  bind_str(stmt, 8, test_source)
  bind_str(stmt, 9, season_tag)
  bind_int(stmt, 10, actor.userid)
  bind_str(stmt, 11, actor.nickname)
  bind_str(stmt, 12, now)
  bind_str(stmt, 13, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["ingredient_id"] = Json::string(ingredient_id)
  out["version_no"] = Json::number(next_v.to_double())
  out["net_yield_scaled"] = Json::number(net_yield_scaled.to_double())
  out["yield_pct"] = Json::number(
    round_double(net_yield_scaled.to_double() / 100.0, 2),
  )
  out["effective_on"] = Json::string(effective_on)
  out["test_source"] = Json::string(test_source)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "ingredient.record_yield",
    "yield_version",
    id,
    after_version=next_v,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "record_yield", payload_hash, 201, res)
  res
}

///|
pub fn Store::upsert_menu_price(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "configureMenuPrice")
  let dish_code = json_str(body, "dish_code")
  let site_id = json_str_or(body, "site_id", "site_hz_shanhai")
  let price_minor = json_int64(body, "price_minor", default_val=-1L)
  let tax_basis = json_str_or(body, "tax_basis", "tax_included")
  let currency = json_str_or(body, "currency", "CNY")
  let effective_on = json_str_or(
    body,
    "effective_on",
    extract_date_part(@plugin_kit.now_iso()),
  )
  if dish_code == "" || price_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_MENU_PRICE", "菜品编码必填且参考售价不可为负")
  }
  let now = @plugin_kit.now_iso()
  let id = next_id("mp")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO menu_prices(id,workspace_id,domain_id,dish_code,site_id,price_minor,currency,tax_basis,effective_on,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(workspace_id,domain_id,site_id,dish_code,tax_basis,effective_on) DO UPDATE SET price_minor=excluded.price_minor, updated_at=excluded.updated_at, row_version=row_version+1",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, dish_code)
  bind_str(stmt, 5, site_id)
  bind_int64(stmt, 6, price_minor)
  bind_str(stmt, 7, currency)
  bind_str(stmt, 8, tax_basis)
  bind_str(stmt, 9, effective_on)
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["dish_code"] = Json::string(dish_code)
  out["site_id"] = Json::string(site_id)
  out["price_minor"] = Json::number(price_minor.to_double())
  out["tax_basis"] = Json::string(tax_basis)
  out["effective_on"] = Json::string(effective_on)
  let res = Json::object(out)
  self.write_audit(actor, "menu_price.upsert", "menu_price", dish_code, request_id~, detail=res)
  res
}

///|
pub fn Store::list_recipes(
  self : Store,
  site_id~ : String = "",
  period_id~ : String = "",
  status~ : String = "",
  q~ : String = "",
  include_subrecipes~ : Bool = true,
) -> Json raise @plugin_kit.ApiFail {
  let site_names : Map[String, String] = Map([])
  let ss = prepare_stmt(
    self.conn,
    "SELECT id, name FROM sites WHERE workspace_id=? AND domain_id=?",
  )
  bind_str(ss, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ss, 2, DEFAULT_DOMAIN_ID)
  while step_row(ss) {
    site_names[col_str(ss, 0)] = col_str(ss, 1)
  }
  ss.finalize() catch { _ => () }

  let eff_period_by_site : Map[String, String] = Map([])
  let ps = prepare_stmt(
    self.conn,
    "SELECT id, site_id FROM cost_periods WHERE workspace_id=? AND domain_id=? ORDER BY end_on DESC",
  )
  bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ps, 2, DEFAULT_DOMAIN_ID)
  while step_row(ps) {
    let pid = col_str(ps, 0)
    let sid = col_str(ps, 1)
    if !eff_period_by_site.contains(sid) {
      eff_period_by_site[sid] = pid
    }
  }
  ps.finalize() catch { _ => () }

  let price_cache : Map[String, Map[String, WeightedPrice]] = Map([])

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, dish_code, dish_name, channel, is_subrecipe, version_no, revision_no, site_id, output_quantity_milli, output_unit, effective_from, effective_to, status, submitted_by, submitted_by_name, reviewed_by, reviewed_by_name, review_comment, notes, row_version, updated_at FROM recipe_versions WHERE workspace_id=? AND domain_id=? ORDER BY is_subrecipe ASC, dish_code ASC, version_no DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)

  let q_lower = q.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let id = col_str(stmt, 0)
    let dish_code = col_str(stmt, 1)
    let dish_name = col_str(stmt, 2)
    let channel = col_str(stmt, 3)
    let is_sub = col_bool(stmt, 4)
    let ver_no = col_int(stmt, 5)
    let rev_no = col_int(stmt, 6)
    let sid = col_str(stmt, 7)
    let out_milli = col_int64(stmt, 8)
    let out_unit = col_str(stmt, 9)
    let eff_from = col_str(stmt, 10)
    let eff_to = col_str(stmt, 11)
    let st = col_str(stmt, 12)
    let sub_by = col_int(stmt, 13)
    let sub_by_name = col_str(stmt, 14)
    let rev_by = col_int(stmt, 15)
    let rev_by_name = col_str(stmt, 16)
    let rev_comment = col_str(stmt, 17)
    let notes = col_str(stmt, 18)
    let row_ver = col_int(stmt, 19)
    let updated_at = col_str(stmt, 20)

    if site_id != "" && site_id != "all" && sid != site_id {
      continue
    }
    if status != "" && status != "all" && st != status {
      continue
    }
    if !include_subrecipes && is_sub {
      continue
    }
    if q_lower != "" {
      let hay = (dish_code + " " + dish_name + " " + notes).to_lower()
      if !hay.contains(q_lower) {
        continue
      }
    }

    let target_pid = if period_id != "" {
      period_id
    } else {
      eff_period_by_site.get(sid).unwrap_or("")
    }
    let prices = if target_pid == "" {
      Map([])
    } else {
      match price_cache.get(target_pid) {
        Some(pm) => pm
        None => {
          let computed = self.compute_period_prices(target_pid)
          price_cache[target_pid] = computed
          computed
        }
      }
    }

    let menu_price = self.lookup_menu_price(sid, dish_code, "tax_included")
    let exp_json : Json = try {
      self.expand_recipe_version(id, prices).to_json(menu_price_minor=menu_price)
    } catch {
      e => {
        let em : Map[String, Json] = Map([])
        em["cost_known"] = Json::boolean(false)
        em["error"] = Json::string(@plugin_kit.api_fail_message(e))
        em["food_cost_rate_display"] = Json::string("—")
        em["leaves"] = Json::array([])
        Json::object(em)
      }
    }

    let allowed : Array[Json] = [Json::string("validate")]
    if st == "draft" {
      allowed.push(Json::string("submit"))
      allowed.push(Json::string("delete_draft"))
    } else if st == "reviewing" {
      allowed.push(Json::string("review"))
    } else if st == "approved" {
      allowed.push(Json::string("activate"))
    } else if st == "active" {
      allowed.push(Json::string("create_version"))
    }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(id)
    m["dish_code"] = Json::string(dish_code)
    m["dish_name"] = Json::string(dish_name)
    m["channel"] = Json::string(channel)
    m["is_subrecipe"] = Json::boolean(is_sub)
    m["version_no"] = Json::number(ver_no.to_double())
    m["revision_no"] = Json::number(rev_no.to_double())
    m["site_id"] = Json::string(sid)
    m["site_name"] = Json::string(site_names.get(sid).unwrap_or(sid))
    m["output_quantity"] = Json::number(from_milli(out_milli))
    m["output_unit"] = Json::string(out_unit)
    m["effective_from"] = Json::string(eff_from)
    m["effective_to"] = Json::string(eff_to)
    m["status"] = Json::string(st)
    m["submitted_by"] = Json::number(sub_by.to_double())
    m["submitted_by_name"] = Json::string(sub_by_name)
    m["reviewed_by"] = Json::number(rev_by.to_double())
    m["reviewed_by_name"] = Json::string(rev_by_name)
    m["review_comment"] = Json::string(rev_comment)
    m["notes"] = Json::string(notes)
    m["version"] = Json::number(row_ver.to_double())
    m["updated_at"] = Json::string(updated_at)
    m["menu_price_minor"] = Json::number(menu_price.to_double())
    m["cost_card"] = exp_json
    m["allowed_actions"] = Json::array(allowed)
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }

  let res : Map[String, Json] = Map([])
  res["items"] = Json::array(items)
  res["next_cursor"] = Json::null()
  res["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(res)
}

///|
fn Store::insert_recipe_lines(
  self : Store,
  rv_id : String,
  lines_arr : Array[Json],
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let mut idx = 1
  for item in lines_arr {
    match item {
      Object(lm) => {
        let ing_id = json_str(lm, "ingredient_id")
        let sub_id = json_str(lm, "subrecipe_version_id")
        if (ing_id == "" && sub_id == "") || (ing_id != "" && sub_id != "") {
          raise @plugin_kit.BadRequest(
            "INVALID_RECIPE_LINE",
            "第 \{idx} 行必须且仅能指定原料（ingredient_id）或子配方（subrecipe_version_id）之一",
          )
        }
        let net_milli = if has_key(lm, "net_quantity_milli") {
          json_int64(lm, "net_quantity_milli")
        } else {
          to_milli(json_double(lm, "net_quantity"))
        }
        if net_milli <= 0L {
          raise @plugin_kit.BadRequest(
            "INVALID_QUANTITY",
            "第 \{idx} 行净料需求量必须大于 0",
          )
        }
        let input_unit = normalize_unit_name(json_str_or(lm, "input_unit", "g"))
        let yield_version_id = json_str(lm, "yield_version_id")
        let yield_override = if has_key(lm, "yield_override_scaled") {
          json_int64(lm, "yield_override_scaled")
        } else if has_key(lm, "yield_pct") {
          let yp = json_double(lm, "yield_pct")
          if yp <= 0.0 || yp > 100.0 {
            raise @plugin_kit.BadRequest(
              "INVALID_YIELD_RATE",
              "第 \{idx} 行净料率必须在 (0%, 100%] 范围内",
            )
          }
          (yp * 100.0 + 0.5).to_int64()
        } else {
          0L
        }
        if yield_override < 0L || yield_override > YIELD_SCALE {
          raise @plugin_kit.BadRequest(
            "INVALID_YIELD_RATE",
            "第 \{idx} 行净料率必须在 (0%, 100%] 范围内",
          )
        }
        let cost_category = json_str_or(lm, "cost_category", "food")
        let note = json_str(lm, "note")

        let stmt = prepare_stmt(
          self.conn,
          "INSERT INTO recipe_lines(id,workspace_id,domain_id,recipe_version_id,line_no,ingredient_id,subrecipe_version_id,net_quantity_milli,input_unit,yield_version_id,yield_override_scaled,cost_category,note,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
        )
        bind_str(stmt, 1, next_id("rl"))
        bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
        bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
        bind_str(stmt, 4, rv_id)
        bind_int(stmt, 5, idx)
        bind_str(stmt, 6, ing_id)
        bind_str(stmt, 7, sub_id)
        bind_int64(stmt, 8, net_milli)
        bind_str(stmt, 9, input_unit)
        bind_str(stmt, 10, yield_version_id)
        bind_int64(stmt, 11, yield_override)
        bind_str(stmt, 12, cost_category)
        bind_str(stmt, 13, note)
        bind_str(stmt, 14, now)
        bind_str(stmt, 15, now)
        step_and_finalize(stmt)
        idx = idx + 1
      }
      _ =>
        raise @plugin_kit.BadRequest("INVALID_RECIPE_LINE", "配方行格式必须为对象")
    }
  }
}

///|
/// D endpoint: AI or authorized user can create a recipe draft (cannot publish/activate).
pub fn Store::create_recipe_draft(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "create_recipe_draft", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let dish_code = json_str(body, "dish_code")
  let dish_name = json_str(body, "dish_name")
  if dish_code == "" || dish_name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "菜品编码和名称必填")
  }
  let site_id = json_str_or(body, "site_id", "site_hz_shanhai")
  let channel = json_str_or(body, "channel", "dine_in")
  let is_sub = json_bool(body, "is_subrecipe") || channel == "subrecipe"
  let out_milli = if has_key(body, "output_quantity_milli") {
    json_int64(body, "output_quantity_milli")
  } else {
    to_milli(json_double(body, "output_quantity", default_val=1.0))
  }
  if out_milli <= 0L {
    raise @plugin_kit.BadRequest("INVALID_OUTPUT_QTY", "配方产出量必须大于 0")
  }
  let output_unit = json_str_or(
    body,
    "output_unit",
    if is_sub { "g" } else { "portion" },
  )
  let effective_from = json_str(body, "effective_from")
  let effective_to = json_str(body, "effective_to")
  let notes = json_str(body, "notes")
  let lines = json_array(body, "lines")

  let vstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND site_id=? AND dish_code=?",
  )
  bind_str(vstmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(vstmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(vstmt, 3, site_id)
  bind_str(vstmt, 4, dish_code)
  let mut max_v = 0
  if step_row(vstmt) {
    max_v = col_int(vstmt, 0)
  }
  vstmt.finalize() catch { _ => () }
  let version_no = max_v + 1

  let id = next_id("rv")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO recipe_versions(id,workspace_id,domain_id,dish_code,dish_name,channel,is_subrecipe,version_no,revision_no,site_id,output_quantity_milli,output_unit,effective_from,effective_to,status,notes,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?,?,'draft',?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, dish_code)
  bind_str(stmt, 5, dish_name)
  bind_str(stmt, 6, channel)
  bind_bool(stmt, 7, is_sub)
  bind_int(stmt, 8, version_no)
  bind_str(stmt, 9, site_id)
  bind_int64(stmt, 10, out_milli)
  bind_str(stmt, 11, output_unit)
  bind_str(stmt, 12, effective_from)
  bind_str(stmt, 13, effective_to)
  bind_str(stmt, 14, notes)
  bind_str(stmt, 15, now)
  bind_str(stmt, 16, now)
  step_and_finalize(stmt)

  if lines.length() > 0 {
    self.insert_recipe_lines(id, lines)
  }

  // Optional menu_price shortcut
  if has_key(body, "menu_price_minor") && !actor.is_ai {
    let pm = json_int64(body, "menu_price_minor", default_val=-1L)
    if pm >= 0L {
      let mp_body : Map[String, Json] = Map([])
      mp_body["dish_code"] = Json::string(dish_code)
      mp_body["site_id"] = Json::string(site_id)
      mp_body["price_minor"] = Json::number(pm.to_double())
      mp_body["effective_on"] = Json::string(
        if effective_from != "" { effective_from } else { extract_date_part(now) },
      )
      let _ = self.upsert_menu_price(mp_body, actor, request_id~) catch {
        _ => Json::null()
      }
    }
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["dish_code"] = Json::string(dish_code)
  out["dish_name"] = Json::string(dish_name)
  out["site_id"] = Json::string(site_id)
  out["version_no"] = Json::number(version_no.to_double())
  out["status"] = Json::string("draft")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "recipe.create_draft",
    "recipe_version",
    id,
    after_version=1,
    source=if actor.is_ai { "ai_draft" } else { "ui" },
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "create_recipe_draft", payload_hash, 201, res)
  res
}

///|
/// D endpoint: create a new version based on an existing recipe version id.
pub fn Store::create_recipe_version(
  self : Store,
  base_rv_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT dish_code, dish_name, channel, is_subrecipe, site_id, output_quantity_milli, output_unit FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, base_rv_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到基准菜谱版本")
  }
  let merged : Map[String, Json] = Map([])
  for k, v in body {
    merged[k] = v
  }
  if !has_key(merged, "dish_code") {
    merged["dish_code"] = Json::string(col_str(stmt, 0))
  }
  if !has_key(merged, "dish_name") {
    merged["dish_name"] = Json::string(col_str(stmt, 1))
  }
  if !has_key(merged, "channel") {
    merged["channel"] = Json::string(col_str(stmt, 2))
  }
  if !has_key(merged, "is_subrecipe") {
    merged["is_subrecipe"] = Json::boolean(col_bool(stmt, 3))
  }
  if !has_key(merged, "site_id") {
    merged["site_id"] = Json::string(col_str(stmt, 4))
  }
  if !has_key(merged, "output_quantity_milli") && !has_key(merged, "output_quantity") {
    merged["output_quantity_milli"] = Json::number(col_int64(stmt, 5).to_double())
  }
  if !has_key(merged, "output_unit") {
    merged["output_unit"] = Json::string(col_str(stmt, 6))
  }
  stmt.finalize() catch { _ => () }
  self.create_recipe_draft(merged, actor, idem_key~, request_id~)
}

///|
/// D endpoint: validate recipe version (cycle detection, unit conversions, yield bounds, expansion cost).
pub fn Store::validate_recipe_version(
  self : Store,
  rv_id : String,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let period_id = json_str(body, "period_id")
  let effective_date = json_str(body, "effective_date")

  let stmt = prepare_stmt(
    self.conn,
    "SELECT site_id, dish_code FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, rv_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定菜谱版本")
  }
  let site_id = col_str(stmt, 0)
  let dish_code = col_str(stmt, 1)
  stmt.finalize() catch { _ => () }

  let eff_pid = if period_id != "" {
    period_id
  } else {
    let ps = prepare_stmt(
      self.conn,
      "SELECT id FROM cost_periods WHERE workspace_id=? AND domain_id=? AND site_id=? ORDER BY end_on DESC LIMIT 1",
    )
    bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
    bind_str(ps, 2, DEFAULT_DOMAIN_ID)
    bind_str(ps, 3, site_id)
    let mut pid = ""
    if step_row(ps) {
      pid = col_str(ps, 0)
    }
    ps.finalize() catch { _ => () }
    pid
  }
  let prices = if eff_pid != "" {
    self.compute_period_prices(eff_pid)
  } else {
    Map([])
  }

  let exp = self.expand_recipe_version(rv_id, prices, effective_date~)
  let menu_price = self.lookup_menu_price(
    site_id,
    dish_code,
    "tax_included",
    effective_date~,
  )
  let out : Map[String, Json] = Map([])
  out["valid"] = Json::boolean(true)
  out["period_id"] = Json::string(eff_pid)
  out["cost_card"] = exp.to_json(menu_price_minor=menu_price)
  Json::object(out)
}

///|
/// H endpoint: chef submits draft recipe for independent cost review (draft -> reviewing).
pub fn Store::submit_recipe_version(
  self : Store,
  rv_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_recipe_writer(actor, "submitFoodRecipe")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(rv_id + ":submit:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "submit_recipe", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  // Must pass structural validation (cycles, units, yields) before submit
  let _ = self.validate_recipe_version(rv_id, body)

  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, row_version FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, rv_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定菜谱版本")
  }
  let cur_status = col_str(stmt, 0)
  let cur_ver = col_int(stmt, 1)
  stmt.finalize() catch { _ => () }

  if cur_status != "draft" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE_TRANSITION",
      "仅草稿（draft）状态菜谱可送审，当前状态：\{cur_status}",
    )
  }
  let exp_ver = json_int(body, "expected_version", default_val=cur_ver)
  if exp_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "菜谱版本已更新，请刷新后重试")
  }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE recipe_versions SET status='reviewing', submitted_by=?, submitted_by_name=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=? AND row_version=? AND status='draft'",
  )
  bind_int(upd, 1, actor.userid)
  bind_str(upd, 2, actor.nickname)
  bind_str(upd, 3, @plugin_kit.now_iso())
  bind_str(upd, 4, DEFAULT_WORKSPACE_ID)
  bind_str(upd, 5, DEFAULT_DOMAIN_ID)
  bind_str(upd, 6, rv_id)
  bind_int(upd, 7, cur_ver)
  step_and_finalize(upd)
  if changes_count(self.conn) == 0 {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "并发状态冲突，请刷新后重试")
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(rv_id)
  out["status"] = Json::string("reviewing")
  out["version"] = Json::number((cur_ver + 1).to_double())
  let res = Json::object(out)

  self.write_audit(
    actor,
    "recipe.submit",
    "recipe_version",
    rv_id,
    before_version=cur_ver,
    after_version=cur_ver + 1,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "submit_recipe", payload_hash, 200, res)
  res
}

///|
/// H endpoint: independent reviewer approves or returns recipe (reviewing -> approved | draft).
pub fn Store::review_recipe_version(
  self : Store,
  rv_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(actor, "reviewFoodRecipe")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(rv_id + ":review:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "review_recipe", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let decision = json_str(body, "decision")
  let comment = json_str(body, "comment")
  if decision != "approve" && decision != "return" {
    raise @plugin_kit.BadRequest(
      "INVALID_DECISION",
      "复核结论必须为 approve 或 return",
    )
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, submitted_by, row_version, revision_no FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, rv_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定菜谱版本")
  }
  let cur_status = col_str(stmt, 0)
  let submitted_by = col_int(stmt, 1)
  let cur_ver = col_int(stmt, 2)
  let cur_rev = col_int(stmt, 3)
  stmt.finalize() catch { _ => () }

  if cur_status != "reviewing" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE_TRANSITION",
      "仅待复核（reviewing）状态菜谱可复核，当前状态：\{cur_status}",
    )
  }
  if submitted_by == actor.userid && !actor.is_admin {
    raise @plugin_kit.Forbidden("独立成本复核不允许送审人自提自审")
  }
  let exp_ver = json_int(body, "expected_version", default_val=cur_ver)
  if exp_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "菜谱版本已更新，请刷新后重试")
  }

  let next_status = if decision == "approve" { "approved" } else { "draft" }
  let next_rev = if decision == "return" { cur_rev + 1 } else { cur_rev }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE recipe_versions SET status=?, revision_no=?, reviewed_by=?, reviewed_by_name=?, review_comment=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=? AND id=? AND row_version=? AND status='reviewing'",
  )
  bind_str(upd, 1, next_status)
  bind_int(upd, 2, next_rev)
  bind_int(upd, 3, actor.userid)
  bind_str(upd, 4, actor.nickname)
  bind_str(upd, 5, comment)
  bind_str(upd, 6, @plugin_kit.now_iso())
  bind_str(upd, 7, DEFAULT_WORKSPACE_ID)
  bind_str(upd, 8, DEFAULT_DOMAIN_ID)
  bind_str(upd, 9, rv_id)
  bind_int(upd, 10, cur_ver)
  step_and_finalize(upd)
  if changes_count(self.conn) == 0 {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "并发状态冲突，请刷新后重试")
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(rv_id)
  out["status"] = Json::string(next_status)
  out["revision_no"] = Json::number(next_rev.to_double())
  out["version"] = Json::number((cur_ver + 1).to_double())
  let res = Json::object(out)

  self.write_audit(
    actor,
    "recipe.review_" + decision,
    "recipe_version",
    rv_id,
    before_version=cur_ver,
    after_version=cur_ver + 1,
    reason=comment,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "review_recipe", payload_hash, 200, res)
  res
}

///|
/// Helper: previous calendar day YYYY-MM-DD (handles month/year rollbacks cleanly).
fn prev_date(ymd : String) -> String {
  if ymd.length() < 10 {
    return ""
  }
  match @plugin_kit.parse_iso_to_ms(ymd[:10].to_owned() + "T00:00:00Z") {
    Some(ms) => @plugin_kit.format_date_utc(ms - 86_400_000L)
    None => ""
  }
}

///|
/// H endpoint: activate approved recipe version with non-overlapping effective window.
/// If a prior active version has an open-ended effective_to and starts strictly before
/// the new effective_from, it is cleanly capped to (effective_from - 1 day) and marked
/// 'superseded' so historical sales before effective_from keep referencing the prior version!
pub fn Store::activate_recipe_version(
  self : Store,
  rv_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(actor, "activateFoodRecipe")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(rv_id + ":activate:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "activate_recipe", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, site_id, dish_code, effective_from, effective_to, row_version FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, rv_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定菜谱版本")
  }
  let cur_status = col_str(stmt, 0)
  let site_id = col_str(stmt, 1)
  let dish_code = col_str(stmt, 2)
  let saved_from = col_str(stmt, 3)
  let saved_to = col_str(stmt, 4)
  let cur_ver = col_int(stmt, 5)
  stmt.finalize() catch { _ => () }

  if cur_status != "approved" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE_TRANSITION",
      "仅已批准（approved）菜谱可生效，当前状态：\{cur_status}",
    )
  }
  let eff_from = json_str_or(
    body,
    "effective_from",
    if saved_from != "" { saved_from } else { extract_date_part(@plugin_kit.now_iso()) },
  )
  let eff_to = if has_key(body, "effective_to") {
    json_str(body, "effective_to")
  } else {
    saved_to
  }
  if eff_to != "" && eff_to < eff_from {
    raise @plugin_kit.BadRequest("INVALID_DATE_WINDOW", "失效日期不能早于生效日期")
  }

  // Validate no cycle/unit error right before activation
  let _ = self.validate_recipe_version(rv_id, body)

  // Check existing active versions for same (site_id, dish_code)
  let act = prepare_stmt(
    self.conn,
    "SELECT id, effective_from, effective_to FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND site_id=? AND dish_code=? AND status='active' AND id != ?",
  )
  bind_str(act, 1, DEFAULT_WORKSPACE_ID)
  bind_str(act, 2, DEFAULT_DOMAIN_ID)
  bind_str(act, 3, site_id)
  bind_str(act, 4, dish_code)
  bind_str(act, 5, rv_id)
  let to_supersede : Array[(String, String)] = []
  let mut overlap_err = false
  while step_row(act) {
    let oid = col_str(act, 0)
    let ofrom = col_str(act, 1)
    let oto = col_str(act, 2)
    if oto == "" && ofrom < eff_from {
      let cut = prev_date(eff_from)
      to_supersede.push((oid, cut))
    } else if date_windows_overlap(eff_from, eff_to, ofrom, oto) {
      overlap_err = true
    }
  }
  act.finalize() catch { _ => () }

  if overlap_err {
    raise @plugin_kit.Conflict(
      "RECIPE_WINDOW_OVERLAP",
      "同门店同菜品（\{dish_code}）生效窗口与现有生效版本重叠，请调整生效日期",
    )
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for pair in to_supersede {
      let (oid, cut_to) = pair
      let sup = prepare_stmt(
        self.conn,
        "UPDATE recipe_versions SET status='superseded', effective_to=?, updated_at=?, row_version=row_version+1 WHERE id=?",
      )
      bind_str(sup, 1, cut_to)
      bind_str(sup, 2, now)
      bind_str(sup, 3, oid)
      step_and_finalize(sup)
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE recipe_versions SET status='active', effective_from=?, effective_to=?, updated_at=?, row_version=row_version+1 WHERE id=? AND row_version=? AND status='approved'",
    )
    bind_str(upd, 1, eff_from)
    bind_str(upd, 2, eff_to)
    bind_str(upd, 3, now)
    bind_str(upd, 4, rv_id)
    bind_int(upd, 5, cur_ver)
    step_and_finalize(upd)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "菜谱版本冲突，请刷新后重试")
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(rv_id)
  out["status"] = Json::string("active")
  out["effective_from"] = Json::string(eff_from)
  out["effective_to"] = Json::string(eff_to)
  out["version"] = Json::number((cur_ver + 1).to_double())
  let res = Json::object(out)

  self.write_audit(
    actor,
    "recipe.activate",
    "recipe_version",
    rv_id,
    before_version=cur_ver,
    after_version=cur_ver + 1,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "activate_recipe", payload_hash, 200, res)
  res
}

///|
/// D endpoint: What-If simulation for menu price, ingredient price overrides,
/// yield rate changes, and ingredient substitution. Strictly read-only (never writes ledger).
pub fn Store::simulate_food_cost(
  self : Store,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let rv_id = json_str(body, "recipe_version_id")
  if rv_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELD", "请指定 recipe_version_id")
  }
  let period_id = json_str(body, "period_id")

  let stmt = prepare_stmt(
    self.conn,
    "SELECT site_id, dish_code FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, rv_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定菜谱版本")
  }
  let site_id = col_str(stmt, 0)
  let dish_code = col_str(stmt, 1)
  stmt.finalize() catch { _ => () }

  let eff_pid = if period_id != "" {
    period_id
  } else {
    let ps = prepare_stmt(
      self.conn,
      "SELECT id FROM cost_periods WHERE workspace_id=? AND domain_id=? AND site_id=? ORDER BY end_on DESC LIMIT 1",
    )
    bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
    bind_str(ps, 2, DEFAULT_DOMAIN_ID)
    bind_str(ps, 3, site_id)
    let mut pid = ""
    if step_row(ps) {
      pid = col_str(ps, 0)
    }
    ps.finalize() catch { _ => () }
    pid
  }

  let base_prices = if eff_pid != "" {
    self.compute_period_prices(eff_pid)
  } else {
    Map([])
  }
  let base_menu_price = self.lookup_menu_price(site_id, dish_code, "tax_included")
  let base_exp = self.expand_recipe_version(rv_id, base_prices)

  // Apply simulation overrides
  let ing_map = self.load_ingredients_map()
  let price_overrides : Map[String, WeightedPrice] = Map([])
  for item in json_array(body, "price_overrides") {
    match item {
      Object(pm) => {
        let iid = json_str(pm, "ingredient_id")
        let unit_price_minor = json_int64(pm, "unit_price_minor", default_val=-1L)
        let price_unit = normalize_unit_name(json_str_or(pm, "unit", "kg"))
        if iid != "" && unit_price_minor >= 0L {
          match ing_map.get(iid) {
            Some(meta) => {
              let den_milli = self.convert_to_base_milli(
                iid,
                meta.base_unit,
                QTY_SCALE,
                price_unit,
              )
              price_overrides[iid] = {
                ingredient_id: iid,
                known: true,
                cost_num: unit_price_minor,
                qty_den_milli: den_milli,
                reason: "模拟单价",
              }
            }
            None => ()
          }
        }
      }
      _ => ()
    }
  }

  let yield_overrides : Map[String, Int64] = Map([])
  for item in json_array(body, "yield_overrides") {
    match item {
      Object(ym) => {
        let iid = json_str(ym, "ingredient_id")
        let y_scaled = if has_key(ym, "net_yield_scaled") {
          json_int64(ym, "net_yield_scaled")
        } else {
          (json_double(ym, "yield_pct") * 100.0 + 0.5).to_int64()
        }
        if iid != "" {
          yield_overrides[iid] = y_scaled
        }
      }
      _ => ()
    }
  }

  let substitutions : Map[String, String] = Map([])
  for item in json_array(body, "substitutions") {
    match item {
      Object(sm) => {
        let from_id = json_str(sm, "from_ingredient_id")
        let to_id = json_str(sm, "to_ingredient_id")
        if from_id != "" && to_id != "" {
          substitutions[from_id] = to_id
        }
      }
      _ => ()
    }
  }

  let sim_prices = if eff_pid != "" {
    self.compute_period_prices(eff_pid, price_overrides~)
  } else {
    price_overrides
  }
  let sim_menu_price = if has_key(body, "menu_price_minor") {
    json_int64(body, "menu_price_minor")
  } else {
    base_menu_price
  }
  let sim_exp = self.expand_recipe_version(
    rv_id,
    sim_prices,
    yield_overrides~,
    substitutions~,
  )

  let out : Map[String, Json] = Map([])
  out["simulation_only"] = Json::boolean(true)
  out["period_id"] = Json::string(eff_pid)
  out["baseline"] = base_exp.to_json(menu_price_minor=base_menu_price)
  out["simulated"] = sim_exp.to_json(menu_price_minor=sim_menu_price)
  out["delta_food_cost_minor"] = if base_exp.cost_known && sim_exp.cost_known {
    Json::number((sim_exp.food_cost_minor - base_exp.food_cost_minor).to_double())
  } else {
    Json::null()
  }
  out["delta_total_cost_minor"] = if base_exp.cost_known && sim_exp.cost_known {
    Json::number((sim_exp.total_cost_minor - base_exp.total_cost_minor).to_double())
  } else {
    Json::null()
  }
  let base_rate = calc_food_cost_rate_bps(
    base_exp.food_cost_minor,
    base_menu_price,
    base_exp.cost_known,
  )
  let sim_rate = calc_food_cost_rate_bps(
    sim_exp.food_cost_minor,
    sim_menu_price,
    sim_exp.cost_known,
  )
  out["delta_rate_bps"] = if base_rate >= 0L && sim_rate >= 0L {
    Json::number((sim_rate - base_rate).to_double())
  } else {
    Json::null()
  }
  Json::object(out)
}
