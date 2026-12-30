///|
/// Shared application state and HTTP router for Customer Loyalty (客户忠诚)
/// MoonBit 1.0 Native server. Strictly omits global host `search:` protocol.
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
async fn read_raw_body_and_json(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 8 * 1024 * 1024,
) -> (String, Map[String, Json]) raise @plugin_kit.ApiFail {
  let bytes = @plugin_kit.read_body_bytes(body_reader, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_UTF8", "请求体不是有效的 UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ("", Map([]))
  }
  let parsed = @json.parse(trimmed) catch {
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为有效 JSON")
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
  let mut db_admin = false
  let mut db_ops = false
  let mut db_approver = false
  let mut db_auditor = false
  let mut db_unmasked = false
  for b in bindings {
    if b.can_export_unmasked {
      db_unmasked = true
    }
    match b.role {
      "admin" => db_admin = true
      "ops" => db_ops = true
      "approver" => db_approver = true
      "auditor" => db_auditor = true
      _ => ()
    }
  }
  let is_admin = u.is_admin || db_admin
  let is_ops = is_admin ||
    db_ops ||
    self.config.ops_user_ids.contains(u.userid)
  let is_approver = is_admin ||
    db_approver ||
    self.config.approver_user_ids.contains(u.userid)
  let is_auditor = is_admin ||
    db_auditor ||
    self.config.auditor_user_ids.contains(u.userid)
  if is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin,
    is_ops,
    is_approver,
    is_auditor,
    can_export_unmasked: is_admin || db_unmasked,
    token: u.token,
  }
}

///|
fn require_ops(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin && !user.is_ops && !user.is_approver {
    raise @plugin_kit.Forbidden("需要会员运营或管理员权限")
  }
}

///|
fn require_approver(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin && !user.is_approver {
    raise @plugin_kit.Forbidden("需要审批与风控官或管理员权限")
  }
}

///|
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("需要系统管理员权限")
  }
}

///|
fn AppState::build_member_detail_json(
  self : AppState,
  user : AuthUser,
  id_or_no : String,
) -> Json raise @plugin_kit.ApiFail {
  let mem = self.store.get_member(id_or_no)
  let bal = self.store.get_balance(mem.id)
  let (ledger, ledger_total) = self.store.list_ledger(
    member_id_or_no=mem.id,
    page=1,
    page_size=50,
  )
  let redemptions = self.store.list_redemptions(member_id=mem.id)
  let consents = self.store.list_consents(mem.id)
  let fraud_flags = self.store.list_fraud_flags(member_id=mem.id)
  let attachments = self.store.list_attachments(mem.id)
  let events = self.store.list_events(member_id=mem.id, limit=30)

  let m : Map[String, Json] = Map([])
  m["member"] = mem.to_json(unmasked=user.can_export_unmasked)
  m["balance"] = bal.to_json()
  m["ledger"] = Json::array(ledger.map(fn(x) { x.to_json() }))
  m["ledgerTotal"] = Json::number(ledger_total.to_double())
  m["redemptions"] = Json::array(redemptions.map(fn(x) { x.to_json() }))
  m["consents"] = Json::array(consents.map(fn(x) { x.to_json() }))
  m["fraudFlags"] = Json::array(fraud_flags.map(fn(x) { x.to_json() }))
  m["attachments"] = Json::array(attachments.map(fn(x) { x.to_json() }))
  m["events"] = Json::array(events.map(fn(x) { x.to_json() }))
  Json::object(m)
}

///|
async fn AppState::handle_attachment_upload(
  self : AppState,
  user : AuthUser,
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  require_ops(user)
  let ct = header_val(headers, "content-type")
  let raw = @plugin_kit.read_body_bytes(body_reader, MAX_UPLOAD_BYTES + 65536)
  let parts = @plugin_kit.parse_multipart(ct, raw)
  let mut member_id = ""
  let mut entity_type = "member"
  let mut entity_id = ""
  let mut file_part : @plugin_kit.MultipartPart? = None
  for p in parts {
    if p.filename is Some(_) {
      file_part = Some(p)
    } else {
      let val = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
      if p.name == "memberId" {
        member_id = val
      } else if p.name == "entityType" && val != "" {
        entity_type = val
      } else if p.name == "entityId" {
        entity_id = val
      }
    }
  }
  let fp = match file_part {
    Some(f) => f
    None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传附件文件")
  }
  let fname = fp.filename.unwrap_or("attachment.bin")
  let validated = match
    @plugin_kit.validate_upload(
      fname,
      fp.content_type,
      fp.data,
      max_bytes=MAX_UPLOAD_BYTES,
    ) {
    Ok(v) => v
    Err(e) => raise e
  }
  let sha = @plugin_kit.sha256_hex(fp.data)
  let file_key = match self.store.find_attachment_by_sha(sha) {
    Some(existing) => existing.file_key
    None => {
      let rnd = @plugin_kit.random_hex(16)
      let key = "\{rnd}.\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{key}"
      @fs.write_file(full_path, fp.data, permission=0o644) catch {
        e => raise @plugin_kit.Internal("保存附件失败: \{e}")
      }
      key
    }
  }
  self.store.save_attachment(
    file_key,
    member_id,
    entity_type,
    entity_id,
    validated.filename,
    validated.content_type,
    validated.size.to_int64(),
    sha,
    user,
  )
}

///|
async fn AppState::handle_api(
  self : AppState,
  meth : @http.RequestMethod,
  path : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(path)
  let is_get = meth == @http.Get
  let is_post = meth == @http.Post
  let is_delete = meth == @http.Delete

  // GET /api/health (unauthenticated)
  if is_get && path == "/api/health" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["status"] = Json::string("ok")
    m["service"] = Json::string("loyalty")
    m["version"] = Json::string(self.config.version)
    m["timestamp"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  let user = self.authenticate_request(headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }
  let idem_key = header_val(headers, "idempotency-key").trim().to_owned()

  // GET /api/me
  if is_get && path == "/api/me" {
    drain_body(body_reader)
    let m : Map[String, Json] = Map([])
    m["user"] = user.to_json()
    m["version"] = Json::string(self.config.version)
    m["timezone"] = Json::string(DEFAULT_TIMEZONE)
    m["currency"] = Json::string(DEFAULT_CURRENCY)
    m["pendingActions"] = Json::number(
      self.store.pending_action_count().to_double(),
    )
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/dashboard
  if is_get && path == "/api/dashboard" {
    drain_body(body_reader)
    let reports = self.store.build_reports() catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let recent_events = self.store.list_events(limit=12) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let pending_adj = self.store.list_adjustments(status="pending_approval") catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let open_fraud = self.store.list_fraud_flags(status="open") catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["reports"] = reports
    m["recentEvents"] = Json::array(recent_events.map(fn(x) { x.to_json() }))
    m["pendingAdjustments"] = Json::array(pending_adj.map(fn(x) { x.to_json() }))
    m["openFraudFlags"] = Json::array(open_fraud.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/reports
  if is_get && path == "/api/reports" {
    drain_body(body_reader)
    let as_of = query.get("asOfDate").unwrap_or("")
    let store_f = query.get("store").unwrap_or("")
    let rep = self.store.build_reports(as_of_date=as_of, store_filter=store_f) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, rep)
    return
  }

  // GET /api/members (strictly authorized filter fields, NO global search:)
  if is_get && path == "/api/members" {
    drain_body(body_reader)
    let member_no = query.get("memberNo").unwrap_or("")
    let phone_last4 = query.get("phoneLast4").unwrap_or("")
    let tier = query.get("tier").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let store_f = query.get("store").unwrap_or("")
    let date_from = query.get("dateFrom").unwrap_or("")
    let date_to = query.get("dateTo").unwrap_or("")
    let page = @string.parse_int(query.get("page").unwrap_or("1")) catch {
      _ => 1
    }
    let page_size = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch {
      _ => 50
    }
    let (items, total) = self.store.list_members(
      member_no~,
      phone_last4~,
      tier~,
      status~,
      store=store_f,
      date_from~,
      date_to~,
      page~,
      page_size~,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(
      items.map(fn(x) { x.to_json(unmasked=user.can_export_unmasked) }),
    )
    m["total"] = Json::number(total.to_double())
    m["page"] = Json::number(page.to_double())
    m["pageSize"] = Json::number(page_size.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/members
  if is_post && path == "/api/members" {
    let (raw, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let phash = payload_sha256(raw)
    let replay = self.store.check_idempotency(idem_key, "POST:/api/members", phash) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    if replay is Some((st, resp_raw)) {
      @plugin_kit.send_text(
        conn,
        st,
        resp_raw,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let created = self.store.create_member(
      member_no=json_str(body, "memberNo", ""),
      json_str(body, "displayName", ""),
      phone=json_str(body, "phone", ""),
      email=json_str(body, "email", ""),
      tier_code=json_str(body, "tierCode", "bronze"),
      store_scope=json_str(body, "storeScope", "天河万象城旗舰店"),
      channel_scope=json_str(body, "channelScope", "门店POS"),
      opening_points=json_i64(body, "openingPoints", 0L),
      consent_loyalty=json_bool(body, "consentLoyalty", true),
      consent_marketing=json_bool(body, "consentMarketing", true),
      consent_analytics=json_bool(body, "consentAnalytics", true),
      external_source_system=json_str(body, "externalSourceSystem", ""),
      external_source_id=json_str(body, "externalSourceId", ""),
      external_source_version=json_str(body, "externalSourceVersion", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let j = created.to_json(unmasked=user.can_export_unmasked)
    self.store.save_idempotency(
      idem_key,
      "POST:/api/members",
      phash,
      201,
      j.stringify(),
    ) catch {
      _ => ()
    }
    @plugin_kit.send_json(conn, 201, j)
    return
  }

  // /api/members/{id}...
  if segs.length() >= 3 && segs[0] == "api" && segs[1] == "members" {
    let mid = segs[2]
    if is_get && segs.length() == 3 {
      drain_body(body_reader)
      let detail = self.build_member_detail_json(user, mid) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, detail)
      return
    }
    if is_post && segs.length() == 4 && segs[3] == "consents" {
      let (_, body) = read_raw_body_and_json(body_reader) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      require_ops(user) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let (mem, rec) = self.store.update_consent(
        mid,
        json_str(body, "consentType", "marketing"),
        json_str(body, "status", "withdrawn"),
        json_str(body, "channel", "工作台"),
        json_str(body, "sourceNote", ""),
        user,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let m : Map[String, Json] = Map([])
      m["member"] = mem.to_json(unmasked=user.can_export_unmasked)
      m["consent"] = rec.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if is_post && segs.length() == 4 && segs[3] == "tier-recompute" {
      drain_body(body_reader)
      require_ops(user) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let updated = self.store.recompute_member_tier(mid, user) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(
        conn,
        200,
        updated.to_json(unmasked=user.can_export_unmasked),
      )
      return
    }
  }

  // POST /api/events/earn-preview (read-only / AI-safe)
  if is_post && path == "/api/events/earn-preview" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let res = self.store.preview_earn(
      json_str(body, "memberId", ""),
      json_i64(body, "orderAmountCents", 0L),
      points_override=json_i64(body, "pointsOverride", 0L),
      store_scope=json_str(body, "storeScope", ""),
      channel_scope=json_str(body, "channelScope", ""),
      rule_id=json_str(body, "ruleId", ""),
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // POST /api/events/earn
  if is_post && path == "/api/events/earn" {
    let (raw, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let phash = payload_sha256(raw)
    let replay = self.store.check_idempotency(idem_key, "POST:/api/events/earn", phash) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    if replay is Some((st, resp_raw)) {
      @plugin_kit.send_text(
        conn,
        st,
        resp_raw,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let (ledger, bal, replayed) = self.store.post_earn_event(
      json_str(body, "memberId", ""),
      json_str(body, "sourceSystem", "pos"),
      json_str(body, "sourceId", ""),
      json_str(body, "version", "1"),
      json_i64(body, "orderAmountCents", 0L),
      points_override=json_i64(body, "pointsOverride", 0L),
      store_scope=json_str(body, "storeScope", ""),
      channel_scope=json_str(body, "channelScope", ""),
      rule_id=json_str(body, "ruleId", ""),
      reason=json_str(body, "reason", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["ledger"] = ledger.to_json()
    m["balance"] = bal.to_json()
    m["replayed"] = Json::boolean(replayed)
    let j = Json::object(m)
    self.store.save_idempotency(
      idem_key,
      "POST:/api/events/earn",
      phash,
      200,
      j.stringify(),
    ) catch {
      _ => ()
    }
    @plugin_kit.send_json(conn, 200, j)
    return
  }

  // POST /api/events/reverse
  if is_post && path == "/api/events/reverse" {
    let (raw, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let phash = payload_sha256(raw)
    let replay = self.store.check_idempotency(
      idem_key,
      "POST:/api/events/reverse",
      phash,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    if replay is Some((st, resp_raw)) {
      @plugin_kit.send_text(
        conn,
        st,
        resp_raw,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let (ledger, bal, replayed) = self.store.post_reverse_event(
      json_str(body, "memberId", ""),
      json_str(body, "sourceSystem", "pos"),
      json_str(body, "sourceId", ""),
      json_str(body, "version", "refund-1"),
      original_ledger_id=json_str(body, "originalLedgerId", ""),
      points_to_reverse=json_i64(body, "pointsToReverse", 0L),
      json_str(body, "reason", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["ledger"] = ledger.to_json()
    m["balance"] = bal.to_json()
    m["replayed"] = Json::boolean(replayed)
    let j = Json::object(m)
    self.store.save_idempotency(
      idem_key,
      "POST:/api/events/reverse",
      phash,
      200,
      j.stringify(),
    ) catch {
      _ => ()
    }
    @plugin_kit.send_json(conn, 200, j)
    return
  }

  // GET /api/accounts/{id}/ledger
  if is_get && segs.length() == 4 && segs[0] == "api" && segs[1] == "accounts" &&
    segs[3] == "ledger" {
    drain_body(body_reader)
    let acc_id = segs[2]
    let mem = self.store.get_member(acc_id) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let bal = self.store.get_balance(mem.id) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let entry_type = query.get("entryType").unwrap_or("")
    let date_from = query.get("dateFrom").unwrap_or("")
    let date_to = query.get("dateTo").unwrap_or("")
    let page = @string.parse_int(query.get("page").unwrap_or("1")) catch {
      _ => 1
    }
    let page_size = @string.parse_int(query.get("pageSize").unwrap_or("50")) catch {
      _ => 50
    }
    let (items, total) = self.store.list_ledger(
      member_id_or_no=mem.id,
      entry_type~,
      date_from~,
      date_to~,
      page~,
      page_size~,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["member"] = mem.to_json(unmasked=user.can_export_unmasked)
    m["balance"] = bal.to_json()
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    m["total"] = Json::number(total.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/redemptions/preview (read-only / AI-safe)
  if is_post && path == "/api/redemptions/preview" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let res = self.store.preview_redemption(
      json_str(body, "memberId", ""),
      json_str(body, "couponId", ""),
      quantity=json_int(body, "quantity", 1),
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, res)
    return
  }

  // GET /api/redemptions
  if is_get && path == "/api/redemptions" {
    drain_body(body_reader)
    let mid = query.get("memberId").unwrap_or("")
    let items = self.store.list_redemptions(member_id=mid) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/redemptions (atomic points + stock transaction)
  if is_post && path == "/api/redemptions" {
    let (raw, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let phash = payload_sha256(raw)
    let replay = self.store.check_idempotency(
      idem_key,
      "POST:/api/redemptions",
      phash,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    if replay is Some((st, resp_raw)) {
      @plugin_kit.send_text(
        conn,
        st,
        resp_raw,
        content_type="application/json; charset=utf-8",
      )
      return
    }
    let (red, bal, cpn) = self.store.create_redemption(
      json_str(body, "memberId", ""),
      json_str(body, "couponId", ""),
      json_int(body, "quantity", 1),
      idem_key,
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["redemption"] = red.to_json()
    m["balance"] = bal.to_json()
    m["coupon"] = cpn.to_json()
    let j = Json::object(m)
    self.store.save_idempotency(
      idem_key,
      "POST:/api/redemptions",
      phash,
      201,
      j.stringify(),
    ) catch {
      _ => ()
    }
    @plugin_kit.send_json(conn, 201, j)
    return
  }

  // GET /api/coupons
  if is_get && path == "/api/coupons" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let items = self.store.list_coupons(status=st) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/coupons
  if is_post && path == "/api/coupons" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let cpn = self.store.create_coupon(
      json_str(body, "couponCode", ""),
      json_str(body, "title", ""),
      json_str(body, "description", ""),
      json_i64(body, "pointsCost", 1000L),
      json_i64(body, "discountValueCents", 0L),
      json_i64(body, "minSpendCents", 0L),
      json_int(body, "totalStock", 100),
      json_int(body, "perMemberLimit", 2),
      json_str(body, "validFrom", ""),
      json_str(body, "expiresAt", ""),
      json_str(body, "channelScope", "全渠道"),
      json_str(body, "storeScope", "全门店"),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 201, cpn.to_json())
    return
  }

  // POST /api/coupons/{id}/revoke
  if is_post && segs.length() == 4 && segs[0] == "api" && segs[1] == "coupons" &&
    segs[3] == "revoke" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_approver(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let cpn = self.store.revoke_coupon(
      segs[2],
      json_str(body, "reason", ""),
      json_str(body, "approverName", user.nickname),
      redemption_id=json_str(body, "redemptionId", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, cpn.to_json())
    return
  }

  // GET /api/adjustments
  if is_get && path == "/api/adjustments" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let items = self.store.list_adjustments(status=st) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/adjustments (always pending_approval; NEVER mutates balance)
  if is_post && path == "/api/adjustments" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let adj = self.store.create_adjustment(
      json_str(body, "memberId", ""),
      json_i64(body, "pointsDelta", 0L),
      json_str(body, "reason", ""),
      json_str(body, "sourceRef", ""),
      json_int(body, "approverUserid", 0),
      json_str(body, "approverName", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 201, adj.to_json())
    return
  }

  // POST /api/adjustments/{id}/approve or /reject
  if is_post && segs.length() == 4 && segs[0] == "api" &&
    segs[1] == "adjustments" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_approver(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    if segs[3] == "approve" {
      let (adj, bal) = self.store.approve_adjustment(
        segs[2],
        json_str(body, "reviewNote", "审批通过"),
        user,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      let m : Map[String, Json] = Map([])
      m["adjustment"] = adj.to_json()
      m["balance"] = bal.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(m))
      return
    }
    if segs[3] == "reject" {
      let adj = self.store.reject_adjustment(
        segs[2],
        json_str(body, "reviewNote", "不符合补偿条件"),
        user,
      ) catch {
        e => {
          send_err(conn, e)
          return
        }
      }
      @plugin_kit.send_json(conn, 200, adj.to_json())
      return
    }
  }

  // GET /api/fraud-flags
  if is_get && path == "/api/fraud-flags" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let mid = query.get("memberId").unwrap_or("")
    let items = self.store.list_fraud_flags(member_id=mid, status=st) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/fraud-flags
  if is_post && path == "/api/fraud-flags" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let (flag, mem) = self.store.create_fraud_flag(
      json_str(body, "memberId", ""),
      json_str(body, "severity", "high"),
      json_str(body, "ruleTriggered", ""),
      json_str(body, "description", ""),
      json_bool(body, "freezeAccount", true),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["fraudFlag"] = flag.to_json()
    m["member"] = mem.to_json(unmasked=user.can_export_unmasked)
    @plugin_kit.send_json(conn, 201, Json::object(m))
    return
  }

  // POST /api/fraud-flags/{id}/resolve
  if is_post && segs.length() == 4 && segs[0] == "api" &&
    segs[1] == "fraud-flags" && segs[3] == "resolve" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_approver(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let (flag, mem) = self.store.resolve_fraud_flag(
      segs[2],
      json_str(body, "resolution", "cleared"),
      json_str(body, "reviewNote", ""),
      json_bool(body, "unfreezeMember", true),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["fraudFlag"] = flag.to_json()
    m["member"] = mem.to_json(unmasked=user.can_export_unmasked)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET /api/rules
  if is_get && path == "/api/rules" {
    drain_body(body_reader)
    let tiers = self.store.list_tier_rules() catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let points = self.store.list_point_rules() catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let benefits = self.store.list_benefits() catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["tierRules"] = Json::array(tiers.map(fn(x) { x.to_json() }))
    m["pointRules"] = Json::array(points.map(fn(x) { x.to_json() }))
    m["benefits"] = Json::array(benefits.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/point-rules
  if is_post && path == "/api/point-rules" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_admin(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let rule = self.store.create_point_rule(
      json_str(body, "ruleCode", ""),
      json_str(body, "name", ""),
      json_str(body, "ruleType", "earn"),
      json_str(body, "channelScope", "全渠道"),
      json_str(body, "storeScope", "全门店"),
      json_int(body, "earnRateBps", 10000),
      json_str(body, "roundingMode", "floor"),
      json_i64(body, "dailyCapPoints", 5000L),
      json_i64(body, "orderCapPoints", 2000L),
      json_int(body, "expiryDays", 365),
      json_int(body, "stackPriority", 10),
      json_bool(body, "allowStack", false),
      json_str(body, "effectiveFrom", ""),
      json_str(body, "effectiveTo", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 201, rule.to_json())
    return
  }

  // POST /api/point-rules/{id}/publish
  if is_post && segs.length() == 4 && segs[0] == "api" &&
    segs[1] == "point-rules" && segs[3] == "publish" {
    drain_body(body_reader)
    require_admin(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let pub_rule = self.store.publish_point_rule(segs[2], user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, pub_rule.to_json())
    return
  }

  // POST /api/tier-rules/{id}/publish
  if is_post && segs.length() == 4 && segs[0] == "api" &&
    segs[1] == "tier-rules" && segs[3] == "publish" {
    drain_body(body_reader)
    require_admin(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let pub_rule = self.store.publish_tier_rule(segs[2], user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, pub_rule.to_json())
    return
  }

  // POST /api/jobs/expire-points (idempotent nightly expiry)
  if is_post && path == "/api/jobs/expire-points" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_approver(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let run = self.store.run_expiry_job(
      json_str(body, "cutoffDate", ""),
      json_str(body, "runKey", ""),
      user,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, run.to_json())
    return
  }

  // GET /api/export/members.csv (formula-safe + fixed timezone/caliber header)
  if is_get && path == "/api/export/members.csv" {
    drain_body(body_reader)
    let member_no = query.get("memberNo").unwrap_or("")
    let phone_last4 = query.get("phoneLast4").unwrap_or("")
    let tier = query.get("tier").unwrap_or("")
    let status = query.get("status").unwrap_or("")
    let store_f = query.get("store").unwrap_or("")
    let (items, _) = self.store.list_members(
      member_no~,
      phone_last4~,
      tier~,
      status~,
      store=store_f,
      page=1,
      page_size=200,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let buf = StringBuilder()
    buf.write_string("\u{FEFF}")
    buf.write_string(
      "# 口径: 当前筛选会员快照 | 统计日: \{today_utc_ymd()} | 时区: \{DEFAULT_TIMEZONE} | 脱敏模式: " +
      (if user.can_export_unmasked { "授权完整" } else { "标准脱敏" }) + "\n",
    )
    buf.write_string(
      "会员号,姓名,手机号,等级,门店范围,状态,可用积分,30日内到期,积分同意,营销同意,周期起止\n",
    )
    for m in items {
      let phone_col = if user.can_export_unmasked && m.consent_loyalty &&
        m.phone_raw != "" {
        m.phone_raw
      } else {
        m.phone_masked
      }
      let name_col = if !m.consent_loyalty && !user.can_export_unmasked {
        mask_name(m.display_name)
      } else {
        m.display_name
      }
      let row = [
        csv_safe_cell(m.member_no),
        csv_safe_cell(name_col),
        csv_safe_cell(phone_col),
        csv_safe_cell(m.tier_name),
        csv_safe_cell(m.store_scope),
        csv_safe_cell(m.status),
        m.closing_points.to_string(),
        m.expiring_30d_points.to_string(),
        if m.consent_loyalty { "是" } else { "已撤回" },
        if m.consent_marketing { "是" } else { "已撤回" },
        csv_safe_cell("\{m.tier_cycle_start}~\{m.tier_cycle_end}"),
      ]
      buf.write_string(row.join(",") + "\n")
    }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "loyalty-members-\{today_utc_ymd()}.csv",
    )
    @plugin_kit.send_text(
      conn,
      200,
      buf.to_string(),
      content_type="text/csv; charset=utf-8",
      extra_headers=hdrs,
    )
    return
  }

  // GET /api/export/ledger.csv
  if is_get && path == "/api/export/ledger.csv" {
    drain_body(body_reader)
    let mid = query.get("memberId").unwrap_or("")
    let entry_type = query.get("entryType").unwrap_or("")
    let (items, _) = self.store.list_ledger(
      member_id_or_no=mid,
      entry_type~,
      page=1,
      page_size=200,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let buf = StringBuilder()
    buf.write_string("\u{FEFF}")
    buf.write_string(
      "# 口径: 不可变积分流水 | 统计日: \{today_utc_ymd()} | 时区: \{DEFAULT_TIMEZONE} | 币种: \{DEFAULT_CURRENCY}\n",
    )
    buf.write_string(
      "流水ID,会员号,类型,积分变动,变动后余额,规则版本,来源系统,外部单号,来源版本,到期日,门店,原因,时间\n",
    )
    for l in items {
      let row = [
        csv_safe_cell(l.id),
        csv_safe_cell(l.member_no),
        csv_safe_cell(l.entry_type),
        l.points_delta.to_string(),
        l.balance_after.to_string(),
        "v\{l.rule_version}",
        csv_safe_cell(l.source_system),
        csv_safe_cell(l.source_id),
        csv_safe_cell(l.source_version),
        csv_safe_cell(l.expires_at),
        csv_safe_cell(l.store_scope),
        csv_safe_cell(l.reason),
        csv_safe_cell(l.created_at),
      ]
      buf.write_string(row.join(",") + "\n")
    }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment",
      "loyalty-ledger-\{today_utc_ymd()}.csv",
    )
    @plugin_kit.send_text(
      conn,
      200,
      buf.to_string(),
      content_type="text/csv; charset=utf-8",
      extra_headers=hdrs,
    )
    return
  }

  // POST /api/import/members-preview
  if is_post && path == "/api/import/members-preview" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let (rows, valid_cnt, err_cnt) = self.store.preview_csv_members(
      json_str(body, "csv", ""),
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["rows"] = Json::array(rows)
    m["validCount"] = Json::number(valid_cnt.to_double())
    m["errorCount"] = Json::number(err_cnt.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/import/members
  if is_post && path == "/api/import/members" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let (rows, _, _) = self.store.preview_csv_members(json_str(body, "csv", "")) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let mut imported = 0
    let mut skipped = 0
    for r in rows {
      if r is Object(rm) && json_bool(rm, "valid", false) {
        let _ = self.store.create_member(
          member_no=json_str(rm, "memberNo", ""),
          json_str(rm, "displayName", ""),
          phone=json_str(rm, "rawPhone", ""),
          tier_code=json_str(rm, "tierCode", "bronze"),
          store_scope=json_str(rm, "storeScope", "天河万象城旗舰店"),
          opening_points=json_i64(rm, "openingPoints", 0L),
          external_source_system="csv_import",
          external_source_id=json_str(rm, "memberNo", ""),
          external_source_version="1",
          user,
        ) catch {
          _ => {
            skipped = skipped + 1
            continue
          }
        }
        imported = imported + 1
      } else {
        skipped = skipped + 1
      }
    }
    let m : Map[String, Json] = Map([])
    m["imported"] = Json::number(imported.to_double())
    m["skipped"] = Json::number(skipped.to_double())
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/attachments
  if is_post && path == "/api/attachments" {
    let att = self.handle_attachment_upload(user, headers, body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 201, att.to_json())
    return
  }

  // GET /api/attachments/{id}/download (re-authenticated)
  if is_get && segs.length() == 4 && segs[0] == "api" &&
    segs[1] == "attachments" && segs[3] == "download" {
    drain_body(body_reader)
    let att = self.store.get_attachment(segs[2]) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let full_path = "\{self.config.uploads_dir}/\{att.file_key}"
    let data = @fs.read_file(full_path).binary() catch {
      _ => {
        send_err(conn, @plugin_kit.NotFound("附件文件已丢失"))
        return
      }
    }
    let disp = if @plugin_kit.is_safe_inline_mime(att.mime_type) {
      "inline"
    } else {
      "attachment"
    }
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      disp,
      att.filename,
    )
    hdrs[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
    @plugin_kit.send_bytes(
      conn,
      200,
      data,
      content_type=att.mime_type,
      extra_headers=hdrs,
    )
    return
  }

  // GET /api/outbox
  if is_get && path == "/api/outbox" {
    drain_body(body_reader)
    let st = query.get("status").unwrap_or("")
    let items = self.store.list_outbox(status_filter=st, limit=60) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // POST /api/outbox/{id}/retry
  if is_post && segs.length() == 4 && segs[0] == "api" && segs[1] == "outbox" &&
    segs[3] == "retry" {
    drain_body(body_reader)
    require_ops(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let item = self.store.retry_outbox(segs[2]) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 200, item.to_json())
    return
  }

  // GET /api/events
  if is_get && path == "/api/events" {
    drain_body(body_reader)
    let mid = query.get("memberId").unwrap_or("")
    let items = self.store.list_events(member_id=mid, limit=80) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET / POST / DELETE /api/views
  if is_get && path == "/api/views" {
    drain_body(body_reader)
    let items = self.store.list_saved_views(user.userid) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if is_post && path == "/api/views" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let filters_raw = match body.get("filters") {
      Some(v) => v.stringify()
      None => json_str(body, "filtersJson", "{}")
    }
    let view = self.store.create_saved_view(
      user.userid,
      json_str(body, "name", ""),
      filters_raw,
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 201, view.to_json())
    return
  }
  if is_delete && segs.length() == 3 && segs[0] == "api" && segs[1] == "views" {
    drain_body(body_reader)
    self.store.delete_saved_view(segs[2], user.userid) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }

  // GET / POST /api/settings/roles
  if is_get && path == "/api/settings/roles" {
    drain_body(body_reader)
    require_admin(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let items = self.store.list_role_bindings()
    let m : Map[String, Json] = Map([])
    m["items"] = Json::array(items.map(fn(x) { x.to_json() }))
    @plugin_kit.send_json(conn, 200, Json::object(m))
    return
  }
  if is_post && path == "/api/settings/roles" {
    let (_, body) = read_raw_body_and_json(body_reader) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    require_admin(user) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    let rb = self.store.upsert_role_binding(
      json_int(body, "userid", 0),
      json_str(body, "nickname", ""),
      json_str(body, "role", "ops"),
      json_str(body, "storeScope", "全门店"),
      json_bool(body, "canExportUnmasked", false),
    ) catch {
      e => {
        send_err(conn, e)
        return
      }
    }
    @plugin_kit.send_json(conn, 201, rb.to_json())
    return
  }

  drain_body(body_reader)
  send_err(conn, @plugin_kit.NotFound("未找到对应的接口路由: \{path}"))
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let path = "/" + @plugin_kit.strip_app_prefix("/apps/loyalty", raw_path)
  if req.meth == @http.Options {
    drain_body(body_reader)
    let hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Methods")] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    hdrs[@http.CaseInsensitiveString("Access-Control-Allow-Headers")] = "Authorization, Content-Type, Idempotency-Key"
    @plugin_kit.send_text(conn, 204, "", extra_headers=hdrs)
    return
  }
  if path == "/api" || path.has_prefix("/api/") {
    self.handle_api(req.meth, path, query, req.headers, body_reader, conn)
    return
  }
  if path.has_prefix("/downloads/") {
    drain_body(body_reader)
    let token = path[11:].to_owned()
    self.downloads.serve(token, conn, is_head=req.meth == @http.Head)
    return
  }
  drain_body(body_reader)
  @plugin_kit.serve_static_with_headers(
    self.config.static_dir,
    "/apps/loyalty",
    raw_path,
    req.meth == @http.Head,
    req.headers,
    conn,
  )
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body, conn) => self.handle_request(req, body, conn))
}
