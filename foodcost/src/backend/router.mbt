///|
/// HTTP router, authentication, RBAC, AI guardrails, and pre-compressed static SPA serving
/// for Restaurant Food Cost & Variance (foodcost).
/// NOTE: Explicitly does NOT implement or register workspace global `search:` protocol.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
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
  { config, store, auth, auth_hook: None }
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
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn send_err(
  conn : @http.ServerConnection,
  err : @plugin_kit.ApiFail,
  request_id~ : String = "",
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(
    if request_id == "" { next_id("req") } else { request_id },
  )
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(msg)
  obj["message"] = Json::string(msg)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 10 * 1024 * 1024,
) -> Map[String, Json] raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return Map([])
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
  }
  match parsed {
    Object(m) => m
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON 对象")
  }
}

///|
fn header_val(
  headers : Map[@http.CaseInsensitiveString, String],
  name : String,
) -> String {
  headers.get(@http.CaseInsensitiveString(name)).unwrap_or("")
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/foodcost/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/foodcost/api/") {
    return pathname[14:].to_owned()
  }
  pathname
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
  let u = self.auth.authenticate(headers)
  let nick = u.nickname.trim().to_owned()
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let is_admin = u.is_admin || self.config.admin_user_ids.contains(u.userid)
  let is_chef = is_admin ||
    self.config.chef_user_ids.contains(u.userid) ||
    self.config.chef_user_ids.is_empty()
  let is_cost = is_admin ||
    self.config.cost_user_ids.contains(u.userid) ||
    self.config.cost_user_ids.is_empty()
  let is_rev = is_admin ||
    self.config.reviewer_user_ids.contains(u.userid) ||
    self.config.reviewer_user_ids.is_empty()
  let is_ai = header_val(headers, "x-ai-caller").to_lower() == "true" ||
    header_val(headers, "x-agent-caller").to_lower() == "true"
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_chef,
    is_cost_accountant: is_cost,
    is_reviewer: is_rev,
    is_ai,
    token: u.token,
  }
}

///|
pub async fn AppState::serve(self : AppState, server : @http.Server) -> Unit {
  server.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_path)

  if api_path.has_prefix("/api/") || api_path == "/api" {
    let req_id = header_val(req.headers, "x-request-id")
    self.handle_api(req.meth, api_path, query, req.headers, body_reader, conn) catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e), request_id=req_id)
    }
    return
  }

  drain_body(body_reader)
  let is_head = req.meth is @http.Head
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/foodcost",
    raw_path,
    is_head,
    req.headers,
    conn,
  )
}

///|
fn query_int(
  query : Map[String, String],
  key : String,
  default_val~ : Int32 = 0,
) -> Int32 {
  match query.get(key) {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    None => default_val
  }
}

///|
fn query_str(query : Map[String, String], key : String) -> String {
  match query.get(key) {
    Some(s) => s.trim().to_owned()
    None => ""
  }
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : @http.RequestMethod,
  api_path : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(api_path)

  // Public health check
  if segs.length() == 2 && segs[1] == "health" && meth is @http.Get {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("foodcost")
    m["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  let user = self.authenticate_request(headers)
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()
  let request_id = header_val(headers, "x-request-id").trim().to_owned()

  // GET /api/me
  if segs.length() == 2 && segs[1] == "me" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, user.to_json())
    return
  }

  // GET /api/dashboard & GET /api/foodcost-metrics
  if segs.length() == 2 &&
    (segs[1] == "dashboard" || segs[1] == "foodcost-metrics") &&
    meth is @http.Get {
    drain_body(body_reader)
    let res = self.store.get_foodcost_metrics(
      site_id=query_str(query, "site_id"),
      period_id=query_str(query, "period_id"),
    )
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/sites
  if segs.length() == 2 && segs[1] == "sites" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.list_sites())
    return
  }

  // /api/ingredients
  if segs.length() == 2 && segs[1] == "ingredients" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_ingredients(
        period_id=query_str(query, "period_id"),
        q=query_str(query, "q"),
        category=query_str(query, "category"),
        limit=query_int(query, "limit", default_val=100),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_ingredient(body, user, idem_key~, request_id~)
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // /api/ingredients/{id}/conversions & /api/ingredients/{id}/yields
  if segs.length() == 4 && segs[1] == "ingredients" && meth is @http.Post {
    let ing_id = segs[2]
    let body = read_optional_json_object(body_reader)
    if segs[3] == "conversions" {
      let res = self.store.configure_unit_conversion(
        ing_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
    if segs[3] == "yields" {
      let res = self.store.record_ingredient_yield(
        ing_id,
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // PUT /api/menu-prices
  if segs.length() == 2 && segs[1] == "menu-prices" && (meth is @http.Put || meth is @http.Post) {
    let body = read_optional_json_object(body_reader)
    let res = self.store.upsert_menu_price(body, user, request_id~)
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // /api/recipes
  if segs.length() == 2 && segs[1] == "recipes" {
    if meth is @http.Get {
      drain_body(body_reader)
      let res = self.store.list_recipes(
        site_id=query_str(query, "site_id"),
        period_id=query_str(query, "period_id"),
        status=query_str(query, "status"),
        q=query_str(query, "q"),
      )
      @plugin_kit.send_json(conn, 200, res)
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      let res = self.store.create_recipe_draft(
        body,
        user,
        idem_key~,
        request_id~,
      )
      @plugin_kit.send_json(conn, 201, res)
      return
    }
  }

  // POST /api/recipes/{id}/versions
  if segs.length() == 4 &&
    segs[1] == "recipes" &&
    segs[3] == "versions" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    let res = self.store.create_recipe_version(
      segs[2],
      body,
      user,
      idem_key~,
      request_id~,
    )
    @plugin_kit.send_json(conn, 201, res)
    return
  }

  // /api/recipe-versions/{id}/{validate|submit|review|activate}
  if segs.length() == 4 && segs[1] == "recipe-versions" && meth is @http.Post {
    let rv_id = segs[2]
    let action = segs[3]
    let body = read_optional_json_object(body_reader)
    if action == "validate" {
      @plugin_kit.send_json(
        conn,
        200,
        self.store.validate_recipe_version(rv_id, body),
      )
      return
    }
    if action == "submit" {
      @plugin_kit.send_json(
        conn,
        200,
        self.store.submit_recipe_version(
          rv_id,
          body,
          user,
          idem_key~,
          request_id~,
        ),
      )
      return
    }
    if action == "review" {
      @plugin_kit.send_json(
        conn,
        200,
        self.store.review_recipe_version(
          rv_id,
          body,
          user,
          idem_key~,
          request_id~,
        ),
      )
      return
    }
    if action == "activate" {
      @plugin_kit.send_json(
        conn,
        200,
        self.store.activate_recipe_version(
          rv_id,
          body,
          user,
          idem_key~,
          request_id~,
        ),
      )
      return
    }
  }

  // POST /api/cost-simulations
  if segs.length() == 2 && segs[1] == "cost-simulations" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.simulate_food_cost(body))
    return
  }

  // /api/cost-periods
  if segs.length() == 2 && segs[1] == "cost-periods" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.list_cost_periods(site_id=query_str(query, "site_id")),
      )
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        201,
        self.store.open_cost_period(body, user, idem_key~, request_id~),
      )
      return
    }
  }

  // /api/cost-periods/{id}/...
  if segs.length() == 4 && segs[1] == "cost-periods" {
    let pid = segs[2]
    let sub = segs[3]
    if sub == "known-uses" && meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_known_uses(pid))
      return
    }
    if sub == "snapshots" && meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.list_period_snapshots_and_adjustments(pid),
      )
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      if sub == "receipts" {
        @plugin_kit.send_json(
          conn,
          201,
          self.store.import_receipt_costs(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
      if sub == "flows" {
        @plugin_kit.send_json(
          conn,
          201,
          self.store.record_quantity_flow(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
      if sub == "stock-counts" {
        @plugin_kit.send_json(
          conn,
          200,
          self.store.record_stock_count(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
      if sub == "known-uses" {
        @plugin_kit.send_json(
          conn,
          201,
          self.store.record_known_use(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
      if sub == "calculate" {
        let persist = json_bool(body, "persist", default_val=true)
        @plugin_kit.send_json(
          conn,
          200,
          self.store.preview_period_variance(pid, persist~),
        )
        return
      }
      if sub == "submit-review" {
        @plugin_kit.send_json(
          conn,
          200,
          self.store.submit_period_review(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
      if sub == "close" {
        @plugin_kit.send_json(
          conn,
          200,
          self.store.close_cost_period(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
      if sub == "adjustments" {
        @plugin_kit.send_json(
          conn,
          201,
          self.store.adjust_closed_period(
            pid,
            body,
            user,
            idem_key~,
            request_id~,
          ),
        )
        return
      }
    }
  }

  // POST /api/usage-variances/{id}/review
  if segs.length() == 4 &&
    segs[1] == "usage-variances" &&
    segs[3] == "review" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.review_variance(segs[2], body, user, idem_key~, request_id~),
    )
    return
  }

  // /api/sales & /api/sales/preview
  if segs.length() == 2 && segs[1] == "sales" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.list_sales_rows(
          site_id=query_str(query, "site_id"),
          period_id=query_str(query, "period_id"),
          status=query_str(query, "status"),
        ),
      )
      return
    }
    if meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        201,
        self.store.import_sales(body, user, idem_key~, request_id~),
      )
      return
    }
  }
  if segs.length() == 3 &&
    segs[1] == "sales" &&
    segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.preview_sales_import(body))
    return
  }

  // /api/dish-mappings
  if segs.length() == 2 && segs[1] == "dish-mappings" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.list_dish_mappings())
      return
    }
    if meth is @http.Put || meth is @http.Post {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.configure_dish_mapping(body, user, request_id~),
      )
      return
    }
  }

  // C5 Common endpoints: audit-events, settings, templates, exports, imports, drafts
  if segs.length() == 2 && segs[1] == "audit-events" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.list_audit_events(
        entity_type=query_str(query, "entity_type"),
        limit=query_int(query, "limit", default_val=50),
      ),
    )
    return
  }

  if segs.length() == 2 && segs[1] == "settings" {
    if meth is @http.Get {
      drain_body(body_reader)
      @plugin_kit.send_json(conn, 200, self.store.get_settings())
      return
    }
    if meth is @http.Put {
      let body = read_optional_json_object(body_reader)
      @plugin_kit.send_json(
        conn,
        200,
        self.store.update_settings(body, user, request_id~),
      )
      return
    }
  }

  if segs.length() == 2 && segs[1] == "templates" && meth is @http.Get {
    drain_body(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.list_templates())
    return
  }

  if segs.length() == 2 && segs[1] == "exports" && meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(
      conn,
      201,
      self.store.create_export_csv(body, user, request_id~),
    )
    return
  }

  if segs.length() == 3 &&
    segs[1] == "imports" &&
    segs[2] == "preview" &&
    meth is @http.Post {
    let body = read_optional_json_object(body_reader)
    @plugin_kit.send_json(conn, 200, self.store.preview_sales_import(body))
    return
  }

  if segs.length() == 4 && segs[1] == "drafts" && meth is @http.Delete {
    drain_body(body_reader)
    @plugin_kit.send_json(
      conn,
      200,
      self.store.delete_draft(segs[2], segs[3], user, request_id~),
    )
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口路径不存在：\{api_path}")
}
