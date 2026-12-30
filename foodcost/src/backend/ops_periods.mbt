///|
/// Cost periods, receipts, quantity flows, stock counts, known uses, POS sales
/// preview/import, dish mappings, variance calculation/review, concurrent-safe
/// period close & snapshot freezing, post-close adjustments, metrics, and C5
/// common import/export/file/audit/settings/templates/drafts operations.
fn Store::require_period_writable(
  self : Store,
  period_id : String,
) -> (String, String, String, String, Int32) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT site_id, start_on, end_on, status, row_version FROM cost_periods WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, period_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定成本期间")
  }
  let res = (
    col_str(stmt, 0),
    col_str(stmt, 1),
    col_str(stmt, 2),
    col_str(stmt, 3),
    col_int(stmt, 4),
  )
  stmt.finalize() catch { _ => () }
  if res.3 == "closed" {
    raise @plugin_kit.Conflict(
      "PERIOD_CLOSED",
      "该成本期间已结账冻结，严禁直接修改或覆盖；请使用调整期补录（adjustClosedFoodPeriod）",
    )
  }
  res
}

///|
pub fn Store::list_cost_periods(
  self : Store,
  site_id~ : String = "",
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

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, site_id, name, start_on, end_on, currency, cost_basis, freight_included, status, submitted_by, submitted_by_name, closed_by, closed_by_name, closed_at, exception_disclosed, exception_note, row_version, updated_at FROM cost_periods WHERE workspace_id=? AND domain_id=? ORDER BY end_on DESC, site_id ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let sid = col_str(stmt, 1)
    if site_id != "" && site_id != "all" && sid != site_id {
      continue
    }
    let id = col_str(stmt, 0)
    let st = col_str(stmt, 8)
    let allowed : Array[Json] = [Json::string("calculate")]
    if st == "open" || st == "reconciling" {
      allowed.push(Json::string("record_stock_count"))
      allowed.push(Json::string("import_receipts"))
      allowed.push(Json::string("record_known_use"))
      allowed.push(Json::string("submit_review"))
    } else if st == "reviewing" {
      allowed.push(Json::string("close"))
    } else if st == "closed" {
      allowed.push(Json::string("adjust"))
    }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(id)
    m["site_id"] = Json::string(sid)
    m["site_name"] = Json::string(site_names.get(sid).unwrap_or(sid))
    m["name"] = Json::string(col_str(stmt, 2))
    m["start_on"] = Json::string(col_str(stmt, 3))
    m["end_on"] = Json::string(col_str(stmt, 4))
    m["currency"] = Json::string(col_str(stmt, 5))
    m["cost_basis"] = Json::string(col_str(stmt, 6))
    m["freight_included"] = Json::boolean(col_bool(stmt, 7))
    m["status"] = Json::string(st)
    m["submitted_by"] = Json::number(col_int(stmt, 9).to_double())
    m["submitted_by_name"] = Json::string(col_str(stmt, 10))
    m["closed_by"] = Json::number(col_int(stmt, 11).to_double())
    m["closed_by_name"] = Json::string(col_str(stmt, 12))
    m["closed_at"] = Json::string(col_str(stmt, 13))
    m["exception_disclosed"] = Json::boolean(col_bool(stmt, 14))
    m["exception_note"] = Json::string(col_str(stmt, 15))
    m["version"] = Json::number(col_int(stmt, 16).to_double())
    m["updated_at"] = Json::string(col_str(stmt, 17))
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
pub fn Store::open_cost_period(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "openFoodCostPeriod")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "open_period", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let site_id = json_str_or(body, "site_id", "site_hz_shanhai")
  let start_on = json_str(body, "start_on")
  let end_on = json_str(body, "end_on")
  if start_on == "" || end_on == "" || end_on < start_on {
    raise @plugin_kit.BadRequest(
      "INVALID_DATE_RANGE",
      "期间起止日期必填且结束日期不得早于开始日期",
    )
  }
  let currency = json_str_or(body, "currency", "CNY")
  let cost_basis = json_str_or(body, "cost_basis", "tax_included")
  if cost_basis != "tax_included" && cost_basis != "tax_excluded" {
    raise @plugin_kit.BadRequest(
      "INVALID_COST_BASIS",
      "成本口径仅支持 tax_included 或 tax_excluded",
    )
  }
  let freight_included = json_bool(body, "freight_included", default_val=true)
  let name = json_str_or(body, "name", "\{start_on} ~ \{end_on}")

  // Verify site exists
  let s_chk = prepare_stmt(
    self.conn,
    "SELECT id FROM sites WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(s_chk, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s_chk, 2, DEFAULT_DOMAIN_ID)
  bind_str(s_chk, 3, site_id)
  if !step_row(s_chk) {
    s_chk.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定门店")
  }
  s_chk.finalize() catch { _ => () }

  let id = next_id("per")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO cost_periods(id,workspace_id,domain_id,site_id,name,start_on,end_on,currency,cost_basis,freight_included,status,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,'open',?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, site_id)
  bind_str(stmt, 5, name)
  bind_str(stmt, 6, start_on)
  bind_str(stmt, 7, end_on)
  bind_str(stmt, 8, currency)
  bind_str(stmt, 9, cost_basis)
  bind_bool(stmt, 10, freight_included)
  bind_str(stmt, 11, now)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["site_id"] = Json::string(site_id)
  out["name"] = Json::string(name)
  out["start_on"] = Json::string(start_on)
  out["end_on"] = Json::string(end_on)
  out["currency"] = Json::string(currency)
  out["cost_basis"] = Json::string(cost_basis)
  out["status"] = Json::string("open")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "period.open",
    "cost_period",
    id,
    after_version=1,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "open_period", payload_hash, 201, res)
  res
}

///|
pub fn Store::import_receipt_costs(
  self : Store,
  period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "importFoodCostReceipts")
  let (_, start_on, _, _, _) = self.require_period_writable(period_id)
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(period_id + ":receipts:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "import_receipts", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let ing_map = self.load_ingredients_map()
  let rows = json_array(body, "items")
  let effective_rows = if rows.length() > 0 {
    rows
  } else {
    [Json::object(body)]
  }
  let mut inserted = 0
  let mut skipped = 0
  let now = @plugin_kit.now_iso()

  for item in effective_rows {
    match item {
      Object(rm) => {
        let ing_id = json_str(rm, "ingredient_id")
        let meta = match ing_map.get(ing_id) {
          Some(m) => m
          None =>
            raise @plugin_kit.BadRequest("INGREDIENT_NOT_FOUND", "原料不存在：\{ing_id}")
        }
        let unit = normalize_unit_name(json_str_or(rm, "unit", meta.base_unit))
        let raw_milli = if has_key(rm, "quantity_milli") {
          json_int64(rm, "quantity_milli")
        } else {
          to_milli(json_double(rm, "quantity"))
        }
        if raw_milli <= 0L {
          raise @plugin_kit.BadRequest("INVALID_QUANTITY", "收货数量必须大于 0")
        }
        let received_on = json_str_or(rm, "received_on", start_on)
        let base_milli = self.convert_to_base_milli(
          ing_id,
          meta.base_unit,
          raw_milli,
          unit,
          effective_date=received_on,
        )
        let cost_minor = json_int64(rm, "cost_minor", default_val=-1L)
        if cost_minor < 0L {
          raise @plugin_kit.BadRequest("INVALID_COST", "收货成本（分）必填且不可为负")
        }
        let freight_minor = json_int64(rm, "freight_minor")
        let tax_basis = json_str_or(rm, "tax_basis", "tax_included")
        let source_system = json_str_or(rm, "source_system", "manual")
        let source_key = json_str_or(rm, "source_key", next_id("rc_src"))
        let note = json_str(rm, "note")

        let stmt = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO receipt_costs(id,workspace_id,domain_id,period_id,ingredient_id,quantity_milli,unit,cost_minor,tax_basis,freight_minor,source_system,source_key,received_on,note,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
        )
        bind_str(stmt, 1, next_id("rc"))
        bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
        bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
        bind_str(stmt, 4, period_id)
        bind_str(stmt, 5, ing_id)
        bind_int64(stmt, 6, base_milli)
        bind_str(stmt, 7, meta.base_unit)
        bind_int64(stmt, 8, cost_minor)
        bind_str(stmt, 9, tax_basis)
        bind_int64(stmt, 10, freight_minor)
        bind_str(stmt, 11, source_system)
        bind_str(stmt, 12, source_key)
        bind_str(stmt, 13, received_on)
        bind_str(stmt, 14, note)
        bind_str(stmt, 15, now)
        bind_str(stmt, 16, now)
        step_and_finalize(stmt)
        if changes_count(self.conn) > 0 {
          inserted = inserted + 1
        } else {
          skipped = skipped + 1
        }
      }
      _ => ()
    }
  }

  let out : Map[String, Json] = Map([])
  out["period_id"] = Json::string(period_id)
  out["inserted"] = Json::number(inserted.to_double())
  out["skipped_duplicates"] = Json::number(skipped.to_double())
  let res = Json::object(out)
  self.write_audit(actor, "period.import_receipts", "cost_period", period_id, request_id~, detail=res)
  self.save_idempotency(idem_key, "import_receipts", payload_hash, 201, res)
  res
}

///|
pub fn Store::record_quantity_flow(
  self : Store,
  period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "recordFoodQuantityFlow")
  let (_, start_on, _, _, _) = self.require_period_writable(period_id)
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(period_id + ":flow:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "record_flow", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let ing_map = self.load_ingredients_map()
  let ing_id = json_str(body, "ingredient_id")
  let meta = match ing_map.get(ing_id) {
    Some(m) => m
    None =>
      raise @plugin_kit.BadRequest("INGREDIENT_NOT_FOUND", "原料不存在：\{ing_id}")
  }
  let kind = json_str(body, "kind")
  if kind != "transfer_in" && kind != "transfer_out" && kind != "purchase_return" {
    raise @plugin_kit.BadRequest(
      "INVALID_FLOW_KIND",
      "数量流向类型仅支持 transfer_in / transfer_out / purchase_return",
    )
  }
  let unit = normalize_unit_name(json_str_or(body, "unit", meta.base_unit))
  let raw_milli = if has_key(body, "quantity_milli") {
    json_int64(body, "quantity_milli")
  } else {
    to_milli(json_double(body, "quantity"))
  }
  if raw_milli <= 0L {
    raise @plugin_kit.BadRequest("INVALID_QUANTITY", "流向数量必须大于 0")
  }
  let occurred_on = json_str_or(body, "occurred_on", start_on)
  let base_milli = self.convert_to_base_milli(
    ing_id,
    meta.base_unit,
    raw_milli,
    unit,
    effective_date=occurred_on,
  )
  let cost_minor = json_int64(body, "cost_minor")
  let source_system = json_str_or(body, "source_system", "manual")
  let source_key = json_str_or(body, "source_key", next_id("fl_src"))
  let note = json_str(body, "note")
  let id = next_id("qf")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO quantity_flows(id,workspace_id,domain_id,period_id,ingredient_id,kind,quantity_milli,unit,cost_minor,source_system,source_key,occurred_on,note,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, period_id)
  bind_str(stmt, 5, ing_id)
  bind_str(stmt, 6, kind)
  bind_int64(stmt, 7, base_milli)
  bind_str(stmt, 8, meta.base_unit)
  bind_int64(stmt, 9, cost_minor)
  bind_str(stmt, 10, source_system)
  bind_str(stmt, 11, source_key)
  bind_str(stmt, 12, occurred_on)
  bind_str(stmt, 13, note)
  bind_str(stmt, 14, now)
  bind_str(stmt, 15, now)
  step_and_finalize(stmt)
  let deduped = changes_count(self.conn) == 0

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["period_id"] = Json::string(period_id)
  out["ingredient_id"] = Json::string(ing_id)
  out["kind"] = Json::string(kind)
  out["quantity_base"] = Json::number(from_milli(base_milli))
  out["base_unit"] = Json::string(meta.base_unit)
  out["deduplicated"] = Json::boolean(deduped)
  let res = Json::object(out)
  self.write_audit(actor, "period.record_flow", "quantity_flow", id, request_id~, detail=res)
  self.save_idempotency(idem_key, "record_flow", payload_hash, 201, res)
  res
}

///|
pub fn Store::record_stock_count(
  self : Store,
  period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "recordFoodStockCount")
  let (_, start_on, end_on, status, _) = self.require_period_writable(period_id)
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(period_id + ":stock:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "record_stock", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let ing_map = self.load_ingredients_map()
  let ing_id = json_str(body, "ingredient_id")
  let meta = match ing_map.get(ing_id) {
    Some(m) => m
    None =>
      raise @plugin_kit.BadRequest("INGREDIENT_NOT_FOUND", "原料不存在：\{ing_id}")
  }
  let kind = json_str_or(body, "kind", "closing")
  if kind != "opening" && kind != "closing" {
    raise @plugin_kit.BadRequest("INVALID_STOCK_KIND", "盘点类型仅支持 opening 或 closing")
  }
  let unit = normalize_unit_name(json_str_or(body, "unit", meta.base_unit))
  let raw_milli = if has_key(body, "quantity_milli") {
    json_int64(body, "quantity_milli")
  } else {
    to_milli(json_double(body, "quantity"))
  }
  if raw_milli < 0L {
    raise @plugin_kit.BadRequest("INVALID_QUANTITY", "盘点数量不可为负")
  }
  let eff_date = if kind == "opening" { start_on } else { end_on }
  let base_milli = self.convert_to_base_milli(
    ing_id,
    meta.base_unit,
    raw_milli,
    unit,
    effective_date=eff_date,
  )
  let cost_minor = if has_key(body, "cost_minor") {
    json_int64(body, "cost_minor")
  } else {
    -1L
  }
  let note = json_str(body, "note")
  let now = @plugin_kit.now_iso()
  let id = next_id("ss")

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO stock_snapshots(id,workspace_id,domain_id,period_id,kind,ingredient_id,quantity_milli,unit,cost_minor,counted_by,counted_by_name,note,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(workspace_id,domain_id,period_id,kind,ingredient_id) DO UPDATE SET quantity_milli=excluded.quantity_milli, cost_minor=CASE WHEN excluded.cost_minor >= 0 THEN excluded.cost_minor ELSE stock_snapshots.cost_minor END, counted_by=excluded.counted_by, counted_by_name=excluded.counted_by_name, note=excluded.note, updated_at=excluded.updated_at, row_version=row_version+1",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, period_id)
  bind_str(stmt, 5, kind)
  bind_str(stmt, 6, ing_id)
  bind_int64(stmt, 7, base_milli)
  bind_str(stmt, 8, meta.base_unit)
  bind_int64(stmt, 9, cost_minor)
  bind_int(stmt, 10, actor.userid)
  bind_str(stmt, 11, actor.nickname)
  bind_str(stmt, 12, note)
  bind_str(stmt, 13, now)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  // Move open period into reconciling automatically when closing count is recorded
  if status == "open" && kind == "closing" {
    let up = prepare_stmt(
      self.conn,
      "UPDATE cost_periods SET status='reconciling', updated_at=?, row_version=row_version+1 WHERE id=? AND status='open'",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, period_id)
    step_and_finalize(up)
  }

  let out : Map[String, Json] = Map([])
  out["period_id"] = Json::string(period_id)
  out["kind"] = Json::string(kind)
  out["ingredient_id"] = Json::string(ing_id)
  out["quantity_base"] = Json::number(from_milli(base_milli))
  out["base_unit"] = Json::string(meta.base_unit)
  out["cost_minor"] = if cost_minor >= 0L {
    Json::number(cost_minor.to_double())
  } else {
    Json::null()
  }
  let res = Json::object(out)
  self.write_audit(actor, "period.stock_count", "cost_period", period_id, request_id~, detail=res)
  self.save_idempotency(idem_key, "record_stock", payload_hash, 200, res)
  res
}

///|
pub fn Store::record_known_use(
  self : Store,
  period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_recipe_writer(actor, "recordKnownFoodUse")
  let (_, start_on, _, _, _) = self.require_period_writable(period_id)
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(period_id + ":known_use:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "record_known_use", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let ing_map = self.load_ingredients_map()
  let ing_id = json_str(body, "ingredient_id")
  let meta = match ing_map.get(ing_id) {
    Some(m) => m
    None =>
      raise @plugin_kit.BadRequest("INGREDIENT_NOT_FOUND", "原料不存在：\{ing_id}")
  }
  let kind = json_str_or(body, "kind", "waste")
  if kind != "waste" &&
    kind != "staff_meal" &&
    kind != "tasting" &&
    kind != "promo_sample" {
    raise @plugin_kit.BadRequest(
      "INVALID_USE_KIND",
      "已知用途类型仅支持 waste / staff_meal / tasting / promo_sample",
    )
  }
  let unit = normalize_unit_name(json_str_or(body, "unit", meta.base_unit))
  let raw_milli = if has_key(body, "quantity_milli") {
    json_int64(body, "quantity_milli")
  } else {
    to_milli(json_double(body, "quantity"))
  }
  if raw_milli <= 0L {
    raise @plugin_kit.BadRequest("INVALID_QUANTITY", "已知用途数量必须大于 0")
  }
  let occurred_on = json_str_or(body, "occurred_on", start_on)
  let base_milli = self.convert_to_base_milli(
    ing_id,
    meta.base_unit,
    raw_milli,
    unit,
    effective_date=occurred_on,
  )
  let reason = json_str(body, "reason")
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "登记报损/员工餐必须填写原因说明")
  }
  let evidence_id = json_str(body, "evidence_id")
  let id = next_id("ku")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO known_uses(id,workspace_id,domain_id,period_id,ingredient_id,kind,quantity_milli,unit,reason,evidence_id,occurred_on,recorded_by,recorded_by_name,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, period_id)
  bind_str(stmt, 5, ing_id)
  bind_str(stmt, 6, kind)
  bind_int64(stmt, 7, base_milli)
  bind_str(stmt, 8, meta.base_unit)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, evidence_id)
  bind_str(stmt, 11, occurred_on)
  bind_int(stmt, 12, actor.userid)
  bind_str(stmt, 13, actor.nickname)
  bind_str(stmt, 14, now)
  bind_str(stmt, 15, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["period_id"] = Json::string(period_id)
  out["ingredient_id"] = Json::string(ing_id)
  out["kind"] = Json::string(kind)
  out["quantity_base"] = Json::number(from_milli(base_milli))
  out["base_unit"] = Json::string(meta.base_unit)
  out["reason"] = Json::string(reason)
  out["evidence_id"] = Json::string(evidence_id)
  let res = Json::object(out)
  self.write_audit(actor, "period.known_use", "known_use", id, request_id~, detail=res)
  self.save_idempotency(idem_key, "record_known_use", payload_hash, 201, res)
  res
}

///|
pub fn Store::list_known_uses(
  self : Store,
  period_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let ing_map = self.load_ingredients_map()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, ingredient_id, kind, quantity_milli, unit, reason, evidence_id, occurred_on, recorded_by_name, created_at FROM known_uses WHERE workspace_id=? AND domain_id=? AND period_id=? ORDER BY occurred_on DESC, created_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, period_id)
  let items : Array[Json] = []
  while step_row(stmt) {
    let iid = col_str(stmt, 1)
    let meta = ing_map.get(iid)
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["ingredient_id"] = Json::string(iid)
    m["ingredient_code"] = Json::string(match meta { Some(x) => x.code; None => "" })
    m["ingredient_name"] = Json::string(match meta { Some(x) => x.name; None => iid })
    m["kind"] = Json::string(col_str(stmt, 2))
    m["quantity"] = Json::number(from_milli(col_int64(stmt, 3)))
    m["unit"] = Json::string(col_str(stmt, 4))
    m["reason"] = Json::string(col_str(stmt, 5))
    m["evidence_id"] = Json::string(col_str(stmt, 6))
    m["occurred_on"] = Json::string(col_str(stmt, 7))
    m["recorded_by_name"] = Json::string(col_str(stmt, 8))
    m["created_at"] = Json::string(col_str(stmt, 9))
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
/// Resolve a POS source_dish_code on a given business_date for a site:
/// 1) Check dish_mappings (site-specific first, then global) valid on business_date.
/// 2) Fallback: source_dish_code itself if it matches a recipe_version.dish_code.
/// 3) Find active or superseded recipe_version covering business_date (effective_from <= d <= effective_to).
fn Store::resolve_sale_recipe(
  self : Store,
  site_id : String,
  source_dish_code : String,
  business_date : String,
) -> (String, String, Int64, String) raise @plugin_kit.ApiFail {
  let mut mapped_dish = ""
  let mut mult_milli = QTY_SCALE

  let dm = prepare_stmt(
    self.conn,
    "SELECT dish_code, multiplier_milli, valid_from, valid_to, site_id FROM dish_mappings WHERE workspace_id=? AND domain_id=? AND source_code=? AND (site_id=? OR site_id='') ORDER BY CASE WHEN site_id=? THEN 0 ELSE 1 END, valid_from DESC",
  )
  bind_str(dm, 1, DEFAULT_WORKSPACE_ID)
  bind_str(dm, 2, DEFAULT_DOMAIN_ID)
  bind_str(dm, 3, source_dish_code)
  bind_str(dm, 4, site_id)
  bind_str(dm, 5, site_id)
  while step_row(dm) {
    if date_in_window(business_date, col_str(dm, 2), col_str(dm, 3)) {
      mapped_dish = col_str(dm, 0)
      mult_milli = col_int64(dm, 1)
      break
    }
  }
  dm.finalize() catch { _ => () }

  let target_dish = if mapped_dish != "" { mapped_dish } else { source_dish_code }

  // Find recipe version covering business_date (active or superseded versions preserve historical validity!)
  let rv = prepare_stmt(
    self.conn,
    "SELECT id, effective_from, effective_to, status FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND site_id=? AND dish_code=? AND status IN ('active','superseded') ORDER BY version_no DESC",
  )
  bind_str(rv, 1, DEFAULT_WORKSPACE_ID)
  bind_str(rv, 2, DEFAULT_DOMAIN_ID)
  bind_str(rv, 3, site_id)
  bind_str(rv, 4, target_dish)
  let mut found_rv = ""
  while step_row(rv) {
    let rid = col_str(rv, 0)
    let rf = col_str(rv, 1)
    let rt = col_str(rv, 2)
    if date_in_window(business_date, rf, rt) {
      found_rv = rid
      break
    }
  }
  rv.finalize() catch { _ => () }

  if found_rv == "" {
    return (
      mapped_dish,
      "",
      mult_milli,
      "未找到菜码「\{source_dish_code}」在 \{business_date} 生效的菜谱版本（需配置菜品映射或生效菜谱）",
    )
  }
  (target_dish, found_rv, mult_milli, "")
}

///|
pub fn Store::configure_dish_mapping(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "configureDishMapping")
  let site_id = json_str(body, "site_id")
  let source_code = json_str(body, "source_code")
  let source_name = json_str(body, "source_name")
  let dish_code = json_str(body, "dish_code")
  let mult_milli = if has_key(body, "multiplier_milli") {
    json_int64(body, "multiplier_milli")
  } else {
    to_milli(json_double(body, "multiplier", default_val=1.0))
  }
  let valid_from = json_str(body, "valid_from")
  let valid_to = json_str(body, "valid_to")
  if source_code == "" || dish_code == "" || mult_milli <= 0L {
    raise @plugin_kit.BadRequest(
      "INVALID_MAPPING",
      "POS 来源菜码、标准菜品编码与份数乘数必填且大于 0",
    )
  }
  if valid_from != "" && valid_to != "" && valid_to < valid_from {
    raise @plugin_kit.BadRequest("INVALID_DATE_WINDOW", "映射失效日期不能早于生效日期")
  }

  let id = next_id("dm")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO dish_mappings(id,workspace_id,domain_id,site_id,source_code,source_name,dish_code,multiplier_milli,valid_from,valid_to,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, site_id)
  bind_str(stmt, 5, source_code)
  bind_str(stmt, 6, source_name)
  bind_str(stmt, 7, dish_code)
  bind_int64(stmt, 8, mult_milli)
  bind_str(stmt, 9, valid_from)
  bind_str(stmt, 10, valid_to)
  bind_str(stmt, 11, now)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  // Re-evaluate any currently blocked sales_rows matching this source_code
  let bs = prepare_stmt(
    self.conn,
    "SELECT id, site_id, business_date, quantity_milli, prepared_quantity_milli FROM sales_rows WHERE workspace_id=? AND domain_id=? AND source_dish_code=? AND status='blocked'",
  )
  bind_str(bs, 1, DEFAULT_WORKSPACE_ID)
  bind_str(bs, 2, DEFAULT_DOMAIN_ID)
  bind_str(bs, 3, source_code)
  let to_unblock : Array[(String, String, String)] = []
  while step_row(bs) {
    let sid_row = col_str(bs, 1)
    if site_id == "" || site_id == sid_row {
      to_unblock.push((col_str(bs, 0), sid_row, col_str(bs, 2)))
    }
  }
  bs.finalize() catch { _ => () }

  let mut unblocked_count = 0
  for item in to_unblock {
    let (row_id, row_site, row_bdate) = item
    let (resolved_dish, rv_id, _, err) = self.resolve_sale_recipe(
      row_site,
      source_code,
      row_bdate,
    )
    if err == "" && rv_id != "" {
      let up = prepare_stmt(
        self.conn,
        "UPDATE sales_rows SET dish_code=?, recipe_version_id=?, status='included', block_reason='', updated_at=?, row_version=row_version+1 WHERE id=?",
      )
      bind_str(up, 1, resolved_dish)
      bind_str(up, 2, rv_id)
      bind_str(up, 3, now)
      bind_str(up, 4, row_id)
      step_and_finalize(up)
      unblocked_count = unblocked_count + 1
    }
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["source_code"] = Json::string(source_code)
  out["dish_code"] = Json::string(dish_code)
  out["unblocked_sales_rows"] = Json::number(unblocked_count.to_double())
  let res = Json::object(out)
  self.write_audit(actor, "dish_mapping.configure", "dish_mapping", id, request_id~, detail=res)
  res
}

///|
pub fn Store::list_dish_mappings(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, site_id, source_code, source_name, dish_code, multiplier_milli, valid_from, valid_to FROM dish_mappings WHERE workspace_id=? AND domain_id=? ORDER BY source_code ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["site_id"] = Json::string(col_str(stmt, 1))
    m["source_code"] = Json::string(col_str(stmt, 2))
    m["source_name"] = Json::string(col_str(stmt, 3))
    m["dish_code"] = Json::string(col_str(stmt, 4))
    m["multiplier"] = Json::number(from_milli(col_int64(stmt, 5)))
    m["valid_from"] = Json::string(col_str(stmt, 6))
    m["valid_to"] = Json::string(col_str(stmt, 7))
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
/// Parse sales items either from `rows` JSON array or `csv_text` string.
fn parse_sales_payload_rows(body : Map[String, Json]) -> Array[Map[String, Json]] {
  let arr = json_array(body, "rows")
  if arr.length() > 0 {
    let out : Array[Map[String, Json]] = []
    for item in arr {
      match item {
        Object(m) => out.push(m)
        _ => ()
      }
    }
    return out
  }
  let csv = json_str(body, "csv_text")
  if csv == "" {
    return []
  }
  let lines = split_csv_lines(csv)
  if lines.length() <= 1 {
    return []
  }
  let headers = parse_csv_line(lines[0])
  let out : Array[Map[String, Json]] = []
  let mut i = 1
  while i < lines.length() {
    let cols = parse_csv_line(lines[i])
    let row : Map[String, Json] = Map([])
    let mut c = 0
    while c < headers.length() && c < cols.length() {
      row[headers[c].to_lower()] = Json::string(cols[c])
      c = c + 1
    }
    out.push(row)
    i = i + 1
  }
  out
}

///|
/// Evaluate a single sales row for preview or commit:
/// - refund_after_prep: prepared_quantity stays > 0 (still consumes ingredients!)
/// - cancel_before_prep: prepared_quantity is 0 (does NOT consume ingredients!)
/// - complimentary: prepared_quantity = quantity (consumes ingredients)
/// - duplicate source_key: flagged duplicate, never double-counted
/// - unknown dish code: status = 'blocked' (never silently zeroed)
fn Store::evaluate_sales_row(
  self : Store,
  site_id : String,
  source_system : String,
  row : Map[String, Json],
) -> (String, String, String, String, String, String, String, Int64, Int64, Int64, String, String, String, Bool) raise @plugin_kit.ApiFail {
  let source_key = json_str(row, "source_key")
  let occurred_at = json_str_or(row, "occurred_at", @plugin_kit.now_iso())
  let bdate = extract_date_part(occurred_at)
  let source_dish_code = json_str_or(
    row,
    "source_dish_code",
    json_str(row, "dish_code"),
  )
  let source_dish_name = json_str(row, "source_dish_name")
  let channel = json_str_or(row, "channel", "dine_in")
  let order_kind = json_str_or(row, "order_kind", "normal")
  let qty_milli = if has_key(row, "quantity_milli") {
    json_int64(row, "quantity_milli")
  } else {
    to_milli(json_double(row, "quantity", default_val=1.0))
  }
  let raw_prep_milli = if order_kind == "cancel_before_prep" {
    0L
  } else if order_kind == "refund_after_prep" {
    if has_key(row, "prepared_quantity_milli") {
      json_int64(row, "prepared_quantity_milli")
    } else if has_key(row, "prepared_quantity") {
      to_milli(json_double(row, "prepared_quantity"))
    } else {
      qty_milli
    }
  } else if has_key(row, "prepared_quantity_milli") {
    json_int64(row, "prepared_quantity_milli")
  } else if has_key(row, "prepared_quantity") {
    to_milli(json_double(row, "prepared_quantity"))
  } else {
    qty_milli
  }
  let unit_price_minor = if has_key(row, "unit_price_minor") {
    json_int64(row, "unit_price_minor")
  } else if has_key(row, "unit_price_yuan") {
    (json_double(row, "unit_price_yuan") * 100.0 + 0.5).to_int64()
  } else {
    0L
  }

  // Check duplicate in DB
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM sales_rows WHERE workspace_id=? AND domain_id=? AND site_id=? AND source_system=? AND source_key=?",
  )
  bind_str(dup, 1, DEFAULT_WORKSPACE_ID)
  bind_str(dup, 2, DEFAULT_DOMAIN_ID)
  bind_str(dup, 3, site_id)
  bind_str(dup, 4, source_system)
  bind_str(dup, 5, source_key)
  let is_dup = source_key != "" && step_row(dup)
  dup.finalize() catch { _ => () }

  let (dish_code, rv_id, mult_milli, err) = self.resolve_sale_recipe(
    site_id,
    source_dish_code,
    bdate,
  )
  let scaled_prep = Rational::from_int64(raw_prep_milli, 1L)
    .mul_ratio(mult_milli, QTY_SCALE)
    .round_to_int64()
  let status = if err != "" { "blocked" } else { "included" }

  (
    source_key,
    occurred_at,
    bdate,
    source_dish_code,
    source_dish_name,
    dish_code,
    channel,
    qty_milli,
    scaled_prep,
    unit_price_minor,
    order_kind,
    rv_id,
    status,
    is_dup,
  )
}

///|
/// D endpoint: preview POS sales import (mapping, prepared vs cancelled/refunded semantics, dedup).
pub fn Store::preview_sales_import(
  self : Store,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let site_id = json_str_or(body, "site_id", "site_hz_shanhai")
  let source_system = json_str_or(body, "source_system", "pos_csv")
  let rows = parse_sales_payload_rows(body)
  let seen_keys : Map[String, Bool] = Map([])
  let preview_rows : Array[Json] = []
  let mut included_cnt = 0
  let mut blocked_cnt = 0
  let mut dup_cnt = 0

  for row in rows {
    let (
      skey,
      occ,
      bdate,
      src_code,
      src_name,
      dish_code,
      channel,
      qty_m,
      prep_m,
      uprice,
      okind,
      rv_id,
      st,
      db_dup,
    ) = self.evaluate_sales_row(site_id, source_system, row)
    let is_dup = db_dup || (skey != "" && seen_keys.contains(skey))
    if skey != "" {
      seen_keys[skey] = true
    }
    if is_dup {
      dup_cnt = dup_cnt + 1
    } else if st == "blocked" {
      blocked_cnt = blocked_cnt + 1
    } else {
      included_cnt = included_cnt + 1
    }

    let rm : Map[String, Json] = Map([])
    rm["source_key"] = Json::string(skey)
    rm["occurred_at"] = Json::string(occ)
    rm["business_date"] = Json::string(bdate)
    rm["source_dish_code"] = Json::string(src_code)
    rm["source_dish_name"] = Json::string(src_name)
    rm["mapped_dish_code"] = Json::string(dish_code)
    rm["recipe_version_id"] = Json::string(rv_id)
    rm["channel"] = Json::string(channel)
    rm["order_kind"] = Json::string(okind)
    rm["quantity"] = Json::number(from_milli(qty_m))
    rm["prepared_quantity"] = Json::number(from_milli(prep_m))
    rm["consumes_ingredients"] = Json::boolean(prep_m > 0L && !is_dup)
    rm["unit_price_minor"] = Json::number(uprice.to_double())
    rm["status"] = Json::string(if is_dup { "duplicate" } else { st })
    preview_rows.push(Json::object(rm))
  }

  let out : Map[String, Json] = Map([])
  out["site_id"] = Json::string(site_id)
  out["total_rows"] = Json::number(rows.length().to_double())
  out["included_rows"] = Json::number(included_cnt.to_double())
  out["blocked_rows"] = Json::number(blocked_cnt.to_double())
  out["duplicate_rows"] = Json::number(dup_cnt.to_double())
  out["rows"] = Json::array(preview_rows)
  Json::object(out)
}

///|
/// H endpoint: commit POS sales rows with source_key dedup & active recipe version freezing.
pub fn Store::import_sales(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "importFoodSales")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode("import_sales:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "import_sales", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let site_id = json_str_or(body, "site_id", "site_hz_shanhai")
  let period_id = json_str(body, "period_id")
  if period_id != "" {
    let _ = self.require_period_writable(period_id)
  }
  let source_system = json_str_or(body, "source_system", "pos_csv")
  let rows = parse_sales_payload_rows(body)
  let now = @plugin_kit.now_iso()

  let mut inserted_included = 0
  let mut inserted_blocked = 0
  let mut skipped_duplicates = 0
  let created_ids : Array[Json] = []

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for row in rows {
      let (
        raw_skey,
        occ,
        bdate,
        src_code,
        src_name,
        dish_code,
        channel,
        qty_m,
        prep_m,
        uprice,
        okind,
        rv_id,
        st,
        is_dup,
      ) = self.evaluate_sales_row(site_id, source_system, row)
      let skey = if raw_skey != "" { raw_skey } else { next_id("pos") }
      if is_dup {
        skipped_duplicates = skipped_duplicates + 1
        continue
      }
      let block_reason = if st == "blocked" {
        "未找到菜码「\{src_code}」在 \{bdate} 的有效菜谱版本"
      } else {
        ""
      }
      let id = next_id("sr")
      let stmt = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO sales_rows(id,workspace_id,domain_id,site_id,period_id,source_system,source_key,occurred_at,business_date,source_dish_code,source_dish_name,dish_code,channel,order_kind,quantity_milli,prepared_quantity_milli,unit_price_minor,recipe_version_id,status,block_reason,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
      )
      bind_str(stmt, 1, id)
      bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
      bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
      bind_str(stmt, 4, site_id)
      bind_str(stmt, 5, period_id)
      bind_str(stmt, 6, source_system)
      bind_str(stmt, 7, skey)
      bind_str(stmt, 8, occ)
      bind_str(stmt, 9, bdate)
      bind_str(stmt, 10, src_code)
      bind_str(stmt, 11, src_name)
      bind_str(stmt, 12, dish_code)
      bind_str(stmt, 13, channel)
      bind_str(stmt, 14, okind)
      bind_int64(stmt, 15, qty_m)
      bind_int64(stmt, 16, prep_m)
      bind_int64(stmt, 17, uprice)
      bind_str(stmt, 18, rv_id)
      bind_str(stmt, 19, st)
      bind_str(stmt, 20, block_reason)
      bind_str(stmt, 21, now)
      bind_str(stmt, 22, now)
      step_and_finalize(stmt)

      if changes_count(self.conn) == 0 {
        skipped_duplicates = skipped_duplicates + 1
      } else {
        created_ids.push(Json::string(id))
        if st == "blocked" {
          inserted_blocked = inserted_blocked + 1
        } else {
          inserted_included = inserted_included + 1
        }
      }
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let out : Map[String, Json] = Map([])
  out["site_id"] = Json::string(site_id)
  out["inserted_included"] = Json::number(inserted_included.to_double())
  out["inserted_blocked"] = Json::number(inserted_blocked.to_double())
  out["skipped_duplicates"] = Json::number(skipped_duplicates.to_double())
  out["created_ids"] = Json::array(created_ids)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "sales.import",
    "site",
    site_id,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "import_sales", payload_hash, 201, res)
  res
}

///|
pub fn Store::list_sales_rows(
  self : Store,
  site_id~ : String = "",
  period_id~ : String = "",
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, site_id, period_id, source_system, source_key, occurred_at, business_date, source_dish_code, source_dish_name, dish_code, channel, order_kind, quantity_milli, prepared_quantity_milli, unit_price_minor, recipe_version_id, status, block_reason FROM sales_rows WHERE workspace_id=? AND domain_id=? ORDER BY occurred_at DESC, id DESC LIMIT 200",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let sid = col_str(stmt, 1)
    let pid = col_str(stmt, 2)
    let st = col_str(stmt, 16)
    if site_id != "" && site_id != "all" && sid != site_id {
      continue
    }
    if period_id != "" && pid != "" && pid != period_id {
      continue
    }
    if status != "" && status != "all" && st != status {
      continue
    }
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["site_id"] = Json::string(sid)
    m["period_id"] = Json::string(pid)
    m["source_system"] = Json::string(col_str(stmt, 3))
    m["source_key"] = Json::string(col_str(stmt, 4))
    m["occurred_at"] = Json::string(col_str(stmt, 5))
    m["business_date"] = Json::string(col_str(stmt, 6))
    m["source_dish_code"] = Json::string(col_str(stmt, 7))
    m["source_dish_name"] = Json::string(col_str(stmt, 8))
    m["dish_code"] = Json::string(col_str(stmt, 9))
    m["channel"] = Json::string(col_str(stmt, 10))
    m["order_kind"] = Json::string(col_str(stmt, 11))
    m["quantity"] = Json::number(from_milli(col_int64(stmt, 12)))
    m["prepared_quantity"] = Json::number(from_milli(col_int64(stmt, 13)))
    m["unit_price_minor"] = Json::number(col_int64(stmt, 14).to_double())
    m["recipe_version_id"] = Json::string(col_str(stmt, 15))
    m["status"] = Json::string(st)
    m["block_reason"] = Json::string(col_str(stmt, 17))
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
/// D endpoint: previewFoodCostVariance (also materializes usage_variances rows if persist=true or period not closed).
pub fn Store::preview_period_variance(
  self : Store,
  period_id : String,
  persist~ : Bool = true,
) -> Json raise @plugin_kit.ApiFail {
  let ps = prepare_stmt(
    self.conn,
    "SELECT site_id, name, start_on, end_on, currency, cost_basis, status, row_version, exception_disclosed, exception_note FROM cost_periods WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ps, 2, DEFAULT_DOMAIN_ID)
  bind_str(ps, 3, period_id)
  if !step_row(ps) {
    ps.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定成本期间")
  }
  let site_id = col_str(ps, 0)
  let name = col_str(ps, 1)
  let start_on = col_str(ps, 2)
  let end_on = col_str(ps, 3)
  let currency = col_str(ps, 4)
  let cost_basis = col_str(ps, 5)
  let status = col_str(ps, 6)
  let row_ver = col_int(ps, 7)
  let exc_disclosed = col_bool(ps, 8)
  let exc_note = col_str(ps, 9)
  ps.finalize() catch { _ => () }

  let (rows, _, blocked_sales, included_sales) = self.compute_period_variances(
    period_id,
  )
  let now = @plugin_kit.now_iso()

  let mut total_actual_minor = 0L
  let mut total_theory_minor = 0L
  let mut total_known_minor = 0L
  let mut total_unexplained_minor = 0L
  let mut missing_price_cnt = 0
  let mut missing_closing_cnt = 0
  let mut negative_variance_cnt = 0
  let mut unreviewed_cnt = 0
  let items_json : Array[Json] = []

  for r in rows {
    let var_id = "uv_\{period_id}_\{r.ingredient_id}"
    if persist && status != "closed" {
      let up = prepare_stmt(
        self.conn,
        "INSERT INTO usage_variances(id,workspace_id,domain_id,period_id,ingredient_id,opening_milli,receipts_milli,transfer_in_milli,purchase_return_milli,transfer_out_milli,closing_milli,actual_milli,theory_milli,known_milli,unexplained_milli,unit_price_known,unit_price_per_base_str,actual_cost_minor,theory_cost_minor,known_cost_minor,unexplained_cost_minor,status,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(workspace_id,domain_id,period_id,ingredient_id) DO UPDATE SET opening_milli=excluded.opening_milli, receipts_milli=excluded.receipts_milli, transfer_in_milli=excluded.transfer_in_milli, purchase_return_milli=excluded.purchase_return_milli, transfer_out_milli=excluded.transfer_out_milli, closing_milli=excluded.closing_milli, actual_milli=excluded.actual_milli, theory_milli=excluded.theory_milli, known_milli=excluded.known_milli, unexplained_milli=excluded.unexplained_milli, unit_price_known=excluded.unit_price_known, unit_price_per_base_str=excluded.unit_price_per_base_str, actual_cost_minor=excluded.actual_cost_minor, theory_cost_minor=excluded.theory_cost_minor, known_cost_minor=excluded.known_cost_minor, unexplained_cost_minor=excluded.unexplained_cost_minor, status=CASE WHEN usage_variances.status='reviewed' THEN 'reviewed' ELSE excluded.status END, updated_at=excluded.updated_at, row_version=row_version+1",
      )
      bind_str(up, 1, var_id)
      bind_str(up, 2, DEFAULT_WORKSPACE_ID)
      bind_str(up, 3, DEFAULT_DOMAIN_ID)
      bind_str(up, 4, period_id)
      bind_str(up, 5, r.ingredient_id)
      bind_int64(up, 6, r.opening_milli)
      bind_int64(up, 7, r.receipts_milli)
      bind_int64(up, 8, r.transfer_in_milli)
      bind_int64(up, 9, r.purchase_return_milli)
      bind_int64(up, 10, r.transfer_out_milli)
      bind_int64(up, 11, r.closing_milli)
      bind_int64(up, 12, r.actual_milli)
      bind_int64(up, 13, r.theory_milli)
      bind_int64(up, 14, r.known_milli)
      bind_int64(up, 15, r.unexplained_milli)
      bind_bool(up, 16, r.unit_price_known)
      bind_str(
        up,
        17,
        if r.unit_price_known {
          "\{r.unit_price_display_minor}/\{r.unit_price_display_unit}"
        } else {
          "unknown"
        },
      )
      bind_int64(up, 18, r.actual_cost_minor)
      bind_int64(up, 19, r.theory_cost_minor)
      bind_int64(up, 20, r.known_cost_minor)
      bind_int64(up, 21, r.unexplained_cost_minor)
      bind_str(up, 22, r.status)
      bind_str(up, 23, now)
      bind_str(up, 24, now)
      step_and_finalize(up)
    }

    if r.unit_price_known {
      total_actual_minor = total_actual_minor + r.actual_cost_minor
      total_theory_minor = total_theory_minor + r.theory_cost_minor
      total_known_minor = total_known_minor + r.known_cost_minor
      total_unexplained_minor = total_unexplained_minor + r.unexplained_cost_minor
    } else {
      missing_price_cnt = missing_price_cnt + 1
    }
    if !r.has_closing_count {
      missing_closing_cnt = missing_closing_cnt + 1
    }
    if r.is_negative_variance {
      negative_variance_cnt = negative_variance_cnt + 1
    }
    if r.unexplained_milli != 0L && r.status != "reviewed" {
      unreviewed_cnt = unreviewed_cnt + 1
    }
    items_json.push(r.to_json(period_id, id=var_id))
  }

  let out : Map[String, Json] = Map([])
  out["period_id"] = Json::string(period_id)
  out["site_id"] = Json::string(site_id)
  out["name"] = Json::string(name)
  out["start_on"] = Json::string(start_on)
  out["end_on"] = Json::string(end_on)
  out["currency"] = Json::string(currency)
  out["cost_basis"] = Json::string(cost_basis)
  out["status"] = Json::string(status)
  out["version"] = Json::number(row_ver.to_double())
  out["exception_disclosed"] = Json::boolean(exc_disclosed)
  out["exception_note"] = Json::string(exc_note)
  out["included_sales_rows"] = Json::number(included_sales.to_double())
  out["blocked_sales_rows"] = Json::number(blocked_sales.to_double())
  out["missing_price_count"] = Json::number(missing_price_cnt.to_double())
  out["missing_closing_count"] = Json::number(missing_closing_cnt.to_double())
  out["negative_variance_count"] = Json::number(negative_variance_cnt.to_double())
  out["unreviewed_variance_count"] = Json::number(unreviewed_cnt.to_double())
  out["total_actual_cost_minor"] = Json::number(total_actual_minor.to_double())
  out["total_theory_cost_minor"] = Json::number(total_theory_minor.to_double())
  out["total_known_cost_minor"] = Json::number(total_known_minor.to_double())
  out["total_unexplained_cost_minor"] = Json::number(
    total_unexplained_minor.to_double(),
  )
  out["can_full_close"] = Json::boolean(
    blocked_sales == 0 && missing_closing_cnt == 0 && missing_price_cnt == 0,
  )
  out["items"] = Json::array(items_json)
  out["as_of"] = Json::string(now)
  Json::object(out)
}

///|
/// H endpoint: reviewFoodVariance - records investigation reason & evidence without
/// automatically converting unexplained variance into waste!
pub fn Store::review_variance(
  self : Store,
  variance_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(actor, "reviewFoodVariance")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(variance_id + ":review:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "review_variance", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let reason = json_str(body, "reason")
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "差异调查复核必须填写原因说明")
  }
  let evidence_id = json_str(body, "evidence_id")

  let stmt = prepare_stmt(
    self.conn,
    "SELECT period_id, ingredient_id, unexplained_milli, row_version FROM usage_variances WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, variance_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定差异记录，请先执行期间耗用差异试算")
  }
  let period_id = col_str(stmt, 0)
  let ing_id = col_str(stmt, 1)
  let unexp_milli = col_int64(stmt, 2)
  let cur_ver = col_int(stmt, 3)
  stmt.finalize() catch { _ => () }

  let _ = self.require_period_writable(period_id)
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE usage_variances SET status='reviewed', review_reason=?, evidence_id=?, reviewed_by=?, reviewed_by_name=?, reviewed_at=?, updated_at=?, row_version=row_version+1 WHERE id=? AND row_version=?",
  )
  bind_str(upd, 1, reason)
  bind_str(upd, 2, evidence_id)
  bind_int(upd, 3, actor.userid)
  bind_str(upd, 4, actor.nickname)
  bind_str(upd, 5, now)
  bind_str(upd, 6, now)
  bind_str(upd, 7, variance_id)
  bind_int(upd, 8, cur_ver)
  step_and_finalize(upd)
  if changes_count(self.conn) == 0 {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "差异记录版本冲突，请刷新后重试")
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(variance_id)
  out["period_id"] = Json::string(period_id)
  out["ingredient_id"] = Json::string(ing_id)
  out["unexplained_quantity"] = Json::number(from_milli(unexp_milli))
  out["status"] = Json::string("reviewed")
  out["review_reason"] = Json::string(reason)
  out["evidence_id"] = Json::string(evidence_id)
  out["version"] = Json::number((cur_ver + 1).to_double())
  let res = Json::object(out)

  self.write_audit(
    actor,
    "variance.review",
    "usage_variance",
    variance_id,
    before_version=cur_ver,
    after_version=cur_ver + 1,
    reason~,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "review_variance", payload_hash, 200, res)
  res
}

///|
/// H endpoint: submitFoodCostPeriod (open|reconciling -> reviewing).
pub fn Store::submit_period_review(
  self : Store,
  period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_cost_writer(actor, "submitFoodCostPeriod")
  let (_, _, _, cur_status, cur_ver) = self.require_period_writable(period_id)
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(period_id + ":submit_review:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "submit_period", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  if cur_status != "open" && cur_status != "reconciling" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE_TRANSITION",
      "仅 open 或 reconciling 状态的期间可提交结账复核，当前状态：\{cur_status}",
    )
  }
  let exp_ver = json_int(body, "expected_version", default_val=cur_ver)
  if exp_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "期间版本冲突，请刷新后重试")
  }

  // Materialize latest variance snapshot prior to review
  let _ = self.preview_period_variance(period_id, persist=true)

  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE cost_periods SET status='reviewing', submitted_by=?, submitted_by_name=?, updated_at=?, row_version=row_version+1 WHERE id=? AND row_version=? AND status IN ('open','reconciling')",
  )
  bind_int(upd, 1, actor.userid)
  bind_str(upd, 2, actor.nickname)
  bind_str(upd, 3, now)
  bind_str(upd, 4, period_id)
  bind_int(upd, 5, cur_ver)
  step_and_finalize(upd)
  if changes_count(self.conn) == 0 {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "期间状态并发变更，请刷新后重试")
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(period_id)
  out["status"] = Json::string("reviewing")
  out["version"] = Json::number((cur_ver + 1).to_double())
  let res = Json::object(out)

  self.write_audit(
    actor,
    "period.submit_review",
    "cost_period",
    period_id,
    before_version=cur_ver,
    after_version=cur_ver + 1,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "submit_period", payload_hash, 200, res)
  res
}

///|
/// H endpoint: closeFoodCostPeriod (reviewing -> closed or return -> reconciling).
/// Atomic BEGIN IMMEDIATE + conditional row_version update guarantees concurrent
/// close attempts produce at most ONE formal cost_snapshots set!
pub fn Store::close_cost_period(
  self : Store,
  period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(actor, "closeFoodCostPeriod")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(period_id + ":close:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "close_period", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let action = json_str_or(body, "decision", "close")
  let disclose_exceptions = json_bool(body, "disclose_exceptions")
  let exception_note = json_str(body, "exception_note")

  let ps = prepare_stmt(
    self.conn,
    "SELECT site_id, start_on, end_on, cost_basis, status, submitted_by, row_version FROM cost_periods WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ps, 2, DEFAULT_DOMAIN_ID)
  bind_str(ps, 3, period_id)
  if !step_row(ps) {
    ps.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定成本期间")
  }
  let site_id = col_str(ps, 0)
  let start_on = col_str(ps, 1)
  let end_on = col_str(ps, 2)
  let cost_basis = col_str(ps, 3)
  let cur_status = col_str(ps, 4)
  let submitted_by = col_int(ps, 5)
  let cur_ver = col_int(ps, 6)
  ps.finalize() catch { _ => () }

  if cur_status == "closed" {
    raise @plugin_kit.Conflict("ALREADY_CLOSED", "该成本期间已结账关闭，禁止重复结账或覆盖")
  }
  if cur_status != "reviewing" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE_TRANSITION",
      "仅待核验（reviewing）状态期间可执行结账或退回，当前状态：\{cur_status}",
    )
  }
  let exp_ver = json_int(body, "expected_version", default_val=cur_ver)
  if exp_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "期间版本冲突，请刷新后重试")
  }
  if submitted_by == actor.userid && !actor.is_admin {
    raise @plugin_kit.Forbidden("独立结账核验不允许提交人自提自结")
  }

  let now = @plugin_kit.now_iso()
  if action == "return" {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE cost_periods SET status='reconciling', updated_at=?, row_version=row_version+1 WHERE id=? AND row_version=? AND status='reviewing'",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, period_id)
    bind_int(upd, 3, cur_ver)
    step_and_finalize(upd)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "并发冲突，请刷新后重试")
    }
    let out : Map[String, Json] = Map([])
    out["id"] = Json::string(period_id)
    out["status"] = Json::string("reconciling")
    out["version"] = Json::number((cur_ver + 1).to_double())
    let res = Json::object(out)
    self.write_audit(actor, "period.return", "cost_period", period_id, before_version=cur_ver, after_version=cur_ver + 1, reason=exception_note, request_id~, detail=res)
    self.save_idempotency(idem_key, "close_period", payload_hash, 200, res)
    return res
  }

  // Validate close preconditions (FC-03: unknown dish code blocks full close!)
  let (rows, prices, blocked_sales, included_sales) = self.compute_period_variances(
    period_id,
  )
  let mut missing_closing = 0
  let mut missing_prices = 0
  for r in rows {
    if !r.has_closing_count {
      missing_closing = missing_closing + 1
    }
    if !r.unit_price_known {
      missing_prices = missing_prices + 1
    }
  }
  let has_exceptions = blocked_sales > 0 || missing_closing > 0 || missing_prices > 0
  if has_exceptions && !disclose_exceptions {
    let mut reason = "无法完成完整结账："
    if blocked_sales > 0 {
      reason = reason + "存在 \{blocked_sales} 条未映射/阻断（blocked）销售行；"
    }
    if missing_closing > 0 {
      reason = reason + "存在 \{missing_closing} 项缺少期末盘点；"
    }
    if missing_prices > 0 {
      reason = reason + "存在 \{missing_prices} 项缺少期间均价。"
    }
    raise @plugin_kit.BadRequest("CLOSE_PRECONDITION_FAILED", reason)
  }

  // Persist final variances prior to atomic close
  let _ = self.preview_period_variance(period_id, persist=true)

  // Collect all active/superseded non-subrecipe recipes in site overlapping this period
  let rv_stmt = prepare_stmt(
    self.conn,
    "SELECT id, dish_code, dish_name, effective_from, effective_to FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND site_id=? AND is_subrecipe=0 AND status IN ('active','superseded')",
  )
  bind_str(rv_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(rv_stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(rv_stmt, 3, site_id)
  let rvs : Array[(String, String, String)] = []
  while step_row(rv_stmt) {
    if date_windows_overlap(start_on, end_on, col_str(rv_stmt, 3), col_str(rv_stmt, 4)) {
      rvs.push((col_str(rv_stmt, 0), col_str(rv_stmt, 1), col_str(rv_stmt, 2)))
    }
  }
  rv_stmt.finalize() catch { _ => () }

  let watermark : Map[String, Json] = Map([])
  watermark["closed_at"] = Json::string(now)
  watermark["included_sales_rows"] = Json::number(included_sales.to_double())
  watermark["blocked_sales_rows"] = Json::number(blocked_sales.to_double())
  watermark["missing_closing_count"] = Json::number(missing_closing.to_double())
  watermark["missing_price_count"] = Json::number(missing_prices.to_double())
  watermark["full_close"] = Json::boolean(!has_exceptions)
  let wm_json = Json::object(watermark).stringify()

  let mut frozen_snapshots = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE cost_periods SET status='closed', closed_by=?, closed_by_name=?, closed_at=?, exception_disclosed=?, exception_note=?, source_watermark_json=?, updated_at=?, row_version=row_version+1 WHERE id=? AND row_version=? AND status='reviewing'",
    )
    bind_int(upd, 1, actor.userid)
    bind_str(upd, 2, actor.nickname)
    bind_str(upd, 3, now)
    bind_bool(upd, 4, has_exceptions)
    bind_str(upd, 5, exception_note)
    bind_str(upd, 6, wm_json)
    bind_str(upd, 7, now)
    bind_str(upd, 8, period_id)
    bind_int(upd, 9, cur_ver)
    step_and_finalize(upd)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict(
        "CONCURRENT_CLOSE_CONFLICT",
        "该期间已被并发结账或状态已变化，拒绝重复生成快照",
      )
    }

    for rv in rvs {
      let (rv_id, dcode, dname) = rv
      let exp = self.expand_recipe_version(rv_id, prices, effective_date=end_on)
      let menu_price = self.lookup_menu_price(
        site_id,
        dcode,
        cost_basis,
        effective_date=end_on,
      )
      let rate_bps = calc_food_cost_rate_bps(
        exp.food_cost_minor,
        menu_price,
        exp.cost_known,
      )
      let snap = prepare_stmt(
        self.conn,
        "INSERT INTO cost_snapshots(id,workspace_id,domain_id,period_id,recipe_version_id,dish_code,dish_name,food_cost_minor,packaging_cost_minor,other_var_cost_minor,unit_cost_minor,rounding_residual_minor,menu_price_minor,food_cost_rate_bps,cost_known,calc_version,source_manifest_json,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'v1',?,?,?,1)",
      )
      bind_str(snap, 1, next_id("csnap"))
      bind_str(snap, 2, DEFAULT_WORKSPACE_ID)
      bind_str(snap, 3, DEFAULT_DOMAIN_ID)
      bind_str(snap, 4, period_id)
      bind_str(snap, 5, rv_id)
      bind_str(snap, 6, dcode)
      bind_str(snap, 7, dname)
      bind_int64(snap, 8, exp.food_cost_minor)
      bind_int64(snap, 9, exp.packaging_cost_minor)
      bind_int64(snap, 10, exp.other_var_cost_minor)
      bind_int64(snap, 11, exp.total_cost_minor)
      bind_int64(snap, 12, exp.rounding_residual_minor)
      bind_int64(snap, 13, menu_price)
      bind_int64(snap, 14, rate_bps)
      bind_bool(snap, 15, exp.cost_known)
      bind_str(snap, 16, exp.to_json(menu_price_minor=menu_price).stringify())
      bind_str(snap, 17, now)
      bind_str(snap, 18, now)
      step_and_finalize(snap)
      frozen_snapshots = frozen_snapshots + 1
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(period_id)
  out["status"] = Json::string("closed")
  out["full_close"] = Json::boolean(!has_exceptions)
  out["exception_disclosed"] = Json::boolean(has_exceptions)
  out["frozen_cost_snapshots"] = Json::number(frozen_snapshots.to_double())
  out["version"] = Json::number((cur_ver + 1).to_double())
  let res = Json::object(out)

  self.write_audit(
    actor,
    "period.close",
    "cost_period",
    period_id,
    before_version=cur_ver,
    after_version=cur_ver + 1,
    reason=exception_note,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "close_period", payload_hash, 200, res)
  res
}

///|
/// H endpoint: adjustClosedFoodPeriod - post-close adjustment MUST be recorded in
/// an open current_period_id referencing original_period_id; original snapshots remain immutable!
pub fn Store::adjust_closed_period(
  self : Store,
  original_period_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_reviewer(actor, "adjustClosedFoodPeriod")
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(original_period_id + ":adj:" + Json::object(body).stringify()),
  )
  match self.check_idempotency(idem_key, "adjust_period", payload_hash) {
    Some((_, cached)) => return cached
    None => ()
  }

  let orig = prepare_stmt(
    self.conn,
    "SELECT status, site_id FROM cost_periods WHERE workspace_id=? AND domain_id=? AND id=?",
  )
  bind_str(orig, 1, DEFAULT_WORKSPACE_ID)
  bind_str(orig, 2, DEFAULT_DOMAIN_ID)
  bind_str(orig, 3, original_period_id)
  if !step_row(orig) {
    orig.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到原结账期间")
  }
  let orig_status = col_str(orig, 0)
  let orig_site = col_str(orig, 1)
  orig.finalize() catch { _ => () }
  if orig_status != "closed" {
    raise @plugin_kit.BadRequest(
      "ORIGINAL_PERIOD_NOT_CLOSED",
      "仅已关期（closed）期间需要走跨期调整单；未关期请直接更正原期间单据",
    )
  }

  let current_period_id = json_str(body, "current_period_id")
  if current_period_id == "" || current_period_id == original_period_id {
    raise @plugin_kit.BadRequest(
      "INVALID_ADJUSTMENT_PERIOD",
      "必须指定一个处于开放状态的当前调整期间（current_period_id）",
    )
  }
  let (cur_site, _, _, _, _) = self.require_period_writable(current_period_id)
  if cur_site != orig_site {
    raise @plugin_kit.BadRequest("SITE_MISMATCH", "调整期间必须与原关期同属一家门店")
  }

  let reason = json_str(body, "reason")
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "跨期补正必须说明原因")
  }
  let ing_id = json_str(body, "ingredient_id")
  let delta_qty_milli = if has_key(body, "delta_quantity_milli") {
    json_int64(body, "delta_quantity_milli")
  } else {
    to_milli(json_double(body, "delta_quantity"))
  }
  let delta_cost_minor = json_int64(body, "delta_cost_minor")
  let delta_manifest = json_object(body, "delta_manifest")
  let id = next_id("padj")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO period_adjustments(id,workspace_id,domain_id,original_period_id,current_period_id,ingredient_id,delta_quantity_milli,delta_cost_minor,reason,delta_manifest_json,reviewer_id,reviewer_name,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, original_period_id)
  bind_str(stmt, 5, current_period_id)
  bind_str(stmt, 6, ing_id)
  bind_int64(stmt, 7, delta_qty_milli)
  bind_int64(stmt, 8, delta_cost_minor)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, Json::object(delta_manifest).stringify())
  bind_int(stmt, 11, actor.userid)
  bind_str(stmt, 12, actor.nickname)
  bind_str(stmt, 13, now)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["original_period_id"] = Json::string(original_period_id)
  out["current_period_id"] = Json::string(current_period_id)
  out["ingredient_id"] = Json::string(ing_id)
  out["delta_quantity"] = Json::number(from_milli(delta_qty_milli))
  out["delta_cost_minor"] = Json::number(delta_cost_minor.to_double())
  out["reason"] = Json::string(reason)
  out["original_snapshots_immutable"] = Json::boolean(true)
  let res = Json::object(out)

  self.write_audit(
    actor,
    "period.adjust_closed",
    "period_adjustment",
    id,
    reason~,
    request_id~,
    detail=res,
  )
  self.save_idempotency(idem_key, "adjust_period", payload_hash, 201, res)
  res
}

///|
pub fn Store::list_period_snapshots_and_adjustments(
  self : Store,
  period_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let snaps : Array[Json] = []
  let s1 = prepare_stmt(
    self.conn,
    "SELECT id, recipe_version_id, dish_code, dish_name, food_cost_minor, packaging_cost_minor, other_var_cost_minor, unit_cost_minor, rounding_residual_minor, menu_price_minor, food_cost_rate_bps, cost_known, created_at FROM cost_snapshots WHERE workspace_id=? AND domain_id=? AND period_id=? ORDER BY dish_code ASC",
  )
  bind_str(s1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s1, 2, DEFAULT_DOMAIN_ID)
  bind_str(s1, 3, period_id)
  while step_row(s1) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(s1, 0))
    m["recipe_version_id"] = Json::string(col_str(s1, 1))
    m["dish_code"] = Json::string(col_str(s1, 2))
    m["dish_name"] = Json::string(col_str(s1, 3))
    m["food_cost_minor"] = Json::number(col_int64(s1, 4).to_double())
    m["packaging_cost_minor"] = Json::number(col_int64(s1, 5).to_double())
    m["other_var_cost_minor"] = Json::number(col_int64(s1, 6).to_double())
    m["unit_cost_minor"] = Json::number(col_int64(s1, 7).to_double())
    m["rounding_residual_minor"] = Json::number(col_int64(s1, 8).to_double())
    m["menu_price_minor"] = Json::number(col_int64(s1, 9).to_double())
    let bps = col_int64(s1, 10)
    m["food_cost_rate_bps"] = if bps >= 0L { Json::number(bps.to_double()) } else { Json::null() }
    m["cost_known"] = Json::boolean(col_bool(s1, 11))
    m["created_at"] = Json::string(col_str(s1, 12))
    snaps.push(Json::object(m))
  }
  s1.finalize() catch { _ => () }

  let adjs : Array[Json] = []
  let s2 = prepare_stmt(
    self.conn,
    "SELECT id, original_period_id, current_period_id, ingredient_id, delta_quantity_milli, delta_cost_minor, reason, reviewer_name, created_at FROM period_adjustments WHERE workspace_id=? AND domain_id=? AND (original_period_id=? OR current_period_id=?) ORDER BY created_at DESC",
  )
  bind_str(s2, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s2, 2, DEFAULT_DOMAIN_ID)
  bind_str(s2, 3, period_id)
  bind_str(s2, 4, period_id)
  while step_row(s2) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(s2, 0))
    m["original_period_id"] = Json::string(col_str(s2, 1))
    m["current_period_id"] = Json::string(col_str(s2, 2))
    m["ingredient_id"] = Json::string(col_str(s2, 3))
    m["delta_quantity"] = Json::number(from_milli(col_int64(s2, 4)))
    m["delta_cost_minor"] = Json::number(col_int64(s2, 5).to_double())
    m["reason"] = Json::string(col_str(s2, 6))
    m["reviewer_name"] = Json::string(col_str(s2, 7))
    m["created_at"] = Json::string(col_str(s2, 8))
    adjs.push(Json::object(m))
  }
  s2.finalize() catch { _ => () }

  let out : Map[String, Json] = Map([])
  out["period_id"] = Json::string(period_id)
  out["cost_snapshots"] = Json::array(snaps)
  out["adjustments"] = Json::array(adjs)
  Json::object(out)
}

///|
/// R endpoint: getFoodCostMetrics & getDashboard.
/// Separates standard dish food cost rate vs actual consumption rate,
/// and keeps per-site / per-currency rows separate (never averages percentages across stores/currencies!).
pub fn Store::get_foodcost_metrics(
  self : Store,
  site_id~ : String = "",
  period_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let site_stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, currency FROM sites WHERE workspace_id=? AND domain_id=? AND status='active' ORDER BY code ASC",
  )
  bind_str(site_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(site_stmt, 2, DEFAULT_DOMAIN_ID)
  let sites : Array[(String, String, String, String)] = []
  while step_row(site_stmt) {
    let sid = col_str(site_stmt, 0)
    if site_id == "" || site_id == "all" || sid == site_id {
      sites.push((sid, col_str(site_stmt, 1), col_str(site_stmt, 2), col_str(site_stmt, 3)))
    }
  }
  site_stmt.finalize() catch { _ => () }

  let site_cards : Array[Json] = []
  let mut total_blocked_sales = 0
  let mut total_unreviewed_variances = 0
  let mut active_recipe_count = 0
  let mut ingredient_count = 0

  ingredient_count = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM ingredients WHERE workspace_id='ws_default' AND domain_id='foodcost' AND status != 'archived'",
  )
  active_recipe_count = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM recipe_versions WHERE workspace_id='ws_default' AND domain_id='foodcost' AND status='active' AND is_subrecipe=0",
  )

  for s in sites {
    let (sid, scode, sname, scurrency) = s
    let pid = if period_id != "" {
      period_id
    } else {
      let ps = prepare_stmt(
        self.conn,
        "SELECT id FROM cost_periods WHERE workspace_id=? AND domain_id=? AND site_id=? AND status != 'open' ORDER BY end_on DESC LIMIT 1",
      )
      bind_str(ps, 1, DEFAULT_WORKSPACE_ID)
      bind_str(ps, 2, DEFAULT_DOMAIN_ID)
      bind_str(ps, 3, sid)
      let mut found = ""
      if step_row(ps) {
        found = col_str(ps, 0)
      }
      ps.finalize() catch { _ => () }
      if found != "" {
        found
      } else {
        let ps2 = prepare_stmt(
          self.conn,
          "SELECT id FROM cost_periods WHERE workspace_id=? AND domain_id=? AND site_id=? ORDER BY end_on DESC LIMIT 1",
        )
        bind_str(ps2, 1, DEFAULT_WORKSPACE_ID)
        bind_str(ps2, 2, DEFAULT_DOMAIN_ID)
        bind_str(ps2, 3, sid)
        let mut f2 = ""
        if step_row(ps2) {
          f2 = col_str(ps2, 0)
        }
        ps2.finalize() catch { _ => () }
        f2
      }
    }
    if pid == "" {
      continue
    }

    let (rows, _, blocked_cnt, included_cnt) = self.compute_period_variances(pid)
    total_blocked_sales = total_blocked_sales + blocked_cnt

    let mut actual_minor = 0L
    let mut theory_minor = 0L
    let mut known_minor = 0L
    let mut unexp_minor = 0L
    let mut unrev = 0
    for r in rows {
      if r.unit_price_known {
        actual_minor = actual_minor + r.actual_cost_minor
        theory_minor = theory_minor + r.theory_cost_minor
        known_minor = known_minor + r.known_cost_minor
        unexp_minor = unexp_minor + r.unexplained_cost_minor
      }
      if r.unexplained_milli != 0L && r.status != "reviewed" {
        unrev = unrev + 1
      }
    }
    total_unreviewed_variances = total_unreviewed_variances + unrev

    // Compute reference sales revenue in this period (same site & currency)
    let rev_stmt = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(CASE WHEN order_kind IN ('normal','refund_after_prep') THEN (quantity_milli * unit_price_minor) / 1000 ELSE 0 END), 0) FROM sales_rows WHERE workspace_id=? AND domain_id=? AND site_id=? AND status='included' AND (period_id=? OR period_id='')",
    )
    bind_str(rev_stmt, 1, DEFAULT_WORKSPACE_ID)
    bind_str(rev_stmt, 2, DEFAULT_DOMAIN_ID)
    bind_str(rev_stmt, 3, sid)
    bind_str(rev_stmt, 4, pid)
    let mut ref_sales_minor = 0L
    if step_row(rev_stmt) {
      ref_sales_minor = col_int64(rev_stmt, 0)
    }
    rev_stmt.finalize() catch { _ => () }

    let theory_rate_bps = calc_food_cost_rate_bps(
      theory_minor,
      ref_sales_minor,
      ref_sales_minor > 0L,
    )
    let actual_rate_bps = calc_food_cost_rate_bps(
      actual_minor,
      ref_sales_minor,
      ref_sales_minor > 0L,
    )

    let sm : Map[String, Json] = Map([])
    sm["site_id"] = Json::string(sid)
    sm["site_code"] = Json::string(scode)
    sm["site_name"] = Json::string(sname)
    sm["currency"] = Json::string(scurrency)
    sm["period_id"] = Json::string(pid)
    sm["included_sales_rows"] = Json::number(included_cnt.to_double())
    sm["blocked_sales_rows"] = Json::number(blocked_cnt.to_double())
    sm["reference_sales_minor"] = Json::number(ref_sales_minor.to_double())
    sm["actual_cost_minor"] = Json::number(actual_minor.to_double())
    sm["theory_cost_minor"] = Json::number(theory_minor.to_double())
    sm["known_use_cost_minor"] = Json::number(known_minor.to_double())
    sm["unexplained_cost_minor"] = Json::number(unexp_minor.to_double())
    sm["theory_food_cost_rate_bps"] = if theory_rate_bps >= 0L {
      Json::number(theory_rate_bps.to_double())
    } else {
      Json::null()
    }
    sm["actual_consumption_rate_bps"] = if actual_rate_bps >= 0L {
      Json::number(actual_rate_bps.to_double())
    } else {
      Json::null()
    }
    sm["unreviewed_variances"] = Json::number(unrev.to_double())
    site_cards.push(Json::object(sm))
  }

  let out : Map[String, Json] = Map([])
  out["ingredient_count"] = Json::number(ingredient_count.to_double())
  out["active_recipe_count"] = Json::number(active_recipe_count.to_double())
  out["blocked_sales_count"] = Json::number(total_blocked_sales.to_double())
  out["unreviewed_variance_count"] = Json::number(
    total_unreviewed_variances.to_double(),
  )
  out["site_metrics"] = Json::array(site_cards)
  out["methodology_note"] = Json::string(
    "各门店与币种独立核算，不跨店/跨币种直接平均百分比；标准食材成本率与实际耗用率分列，不含房租与人工。",
  )
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// C5 Common: audit-events, settings, templates, exports, imports, drafts, files, jobs.
pub fn Store::list_audit_events(
  self : Store,
  entity_type~ : String = "",
  limit~ : Int32 = 50,
) -> Json raise @plugin_kit.ApiFail {
  let eff_limit = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at FROM audit_events WHERE workspace_id=? AND domain_id=? AND (? = '' OR entity_type = ?) ORDER BY created_at DESC LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, entity_type)
  bind_str(stmt, 4, entity_type)
  bind_int(stmt, 5, eff_limit)
  let items : Array[Json] = []
  while step_row(stmt) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["actor_id"] = Json::number(col_int(stmt, 1).to_double())
    m["actor_name"] = Json::string(col_str(stmt, 2))
    m["action"] = Json::string(col_str(stmt, 3))
    m["entity_type"] = Json::string(col_str(stmt, 4))
    m["entity_id"] = Json::string(col_str(stmt, 5))
    m["before_version"] = Json::number(col_int(stmt, 6).to_double())
    m["after_version"] = Json::number(col_int(stmt, 7).to_double())
    m["reason"] = Json::string(col_str(stmt, 8))
    m["source"] = Json::string(col_str(stmt, 9))
    m["request_id"] = Json::string(col_str(stmt, 10))
    m["created_at"] = Json::string(col_str(stmt, 11))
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
pub fn Store::get_settings(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, default_currency, default_cost_basis, default_timezone, variance_alert_pct_bps, retention_days, config_json, row_version, updated_at FROM app_settings WHERE workspace_id=? AND domain_id=? LIMIT 1",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let m : Map[String, Json] = Map([])
  if step_row(stmt) {
    m["id"] = Json::string(col_str(stmt, 0))
    m["default_currency"] = Json::string(col_str(stmt, 1))
    m["default_cost_basis"] = Json::string(col_str(stmt, 2))
    m["default_timezone"] = Json::string(col_str(stmt, 3))
    m["variance_alert_pct_bps"] = Json::number(col_int(stmt, 4).to_double())
    m["retention_days"] = Json::number(col_int(stmt, 5).to_double())
    m["version"] = Json::number(col_int(stmt, 7).to_double())
    m["updated_at"] = Json::string(col_str(stmt, 8))
  }
  stmt.finalize() catch { _ => () }
  Json::object(m)
}

///|
pub fn Store::update_settings(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_admin(actor, "updateSettings")
  let currency = json_str_or(body, "default_currency", "CNY")
  let basis = json_str_or(body, "default_cost_basis", "tax_included")
  let tz = json_str_or(body, "default_timezone", "Asia/Shanghai")
  let alert_bps = json_int(body, "variance_alert_pct_bps", default_val=300)
  let ret_days = json_int(body, "retention_days", default_val=365)
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE app_settings SET default_currency=?, default_cost_basis=?, default_timezone=?, variance_alert_pct_bps=?, retention_days=?, updated_at=?, row_version=row_version+1 WHERE workspace_id=? AND domain_id=?",
  )
  bind_str(upd, 1, currency)
  bind_str(upd, 2, basis)
  bind_str(upd, 3, tz)
  bind_int(upd, 4, alert_bps)
  bind_int(upd, 5, ret_days)
  bind_str(upd, 6, now)
  bind_str(upd, 7, DEFAULT_WORKSPACE_ID)
  bind_str(upd, 8, DEFAULT_DOMAIN_ID)
  step_and_finalize(upd)
  let res = self.get_settings()
  self.write_audit(actor, "settings.update", "app_settings", "cfg_default", request_id~, detail=res)
  res
}

///|
pub fn Store::list_templates(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT t.id, t.kind, t.name, t.description, tv.version_no, tv.columns_json, tv.sample_csv FROM templates t LEFT JOIN template_versions tv ON tv.template_id = t.id WHERE t.workspace_id=? AND t.domain_id=? ORDER BY t.kind ASC, tv.version_no DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["kind"] = Json::string(col_str(stmt, 1))
    m["name"] = Json::string(col_str(stmt, 2))
    m["description"] = Json::string(col_str(stmt, 3))
    m["version_no"] = Json::number(col_int(stmt, 4).to_double())
    m["columns_json"] = Json::string(col_str(stmt, 5))
    m["sample_csv"] = Json::string(col_str(stmt, 6))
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
pub fn Store::create_export_csv(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(actor, "createExport")
  let kind = json_str_or(body, "kind", "variance_report")
  let period_id = json_str_or(body, "period_id", "period_2027_03_hz")
  let buf = StringBuilder()
  // UTF-8 BOM for clean Excel opening + formula-injection guarded cells
  buf.write_char('\u{FEFF}')
  let filename = if kind == "cost_cards" {
    buf.write_string("dish_code,dish_name,version_no,status,food_cost_yuan,packaging_yuan,unit_cost_yuan,menu_price_yuan,food_cost_rate\n")
    match self.list_recipes(period_id~) {
      Object(rm) =>
        for item in json_array(rm, "items") {
          match item {
            Object(r) => {
              let card = json_object(r, "cost_card")
              let known = json_bool(card, "cost_known")
              let fc = if known {
                round_double(json_double(card, "food_cost_minor") / 100.0, 2).to_string()
              } else {
                "unknown"
              }
              let pc = if known {
                round_double(json_double(card, "packaging_cost_minor") / 100.0, 2).to_string()
              } else {
                "unknown"
              }
              let uc = if known {
                round_double(json_double(card, "unit_cost_minor") / 100.0, 2).to_string()
              } else {
                "unknown"
              }
              let mp = round_double(json_double(r, "menu_price_minor") / 100.0, 2).to_string()
              let rate = json_str_or(card, "food_cost_rate_display", "—")
              buf.write_string(
                "\{csv_safe_cell(json_str(r, "dish_code"))},\{csv_safe_cell(json_str(r, "dish_name"))},\{json_int(r, "version_no")},\{csv_safe_cell(json_str(r, "status"))},\{fc},\{pc},\{uc},\{mp},\{csv_safe_cell(rate)}\n",
              )
            }
            _ => ()
          }
        }
      _ => ()
    }
    "foodcost-cost-cards-\{period_id}.csv"
  } else {
    buf.write_string("ingredient_code,ingredient_name,unit,opening,receipts,closing,actual,theory,known_uses,unexplained,actual_cost_yuan,theory_cost_yuan,known_cost_yuan,unexplained_cost_yuan,status\n")
    let (rows, _, _, _) = self.compute_period_variances(period_id)
    for r in rows {
      let ac = if r.unit_price_known {
        round_double(r.actual_cost_minor.to_double() / 100.0, 2).to_string()
      } else {
        "unknown"
      }
      let tc = if r.unit_price_known {
        round_double(r.theory_cost_minor.to_double() / 100.0, 2).to_string()
      } else {
        "unknown"
      }
      let kc = if r.unit_price_known {
        round_double(r.known_cost_minor.to_double() / 100.0, 2).to_string()
      } else {
        "unknown"
      }
      let uc = if r.unit_price_known {
        round_double(r.unexplained_cost_minor.to_double() / 100.0, 2).to_string()
      } else {
        "unknown"
      }
      buf.write_string(
        "\{csv_safe_cell(r.ingredient_code)},\{csv_safe_cell(r.ingredient_name)},\{csv_safe_cell(r.base_unit)},\{from_milli(r.opening_milli)},\{from_milli(r.receipts_milli)},\{from_milli(r.closing_milli)},\{from_milli(r.actual_milli)},\{from_milli(r.theory_milli)},\{from_milli(r.known_milli)},\{from_milli(r.unexplained_milli)},\{ac},\{tc},\{kc},\{uc},\{csv_safe_cell(r.status)}\n",
      )
    }
    "foodcost-variance-\{period_id}.csv"
  }

  let id = next_id("exp")
  let now = @plugin_kit.now_iso()
  let csv_content = buf.to_string()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO export_runs(id,workspace_id,domain_id,kind,filter_json,status,filename,content_text,created_by,created_at,updated_at,row_version) VALUES(?,?,?,?,?,'ready',?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, kind)
  bind_str(stmt, 5, Json::object(body).stringify())
  bind_str(stmt, 6, filename)
  bind_str(stmt, 7, csv_content)
  bind_int(stmt, 8, actor.userid)
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["kind"] = Json::string(kind)
  out["status"] = Json::string("ready")
  out["filename"] = Json::string(filename)
  out["csv_content"] = Json::string(csv_content)
  let res = Json::object(out)
  self.write_audit(actor, "export.create", "export_run", id, request_id~, detail=Json::object(Map([("kind", Json::string(kind)), ("period_id", Json::string(period_id))])))
  res
}

///|
/// C5 Common: deleteDraft (strict whitelist: only unreferenced draft recipe_version or draft ingredient).
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  actor : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_recipe_writer(actor, "deleteDraft")
  if kind == "recipe_version" {
    let chk = prepare_stmt(
      self.conn,
      "SELECT status FROM recipe_versions WHERE workspace_id=? AND domain_id=? AND id=?",
    )
    bind_str(chk, 1, DEFAULT_WORKSPACE_ID)
    bind_str(chk, 2, DEFAULT_DOMAIN_ID)
    bind_str(chk, 3, id)
    if !step_row(chk) {
      chk.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到指定草稿")
    }
    let st = col_str(chk, 0)
    chk.finalize() catch { _ => () }
    if st != "draft" {
      raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅允许删除未引用草稿（draft），当前状态：\{st}")
    }
    // Check no subrecipe_version_id references it
    let ref_chk = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM recipe_lines WHERE subrecipe_version_id=?",
    )
    bind_str(ref_chk, 1, id)
    let mut rc = 0
    if step_row(ref_chk) {
      rc = col_int(ref_chk, 0)
    }
    ref_chk.finalize() catch { _ => () }
    if rc > 0 {
      raise @plugin_kit.Conflict("DRAFT_REFERENCED", "该半成品草稿已被其他配方引用，不可删除")
    }
    let del = prepare_stmt(self.conn, "DELETE FROM recipe_versions WHERE id=? AND status='draft'")
    bind_str(del, 1, id)
    step_and_finalize(del)
    self.write_audit(actor, "draft.delete", "recipe_version", id, request_id~)
    return Json::object(Map([("deleted", Json::boolean(true)), ("id", Json::string(id))]))
  }
  raise @plugin_kit.BadRequest("UNSUPPORTED_DRAFT_KIND", "草稿删除白名单仅支持 recipe_version")
}
