///|
/// Shared application state and HTTP router for the One-on-One MoonBit Native server.

pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_user_hook : ((Int32, String) -> Bool)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(config.db_path)
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=[],
    dev_bypass_auth=config.dev_bypass_auth,
  )
  { config, store, auth, auth_hook: None, notify_user_hook: None }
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
pub fn AppState::set_notify_user_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_user_hook = hook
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
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 2 * 1024 * 1024,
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
  let avatar = normalize_avatar(
    u.userimg,
    dootask_server=self.config.dootask_server,
  )
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/one-on-one/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/one-on-one/api/") {
    return pathname[16:].to_owned()
  }
  pathname
}

///|
fn q_param(query : Map[String, String], key : String, fallback : String) -> String {
  match query.get(key) {
    Some(v) => v
    None => fallback
  }
}

///|
async fn AppState::handle_api(
  self : AppState,
  req : @http.Request,
  pathname : String,
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let path = normalize_api_pathname(pathname)
  let method_ = req.meth

  // Public health check
  if path == "/api/health" && (method_ is @http.Get || method_ is @http.Head) {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["status"] = Json::string("ok")
    obj["service"] = Json::string("one-on-one")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  let segs = @plugin_kit.split_path_segments(path)

  let res : Result[Unit, @plugin_kit.ApiFail] = try {
    match (method_, segs) {
      // GET /api/me
      (@http.Get, ["api", "me"]) => {
        drain_body(body_reader)
        self.store.ensure_user_seeded(user, self.config.skip_seed)
        let kpi = self.store.get_dashboard_kpi(user)
        let u_obj : Map[String, Json] = Map([])
        u_obj["userid"] = Json::number(user.userid.to_double())
        u_obj["nickname"] = Json::string(user.nickname)
        u_obj["email"] = Json::string(user.email)
        u_obj["avatar"] = Json::string(user.avatar)
        let obj : Map[String, Json] = Map([])
        obj["user"] = Json::object(u_obj)
        obj["version"] = Json::string(self.config.version)
        obj["kpi"] = kpi.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/dashboard
      (@http.Get, ["api", "dashboard"]) => {
        drain_body(body_reader)
        self.store.ensure_user_seeded(user, self.config.skip_seed)
        let kpi = self.store.get_dashboard_kpi(user)
        let obj : Map[String, Json] = Map([])
        obj["kpi"] = kpi.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/search?q=...&scope=all|agenda|action|growth|private
      (@http.Get, ["api", "search"]) => {
        drain_body(body_reader)
        self.store.ensure_user_seeded(user, self.config.skip_seed)
        let res = self.store.search_workspace(
          user,
          q_param(query, "q", ""),
          scope_raw=q_param(query, "scope", "all"),
        )
        @plugin_kit.send_json(conn, 200, res.to_json())
      }

      // GET /api/team-health (STRICTLY direct reports where manager_id == user.userid AND status == 'active')
      (@http.Get, ["api", "team-health"]) => {
        drain_body(body_reader)
        self.store.ensure_user_seeded(user, self.config.skip_seed)
        let health = self.store.get_team_health(user)
        @plugin_kit.send_json(conn, 200, health.to_json())
      }

      // GET /api/pairs
      (@http.Get, ["api", "pairs"]) => {
        drain_body(body_reader)
        self.store.ensure_user_seeded(user, self.config.skip_seed)
        let pairs = self.store.list_pairs_for_user(
          user,
          status_filter=q_param(query, "status", "all"),
          role_filter=q_param(query, "role", "all"),
          keyword=q_param(query, "keyword", ""),
        )
        let kpi = self.store.get_dashboard_kpi(user)
        let obj : Map[String, Json] = Map([])
        obj["pairs"] = Json::array(pairs.map(fn(p) { p.to_json() }))
        obj["kpi"] = kpi.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/pairs
      (@http.Post, ["api", "pairs"]) => {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_pair(body, user)
        let obj : Map[String, Json] = Map([])
        obj["pair"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(obj))
      }

      // GET /api/pairs/:pairId
      (@http.Get, ["api", "pairs", pair_id]) => {
        drain_body(body_reader)
        let pair = self.store.get_pair_for_user(pair_id, user)
        let summary = self.store.build_pair_summary(pair, user)
        let sessions = self.store.list_sessions_for_pair(pair_id, user)
        let pulse_trend = self.store.get_pulse_trend_for_pair(pair_id, user)
        let growth = self.store.list_growth_records_for_pair(pair_id, user)
        let obj : Map[String, Json] = Map([])
        obj["pair"] = summary.to_json()
        obj["sessions"] = Json::array(sessions.map(fn(s) { s.to_json() }))
        obj["pulseTrend"] = Json::array(pulse_trend.map(fn(t) { t.to_json() }))
        obj["growthRecords"] = Json::array(growth.map(fn(g) { g.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // PATCH /api/pairs/:pairId
      (@http.Patch, ["api", "pairs", pair_id]) => {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_pair(pair_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["pair"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // DELETE /api/pairs/:pairId
      (@http.Delete, ["api", "pairs", pair_id]) => {
        drain_body(body_reader)
        self.store.delete_pair(pair_id, user)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/pairs/:pairId/review-report?from=...&to=...
      (@http.Get, ["api", "pairs", pair_id, "review-report"]) => {
        drain_body(body_reader)
        let report = self.store.get_pair_review_report(
          pair_id,
          q_param(query, "from", ""),
          q_param(query, "to", ""),
          user,
        )
        @plugin_kit.send_json(conn, 200, report.to_json())
      }

      // POST /api/pairs/:pairId/care-remind
      (@http.Post, ["api", "pairs", pair_id, "care-remind"]) => {
        drain_body(body_reader)
        let pair = self.store.get_pair_for_user(pair_id, user)
        if pair.manager_id != user.userid {
          raise @plugin_kit.Forbidden("仅直属主管可发送团队关怀提醒")
        }
        let link_query : Map[String, String] = Map([])
        link_query["pair"] = pair.id
        let deep_link = build_open_one_on_one_link(
          link_query,
          "进入一对一谈话空间",
          app_id=self.config.app_id,
        )
        let msg = "**一对一关怀与沟通邀请**\n\n\{user.nickname} 关心您近期的工作节奏与状态，希望尽快安排一次一对一交流，欢迎提前在谈话空间补充想讨论的话题。\n\n\{deep_link}"
        let delivered = self.notify_user(
          pair.member_id,
          msg,
          operator_token=Some(user.token),
        )
        let obj : Map[String, Json] = Map([])
        obj["delivered"] = Json::boolean(delivered)
        obj["recipientName"] = Json::string(pair.member_name)
        obj["sentAt"] = Json::string(@plugin_kit.now_iso())
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/pairs/:pairId/sessions
      (@http.Get, ["api", "pairs", pair_id, "sessions"]) => {
        drain_body(body_reader)
        let sessions = self.store.list_sessions_for_pair(pair_id, user)
        let obj : Map[String, Json] = Map([])
        obj["sessions"] = Json::array(sessions.map(fn(s) { s.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/pairs/:pairId/sessions
      (@http.Post, ["api", "pairs", pair_id, "sessions"]) => {
        let body = read_optional_json_object(body_reader)
        let (session, rolled_count) = self.store.create_session(
          pair_id, body, user,
        )
        let obj : Map[String, Json] = Map([])
        obj["session"] = session.to_json()
        obj["rolledCount"] = Json::number(rolled_count.to_double())
        @plugin_kit.send_json(conn, 201, Json::object(obj))
      }

      // GET /api/sessions/:sessionId
      (@http.Get, ["api", "sessions", session_id]) => {
        drain_body(body_reader)
        let (pair_summary, session, agendas, actions, pulses, my_note) = self.store.get_session_detail_payload(
          session_id, user,
        )
        let checkin = self.store.get_session_checkin_raw(
          session.id,
          pair_summary.pair.id,
        )
        let obj : Map[String, Json] = Map([])
        obj["pair"] = pair_summary.to_json()
        obj["session"] = session.to_json()
        obj["agendas"] = Json::array(agendas.map(fn(a) { a.to_json() }))
        obj["actions"] = Json::array(actions.map(fn(a) { a.to_json() }))
        obj["pulses"] = Json::array(pulses.map(fn(p) { p.to_json() }))
        obj["checkin"] = checkin.to_json()
        obj["myPrivateNote"] = match my_note {
          Some(n) => n.to_json()
          None => Json::null()
        }
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/sessions/:sessionId/export-markdown
      (@http.Get, ["api", "sessions", session_id, "export-markdown"]) => {
        drain_body(body_reader)
        let markdown = self.store.export_session_markdown(session_id, user)
        let obj : Map[String, Json] = Map([])
        obj["markdown"] = Json::string(markdown)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // PUT /api/sessions/:sessionId/checkin/questions
      (@http.Put, ["api", "sessions", session_id, "checkin", "questions"]) => {
        let body = read_optional_json_object(body_reader)
        let saved = self.store.update_session_checkin_questions(
          session_id, body, user,
        )
        let obj : Map[String, Json] = Map([])
        obj["checkin"] = saved.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/sessions/:sessionId/checkin
      (@http.Post, ["api", "sessions", session_id, "checkin"]) => {
        let body = read_optional_json_object(body_reader)
        let (checkin, synced_count, agendas, session) = self.store.submit_session_checkin(
          session_id, body, user,
        )
        let obj : Map[String, Json] = Map([])
        obj["checkin"] = checkin.to_json()
        obj["syncedAgendaCount"] = Json::number(synced_count.to_double())
        obj["agendas"] = Json::array(agendas.map(fn(a) { a.to_json() }))
        obj["session"] = session.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/sessions/:sessionId/checkin/remind
      (@http.Post, ["api", "sessions", session_id, "checkin", "remind"]) => {
        drain_body(body_reader)
        let (pair, session) = self.store.get_session_for_user(session_id, user)
        let (partner_id, partner_name) = partner_in_pair(pair, user.userid)
        let link_query : Map[String, String] = Map([])
        link_query["pair"] = pair.id
        link_query["session"] = session.id
        let deep_link = build_open_one_on_one_link(
          link_query,
          "填写会前异步收集",
          app_id=self.config.app_id,
        )
        let msg = "**一对一谈话会前异步收集提醒**\n\n\{user.nickname} 邀请您提前完成「\{session.title}」（\{session.session_date}）的 3 个会前快捷问题，提交后将自动同步至本次谈话议程。\n\n\{deep_link}"
        let delivered = self.notify_user(
          partner_id,
          msg,
          operator_token=Some(user.token),
        )
        let checkin = self.store.mark_checkin_reminded(session_id, user)
        let obj : Map[String, Json] = Map([])
        obj["checkin"] = checkin.to_json()
        obj["delivered"] = Json::boolean(delivered)
        obj["recipientName"] = Json::string(partner_name)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // PATCH /api/sessions/:sessionId
      (@http.Patch, ["api", "sessions", session_id]) => {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_session(session_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["session"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // DELETE /api/sessions/:sessionId
      (@http.Delete, ["api", "sessions", session_id]) => {
        drain_body(body_reader)
        self.store.delete_session(session_id, user)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/sessions/:sessionId/remind
      (@http.Post, ["api", "sessions", session_id, "remind"]) => {
        drain_body(body_reader)
        let (pair, session) = self.store.get_session_for_user(session_id, user)
        let (partner_id, partner_name) = partner_in_pair(pair, user.userid)
        let link_query : Map[String, String] = Map([])
        link_query["pair"] = pair.id
        link_query["session"] = session.id
        let deep_link = build_open_one_on_one_link(
          link_query,
          "打开本次谈话议程",
          app_id=self.config.app_id,
        )
        let msg = "**一对一谈话会前提醒**\n\n\{user.nickname} 提醒您提前准备「\{session.title}」（\{session.session_date}）的谈话议题与跟进事项。\n\n\{deep_link}"
        let delivered = self.notify_user(
          partner_id,
          msg,
          operator_token=Some(user.token),
        )
        let updated = self.store.mark_session_reminded(session_id, user)
        let obj : Map[String, Json] = Map([])
        obj["session"] = updated.to_json()
        obj["delivered"] = Json::boolean(delivered)
        obj["recipientName"] = Json::string(partner_name)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/sessions/:sessionId/agendas
      (@http.Post, ["api", "sessions", session_id, "agendas"]) => {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_agenda_item(session_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["agenda"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(obj))
      }

      // PATCH /api/agendas/:agendaId
      (@http.Patch, ["api", "agendas", agenda_id]) => {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_agenda_item(agenda_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["agenda"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // DELETE /api/agendas/:agendaId
      (@http.Delete, ["api", "agendas", agenda_id]) => {
        drain_body(body_reader)
        self.store.delete_agenda_item(agenda_id, user)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/actions
      (@http.Get, ["api", "actions"]) => {
        drain_body(body_reader)
        self.store.ensure_user_seeded(user, self.config.skip_seed)
        let st_filter = q_param(query, "status", "all")
        let items = self.store.list_my_actions(
          user,
          status_filter=st_filter,
          scope_filter=q_param(query, "scope", "all"),
          keyword=q_param(query, "keyword", ""),
        )
        let counts = self.store.get_my_action_counts(
          user,
          status_filter=st_filter,
        )
        let obj : Map[String, Json] = Map([])
        obj["actions"] = Json::array(items.map(fn(a) { a.to_json() }))
        obj["counts"] = counts.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/sessions/:sessionId/actions
      (@http.Post, ["api", "sessions", session_id, "actions"]) => {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_action_item(session_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["action"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(obj))
      }

      // PATCH /api/actions/:actionId
      (@http.Patch, ["api", "actions", action_id]) => {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_action_item(action_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["action"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // DELETE /api/actions/:actionId
      (@http.Delete, ["api", "actions", action_id]) => {
        drain_body(body_reader)
        self.store.delete_action_item(action_id, user)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/actions/:actionId/task
      (@http.Post, ["api", "actions", action_id, "task"]) => {
        let body = read_optional_json_object(body_reader)
        let task_title = json_str(body, "taskTitle", "")
        let updated = self.store.mark_action_task_converted(
          action_id, task_title, user,
        )
        let obj : Map[String, Json] = Map([])
        obj["action"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/sessions/:sessionId/private-note
      (@http.Get, ["api", "sessions", session_id, "private-note"]) => {
        drain_body(body_reader)
        let note = self.store.get_my_private_note(session_id, user)
        let obj : Map[String, Json] = Map([])
        obj["privateNote"] = match note {
          Some(n) => n.to_json()
          None => Json::null()
        }
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // PUT /api/sessions/:sessionId/private-note
      (@http.Put, ["api", "sessions", session_id, "private-note"]) => {
        let body = read_optional_json_object(body_reader)
        let content = json_str(body, "content", "")
        let saved = self.store.upsert_my_private_note(session_id, content, user)
        let obj : Map[String, Json] = Map([])
        obj["privateNote"] = saved.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // PUT /api/sessions/:sessionId/pulse
      (@http.Put, ["api", "sessions", session_id, "pulse"]) => {
        let body = read_optional_json_object(body_reader)
        let saved = self.store.upsert_pulse_checkin(session_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["pulse"] = saved.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/pairs/:pairId/growth
      (@http.Get, ["api", "pairs", pair_id, "growth"]) => {
        drain_body(body_reader)
        let records = self.store.list_growth_records_for_pair(
          pair_id,
          user,
          category_filter=q_param(query, "category", "all"),
        )
        let obj : Map[String, Json] = Map([])
        obj["growthRecords"] = Json::array(records.map(fn(r) { r.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/pairs/:pairId/growth
      (@http.Post, ["api", "pairs", pair_id, "growth"]) => {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_growth_record(pair_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["growthRecord"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(obj))
      }

      // PATCH /api/growth/:recordId
      (@http.Patch, ["api", "growth", record_id]) => {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_growth_record(record_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["growthRecord"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // DELETE /api/growth/:recordId
      (@http.Delete, ["api", "growth", record_id]) => {
        drain_body(body_reader)
        self.store.delete_growth_record(record_id, user)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // GET /api/templates
      (@http.Get, ["api", "templates"]) => {
        drain_body(body_reader)
        let templates = self.store.list_templates_for_user(user)
        let obj : Map[String, Json] = Map([])
        obj["templates"] = Json::array(templates.map(fn(t) { t.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // POST /api/templates
      (@http.Post, ["api", "templates"]) => {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_template(body, user)
        let obj : Map[String, Json] = Map([])
        obj["template"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(obj))
      }

      // PATCH /api/templates/:templateId
      (@http.Patch, ["api", "templates", template_id]) => {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_template(template_id, body, user)
        let obj : Map[String, Json] = Map([])
        obj["template"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      // DELETE /api/templates/:templateId
      (@http.Delete, ["api", "templates", template_id]) => {
        drain_body(body_reader)
        self.store.delete_template(template_id, user)
        let obj : Map[String, Json] = Map([])
        obj["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
      }

      _ => {
        drain_body(body_reader)
        raise @plugin_kit.NotFound("接口不存在")
      }
    }
    Ok(())
  } catch {
    e => Err(@plugin_kit.to_api_fail(e))
  }

  if res is Err(err) {
    send_err(conn, err)
  }
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (pathname, query) = @plugin_kit.parse_target(req.path)
  if pathname.has_prefix("/api/") ||
    pathname == "/api" ||
    pathname.has_prefix("/apps/one-on-one/api/") ||
    pathname == "/apps/one-on-one/api" {
    self.handle_api(req, pathname, query, body_reader, conn)
    return
  }
  drain_body(body_reader)
  let is_head = req.meth is @http.Head
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/one-on-one",
    pathname,
    is_head,
    req.headers,
    conn,
  )
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body, conn) => self.handle_request(req, body, conn),
    allow_failure=true,
  ) catch {
    _ => ()
  }
}
