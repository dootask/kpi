///|
/// Core SQLite operations, validation engine, rational explosion engine,
/// where-used impact analysis, CSV preview/import/export, workflow state machine,
/// idempotency, outbox, and append-only audit log for BOM server.

///|
fn Store::append_event(
  self : Store,
  bom_revision_id : String,
  bom_header_id : String,
  entity_type : String,
  entity_id : String,
  event_type : String,
  actor : AuthUser,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO bom_events (id, bom_revision_id, bom_header_id, entity_type, entity_id, event_type, actor_user_id, actor_name, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("evt"))
  bind_str(stmt, 2, bom_revision_id)
  bind_str(stmt, 3, bom_header_id)
  bind_str(stmt, 4, entity_type)
  bind_str(stmt, 5, entity_id)
  bind_str(stmt, 6, event_type)
  bind_int(stmt, 7, actor.userid)
  bind_str(stmt, 8, actor.nickname)
  bind_str(stmt, 9, payload.stringify())
  bind_str(stmt, 10, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::enqueue_outbox(
  self : Store,
  topic : String,
  aggregate_id : String,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox_events (id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, '', ?, ?)",
  )
  bind_str(stmt, 1, next_id("obx"))
  bind_str(stmt, 2, topic)
  bind_str(stmt, 3, aggregate_id)
  bind_str(stmt, 4, payload.stringify())
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  key : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idempotency_key = ?",
  )
  bind_str(stmt, 1, key)
  let mut found : (String, Int32, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("idempotency lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => None
    Some((stored_hash, status_code, resp_json)) =>
      if stored_hash == payload_hash {
        Some((status_code, resp_json))
      } else {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "幂等键已被不同载荷使用，拒绝重复提交",
        )
      }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  http_method : String,
  path : String,
  actor_user_id : Int32,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  if key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idempotency_key, method, path, actor_user_id, payload_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, http_method)
  bind_str(stmt, 3, path)
  bind_int(stmt, 4, actor_user_id)
  bind_str(stmt, 5, payload_hash)
  bind_int(stmt, 6, status_code)
  bind_str(stmt, 7, response_json)
  bind_str(stmt, 8, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_uoms(
  self : Store,
) -> (Array[UomRecord], Array[UomConversion]) raise @plugin_kit.ApiFail {
  let uoms : Array[UomRecord] = []
  let s1 = prepare_stmt(
    self.conn,
    "SELECT id, code, name_zh, name_en, category, precision, is_base, created_at FROM uoms ORDER BY category, is_base DESC, code",
  )
  try {
    while s1.step() {
      uoms.push({
        id: col_str(s1, 0),
        code: col_str(s1, 1),
        name_zh: col_str(s1, 2),
        name_en: col_str(s1, 3),
        category: col_str(s1, 4),
        precision: col_int(s1, 5),
        is_base: col_bool(s1, 6),
        created_at: col_str(s1, 7),
      })
    }
  } catch {
    e => {
      s1.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list uoms failed: \{@debug.to_string(e)}")
    }
  }
  s1.finalize() catch { _ => () }

  let convs : Array[UomConversion] = []
  let s2 = prepare_stmt(
    self.conn,
    "SELECT id, from_uom_code, to_uom_code, factor_num, factor_den, factory_id, created_at FROM uom_conversions ORDER BY from_uom_code, to_uom_code",
  )
  try {
    while s2.step() {
      convs.push({
        id: col_str(s2, 0),
        from_uom_code: col_str(s2, 1),
        to_uom_code: col_str(s2, 2),
        factor_num: col_i64(s2, 3),
        factor_den: col_i64(s2, 4),
        factory_id: col_str(s2, 5),
        created_at: col_str(s2, 6),
      })
    }
  } catch {
    e => {
      s2.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list conversions failed: \{@debug.to_string(e)}")
    }
  }
  s2.finalize() catch { _ => () }
  (uoms, convs)
}

///|
pub fn Store::create_uom_conversion(
  self : Store,
  from_code : String,
  to_code : String,
  factor_num : Int64,
  factor_den : Int64,
  factory_id : String,
  actor : AuthUser,
) -> UomConversion raise @plugin_kit.ApiFail {
  let fc = from_code.to_upper()
  let tc = to_code.to_upper()
  if fc == "" || tc == "" || fc == tc {
    raise @plugin_kit.BadRequest("INVALID_UOM", "源单位与目标单位必须有效且不相同")
  }
  if factor_num <= 0L || factor_den <= 0L {
    raise @plugin_kit.BadRequest("INVALID_FACTOR", "换算分子与分母必须大于 0")
  }
  let r = Rational::make(factor_num, factor_den)
  let id = next_id("conv")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO uom_conversions (id, from_uom_code, to_uom_code, factor_num, factor_den, factory_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, fc)
  bind_str(stmt, 3, tc)
  bind_i64(stmt, 4, r.num)
  bind_i64(stmt, 5, r.den)
  bind_str(stmt, 6, factory_id)
  bind_str(stmt, 7, now)
  step_and_finalize(stmt)
  let rec : UomConversion = {
    id,
    from_uom_code: fc,
    to_uom_code: tc,
    factor_num: r.num,
    factor_den: r.den,
    factory_id,
    created_at: now,
  }
  self.append_event("", "", "uom_conversion", id, "uom_conversion_created", actor, rec.to_json())
  rec
}

///|
/// Resolve exact rational conversion factor from `from_uom` to `to_uom`
/// using BFS across global and factory-specific conversion rules (bidirectional).
pub fn Store::resolve_uom_factor(
  self : Store,
  from_uom : String,
  to_uom : String,
  factory_id : String,
) -> Rational? raise @plugin_kit.ApiFail {
  let src = from_uom.to_upper()
  let dst = to_uom.to_upper()
  if src == dst {
    return Some(Rational::one())
  }
  let (_, convs) = self.list_uoms()
  // Build adjacency list: prefer factory-specific over global
  let adj : Map[String, Array[(String, Rational)]] = Map([])
  let add_edge = fn(u : String, v : String, f : Rational) {
    match adj.get(u) {
      Some(arr) => arr.push((v, f))
      None => adj[u] = [(v, f)]
    }
  }
  // Factory-specific edges first
  for c in convs {
    if c.factory_id == factory_id && factory_id != "" {
      let fwd = Rational::make(c.factor_num, c.factor_den)
      let rev = Rational::make(c.factor_den, c.factor_num)
      add_edge(c.from_uom_code.to_upper(), c.to_uom_code.to_upper(), fwd)
      add_edge(c.to_uom_code.to_upper(), c.from_uom_code.to_upper(), rev)
    }
  }
  // Global edges
  for c in convs {
    if c.factory_id == "" {
      let fwd = Rational::make(c.factor_num, c.factor_den)
      let rev = Rational::make(c.factor_den, c.factor_num)
      add_edge(c.from_uom_code.to_upper(), c.to_uom_code.to_upper(), fwd)
      add_edge(c.to_uom_code.to_upper(), c.from_uom_code.to_upper(), rev)
    }
  }

  let visited : Map[String, Bool] = Map([])
  let queue : Array[(String, Rational)] = [(src, Rational::one())]
  visited[src] = true
  let mut head = 0
  while head < queue.length() {
    let (cur, factor) = queue[head]
    head = head + 1
    match adj.get(cur) {
      Some(edges) =>
        for edge in edges {
          let (nxt, ef) = edge
          if nxt == dst {
            return Some(factor.mul(ef))
          }
          if !visited.get(nxt).unwrap_or(false) {
            visited[nxt] = true
            queue.push((nxt, factor.mul(ef)))
          }
        }
      None => ()
    }
  }
  None
}

///|
fn read_item_row(stmt : @sqlite3.Statement) -> ItemRecord {
  {
    id: col_str(stmt, 0),
    item_code: col_str(stmt, 1),
    name: col_str(stmt, 2),
    spec: col_str(stmt, 3),
    item_type: col_str(stmt, 4),
    base_uom_code: col_str(stmt, 5),
    unit_cost_cents: col_i64(stmt, 6),
    currency: col_str(stmt, 7),
    default_factory_id: col_str(stmt, 8),
    source_key: col_str(stmt, 9),
    status: col_str(stmt, 10),
    notes: col_str(stmt, 11),
    created_by: col_int(stmt, 12),
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
  }
}

///|
pub fn Store::get_item_by_id_or_code(
  self : Store,
  id_or_code : String,
) -> ItemRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, item_code, name, spec, item_type, base_uom_code, unit_cost_cents, currency, default_factory_id, source_key, status, notes, created_by, created_at, updated_at FROM items WHERE id = ? OR item_code = ? LIMIT 1",
  )
  bind_str(stmt, 1, id_or_code)
  bind_str(stmt, 2, id_or_code)
  let mut out : ItemRecord? = None
  try {
    if stmt.step() {
      out = Some(read_item_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get item failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_items(
  self : Store,
  q~ : String = "",
  item_type~ : String = "",
  factory_id~ : String = "",
  status~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[ItemRecord], Int64) raise @plugin_kit.ApiFail {
  let p = if page < 1 { 1 } else { page }
  let ps = if page_size < 1 { 20 } else if page_size > 200 { 200 } else { page_size }
  let offset = (p - 1) * ps

  let conds : Array[String] = ["1=1"]
  let params : Array[String] = []
  if q != "" {
    conds.push("(item_code LIKE ? OR name LIKE ? OR spec LIKE ?)")
    let pat = "%\{q}%"
    params.push(pat)
    params.push(pat)
    params.push(pat)
  }
  if item_type != "" && item_type != "all" {
    conds.push("item_type = ?")
    params.push(item_type)
  }
  if factory_id != "" && factory_id != "all" {
    conds.push("default_factory_id = ?")
    params.push(factory_id)
  }
  if status != "" && status != "all" {
    conds.push("status = ?")
    params.push(status)
  }
  let where_clause = conds.join(" AND ")

  let cstmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM items WHERE \{where_clause}")
  for i, v in params {
    bind_str(cstmt, i + 1, v)
  }
  let mut total = 0L
  try {
    if cstmt.step() {
      total = col_i64(cstmt, 0)
    }
  } catch {
    e => {
      cstmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("count items failed: \{@debug.to_string(e)}")
    }
  }
  cstmt.finalize() catch { _ => () }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, item_code, name, spec, item_type, base_uom_code, unit_cost_cents, currency, default_factory_id, source_key, status, notes, created_by, created_at, updated_at FROM items WHERE \{where_clause} ORDER BY CASE item_type WHEN 'finished' THEN 1 WHEN 'subassembly' THEN 2 WHEN 'component' THEN 3 WHEN 'raw' THEN 4 WHEN 'phantom' THEN 5 ELSE 6 END, item_code LIMIT ? OFFSET ?",
  )
  let mut idx = 1
  for v in params {
    bind_str(stmt, idx, v)
    idx = idx + 1
  }
  bind_int(stmt, idx, ps)
  bind_int(stmt, idx + 1, offset)

  let items : Array[ItemRecord] = []
  try {
    while stmt.step() {
      items.push(read_item_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list items failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  (items, total)
}

///|
pub fn Store::create_item(
  self : Store,
  item_code : String,
  name : String,
  spec : String,
  item_type : String,
  base_uom_code : String,
  unit_cost_cents : Int64,
  default_factory_id : String,
  source_key : String,
  notes : String,
  actor : AuthUser,
) -> ItemRecord raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限创建物料主数据")
  }
  let code = item_code.trim().to_owned()
  let nm = name.trim().to_owned()
  if code == "" || nm == "" {
    raise @plugin_kit.BadRequest("INVALID_ITEM", "物料编码与名称不能为空")
  }
  let uom = if base_uom_code == "" { "PCS" } else { base_uom_code.to_upper() }
  let itype = match item_type {
    "finished" | "subassembly" | "component" | "raw" | "phantom" | "optional" =>
      item_type
    _ => "component"
  }
  let fac = if default_factory_id == "" { "FAC-SZ-01" } else { default_factory_id }
  let id = next_id("item")
  let now = @plugin_kit.now_iso()
  let cost = if actor.can_view_cost() && unit_cost_cents >= 0L {
    unit_cost_cents
  } else {
    0L
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO items (id, item_code, name, spec, item_type, base_uom_code, unit_cost_cents, currency, default_factory_id, source_key, status, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'CNY', ?, ?, 'active', ?, ?, ?, ?)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, code)
    bind_str(stmt, 3, nm)
    bind_str(stmt, 4, spec)
    bind_str(stmt, 5, itype)
    bind_str(stmt, 6, uom)
    bind_i64(stmt, 7, cost)
    bind_str(stmt, 8, fac)
    bind_str(stmt, 9, source_key)
    bind_str(stmt, 10, notes)
    bind_int(stmt, 11, actor.userid)
    bind_str(stmt, 12, now)
    bind_str(stmt, 13, now)
    step_and_finalize(stmt)

    let rec : ItemRecord = {
      id,
      item_code: code,
      name: nm,
      spec,
      item_type: itype,
      base_uom_code: uom,
      unit_cost_cents: cost,
      currency: "CNY",
      default_factory_id: fac,
      source_key,
      status: "active",
      notes,
      created_by: actor.userid,
      created_at: now,
      updated_at: now,
    }
    self.append_event("", "", "item", id, "item_created", actor, rec.to_json(true))
    exec_sql(self.conn, "COMMIT")
    rec
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
/// Preview CSV UTF-8 BOM item import: validates UOM, required fields,
/// duplicate item_code, and duplicate source_key (both in DB and within the CSV file).
pub fn Store::preview_items_csv(
  self : Store,
  csv_text : String,
) -> (Array[CsvImportRow], Int32, Int32, Int32, String) raise @plugin_kit.ApiFail {
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest(
      "EMPTY_CSV",
      "CSV 至少需要包含表头与一行数据（列：source_key,item_code,name,spec,item_type,base_uom_code,unit_cost_cents,factory_id）",
    )
  }
  let (uoms, _) = self.list_uoms()
  let valid_uoms : Map[String, Bool] = Map([])
  for u in uoms {
    valid_uoms[u.code.to_upper()] = true
  }

  // Existing item_codes and source_keys in DB
  let existing_codes : Map[String, Bool] = Map([])
  let existing_keys : Map[String, Bool] = Map([])
  let s = prepare_stmt(self.conn, "SELECT item_code, source_key FROM items")
  try {
    while s.step() {
      existing_codes[col_str(s, 0)] = true
      let sk = col_str(s, 1)
      if sk != "" {
        existing_keys[sk] = true
      }
    }
  } catch {
    e => {
      s.finalize() catch { _ => () }
      raise @plugin_kit.Internal("load existing items failed: \{@debug.to_string(e)}")
    }
  }
  s.finalize() catch { _ => () }

  let seen_codes : Map[String, Bool] = Map([])
  let seen_keys : Map[String, Bool] = Map([])
  let preview_rows : Array[CsvImportRow] = []
  let err_csv_rows : Array[Array[String]] = []
  let mut valid_cnt : Int32 = 0
  let mut dup_cnt : Int32 = 0
  let mut err_cnt : Int32 = 0

  for i in 1..<rows.length() {
    let r = rows[i]
    let get = fn(idx : Int) -> String {
      if idx < r.length() {
        r[idx].trim().to_owned()
      } else {
        ""
      }
    }
    let source_key = get(0)
    let item_code = get(1)
    let name = get(2)
    let spec = get(3)
    let item_type = {
      let t = get(4)
      if t == "" { "component" } else { t }
    }
    let base_uom = {
      let u = get(5).to_upper()
      if u == "" { "PCS" } else { u }
    }
    let cost_str = get(6)
    let cost_cents = if cost_str == "" {
      0L
    } else {
      @string.parse_int64(cost_str) catch { _ => -1L }
    }
    let factory_id = {
      let f = get(7)
      if f == "" { "FAC-SZ-01" } else { f }
    }

    let mut row_status = "valid"
    let mut err_msg = ""

    if item_code == "" || name == "" {
      row_status = "error"
      err_msg = "物料编码与名称为必填项"
    } else if !valid_uoms.get(base_uom).unwrap_or(false) {
      row_status = "error"
      err_msg = "未知计量单位: \{base_uom}"
    } else if cost_cents < 0L {
      row_status = "error"
      err_msg = "成本分值必须为非负整数"
    } else if source_key != "" &&
      (existing_keys.get(source_key).unwrap_or(false) ||
      seen_keys.get(source_key).unwrap_or(false)) {
      row_status = "duplicate_source_key"
      err_msg = "来源键重复（已去重跳过）: \{source_key}"
    } else if existing_codes.get(item_code).unwrap_or(false) ||
      seen_codes.get(item_code).unwrap_or(false) {
      row_status = "duplicate_code"
      err_msg = "物料编码已存在: \{item_code}"
    }

    if row_status == "valid" {
      valid_cnt = valid_cnt + 1
      seen_codes[item_code] = true
      if source_key != "" {
        seen_keys[source_key] = true
      }
    } else if row_status == "duplicate_source_key" || row_status == "duplicate_code" {
      dup_cnt = dup_cnt + 1
      err_csv_rows.push([
        (i + 1).to_string(),
        source_key,
        item_code,
        name,
        row_status,
        err_msg,
      ])
    } else {
      err_cnt = err_cnt + 1
      err_csv_rows.push([
        (i + 1).to_string(),
        source_key,
        item_code,
        name,
        row_status,
        err_msg,
      ])
    }

    preview_rows.push({
      row_no: i + 1,
      source_key,
      item_code,
      name,
      spec,
      item_type,
      base_uom_code: base_uom,
      unit_cost_cents: if cost_cents < 0L { 0L } else { cost_cents },
      factory_id,
      status: row_status,
      error: err_msg,
    })
  }

  let error_csv = if err_csv_rows.length() > 0 {
    build_safe_csv(
      ["行号", "来源键", "物料编码", "名称", "状态", "错误说明"],
      err_csv_rows,
    )
  } else {
    ""
  }
  (preview_rows, valid_cnt, dup_cnt, err_cnt, error_csv)
}

///|
pub fn Store::commit_items_csv(
  self : Store,
  csv_text : String,
  actor : AuthUser,
) -> (Int32, Int32, Int32) raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限导入物料主数据")
  }
  let (rows, _, _, _, _) = self.preview_items_csv(csv_text)
  let now = @plugin_kit.now_iso()
  let mut imported : Int32 = 0
  let mut skipped : Int32 = 0
  let mut errors : Int32 = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for r in rows {
      if r.status == "valid" {
        let id = next_id("item")
        let stmt = prepare_stmt(
          self.conn,
          "INSERT INTO items (id, item_code, name, spec, item_type, base_uom_code, unit_cost_cents, currency, default_factory_id, source_key, status, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'CNY', ?, ?, 'active', 'CSV批量导入', ?, ?, ?)",
        )
        bind_str(stmt, 1, id)
        bind_str(stmt, 2, r.item_code)
        bind_str(stmt, 3, r.name)
        bind_str(stmt, 4, r.spec)
        bind_str(stmt, 5, r.item_type)
        bind_str(stmt, 6, r.base_uom_code)
        bind_i64(
          stmt,
          7,
          if actor.can_view_cost() { r.unit_cost_cents } else { 0L },
        )
        bind_str(stmt, 8, r.factory_id)
        bind_str(stmt, 9, r.source_key)
        bind_int(stmt, 10, actor.userid)
        bind_str(stmt, 11, now)
        bind_str(stmt, 12, now)
        step_and_finalize(stmt)
        imported = imported + 1
      } else if r.status == "duplicate_source_key" || r.status == "duplicate_code" {
        skipped = skipped + 1
      } else {
        errors = errors + 1
      }
    }
    let payload : Map[String, Json] = Map([])
    payload["imported"] = Json::number(imported.to_double())
    payload["skipped"] = Json::number(skipped.to_double())
    payload["errors"] = Json::number(errors.to_double())
    self.append_event("", "", "item_batch", "csv_import", "items_csv_imported", actor, Json::object(payload))
    exec_sql(self.conn, "COMMIT")
    (imported, skipped, errors)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
fn read_bom_summary_row(stmt : @sqlite3.Statement) -> BomSummary {
  {
    id: col_str(stmt, 0),
    bom_header_id: col_str(stmt, 1),
    scope: col_str(stmt, 2),
    product_id: col_str(stmt, 3),
    product_code: col_str(stmt, 4),
    product_name: col_str(stmt, 5),
    product_spec: col_str(stmt, 6),
    factory_id: col_str(stmt, 7),
    factory_name: col_str(stmt, 8),
    revision_code: col_str(stmt, 9),
    revision_seq: col_int(stmt, 10),
    bom_type: col_str(stmt, 11),
    status: col_str(stmt, 12),
    version: col_int(stmt, 13),
    base_qty_num: col_i64(stmt, 14),
    base_qty_den: col_i64(stmt, 15),
    base_uom_code: col_str(stmt, 16),
    effective_from: col_str(stmt, 17),
    effective_to: col_str(stmt, 18),
    change_summary: col_str(stmt, 19),
    source_revision_id: col_str(stmt, 20),
    line_count: col_int(stmt, 21),
    approvals_done: col_int(stmt, 22),
    approvals_total: col_int(stmt, 23),
    estimated_cost_cents: col_i64(stmt, 24),
    submitted_by: col_int(stmt, 25),
    submitted_at: col_str(stmt, 26),
    effective_by: col_int(stmt, 27),
    effective_at: col_str(stmt, 28),
    created_by: col_int(stmt, 29),
    created_at: col_str(stmt, 30),
    updated_at: col_str(stmt, 31),
  }
}

///|
const BOM_SUMMARY_SELECT : String =
  #|SELECT r.id, r.bom_header_id, h.scope, h.product_id, i.item_code, i.name, i.spec,
  #|       h.factory_id, h.factory_name, r.revision_code, r.revision_seq, r.bom_type,
  #|       r.status, r.version, r.base_qty_num, r.base_qty_den, r.base_uom_code,
  #|       r.effective_from, r.effective_to, r.change_summary, r.source_revision_id,
  #|       (SELECT COUNT(*) FROM bom_lines bl WHERE bl.bom_revision_id = r.id) AS line_count,
  #|       (SELECT COUNT(*) FROM approvals ap WHERE ap.bom_revision_id = r.id AND ap.status = 'approved') AS approvals_done,
  #|       (SELECT COUNT(*) FROM approvals ap WHERE ap.bom_revision_id = r.id) AS approvals_total,
  #|       COALESCE((SELECT SUM(CASE WHEN bl.is_primary_alt = 1 AND bl.is_default_option = 1 AND bl.line_kind != 'phantom' THEN (bl.qty_num * ci.unit_cost_cents) / CASE WHEN bl.qty_den > 0 THEN bl.qty_den ELSE 1 END ELSE 0 END) FROM bom_lines bl JOIN items ci ON ci.id = bl.component_item_id WHERE bl.bom_revision_id = r.id), 0) AS est_cost,
  #|       r.submitted_by, r.submitted_at, r.effective_by, r.effective_at,
  #|       r.created_by, r.created_at, r.updated_at
  #|FROM bom_revisions r
  #|JOIN bom_headers h ON h.id = r.bom_header_id
  #|JOIN items i ON i.id = h.product_id

///|
pub fn Store::list_boms(
  self : Store,
  q~ : String = "",
  product_id~ : String = "",
  factory_id~ : String = "",
  status~ : String = "",
  bom_type~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[BomSummary], Int64) raise @plugin_kit.ApiFail {
  let p = if page < 1 { 1 } else { page }
  let ps = if page_size < 1 { 20 } else if page_size > 200 { 200 } else { page_size }
  let offset = (p - 1) * ps

  let conds : Array[String] = ["1=1"]
  let params : Array[String] = []
  if q != "" {
    conds.push("(i.item_code LIKE ? OR i.name LIKE ? OR r.revision_code LIKE ? OR h.factory_name LIKE ? OR r.change_summary LIKE ?)")
    let pat = "%\{q}%"
    params.push(pat)
    params.push(pat)
    params.push(pat)
    params.push(pat)
    params.push(pat)
  }
  if product_id != "" && product_id != "all" {
    conds.push("(h.product_id = ? OR i.item_code = ?)")
    params.push(product_id)
    params.push(product_id)
  }
  if factory_id != "" && factory_id != "all" {
    conds.push("h.factory_id = ?")
    params.push(factory_id)
  }
  if status != "" && status != "all" {
    conds.push("r.status = ?")
    params.push(status)
  }
  if bom_type != "" && bom_type != "all" {
    conds.push("r.bom_type = ?")
    params.push(bom_type)
  }
  let where_clause = conds.join(" AND ")

  let cstmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM bom_revisions r JOIN bom_headers h ON h.id = r.bom_header_id JOIN items i ON i.id = h.product_id WHERE \{where_clause}",
  )
  for i, v in params {
    bind_str(cstmt, i + 1, v)
  }
  let mut total = 0L
  try {
    if cstmt.step() {
      total = col_i64(cstmt, 0)
    }
  } catch {
    e => {
      cstmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("count boms failed: \{@debug.to_string(e)}")
    }
  }
  cstmt.finalize() catch { _ => () }

  let stmt = prepare_stmt(
    self.conn,
    "\{BOM_SUMMARY_SELECT} WHERE \{where_clause} ORDER BY CASE r.status WHEN 'effective' THEN 1 WHEN 'reviewing' THEN 2 WHEN 'approved' THEN 3 WHEN 'draft' THEN 4 ELSE 5 END, i.item_code, r.revision_seq DESC LIMIT ? OFFSET ?",
  )
  let mut idx = 1
  for v in params {
    bind_str(stmt, idx, v)
    idx = idx + 1
  }
  bind_int(stmt, idx, ps)
  bind_int(stmt, idx + 1, offset)
  let out : Array[BomSummary] = []
  try {
    while stmt.step() {
      out.push(read_bom_summary_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list boms failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  (out, total)
}

///|
pub fn Store::get_bom_summary(
  self : Store,
  rev_id : String,
) -> BomSummary raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "\{BOM_SUMMARY_SELECT} WHERE r.id = ? LIMIT 1")
  bind_str(stmt, 1, rev_id)
  let mut found : BomSummary? = None
  try {
    if stmt.step() {
      found = Some(read_bom_summary_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get bom summary failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(s) => s
    None => raise @plugin_kit.NotFound("未找到指定的 BOM 版本")
  }
}

///|
pub fn Store::get_bom_lines(
  self : Store,
  rev_id : String,
) -> Array[BomLine] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT l.id, l.bom_revision_id, l.parent_line_id, l.line_no, l.sort_order,
      #|       l.component_item_id, i.item_code, i.name, i.spec, i.item_type, i.base_uom_code, i.unit_cost_cents,
      #|       l.uom_code, l.qty_num, l.qty_den, l.fixed_scrap_num, l.fixed_scrap_den,
      #|       l.scrap_rate_bps, l.tier_scrap_json, l.rounding_mode, l.reference_designator,
      #|       l.line_kind, l.alt_group_code, l.is_primary_alt, l.alt_priority,
      #|       l.feature_group, l.feature_option, l.is_default_option, l.notes,
      #|       l.created_at, l.updated_at
      #|FROM bom_lines l
      #|JOIN items i ON i.id = l.component_item_id
      #|WHERE l.bom_revision_id = ?
      #|ORDER BY l.sort_order ASC, l.line_no ASC, l.id ASC
    ),
  )
  bind_str(stmt, 1, rev_id)
  let out : Array[BomLine] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        bom_revision_id: col_str(stmt, 1),
        parent_line_id: col_str(stmt, 2),
        line_no: col_int(stmt, 3),
        sort_order: col_int(stmt, 4),
        component_item_id: col_str(stmt, 5),
        component_code: col_str(stmt, 6),
        component_name: col_str(stmt, 7),
        component_spec: col_str(stmt, 8),
        component_type: col_str(stmt, 9),
        component_base_uom: col_str(stmt, 10),
        component_unit_cost_cents: col_i64(stmt, 11),
        uom_code: col_str(stmt, 12),
        qty_num: col_i64(stmt, 13),
        qty_den: col_i64(stmt, 14),
        fixed_scrap_num: col_i64(stmt, 15),
        fixed_scrap_den: col_i64(stmt, 16),
        scrap_rate_bps: col_i64(stmt, 17),
        tier_scrap_json: col_str(stmt, 18),
        rounding_mode: col_str(stmt, 19),
        reference_designator: col_str(stmt, 20),
        line_kind: col_str(stmt, 21),
        alt_group_code: col_str(stmt, 22),
        is_primary_alt: col_bool(stmt, 23),
        alt_priority: col_int(stmt, 24),
        feature_group: col_str(stmt, 25),
        feature_option: col_str(stmt, 26),
        is_default_option: col_bool(stmt, 27),
        notes: col_str(stmt, 28),
        created_at: col_str(stmt, 29),
        updated_at: col_str(stmt, 30),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list bom lines failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_bom_detail(
  self : Store,
  rev_id : String,
) -> BomDetail raise @plugin_kit.ApiFail {
  let summary = self.get_bom_summary(rev_id)
  let lines = self.get_bom_lines(rev_id)

  // Alt groups
  let alt_groups : Array[AltGroup] = []
  let s_alt = prepare_stmt(
    self.conn,
    "SELECT id, bom_revision_id, group_code, group_name, strategy, notes FROM alternative_groups WHERE bom_revision_id = ? ORDER BY group_code",
  )
  bind_str(s_alt, 1, rev_id)
  try {
    while s_alt.step() {
      alt_groups.push({
        id: col_str(s_alt, 0),
        bom_revision_id: col_str(s_alt, 1),
        group_code: col_str(s_alt, 2),
        group_name: col_str(s_alt, 3),
        strategy: col_str(s_alt, 4),
        notes: col_str(s_alt, 5),
      })
    }
  } catch {
    _ => ()
  }
  s_alt.finalize() catch { _ => () }

  // Approvals
  let approvals : Array[ApprovalRecord] = []
  let s_ap = prepare_stmt(
    self.conn,
    "SELECT id, bom_revision_id, role, approver_user_id, approver_name, status, comment, decided_at, created_at FROM approvals WHERE bom_revision_id = ? ORDER BY CASE role WHEN 'quality' THEN 1 WHEN 'manufacturing' THEN 2 WHEN 'cost' THEN 3 ELSE 4 END",
  )
  bind_str(s_ap, 1, rev_id)
  try {
    while s_ap.step() {
      approvals.push({
        id: col_str(s_ap, 0),
        bom_revision_id: col_str(s_ap, 1),
        role: col_str(s_ap, 2),
        approver_user_id: col_int(s_ap, 3),
        approver_name: col_str(s_ap, 4),
        status: col_str(s_ap, 5),
        comment: col_str(s_ap, 6),
        decided_at: col_str(s_ap, 7),
        created_at: col_str(s_ap, 8),
      })
    }
  } catch {
    _ => ()
  }
  s_ap.finalize() catch { _ => () }

  // Effectivity
  let mut effectivity : EffectivityRecord? = None
  let s_ef = prepare_stmt(
    self.conn,
    "SELECT id, bom_header_id, bom_revision_id, factory_id, effective_from, effective_to, activated_by, activated_at, superseded_at, superseded_by_revision_id FROM effectivity WHERE bom_revision_id = ? LIMIT 1",
  )
  bind_str(s_ef, 1, rev_id)
  try {
    if s_ef.step() {
      effectivity = Some({
        id: col_str(s_ef, 0),
        bom_header_id: col_str(s_ef, 1),
        bom_revision_id: col_str(s_ef, 2),
        factory_id: col_str(s_ef, 3),
        effective_from: col_str(s_ef, 4),
        effective_to: col_str(s_ef, 5),
        activated_by: col_int(s_ef, 6),
        activated_at: col_str(s_ef, 7),
        superseded_at: col_str(s_ef, 8),
        superseded_by_revision_id: col_str(s_ef, 9),
      })
    }
  } catch {
    _ => ()
  }
  s_ef.finalize() catch { _ => () }

  // Attachments
  let attachments : Array[AttachmentRecord] = []
  let s_att = prepare_stmt(
    self.conn,
    "SELECT id, bom_revision_id, filename, ext, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at FROM attachments WHERE bom_revision_id = ? ORDER BY created_at DESC",
  )
  bind_str(s_att, 1, rev_id)
  try {
    while s_att.step() {
      attachments.push({
        id: col_str(s_att, 0),
        bom_revision_id: col_str(s_att, 1),
        filename: col_str(s_att, 2),
        ext: col_str(s_att, 3),
        mime_type: col_str(s_att, 4),
        size_bytes: col_int(s_att, 5),
        sha256: col_str(s_att, 6),
        uploaded_by: col_int(s_att, 7),
        uploaded_by_name: col_str(s_att, 8),
        created_at: col_str(s_att, 9),
      })
    }
  } catch {
    _ => ()
  }
  s_att.finalize() catch { _ => () }

  // Frozen snapshot
  let mut frozen = ""
  let s_snap = prepare_stmt(
    self.conn,
    "SELECT frozen_snapshot_json FROM bom_revisions WHERE id = ?",
  )
  bind_str(s_snap, 1, rev_id)
  try {
    if s_snap.step() {
      frozen = col_str(s_snap, 0)
    }
  } catch {
    _ => ()
  }
  s_snap.finalize() catch { _ => () }

  // Sibling revisions on same header
  let siblings : Array[BomSummary] = []
  let s_sib = prepare_stmt(
    self.conn,
    "\{BOM_SUMMARY_SELECT} WHERE r.bom_header_id = ? ORDER BY r.revision_seq DESC",
  )
  bind_str(s_sib, 1, summary.bom_header_id)
  try {
    while s_sib.step() {
      siblings.push(read_bom_summary_row(s_sib))
    }
  } catch {
    _ => ()
  }
  s_sib.finalize() catch { _ => () }

  {
    summary,
    lines,
    alt_groups,
    approvals,
    effectivity,
    attachments,
    sibling_revisions: siblings,
    frozen_snapshot_json: frozen,
  }
}

///|
pub fn Store::create_bom(
  self : Store,
  product_id_or_code : String,
  factory_id : String,
  factory_name : String,
  bom_type : String,
  effective_from : String,
  effective_to : String,
  change_summary : String,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限创建 BOM 草稿")
  }
  let item = match self.get_item_by_id_or_code(product_id_or_code) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("指定的产品物料不存在")
  }
  let fac_id = if factory_id == "" { "FAC-SZ-01" } else { factory_id }
  let fac_name = if factory_name != "" {
    factory_name
  } else if fac_id == "FAC-SZ-01" {
    "深圳一厂"
  } else if fac_id == "FAC-SZ-02" {
    "深圳二厂"
  } else if fac_id == "FAC-SUZ-01" {
    "苏州制造中心"
  } else {
    fac_id
  }
  let btype = if bom_type == "MBOM" { "MBOM" } else { "EBOM" }
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // Upsert header by unique (scope, product_id, factory_id)
    let s_hdr = prepare_stmt(
      self.conn,
      "SELECT id FROM bom_headers WHERE scope = 'default' AND product_id = ? AND factory_id = ? LIMIT 1",
    )
    bind_str(s_hdr, 1, item.id)
    bind_str(s_hdr, 2, fac_id)
    let mut header_id = ""
    if step_row(s_hdr) {
      header_id = col_str(s_hdr, 0)
    }
    s_hdr.finalize() catch { _ => () }

    if header_id == "" {
      header_id = next_id("hdr")
      let ins_h = prepare_stmt(
        self.conn,
        "INSERT INTO bom_headers (id, scope, product_id, factory_id, factory_name, bom_type, current_revision_id, notes, created_by, created_at, updated_at) VALUES (?, 'default', ?, ?, ?, ?, '', '', ?, ?, ?)",
      )
      bind_str(ins_h, 1, header_id)
      bind_str(ins_h, 2, item.id)
      bind_str(ins_h, 3, fac_id)
      bind_str(ins_h, 4, fac_name)
      bind_str(ins_h, 5, btype)
      bind_int(ins_h, 6, actor.userid)
      bind_str(ins_h, 7, now)
      bind_str(ins_h, 8, now)
      step_and_finalize(ins_h)
    }

    let s_seq = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(revision_seq), 0) FROM bom_revisions WHERE bom_header_id = ?",
    )
    bind_str(s_seq, 1, header_id)
    let mut next_seq : Int32 = 1
    if step_row(s_seq) {
      next_seq = col_int(s_seq, 0) + 1
    }
    s_seq.finalize() catch { _ => () }

    let rev_code = "R\{next_seq}"
    let rev_id = next_id("rev")
    let ins_r = prepare_stmt(
      self.conn,
      "INSERT INTO bom_revisions (id, bom_header_id, revision_code, revision_seq, bom_type, status, version, base_qty_num, base_qty_den, base_uom_code, effective_from, effective_to, frozen_snapshot_json, change_summary, source_revision_id, submitted_by, submitted_at, effective_by, effective_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', 1, 1, 1, ?, ?, ?, '', ?, '', 0, '', 0, '', ?, ?, ?)",
    )
    bind_str(ins_r, 1, rev_id)
    bind_str(ins_r, 2, header_id)
    bind_str(ins_r, 3, rev_code)
    bind_int(ins_r, 4, next_seq)
    bind_str(ins_r, 5, btype)
    bind_str(ins_r, 6, item.base_uom_code)
    bind_str(ins_r, 7, effective_from)
    bind_str(ins_r, 8, effective_to)
    bind_str(ins_r, 9, change_summary)
    bind_int(ins_r, 10, actor.userid)
    bind_str(ins_r, 11, now)
    bind_str(ins_r, 12, now)
    step_and_finalize(ins_r)

    let ev_payload : Map[String, Json] = Map([])
    ev_payload["productCode"] = Json::string(item.item_code)
    ev_payload["factoryId"] = Json::string(fac_id)
    ev_payload["revisionCode"] = Json::string(rev_code)
    ev_payload["bomType"] = Json::string(btype)
    self.append_event(
      rev_id,
      header_id,
      "bom_revision",
      rev_id,
      "revision_created",
      actor,
      Json::object(ev_payload),
    )
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
fn ensure_draft_mutable(
  rev : BomSummary,
  expected_version : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if rev.status == "effective" || rev.status == "superseded" {
    raise @plugin_kit.Conflict(
      "REVISION_READ_ONLY",
      "已生效或已替代的 BOM 版本为只读快照，请复制新修订版本再编辑",
    )
  }
  if rev.status != "draft" {
    raise @plugin_kit.Conflict(
      "INVALID_STATUS",
      "仅草稿（draft）状态可编辑结构行，当前状态：\{rev.status}",
    )
  }
  if expected_version > 0 && expected_version != rev.version {
    raise @plugin_kit.Conflict(
      "VERSION_CONFLICT",
      "BOM 版本已被他人修改（期望版本 \{expected_version}，当前版本 \{rev.version}），请刷新后重试",
    )
  }
}

///|
pub fn Store::add_bom_line(
  self : Store,
  rev_id : String,
  input : BomLineInput,
  expected_version : Int32,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限编辑 BOM 明细行")
  }
  let rev = self.get_bom_summary(rev_id)
  ensure_draft_mutable(rev, expected_version)
  let comp = match self.get_item_by_id_or_code(input.component_item_id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("子件物料不存在: \{input.component_item_id}")
  }
  let now = @plugin_kit.now_iso()
  let line_id = next_id("ln")
  let uom = if input.uom_code == "" {
    comp.base_uom_code
  } else {
    input.uom_code.to_upper()
  }
  let line_kind = match input.line_kind {
    "standard" | "phantom" | "optional" => input.line_kind
    _ => "standard"
  }
  let rounding = match input.rounding_mode {
    "exact" | "ceil" | "round_half_up" => input.rounding_mode
    _ => "exact"
  }
  let tier_json = if input.tier_scrap_json == "" { "[]" } else { input.tier_scrap_json }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let mut line_no = input.line_no
    let mut sort_order = input.sort_order
    if line_no <= 0 {
      let smax = prepare_stmt(
        self.conn,
        "SELECT COALESCE(MAX(line_no), 0), COALESCE(MAX(sort_order), 0) FROM bom_lines WHERE bom_revision_id = ?",
      )
      bind_str(smax, 1, rev_id)
      if step_row(smax) {
        line_no = col_int(smax, 0) + 10
        sort_order = col_int(smax, 1) + 10
      } else {
        line_no = 10
        sort_order = 10
      }
      smax.finalize() catch { _ => () }
    }
    if sort_order <= 0 {
      sort_order = line_no
    }

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO bom_lines (id, bom_revision_id, parent_line_id, line_no, sort_order, component_item_id, uom_code, qty_num, qty_den, fixed_scrap_num, fixed_scrap_den, scrap_rate_bps, tier_scrap_json, rounding_mode, reference_designator, line_kind, alt_group_code, is_primary_alt, alt_priority, feature_group, feature_option, is_default_option, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, line_id)
    bind_str(ins, 2, rev_id)
    bind_str(ins, 3, input.parent_line_id)
    bind_int(ins, 4, line_no)
    bind_int(ins, 5, sort_order)
    bind_str(ins, 6, comp.id)
    bind_str(ins, 7, uom)
    bind_i64(ins, 8, input.qty_num)
    bind_i64(ins, 9, if input.qty_den == 0L { 1L } else { input.qty_den })
    bind_i64(ins, 10, input.fixed_scrap_num)
    bind_i64(
      ins,
      11,
      if input.fixed_scrap_den <= 0L { 1L } else { input.fixed_scrap_den },
    )
    bind_i64(ins, 12, input.scrap_rate_bps)
    bind_str(ins, 13, tier_json)
    bind_str(ins, 14, rounding)
    bind_str(ins, 15, input.reference_designator)
    bind_str(ins, 16, line_kind)
    bind_str(ins, 17, input.alt_group_code)
    bind_bool(ins, 18, input.is_primary_alt)
    bind_int(
      ins,
      19,
      if input.alt_priority <= 0 { 1 } else { input.alt_priority },
    )
    bind_str(ins, 20, input.feature_group)
    bind_str(ins, 21, input.feature_option)
    bind_bool(ins, 22, input.is_default_option)
    bind_str(ins, 23, input.notes)
    bind_str(ins, 24, now)
    bind_str(ins, 25, now)
    step_and_finalize(ins)

    if input.alt_group_code != "" {
      let ins_ag = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO alternative_groups (id, bom_revision_id, group_code, group_name, strategy, notes) VALUES (?, ?, ?, ?, 'priority', '')",
      )
      bind_str(ins_ag, 1, next_id("alt"))
      bind_str(ins_ag, 2, rev_id)
      bind_str(ins_ag, 3, input.alt_group_code)
      bind_str(ins_ag, 4, input.alt_group_code)
      step_and_finalize(ins_ag)
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, rev_id)
    step_and_finalize(upd)

    let ev : Map[String, Json] = Map([])
    ev["lineId"] = Json::string(line_id)
    ev["lineNo"] = Json::number(line_no.to_double())
    ev["componentCode"] = Json::string(comp.item_code)
    ev["qty"] = Json::string(
      Rational::make(input.qty_num, if input.qty_den == 0L { 1L } else { input.qty_den }).format_fraction(),
    )
    self.append_event(rev_id, rev.bom_header_id, "bom_line", line_id, "line_added", actor, Json::object(ev))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::update_bom_line(
  self : Store,
  rev_id : String,
  line_id : String,
  input : BomLineInput,
  expected_version : Int32,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限编辑 BOM 明细行")
  }
  let rev = self.get_bom_summary(rev_id)
  ensure_draft_mutable(rev, expected_version)
  let comp = match self.get_item_by_id_or_code(input.component_item_id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("子件物料不存在")
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE bom_lines SET parent_line_id = ?, line_no = ?, sort_order = ?, component_item_id = ?, uom_code = ?, qty_num = ?, qty_den = ?, fixed_scrap_num = ?, fixed_scrap_den = ?, scrap_rate_bps = ?, tier_scrap_json = ?, rounding_mode = ?, reference_designator = ?, line_kind = ?, alt_group_code = ?, is_primary_alt = ?, alt_priority = ?, feature_group = ?, feature_option = ?, is_default_option = ?, notes = ?, updated_at = ? WHERE id = ? AND bom_revision_id = ?",
    )
    bind_str(upd, 1, input.parent_line_id)
    bind_int(upd, 2, if input.line_no > 0 { input.line_no } else { 10 })
    bind_int(upd, 3, if input.sort_order > 0 { input.sort_order } else { 10 })
    bind_str(upd, 4, comp.id)
    bind_str(upd, 5, if input.uom_code == "" { comp.base_uom_code } else { input.uom_code.to_upper() })
    bind_i64(upd, 6, input.qty_num)
    bind_i64(upd, 7, if input.qty_den == 0L { 1L } else { input.qty_den })
    bind_i64(upd, 8, input.fixed_scrap_num)
    bind_i64(upd, 9, if input.fixed_scrap_den <= 0L { 1L } else { input.fixed_scrap_den })
    bind_i64(upd, 10, input.scrap_rate_bps)
    bind_str(upd, 11, if input.tier_scrap_json == "" { "[]" } else { input.tier_scrap_json })
    bind_str(upd, 12, input.rounding_mode)
    bind_str(upd, 13, input.reference_designator)
    bind_str(upd, 14, input.line_kind)
    bind_str(upd, 15, input.alt_group_code)
    bind_bool(upd, 16, input.is_primary_alt)
    bind_int(upd, 17, if input.alt_priority <= 0 { 1 } else { input.alt_priority })
    bind_str(upd, 18, input.feature_group)
    bind_str(upd, 19, input.feature_option)
    bind_bool(upd, 20, input.is_default_option)
    bind_str(upd, 21, input.notes)
    bind_str(upd, 22, now)
    bind_str(upd, 23, line_id)
    bind_str(upd, 24, rev_id)
    step_and_finalize(upd)

    let upd_r = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(upd_r, 1, now)
    bind_str(upd_r, 2, rev_id)
    step_and_finalize(upd_r)

    let ev : Map[String, Json] = Map([])
    ev["lineId"] = Json::string(line_id)
    ev["componentCode"] = Json::string(comp.item_code)
    self.append_event(rev_id, rev.bom_header_id, "bom_line", line_id, "line_updated", actor, Json::object(ev))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::delete_bom_line(
  self : Store,
  rev_id : String,
  line_id : String,
  expected_version : Int32,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限删除 BOM 明细行")
  }
  let rev = self.get_bom_summary(rev_id)
  ensure_draft_mutable(rev, expected_version)
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM bom_lines WHERE id = ? AND bom_revision_id = ?",
    )
    bind_str(del, 1, line_id)
    bind_str(del, 2, rev_id)
    step_and_finalize(del)

    let upd_r = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(upd_r, 1, now)
    bind_str(upd_r, 2, rev_id)
    step_and_finalize(upd_r)

    let ev : Map[String, Json] = Map([])
    ev["lineId"] = Json::string(line_id)
    self.append_event(rev_id, rev.bom_header_id, "bom_line", line_id, "line_deleted", actor, Json::object(ev))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::reorder_bom_lines(
  self : Store,
  rev_id : String,
  orders : Array[(String, String, Int32)],
  expected_version : Int32,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限调整 BOM 层级顺序")
  }
  let rev = self.get_bom_summary(rev_id)
  ensure_draft_mutable(rev, expected_version)
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for entry in orders {
      let (lid, pid, sort_ord) = entry
      let upd = prepare_stmt(
        self.conn,
        "UPDATE bom_lines SET parent_line_id = ?, sort_order = ?, updated_at = ? WHERE id = ? AND bom_revision_id = ?",
      )
      bind_str(upd, 1, pid)
      bind_int(upd, 2, sort_ord)
      bind_str(upd, 3, now)
      bind_str(upd, 4, lid)
      bind_str(upd, 5, rev_id)
      step_and_finalize(upd)
    }
    let upd_r = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(upd_r, 1, now)
    bind_str(upd_r, 2, rev_id)
    step_and_finalize(upd_r)
    self.append_event(rev_id, rev.bom_header_id, "bom_revision", rev_id, "lines_reordered", actor, Json::object(Map([])))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
fn dates_overlap(a1 : String, b1 : String, a2 : String, b2 : String) -> Bool {
  // Empty string for b1 or b2 means open-ended (+infinity)
  let cond1 = b1 == "" || a2 == "" || a2 <= b1
  let cond2 = b2 == "" || a1 == "" || a1 <= b2
  cond1 && cond2
}

///|
/// Find active/latest child BOM revision for an item in a factory (used in validation & explosion).
fn Store::find_child_revision_for_item(
  self : Store,
  item_id : String,
  factory_id : String,
  as_of_date : String,
  include_drafts : Bool,
) -> BomSummary? raise @plugin_kit.ApiFail {
  let sql = if include_drafts {
    "\{BOM_SUMMARY_SELECT} WHERE h.product_id = ? AND (h.factory_id = ? OR ? = '') AND r.status IN ('effective', 'approved', 'reviewing', 'draft') ORDER BY CASE r.status WHEN 'effective' THEN 1 WHEN 'approved' THEN 2 WHEN 'reviewing' THEN 3 ELSE 4 END, r.revision_seq DESC LIMIT 1"
  } else {
    "\{BOM_SUMMARY_SELECT} WHERE h.product_id = ? AND h.factory_id = ? AND r.status = 'effective' AND (r.effective_from = '' OR r.effective_from <= ?) AND (r.effective_to = '' OR r.effective_to >= ?) ORDER BY r.revision_seq DESC LIMIT 1"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, item_id)
  bind_str(stmt, 2, factory_id)
  if include_drafts {
    bind_str(stmt, 3, factory_id)
  } else {
    let dt = if as_of_date == "" { "2026-05-01" } else { as_of_date }
    bind_str(stmt, 3, dt)
    bind_str(stmt, 4, dt)
  }
  let mut found : BomSummary? = None
  try {
    if stmt.step() {
      found = Some(read_bom_summary_row(stmt))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
/// Recursive cross-item cycle detector maintaining explicit path.
fn Store::detect_item_cycle(
  self : Store,
  current_item_id : String,
  factory_id : String,
  path_ids : Array[String],
  path_codes : Array[String],
  depth : Int32,
) -> String? raise @plugin_kit.ApiFail {
  if depth > 24 {
    return Some(path_codes.join(" -> ") + " -> [MAX_DEPTH]")
  }
  match self.find_child_revision_for_item(current_item_id, factory_id, "", true) {
    None => None
    Some(child_rev) => {
      let child_lines = self.get_bom_lines(child_rev.id)
      for cl in child_lines {
        let cid = cl.component_item_id
        let next_codes = path_codes.copy()
        next_codes.push(cl.component_code)
        // Check if cid is already in path_ids
        for pid in path_ids {
          if pid == cid {
            return Some(next_codes.join(" -> "))
          }
        }
        let next_ids = path_ids.copy()
        next_ids.push(cid)
        match self.detect_item_cycle(cid, factory_id, next_ids, next_codes, depth + 1) {
          Some(cyc) => return Some(cyc)
          None => ()
        }
      }
      None
    }
  }
}

///|
/// Full BOM validator: checks circular references, orphan nodes, zero/negative qty,
/// unconvertible units, alternative groups without unique primary, mutex option conflicts,
/// empty BOM, and effectivity range overlap.
pub fn Store::validate_revision(
  self : Store,
  rev_id : String,
) -> ValidationReport raise @plugin_kit.ApiFail {
  let rev = self.get_bom_summary(rev_id)
  let lines = self.get_bom_lines(rev_id)
  let issues : Array[ValidationIssue] = []

  if lines.length() == 0 {
    issues.push({
      code: "EMPTY_BOM",
      severity: "error",
      line_id: "",
      line_no: 0,
      item_code: rev.product_code,
      field: "lines",
      message_zh: "BOM 清单至少需要包含一条物料明细行",
      message_en: "BOM revision must contain at least one component line",
      path: rev.product_code,
    })
  }

  let line_map : Map[String, BomLine] = Map([])
  for ln in lines {
    line_map[ln.id] = ln
  }

  // Group trackers
  let alt_primary_cnt : Map[String, Int32] = Map([])
  let alt_first_line : Map[String, BomLine] = Map([])
  let feat_default_cnt : Map[String, Int32] = Map([])
  let feat_first_line : Map[String, BomLine] = Map([])

  for ln in lines {
    // 1. Positive quantity check
    if ln.qty_num <= 0L || ln.qty_den <= 0L {
      issues.push({
        code: "ZERO_OR_NEGATIVE_QTY",
        severity: "error",
        line_id: ln.id,
        line_no: ln.line_no,
        item_code: ln.component_code,
        field: "qty",
        message_zh: "第 \{ln.line_no} 行（\{ln.component_code}）用量分子与分母必须大于 0",
        message_en: "Line \{ln.line_no} (\{ln.component_code}) quantity numerator and denominator must be positive",
        path: "\{rev.product_code} -> \{ln.component_code}",
      })
    }

    // 2. Orphan parent_line_id & intra-revision cycle check
    if ln.parent_line_id != "" {
      if !line_map.contains(ln.parent_line_id) {
        issues.push({
          code: "ORPHAN_NODE",
          severity: "error",
          line_id: ln.id,
          line_no: ln.line_no,
          item_code: ln.component_code,
          field: "parentLineId",
          message_zh: "第 \{ln.line_no} 行（\{ln.component_code}）指向不存在的父行节点 \{ln.parent_line_id}",
          message_en: "Line \{ln.line_no} (\{ln.component_code}) references missing parent line \{ln.parent_line_id}",
          path: "\{rev.product_code} -> ? -> \{ln.component_code}",
        })
      } else {
        // Walk up parent chain to detect intra-BOM cycle
        let mut cur = ln.parent_line_id
        let mut steps = 0
        let mut intra_cycle = false
        while cur != "" && steps <= lines.length() {
          if cur == ln.id {
            intra_cycle = true
            break
          }
          match line_map.get(cur) {
            Some(pl) => cur = pl.parent_line_id
            None => break
          }
          steps = steps + 1
        }
        if intra_cycle {
          issues.push({
            code: "CYCLE_DETECTED",
            severity: "error",
            line_id: ln.id,
            line_no: ln.line_no,
            item_code: ln.component_code,
            field: "parentLineId",
            message_zh: "第 \{ln.line_no} 行（\{ln.component_code}）层级父子结构存在循环引用",
            message_en: "Line \{ln.line_no} (\{ln.component_code}) forms an intra-BOM parent-line cycle",
            path: "\{rev.product_code} -> \{ln.component_code} -> \{ln.component_code}",
          })
        }
      }
    }

    // 3. Direct self-reference or multi-level cross-item cycle detection
    if ln.component_item_id == rev.product_id {
      issues.push({
        code: "CYCLE_DETECTED",
        severity: "error",
        line_id: ln.id,
        line_no: ln.line_no,
        item_code: ln.component_code,
        field: "componentItemId",
        message_zh: "第 \{ln.line_no} 行存在直接循环引用：\{rev.product_code} -> \{ln.component_code}",
        message_en: "Line \{ln.line_no} has direct circular reference: \{rev.product_code} -> \{ln.component_code}",
        path: "\{rev.product_code} -> \{ln.component_code}",
      })
    } else {
      match
        self.detect_item_cycle(
          ln.component_item_id,
          rev.factory_id,
          [rev.product_id, ln.component_item_id],
          [rev.product_code, ln.component_code],
          1,
        ) {
        Some(cycle_path) =>
          issues.push({
            code: "CYCLE_DETECTED",
            severity: "error",
            line_id: ln.id,
            line_no: ln.line_no,
            item_code: ln.component_code,
            field: "componentItemId",
            message_zh: "第 \{ln.line_no} 行（\{ln.component_code}）触发多级循环引用：\{cycle_path}",
            message_en: "Line \{ln.line_no} (\{ln.component_code}) creates a circular reference: \{cycle_path}",
            path: cycle_path,
          })
        None => ()
      }
    }

    // 4. Unit convertibility check
    match self.resolve_uom_factor(ln.uom_code, ln.component_base_uom, rev.factory_id) {
      None =>
        issues.push({
          code: "UOM_UNCONVERTIBLE",
          severity: "error",
          line_id: ln.id,
          line_no: ln.line_no,
          item_code: ln.component_code,
          field: "uomCode",
          message_zh: "第 \{ln.line_no} 行（\{ln.component_code}）用量单位 \{ln.uom_code} 无法换算为主单位 \{ln.component_base_uom}",
          message_en: "Line \{ln.line_no} (\{ln.component_code}) unit \{ln.uom_code} cannot be converted to base unit \{ln.component_base_uom}",
          path: "\{rev.product_code} -> \{ln.component_code}",
        })
      Some(_) => ()
    }

    // 5. Track alternative groups
    if ln.alt_group_code != "" {
      if !alt_first_line.contains(ln.alt_group_code) {
        alt_first_line[ln.alt_group_code] = ln
      }
      let prev = alt_primary_cnt.get(ln.alt_group_code).unwrap_or(0)
      alt_primary_cnt[ln.alt_group_code] = if ln.is_primary_alt { prev + 1 } else { prev }
    }

    // 6. Track mutex feature groups
    if ln.feature_group != "" {
      if !feat_first_line.contains(ln.feature_group) {
        feat_first_line[ln.feature_group] = ln
      }
      let prev = feat_default_cnt.get(ln.feature_group).unwrap_or(0)
      feat_default_cnt[ln.feature_group] = if ln.is_default_option { prev + 1 } else { prev }
    }
  }

  // Evaluate alternative group primary invariant (must be exactly 1)
  for gc, cnt in alt_primary_cnt {
    let ref_ln = alt_first_line.get(gc)
    let lid = match ref_ln { Some(x) => x.id; None => "" }
    let lno = match ref_ln { Some(x) => x.line_no; None => 0 }
    let icode = match ref_ln { Some(x) => x.component_code; None => "" }
    if cnt == 0 {
      issues.push({
        code: "ALT_GROUP_NO_PRIMARY",
        severity: "error",
        line_id: lid,
        line_no: lno,
        item_code: icode,
        field: "altGroupCode",
        message_zh: "替代组「\{gc}」缺少默认主料（必须恰有一个主料）",
        message_en: "Alternative group '\{gc}' has no default primary component (must have exactly one)",
        path: "\{rev.product_code} -> [\{gc}]",
      })
    } else if cnt > 1 {
      issues.push({
        code: "ALT_GROUP_MULTIPLE_PRIMARY",
        severity: "error",
        line_id: lid,
        line_no: lno,
        item_code: icode,
        field: "altGroupCode",
        message_zh: "替代组「\{gc}」配置了 \{cnt} 个主料（必须恰有一个默认主料）",
        message_en: "Alternative group '\{gc}' has \{cnt} primary components (must have exactly one)",
        path: "\{rev.product_code} -> [\{gc}]",
      })
    }
  }

  // Evaluate mutex feature group invariant (at most 1 default option selected)
  for fg, cnt in feat_default_cnt {
    if cnt > 1 {
      let ref_ln = feat_first_line.get(fg)
      let lid = match ref_ln { Some(x) => x.id; None => "" }
      let lno = match ref_ln { Some(x) => x.line_no; None => 0 }
      let icode = match ref_ln { Some(x) => x.component_code; None => "" }
      issues.push({
        code: "MUTEX_FEATURE_CONFLICT",
        severity: "error",
        line_id: lid,
        line_no: lno,
        item_code: icode,
        field: "featureGroup",
        message_zh: "互斥特征组「\{fg}」同时默认命中 \{cnt} 个选项，违反互斥约束",
        message_en: "Mutually exclusive feature group '\{fg}' has \{cnt} default options enabled simultaneously",
        path: "\{rev.product_code} -> [\{fg}]",
      })
    }
  }

  // 7. Effectivity date overlap check against other effective revisions on same header + factory
  if rev.effective_from != "" && rev.status != "effective" && rev.status != "superseded" {
    let s_ov = prepare_stmt(
      self.conn,
      "SELECT r.revision_code, r.effective_from, r.effective_to FROM bom_revisions r WHERE r.bom_header_id = ? AND r.id != ? AND r.status = 'effective'",
    )
    bind_str(s_ov, 1, rev.bom_header_id)
    bind_str(s_ov, 2, rev.id)
    try {
      while s_ov.step() {
        let other_code = col_str(s_ov, 0)
        let ofrom = col_str(s_ov, 1)
        let oto = col_str(s_ov, 2)
        if dates_overlap(rev.effective_from, rev.effective_to, ofrom, oto) {
          let to_lbl = if rev.effective_to == "" { "长期" } else { rev.effective_to }
          let oto_lbl = if oto == "" { "长期" } else { oto }
          issues.push({
            code: "EFFECTIVITY_OVERLAP",
            severity: "error",
            line_id: "",
            line_no: 0,
            item_code: rev.product_code,
            field: "effectiveFrom",
            message_zh: "生效区间 [\{rev.effective_from} ~ \{to_lbl}] 与已生效版本 \{other_code} [\{ofrom} ~ \{oto_lbl}] 重叠",
            message_en: "Effectivity window overlaps with active revision \{other_code}",
            path: "\{rev.product_code}@\{rev.factory_id}",
          })
        }
      }
    } catch {
      _ => ()
    }
    s_ov.finalize() catch { _ => () }
  }

  let mut err_cnt : Int32 = 0
  let mut warn_cnt : Int32 = 0
  for iss in issues {
    if iss.severity == "error" {
      err_cnt = err_cnt + 1
    } else {
      warn_cnt = warn_cnt + 1
    }
  }
  {
    bom_revision_id: rev_id,
    valid: err_cnt == 0,
    error_count: err_cnt,
    warning_count: warn_cnt,
    issues,
    checked_at: @plugin_kit.now_iso(),
  }
}

///|
pub fn build_validation_error_csv(report : ValidationReport) -> String {
  let rows : Array[Array[String]] = []
  for iss in report.issues {
    rows.push([
      iss.line_no.to_string(),
      iss.item_code,
      iss.code,
      iss.severity,
      iss.field,
      iss.path,
      iss.message_zh,
    ])
  }
  build_safe_csv(
    ["行号", "物料编码", "错误码", "级别", "字段", "追溯路径", "说明"],
    rows,
  )
}

///|
pub fn Store::submit_revision(
  self : Store,
  rev_id : String,
  expected_version : Int32,
  actor : AuthUser,
) -> (BomDetail, ValidationReport) raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限提交评审")
  }
  let rev = self.get_bom_summary(rev_id)
  ensure_draft_mutable(rev, expected_version)

  let report = self.validate_revision(rev_id)
  if !report.valid {
    return (self.get_bom_detail(rev_id), report)
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET status = 'reviewing', version = version + 1, submitted_by = ?, submitted_at = ?, updated_at = ? WHERE id = ? AND status = 'draft' AND version = ?",
    )
    bind_int(upd, 1, actor.userid)
    bind_str(upd, 2, now)
    bind_str(upd, 3, now)
    bind_str(upd, 4, rev_id)
    bind_int(upd, 5, rev.version)
    step_and_finalize(upd)

    // Reset parallel approval records for quality, manufacturing, cost
    let del_ap = prepare_stmt(self.conn, "DELETE FROM approvals WHERE bom_revision_id = ?")
    bind_str(del_ap, 1, rev_id)
    step_and_finalize(del_ap)

    let roles = ["quality", "manufacturing", "cost"]
    for role in roles {
      let ins_ap = prepare_stmt(
        self.conn,
        "INSERT INTO approvals (id, bom_revision_id, role, approver_user_id, approver_name, status, comment, decided_at, created_at) VALUES (?, ?, ?, 0, '', 'pending', '', '', ?)",
      )
      bind_str(ins_ap, 1, next_id("ap"))
      bind_str(ins_ap, 2, rev_id)
      bind_str(ins_ap, 3, role)
      bind_str(ins_ap, 4, now)
      step_and_finalize(ins_ap)
    }

    let payload : Map[String, Json] = Map([])
    payload["revisionCode"] = Json::string(rev.revision_code)
    payload["productCode"] = Json::string(rev.product_code)
    self.append_event(rev_id, rev.bom_header_id, "bom_revision", rev_id, "revision_submitted", actor, Json::object(payload))
    self.enqueue_outbox("bom.revision.submitted", rev_id, Json::object(payload))
    exec_sql(self.conn, "COMMIT")
    (self.get_bom_detail(rev_id), report)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::withdraw_revision(
  self : Store,
  rev_id : String,
  expected_version : Int32,
  reason : String,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限撤回评审")
  }
  let rev = self.get_bom_summary(rev_id)
  if rev.status == "effective" || rev.status == "superseded" {
    raise @plugin_kit.Conflict("REVISION_READ_ONLY", "已生效版本不可撤回，请复制创建新修订版本替代")
  }
  if rev.status != "reviewing" && rev.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_STATUS", "仅评审中或已批准未生效版本可撤回草稿")
  }
  if expected_version > 0 && expected_version != rev.version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "版本冲突，请刷新后重试")
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET status = 'draft', version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, rev_id)
    step_and_finalize(upd)

    let del_ap = prepare_stmt(self.conn, "DELETE FROM approvals WHERE bom_revision_id = ?")
    bind_str(del_ap, 1, rev_id)
    step_and_finalize(del_ap)

    let ev : Map[String, Json] = Map([])
    ev["reason"] = Json::string(reason)
    self.append_event(rev_id, rev.bom_header_id, "bom_revision", rev_id, "revision_withdrawn", actor, Json::object(ev))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::approve_revision(
  self : Store,
  rev_id : String,
  role : String,
  decision : String,
  comment : String,
  expected_version : Int32,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  let r = match role {
    "quality" | "manufacturing" | "cost" => role
    _ => raise @plugin_kit.BadRequest("INVALID_ROLE", "会签角色必须为 quality / manufacturing / cost")
  }
  if !actor.can_approve_role(r) {
    raise @plugin_kit.Forbidden("当前用户无权代表 \{r} 角色执行会签")
  }
  let dec = match decision {
    "approved" | "rejected" => decision
    _ => raise @plugin_kit.BadRequest("INVALID_DECISION", "审批结论必须为 approved 或 rejected")
  }
  let rev = self.get_bom_summary(rev_id)
  if rev.status != "reviewing" {
    raise @plugin_kit.Conflict("INVALID_STATUS", "当前版本不处于评审会签（reviewing）状态")
  }
  if expected_version > 0 && expected_version != rev.version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "版本冲突，请刷新后重试")
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let upd_ap = prepare_stmt(
      self.conn,
      "UPDATE approvals SET approver_user_id = ?, approver_name = ?, status = ?, comment = ?, decided_at = ? WHERE bom_revision_id = ? AND role = ?",
    )
    bind_int(upd_ap, 1, actor.userid)
    bind_str(upd_ap, 2, actor.nickname)
    bind_str(upd_ap, 3, dec)
    bind_str(upd_ap, 4, comment)
    bind_str(upd_ap, 5, now)
    bind_str(upd_ap, 6, rev_id)
    bind_str(upd_ap, 7, r)
    step_and_finalize(upd_ap)

    let mut next_status = "reviewing"
    if dec == "rejected" {
      next_status = "draft"
    } else {
      // Check if all approvals are now approved
      let chk = prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM approvals WHERE bom_revision_id = ? AND status != 'approved'",
      )
      bind_str(chk, 1, rev_id)
      let mut pending_cnt = 1L
      if step_row(chk) {
        pending_cnt = col_i64(chk, 0)
      }
      chk.finalize() catch { _ => () }
      if pending_cnt == 0L {
        next_status = "approved"
      }
    }

    let upd_r = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET status = ?, version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(upd_r, 1, next_status)
    bind_str(upd_r, 2, now)
    bind_str(upd_r, 3, rev_id)
    step_and_finalize(upd_r)

    let ev : Map[String, Json] = Map([])
    ev["role"] = Json::string(r)
    ev["decision"] = Json::string(dec)
    ev["comment"] = Json::string(comment)
    ev["nextStatus"] = Json::string(next_status)
    self.append_event(rev_id, rev.bom_header_id, "approval", rev_id, "approval_\{dec}", actor, Json::object(ev))
    if next_status == "approved" {
      self.enqueue_outbox("bom.revision.approved", rev_id, Json::object(ev))
    }
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
/// Atomically activate an `approved` revision into `effective`.
/// Checks optimistic version AND non-overlapping effectivity windows inside BEGIN IMMEDIATE
/// so concurrent activations allow strictly ONE winner (loser receives 409 Conflict).
pub fn Store::activate_effective(
  self : Store,
  rev_id : String,
  effective_from : String,
  effective_to : String,
  expected_version : Int32,
  supersede_existing : Bool,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.is_admin && !actor.is_manufacturing && !actor.is_engineer {
    raise @plugin_kit.Forbidden("无权限执行 BOM 版本生效操作")
  }
  let detail_before = self.get_bom_detail(rev_id)
  let rev = detail_before.summary
  let eff_from = if effective_from != "" {
    effective_from
  } else if rev.effective_from != "" {
    rev.effective_from
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let eff_to = if effective_to != "" { effective_to } else { rev.effective_to }
  if eff_to != "" && eff_to < eff_from {
    raise @plugin_kit.BadRequest("INVALID_DATE_RANGE", "失效日期不能早于生效日期")
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // Re-read status and version inside IMMEDIATE lock to prevent race condition!
    let s_chk = prepare_stmt(
      self.conn,
      "SELECT status, version FROM bom_revisions WHERE id = ?",
    )
    bind_str(s_chk, 1, rev_id)
    let mut cur_status = ""
    let mut cur_ver : Int32 = 0
    if step_row(s_chk) {
      cur_status = col_str(s_chk, 0)
      cur_ver = col_int(s_chk, 1)
    }
    s_chk.finalize() catch { _ => () }

    if cur_status == "effective" {
      raise @plugin_kit.Conflict("ALREADY_EFFECTIVE", "该版本已由其他请求生效，不能重复生效")
    }
    if cur_status != "approved" {
      raise @plugin_kit.Conflict(
        "INVALID_STATUS",
        "仅已完成全部会签批准（approved）的版本方可执行生效，当前状态：\{cur_status}",
      )
    }
    if expected_version > 0 && expected_version != cur_ver {
      raise @plugin_kit.Conflict(
        "VERSION_CONFLICT",
        "版本并发冲突（期望版本 \{expected_version}，当前版本 \{cur_ver}）",
      )
    }

    // Check overlapping effective revisions on the same header + factory
    let s_ov = prepare_stmt(
      self.conn,
      "SELECT id, revision_code, effective_from, effective_to FROM bom_revisions WHERE bom_header_id = ? AND id != ? AND status = 'effective'",
    )
    bind_str(s_ov, 1, rev.bom_header_id)
    bind_str(s_ov, 2, rev_id)
    let overlapping_ids : Array[(String, String)] = []
    while step_row(s_ov) {
      let oid = col_str(s_ov, 0)
      let ocode = col_str(s_ov, 1)
      let ofrom = col_str(s_ov, 2)
      let oto = col_str(s_ov, 3)
      if dates_overlap(eff_from, eff_to, ofrom, oto) {
        overlapping_ids.push((oid, ocode))
      }
    }
    s_ov.finalize() catch { _ => () }

    if overlapping_ids.length() > 0 && !supersede_existing {
      let (_, ocode) = overlapping_ids[0]
      raise @plugin_kit.Conflict(
        "EFFECTIVITY_OVERLAP",
        "同一工厂生效区间与当前有效版本 \{ocode} 重叠，请调整生效日期或勾选替代旧版本",
      )
    }

    // Supersede overlapping active revisions when explicitly confirmed
    for ov in overlapping_ids {
      let (oid, _) = ov
      let sup_r = prepare_stmt(
        self.conn,
        "UPDATE bom_revisions SET status = 'superseded', version = version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(sup_r, 1, now)
      bind_str(sup_r, 2, oid)
      step_and_finalize(sup_r)

      let sup_e = prepare_stmt(
        self.conn,
        "UPDATE effectivity SET superseded_at = ?, superseded_by_revision_id = ? WHERE bom_revision_id = ?",
      )
      bind_str(sup_e, 1, now)
      bind_str(sup_e, 2, rev_id)
      bind_str(sup_e, 3, oid)
      step_and_finalize(sup_e)
    }

    // Freeze immutable snapshot of structure and sign-off evidence
    let snap_obj : Map[String, Json] = Map([])
    snap_obj["frozenAt"] = Json::string(now)
    snap_obj["activatedBy"] = Json::string(actor.nickname)
    snap_obj["revisionCode"] = Json::string(rev.revision_code)
    snap_obj["factoryId"] = Json::string(rev.factory_id)
    snap_obj["effectiveFrom"] = Json::string(eff_from)
    snap_obj["effectiveTo"] = Json::string(eff_to)
    snap_obj["lines"] = Json::array(detail_before.lines.map(l => l.to_json(true)))
    snap_obj["approvals"] = Json::array(detail_before.approvals.map(a => a.to_json()))
    let frozen_json = Json::object(snap_obj).stringify()

    let upd_r = prepare_stmt(
      self.conn,
      "UPDATE bom_revisions SET status = 'effective', version = version + 1, effective_from = ?, effective_to = ?, frozen_snapshot_json = ?, effective_by = ?, effective_at = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(upd_r, 1, eff_from)
    bind_str(upd_r, 2, eff_to)
    bind_str(upd_r, 3, frozen_json)
    bind_int(upd_r, 4, actor.userid)
    bind_str(upd_r, 5, now)
    bind_str(upd_r, 6, now)
    bind_str(upd_r, 7, rev_id)
    step_and_finalize(upd_r)

    let ins_ef = prepare_stmt(
      self.conn,
      "INSERT INTO effectivity (id, bom_header_id, bom_revision_id, factory_id, effective_from, effective_to, activated_by, activated_at, superseded_at, superseded_by_revision_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '')",
    )
    bind_str(ins_ef, 1, next_id("eff"))
    bind_str(ins_ef, 2, rev.bom_header_id)
    bind_str(ins_ef, 3, rev_id)
    bind_str(ins_ef, 4, rev.factory_id)
    bind_str(ins_ef, 5, eff_from)
    bind_str(ins_ef, 6, eff_to)
    bind_int(ins_ef, 7, actor.userid)
    bind_str(ins_ef, 8, now)
    step_and_finalize(ins_ef)

    let upd_h = prepare_stmt(
      self.conn,
      "UPDATE bom_headers SET current_revision_id = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(upd_h, 1, rev_id)
    bind_str(upd_h, 2, now)
    bind_str(upd_h, 3, rev.bom_header_id)
    step_and_finalize(upd_h)

    let ev : Map[String, Json] = Map([])
    ev["effectiveFrom"] = Json::string(eff_from)
    ev["effectiveTo"] = Json::string(eff_to)
    ev["supersededCount"] = Json::number(overlapping_ids.length().to_double())
    self.append_event(rev_id, rev.bom_header_id, "bom_revision", rev_id, "revision_activated", actor, Json::object(ev))
    self.enqueue_outbox("bom.revision.effective", rev_id, Json::object(ev))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::copy_revision(
  self : Store,
  source_rev_id : String,
  target_factory_id : String,
  target_factory_name : String,
  target_bom_type : String,
  change_summary : String,
  actor : AuthUser,
) -> BomDetail raise @plugin_kit.ApiFail {
  if !actor.can_edit_bom() {
    raise @plugin_kit.Forbidden("无权限复制 BOM 版本")
  }
  let src = self.get_bom_detail(source_rev_id)
  let fac_id = if target_factory_id == "" {
    src.summary.factory_id
  } else {
    target_factory_id
  }
  let fac_name = if target_factory_name != "" {
    target_factory_name
  } else if fac_id == src.summary.factory_id {
    src.summary.factory_name
  } else {
    fac_id
  }
  let btype = if target_bom_type == "EBOM" || target_bom_type == "MBOM" {
    target_bom_type
  } else {
    src.summary.bom_type
  }
  let summary_text = if change_summary != "" {
    change_summary
  } else {
    "基于 \{src.summary.revision_code} 复制的新修订草稿"
  }
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // Find or create header
    let s_hdr = prepare_stmt(
      self.conn,
      "SELECT id FROM bom_headers WHERE scope = 'default' AND product_id = ? AND factory_id = ? LIMIT 1",
    )
    bind_str(s_hdr, 1, src.summary.product_id)
    bind_str(s_hdr, 2, fac_id)
    let mut header_id = ""
    if step_row(s_hdr) {
      header_id = col_str(s_hdr, 0)
    }
    s_hdr.finalize() catch { _ => () }

    if header_id == "" {
      header_id = next_id("hdr")
      let ins_h = prepare_stmt(
        self.conn,
        "INSERT INTO bom_headers (id, scope, product_id, factory_id, factory_name, bom_type, current_revision_id, notes, created_by, created_at, updated_at) VALUES (?, 'default', ?, ?, ?, ?, '', '', ?, ?, ?)",
      )
      bind_str(ins_h, 1, header_id)
      bind_str(ins_h, 2, src.summary.product_id)
      bind_str(ins_h, 3, fac_id)
      bind_str(ins_h, 4, fac_name)
      bind_str(ins_h, 5, btype)
      bind_int(ins_h, 6, actor.userid)
      bind_str(ins_h, 7, now)
      bind_str(ins_h, 8, now)
      step_and_finalize(ins_h)
    }

    let s_seq = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(revision_seq), 0) FROM bom_revisions WHERE bom_header_id = ?",
    )
    bind_str(s_seq, 1, header_id)
    let mut next_seq : Int32 = 1
    if step_row(s_seq) {
      next_seq = col_int(s_seq, 0) + 1
    }
    s_seq.finalize() catch { _ => () }

    let rev_code = "R\{next_seq}"
    let new_rev_id = next_id("rev")
    let ins_r = prepare_stmt(
      self.conn,
      "INSERT INTO bom_revisions (id, bom_header_id, revision_code, revision_seq, bom_type, status, version, base_qty_num, base_qty_den, base_uom_code, effective_from, effective_to, frozen_snapshot_json, change_summary, source_revision_id, submitted_by, submitted_at, effective_by, effective_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?, '', '', '', ?, ?, 0, '', 0, '', ?, ?, ?)",
    )
    bind_str(ins_r, 1, new_rev_id)
    bind_str(ins_r, 2, header_id)
    bind_str(ins_r, 3, rev_code)
    bind_int(ins_r, 4, next_seq)
    bind_str(ins_r, 5, btype)
    bind_i64(ins_r, 6, src.summary.base_qty_num)
    bind_i64(ins_r, 7, src.summary.base_qty_den)
    bind_str(ins_r, 8, src.summary.base_uom_code)
    bind_str(ins_r, 9, summary_text)
    bind_str(ins_r, 10, source_rev_id)
    bind_int(ins_r, 11, actor.userid)
    bind_str(ins_r, 12, now)
    bind_str(ins_r, 13, now)
    step_and_finalize(ins_r)

    // Copy alternative groups
    for ag in src.alt_groups {
      let ins_ag = prepare_stmt(
        self.conn,
        "INSERT INTO alternative_groups (id, bom_revision_id, group_code, group_name, strategy, notes) VALUES (?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins_ag, 1, next_id("alt"))
      bind_str(ins_ag, 2, new_rev_id)
      bind_str(ins_ag, 3, ag.group_code)
      bind_str(ins_ag, 4, ag.group_name)
      bind_str(ins_ag, 5, ag.strategy)
      bind_str(ins_ag, 6, ag.notes)
      step_and_finalize(ins_ag)
    }

    // Copy lines preserving parent_line_id mapping
    let id_map : Map[String, String] = Map([])
    for ln in src.lines {
      id_map[ln.id] = next_id("ln")
    }
    for ln in src.lines {
      let new_lid = id_map.get(ln.id).unwrap_or(next_id("ln"))
      let new_pid = if ln.parent_line_id == "" {
        ""
      } else {
        id_map.get(ln.parent_line_id).unwrap_or("")
      }
      let ins_l = prepare_stmt(
        self.conn,
        "INSERT INTO bom_lines (id, bom_revision_id, parent_line_id, line_no, sort_order, component_item_id, uom_code, qty_num, qty_den, fixed_scrap_num, fixed_scrap_den, scrap_rate_bps, tier_scrap_json, rounding_mode, reference_designator, line_kind, alt_group_code, is_primary_alt, alt_priority, feature_group, feature_option, is_default_option, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ins_l, 1, new_lid)
      bind_str(ins_l, 2, new_rev_id)
      bind_str(ins_l, 3, new_pid)
      bind_int(ins_l, 4, ln.line_no)
      bind_int(ins_l, 5, ln.sort_order)
      bind_str(ins_l, 6, ln.component_item_id)
      bind_str(ins_l, 7, ln.uom_code)
      bind_i64(ins_l, 8, ln.qty_num)
      bind_i64(ins_l, 9, ln.qty_den)
      bind_i64(ins_l, 10, ln.fixed_scrap_num)
      bind_i64(ins_l, 11, ln.fixed_scrap_den)
      bind_i64(ins_l, 12, ln.scrap_rate_bps)
      bind_str(ins_l, 13, ln.tier_scrap_json)
      bind_str(ins_l, 14, ln.rounding_mode)
      bind_str(ins_l, 15, ln.reference_designator)
      bind_str(ins_l, 16, ln.line_kind)
      bind_str(ins_l, 17, ln.alt_group_code)
      bind_bool(ins_l, 18, ln.is_primary_alt)
      bind_int(ins_l, 19, ln.alt_priority)
      bind_str(ins_l, 20, ln.feature_group)
      bind_str(ins_l, 21, ln.feature_option)
      bind_bool(ins_l, 22, ln.is_default_option)
      bind_str(ins_l, 23, ln.notes)
      bind_str(ins_l, 24, now)
      bind_str(ins_l, 25, now)
      step_and_finalize(ins_l)
    }

    let ev : Map[String, Json] = Map([])
    ev["sourceRevisionId"] = Json::string(source_rev_id)
    ev["sourceRevisionCode"] = Json::string(src.summary.revision_code)
    ev["newRevisionCode"] = Json::string(rev_code)
    ev["factoryId"] = Json::string(fac_id)
    ev["bomType"] = Json::string(btype)
    self.append_event(new_rev_id, header_id, "bom_revision", new_rev_id, "revision_copied", actor, Json::object(ev))
    exec_sql(self.conn, "COMMIT")
    self.get_bom_detail(new_rev_id)
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
/// Select lines from a revision after resolving alternative groups and mutex features.
fn filter_effective_lines(
  lines : Array[BomLine],
  alt_strategy : String,
  selected_features : Map[String, String],
) -> Array[(BomLine, Bool)] {
  // Determine winning line ID per alternative group
  let alt_buckets : Map[String, Array[BomLine]] = Map([])
  for ln in lines {
    if ln.alt_group_code != "" {
      match alt_buckets.get(ln.alt_group_code) {
        Some(arr) => arr.push(ln)
        None => alt_buckets[ln.alt_group_code] = [ln]
      }
    }
  }
  let alt_winners : Map[String, (String, Bool)] = Map([])
  for gc, arr in alt_buckets {
    if arr.length() == 0 {
      continue
    }
    let mut chosen = arr[0]
    let mut via_alt = false
    if alt_strategy == "substitute" {
      let mut found_sub = false
      for cand in arr {
        if !cand.is_primary_alt {
          if !found_sub || cand.alt_priority < chosen.alt_priority {
            chosen = cand
            found_sub = true
            via_alt = true
          }
        }
      }
      if !found_sub {
        for cand in arr {
          if cand.is_primary_alt {
            chosen = cand
            break
          }
        }
      }
    } else if alt_strategy == "lowest_cost" {
      for cand in arr {
        if cand.component_unit_cost_cents < chosen.component_unit_cost_cents {
          chosen = cand
        }
      }
      via_alt = !chosen.is_primary_alt
    } else {
      // primary
      for cand in arr {
        if cand.is_primary_alt {
          chosen = cand
          break
        }
      }
    }
    alt_winners[gc] = (chosen.id, via_alt)
  }

  let out : Array[(BomLine, Bool)] = []
  for ln in lines {
    let mut via_alt = false
    if ln.alt_group_code != "" {
      match alt_winners.get(ln.alt_group_code) {
        Some((wid, va)) =>
          if wid != ln.id {
            continue
          } else {
            via_alt = va
          }
        None => ()
      }
    }
    if ln.feature_group != "" {
      match selected_features.get(ln.feature_group) {
        Some(sel) =>
          if sel != ln.feature_option {
            continue
          }
        None =>
          if !ln.is_default_option {
            continue
          }
      }
    }
    out.push((ln, via_alt))
  }
  out
}

///|
/// Exact rational multi-level BOM explosion engine.
/// Preserves exact fractions, applies UOM conversions, fixed/percentage/tiered scrap,
/// expands phantoms and effective sub-BOMs as of `as_of_date`, and tracks full parent paths.
pub fn Store::explode_revision(
  self : Store,
  rev_id : String,
  quantity : Rational,
  as_of_date : String,
  factory_override : String,
  alt_strategy : String,
  selected_features : Map[String, String],
  include_phantoms : Bool,
) -> ExplosionResult raise @plugin_kit.ApiFail {
  let rev = self.get_bom_summary(rev_id)
  if quantity.num <= 0L {
    raise @plugin_kit.BadRequest("INVALID_QUANTITY", "展开数量必须大于 0")
  }
  let eff_factory = if factory_override != "" { factory_override } else { rev.factory_id }
  let eff_date = if as_of_date != "" {
    as_of_date
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let strategy = match alt_strategy {
    "substitute" | "lowest_cost" => alt_strategy
    _ => "primary"
  }

  let nodes : Array[ExplosionNode] = []
  let rollup_order : Array[String] = []
  let rollup_map : Map[String, ExplosionRollup] = Map([])

  let add_rollup = fn(
    item_id : String,
    item_code : String,
    item_name : String,
    spec : String,
    base_uom : String,
    net : Rational,
    scrap : Rational,
    gross : Rational,
    rounded : Rational,
    source_label : String,
    unit_cost_cents : Int64,
  ) {
    match rollup_map.get(item_id) {
      Some(prev) => {
        let srcs = prev.parent_sources.copy()
        let mut exists = false
        for s in srcs {
          if s == source_label {
            exists = true
            break
          }
        }
        if !exists {
          srcs.push(source_label)
        }
        let next_gross = prev.total_gross.add(gross)
        let next_cost = next_gross.mul(Rational::from_int(unit_cost_cents)).round_half_up_i64()
        rollup_map[item_id] = {
          ..prev,
          total_net: prev.total_net.add(net),
          total_scrap: prev.total_scrap.add(scrap),
          total_gross: next_gross,
          total_rounded: prev.total_rounded.add(rounded),
          parent_sources: srcs,
          total_cost_cents: next_cost,
        }
      }
      None => {
        rollup_order.push(item_id)
        let cost = gross.mul(Rational::from_int(unit_cost_cents)).round_half_up_i64()
        rollup_map[item_id] = {
          item_id,
          item_code,
          item_name,
          spec,
          base_uom,
          total_net: net,
          total_scrap: scrap,
          total_gross: gross,
          total_rounded: rounded,
          parent_sources: [source_label],
          unit_cost_cents,
          total_cost_cents: cost,
        }
      }
    }
  }

  // Recursive walker
  fn walk_lines(
    store : Store,
    all_lines : Array[BomLine],
    parent_line_id : String,
    parent_item_code : String,
    parent_path : String,
    parent_qty : Rational,
    level : Int32,
    visited_items : Array[String],
  ) -> Unit raise @plugin_kit.ApiFail {
    if level > 16 {
      raise @plugin_kit.Conflict("CYCLE_DETECTED", "展开深度超限，疑似存在循环引用：\{parent_path}")
    }
    let siblings : Array[BomLine] = []
    for ln in all_lines {
      if ln.parent_line_id == parent_line_id {
        siblings.push(ln)
      }
    }
    let selected = filter_effective_lines(siblings, strategy, selected_features)

    for entry in selected {
      let (ln, via_alt) = entry
      // Cycle check on item
      for v in visited_items {
        if v == ln.component_item_id {
          raise @plugin_kit.Conflict(
            "CYCLE_DETECTED",
            "展开检测到循环引用：\{parent_path} -> \{ln.component_code}",
          )
        }
      }

      let conv = match store.resolve_uom_factor(ln.uom_code, ln.component_base_uom, eff_factory) {
        Some(f) => f
        None =>
          raise @plugin_kit.BadRequest(
            "UOM_UNCONVERTIBLE",
            "物料 \{ln.component_code} 单位 \{ln.uom_code} 无法换算为 \{ln.component_base_uom}",
          )
      }
      let per_parent_raw = Rational::make(ln.qty_num, ln.qty_den)
      let per_parent_base = per_parent_raw.mul(conv)
      let net_qty = parent_qty.mul(per_parent_base)

      // Determine effective scrap rate bps (supports tiered scrap!)
      let mut eff_bps = ln.scrap_rate_bps
      let tiers = parse_tier_scrap_json(ln.tier_scrap_json)
      let net_ceil = net_qty.ceil_i64()
      let mut best_tier_min = -1L
      for t in tiers {
        if net_ceil >= t.min_qty && t.min_qty > best_tier_min {
          best_tier_min = t.min_qty
          eff_bps = t.rate_bps
        }
      }

      let fixed_scrap = Rational::make(ln.fixed_scrap_num, ln.fixed_scrap_den).mul(conv)
      let pct_scrap = net_qty.scrap_delta_bps(eff_bps)
      let scrap_qty = pct_scrap.add(fixed_scrap)
      let gross_qty = net_qty.add(scrap_qty)
      let rounded_qty = gross_qty.apply_rounding(ln.rounding_mode)

      // Check intra-BOM children or child item's effective BOM
      let mut has_intra_children = false
      for cand in all_lines {
        if cand.parent_line_id == ln.id {
          has_intra_children = true
          break
        }
      }
      let child_bom = if ln.line_kind != "phantom" {
        store.find_child_revision_for_item(ln.component_item_id, eff_factory, eff_date, false)
      } else {
        None
      }
      let is_phantom = ln.line_kind == "phantom" || ln.component_type == "phantom"
      let ext_cost = if is_phantom {
        0L
      } else {
        gross_qty.mul(Rational::from_int(ln.component_unit_cost_cents)).round_half_up_i64()
      }

      if !is_phantom || include_phantoms {
        nodes.push({
          level,
          line_id: ln.id,
          parent_item_code,
          parent_path,
          item_id: ln.component_item_id,
          item_code: ln.component_code,
          item_name: ln.component_name,
          spec: ln.component_spec,
          line_kind: ln.line_kind,
          alt_group_code: ln.alt_group_code,
          selected_via_alt: via_alt,
          source_uom: ln.uom_code,
          base_uom: ln.component_base_uom,
          conversion_factor: conv.format_fraction(),
          per_parent_fraction: per_parent_raw.format_fraction(),
          net_qty,
          scrap_qty,
          gross_qty,
          rounded_qty,
          scrap_rate_bps: eff_bps,
          fixed_scrap,
          rounding_mode: ln.rounding_mode,
          reference_designator: ln.reference_designator,
          unit_cost_cents: ln.component_unit_cost_cents,
          extended_cost_cents: ext_cost,
        })
      }

      let next_path = "\{parent_path} -> \{ln.component_code}"
      let next_visited = visited_items.copy()
      next_visited.push(ln.component_item_id)

      if has_intra_children {
        walk_lines(
          store,
          all_lines,
          ln.id,
          ln.component_code,
          next_path,
          gross_qty,
          level + 1,
          next_visited,
        )
      }

      match child_bom {
        Some(sub_rev) => {
          let sub_lines = store.get_bom_lines(sub_rev.id)
          let sub_base = Rational::make(sub_rev.base_qty_num, sub_rev.base_qty_den)
          let sub_qty = gross_qty.div(sub_base)
          walk_lines(
            store,
            sub_lines,
            "",
            ln.component_code,
            next_path,
            sub_qty,
            level + 1,
            next_visited,
          )
        }
        None =>
          if !is_phantom && !has_intra_children {
            add_rollup(
              ln.component_item_id,
              ln.component_code,
              ln.component_name,
              ln.component_spec,
              ln.component_base_uom,
              net_qty,
              scrap_qty,
              gross_qty,
              rounded_qty,
              "\{parent_path} (L\{ln.line_no})",
              ln.component_unit_cost_cents,
            )
          }
      }
    }
  }

  let root_lines = self.get_bom_lines(rev_id)
  let base_qty = Rational::make(rev.base_qty_num, rev.base_qty_den)
  let eff_qty = quantity.div(base_qty)
  walk_lines(
    self,
    root_lines,
    "",
    rev.product_code,
    rev.product_code,
    eff_qty,
    1,
    [rev.product_id],
  )

  let rollup : Array[ExplosionRollup] = []
  let mut total_cost = 0L
  for iid in rollup_order {
    match rollup_map.get(iid) {
      Some(r) => {
        rollup.push(r)
        total_cost = total_cost + r.total_cost_cents
      }
      None => ()
    }
  }

  {
    bom_revision_id: rev_id,
    product_code: rev.product_code,
    product_name: rev.product_name,
    revision_code: rev.revision_code,
    factory_id: eff_factory,
    factory_name: rev.factory_name,
    as_of_date: eff_date,
    requested_qty: quantity,
    alt_strategy: strategy,
    nodes,
    rollup,
    total_cost_cents: total_cost,
    computed_at: @plugin_kit.now_iso(),
  }
}

///|
/// Reverse lookup (Where-Used): trace all parent BOMs using an item,
/// plus affected work orders and unit cost delta simulation.
pub fn Store::where_used(
  self : Store,
  target_id_or_code : String,
  cost_delta_pct~ : Int64 = 10L,
) -> WhereUsedResult raise @plugin_kit.ApiFail {
  // Accept either a BOM revision ID (resolve its product) OR an item ID/code
  let item = match self.get_item_by_id_or_code(target_id_or_code) {
    Some(it) => it
    None => {
      let rev = self.get_bom_summary(target_id_or_code)
      match self.get_item_by_id_or_code(rev.product_id) {
        Some(it) => it
        None => raise @plugin_kit.NotFound("未找到目标物料")
      }
    }
  }

  let parents : Array[WhereUsedParent] = []
  let seen_parent_products : Map[String, Bool] = Map([])
  let affected_product_ids : Array[String] = [item.id]
  let visited_items : Map[String, Bool] = Map([])
  visited_items[item.id] = true

  fn trace_up(
    store : Store,
    child_item_id : String,
    child_code : String,
    level : Int32,
    suffix_path : String,
  ) -> Unit raise @plugin_kit.ApiFail {
    if level > 8 {
      return
    }
    let stmt = prepare_stmt(
      store.conn,
      (
        #|SELECT r.id, r.bom_header_id, h.product_id, pi.item_code, pi.name,
        #|       h.factory_id, h.factory_name, r.revision_code, r.status, r.bom_type,
        #|       l.qty_num, l.qty_den, l.uom_code, l.scrap_rate_bps, l.line_no
        #|FROM bom_lines l
        #|JOIN bom_revisions r ON r.id = l.bom_revision_id
        #|JOIN bom_headers h ON h.id = r.bom_header_id
        #|JOIN items pi ON pi.id = h.product_id
        #|WHERE l.component_item_id = ?
        #|  AND r.status IN ('effective', 'approved', 'reviewing', 'draft')
        #|ORDER BY CASE r.status WHEN 'effective' THEN 1 WHEN 'approved' THEN 2 WHEN 'reviewing' THEN 3 ELSE 4 END, r.revision_seq DESC
      ),
    )
    bind_str(stmt, 1, child_item_id)
    let found_rows : Array[WhereUsedParent] = []
    let seen_header : Map[String, Bool] = Map([])
    try {
      while stmt.step() {
        let hdr_id = col_str(stmt, 1)
        // Pick the highest-priority active revision per header to avoid duplicate noise
        if seen_header.get(hdr_id).unwrap_or(false) {
          continue
        }
        seen_header[hdr_id] = true
        let prod_id = col_str(stmt, 2)
        let prod_code = col_str(stmt, 3)
        let qn = col_i64(stmt, 10)
        let qd = col_i64(stmt, 11)
        let sbps = col_i64(stmt, 13)
        let q_rat = Rational::make(qn, if qd <= 0L { 1L } else { qd }).apply_scrap_bps(sbps)
        let delta_cents = q_rat
          .mul(Rational::from_int(item.unit_cost_cents))
          .mul(Rational::make(cost_delta_pct, 100L))
          .round_half_up_i64()
        let path_str = "\{prod_code} -> \{suffix_path}"
        found_rows.push({
          bom_revision_id: col_str(stmt, 0),
          bom_header_id: hdr_id,
          product_id: prod_id,
          product_code: prod_code,
          product_name: col_str(stmt, 4),
          factory_id: col_str(stmt, 5),
          factory_name: col_str(stmt, 6),
          revision_code: col_str(stmt, 7),
          status: col_str(stmt, 8),
          bom_type: col_str(stmt, 9),
          level,
          usage_fraction: Rational::make(qn, if qd <= 0L { 1L } else { qd }).format_fraction(),
          uom_code: col_str(stmt, 12),
          scrap_rate_bps: sbps,
          line_no: col_int(stmt, 14),
          path: path_str,
          cost_impact_per_unit_cents: delta_cents,
        })
      }
    } catch {
      e => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.Internal("where-used query failed: \{@debug.to_string(e)}")
      }
    }
    stmt.finalize() catch { _ => () }

    for p in found_rows {
      parents.push(p)
      if !seen_parent_products.get(p.product_id).unwrap_or(false) {
        seen_parent_products[p.product_id] = true
        affected_product_ids.push(p.product_id)
      }
      if !visited_items.get(p.product_id).unwrap_or(false) {
        visited_items[p.product_id] = true
        trace_up(store, p.product_id, p.product_code, level + 1, p.path)
      }
    }
  }

  trace_up(self, item.id, item.item_code, 1, item.item_code)

  // Query affected work orders referencing any affected product
  let wos : Array[WorkOrderRef] = []
  let mut total_units = 0L
  if affected_product_ids.length() > 0 {
    let placeholders : Array[String] = []
    for _ in affected_product_ids {
      placeholders.push("?")
    }
    let ph = placeholders.join(",")
    let sw = prepare_stmt(
      self.conn,
      "SELECT w.id, w.order_no, w.product_id, i.item_code, i.name, w.factory_id, w.planned_qty, w.planned_date, w.status, w.source_system, w.external_id, w.external_version, w.notes FROM work_order_refs w JOIN items i ON i.id = w.product_id WHERE w.product_id IN (\{ph}) ORDER BY w.planned_date ASC, w.order_no ASC",
    )
    for idx, pid in affected_product_ids {
      bind_str(sw, idx + 1, pid)
    }
    try {
      while sw.step() {
        let pqty = col_i64(sw, 6)
        total_units = total_units + pqty
        wos.push({
          id: col_str(sw, 0),
          order_no: col_str(sw, 1),
          product_id: col_str(sw, 2),
          product_code: col_str(sw, 3),
          product_name: col_str(sw, 4),
          factory_id: col_str(sw, 5),
          planned_qty: pqty,
          planned_date: col_str(sw, 7),
          status: col_str(sw, 8),
          source_system: col_str(sw, 9),
          external_id: col_str(sw, 10),
          external_version: col_str(sw, 11),
          notes: col_str(sw, 12),
        })
      }
    } catch {
      _ => ()
    }
    sw.finalize() catch { _ => () }
  }

  {
    item,
    parents,
    affected_work_orders: wos,
    total_affected_units: total_units,
    cost_delta_pct,
  }
}

///|
pub fn Store::list_audit_events(
  self : Store,
  rev_id : String,
  limit~ : Int32 = 100,
) -> Array[BomEvent] raise @plugin_kit.ApiFail {
  let sql = if rev_id == "" {
    "SELECT id, bom_revision_id, bom_header_id, entity_type, entity_id, event_type, actor_user_id, actor_name, payload_json, created_at FROM bom_events ORDER BY created_at DESC LIMIT ?"
  } else {
    "SELECT id, bom_revision_id, bom_header_id, entity_type, entity_id, event_type, actor_user_id, actor_name, payload_json, created_at FROM bom_events WHERE bom_revision_id = ? OR bom_header_id = (SELECT bom_header_id FROM bom_revisions WHERE id = ?) ORDER BY created_at DESC LIMIT ?"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if rev_id == "" {
    bind_int(stmt, 1, limit)
  } else {
    bind_str(stmt, 1, rev_id)
    bind_str(stmt, 2, rev_id)
    bind_int(stmt, 3, limit)
  }
  let out : Array[BomEvent] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        bom_revision_id: col_str(stmt, 1),
        bom_header_id: col_str(stmt, 2),
        entity_type: col_str(stmt, 3),
        entity_id: col_str(stmt, 4),
        event_type: col_str(stmt, 5),
        actor_user_id: col_int(stmt, 6),
        actor_name: col_str(stmt, 7),
        payload_json: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_outbox(
  self : Store,
  limit~ : Int32 = 50,
) -> Array[OutboxEvent] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at FROM outbox_events ORDER BY created_at DESC LIMIT ?",
  )
  bind_int(stmt, 1, limit)
  let out : Array[OutboxEvent] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        topic: col_str(stmt, 1),
        aggregate_id: col_str(stmt, 2),
        payload_json: col_str(stmt, 3),
        status: col_str(stmt, 4),
        attempts: col_int(stmt, 5),
        last_error: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
        updated_at: col_str(stmt, 8),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::retry_outbox_event(
  self : Store,
  outbox_id : String,
) -> OutboxEvent raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE outbox_events SET status = 'sent', attempts = attempts + 1, last_error = '', updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, outbox_id)
  step_and_finalize(upd)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at FROM outbox_events WHERE id = ? LIMIT 1",
  )
  bind_str(stmt, 1, outbox_id)
  let mut found : OutboxEvent? = None
  if step_row(stmt) {
    found = Some({
      id: col_str(stmt, 0),
      topic: col_str(stmt, 1),
      aggregate_id: col_str(stmt, 2),
      payload_json: col_str(stmt, 3),
      status: col_str(stmt, 4),
      attempts: col_int(stmt, 5),
      last_error: col_str(stmt, 6),
      created_at: col_str(stmt, 7),
      updated_at: col_str(stmt, 8),
    })
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(o) => o
    None => raise @plugin_kit.NotFound("未找到指定的 Outbox 任务")
  }
}

///|
pub fn Store::save_attachment(
  self : Store,
  rev_id : String,
  filename : String,
  ext : String,
  mime_type : String,
  size_bytes : Int32,
  sha256 : String,
  storage_path : String,
  actor : AuthUser,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let rev = self.get_bom_summary(rev_id)
  let id = next_id("att")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO attachments (id, bom_revision_id, filename, ext, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, rev_id)
  bind_str(stmt, 3, filename)
  bind_str(stmt, 4, ext)
  bind_str(stmt, 5, mime_type)
  bind_int(stmt, 6, size_bytes)
  bind_str(stmt, 7, sha256)
  bind_str(stmt, 8, storage_path)
  bind_int(stmt, 9, actor.userid)
  bind_str(stmt, 10, actor.nickname)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  let ev : Map[String, Json] = Map([])
  ev["attachmentId"] = Json::string(id)
  ev["filename"] = Json::string(filename)
  self.append_event(rev_id, rev.bom_header_id, "attachment", id, "attachment_uploaded", actor, Json::object(ev))
  {
    id,
    bom_revision_id: rev_id,
    filename,
    ext,
    mime_type,
    size_bytes,
    sha256,
    uploaded_by: actor.userid,
    uploaded_by_name: actor.nickname,
    created_at: now,
  }
}

///|
pub fn Store::get_attachment(
  self : Store,
  att_id : String,
) -> (AttachmentRecord, String) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, bom_revision_id, filename, ext, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, created_at FROM attachments WHERE id = ? LIMIT 1",
  )
  bind_str(stmt, 1, att_id)
  let mut found : (AttachmentRecord, String)? = None
  if step_row(stmt) {
    found = Some(
      (
        {
          id: col_str(stmt, 0),
          bom_revision_id: col_str(stmt, 1),
          filename: col_str(stmt, 2),
          ext: col_str(stmt, 3),
          mime_type: col_str(stmt, 4),
          size_bytes: col_int(stmt, 5),
          sha256: col_str(stmt, 6),
          uploaded_by: col_int(stmt, 8),
          uploaded_by_name: col_str(stmt, 9),
          created_at: col_str(stmt, 10),
        },
        col_str(stmt, 7),
      ),
    )
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(x) => x
    None => raise @plugin_kit.NotFound("附件不存在")
  }
}

///|
pub fn Store::get_dashboard(
  self : Store,
  can_view_cost : Bool,
) -> Json raise @plugin_kit.ApiFail {
  let count_where = fn(sql : String) -> Int64 {
    let s = prepare_stmt(self.conn, sql) catch { _ => return 0L }
    let mut c = 0L
    try {
      if s.step() {
        c = col_i64(s, 0)
      }
    } catch {
      _ => ()
    }
    s.finalize() catch { _ => () }
    c
  }

  let total_items = count_where("SELECT COUNT(*) FROM items WHERE status = 'active'")
  let total_boms = count_where("SELECT COUNT(*) FROM bom_revisions")
  let effective_boms = count_where("SELECT COUNT(*) FROM bom_revisions WHERE status = 'effective'")
  let reviewing_boms = count_where("SELECT COUNT(*) FROM bom_revisions WHERE status = 'reviewing'")
  let draft_boms = count_where("SELECT COUNT(*) FROM bom_revisions WHERE status = 'draft'")
  let approved_boms = count_where("SELECT COUNT(*) FROM bom_revisions WHERE status = 'approved'")
  let pending_approvals = count_where("SELECT COUNT(*) FROM approvals WHERE status = 'pending'")
  let pending_outbox = count_where("SELECT COUNT(*) FROM outbox_events WHERE status != 'sent'")

  let (recent_boms, _) = self.list_boms(page=1, page_size=8)
  let recent_events = self.list_audit_events("", limit=12)

  // Distinct factories
  let factories : Array[Json] = []
  let sf = prepare_stmt(
    self.conn,
    "SELECT DISTINCT factory_id, factory_name FROM bom_headers ORDER BY factory_id",
  )
  try {
    while sf.step() {
      let fo : Map[String, Json] = Map([])
      fo["factoryId"] = Json::string(col_str(sf, 0))
      fo["factoryName"] = Json::string(col_str(sf, 1))
      factories.push(Json::object(fo))
    }
  } catch {
    _ => ()
  }
  sf.finalize() catch { _ => () }

  let obj : Map[String, Json] = Map([])
  obj["totalItems"] = Json::number(total_items.to_double())
  obj["totalBoms"] = Json::number(total_boms.to_double())
  obj["effectiveBoms"] = Json::number(effective_boms.to_double())
  obj["reviewingBoms"] = Json::number(reviewing_boms.to_double())
  obj["draftBoms"] = Json::number(draft_boms.to_double())
  obj["approvedBoms"] = Json::number(approved_boms.to_double())
  obj["pendingApprovals"] = Json::number(pending_approvals.to_double())
  obj["pendingOutbox"] = Json::number(pending_outbox.to_double())
  obj["factories"] = Json::array(factories)
  obj["recentBoms"] = Json::array(
    recent_boms.map(b => b.to_json(can_view_cost)),
  )
  obj["recentEvents"] = Json::array(recent_events.map(e => e.to_json()))
  Json::object(obj)
}

///|
pub fn Store::export_items_csv(
  self : Store,
  q : String,
  item_type : String,
  factory_id : String,
  can_view_cost : Bool,
) -> String raise @plugin_kit.ApiFail {
  let (items, _) = self.list_items(
    q~,
    item_type~,
    factory_id~,
    page=1,
    page_size=200,
  )
  let headers = if can_view_cost {
    ["物料编码", "名称", "规格", "类型", "主单位", "标准成本(分)", "币种", "默认工厂", "来源键", "状态", "备注"]
  } else {
    ["物料编码", "名称", "规格", "类型", "主单位", "默认工厂", "来源键", "状态", "备注"]
  }
  let rows : Array[Array[String]] = []
  for it in items {
    if can_view_cost {
      rows.push([
        it.item_code,
        it.name,
        it.spec,
        it.item_type,
        it.base_uom_code,
        it.unit_cost_cents.to_string(),
        it.currency,
        it.default_factory_id,
        it.source_key,
        it.status,
        it.notes,
      ])
    } else {
      rows.push([
        it.item_code,
        it.name,
        it.spec,
        it.item_type,
        it.base_uom_code,
        it.default_factory_id,
        it.source_key,
        it.status,
        it.notes,
      ])
    }
  }
  build_safe_csv(headers, rows)
}

///|
pub fn Store::export_bom_csv(
  self : Store,
  rev_id : String,
  can_view_cost : Bool,
) -> String raise @plugin_kit.ApiFail {
  let detail = self.get_bom_detail(rev_id)
  let headers = if can_view_cost {
    [
      "产品编码",
      "版本",
      "工厂",
      "行号",
      "子件编码",
      "子件名称",
      "类型",
      "位号",
      "用量分数",
      "单位",
      "损耗率(bps)",
      "固定损耗",
      "替代组",
      "主料",
      "特征组",
      "特征项",
      "单价(分)",
      "备注",
    ]
  } else {
    [
      "产品编码",
      "版本",
      "工厂",
      "行号",
      "子件编码",
      "子件名称",
      "类型",
      "位号",
      "用量分数",
      "单位",
      "损耗率(bps)",
      "固定损耗",
      "替代组",
      "主料",
      "特征组",
      "特征项",
      "备注",
    ]
  }
  let rows : Array[Array[String]] = []
  for ln in detail.lines {
    let qf = Rational::make(ln.qty_num, ln.qty_den).format_fraction()
    let fs = Rational::make(ln.fixed_scrap_num, ln.fixed_scrap_den).format_fraction()
    if can_view_cost {
      rows.push([
        detail.summary.product_code,
        detail.summary.revision_code,
        detail.summary.factory_name,
        ln.line_no.to_string(),
        ln.component_code,
        ln.component_name,
        ln.line_kind,
        ln.reference_designator,
        qf,
        ln.uom_code,
        ln.scrap_rate_bps.to_string(),
        fs,
        ln.alt_group_code,
        if ln.is_primary_alt { "是" } else { "否" },
        ln.feature_group,
        ln.feature_option,
        ln.component_unit_cost_cents.to_string(),
        ln.notes,
      ])
    } else {
      rows.push([
        detail.summary.product_code,
        detail.summary.revision_code,
        detail.summary.factory_name,
        ln.line_no.to_string(),
        ln.component_code,
        ln.component_name,
        ln.line_kind,
        ln.reference_designator,
        qf,
        ln.uom_code,
        ln.scrap_rate_bps.to_string(),
        fs,
        ln.alt_group_code,
        if ln.is_primary_alt { "是" } else { "否" },
        ln.feature_group,
        ln.feature_option,
        ln.notes,
      ])
    }
  }
  build_safe_csv(headers, rows)
}

///|
fn escape_like_pattern(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      buf.write_char('\\')
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
/// Ranked BOM revision search for federated unified-search endpoint.
pub fn Store::search_boms_unified(
  self : Store,
  term : String,
  limit : Int32,
) -> Array[(Int32, BomSummary)] raise @plugin_kit.ApiFail {
  let clean = term.trim().to_owned()
  if clean == "" || limit <= 0 {
    return []
  }
  let esc = escape_like_pattern(clean)
  let prefix = "\{esc}%"
  let contains = "%\{esc}%"
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT r.id, r.bom_header_id, h.scope, h.product_id, i.item_code, i.name, i.spec,
      #|       h.factory_id, h.factory_name, r.revision_code, r.revision_seq, r.bom_type,
      #|       r.status, r.version, r.base_qty_num, r.base_qty_den, r.base_uom_code,
      #|       r.effective_from, r.effective_to, r.change_summary, r.source_revision_id,
      #|       (SELECT COUNT(*) FROM bom_lines bl WHERE bl.bom_revision_id = r.id) AS line_count,
      #|       (SELECT COUNT(*) FROM approvals ap WHERE ap.bom_revision_id = r.id AND ap.status = 'approved') AS approvals_done,
      #|       (SELECT COUNT(*) FROM approvals ap WHERE ap.bom_revision_id = r.id) AS approvals_total,
      #|       COALESCE((SELECT SUM(CASE WHEN bl.is_primary_alt = 1 AND bl.is_default_option = 1 AND bl.line_kind != 'phantom' THEN (bl.qty_num * ci.unit_cost_cents) / CASE WHEN bl.qty_den > 0 THEN bl.qty_den ELSE 1 END ELSE 0 END) FROM bom_lines bl JOIN items ci ON ci.id = bl.component_item_id WHERE bl.bom_revision_id = r.id), 0) AS est_cost,
      #|       r.submitted_by, r.submitted_at, r.effective_by, r.effective_at,
      #|       r.created_by, r.created_at, r.updated_at,
      #|       CASE
      #|         WHEN LOWER(i.item_code) = LOWER(?1)
      #|           OR LOWER(r.revision_code) = LOWER(?1)
      #|           OR LOWER(i.item_code || ' ' || r.revision_code) = LOWER(?1) THEN 1
      #|         WHEN i.item_code LIKE ?2 ESCAPE '\'
      #|           OR i.name LIKE ?2 ESCAPE '\' THEN 2
      #|         ELSE 3
      #|       END AS match_rank
      #|FROM bom_revisions r
      #|JOIN bom_headers h ON h.id = r.bom_header_id
      #|JOIN items i ON i.id = h.product_id
      #|WHERE i.item_code LIKE ?3 ESCAPE '\'
      #|   OR i.name LIKE ?3 ESCAPE '\'
      #|   OR i.spec LIKE ?3 ESCAPE '\'
      #|   OR r.revision_code LIKE ?3 ESCAPE '\'
      #|   OR (i.item_code || ' ' || r.revision_code) LIKE ?3 ESCAPE '\'
      #|   OR r.bom_type LIKE ?3 ESCAPE '\'
      #|   OR h.factory_id LIKE ?3 ESCAPE '\'
      #|   OR h.factory_name LIKE ?3 ESCAPE '\'
      #|   OR r.effective_from LIKE ?3 ESCAPE '\'
      #|   OR r.change_summary LIKE ?3 ESCAPE '\'
      #|   OR (CASE r.status
      #|         WHEN 'effective' THEN '已生效 生效 effective'
      #|         WHEN 'reviewing' THEN '评审中 会签中 reviewing'
      #|         WHEN 'approved' THEN '已批准 待生效 approved'
      #|         WHEN 'draft' THEN '草稿 draft'
      #|         WHEN 'superseded' THEN '已替代 superseded'
      #|         ELSE r.status
      #|       END) LIKE ?3 ESCAPE '\'
      #|ORDER BY match_rank ASC,
      #|         CASE r.status WHEN 'effective' THEN 1 WHEN 'reviewing' THEN 2 WHEN 'approved' THEN 3 WHEN 'draft' THEN 4 ELSE 5 END ASC,
      #|         i.item_code ASC,
      #|         r.revision_seq DESC,
      #|         r.id ASC
      #|LIMIT ?4
    ),
  )
  bind_str(stmt, 1, clean)
  bind_str(stmt, 2, prefix)
  bind_str(stmt, 3, contains)
  bind_int(stmt, 4, limit)
  let out : Array[(Int32, BomSummary)] = []
  try {
    while stmt.step() {
      let summary = read_bom_summary_row(stmt)
      let rank = col_int(stmt, 32)
      out.push((rank, summary))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search boms failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Ranked item master search for federated unified-search endpoint.
pub fn Store::search_items_unified(
  self : Store,
  term : String,
  limit : Int32,
) -> Array[(Int32, ItemRecord)] raise @plugin_kit.ApiFail {
  let clean = term.trim().to_owned()
  if clean == "" || limit <= 0 {
    return []
  }
  let esc = escape_like_pattern(clean)
  let prefix = "\{esc}%"
  let contains = "%\{esc}%"
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, item_code, name, spec, item_type, base_uom_code, unit_cost_cents,
      #|       currency, default_factory_id, source_key, status, notes,
      #|       created_by, created_at, updated_at,
      #|       CASE
      #|         WHEN LOWER(item_code) = LOWER(?1)
      #|           OR LOWER(name) = LOWER(?1)
      #|           OR LOWER(source_key) = LOWER(?1) THEN 1
      #|         WHEN item_code LIKE ?2 ESCAPE '\'
      #|           OR name LIKE ?2 ESCAPE '\' THEN 2
      #|         ELSE 3
      #|       END AS match_rank
      #|FROM items
      #|WHERE item_code LIKE ?3 ESCAPE '\'
      #|   OR name LIKE ?3 ESCAPE '\'
      #|   OR spec LIKE ?3 ESCAPE '\'
      #|   OR base_uom_code LIKE ?3 ESCAPE '\'
      #|   OR default_factory_id LIKE ?3 ESCAPE '\'
      #|   OR source_key LIKE ?3 ESCAPE '\'
      #|   OR notes LIKE ?3 ESCAPE '\'
      #|   OR (CASE item_type
      #|         WHEN 'finished' THEN '成品 finished'
      #|         WHEN 'subassembly' THEN '半成品 subassembly'
      #|         WHEN 'component' THEN '标准件 零件 component'
      #|         WHEN 'raw' THEN '原材料 raw'
      #|         WHEN 'phantom' THEN '虚拟件 phantom'
      #|         WHEN 'optional' THEN '可选件 选配件 optional'
      #|         ELSE item_type
      #|       END) LIKE ?3 ESCAPE '\'
      #|   OR (CASE status
      #|         WHEN 'active' THEN '启用 有效 active'
      #|         WHEN 'inactive' THEN '停用 inactive'
      #|         WHEN 'obsolete' THEN '已淘汰 废弃 obsolete'
      #|         ELSE status
      #|       END) LIKE ?3 ESCAPE '\'
      #|ORDER BY match_rank ASC,
      #|         CASE item_type WHEN 'finished' THEN 1 WHEN 'subassembly' THEN 2 WHEN 'component' THEN 3 WHEN 'raw' THEN 4 WHEN 'phantom' THEN 5 ELSE 6 END ASC,
      #|         item_code ASC,
      #|         id ASC
      #|LIMIT ?4
    ),
  )
  bind_str(stmt, 1, clean)
  bind_str(stmt, 2, prefix)
  bind_str(stmt, 3, contains)
  bind_int(stmt, 4, limit)
  let out : Array[(Int32, ItemRecord)] = []
  try {
    while stmt.step() {
      let item = read_item_row(stmt)
      let rank = col_int(stmt, 15)
      out.push((rank, item))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search items failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}
