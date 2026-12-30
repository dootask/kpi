///|
/// Shared application state for the DooTask Tables HTTP server.
struct AppState {
  config : AppConfig
  store : Store
  auth : AuthStore
  sse : SseHub
}

///|
/// Initialize the database, run migrations + optional initial seeding, and construct `AppState`.
pub fn AppState::init(config : AppConfig) -> AppState raise ApiFail {
  let store = Store::open(config.db_path)
  seed_initial_workbooks(store, config.skip_seed)
  { config, store, auth: AuthStore::new(config), sse: SseHub::new() }
}

///|
pub fn AppState::close(self : AppState) -> Unit {
  self.store.close()
}

///|
fn status_reason(code : Int32) -> String {
  match code {
    200 => "OK"
    201 => "Created"
    204 => "No Content"
    400 => "Bad Request"
    401 => "Unauthorized"
    403 => "Forbidden"
    404 => "Not Found"
    405 => "Method Not Allowed"
    409 => "Conflict"
    410 => "Gone"
    413 => "Payload Too Large"
    500 => "Internal Server Error"
    502 => "Bad Gateway"
    _ => "OK"
  }
}

///|
async fn send_json(
  conn : @http.ServerConnection,
  status : Int32,
  payload : Json,
) -> Unit {
  let body = payload.stringify()
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Content-Type")] = "application/json; charset=utf-8"
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  conn.send_response(status, status_reason(status), extra_headers=headers)
  conn.write(body)
  conn.end_response()
}

///|
async fn send_ok(
  conn : @http.ServerConnection,
  data : Json,
  status~ : Int32 = 200,
) -> Unit {
  send_json(conn, status, ok_envelope(data))
}

///|
async fn send_api_fail(conn : @http.ServerConnection, err : ApiFail) -> Unit {
  match err {
    BadRequest(code, msg) => send_json(conn, 400, err_envelope(code, msg))
    Unauthorized(msg) => send_json(conn, 401, err_envelope("UNAUTHORIZED", msg))
    Forbidden(msg) => send_json(conn, 403, err_envelope("FORBIDDEN", msg))
    NotFound(msg) => send_json(conn, 404, err_envelope("NOT_FOUND", msg))
    Conflict(code, msg, latest) => {
      let extra : Map[String, Json] = Map([])
      if latest is Some(rec) {
        extra["latest"] = rec
      }
      send_json(conn, 409, err_envelope(code, msg, extra~))
    }
    PayloadTooLarge(msg) =>
      send_json(conn, 413, err_envelope("PAYLOAD_TOO_LARGE", msg))
    InternalError(msg) =>
      send_json(conn, 500, err_envelope("INTERNAL_ERROR", msg))
  }
}

///|
async fn drain_body(body_reader : &@io.Reader) -> Unit {
  let _ = body_reader.read_all() catch { _ => return }
}

///|
async fn read_json_object(
  body_reader : &@io.Reader,
) -> Map[String, Json] raise ApiFail {
  let raw = body_reader.read_all().text() catch {
    e => raise BadRequest("INVALID_BODY", "Failed to read request body: \{e}")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return Map([])
  }
  let parsed = @json.parse(trimmed) catch {
    e => raise BadRequest("INVALID_JSON", "Invalid JSON body: \{e}")
  }
  match parsed {
    Object(m) => m
    _ => raise BadRequest("INVALID_JSON", "Request body must be a JSON object")
  }
}

///|
fn get_opt_string(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
fn get_req_string(
  m : Map[String, Json],
  key : String,
) -> String raise ApiFail {
  match m.get(key) {
    Some(String(s)) => s
    _ => raise BadRequest("MISSING_FIELD", "Missing required string field: \{key}")
  }
}

///|
fn get_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    _ => None
  }
}

///|
fn get_opt_bool(m : Map[String, Json], key : String) -> Bool? {
  match m.get(key) {
    Some(True) => Some(true)
    Some(False) => Some(false)
    _ => None
  }
}

///|
fn get_opt_nullable_string(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    Some(Null) => Some("")
    _ => None
  }
}

///|
fn is_share_expired(expires_at : String, now_iso : String) -> Bool {
  let trimmed = expires_at.trim().to_owned()
  if trimmed == "" {
    return false
  }
  let normalized = if trimmed.length() == 10 && !trimmed.contains("T") {
    "\{trimmed}T23:59:59Z"
  } else {
    trimmed
  }
  normalized < now_iso
}

///|
fn get_opt_object(m : Map[String, Json], key : String) -> Map[String, Json]? {
  match m.get(key) {
    Some(Object(o)) => Some(o)
    _ => None
  }
}

///|
fn path_segments(pathname : String) -> Array[String] {
  let segs : Array[String] = []
  for part in pathname.split("/") {
    let s = part.to_owned()
    if s != "" {
      segs.push(url_decode(s))
    }
  }
  segs
}

///|
fn table_payload_json(
  table : TableInfo,
  fields : Array[FieldDef],
  records : Array[RecordItem],
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["table"] = table.to_json()
  obj["fields"] = Json::array(fields.map(f => f.to_json()))
  obj["records"] = Json::array(records.map(r => r.to_json()))
  obj["views"] = table.views
  obj["format_rules"] = table.format_rules
  Json::object(obj)
}

///|
fn AppState::broadcast_schema_updated(
  self : AppState,
  table_id : String,
) -> Unit {
  let payload : Map[String, Json] = Map([])
  payload["table_id"] = Json::string(table_id)
  self.sse.broadcast(table_id, "schema.updated", Json::object(payload))
}

///|
fn AppState::handle_create_table_with_import(
  self : AppState,
  workbook_id : String,
  body : Map[String, Json],
  user_id : Int32,
) -> Json raise ApiFail {
  let name = get_opt_string(body, "name").unwrap_or("新数据表").trim().to_owned()
  let table_name = if name == "" { "新数据表" } else { name }

  // Case 1: template_id provided
  if get_opt_string(body, "template_id") is Some(tid) &&
    tid.trim().to_owned() != "" {
    let (table, fields, records) = create_table_from_template(
      self.store,
      workbook_id,
      tid.trim().to_owned(),
      custom_name=table_name,
      user_id~,
    )
    return table_payload_json(table, fields, records)
  }

  // Case 2: custom fields/records provided (Excel/CSV bulk import)
  match body.get("fields") {
    Some(Array(raw_fields)) if !raw_fields.is_empty() => {
      let table = self.store.insert_table(workbook_id, table_name)
      let key_to_id : Map[String, String] = Map([])
      let created_fields : Array[FieldDef] = []
      let mut first_select_id : String? = None
      for idx, rf in raw_fields {
        match rf {
          Object(fm) => {
            let fname = get_opt_string(fm, "name")
              .unwrap_or("列 \{idx + 1}")
              .trim()
              .to_owned()
            let ftype = get_opt_string(fm, "type").unwrap_or("text")
            let safe_type = if is_valid_field_type(ftype) {
              ftype
            } else {
              "text"
            }
            let fconfig = fm.get("config").unwrap_or(Json::object(Map([])))
            let fwidth = get_opt_int(fm, "width").unwrap_or(150)
            let field = self.store.insert_field(
              table.id,
              fname,
              safe_type,
              fconfig,
              width=fwidth,
              is_primary=idx == 0,
              skip_validation=safe_type == "formula",
            )
            key_to_id[field.name] = field.id
            key_to_id[field.id] = field.id
            if get_opt_string(fm, "id") is Some(temp_id) && temp_id != "" {
              key_to_id[temp_id] = field.id
            }
            if get_opt_string(fm, "key") is Some(temp_key) && temp_key != "" {
              key_to_id[temp_key] = field.id
            }
            if safe_type == "select" && first_select_id is None {
              first_select_id = Some(field.id)
            }
            created_fields.push(field)
          }
          _ => ()
        }
      }
      let views = build_default_views(first_select_id)
      let format_rules = body.get("format_rules")
      let updated_table = self.store.update_table(
        table.id,
        views~,
        format_rules?,
      )
      if body.get("records") is Some(Array(raw_records)) &&
        !raw_records.is_empty() {
        let mapped_rows : Array[Map[String, Json]] = []
        for rr in raw_records {
          let src_cells : Map[String, Json] = match rr {
            Object(rm) =>
              match rm.get("cells") {
                Some(Object(cm)) => cm
                _ => rm
              }
            _ => continue
          }
          let dst : Map[String, Json] = Map([])
          for k, v in src_cells {
            let target_id = key_to_id.get(k).unwrap_or(k)
            dst[target_id] = v
          }
          mapped_rows.push(dst)
        }
        let _ = self.store.insert_records_batch(
          updated_table.id,
          mapped_rows,
          user_id,
        )
      }
      let final_fields = self.store.list_fields(updated_table.id)
      let final_records = self.store.list_records(updated_table.id, final_fields)
      return table_payload_json(updated_table, final_fields, final_records)
    }
    _ => {
      // Case 3: blank table
      let (table, fields, records) = create_blank_table(
        self.store,
        workbook_id,
        table_name,
      )
      return table_payload_json(table, fields, records)
    }
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/tables/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/tables/api/") {
    return pathname[12:].to_owned()
  }
  pathname
}

///|
/// Main HTTP request handler for both API routes and static frontend assets.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = split_path_query(req.path)
  let pathname = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static file server / SPA fallback
  if !pathname.has_prefix("/api/") && pathname != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        serve_static_with_headers(
          self.config.static_dir,
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        serve_static_with_headers(
          self.config.static_dir,
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ => send_json(conn, 405, err_envelope("METHOD_NOT_ALLOWED", "Method not allowed"))
    }
    return
  }

  let segs = path_segments(pathname)
  // segs[0] == "api"

  // 1. Public unauthenticated endpoints
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["status"] = Json::string("ok")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(APP_VERSION)
    send_ok(conn, Json::object(data))
    return
  }

  if segs.length() == 3 &&
    segs[1] == "exports" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    // Keep token reusable within its 60s TTL so Electron/Safari/mobile download handoffs never fail on retry
    match self.auth.get_export(token, consume=false) {
      None =>
        send_json(
          conn,
          404,
          err_envelope("EXPORT_NOT_FOUND", "Export link expired or not found"),
        )
      Some(entry) => {
        let headers : Map[@http.CaseInsensitiveString, String] = Map([])
        headers[@http.CaseInsensitiveString("Content-Type")] = entry.mime
        headers[@http.CaseInsensitiveString("Content-Disposition")] =
          "attachment; filename=\"\{entry.filename}\""
        headers[@http.CaseInsensitiveString("Content-Length")] = entry.data
          .length()
          .to_string()
        headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
        conn.send_response(200, "OK", extra_headers=headers)
        if !is_head {
          conn.write(entry.data)
        }
        conn.end_response()
      }
    }
    return
  }

  // Public unauthenticated read-only share endpoint: GET /api/public/tables/:token
  if segs.length() == 4 &&
    segs[1] == "public" &&
    segs[2] == "tables" &&
    req.meth == @http.Get {
    drain_body(body_reader)
    let token = segs[3]
    try {
      let share = match self.store.get_share_by_token(token) {
        Some(s) if s.enabled => s
        _ => {
          send_json(
            conn,
            404,
            err_envelope(
              "SHARE_NOT_FOUND",
              "Share link not found or has been disabled",
            ),
          )
          return
        }
      }
      let table = match self.store.get_table(share.table_id) {
        Some(t) => t
        None => {
          send_json(
            conn,
            404,
            err_envelope("SHARE_NOT_FOUND", "Shared table no longer exists"),
          )
          return
        }
      }
      let (_, now_iso) = self.store.now_utc()
      if is_share_expired(share.expires_at, now_iso) {
        send_json(
          conn,
          410,
          err_envelope("SHARE_EXPIRED", "This share link has expired"),
        )
        return
      }
      if share.password_hash != "" {
        let header_pw = req.headers
          .get(@http.CaseInsensitiveString("X-Share-Password"))
          .unwrap_or("")
        let candidate = if header_pw != "" {
          header_pw
        } else {
          query.get("password").unwrap_or("")
        }
        let extra : Map[String, Json] = Map([])
        extra["table_name"] = Json::string(table.name)
        if candidate == "" {
          send_json(
            conn,
            403,
            err_envelope(
              "PASSWORD_REQUIRED",
              "Password is required to access this shared table",
              extra~,
            ),
          )
          return
        }
        if !verify_share_password(share.password_hash, candidate) {
          send_json(
            conn,
            403,
            err_envelope(
              "INVALID_PASSWORD",
              "Invalid password for this shared table",
              extra~,
            ),
          )
          return
        }
      }
      let fields = self.store.list_fields(table.id)
      let all_records = self.store.list_records(table.id, fields)
      let visible_records = apply_view_filters_and_sorts(
        fields,
        all_records,
        table.views,
        share.view_id,
      )
      let public_records = visible_records.map(r => {
        sanitize_record_for_public(fields, r)
      })
      let table_meta : Map[String, Json] = Map([])
      table_meta["id"] = Json::string(table.id)
      table_meta["name"] = Json::string(table.name)
      let share_meta : Map[String, Json] = Map([])
      share_meta["view_id"] = Json::string(share.view_id)
      share_meta["allow_export"] = Json::boolean(share.allow_export)
      share_meta["expires_at"] = Json::string(share.expires_at)
      let data : Map[String, Json] = Map([])
      data["table"] = Json::object(table_meta)
      data["fields"] = Json::array(fields.map(f => f.to_json()))
      data["records"] = Json::array(public_records)
      data["views"] = table.views
      data["format_rules"] = table.format_rules
      data["share"] = Json::object(share_meta)
      send_ok(conn, Json::object(data))
    } catch {
      BadRequest(c, m) => send_api_fail(conn, BadRequest(c, m))
      Unauthorized(m) => send_api_fail(conn, Unauthorized(m))
      Forbidden(m) => send_api_fail(conn, Forbidden(m))
      NotFound(m) => send_api_fail(conn, NotFound(m))
      Conflict(c, m, l) => send_api_fail(conn, Conflict(c, m, l))
      PayloadTooLarge(m) => send_api_fail(conn, PayloadTooLarge(m))
      InternalError(m) => send_api_fail(conn, InternalError(m))
      err =>
        send_json(conn, 500, err_envelope("INTERNAL_ERROR", @debug.to_string(err)))
    }
    return
  }

  // 2. SSE endpoint (accepts ?token=<sse_token> OR Bearer auth)
  if segs.length() == 4 &&
    segs[1] == "tables" &&
    segs[3] == "events" &&
    req.meth == @http.Get {
    drain_body(body_reader)
    let table_id = segs[2]
    let authed : Bool = match query.get("token") {
      Some(tok) if tok != "" => self.auth.verify_sse_token(tok) is Some(_)
      _ => {
        let mut ok = false
        try {
          let _ = self.auth.authenticate(req.headers)
          ok = true
        } catch {
          _ => ok = false
        }
        ok
      }
    }
    if !authed {
      send_json(
        conn,
        401,
        err_envelope("UNAUTHORIZED", "Invalid or missing SSE token"),
      )
      return
    }
    let exists = self.store.get_table(table_id) catch {
      e => {
        send_api_fail(conn, e)
        return
      }
    }
    if exists is None {
      send_json(conn, 404, err_envelope("NOT_FOUND", "Table not found"))
      return
    }
    self.sse.stream_table(table_id, conn)
    return
  }

  // 3. All remaining /api/* endpoints require authentication
  try {
    let user = self.auth.authenticate(req.headers)

    // GET /api/ping
    if segs.length() == 2 && segs[1] == "ping" && req.meth == @http.Get {
      drain_body(body_reader)
      let data : Map[String, Json] = Map([])
      data["user"] = user.to_json()
      data["engine"] = Json::string("moonbit-native")
      data["version"] = Json::string(APP_VERSION)
      data["formula_functions"] = Json::number(
        @formula.list_functions().length().to_double(),
      )
      send_ok(conn, Json::object(data))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated search protocol §1.5)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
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
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")
      let payload = execute_unified_search(
        self.store,
        user,
        raw_term,
        limit,
        offset,
        is_en,
      )
      send_json(conn, 200, payload)
      return
    }

    // POST /api/sse-token
    if segs.length() == 2 && segs[1] == "sse-token" && req.meth == @http.Post {
      drain_body(body_reader)
      let tok = self.auth.issue_sse_token(user)
      let data : Map[String, Json] = Map([])
      data["token"] = Json::string(tok)
      send_ok(conn, Json::object(data))
      return
    }

    // GET /api/templates
    if segs.length() == 2 && segs[1] == "templates" && req.meth == @http.Get {
      drain_body(body_reader)
      let arr = list_templates().map(t => t.to_json())
      send_ok(conn, Json::array(arr))
      return
    }

    // /api/workbooks
    if segs.length() == 2 && segs[1] == "workbooks" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let wbs = self.store.list_workbooks().map(w => w.to_json())
          send_ok(conn, Json::array(wbs))
          return
        }
        @http.Post => {
          let body = read_json_object(body_reader)
          let name = get_opt_string(body, "name").unwrap_or("")
          let description = get_opt_string(body, "description").unwrap_or("")
          let icon = get_opt_string(body, "icon").unwrap_or("")
          let template_id = get_opt_string(body, "template_id")
          let wb = create_workbook_with_template(
            self.store,
            name,
            description,
            icon,
            template_id?,
            user_id=user.userid,
          )
          send_ok(conn, wb.to_json(), status=201)
          return
        }
        _ => ()
      }
    }

    // /api/workbooks/:id
    if segs.length() == 3 && segs[1] == "workbooks" {
      let wb_id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_workbook(wb_id) {
            Some(wb) => send_ok(conn, wb.to_json())
            None => raise NotFound("Workbook not found: \{wb_id}")
          }
          return
        }
        @http.Patch => {
          let body = read_json_object(body_reader)
          let name = get_opt_string(body, "name")
          let description = get_opt_string(body, "description")
          let icon = get_opt_string(body, "icon")
          let wb = self.store.update_workbook(wb_id, name?, icon?, description?)
          send_ok(conn, wb.to_json())
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          self.store.delete_workbook(wb_id)
          let data : Map[String, Json] = Map([])
          data["deleted"] = Json::boolean(true)
          data["id"] = Json::string(wb_id)
          send_ok(conn, Json::object(data))
          return
        }
        _ => ()
      }
    }

    // POST /api/workbooks/:workbookId/tables
    if segs.length() == 4 &&
      segs[1] == "workbooks" &&
      segs[3] == "tables" &&
      req.meth == @http.Post {
      let wb_id = segs[2]
      let body = read_json_object(body_reader)
      let payload = self.handle_create_table_with_import(
        wb_id,
        body,
        user.userid,
      )
      send_ok(conn, payload, status=201)
      return
    }

    // /api/tables/:id
    if segs.length() == 3 && segs[1] == "tables" {
      let table_id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let table = match self.store.get_table(table_id) {
            Some(t) => t
            None => raise NotFound("Table not found: \{table_id}")
          }
          let fields = self.store.list_fields(table_id)
          let records = self.store.list_records(table_id, fields)
          send_ok(conn, table_payload_json(table, fields, records))
          return
        }
        @http.Patch => {
          let body = read_json_object(body_reader)
          let name = get_opt_string(body, "name")
          let views = body.get("views")
          let format_rules = body.get("format_rules")
          let updated = self.store.update_table(
            table_id,
            name?,
            views?,
            format_rules?,
          )
          self.broadcast_schema_updated(table_id)
          send_ok(conn, updated.to_json())
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          self.store.delete_table(table_id)
          let data : Map[String, Json] = Map([])
          data["deleted"] = Json::boolean(true)
          data["id"] = Json::string(table_id)
          send_ok(conn, Json::object(data))
          return
        }
        _ => ()
      }
    }

    // POST /api/tables/:id/query
    if segs.length() == 4 &&
      segs[1] == "tables" &&
      segs[3] == "query" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let table = match self.store.get_table(table_id) {
        Some(t) => t
        None => raise NotFound("Table not found: \{table_id}")
      }
      let body = read_json_object(body_reader)
      let fields = self.store.list_fields(table_id)
      let records = self.store.list_records(table_id, fields)
      let result = execute_table_query(table, fields, records, body)
      send_ok(conn, result)
      return
    }

    // GET / PUT /api/tables/:id/share
    if segs.length() == 4 && segs[1] == "tables" && segs[3] == "share" {
      let table_id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_table(table_id) {
            None => raise NotFound("Table not found: \{table_id}")
            Some(_) => ()
          }
          match self.store.get_share_by_table(table_id) {
            Some(share) => send_ok(conn, share.to_config_json())
            None => send_ok(conn, empty_share_config_json())
          }
          return
        }
        @http.Put => {
          let body = read_json_object(body_reader)
          let enabled = get_opt_bool(body, "enabled")
          let password = get_opt_string(body, "password")
          let clear_password = get_opt_bool(body, "clear_password").unwrap_or(
            false,
          )
          let expires_at = get_opt_nullable_string(body, "expires_at")
          let view_id = get_opt_nullable_string(body, "view_id")
          let allow_export = get_opt_bool(body, "allow_export")
          let share = self.store.upsert_share(
            table_id,
            enabled?,
            password?,
            clear_password~,
            expires_at?,
            view_id?,
            allow_export?,
            user_id=user.userid,
          )
          send_ok(conn, share.to_config_json())
          return
        }
        _ => ()
      }
    }

    // POST /api/tables/:id/share/rotate
    if segs.length() == 5 &&
      segs[1] == "tables" &&
      segs[3] == "share" &&
      segs[4] == "rotate" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let table_id = segs[2]
      let share = self.store.rotate_share_token(table_id, user_id=user.userid)
      send_ok(conn, share.to_config_json())
      return
    }

    // POST /api/tables/:tableId/fields
    if segs.length() == 4 &&
      segs[1] == "tables" &&
      segs[3] == "fields" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let body = read_json_object(body_reader)
      let name = get_req_string(body, "name")
      let field_type = get_req_string(body, "type")
      let config = body.get("config").unwrap_or(Json::object(Map([])))
      let width = get_opt_int(body, "width").unwrap_or(150)
      let field = self.store.insert_field(
        table_id,
        name,
        field_type,
        config,
        width~,
      )
      self.broadcast_schema_updated(table_id)
      send_ok(conn, field.to_json(), status=201)
      return
    }

    // POST /api/tables/:id/query
    if segs.length() == 4 &&
      segs[1] == "tables" &&
      segs[3] == "query" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let table = match self.store.get_table(table_id) {
        Some(t) => t
        None => raise NotFound("Table not found: \{table_id}")
      }
      let body = read_json_object(body_reader)
      let fields = self.store.list_fields(table_id)
      let records = self.store.list_records(table_id, fields)
      let result = execute_table_query(table, fields, records, body)
      send_ok(conn, result)
      return
    }

    // GET / PUT /api/tables/:id/share
    if segs.length() == 4 && segs[1] == "tables" && segs[3] == "share" {
      let table_id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          match self.store.get_table(table_id) {
            None => raise NotFound("Table not found: \{table_id}")
            Some(_) => ()
          }
          match self.store.get_share_by_table(table_id) {
            Some(share) => send_ok(conn, share.to_config_json())
            None => send_ok(conn, empty_share_config_json())
          }
          return
        }
        @http.Put => {
          let body = read_json_object(body_reader)
          let enabled = get_opt_bool(body, "enabled")
          let password = get_opt_string(body, "password")
          let clear_password = get_opt_bool(body, "clear_password").unwrap_or(
            false,
          )
          let expires_at = get_opt_nullable_string(body, "expires_at")
          let view_id = get_opt_nullable_string(body, "view_id")
          let allow_export = get_opt_bool(body, "allow_export")
          let share = self.store.upsert_share(
            table_id,
            enabled?,
            password?,
            clear_password~,
            expires_at?,
            view_id?,
            allow_export?,
            user_id=user.userid,
          )
          send_ok(conn, share.to_config_json())
          return
        }
        _ => ()
      }
    }

    // POST /api/tables/:id/share/rotate
    if segs.length() == 5 &&
      segs[1] == "tables" &&
      segs[3] == "share" &&
      segs[4] == "rotate" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let table_id = segs[2]
      let share = self.store.rotate_share_token(table_id, user_id=user.userid)
      send_ok(conn, share.to_config_json())
      return
    }

    // POST /api/tables/:tableId/fields/reorder
    if segs.length() == 5 &&
      segs[1] == "tables" &&
      segs[3] == "fields" &&
      segs[4] == "reorder" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let body = read_json_object(body_reader)
      let ids : Array[String] = []
      match body.get("field_ids") {
        Some(Array(arr)) =>
          for item in arr {
            match item {
              String(s) => ids.push(s)
              _ => ()
            }
          }
        _ => raise BadRequest("MISSING_FIELD", "Missing required array: field_ids")
      }
      let fields = self.store.reorder_fields(table_id, ids)
      self.broadcast_schema_updated(table_id)
      let data : Map[String, Json] = Map([])
      data["fields"] = Json::array(fields.map(f => f.to_json()))
      send_ok(conn, Json::object(data))
      return
    }

    // /api/fields/:id
    if segs.length() == 3 && segs[1] == "fields" {
      let field_id = segs[2]
      match req.meth {
        @http.Patch => {
          let body = read_json_object(body_reader)
          let name = get_opt_string(body, "name")
          let field_type = get_opt_string(body, "type")
          let config = body.get("config")
          let width = get_opt_int(body, "width")
          let sort_order = get_opt_int(body, "sort_order")
          let updated = self.store.update_field(
            field_id,
            name?,
            field_type?,
            config?,
            width?,
            sort_order?,
          )
          self.broadcast_schema_updated(updated.table_id)
          send_ok(conn, updated.to_json())
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let table_id = self.store.delete_field(field_id)
          self.broadcast_schema_updated(table_id)
          let data : Map[String, Json] = Map([])
          data["deleted"] = Json::boolean(true)
          data["id"] = Json::string(field_id)
          send_ok(conn, Json::object(data))
          return
        }
        _ => ()
      }
    }

    // POST /api/tables/:tableId/records
    if segs.length() == 4 &&
      segs[1] == "tables" &&
      segs[3] == "records" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let body = read_json_object(body_reader)
      let cells = get_opt_object(body, "cells").unwrap_or(Map([]))
      let linked_task_id = get_opt_int(body, "linked_task_id")
      let rec = self.store.insert_record(
        table_id,
        cells,
        user.userid,
        linked_task_id?,
      )
      self.sse.broadcast(table_id, "record.created", rec.to_json())
      send_ok(conn, rec.to_json(), status=201)
      return
    }

    // POST /api/tables/:tableId/records/batch
    if segs.length() == 5 &&
      segs[1] == "tables" &&
      segs[3] == "records" &&
      segs[4] == "batch" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let body = read_json_object(body_reader)
      let rows : Array[Map[String, Json]] = []
      match body.get("rows") {
        Some(Array(arr)) =>
          for item in arr {
            match item {
              Object(rm) =>
                match rm.get("cells") {
                  Some(Object(cm)) => rows.push(cm)
                  _ => rows.push(rm)
                }
              _ => ()
            }
          }
        _ => raise BadRequest("MISSING_FIELD", "Missing required array: rows")
      }
      let created = self.store.insert_records_batch(table_id, rows, user.userid)
      self.broadcast_schema_updated(table_id)
      let data : Map[String, Json] = Map([])
      data["created"] = Json::number(created.to_double())
      send_ok(conn, Json::object(data), status=201)
      return
    }

    // POST /api/tables/:tableId/records/batch-delete
    if segs.length() == 5 &&
      segs[1] == "tables" &&
      segs[3] == "records" &&
      segs[4] == "batch-delete" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let body = read_json_object(body_reader)
      let ids : Array[String] = []
      match body.get("ids") {
        Some(Array(arr)) =>
          for item in arr {
            match item {
              String(s) => ids.push(s)
              _ => ()
            }
          }
        _ => raise BadRequest("MISSING_FIELD", "Missing required array: ids")
      }
      let deleted = self.store.delete_records_batch(table_id, ids)
      for rid in ids {
        let ev : Map[String, Json] = Map([])
        ev["id"] = Json::string(rid)
        ev["table_id"] = Json::string(table_id)
        self.sse.broadcast(table_id, "record.deleted", Json::object(ev))
      }
      let data : Map[String, Json] = Map([])
      data["deleted"] = Json::number(deleted.to_double())
      send_ok(conn, Json::object(data))
      return
    }

    // /api/records/:id
    if segs.length() == 3 && segs[1] == "records" {
      let record_id = segs[2]
      match req.meth {
        @http.Patch => {
          let body = read_json_object(body_reader)
          let cells = get_opt_object(body, "cells").unwrap_or(Map([]))
          let expected_version = get_opt_int(body, "version")
          let linked_task_id = get_opt_int(body, "linked_task_id")
          let updated = self.store.update_record(
            record_id,
            cells,
            user.userid,
            expected_version?,
            linked_task_id?,
          )
          self.sse.broadcast(updated.table_id, "record.updated", updated.to_json())
          send_ok(conn, updated.to_json())
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let table_id = self.store.delete_record(record_id)
          let ev : Map[String, Json] = Map([])
          ev["id"] = Json::string(record_id)
          ev["table_id"] = Json::string(table_id)
          self.sse.broadcast(table_id, "record.deleted", Json::object(ev))
          let data : Map[String, Json] = Map([])
          data["deleted"] = Json::boolean(true)
          data["id"] = Json::string(record_id)
          send_ok(conn, Json::object(data))
          return
        }
        _ => ()
      }
    }

    // POST /api/formulas/validate
    if segs.length() == 3 &&
      segs[1] == "formulas" &&
      segs[2] == "validate" &&
      req.meth == @http.Post {
      let body = read_json_object(body_reader)
      let expression = get_req_string(body, "expression")
      let fields : Array[String] = []
      if body.get("fields") is Some(Array(arr)) {
        for item in arr {
          match item {
            String(s) => fields.push(s)
            _ => ()
          }
        }
      }
      let result = @formula.validate_formula(expression, fields)
      send_ok(conn, result.to_json())
      return
    }

    // GET /api/formulas/functions
    if segs.length() == 3 &&
      segs[1] == "formulas" &&
      segs[2] == "functions" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let funcs = @formula.list_functions().map(f => f.to_json())
      send_ok(conn, Json::array(funcs))
      return
    }

    // POST /api/exports
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = read_json_object(body_reader)
      let filename = get_opt_string(body, "filename").unwrap_or("export.xlsx")
      let content_base64 = get_req_string(body, "content_base64")
      let mime = get_opt_string(body, "mime").unwrap_or(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      )
      let token = self.auth.store_export(filename, content_base64, mime)
      let data : Map[String, Json] = Map([])
      data["token"] = Json::string(token)
      data["download_path"] = Json::string("/apps/tables/api/exports/\{token}")
      send_ok(conn, Json::object(data), status=201)
      return
    }

    // GET /api/dootask/dialogs
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "dialogs" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let page = match query.get("page") {
        Some(s) => Some(@string.parse_int(s) catch { _ => 1 })
        None => None
      }
      let pagesize = match query.get("pagesize") {
        Some(s) => Some(@string.parse_int(s) catch { _ => 50 })
        None => Some(50)
      }
      let client = @server.DooTaskClient::new(
        user.token,
        server=self.config.dootask_server,
      )
      let dialogs = client.get_dialog_list(page?, pagesize?) catch {
        @server.PermissionDenied(msg, ..) => raise Forbidden(msg)
        @server.Unauthorized(msg) => raise Unauthorized(msg)
        e =>
          raise InternalError(
            "Failed to fetch group dialogs: \{@debug.to_string(e)}",
          )
      }
      send_ok(conn, dialogs)
      return
    }

    // POST /api/tables/:id/share-dialog
    if segs.length() == 4 &&
      segs[1] == "tables" &&
      segs[3] == "share-dialog" &&
      req.meth == @http.Post {
      let table_id = segs[2]
      let table = match self.store.get_table(table_id) {
        Some(t) => t
        None => raise NotFound("Table not found: \{table_id}")
      }
      let body = read_json_object(body_reader)
      let dialog_id = match get_opt_int(body, "dialog_id") {
        Some(d) if d > 0 => d
        _ => raise BadRequest("INVALID_DIALOG_ID", "dialog_id must be a positive integer")
      }
      let summary = get_req_string(body, "summary").trim().to_owned()
      if summary == "" {
        raise BadRequest("EMPTY_SUMMARY", "summary cannot be empty")
      }
      let title = get_opt_string(body, "title").unwrap_or(table.name).trim().to_owned()
      let message_text = if title != "" {
        "**\{title}**\n\n\{summary}"
      } else {
        summary
      }
      let client = @server.DooTaskClient::new(
        user.token,
        server=self.config.dootask_server,
      )
      let resp = client.send_text_message(dialog_id, message_text) catch {
        @server.PermissionDenied(msg, ..) => raise Forbidden(msg)
        @server.Unauthorized(msg) => raise Unauthorized(msg)
        e =>
          raise InternalError(
            "Failed to send message to group dialog: \{@debug.to_string(e)}",
          )
      }
      send_ok(conn, resp)
      return
    }

    // Fallback for unknown API route
    drain_body(body_reader)
    send_json(
      conn,
      404,
      err_envelope("NOT_FOUND", "API endpoint not found: \{pathname}"),
    )
  } catch {
    BadRequest(c, m) => send_api_fail(conn, BadRequest(c, m))
    Unauthorized(m) => send_api_fail(conn, Unauthorized(m))
    Forbidden(m) => send_api_fail(conn, Forbidden(m))
    NotFound(m) => send_api_fail(conn, NotFound(m))
    Conflict(c, m, l) => send_api_fail(conn, Conflict(c, m, l))
    PayloadTooLarge(m) => send_api_fail(conn, PayloadTooLarge(m))
    InternalError(m) => send_api_fail(conn, InternalError(m))
    err =>
      send_json(conn, 500, err_envelope("INTERNAL_ERROR", @debug.to_string(err)))
  }
}

///|
/// Run the HTTP server forever on `srv` using this `AppState`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
