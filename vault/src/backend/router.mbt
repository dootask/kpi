///|
/// Shared application state, authentication cache, and HTTP router for DooTask Vault MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  crypto : VaultCrypto
  store : Store
  service_tokens : @plugin_kit.ServiceTokenManager
  token_cache : Map[String, CachedAuthEntry]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String?) -> Array[DepartmentLite])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let crypto = VaultCrypto::init(config.master_key_env, config.master_key_file)
  let store = Store::open(config.db_path, crypto, skip_seed=config.skip_seed)
  let service_tokens = @plugin_kit.ServiceTokenManager::new(
    dootask_server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
  )
  {
    config,
    crypto,
    store,
    service_tokens,
    token_cache: Map([]),
    auth_hook: None,
    notify_hook: None,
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
  self.token_cache.clear()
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
pub fn AppState::set_departments_hook(
  self : AppState,
  hook : ((String?) -> Array[DepartmentLite])?,
) -> Unit {
  self.departments_hook = hook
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
/// Verify `Authorization: Bearer <token>` against DooTask `/api/users/info` (preserving `department`),
/// with a 60-second in-memory cache. Never trusts client-supplied identity headers.
async fn AppState::authenticate_request(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> (AuthUser, String?) raise @plugin_kit.ApiFail {
  let token_opt = @plugin_kit.extract_bearer_token(headers)
  match token_opt {
    None =>
      if self.config.dev_bypass_auth {
        let fallback_id = if !self.config.admin_user_ids.is_empty() {
          self.config.admin_user_ids[0]
        } else {
          1
        }
        return (
          {
            userid: fallback_id,
            nickname: "本地管理员",
            email: Some("admin@local"),
            avatar: None,
            departments: [1],
            is_global_admin: true,
          },
          None,
        )
      } else {
        raise @plugin_kit.Unauthorized("未提供有效的身份令牌")
      }
    Some(token) => {
      if self.auth_hook is Some(hook) {
        match hook(token) {
          Some(u) => return (u, Some(token))
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
      }
      let now = @plugin_kit.now_ms()
      if self.token_cache.get(token) is Some(entry) {
        if now < entry.expires_at {
          return (entry.user, Some(token))
        } else {
          self.token_cache.remove(token)
        }
      }
      let client = @server.DooTaskClient::new(
        token,
        server=self.config.dootask_server,
        appid=self.config.app_id,
        secret=self.config.app_secret,
        user_cache_ttl_ms=0L,
      )
      let info = client.get_user_info(no_cache=true) catch {
        _ => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
      }
      if info.userid <= 0 {
        raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
      }
      let depts : Array[Int32] = []
      for d in info.department {
        if d > 0 && !depts.contains(d) {
          depts.push(d)
        }
      }
      let nickname = {
        let n = info.nickname.trim().to_owned()
        if n == "" { "用户#\{info.userid}" } else { n }
      }
      let email = if info.email.trim().to_owned() != "" {
        Some(info.email.trim().to_owned())
      } else {
        None
      }
      let avatar = if info.userimg.trim().to_owned() != "" {
        Some(info.userimg.trim().to_owned())
      } else {
        None
      }
      let is_global_admin = resolve_is_global_admin(
        info.userid,
        info.identity,
        self.config.admin_user_ids,
      )
      let user : AuthUser = {
        userid: info.userid,
        nickname,
        email,
        avatar,
        departments: depts,
        is_global_admin,
      }
      self.token_cache[token] = { user, expires_at: now + TOKEN_CACHE_TTL_MS }
      (user, Some(token))
    }
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/vault/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/vault/api/") {
    return pathname[11:].to_owned()
  }
  pathname
}

///|
fn parse_secrets_create(
  m : Map[String, Json],
) -> SecretPayload raise @plugin_kit.ApiFail {
  match m.get("secrets") {
    None | Some(Null) => SecretPayload::empty()
    Some(Object(sm)) => {
      let get_str_max = fn(
        key : String,
        max_len : Int32,
      ) -> String? raise @plugin_kit.ApiFail {
        match sm.get(key) {
          None | Some(Null) => None
          Some(String(s)) => {
            if s.length() > max_len {
              raise @plugin_kit.BadRequest("BAD_REQUEST", "\{key} 长度超出限制")
            }
            if s == "" { None } else { Some(s) }
          }
          _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "\{key} 格式无效")
        }
      }
      {
        password: get_str_max("password", 4096),
        api_key: get_str_max("apiKey", 8192),
        totp_secret: get_str_max("totpSecret", 1024),
        private_key: get_str_max("privateKey", 32768),
        certificate: get_str_max("certificate", 32768),
        passphrase: get_str_max("passphrase", 4096),
        notes: get_str_max("notes", 32768),
      }
    }
    _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "secrets 必须为对象")
  }
}

///|
fn parse_secrets_patch(
  m : Map[String, Json],
) -> SecretPayloadPatch raise @plugin_kit.ApiFail {
  match m.get("secrets") {
    None | Some(Null) => SecretPayloadPatch::keep_all()
    Some(Object(sm)) => {
      let get_patch = fn(
        key : String,
        max_len : Int32,
      ) -> SecretFieldPatch raise @plugin_kit.ApiFail {
        match sm.get(key) {
          None => Keep
          Some(Null) => Clear
          Some(String(s)) => {
            if s.length() > max_len {
              raise @plugin_kit.BadRequest("BAD_REQUEST", "\{key} 长度超出限制")
            }
            if s == "" { Clear } else { Set(s) }
          }
          _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "\{key} 格式无效")
        }
      }
      {
        password: get_patch("password", 4096),
        api_key: get_patch("apiKey", 8192),
        totp_secret: get_patch("totpSecret", 1024),
        private_key: get_patch("privateKey", 32768),
        certificate: get_patch("certificate", 32768),
        passphrase: get_patch("passphrase", 4096),
        notes: get_patch("notes", 32768),
      }
    }
    _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "secrets 必须为对象")
  }
}

///|
fn parse_tags_field(
  m : Map[String, Json],
) -> Array[String]? raise @plugin_kit.ApiFail {
  match m.get("tags") {
    None => None
    Some(Array(items)) => {
      if items.length() > 12 {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "标签最多支持 12 个")
      }
      let out : Array[String] = []
      for item in items {
        match item {
          String(s) => {
            let t = s.trim().to_owned()
            if t.length() > 32 {
              raise @plugin_kit.BadRequest("BAD_REQUEST", "单个标签长度不能超过 32")
            }
            if t != "" {
              out.push(t)
            }
          }
          _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "tags 必须为字符串数组")
        }
      }
      Some(out)
    }
    _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "tags 必须为数组")
  }
}

///|
fn validate_expires_at(raw : String?) -> String? raise @plugin_kit.ApiFail {
  match raw {
    None => None
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        return None
      }
      if !is_valid_ymd(t) {
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "到期日期格式需为 YYYY-MM-DD",
        )
      }
      Some(t)
    }
  }
}

///|
/// Main HTTP request dispatcher for API endpoints and static SPA hosting.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static file server with SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/vault",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/vault",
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

  // ---- 1. Public unauthenticated health check ----
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let enc : Map[String, Json] = Map([])
    enc["algorithm"] = Json::string("AES-256-GCM")
    enc["source"] = Json::string(self.crypto.key_source)
    enc["configured"] = Json::boolean(true)

    let data : Map[String, Json] = Map([])
    data["ok"] = Json::boolean(true)
    data["status"] = Json::string("ok")
    data["service"] = Json::string("vault")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(self.config.version)
    data["time"] = Json::string(@plugin_kit.now_iso())
    data["encryption"] = Json::object(enc)
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // ---- 2. All other /api/* endpoints require authentication (401 without valid Bearer token) ----
  try {
    let (user, bearer_token) = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      if user.is_global_admin {
        self.store.record_known_admin_id(user.userid) catch { _ => () }
      }
      let vaults = self.store.list_accessible_vaults(user)
      let expiring_badge_count = self.store.count_user_managed_expiring_items(
        user,
      )
      let expired_badge_count = self.store.count_user_managed_expired_items(
        user,
      )
      let mut can_view_audit = user.is_global_admin
      if !can_view_audit {
        for v in vaults {
          if v.my_role == "admin" {
            can_view_audit = true
            break
          }
        }
      }
      let bot_cfg = self.store.get_bot_config() catch {
        _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
      }
      self.sync_user_badge(user.userid, expired_badge_count)

      let enc : Map[String, Json] = Map([])
      enc["algorithm"] = Json::string("AES-256-GCM")
      enc["source"] = Json::string(self.crypto.key_source)
      enc["configured"] = Json::boolean(true)

      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["vaults"] = Json::array(vaults.map(v => v.to_json()))
      res["expiringBadgeCount"] = Json::number(expiring_badge_count.to_double())
      res["canViewAudit"] = Json::boolean(can_view_audit)
      res["botReady"] = Json::boolean(bot_cfg.token != "")
      res["encryption"] = Json::object(enc)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/dootask/departments
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "departments" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let departments = self.list_dootask_departments(bearer_token)
      let res : Map[String, Json] = Map([])
      res["departments"] = Json::array(departments.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Vaults ----
    // GET /api/vaults
    if segs.length() == 2 && segs[1] == "vaults" && req.meth == @http.Get {
      drain_body(body_reader)
      let vaults = self.store.list_accessible_vaults(user)
      let res : Map[String, Json] = Map([])
      res["vaults"] = Json::array(vaults.map(v => v.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/vaults
    if segs.length() == 2 && segs[1] == "vaults" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      if !user.is_global_admin {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险箱管理员可创建新保险库")
        return
      }
      let name = json_str(body, "name", "").trim().to_owned()
      if name == "" || name.length() > 60 {
        send_err_code(
          conn,
          400,
          "BAD_REQUEST",
          if name == "" { "保险库名称不能为空" } else { "保险库名称不能超过 60 字" },
        )
        return
      }
      let description = json_str(body, "description", "").trim().to_owned()
      if description.length() > 240 {
        send_err_code(conn, 400, "BAD_REQUEST", "保险库说明不能超过 240 字")
        return
      }
      let color = match json_opt_str(body, "color") {
        Some(c) if c.trim().to_owned() != "" => {
          let ct = c.trim().to_owned()
          if !is_valid_hex_color(ct) {
            send_err_code(conn, 400, "BAD_REQUEST", "标识色格式需为 #RRGGBB")
            return
          }
          ct
        }
        _ => "#84C56A"
      }
      let vault = self.store.create_vault(name, description, color, user.userid)
      let _ = self.store.write_audit_log(
        vault_id=Some(vault.id),
        vault_name=vault.name,
        "vault_create",
        detail="创建保险库「\{vault.name}」",
        user,
      )
      let vaults = self.store.list_accessible_vaults(user)
      let res : Map[String, Json] = Map([])
      res["vault"] = vault.to_json()
      res["vaults"] = Json::array(vaults.map(v => v.to_json()))
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // PATCH /api/vaults/:id
    if segs.length() == 3 && segs[1] == "vaults" && req.meth == @http.Patch {
      let vault_id = @plugin_kit.url_decode(segs[2])
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_vault_by_id(vault_id) {
        Some(v) => v
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, existing.id)
      if !role_at_least(role, "admin") {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险库管理员可修改保险库设置")
        return
      }
      let name_opt = match body.get("name") {
        None => None
        Some(String(s)) => {
          let t = s.trim().to_owned()
          if t == "" || t.length() > 60 {
            send_err_code(conn, 400, "BAD_REQUEST", "保险库名称无效")
            return
          }
          Some(t)
        }
        _ => {
          send_err_code(conn, 400, "BAD_REQUEST", "保险库名称无效")
          return
        }
      }
      let desc_opt = match body.get("description") {
        None => None
        Some(String(s)) => {
          let t = s.trim().to_owned()
          if t.length() > 240 {
            send_err_code(conn, 400, "BAD_REQUEST", "保险库说明不能超过 240 字")
            return
          }
          Some(t)
        }
        _ => {
          send_err_code(conn, 400, "BAD_REQUEST", "保险库说明无效")
          return
        }
      }
      let color_opt = match body.get("color") {
        None => None
        Some(String(s)) => {
          let t = s.trim().to_owned()
          if !is_valid_hex_color(t) {
            send_err_code(conn, 400, "BAD_REQUEST", "标识色格式需为 #RRGGBB")
            return
          }
          Some(t)
        }
        _ => {
          send_err_code(conn, 400, "BAD_REQUEST", "标识色格式无效")
          return
        }
      }
      let updated = match
        self.store.update_vault(
          vault_id,
          name?=name_opt,
          description?=desc_opt,
          color?=color_opt,
        ) {
        Some(u) => u
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
      }
      let _ = self.store.write_audit_log(
        vault_id=Some(updated.id),
        vault_name=updated.name,
        "vault_update",
        detail="更新保险库信息「\{updated.name}」",
        user,
      )
      let vaults = self.store.list_accessible_vaults(user)
      let res : Map[String, Json] = Map([])
      res["vault"] = updated.to_json()
      res["vaults"] = Json::array(vaults.map(v => v.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/vaults/:id
    if segs.length() == 3 && segs[1] == "vaults" && req.meth == @http.Delete {
      drain_body(body_reader)
      let vault_id = @plugin_kit.url_decode(segs[2])
      let existing = match self.store.get_vault_by_id(vault_id) {
        Some(v) => v
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, existing.id)
      if !role_at_least(role, "admin") {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险库管理员可删除保险库")
        return
      }
      let _ = self.store.delete_vault(vault_id)
      let _ = self.store.write_audit_log(
        vault_id=Some(existing.id),
        vault_name=existing.name,
        "vault_delete",
        detail="删除保险库「\{existing.name}」及其全部凭据",
        user,
      )
      self.refresh_manager_badges(extra_user_ids=[user.userid])
      let vaults = self.store.list_accessible_vaults(user)
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      res["vaults"] = Json::array(vaults.map(v => v.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/vaults/:id/members
    if segs.length() == 4 &&
      segs[1] == "vaults" &&
      segs[3] == "members" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let vault_id = @plugin_kit.url_decode(segs[2])
      let existing = match self.store.get_vault_by_id(vault_id) {
        Some(v) => v
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, existing.id)
      if !role_at_least(role, "admin") {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险库管理员可查看成员权限列表")
        return
      }
      let members = self.store.list_vault_members(vault_id)
      let res : Map[String, Json] = Map([])
      res["members"] = Json::array(members.map(m => m.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/vaults/:id/members
    if segs.length() == 4 &&
      segs[1] == "vaults" &&
      segs[3] == "members" &&
      req.meth == @http.Post {
      let vault_id = @plugin_kit.url_decode(segs[2])
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_vault_by_id(vault_id) {
        Some(v) => v
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, existing.id)
      if !role_at_least(role, "admin") {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险库管理员可配置成员与部门权限")
        return
      }
      let target_type = json_str(body, "targetType", "").trim().to_owned()
      let target_id = json_int(body, "targetId", 0)
      let target_name = json_str(body, "targetName", "").trim().to_owned()
      let target_avatar = json_str(body, "targetAvatar", "").trim().to_owned()
      let assign_role = json_str(body, "role", "").trim().to_owned()
      if !is_valid_target_type(target_type) ||
        target_id <= 0 ||
        target_name == "" ||
        target_name.length() > 80 ||
        target_avatar.length() > 300 ||
        !is_valid_role(assign_role) {
        send_err_code(conn, 400, "BAD_REQUEST", "参数无效")
        return
      }
      let vm = self.store.upsert_vault_member(
        vault_id,
        target_type,
        target_id,
        target_name,
        target_avatar,
        assign_role,
        user.userid,
      )
      let target_kind = if vm.target_type == "department" {
        "部门"
      } else {
        "成员"
      }
      let _ = self.store.write_audit_log(
        vault_id=Some(existing.id),
        vault_name=existing.name,
        "member_change",
        detail="授予\{target_kind}「\{vm.target_name}」角色 \{vm.role}",
        user,
      )
      if vm.target_type == "user" {
        self.refresh_manager_badges(extra_user_ids=[vm.target_id])
      }
      let members = self.store.list_vault_members(vault_id)
      let res : Map[String, Json] = Map([])
      res["member"] = vm.to_json()
      res["members"] = Json::array(members.map(m => m.to_json()))
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // DELETE /api/vaults/:id/members/:memberId
    if segs.length() == 5 &&
      segs[1] == "vaults" &&
      segs[3] == "members" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      let vault_id = @plugin_kit.url_decode(segs[2])
      let member_id = @plugin_kit.url_decode(segs[4])
      let existing = match self.store.get_vault_by_id(vault_id) {
        Some(v) => v
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, existing.id)
      if !role_at_least(role, "admin") {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险库管理员可移除授权")
        return
      }
      let removed = match self.store.remove_vault_member(vault_id, member_id) {
        Some(r) => r
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "授权记录不存在")
          return
        }
      }
      let target_kind = if removed.target_type == "department" {
        "部门"
      } else {
        "成员"
      }
      let _ = self.store.write_audit_log(
        vault_id=Some(existing.id),
        vault_name=existing.name,
        "member_change",
        detail="移除\{target_kind}「\{removed.target_name}」（原角色 \{removed.role}）",
        user,
      )
      if removed.target_type == "user" {
        self.refresh_manager_badges(extra_user_ids=[removed.target_id])
      }
      let members = self.store.list_vault_members(vault_id)
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      res["members"] = Json::array(members.map(m => m.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Credentials (/api/items and alias /api/credentials) ----
    let is_cred_root = segs.length() >= 2 &&
      (segs[1] == "items" || segs[1] == "credentials")

    // GET /api/items | GET /api/credentials (ZERO PLAINTEXT)
    if is_cred_root && segs.length() == 2 && req.meth == @http.Get {
      drain_body(body_reader)
      let vault_id = query.get("vaultId").unwrap_or("")
      let cred_type = query.get("type").unwrap_or("")
      let filter = query.get("filter").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")

      if vault_id != "" && vault_id != "all" {
        let existing = self.store.get_vault_by_id(vault_id)
        if existing is None {
          send_err_code(conn, 404, "NOT_FOUND", "保险库不存在")
          return
        }
        let role = self.store.resolve_user_vault_role(user, vault_id)
        if role is None {
          send_err_code(conn, 403, "FORBIDDEN", "无权访问该保险库")
          return
        }
      }

      let (items, total, c_all, c_totp, c_exp) = self.store.list_credentials_meta(
        user,
        vault_id~,
        cred_type~,
        filter~,
        keyword~,
      )
      let counts : Map[String, Json] = Map([])
      counts["all"] = Json::number(c_all.to_double())
      counts["totp"] = Json::number(c_totp.to_double())
      counts["expiring"] = Json::number(c_exp.to_double())

      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(i => i.to_json()))
      res["total"] = Json::number(total.to_double())
      res["counts"] = Json::object(counts)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/items | POST /api/credentials
    if is_cred_root && segs.length() == 2 && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader)
      let vault_id = json_str(body, "vaultId", "").trim().to_owned()
      let cred_type = json_str(body, "type", "").trim().to_owned()
      let title = json_str(body, "title", "").trim().to_owned()
      let username = json_str(body, "username", "").trim().to_owned()
      let url = json_str(body, "url", "").trim().to_owned()
      let host = json_str(body, "host", "").trim().to_owned()
      let port = json_str(body, "port", "").trim().to_owned()
      if vault_id == "" ||
        !is_valid_credential_type(cred_type) ||
        title == "" ||
        title.length() > 120 ||
        username.length() > 160 ||
        url.length() > 500 ||
        host.length() > 200 ||
        port.length() > 20 {
        send_err_code(
          conn,
          400,
          "BAD_REQUEST",
          if title == "" { "凭据名称不能为空" } else { "参数无效" },
        )
        return
      }
      let tags = parse_tags_field(body).unwrap_or([])
      let expires_at = validate_expires_at(json_opt_str(body, "expiresAt"))
      let remind_days = json_int(body, "remindDays", 14)
      if remind_days < 1 || remind_days > 365 {
        send_err_code(conn, 400, "BAD_REQUEST", "提前提醒天数需在 1~365 之间")
        return
      }
      let secrets = parse_secrets_create(body)

      let vault = match self.store.get_vault_by_id(vault_id) {
        Some(v) => v
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "目标保险库不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, vault.id)
      if !role_at_least(role, "editor") {
        send_err_code(
          conn,
          403,
          "FORBIDDEN",
          "需要保险库编辑或管理员权限才能新建凭据",
        )
        return
      }
      if secrets.totp_secret is Some(ts) && ts.trim().to_owned() != "" {
        if !is_valid_totp_input(ts) {
          send_err_code(
            conn,
            400,
            "BAD_REQUEST",
            "TOTP 密钥格式无效，请输入合法的 Base32 Secret 或 otpauth://totp/ URI",
          )
          return
        }
      }
      let item = self.store.create_credential(
        vault.id,
        cred_type,
        title,
        username,
        url,
        host,
        port,
        tags,
        expires_at,
        remind_days,
        secrets,
        user,
      )
      let totp_tag = if item.has_totp { "，含 2FA" } else { "" }
      let _ = self.store.write_audit_log(
        vault_id=Some(vault.id),
        vault_name=vault.name,
        item_id=Some(item.id),
        item_title=item.title,
        "create",
        detail="新增凭据（类型：\{item.cred_type}\{totp_tag}）",
        user,
      )
      self.refresh_manager_badges(extra_user_ids=[user.userid])
      let res : Map[String, Json] = Map([])
      res["item"] = item.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/items/:id | GET /api/credentials/:id (ZERO PLAINTEXT)
    if is_cred_root && segs.length() == 3 && req.meth == @http.Get {
      drain_body(body_reader)
      let item_id = @plugin_kit.url_decode(segs[2])
      match self.store.get_credential_meta_for_user(user, item_id) {
        Err("not_found") => send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
        Err(_) => send_err_code(conn, 403, "FORBIDDEN", "无权查看该凭据")
        Ok((meta, _)) => {
          let res : Map[String, Json] = Map([])
          res["item"] = meta.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
        }
      }
      return
    }

    // PATCH /api/items/:id | PATCH /api/credentials/:id
    if is_cred_root && segs.length() == 3 && req.meth == @http.Patch {
      let item_id = @plugin_kit.url_decode(segs[2])
      let body = read_optional_json_object(body_reader)
      let existing = match self.store.get_credential_row_with_vault(item_id) {
        Some(r) => r
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
      }
      let current_role = self.store.resolve_user_vault_role(
        user,
        existing.vault_id,
      )
      if !role_at_least(current_role, "editor") {
        send_err_code(
          conn,
          403,
          "FORBIDDEN",
          "需要保险库编辑或管理员权限才能修改凭据",
        )
        return
      }
      let next_vault_opt = match body.get("vaultId") {
        None => None
        Some(String(s)) if s.trim().to_owned() != "" => {
          let vid = s.trim().to_owned()
          if vid != existing.vault_id {
            let tv = self.store.get_vault_by_id(vid)
            if tv is None {
              send_err_code(conn, 404, "NOT_FOUND", "目标保险库不存在")
              return
            }
            let tr = self.store.resolve_user_vault_role(user, vid)
            if !role_at_least(tr, "editor") {
              send_err_code(
                conn,
                403,
                "FORBIDDEN",
                "无权将凭据移动至目标保险库",
              )
              return
            }
          }
          Some(vid)
        }
        _ => {
          send_err_code(conn, 400, "BAD_REQUEST", "目标保险库无效")
          return
        }
      }
      let next_type_opt = match body.get("type") {
        None => None
        Some(String(s)) => {
          let t = s.trim().to_owned()
          if !is_valid_credential_type(t) {
            send_err_code(conn, 400, "BAD_REQUEST", "凭据类型无效")
            return
          }
          Some(t)
        }
        _ => {
          send_err_code(conn, 400, "BAD_REQUEST", "凭据类型无效")
          return
        }
      }
      let next_title_opt = match body.get("title") {
        None => None
        Some(String(s)) => {
          let t = s.trim().to_owned()
          if t == "" || t.length() > 120 {
            send_err_code(conn, 400, "BAD_REQUEST", "凭据名称无效")
            return
          }
          Some(t)
        }
        _ => {
          send_err_code(conn, 400, "BAD_REQUEST", "凭据名称无效")
          return
        }
      }
      let next_user_opt = json_opt_str(body, "username")
      let next_url_opt = json_opt_str(body, "url")
      let next_host_opt = json_opt_str(body, "host")
      let next_port_opt = json_opt_str(body, "port")
      let next_tags_opt = parse_tags_field(body)
      let has_expires_patch = body.contains("expiresAt")
      let next_expires_opt = if has_expires_patch {
        validate_expires_at(json_opt_str(body, "expiresAt"))
      } else {
        None
      }
      let next_remind_opt = match body.get("remindDays") {
        None => None
        Some(_) => {
          let rd = json_int(body, "remindDays", 0)
          if rd < 1 || rd > 365 {
            send_err_code(conn, 400, "BAD_REQUEST", "提前提醒天数无效")
            return
          }
          Some(rd)
        }
      }
      let secrets_patch = parse_secrets_patch(body)
      if secrets_patch.totp_secret is Set(ts) && ts.trim().to_owned() != "" {
        if !is_valid_totp_input(ts) {
          send_err_code(
            conn,
            400,
            "BAD_REQUEST",
            "TOTP 密钥格式无效，请输入合法的 Base32 Secret 或 otpauth://totp/ URI",
          )
          return
        }
      }
      let updated = match
        self.store.update_credential(
          item_id,
          vault_id?=next_vault_opt,
          cred_type?=next_type_opt,
          title?=next_title_opt,
          username?=next_user_opt,
          url?=next_url_opt,
          host?=next_host_opt,
          port?=next_port_opt,
          tags?=next_tags_opt,
          has_expires_patch~,
          expires_at?=next_expires_opt,
          remind_days?=next_remind_opt,
          secrets_patch~,
          user,
        ) {
        Some(u) => u
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
      }
      let _ = self.store.write_audit_log(
        vault_id=Some(updated.vault_id),
        vault_name=updated.vault_name,
        item_id=Some(updated.id),
        item_title=updated.title,
        "update",
        detail="更新凭据信息或密钥内容",
        user,
      )
      self.refresh_manager_badges(extra_user_ids=[user.userid])
      let res : Map[String, Json] = Map([])
      res["item"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // DELETE /api/items/:id | DELETE /api/credentials/:id
    if is_cred_root && segs.length() == 3 && req.meth == @http.Delete {
      drain_body(body_reader)
      let item_id = @plugin_kit.url_decode(segs[2])
      let existing = match self.store.get_credential_row_with_vault(item_id) {
        Some(r) => r
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
      }
      let role = self.store.resolve_user_vault_role(user, existing.vault_id)
      if !role_at_least(role, "admin") {
        send_err_code(conn, 403, "FORBIDDEN", "仅保险库管理员可删除凭据")
        return
      }
      let _ = self.store.delete_credential(item_id)
      let _ = self.store.write_audit_log(
        vault_id=Some(existing.vault_id),
        vault_name=existing.vault_name,
        item_id=Some(existing.id),
        item_title=existing.title,
        "delete",
        detail="删除凭据「\{existing.title}」",
        user,
      )
      self.refresh_manager_badges(extra_user_ids=[user.userid])
      let res : Map[String, Json] = Map([])
      res["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/items/:id/reveal | POST /api/credentials/:id/reveal (EXPLICIT AUDITED DECRYPT)
    if is_cred_root &&
      segs.length() == 4 &&
      segs[3] == "reveal" &&
      req.meth == @http.Post {
      let item_id = @plugin_kit.url_decode(segs[2])
      let body = read_optional_json_object(body_reader) catch { _ => Map([]) }
      let meta = match self.store.get_credential_meta_for_user(user, item_id) {
        Err("not_found") => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
        Err(_) => {
          send_err_code(conn, 403, "FORBIDDEN", "无权解密查看该凭据")
          return
        }
        Ok((m, _)) => m
      }
      let raw_action = json_str(body, "action", "view").trim().to_owned()
      let action = if raw_action == "copy" { "copy" } else { "view" }
      let field = json_str(body, "field", "").trim().to_owned()
      let field_suffix = if field != "" && field.length() <= 40 {
        "（\{field}）"
      } else {
        ""
      }

      let secrets = match self.store.reveal_credential_secret(item_id) {
        Some(s) => s
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
      }
      let detail = if action == "copy" {
        "复制敏感字段\{field_suffix}"
      } else {
        "显式解密查看敏感字段\{field_suffix}"
      }

      // Synchronously write immutable audit log before returning plaintext
      let audit = self.store.write_audit_log(
        vault_id=Some(meta.vault_id),
        vault_name=meta.vault_name,
        item_id=Some(meta.id),
        item_title=meta.title,
        action,
        detail~,
        user,
      )
      let res : Map[String, Json] = Map([])
      res["itemId"] = Json::string(meta.id)
      res["secrets"] = secrets.to_json()
      res["auditedAt"] = Json::string(audit.created_at)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/items/:id/totp | POST /api/credentials/:id/totp (EXPLICIT AUDITED TOTP)
    if is_cred_root &&
      segs.length() == 4 &&
      segs[3] == "totp" &&
      req.meth == @http.Post {
      let item_id = @plugin_kit.url_decode(segs[2])
      let body = read_optional_json_object(body_reader) catch { _ => Map([]) }
      let meta = match self.store.get_credential_meta_for_user(user, item_id) {
        Err("not_found") => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
        Err(_) => {
          send_err_code(conn, 403, "FORBIDDEN", "无权获取该凭据动态验证码")
          return
        }
        Ok((m, _)) => m
      }
      let secrets = match self.store.reveal_credential_secret(item_id) {
        Some(s) => s
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "凭据不存在")
          return
        }
      }
      let totp_secret = match secrets.totp_secret {
        Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ => {
          send_err_code(conn, 400, "NO_TOTP", "该凭据未配置 TOTP 2FA 密钥")
          return
        }
      }
      let raw_action = json_str(body, "action", "totp").trim().to_owned()
      let action = if raw_action == "copy" { "copy" } else { "totp" }
      let totp = generate_totp(totp_secret) catch {
        _ => {
          send_err_code(
            conn,
            400,
            "INVALID_TOTP",
            "该凭据的 TOTP 密钥配置损坏，请重新编辑",
          )
          return
        }
      }
      let detail = if action == "copy" {
        "复制 2FA 动态验证码（TOTP）"
      } else {
        "获取 2FA 动态验证码（TOTP）"
      }
      let _ = self.store.write_audit_log(
        vault_id=Some(meta.vault_id),
        vault_name=meta.vault_name,
        item_id=Some(meta.id),
        item_title=meta.title,
        action,
        detail~,
        user,
      )
      let res : Map[String, Json] = Map([])
      res["itemId"] = Json::string(meta.id)
      res["totp"] = totp.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Audit Logs ----
    // GET /api/audit
    if segs.length() == 2 && segs[1] == "audit" && req.meth == @http.Get {
      drain_body(body_reader)
      let vaults = self.store.list_accessible_vaults(user)
      let mut can_view = user.is_global_admin
      if !can_view {
        for v in vaults {
          if v.my_role == "admin" {
            can_view = true
            break
          }
        }
      }
      if !can_view {
        send_err_code(
          conn,
          403,
          "FORBIDDEN",
          "仅全局管理员或保险库管理员可查看审计日志",
        )
        return
      }
      let vault_id = query.get("vaultId").unwrap_or("")
      let action = query.get("action").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let limit = @string.parse_int(query.get("limit").unwrap_or("100")) catch {
        _ => 100
      }
      let (items, total) = self.store.list_audit_logs(
        user,
        vault_id~,
        action~,
        keyword~,
        limit~,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(i => i.to_json()))
      res["total"] = Json::number(total.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // ---- Test Notification ----
    // POST /api/settings/test-notify
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "test-notify" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let sent = self.send_test_expiry_reminder(user.userid, bearer_token)
      let count = self.store.count_user_managed_expired_items(user)
      self.sync_user_badge(user.userid, count)
      let bot_cfg = self.store.get_bot_config() catch {
        _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
      }
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["botReady"] = Json::boolean(bot_cfg.token != "")
      res["badgeCount"] = Json::number(count.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "接口不存在")
  } catch {
    err => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(err))
    }
  }
}

///|
/// Start serving HTTP connections on `srv`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
