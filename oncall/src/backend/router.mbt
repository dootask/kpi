///|
/// Shared application state and HTTP router for the DooTask On-Call MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    timezone=config.timezone,
    skip_seed=config.skip_seed,
  )
  let auth = @plugin_kit.AuthStore::new(
    dootask_server=config.dootask_server,
    admin_user_ids=config.admin_user_ids,
    dev_bypass_auth=config.dev_bypass_auth,
  )
  let service_tokens = @plugin_kit.ServiceTokenManager::new(
    dootask_server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
  )
  let downloads = @plugin_kit.ShortLinkStore::new()
  {
    config,
    store,
    auth,
    service_tokens,
    downloads,
    auth_hook: None,
    notify_hook: None,
    badge_hook: None,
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
pub fn AppState::set_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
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
async fn send_err_code(
  conn : @http.ServerConnection,
  status : Int32,
  code : String,
  msg : String,
) -> Unit {
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(msg)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  @plugin_kit.send_json(conn, status, Json::object(obj))
}

///|
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int32 = 2 * 1024 * 1024,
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
/// Authenticate request via `Authorization: Bearer <token>`.
/// Strictly rejects missing/invalid tokens with HTTP 401 (unless `dev_bypass_auth` is enabled).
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
            if u.is_admin {
              self.store.record_known_admin_id(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  // Match 0.1.0 semantics: if ONCALL_ADMIN_USER_IDS is configured, only those IDs are admins;
  // otherwise fall back to DooTask identity admin role.
  let is_admin = if self.config.admin_user_ids.length() > 0 {
    self.config.admin_user_ids.contains(u.userid)
  } else {
    u.is_admin
  }
  if is_admin {
    self.store.record_known_admin_id(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: if u.nickname.trim().to_owned() == "" {
      "用户#\{u.userid}"
    } else {
      u.nickname
    },
    email: u.email,
    avatar: normalize_avatar(u.userimg, self.config.dootask_server),
    is_admin,
    token: u.token,
  }
}

///|
/// Normalize both stripped (`/api/...`) and prefixed (`/apps/oncall/api/...`) API paths.
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/oncall/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/oncall/api/") {
    return pathname[12:].to_owned()
  }
  pathname
}

///|
fn parse_schedule_input(
  body : Map[String, Json],
) -> UpsertScheduleInput raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "排班组名称不能为空")
  }
  let shifts : Array[ShiftTemplateInput] = []
  match body.get("shifts") {
    Some(Array(arr)) =>
      for item in arr {
        if item is Object(sm) {
          let s_id = match json_opt_str(sm, "id") {
            Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
            _ => None
          }
          shifts.push({
            id: s_id,
            name: json_str(sm, "name", ""),
            start_time: json_str(sm, "startTime", ""),
            end_time: json_str(sm, "endTime", ""),
          })
        }
      }
    _ => ()
  }
  if shifts.length() == 0 {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "至少需要配置一个班次模板")
  }
  let members : Array[RotationMemberInput] = []
  match body.get("members") {
    Some(Array(arr)) =>
      for item in arr {
        if item is Object(mm) {
          let uid = json_int(mm, "userid", 0)
          if uid > 0 {
            members.push({
              userid: uid,
              user_name: json_str(mm, "userName", ""),
              user_avatar: json_str(mm, "userAvatar", ""),
            })
          }
        }
      }
    _ => ()
  }
  let active = match body.get("active") {
    Some(False) => false
    _ => true
  }
  {
    slug: json_opt_str(body, "slug"),
    name,
    description: json_str(body, "description", ""),
    color: json_str(body, "color", ""),
    rotation_type: json_str(body, "rotationType", "weekly"),
    has_backup: json_bool(body, "hasBackup", false),
    skip_weekends: json_bool(body, "skipWeekends", false),
    active,
    shifts,
    members,
  }
}

///|
fn parse_handover_items_from_body(body : Map[String, Json]) -> Array[HandoverItem]? {
  match body.get("items") {
    Some(Array(arr)) => {
      let out : Array[HandoverItem] = []
      for elem in arr {
        if elem is Object(m) {
          let title = json_str(m, "title", "").trim().to_owned()
          if title == "" {
            continue
          }
          out.push({
            id: json_str(m, "id", ""),
            title,
            detail: json_str(m, "detail", ""),
            done: json_bool(m, "done", false),
            task_created: json_bool(m, "taskCreated", false),
          })
        }
      }
      Some(out)
    }
    _ => None
  }
}

///|
fn build_assignments_csv(rows : Array[DutyAssignment]) -> String {
  let headers = [
    "日期", "排班组", "班次", "班次时段", "主值班人", "备值班人", "来源",
    "备注",
  ]
  let lines : Array[String] = [
    headers.map(@plugin_kit.csv_escape).join(","),
  ]
  for r in rows {
    let time_range = if r.start_time != "" && r.end_time != "" {
      "\{r.start_time}-\{r.end_time}"
    } else {
      ""
    }
    let src_label = if r.source == "auto" {
      "自动轮转"
    } else if r.source == "swap" {
      "换班/代班"
    } else {
      "手动调整"
    }
    let backup = if r.backup_name != "" { r.backup_name } else { "-" }
    let cells = [
      r.duty_date,
      r.schedule_name,
      r.shift_name,
      time_range,
      r.primary_name,
      backup,
      src_label,
      r.note,
    ]
    lines.push(cells.map(@plugin_kit.csv_escape).join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}

///|
/// Main HTTP request dispatcher for API routes and static SPA files.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static SPA server (missing /assets/* returns 404)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/oncall",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/oncall",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ => send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
    }
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)
  // segs[0] == "api"

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["ok"] = Json::boolean(true)
    data["status"] = Json::string("ok")
    data["service"] = Json::string("oncall")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(self.config.version)
    data["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link; 2nd GET returns 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // ---- 2. All remaining /api/* endpoints strictly require Bearer Token ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let pending = self.store.count_pending_swaps_for_user(user.userid)
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["pendingSwapCount"] = Json::number(pending.to_double())
      res["botReady"] = Json::boolean(bot.token != "")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/current-oncall?schedule=<slug_or_id>&at=<iso>
    if segs.length() == 2 &&
      segs[1] == "current-oncall" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let schedule_param = match query.get("schedule") {
        Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
        _ => None
      }
      let at_ms = match query.get("at") {
        Some(raw_at) if raw_at.trim().to_owned() != "" =>
          match parse_at_param(raw_at, timezone=self.config.timezone) {
            Some(ms) => ms
            None =>
              raise @plugin_kit.BadRequest(
                "BAD_REQUEST",
                "参数 at 不是有效的时间格式",
              )
          }
        _ => @plugin_kit.now_ms()
      }
      let (ts, items, not_found) = self.store.query_current_oncall(
        schedule=schedule_param,
        at_ms~,
      )
      if not_found {
        let label = schedule_param.unwrap_or("")
        raise @plugin_kit.NotFound("未找到排班组: \{label}")
      }
      let res : Map[String, Json] = Map([])
      res["timestamp"] = Json::string(ts)
      res["schedule"] = match schedule_param {
        Some(s) => Json::string(s)
        None => Json::null()
      }
      res["items"] = Json::array(items.map(it => it.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/schedules
    if segs.length() == 2 && segs[1] == "schedules" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let include_inactive = query.get("includeInactive") == Some("1") &&
            user.is_admin
          let items = self.store.list_schedules(include_inactive~)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(s => s.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let input = parse_schedule_input(body)
          let schedule = self.store.create_schedule(input, user.userid)
          let res : Map[String, Json] = Map([])
          res["schedule"] = schedule.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PUT / DELETE /api/schedules/:id
    if segs.length() == 3 && segs[1] == "schedules" {
      let id = segs[2]
      match req.meth {
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let input = parse_schedule_input(body)
          match self.store.update_schedule(id, input) {
            Some(updated) => {
              let res : Map[String, Json] = Map([])
              res["schedule"] = updated.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("排班组不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          if !self.store.delete_schedule(id) {
            raise @plugin_kit.NotFound("排班组不存在")
          }
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/schedules/:id/auto-generate
    if segs.length() == 4 &&
      segs[1] == "schedules" &&
      segs[3] == "auto-generate" &&
      req.meth == @http.Post {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅管理员可执行此操作")
      }
      let id = segs[2]
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let start_date = json_str(body, "startDate", "").trim().to_owned()
      let end_date = json_str(body, "endDate", "").trim().to_owned()
      if start_date == "" || end_date == "" {
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "请提供起止日期 startDate 与 endDate",
        )
      }
      let start_member_index = json_int(body, "startMemberIndex", 0)
      let mode = if json_str(body, "mode", "fill_empty") == "overwrite" {
        "overwrite"
      } else {
        "fill_empty"
      }
      let preview = json_bool(body, "preview", false)
      let result = self.store.preview_or_apply_auto_rotation(
        id,
        start_date,
        end_date,
        start_member_index~,
        mode~,
        preview~,
      )
      @plugin_kit.send_json(conn, 200, result.to_json())
      return
    }

    // GET / PUT /api/assignments
    if segs.length() == 2 && segs[1] == "assignments" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let today = today_ymd(timezone=self.config.timezone)
          let ws = get_week_start(today)
          let start = match query.get("start") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ => ws
          }
          let end = match query.get("end") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ => add_days_ymd(ws, 6)
          }
          let schedule_id = match query.get("scheduleId") {
            Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
            _ => None
          }
          if !is_valid_ymd(start) || !is_valid_ymd(end) {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "日期参数格式无效（应为 YYYY-MM-DD）",
            )
          }
          let items = self.store.list_assignments(start, end, schedule_id~)
          let res : Map[String, Json] = Map([])
          res["start"] = Json::string(start)
          res["end"] = Json::string(end)
          res["items"] = Json::array(items.map(a => a.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let sched_id_in = json_str(body, "scheduleId", "").trim().to_owned()
          let shift_id = json_str(body, "shiftId", "").trim().to_owned()
          let duty_date = json_str(body, "dutyDate", "").trim().to_owned()
          let primary_uid = json_int(body, "primaryUserId", 0)
          if sched_id_in == "" ||
            shift_id == "" ||
            duty_date == "" ||
            primary_uid <= 0 {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "缺少排班组、班次、日期或主值班人信息",
            )
          }
          let sched = match self.store.find_schedule_by_id_or_slug(sched_id_in) {
            Some(s) => s
            None => raise @plugin_kit.NotFound("排班组不存在")
          }
          let backup_uid = match json_opt_int(body, "backupUserId") {
            Some(b) if b > 0 => Some(b)
            _ => None
          }
          let assignment = self.store.upsert_assignment({
            schedule_id: sched.id,
            shift_id,
            duty_date,
            primary_userid: primary_uid,
            primary_name: json_str(body, "primaryName", "用户#\{primary_uid}"),
            primary_avatar: json_str(body, "primaryAvatar", ""),
            backup_userid: backup_uid,
            backup_name: json_str(body, "backupName", ""),
            backup_avatar: json_str(body, "backupAvatar", ""),
            note: json_str(body, "note", ""),
            source: "manual",
          })
          let res : Map[String, Json] = Map([])
          res["assignment"] = assignment.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // DELETE /api/assignments/:id
    if segs.length() == 3 &&
      segs[1] == "assignments" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可执行此操作")
      }
      let id = segs[2]
      if !self.store.delete_assignment(id) {
        raise @plugin_kit.NotFound("排班记录不存在")
      }
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/swaps
    if segs.length() == 2 && segs[1] == "swaps" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let status = query.get("status").unwrap_or("all")
          let mine = query.get("mine") == Some("1")
          let items = self.store.list_swap_requests(
            status~,
            userid=if mine { Some(user.userid) } else { None },
          )
          let pending_for_me = self.store.count_pending_swaps_for_user(
            user.userid,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(s => s.to_json()))
          res["pendingForMe"] = Json::number(pending_for_me.to_double())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let source_id = json_str(body, "sourceAssignmentId", "")
            .trim()
            .to_owned()
          let target_uid = json_int(body, "targetUserId", 0)
          if source_id == "" || target_uid <= 0 {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "请选择原班次和目标同事",
            )
          }
          let source = match self.store.get_assignment_by_id(source_id) {
            Some(a) => a
            None => raise @plugin_kit.NotFound("原排班记录不存在")
          }
          let role = if json_str(body, "role", "primary") == "backup" {
            "backup"
          } else {
            "primary"
          }
          let slot_owner = if role == "backup" {
            source.backup_userid.unwrap_or(0)
          } else {
            source.primary_userid
          }
          if !user.is_admin && slot_owner != user.userid {
            raise @plugin_kit.Forbidden(
              "仅本人值班班次或管理员可发起换班/代班申请",
            )
          }
          let swap = self.store.create_swap_request({
            req_type: if json_str(body, "type", "cover") == "swap" {
              "swap"
            } else {
              "cover"
            },
            source_assignment_id: source.id,
            target_assignment_id: match json_opt_str(body, "targetAssignmentId") {
              Some(t) if t.trim().to_owned() != "" => Some(t.trim().to_owned())
              _ => None
            },
            requester_userid: user.userid,
            requester_name: user.nickname,
            requester_avatar: user.avatar,
            target_userid: target_uid,
            target_name: json_str(body, "targetName", "用户#\{target_uid}"),
            target_avatar: json_str(body, "targetAvatar", ""),
            role,
            reason: json_str(body, "reason", ""),
          })

          let type_label = if swap.req_type == "swap" { "换班" } else { "代班" }
          let role_label = if swap.role == "backup" {
            "备值班"
          } else {
            "主值班"
          }
          let lines : Array[String] = [
            "**【\{type_label}申请】\{swap.requester_name} 向您发起\{type_label}请求**",
            "- **排班组**：\{swap.schedule_name}",
            "- **原班次**：\{swap.source_duty_date} \{swap.source_shift_name}（\{role_label}）",
          ]
          if swap.req_type == "swap" && swap.target_duty_date is Some(td) {
            let ts = swap.target_shift_name.unwrap_or("")
            lines.push("- **互换班次**：\{td} \{ts}")
          }
          if swap.reason != "" {
            lines.push("- **申请原因**：\{swap.reason}")
          }
          let q : Map[String, String] = Map([])
          q["tab"] = "swaps"
          q["swapId"] = swap.id
          lines.push("")
          lines.push(
            build_open_app_card(
              self.config.app_id,
              q,
              "前往处理\{type_label}申请",
            ),
          )
          let _ = self.notify_user(
            swap.target_userid,
            lines.join("\n"),
            operator_token=Some(user.token),
          )
          let _ = self.sync_user_swap_badge(swap.target_userid)

          let res : Map[String, Json] = Map([])
          res["swap"] = swap.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/swaps/:id/approve
    if segs.length() == 4 &&
      segs[1] == "swaps" &&
      segs[3] == "approve" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      let swap = self.store.approve_swap_request(id, user.userid, user.is_admin)
      let type_label = if swap.req_type == "swap" { "换班" } else { "代班" }
      let q : Map[String, String] = Map([])
      q["tab"] = "calendar"
      q["date"] = swap.source_duty_date
      let lines : Array[String] = [
        "**【\{type_label}已同意】排班表已自动更新**",
        "- **排班组**：\{swap.schedule_name}",
        "- **涉及班次**：\{swap.source_duty_date} \{swap.source_shift_name}",
        "- **申请人**：\{swap.requester_name} / **确认人**：\{swap.target_name}",
        "",
        build_open_app_card(self.config.app_id, q, "查看最新排班表"),
      ]
      let msg = lines.join("\n")
      let _ = self.notify_user(
        swap.requester_userid,
        msg,
        operator_token=Some(user.token),
      )
      if swap.target_userid != swap.requester_userid {
        let _ = self.notify_user(
          swap.target_userid,
          msg,
          operator_token=Some(user.token),
        )
      }
      let _ = self.sync_user_swap_badge(swap.target_userid)
      let pending = self.store.count_pending_swaps_for_user(user.userid)
      let res : Map[String, Json] = Map([])
      res["swap"] = swap.to_json()
      res["pendingForMe"] = Json::number(pending.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/swaps/:id/reject
    if segs.length() == 4 &&
      segs[1] == "swaps" &&
      segs[3] == "reject" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=128 * 1024)
      let reason = json_str(body, "reason", "")
      let swap = self.store.reject_swap_request(
        id,
        user.userid,
        user.is_admin,
        decision_note=reason,
      )
      let type_label = if swap.req_type == "swap" { "换班" } else { "代班" }
      let lines : Array[String] = [
        "**【\{type_label}已拒绝】\{swap.target_name} 拒绝了您的\{type_label}申请**",
        "- **排班组**：\{swap.schedule_name}",
        "- **涉及班次**：\{swap.source_duty_date} \{swap.source_shift_name}",
      ]
      if swap.decision_note != "" {
        lines.push("- **拒绝说明**：\{swap.decision_note}")
      }
      let q : Map[String, String] = Map([])
      q["tab"] = "swaps"
      lines.push("")
      lines.push(build_open_app_card(self.config.app_id, q, "查看申请详情"))
      let _ = self.notify_user(
        swap.requester_userid,
        lines.join("\n"),
        operator_token=Some(user.token),
      )
      let _ = self.sync_user_swap_badge(swap.target_userid)
      let pending = self.store.count_pending_swaps_for_user(user.userid)
      let res : Map[String, Json] = Map([])
      res["swap"] = swap.to_json()
      res["pendingForMe"] = Json::number(pending.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/swaps/:id/cancel
    if segs.length() == 4 &&
      segs[1] == "swaps" &&
      segs[3] == "cancel" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      let swap = self.store.cancel_swap_request(id, user.userid, user.is_admin)
      let _ = self.sync_user_swap_badge(swap.target_userid)
      let pending = self.store.count_pending_swaps_for_user(user.userid)
      let res : Map[String, Json] = Map([])
      res["swap"] = swap.to_json()
      res["pendingForMe"] = Json::number(pending.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/handovers
    if segs.length() == 2 && segs[1] == "handovers" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let schedule_id = match query.get("scheduleId") {
            Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
            _ => None
          }
          let items = self.store.list_handovers(schedule_id~)
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(h => h.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let sched_id_in = json_str(body, "scheduleId", "").trim().to_owned()
          let duty_date = json_str(body, "dutyDate", "").trim().to_owned()
          let summary = json_str(body, "summary", "").trim().to_owned()
          if sched_id_in == "" || duty_date == "" || summary == "" {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "请填写排班组、值班日期与交接摘要",
            )
          }
          let sched = match self.store.find_schedule_by_id_or_slug(sched_id_in) {
            Some(s) => s
            None => raise @plugin_kit.NotFound("排班组不存在")
          }
          let raw_status = json_str(body, "status", "normal")
          let status = if raw_status == "warning" || raw_status == "followup" {
            raw_status
          } else {
            "normal"
          }
          let items = parse_handover_items_from_body(body).unwrap_or([])
          let handover = self.store.create_handover({
            schedule_id: sched.id,
            assignment_id: match json_opt_str(body, "assignmentId") {
              Some(a) if a.trim().to_owned() != "" => Some(a.trim().to_owned())
              _ => None
            },
            duty_date,
            shift_name: json_str(body, "shiftName", ""),
            author_userid: user.userid,
            author_name: user.nickname,
            author_avatar: user.avatar,
            status,
            summary,
            items,
          })
          let res : Map[String, Json] = Map([])
          res["handover"] = handover.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PUT / DELETE /api/handovers/:id
    if segs.length() == 3 && segs[1] == "handovers" {
      let id = segs[2]
      match req.meth {
        @http.Put => {
          let existing = match self.store.get_handover_by_id(id) {
            Some(h) => h
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("交接单不存在")
            }
          }
          let _ = existing
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let updated = self.store.update_handover(
            id,
            status=json_opt_str(body, "status"),
            summary=json_opt_str(body, "summary"),
            items=parse_handover_items_from_body(body),
          )
          match updated {
            Some(h) => {
              let res : Map[String, Json] = Map([])
              res["handover"] = h.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("交接单不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let existing = match self.store.get_handover_by_id(id) {
            Some(h) => h
            None => raise @plugin_kit.NotFound("交接单不存在")
          }
          if !user.is_admin && existing.author_userid != user.userid {
            raise @plugin_kit.Forbidden("仅创建人或管理员可删除此交接单")
          }
          let _ = self.store.delete_handover(id)
          let res : Map[String, Json] = Map([])
          res["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/exports (Frontend SheetJS Base64 .xlsx/.csv -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "oncall-schedule.xlsx")
      let b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => s
        _ =>
          match json_opt_str(body, "content_base64") {
            Some(s) if s != "" => s
            _ =>
              raise @plugin_kit.BadRequest(
                "MISSING_FIELD",
                "缺少导出文件内容 contentBase64",
              )
          }
      }
      let mime = match json_opt_str(body, "mime") {
        Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ =>
          match json_opt_str(body, "mimeType") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ =>
              if filename.to_lower().has_suffix(".csv") {
                "text/csv; charset=utf-8"
              } else {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              }
          }
      }
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let url = "/apps/oncall/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(url)
      res["downloadUrl"] = Json::string(url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      res["format"] = Json::string(
        if safe_name.to_lower().has_suffix(".csv") { "csv" } else { "xlsx" },
      )
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/downloads/sign (Backwards-compatible CSV export or Base64 upload -> 60s short link)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(
        body_reader,
        max_bytes=20 * 1024 * 1024,
      )
      // If caller supplies pre-rendered Base64 (e.g. SheetJS .xlsx), store directly
      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(body, "filename", "oncall-schedule.xlsx")
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let safe_name = @plugin_kit.sanitize_filename(filename)
        let url = "/apps/oncall/api/downloads/\{token}"
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string(url)
        res["downloadUrl"] = Json::string(url)
        res["token"] = Json::string(token)
        res["filename"] = Json::string(safe_name)
        res["format"] = Json::string("xlsx")
        res["expiresIn"] = Json::number(60.0)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let today = today_ymd(timezone=self.config.timezone)
      let ws = get_week_start(today)
      let start = match json_opt_str(body, "start") {
        Some(s) if is_valid_ymd(s) => s
        _ => ws
      }
      let end = match json_opt_str(body, "end") {
        Some(s) if is_valid_ymd(s) => s
        _ => add_days_ymd(ws, 13)
      }
      let schedule_id = match json_opt_str(body, "scheduleId") {
        Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
        _ => None
      }
      let rows = self.store.list_assignments(start, end, schedule_id~)
      let csv = build_assignments_csv(rows)
      let filename = "oncall-schedule-\{start}_\{end}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let url = "/apps/oncall/api/downloads/\{token}"
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string(url)
      res["downloadUrl"] = Json::string(url)
      res["token"] = Json::string(token)
      res["filename"] = Json::string(filename)
      res["format"] = Json::string("csv")
      res["expiresIn"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PUT /api/settings/reminder
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "reminder" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let cfg = self.store.get_reminder_config()
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["config"] = cfg.to_json()
          res["botReady"] = Json::boolean(bot.token != "")
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
          let prev = self.store.get_reminder_config()
          let next = self.store.set_reminder_config({
            enabled: json_bool(body, "enabled", prev.enabled),
            mode: if json_str(body, "mode", prev.mode) == "before_shift" {
              "before_shift"
            } else {
              "daily"
            },
            daily_time: json_str(body, "dailyTime", prev.daily_time),
            minutes_before: json_int(
              body,
              "minutesBefore",
              prev.minutes_before,
            ),
            last_sent_at: prev.last_sent_at,
          })
          if next.enabled {
            let _ = self.ensure_bot(Some(user.token))
          }
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["config"] = next.to_json()
          res["botReady"] = Json::boolean(bot.token != "")
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/settings/reminder/test
    if segs.length() == 4 &&
      segs[1] == "settings" &&
      segs[2] == "reminder" &&
      segs[3] == "test" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可执行此操作")
      }
      let sent = self.send_test_reminder_to_user(
        user.userid,
        user.nickname,
        Some(user.token),
      )
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["botReady"] = Json::boolean(bot.token != "")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found: \{api_path}")
  } catch {
    err => send_err(conn, @plugin_kit.to_api_fail(err))
  }
}

///|
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
