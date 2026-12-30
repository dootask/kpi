///|
/// Shared application state and HTTP router for the SOP MoonBit Native server.
/// Implements all PRD Section 3.4 SOP endpoints, C5 common endpoints,
/// and federated search (`/api/unified-search`).

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  notify_user_hook : ((Int32, String) -> Bool)?
  badge_hook : ((Int32, Int32) -> Unit)?
  departments_hook : ((String?) -> Array[DepartmentLite])?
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
  {
    config,
    store,
    auth,
    downloads,
    auth_hook: None,
    notify_user_hook: None,
    badge_hook: None,
    departments_hook: None,
  }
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
  req_id~ : String = "",
) -> Unit {
  let code = @plugin_kit.api_fail_code(err)
  let msg = @plugin_kit.api_fail_message(err)
  let status = @plugin_kit.api_fail_status(err)
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(
    if req_id == "" { "req-\{@plugin_kit.now_ms()}" } else { req_id },
  )
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(msg)
  obj["message"] = Json::string(msg)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn send_422_blockers(
  conn : @http.ServerConnection,
  code : String,
  message : String,
  blockers : Array[Json],
  req_id : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["request_id"] = Json::string(req_id)
  obj["code"] = Json::string(code)
  obj["error"] = Json::string(message)
  obj["message"] = Json::string(message)
  obj["blockingItems"] = Json::array(blockers)
  obj["field_errors"] = Json::array([])
  @plugin_kit.send_json(conn, 422, Json::object(obj))
}

///|
async fn read_body_raw_and_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 12 * 1024 * 1024,
) -> (String, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ("{}", Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为 JSON")
  }
  match parsed {
    Object(m) => (trimmed, m)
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
fn payload_sha256(raw : String) -> String {
  @plugin_kit.sha256_hex(@utf8.encode(raw))
}

///|
async fn send_idempotent_json(
  store : Store,
  conn : @http.ServerConnection,
  idem_key : String,
  route : String,
  actor_id : Int32,
  p_hash : String,
  status : Int32,
  payload : Json,
) -> Unit {
  if idem_key != "" {
    store.save_idempotency(
      idem_key,
      route,
      actor_id,
      p_hash,
      status,
      payload.stringify(),
    ) catch {
      _ => ()
    }
  }
  @plugin_kit.send_json(conn, status, payload)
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
          Some(u) => {
            if !u.active {
              raise @plugin_kit.Forbidden("账号已停用或离职，请联系管理员转交待办")
            }
            if u.is_admin || u.is_owner {
              self.store.record_known_admin(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  let nick = u.nickname.trim().to_owned()
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  let bindings = self.store.get_user_role_bindings(u.userid)

  let has_any_binding = bindings.length() > 0
  let mut has_active_binding = false
  let mut db_admin = false
  let mut db_owner = false
  let mut db_publisher = false
  let mut db_reviewer = false
  let mut db_executor = false
  let mut domain_id = DEFAULT_DOMAIN_ID

  for b in bindings {
    if b.active {
      has_active_binding = true
      domain_id = b.domain_id
      match b.role {
        "sop_admin" => db_admin = true
        "procedure_owner" => db_owner = true
        "version_publisher" => db_publisher = true
        "observation_reviewer" => db_reviewer = true
        "role_executor" => db_executor = true
        _ => ()
      }
    }
  }

  let active = if has_any_binding && !has_active_binding { false } else { true }
  if !active {
    raise @plugin_kit.Forbidden("当前账号作业手册权限已停用，待办需由管理员显式转交")
  }

  let is_admin = u.is_admin || db_admin
  let env_owner = self.config.owner_user_ids.contains(u.userid)
  let env_publisher = self.config.publisher_user_ids.contains(u.userid)
  let env_reviewer = self.config.reviewer_user_ids.contains(u.userid)
  let default_host_owner = u.is_admin && !has_any_binding &&
    self.config.owner_user_ids.length() == 0

  let is_owner = db_owner || env_owner || default_host_owner
  let is_publisher = db_publisher || env_publisher || default_host_owner
  let is_reviewer = db_reviewer || env_reviewer || default_host_owner
  let is_executor = db_executor || true

  if is_admin || is_owner {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }

  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    token: u.token,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: if is_owner || is_publisher || is_reviewer { "*" } else { domain_id },
    is_admin,
    is_owner,
    is_publisher,
    is_reviewer,
    is_executor,
    active: true,
  }
}

///|
fn parse_steps_from_json(arr : Array[Json]) -> Array[StepInput] {
  let out : Array[StepInput] = []
  for idx, item in arr {
    if item is Object(m) {
      let schema_str = match m.get("formSchema") {
        Some(String(s)) => s
        Some(Object(_) as obj) => obj.stringify()
        _ => json_str(m, "formSchemaRaw", "{}")
      }
      out.push({
        step_key: json_str(m, "stepKey", ""),
        position: json_int(m, "position", idx + 1),
        title: json_str(m, "title", ""),
        role_key: json_str(m, "roleKey", ""),
        reviewer_role_key: json_str(m, "reviewerRoleKey", ""),
        instructions: json_str(m, "instructions", ""),
        wiki_ref: json_str(m, "wikiRef", ""),
        image_url: json_str(m, "imageUrl", ""),
        critical: json_bool(m, "critical", false),
        form_schema: schema_str,
        signoff_mode: json_str(m, "signoffMode", "single"),
        expected_minutes: json_int(m, "expectedMinutes", 5),
      })
    }
  }
  out
}

///|
fn parse_edges_from_json(arr : Array[Json]) -> Array[StepEdgeInput] {
  let out : Array[StepEdgeInput] = []
  for item in arr {
    if item is Object(m) {
      let cond_str = match m.get("condition") {
        Some(String(s)) => s
        Some(Object(_) as obj) => obj.stringify()
        _ => json_str(m, "conditionJson", "{\"op\":\"always\"}")
      }
      out.push({
        from_key: json_str(m, "fromKey", ""),
        to_key: json_str(m, "toKey", ""),
        condition_json: cond_str,
        label: json_str(m, "label", ""),
      })
    }
  }
  out
}

///|
fn allowed_actions_for_version(
  v : ProcedureVersionRecord,
  actor : AuthUser,
) -> Array[String] {
  let out : Array[String] = []
  match v.status {
    "draft" => {
      if actor.can_author_sop() {
        out.push("edit_steps")
        out.push("validate")
        out.push("submit")
        out.push("delete_draft")
      }
    }
    "in_review" => {
      if actor.can_publish_sop() && actor.userid != v.author_id {
        out.push("approve")
        out.push("return")
      }
    }
    "approved" | "scheduled" => {
      if actor.can_publish_sop() {
        out.push("publish")
      }
    }
    "effective" => {
      if actor.can_author_sop() {
        out.push("create_new_version")
        out.push("create_run")
      }
      if actor.can_publish_sop() {
        out.push("withdraw")
      }
    }
    _ => ()
  }
  out
}

///|
fn allowed_actions_for_run(
  r : RunRecord,
  actor : AuthUser,
) -> Array[String] {
  let out : Array[String] = []
  match r.status {
    "planned" | "ready" => {
      out.push("start")
      if actor.can_review_sop() {
        out.push("cancel")
      }
    }
    "running" => {
      out.push("pause")
      out.push("handoff")
      out.push("request_deviation")
      if actor.can_review_sop() {
        out.push("abort")
      }
    }
    "paused" => {
      if r.pause_source != "withdrawal" && actor.can_review_sop() {
        out.push("resume")
      }
      out.push("handoff")
      if actor.can_review_sop() {
        out.push("abort")
      }
    }
    "awaiting_review" => {
      if actor.can_review_sop() {
        out.push("complete")
        out.push("abort")
      }
    }
    "completed" => {
      if actor.can_review_sop() {
        out.push("amend")
      }
    }
    _ => ()
  }
  out
}

///|
fn allowed_actions_for_step_run(
  sr : StepRunRecord,
  run : RunRecord,
  actor : AuthUser,
) -> Array[String] {
  let out : Array[String] = []
  if run.version_status == "withdrawn" || run.pause_source == "withdrawal" {
    return out
  }
  let is_exc = sr.step_key.contains("exception")
  let run_allows = run.status == "running" ||
    (run.status == "paused" && run.pause_source == "exception" && is_exc)
  if !run_allows {
    return out
  }
  match sr.status {
    "available" => {
      out.push("start")
      out.push("submit")
      if !sr.critical && actor.can_review_sop() {
        out.push("skip")
      }
    }
    "in_progress" => {
      out.push("submit")
      if !sr.critical && actor.can_review_sop() {
        out.push("skip")
      }
    }
    "submitted" => {
      if sr.signoff_mode == "dual" &&
        actor.userid != sr.executor_id &&
        actor.can_review_sop() {
        out.push("verify")
        out.push("return")
      }
    }
    _ => ()
  }
  out
}

///|
fn build_run_export_csv(
  run : RunRecord,
  step_runs : Array[StepRunRecord],
  signoffs : Array[StepSignoffRecord],
  amendments : Array[RunAmendmentRecord],
) -> String {
  let sb = StringBuilder::new()
  // UTF-8 BOM + CSV formula-injection safe escaping via @plugin_kit.csv_escape
  sb.write_string("\u{FEFF}")
  sb.write_string("类型,执行单号,作业编号,版本,步骤标识,步骤名称,岗位,关键步骤,状态,执行人,录入数据,双签/补正说明,时间\n")
  for sr in step_runs {
    let row : Array[String] = [
      "STEP",
      run.run_code,
      run.procedure_code,
      "v\{run.version_no}",
      sr.step_key,
      sr.title,
      role_label_zh(sr.role_key),
      if sr.critical { "是" } else { "否" },
      sr.status,
      sr.executor_name,
      sr.values_json,
      if sr.skip_reason != "" { sr.skip_reason } else { sr.condition_evidence },
      if sr.completed_at != "" { sr.completed_at } else { sr.started_at },
    ]
    sb.write_string(row.map(@plugin_kit.csv_escape).join(","))
    sb.write_string("\n")
  }
  for so in signoffs {
    let row : Array[String] = [
      "SIGNOFF",
      run.run_code,
      run.procedure_code,
      "v\{run.version_no}",
      so.step_run_id,
      so.kind,
      "",
      "",
      so.result,
      so.user_name,
      "",
      so.note,
      so.signed_at,
    ]
    sb.write_string(row.map(@plugin_kit.csv_escape).join(","))
    sb.write_string("\n")
  }
  for am in amendments {
    let row : Array[String] = [
      "AMENDMENT",
      run.run_code,
      run.procedure_code,
      "v\{run.version_no}",
      am.id,
      "完结补正",
      "",
      "",
      "amended",
      am.author_name,
      am.delta_json,
      "\{am.reason}（批准人：\{am.approver_name}）",
      am.created_at,
    ]
    sb.write_string(row.map(@plugin_kit.csv_escape).join(","))
    sb.write_string("\n")
  }
  sb.to_string()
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
fn strip_markup_plain(raw : String) -> String {
  let chars : Array[Char] = []
  for ch in raw {
    chars.push(ch)
  }
  let n = chars.length()
  let buf = StringBuilder()
  let mut prev_space = true
  let mut i = 0
  while i < n {
    let ch = chars[i]
    if ch == '<' {
      let mut j = i + 1
      let mut found_gt = false
      while j < n && j - i < 200 {
        if chars[j] == '>' {
          found_gt = true
          break
        }
        j += 1
      }
      if found_gt {
        if !prev_space {
          buf.write_char(' ')
          prev_space = true
        }
        i = j + 1
        continue
      }
    }
    if ch == ']' && i + 1 < n && chars[i + 1] == '(' {
      let mut j = i + 2
      let mut found_rp = false
      while j < n && j - i < 500 {
        if chars[j] == ')' {
          found_rp = true
          break
        }
        j += 1
      }
      if found_rp {
        if !prev_space {
          buf.write_char(' ')
          prev_space = true
        }
        i = j + 1
        continue
      }
    }
    if ch == ':' && i + 2 < n && chars[i + 1] == ':' && chars[i + 2] == ':' {
      while i < n && chars[i] == ':' {
        i += 1
      }
      if !prev_space {
        buf.write_char(' ')
        prev_space = true
      }
      continue
    }
    let is_noise = ch == '#' ||
      ch == '>' ||
      ch == '*' ||
      ch == '`' ||
      ch == '[' ||
      ch == ']' ||
      ch == '_' ||
      ch == '~' ||
      ch == '|' ||
      ch == '\r' ||
      ch == '\n' ||
      ch == '\t' ||
      ch == ' '
    if is_noise {
      if !prev_space {
        buf.write_char(' ')
        prev_space = true
      }
    } else if ch == '!' && i + 1 < n && chars[i + 1] == '[' {
      ()
    } else {
      buf.write_char(ch)
      prev_space = false
    }
    i += 1
  }
  buf.to_string().trim().to_owned()
}

///|
fn truncate_plain_chars(s : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut count = 0
  let mut truncated = false
  for ch in s {
    if count >= max_chars {
      truncated = true
      break
    }
    buf.write_char(ch)
    count += 1
  }
  if truncated {
    buf.write_string("...")
  }
  buf.to_string().trim().to_owned()
}

///|
fn build_sop_desc(
  primary : String,
  fallback_text : String,
  term : String,
  max_chars~ : Int = 140,
) -> String {
  let clean_primary = strip_markup_plain(primary)
  let clean_fallback = strip_markup_plain(fallback_text)
  let kw = term.trim().to_owned().to_lower()
  if clean_primary != "" {
    if kw == "" ||
      clean_primary.to_lower().contains(kw) ||
      !clean_fallback.to_lower().contains(kw) {
      return truncate_plain_chars(clean_primary, max_chars)
    }
  }
  if clean_fallback != "" {
    return truncate_plain_chars(clean_fallback, max_chars)
  }
  truncate_plain_chars(clean_primary, max_chars)
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    e => println("SOP HTTP server stopped: \{e}")
  }
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let req_id = "req-\{@plugin_kit.now_ms()}"
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let stripped = @plugin_kit.strip_app_prefix("/apps/sop", raw_path)
  let path = if stripped.has_prefix("/") { stripped } else { "/" + stripped }
  let segs = @plugin_kit.split_path_segments(path)
  let is_head = req.meth == @http.Head

  // Public health check
  if (req.meth == @http.Get || is_head) &&
    (path == "/api/health" || path == "/health") {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("sop")
    m["version"] = Json::string(self.config.version)
    m["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // Short-link downloads (/downloads/{token})
  if (req.meth == @http.Get || is_head) &&
    segs.length() == 2 &&
    segs[0] == "downloads" {
    drain_body(body_reader)
    self.downloads.serve(segs[1], conn, consume=false, is_head~)
    return
  }

  // Non-API requests serve the built Vite SPA with precompressed .br/.gz support
  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/sop",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  // CORS preflight
  if req.meth == @http.Options {
    drain_body(body_reader)
    @plugin_kit.send_text(conn, 204, "")
    return
  }

  // Authenticate all /api/* routes via Bearer AppToken
  let actor = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e, req_id~)
      return
    }
  }

  let idem_key = header_val(req.headers, "Idempotency-Key").trim().to_owned()
  let route_key = "\{req.meth}:\{path}"

  try {
    // =========================================================================
    // 1. Common Identity, Dashboard, Sites, Departments, Settings, Audit Events
    // =========================================================================
    if req.meth == @http.Get && path == "/api/me" {
      drain_body(body_reader)
      let my_acks = self.store.list_ack_requirements(
        actor,
        scope="mine",
        status="pending",
      )
      let my_roles = self.store.list_role_assignments(active_only=true).filter(
        fn(a) { a.user_id == actor.userid },
      )
      let m : Map[String, Json] = Map([])
      m["user"] = actor.to_json()
      m["version"] = Json::string(self.config.version)
      m["pendingAckCount"] = Json::number(my_acks.length().to_double())
      m["roleAssignments"] = Json::array(my_roles.map(fn(a) { a.to_json() }))
      m["sites"] = Json::array(self.store.list_sites().map(fn(s) { s.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (联邦搜索协议 1.5 节)
    if req.meth == @http.Get && path == "/api/unified-search" {
      drain_body(body_reader)
      let raw_term = {
        let t = query.get("term").unwrap_or("").trim().to_owned()
        if t != "" {
          t
        } else {
          query.get("q").unwrap_or("").trim().to_owned()
        }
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
      let lang_header = header_val(req.headers, "Accept-Language")
        .trim()
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let matched : Array[Json] = []
      if raw_term != "" {
        let kw = raw_term.to_lower()
        let can_see_all_domains = actor.is_admin ||
          actor.domain_id == "*" ||
          actor.domain_id == ""
        let can_see_drafts = actor.is_admin ||
          actor.can_author_sop() ||
          actor.can_review_sop()

        // 1. Search SOP Procedures (and steps of their effective/latest version)
        let procedures = self.store.list_procedures(limit=100)
        for proc in procedures {
          if proc.status == "draft" &&
            !can_see_drafts &&
            proc.owner_id != actor.userid {
            continue
          }
          let domain_ok = can_see_all_domains ||
            proc.domain_id == "*" ||
            proc.domain_id == actor.domain_id ||
            proc.owner_id == actor.userid
          if !domain_ok {
            continue
          }

          let target_vid = if proc.current_version_id != "" {
            proc.current_version_id
          } else {
            proc.latest_version_id
          }
          let target_vno = if proc.current_version_no > 0 {
            proc.current_version_no
          } else {
            proc.latest_version_no
          }
          let steps = if target_vid != "" {
            self.store.list_steps_for_version(target_vid)
          } else {
            []
          }
          let step_sb = StringBuilder()
          let mut matched_step_snippet = ""
          for s in steps {
            if step_sb.to_string() != "" {
              step_sb.write_string(" · ")
            }
            step_sb.write_string(s.title)
            if s.instructions != "" {
              step_sb.write_string(" ")
              step_sb.write_string(s.instructions)
            }
            if matched_step_snippet == "" {
              let shay = "\{s.step_key} \{s.title} \{s.instructions}".to_lower()
              if shay.contains(kw) {
                matched_step_snippet = if s.instructions != "" {
                  "\{s.title}：\{s.instructions}"
                } else {
                  s.title
                }
              }
            }
          }
          let steps_text = step_sb.to_string()
          let hay = "\{proc.code} \{proc.title} \{proc.category} \{proc.description} \{proc.owner_name} v\{target_vno} \{steps_text}".to_lower()
          if !hay.contains(kw) {
            continue
          }

          let desc = build_sop_desc(
            proc.description,
            if matched_step_snippet != "" {
              matched_step_snippet
            } else {
              steps_text
            },
            raw_term,
            max_chars=140,
          )
          let tags : Array[Json] = []
          let cat_tag : Map[String, Json] = Map([])
          cat_tag["name"] = Json::string(
            if proc.category != "" {
              proc.category
            } else if is_en {
              "SOP"
            } else {
              "标准作业"
            },
          )
          cat_tag["tone"] = Json::string("info")
          tags.push(Json::object(cat_tag))

          if target_vno > 0 {
            let v_tag : Map[String, Json] = Map([])
            v_tag["name"] = Json::string("v\{target_vno}")
            v_tag["tone"] = Json::string("muted")
            tags.push(Json::object(v_tag))
          }

          let (pst_name, pst_tone) = match proc.status {
            "active" => (if is_en { "Effective" } else { "已生效" }, "success")
            "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
            "archived" => (if is_en { "Archived" } else { "已归档" }, "muted")
            _ => (proc.status, "muted")
          }
          let st_tag : Map[String, Json] = Map([])
          st_tag["name"] = Json::string(pst_name)
          st_tag["tone"] = Json::string(pst_tone)
          tags.push(Json::object(st_tag))

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("library")
          open_query["procedure_id"] = Json::string(proc.id)
          if target_vid != "" {
            open_query["version_id"] = Json::string(target_vid)
          }
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(proc.id)
          entry["title"] = Json::string("\{proc.code} \{proc.title}")
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(
            if proc.updated_at != "" { proc.updated_at } else { proc.created_at },
          )
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          matched.push(Json::object(entry))
        }

        // 2. Search SOP Runs (visible by site/domain scope or assignment)
        let runs = self.store.list_runs(limit=100)
        for run in runs {
          let mut visible = can_see_all_domains ||
            run.site_id == actor.domain_id ||
            run.domain_id == actor.domain_id ||
            run.owner_id == actor.userid ||
            run.final_reviewer_id == actor.userid
          if !visible {
            let assignees = self.store.list_run_assignees(run.id)
            for a in assignees {
              if a.user_id == actor.userid {
                visible = true
                break
              }
            }
          }
          if !visible {
            continue
          }

          let hay = "\{run.run_code} \{run.procedure_code} \{run.procedure_title} v\{run.version_no} \{run.site_name} \{run.business_date} \{run.owner_name} \{run.pause_reason} \{run.terminate_reason}".to_lower()
          if !hay.contains(kw) {
            continue
          }

          let desc_parts : Array[String] = [
            "\{run.procedure_code} v\{run.version_no}",
          ]
          if run.site_name != "" {
            desc_parts.push(run.site_name)
          }
          if run.business_date != "" {
            desc_parts.push(run.business_date)
          }
          if run.pause_reason != "" {
            desc_parts.push(strip_markup_plain(run.pause_reason))
          } else if run.terminate_reason != "" {
            desc_parts.push(strip_markup_plain(run.terminate_reason))
          }
          let desc = truncate_plain_chars(desc_parts.join(" · "), 140)

          let tags : Array[Json] = []
          let kind_tag : Map[String, Json] = Map([])
          kind_tag["name"] = Json::string(if is_en { "Run" } else { "执行单" })
          kind_tag["tone"] = Json::string("info")
          tags.push(Json::object(kind_tag))

          let (rst_name, rst_tone) = match run.status {
            "running" => (if is_en { "Running" } else { "执行中" }, "info")
            "paused" => (if is_en { "Paused" } else { "已暂停" }, "warning")
            "awaiting_review" => (
              if is_en { "Awaiting Review" } else { "待复核" },
              "warning",
            )
            "completed" => (if is_en { "Completed" } else { "已完成" }, "success")
            "planned" => (if is_en { "Planned" } else { "待开工" }, "muted")
            "ready" => (if is_en { "Ready" } else { "就绪" }, "info")
            "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
            "aborted" => (if is_en { "Aborted" } else { "已终止" }, "danger")
            _ => (run.status, "muted")
          }
          let rst_tag : Map[String, Json] = Map([])
          rst_tag["name"] = Json::string(rst_name)
          rst_tag["tone"] = Json::string(rst_tone)
          tags.push(Json::object(rst_tag))

          if run.site_name != "" {
            let site_tag : Map[String, Json] = Map([])
            site_tag["name"] = Json::string(run.site_name)
            site_tag["tone"] = Json::string("muted")
            tags.push(Json::object(site_tag))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("runs")
          open_query["run_id"] = Json::string(run.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(run.id)
          entry["title"] = Json::string(
            "\{run.run_code} · \{run.procedure_title}",
          )
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(
            if run.updated_at != "" { run.updated_at } else { run.created_at },
          )
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          matched.push(Json::object(entry))
        }
      }

      let entries : Array[Json] = []
      let end_idx = if offset + limit < matched.length() {
        offset + limit
      } else {
        matched.length()
      }
      let has_more = matched.length() > offset + limit
      for i = offset; i < end_idx; i = i + 1 {
        entries.push(matched[i])
      }

      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = if has_more {
        Json::string((offset + limit).to_string())
      } else {
        Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    if req.meth == @http.Get && path == "/api/dashboard" {
      drain_body(body_reader)
      let procs = self.store.list_procedures(limit=100)
      let runs = self.store.list_runs(limit=100)
      let pending_acks = self.store.list_ack_requirements(
        actor,
        scope="all",
        status="pending",
      )
      let my_pending_acks = self.store.list_ack_requirements(
        actor,
        scope="mine",
        status="pending",
      )
      let metrics = self.store.get_sop_metrics()
      let m : Map[String, Json] = Map([])
      m["asOf"] = Json::string(@plugin_kit.now_iso())
      m["procedureCount"] = Json::number(procs.length().to_double())
      m["activeProcedureCount"] = Json::number(
        procs.filter(fn(p) { p.status == "active" }).length().to_double(),
      )
      m["runCount"] = Json::number(runs.length().to_double())
      m["runningRunCount"] = Json::number(
        runs.filter(fn(r) { r.status == "running" || r.status == "paused" }).length().to_double(),
      )
      m["pendingAckTotal"] = Json::number(pending_acks.length().to_double())
      m["myPendingAckCount"] = Json::number(my_pending_acks.length().to_double())
      m["metrics"] = metrics
      m["sites"] = Json::array(self.store.list_sites().map(fn(s) { s.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Get && path == "/api/sites" {
      drain_body(body_reader)
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(self.store.list_sites().map(fn(s) { s.to_json() }))
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Get && path == "/api/departments" {
      drain_body(body_reader)
      let depts = self.fetch_departments(Some(actor.token))
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(depts.map(fn(d) { d.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Get && path == "/api/sop-metrics" {
      drain_body(body_reader)
      let sid = query.get("siteId").unwrap_or("")
      let pid = query.get("procedureId").unwrap_or("")
      @plugin_kit.send_json(
        conn,
        200,
        self.store.get_sop_metrics(site_id=sid, procedure_id=pid),
      )
      return
    }

    if req.meth == @http.Get && path == "/api/audit-events" {
      drain_body(body_reader)
      let lim = @string.parse_int(query.get("limit").unwrap_or("50")) catch {
        _ => 50
      }
      let et = query.get("entityType").unwrap_or("")
      let eid = query.get("entityId").unwrap_or("")
      let items = self.store.list_audit_events(
        limit=lim,
        entity_type=et,
        entity_id=eid,
      )
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items.map(fn(e) { e.to_json() }))
      m["next_cursor"] = Json::null()
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Get && path == "/api/settings" {
      drain_body(body_reader)
      if !actor.can_manage_settings() {
        raise @plugin_kit.Forbidden("仅系统管理员或流程负责人可查看配置")
      }
      let used = self.store.workspace_storage_bytes()
      let m : Map[String, Json] = Map([])
      m["workspaceId"] = Json::string(actor.workspace_id)
      m["storageUsedBytes"] = Json::number(used.to_double())
      m["storageQuotaBytes"] = Json::number(WORKSPACE_QUOTA_BYTES.to_double())
      m["storageWarning"] = Json::boolean(
        used * 100L >= WORKSPACE_QUOTA_BYTES * 80L,
      )
      m["roleBindings"] = Json::array(
        self.store.list_all_role_bindings().map(fn(b) { b.to_json() }),
      )
      m["roleAssignments"] = Json::array(
        self.store.list_role_assignments().map(fn(a) { a.to_json() }),
      )
      m["sites"] = Json::array(self.store.list_sites().map(fn(s) { s.to_json() }))
      m["templates"] = Json::array(
        self.store.list_templates().map(fn(t) { t.to_json() }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Put && path == "/api/settings" {
      if !actor.can_manage_settings() {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅系统管理员或流程负责人可更新配置")
      }
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      if body.get("roleBindings") is Some(Array(arr)) {
        for it in arr {
          if it is Object(bm) {
            let uid = json_int(bm, "userid", 0)
            let nick = json_str(bm, "nickname", "成员#\{uid}")
            let role = json_str(bm, "role", "role_executor")
            let dom = json_str(bm, "domainId", DEFAULT_DOMAIN_ID)
            let act = json_bool(bm, "active", true)
            if uid > 0 {
              self.store.upsert_role_binding(dom, uid, nick, role, act)
            }
          }
        }
      }
      self.store.log_audit(
        DEFAULT_DOMAIN_ID,
        actor,
        "update_settings",
        "settings",
        actor.workspace_id,
        "",
        "updated",
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      out["roleBindings"] = Json::array(
        self.store.list_all_role_bindings().map(fn(b) { b.to_json() }),
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // =========================================================================
    // 2. Procedures & Versions (SO-01, SO-05)
    // =========================================================================
    if req.meth == @http.Get && path == "/api/procedures" {
      drain_body(body_reader)
      let st = query.get("status").unwrap_or("")
      let cat = query.get("category").unwrap_or("")
      let kw = query.get("q").unwrap_or(query.get("keyword").unwrap_or(""))
      let lim = @string.parse_int(query.get("limit").unwrap_or("50")) catch {
        _ => 50
      }
      let items = self.store.list_procedures(
        status=st,
        category=cat,
        keyword=kw,
        limit=lim,
      )
      let enriched = items.map(fn(p) {
        let versions = self.store.list_versions_for_procedure(p.id)
        let actions : Array[String] = []
        if actor.can_author_sop() {
          actions.push("create_version")
          if p.status == "draft" {
            actions.push("delete_draft")
          }
        }
        match p.to_json(allowed_actions=actions) {
          Object(pm) => {
            pm["versions"] = Json::array(
              versions.map(fn(v) {
                v.to_json(allowed_actions=allowed_actions_for_version(v, actor))
              }),
            )
            Json::object(pm)
          }
          other => other
        }
      })
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(enriched)
      m["next_cursor"] = Json::null()
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Post && path == "/api/procedures" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let (proc, ver) = self.store.create_procedure_draft(
        json_str(body, "code", ""),
        json_str(body, "title", ""),
        json_str(body, "category", "食品安全"),
        json_str(body, "description", ""),
        json_str(body, "wikiRef", ""),
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["procedure"] = proc.to_json(allowed_actions=["create_version", "delete_draft"])
      out["initialVersion"] = ver.to_json(
        allowed_actions=allowed_actions_for_version(ver, actor),
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        Json::object(out),
      )
      return
    }

    // POST /api/procedures/{id}/versions -> createProcedureVersionDraft
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedures" &&
      segs[3] == "versions" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let ver = self.store.create_version_draft(
        segs[2],
        json_str(body, "changeLevel", "major"),
        json_str(body, "changeSummary", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        ver.to_json(allowed_actions=allowed_actions_for_version(ver, actor)),
      )
      return
    }

    // GET /api/procedure-versions/{id} -> getProcedureVersion
    if req.meth == @http.Get &&
      segs.length() == 3 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" {
      drain_body(body_reader)
      let ver = self.store.get_procedure_version(segs[2])
      let steps = self.store.list_steps_for_version(ver.id)
      let edges = self.store.list_edges_for_version(ver.id)
      let val = self.store.validate_version(ver.id)
      // Compute diff vs previous version if version_no > 1
      let all_vers = self.store.list_versions_for_procedure(ver.procedure_id)
      let mut prev_steps : Array[StepRecord] = []
      let mut prev_vno = 0
      for ov in all_vers {
        if ov.version_no == ver.version_no - 1 {
          prev_steps = self.store.list_steps_for_version(ov.id)
          prev_vno = ov.version_no
          break
        }
      }
      let diff = if prev_vno > 0 {
        compute_version_diff(prev_steps, steps)
      } else {
        []
      }
      let acks = self.store.list_ack_requirements(
        actor,
        scope="all",
        version_id=ver.id,
      )
      let out : Map[String, Json] = Map([])
      out["version"] = ver.to_json(
        allowed_actions=allowed_actions_for_version(ver, actor),
      )
      out["steps"] = Json::array(steps.map(fn(s) { s.to_json() }))
      out["edges"] = Json::array(edges.map(fn(e) { e.to_json() }))
      out["validation"] = val.to_json()
      out["diffFromVersionNo"] = Json::number(prev_vno.to_double())
      out["diff"] = Json::array(diff)
      out["ackRequirements"] = Json::array(acks.map(fn(a) { a.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // PUT /api/procedure-versions/{id}/steps -> saveProcedureSteps
    if req.meth == @http.Put &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" &&
      segs[3] == "steps" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let steps_arr = match body.get("steps") {
        Some(Array(a)) => parse_steps_from_json(a)
        _ => []
      }
      let edges_arr = match body.get("edges") {
        Some(Array(a)) => parse_edges_from_json(a)
        _ => []
      }
      let exp_v = json_int(body, "expectedVersion", 0)
      let (ver, val) = self.store.save_procedure_steps(
        segs[2],
        steps_arr,
        edges_arr,
        exp_v,
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["version"] = ver.to_json(
        allowed_actions=allowed_actions_for_version(ver, actor),
      )
      out["validation"] = val.to_json()
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // POST /api/procedure-versions/{id}/validate -> validateProcedure
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" &&
      segs[3] == "validate" {
      drain_body(body_reader)
      let val = self.store.validate_version(segs[2])
      @plugin_kit.send_json(conn, 200, val.to_json())
      return
    }

    // POST /api/procedure-versions/{id}/submit -> submitProcedureVersion
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" &&
      segs[3] == "submit" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let ver = self.store.submit_procedure_version(
        segs[2],
        json_str(body, "changeSummary", ""),
        json_str(body, "changeLevel", ""),
        json_int(body, "expectedVersion", 0),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        ver.to_json(allowed_actions=allowed_actions_for_version(ver, actor)),
      )
      return
    }

    // POST /api/procedure-versions/{id}/review -> reviewProcedureVersion
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" &&
      segs[3] == "review" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let ver = self.store.review_procedure_version(
        segs[2],
        json_str(body, "decision", ""),
        json_str(body, "note", ""),
        json_int(body, "expectedVersion", 0),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        ver.to_json(allowed_actions=allowed_actions_for_version(ver, actor)),
      )
      return
    }

    // POST /api/procedure-versions/{id}/publish -> publishProcedureVersion
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" &&
      segs[3] == "publish" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let (ver, ack_cnt) = self.store.publish_procedure_version(
        segs[2],
        json_str(body, "effectiveAt", ""),
        json_bool(body, "requiresReack", true),
        json_str_array(body, "siteIds"),
        json_str(body, "ackDueAt", ""),
        json_int(body, "expectedVersion", 0),
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["version"] = ver.to_json(
        allowed_actions=allowed_actions_for_version(ver, actor),
      )
      out["createdAckRequirements"] = Json::number(ack_cnt.to_double())
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // POST /api/procedure-versions/{id}/withdraw -> withdrawProcedureVersion
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "procedure-versions" &&
      segs[3] == "withdraw" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let preview_only = json_bool(body, "previewOnly", false)
      let (ver, impacted) = self.store.withdraw_procedure_version(
        segs[2],
        json_str(body, "reason", ""),
        json_str(body, "replacementNote", ""),
        preview_only,
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["version"] = ver.to_json(
        allowed_actions=allowed_actions_for_version(ver, actor),
      )
      out["previewOnly"] = Json::boolean(preview_only)
      out["impactedRunIds"] = Json::array(impacted.map(Json::string))
      out["pausedRunCount"] = Json::number(impacted.length().to_double())
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // =========================================================================
    // 3. Role Assignments & Acknowledgements (SO-02, SO-04, SO-06)
    // =========================================================================
    if req.meth == @http.Get && path == "/api/role-assignments" {
      drain_body(body_reader)
      let sid = query.get("siteId").unwrap_or("")
      let items = self.store.list_role_assignments(site_id=sid)
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(items.map(fn(a) { a.to_json() }))
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Put && path == "/api/role-assignments" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let items_in : Array[Map[String, Json]] = []
      match body.get("items") {
        Some(Array(arr)) =>
          for it in arr {
            if it is Object(m) {
              items_in.push(m)
            }
          }
        _ => items_in.push(body)
      }
      let updated = self.store.upsert_role_assignments(
        items_in,
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(updated.map(fn(a) { a.to_json() }))
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // GET /api/acknowledgements/pending -> listPendingSopAcks
    if req.meth == @http.Get && path == "/api/acknowledgements/pending" {
      drain_body(body_reader)
      let scope = query.get("scope").unwrap_or("mine")
      let st = query.get("status").unwrap_or("pending")
      let vid = query.get("versionId").unwrap_or("")
      let items = self.store.list_ack_requirements(
        actor,
        scope~,
        status=st,
        version_id=vid,
      )
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(
        items.map(fn(a) {
          let acts = if a.status == "pending" && a.user_id == actor.userid {
            ["acknowledge"]
          } else {
            []
          }
          a.to_json(allowed_actions=acts)
        }),
      )
      m["next_cursor"] = Json::null()
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // POST /api/ack-requirements/{id}/acknowledge -> acknowledgeSopVersion
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "ack-requirements" &&
      segs[3] == "acknowledge" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let rec = self.store.acknowledge_requirement(
        segs[2],
        json_str(body, "contentDigest", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        rec.to_json(),
      )
      return
    }

    // =========================================================================
    // 4. Schedules & Runs (SO-02, SO-03, SO-04, SO-05, SO-06, SO-07)
    // =========================================================================
    if req.meth == @http.Get && path == "/api/run-schedules" {
      drain_body(body_reader)
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(
        self.store.list_schedules().map(fn(s) { s.to_json() }),
      )
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Post && path == "/api/run-schedules" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let sc = self.store.create_schedule(
        json_str(body, "procedureId", ""),
        json_str(body, "siteId", DEFAULT_DOMAIN_ID),
        json_str(body, "timezone", "Asia/Shanghai"),
        json_str(body, "recurrence", "daily"),
        json_str(body, "triggerTime", "06:30"),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        sc.to_json(),
      )
      return
    }

    if req.meth == @http.Get && path == "/api/runs" {
      drain_body(body_reader)
      let st = query.get("status").unwrap_or("")
      let sid = query.get("siteId").unwrap_or("")
      let pid = query.get("procedureId").unwrap_or("")
      let lim = @string.parse_int(query.get("limit").unwrap_or("50")) catch {
        _ => 50
      }
      let items = self.store.list_runs(
        status=st,
        site_id=sid,
        procedure_id=pid,
        limit=lim,
      )
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(
        items.map(fn(r) {
          r.to_json(allowed_actions=allowed_actions_for_run(r, actor))
        }),
      )
      m["next_cursor"] = Json::null()
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Post && path == "/api/runs" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let run = self.store.create_run(
        json_str(body, "versionId", ""),
        json_str(body, "siteId", DEFAULT_DOMAIN_ID),
        json_str(body, "businessDate", ""),
        json_str(body, "timezone", "Asia/Shanghai"),
        schedule_id=json_str(body, "scheduleId", ""),
        schedule_occurrence=json_str(body, "scheduleOccurrence", ""),
        actor~,
        request_id=req_id,
      )
      let blockers = self.store.check_run_start_blockers(run.id)
      let out : Map[String, Json] = Map([])
      out["run"] = run.to_json(
        allowed_actions=allowed_actions_for_run(run, actor),
      )
      out["startBlockers"] = Json::array(blockers)
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        Json::object(out),
      )
      return
    }

    // GET /api/runs/{id} -> getSopRun
    if req.meth == @http.Get &&
      segs.length() == 3 &&
      segs[0] == "api" &&
      segs[1] == "runs" {
      drain_body(body_reader)
      let run = self.store.get_run(segs[2])
      let step_runs = self.store.list_step_runs(run.id)
      let assignees = self.store.list_run_assignees(run.id)
      let signoffs = self.store.list_step_signoffs(run.id)
      let evidence = self.store.list_step_evidence(run.id)
      let deviations = self.store.list_deviations(run_id=run.id)
      let handoffs = self.store.list_handoffs(run_id=run.id)
      let amendments = self.store.list_run_amendments(run.id)
      let edges = self.store.list_edges_for_version(run.version_id)
      let blockers = if run.status == "planned" || run.status == "ready" {
        self.store.check_run_start_blockers(run.id)
      } else {
        []
      }
      let out : Map[String, Json] = Map([])
      out["run"] = run.to_json(
        allowed_actions=allowed_actions_for_run(run, actor),
      )
      out["steps"] = Json::array(
        step_runs.map(fn(sr) {
          sr.to_json(allowed_actions=allowed_actions_for_step_run(sr, run, actor))
        }),
      )
      out["edges"] = Json::array(edges.map(fn(e) { e.to_json() }))
      out["assignees"] = Json::array(assignees.map(fn(a) { a.to_json() }))
      out["signoffs"] = Json::array(signoffs.map(fn(s) { s.to_json() }))
      out["evidence"] = Json::array(evidence.map(fn(e) { e.to_json() }))
      out["deviations"] = Json::array(deviations.map(fn(d) { d.to_json() }))
      out["handoffs"] = Json::array(handoffs.map(fn(h) { h.to_json() }))
      out["amendments"] = Json::array(amendments.map(fn(a) { a.to_json() }))
      out["startBlockers"] = Json::array(blockers)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/runs/{id}/start -> startSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "start" {
      let (raw, _) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let (run_opt, blockers) = self.store.start_run(
        segs[2],
        actor,
        request_id=req_id,
      )
      match run_opt {
        None =>
          send_422_blockers(
            conn,
            "START_GATE_BLOCKED",
            "开工门禁未通过：存在未配置岗位或未签收当前版本的必需人员",
            blockers,
            req_id,
          )
        Some(run) =>
          send_idempotent_json(
            self.store,
            conn,
            idem_key,
            route_key,
            actor.userid,
            ph,
            200,
            run.to_json(allowed_actions=allowed_actions_for_run(run, actor)),
          )
      }
      return
    }

    // POST /api/step-runs/{id}/start -> startSopStep
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "step-runs" &&
      segs[3] == "start" {
      let (raw, _) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let sr = self.store.start_step_run(segs[2], actor, request_id=req_id)
      let run = self.store.get_run(sr.run_id)
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        sr.to_json(allowed_actions=allowed_actions_for_step_run(sr, run, actor)),
      )
      return
    }

    // POST /api/step-runs/{id}/submit -> submitSopStep
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "step-runs" &&
      segs[3] == "submit" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let vals = match body.get("values") {
        Some(Object(m)) => m
        _ => Map([])
      }
      let (sr, run) = self.store.submit_step_run(
        segs[2],
        vals,
        json_str_array(body, "evidenceFileIds"),
        json_str(body, "note", ""),
        json_int(body, "expectedVersion", 0),
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["stepRun"] = sr.to_json(
        allowed_actions=allowed_actions_for_step_run(sr, run, actor),
      )
      out["run"] = run.to_json(
        allowed_actions=allowed_actions_for_run(run, actor),
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // POST /api/step-runs/{id}/review -> reviewSopStep
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "step-runs" &&
      segs[3] == "review" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let (sr, run) = self.store.review_step_run(
        segs[2],
        json_str(body, "decision", "verified"),
        json_str(body, "note", ""),
        json_int(body, "expectedVersion", 0),
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["stepRun"] = sr.to_json(
        allowed_actions=allowed_actions_for_step_run(sr, run, actor),
      )
      out["run"] = run.to_json(
        allowed_actions=allowed_actions_for_run(run, actor),
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // POST /api/step-runs/{id}/skip -> skipSopStep
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "step-runs" &&
      segs[3] == "skip" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let (sr, run) = self.store.skip_step_run(
        segs[2],
        json_str(body, "reason", ""),
        actor,
        request_id=req_id,
      )
      let out : Map[String, Json] = Map([])
      out["stepRun"] = sr.to_json(
        allowed_actions=allowed_actions_for_step_run(sr, run, actor),
      )
      out["run"] = run.to_json(
        allowed_actions=allowed_actions_for_run(run, actor),
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        Json::object(out),
      )
      return
    }

    // POST /api/runs/{id}/pause -> pauseSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "pause" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let run = self.store.pause_run(
        segs[2],
        json_str(body, "reason", ""),
        json_int(body, "ownerId", 0),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        run.to_json(allowed_actions=allowed_actions_for_run(run, actor)),
      )
      return
    }

    // POST /api/runs/{id}/resume -> resumeSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "resume" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let run = self.store.resume_run(
        segs[2],
        json_str(body, "note", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        run.to_json(allowed_actions=allowed_actions_for_run(run, actor)),
      )
      return
    }

    // GET /api/deviations
    if req.meth == @http.Get && path == "/api/deviations" {
      drain_body(body_reader)
      let rid = query.get("runId").unwrap_or("")
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(
        self.store.list_deviations(run_id=rid).map(fn(d) { d.to_json() }),
      )
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // POST /api/runs/{id}/deviations -> requestSopDeviation
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "deviations" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let dev = self.store.request_deviation(
        segs[2],
        json_str(body, "stepKey", ""),
        json_str(body, "reason", ""),
        json_str(body, "scopeNote", ""),
        json_str(body, "expiresAt", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        dev.to_json(),
      )
      return
    }

    // POST /api/deviations/{id}/review -> reviewSopDeviation
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "deviations" &&
      segs[3] == "review" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let dev = self.store.review_deviation(
        segs[2],
        json_str(body, "decision", ""),
        json_str(body, "note", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        dev.to_json(),
      )
      return
    }

    // GET /api/handoffs
    if req.meth == @http.Get && path == "/api/handoffs" {
      drain_body(body_reader)
      let rid = query.get("runId").unwrap_or("")
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(
        self.store.list_handoffs(run_id=rid).map(fn(h) { h.to_json() }),
      )
      m["as_of"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    // POST /api/runs/{id}/handoffs -> handoffSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "handoffs" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let ho = self.store.create_handoff(
        segs[2],
        json_str(body, "roleKey", "morning_baker"),
        json_int(body, "toUser", 0),
        json_str(body, "toUserName", ""),
        json_str(body, "note", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        ho.to_json(),
      )
      return
    }

    // POST /api/handoffs/{id}/accept -> acceptSopHandoff
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "handoffs" &&
      segs[3] == "accept" {
      let (raw, _) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let (ho_opt, blockers) = self.store.accept_handoff(
        segs[2],
        actor,
        request_id=req_id,
      )
      match ho_opt {
        None =>
          send_422_blockers(
            conn,
            "HANDOFF_GATE_BLOCKED",
            "接班门禁未通过：接班人缺少有效岗位授权或尚未本人签收当前版本",
            blockers,
            req_id,
          )
        Some(ho) =>
          send_idempotent_json(
            self.store,
            conn,
            idem_key,
            route_key,
            actor.userid,
            ph,
            200,
            ho.to_json(),
          )
      }
      return
    }

    // POST /api/runs/{id}/complete -> completeSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "complete" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let run = self.store.complete_run(
        segs[2],
        json_str(body, "note", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        run.to_json(allowed_actions=allowed_actions_for_run(run, actor)),
      )
      return
    }

    // POST /api/runs/{id}/terminate -> terminateSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "terminate" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let run = self.store.terminate_run(
        segs[2],
        json_str(body, "reason", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        run.to_json(allowed_actions=allowed_actions_for_run(run, actor)),
      )
      return
    }

    // POST /api/runs/{id}/amendments -> amendCompletedSopRun
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "runs" &&
      segs[3] == "amendments" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let delta = match body.get("delta") {
        Some(Object(m)) => m
        _ => Map([])
      }
      let am = self.store.amend_completed_run(
        segs[2],
        json_str(body, "reason", ""),
        json_int(body, "approverId", 0),
        json_str(body, "approverName", ""),
        delta,
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        201,
        am.to_json(),
      )
      return
    }

    // =========================================================================
    // 5. Common C5 Endpoints: Files, Imports, Exports, Jobs, Templates, Drafts
    // =========================================================================
    if req.meth == @http.Post && path == "/api/files" {
      let ct = header_val(req.headers, "Content-Type")
      let bytes = @plugin_kit.read_body_bytes(
        body_reader,
        MAX_SINGLE_UPLOAD_BYTES,
      )
      let parts = @plugin_kit.parse_multipart(ct, bytes)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.filename is Some(_) {
          file_part = Some(p)
          break
        }
      }
      let part = match file_part {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传有效文件")
      }
      let orig_name = part.filename.unwrap_or("evidence.bin")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          part.content_type,
          part.data,
          allowed_exts=[
            "png", "jpg", "jpeg", "webp", "pdf", "csv", "txt", "json",
          ],
          max_bytes=MAX_SINGLE_UPLOAD_BYTES,
        ) {
        Ok(v) => v
        Err(e) => raise e
      }
      let digest = @plugin_kit.sha256_hex(part.data)
      let rand_hex = @plugin_kit.random_hex(12)
      let rand_key = "\{rand_hex}.\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{rand_key}"
      @fs.write_file(full_path, part.data, permission=0o644) catch {
        e => raise @plugin_kit.Internal("文件保存失败: \{e}")
      }
      let rec = self.store.save_file_record(
        DEFAULT_DOMAIN_ID,
        rand_key,
        validated.filename,
        validated.content_type,
        validated.size.to_int64(),
        digest,
        actor,
      )
      @plugin_kit.send_json(conn, 201, rec.to_json())
      return
    }

    if req.meth == @http.Get &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "files" &&
      segs[3] == "download" {
      drain_body(body_reader)
      let rec = self.store.get_file_record(segs[2])
      let full_path = "\{self.config.uploads_dir}/\{rec.storage_key}"
      let inline = @plugin_kit.is_safe_inline_mime(rec.mime_type)
      let tok = self.downloads.create_file(
        rec.original_name,
        full_path,
        mime=rec.mime_type,
        inline~,
      )
      let m : Map[String, Json] = Map([])
      m["fileId"] = Json::string(rec.id)
      m["downloadUrl"] = Json::string("downloads/\{tok}")
      m["inline"] = Json::boolean(inline)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Post && path == "/api/imports/preview" {
      let (_, body) = read_body_raw_and_object(body_reader)
      let (imp, rows) = self.store.preview_steps_import(
        json_str(body, "filename", "sop-steps.csv"),
        json_str(body, "csvText", ""),
        json_str(body, "targetVersionId", ""),
        actor,
      )
      let m : Map[String, Json] = Map([])
      m["importRun"] = imp.to_json()
      m["rows"] = Json::array(rows)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "imports" &&
      segs[3] == "commit" {
      let (raw, body) = read_body_raw_and_object(body_reader)
      let ph = payload_sha256(raw)
      if self.store.check_idempotency(idem_key, route_key, actor.userid, ph)
        is Some((st, resp)) {
        @plugin_kit.send_text(
          conn,
          st,
          resp,
          content_type="application/json; charset=utf-8",
        )
        return
      }
      let imp = self.store.commit_steps_import(
        segs[2],
        json_str(body, "targetVersionId", ""),
        actor,
        request_id=req_id,
      )
      send_idempotent_json(
        self.store,
        conn,
        idem_key,
        route_key,
        actor.userid,
        ph,
        200,
        imp.to_json(),
      )
      return
    }

    if req.meth == @http.Get &&
      segs.length() == 3 &&
      segs[0] == "api" &&
      segs[1] == "imports" {
      drain_body(body_reader)
      let imp = self.store.get_import_run(segs[2])
      @plugin_kit.send_json(conn, 200, imp.to_json())
      return
    }

    if req.meth == @http.Post && path == "/api/exports" {
      let (_, body) = read_body_raw_and_object(body_reader)
      let kind = json_str(body, "kind", "run_record")
      let run_id = json_str(body, "runId", "")
      let (fname, csv_content) = if run_id != "" {
        let run = self.store.get_run(run_id)
        let srs = self.store.list_step_runs(run_id)
        let sos = self.store.list_step_signoffs(run_id)
        let ams = self.store.list_run_amendments(run_id)
        (
          "\{run.run_code}-\{run.procedure_code}-v\{run.version_no}.csv",
          build_run_export_csv(run, srs, sos, ams),
        )
      } else {
        // Export all runs summary CSV
        let runs = self.store.list_runs(limit=100)
        let sb = StringBuilder::new()
        sb.write_string("\u{FEFF}执行单号,作业编号,作业名称,版本,站点,业务日期,状态,开始时间,完结时间,暂停/终止说明\n")
        for r in runs {
          let row : Array[String] = [
            r.run_code,
            r.procedure_code,
            r.procedure_title,
            "v\{r.version_no}",
            r.site_name,
            r.business_date,
            r.status,
            r.started_at,
            r.completed_at,
            if r.pause_reason != "" { r.pause_reason } else { r.terminate_reason },
          ]
          sb.write_string(row.map(@plugin_kit.csv_escape).join(","))
          sb.write_string("\n")
        }
        ("sop-runs-export.csv", sb.to_string())
      }
      let tok = self.downloads.create_bytes(
        fname,
        @utf8.encode(csv_content),
        mime="text/csv; charset=utf-8",
        inline=false,
      )
      let exp = self.store.create_export_record(
        kind,
        "csv",
        Json::object(body).stringify(),
        tok,
        actor,
      )
      let m : Map[String, Json] = Map([])
      m["export"] = exp.to_json()
      m["downloadUrl"] = Json::string("downloads/\{tok}")
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Get &&
      segs.length() == 3 &&
      segs[0] == "api" &&
      segs[1] == "jobs" {
      drain_body(body_reader)
      let job = self.store.get_job(segs[2])
      @plugin_kit.send_json(conn, 200, job.to_json())
      return
    }

    if req.meth == @http.Get && path == "/api/templates" {
      drain_body(body_reader)
      let m : Map[String, Json] = Map([])
      m["items"] = Json::array(
        self.store.list_templates().map(fn(t) { t.to_json() }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    if req.meth == @http.Post && path == "/api/templates" {
      let (_, body) = read_body_raw_and_object(body_reader)
      let tpl = self.store.create_template(
        json_str(body, "code", ""),
        json_str(body, "name", ""),
        json_str(body, "kind", "sop_steps"),
        match body.get("schema") {
          Some(s) => s.stringify()
          None => "{}"
        },
        actor,
      )
      @plugin_kit.send_json(conn, 201, tpl.to_json())
      return
    }

    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "templates" &&
      segs[3] == "versions" {
      let (_, body) = read_body_raw_and_object(body_reader)
      let tpl = self.store.create_template_version(
        segs[2],
        match body.get("schema") {
          Some(s) => s.stringify()
          None => "{}"
        },
        actor,
      )
      @plugin_kit.send_json(conn, 201, tpl.to_json())
      return
    }

    if req.meth == @http.Delete &&
      segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "drafts" {
      drain_body(body_reader)
      self.store.delete_draft(segs[2], segs[3], actor, request_id=req_id)
      let m : Map[String, Json] = Map([])
      m["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }

    drain_body(body_reader)
    send_err(
      conn,
      @plugin_kit.NotFound("未找到接口: \{req.meth} \{path}"),
      req_id~,
    )
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e), req_id~)
  }
}
