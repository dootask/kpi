///|
/// Shared application state and HTTP router for the Procurement MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_user_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : ((String?) -> Array[DepartmentLite])?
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
    user_cache: Map([]),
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
pub fn AppState::set_notify_user_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_user_hook = hook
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
async fn read_optional_json_object(
  body_reader : &@io.Reader,
  max_bytes~ : Int = 4 * 1024 * 1024,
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
  let is_buyer = u.is_admin || self.config.buyer_user_ids.contains(u.userid)
  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  self.user_cache[u.userid] = {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
  }
  {
    userid: u.userid,
    nickname: resolved_nick,
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    is_buyer,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/procurement/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/procurement/api/") {
    return pathname[17:].to_owned()
  }
  pathname
}

///|
fn is_image_upload(ext : String, mime : String) -> Bool {
  match ext.to_lower() {
    ".jpg" | ".jpeg" | ".png" | ".webp" => true
    _ =>
      match mime {
        "image/jpeg" | "image/png" | "image/webp" => true
        _ => false
      }
  }
}

///|
fn header_content_type(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers
  .get(@http.CaseInsensitiveString("content-type"))
  .unwrap_or("")
}

///|
fn pr_status_counts(prs : Array[PurchaseRequest]) -> Json {
  let mut draft = 0
  let mut pending = 0
  let mut comparing = 0
  let mut ordered = 0
  let mut rejected = 0
  for p in prs {
    match p.status {
      "draft" => draft = draft + 1
      "pending_approval" => pending = pending + 1
      "comparing" => comparing = comparing + 1
      "ordered" => ordered = ordered + 1
      "rejected" => rejected = rejected + 1
      _ => ()
    }
  }
  let obj : Map[String, Json] = Map([])
  obj["all"] = Json::number(prs.length().to_double())
  obj["draft"] = Json::number(draft.to_double())
  obj["pending_approval"] = Json::number(pending.to_double())
  obj["comparing"] = Json::number(comparing.to_double())
  obj["ordered"] = Json::number(ordered.to_double())
  obj["rejected"] = Json::number(rejected.to_double())
  Json::object(obj)
}

///|
fn po_status_counts(pos : Array[PurchaseOrder]) -> Json {
  let mut pending_confirm = 0
  let mut ordered = 0
  let mut partial_received = 0
  let mut completed = 0
  let mut cancelled = 0
  for po in pos {
    match po.status {
      "pending_confirm" => pending_confirm = pending_confirm + 1
      "ordered" => ordered = ordered + 1
      "partial_received" => partial_received = partial_received + 1
      "completed" => completed = completed + 1
      "cancelled" => cancelled = cancelled + 1
      _ => ()
    }
  }
  let obj : Map[String, Json] = Map([])
  obj["all"] = Json::number(pos.length().to_double())
  obj["pending_confirm"] = Json::number(pending_confirm.to_double())
  obj["ordered"] = Json::number(ordered.to_double())
  obj["partial_received"] = Json::number(partial_received.to_double())
  obj["completed"] = Json::number(completed.to_double())
  obj["cancelled"] = Json::number(cancelled.to_double())
  Json::object(obj)
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_path, query) = @plugin_kit.parse_target(req.path)
  let pathname = normalize_api_pathname(raw_path)
  let method_str = match req.meth {
    Get => "GET"
    Head => "HEAD"
    Post => "POST"
    Put => "PUT"
    Delete => "DELETE"
    Patch => "PATCH"
    Options => "OPTIONS"
    _ => "OTHER"
  }

  // CORS preflight
  if method_str == "OPTIONS" {
    drain_body(body_reader)
    @plugin_kit.send_bytes(conn, 204, b"")
    return
  }

  // Public health check
  if (method_str == "GET" || method_str == "HEAD") && pathname == "/api/health" {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("procurement")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Public short-link download (/api/dl/:token)
  if (method_str == "GET" || method_str == "HEAD") &&
    pathname.has_prefix("/api/dl/") {
    drain_body(body_reader)
    let token = pathname[8:].to_owned()
    self.downloads.serve(token, conn, consume=false, is_head=method_str == "HEAD")
    return
  }

  // Static SPA fallback for non-API paths
  if !pathname.has_prefix("/api") {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/procurement",
      raw_path,
      method_str == "HEAD",
      req.headers,
      conn,
    )
    return
  }

  // Authenticated API routes
  try {
    let user = self.authenticate_request(req.headers)
    self.dispatch_api(method_str, pathname, query, req.headers, body_reader, conn, user)
  } catch {
    e => {
      drain_body(body_reader)
      send_err(conn, @plugin_kit.to_api_fail(e))
    }
  }
}

///|
async fn AppState::dispatch_api(
  self : AppState,
  method_str : String,
  pathname : String,
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
  user : AuthUser,
) -> Unit {
  let segs = @plugin_kit.split_path_segments(pathname)
  // segs[0] == "api"
  if segs.length() < 2 || segs[0] != "api" {
    drain_body(body_reader)
    raise @plugin_kit.NotFound("接口不存在")
  }

  match (method_str, segs.length(), segs[1]) {
    // GET /api/me
    ("GET", 2, "me") => {
      drain_body(body_reader)
      let kpi = self.store.get_dashboard_kpi()
      let obj : Map[String, Json] = Map([])
      obj["userid"] = Json::number(user.userid.to_double())
      obj["nickname"] = Json::string(user.nickname)
      obj["email"] = Json::string(user.email)
      obj["avatar"] = Json::string(user.avatar)
      obj["isAdmin"] = Json::boolean(user.is_admin)
      obj["isBuyer"] = Json::boolean(user.is_buyer)
      obj["version"] = Json::string(self.config.version)
      obj["badgeCount"] = Json::number(
        (kpi.pending_pr_count + kpi.overdue_ap_count).to_double(),
      )
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (跨应用联邦搜索协议)
    ("GET", 2, "unified-search") => {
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
      let lang_header = headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let (entries, has_more, next_cursor) = self.store.unified_search(
        user, raw_term, limit, offset, is_en,
      )
      let res : Map[String, Json] = Map([])
      res["entries"] = Json::array(entries)
      res["isPaginated"] = Json::boolean(has_more)
      res["cursor"] = match next_cursor {
        Some(c) => Json::string(c)
        None => Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
    }

    // GET /api/departments
    ("GET", 2, "departments") => {
      drain_body(body_reader)
      let depts = self.fetch_departments(Some(user.token))
      let obj : Map[String, Json] = Map([])
      obj["departments"] = Json::array(depts.map(fn(d) { d.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/dashboard
    ("GET", 2, "dashboard") => {
      drain_body(body_reader)
      let kpi = self.store.get_dashboard_kpi()
      let obj : Map[String, Json] = Map([])
      obj["kpi"] = kpi.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/analytics
    ("GET", 2, "analytics") => {
      drain_body(body_reader)
      let analytics = self.store.get_procurement_analytics()
      let obj : Map[String, Json] = Map([])
      obj["analytics"] = analytics.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/catalog
    ("GET", 2, "catalog") => {
      drain_body(body_reader)
      let all = self.store.list_catalog_items()
      let filtered = self.store.list_catalog_items(
        category=query.get("category").unwrap_or("all"),
        status=query.get("status").unwrap_or("all"),
        supplier_id=query.get("supplierId").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let mut active_cnt = 0
      let cats : Array[String] = []
      let mut sum_price = 0.0
      for it in all {
        if it.status == "active" {
          active_cnt = active_cnt + 1
          sum_price = sum_price + it.agreement_price
        }
        if !cats.contains(it.category) {
          cats.push(it.category)
        }
      }
      let summary : Map[String, Json] = Map([])
      summary["totalCount"] = Json::number(all.length().to_double())
      summary["activeCount"] = Json::number(active_cnt.to_double())
      summary["categoryCount"] = Json::number(cats.length().to_double())
      summary["avgAgreementPrice"] = Json::number(
        if active_cnt > 0 { round2(sum_price / active_cnt.to_double()) } else { 0.0 },
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(it) { it.to_json() }))
      obj["summary"] = Json::object(summary)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/catalog
    ("POST", 2, "catalog") => {
      let body = read_optional_json_object(body_reader)
      let created = self.store.create_catalog_item(body, user.userid)
      let obj : Map[String, Json] = Map([])
      obj["item"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // PUT /api/catalog/:id
    ("PUT", 3, "catalog") => {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_catalog_item(segs[2], body)
      let obj : Map[String, Json] = Map([])
      obj["item"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // DELETE /api/catalog/:id
    ("DELETE", 3, "catalog") => {
      drain_body(body_reader)
      self.store.delete_catalog_item(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/approval-tiers
    ("GET", 2, "approval-tiers") => {
      drain_body(body_reader)
      let tiers = self.store.list_approval_tiers()
      let obj : Map[String, Json] = Map([])
      obj["tiers"] = Json::array(tiers.map(fn(t) { t.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // PUT /api/approval-tiers
    ("PUT", 2, "approval-tiers") => {
      let body = read_optional_json_object(body_reader)
      let tiers = self.store.save_approval_tiers(body)
      let obj : Map[String, Json] = Map([])
      obj["tiers"] = Json::array(tiers.map(fn(t) { t.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/rma
    ("GET", 2, "rma") => {
      drain_body(body_reader)
      let all = self.store.list_rma_records()
      let filtered = self.store.list_rma_records(
        po_id=query.get("poId").unwrap_or(""),
        status=query.get("status").unwrap_or("all"),
        rma_type=query.get("rmaType").unwrap_or("all"),
        supplier_id=query.get("supplierId").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let mut open_cnt = 0
      let mut confirmed_cnt = 0
      let mut completed_cnt = 0
      let mut total_ded = 0.0
      for r in all {
        match r.status {
          "open" => open_cnt = open_cnt + 1
          "confirmed" => {
            confirmed_cnt = confirmed_cnt + 1
            if r.rma_type != "replacement" {
              total_ded = total_ded + r.deduction_amount
            }
          }
          "completed" => {
            completed_cnt = completed_cnt + 1
            if r.rma_type != "replacement" {
              total_ded = total_ded + r.deduction_amount
            }
          }
          _ => ()
        }
      }
      let summary : Map[String, Json] = Map([])
      summary["totalCount"] = Json::number(all.length().to_double())
      summary["openCount"] = Json::number(open_cnt.to_double())
      summary["confirmedCount"] = Json::number(confirmed_cnt.to_double())
      summary["completedCount"] = Json::number(completed_cnt.to_double())
      summary["totalDeductionAmount"] = Json::number(round2(total_ded))
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(r) { r.to_json() }))
      obj["summary"] = Json::object(summary)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/rma/:id/action
    ("POST", 4, "rma") if segs[3] == "action" => {
      let body = read_optional_json_object(body_reader)
      let action = json_str(body, "action", "")
      let updated = self.store.transition_rma_record(segs[2], action, user)
      let payable = self.store.get_payable_by_po(updated.po_id)
      let obj : Map[String, Json] = Map([])
      obj["rma"] = updated.to_json()
      match payable {
        Some(ap) => obj["payable"] = ap.to_json()
        None => obj["payable"] = Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/invoices
    ("GET", 2, "invoices") => {
      drain_body(body_reader)
      let all = self.store.list_purchase_invoices()
      let filtered = self.store.list_purchase_invoices(
        po_id=query.get("poId").unwrap_or(""),
        supplier_id=query.get("supplierId").unwrap_or("all"),
        invoice_type=query.get("invoiceType").unwrap_or("all"),
        verify_status=query.get("verifyStatus").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let mut total_excl = 0.0
      let mut total_tax = 0.0
      let mut total_amt = 0.0
      for inv in all {
        total_excl = total_excl + inv.amount_excl_tax
        total_tax = total_tax + inv.tax_amount
        total_amt = total_amt + inv.total_amount
      }
      let analytics = self.store.get_procurement_analytics()
      let summary : Map[String, Json] = Map([])
      summary["totalCount"] = Json::number(all.length().to_double())
      summary["totalExclTax"] = Json::number(round2(total_excl))
      summary["totalTax"] = Json::number(round2(total_tax))
      summary["totalAmount"] = Json::number(round2(total_amt))
      summary["pendingInvoiceTotal"] = Json::number(
        round2(analytics.total_pending_invoice_amount),
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(i) { i.to_json() }))
      obj["summary"] = Json::object(summary)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // DELETE /api/invoices/:id
    ("DELETE", 3, "invoices") => {
      drain_body(body_reader)
      self.store.delete_purchase_invoice(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/price-history
    ("GET", 2, "price-history") => {
      drain_body(body_reader)
      let kw = query.get("keyword").unwrap_or("")
      let items = self.store.list_price_history(keyword=kw)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(h) { h.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/requests
    ("GET", 2, "requests") => {
      drain_body(body_reader)
      let all = self.store.list_purchase_requests()
      let filtered = self.store.list_purchase_requests(
        status=query.get("status").unwrap_or("all"),
        urgency=query.get("urgency").unwrap_or("all"),
        department=query.get("department").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let depts : Array[String] = []
      for pr in all {
        if pr.department != "" && !depts.contains(pr.department) {
          depts.push(pr.department)
        }
      }
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(p) { p.to_json() }))
      obj["counts"] = pr_status_counts(all)
      obj["departments"] = Json::array(depts.map(Json::string))
      obj["kpi"] = self.store.get_dashboard_kpi().to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/requests
    ("POST", 2, "requests") => {
      let body = read_optional_json_object(body_reader)
      let created = self.store.create_purchase_request(body, user)
      if created.status == "pending_approval" && created.approver_id > 0 {
        let q : Map[String, String] = Map([])
        q["tab"] = "requests"
        q["requestId"] = created.id
        let card = build_open_procurement_card(q, "查看请购单", app_id=self.config.app_id)
        let msg = "**【新请购单待审批】**\n\n- 单号：\{created.pr_no}\n- 标题：\{created.title}\n- 部门：\{created.department}\n- 预估金额：¥\{round2(created.estimated_total)}\n\n\{card}"
        let _ = self.notify_user(created.approver_id, msg, operator_token=Some(user.token))
      }
      let obj : Map[String, Json] = Map([])
      obj["request"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/requests/:id
    ("GET", 3, "requests") => {
      drain_body(body_reader)
      let (pr, items, quotes, matrix) = self.store.get_pr_detail_payload(segs[2])
      let approval_steps = self.store.list_pr_approval_steps(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["request"] = pr.to_json()
      obj["items"] = Json::array(items.map(fn(i) { i.to_json() }))
      obj["quotes"] = Json::array(quotes.map(fn(q) { q.to_json() }))
      obj["comparison"] = matrix.to_json()
      obj["approvalSteps"] = Json::array(
        approval_steps.map(fn(s) { s.to_json() }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // PUT /api/requests/:id
    ("PUT", 3, "requests") => {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_purchase_request(segs[2], body)
      let obj : Map[String, Json] = Map([])
      obj["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // DELETE /api/requests/:id
    ("DELETE", 3, "requests") => {
      drain_body(body_reader)
      self.store.delete_purchase_request(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/requests/:id/action
    ("POST", 4, "requests") if segs[3] == "action" => {
      let body = read_optional_json_object(body_reader)
      let action = json_str(body, "action", "")
      let comment = {
        let c = json_str(body, "comment", "")
        if c != "" { c } else { json_str(body, "reason", "") }
      }
      let updated = self.store.transition_purchase_request(
        segs[2],
        action,
        comment,
        actor_id=user.userid,
        actor_name=user.nickname,
      )
      let approval_steps = self.store.list_pr_approval_steps(segs[2])
      let q : Map[String, String] = Map([])
      q["tab"] = "requests"
      q["requestId"] = updated.id
      let card = build_open_procurement_card(q, "查看详情", app_id=self.config.app_id)
      if action == "approve" && updated.status == "comparing" && updated.requester_id > 0 && updated.requester_id != user.userid {
        let msg = "**【请购单已全部通过审批】**\n\n- 单号：\{updated.pr_no}\n- 标题：\{updated.title}\n- 状态：已进入多供应商比价阶段\n\n\{card}"
        let _ = self.notify_user(updated.requester_id, msg, operator_token=Some(user.token))
      } else if action == "reject" && updated.requester_id > 0 && updated.requester_id != user.userid {
        let msg = "**【请购单已驳回】**\n\n- 单号：\{updated.pr_no}\n- 标题：\{updated.title}\n- 驳回原因：\{comment}\n\n\{card}"
        let _ = self.notify_user(updated.requester_id, msg, operator_token=Some(user.token))
      }
      let obj : Map[String, Json] = Map([])
      obj["request"] = updated.to_json()
      obj["approvalSteps"] = Json::array(
        approval_steps.map(fn(s) { s.to_json() }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/requests/:id/quotes
    ("POST", 4, "requests") if segs[3] == "quotes" => {
      let body = read_optional_json_object(body_reader)
      let quote = self.store.add_supplier_quote(segs[2], body, user.userid)
      let obj : Map[String, Json] = Map([])
      obj["quote"] = quote.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/requests/:id/convert-po
    ("POST", 4, "requests") if segs[3] == "convert-po" => {
      let body = read_optional_json_object(body_reader)
      let po = self.store.convert_pr_to_po(segs[2], body, user)
      if po.approver_id > 0 && po.approver_id != user.userid {
        let q : Map[String, String] = Map([])
        q["tab"] = "orders"
        q["orderId"] = po.id
        let card = build_open_procurement_card(q, "查看采购订单", app_id=self.config.app_id)
        let msg = "**【采购订单已生成】**\n\n- 订单号：\{po.po_no}\n- 供应商：\{po.supplier_name}\n- 含税总额：¥\{round2(po.total_amount)}\n- 预计交期：\{po.expected_delivery_date}\n\n\{card}"
        let _ = self.notify_user(po.approver_id, msg, operator_token=Some(user.token))
      }
      let obj : Map[String, Json] = Map([])
      obj["order"] = po.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // DELETE /api/requests/:id/quotes/:quoteId
    ("DELETE", 5, "requests") if segs[3] == "quotes" => {
      drain_body(body_reader)
      self.store.delete_supplier_quote(segs[2], segs[4])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/requests/:id/quotes/:quoteId/select
    ("POST", 6, "requests") if segs[3] == "quotes" && segs[5] == "select" => {
      drain_body(body_reader)
      self.store.select_winning_quote(segs[2], segs[4])
      let (pr, items, quotes, matrix) = self.store.get_pr_detail_payload(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["request"] = pr.to_json()
      obj["items"] = Json::array(items.map(fn(i) { i.to_json() }))
      obj["quotes"] = Json::array(quotes.map(fn(q) { q.to_json() }))
      obj["comparison"] = matrix.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/orders
    ("GET", 2, "orders") => {
      drain_body(body_reader)
      let all = self.store.list_purchase_orders()
      let filtered = self.store.list_purchase_orders(
        status=query.get("status").unwrap_or("all"),
        supplier_id=query.get("supplierId").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(o) { o.to_json() }))
      obj["counts"] = po_status_counts(all)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/orders/:id
    ("GET", 3, "orders") => {
      drain_body(body_reader)
      let po = match self.store.get_purchase_order(segs[2]) {
        Some(o) => o
        None => raise @plugin_kit.NotFound("采购订单不存在")
      }
      let items = self.store.list_po_items(segs[2])
      let receipts = self.store.list_receipts_for_po(segs[2])
      let payable = self.store.get_payable_by_po(segs[2])
      let rmas = self.store.list_rma_records(po_id=segs[2])
      let invoices = self.store.list_purchase_invoices(po_id=segs[2])
      let three_way = self.store.get_po_three_way_match(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["order"] = po.to_json()
      obj["items"] = Json::array(items.map(fn(i) { i.to_json() }))
      obj["receipts"] = Json::array(receipts.map(fn(r) { r.to_json() }))
      obj["rmas"] = Json::array(rmas.map(fn(r) { r.to_json() }))
      obj["invoices"] = Json::array(invoices.map(fn(i) { i.to_json() }))
      obj["threeWayMatch"] = three_way.to_json()
      match payable {
        Some(ap) => obj["payable"] = ap.to_json()
        None => obj["payable"] = Json::null()
      }
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/orders/:id/rma
    ("POST", 4, "orders") if segs[3] == "rma" => {
      let body = read_optional_json_object(body_reader)
      let rma = self.store.create_rma_record(segs[2], body, user)
      let payable = self.store.get_payable_by_po(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["rma"] = rma.to_json()
      match payable {
        Some(ap) => obj["payable"] = ap.to_json()
        None => obj["payable"] = Json::null()
      }
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/orders/:id/invoices
    ("POST", 4, "orders") if segs[3] == "invoices" => {
      let body = read_optional_json_object(body_reader)
      let inv = self.store.create_purchase_invoice(segs[2], body, user)
      let three_way = self.store.get_po_three_way_match(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["invoice"] = inv.to_json()
      obj["threeWayMatch"] = three_way.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/orders/:id/status
    ("POST", 4, "orders") if segs[3] == "status" => {
      let body = read_optional_json_object(body_reader)
      let action = json_str(body, "action", "")
      let updated = self.store.change_po_status(segs[2], action)
      let obj : Map[String, Json] = Map([])
      obj["order"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/orders/:id/receipts
    ("POST", 4, "orders") if segs[3] == "receipts" => {
      let body = read_optional_json_object(body_reader)
      let receipt = self.store.create_goods_receipt(segs[2], body, user)
      let po = self.store.get_purchase_order(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["receipt"] = receipt.to_json()
      match po {
        Some(o) => obj["order"] = o.to_json()
        None => ()
      }
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/receipts/:id/mark-task
    ("POST", 4, "receipts") if segs[3] == "mark-task" => {
      let body = read_optional_json_object(body_reader)
      let task_title = json_str(body, "taskTitle", "采购质检异常整改跟进")
      let updated = self.store.mark_receipt_task_converted(
        segs[2],
        task_title,
        user.userid,
      )
      let obj : Map[String, Json] = Map([])
      obj["receipt"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/suppliers
    ("GET", 2, "suppliers") => {
      drain_body(body_reader)
      let all = self.store.list_suppliers()
      let filtered = self.store.list_suppliers(
        status=query.get("status").unwrap_or("all"),
        tier=query.get("tier").unwrap_or("all"),
        category=query.get("category").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let mut active_cnt = 0
      let mut top_tier_cnt = 0
      let mut sum_ot = 0.0
      let mut sum_qc = 0.0
      for s in all {
        if s.status == "active" {
          active_cnt = active_cnt + 1
          sum_ot = sum_ot + s.on_time_rate
          sum_qc = sum_qc + s.qc_pass_rate
        }
        if s.computed_tier == "S" || s.computed_tier == "A" {
          top_tier_cnt = top_tier_cnt + 1
        }
      }
      let summary : Map[String, Json] = Map([])
      summary["totalCount"] = Json::number(all.length().to_double())
      summary["activeCount"] = Json::number(active_cnt.to_double())
      summary["topTierCount"] = Json::number(top_tier_cnt.to_double())
      summary["avgOnTimeRate"] = Json::number(
        if active_cnt > 0 { round1(sum_ot / active_cnt.to_double()) } else { 0.0 },
      )
      summary["avgQcPassRate"] = Json::number(
        if active_cnt > 0 { round1(sum_qc / active_cnt.to_double()) } else { 0.0 },
      )

      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(s) { s.to_json() }))
      obj["summary"] = Json::object(summary)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/suppliers
    ("POST", 2, "suppliers") => {
      let body = read_optional_json_object(body_reader)
      let created = self.store.create_supplier(body, user.userid)
      let obj : Map[String, Json] = Map([])
      obj["supplier"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // PUT /api/suppliers/:id
    ("PUT", 3, "suppliers") => {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_supplier(segs[2], body)
      let obj : Map[String, Json] = Map([])
      obj["supplier"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // DELETE /api/suppliers/:id
    ("DELETE", 3, "suppliers") => {
      drain_body(body_reader)
      self.store.delete_supplier(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/payables
    ("GET", 2, "payables") => {
      drain_body(body_reader)
      let all = self.store.list_payables()
      let filtered = self.store.list_payables(
        status=query.get("status").unwrap_or("all"),
        supplier_id=query.get("supplierId").unwrap_or("all"),
        keyword=query.get("keyword").unwrap_or(""),
      )
      let mut orig_amt = 0.0
      let mut rma_ded_amt = 0.0
      let mut total_amt = 0.0
      let mut paid_amt = 0.0
      let mut unpaid_amt = 0.0
      let mut invoiced_amt = 0.0
      let mut pending_inv_amt = 0.0
      let mut overdue_amt = 0.0
      let mut overdue_cnt = 0
      for ap in all {
        orig_amt = orig_amt + ap.original_amount
        rma_ded_amt = rma_ded_amt + ap.rma_deduction_amount
        total_amt = total_amt + ap.total_amount
        paid_amt = paid_amt + ap.paid_amount
        unpaid_amt = unpaid_amt + ap.unpaid_amount
        invoiced_amt = invoiced_amt + ap.invoiced_amount
        pending_inv_amt = pending_inv_amt + ap.pending_invoice_amount
        if ap.status == "overdue" {
          overdue_cnt = overdue_cnt + 1
          overdue_amt = overdue_amt + ap.unpaid_amount
        }
      }
      let summary : Map[String, Json] = Map([])
      summary["totalOriginal"] = Json::number(round2(orig_amt))
      summary["totalRmaDeduction"] = Json::number(round2(rma_ded_amt))
      summary["totalPayable"] = Json::number(round2(total_amt))
      summary["totalPaid"] = Json::number(round2(paid_amt))
      summary["totalUnpaid"] = Json::number(round2(unpaid_amt))
      summary["totalInvoiced"] = Json::number(round2(invoiced_amt))
      summary["totalPendingInvoice"] = Json::number(round2(pending_inv_amt))
      summary["overdueAmount"] = Json::number(round2(overdue_amt))
      summary["overdueCount"] = Json::number(overdue_cnt.to_double())

      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(filtered.map(fn(a) { a.to_json() }))
      obj["summary"] = Json::object(summary)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // GET /api/payables/:id
    ("GET", 3, "payables") => {
      drain_body(body_reader)
      let ap = match self.store.get_payable(segs[2]) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("应付账款记录不存在")
      }
      let payments = self.store.list_ap_payments(segs[2])
      let adjustments = self.store.list_ap_adjustments(segs[2])
      let rmas = self.store.list_rma_records(po_id=ap.po_id)
      let invoices = self.store.list_purchase_invoices(po_id=ap.po_id)
      let three_way = self.store.get_po_three_way_match(ap.po_id)
      let obj : Map[String, Json] = Map([])
      obj["payable"] = ap.to_json()
      obj["payments"] = Json::array(payments.map(fn(p) { p.to_json() }))
      obj["adjustments"] = Json::array(adjustments.map(fn(a) { a.to_json() }))
      obj["rmas"] = Json::array(rmas.map(fn(r) { r.to_json() }))
      obj["invoices"] = Json::array(invoices.map(fn(i) { i.to_json() }))
      obj["threeWayMatch"] = three_way.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    // POST /api/payables/:id/invoices
    ("POST", 4, "payables") if segs[3] == "invoices" => {
      let ap = match self.store.get_payable(segs[2]) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("应付账款记录不存在")
      }
      let body = read_optional_json_object(body_reader)
      let inv = self.store.create_purchase_invoice(ap.po_id, body, user)
      let three_way = self.store.get_po_three_way_match(ap.po_id)
      let refreshed_ap = self.store.get_payable(segs[2])
      let obj : Map[String, Json] = Map([])
      obj["invoice"] = inv.to_json()
      obj["threeWayMatch"] = three_way.to_json()
      match refreshed_ap {
        Some(a) => obj["payable"] = a.to_json()
        None => ()
      }
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/payables/:id/payments
    ("POST", 4, "payables") if segs[3] == "payments" => {
      let body = read_optional_json_object(body_reader)
      let (ap, payment) = self.store.record_ap_payment(segs[2], body, user)
      let obj : Map[String, Json] = Map([])
      obj["payable"] = ap.to_json()
      obj["payment"] = payment.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // POST /api/uploads (multipart QC evidence / receipt upload guarded by upload_guard)
    ("POST", 2, "uploads") => {
      let ct = header_content_type(headers)
      let raw_bytes = @plugin_kit.read_body_bytes(body_reader, 12 * 1024 * 1024)
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.filename is Some(_) && p.data.length() > 0 {
          file_part = Some(p)
          break
        }
      }
      let part = match file_part {
        Some(fp) => fp
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的附件文件")
      }
      let orig_name = part.filename.unwrap_or("attachment.bin")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          part.content_type,
          part.data,
          allowed_exts=[".jpg", ".jpeg", ".png", ".webp", ".pdf", ".xlsx", ".csv"],
          max_bytes=10 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let att_id = next_id("att")
      let rand = @plugin_kit.random_hex(6)
      let storage_name = "\{att_id}_\{rand}\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{storage_name}"
      @fs.write_file(full_path, part.data) catch {
        e => raise @plugin_kit.Internal("保存附件失败: \{e}")
      }
      let rec = self.store.save_upload(
        att_id,
        validated.filename,
        validated.ext,
        validated.content_type,
        validated.size,
        is_image_upload(validated.ext, validated.content_type),
        storage_name,
        user.userid,
      )
      let obj : Map[String, Json] = Map([])
      obj["file"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
    }

    // GET /api/uploads/:id/download
    ("GET", 4, "uploads") if segs[3] == "download" => {
      drain_body(body_reader)
      let rec = match self.store.get_upload(segs[2]) {
        Some(u) => u
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      let full_path = "\{self.config.uploads_dir}/\{rec.storage_name}"
      let data = @fs.read_file(full_path).binary() catch {
        _ => raise @plugin_kit.NotFound("附件文件已丢失")
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      let disp = if rec.is_image { "inline" } else { "attachment" }
      extra[@http.CaseInsensitiveString("content-disposition")] = @plugin_kit.content_disposition_header(
        disp,
        rec.filename,
      )
      @plugin_kit.send_bytes(conn, 200, data, content_type=rec.mime, extra_headers=extra)
    }

    // POST /api/uploads/:id/short-link
    ("POST", 4, "uploads") if segs[3] == "short-link" => {
      drain_body(body_reader)
      let rec = match self.store.get_upload(segs[2]) {
        Some(u) => u
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      let full_path = "\{self.config.uploads_dir}/\{rec.storage_name}"
      let token = self.downloads.create_file(
        rec.filename,
        full_path,
        mime=rec.mime,
        inline=rec.is_image,
      )
      let obj : Map[String, Json] = Map([])
      obj["token"] = Json::string(token)
      obj["url"] = Json::string("/apps/procurement/api/dl/\{token}")
      @plugin_kit.send_json(conn, 200, Json::object(obj))
    }

    _ => {
      drain_body(body_reader)
      raise @plugin_kit.NotFound("接口不存在")
    }
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    _ => ()
  }
}
