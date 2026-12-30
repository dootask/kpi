///|
/// HTTP router, authentication, idempotency middleware, upload validation,
/// short-link CSV downloads, and precompressed static SPA server for BOM.

pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path, skip_seed=config.skip_seed)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  { config, store, auth, downloads, auth_hook: None }
}

///|
pub fn AppState::close(self : AppState) -> Unit {
  self.store.close()
}

///|
pub fn AppState::set_auth_hook(
  self : AppState,
  hook : ((String) -> AuthUser?)?,
) -> Unit {
  self.auth_hook = hook
}

///|
fn contains_uid(list : Array[Int32], uid : Int32) -> Bool {
  for x in list {
    if x == uid {
      return true
    }
  }
  false
}

///|
async fn AppState::authenticate_request(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  if self.auth_hook is Some(hook) {
    match @plugin_kit.extract_bearer_token(headers) {
      None => raise @plugin_kit.Unauthorized("未提供有效的身份令牌")
      Some(tok) =>
        match hook(tok) {
          Some(u) => return u
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let ctx = self.auth.authenticate(headers)
  let uid = ctx.userid
  let is_admin = ctx.is_admin || contains_uid(self.config.admin_user_ids, uid)
  let has_any_role_config = self.config.engineer_user_ids.length() > 0 ||
    self.config.quality_user_ids.length() > 0 ||
    self.config.mfg_user_ids.length() > 0 ||
    self.config.cost_user_ids.length() > 0
  let is_engineer = is_admin ||
    contains_uid(self.config.engineer_user_ids, uid) ||
    !has_any_role_config
  let is_quality = is_admin || contains_uid(self.config.quality_user_ids, uid)
  let is_manufacturing = is_admin || contains_uid(self.config.mfg_user_ids, uid)
  let is_cost = is_admin || contains_uid(self.config.cost_user_ids, uid)
  {
    userid: uid,
    nickname: ctx.nickname,
    email: ctx.email,
    avatar: ctx.userimg,
    is_admin,
    is_engineer,
    is_quality,
    is_manufacturing,
    is_cost,
    token: ctx.token,
  }
}

///|
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_body_raw_and_json(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> (Bytes, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return (bytes, Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为有效 JSON")
  }
  match parsed {
    Object(m) => (bytes, m)
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON 对象")
  }
}

///|
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("").trim().to_owned()
}

///|
fn parse_line_input(body : Map[String, Json]) -> BomLineInput {
  // Accept either qtyNum/qtyDen or qtyString ("24", "1/3", "0.25")
  let mut qn = json_i64(body, "qtyNum", 0L)
  let mut qd = json_i64(body, "qtyDen", 1L)
  let qty_str = json_str(body, "qty", "")
  if qty_str != "" && qn == 0L {
    match parse_rational_str(qty_str) {
      Some(r) => {
        qn = r.num
        qd = r.den
      }
      None => ()
    }
  }
  let mut fsn = json_i64(body, "fixedScrapNum", 0L)
  let mut fsd = json_i64(body, "fixedScrapDen", 1L)
  let fs_str = json_str(body, "fixedScrap", "")
  if fs_str != "" && fsn == 0L {
    match parse_rational_str(fs_str) {
      Some(r) => {
        fsn = r.num
        fsd = r.den
      }
      None => ()
    }
  }
  {
    parent_line_id: json_str(body, "parentLineId", ""),
    line_no: json_int(body, "lineNo", 0),
    sort_order: json_int(body, "sortOrder", 0),
    component_item_id: json_str(body, "componentItemId", ""),
    uom_code: json_str(body, "uomCode", ""),
    qty_num: qn,
    qty_den: qd,
    fixed_scrap_num: fsn,
    fixed_scrap_den: fsd,
    scrap_rate_bps: json_i64(body, "scrapRateBps", 0L),
    tier_scrap_json: json_str(body, "tierScrapJson", "[]"),
    rounding_mode: json_str(body, "roundingMode", "exact"),
    reference_designator: json_str(body, "referenceDesignator", ""),
    line_kind: json_str(body, "lineKind", "standard"),
    alt_group_code: json_str(body, "altGroupCode", ""),
    is_primary_alt: json_bool(body, "isPrimaryAlt", true),
    alt_priority: json_int(body, "altPriority", 1),
    feature_group: json_str(body, "featureGroup", ""),
    feature_option: json_str(body, "featureOption", ""),
    is_default_option: json_bool(body, "isDefaultOption", true),
    notes: json_str(body, "notes", ""),
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => {
      self.handle_connection(req, body_reader, conn)
    },
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}

///|
async fn AppState::handle_connection(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let rel = @plugin_kit.strip_app_prefix("/apps/bom", raw_path)
  let path = if rel == "" { "/" } else { "/\{rel}" }
  let is_head = req.meth == @http.Head

  if path == "/api/health" || path == "/health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["app"] = Json::string("bom")
    obj["version"] = Json::string(self.config.version)
    obj["db"] = Json::string("ok")
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Short-link download endpoint (time-limited token)
  if path.has_prefix("/api/downloads/") && (req.meth == @http.Get || is_head) {
    drain_body(body_reader)
    let tok = path[15:].to_owned()
    self.downloads.serve(tok, conn, consume=false, is_head~)
    return
  }

  if path.has_prefix("/api/") || path == "/api" {
    self.handle_api(req, path, query, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // Static SPA assets + index.html fallback with .br/.gz precompression
  drain_body(body_reader)
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/bom",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
async fn AppState::handle_api(
  self : AppState,
  req : @http.Request,
  path : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit raise {
  let user = self.authenticate_request(req.headers)
  let can_cost = user.can_view_cost()
  let segs = @plugin_kit.split_path_segments(path)
  let idem_key = header_val(req.headers, "idempotency-key")
  let meth_str = match req.meth {
    @http.Get => "GET"
    @http.Post => "POST"
    @http.Put => "PUT"
    @http.Delete => "DELETE"
    @http.Patch => "PATCH"
    @http.Head => "HEAD"
    _ => "OTHER"
  }

  // Helper to check idempotency replay before write execution
  let check_idem = fn(raw_bytes : Bytes) -> (Int32, String)? raise @plugin_kit.ApiFail {
    if idem_key == "" {
      return None
    }
    let hash = @plugin_kit.sha256_hex(raw_bytes)
    self.store.check_idempotency(idem_key, hash)
  }

  let send_idem_json = async fn(
    status : Int32,
    payload : Json,
    raw_bytes : Bytes,
  ) -> Unit raise {
    let text = payload.stringify()
    if idem_key != "" {
      let hash = @plugin_kit.sha256_hex(raw_bytes)
      self.store.save_idempotency(
        idem_key,
        meth_str,
        path,
        user.userid,
        hash,
        status,
        text,
      )
    }
    @plugin_kit.send_json(conn, status, payload)
  }

  // GET /api/me
  if req.meth == @http.Get && segs == ["api", "me"] {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["user"] = user.to_json()
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/dashboard
  if req.meth == @http.Get && segs == ["api", "dashboard"] {
    drain_body(body_reader)
    let dash = self.store.get_dashboard(can_cost)
    @plugin_kit.send_json(conn, 200, dash)
    return
  }

  // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
  if req.meth == @http.Get && segs == ["api", "unified-search"] {
    drain_body(body_reader)
    let raw_term = match query.get("term") {
      Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
      _ => query.get("q").unwrap_or("").trim().to_owned()
    }
    let limit_raw = parse_non_neg_int(query.get("limit").unwrap_or("10"), 10)
    let limit = if limit_raw < 1 {
      1
    } else if limit_raw > 50 {
      50
    } else {
      limit_raw
    }
    let offset = parse_non_neg_int(query.get("cursor").unwrap_or("0"), 0)
    let lang_header = header_val(req.headers, "Accept-Language").to_lower()
    let is_en = lang_header.has_prefix("en")

    let entries : Array[Json] = []
    let mut has_more = false
    if raw_term != "" {
      let fetch_limit = offset + limit + 1
      let bom_hits = self.store.search_boms_unified(raw_term, fetch_limit)
      let item_hits = self.store.search_items_unified(raw_term, fetch_limit)

      let merged : Array[Json] = []
      let mut bi = 0
      let mut ii = 0
      while merged.length() < fetch_limit &&
        (bi < bom_hits.length() || ii < item_hits.length()) {
        let take_bom = if ii >= item_hits.length() {
          true
        } else if bi >= bom_hits.length() {
          false
        } else {
          bom_hits[bi].0 <= item_hits[ii].0
        }
        if take_bom {
          merged.push(
            format_unified_bom_entry(bom_hits[bi].1, can_cost, is_en),
          )
          bi = bi + 1
        } else {
          merged.push(
            format_unified_item_entry(item_hits[ii].1, can_cost, is_en),
          )
          ii = ii + 1
        }
      }

      has_more = merged.length() > offset + limit
      let end_idx = if offset + limit < merged.length() {
        offset + limit
      } else {
        merged.length()
      }
      for i = offset; i < end_idx; i = i + 1 {
        entries.push(merged[i])
      }
    }

    let res : Map[String, Json] = Map([])
    res["entries"] = Json::array(entries)
    res["isPaginated"] = Json::boolean(has_more && entries.length() > 0)
    res["cursor"] = if has_more && entries.length() > 0 {
      Json::string((offset + limit).to_string())
    } else {
      Json::null()
    }
    @plugin_kit.send_json(conn, 200, Json::object(res))
    return
  }

  // GET /api/uoms
  if req.meth == @http.Get && segs == ["api", "uoms"] {
    drain_body(body_reader)
    let (uoms, convs) = self.store.list_uoms()
    let obj : Map[String, Json] = Map([])
    obj["uoms"] = Json::array(uoms.map(u => u.to_json()))
    obj["conversions"] = Json::array(convs.map(c => c.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/uoms/conversions
  if req.meth == @http.Post && segs == ["api", "uoms", "conversions"] {
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, txt)) => {
        @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    if !user.can_edit_bom() {
      raise @plugin_kit.Forbidden("无权限新增单位换算规则")
    }
    let rec = self.store.create_uom_conversion(
      json_str(body, "fromUomCode", ""),
      json_str(body, "toUomCode", ""),
      json_i64(body, "factorNum", 0L),
      json_i64(body, "factorDen", 1L),
      json_str(body, "factoryId", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["conversion"] = rec.to_json()
    send_idem_json(201, Json::object(obj), raw)
    return
  }

  // GET /api/items
  if req.meth == @http.Get && segs == ["api", "items"] {
    drain_body(body_reader)
    let q = query.get("q").unwrap_or("")
    let item_type = query.get("itemType").unwrap_or("")
    let factory_id = query.get("factoryId").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let page = @string.parse_int(query.get("page").unwrap_or("1")) catch { _ => 1 }
    let page_size = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch {
      _ => 50
    }
    let (items, total) = self.store.list_items(
      q~,
      item_type~,
      factory_id~,
      status~,
      page~,
      page_size~,
    )
    let obj : Map[String, Json] = Map([])
    obj["items"] = Json::array(items.map(it => it.to_json(can_cost)))
    obj["total"] = Json::number(total.to_double())
    obj["page"] = Json::number(page.to_double())
    obj["pageSize"] = Json::number(page_size.to_double())
    obj["canViewCost"] = Json::boolean(can_cost)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET /api/items/export
  if req.meth == @http.Get && segs == ["api", "items", "export"] {
    drain_body(body_reader)
    let q = query.get("q").unwrap_or("")
    let item_type = query.get("itemType").unwrap_or("")
    let factory_id = query.get("factoryId").unwrap_or("")
    let csv = self.store.export_items_csv(q, item_type, factory_id, can_cost)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "bom-items-export.csv",
    )
    @plugin_kit.send_text(
      conn,
      200,
      csv,
      content_type="text/csv; charset=utf-8",
      extra_headers=hdrs,
    )
    return
  }

  // POST /api/items
  if req.meth == @http.Post && segs == ["api", "items"] {
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, txt)) => {
        @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let rec = self.store.create_item(
      json_str(body, "itemCode", ""),
      json_str(body, "name", ""),
      json_str(body, "spec", ""),
      json_str(body, "itemType", "component"),
      json_str(body, "baseUomCode", "PCS"),
      json_i64(body, "unitCostCents", 0L),
      json_str(body, "defaultFactoryId", "FAC-SZ-01"),
      json_str(body, "sourceKey", ""),
      json_str(body, "notes", ""),
      user,
    )
    let obj : Map[String, Json] = Map([])
    obj["item"] = rec.to_json(can_cost)
    send_idem_json(201, Json::object(obj), raw)
    return
  }

  // POST /api/items/import-preview
  if req.meth == @http.Post && segs == ["api", "items", "import-preview"] {
    let (raw, body) = read_body_raw_and_json(body_reader)
    let csv_text = json_str(body, "csvText", "")
    let commit = json_bool(body, "commit", false)
    if csv_text == "" {
      raise @plugin_kit.BadRequest("EMPTY_CSV", "请提供 CSV 内容")
    }
    if commit {
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let (imported, skipped, errors) = self.store.commit_items_csv(csv_text, user)
      let obj : Map[String, Json] = Map([])
      obj["committed"] = Json::boolean(true)
      obj["importedCount"] = Json::number(imported.to_double())
      obj["skippedCount"] = Json::number(skipped.to_double())
      obj["errorCount"] = Json::number(errors.to_double())
      send_idem_json(200, Json::object(obj), raw)
      return
    }
    let (rows, valid_cnt, dup_cnt, err_cnt, err_csv) = self.store.preview_items_csv(csv_text)
    let mut err_url = ""
    if err_csv != "" {
      let tok = self.downloads.create_bytes(
        "items-import-errors.csv",
        @utf8.encode(err_csv),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      err_url = "/apps/bom/api/downloads/\{tok}"
    }
    let obj : Map[String, Json] = Map([])
    obj["committed"] = Json::boolean(false)
    obj["totalRows"] = Json::number(rows.length().to_double())
    obj["validCount"] = Json::number(valid_cnt.to_double())
    obj["duplicateCount"] = Json::number(dup_cnt.to_double())
    obj["errorCount"] = Json::number(err_cnt.to_double())
    obj["rows"] = Json::array(rows.map(r => r.to_json(can_cost)))
    if err_url != "" {
      obj["errorCsvUrl"] = Json::string(err_url)
    }
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/items/import-commit
  if req.meth == @http.Post && segs == ["api", "items", "import-commit"] {
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, txt)) => {
        @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let csv_text = json_str(body, "csvText", "")
    let (imported, skipped, errors) = self.store.commit_items_csv(csv_text, user)
    let obj : Map[String, Json] = Map([])
    obj["committed"] = Json::boolean(true)
    obj["importedCount"] = Json::number(imported.to_double())
    obj["skippedCount"] = Json::number(skipped.to_double())
    obj["errorCount"] = Json::number(errors.to_double())
    send_idem_json(200, Json::object(obj), raw)
    return
  }

  // GET /api/boms
  if req.meth == @http.Get && segs == ["api", "boms"] {
    drain_body(body_reader)
    let q = query.get("q").unwrap_or("")
    let product_id = query.get("productId").unwrap_or("")
    let factory_id = query.get("factoryId").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let bom_type = query.get("bomType").unwrap_or("")
    let page = @string.parse_int(query.get("page").unwrap_or("1")) catch { _ => 1 }
    let page_size = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch {
      _ => 50
    }
    let (boms, total) = self.store.list_boms(
      q~,
      product_id~,
      factory_id~,
      status~,
      bom_type~,
      page~,
      page_size~,
    )
    let obj : Map[String, Json] = Map([])
    obj["boms"] = Json::array(boms.map(b => b.to_json(can_cost)))
    obj["total"] = Json::number(total.to_double())
    obj["page"] = Json::number(page.to_double())
    obj["pageSize"] = Json::number(page_size.to_double())
    obj["canViewCost"] = Json::boolean(can_cost)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // POST /api/boms
  if req.meth == @http.Post && segs == ["api", "boms"] {
    let (raw, body) = read_body_raw_and_json(body_reader)
    match check_idem(raw) {
      Some((sc, txt)) => {
        @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
        return
      }
      None => ()
    }
    let detail = self.store.create_bom(
      json_str(body, "productId", ""),
      json_str(body, "factoryId", "FAC-SZ-01"),
      json_str(body, "factoryName", ""),
      json_str(body, "bomType", "EBOM"),
      json_str(body, "effectiveFrom", ""),
      json_str(body, "effectiveTo", ""),
      json_str(body, "changeSummary", ""),
      user,
    )
    send_idem_json(201, detail.to_json(can_cost), raw)
    return
  }

  // /api/boms/{id}...
  if segs.length() >= 3 && segs[0] == "api" && segs[1] == "boms" {
    let rev_id = segs[2]

    // GET /api/boms/{id}
    if req.meth == @http.Get && segs.length() == 3 {
      drain_body(body_reader)
      let detail = self.store.get_bom_detail(rev_id)
      @plugin_kit.send_json(conn, 200, detail.to_json(can_cost))
      return
    }

    // POST /api/boms/{id}/lines (add line OR batch reorder)
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "lines" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let expected_ver = json_int(body, "version", 0)
      let action = json_str(body, "action", "add")
      if action == "reorder" {
        let orders : Array[(String, String, Int32)] = []
        if body.get("orders") is Some(Array(arr)) {
          for item in arr {
            if item is Object(om) {
              orders.push((
                json_str(om, "lineId", ""),
                json_str(om, "parentLineId", ""),
                json_int(om, "sortOrder", 10),
              ))
            }
          }
        }
        let detail = self.store.reorder_bom_lines(rev_id, orders, expected_ver, user)
        send_idem_json(200, detail.to_json(can_cost), raw)
        return
      }
      let input = parse_line_input(body)
      let detail = self.store.add_bom_line(rev_id, input, expected_ver, user)
      send_idem_json(201, detail.to_json(can_cost), raw)
      return
    }

    // PUT /api/boms/{id}/lines/{lineId}
    if req.meth == @http.Put && segs.length() == 5 && segs[3] == "lines" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let expected_ver = json_int(body, "version", 0)
      let input = parse_line_input(body)
      let detail = self.store.update_bom_line(rev_id, segs[4], input, expected_ver, user)
      send_idem_json(200, detail.to_json(can_cost), raw)
      return
    }

    // DELETE /api/boms/{id}/lines/{lineId}
    if req.meth == @http.Delete && segs.length() == 5 && segs[3] == "lines" {
      drain_body(body_reader)
      let expected_ver = @string.parse_int(query.get("version").unwrap_or("0")) catch {
        _ => 0
      }
      let detail = self.store.delete_bom_line(rev_id, segs[4], expected_ver, user)
      @plugin_kit.send_json(conn, 200, detail.to_json(can_cost))
      return
    }

    // POST /api/boms/{id}/validate
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "validate" {
      drain_body(body_reader)
      let report = self.store.validate_revision(rev_id)
      let mut err_url = ""
      if !report.valid {
        let csv = build_validation_error_csv(report)
        let tok = self.downloads.create_bytes(
          "bom-validation-errors-\{rev_id}.csv",
          @utf8.encode(csv),
          mime="text/csv; charset=utf-8",
          inline=false,
        )
        err_url = "/apps/bom/api/downloads/\{tok}"
      }
      @plugin_kit.send_json(conn, 200, report.to_json(error_csv_url=err_url))
      return
    }

    // POST /api/boms/{id}/submit
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "submit" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let expected_ver = json_int(body, "version", 0)
      let (detail, report) = self.store.submit_revision(rev_id, expected_ver, user)
      if !report.valid {
        let csv = build_validation_error_csv(report)
        let tok = self.downloads.create_bytes(
          "bom-validation-errors-\{rev_id}.csv",
          @utf8.encode(csv),
          mime="text/csv; charset=utf-8",
          inline=false,
        )
        let err_url = "/apps/bom/api/downloads/\{tok}"
        let obj : Map[String, Json] = Map([])
        obj["code"] = Json::string("VALIDATION_FAILED")
        obj["message"] = Json::string("BOM 校验未通过，存在 \{report.error_count} 处错误，请逐行修复后再提交")
        obj["report"] = report.to_json(error_csv_url=err_url)
        @plugin_kit.send_json(conn, 422, Json::object(obj))
        return
      }
      let obj : Map[String, Json] = Map([])
      obj["bom"] = detail.to_json(can_cost)
      obj["validation"] = report.to_json()
      send_idem_json(200, Json::object(obj), raw)
      return
    }

    // POST /api/boms/{id}/withdraw
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "withdraw" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let detail = self.store.withdraw_revision(
        rev_id,
        json_int(body, "version", 0),
        json_str(body, "reason", ""),
        user,
      )
      send_idem_json(200, detail.to_json(can_cost), raw)
      return
    }

    // POST /api/boms/{id}/approve
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "approve" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let detail = self.store.approve_revision(
        rev_id,
        json_str(body, "role", ""),
        json_str(body, "decision", "approved"),
        json_str(body, "comment", ""),
        json_int(body, "version", 0),
        user,
      )
      send_idem_json(200, detail.to_json(can_cost), raw)
      return
    }

    // POST /api/boms/{id}/effective
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "effective" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let detail = self.store.activate_effective(
        rev_id,
        json_str(body, "effectiveFrom", ""),
        json_str(body, "effectiveTo", ""),
        json_int(body, "version", 0),
        json_bool(body, "supersedeExisting", false),
        user,
      )
      send_idem_json(200, detail.to_json(can_cost), raw)
      return
    }

    // POST /api/boms/{id}/explode
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "explode" {
      let (_, body) = read_body_raw_and_json(body_reader)
      let qty_str = json_str(body, "quantity", "100")
      let qty = match parse_rational_str(qty_str) {
        Some(r) => r
        None => Rational::from_int(json_i64(body, "quantity", 100L))
      }
      let res = self.store.explode_revision(
        rev_id,
        qty,
        json_str(body, "asOfDate", ""),
        json_str(body, "factoryId", ""),
        json_str(body, "altStrategy", "primary"),
        json_str_map(body, "selectedFeatures"),
        json_bool(body, "includePhantoms", false),
      )
      @plugin_kit.send_json(conn, 200, res.to_json(can_cost))
      return
    }

    // GET /api/boms/{id}/where-used
    if req.meth == @http.Get && segs.length() == 4 && segs[3] == "where-used" {
      drain_body(body_reader)
      let target = match query.get("itemId") {
        Some(v) if v != "" => v
        _ => rev_id
      }
      let delta_pct = @string.parse_int64(query.get("costDeltaPct").unwrap_or("10")) catch {
        _ => 10L
      }
      let res = self.store.where_used(target, cost_delta_pct=delta_pct)
      @plugin_kit.send_json(conn, 200, res.to_json(can_cost))
      return
    }

    // POST /api/boms/{id}/copy
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "copy" {
      let (raw, body) = read_body_raw_and_json(body_reader)
      match check_idem(raw) {
        Some((sc, txt)) => {
          @plugin_kit.send_text(conn, sc, txt, content_type="application/json; charset=utf-8")
          return
        }
        None => ()
      }
      let detail = self.store.copy_revision(
        rev_id,
        json_str(body, "factoryId", ""),
        json_str(body, "factoryName", ""),
        json_str(body, "bomType", ""),
        json_str(body, "changeSummary", ""),
        user,
      )
      send_idem_json(201, detail.to_json(can_cost), raw)
      return
    }

    // GET /api/boms/{id}/audit
    if req.meth == @http.Get && segs.length() == 4 && segs[3] == "audit" {
      drain_body(body_reader)
      let events = self.store.list_audit_events(rev_id)
      let obj : Map[String, Json] = Map([])
      obj["events"] = Json::array(events.map(e => e.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET /api/boms/{id}/export
    if req.meth == @http.Get && segs.length() == 4 && segs[3] == "export" {
      drain_body(body_reader)
      let csv = self.store.export_bom_csv(rev_id, can_cost)
      let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
      hdrs[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        "attachment",
        "bom-\{rev_id}.csv",
      )
      @plugin_kit.send_text(
        conn,
        200,
        csv,
        content_type="text/csv; charset=utf-8",
        extra_headers=hdrs,
      )
      return
    }

    // POST /api/boms/{id}/attachments (multipart with magic-byte + 20MB guard)
    if req.meth == @http.Post && segs.length() == 4 && segs[3] == "attachments" {
      if !user.can_edit_bom() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权限上传工程附件")
      }
      let ct = header_val(req.headers, "content-type")
      let raw = @plugin_kit.read_body_bytes(
        body_reader,
        @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES + 65536,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.filename is Some(_) {
          file_part = Some(p)
          break
        }
      }
      match file_part {
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "未找到上传文件字段")
        Some(fp) => {
          let fname = fp.filename.unwrap_or("attachment.bin")
          let validated = match
            @plugin_kit.validate_upload(
              fname,
              fp.content_type,
              fp.data,
              allowed_exts=[".pdf", ".png", ".jpg", ".jpeg", ".webp", ".csv", ".txt"],
              max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
            ) {
            Ok(v) => v
            Err(fail) => raise fail
          }
          let hash = @plugin_kit.sha256_hex(fp.data)
          let aid = next_id("att")
          let safe_name = "\{aid}\{validated.ext}"
          let full_path = "\{self.config.uploads_dir}/\{safe_name}"
          @fs.write_file(full_path, fp.data) catch {
            e =>
              raise @plugin_kit.Internal("保存附件失败: \{@debug.to_string(e)}")
          }
          let rec = self.store.save_attachment(
            rev_id,
            validated.filename,
            validated.ext,
            validated.content_type,
            validated.size,
            hash,
            full_path,
            user,
          )
          let obj : Map[String, Json] = Map([])
          obj["attachment"] = rec.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(obj))
          return
        }
      }
    }
  }

  // GET /api/attachments/{id}
  if req.meth == @http.Get && segs.length() == 3 && segs[0] == "api" && segs[1] == "attachments" {
    drain_body(body_reader)
    let (att, fpath) = self.store.get_attachment(segs[2])
    let data = @fs.read_file(fpath) catch {
      _ => raise @plugin_kit.NotFound("附件文件已丢失")
    }
    let disp = if @plugin_kit.is_safe_inline_mime(att.mime_type) {
      "inline"
    } else {
      "attachment"
    }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
      disp,
      att.filename,
    )
    @plugin_kit.send_bytes(
      conn,
      200,
      data.binary(),
      content_type=att.mime_type,
      extra_headers=hdrs,
    )
    return
  }

  // GET /api/outbox & POST /api/outbox/{id}/retry
  if req.meth == @http.Get && segs == ["api", "outbox"] {
    drain_body(body_reader)
    let list = self.store.list_outbox()
    let obj : Map[String, Json] = Map([])
    obj["events"] = Json::array(list.map(o => o.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }
  if req.meth == @http.Post && segs.length() == 4 && segs[0] == "api" && segs[1] == "outbox" && segs[3] == "retry" {
    drain_body(body_reader)
    if !user.is_admin {
      raise @plugin_kit.Forbidden("仅管理员可重试 Outbox 事件")
    }
    let rec = self.store.retry_outbox_event(segs[2])
    let obj : Map[String, Json] = Map([])
    obj["event"] = rec.to_json()
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在: \{path}")
}

///|
fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim()
  if s.is_empty() {
    return default_val
  }
  let mut acc = 0
  for ch in s {
    let code = ch.to_int()
    if code < 48 || code > 57 {
      return default_val
    }
    acc = acc * 10 + (code - 48)
    if acc > 100000 {
      return 100000
    }
  }
  acc
}

///|
fn format_cents_cny(cents : Int64) -> String {
  let neg = cents < 0L
  let abs = if neg { -cents } else { cents }
  let yuan = abs / 100L
  let fen = abs % 100L
  let fen_str = if fen < 10L { "0\{fen}" } else { "\{fen}" }
  let sign = if neg { "-" } else { "" }
  "¥\{sign}\{yuan}.\{fen_str}"
}

///|
fn make_unified_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn format_unified_bom_entry(
  b : BomSummary,
  can_cost : Bool,
  is_en : Bool,
) -> Json {
  let factory_label = if b.factory_name != "" {
    b.factory_name
  } else {
    b.factory_id
  }
  let parts : Array[String] = []
  if factory_label != "" {
    parts.push(factory_label)
  }
  parts.push(
    if is_en {
      "\{b.line_count} lines"
    } else {
      "\{b.line_count} 行物料"
    },
  )
  if b.effective_from != "" {
    let eff_to = if b.effective_to != "" {
      b.effective_to
    } else if is_en {
      "Open-ended"
    } else {
      "长期有效"
    }
    parts.push(
      if is_en {
        "Effective \{b.effective_from} ~ \{eff_to}"
      } else {
        "生效 \{b.effective_from} ~ \{eff_to}"
      },
    )
  }
  if b.change_summary != "" {
    parts.push(b.change_summary)
  } else if b.product_spec != "" {
    parts.push(b.product_spec)
  }
  if can_cost && b.estimated_cost_cents > 0L {
    let money = format_cents_cny(b.estimated_cost_cents)
    parts.push(
      if is_en {
        "Est. cost \{money}"
      } else {
        "预估成本 \{money}"
      },
    )
  }

  let tags : Array[Json] = []
  let bom_type_label = if b.bom_type != "" {
    "BOM · \{b.bom_type}"
  } else if is_en {
    "BOM Revision"
  } else {
    "BOM 版本"
  }
  tags.push(make_unified_tag(bom_type_label, "info"))
  let (st_name, st_tone) = match b.status {
    "effective" => (if is_en { "Effective" } else { "已生效" }, "success")
    "approved" => (if is_en { "Approved" } else { "已批准" }, "info")
    "reviewing" => (if is_en { "Reviewing" } else { "评审中" }, "warning")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "superseded" => (if is_en { "Superseded" } else { "已替代" }, "muted")
    _ => (b.status, "muted")
  }
  tags.push(make_unified_tag(st_name, st_tone))
  if factory_label != "" {
    tags.push(make_unified_tag(factory_label, "muted"))
  }

  let open_query : Map[String, Json] = Map([])
  open_query["tab"] = Json::string("boms")
  open_query["bom_id"] = Json::string(b.id)
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string("bom:\{b.id}")
  entry["title"] = Json::string(
    "\{b.product_code} \{b.product_name} · \{b.revision_code}",
  )
  entry["desc"] = Json::string(parts.join(" · "))
  entry["activity"] = Json::string(b.updated_at)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
fn format_unified_item_entry(
  it : ItemRecord,
  can_cost : Bool,
  is_en : Bool,
) -> Json {
  let parts : Array[String] = []
  if it.spec != "" {
    parts.push(it.spec)
  }
  if it.base_uom_code != "" {
    parts.push(
      if is_en {
        "UOM \{it.base_uom_code}"
      } else {
        "主单位 \{it.base_uom_code}"
      },
    )
  }
  if it.default_factory_id != "" {
    parts.push(it.default_factory_id)
  }
  if it.notes != "" {
    parts.push(it.notes)
  }
  if can_cost && it.unit_cost_cents > 0L {
    let money = format_cents_cny(it.unit_cost_cents)
    parts.push(
      if is_en {
        "Unit cost \{money}"
      } else {
        "标准单价 \{money}"
      },
    )
  }

  let tags : Array[Json] = []
  let (tp_name, tp_tone) = match it.item_type {
    "finished" => (if is_en { "Item · Finished" } else { "物料 · 成品" }, "info")
    "subassembly" =>
      (if is_en { "Item · Subassembly" } else { "物料 · 半成品" }, "info")
    "component" => (if is_en { "Item · Component" } else { "物料 · 零件" }, "info")
    "raw" => (if is_en { "Item · Raw" } else { "物料 · 原材料" }, "info")
    "phantom" => (if is_en { "Item · Phantom" } else { "物料 · 虚拟件" }, "muted")
    "optional" => (if is_en { "Item · Optional" } else { "物料 · 可选件" }, "warning")
    _ => (if is_en { "Item" } else { "物料" }, "info")
  }
  tags.push(make_unified_tag(tp_name, tp_tone))
  let (st_name, st_tone) = match it.status {
    "active" => (if is_en { "Active" } else { "启用" }, "success")
    "obsolete" => (if is_en { "Obsolete" } else { "已淘汰" }, "danger")
    "inactive" => (if is_en { "Inactive" } else { "停用" }, "muted")
    _ => (it.status, "muted")
  }
  tags.push(make_unified_tag(st_name, st_tone))
  if it.base_uom_code != "" {
    tags.push(make_unified_tag(it.base_uom_code, "muted"))
  }

  let open_query : Map[String, Json] = Map([])
  open_query["tab"] = Json::string("items")
  open_query["item_id"] = Json::string(it.id)
  open_query["item_code"] = Json::string(it.item_code)
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string("item:\{it.id}")
  entry["title"] = Json::string("\{it.item_code} · \{it.name}")
  entry["desc"] = Json::string(parts.join(" · "))
  entry["activity"] = Json::string(it.updated_at)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}
